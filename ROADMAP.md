# ROADMAP.md — live work tracking

> **New here? Start with [`docs/HANDOFF.md`](docs/HANDOFF.md)** — the START-HERE
> onboarding doc (run commands, current status, what's done, what's next).

Status legend: ☐ todo · ◐ in-progress · ☑ done. Update this + `Journal.md` as you
work. The Console is the primary surface (Vite + React + **Tailwind + shadcn/radix**;
the Kibana plugin is archived). Every item ends with: `pytest -q` green (keep the
count current), full `npm run build` (version-matched Help Center + tsc + Vite) and
Vitest clean, **#3 `decide()` byte-identical**, and
docs + Journal updated. Commit or publish only after the user or maintainer
intentionally authorizes that repository mutation.

**Testing candidate (Version `0.2.2`, documentation line 0.2; Round 21):** Why this runbook
and Compare methods (Rules stays the default; Weighted score and AI picks from a shortlist can be
chosen under a quality rule set after the second set of test cases was read, and Similar
description is built and shown but held back), rule name patterns, runbooks in trial in Start
runbook, sixteen vendor presets with Browse connectors and category marks,
severity values for push sources, key guides under every credential field of the source flow,
one loading language, case facts and system states as words, Hunts and Logs on the Console's
panels, one zone spelling, seven guided tours, and the fixes from a review of a fork's
`Testing` branch. Not tagged; the frozen release preparation dates it. See the `[Unreleased]`
section of `CHANGELOG.md`, `docs/releases/0.2.2.md`, section M below and `Journal.md`.

**Current release (Version `0.2.1`, documentation line 0.2; Rounds 17 to 20):** runbook
trials ("In trial", then "Published"), the case Summary in place of the Brief, the restored
sign-in page with an Enter your code step, and most runbook text fields and lists ten times
longer (the titles, identifiers, phases, lookups and the library's size keep their limits)
from Round 17; chat log investigations on Elasticsearch (`investigate_entity`, View event,
per-source Query DSL and audit rows), the visual case Summary and a round of interface fixes
from Round 18, which folds into the same untagged candidate; event logs beside alerts with
signal routing, Event activity and an events share of the AI budget, the Logs explorer with
one query language, a page and Test connection for each source with every saved key bound to
its address, runbook trial telemetry, Move back to trial and a Performance view, and a
standardisation sweep from Round 19, which folds in too; and from Round 20, investigations that
can read every log source (opt-in, `investigator_logs.mode`), an audit row before every agent
log read and one read limit per source, alerts, event logs and undeclared records told apart
everywhere chat and the investigator look, threat hunting in chat and the daily event review
at 06:00 (off by default) with the Hunts page, the rebuilt chat page and a Health page in
Settings. See the `[0.2.1]` section of `CHANGELOG.md` and `Journal.md`. It is the first patch
of the 0.2 line on top of 0.2.0. ☑ **Release preparation (2026-12-21, re-dated 2026-12-22, 2026-12-23 and 2027-01-01;
tagged and published on 2027-01-01):**
Round 20 merged into `Testing` as `6a2bd975` (PR #159) with every CI lane green; the frozen
release preparation (REL SPEC section 5.5) dates the `[0.2.1]` heading, the What's new notes and
the Round 20 update 2027-01-01, the **intended tag date** (re-dated from 2026-12-21, then 2026-12-22 and 2026-12-23, when the tag
slipped, REL-D25), finalises `docs/releases/0.2.1.md` and flips the release-status statements.
The preparation merged into `Testing` as `92ff4810` (PR #160) after the browser matrix on a
Stable-stamped build of the prepared head; the first promotion, `1575c0d2` (PR #161,
2026-12-21), passed its `main` run but the tag was not pushed that day, so the records were
re-dated and `1575c0d2` is never tagged; the second promotion, `4ef76639` (PR #163,
2026-12-22), also passed its `main` run and browser check without a tag that day, so the records
were re-dated again to 2026-12-23 and `4ef76639` is never tagged; the third promotion, `1212b34e`
(PR #165, 2026-12-23, the tree of `1d5362b2`, PR #164), passed its `main` CI and Documentation runs and
its browser check, again without a tag that day, so `1212b34e` is never tagged, and on 2026-12-31
the maintainer chose 2027-01-01 (UTC) as the tag day. By then `Testing` held the 0.2.2 work
(Round 21, merged as `e8adb96e`, PR #166), so a tree-replacement promotion would have put 0.2.2
on `main`. The maintainer chose, on 2026-12-31, to re-date the records on `Testing` first and then
open a pull request into `main` from `1212b34e` that carries only the re-date, its records and,
since 2027-01-01, the calendar test fix (six Console tests that assumed the run year was 2026 and
two backend tests that assumed a run date before 2026-12-28, whose clocks `Testing` had pinned in
Round 21; test files only), so 0.2.1 ships as accepted on 2026-12-23 apart from its dates;
`main`'s tree then no longer equals `Testing`'s, a one-off exception, made because `Testing`
holds the 0.2.2 work, to the promotion rule of `docs/releases/channels.md`. The re-date's pull
request into `Testing` (pull request 168, from `dfedfa75`, where pull request 167 merged the
Round 21 follow-ups on 2026-12-31) merged as `afcf7289` on 2026-12-31, and its push run passed;
the pull request into `main` (pull request 169) was opened on 2027-01-01 UTC, since a `main`
backend test that reads the run date fails in the last days of December, and its first CI run
failed the calendar tests above. With the fix carried in, pull request 169 passed every check on
its head `1d47bc3f` and was squash-merged into `main` on 2027-01-01 at 07:03Z as `3099f94a`, whose
tree equals that head's, and its `main` CI and Documentation runs passed. The browser check of a
Stable-stamped build of the new `main` commit (What's new reading "Released 1 Jan 2027") passed
(44 of 44 checks, 632 loads, 0 unexplained errors, 0 serious or critical axe findings); an
independent verifier passed every Console, identity and date check and failed only its added axe
check of the Help Center's What's new page (links without a name, and light grey text below
4.5:1 site-wide), both older than 0.2.1, which the maintainer chose to fix in 0.2.2. The calendar
test fix merged into `Testing` as `3f671b60` (pull request 170), and its push runs passed. The
maintainer pushed the annotated `v0.2.1` tag (M4) on 2027-01-01 UTC at 19:46Z (tag object
`86fa621c81d581d66a8f8ba379308d68c2eca935`, commit `3099f94a988e6731263e802356c7dc82dee8c95e`).
Its CI run (22 of 22 jobs), its Stable release images and update plan run and its Documentation
run passed: the three dual-platform images were built, signed keyless and verified, pulled
anonymously for linux/amd64 and linux/arm64 with their release labels checked, and attested; the
signed update plan and its Sigstore bundle were verified and published on the GitHub Release
(20:35Z) with the Stable `v0.2.1` image tags; and the 0.2 Help Center was published as Stable
with the `latest` and `stable` aliases. The published digests, under
`ghcr.io/arydestroyer/kavach-agenticsoc/`, are backend
`sha256:ddc765530de6e3cfd28701485fbc677b1606eb2e1462d0fca2e6992d8b2210f6`, webui
`sha256:4f03a351fb615ff9699dceb3ad9a2ba31878dcd1e6dad920ce844706310214dc` and updater
`sha256:2f4ea45e70d92929f61c9855793b3066da80c76f07607d845f1a5aba8fea70db`; the runs and the Release
are in `docs/releases/0.2.1.md` (REL-D26). v0.2.1 is published and signed; canonical acceptance
(M5: the v0.1.1 bootstrap, the Console update from a bootstrapped 0.2.0 and the rollback to 0.2.0)
is the maintainer's and open for 0.2.0 and 0.2.1, so v0.1.1 remains the last Stable release
verified as installable (REL-D15). Next: M5; M6 (the iOS zoom check), which has no recorded
result; the Help Center accessibility fix, with axe added to the release walk's Help Center
checks, in 0.2.2; and ruling I46's later test pins, which `main` lacks, reach `main` with 0.2.2
(on `main`'s tree one case of `test_runbook_trial_shadow.py` fails from 2027-01-30, five of
`test_investigator_mode_trial.py` from 2027-03-16, one each of `test_hunt_demo.py` and
`test_hunt_finalize_resume.py` from 2027-04-01 and one of `test_runbook_stores.py` from
2027-10-01, UTC).

**Version `0.2.0` (documentation line 0.2; Round 16):** the
never-tagged 0.1.13 candidate folds into 0.2.0, released under the
`ARYDESTROYER/Kavach-AgenticSOC` identity with the Apache-2.0 license. 0.2.0 is a Stable
release only when the exact accepted `main` commit has the immutable `v0.2.0` tag, its
signed plan, public images and GitHub Release verify, and a canonical v0.1.1 bootstrap on
PostgreSQL Compose (with `AGENTIC_SOC_UPDATE_REPOSITORY` set first) passes; the maintainer
actions it depends on are SPEC §4.11 M1 to M7. The `v0.2.0` tag and its signed release were
published on 2026-12-02; the canonical v0.1.1 bootstrap (M5) is still with the maintainer.
Round 16 makes the AI agent's work visible, segregates the Case Manager into six tabs and an
inspector, quiets the sign-in page, explains every number, reaches every stored case record, adds What's new and the
Communication group, and fixes the 81 bug-hunt ids (75 fixes and 6 merged duplicates); see
`docs/research/2026-11-round16/SPEC.md` (§7 for the ranked backlog below, §8 "As built").

**0.1 line baseline (history; `Testing` integration and default `main` Stable source):**
the canonical branches exist; 0.1.13 was a Stable candidate that was never tagged (it
folds into 0.2.0). The immutable `v0.1.4` and `v0.1.5` tags are historical and
non-installable because neither completed a canonical signed GitHub Release. The
immutable `v0.1.6` tag is a published and signed artifact record whose canonical
macOS Bash 3.2 bootstrap acceptance failed before supervisor installation; it is
superseded and not a supported bootstrap source. The immutable `v0.1.7` publication
also completed its signed/public artifact gate, but canonical Docker Desktop
acceptance found that its updater could not publish the private control socket under
the dropped-capability runtime. The immutable `v0.1.8` publication corrected that
socket boundary but canonical bootstrap then failed when cosign 3 tried to initialize
its default TUF cache beneath the updater's read-only `/root`. It too is superseded
and not a supported bootstrap source. The immutable `v0.1.9` publication built,
signed, and anonymously proved all three images, but its constrained supervisor could
not traverse the runner-owned verification directory; it published no GitHub Release
or installable plan. Version 0.1.10 carried the traversal correction through source
and exact-tag CI, then its signed-release workflow timed out while the Web Console's
architecture-neutral builder ran under target emulation. It published no complete
three-image set, canonical plan, GitHub Release, Stable tags, or Stable documentation
and is immutable, superseded, and non-installable. Version 0.1.11 retained the updater
trust and traversal corrections while moving architecture-neutral Console builder
work to BuildKit's native platform; its release built, signed, anonymously proved,
and verified all three images and the plan, including inside the constrained updater,
but post-verification cleanup failed before canonical publication. It is immutable,
superseded, and non-installable. Version 0.1.12 restored the runner-owned verification
fixture to private mode only after verifier exit, then removed it, and completed the
entire signed/public publication. Canonical v0.1.1 bootstrap then failed closed
before application mutation because matching absent legacy state-schema labels were
normalized asymmetrically. It is also immutable, bootstrap-blocked, and unsupported.
Version 0.1.13 corrected only that legacy identity comparison, changing no schema,
protocol, identity, privilege, trust predicate, or frozen-base bytes. It was never
tagged; the correction ships in 0.2.0, which is installable only after every
publication and canonical runtime acceptance gate passes (see the current candidate
above). Branch
protections, required checks, Pages source selection, and `github-pages` environment
policy remain repository-administration controls and must be verified independently;
source files cannot attest to those settings. The current console adds the polished
selected-window Security Command Center and an additive split-pane **Case Manager** (Active/All queue, six-tab
workspace, selection and permission-gated Acknowledge/Assign/Add tag/Set status/
Set disposition/Reinvestigate/Resolve) while the legacy Cases table remains. The
always-visible `vX.Y.Z · Testing|Stable` badge reconciles Console/backend stamps and
fails mismatches down to Testing.
The current Console-standardization pass removes Automated Scans from primary
navigation while preserving compatibility, clarifies the targeted Entity investigation
workflow, adds a persisted three-mode appearance control and a same-origin,
version-matched installed Help Center,
and migrates Settings plus the shared shell/loading states to the flat command-center
grammar documented in `docs/development/ui-standard.md`.
Cases remains the full-width table for broad list work, but opening a case now hands
the exact record to Case Manager, whose desktop queue divider is accessible,
bounded, and persisted. The dashboard defaults to visibility-aware LIVE refresh and
adds an expanded aggregate Noise Reduction view. Posture tiles are now request-keyed
to the active range, superseded reads abort, and response windows are validated so a
slow prior range cannot repaint False Positive Rate or Auto-resolved. Full Agent health
has moved to the range-aware Analytics Effectiveness tab at the stable
`#/metrics?tab=effectiveness` URL; Overview uses the same authority but renders only a
positive degradation warning and costs no space while healthy. Threat Context explains persisted
alert-to-cluster-to-case formation; Demo Mode now has five sources including Entra;
and accepted long Case Manager work, exports, knowledge maintenance, resets, and
storage apply now run through one self-scoped strict-CAS background-job registry with
renewable leases, Inbox/SSE progress, polling fallback, cooperative cancellation,
bounded failures, restart recovery, and verified persistent ZIP artifacts. Both Data
export strategies assemble one server-owned ZIP; segment mode follows its cursors
without a browser download loop (still an analysis artifact, not a backup). Jobs also
projects permission-scoped related LLM Batch rows and list-only worker health for the
threshold/campaign/Batch cadence loops plus the event-driven, on-ingest baseline
producer. New local Batch rows also freeze a bounded, generation-bound
effective-`models:read` Inbox audience; legacy rows and later users/grants remain
list-only. The application-wide single-replica boundary remains, and the updater is
untouched. Successful submit/retry/cancel `202` responses and terminal Inbox/SSE
projection are audit-confirmed before visibility. Console/user workflows are Jobs-only;
direct archive/segment export, precedent bootstrap, RAG import, and full-catalog Runbook
reindex remain executable OpenAPI-deprecated compatibility primitives, while direct
reset/storage mutation remains retired with 410.
Compatible official OpenAI alert/case work prefers live Flex with truthful standard
fallback, independently of the still-opt-in asynchronous Batch event funnel.
Agent Effectiveness now preserves its established quality/turnaround headline while
adding separate aggregate outcomes for recorded case-linked AI cost, observed closure
elapsed difference, confirmed-positive case rate, durable ingress/clustering volume,
and true week-over-week plus rolling-28 comparisons. Tuning chronology is explicitly
non-causal; unlike-unit TP/raw-alert yield remains unavailable rather than fabricated.
**Round 10** ("Autopilot & Comprehensive Ingestion + motion.dev" — a **behavior change**:
`background_scan_enabled` default TRUE + a deterministic risk gate + an `autopilot_profile`
smart-defaults dial + a default-enabled $10/day budget ceiling + per-source coverage
observability + lazy `motion.dev` animation) is committed on `Testing`. The current
release-readiness work layers source-safe ingest, pull correctness, packaging, versioning,
health, CI, and public documentation on top. **Round 9c** ("dashboard rebuilt
from scratch" — real MTTD + first-human-response from the ACK/MTTA clock, a cleaner Cases list; PR #27,
`559ce88`) was on top of **Round 9** (an 11-ask UI/UX overhaul + a local LiteLLM model
provider; PR #25) and **Round 9b** (dashboard reimagine + case redesign; PR #26) — all
three developed on `claude/ui-ux-improvements-7nq5be` (created off `Testing` `1ab98f2`) —
and **Round 8** (UI cleanup + glitch fixes; PR #24), **Round 7** (Security Command Center
overhaul + Noise-Reduction funnel; PR #23), and **Round 6** (a ~500-agent glitch-hunt, 464
findings fixed) before them. On top of all of them, a **backend deep-audit hardening
pass** (`c5516e5`→`abd0385`, 2026-07-14/15, now present on `origin/Testing`) fixed **47 verified findings**
(0 crit / 10 high / 24 med / 13 low) from a 24-auditor + adversarial-verify Workflow —
    one atomic commit per finding, no co-author, each with a regression test. The current 0.1
    candidate was re-verified on 2026-08-05: backend **2,306 pytest** (0 failures);
    Console **1,935/1,935 Vitest** across 286 files under the strict zero-stderr/zero-console-output
    gate; full version-matched Help Center + app build clean at **3,189 modules**; and
    zero-warning ESLint plus all five design-system gates clean. `engine/case_manager.py`
    `decide()` remains **byte-identical** (verified clean), and the generated-contract,
    distribution, version, Compose, and strict-docs gates pass. See `CHANGELOG.md`
    `[Unreleased]` plus its dated Development snapshots for the
audit fixes and full Round 6–10 narrative,
and the "Progress" log below for the per-round summary (Round 10 first).

## Remaining / backlog

Rounds 1 through 9c are complete and shipped (see "Progress" below and
`CHANGELOG.md`). The tracks below are the genuinely still-open items.

**Durable-job operational boundaries (implemented and regression-backed):**

- ☑ **LLM Batch Inbox audience/outbox** — the strict new-row audience snapshot and
  generation-bound stable Inbox outbox are implemented with a maximum 200 active
  effective-`models:read` recipients. Authorization-store outage remains pending for
  retry; permission/generation loss revokes and fail-closed filters; later grants/users,
  legacy rows, and overflow remain list-only. Safe provider/model/count copy is the only
  Inbox payload, with no Batch Cancel, Download, or completion toast. Scheduler health stays list-only.
- ☑ **Factory single-process quiescence and recovery** — the job/Batch/HTTP fences,
  HTTP and SSE drain, producer and detached-writer quiescence, strict default-delete
  tenant purge, prior Jobs/Inbox/artifact purge, actorless privileged sanitized receipt,
  and new audit lineage are in place. The guarantee remains process-local; do not claim
  an atomic distributed reset across arbitrary application replicas. A privacy-boundary
  failure remains fenced/degraded, blocks ordinary work, and allows only a new freshly
  authorized factory retry.

**A. Round-3 follow-ups (still open):** the opt-in row-level data scope (the `can_object()`
hook shipped OFF) · the OCSF classification/observables surfacing + the 1.4→1.8 version bump.
(Live SSE wiring end-to-end + `PUT /api/branding` server-side contrast computation shipped in
the Round-3 W4 wave.)

**B. Pre-Round-3 backlog still open (scoped in `docs/research/2026-06-round2/`):**

**B-1. Deferred / low (from the audit — `ROUND2_AUDIT.md`):** session-KV optimistic
concurrency · multi-generation refresh-reuse detection · ES-only `CONFIG_INDEX`
nested-type collision.

**B-2. Best-of-best Tier 2/3 (`ROUND2_BEST_OF_BEST.md`).** Round 2 already shipped the
whole Tier-1 productivity tier EXCEPT API keys: **saved views** (W7b), **bulk case
actions** (W7c), **Cmd-K command palette** (W7c), **global search** `GET /api/search`
(W7c), and the **audit-log viewer** `GET /api/audit` (W7c). Remaining, in recommended
order:

- ☐ **API keys / tokens management UI** (Tier-1 #5) — scoped, revocable keys on the
  existing JWT/PBKDF2 auth (prefix + last-used); the vendor-agnostic open-API
  requirement. Builds cleanly on the W3 SessionStore + token model.
- ◐ **SLA timers** (Tier-2 #8) — policy controls plus aggregate breached/at-risk
  analytics have shipped. Persisted per-case `sla_due_at`/`sla_state` and the Cases
  at-risk badge/filter remain open (display + filter only, NO enforcement of
  `decide()`); pairs with saved views.
- ☐ **Watchlists** (Tier-2 #10) — VIP users / crown-jewel assets / known-good IPs as
  TRUSTED operator context boosters in correlation/risk + a triage chip; matched log
  values stay UNTRUSTED (#9). Extends the HITL suppression/asset proposals.
- ☑ **Dashboards builder** (Tier-3 #11) — DONE in **Round 5 (G7)**: a widget registry
  reusing the existing tiles/charts, a per-user drag/resize grid, a zero-migration
  `DashboardStore` (`stores/dashboards.py`, KV-doc), per-role defaults + clone-to-customize
  (`UserPrefs.dashboards` + `CustomizationConfig.default_dashboards`). `react-grid-layout`
  was the deliberate NEW runtime dep — loaded LAZILY in edit-mode only; on net the webui
  shed a dep (removed `framer-motion`). See "Progress → Round 5" below.
- ☐ **Scheduled reports** (Tier-3 #12) — cron MD/PDF digests via the standup
  aggregator → existing notification channels (reuses aggregate-then-summarise, #7).
- ☐ **Hunting / saved-query builder** (Tier-3 #13) — named reusable read-only queries
  over sources (Stellar Query-Library parity); builds on the `es_query` tool +
  per-source browse.

**C. Newer backlog** (surfaced in `docs/ROADMAP_RESEARCH.md`; re-verify before citing
competitively — it is a dated research snapshot):

- ☐ **Observability / tracing** — OTEL spans across the pipeline + a Grafana
  dashboard; pairs naturally with Epoch E's scale-out below.
- ☐ **SOAR / response actions** — real containment/response actions (isolate a host,
  block an IP/hash, disable an account, …) gated behind HITL action approval + a
  pre-flight `$`-budget ceiling. The groundwork is already in place (`ToolTier.
  requires_approval`, the read-only pre-flight `BudgetGate` — **now default-enabled
  as a $10/day backstop, Round 10**, see the Vigil-overhaul Wave-2 leftovers note
  above); this closes the loop with actual write-side actions.
- ☐ **A formal eval / detection-quality harness** — golden-set replay, precision/
  recall against known-good verdicts, prompt/model regression gating.
- ☑ **Governed telemetry-gap recommendations (bounded v1)** —
  `GET /api/tuning/source-recommendations` accepts only versioned stored query/tool
  evidence for three allow-listed gaps (outbound DNS, endpoint process, identity
  authentication), exposes bounded proofs/case scope, and ignores connector absence or
  free-form prose. Post-addition causal outcome measurement remains future work.
- ☐ **Sigma / detection-as-code import** — an import path into the Detection & Rules
  editor (shipped in Round 5 G6) for Sigma-format rules.
- ☐ **An MCP transport** — expose the existing MCP-shaped tools (`tools/base.py`)
  over a real Model Context Protocol server, not just in-process.
- ☐ **Scale-out** — see **Epoch E** below (ARQ workers + KEDA scale-out; a Helm chart).
- ☐ **More pull connectors** — Splunk / Microsoft Sentinel / QRadar / Chronicle /
  CrowdStrike / SentinelOne / Microsoft Defender are `SourceType` enum members with
  **no connector class built yet** (roadmap slots only, alongside the 3 shipped pull
  connectors — Elastic/OpenSearch/Wazuh).

**D. Round-10 follow-ups (still open):** now that comprehensive ingestion + autopilot
smart defaults have shipped (see "Progress → Round 10" below), the genuinely open
threads from that round are:

- ☑ **Global per-tick investigation cap threading** — `caps.max_auto_investigations_per_tick`
  (default 25) is enforced once across every source in a `PollerManager` fan-out tick
  through a shared concurrency-safe budget. Eligible work beyond the allowance remains
  a durable deferred candidate and drains on a later tick.
- ☐ **Reputation-in-routing-gate opt-in** — enrichment/IOC reputation is currently
  advisory/display-only; letting it *influence* the risk-gate's `auto_investigate_risk_floor`
  (not just the case view) is scoped but not built, and must stay opt-in (#3/#9 —
  reputation data is source-controlled and would need the same UNTRUSTED treatment).
- ☐ **Async Batch as an autopilot default** — the provider Batch EVENT funnel remains
  explicit opt-in and still needs a latency-tolerance story. Compatible live OpenAI
  case/alert calls already prefer Flex independently and fall back truthfully to
  standard service when allowed; do not conflate that in-band path with async Batch.
- ☐ **OTEL / scale-out** — unchanged by Round 10; see **Observability / tracing** and
  **Scale-out** above (Section C) / **Epoch E** below.

**E. Pre-Stable Intelligence evidence hardening (live-export audit, 2026-08-02):**
the components execute, but the product still avoids an outcome-supervised
continuous-improvement claim. The audited evidence boundaries are now closed as follows:

- ☑ **Human-ground threshold tuning** — only latest-valid independent analyst outcomes
  enter FP/confirmed-TP learning evidence; all other observations remain unconfirmed.
  Tuning writes are review-first through Approvals, confirmed-evidence auto-apply is
  opt-in, and suppression is always approval-only. Historical applied rows remain
  visible for review/rollback.
- ☑ **Prevent self-reinforcing resolved-case knowledge** — only independently
  analyst-confirmed terminal cases enter resolved-case RAG; inferred/model-only and
  auto-closed outcomes are excluded and retrieved text remains UNTRUSTED-fenced.
- ☑ **Fix memory authorization and trust** — Chat mutations obey `memory:manage`;
  agent-authored memory starts pending and only active+approved memory is trusted.
- ☑ **Validate embedding-role capability and provenance** — capability validation,
  vector cardinality/dimension checks, explicit local-fallback provenance, and
  embedding-space clear/reseed prevent mixed or falsely labelled vectors.
- ☑ **Make Intelligence use measurable** — durable strict-CAS operator playbooks,
  exact dry-run, bounded coverage/no-match reporting, selected-versus-consulted
  persona/playbook/knowledge provenance, RAG source reconciliation, and
  independently-confirmed resolved-case reuse are shipped.
- ☑ **Preserve producing-build and retrieval-history evidence** — cases keep immutable
  creation-build provenance; append-only audit/usage rows keep first-writer build
  provenance; legacy values are not backfilled. `retrieval_history_status` is the
  authoritative lifetime-completeness marker, `knowledge_used` remains an array for wire
  compatibility, and `retrieval_observation_status` alone distinguishes measured-empty
  retrieval from a skipped, failed, or unavailable observation. Base metrics expose
  case-level reference coverage only.
  Mixed legacy/instrumented or truncated cohorts remain `null`; an otherwise complete
  cohort with no measured observation remains insufficient evidence, while individual
  `not_measured` cases are excluded. No version bump or SQL migration is required, and
  existing Elasticsearch templates/indices are not auto-remapped.
- ☑ **Expose loop health and lifecycle** — the Console/API exposes worker
  enabled/gated/running and last attempt/success/error, tuner confirmed/unconfirmed
  sample eligibility, and query-backed telemetry opportunities; campaigns enforce
  cadence and full-set active reconciliation. Agent Effectiveness still preserves
  `insufficient_evidence` until real analyst outcome/timing cohorts qualify.

Remaining scale-out work is intentionally separate: schedulers still need distributed
leases/ownership and campaigns do not retain an immutable split/merge lifecycle history.

**F. Ranked post-0.1.13 hardening sequence (release-gap audit, 2026-08-05):** keep the
0.1.13 Stable candidate focused on the truthful legacy-bootstrap identity correction and complete
release acceptance. The next
engineering sequence is ordered by data safety and measurable outcomes, not screen count:

- ☐ **P0 — complete external Stable acceptance.** Verify branch protection and Pages
  administration, publish the first supported installable immutable signed release, make all required
  GHCR artifacts readable, and run clean/interrupted/cancel/automatic-rollback/operator-
  rollback acceptance against an isolated PostgreSQL Compose deployment. The project
  also needs an explicit maintainer license decision before it can make redistribution
  promises.
- ☐ **P0 — durable ingest and operations.** Give push/queue/object receivers durable
  receipt IDs, replay checkpoints, idempotency, bounded dead-letter handling, and an
  operator recovery workflow. Move runtime secrets to a durable secret-manager
  integration and introduce versioned, rollback-aware SQL migrations before multi-node
  production use.
- ☐ **P1 — measurable learning quality.** Add stable case-episode identity and complete
  alert-to-cluster-to-case lineage; then build a golden-set replay harness with precision,
  recall, cost, latency, and post-tuning holdout comparisons. Never infer causal
  improvement from chronology alone.
- ☐ **P1 — governed tenant and response boundaries.** Finish scoped/revocable API keys,
  opt-in row-level object scope, and HITL-approved response actions with preflight,
  receipts, rollback where supported, and the deterministic case decision kept outside
  playbooks and model output.
- ☐ **P2 — distributed observability and history.** Add scheduler leases/ownership,
  durable realtime replay, immutable campaign split/merge lineage, OpenTelemetry spans,
  and a typed expansion path for evidence-backed telemetry-gap producers.

**G. Round-12 deferred items (chat, dashboards, Case Manager; see
`docs/research/2026-10-round12/SPEC.md` D17 and "As built"):**

- ☐ **Background deep-investigation Jobs** (SYNTHESIS-chat P1-2) — hand a long chat
  investigation to a durable `jobs` worker with Inbox delivery, instead of a turn that
  lives in the backend process.
- ☐ **Save a chart to a dashboard** (P2-1) — pin a chat block as a custom-dashboard
  widget backed by the same lookup.
- ☐ **Conversation sharing, branching, folders and scheduled questions** (P2) — shared
  read-only links, fork from an answer, folders, and scheduled promptbooks.
- ☐ **Model tier presets for chat** — named fast/thorough presets over the chat model
  and limits mode, instead of a raw model choice.
- ☐ **Multi-replica chat turn registry** — move the turn registry, the per-turn rejoin
  event ring, Stop and the questions-at-once bounds to a shared store with leases so
  more than one backend replica can serve chat (today process-local; single replica).
- ☐ **Show the conversation summary** — a disclosure under the "Earlier messages were
  summarised to keep going" run-log row that shows the stored summary text (today no
  route returns it).
- ☐ **Bounded mapping for the other id-keyed KV stores** — `case_activity`,
  `case_tasks`, `inbox`, `notif_prefs`, `user_prefs`, `shift_handoff`, `tuning`,
  `campaigns` and `baseline` can still grow the shared Elasticsearch config-index mapping
  per id; adopt the per-backend opaque storage form chat and case threads use.
- ☐ **Context note only where a summary is stored** — the composer's context card says
  long conversations are summarised automatically with no hard cap (`contextNote` in
  `chat/composer/format.ts`) in Case Manager chat and in an unsaved conversation too,
  where no summary is kept and only the newest exchanges that fit are sent. Show the
  summary note only for a saved Workspace conversation in Unlimited mode and say what
  happens elsewhere.
- ☐ **Bulk case actions in Demo Mode** — bulk changes run as background jobs, which Demo
  Mode does not run; a demo-scoped job runner would let the demo show them.
- **Deliberately not built** (product decisions, not backlog): response actions from
  chat, chat verdicts feeding case decisions (#3), free-form natural-language-to-raw-query
  execution, raw log rows to the model (#7), training on answer ratings, and an MCP
  server.

**H. Round-13 chat deferred items (see `docs/research/2026-10-round13/SPEC-chat.md` §9 and
§10.7):**

- ☐ **A configured shift schedule per team** (D4): shift cards follow each analyst's own
  visits today (a first visit after 8 hours starts a shift; the handoff card 7 to 13
  hours later).
- ☐ **Organisation-wide suggestion analytics**: counts-only analytics need their own
  decision; D10 forbids content telemetry, and today nothing about suggestions is
  aggregated across users.
- ☐ **Organisation-editable starter templates**: the templates are curated in code
  (`agents/chat_starter_text.py`).
- ☐ **SSE-driven starter refresh**: the 120-second poll and the focus refresh cover this
  round.
- ☐ **Follow-up chips that carry typed references**: the deterministic chips are
  value-free.
- ☐ **Server-side follow-up back-off**: the back-off is per browser this round.
- ☐ **Row-level `can_object()` scope in the chat case tools**: until then, object scoping
  suppresses every case suggestion family and the catch-up line (fail closed).
- ☐ **Case numbers on case-list blocks**: `agents/blocks.py` `CaseListItem`,
  `case_list_item` and the shift report's "Needs attention" items do not carry
  `case_number` yet, so case lists show the title and a short id; starter case
  references resolve numbers only within the newest 5,000 cases.
- ☐ **"My cases" in chat**: a signed-in-analyst filter on `search_cases` (or the caller's
  name in the prompt), so the `my_cases` suggestion's answer lists only the caller's cases.
- ☐ **About-to-breach rows from `shift_report`**: so the `sla_close` suggestions can be
  answered in full.
- ☐ **Starter speed at scale**: the open-case read can take a request past 600 ms on a
  20,000-case SQLite store with 15% of cases open; the hunt and auto-close health cards
  are missing for up to one refresh after a start or 10 idle minutes.
- ☐ **A short display name for campaigns**: campaigns have no short name, so chat tables
  (All campaigns, Campaign, Open campaigns), the Campaign sheet title and the Case
  Manager "Part of campaign" chip show the internal `campaign-<32 hex>` id (at 390 it
  takes most of a table's first column and wraps the sheet title over three lines). The
  follow-up is a short campaign number, allocated like case numbers.
- ☐ **Small leftovers**: `related_cases` titles equal the case id
  (`chat_tools/cases.py`); live case titles from `agents/pipeline.py` still use an em
  dash separator (switch to " · "); the shell user chip shows a saved display name
  only after a reload; four test fixtures (three webui, one backend:
  `backend/tests/test_reports_routes.py`) carry the old Demo source names.
- **Never** (product decisions, not backlog): model-written starters, starters that act,
  starters that fill the composer with case or log values, a scrolling suggestion feed,
  and training on clicks.

**I. Round-14 deferred items (see `docs/research/2026-10-round14/SPEC.md` §10 and §11.3):**

- ☐ **CACAO v2.0 runbook export and import** (D42): Markdown export ships; CACAO JSON waits.
- ☐ **Streaming the audit log to a SIEM** (D7): CEF or LEEF over syslog and scheduled audit
  exports; today an audit export is a CSV or JSON Lines job of at most 100,000 rows.
- ☐ **"Draft a runbook from this closed case"** (D40).
- ☐ **Built-in runbooks for denial of service, vulnerability disclosure and cryptomining**
  (D37): the library holds 12 this round.
- ☐ **"Set as my landing page"** (D14) and **organisation-published shared dashboards**
  (`CustomizationConfig.default_dashboards` stays dormant).
- ☐ **Row-level scope inside aggregates** (D16): with `can_object()` scope on, case-derived
  board panels, the breakdown, runbook metrics and match preview are hidden rather than scoped.
- ☐ **Next release: remove the one-release compatibility surface** (D44): the read-only legacy
  KV namespaces `playbooks` and `runbooks`, the `GET /api/playbooks*` and `?shape=v1` read
  aliases, the `410 runbooks_moved` write routes and `POST /api/cases/{id}/run-playbook`; the
  permission alias mapping, the retired config keys and the other accepted identifiers in the
  AGENTS.md naming contract stay until a separately versioned migration.
- ☐ **A real shadow mode for detection and case automation rules**: a wire flag on the rule
  definition and the automation rules, and pipeline support that evaluates without creating
  cases or acting; the Console offers Enabled and Disabled only.
- ☐ **Rule display names for Auto-tuning**: the tuning API carries only `rule_id`, so the page
  shows the id.
- ☐ **Case activity writers record plain summaries**: threshold automation, pipeline decision
  rows, router, investigator, formatter and feedback still record raw summaries that the
  Console words.
- ☐ **`scale_max` per source in the `GET /api/logs` envelope**, so the Logs sheet stops reading
  it from `GET /api/sources`.
- ☐ **Audit log follow-ups**: a `qv.<id>` (or multi-value) event filter for the full quick
  views; a `session_ref` filter for "The sign-in that started this session"; `case_label` on
  audit records so the list shows case numbers; a facet endpoint for exact actor counts; a
  `build` filter; source, surface, actor kind and order as deep-link keys; a server-minted
  write id that pairs an action row with its failure row; a server-side anchor for the export
  count; `audit_view_dropped` and `audit_identity_dropped` in `/api/diagnostics/health`; the
  lazy first-seen session row as `session.created`; strict KV writes for the dashboard, price
  overlay and custom model stores so their failure rows can be written; reducing every `*_url`
  value in `changes`; the three mapping calls on `RealESClient`, so an upgraded
  Elasticsearch audit index gains the Round 14 mapping without the operator step; and
  `AccessDenialRecorder.unrecorded` and `dropped` in `/api/diagnostics/health` (FX7f).
- ☐ **Rule sheet and Logs follow-ups**: widen the Round 12 `rule` entity grammar so Ask AI is
  offered for rule names with spaces or other scripts (still fenced); data-stream-aware IGNORE
  feed attribution; band push events on the canonical scale in the ingest noise counters; a
  severity payload on chart blocks; a `from`/`to` window on the Cases page so severity levels
  link to Cases for day-aligned chat windows; Overview top signatures grouped by rule.
- ☐ **Dashboard follow-ups**: a `zoom` switch on the chat chart kit so board charts drop the
  "Drag across the chart to zoom" hint; hourly buckets on a 24-hour board chart; a busy state
  on the board refresh control; a `tz` field on the breakdown so captions name the zone; a
  `badge` slot on `PageHeader` so a board's badge sits right after its name. (Closed: the
  history guard, so unsaved board edits survive browser Back and Forward, shipped in Round 16
  as the B44 fix; Back, Forward or a typed address now asks first, as in-app navigation does.)
- ☐ **Runbook follow-ups**: show a version's editors before Publish (separation of duties);
  a reader-facing last public change that includes retire and restore; keep deferred real-case
  attachments across a restart while Demo Mode is on, and defer a real case's `run_playbook`
  attachment too; a `created_by` on Case tasks; matching rows for the Demo-only capability
  cases (`demo_noisy_scanner`, `demo_impossible_travel`) and a seeded run for the data
  exfiltration storyline.
- ☐ **Automation target display for viewers without `runbooks:manage`**:
  `RunbookLibrary.migrated_procedures` is filtered to what the viewer can see, so a retired
  bundled id whose migrated runbook is a hidden Draft falls through to the built-in map and the
  Console says the rule attaches while the server skips it; expose the map's target state without
  the Draft text.
- ☐ **Grant blocks keep their version stamp on a downgrade save**, so the once-only
  `runbooks:publish` grant rule never runs twice on a block an older build saved without it.
- ☑ **Re-investigation keeps person-made case state**: Round 15 (SPEC D6.10) carries the
  owner, comments, grades, status history, acknowledgement, status reason, sent
  notifications and a standing analyst disposition, from the stored case read again just
  before the rebuild. Round 16 (B09) also carries the link fields (`related_case_ids`,
  `cross_source_cluster_id`, `source_breakdown`) and `automation_actions`, and
  `link_cross_source` re-reads each case under its signature lock before it saves them. The
  campaign note is closed: campaigns are stored as `Campaign` objects and nothing writes a
  `campaign_id` on the case, so there is nothing to carry.
- ☐ **Console follow-ups**: the Low severity hue separated from the link blue (with
  `chat/report/export/report-tokens.ts`, which mirrors it); a dot for the notification bell's
  health mark and a neutral Demo mode pill (§4.8.1); Inbox result actions as links; a browser
  test lane in CI for geometry.
- ☐ **Demo planner leftovers**: a deep investigation proposes an indicator lookup on log-derived
  IPs (the taint guard refuses it); conversation titles refuse rule ids with spaces; a
  zero-result knowledge answer reads "could not read any data"; `GET /api/runbooks` reads the
  migration marker twice.
- ☐ **Closing pass follow-ups (FX5, FX6)**: chat timing lookups (`chat_tools/metrics.py`
  `_lifecycle`) report MTTD, MTTA and MTTR but no dwell, which Analytics > Metrics shows; decide
  whether chat should answer dwell (FX5m). The NoiseFunnel hover state re-renders the whole
  funnel; memoise the heavy subtrees or move the highlight into a data attribute (FX5n). The
  rail's panel restyle is dominated by global selectors (`space-y-*`, `[&>*]` variants) in the
  shared stylesheet (FX5n); both are within the §4.8.3 budget today. Remove the unused
  `ActiveRiskIndex.tsx` (rendered nowhere since #99) and its test, or wire it back in. Send the
  rail preference flush with `keepalive` (`api.prefs.putUser`) once the entry has room (FX5n).
- ☐ **Audit log outcome follow-ups (FX6a, FX6e)**: per-run outcome counts beside `run_totals` in
  the page response (`routes_audit.py`, `models.py`, `types-audit.ts`), so a group shown in part
  reads its whole run before Load more; `outcome` and `actor_type` in the keyed rows' retry
  metadata (`audit/audit_log.py`, `stores/sql/repositories.py`), so proposal decisions, job
  transitions, storage applies, the replay spend row and update results carry an outcome; a
  decision on redacting a Basic or Digest credential shorter than 8 characters
  (`audit/changes.py`).
- ☐ **Product help and Demo routing follow-ups (FX5k, FX6c)**: a Logs export section or a
  retrieval rule so "How do I export logs to CSV?" stops citing the audit log export; a generic
  keyboard-shortcuts section; a section for ingesting CSV logs; Standup in the $0 answer to "How
  do I write a shift brief?"; Demo routes "What's a campaign?" to the campaign list while "What is
  a campaign?" gets the definition (`_DEFINITIONAL_RE` in `engine/demo_chat.py` takes no
  "what's a" form; a routing change with golden-set impact).
- ☐ **Small Console follow-ups (FX6f, FX6s, FX6t)**: drop the Overview's `bucketAxisLabel` (the
  Human vs AI chart dates its own ticks; only an unparseable bucket reads the label); check the
  other Radix Selects that pass `value={x || undefined}` (`Models.tsx`, `CaseManager.tsx`) for the
  uncontrolled-to-controlled warning FX6s fixed in Roles; name the auto-refresh select from the
  words it shows ("5 sec"), as the time range trigger now is.
- ☐ **Second acceptance follow-ups (FX7)**: a second chip click while an Applies when picker is
  open (Radix DismissableLayer, FX7a); role wording for lower-case initialisms and unassigned
  code points (FX7b, FX7c); a live focus trace of Case detail's Take action "Start runbook"
  (FX7c); a live re-measure of Case Manager's `GET /api/users` gate (FX7g).
- **Never** (product decisions, not backlog): executable response actions of any kind (the suite
  never acts on another system), and runbooks that close or escalate a case.

**J. Round-15 deferred items (see `docs/research/2026-11-round15/SPEC.md` §7 and the
known limitations):**

- ☐ **Audit push-down aggregation for Team activity**: an Elasticsearch composite and a SQL
  `GROUP BY` instead of the exact fold over at most 250,000 rows, which marks larger
  windows partial.
- ☐ **Shift-based day buckets for Team activity**: days are calendar days in the SLA time
  zone.
- ☐ **A full blind review**: hide the AI verdict across the whole case page while an
  auto-close review is pending; today only the review card holds it back.
- ☑ **Reinvestigating a closed case updates it in place** (Round 16 WP08): when an open case
  already holds its events, Reinvestigate answers `409 open_case_exists` with that case's id.
- ☐ **Lifecycle notifications honour `triggers.on_closed` and the risk floors.**
- ☐ **`first_response_at` written on the first human response.**
- ☐ **`case_activity` and `case_tasks` as opaque rows on Elasticsearch**, like the case
  thread.
- ☐ **`caseOutcome` for ordinary feedback labels**: the Console renders only review grades
  through the backend authority; an ordinary grade's label keeps the earlier rendering.
- ☐ **Server-side image re-encoding**: the server checks structure and strips metadata but
  never decodes or re-encodes pixels (no image library is added); the Console re-encodes
  before it uploads.
- ☐ **The bulk exclusion of agent-closed cases on the server**: today Case Manager and Cases
  leave them out of bulk Set status and Set disposition only among the cases the Console
  has loaded; the bulk API and jobs accept them.
- ☐ **The Review scope reads by projection**: `GET /api/cases?review=completed` reads up to
  2,000 whole cases per request before it filters and pages them.
- ☐ **A pick on a case reopened outside the review**: it stays pending and listed until the
  case is closed again; decide whether to settle or hide it.
- ☑ **A case a person closes while its investigation runs** (Round 16 D10): the run's result
  stays authoritative, the close dialogs say so before a person acts, a replaced close is
  recorded as a `case.close_replaced` audit row with an Inbox notice, and an automatic drain
  skips a candidate a person closed before its run started.
- ☐ **The in-app channel-list mute flaw in `notifications/dispatch.py::_inapp_route`**: a
  category's `channels` list names only the extra channels (the Inbox preferences never
  write `in_app`), so a person who adds email to a category loses its Inbox items. The
  auto-close review disagreement Inbox item already reads the list correctly.
- ☐ **Bulk Set disposition records who declared it**: bulk Set disposition in `Cases.tsx`
  does not send `disposition_declared` (it predates Round 15; found during the WP7 build).
- ☐ **The per-case review state reads less**: `GET /api/cases/{case_id}/review` loads the whole
  review ledger (up to 2,000 entries) on each open of an agent-closed case; cache it or read
  one entry.
- ☐ **Review scope follows status changes of unloaded rows**: it ignores `case.changed` for rows
  it has not loaded, so a ledger case hidden by a status filter joins only on the next
  `case.review` frame or Refresh.
- ☐ **Disagreement fan-outs across many cases**: since the cross-cutting review one reviewer
  sends at most one disagreement Inbox fan-out per unsampled case, but nothing bounds a
  reviewer's fan-outs across many cases, and the `case.review` frame goes out on every review;
  decide whether a per-reviewer bound, or frames only for ledger cases, are wanted.
- ☐ **Case Manager queue status at 360 px**: a Critical row with an owner can cut its status
  word ("Escala…") at the default queue width; the full text is in the row's accessible
  name.
- ☐ **Person sheet Per day table on a phone**: at 390 px it scrolls sideways with no sticky
  Day column and no edge fade, so the cut column ends hard at the box edge.
- ☐ **Primary entity shown twice**: in the Overview's Key entities and in the facts rail's
  Source section.
- ☐ **Leftovers**: `RunbookProgressChip` and `useRunbookProgressMap` have no production use
  since the queue rows dropped the runbook chip; `TraceTimeline` keeps a second layout and
  `CaseChat` an always-true `caseManager` prop; the Demo runbook step rows carry no
  `changes`, so Demo Team activity counts no runbook steps; the Vite dev proxy answers 500
  instead of 413 for an upload body over 3 MiB (development only); the setup wizard's
  Keys-step sentence "Add at least one provider for live reasoning" overlaps the new
  key-mismatch state; the review route takes its request id from the middleware and does not
  mint one when the middleware is missing, as `audited_write` does; `tests/test_sessions.py`
  fails after `tests/test_mfa_mandate_and_user_fields.py` resets the event loop (test order
  only, it passes alone and in the default order); em dashes remain
  in `docs/development/ui-standard.md` outside the Case Manager part, `docs/USAGE.md` and
  `webui/src/soc/router.tsx` outside the case block.
- **Never** (product decisions, not backlog): a ranking, leaderboard, "top performer" or
  composite productivity score on Team activity; a review that changes a case by itself; a
  screenshot, caption or team count in a prompt.

**K. Round-16 backlog (see `docs/research/2026-11-round16/SPEC.md` §7, ranked by value for a
free agentic SOC, and §8.3 for the known limitations):**

- ☐ **1. A free local-model path from install to the first verdict** (high, M).
- ☐ **2. One-command install**, `doctor`, measured resource figures, a lite SQLite profile, a
  container demo and a devcontainer (high, M).
- ☐ **3. Source presets for the free stacks** (Elastic Security alerts, Security Onion,
  OpenSearch Security Analytics, Graylog, Wazuh push, Suricata EVE, Zeek, osquery), the Wazuh
  Integrator push script, an inverted severity ladder, and a "free SOC stack in an afternoon"
  guide (high, M).
- ☐ **4. Restart-safe per-source secrets**: forward `CONNECTOR_SECRETS` from the bundled
  Compose file with a missing-secret banner, bind each environment key to an address as saved keys are (Round 19
  binds them to a source id only), move the other connector secret fields an API client sends
  in a config into the secret tier, then opt-in sealed KV persistence after a security review
  (high, S then M).
- ☐ **5. No-loss push**: answer HTTP push before investigating, then a durable push receipt with
  a dead-letter ring (high, M then L).
- ☐ **6. Teach the agent from a close**: pending, scoped, expiring memory with origin case and
  usage counts, plus per-step and per-summary feedback (high, M).
- ☐ **7. Offline threat intel**: MISP warninglists, public MISP feeds, TAXII 2.1 and OpenCTI, and
  a MISP server, into a bounded KV IOC store (high, M to L).
- ☐ **8. Hand-off to DFIR-IRIS (and TheHive)**, plus a STIX 2.1 case export (high, M).
- ☐ **9. Ask AI beside the evidence**: case chat in the inspector, which brings the case tabs
  back to five (medium to high, M to L).
- ☐ **10. Sigma**: metadata import with DRL attribution, then a matcher, with a precompiled rule
  catalog first (medium to high, M then L).
- ☐ **11. Approval-gated response actions and a per-case Resolution Center**, with a separate
  write credential and never model-driven (high, L).
- ☐ **12. A read-only MCP server and scoped, revocable API keys** (resolve the C versus G
  contradiction in this file first) (medium to high, L).
- ☐ **13. New pull connectors**: Splunk, then Microsoft Graph `alerts_v2`, then CrowdStrike (high
  for adoption, M each).
- ☐ **14. SQL queue projection and filter push-down** (0.65 to 2.5 s per filtered view at 20,000
  cases today) (medium to high, M).
- ☐ **15. A global pause and resume of AI investigations**; autonomy per rule with an optional
  settle delay; stopping one run (medium, S to M).
- ☐ **16. Field anonymization before the model**, with a reversible per-investigation map (high
  for regulated users, M to L).
- ☐ **17. A push-source evidence snapshot in KV**, bounded and with a retention setting, so a
  push-source case's events stay readable (medium, L).
- ☐ **18. Observability export** (Prometheus text, JSON logs, optional OTEL) and a one-command
  backup and restore (medium to high, S to M each).
- ☐ **19. An attack storyline on campaigns**; CVE context (CISA KEV, EPSS); a model leaderboard
  from replay; scheduled digests and ticketing; a PDF case report (medium, M each, PDF S).
- ☐ **20. Community runbook packs**, a Cortex bridge provider, passkeys, administrator
  announcements in Communication (medium, M to L).
- ☐ **21. Platform depth**: versioned SQL migrations, a multi-replica leader lease (including the
  investigation registry), cross-process signature claims, SBOM attestation (medium now, high at
  scale, M to L).
- ☐ **22. Install history and server eligibility for What's new** (`release_history` KV), only if
  the creation stamp proves insufficient (low, S to M).
- ☐ **23. Member event ids in the clustering diagram for `sources:read` holders**: decide whether
  to reverse the earlier #9 decision (low, S).
- ☐ **24. Explainability follow-ups**: Standup urgency terms, campaign entity links, the anomaly
  detection signal on anomaly-born cases (low to medium, M).
- ☐ **25. Stretch items not taken**: HTTP push answered before investigating, the audit `run_id`
  filter and deep link, condense on scroll (medium, S to M).
- ☐ **Round 16 leftovers**: a Demo asset map so seeded user and host cases carry asset impact
  (it moves 20 of 42 seeded risk scores, so it needs new Demo pins and screenshots); mapping a
  single sign-on group to a custom role (0.2.0 accepts built-in roles only); the I key on the
  case page; the OpenAI Batch provider's `/v1` join (latent, the provider only gets the default
  host today).
- **Never** (product decisions, not backlog): model-written lessons placed in trusted context;
  autonomous response by default; browser recording of analysts; vendor-style headline accuracy
  figures; per-alert pricing logic.

**L. Threat hunting, investigator log access and the daily event review** (Round 18 backlog,
re-sequenced in Round 19; see `docs/research/2026-12-round18/hunting/PLAN.md` and
`docs/research/2026-12-round19/hunting/PLAN.md`, whose Part G lists the tests of each item; sizes S
up to a day, M two to four days, L five to eight). About 65 person-days to the end of stage 4 for
two engineers; investigator log access comes first, as the operator asked. The January item
"Scheduled hunts as background jobs inside the budget" is replaced by REV-01 to REV-05.

Stage 1, foundations (about 8 person-days):

- ☑ **HUNT-04. One shared field filter grammar** (S, after the Round 18 log querying; built in
  Round 19 by EVT as `connectors/filter_grammar.py`): `where` on a fixed ECS allowlist checked
  against field capabilities, values bound and never concatenated, compiled on Elastic, OpenSearch
  and Wazuh. Chat and investigator adoption moves to HUNT-05.
- ☑ **HUNT-01. Use-case catalog** (S; built in Round 20 by HUNT, `backend/app/hunts/catalog.py` and
  `usecases/`: 9 of the 18 use cases tested, 9 still drafts): a TOML schema, a validator and all 18
  use cases as drafts; the validator rejects bad ATT&CK ids and fields; an offline test.
- ☑ **HUNT-02. Evaluation corpus builder** (M, after HUNT-01; built in Round 20 by HUNT,
  `engine/hunt_eval/corpus.py` with the canaries and 124 investigator scenarios): a baseline,
  injected storylines, decoys, a ground-truth manifest and data-gap variants; the same seed gives
  the same hash, at most 60,000 documents, loaded behind the real Elastic connector, Demo output
  unchanged. Round 19 adds canaries for the daily review and at least 100 case scenarios for
  investigator log access (other source, other role, older than 24 hours, aged out, rule-grouped,
  injection rows).
- ☑ **HUNT-10. Fake Elasticsearch sampling support** (M; built in Round 20 by HUNT,
  `es/fake_sampling.py`; strict mode is opt-in, `InMemoryESClient(strict=True)`, not opt-out):
  `_index` and `_id` composite and terms sources, `random_score` with seed and `_seq_no`,
  `top_hits` sub-aggregations, `random_sampler`, `sum`, an injectable clock, timed-out and
  shard-failure injection, in one helper module; any unimplemented aggregation or query key raises
  (opt-out for old tests).
- ☑ **PUSH-01. Event logs by push** (S; built in Round 20 by HUNT,
  `docs/sources/event-logs-by-push.md` and the readiness sentences): the "forward event logs to
  Elasticsearch and add it as a pull source" guide (OpenSearch once it can be read), readiness
  wording for the 500-event ring, known limitation (D20).

Stage 2, investigator log access v2 (about 17 person-days, first for the second engineer):

- ☑ **INV-03. Shared per-source read limiter** (M; built in Round 20 by LOGS,
  `engine/source_read_limiter.py`, per process): chat, then investigations, then the daily
  review; chat keeps 30% of the refill when it waits, the review at most 20% and never while an
  investigation waits; per-class counters. Acceptance: under a saturating investigator load chat
  keeps at least 30% of a source's reads.
- ☑ **INV-01. Adapter** (L, after INV-03; built in Round 20 by LOGS, `agents/investigator_logs.py`,
  `v1` stays the default): the chat log tools and `surrounding_events` for the investigator through
  `build_pipeline_tool_context` on every stack, the code opening read after the router (entity,
  host and user; rule clusters by `log_stats`), the case window and the 24 h, 7 d, 30 d ladder with
  reasons, `caps.max_log_reads_per_investigation` (12) and v2's own tool-call, token and time caps,
  the `before_send` audit hook, `es_query` narrowed to ids, `enrich` on an allowlist, related cases
  without verdicts, the anchored multi-source resolver for trials and replay, behind
  `investigator_logs.mode = "v1"` by default. Acceptance: reads never exceed the cap, every read
  has its `ES_QUERY` row before it is sent, and with `mode = "v1"` prompts, tools and audit rows
  are byte-identical to today.
- ☑ **INV-02. Grounded queries and cross-source evidence** (M, after INV-01; built in Round 20 by
  LOGS, with `GET /api/cases/{case_id}/investigation-reads`): grounded ids are the members plus
  what the reads returned, ungrounded citations dropped and counted, `event_refs` and `queries` on
  evidence items with the cases mapping extension, `reproduce_query` from the reads' renderings,
  the read list on the AI investigation tab, View event per ref on its own source; grammar strings
  after HUNT-05. Acceptance: no kept citation outside the grounded set over the corpus, and every
  ref resolves or reads `aged_out` or `source_unavailable`.
- ☑ **INV-05. The live comparison (mode trial)** (M, after INV-01; built in Round 20 by LOGS,
  `engine/investigator_mode_trial.py` and `/api/investigator-logs/comparison`): v2 as the separate
  investigation on sampled v1 cases on the Round 17 trial machinery, compared with people's
  classifications, blinded until closed. Acceptance: no live case written; the reading needs 100
  classified cases before it says anything but "Not enough evidence yet".
- ◐ **INV-04. Evaluation and the default** (M, after HUNT-02, HUNT-08, INV-02 and INV-05;
  partly built in Round 20 by LOGS: the offline corpus lane, `engine/investigator_eval.py`, and the
  measured token default; the replay arms are cut (LOGS-D32), the live benchmark is a stage 5
  item, and the default stays `v1` (LOGS-D2), so the migration marker
  `investigator_logs.mode_version` stays 0): the corpus lane on the `benchmark` surface, the
  replay arms with token and time caps net of the noise floor, the non-inferiority release rule
  with minimum sizes, the measured token and time defaults, and `investigator_logs_version` if v2
  becomes the default. Acceptance: below a minimum the result
  reads "Not enough evidence yet", never a pass.

Stage 3, primitives and the hunt library (about 17 person-days):

- ☑ **HUNT-03. The hunt protocol in the chat system prompt** (M; built in Round 20 by HUNT,
  with the six promptbooks in the prompt library): ABLE, a data check, four
  outcomes, pivots, richer Hunt report sections, six hunt promptbooks and starters, Demo
  answers at $0; pinned transcripts updated in the same change.
- ☑ **HUNT-05. `hunt_analyze`** (M, after HUNT-02, HUNT-04 and HUNT-10; built in Round 20 by
  HUNT, `engine/hunt_primitives.py`, with `sample`): `distinct`, `sequence`,
  `first_seen` and `rare` on `composite`; finds the expected entities of the December use
  cases and ignores their decoys; "at least" when capped; one audit row per call with the
  native query. Round 19 adds `sample`, the bounded history read (the window's values only) and the
  grammar adopted by chat and the investigator under `FieldPolicy.MODEL`.
- ☑ **HUNT-06. Hunt library v1** (M, after HUNT-05; built in Round 20 by HUNT,
  `backend/app/hunts/library/`): the format, a validator, six built-in
  hunts, `hunt_library` and `run_hunt`, ES|QL text rendered for copy; readiness per source;
  no third-party hunt text vendored.
- ☑ **HUNT-07. The hunt outcome in the answer header** (S, after HUNT-06; built in Round 20 by
  HUNT, `agents/chat_hunt.py`): state, findings as
  artifact refs and data gaps, validated by the engine; unknown refs dropped; four states.
- ☑ **HUNT-08. A CI tool gate and a scripted planner over the corpus** (M, after HUNT-02, HUNT-06
  and HUNT-07; built in Round 20 by HUNT, the Hunt evaluation gate lane): passes on the December
  use cases and HUC-18; a failure blocks merge.
- ☑ **HUNT-09. Help Center** (M, after HUNT-06 to HUNT-08; built in Round 20 by HUNT, the
  What's new entry by REL): threat hunting in chat, a
  generated use-case page (`--check`), the hunt library, the evaluation harness, the chat docs,
  the knowledge corpus and a What's new entry with screenshots.

Stage 4, the daily event review at $0 (about 23 person-days, off by default, D22):

- ☑ **REV-01. Schedule** (M, after INV-03; built in Round 20 by HUNT,
  `engine/hunt_schedule.py`): `hunting` settings (no identity), the `hunts` KV
  `schedule` document with owner, generation, state and the day ring, the wall-clock loop in
  `SlaPolicy.timezone`, the strict-CAS day claim, the states table with repair on start, catch-up
  and missed rules, the enable route with fresh sign-in and the role floor, `409 hunting_moved`,
  `hunts:read`, `hunts:run`, `hunts:manage`, the health rows. Acceptance: one run per local day with
  two replicas racing, across both daylight-saving changes.
- ☑ **REV-02. The run** (M, after REV-01, HUNT-05 and HUNT-06; built in Round 20 by HUNT,
  `engine/hunt_run.py`): the `hunt_run` job kind with one
  item per slot, the read plan with per-slot reservations, indicators, first-seen, rare and two
  library hunts, read, time and breaker caps, `ES_QUERY` rows before each read, reports of
  references and aggregates in `hunts`, notifications, Demo reports over the Demo events corpus.
  Acceptance: a run never passes `max_reads_per_run`, and a worst-case report stays under 256 KiB.
- ☑ **REV-03. Random event review and the telemetry check** (M, after REV-02; built in Round 20
  by HUNT, `engine/hunt_review.py`): strata, power
  allocation per run, the seeded draw, code scoring, lead identity across runs, fill-rate findings.
  Acceptance: canary recall at least the provisional targets over 50 seeds on the corpus.
- ☑ **REV-04. Hunts page and enable flow** (L, after REV-02; built in Round 20 by HUNT,
  `webui/src/soc/hunts/**`): Reports, Leads, Schedule, Metrics,
  Explain, Run now, one-click enable after a passing source test, every state with its copy,
  keyboard bulk grading, the phone layout, Inbox and channel digest, Standup line, Help Center,
  What's new. Acceptance: the list in plan B.11 (axe 0 in both themes, smoothness budgets, entry
  chunk within budget).
- ☑ **REV-05. Leads** (M, after REV-04; built in Round 20 by HUNT, `engine/hunt_leads.py`): grades,
  the seeded review sample, precision with a Wilson interval from 30, Promote to a case held for a
  person, Investigate without waiting, Mark benign with expiry. Acceptance: a promoted case is
  never forwarded, drained or closed by a later cluster for its signature.

Stage 5, the agent in the review (after stage 4, INV-04 and HUNT-08):

- ☑ **REV-08. Lead triage by the investigator** (M; built in Round 20 by HUNT,
  `engine/hunt_triage.py`, off by default): the top 3 leads each get one v2
  investigation in lead mode that writes a note and grounded refs to the report; never a case,
  never `decide()`; on the `hunt` surface inside the run's caps; off by default. Acceptance: the
  injection rows have no effect on any lead.
- ☐ **REV-06. Narrative and lead ranking** (M): one call on the `hunt` surface inside the budget,
  per-run and daily caps, 80% daily and monthly headroom, HUC-18-style injection tests; off by
  default. Acceptance: output can only choose one of three labels for a lead group.
- ☐ **REV-07. Intel-triggered sweeps and several schedules** (M).
- ☐ The `beacon`, `stack` and `outlier` primitives with HUC-05, 06, 12, 13 and 17 (M), then as
  review slots (M).
- ☐ The live benchmark job and the first baseline run (L).
- ☐ A hunt answer block with Open investigation and Draft detection rule (M).
- ☐ ES|QL execution with a real Elasticsearch 8.19 CI lane (L); also proves `top_hits` under
  `composite` with a random score.
- ☐ Saved hunts and bookmarks on the `hunts` namespace (M, was L: REV-01 to REV-05 build the
  store, the page and the permissions).
- ☐ Sigma hunting import (M).
- ☐ A lab run with Atomic Red Team or Caldera for five to eight techniques per quarter (M).
- ☐ Test the 9 draft hunt use cases (HUC catalogue) and mark them tested (M).
- ☐ Read OpenSearch and Wazuh sources for hunting after a probe on each (M; the review and the
  hunt tools read Elasticsearch and push sources only today).
- ☐ Investigator log access v2 as the default, once the live comparison reads **Reading all
  sources ahead** on a real deployment and the live benchmark passes (S, after INV-04).
- ☐ A read limit shared across replicas (M; today it is per process, ROADMAP K item 21).
- ☐ Self-host the Help Center's diagram renderer (S; three pages load Mermaid from a public
  script host).

Stage 6, entity activity (D14 follow-up; the one home for EVR's entity activity and candidate
expiry requests):

- ☐ **ACT-01. Measure event activity on a pilot** (S, after EVR): the gate in the plan's Part D,
  or an expiry decision for untouched event activity.
- ☐ **ACT-02. Activity digest instead of event-born candidate cases** (L, only if ACT-01 passes
  and the `AGENTS.md` change is approved): the `entity_activity` namespace, opt-in per deployment.

Round 18 follow-ups:

- ☐ **A real Elasticsearch 8.19 CI lane** for the entity clauses (today golden bodies and the
  in-memory client prove them; a digest-pinned image could not be pulled from the build
  sandbox) (M).
- ☐ **Row-level scope on related-case lists**: the triage `related` read, chat's related
  cases, `GET /api/cases` and a case's `related_case_ids`, scoped together when row-level
  data scope is finished (M).
- ☐ **Wrapped Help Center breadcrumbs from before Round 18** in
  `docs/administration/authentication.md`, `docs/administration/customization.md`,
  `docs/automation/auto-close-review.md` and `docs/automation/tuning-baselines.md`, which lose
  their Console link in the knowledge corpus, and **a warning in
  `scripts/build_app_knowledge.py`** for a bold breadcrumb that never matches (S).
- ☐ **The palette Recent row for a case** opens the Cases list, not the case (`pushRecent`
  stores the page without the case id) (S).
- ☐ Smaller UI items from the sweep: the palette's stale case hits during its debounce,
  forced-colours outlines on every menu row, the panel-link arrow on the Analytics router
  links, Undetermined and Needs human in dark (S each).
- ☐ Demo cases investigated live cite their events, like the seeded ones (S).
- ☐ The deferred Summary event digest on the case (`event_digest`, an additive mapping) so a
  case whose events aged out still draws its window and scope (M).

Round 19 follow-ups (from the packages' reports and known limitations; see
`docs/releases/known-limitations.md`, Version 0.2.1):

- ☐ **Runbook trials** (TRIAL): a holdback that keeps measuring a published version on a share
  of cases (M); step adherence phase 2, the step itself rather than the tool kind a Lookup step
  names (M, needs an investigator output change and its own evaluation); a per-arm reasoning
  summary on each record (M); a gateway-stamped `run_id` on `UsageDoc` to replace the live
  arm's ledger join by surface, roles and time window (M); typed deep links for runbook views
  and trial sections (S).
- ☐ **Sources** (SRC): a read path for OpenSearch and the Wazuh indexer (basic auth, the
  product check, the media type) (M); Test connection C19 (a correlation and routing preview
  over the samples, on EVR's `simulate_routing`) and C20 (an estimate of investigations and
  their cost) (M); queue, broker and object-store round-trip tests (M); source-health
  notifications for Silent, Error and key findings (S); AI spend per source (M); a probe run
  of `scripts/probe_source_test.py` against a real 8.19 cluster and OpenSearch (maintainer
  action).
- ☐ **Events routing** (EVR): an estimate in the events share so runs in progress cannot
  overshoot it (S); batched baseline writes (S); per-feed routing overrides (M); a compact row
  projection for the case list (S); chat's status-group breakdown, the **Top detection
  rules** table's **Open now** and the rule sheet's **Still open** leaving open Event activity
  out, as the other open figures do (S); the module decision carried on the case (rule
  provenance), so a feed's own rule field is seen (S). The Overview **Open cases** number
  without Event activity is done (the integration review), and so are chat's `case_stats`
  open figures, chat's open case search (its rows and figures) and the dashboards' open case
  breakdown charts (its leftovers).
  Entity activity records and candidate expiry are ACT-01 and ACT-02 above.
- ☐ **Logs explorer** (EVT): a point in time for late-indexed events (M); a windowed phone
  list (S); `rule_kind` on case event rows read from the log store (S). Rows with less markup
  are not needed: the 2,000-row scroll check passed on an idle machine (frame p95 16.8 ms,
  2026-12-14).
- ☐ **Interface** (UIX): Review and Inbox counts on the navigation rail (S); the window
  grammar on the `window_hours` endpoints, so Overview, Metrics, Cost, Agent effectiveness,
  Standup and dashboards take calendar ranges (M); an IANA zone option in `@/lib/time` (S);
  page-aware document titles (S); the Analytics configuration forms (Baseline, Campaigns,
  Auto-tuning policy) moved into Settings (M); a projecting case read for the Knowledge labels
  (S); the real mention notification naming the case by its number (S); the Runbooks library
  holding its place on a first load (CLS 0.095 to 0.106 against the every-page 0.1; the Chat
  start screen holds its place since Round 20 rebuilt the chat page) (S). Re-measuring the
  smoothness budgets on an idle machine is done (2026-12-14,
  `docs/research/2026-12-round19/ui/MEASURE.md`): the Sources route reads 84 to 90 ms and every
  Demo-column budget holds within run-to-run spread; at 2,000 cases the Cases and Standup cold
  loads read 382 to 498 ms against 400, partly the harness's interception (the compact row
  projection above is the product's share). The Round 20 closing measurement (2026-12-17,
  `docs/research/2026-12-round20/rel/AS-BUILT.md`) reads the same pages over on a slower
  machine, and Case Manager's 2,000-case cold load over its every-page 600 ms, where the
  Round 19 build reads about the same; at 2,000 cases the Cases route is ready about 24 ms
  later than on the Round 19 build (196 to 226 ms against 200), a second reason for the compact
  row projection.

**M. Round 21 follow-ups** (the 0.2.2 Testing candidate; see `docs/research/2026-12-round21/`,
`PLAN.md` section 5.11, `SIGNOFF.md`, `INT.md` and each package's `AS-BUILT.md`, and
`docs/releases/known-limitations.md`, Version 0.2.2; sizes as in L where a package gave one):

Runbook selection and runbooks (RBS, RBT, RBOVR):

- ☐ **Runbook selection after the G1 answer** (SIGNOFF I29, I40, W19, I104 and I105;
  `RBS/AS-BUILT.md` section 45, `INT.md` section 23; this line was **Before any method other than
  Rules ships**): the G1 question was answered by the user on 2026-12-30 ("Count G1 against Rules")
  and is done under SIGNOFF I104: G1 leaves out a graded method's guided pick on a must-not runbook
  when Rules guides the same scenario with the same runbook, G1 to G11 ran again on the tune split
  and both holdouts, and Weighted score and AI picks from a shortlist joined
  `RUNBOOK_SELECTION_AVAILABLE_MODES` (`9ec58062` to `d4e2feda`), with Rules first and still the
  default. That rule was set after the second holdout was read, against RBS-D25's rule that
  thresholds are fixed before results are seen, and the records that offer the two methods say so.
  Still open: a ruling on the built-in Scanning and reconnaissance runbook naming the generic rule
  id `suricata` (every method, Rules included, guides it on a Suricata callback alert, RS-057;
  dropping it changes what Rules picks, so it was not done in Round 21, W19); a further independent
  holdout, written as the second was, to check the rule set after the second was read; and Similar
  description's G10 on the second holdout (93.3% acceptable top 1 against Rules' 56.7% plus 40
  points), whose method change goes on the development splits only, frozen and hashed, before a
  holdout is read with no miss.
- ☐ **The G1 rationale in `gate.py` and its commit message** (`INT.md` section 23; NP-G1-V1-1, nit,
  a ROADMAP line under SIGNOFF I93, since it is wording in a code comment and a commit message, the
  built-in behaviour is the rule the user chose and no public page is affected): the module
  docstring of `backend/app/engine/runbook_selection_eval/gate.py` and `9ec58062` say the exempt
  pick "is one Rules makes too and the method cannot avoid it", which holds only when the must-not
  runbook is the scenario's only exact match, as on RS-057; `report()` compares Rules' guided
  runbook with the method's pick and never reads `exact_match_ids`, so a scenario with another
  acceptable exact match would be exempt too (on the real corpora RS-057 is the only exempt pick,
  with the single exact match `scanning-reconnaissance`, so no result changes). On the next pass of
  that file: "when it is the scenario's only exact match, as on RS-057", or drop "cannot avoid it".
- ☐ **Two Console comments on the offered methods** (`INT.md` section 23; NP-G1-V1-2, nit, a ROADMAP
  line under SIGNOFF I93, since they are source comments, not a public page or a record the ruling
  names, and no built-in behaviour is wrong): the `UNAVAILABLE_REASON` docstring in
  `webui/src/soc/runbooks/selection/method-words.ts` and the `SELECTION_METHODS_AVAILABLE_FALLBACK`
  comment in `webui/src/soc/runbooks/selection/config.ts` say Weighted score and AI picks pass every
  gate without saying that the G1 rule letting them pass was set after the second holdout was read,
  which `config.py` and the `gate.py` docstring do say. On the next pass: add "(G1 leaves out the
  pick Rules makes too, a rule set after the second holdout was read)" to both.
- ☐ **The order guard of `test_gate_holdout2`** (`INT.md` section 23; NP-G1-V1-3, nit, a ROADMAP
  line under SIGNOFF I93, since it is a limit of a test guard and today's tuple is correct): SIGNOFF
  I104 says methods join in `METHODS` order "as `test_gate_holdout2` already requires", but that
  test checks only membership and that Rules is first; with the tuple `("rules", "ai_shortlist",
  "scored")` it still passes, and only the exact tuple in
  `test_this_release_offers_weighted_score_and_ai_picks` and the Console method-words case hold the
  order. On the next pass: assert in `test_gate_holdout2` that `RUNBOOK_SELECTION_AVAILABLE_MODES`
  equals its methods in `gate.METHODS` order.
- ☐ **The Settings help line about trials in Demo Mode** (`INT.md` section 23; NP-G1-V2-2, low, a
  ROADMAP line under SIGNOFF I93, since SIGNOFF I4 set this wording, no built-in behaviour is wrong
  and no public page or record is untrue): now that another method can be chosen,
  `SelectionCards.tsx` shows `CONTROL_HELP_TRIALS` ("Saving a different method ends running runbook
  trials.") beside the Demo notice in Demo Mode, where `apply_demo_selection_mode` holds the method
  for the Demo session and ends no trial. On the next pass: in Demo Mode drop that sentence or say a
  Demo save ends no trial, keep the Demo notice and update the I4 Console cases.
- ☐ **The trials-affected refusal sentence** (`INT.md` section 23; NP-G1-V2-3, nit, a ROADMAP line
  under SIGNOFF I93, since it is an API error message's wording, true and with no behaviour or
  security effect): with three methods offered, the `422 runbook_selection_method_unavailable` of
  `GET /api/runbook-selection/trials-affected` joins the labels with "or" between every name
  ("Choose a method available in this release: Rules or Weighted score or AI picks from a
  shortlist."), reachable only by a client asking about `similar`. On the next pass of
  `backend/app/api/routes_runbook_selection.py`: commas and a final "or", as `_choices()` in
  `runbook_selection_settings.py` already joins them.
- ☐ **The hidden-field sentences on the Runbooks page** (`INT.md` section 23; NP-G1-V3-3, nit, a
  ROADMAP line under SIGNOFF I93, since it is wording that is off only after an unsaved
  edit-then-switch, the leading clause "as the page holds them, saved or not" already describes
  Compare correctly and nothing touches security): `docs/intelligence/runbooks.md` says a field the
  page does not show "keeps its stored value ..., and Compare methods uses it" and, under Compare
  methods, "(a field the page does not show reads its stored value)", but a field edited under one
  method and then hidden by choosing another keeps the unsaved edit, which Compare and a later save
  use (`CompareMethodsSheet` gets `{ ...storedSelectionBlock(prefs), ...sel }`, both from the
  working values). On the next pass: say the hidden field keeps the value the page holds, or drop
  the parenthetical.
- ☐ **The method-change confirm and AI picks' model call** (`INT.md` section 23.13;
  NP-G1-REC-2, low, the I104 builder's open question for the orchestrator, a ROADMAP line under
  SIGNOFF I93 and I105, since it is Console wording, the card's chips already say it, no built-in
  behaviour is wrong, no public page is untrue and nothing touches security): the confirm a change
  of method asks for (`CONFIRM_TITLE`, `confirmLead`, `CONFIRM_UNREADABLE` and `CONFIRM_ACTION` in
  `webui/src/soc/runbooks/selection/method-words.ts`) speaks only of the running trials a save
  ends, and only the AI picks card's chips (`CARD_CHIPS.ai_shortlist`, "A model call on close
  calls" and "In the daily AI budget") say that the method may call a model. On the next pass of
  that file: give the confirm one sentence when the target is AI picks from a shortlist, saying it
  may make a model call through the one gateway inside the daily AI budget, with a Console case.
- ☐ **Method E** and the **live comparison of methods** on the trial machinery (the reserved
  `@runbook-selection` comparison, L); dense similarity for Similar description; asking the AI
  from the case's Compare view.
- ☐ **Overrides** (RBOVR, research only this round): phase 0, the override telemetry; phase 1,
  Replace runbook with the override ledger and a blind "which runbook fits?" review sample; phase
  2, a selection observer with `runbook_selection` proposals; phase 3, optional, a bounded
  preference prior within a tier. Never approach E, a contextual bandit. The selection record
  already carries `selection_method` and `alternatives` in the shape the ledger needs.
- ☐ **Start a runbook's trial version by hand** (RBT F2: off by default, publishers only, the
  case left out of the trial's figures).
- ☐ A narrow **AI assists the run**; observed events in runbook AI prompts (B4); hardened
  built-in runbook wording with version bumps and a measured replay (B7).
- ☐ **Selection performance** (SIGNOFF I39): `gc.freeze()` after start-up, so the full garbage
  collections that read as the 100 to 194 ms event loop pause during a 500 case preview skip the
  objects made at start-up; compiled forms kept only for content seen twice, for definition
  churn.

Sources, presets and ingestion (SRC, KGD, FIX):

- ☐ **The held presets** with their follow ups: a delimited parser (AWS VPC Flow Logs, PAN-OS
  CSV, Palo Alto Networks), an HTTP Event Collector alias path `/services/collector` (stock HEC
  senders, GitHub audit log streaming), an OTLP envelope, webhook verification (Okta), an ASA
  message ID parser, the Data Replicator message shape, a tenant check of the CrowdStrike SIEM
  Connector; then the preset wave 2 remainder, and native pull connectors after OpenSearch and the
  Wazuh indexer can be read.
- ☐ **Severity**: storing a push event's projected value, so a mapped value can read Informational
  (S20, integration ruling I1); a severity values editor in the Console; an ingest time notice when
  a push value is above its declared ceiling (review T3). The repair on load for a source holding
  both severity values and a ladder maximum (NP-1) is **withdrawn**: ruling I12 reads such a
  source by its severity values instead.
- ☐ **Event identity**: a lookup of open cases of the same source and rule for an event id already
  held, before a rule-grouped cluster of arrival-dated events opens a new case (review R2);
  `eventID` and other vendor ids as event identity; GuardDuty updates as new activity on a case;
  LEEF `devTime` and CEF `rt` forms without a zone; `event.code` in the global evidence fields
  (B6).
- ☐ **Presets as data**: re-verify every preset's vendor pages each release, with an age warning
  at 180 days like the key guides' (review T10); readable option labels for manifest selects; a
  server-side preset application for API clients if asked for; operator source icons; a legal
  review before any vendor screenshot reaches the Help Center.
- ☐ **Key guides**: guides for Kafka, AWS, Google Cloud and the other queues; the single sign-on
  guides and their callback crop; the OpenSearch and Wazuh guides once those can be read; the
  link checker in a scheduled job with egress; the GreyNoise key page address and the OpenAI
  restricted permission names checked by hand; a versioned migration of the queue consumer
  defaults that keeps committed offsets; escaping Markdown in Teams fact values and text; the
  frozen Compose comment on abuse.ch with the next updater base version.
- ☐ **Collection**: project union-read rows and rule breakdowns by the owning feed's mapping; a
  per-source "read this window again" action; attempt counts and a degraded Health reading for a
  step that fails on every attempt, with the verdict sentence naming the notes it holds; a
  reading of this server's clock against its sources' clocks; the record kind filter's indices by
  feed pattern in the audited query text; HUC-17 per-host silence (B2); an AD identity content
  pack (B9).
- ☑ **Source revisions** (SIGNOFF I41; `INT.md` sections 17.8 and 17.9): a source someone else
  demoted from primary kept its revision, so a stale list or page save made it primary again
  (NP-LIST-V1-1, major); a save with a revision for a source someone else deleted created it
  again; the Add flow's Save mappings sent a revision it had just read; the list's own save, then
  Make primary on the same row from a dialog opened before the reload, was refused as if someone
  else changed it (NP-LIST-V2-2); and the setup wizard carried 422 B of entry code against W1's
  0 B (NP-LIST-V2-1, major). DONE under SIGNOFF I47 to I51: every source a save demotes gets a
  fresh revision, answered as an additive `demoted`; a revision for a source that is not stored
  answers `409 source_changed` with an additive `removed: true` and never creates it again; Save
  mappings is built on the flow's own save, and its refusal alert comes into view and takes focus
  (NP-SRC-V1-1); the list patches its own saves and Make primary reads the row by id; the refusal
  path is a lazy chunk and the entry reads 310,493 B, inside I51's 160 B (`INT.md` section 18).
  The known limitation "A revision does not cover a source demoted or deleted elsewhere" is gone.
- ☑ **Source revisions left after I47 to I51** (`INT.md` section 18.10, `SRC/AS-BUILT.md` "I47
  to I51"): a Make primary confirmed while that row's own switch save is still in flight is built
  on the old revision, so the second of the viewer's two saves is refused and the toast blames
  someone else, with nothing overwritten (NP-SRC-V2-1, minor); an applied threshold tuning change
  writes a feed's `severity_floor` and keeps the source's revision, so a stale list or page save
  writes the old floor back; `PUT /api/settings` stamps no revision on the sources it writes (Round
  19 behaviour); and the setup wizard's own Add a source flow does not take `demoted` (practically
  unreachable, since it makes a source primary only when the list is empty). DONE under SIGNOFF
  I56 and I63 to I65: the row menu's Make primary is held while the row saves and a confirmation
  waits for the row's save in flight, every list save, a bulk action's among them, is built on the
  viewer's own earlier saves (NP-SRC-P7-V1-1); the tuner's floor writer and its rollback give the
  source a fresh `updated_at`; `PUT /api/settings` gives a fresh `updated_at` to each source whose
  content it changes and keeps an unchanged source's stored one; and the wizard's Add flow takes
  `demoted`, defensively (`INT.md` section 19, `SRC/AS-BUILT.md` "I56 and I63 to I65").
- ☑ **Source revisions left after I56 to I65, for a ruling** (`INT.md` section 19.10,
  `SRC/AS-BUILT.md`): Make primary on one row waits only for that row's own save, not for a save
  of the primary source it demotes, so when that earlier save reaches the server after the Make
  primary it is refused with a notice that blames another change, with nothing overwritten
  (NP-SRC-P7-V2-1, minor, predates the round; wait for all of the list's saves in flight, as a bulk
  action now does); the list's Enabled switch confirmed while a bulk action's save of that row is
  in flight is refused, never written over; the record of the viewer's own saves lives only while
  the list is open; and in the wizard a list read that started before the Add flow's save and lands
  after it puts a demoted row back at its old revision, so an Edit opened then is refused, never
  written over (not reachable through the real Add flow). DONE for NP-SRC-P7-V2-1 under SIGNOFF
  I72: Make primary waits for the row's own save and for every save in flight that leaves a source
  primary (the primary source's switch or bulk save, or another Make primary), not for an
  unrelated row's save, which can neither refuse Make primary nor be refused by it, and a bulk
  action waits right before each save and looks again (NP-SRC-P8-W2-1, NP-SRC-P8-V1-1; `INT.md`
  section 20, `SRC/AS-BUILT.md` "I72"). The other three items of this line stay open in the line
  below.
- ☑ **Source saves left after I72, for a ruling or an owner** (`INT.md` section 20.13,
  `SRC/AS-BUILT.md` "I72"): the list keeps one busy flag for every row, so a row action's `finally`
  turns back on the switch and Make primary item of another row still saving; in the I72 switch case
  that window opens every time, and a switch turned in it sends a save on the old revision, so one
  of the viewer's two saves is refused with the notice that blames someone else (NP-SRC-P8-V2-1,
  minor, predates I72; a busy flag per row, with a Console case); the primary source's Enabled
  switch turned while a Make primary on another row is in flight is built on the list's reading and
  refused, never written over, if it lands after (the switch does not wait); `canBePrimary` offers
  Make primary on a receiver a client outside the Console stored with ingest mode pull, which the
  server does not make primary (it answers 200 with `is_primary` false, and the Console warns "Only
  a pull source can be the primary source."), and narrowing it means editing `sources-primary.ts`;
  and, from the line above, the Enabled switch confirmed while a bulk action's save of that row is
  in flight, the record of the viewer's own saves living only while the list is open, and the
  wizard's list read that lands after the Add flow's save. DONE for NP-SRC-P8-V2-1 and the primary
  source's switch under SIGNOFF I79: the list holds the rows each action saves, one entry for each
  action and row, and an action releases only its own, so one row's action finishing no longer turns
  back on another row's switch or Make primary; a Make primary also holds the primary source it
  replaces (and one a Make primary it waited for left primary) from its confirmation until its own
  save settles (once it lands, the list holds the revision the demotion gave that source). DONE for
  `canBePrimary` under SIGNOFF I80: Make primary is offered only where the connector's manifest,
  when it lists ingest modes, lists pull, held for all 19 registered connectors by
  `test_round21_primary_manifest_rule.py` (`INT.md` section 21, `SRC/AS-BUILT.md` "I79 and I80").
  The other items of this line stay open in the line below.
- ☑ **Source saves left after I79 and I80, for a ruling or an owner** (`INT.md` section 21.12,
  `SRC/AS-BUILT.md` "I79 and I80"): the demoted primary is released when the Make primary's save
  settles, not when the whole action ends, since holding it to the end fails the existing I47 case
  (for a ruling); a manifest that lists no ingest modes falls back to the row's own mode, so a
  plugin receiver whose manifest lists none, stored with ingest mode pull, is still offered Make
  primary, and the server answers 200 with `is_primary` false and the list warns (whether a known
  manifest with no modes should read as not pull is for a ruling); the setup wizard's Data sources
  step keeps one `busyId`, so starting Make primary on a second row turns the first row's Make
  primary and its Remove guard back on while its save is in flight, and a second click there is sent
  on a stale revision and refused with the notice that blames someone else (NP-SRC-P9-V2-1, minor,
  predates I79; the list's per-row hold in the wizard, or every row's Make primary and Remove off
  while any Make primary runs, with a Console case); and, from the line above, the Enabled switch
  turned while a bulk action's save of that row is in flight (built on the list's reading and
  refused if it lands second, since the bulk action holds no rows, as ruled), the record of the
  viewer's own saves living only while the list is open, and the wizard's list read that lands after
  the Add flow's save. DONE for the I79 release point under SIGNOFF I87, which keeps it as built (by
  the release the list holds the demoted revision the save returned, so a save of that row is
  accepted); for the I80 fallback under SIGNOFF I88, which keeps it, since refusing would hide Make
  primary from a plugin pull connector that declares no modes, so the plugin receiver whose manifest
  lists none stays a recorded residual; and, in part, for NP-SRC-P9-V2-1 under SIGNOFF I89: while
  one Make primary saves on the setup wizard's Data sources step, every row's Make primary is
  disabled, as every row's Edit already was, so the busy flag never moves to another row and the
  saving row's Remove keeps waiting, while another row's Remove stays available as the Round 14 case
  pins (`1dfbac32`, with three Console cases that fail before; `INT.md` section 22,
  `SRC/AS-BUILT.md` "I87 to I89"). The verifier read I89 as partly done: a viewer who leaves the
  step and comes back while the save is in flight finds the controls on again (NP-SRC-P10-V1-1).
  That and the other items of this line stay open in the line below.
- ☑ **Source saves left after I87 to I89, for the orchestrator or an owner** (`INT.md` section 22,
  `SRC/AS-BUILT.md` "I87 to I89"): the setup wizard keeps its Make primary busy flag in the Data
  sources step's own state, the step unmounts when the viewer leaves it, and Back, Continue and the
  step list stay on while a Make primary runs, so a viewer who leaves the step and comes back while
  a save is in flight finds every row's Make primary on again and the saving row's Remove no longer
  waiting, and a second Make primary on that row is sent on the revision the first save is replacing
  and refused with the notice that blames someone else; `docs/USAGE.md`, `docs/sources/index.md` and
  `docs/getting-started/first-run.md` say the wizard runs one Make primary at a time, which is
  untrue on that path (NP-SRC-P10-V1-1, low, in `75c290fe` too; classed fix under SIGNOFF I93 as a
  wrong built-in behaviour and an untrue sentence on three public pages, for the orchestrator to
  decide: keep the Make primary in flight in `Wizard`, which stays mounted, or hold the step
  navigation while one runs, with a Console case that leaves the step and comes back, or else say
  "while you stay on the step" on the three pages); a plugin receiver whose manifest lists no ingest
  modes, stored with ingest mode pull, is still offered Make primary, and the server answers 200
  with `is_primary` false and the list warns, a residual SIGNOFF I88 records; and, from the line
  above, the Enabled switch turned while a bulk action's save of that row is in flight (built on the
  list's reading and refused if it lands second, as ruled), the record of the viewer's own saves
  living only while the list is open, and the wizard's list read that lands after the Add flow's
  save. DONE for NP-SRC-P10-V1-1 under SIGNOFF I94: the wizard, not its Data sources step, holds the
  Make primary in flight and passes it to the step, so a step left and opened again while a save
  runs still has every row's Make primary disabled and the saving row's Remove waiting, a click
  there sends nothing and the save that was refused with the notice that blames someone else is not
  sent (`295922bb`, with a fourth Console case that fails before; the entry chunk 60 B larger, which
  I94 accepts under W1; `INT.md` section 22.9, `SRC/AS-BUILT.md` "I94"). The verifier read I94 as
  partly done: closing or finishing the wizard while a save runs still drops the flag
  (NP-SRC-P11-V1-1), so the three pages' one at a time is still untrue on that path. That and the
  other items of this line stay open in the line below.
- ☑ **Source saves left after I94, for the orchestrator or an owner** (`INT.md` section 22.9,
  `SRC/AS-BUILT.md` "I94"): the setup wizard holds its Make primary in flight only while it is
  mounted, and its Close (on a wizard re-run from Settings) and its last step's **Apply changes** or
  **Launch** stay on while a Make primary runs, so closing or finishing the wizard during a save and
  running it again from Settings shows every row's Make primary and Edit on and the saving row's
  Remove not waiting; a second Make primary on that row is sent on the revision the first save is
  replacing and one of the two is refused with the notice that blames someone else, and even with no
  click the first save's list read refreshes the closed wizard, so the wizard run again keeps the
  list from before the save and its next Make primary is refused the same way; `docs/USAGE.md`,
  `docs/sources/index.md` and `docs/getting-started/first-run.md` say the wizard runs one Make
  primary at a time without a qualifier, untrue on that path (NP-SRC-P11-V1-1, low, the source
  verifier's id, classed fix under SIGNOFF I93 as a wrong built-in behaviour and an overstatement on
  three public pages; the documentation verifier found the same path as NP-SRC-V10-1 and classed it
  roadmap, as the wizard's counterpart of the Sources list's own-saves record below; for the
  orchestrator to decide: hold Close and **Apply changes** or **Launch** while a Make primary runs,
  with a Console case that closes and reruns the wizard during a save, or keep the flag above the
  wizard, or else say "while the wizard stays open" on the three pages, as the CHANGELOG and the
  0.2.2 page now do); a plugin receiver whose manifest lists no ingest modes, stored with ingest
  mode pull, is still offered Make primary, and the server answers 200 with `is_primary` false and
  the list warns, a residual SIGNOFF I88 records; and, from the line above, the Enabled switch
  turned while a bulk action's save of that row is in flight (built on the list's reading and
  refused if it lands second, as ruled), the record of the viewer's own saves living only while the
  list is open, and the wizard's list read that lands after the Add flow's save. DONE for
  NP-SRC-P11-V1-1 and NP-SRC-V10-1 under SIGNOFF I97: the wizard's Close (on a re-run) and the last
  step's **Apply changes** or **Launch Agentic SOC** are disabled while a Make primary saves, as the
  step buttons already wait for a transition, so neither closing nor finishing the wizard drops the
  flag, a click, Enter or Space on them sends nothing, and once the save settles a wizard run again
  from Settings shows the new primary and its next Make primary is accepted (`5e6f97e5`, with two
  Console cases that fail before; the entry chunk 9 B larger, which I97 accepts under W1; `INT.md`
  section 22.11). Both verifiers read I97 as partly done: after one failed completion, the "Couldn't
  complete setup" notice's **Try again** still finishes the wizard while a Make primary saves
  (NP-SRC-P12-V1-1, the same path as NP-DOCS-V11-1). That and the other items of this line stay open
  in the line below.
- ☑ **Source saves left after I97, for the orchestrator or an owner** (`INT.md` section 22.11):
  after one failed completion, the setup wizard's "Couldn't complete setup" notice keeps its **Try
  again** on while a Make primary saves; it calls the same finish as **Launch Agentic SOC** and
  **Apply changes** and is shown on every step, Data sources included, so the wizard can still be
  finished, and its Make primary flag dropped with it, during a save, and a wizard run again from
  Settings while that save is in flight offers Make primary on every row and sends a second one on
  the old revision, refused with the notice that blames someone else; `docs/USAGE.md` says Close,
  Apply changes and Launch Agentic SOC wait "so the wizard stays open while it saves", untrue on
  that path (NP-SRC-P12-V1-1, low, the source verifier's id, and NP-DOCS-V11-1, minor, the
  documentation verifier's, one path found twice; both classed fix under SIGNOFF I93 as a wrong
  built-in behaviour and an untrue sentence on a public page, for the orchestrator: have `finish()`
  return while a Make primary saves and show the notice's retry disabled while it does, with a
  Console case in which the completion fails once, a Make primary is held and **Try again** calls
  neither the completion nor `onComplete` until the save settles, then finishes, and the entry chunk
  delta, if any, in its own ENTRY-LEDGER row under W1); the same path bears on
  `docs/sources/index.md` and `docs/getting-started/first-run.md`, which say the wizard's Make
  primary runs one at a time with no "while the wizard stays open", since a wizard finished there
  and run again from Settings sends a second Make primary while the first is in flight, and `INT.md`
  section 22.11 says those two pages "say only that the three buttons wait" (NP-REC-I99-4, nit, the
  I99 records verifier's id, a ROADMAP line under SIGNOFF I93, since it is NP-SRC-P12-V1-1's path,
  not a new defect, its proposed code fix makes all three pages true and SIGNOFF I97 reads one at a
  time as about the open wizard; `INT.md` section 22.12; if the pages are reworded instead of the
  code changed, the two pages' one at a time needs the same look as `docs/USAGE.md`); a page reload
  or a session that ends while a Make primary saves drops the Console's state with the wizard, and
  the server's revision check refuses a second save built on the old reading, so nothing is written
  over, a residual SIGNOFF I97 records; a plugin receiver whose manifest lists no ingest modes,
  stored with ingest mode pull, is still offered Make primary, and the server answers 200 with
  `is_primary` false and the list warns, a residual SIGNOFF I88 records; and, from the line above,
  the Enabled switch turned while a bulk action's save of that row is in flight (built on the list's
  reading and refused if it lands second, as ruled), the record of the viewer's own saves living
  only while the list is open, and the wizard's list read that lands after the Add flow's save. DONE
  for NP-SRC-P12-V1-1 and NP-DOCS-V11-1 under SIGNOFF I100: `finish` and an exit navigation return
  at once while a Make primary saves, so **Launch Agentic SOC**, **Apply changes**, the notice's
  **Try again**, **Close** and the confirmation an open source editor asks for all wait, and **Try
  again** stays shown but disabled until the save settles (an optional `retryDisabled` prop on the
  shared `LoadError`), so a Make primary already saving when the finish is asked for no longer lets
  the wizard finish during its save; `docs/USAGE.md` and `docs/getting-started/first-run.md` name
  Try again beside the three buttons (`7117d3da`, with a Console case and a `LoadError` case that
  fail before; the entry chunk 85 B larger, which I100 accepts under W1; `INT.md` section 22.13).
  With the code changed, the part of NP-REC-I99-4 folded into this line is settled for the path it
  named, and the two pages needed no change. Both verifiers read I100 as partly done: a **Make
  primary** started on the Data sources step while Try again's completion is in flight is not
  refused, so the wizard can still finish during that save (NP-SRC-P13-V1-1, the same path as
  NP-DOCS-V12-1). That and the other items of this line stay open in the line below.
- ☑ **Source saves left after I100, for the orchestrator or an owner** (`INT.md` section 22.13):
  after one failed completion, the setup wizard's "Couldn't complete setup" notice is shown on the
  Data sources step too, and while the completion its **Try again** sends is in flight every row's
  **Make primary** stays on (it is disabled only while another Make primary saves, not while a
  wizard transition runs) and `finish()` looks for a Make primary in flight only when it starts, so
  a Make primary clicked then is still saving when the completion lands and the wizard finishes,
  dropping its Make primary flag; a wizard run again from Settings while that save is in flight
  offers Make primary on every row and sends a second one with the same revision, and the server
  refuses whichever lands second with the notice that blames someone else; `docs/USAGE.md` says
  Close, Apply changes, Launch Agentic SOC and Try again wait "so the wizard stays open while it
  saves", untrue on that path, and the same path bears on the one at a time of
  `docs/sources/index.md` and `docs/getting-started/first-run.md` as NP-REC-I99-4 found for the path
  before it (NP-SRC-P13-V1-1, low, the source verifier's id, and NP-DOCS-V12-1, low, the
  documentation verifier's, one path found twice; both classed fix under SIGNOFF I93 as a wrong
  built-in behaviour and an untrue sentence on a public page, and neither is I97's residual; for the
  orchestrator: keep the Data sources step's Make primary off while a wizard transition runs, by
  passing `transitionBusy` to the step, disabling each row's Make primary on
  `busyId !== null || transitionBusy` and returning early in `setPrimary` while the transition lock
  is held, or have `finish()` wait for a Make primary in flight before it finishes, with a Console
  case in which the completion fails once, Try again runs with the completion held, Make primary is
  disabled and sends nothing, and the wizard finishes with no save in flight, and any entry chunk
  change in its own ENTRY-LEDGER row under W1; with the code fixed, the three pages need no change);
  a page reload or a session that ends while a Make primary saves drops the Console's state with the
  wizard, and the server's revision check refuses a second save built on the old reading, so nothing
  is written over, a residual SIGNOFF I97 records; a plugin receiver whose manifest lists no ingest
  modes, stored with ingest mode pull, is still offered Make primary, and the server answers 200
  with `is_primary` false and the list warns, a residual SIGNOFF I88 records; and, from the line
  above, the Enabled switch turned while a bulk action's save of that row is in flight (built on the
  list's reading and refused if it lands second, as ruled), the record of the viewer's own saves
  living only while the list is open, and the wizard's list read that lands after the Add flow's
  save. DONE for NP-SRC-P13-V1-1 and NP-DOCS-V12-1 under SIGNOFF I102: the Data sources step gets
  the wizard's transition state, so every row's **Make primary** is disabled on
  `busyId !== null || transitionBusy` and `setPrimary` returns at once while the wizard changes
  step, completes setup or closes; every way the wizard finishes or closes runs inside a transition,
  so with I100 a Make primary save and a finish or close no longer overlap in either order through
  the Console's controls (`8bcd2451`, with a Console case that fails before; the entry chunk 21 B
  larger, under 64 B, with its own ENTRY-LEDGER row; `INT.md` section 22.15). Both verifiers read
  I102 as fixed. `docs/USAGE.md` gained a clause that the wizard's **Make primary** waits while the
  wizard changes step, completes setup or closes, although this line said the three pages need no
  change; `docs/sources/index.md` and `docs/getting-started/first-run.md` needed none. The guard
  reads the committed `transitionBusy` prop rather than the transition lock this line suggested, so
  a click a script sends in the same task as the click that starts a transition still starts a save,
  which no person can send (NP-SRC-P14-V1-2, in its own line below). The other items of this line
  stay open in the next line.
- ☐ **Source saves left after I102, for the orchestrator or an owner** (`INT.md` section 22.15): a
  page reload or a session that ends while a Make primary saves drops the Console's state with the
  wizard, and the server's revision check refuses a second save built on the old reading, so nothing
  is written over, a residual SIGNOFF I97 records; a plugin receiver whose manifest lists no ingest
  modes, stored with ingest mode pull, is still offered Make primary, and the server answers 200
  with `is_primary` false and the list warns, a residual SIGNOFF I88 records; and, from the lines
  above, the Enabled switch turned while a bulk action's save of that row is in flight (built on the
  list's reading and refused if it lands second, as ruled), the record of the viewer's own saves
  living only while the list is open, and the wizard's list read that lands after the Add flow's
  save.
- ☐ **The setup wizard's Try again with an open Add a source draft** (`INT.md` section 22.15;
  NP-SRC-P14-V1-1, low, the I102 source verifier's id, and NP-DOCS-V13-2, low, the I102
  documentation verifier's, one path found twice; a ROADMAP line under SIGNOFF I93, since it is not
  the Make primary path SIGNOFF I94 to I102 address, no public page says Try again asks
  (`docs/USAGE.md` and `docs/TROUBLESHOOTING.md` B3 name Back, a progress-stage link or Close on a
  setup re-run, and the first-run page moving to another setup stage or closing a re-run), the draft
  was never saved, a removal or save in flight still lands and the revision check refuses a stale
  save, so nothing stored is written over, it needs a failed completion first, and it touches no
  security): after one failed completion, the "Couldn't complete setup" notice's **Try again** is
  shown on the Data sources step and stays enabled while the Add a source flow is open (`finish`
  does not look at `sourceEditorOpen`, and `retryDisabled` is `leaveBusy`, which leaves the editor
  out), so a click completes setup and closes the wizard with no "Discard this source draft?"
  confirmation, which Back, a step link and Close ask, and the unsaved draft is dropped; the step's
  **Edit**, **Remove** and **Add source** also stay on while Try again's completion runs, so a
  removal or the flow's own save can still be in flight when the wizard closes, and a removal's
  failure notice goes with it. On the next pass of the wizard: send `finish` through the same
  discard confirmation while the source editor is open on the Data sources step, or disable Try
  again then, and disable the step's Edit, Remove and Add source while a transition runs, with a
  Console case for each (a failed completion, an open Add flow, then Try again either asks or sends
  nothing).
- ☐ **The setup wizard's Make primary guard and a click sent in the same task** (`INT.md` section
  22.15; NP-SRC-P14-V1-2, nit, the I102 source verifier's id, a ROADMAP line under SIGNOFF I93,
  since no person can reach it: a person cannot send two clicks to different buttons in one task, so
  it is a limit of the guard, not a wrong built-in behaviour, and it makes no public page or record
  untrue and touches no security): the guard SIGNOFF I102 added reads the committed `transitionBusy`
  prop, not the wizard's `transitionLockRef`, which the line for the source saves left after I100
  suggested, so a **Make primary** click dispatched in the same task as the click that starts a
  transition still starts a save, and the wizard can close with that save in flight (in the
  verifier's browser run a script clicked Try again and then Make primary in one task with the
  completion held: one save was sent, the wizard closed with it still held, and it later answered
  200); the I100 check of `primaryBusyId` in `finish` has the same window in the other order. A
  click, Enter or Space sent as separate input sent no save, since React applies the update before
  the next input event. On the next pass of the wizard: pass the transition lock, or a getter for
  it, to the Data sources step and check it in `setPrimary`, and have `finish` read a ref that
  mirrors `primaryBusyId`.
- ☐ **The setup wizard's Make primary toast over the footer button** (`INT.md` section 22.11;
  NP-SRC-P12-V1-2, nit, a ROADMAP line under SIGNOFF I93, since it blocks nothing, the lower edge of
  the button stays clickable and moving the pointer clears the toast, and the toast sits where it
  does for any Make primary, so it predates I97): when a held Make primary settles, its success
  toast covers the top 24 px of the 40 px footer button the viewer waited on (**Launch Agentic SOC**
  or **Apply changes**, in a 1440 by 900 window), and while the pointer rests on that button, as it
  does after a click on it while it was disabled, the toast stays on top (more than 45 s in the
  verifier's run) and a click on the button's centre lands on the toast; once the pointer moves away
  the toast goes in about 2 to 4 s. On the next pass of the wizard: place the setup workspace's
  toasts clear of the footer's primary button (above the footer, or top right), or announce the Make
  primary result in the step.
- ☐ **The setup wizard's Make primary sentence in `docs/USAGE.md`** (`INT.md` sections 22 and 22.13;
  NP-SRC-P10-V1-2, nit, a ROADMAP line under SIGNOFF I93, since each part of the sentence is true):
  it says every row's Make primary is off while one saves and then that the Edit buttons are off
  until that Make primary has read the list again, which suggests that Make primary and the saving
  row's Remove come back when the save lands; one flag, cleared after the list read or when the
  write fails, holds all three, so they come back together, and the sentence's added line is longer
  than the paragraph's wrap. The Edit clause also leaves out the failure path: a write that fails
  for a reason other than a refusal (a network error, a server error, a chunk that cannot load)
  returns before the list read and clears the flag, so Edit, Make primary and the saving row's
  Remove come back with no list read (NP-DOCS-V12-2, nit, the I100 documentation verifier's id,
  folded into this line under SIGNOFF I93, since nothing was saved, the step's error notice says so,
  Edit coming back then is what a reader expects and this line already plans the clause's
  rewording). On the next pass of that paragraph: every row's Make primary and Edit, and the saving
  row's Remove, stay off until that Make primary has read the list again or failed.
- ☐ **The setup wizard's Data sources notices while the step is not shown** (`INT.md` section 22.9;
  NP-SRC-P11-V1-2, nit, a ROADMAP line under SIGNOFF I93, since it predates I94, needs the save or
  the list read after it to fail while the viewer is on another step, the server's revision check
  stops the stale save so nothing is overwritten, and no public page describes these notices): the
  step keeps its "The list didn't refresh" and "Couldn't update data sources" notices in its own
  state, which goes when the step is left, so a failure that lands while the viewer is on another
  step loses its notice; after a failed list read the step opened again shows the list from before
  the save, with the source the toast called primary unmarked and its Make primary on, and its next
  Make primary is refused with the notice that blames someone else. On the next pass of the wizard:
  apply the list the save returns, as the Sources list keeps the revision its own save returned, and
  keep the two notices in the wizard beside the Make primary in flight, or read the list again when
  the step mounts.

Interface and tours (UIL, UIG1, UIG2, TOUR):

- ☐ **Tours**: tour links (a tour opened from an address or the installed Help Center); a
  getting-started checklist for administrators; hotspots for new features; tours for Settings and
  Analytics; a key guide step on a source's Configuration tab; per-tour definition chunks if the
  host chunk grows past its 40,801 B (SIGNOFF W21).
- ☐ **Fact grammar**: chat answer blocks onto the fact grammar (with the BLOCKS amendments);
  whether an open case's AI-mapped disposition should read muted; a Demo seed that records the
  seeded analysts' holds; `_scheduler_failure` stamping `last_attempt_at`, so a recorded worker
  error always reads Failing; removing the deprecated chips after one release.
- ☐ **Pages**: the Baseline policy moved into Settings; chat starter labels and cards in the
  viewer's zone; page-scoped actions in the command palette; the board view's menu in the `menu`
  slot; the Cases table's 8 px of sideways scroll at 1440 px with the navigation docked and bulk
  actions.
- ☐ **Three product edges seen while fixing Console tests** (`FIX/AS-BUILT.md` section 14,
  outside the I57 track): a title prefix change that comes before the title composer has written
  the title does not wait for a borrowed title; Case Manager chat forgets a failed chips read at
  once, so on the lazy chat's first, cold draw the chips endpoint is read twice; and the shell's
  Ctrl+K window listener knows whether the palette is open only once an effect replaces it, so a
  press between a close and that effect closes the palette instead of opening it.
- ☐ **Accessibility readings that predate Round 21** (SIGNOFF I14, I27): the Explain hover line
  sits outside the page's landmarks (axe's best-practice `region` rule), and an open save-failure
  alert's `AlertTitle` is an `h5` (`heading-order`); give the hover card's content a landmark or
  role and the alert title a heading level that follows its place.
- ☐ **Help Center accessibility** (S, for 0.2.2; found by the independent check of the 0.2.1
  `main` commit's build, `docs/releases/known-limitations.md`, Version 0.2.1): a name for each
  What's new figure link, or no link around the copy hidden for the other theme; the light
  theme's navigation and search text at 4.5:1 or more; and axe in the release walk's Help Center
  checks.
- ☑ **Key guide regions** (V-CON-2, `INT.md` sections 3 and 17.9): with two key guides open on
  one page, as on a source's Configuration tab, axe's best-practice `landmark-unique` rule reported
  two regions named `Pictures` (`KeyGuidePanel.tsx`), in light and dark; the browser rechecks' key
  guide checks (`KGD/check-guides.mjs`) ran axe with the WCAG rule sets only, so they did not cover
  it. DONE under SIGNOFF I54: each viewer region is named `Pictures, <guide title>`, with a panel
  test that opens two guides and runs `landmark-unique`, and the key guide check's 4b opens both of
  a source's guides and runs `landmark-unique` beside the WCAG sets (`INT.md` section 18).

Quality lanes and open test items:

- ☐ mypy as a ratcheted lane (B10); a split backend lane (C1); Dependabot pull requests with their
  guard edits (C2, needs the maintainer).
- ☑ **VSRC4-1**: the I31 route test's `can_browse` assertion is hollow; open More actions after
  the remount and assert the Open in Logs item (a test change only). DONE under SIGNOFF I42
  (`3a4eb530`; `INT.md` section 17).
- ☑ **NP-FLAKE-V2-1**: the Settings Health case failed once in a strict run at a load of about
  11, and a loaded run printed a `KpiDrilldownPanel` act warning in the drill-down depth file;
  and the tours first-step Case Manager case times out at 5 s under parallel load. None showed in
  the closing strict runs. DONE under SIGNOFF I43 and I44: the Health section and the tours'
  pages load before their files, drill-down B19 and B30 carry the processor budget B21 has, and a
  sweep loads the cold chunks other cases waited on; the head holds from about a quarter of a
  processor (`FIX/AS-BUILT.md` section 9, `INT.md` section 17).
- ☑ **The Sources list's row switches and bulk actions** save without a revision (Round 19
  behaviour); guard them, with a bulk action's partial refusals. DONE under SIGNOFF I41: they and
  the setup wizard's Make primary send the revision the list read, and a refusal saves nothing,
  names the source and reloads the list (`INT.md` section 17).
- ☑ **The December Demo numbering test** (`test_demo_numbers_keep_each_cases_own_date`, Round 13;
  `INT.md` section 17.9) failed in the last six days of each December, UTC, so CI's backend job
  would have failed on it until 1 January 2027. DONE under SIGNOFF I46: `1798a715` pins the clock
  around `enable_demo` in the test, a clock sweep found five more findings, twelve test cases in six
  files, that assumed where today falls and pinned the clock each reads (the hunt leads, two trial,
  the hunt run and the runbook ledger retention tests), and both docs verifiers proved the test on
  every day from 20 December to 20 January (`INT.md` section 18).
- ☑ **Escape before the dialog takes it** (NP-FLAKE-V2R2-1): two `RunbookEditor` cases pressed
  Escape on a dialog found outside act, the race `03d809ff` fixed in `appshell.search`. DONE under
  SIGNOFF I52: both cases, `appshell.search` and a sweep's cases wait through the shared
  `layerReady` test helper for the layer's inline `pointer-events: auto`, the two non-modal layers
  open inside act, and the second round made seven state reads wait too (three Dashboards cases,
  the runbook outline and three Overview cases; `FIX/AS-BUILT.md` section 11, `INT.md` section
  18).
- ☐ **The load envelope**, a test infrastructure item, not a product limitation (SIGNOFF I53;
  `FIX/AS-BUILT.md` section 9): below about a fifth of a processor the Health case and the
  drill-down's cases of about 0.6 s still fail; no CI runner or strict run has come near it. No
  suite-wide change to Testing Library's query error, which would drop the page print from every
  failed query.
- ☑ **Open test items left after I52** (`INT.md` section 18.10): three Escape cases of the I52
  shape passed only in file order, two in `round12-message` and one in `RuleLink.hosts`
  (NP-POLISH-V2-1); `CaseDetail.requested-tab` read the "Loading the trace" status without waiting
  (NP-POLISH-V2-2); the Demo source test pins C21 (Latency) to pass (NP-DOCS-V2-2); and
  `Settings.demoSelection`'s first one second wait timed out under heavy load. DONE under SIGNOFF
  I57, I58 and I61: the named cases wait with `layerReady` or for what they read, and a sweep run
  with each case alone and with the files shuffled, under a late layer model and a scheduler model,
  fixed about forty cases in its first round and eight in its second (`FIX/AS-BUILT.md` section
  14); `Settings.demoSelection` renders inside an async act and reads at once; and the C21 pin
  holds under load because the autouse fixture of `6a1f7bc7` sets the slow call bound to 30 s,
  proved under load harnesses with no pin loosened (`FIX/AS-BUILT.md` section 15, `INT.md`
  section 19).
- ☐ **What the I57 sweep could not cover** (`FIX/AS-BUILT.md` section 14): a state read inside a
  helper in another file, or a wait the static pass does not recognise, is covered only by the
  whole suite's shuffled runs under the two models, and more seeds may still find order faults;
  the cases left as load or as a model's own (`CaseManager` paging, `HuntsPage.states`,
  `Tuning.render`, and the late layer model's `Wizard.round14` and `chart-resize.round14`
  artefacts) and the `Sources.save-window` case that timed out under loads of 11 to 25 and passes
  alone sit with the load envelope above.
- ☑ **Product leaks found by the CI timing work, for a ruling** (`FIX/AS-BUILT.md` sections 13.4
  and 13.5, `INT.md` section 19.10): the four KV store registries (`chat_feedback`,
  `chat_starters`, `hunts` and `source_tests`) hold every store they are given for the life of the
  process, each Demo stack's among them, because each value holds its key (NP-BTIMING-V1-2; hold
  the KV weakly, or key the registry by id with a `weakref.finalize`, with a test that a dropped KV
  leaves it); `source_read_limiter.LIMITER` holds the last app that configured it, one at a time;
  and `demo_hunts` keeps the Demo its reports were computed on until another Demo computes its own.
  The suite releases the registries and the Demo hunt tasks at each file's end, so its heap no
  longer grows with them; the heap growth by 7,500 tests and the setup collection cost are traced
  and measured in section 13.4. DONE for NP-BTIMING-V1-2 under SIGNOFF I73: each registry is keyed
  by the KV's id and holds the KV and its store only weakly, the KV holds its store, and a
  `weakref.finalize` removes only its own entry, so a dropped KV, the Demo's after Demo Mode is
  turned off or reset among them, is collected, with four tests per registry (`FIX/AS-BUILT.md`
  section 16, `INT.md` section 20). The other two holders stay open in the line below.
- ☐ **Holders left after I73** (`FIX/AS-BUILT.md` section 16, `INT.md` section 20.13):
  `source_read_limiter.LIMITER` holds the last app state that configured it until another one does,
  one at a time; `demo_hunts` keeps the Demo its reports were computed on until another Demo
  computes its own; a Demo task still running when Demo Mode is turned off holds the Demo's store
  for a moment (gone within 3 s in every try); and an existing thread race can build a few extra
  stores under contention, on the base and the head alike, with `*_store_for` still synchronous.
  Accepted for 0.2.2 under SIGNOFF I85 as recorded, since each holds at most one state or lasts a
  moment and the race builds a second store for one KV only under threads; the line stays as a watch
  item (`INT.md` section 21.1).
- ☐ **CI timing left after I66 to I69** (`FIX/AS-BUILT.md` section 13.3):
  `test_round19_rag_case_labels.py::test_demo_mode_reads_the_demo_case_store` turns the Demo on
  inside the test, after the freeze, so under the pause plugin's strictest model, three forced
  collections of its own heap, its 0.3 s read is still cut; the jobs runner's 0.5 s idle wait is
  not swept, since a pause there only makes it look again.
- ☑ **Copied verifier problems** (`INT.md` sections 3 and 17.9), each a sentence in the
  documentation or a check's message: `docs/sources/pull.md` said the check's total matches the
  source page's held-back count, which differs on a data stream two feeds read (V-INGEST-4); C8's
  "Future-dated events counts" sentence (V-INGEST-5); two candidate promotion sentences on
  `docs/operations/upgrades.md` named 0.2.1 (V2-DOCS-1); `docs/reference/compatibility.md` said
  OpenSearch and Wazuh can be read (V2-DOCS-2); and `INSTALL.md` and `README.md` gave 0.2.1 as
  this source's version (V2-DOCS-3). DONE under SIGNOFF I54, each in its own file with a guard or
  pin; the README's first stage and the compatibility page's enrichment count were corrected on the
  way (NP-DOCS-V1-2 in part, NP-DOCS-V1-3; `INT.md` sections 3 and 18). V-CON-2 is the key guide
  regions line above.
- ☑ **Documentation left after I54** (`INT.md` section 18.10): `DEPLOY.md`, the architecture
  concept page and `docs/ENVIRONMENT.md` still said OpenSearch and the Wazuh indexer are read (the
  rest of NP-DOCS-V1-2); `INSTALL.md` Path D checked out `v0.2.1` beside a 0.2.2 excerpt
  (NP-DOCS-V2-1); and README stage 5 gave the risk 70 gate as the default (NP-DOCS-V2-3). DONE
  under SIGNOFF I59, I60 and I62: 20 sentences on 12 pages and, in the second round,
  `docs/INGESTION.md`, `docs/sources/pull.md`, `SECURITY.md`'s diagram and a 0.2.1 limitation
  heading say only Elasticsearch is read, with a read-claim guard over 99 pages; Path D says to
  keep the excerpt's `TLSOC_VERSION` defaults equal to the backend's in the checkout's Compose file;
  README stage 5 says what event routing does by default; the health pages say what `es_connected`
  and `store_type` report (NP-DOCS-V3-4; `FIX/AS-BUILT.md` section 15, `INT.md` section 19).
- ☑ **Documentation left after I59 to I62, for a ruling** (`INT.md` sections 19.2 and 19.10):
  `docs/TROUBLESHOOTING.md` (its PostgreSQL section) and `docs/USAGE.md` still say `store_type` is
  the log-surface client, against the corrected note (NP-DOCS-V4-1); the `GET /api/setup/status`
  sentence leaves out that with no Elasticsearch key its `es_connected` always reads true
  (NP-DOCS-V4-2); the read-claim guard misses "pulls", "fetches" and "supported" (NP-DOCS-V4-3);
  the OpenSearch and Wazuh manifest descriptions still describe a read beside the catalogue's "Not
  read by this backend yet" (code); `SECURITY.md`'s diagram says 19 enrichment providers where the
  registry holds 38; and the comment in `deploy/docker-compose.agnostic.yml` that lists OpenSearch
  and Wazuh among the pull sources waits for the next updater base protocol, which unfreezes that
  file's bytes. DONE under SIGNOFF I74 to I77: the health pages say `store_type` names the state
  store and that setup status's `es_connected` reads true from the in-memory stand-in with no key,
  pointing to `es_connection_role`, `es_required_for_state` and Test connection; the read-claim
  guard reads pull, fetch and supported as read claims; the OpenSearch and Wazuh descriptions say
  what their `read_support` says; and `SECURITY.md` counts 38 providers, held by the I54 registry
  guard (`FIX/AS-BUILT.md` section 17, `INT.md` section 20). The frozen Compose comment is a known
  limitation under I77 and stays open in the line below.
- ☑ **Documentation left after I74 to I77, for a ruling or an owner** (`INT.md` section 20.13,
  `FIX/AS-BUILT.md` section 17): the RUNBOOK's State store unreachable row says nothing falls back,
  while a client that cannot be built (for example a CA certificate path that does not exist) does
  run on the in-memory store with `status` ok and `store_type` `InMemoryESClient` (NP-DOCS-V6-1);
  the read-claim guard's broad denials clear a real claim whose sentence holds a denial about
  something other than a source, and it flags natural denials of the verbs it reads, so the final
  verifier read I76 as partly done (NP-DOCS-V6-2 and NP-DOCS-V6-3; no scanned page is affected
  today, and the guard reads sentences, not a grammar); counts of 19 enrichment providers remain in
  `docs/TROUBLESHOOTING.md`, `COMPATIBILITY.md` and `docs/intelligence/enrichment.md` while the
  registry holds 38 (NP-DOCS-V6-4; the last two need a ruling); `COMPATIBILITY.md`'s state backend
  table and the comment on `Secrets.es_store_enabled` in `config.py` still claim the in-memory
  fallback when a cluster cannot be reached; `SECURITY.md`'s diagram keeps the third box's border
  rows, the row below them and the frame's bottom line one character short of the rows around them;
  `docs/USAGE.md` section 32 counts 39 feature routers where the wheel discovers 57; the OpenSearch
  and Wazuh detail views repeat the card's first sentence; and the comment in
  `deploy/docker-compose.agnostic.yml` that lists OpenSearch and Wazuh among the pull sources waits
  for the next updater base protocol, as the abuse.ch one does. DONE under SIGNOFF I81 to I84: the
  RUNBOOK's State store unreachable row, the `COMPATIBILITY.md` elasticsearch row and the comment on
  `Secrets.es_store_enabled` say a store that cannot be reached fails its probe and does not fall
  back, while a missing key, the switch off or a client that cannot be built runs on the in-memory
  store, the comment scoped to the elasticsearch state backend (I81); the read-claim guard counts a
  broad denial only when its clause names, refers back to or contrasts Elasticsearch with a
  connector this backend cannot read, reads the natural denials of its verbs as denials and ends a
  clause at a sentence end, with its limits written in `FIX/AS-BUILT.md` section 18 and held by a
  test (I82); `docs/TROUBLESHOOTING.md`, the `COMPATIBILITY.md` Enrichment row and
  `docs/intelligence/enrichment.md` count the 38 registered providers and name the keyless ones on
  and off by default, held by the registry guard (I83); and `docs/USAGE.md` section 32 counts 57
  feature routers, held by a test that counts them, and the `SECURITY.md` diagram is redrawn on
  fixed columns without the two em dashes in its UNTRUSTED DATA row, held by the diagram width check
  (I84) (`FIX/AS-BUILT.md` section 18, `INT.md` section 21). The repeated detail sentence and the
  frozen Compose comment stay, as I84 rules, and are in the line below.
- ☑ **Documentation left after I81 to I84, for a ruling or an owner** (`INT.md` section 21.12,
  `FIX/AS-BUILT.md` section 18): the "More enrichment providers (Round 3, optional)" bullet of
  `DEPLOY.md` section 3.1 still says 17 providers and names three keyless providers as on by
  default, where the registry holds 38, six keyless on and four keyless off (NP-DOCS-V7-2, minor,
  outside the docs track's named pages; the bullet could give the 38 and the ten keyless ones and
  point to `docs/ENVIRONMENT.md` section 2.7, and the I83 registry guard could read `DEPLOY.md`
  too); the guard's limits in section 18 leave out two shapes, the clause break at an abbreviation
  (e.g., i.e., etc.), new since I82, which flags a true sentence, and a denial about something else
  in a clause that names the connector, which misses a claim on the base and the head alike, with no
  scanned page holding either today (NP-DOCS-V8-1, minor; both shapes into section 18 and
  `_GUARD_LIMITS`); the guard stays a reading of sentences, I82 being its last widening in Round 21,
  so its recorded limits, the three shapes I82 let through among them, stand as written and a later
  miss is a line here; a keyless provider dropped from a full provider list still passes the
  registry guard, since its name stays in the keyless sentence; the OpenSearch and Wazuh detail
  views repeat the card's first sentence (SRC2 X7), which stays under I84; and the comment in
  `deploy/docker-compose.agnostic.yml` that lists OpenSearch and Wazuh among the pull sources waits
  for the next updater base protocol, as the abuse.ch one does (a known limitation under I77). DONE
  for NP-DOCS-V7-2 under SIGNOFF I90: the bullet counts the 38 registered providers, names the six
  keyless ones on by default and the four off, keeps its abuse.ch sentence and its key list and
  points to `docs/ENVIRONMENT.md` section 2.7 for every key, and the registry guard reads
  `DEPLOY.md`; and for NP-DOCS-V8-1 under SIGNOFF I91: section 18 lists the abbreviation clause
  break and the named-clause denial as limits, each with its probe, held by `_GUARD_LIMITS`, and the
  guard does not change (`f9adf822`; `FIX/AS-BUILT.md` section 18, `INT.md` section 22). The other
  items of this line stay open in the line below.
- ☑ **Documentation left after I90 and I91, for the orchestrator or an owner** (`INT.md` section 22,
  `FIX/AS-BUILT.md` section 18): the Round 3 row of the table in `docs/ENVIRONMENT.md` section 2.3
  says "the 17-provider enrichment SPI", where the registry held 19 at Round 3 and holds 38 now, the
  claim SIGNOFF I90 corrected in `DEPLOY.md`, and no registry guard reads that page (NP-DOCS-V9-4,
  minor, classed fix under SIGNOFF I93 as an untrue sentence on a public page, for the orchestrator
  to decide; the cell could say what Round 3 added, as `.env.example` does); the guard stays a
  reading of sentences, I82 being its last widening in Round 21, so its recorded limits stand as
  written and a later miss is a line here; a keyless provider dropped from a full provider list
  still passes the registry guard, since its name stays in the keyless sentence; the OpenSearch and
  Wazuh detail views repeat the card's first sentence (SRC2 X7), which stays under I84; and the
  comment in `deploy/docker-compose.agnostic.yml` that lists OpenSearch and Wazuh among the pull
  sources waits for the next updater base protocol, as the abuse.ch one does (a known limitation
  under I77). DONE for NP-DOCS-V9-4 under SIGNOFF I95: the cell says Round 3 added 17 of the
  enrichment SPI's providers and that the registry holds 38, in place of "the 17-provider enrichment
  SPI", and calls its three keyless providers the ones Round 3 added (`aa4efed5`; `INT.md` section
  22.9), the I95 verifier finding it met and NP-REC-I92-2 settled by the records fixer's reading.
  The other items of this line stay open in the line below.
- ☑ **Documentation left after I95, for the orchestrator or an owner** (`INT.md` section 22.9,
  `FIX/AS-BUILT.md` section 18): the enrichment bullet of `DEPLOY.md` section 3.1 ends "and the Help
  Center's **Where to find other keys** for where to create each key", but that page guides only two
  of the 13 keys the bullet names (GreyNoise and abuse.ch) and has nothing for Shodan, Censys,
  BinaryEdge, IPinfo, OTX, Pulsedive, Spur, X-Force, urlscan, HIBP or Project Honeypot, while
  `docs/intelligence/enrichment.md` and `docs/ENVIRONMENT.md` section 2.7 state its scope correctly
  (NP-DOCS-V10-1, minor, from `8aac9145` and kept word for word by I90; classed fix under SIGNOFF
  I93 as an overstatement on a public page, for the orchestrator to decide: name the GreyNoise and
  abuse.ch keys there and point to each provider's card in Settings → Integrations → Enrichment,
  whose setup steps all 38 manifests carry, then check that the registry guard of I54, I77 and I83
  still reads the bullet); the guard stays a reading of sentences, I82 being its last widening in
  Round 21, so its recorded limits stand as written and a later miss is a line here; a keyless
  provider dropped from a full provider list still passes the registry guard, since its name stays
  in the keyless sentence; the OpenSearch and Wazuh detail views repeat the card's first sentence
  (SRC2 X7), which stays under I84; and the comment in `deploy/docker-compose.agnostic.yml` that
  lists OpenSearch and Wazuh among the pull sources waits for the next updater base protocol, as the
  abuse.ch one does (a known limitation under I77). DONE for NP-DOCS-V10-1 under SIGNOFF I98: the
  bullet points to the Help Center's **Where to find other keys** for guides to the abuse.ch and
  GreyNoise keys, the two that page guides, in place of "for where to create each key", says that
  each provider's sheet in Settings → Integrations → Enrichment lists the steps to get its key (all
  38 built-in manifests carry `setup_steps`, and the sheet shows them, or the key's guide where one
  exists) and names the Settings path in full, and the registry guard reads the new sentence and
  checks that each provider it names has a section on that page (`06b10677`; `INT.md` section
  22.11), the I98 verifier finding it met. The other items of this line stay open in the line below.
- ☐ **Documentation left after I98, for an owner** (`INT.md` section 22.11, `FIX/AS-BUILT.md`
  section 18): the guard stays a reading of sentences, I82 being its last widening in Round 21, so
  its recorded limits stand as written and a later miss is a line here; a keyless provider dropped
  from a full provider list still passes the registry guard, since its name stays in the keyless
  sentence; the OpenSearch and Wazuh detail views repeat the card's first sentence (SRC2 X7), which
  stays under I84; and the comment in `deploy/docker-compose.agnostic.yml` that lists OpenSearch and
  Wazuh among the pull sources waits for the next updater base protocol, as the abuse.ch one does (a
  known limitation under I77).
- ☐ **The registry guard and the Settings path of the `DEPLOY.md` enrichment bullet**
  (`backend/tests/test_round21_help_center_docs.py`; `INT.md` section 22.11; NP-DOCS-V11-2, nit, a
  ROADMAP line under SIGNOFF I93, since it is a limit of a test guard and the page is true today):
  SIGNOFF I98 has the bullet name the Settings path in full, but the guard I98 extended
  (`test_the_compatibility_page_counts_the_built_in_enrichment_providers`) does not hold it: the
  bullet with "Settings → Enrichment" in place of "Settings → Integrations → Enrichment" still
  passes, and the guard reads the manifests' `setup_steps`, not whether the sheet shows them. On the
  next pass of the guard: assert "Settings → Integrations → Enrichment" in the flattened bullet.
- ☐ **The wording of the `DEPLOY.md` enrichment bullet** (`INT.md` section 22; NP-DOCS-V9-1, nit, a
  ROADMAP line under SIGNOFF I93, since each statement still points to a real, forwarded key and the
  right Settings section): `TLSOC_IPINFO_TOKEN` is listed among the keyed providers off by default
  while the same bullet names IPinfo Lite among the keyless ones on by default (the token is
  optional and raises the rate limit); the rewrap dropped "DoH" from "RDAP/DoH", though the provider
  still does DNS-over-HTTPS; "for every key" points to `docs/ENVIRONMENT.md` section 2.7, which does
  not name `ABUSEIPDB_API_KEY` or `VIRUSTOTAL_API_KEY` (section 2.3 and the bullet before name
  them); and "Settings → Enrichment" is short for Settings → Integrations → Enrichment. On the next
  pass of that page: the token beside IPinfo Lite as an optional rate-limit token, "RDAP (with
  DNS-over-HTTPS)", "for every key of these providers" and the full Settings path. DONE for the
  Settings path under SIGNOFF I98, whose bullet names it in full (`06b10677`; `INT.md` section
  22.11); the token, the dropped DoH and "for every key" stay open.
- ☐ **Two guard limits in `FIX/AS-BUILT.md` section 18 worded wider than the guard** (`INT.md`
  section 22; NP-DOCS-V9-2, nit, a ROADMAP line under SIGNOFF I93, since it is record wording about
  a test guard and only overstates a limit): the abbreviation limit holds only for a broad denial
  (never read or polled, nothing is pulled, neither is read, reads no data, only Elasticsearch), and
  a narrow denial after an abbreviation still clears ("OpenSearch (e.g. version 2) is not read."
  passes); the named-clause limit holds only when the claim and the denial share one sentence piece,
  joined by a comma or a contrast word, and across a semicolon or a full stop the claim is flagged.
  Qualify both bullets, for example "whose broad denial follows an abbreviation" and "beside, in the
  same sentence, a denial about something else".
- ☐ **The comment above `_GUARD_LIMITS`** (`backend/tests/test_round21_help_center_docs.py`;
  NP-DOCS-V9-3, nit, a ROADMAP line under SIGNOFF I93, since a test comment changes nothing the test
  checks): it says the last three rows are the shapes the guard of `c4dd6f57` flagged and ruling
  I82's refers-back rule and natural denials let through, but the two I91 rows now follow those
  three; reword it to the three rows before the I91 rows, or move the I91 rows above them.
- ☐ **The Pending bullet of `docs/releases/0.2.2.md`** (`INT.md` sections 22.8 and 22.10;
  NP-REC-I92-3 and NP-REC-I96-3, nits, a ROADMAP line under SIGNOFF I93, since it is record wording,
  every commit it names is real and "up to `e9eb55aa`" bounds the range): it names the commits after
  `75c290fe` loosely, as the sign-off of I87 to I96, the setup wizard changes of rulings I89 and
  I94, the I90, I91 and I95 records, up to `e9eb55aa`, and these records (the I96 records carried
  the list on to the later commits), so the deployment guide's enrichment bullet and its registry
  guard in `f9adf822`, the corpus regenerations (`4cf88afe` among them) and the Journal entries
  (`8f1f994d` and `e9eb55aa` among them) have no name of their own. Since the I96 records, "these
  records" means the I96 records, so the I92 records (`a16b7731` to `9b77cfdd`) lost the name they
  had, and the I93 records fixer's commits (`bbcd40ed`, `b80cef89`, `13381d64` and `4ba7db02`),
  which the old wording named only if its "these records" is read as every records commit waiting
  for the push, and the commits of the I96 records review have none (NP-REC-I96-3, which folds into
  this line). On the next pass of the page, name them all as `INT.md` sections 22.2, 22.9 and 22.10
  do. Since the I99 records (`e6080956`; `INT.md` section 22.11), the bullet names the commits after
  `75c290fe` by range up to `954feac6`, as this line asks, and calls the later ones "the I99 records
  after `954feac6`", so the description above is of the bullet before `e6080956`; the commits of the
  I99 records review (`INT.md` section 22.12) fall under that name only if it is read as every
  records commit after `954feac6`, the shape NP-REC-I96-3 found for "these records", so the line
  stays open for them (found by the I99 records review and folded into this line under SIGNOFF I93,
  since it is record wording about a record, not about the product or a public page). Since the I101
  records (`INT.md` section 22.13), the bullet also names by range the commits from `b74e5d06` to
  `94d5ef27`, those of the I99 records review (`99776c0d` to `137649f6`) among them, and calls the
  later ones "the I101 records after `94d5ef27`", so the line stays open, in the same shape, for the
  commits of any review of those records. Since the I103 records (`INT.md` section 22.15), the
  bullet also names by range the commits from `d2807975` to `386ffa87`, those of the I101 records
  review (`4310cd20` to `595cc73f`) among them, and calls the later ones "the I103 records after
  `386ffa87`", so the line stays open, in the same shape, for the commits of any review of those
  records. Since the I105 records (`INT.md` section 23), the bullet says the branch was pushed at
  `579267c3` on 2026-12-28 with the commits after `75c290fe`, the I103 records (`606b54aa` to
  `a6b5f98a`) and their review (`579267c3`) among them, and that its aggregate passed, names by
  range the commits from `6177a8c8` to `e14bbaf8`, and calls the later ones "the I105 records after
  `e14bbaf8`", so the line stays open, in the same shape, for the commits of any review of those
  records. Since the 0.2.1 re-date of 2026-12-31, after pull request 167 merged into `Testing` as
  `dfedfa75`, the bullet also says the branch was pushed again at `e4bf6ba8` on 2026-12-30, that
  the pull request merged and that the merge's `Testing` push run passed; it still calls the
  commits after `e14bbaf8` "the I105 records after `e14bbaf8`", the I105 records review
  (`22c937a3` and `8c66ffce`) among them, so the line stays open in the same shape.
- ☐ **The Round 3 enrichment row of `docs/ENVIRONMENT.md` section 2.3 and section 2.7's keyed list**
  (`INT.md` section 22.9; NP-DOCS-V10-2, nit, a ROADMAP line under SIGNOFF I93, since each
  provider's default is stated correctly by its own clause, the shape predates I95 and the same
  `TLSOC_IPINFO_TOKEN` listing on `DEPLOY.md` is already the NP-DOCS-V9-1 line): the cell I95
  rewrote keeps "all optional + default-off" right after "17 of the enrichment SPI's providers",
  then calls six of those 17 on by default (the three keyless providers and the abuse.ch trio), and
  its key list names `TLSOC_IPINFO_TOKEN`, the optional rate-limit token of IPinfo Lite, which is
  keyless and on by default, as section 2.7's "Keyed, optional + default-off" bullet does with
  `IPINFO_TOKEN`. On the next pass of that page: "the others optional + default-off" in the cell,
  and the token described as IPinfo Lite's optional rate-limit token in both places. The same page
  also gives the short "Settings → Enrichment" in its Round 11 row of section 2.3 and five times in
  section 2.7, where the full path is Settings → Integrations → Enrichment, as `DEPLOY.md` now gives
  it under SIGNOFF I98 (`INT.md` section 22.11; NP-DOCS-V11-3, nit, a ROADMAP line under SIGNOFF
  I93, since Enrichment is the section's real name and is found under Settings, so the short path is
  wording, not a false statement); write the full path on the same pass.
- ☐ **The enrichment providers package docstring** (`backend/app/enrichment/providers/__init__.py`;
  NP-CODE-V10-1, nit, a ROADMAP line under SIGNOFF I93, since it is a code comment and no behaviour
  depends on it): it still lists urlhaus, threatfox and malwarebazaar among the quota-safe keyless
  providers on by default, where since Round 21 their manifests are keyed (`keyless=False`, on by
  default, run once `Secrets.abusech_auth_key` is set), as the `EnrichmentConfig` comment in
  `config.py` already says. Move the abuse.ch trio out of the keyless list.
- ☐ **The Round 3 enrichment list in `AGENTS.md` section 4** (NP-REC-V10-1, nit, a ROADMAP line
  under SIGNOFF I93, since its figures, 17 added in Round 3 and 38 registered, are true and the list
  reads right if abuse.ch counts as one entry): "+17 in Round 3:" is followed by 19 classes, among
  them AbuseIPDB and VirusTotal, the two Wave 1 providers Round 3 refactored behind the SPI rather
  than added. On the next pass: "19 after Round 3 (AbuseIPDB and VirusTotal refactored, +17 new:
  greynoise · ...)".
- ☐ **The ENTRY-LEDGER clause in `INT.md` section 22.9** (NP-REC-I96-1, nit, a ROADMAP line under
  SIGNOFF I93, since it is a statement about the round's ledger, a record, and no built-in
  behaviour, public page or security matter is involved): the entry chunk paragraph calls the I94
  row (`9a6cad8e`) "the one row of this round's ledger that records no merge", but the INT browser
  fix row (measured on `a20b149a` and `3d125c18`), the INT console track row (on `ae8a8aef`) and the
  UIG2 follow-ups row (on `2164c040`) were measured on commits that are not merges, and the wave 1
  package rows FIX to UIL name no merge. On the next pass of section 22.9: "records no merge, as
  the INT browser fix row does", or drop the clause.
- ☐ **The list item counts in the checks on the records of `INT.md` section 22.9** (NP-REC-I96-2,
  nit, a ROADMAP line under SIGNOFF I93, since it is a self-check figure in a research record and
  the property it supports, that no item was folded, holds): the counts (842 in the CHANGELOG, 44 on
  the 0.2.2 page, 87 in AGENTS, 77 in HANDOFF, 578 in `INT.md` before the subsection and the
  ROADMAP's 263 to 269) mix methods without naming them (the CHANGELOG's top-level `- ` lines, the
  pattern `^\s*([-*]|[0-9]+\.) ` for the 0.2.2 page, AGENTS and HANDOFF, the ROADMAP's checkbox
  lines), and the `INT.md` figure is not reproduced: that pattern gives 580 before section 22.9, at
  `e9eb55aa` and at the head, and `^\s*[-*] ` gives 577. On the next pass: name the method once and
  give `INT.md` the figure it yields, or say only that each file's count was equal before and after.
- ☑ **The DONE text of the ticked line for the source saves left after I94** (`INT.md` section
  22.12; NP-REC-I99-1, nit, a ROADMAP line under SIGNOFF I93, since it is record wording, not a
  false record: read whole, the line names the exception two sentences later and points to
  NP-SRC-P12-V1-1, open in the next line, and it is not a public page): its DONE text for
  NP-SRC-P11-V1-1 and NP-SRC-V10-1 says that Close and the last step's **Apply changes** or
  **Launch Agentic SOC** are disabled while a Make primary saves, "so neither closing nor finishing
  the wizard drops the flag", which on its own is untrue, since after one failed completion the
  notice's **Try again** still finishes the wizard during a save (`onRetry={finish}` in
  `webui/src/soc/pages/Wizard.tsx`, with no disabled state). On the next pass of section M: scope
  the clause to the controls it names, for example "so neither Close nor those buttons drop the
  flag". Since SIGNOFF I100 (`7117d3da`; `INT.md` section 22.13) the parenthetical is out of date,
  as `finish` returns while a Make primary saves and Try again is disabled then
  (`retryDisabled={leaveBusy}`), but the clause is still untrue on its own: a Make primary started
  while Try again's completion is in flight still lets the wizard finish during that save
  (NP-SRC-P13-V1-1, open in the line for the source saves left after I100), so this line stays open
  until that is settled or the clause is scoped as above (the I100 documentation verifier's
  reading). The I101 records review (`INT.md` section 22.14) found that this line's own header is
  out of date too: it says the line points to NP-SRC-P12-V1-1, "open in the next line", but the I101
  records ticked that line, so NP-SRC-P12-V1-1 is settled by I100, and the body still gives, in the
  present tense, that Try again "still finishes the wizard during a save" (NP-REC-I101-1, nit,
  folded into this line under SIGNOFF I93, since it is record wording about which ROADMAP line holds
  an id, ROADMAP is not a public page, and read whole the sentence above says Try again is disabled
  during a save and names NP-SRC-P13-V1-1, so no reader is misled about the product). On the same
  next pass of section M: say that NP-SRC-P12-V1-1 was settled by I100 and point to the line for the
  source saves left after I100 (NP-SRC-P13-V1-1), put the "still finishes" reason in the past tense
  or drop it, and keep the scoped clause this line proposes. DONE under SIGNOFF I103: with SIGNOFF
  I102 (`8bcd2451`; `INT.md` section 22.15) the ticked line's clause is true on every path a person
  can take in the Console: a Make primary started first holds every way the wizard finishes or
  closes (I100), and a finish or close started first holds every row's Make primary (I102), so
  neither closing nor finishing the wizard drops the flag; what is left is a page reload or a
  session that ends, SIGNOFF I97's residual, which is neither closing nor finishing (the I102
  documentation verifier's reading), and a click a script sends in the same task as the click that
  starts a transition, which no person can send (NP-SRC-P14-V1-2, in its own line). The clause
  therefore needs no scoping. NP-REC-I101-1 is settled with it: NP-SRC-P12-V1-1 was settled by I100
  and NP-SRC-P13-V1-1 by I102, so this line's header ("open in the next line") and its present-tense
  "still finishes" describe the state before those rulings and are left as written.
- ☐ **The breadcrumb warning count in the checks of `INT.md` section 22.11** (`INT.md` section
  22.12; NP-REC-I99-2, nit, a ROADMAP line under SIGNOFF I93, since it is a self-check figure
  attributed to a verifier's report and says nothing about the product or a public page): its
  account of the documentation verifier's checks gives `build_app_knowledge --check` "two
  breadcrumb warnings on pages this range does not touch", where the check prints five (on
  `docs/automation/rules.md`, `docs/intelligence/knowledge-memory.md`,
  `docs/intelligence/mitre-threat-context.md`, `docs/operations/troubleshooting.md` and
  `docs/releases/known-limitations.md`, none of them changed after `954feac6`, so `954feac6` prints
  the same five), as the same subsection's own checks say. On the next pass of section 22.11: say
  that the check prints five, or quote the two as the verifier's own count.
- ☐ **The record and docs set in the orchestrator's Journal entry of 23:15Z on 2026-12-27**
  (`INT.md` section 22.15; NP-DOCS-V13-1, nit, the I102 documentation verifier's id, a ROADMAP line
  under SIGNOFF I93, since it is a self-check figure in an append-only record, false about a test
  run and not about the product or a public page, and it touches no security): the entry
  (`386ffa87`) gives "The record and docs backend set (38 files) gives 1,212 passed and 7 skipped",
  but the 38 files that match the set's name pattern collect 952 tests; the 1,212 passed and 7
  skipped come from those 38 and the four files named beside them (`test_app_knowledge.py`,
  `test_shipped_content_portable.py`, `test_round21_int_seams.py` and
  `test_round21_primary_manifest_rule.py`), 42 files and 1,219 tests, as the subsections of `INT.md`
  section 22 give the set. The Journal is append-only, so the entry stays as written; later records
  name the set by its files, as `INT.md` section 22.15 does.
- ☑ **The I104 builder's Journal entry** (`INT.md` section 23.13; NP-G1-REC-1, low, a ROADMAP line
  under SIGNOFF I93 and I105, since it is a gap in the completeness of a record: it states nothing
  false about the product, is not on a public page and does not touch security): the builder's
  entry of 18:19Z on 2026-12-30 ("I104 builder, G1 counted against Rules and two more selection
  methods offered") is not in `Journal.md`, so the I104 build itself is not journaled, which the
  AGENTS process rule requires. `c260a758` appended the seven entries from 18:57Z to 21:15Z, and
  `INT.md` section 23.11's Journal row names "the six entries given". The builder's report carries
  the entry, and the orchestrator owns the Journal (AGENTS section 9). On the orchestrator's next
  Journal pass: append the entry verbatim from that report, after the entries already there since
  the Journal is append-only, with a line saying it was added late, and correct section 23.11's
  Journal row to seven given entries. DONE: the orchestrator appended the builder's entry verbatim,
  with a line saying it was added late, after the records review's entries, and section 23.11's
  Journal row now says so.
- ☐ **The record and docs set in `INT.md` section 23.11 and the Journal entry of 21:15Z on
  2026-12-30** (`INT.md` section 23.13; NP-G1-REC-3, low, a ROADMAP line under SIGNOFF I93 and
  I105, since it is a wrong figure about a check in a research record and an append-only entry, not
  about the product, not on a public page and not security): both give "the 45 record and docs test
  files" with 1,348 passed and 7 skipped, but `test_round21_help_center_docs.py` is one of the 38
  files whose names match the set and is named again among the seven beside them, and pytest runs a
  path given twice twice (that file collects 88 tests given twice and 44 once). The set is 44
  distinct files, 1,304 passed and 7 skipped on `c260a758` (1,304 plus that file's 44 is 1,348).
  The two also name different commits for where the checks ran: section 23.11 names `29d4b031` and
  the Journal `51ffadf9`. The Journal entry stays as written; the Journal entry of the I105 records
  review and section 23.13 carry the correction. On the next pass of section 23.11: 44 files, 1,304
  passed and 7 skipped, on one named commit.
- ☐ **The gate verifier's quote in `INT.md` section 23.4** (`INT.md` section 23.13; NP-G1-REC-4,
  nit, a ROADMAP line under SIGNOFF I93 and I105, since it is record wording and the dropped
  sentences are stated in the same section's list of checks): section 23.4 says the reasoning "is
  quoted below as given", but the quote of the gate and settings verifier's reasoning stops before
  its last paragraph, "Ruff fatal set is clean. Dash check is empty." The Console and documentation
  verifiers' quotes are exact. On the next pass of section 23.4: add that paragraph to the end of
  the quote block.
- ☐ **The commit named for I104's settings behaviour** (`INT.md` section 23.13; NP-G1-REC-5, nit, a
  ROADMAP line under SIGNOFF I93 and I105, since it is record wording about which commit did what,
  not a claim about the product, as NP-REC-I92-3 classed the evidence wording of the same page):
  `e5cc5c53` changes only backend tests (`test_round21_selection_compare_api.py`,
  `test_round21_selection_contract.py` and `test_round21_selection_trials.py`); the settings
  behaviour came with the tuple in `config.py` in `9ec58062`, and in `backend/app` only `config.py`
  and `gate.py` changed, both there. The Backend line of `docs/releases/0.2.2.md` says the commits
  after `028a6dd2` change "no backend application code until ruling I104's gate and settings change
  (`9ec58062` and `e5cc5c53`)", which read literally holds, since `9ec58062` is the first of them to
  change it; `RBS/AS-BUILT.md` section 45 and `INT.md` section 23.2 describe `e5cc5c53` as holding
  the settings (a stored `scored` reads as stored and `PUT` takes the two). On the next pass of
  those three: the I104 backend code as `9ec58062`, with its settings cases in `e5cc5c53`.
- ☐ **The ENTRY-LEDGER basis in `INT.md` section 23.10** (`INT.md` section 23.13; NP-G1-REC-6, nit,
  a ROADMAP line under SIGNOFF I93 and I105, since it is wording in a research record about a
  record): the entry chunk paragraph takes no ledger row "as I105 asks for a row only when it
  changes", but I105 names the ENTRY-LEDGER among the records with no such condition, and I104 says
  only "The entry chunk is measured and reported." Taking no row matches precedent: the 0 B wizard
  change of I89 (`1dfbac32`) has no row (`INT.md` section 22.5). On the next pass of section 23.10:
  cite that basis (I104 was not a merge and did not change the chunk, as with I89), or add a 0 B
  row.
- ☑ **The G1 timing in two I104 verifier Journal entries** (`INT.md` section 23.13; NP-G1-REC-7,
  nit, a ROADMAP line under SIGNOFF I93 and I105, since it is record wording in the agents' own
  history entries, which a rewrite would misquote, and nothing about the product is false): the
  entries of 18:57Z on 2026-12-30 (the I104 Console verifier, "Weighted score and AI picks can be
  chosen, and Similar description is held back") and 19:13Z (the I104 gate verifier, "Weighted
  score and AI picks from a shortlist join the offered methods") say the other methods can be
  chosen, and neither says the G1 rule was set after the second holdout was read, which I105 asks
  of each record that says so. The entries are verbatim copies of the agents' own and the Journal is
  append-only, so they stay as written. DONE under SIGNOFF I105 as the records verifier proposed:
  the Journal entry of the I105 records review and `INT.md` section 23.13 say that the G1 rule
  letting Weighted score and AI picks through was set after the second holdout was read, against
  RBS-D25, and that this applies to those two entries; the 21:15Z records entry already gives it.
- ☐ **The rewrap of the Round 21 status bullet in `docs/HANDOFF.md`** (`INT.md` section 22.12;
  NP-REC-I99-3, nit, a ROADMAP line under SIGNOFF I93, since it is wording and layout in an
  onboarding record the Help Center leaves out with `exclude_docs`, its rendering is unchanged and
  nothing it says about the product is false): the rewrap dropped the "and" before I95, so the
  clause reads "(NP-DOCS-V8-1) I95 has the Round 3 row ..." with no comma or conjunction, and left
  six continuation lines of the list item at column 0 (those starting "is on every step", "else,
  and", "**How to run what is new:**", "Center's Guided tours page", "--check`" and "keeps the
  guides current."), which Markdown reads as lazy continuations, so the list and the code span
  `python scripts/build_key_guides.py --check` render as before. On the next pass of HANDOFF:
  "(NP-DOCS-V8-1), I95 has" and the six lines indented by two spaces, as the rest of the bullet is.
  The I101 records (`INT.md` section 22.13) replaced the open item those first two lines belonged
  to, so the lines starting "is on every step" and "else, and" are gone and the new text is
  indented; the other four lines and the run-on clause are as they were, so the line stays open for
  them.

Each item ends with: `pytest -q` green (keep the count current), full docs+app
`npm run build` + `npm run test:strict` clean, **#3 `decide()` byte-identical**, additive + zero new runtime deps
where possible, and docs + Journal updated. Commit or publish only after intentional,
explicit authorization.

## Shipped (Phase 1)
- ☑ Backend spine + 5 surfaces + tests (49 green); both plugin zips; full docs.
- ☑ 8.19.12 plugin build (legacy `kibana.json`, Node 22.22.0, import-alias port).
- ☑ AGENTS.md (with CLAUDE.md forwarder), Journal.md, docs/ENVIRONMENT.md, this ROADMAP.

## Progress (this cycle, newest first)
- ◐ **Round 20: investigator log access, alerts and event logs told apart, threat hunting
  and the daily event review, the chat page rebuilt and a Health page** (branch
  `claude/round20`, folding into the untagged 0.2.1 candidate). Investigations can read every
  log source (opt-in, `investigator_logs.mode` stays `v1`) with an opening read, a case
  window, a read cap and grounded citations, a read list on the AI investigation tab and a
  live comparison with your analysts' classifications (INV-01, 02, 03, 05; INV-04 in part);
  every agent log read is audited before it is sent and shares one read limit per source; every
  row chat and the investigator see carries its record kind. Chat hunts with four code-built
  tools, six library hunts and a checked hunt outcome; 18 use cases (9 tested) and an
  evaluation corpus with a CI lane; the daily event review at 06:00, off by default, with
  leads, Promote, lead triage (off) and the Hunts page (HUNT-01 to 03, 05 to 10, PUSH-01,
  REV-01 to 05, REV-08). The chat page is rebuilt; Settings gains a Health page of 45 checks;
  the rollback lane boots v0.2.0 against this release's data. An integration review of the
  merged tree confirmed 42 of 48 findings, all fixed. `decide()`, `engine/risk.py`,
  `engine/signatures.py` and `engine/case_manager.py` untouched; one KV namespace (`hunts`);
  no new index, table or dependency. See `docs/research/2026-12-round20/`.
- ◐ **Round 19: event logs beside alerts, the Logs explorer, source pages and Test
  connection, runbook trial telemetry and a standardisation sweep** (branch
  `claude/round19`, folding into the untagged 0.2.1 candidate). A cluster from a feed
  declared as Events goes to an investigation only on a signal, the rest wait as Event
  activity in Case Manager, and event investigations stop at `budget.events_share` (60%) of
  the AI budget so alerts keep the rest.
  The Logs explorer searches every source with one query language (HUNT-04) through one
  event table and one event sheet. Each source has a page and a Test connection of 21
  checks (receiver checks for push sources), and one resolver sends each saved key only to
  its own address. An integration review of the merged tree found 42 problems, all fixed in
  five groups with five more items (47): the key-address rule on every path, Event activity
  out of the open figures and the lifecycle clocks, module values never allowlisted as rules,
  Logs search on push sources, the source Events tab on the one event table, Demo data and
  time zones. Runbook trials gain an always-present control, Move back to trial, telemetry
  in six sections, a Trials panel and a Performance view. The UI foundations and the sweep
  bring `@/lib/time`, table density and time zone, one range picker, `CaseStatus`,
  `SeverityWord` and measured smoothness. `decide()`, `engine/risk.py` and
  `engine/signatures.py` untouched; one KV namespace (`source_tests`); no new index, table
  or dependency. See `docs/research/2026-12-round19/`.
- ◐ **Round 18: chat log querying on Elasticsearch, a visual case Summary and interface
  fixes** (branch `claude/round18`, folding into the untagged 0.2.1 candidate). Entity
  questions from chat (`investigate_entity`, `log_fields`, the entity filter and new group
  fields on `search_logs` and `log_stats`) over every role field, typed from `_field_caps` on
  the read-only key; per-source KQL and Query DSL blocks with Open in Logs; one `ES_QUERY`
  audit row per source read; View event and `GET /api/logs/event`; the per-question read cap
  `chat_agent.max_log_reads_per_turn`; a Demo Elasticsearch source and an operator probe. The
  Summary as an incident overview (Situation band, AI summary with key findings, Response,
  Attack chain, Activity on two lanes, Scope, Related cases from the triage read's
  `related`). Eleven interface fixes from a heuristic sweep. The threat hunting plan is
  backlog L. `decide()`, `engine/risk.py` and `engine/signatures.py` untouched; no new KV
  namespace, index, table or dependency. See `docs/research/2026-12-round18/`.
- ◐ **Round 16: visible AI work, a segregated Case Manager, a quiet sign-in, explainable
  numbers, reachable records, What's new and release 0.2.0** (branch `claude/round16`, PR to
  `Testing`). The AI run registry, `GET /api/investigations/active` and the header chip, queue
  mark, navigation count and close warnings (the run's result stays authoritative); a
  non-blocking Reinvestigate that updates a closed case in place; one EventSource per page; the
  Case Manager without a page header, with the `[` fold, six tabs one lane each and the case
  facts inspector; the sign-in page on Console tokens with a label-only Remember me; the
  Explain kit with recorded risk inputs, the recorded decision gate, the server SLA reading and
  `GET /api/metrics/explain`; `GET /api/cases/{id}/events` and `/usage`, View all fields and
  trace Details; the Communication group with What's new and its notes guard; 75 bug fixes
  covering all 81 bug-hunt ids; version 0.2.0, the `ARYDESTROYER/Kavach-AgenticSOC` identity
  and Apache-2.0. `decide()` and `engine/risk.py` untouched; KV only; no new dependency. See
  `docs/research/2026-11-round16/SPEC.md` and backlog K above.
- ◐ **Round 15: an RBAC switch, honest setup copy, Team activity, screenshots, auto-close
  review and a calmer Case Manager** (branch `claude/round15`, PR to `Testing`). The
  Role-based access switch on Roles & permissions and `PUT /api/rbac` (`PUT /api/settings`
  answers `409 rbac_switch_moved`); truthful setup-wizard readiness (`ai_runtime_ready`);
  the Team activity page from the audit log under `team:view`; a close dialog with one
  classification question, actions taken and an optional rating; screenshots on cases in
  the `case_files` KV namespace; a random, capped review of automatic closes recorded as
  independent ground truth; the five-tab Case Manager with a calmer queue, header and facts
  rail; structured audit rows for human case work; re-investigation that keeps people's
  work. `decide()` untouched; KV only; no new dependency. See
  `docs/research/2026-11-round15/SPEC.md`.
- ◐ **Round 14: one console grammar, a Dashboards library, an audit log you can use, rule
  drill-down and one Runbooks feature** (branch `claude/round14`, PR to `Testing`). The sign-out
  notice without a duration; the Audit log page (scopes, search, inspector, audited CSV and JSON
  Lines export, `audit:export`) with new record fields and audit-before-visible writes; the
  Dashboards library behind the Overview entry (the Cyber Defence Center as Default and landing
  page, three built-in boards, personal boards; `GET /api/metrics/breakdown`); the Overview
  without band headers; tripled chat Timeouts and capacity defaults; the rule sheet from every
  rule name with exact rule filters on Logs and Cases; named severity levels with top rules and
  Split by; the docked navigation rail, the Overview grammar on every page and grouped
  Settings; and one Runbooks feature replacing playbooks (governed versions, a per-case run
  with a Next step card, 12 built-ins, a one-shot audited migration, `runbooks:run` and
  `runbooks:publish`). Deferred items are in section I above; records in
  `docs/research/2026-10-round14/SPEC.md` §11.
- ☑ **Round 13, chat: dynamic suggestions and a neater chat** (branch `claude/round12`, merged
  into `Testing` through PR #132). Dynamic $0 starters computed by code under each viewer's grants
  (`GET /api/chat/starters`, `POST /api/chat/starters/events`, the `chat_starters` KV
  namespace), a bottom-anchored start stack with a catch-up line, a thread catch-up line,
  Case Manager case chips, anchored follow-ups, conversation titles from the first answer,
  a 42rem reading column with compact and wide blocks, quiet block headers with one shared
  scope line, the cost on the meta row with tokens in the usage card, and Demo answers for
  every starter. Deferred items are in section H above; records in
  `docs/research/2026-10-round13/SPEC-chat.md` §10.
- ☑ **Round 12: chat without limits, working indicator, Remember me, reports, Overview,
  Case Manager** (branch `claude/round12`, merged into `Testing` as `db8d935`, PR #131). Chat questions run without
  per-question caps (loop guards, continuation, conversation summary), outside the daily
  and monthly AI budget with an optional daily chat cap; exact aggregates over any window
  (`case_stats`, comparisons) for chat, exact store-wide dashboard totals, and dashboard
  window figures exact up to 20,000 cases per window (lower bounds beyond it);
  clarify, reports from chat, step inspector, ratings, Add to case, prompt library and
  promptbooks, `/compact`, Ask AI chips, width preference; the left-nav working
  indicator with live rejoin; Remember me; Word/Excel exports and reliable downloads;
  Overview bands and Deeper analytics; Case Manager queue/header/close dialog and the
  analyst-classification headline (the "closed as FP still Undetermined" fix).
  Deferred items are listed in section G above.
- ☑ **Pre-Stable Intelligence evidence hardening** — review-first analyst-grounded
  tuning + Approvals RBAC; pending/approved memory trust; confirmed-only resolved-case
  reuse; RAG toggle/embedding reconciliation; durable CAS playbooks with dry-run and
  coverage; exact selected/consulted procedure provenance; scheduler health; cadence-
  reconciled campaigns; and query-proven telemetry-source recommendations. Aggregate
  Effectiveness remains non-causal and preserves insufficient evidence.
- ☑ **Backend deep-audit hardening — 47 findings fixed** (`c5516e5`→`abd0385`,
  2026-07-14/15, on `Testing`, **local / not pushed**). A 24-subsystem-auditor Workflow
  over the whole backend, every finding adversarially re-verified against the source →
  47 verified (0 crit / 10 high / 24 med / 13 low). All fixed **one atomic commit per
  finding, no co-author**, each with a regression test. Security (fence `#9` injection,
  route authZ, OIDC hardening, key-leak), concurrency (KV CAS + real `put_if`), ingestion
  durability (durable receiver cursors, pagination cap, no duplicate closed clusters,
  drain fairness), correctness (MTTA human-ack, timestamps, ModSec, batch cache, severity
  scale, campaigns, tuner), and resource bounds (SSE/cache/rate-limit/lock/demo). **#3
  verified clean — `decide()` untouched.** Green: **1942 pytest** (0 fail; +55 tests),
  webui **1349 Vitest / 240 files** unchanged, build + lint clean. See `CHANGELOG.md`
  `[Unreleased]` + the 2026-07-15 `Journal.md` entry.
- ☑ **Round 10 — "Autopilot & Comprehensive Ingestion + motion.dev"** (committed on
  `Testing`; after the deep-audit hardening pass the candidate verifies **1942 backend
  tests** green + webui **1349 Vitest** green / 240 files + build clean (entry **285.91 kB**,
  a lazy `motion` chunk **83.85 kB**, never modulepreloaded) + eslint **0 errors**
  (0 warnings); `engine/case_manager.py` `decide()` **byte-identical**;
  `risk.py`/`signatures.py` **untouched**; **zero new runtime deps except the
  deliberate `motion` 12.42.2**). A **behavior change**: the suite now reads +
  reasons over everything and runs tuning observation/recommendation **by default**;
  the current governance layer keeps preference writes review-first unless
  confirmed-evidence auto-apply is explicitly enabled.
  - **Comprehensive ingestion** — `background_scan_enabled` is now **default TRUE**:
    every event from every source is correlated + risk-scored (0–100) + made visible.
    `events`-role clusters auto-forward to the strong-LLM investigation via a
    **deterministic risk gate** at `risk_score >= auto_investigate_risk_floor`
    (default **70** — below-floor stays a **$0 candidate, never dropped, #4**);
    `alerts`-role feeds bypass the gate AND correlate `mode=EVERY` so every alert
    becomes exactly one case (same-signature bursts still coalesce onto one open
    case). A per-source per-tick cap (`caps.max_auto_investigations_per_tick=25`)
    throttles volume — cap-deferred candidates **drain** to investigation on later
    ticks as headroom frees; investigations run **sequentially**; the push path is
    symmetric with pull; **the daily budget is the global spend bound** for the
    pipeline (since Round 12, Workspace and Case Manager chat are outside its daily and
    monthly ceilings; their only bound is the optional daily
    `chat_agent.chat_daily_cap_usd`, off by default).
  - **Smart defaults / autopilot** (default-ON, $0/#3-safe) — `ThresholdTuning`
    (`shadow_eval` forced on), Campaigns, CrossSourceCorrelation, SlaPolicy,
    PriorityMatrix, realtime SSE, the ThresholdAutomation engine (empty ruleset),
    and Baseline (producer + a silent-source detector) all flip ON. **Still opt-in:**
    Batch, warning-only budget behavior, default notify/run-playbook rules,
    baseline-driving investigation. A new `Preferences.autopilot_profile` dial
    (`conservative` / `balanced` / `aggressive`, default `balanced`) scales
    `(risk_floor, daily_usd, cap)`: conservative **90 / $5 / 10** · balanced
    **70 / $10 / 25** · aggressive **40 / $50 / 100**.
  - **Default budget backstop** — `BudgetConfig` default `enabled=True`,
    `daily_usd=$10`, `soft_warn_pct=0.80`, `on_exceed="block"` (over-budget →
    `NEEDS_HUMAN`, never a close, #3) — so "read everything by default" can't
    become "spend everything." (Closes the long-standing Wave-2 leftover; see
    above.)
  - **Migration** — auto-adopt + a one-time banner: a stored pre-overhaul config
    adopts the new ON defaults (an `autopilot_config_version` marker) and sets
    `show_autopilot_banner=True`; the `AutomationNudge` card is **inverted** into
    an "autopilot is ON — here's what it's doing / turn off" reassurance card;
    explicit opt-outs set *after* the marker are preserved; tuner `shadow_eval`
    is force-on for migrated tenants.
  - **Coverage observability** — a per-source last-poll snapshot
    (`last_poll_at`/`last_poll_ok`/`last_poll_error`/`events_per_min`/`silent`) on
    `GET /api/sources/health` (additive fields) + multi-feed failure detection (a
    source whose feeds all raise now reports `ok=False`); `AuditDoc.source_id`
    (+ the ES `AUDIT_MAPPING` keyword) enables `GET /api/audit?source_id=`; a new
    `GET /api/sources/coverage` rollup (`sources_total`/`sources_enabled`/
    `sources_silent`/`events_per_min`/`alerts_triaged_24h`/`worst_last_event_seconds`).
    Webui: a Sources coverage banner + server-truth per-row status, an Overview
    coverage tile, and an honest "awaiting/candidate" stage in the Noise-Reduction
    funnel.
  - **motion.dev** — one new runtime dep, `motion` 12.42.2 (`framer-motion` was
    removed in Round 5), LAZY behind `LazyMotion` + `m` + `domAnimation` +
    `MotionConfig reducedMotion="user"` — lands in a lazy **~83.85 kB** chunk while
    the entry chunk holds at **281.44 kB** (< 400 kB ceiling, never
    modulepreloaded). Animates route/page transitions, the CaseDetail tab enter,
    the Cases bulk-bar exit + row reflow, the NavSidebar rail, and dashboard KPI
    count-ups (`AnimatedNumber` dynamically imported into `KpiTile` so it stays
    lazy); reduced-motion honored (count-ups snap instead of animating).
  - **Standards cited** (industry-grounded, not invented): risk floor **70** = the
    Elastic entity-risk "High" band start (cross-vendor High midpoint ~70); tuner
    `min_samples=30` / Wilson 0.95 lower-bound / modified-z 3.5 / bounded ±1 nudge /
    `target_fp_rate=0.10`; baseline warm-up **14d** (Sentinel UEBA) / modified-z 3.5;
    anomaly alert threshold **75** (Elastic ML); `daily_usd` **$10** ≈ a coffee
    budget, ~10× below AI-SOC entry pricing.
  - **Process** — research (vendor + standards) → code (5 batches) → adversarial
    verify (found **5 major + 6 minor**) → fix (all) → re-verify.
  - **12 non-negotiables held** throughout. Note: #10 ("sane defaults") now *means*
    smart-autopilot-on — that is the point of this round. #3 (`decide()` is the sole
    close/escalate authority) still holds without exception: the risk gate is
    **routing only** (it reads `compute_risk()`'s existing output; it never changes
    scoring or `decide()` itself).
  - **Open follow-ups:** see "Remaining / backlog → D. Round-10 follow-ups" above
    (global per-tick cap threading, the reputation-in-routing-gate opt-in, batch
    staying opt-in, OTEL/scale-out unchanged).
- ☑ **Round 9c — dashboard rebuilt from scratch + cleaner Cases + real MTTD/first-
  response MTTR** (`20118a7 → ceba59d → c4d1bb6 → 2cc94c5`, PR #27; backend **1708
  pytest** green + webui **1268 Vitest** green / 229 files + build clean (entry
  **279.32 kB**, gzip 82.55 kB) + eslint **0 errors** (3 warnings); `engine/
  case_manager.py` `decide()` **byte-identical**; **zero new runtime deps**). Overview
  rebuilt Prisma/XSIAM-style: a 5-tile alert/case KPI micro-strip → a hero row (Active
  Risk Index + a resolved-cases donut + an open-cases donut, each with a real
  previous-window trend delta) → the full-width Noise-Suppression ribbon now flowing
  `ingested → clustered → cases → auto_cleared → escalated → closed` with a new
  terminal **"closed by human"** stage → a burndown/timing/top-open-cases row. Real
  **Mean Time To Detect** (`Case.first_seen_millis` → case creation) and **Mean Time
  To Respond as the first HUMAN response** (the ACK clock — assigning/investigating/
  escalating/on-hold all count — NOT the dwell-to-resolution clock, which a same-round
  validation pass caught crediting an AI auto-close as a "human response" and fixed).
  Cases list rebuilt (a 6-tile incident-summary strip, monogram Assignee column). All
  advisory/read-time — `decide()` never reads the new timing fields (#3). Developed on
  `claude/ui-ux-improvements-7nq5be` (off `Testing` `1ab98f2`); merged into `Testing`
  via **PR #27** (`559ce88`, current HEAD). No `docs/research/` folder (done
  efficiency-first) — see `Journal.md:1474-1482` and `CHANGELOG.md`.
- ☑ **Round 9b — dashboard reimagine + hover-to-expand sidebar + CaseDetail Timeline/
  Investigation split** (`71153f2 → 283aa59 → b0d8747`, PR #26; webui **1264 Vitest**
  green / 228 files + build clean (entry **279.3 kB**); backend pytest unchanged from
  Round 9; `decide()` byte-identical; zero new deps). Hover-to-expand sidebar
  (collapsed rail hover/focus-expands to a floating drawer, no reflow); Noise-Reduction
  reverted Round 9's flat stage-bars back to a flow ribbon (per user preference,
  with per-stage hover detail) and dropped the "LLM Spend" tagline; the Overview
  reorganized into a dense multi-zone grid (KPIs → response timing → noise →
  attention-queue/severity/outcome-donut → top lists); CaseDetail — Timeline = "what
  happened" only, a separate Investigation tab holds the AI assessment + pinned
  `DecisionCard` + full trace, the Sheet widened to `max-w-[min(98vw,1400px)]` with an
  "Open in new tab" button, and the Overview redone as a Decision-Brief hero + a
  SOURCE SAYS/AGENT FOUND/CODE DECIDED provenance row. Merged into `Testing` via
  **PR #26** (`749bce6`). See `Journal.md:1467-1472` and `CHANGELOG.md`.
- ☑ **Round 9 — 11-ask UI/UX overhaul + a local LiteLLM model provider**
  (`709e758 → d13b6f0 → 1adc5ce → 26c4266`, PR #25; backend **1696 pytest** green +
  webui **1252 Vitest** green / 227 files + build clean (entry **278.7 kB**) + eslint
  **0 errors** (3 warnings); `decide()` byte-identical; zero new deps). A 12-agent
  research + codebase-mapping fan-out → design briefs → disjoint-file implementation
  agents → 3 full test passes → a 4-agent adversarial validation → a fix pass. Removed
  the redundant in-page tab strips duplicating the left nav; Overview — LLM Spend off
  the hero (→ 5 alert/case KPIs), a bigger notched Active Risk Index card; Noise-
  Reduction redesigned as clean horizontal stage bars + a disposition row; Sources
  rebuilt as a QRadar-style "Log Source Management" `DataTable` (backed by a new
  `api.sourcesHealth()` over the existing `GET /api/sources/health`); CaseDetail —
  Investigation → Timeline (what-happened + collapsible trace) and Overview split into
  "Reported by source" vs. "Our assessment"; Login/Wizard polish; a new **local/
  self-hosted LiteLLM (OpenAI-compatible) model provider** (zero-migration custom-
  models KV store, `POST/DELETE /api/llm/models/custom`, a non-metered `POST
  /api/llm/providers/test` probe, $0 pricing, an optional `litellm_api_key` secret).
  The validation pass also fixed a **pre-existing bug**: the shared `POST
  /api/sources` dropped `configured_secrets`/`created_at` on every toggle/bulk/
  make-primary call (now carried forward + regression-tested). Developed on
  `claude/ui-ux-improvements-7nq5be` (off `Testing` `1ab98f2`); merged into `Testing`
  via **PR #25** (`a69233b`). No `docs/research/` folder (done efficiency-first) —
  see `Journal.md:1457-1466` and `CHANGELOG.md`.
- ☑ **Round 8 — UI cleanup + glitch fixes (user feedback)** (`58745fa → 91aae40`,
  PR #24; backend **1678 pytest** green + webui **1238 Vitest** green / 223 files +
  build clean (entry **~282 kB**) + eslint **0 errors** (3 warnings); `decide()`
  byte-identical; zero new deps). The Active Risk Index back in its own card; the
  Cases sticky-header glitch fixed (a double-nested-overflow root cause); the
  Noise-Reduction funnel redesigned as a horizontal QRadar-style Sankey ribbon; the
  Security Command Center header de-carded to a plain big title; CaseDetail Overview/
  Threat tabs deduped and Chat rebuilt on the shared `ChatPanel`; reinvestigate fixed
  to rebuild from stored case evidence when the log window has aged out. See
  `docs/research/2026-07-round8/IMPLEMENTATION.md`.
- ☑ **Round 7 — Security Command Center overhaul + Noise-Reduction funnel**
  (`850600f → 1b9ac90 → e40f0bc → 7355a9a`, PR #23; webui **1238 Vitest** green;
  `decide()` byte-identical; zero new deps). Overview reborn as the **Security
  Command Center** (Active Risk Index with a `(?)` explainer, honest MTTA/MTTR/Dwell
  tiles, live-delta KPIs, Top-Contributors); a durable-counter Noise-Reduction
  alerts→cases funnel (`GET /api/metrics/noise-reduction`); the Cases severity-column
  bug fixed + a shared `source|ai|code` `ProvenanceTag`; CaseDetail retold 8→5 tabs
  (facts → AI assessment → pinned deterministic `DecisionCard`); feedback folded into
  the close dialog; an Auto-closed-by-AI badge; a motion system. A 14-agent
  adversarial QA caught + fixed 8 real bugs (2 funnel-correctness). See
  `docs/research/2026-07-round7/`.
- ☑ **Round 6 — fleet glitch-hunt + integration polish (464 adversarially-verified
  findings fixed)** (one commit on `Testing`; backend **1613 pytest** green + webui
  **1051 Vitest** green / 199 files + build clean (entry **281.6 kB**) + eslint
  **0 errors** (3 warnings); `decide()` byte-identical; zero new deps). A ~500-agent
  Opus fleet audited every webui source file (155 units incl. 12 thematic deep-dives +
  4 API-contract audits); every finding adversarially verified (466 claimed → 464
  confirmed → 423 fixed, 47 refuted) across 30 conflict-free fix batches + a closer
  wave. Flagship: the custom-dashboard view-mode stacking bug (`packWidgets` + curated
  per-role default layouts), `PageContainer` as the ONE width authority, CaseDetail
  PATCH 405s fixed, the rules version ledger made real (rollback live), `SecretField`
  unification (per-source connector secrets no longer dropped), honest KPI deltas,
  WCAG-AA contrast in both themes, and the beginner `AutomationNudge` (one-click
  recommended automation, #3-safe). See `docs/research/2026-07-round6/
  IMPLEMENTATION.md`.
- ☑ **Round 5 — "UI/UX overhaul + rules customization + custom dashboards + loose coupling"
  (9 goals G1–G9 + a 16-dimension adversarial audit)** (branch `Testing`; backend **1461 →
  1601 pytest** green + webui tsc/vite clean (entry chunk **537 → 264 kB**) + **273 → 625
  Vitest** green; eslint **0 errors** (4 warnings; `jsx-a11y` 48 → 0); **`engine/case_manager.py`
  `decide()` byte-identical vs the pre-Round-5 baseline `27f0983` (#3)**, #6 one-ledger-write-per-
  call preserved (no preview/what-if/dashboard path bills the LLM), #2/#9/#10 upheld, `PUT
  /api/settings` deep-MERGE intact, **all API paths byte-identical**; on net the webui shed a
  runtime dep (removed `framer-motion`, added LAZY-only `react-grid-layout`) and the backend
  added **zero new runtime deps**. Design + what-shipped: `docs/research/2026-07-round5/`
  (`PROPOSAL.md` + `DESIGN_STANDARD.md` + the `understand/` maps + `RESEARCH_*.md` +
  `IMPLEMENTATION.md` + `AUDIT_FINDINGS.md`). 12 commits `5ab7c05 → 0e99c76 → 9854c36 →
  7c86706 → f50e0b2 → 3e447da → b661bc8 → 830e836 → d3801f9 → a9e2b49 → 8b91fc0 → 05552c7`.
  Since merged + pushed to `origin/Testing` (superseded by Rounds 6–9c above).
  - ☑ **G1 cohesive color & type system** (`0e99c76`) — a single **Radix slate + blue**
    foundation + **3 orthogonal semantic axes** (severity / status / verdict), each a
    `token`/`-foreground`/`-text` triple with **MEASURED WCAG-AA in both themes**; Okabe-Ito
    chart ramps + viridis; self-hosted **Inter** + **JetBrains Mono**. `label → token`
    authority (components consume the token, never a raw hex).
  - ☑ **G2 ONE design standard** (`9854c36`, `3e447da`) — shadcn/Radix/Tailwind enforced
    end-to-end (shared primitives + ONE card grammar + the `label → token` authority) adopted
    by a **codemod**; ~15 new shared components/primitives (`Field`/`SegmentedControl`/
    `ConfirmDialog`/`NumberField`/`LabeledSlider`/`SecretField`/`TagInput`/`IconButton`/
    `PageContainer`/`TimeRangePicker`/`DashboardGroup`/`collapsible`/`typography`); the
    **CaseDetail god-file split 4210 → 1529** LOC (no contract change; the unified Close-with-
    disposition still posts the existing close → `decide()`, #3).
  - ☑ **G3 Settings decluttered** (`7c86706`) — the **2673-line god-file → a data-driven
    registry + `pages/settings/*` section files** (**575** LOC of shell); **6 → 5** groups;
    **Security promoted to top-level**; **≤2 nesting levels**; **33 redirect tests** preserving
    every deep link + anchor; `PUT /api/settings` deep-MERGE intact. Fixed the **auto-close
    dead-field** bug (the flagship toggle wrote a field `decide()` never read → now writes
    `prefs.auto_close`, the exact field `decide()` reads; `decide()` byte-identical).
  - ☑ **G4/G5 denser wide dashboard + compact hero** (`f50e0b2`) — a `PageContainer`
    wide/fluid mode killed the `max-w-[1400px]` cap → a **three-zone** layout (G4); the ~176px
    `HeroPanel` merged into a **~52px `PageHeader`** (G5); `KpiTile` delta-by-sign fix.
  - ☑ **G6 rules customization** (`b661bc8`) — a **Detection & Rules** home over **3 tiers**
    (detection-match/threshold · anomaly/baseline · case-automation), a **polymorphic editor**
    + flat condition builder, a **Test/Preview vs. recent data** that **NEVER calls `decide()`
    / NEVER bills the LLM** (backed by the new read-only `POST /api/triage/preview-decision`
    wrapper over the pure `decide()`), a **version ledger + rollback** (`stores/rule_versions.py`),
    threshold `NumberField`/`LabeledSlider`, asset/SLA/priority/suppression editors. Backend
    `api/routes_rules.py`; new webui `soc/rules/*`.
  - ☑ **G7 custom dashboards** (`830e836`) — a **widget registry reusing the existing
    tiles/charts**, a per-user drag/resize grid (**`react-grid-layout`, LAZY edit-mode only**),
    a **zero-migration `DashboardStore`** (`stores/dashboards.py`, KV-doc), per-role defaults +
    clone-to-customize (`UserPrefs.dashboards` + `CustomizationConfig.default_dashboards`).
    Backend `api/routes_dashboards.py`; new webui `soc/dashboard/*` + `pages/Dashboards.tsx`.
    (Delivers the Tier-3 #11 "Dashboards builder" backlog item.)
  - ☑ **G8 loose coupling** (`d3801f9`) — a single **`FEATURES[]` registry** (`soc/registry.ts`)
    deriving **nav + routes + palette**; `useNavigate()` replaces the `onNavigate` prop-drill;
    **`React.lazy` code-splitting restored** (entry **537 → 264 kB**); `routes.py` **decomposed
    into domain routers — paths byte-identical**; a generic `EntryPointRegistry`, `Protocol`
    narrowing, and **`openapi-typescript` type generation**; typed config endpoints (baseline/
    campaign/batch); new `soc/hooks/*`.
  - ☑ **G9 a11y + adversarial audit** (`a9e2b49`, `8b91fc0`, `05552c7`) — `SEMANTIC_ICON`
    non-color signalling, **WCAG-2.2** criteria, **`jest-axe`**, **20 `jsx-a11y` rules at
    error** (findings **48 → 0**), `Field` labels associated, flaky tests stabilized. A
    **16-dimension adversarial audit → 23 findings, 9 must-fix, ALL resolved + regression-
    tested** (C1 dashboards couldn't persist · H2 rules verdict case-bug · H3 a dashboards
    path billed the LLM · H4 19 unnamed comboboxes · M1–M4) + a polish sweep (P1–P18).
  - ☑ **Bugs fixed (from the maps + audit)** — beyond auto-close/KpiTile above: wizard
    cosmetic demo toggle · clipboard-over-http · misc-prefs clobber · automation impossible-
    verdict · roles perm mismatch · no-confirm destructive close (now `ConfirmDialog`-gated) ·
    campaigns read-perm gate · dead `initAdmin` stub · `request_approval` dead-end · tuning
    row always-"Active" · a SQL sort no-op · a `derive_priority` disagreement.
  - ☑ **Deps** — **removed `framer-motion`** (zero importers); **added `react-grid-layout
    ^2.2.3`** (runtime, LAZY edit-mode only); dev-only `@fontsource-variable/inter`,
    `@fontsource/jetbrains-mono`, `@tailwindcss/container-queries`, `openapi-typescript`,
    `jest-axe`/`@axe-core`, `eslint-plugin-jsx-a11y`. Backend **zero new runtime deps**.
- ☑ **Round 4 — "fix the logic, fine-tune the product" (3 bugs + 12 requests, Waves 0–6)**
  (branch `Testing`; backend **1234 → 1461 pytest** green (W0 1235 · W1 1253 · W2 1263 ·
  W3 1371 · W4 1437 · W6 1461) + webui tsc/vite clean + **205 → 273 Vitest** green; eslint
  **0 `react-hooks/rules-of-hooks` errors**; **additive + default-OFF, zero new runtime deps,
  `engine/case_manager.py` byte-identical throughout (#3)**, #6 one-ledger-write-per-call
  preserved, the 12 non-negotiables held. Design + what-shipped:
  `docs/research/2026-07-round4/`. Commits `3aeab6c → 41ee54b → f7509a3 → b07f172 →
  11ea46e → 3c68cf5 → 1df27ac` (+ the docs wave `068ede4`). Since merged + pushed to
  `origin/Testing` (superseded by Rounds 5–9c above).
  - ☑ **3 bug fixes** — (1) **single-source poller** → NEW `engine/poller_manager.py`
    fans out over EVERY enabled PULL source (per `{source.id}:{feed.id}` cursor + legacy-
    `"primary"`-cursor-collision guard + per-`cluster_signature` in-flight lock so concurrent
    sources never duplicate a case, #4); (2) `claude-opus-4-8` mispriced $15/$75 → **$5/$25**
    + cache/batch rates now applied + wired the dead `providers.with_retry()`; (3) `acknowledge`
    → `CaseStatus.INVESTIGATING` (was `None`).
  - ☑ **Adaptive threshold auto-tuning** — `engine/threshold_tuner.py` + `stores/tuning.py`:
    nightly deterministic observer (Wilson-LB + min-samples + EWMA + shadow-eval), bounded +1
    rule-`n` / feed `severity_floor` with `ActionType.TUNING` audit + rollback; DROPs → HITL
    Proposal; config-writer only, NEVER imports `decide()`/risk/signature; **default OFF**.
    *(Round 10: flipped the observer to **default ON** as part of the autopilot bundle,
    with `shadow_eval` force-on. The current policy additionally learns only from
    analyst-confirmed outcomes and routes changes to Approvals by default.)*
  - ☑ **Two-tier alert/event ingestion** — `engine/event_detection.py` (EVENT-feed cheap-first
    funnel: pre-aggregate → rules → anomaly → batched Haiku detection) whose survivors re-enter
    the SAME correlate/decide pipeline (#3/#4), #9-fenced, #7 aggregate-only; ALERT feeds stay
    realtime per-alert. Gated default-OFF (engages only when batch + baseline both enabled).
    *(Round 10: `background_scan_enabled` flipped to **default TRUE** — comprehensive
    ingestion now runs this funnel on every EVENT-role feed by default, risk-gated at
    `auto_investigate_risk_floor` [default 70] before it reaches the strong LLM; ALERT
    feeds still bypass the gate entirely and correlate in `mode=EVERY`.)*
  - ☑ **Daily campaign correlation** — `engine/campaigns.py` + `stores/campaigns.py`:
    deterministic shared-entity graph → `Campaign` objects that only REFERENCE `case_ids`,
    never re-clusters/closes (#4). *(Round 10: **default ON** via the autopilot bundle.)*
  - ☑ **Entity baseline** — `engine/baseline.py` + `stores/baseline.py`: online EWMA/EWMV +
    168 hour-of-week buckets + bounded t-digest + modified-z |M|>3.5 (warm-up 3× period,
    H=14d); pure producer, never reads `decide()`. *(Round 10: the producer + a new
    silent-source detector are **default ON**; baseline still only *drives* investigation
    as an explicit opt-in.)*
  - ☑ **Batch/flex + broadened model catalog** — `llm/batch.py` (`BatchProvider` SPI:
    Anthropic Message Batches + OpenAI Batch + `flex`; custom_id-keyed idempotent) +
    `stores/batch_jobs.py`; cache-rate application in `pricing.cost_for` + provider cache-token
    extraction (one UsageDoc/result, #6); corrected pricing + cache/batch columns in Models.
  - ☑ **Unified logs** — `GET /api/logs` scatter-gather over browse-capable sources
    (per-source provenance, secret-free, read-only #1) + a webui `UnifiedLogsSheet`.
  - ☑ **Reset + OOBE** — `engine/reset.py` + `routes_reset.py` (tiered cases/sources/factory,
    admin + fresh-auth, type-to-confirm; env secrets byte-identical across ALL tiers,
    airtight-tested; ledger + audit survive the cases tier) + `routes_setup.py` OOBE
    first-super_admin (strong-pw, self-locking).
  - ☑ **Login white-label** — `BrandingConfig.login_*` bounded plain-text hero/illustration
    (no raw HTML/SVG, #9) + a webui `BrandHero`.
  - ☑ **Terminology cleanup** (UI/docs only; wire keys + aliases kept) — event/detection/
    alert/case/campaign; "correlate" → Auto-investigate/clustering/campaign-correlation;
    "rule" → detection-rule/case-automation (`AutomationRule` → `CaseAutomationRule` alias,
    wire key `threshold_automation` unchanged).
  - ☑ **UI consolidation + surfaces** — cleaner CaseDetail (single primary CTA + unified
    Close-with-disposition, posts the existing close → `decide()`, #3); analytics declutter
    (Cost as the single home); new tuning/campaigns/baseline/batch surfaces + a DangerZone
    reset panel. 6 new API routers mounted under `require_auth` (routes_tuning/campaigns/
    baseline/batch/reset/setup); gated background schedulers (nightly tuner / daily campaign /
    batch poller) spawn-but-sleep when disabled (byte-identical default-off boot).
  - ☑ **W6 adversarial audit + harden** — a 16-dimension audit → **16 confirmed / 4 refuted**,
    all fixed + regression-tested (+24 tests). 2 HIGH: a per-`cluster_signature` `asyncio.Lock`
    on the ONE pipeline serialises find-open→save so concurrent sources create exactly one
    case (#4); the EVENT-detection funnel now REALLY creates cases (survivors persist as
    `BatchJob.candidates` and re-enter via `register_candidate` + `investigate_cluster`).
    Others: OpenAI prompt-cache no longer double-billed; legacy public `/api/setup/init-admin`
    removed (bypassed the strong-pw policy); batch dedup made an atomic CAS claim-before-bill
    (#6); t-digest centroid count bounded. **Deferred:** admin-page consolidation-redirects (#4)
    + the dead `api.setup.initAdmin` webui stub.
- ☑ **Round 3 — "useful, distinctive, fine-grained" overhaul (12 requests, Waves 0–4)**
  (branch `Testing`; **1109 backend tests green** (794→802→900→1074→1109 across the
  waves) + webui tsc/vite clean + **175 Vitest** green (86→175); **additive, zero new
  runtime deps, #3 `decide()` byte-identical, #6 one-ledger-write-per-call preserved**,
  the 12 non-negotiables held — #9 untrusted-fencing upheld on every new
  user/source/AI-influenceable field). Design: `docs/research/2026-06-round3/PROPOSAL.md`;
  what-shipped: `docs/research/2026-06-round3/IMPLEMENTATION.md`. Commits
  `bffe4b8 → 59c2999 → 2295363 → 8b25ca2 → 3610147` + the live-wiring/security/docs wave.
  - ☑ **W0 hot-file foundations** (`bffe4b8`) — additive `Case` advisory axes (severity/
    impact/urgency/priority bands + sources) + SLA datetimes; 11 model classes + 4 enums
    + 8 KV-namespace triples + 4 Preferences blocks (sla/priority_matrix/budget/realtime)
    + `BrandingConfig` material/theme tokens + `EnrichmentConfig`/`RBACConfig` carriers +
    13 optional `Secrets` provider slots; webui route code-split (`React.lazy` + manual
    chunks; entry 444 KB → 63.75 KB gz). `case_manager.py` byte-identical (guard test).
  - ☑ **W1 shared substrate** (`59c2999`) — 8 KV stores; the `EnrichmentProvider` SPI
    (`enrichment/`) with AbuseIPDB+VirusTotal refactored behind it (`enrich_ip()` alias +
    `max()` aggregation byte-identical, weighted `fusion` opt-in); the multiplexed SSE
    `EventBus` (`realtime.py`) + `GET /api/events` (default OFF) + nginx location; the
    RBAC resource-vocab split + `effective_matrix()` custom-role/inheritance/DENY-wins +
    the opt-in `can_object()` row-scope hook (OFF).
  - ☑ **W2 backend feature logic** (`2295363`) — #5 posture (`engine/metrics` MTTA/MTTR/
    dwell + `engine/mitre_coverage`; `routes_metrics`); #11 standup (`engine/shift_report`
    folded into `StandupService`, #7 intact; `routes_standup`); #7 enrichment (17 providers
    + multi-indicator + rate guard; `routes_enrichment`); #9 models (provider registry +
    `model_registry.json` + `PriceOverlayStore` + `engine/budget` BudgetGate; `routes_models`);
    #8 in-app (`InAppChannel` → `InboxStore`; `routes_inapp`); #4 collaboration (threaded
    human/ai/system messages + reactions + tasks + @mentions; `routes_cases_collab`); #12
    triage (`engine/priority` + a typed ReAct timeline w/ a distinct deterministic DECISION
    step; `routes_triage`); #6 roles (`routes_roles` CRUD + preview/simulate + assign).
  - ☑ **W2.5 backend gap-closure** (`8b25ca2`) — cloud LLM providers first-class
    (`Provider` widened to azure/bedrock/vertex/openai_compatible; `ModelConfig.base_url/
    api_version/region` + 12 cloud/enrichment `Secrets`; gateway SigV4 for Bedrock); the
    `ProjectHoneypotProvider` + abuse.ch Auth-Key; server-side custom-role enforcement in
    `deps._enforce` (`can_for_roles`); an autouse `conftest` network guard (offline tests).
  - ☑ **W3 webui surfaces** (`3610147`) — hamburger `NavSidebar` (2 width states, Cmd/Ctrl+B,
    disclosure children) + `NotificationBell`; Settings card-grid + sticky save +
    `BrandingEditor` (tokens/presets/material); Roles matrix editor (grants/denies/inherits
    + preview/simulate + lockout guard); a standalone **Models** admin page (capabilities +
    price edit + test-call + cost estimator + budget burn-down); Metrics Operational/
    Performance/Posture tabs + MITRE heatmap; Standup attention queue + acks; CaseDetail 4
    honest chips + `TraceTimeline` + threaded collaboration; Inbox + NotificationPrefs;
    `EnrichmentProvidersEditor`. ONE theme-tokens precedence resolver; `GlassSurface`
    (reduced-transparency fallback). #9 audit PASS (no `dangerouslySetInnerHTML` on data).
  - ☑ **Security fix (ship-regardless)** — inverted RAG-knowledge fencing to a TRUSTED
    allowlist: only built-in/verified corpus is trusted, operator-imported docs are fenced
    UNTRUSTED before any prompt (closes an OWASP-LLM01 prompt-injection gap; no behavior
    change for legitimate content).
  - ◐ **W4 live wiring + polish (in progress this wave)** — publish SSE frames from the
    poller/dispatch/pipeline (webui `EventSource` w/ polling fallback), `PUT /api/branding`
    contrast computation, distinctive-UI polish + WCAG 2.2 pass, docs sync (this entry).
- ☑ **Round 2 — 7 waves (W1–W7c) + audit/remediation** (branch `Testing`; **794
  backend tests green** (649→772 across the waves, then →794 with the audit
  remediation) + webui tsc/vite clean + **86 Vitest** green; **additive, zero new
  runtime deps, #3 `decide()` byte-identical** — Demo Mode uses a sandboxed policy
  copy — and #9 untrusted-fencing held on every new user/source-influenceable field).
  Design + audit: `docs/research/2026-06-round2/`.
  - ☑ **Final — adversarial audit + remediation** — a 16-agent audit fleet
    (`ROUND2_AUDIT.md`) → 8 confirmed RBAC/poller/gauge fixes (`aae7a76`) + a
    HIGH/MEDIUM remediation pass (`763ded9`, +22 tests: #4 feed-cursor starvation,
    demo-chat isolation, env single-admin token-version lockout, `set_status→RESOLVED`
    RBAC gap, email `text_safe`/`{{{ }}}`/branding-SVG hardening) and a strengthened
    authZ-coverage CI test (fails if any non-GET `/api` route lacks an authZ gate).
  - ☑ **W1 Bug fixes** — RiskGauge Active-Risk-Index glitch, MFA-QR copy, duplicate
    close X, chat framing, store-degraded UX; presentational + optional additive
    `/api/health.persistent`. No data-model change.
  - ☑ **W2 Login redesign + account self-service** — 2-column split login (the
    existing 4-mode form + handlers verbatim) + self-service profile
    (`display_name`/`alias`/`avatar`/`alt_email`/`timezone`/`locale`/`prefs`) on the
    `User` model (all defaulted → no migration; `User.public()` still hides secrets).
    Avatar validator (png/webp/jpeg data-url, magic-byte sniff, ≤64 KB). Endpoints
    `GET/PUT /api/account/me`, `PUT /api/me/avatar` (env-managed → 400).
  - ☑ **W3 Sessions + access policy** — ACCESS token gains `sid`+`tv`; a KV-backed
    `SessionStore` (`stores/sessions.py`, survives `_wire()`) enforces idle/absolute/
    revocation in the async `require_auth` (NOT the sync `verify()`); refresh rotation
    + replay/theft detection; token policy on Preferences; `require_fresh_auth(window)`
    step-up. Endpoints `POST /api/auth/{refresh,reauth}`, `GET /api/sessions`,
    `POST /api/sessions/{sid}/revoke`, `POST /api/sessions/revoke-others`, admin
    `GET /api/admin/sessions`, `POST /api/admin/sessions/{sid}/revoke`,
    `POST /api/admin/users/{username}/revoke-all`; logout revokes current sid; session
    created at all 3 cookie-set sites (login/mfa/sso).
  - ☑ **W4 Settings IA consolidation** — two-scope (Personal Account / Organization)
    Settings tree; Users/Security/SSO + Profile/Account/Preferences/Sessions moved INTO
    Settings (RBAC-aware); standalone admin rail group dropped; near-duplicate pages
    folded into tabs (Investigate→Chat segmented control [ONE chat engine]; Cost→Metrics;
    Standup→Overview) under ≤5 nav groups. Pure IA; no new endpoints.
  - ☑ **W5 Demo Mode + Experimental Settings** — reversible tenant state
    (`off|seeded|live`) on `Preferences.demo`; `DemoPullConnector` (`connectors/demo.py`)
    feeds seeded OCSF (`engine/demo_generator.py`) through the REAL pipeline but writes
    to a SEPARATE in-memory store + a deterministic mock LLM (`engine/demo_runtime.py`)
    — **$0, isolated, one-flip reversible**; FP runs the REAL `decide()` against a
    SANDBOXED policy copy, NEEDS_HUMAN stays open. Endpoints `POST /api/demo/{enable,
    incident,reset,disable}`, `GET /api/demo/status` (`demo:manage` for mutations);
    DemoBanner + `SAMPLE` badges + "(simulated)" cost. The live-demo upgrade of the 0.1 line
    (still in 0.2) adds bounded Splunk/QRadar/Wazuh/syslog adapters and a guaranteed first
    incident; since 0.2.0 every seeded case keeps its own events and its simulated cost has
    ledger rows.
  - ☑ **W6 Source multi-feed** — `IndexPattern`→richer per-feed model (wire key kept) +
    new `ignore` role + per-feed query/field-mapping/`message_field`/`severity_floor`/
    schedule; overloaded `auto_correlate` split into `correlate`+`auto_investigate`
    (behavior-preserving migration); per-feed durable cursor (`{source.id}:{feed.id}`,
    fast vs slow never skip, #4); `severity_floor` blocks auto-forward but NEVER drops
    a candidate (#4). Loose JSON, no migration; `/api/sources` round-trips it.
  - ☑ **W7a Email — Resend + SES + templates** — `ResendChannel`
    (`notifications/resend.py`, HTTPS API, idempotency, retry-only-429/5xx) + an SES
    SMTP preset with an IAM-key→SMTP-password HMAC ladder in `notifications/email.py`;
    stdlib mustache-subset renderer (`notifications/templates.py`, auto-escape +
    `header_safe`/`text_safe`) + 5 preloaded overridable templates;
    `POST /api/notifications/preview?trigger=`.
  - ☑ **W7b Per-user customization** — org Preferences + per-user `UserPrefsStore`
    (`stores/user_prefs.py` over KV; `'default'` when auth off); saved views, table
    column state, terminology overrides, theme. Endpoints `GET /api/prefs/effective`,
    `GET/PUT /api/prefs/user`, `GET/PUT /api/prefs/org` (admin), `GET/POST /api/views`,
    `PUT /api/prefs/user/tables/{table_id}`, `GET/PUT /api/terminology` (PUT admin).
  - ☑ **W7c UX — command palette + global search + bulk actions + audit viewer** —
    Cmd-K palette + global search (`GET /api/search`), multi-select bulk case actions,
    audit-log viewer (`GET /api/audit`).
- ☑ **SOC overhaul — 7 waves (W1–W7)** (branch `Testing`; **649 backend tests green**
  (395→481→527→554→571→600→638→649) + webui tsc/vite clean + **27 Vitest** green;
  **additive, zero new deps, non-negotiable #3 `decide()` byte-identical, auth DEFAULT OFF**):
  - ☑ **W1 Identity** — persisted multi-user (`stores/users.py` over the KV doc store,
    no new index/table) + **6-role RBAC** (super_admin/soc_manager/analyst_tier2/
    analyst_tier1/responder/auditor) + permission matrix + `require_permission` deps +
    React `<Can>` guards; OOBE first-run; seed **Admin/Admin@123** (super_admin) when
    auth enabled. (481)
  - ☑ **W2 MFA + SSO** — stdlib **RFC-6238 TOTP** (vs the official vectors) + inline-SVG
    QR + single-use recovery codes + two-phase login (`auth/mfa.py`,
    `/api/auth/mfa/*`); **OIDC SSO** Google/Microsoft/generic via server-side
    code-exchange + userinfo + group→role provisioning (`auth/oidc.py`,
    `/api/auth/sso/*`). (527)
  - ☑ **W3 Cases** — extended `CaseStatus` (NEW/INVESTIGATING/ESCALATED/ON_HOLD/RESOLVED,
    keeps open/needs_human/closed) + `Disposition` taxonomy + lifecycle actions +
    transition guard + `status_history`; **`decide()` byte-identical**; customizable
    `case-XXXX` nomenclature (`engine/case_id.py` template + KV sequence + preview). (554)
  - ☑ **W4 Notifications** — pluggable `NotificationChannel` + email (stdlib SMTP, 13
    presets) + Slack/Teams/webhook/PagerDuty/Telegram; per-condition triggers +
    dedup/rate-limit/digest; fire-and-forget after `apply()`+save; channel secrets in
    the secret tier (`notifications/`, `/api/notifications/*`). (571)
  - ☑ **W5 Multi-source** — Auto-Correlate toggle per source AND per sub-source
    (`IndexPattern`); opt-in cross-source correlation linking RELATED cases by shared
    entity (ip/host/user/file_hash/domain); per-source mapping overrides + connector
    `setup_help` + `HelpTip`s + analyze-sample. (600) *(Round 10: cross-source
    correlation flipped to **default ON** via the autopilot bundle; the toggle itself
    is unchanged, only its factory value.)*
  - ☑ **W6 Automation + Threat-context** — **#3-safe** threshold automation
    (`engine/threshold_automation.py`: tag/recommend/notify/run_playbook/request_approval
    → HITL proposal; **never sets status**); run-a-playbook (context-only
    re-investigation); threat-context panel (`engine/threat_context.py`: IOC reputation
    + bundled **MITRE ATT&CK 697 techniques** in `threat/` + related cases, fail-open);
    resolved-case → RAG knowledge loop. (638) *(Round 10: the threshold-automation
    engine itself is now **default ON** with an empty ruleset — the HITL
    tag/recommend/notify/run-playbook/request-approval machinery runs by default, it
    just has no rules to match until an operator adds one; default notify/run-playbook
    rules stay explicit opt-in.)*
  - ☑ **W7 Settings + UI** — consolidated Settings (13 sections / 4 nav groups) +
    `GET /api/settings/schema`; RiskGauge redesign (fixes Active-Risk-Index glitch);
    skeleton/shimmer loading + staggered reveals; 8px grid; WCAG AA. (649)
- ☑ **Browse a source's logs + read-only Test-connection & per-source TLS fixes**
  (branch `Testing`; **349 tests green** (+9, `test_browse_and_connection.py`);
  webui clean, no new deps; additive, spine + the 12 non-negotiables intact):
  - ☑ **Browse logs per source:** `GET /api/sources/{id}/logs?limit=&query=&from=&to=`
    (auth-protected) — pull = bounded (≤200) read-only field-mapping/TLS-aware scoped
    search; push = in-memory live-tail ring buffer (≤500/source) in `IngestService`.
    Rows `{ts,source_ip,user,host,rule,severity,message,_raw}`, secrets never
    returned; `capabilities:["browse"]` on pull manifests + auto-applied to receivers.
    webui `SourceLogsFlyout` (table + expandable `_raw`, search, `EuiSuperDatePicker`,
    10s live-tail) behind a capability-gated "Logs" button.
  - ☑ **Read-only Test-connection:** `ElasticConnector.test_connection` runs the
    scoped read first (authoritative); `ping()` is only the extra `cluster_monitor`
    signal. `ConnectionTest` +`mode`/`cluster_monitor`; webui read-only/full success
    callout.
  - ☑ **Per-source TLS:** `AppState.es_client_for_source()` builds a per-source ES
    client honoring `es_verify_certs`/`es_ca_cert`/`es_url`/`es_api_key` (mgmt key
    dropped); used by the primary log source + browse endpoint.
- ☑ **Explainability + RAG management + agent memory + dashboards/collaboration**
  (branch `Testing`; **340 tests green**; webui clean, 2330 modules; additive,
  spine + the 12 non-negotiables intact). Three additive backend features + a webui
  surface pass:
  - ☑ **RAG ingest + management + visibility** ("see the RAG"): `engine/chunking.py`
    (`chunk_text`); `VectorStore` ABC `list_documents/list_chunks/delete_document/
    stats` (InMemory + ES `dense_vector` + SQL); `RagService.import_document/
    list_documents/get_document/delete_document/rag_stats` (seed sources
    `runbook/mitre/suppression/resolved_case` guarded unless `force=true`); routes
    `GET /rag/stats`, `GET /rag/documents`, `GET /rag/documents/{id}`,
    `POST /rag/import`, `DELETE /rag/documents/{id}?force=`, `GET /rag/search`.
    `test_rag_management.py` (11).
  - ☑ **Agent memory (Claude.ai-style durable operator facts):** `stores/memory.py`
    `MemoryStore` over the existing KVStore (no new index/migration; `EsKVStore` /
    `SqlKVStore` adapters), `MemoryEntry` model; injected into investigations + chat
    as a DISTINCT `<<<MEMORY>>>` TRUSTED block (precedence
    policy>base>playbook>MEMORY>untrusted; `fence()` neutralises forged markers);
    never overrides the deterministic CaseManager. Edit via REST
    (`GET/POST/PUT/DELETE /memory`, human) or chat ("remember:"/"forget", agent,
    audited); chat gained `memory_action` + `memory_suggestion`.
    `test_memory.py` (14).
  - ☑ **Case explainability:** `ActionType.CONTEXT` audit record (persona/playbook/
    memory/knowledge/enrichment) + reasoning excerpt on VERDICT; `GET /cases/{id}/
    rationale` returns the pure "why" object incl. the DETERMINISTIC
    `decision_rationale`. `test_explainability.py` (5).
  - ☑ **webui:** new **Knowledge** + **Memory** pages (new Platform nav); case
    **"Why"** tab; chat memory action/suggestion UI; Metrics "Knowledge base &
    memory" section + Overview RAG/memory tiles; Cases-list collaboration (sortable
    assignee, tags + comment-count badges, filters). UNTRUSTED-safe (#9); no new deps.
- ☑ **Wave 3 — analytics + eval loop + collaboration + white-label UI + CI** (branch
  `Testing`; 310 tests green; webui clean). Metrics dashboard (`engine/metrics.py`,
  `GET /api/metrics`); AI-decision feedback/grading (`/cases/{id}/feedback`,
  `/feedback/stats`); case collaboration (tags/comments/assignee); org branding
  white-label (`BrandingConfig`, runtime-themeable accent, logo upload, branded
  shell/login); case export (json/md); case hover preview; broad UI polish; and a
  GitHub Actions CI merge gate (`.github/workflows/ci.yml`).
- ☑ **Vigil-inspired overhaul — Wave 2** (additive; 300 tests green; webui clean).
  Markdown playbook engine (`app/playbooks/` + `backend/playbooks/*.md`,
  deterministic selection, atomic reload, `<<<PLAYBOOK>>>` injection distinct from
  fenced evidence, 3 seed playbooks, `GET/POST /api/playbooks*`); Case-Manager
  `AutoClosePolicy` (per-verdict-class; TP opt-in off by default; NEEDS_HUMAN never;
  `fp_auto_close` migrated); optional auth (default OFF — no-auth version preserved):
  `app/auth/` (PBKDF2 + stdlib HS256) + `app/middleware/` + router-level
  `require_auth` + CI route-coverage test; webui login gate + Playbooks/Agents catalog.
  - ☑ Wave-2 leftovers: approval workflow ☑ DONE (HITL `Proposal` + admin approve;
    extended by W6 threshold `request_approval`). Pre-flight projected-cost gate +
    `$`-budget ceiling ☑ DONE (Round 10) — `BudgetConfig` is now `enabled=True` by
    default (`daily_usd=$10`, `soft_warn_pct=0.80`, `on_exceed="block"`) so every tenant
    gets a hard preflight spend backstop out of the box; warning-only behavior is opt-in.
- ☑ **Vigil-inspired overhaul — Wave 1** (additive, spine intact; 244 tests green;
  webui clean). Multi-agent persona roster (`agents/personas.py`, `GET /personas`),
  plain-text runbooks (`runbooks/*.md` + `engine/runbooks.py`, `GET /runbooks`),
  hybrid BM25+vector RAG (`tools/rag.py`), tool safety tiers (`ToolTier`), hardened
  fencing + `pricing_source` provenance. Legacy Kibana plugin archived →
  `archive/kibana-plugin/`. Full study + multi-wave plan in `docs/VIGIL_STUDY.md`.
  - ☑ **Wave 2:** ☑ CI route-coverage test; CSRF/headers/rate-limit; ☑ auth-on
    profile available (DEFAULT OFF, `TLSOC_AUTH_ENABLED=true` → RBAC/MFA/SSO +
    Admin/Admin@123 seed — SOC overhaul W1/W2); ☑ approval workflow (HITL proposals);
    ☑ pre-flight projected-cost gate + `$`-budget ceiling (Round 10 — see the Wave-2
    leftovers note above; default-enabled now, `on_exceed="block"` still opt-in).
  - ☑ **Wave 3:** durable operator memory + case explainability + RAG management/
    visibility DONE. Also DONE via the SOC overhaul: a real bundled **MITRE ATT&CK**
    module (`threat/mitre_techniques.json`, 697 techniques) + **HITL / Auto-Ops webui
    surfaces** (Approvals/Users/Security pages + threshold automation). Still ☐:
    temporal KG + cross-case memory linkage; a detection-rule RAG corpus.
  - ☐ **Wave 4 / Epoch E:** ARQ workers + KEDA; Helm chart; OTEL + Grafana.
- ☑ **UI redesign** — new shared design system (`public/lib/format.ts`,
  `public/components/ui.tsx`, expanded `public/index.scss`) and a presentation-only
  refresh of every surface: Case Board (drag handle + per-card actions menu fix the
  "can't move cards" issue; scroll lane; accented cards), Automated Scans (KPI strip
  + card grid), Cost & Tokens (KPI tiles + weighted breakdowns + bar list), Settings
  (section icons + EuiHealth credentials, all fields preserved), app shell (per-tab
  icons + nomenclature), and Standup/Investigate/Case-detail/Verdict-card
  consistency. No new deps, no logic/contract change. 6 parallel sub-agents +
  orchestrator review; tsc clean + 8.19.12 zip rebuilt + verified.
- ☑ **Cycle 3 features** (C3-1..C3-7): config-driven rule catalog (13 event.module
  + 5 ModSec sub-rules, version-guarded seed), Board Kanban tab, agent trace
  (`GET /cases/{id}/trace`), re-investigate-in-place (`POST /cases/{id}/investigate`),
  resolved-case RAG baseline on close (note textarea), expanded OpenAI catalog +
  per-rule model overrides, merged case-history timeline — committed on
  `claude/epic-cannon-p5z5ha`.
- ☑ **Cycle 2 bug fixes** (BUG-1..BUG-5 + provenance IMPROVEMENT): chat 2-turn
  analysis; investigate lookback pref + auto-widen ladder + neutral empty-state;
  Standup `cases` object + error boundary; native header chat button; sliding
  correlation look-back; manual-investigation TriggerReason/origin_surface/
  normalized reproduce_query — committed.
- ☑ Offline verification: 124 backend tests green, plugin `tsc` clean, 8.19.12 zip
  rebuilt + verified (~68 KB). No live-stack validation.
- ☑ Docs updated for Cycle 2/3 (USAGE, BUILD, CHANGELOG, ROADMAP + migration note).
- ☑ Coordination + extra docs: CLAUDE/Journal/ENVIRONMENT/ROADMAP, SECURITY,
  RUNBOOK, CONTRIBUTING, CHANGELOG.
- ☑ **P0** (plugin case detail + lifecycle), **P1** (stability/provenance),
  **P2** (risk/timeout/normalize/CIDR) — committed, 60 tests green.
- ☑ **Backend** Features 1-4 (chat context, /api/overview, trigger-reason,
  /api/models) — committed (c572069), tested.
- ☑ **Frontend** Feature 1 (header chat button + context flyout), Feature 4
  (comprehensive settings + per-role models), Feature 3 (trigger-reason render),
  `common/index.ts` sync — committed; **8.19.12 zip rebuilt + verified** (bundle
  present, manifest 8.19.12, header navControl compiled in, 0 backend-URL leak).
- ☑ **Backend P1 RAG** — resolved-case memory, ES dense_vector store, embedding
  guard, min-cosine, richer query, chat grounding — committed (260a170), 69 tests.
- ☑ **Feature 2** — per-log AI overview (Discover doc-viewer tab + in-app button
  → POST /api/overview) — committed; 8.19.12 zip rebuilt + verified.
- ☐ **Historical Feature 5** (archived Kibana-plugin wizard rewrite) — DEFERRED and
  superseded: this item targeted a live 8.19 Kibana-specific flow. The plugin is now
  archived; the standalone Console setup workspace below is the supported path.
- Note: 4 frontend sub-agent runs hit infra failures (rate-limit/watchdog); the
  contract-critical + Feature-2 work was authored directly to guarantee tested
  results.

## EPIC — Vendor-agnostic, self-hosted agentic SOC (approved direction 2026-06-20)

Full design: [`docs/AGNOSTIC_ARCHITECTURE.md`](docs/AGNOSTIC_ARCHITECTURE.md).
Locked decisions: canonical schema **OCSF**; internal state **decoupled from ES
(Postgres + pgvector)**; first new connector after ELK+OpenSearch = **Wazuh**;
UI = **standalone web app** (retire the Kibana plugin). The reasoning/agent layer
is already ~90% source-agnostic (`RawEvent` projection + configurable field maps +
MCP-shaped tools); the work is concentrated in 3 seams: query/log-access, internal
storage, and the Kibana-bound UI.

- ☑ **Epoch A — Decouple internal state.** DONE: `StateStore` repositories (Cases/
  Audit/Usage/KV) + a RAG vector store behind ABCs; a SQL backend (`stores/sql/`:
  engine/models/repositories/vectorstore) via SQLAlchemy — **SQLite** for dev/test,
  **PostgreSQL + pgvector** for prod (asyncpg/pgvector imported lazily, only when
  `STATE_BACKEND=postgres`); Elasticsearch remains the default behind the same
  abstraction, selected via `STATE_BACKEND` (`elasticsearch` | `postgres` | `sqlite`).
  A self-hosted deploy can run entirely on Postgres with NO Elasticsearch for the
  app's own state (see `deploy/docker-compose.agnostic.yml`).
- ☑ **Epoch B — Connector SPI + query IR + OCSF.** DONE: `OCSFEvent` (version-
  pinned) + ECS/generic→OCSF mappers; `RawEvent.from_ocsf`; `StructuredQuery` IR;
  `PullConnector`/`PushReceiver` SPI + `ConnectorManifest`/`AuthField`; registry
  with `tlsoc.connectors` entry-point discovery; **Elastic + OpenSearch** pull
  connectors (byte-parity); **es_query tool + poller rewired live through the
  connector** (behaviour-preserving); **16 push receivers** (webhook/HEC/syslog +
  Kafka/SQS/Kinesis/EventHub/PubSub/RabbitMQ/NATS/MQTT/Redis/S3/GCS/Blob/file,
  lazy-dep) + format parsers; **push RUNTIME** (POST `/api/ingest/{id}` + asyncio
  receiver lifecycle + shared `IngestService`); per-source secrets; multi-source
  config (`SourceInstance`) + wizard backend; `docs/INGESTION.md`. 192 tests green.
  REMAINING: standup-aggregation + routes entity-path onto the connector; TLS
  syslog; S3 Parquet.
- ☑ **Epoch C — Wazuh connector.** DONE: `WazuhConnector` (`connectors/wazuh.py`)
  reuses the OpenSearch connector plus a Wazuh-alert→OCSF mapper.
- ☑ **Epoch D — Standalone web UI.** DONE: `webui/` (Vite + React + TypeScript +
  **Tailwind + shadcn/Radix** — the sole primary surface; EUI was fully removed in
  the Round-5 UI overhaul) is the standalone SPA. The **first-run setup workspace**
  is four stages (**Workspace → Data sources → AI runtime → Review & launch**) driven
  by connector manifests. It distinguishes Synthetic demo from Live, guards source
  and write-only key drafts, reports full versus limited readiness, and supports a
  non-destructive Settings re-run; the reusable dynamic source form is `SourceEditor` +
  `ConnectorPicker`; a full Sources manager, sectioned Settings (5 groups × 26
  sections), and every analytics surface (Cases/Chat/Investigate/Automated Scans/
  Standup/Cost/Metrics/Dashboards/Detection & Rules/…) are built out — not preview
  stubs. Served as a static `dist/` bundle behind nginx (`tlsoc-webui`, container
  port 8080) with an `/api` proxy to the backend. The legacy Kibana plugin is
  **archived** (`archive/kibana-plugin/`, frozen 2026-06-21, not built/tested/
  shipped) — the standalone webui is the sole primary surface going forward.
- ☐ **Epoch E — Scale-out (as needed):** Kafka/Redpanda buffer; stateless workers;
  semantic cache; batch API; per-tenant keys/budgets; ClickHouse analytics.

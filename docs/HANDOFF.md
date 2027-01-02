# Developer & Agent Handoff — START HERE

> **If you are a new chat session or a developer picking this up cold, read this file first,
> then [`AGENTS.md`](../AGENTS.md) (the canonical rulebook).** `CLAUDE.md` is only a
> forwarding entry point so Claude and Codex load the same instructions. This is the single
> source of truth for *where we are*, *how to run it*, *what's done*, and *what's next*.
> Everything in here is verified against the repo as of the date below — not from memory.

- **Repo:** `ARYDESTROYER/Kavach-AgenticSOC`  ·  **Integration target:** `Testing`  ·  **Date:** 2027-01-01
- **Round 21 (newest, 2026-12-22 to 30; pull requests 166 and 167 merged into `Testing`, the
  second as `dfedfa75` on 2026-12-31):** nine packages on `claude/round21` from `dfbcd6bf` (the
  0.2.1 re-date on `Testing`), with `origin/Testing` merged in at `c6293fdc` (the 0.2.1 records re-dated to
  2026-12-23, PR #164) and again at `6d9b9f24`. It folds into the untagged **0.2.2** Testing
  candidate on documentation line 0.2. **Where we are:** every package, the integration review's fix
  tracks, the rulings up to I105 (I93 the last follow-up batch, I94 to I96 its rulings on what the
  I87 to I92 checks found, I97 to I99 those on what the I94 to I96 checks found, I100 and I101 those
  on what the I97 to I99 checks found, I102 and I103 those on what the I100 and I101 checks found,
  and I104 and I105 those on the user's answer to the G1 question), the I89 to I91, I94, I95, I97,
  I98, I100, I102 and I104 changes and the records (PLAN 5.11, I45, I55, I70, I78, I86, I92, I96,
  I99, I101, I103, I105) are on the branch. Pull
  request 166 passed CI on its last head `79852774` (2026-12-26) and
  was merged into `Testing` on 2026-12-27 as the squash commit `e8adb96e`, whose push run passed the
  `CI passed` aggregate. The commits since `79852774` went into pull request 167 into `Testing`,
  opened on 2026-12-27 and pushed at `e0dcc478` (the I56 to I70 work and the sign-off of I71 to I78), then
  at `c38ef85e` (the I72 to I77 tracks, their merge and the I78 records) and then at `75c290fe` (the
  sign-off of I79 to I86, the I79 to I84 tracks, their merge and the I86 records) and, on
  2026-12-28, at `579267c3` (the sign-off of I87 to I103, the I89 to I91, I94, I95, I97, I98, I100
  and I102 changes, and the I92, I96, I99, I101 and I103 records and their reviews) and, on
  2026-12-30, at `e4bf6ba8`, with the commits after `579267c3` (the sign-off of I104 and I105, the
  I104 change, the I105 public pages, What's new and records), each of which passed the `CI passed`
  aggregate. The maintainer merged pull request 167 into `Testing` on 2026-12-31 as the squash
  commit `dfedfa75`. The gates on the merged head `028a6dd2` (INT.md section 21): backend
  19,076
  passed, 42 skipped and 0 failed, the same once more in CI order with the session heap freeze of
  ruling I69; Console 13,073 passed and 1 skipped over 1,090 files, three strict runs with no
  stderr; entry chunk 310,547 B against its 318,986 B budget, 0 B from `40ec7e2e` and 206 B more
  than at the close (152 B inside the 160 B ruling I51 allows, and 54 B for the wizard's part of
  ruling I65, which ruling I71 accepts under W1 as a correctness fix); on `8f1f994d`, after I89's
  wizard change, one strict run read 13,076 passed and 1 skipped over 1,091 files and the entry
  chunk is unchanged (INT.md section 22); on `e9eb55aa`, after I94's wizard change, one strict run
  read 13,077 passed and 1 skipped over 1,091 files and the entry chunk reads 310,607 B, 60 B more,
  which ruling I94 accepts under W1 as a correctness fix (INT.md section 22.9); on `954feac6`, after
  I97's wizard change, one strict run read 13,079 passed and 1 skipped over 1,091 files and the
  entry chunk reads 310,616 B, 9 B more, which ruling I97 accepts under W1 the same way (INT.md
  section 22.11); on `94d5ef27`, after I100's wizard change, one strict run read 13,081 passed and 1
  skipped over 1,091 files and the entry chunk reads 310,701 B, 85 B more, which ruling I100 accepts
  under W1 the same way (INT.md section 22.13); on `386ffa87`, after I102's wizard change, one
  strict run with the stamped build in place read 13,082 passed and 1 skipped over 1,091 files and
  the entry chunk reads 310,722 B, 21 B more, under 64 B with its own ENTRY-LEDGER row (INT.md
  section 22.15); on `e14bbaf8`, after I104's gate, settings and Console change and the I105 pages,
  the backend read 19,091 passed, 42 skipped and 0 failed, one strict run with the stamped build in
  place read 13,087 passed and 1 skipped over 1,091 files, and the entry chunk is unchanged at
  310,722 B, so it takes no ENTRY-LEDGER row (INT.md section 23.10). **What shipped:** runbook
  selection with four
  methods built and a setting
  (`engine/runbook_select.py`, `runbooks.selection`, **How a runbook is chosen** and
  **Compare methods** in Settings, **Why this runbook** on each case), of which **Rules** (the
  default), **Weighted score** and **AI picks from a shortlist** can be chosen
  (`RUNBOOK_SELECTION_AVAILABLE_MODES`, since I104: G1 leaves out a guided must-not pick Rules
  makes too, a rule set after the second holdout was read), while Similar description, which
  missed G10 on the second holdout, shows only in Compare methods and the explanation; trial
  runbooks listed in Start runbook
  (RBT); key guides, "Where do I find this?", for source, enrichment and AI keys (KGD,
  `docs/guides/keys/*.toml`, `scripts/build_key_guides.py`); 16 vendor presets, Browse connectors
  and category marks with no vendor logos (SRC, `connectors/presets.py`); one loading language, fact
  grammar and header grammar (UIL, UIG1, UIG2); seven guided tours (TOUR, `webui/src/soc/tours/**`);
  and the fork review's fixes (FIX). **Open questions for the user:** the four PLAN questions,
  each built on its recommended default. The G1 question (SIGNOFF W19) was answered on 2026-12-30,
  "Count G1 against Rules".
  **Settled by rulings I87 to I103** (INT.md section 22; I93 makes it the last follow-up batch of
  Round 21): I87 and I88 keep the I79 release point and the I80 fallback as built (a plugin receiver
  whose manifest lists no ingest modes, stored with ingest mode pull, stays a recorded residual),
  I89, I94, I97, I100 and I102 turn every row's Make primary off in the setup wizard while one
  saves, with the wizard holding it so a Data sources step left and opened again still waits, and
  its Close, Apply changes, Launch Agentic SOC and the finish error's Try again waiting until the
  save settles, and its Make primary waiting while the wizard changes step, completes setup or
  closes (NP-SRC-P9-V2-1, NP-SRC-P10-V1-1, NP-SRC-P11-V1-1 with NP-SRC-V10-1, NP-SRC-P12-V1-1 with
  NP-DOCS-V11-1, NP-SRC-P13-V1-1 with NP-DOCS-V12-1; a page reload or a session that ends while a
  Make primary saves stays I97's residual), I90 has `DEPLOY.md` section 3.1 count the 38 enrichment
  providers
  (NP-DOCS-V7-2), I91 adds two more limits of the read-claim guard to
  `FIX/AS-BUILT.md` section 18 (NP-DOCS-V8-1) I95 has the Round 3 row of `docs/ENVIRONMENT.md`
  section 2.3 say Round 3 added 17 of the registry's 38 providers (NP-DOCS-V9-4) and I98 has the
  `DEPLOY.md` enrichment bullet point to the Help Center's key guides only for the abuse.ch and
  GreyNoise keys they cover and to each provider's sheet in Settings → Integrations → Enrichment for
  the steps to get its key (NP-DOCS-V10-1). **Settled by rulings I104 and I105** (INT.md section
  23): I104 has G1 leave out a graded method's guided pick on a must-not runbook that Rules guides
  on the same scenario with the same runbook, a rule set after the second holdout was read, against
  RBS-D25's rule that thresholds are fixed before results are seen; G1 to G11 ran again on every
  split, Weighted score and AI picks passed and joined the methods that can be chosen, and Similar
  description stays held back by G10 (`RBS/AS-BUILT.md` section 45); I105 records it on the public
  pages, in What's new with its runbook selection screenshots taken again from the seeded Demo, and
  in these records (NP-G1-V2-1, NP-G1-V3-1 and NP-G1-V3-2 settled). **Open for the orchestrator:**
  nothing classed fix under I93 (both I104 verifiers read I104 as fixed, the I105 documentation
  fixer fixed the two problems its verifier classed fix, and the six roadmap-class problems of the
  I104 and I105 checks have ROADMAP section M lines); the
  residuals and the I93 roadmap lines are in ROADMAP section M; the holders I73 left are accepted
  for 0.2.2 under I85 and
  kept as a watch item, and the load envelope stays a test infrastructure item (I53).
**How to run what is new:** `DEMO_MODE=seeded ./scripts/run-demo.sh`, then Settings → Integrations →
  Runbooks for How a runbook is chosen and Compare methods, a case's Response tab for Why this
  runbook, Sources → Browse connectors (also in Demo Mode) for presets and key guides, and the Help
Center's Guided tours page or the palette for the tours; the selection gate runs offline
  (`tests/test_runbook_selection_gate.py`, the `test_round21_selection_*` files and
  `scripts/measure_runbook_selection.py` for the timings), and
  `python scripts/build_key_guides.py
--check`
keeps the guides current. **What is next:** M5 and M6 (the iOS zoom check, which has no recorded
  result) for 0.2.1 (see the next bullet); in 0.2.2,
  the Help Center accessibility fix that the 0.2.1 `main` commit's check found, with axe added
  to the release walk's Help Center checks, and ruling I46's later test pins reaching `main`;
  the built-in `suricata` rule id and a further independent holdout stay on the roadmap
  (ROADMAP section M);
  the What's new update id is `0.2.2.2026-12-r21` (I40). **0.2.1** is on `main` at `3099f94a`
  (pull request 169: the re-date, its records and the calendar test fix), which carries the
  annotated `v0.2.1` tag since 2027-01-01 (see the next bullet). Read
  `docs/research/2026-12-round21/README.md` (it indexes the notes, PLAN, SIGNOFF, the wave and INT
  records and every package folder), the Round 21 bullet in `AGENTS.md` and the `[Unreleased]`
  changelog.
- **0.2.1 release preparation (2026-12-21, re-dated 2026-12-22, 2026-12-23 and 2027-01-01, after Round 20;
  tagged and published on 2027-01-01):** the user approved the 0.2.1 release. Round 20 merged
  into `Testing` as `6a2bd975` (PR #159, 2026-12-17), whose push run passed every CI lane and
  the `CI passed` aggregate. The frozen
  release preparation, on branch `claude/release-0.2.1-prep` from that commit (REL SPEC section
  5.5, `docs/research/2026-12-round20/rel/SPEC.md`), moves the `[Unreleased]` notes under `##
  [0.2.1] - 2027-01-01` and opens an empty `[Unreleased]`, marks the What's new notes released
  on the **intended tag date 2027-01-01** (re-dated from 2026-12-21, then 2026-12-22 and 2026-12-23, when the tag slipped,
  REL-D25; the Round 20 update `0.2.1.2026-12-r20` takes that date; the three earlier updates
  keep 2026-12-03, 2026-12-09 and 2026-12-14), finalises [Agentic SOC 0.2.1](releases/0.2.1.md)
  with the evidence that exists and the pending list, and flips every release-status statement
  to 0.2.1 as the current release. If the tag slips past the intended date, a change through
  `Testing` re-dates the heading, the notes, the Round 20 update and the release page first
  (REL-D25). That happened three times: after the browser matrix on a Stable-stamped build of the
  prepared head, the preparation merged into `Testing` as `92ff4810` (PR #160) and was promoted
  to `main` as `1575c0d2` (PR #161) on 2026-12-21, but the tag was not pushed that day, so the
  records were re-dated to 2026-12-22 (`1575c0d2` is never tagged); the re-dated records merged as
  `dfbcd6bf` (PR #162) and were promoted as `4ef76639` (PR #163), whose `main` run and browser
  check passed, but no tag was pushed on 2026-12-22 either, so the records were re-dated to
  2026-12-23 (`4ef76639` is never tagged). That re-date merged into `Testing` as `1d5362b2` (PR
  #164) and was promoted to `main` as `1212b34e` (PR #165) on 2026-12-23, whose tree equalled
  `Testing`'s; the `main` CI and Documentation runs passed, and the browser check of a
  Stable-stamped build of the new `main` commit `1212b34e` (`RECEIPT_STAGE=main`, What's new
  reading "Released 23 Dec 2026") passed. No tag was pushed on 2026-12-23 either (`1212b34e` is
  never tagged), and on 2026-12-31 the maintainer chose 2027-01-01 (UTC) as the tag day. By then
  `Testing` held the 0.2.2 work (Round 21, merged as `e8adb96e`, PR #166), so a tree-replacement
  promotion would have put 0.2.2 on `main`. The maintainer chose, on 2026-12-31, to re-date the
  records on `Testing` first (REL-D25) and then open a pull request into `main` from `1212b34e`
  that carries only the re-date, its records and, since 2027-01-01, the calendar test fix (six
  Console tests that assumed the run year was 2026 and two backend tests that assumed a run date
  before 2026-12-28, whose clocks `Testing` had pinned in Round 21; test files only), so 0.2.1
  ships as accepted on 2026-12-23 apart from its dates; `main`'s tree then no longer equals
  `Testing`'s, a one-off exception, made because `Testing` holds the 0.2.2 work, to the
  promotion rule of [Release channels](releases/channels.md#promotion-procedure). The re-date's
  pull request into `Testing` (pull request 168, from `dfedfa75`, where pull request 167 merged
  the Round 21 follow-ups on 2026-12-31) merged as `afcf7289` on 2026-12-31, and its push run
  passed. The pull request into `main` (pull request 169) was opened on 2027-01-01 UTC, since a
  `main` backend test that reads the run date fails in the last days of December, and its first
  CI run failed the calendar tests above. With the fix carried in, pull request 169 passed every
  check on its head `1d47bc3f` (the two Stable documentation jobs skip on a pull request) and
  was squash-merged into `main` on 2027-01-01 at 07:03Z as `3099f94a`, whose tree equals that
  head's; its `main` push runs passed (CI run 53104342791, `CI passed` at 07:35Z, and the
  Documentation run). The browser check of a Stable-stamped build of the new `main` commit
  `3099f94a` (`RECEIPT_STAGE=main`, What's new reading "Released 1 Jan 2027"; REL SPEC sections
  5.6 step 6 and 5.9) passed (44 of 44 checks, 632 loads, 0 unexplained errors, 0 serious or
  critical axe findings; receipt in `docs/research/2026-12-round20/rel/acceptance/`). An
  independent verifier passed every Console, identity and date check and failed only a check it
  added: axe on the Help Center's What's new page (47 focusable links without a name, and in
  Light a text contrast of 4.12 to 4.34:1 that runs site-wide), both older than 0.2.1; the
  maintainer chose to tag that day and fix them in 0.2.2
  ([Known limitations](releases/known-limitations.md), Version 0.2.1). The calendar test fix
  merged into `Testing` as `3f671b60` (pull request 170) at 09:26Z, and its push runs passed.
  The maintainer pushed the annotated `v0.2.1` tag (M4) on 2027-01-01 UTC at 19:46Z: tag object
  `86fa621c81d581d66a8f8ba379308d68c2eca935` on the commit
  `3099f94a988e6731263e802356c7dc82dee8c95e`. Its CI run (22 of 22 jobs), its Stable release
  images and update plan run and its Documentation run passed: the three dual-platform images
  were built, signed keyless and verified, pulled anonymously for linux/amd64 and linux/arm64
  with their release labels checked, and attested; the signed update plan and its Sigstore
  bundle were verified and published on the GitHub Release (20:35Z) with the Stable `v0.2.1`
  image tags; and the 0.2 Help Center was published as Stable with the `latest` and `stable`
  aliases. The published digests, under `ghcr.io/arydestroyer/kavach-agenticsoc/`, are backend
  `sha256:ddc765530de6e3cfd28701485fbc677b1606eb2e1462d0fca2e6992d8b2210f6`, webui
  `sha256:4f03a351fb615ff9699dceb3ad9a2ba31878dcd1e6dad920ce844706310214dc` and updater
  `sha256:2f4ea45e70d92929f61c9855793b3066da80c76f07607d845f1a5aba8fea70db`; the runs, the
  Release and the plan are in [Agentic SOC 0.2.1](releases/0.2.1.md#verification-evidence)
  (REL-D26). v0.2.1 is published and signed. Canonical acceptance (M5: the v0.1.1 bootstrap, the
  Console update from a bootstrapped 0.2.0 and the rollback to 0.2.0) is the maintainer's and
  still open for 0.2.0 and 0.2.1, so v0.1.1 remains the last Stable release verified as
  installable (REL-D15). Next: M5; M6 (the iOS zoom check), which has no recorded result; the
  Help Center fix in 0.2.2; and ruling I46's later test pins, which `main` lacks, reach `main`
  with 0.2.2 (on `main`'s tree one case of `test_runbook_trial_shadow.py` fails from 2027-01-30,
  five of `test_investigator_mode_trial.py` from 2027-03-16, one each of `test_hunt_demo.py` and
  `test_hunt_finalize_resume.py` from 2027-04-01 and one of `test_runbook_stores.py` from
  2027-10-01, UTC).
- **Round 20 (2026-12):** five packages on `claude/round20` (from `92ace0fe`, Round
  19's merge into `Testing`, PR #158), each specified, critiqued independently and revised,
  built in parts, reviewed and fixed, then merged with a chat integration agent and an
  integration review of the merged tree from six lenses (48 findings, 42 confirmed, fixed in
  three tracks with their own verifiers), folding into the same untagged **0.2.1** Testing
  candidate (no version change). **LOGS**, investigator log access:
  `investigator_logs.mode`, `v1` (the original access) by default and `v2` opt-in
  (`backend/app/agents/investigator_logs.py`), gives the investigator chat's log tools across
  every browsable source with an opening read by code, the case window and its widening, a read
  cap (`caps.max_log_reads_per_investigation`, 12) and grounded citations (evidence
  `event_refs`, `read_refs`, `queries`); the AI investigation tab lists **What the
  investigator read** (`GET /api/cases/{case_id}/investigation-reads`,
  `api/routes_investigator_logs.py`), and **Compare with your analysts' classifications** runs
  v2 beside v1 on the runbook trial machinery (`/api/investigator-logs/comparison`). Every agent
  log read writes its `ES_QUERY` audit row before it is sent (`engine/read_audit.py`) and shares
  one read limit per source and process (`engine/source_read_limiter.py`); every row chat and
  the investigator see carries its record kind, alert, event or undeclared
  (`engine/record_kind.py`, `webui/src/lib/record-kind.ts`). **HUNT**, threat hunting and the
  daily event review: the chat tools `hunt_analyze`, `run_hunt`, `hunt_library` and
  `hunt_reports` with a hunt outcome checked by code (`agents/chat_hunt.py`,
  `agents/chat_tools/hunt.py`), six built-in hunts and 18 use cases
  (`backend/app/hunts/`), an evaluation corpus with the Hunt evaluation gate lane
  (`engine/hunt_eval/`), and the **daily event review** at 06:00, off by default, owned by the
  person who turns it on (`engine/hunt_schedule.py`, `engine/hunt_run.py`, the `hunt_run` job
  kind, the KV namespace `hunts`, 21 routes in `api/routes_hunts.py`, `hunts:read`, `hunts:run`
  and `hunts:manage`), with leads, Promote, Investigate and Mark benign, lead triage off by
  default, and the **Hunts** page under Workspace (`webui/src/soc/hunts/**`). **CHATUI**: the
  chat page rebuilt as one centred column with one process line per answer
  (`webui/src/soc/chat/**`). **HEALTH**: **Settings → Organization → Health**
  (`settings:read`; `GET /api/health/runtime` and `/api/health/runtime/support` in
  `api/routes_health.py`, 45 checks in `engine/runtime_health.py` and
  `engine/health_assess.py`, `webui/src/soc/health/**`). **REL**: the rollback lane boots the
  published v0.2.0 against this release's data and back (`scripts/rollback_lane.py`), the
  screenshot pipeline (`scripts/screenshots/`), the setup wizard's one primary action and
  these records. Read `docs/research/2026-12-round20/hunt/SPEC.md` with its `HANDOFF-part2.md`,
  `HANDOFF-part3.md`, `STEP-3A.md`, `STEP-3B.md`, `MEASURE.md` and `HANDOFF-REL.md`, the
  matching files of `logs/`, `chatui/`, `health/` and `rel/`, and the Help Center pages
  `analyst/threat-hunting.md`, `analyst/daily-event-review.md`, `analyst/hunt-use-cases.md`,
  `intelligence/hunt-library.md`, `development/hunt-evaluation.md`,
  `sources/event-logs-by-push.md`, the investigator's reads in `analyst/investigation.md` and
  Health in `operations/health-backup.md`. See [Agentic SOC 0.2.1](releases/0.2.1.md), the
  changelog's upgrade notes (investigator log access stays `v1`; the daily event review stays
  off; storage: the `hunts` namespace, the cases evidence fields and the config mapping's
  `hunt_*_json` fields) and the Round 20 bullet in `AGENTS.md`. At the Round 20 closing gates
  the backend passes 17,510 tests (32 skipped) and the Console 11,881 (22 skipped, the
  first-paint cases that need a built `dist/`; 969 files), and the entry chunk is 318,063 B built
  stamped as CI builds it, against its 318,986 B budget.
- **Round 19 (2026-12):** a UI foundations package and five packages on
  `claude/round19` (from `b35d7587`, Round 18's merge into `Testing`; merged into `Testing` as
  `92ace0fe`, PR #158), each reviewed twice
  and fixed (UIF built first in one part, the five packages each in two parts), then merged
  with two integration agents fixing the seams, folding into the same untagged **0.2.1**
  Testing candidate (no version change); an integration review of the merged tree (42
  confirmed findings) was fixed in five groups with five more items found on the way (47 in
  all): the key-address rule closed on every path, open Event activity out of the open
  figures (chat's `case_stats` and the open breakdown charts too after the review's
  leftovers; chat's open-and-closed split, the top rules' **Open now**, the rule sheet's
  **Still open** and chat's open filter asked for `event_activity_open` still count it), the lifecycle clocks starting when a case left Event activity,
  module values never allowlisted as rules (`rule_kind`, `409 rule_is_module`), Logs search
  on push sources, the source Events tab on the one event table, the Demo's role split and
  Inbox, and time zones. **EVR**, event logs beside alerts: a cluster
  from a feed declared as Events goes to an investigation only on a signal
  (`backend/app/engine/events_routing.py`, `events_routing.mode`, default `signal`; feeds
  that declare no role keep the Round 10 routing score), the rest wait in Case Manager's
  **Event activity** scope outside Active and the SLA clock (`api/routes_event_activity.py`,
  `engine/case_members.py`), and `budget.events_share` (0.6) stops event investigations at
  that share of the AI budget. **EVT**, the Logs explorer: one query language
  (`connectors/filter_grammar.py`, ROADMAP HUNT-04), seven routes under `/api/logs/explore`
  (`api/routes_logs_explore.py`, `engine/log_explore.py`), one `EventTable` for Logs, case
  Evidence and a source's Events tab (`SourceLogsSheet` is removed) and one `EventSheet` that
  also opens events from chat
  (`webui/src/soc/components/logs/`), and a Demo corpus of about 5,000 ECS documents
  (`engine/demo_event_logs.py`). **SRC**, sources: a lazy page per source
  (`webui/src/soc/sources/**`), a 21-check Test connection in five groups and receiver checks
  (`engine/source_test.py`, `api/routes_source_test.py`, the KV namespace `source_tests`),
  `GET /api/sources/{id}/insights` (`api/routes_source_insights.py`), a stepped Add a source
  flow (the `SourceEditor` dialog is retired), and one connection resolver that sends a key
  only to its own address (`es/source_connection.py`; an environment `CONNECTOR_SECRETS` key
  is bound to its source id); OpenSearch and Wazuh read "this
  backend reads Elasticsearch only". **TRIAL**: the trial control is always present with its
  reason, **Move back to trial**, trial telemetry, a Trials panel and a Performance view
  (`engine/runbook_performance.py`). **UIF and UIX**: `@/lib/time`, the Appearance group
  (table density, time zone), the range picker with calendar and custom ranges, side sheet
  kinds, `CaseStatus`, `SeverityWord`, `DemoNotice`, the Approvals rail count
  (`api/routes_nav.py`) and a sweep measured by
  `docs/research/2026-12-round19/ui/measure-smoothness.mjs`. The plan for investigator log
  access and a daily event review is `docs/research/2026-12-round19/hunting/PLAN.md` (ROADMAP
  section L); Round 20 built it. See [Agentic SOC 0.2.1](releases/0.2.1.md), the
  changelog's upgrade notes (a source key goes only to its own address; event routing on a
  signal; Audit times follow the Appearance time zone; storage: the `source_tests` namespace
  and the `member_count` mapping) and the Round 19 bullet in `AGENTS.md`. At the Round 19
  closing gates the backend passes 15,538 tests (31 skipped) and the Console 11,113 (21
  skipped, the first-paint cases that need a built `dist/`; 905 files), and the entry chunk is
  316,622 B built stamped as CI builds it, against its 318,986 B budget.
- **Round 18 (2026-12):** three packages on `claude/round18` (from `d1533adc`, Round
  17's merge into `Testing`), each independently reviewed, then merged, reviewed again as one
  tree (24 confirmed findings, fixed) and gated together, folding into the same untagged
  **0.2.1** Testing candidate (no version change). **LOGQ**, chat log querying on
  Elasticsearch: "Investigate all logs from 198.51.100.77" (or a user, host, domain, hash or
  URL) finds every event that holds the value in any role field, typed from `_field_caps` on
  the read-only key (`backend/app/connectors/entity_fields.py`), through the new chat lookups
  `investigate_entity` and `log_fields` (`agents/chat_tools/log_entity.py`) and the entity
  filter on `search_logs`, `log_stats` and `GET /api/logs`; each source that searched it shows
  its KQL and Query DSL with Open in Logs, **View event** reads one event through the new
  `GET /api/logs/event` (`api/routes_log_event.py`), every source read is its own `ES_QUERY`
  audit row, and `chat_agent.max_log_reads_per_turn` (40) bounds a question. Demo Mode gains a
  read-only **Elasticsearch (ECS logs)** source (`engine/demo_elastic.py`), and
  `scripts/probe_entity_fields.py` checks a real mapping, since CI has no Elasticsearch. **SUM**,
  a visual case Summary in place of the Round 17 text layout
  (`webui/src/soc/pages/casedetail/summary/**`, `webui/src/lib/attack-tactics.ts`): the
  Situation band (gate meter, risk composition, SLA clocks), the AI summary with key
  findings, the Response strip, the Attack chain, Activity on two lanes, Scope from a lazy
  events read and Related cases from the triage read's new `related`; its measurement script
  is in `docs/research/2026-12-round18/case-summary/`. **UIX**, interface fixes from a heuristic
  sweep (`docs/research/2026-12-round18/ui-ux/FIXES.md`): a visible menu highlight, palette
  Enter, Case Manager on the queue on a phone, queue status words whole, the Metrics range,
  disposition colours, trend chart scales, the Settings section "Correlation, risk,
  auto-close", 24px checkbox targets and one panel link grammar. The threat hunting plan for
  the team is `docs/research/2026-12-round18/hunting/PLAN.md` (ROADMAP section L). See
  [Agentic SOC 0.2.1](releases/0.2.1.md) and the Round 18 bullet in `AGENTS.md`. At the
  Round 18 closing gates the backend passes 14,631 tests (29 skipped) and the Console 10,340
  (21 skipped, the first-paint cases that need a built `dist/`; 822 files), and the entry
  chunk is 318,690 B built stamped as CI builds it, against its 318,986 B budget.
- **Round 17 (2026-12):** four packages on `claude/round17` (from `2e5f1835` on
  `Testing`), each independently reviewed, then merged and gated together; it merged into
  `Testing` as `d1533adc` (PR #155), opening the **0.2.1** Testing candidate (documentation
  line 0.2). **R17-SIGN** restores the earlier
  sign-in page (the slab on a warm canvas, the drifting tiles as their own lazy chunk, the
  shine button) beside the Round 16 appearance group, and adds the **Enter your code** step
  (`components/auth/OtpCodeInput.tsx`, `CodeStep.tsx`, `ReauthCode.tsx`); a fresh sign-in
  now checks the code for an account with two-factor sign-in. **R17-SUM**, the case
  Summary tab, replaces the Brief: the AI summary led, then the runbook's next step, the
  Decision, the Detection, the Context and a short Timeline (Round 18 redrew these modules),
  and the Decision record and how the case was built open in sheets beside the case
  (`webui/src/soc/pages/casedetail/summary/`). Its
  measurement script is in `docs/research/2026-12-round17/case-summary/`. **R17-LIM**
  makes runbook text fields and content lists ten times larger except the titles
  (identifiers, phases, lookup bounds and the library's capacity unchanged), and the
  investigator guidance limit a setting (`runbooks.investigator_guidance_max_chars`, 6,000
  characters by default); see [Runbook limits](intelligence/runbooks.md#limits).
  **R17-TRIAL**, runbook trials, runs a version that is in review in a separate
  investigation beside the normal one on sampled new cases, never touching the live case,
  and reads whether it would do better before a publisher chooses to publish it
  (`engine/runbook_trial.py`, `runbook_trial_stats.py`, `runbook_trial_shadow.py`,
  `stores/runbook_trials.py`, `api/routes_runbook_trials.py`). The Console shows it in the
  runbook editor (Start trial, Stop trial, Publish from a trial, and a lazy **Trial** view
  in `webui/src/soc/runbooks/trial/`), the library (**In trial**) and **Settings →
  Integrations → Runbooks → Trials**; a seeded Demo starts with one runbook in trial
  (`engine/demo_runbook_trial.py`). See [Runbook trials](intelligence/runbooks.md#trials),
  [Agentic SOC 0.2.1](releases/0.2.1.md) and the Round 17 bullet in `AGENTS.md`. On
  `d4c01945` the backend passes 14,469 tests (29 skipped) and the Console 10,236 (1 skipped,
  812 files); the entry chunk is 318,629 B against its 318,986 B budget. After the review
  fixes on PR #155 the backend passes 14,493 (29 skipped) and the Console 10,247 (1 skipped,
  813 files), and the entry chunk is 318,805 B.
- **Round 16 (2026-11):** ten operator asks on `claude/round16` (from `3cfd5c0`),
  heading to `Testing` through a pull request and then to the 0.2.0 release. It is built as
  the SPEC's work packages, each in its own worktree and independently reviewed; the
  integration, the cross-cutting review, an acceptance pass of every operator ask from the
  operator view with its seven fix packages (SPEC §8.6), the screenshots and the frozen
  release preparation follow. What it changes:
  - **The AI agent's work is visible.** The server tracks queued and running AI runs in a
    process-local registry (`GET /api/investigations/active`, `case.investigation` frames on
    a new `investigations` topic). The case header shows "AI working · m:ss" or "AI queued"
    with a popover of the five steps and who started the run; queue rows, the Case Manager
    navigation item and the queue band show it too. Close and bulk dialogs warn that the
    run's result will replace a close made now (the run's result stays authoritative), and
    Inbox notices follow when a manual run ends or replaces a close. Reinvestigate no longer
    waits (`wait=false` answers `202`), a second request answers `409
    investigation_running`, and a closed case is reinvestigated in place (or `409
    open_case_exists`). A per-case write lock keeps a person's change and an AI run from
    erasing each other. One EventSource per page carries every live update.
  - **A segregated Case Manager.** No page header; `[` folds the queue; a counted empty pane;
    six case tabs, one lane each (Brief (renamed Summary in Round 17), Evidence, AI
    investigation, Response, Activity and Chat on Alt+1 to Alt+6; Alt+2, Alt+4 and Alt+5
    changed meaning); a 118 px header with one
    meta strip; and the case facts inspector (`]`) in place of the facts rail.
  - **A quiet sign-in page** on Console tokens, one short entrance, and "Remember me" with no
    duration; the login accents gate was retired as subject removal.
  - **Every number explainable.** The Explain kit (`@/design-system/explain`) gives every
    score, verdict, SLA, cost and dashboard figure a hover line with the real numbers and a
    click panel with inputs, steps, rounding, provenance and Copy calculation. New risk
    scores record their inputs and the weights in force (`engine/risk_explain.py`,
    `RiskBreakdown.inputs`), the decision records the gate it compared, the triage read
    serves the case's SLA reading, and `GET /api/metrics/explain` returns the cases behind
    the dashboard figures.
  - **Every stored record reachable.** `GET /api/cases/{id}/events` re-reads a case's own raw
    events on the read-only client and `GET /api/cases/{id}/usage` lists every model call with
    its rates; View all fields, trace Details and history reasons fill the rest.
  - **What's new and Communication.** The Notifications navigation group is Communication
    (Inbox and What's new); a welcome shows once per update and new accounts start with it
    marked seen; the notes live in `docs/releases/notes/` and `scripts/build_release_notes.py`
    generates the Console, backend and Help Center outputs. Every update that reaches users
    adds a What's new entry with screenshots, enforced by `scripts/check_version.py`.
  - **The bug hunt.** 81 confirmed ids, 75 fixes and 6 merged duplicates
    (`docs/research/2026-11-round16/review/bug-hunt.md`, Appendix A of the SPEC), among them
    the read gates with a CI coverage rule for every `/api` GET, the server-enforced forced
    password change, the MFA lock, Super-admin-only single sign-on, the SLA clock on
    agent-closed cases and eleven accessibility fixes.
  - **Release 0.2.0.** Version 0.2.0 and documentation line 0.2 (with `/docs/0.1/` redirect
    stubs), the `ARYDESTROYER/Kavach-AgenticSOC` repository identity (set
    `AGENTIC_SOC_UPDATE_REPOSITORY` in `.env` before bootstrapping), and the Apache-2.0
    license.
  `decide()` and `engine/risk.py` are byte-identical, there is no new model call, storage
  stays KV only (the cases index joins audit and config as an additive Elasticsearch bootstrap
  exception), and there is no new dependency. See `docs/research/2026-11-round16/SPEC.md`,
  whose §8 "As built" records what shipped and the known limitations.
- **Round 15 (2026-11):** six operator asks on `claude/round15`: a Console switch for
  role-based access, honest setup-wizard copy, a Team activity page for managers, screenshots on
  cases, a random review of automatically closed cases, and a cleaner Case Manager. Each package
  and the integrated tree were independently reviewed (the cross-cutting review confirmed and
  fixed 46 of 50 candidate findings); it merged into `Testing` as `3cfd5c0` (PR #143). See
  `docs/research/2026-11-round15/SPEC.md`, whose §8 "As built" records what shipped and the known
  limitations.
- **Round 14 (2026-10 and 11):** nine operator asks on `claude/round14`. It is built,
  two closing acceptance passes and their fixes are done, and every gate is green apart from five
  sandbox-only environment tests (SPEC §11.4 "Final gates"); it heads to `Testing` by a pull
  request. The automatic sign-out notice no longer states how long the session lasted. The
  Audit log (`#/audit`) is server-paged with three scopes
  (People and settings, Agent activity, All), search and filters in the URL, a record inspector
  that shows what changed, and an audited CSV or JSON Lines export (new `audit:export`, fresh
  sign-in, refused in Demo Mode); every new audit row records its outcome, actor type, action,
  client, session, target, changes and request id, and new writes are audited before they are
  visible. The **Overview** entry in the navigation opens the **Dashboards library**: the Cyber
  Defence Center (marked Default, still the landing page at `#/overview`), three built-in boards
  (SOC operations, Detection and data health, Executive summary) and the viewer's own boards.
  The Overview's two band headers are gone. Chat's Timeouts and capacity defaults are tripled.
  Every detection rule name opens one **rule sheet** (alerts over time, top sources and targets,
  latest alerts and cases, "Open all N in Logs"), Logs and Cases take an exact rule filter, and
  severity breakdowns use named levels with their top rules and Split by. The navigation is a
  docked rail whose icons never move, every page uses the Overview's panels and header, and
  Settings is grouped. Playbooks and runbooks are now **one Runbooks feature**: phased
  procedures with five step kinds, deterministic matching with a reason, a per-case run with a
  Next step card, governed versions (Draft, In review, Published, Retired) under the new
  `runbooks:run` and `runbooks:publish`, 12 built-ins, and a one-shot audited migration of
  stored playbooks and runbooks; only Published text reaches the investigator. `decide()` is
  untouched. What shipped, every contract resolution and the known limitations are in §11
  "As built" of [`docs/research/2026-10-round14/SPEC.md`](research/2026-10-round14/SPEC.md);
  the upgrade notes are in `docs/operations/upgrades.md` and `DEPLOY.md`.
- **Round 13, chat (2026-10):** dynamic $0 suggested questions, anchored follow-ups,
  conversation titles from the first answer and a neater chat, merged into `Testing` through
  PR #132. What was built, the accepted deviations and the known limitations are in §10 "As
  built" of [`docs/research/2026-10-round13/SPEC-chat.md`](research/2026-10-round13/SPEC-chat.md).
- **Round 12 (2026-10):** chat without limits, the chat working indicator, Remember me,
  report downloads, and the Overview and Case Manager redesigns, merged into `Testing` as
  `db8d935` (PR #131). What shipped, the decisions taken during implementation, and the
  known limitations are in the **"As built"** section (§7) of
  [`docs/research/2026-10-round12/SPEC.md`](research/2026-10-round12/SPEC.md).
- **Status:** Round 10 and the additive Cyber Defence Center (the landing dashboard,
  renamed from Security Command Center) / Case Manager work are
  integrated on `Testing`. A **backend deep-audit hardening pass
  (2026-07-14/15)** fixed **47 verified findings** (0 crit / 10 high / 24 med / 13 low)
  from a 24-auditor + adversarial-verify Workflow — **one atomic commit per finding, no
  co-author**, on `Testing` (`c5516e5`→`abd0385`).
  The current release is **`0.2.1`** (documentation line 0.2), the first patch of the 0.2
  line on top of 0.2.0, into which the never-tagged 0.1.13 candidate folded; its frozen
  release preparation names the intended tag date 2027-01-01 (re-dated from 2026-12-21, then 2026-12-22 and 2026-12-23, when
  the tag slipped). It is a Stable
  release only when the exact accepted `main` commit has the immutable `v0.2.1` tag and
  matching artifacts, and installable only after its canonical acceptance (M5). `Testing` is the permanent integration and acceptance branch;
  accepted changes are promoted through a pull request to the Stable `main` branch and
  re-verified there. GitHub's default branch is `main` (maintainer action M1 is done; on
  2026-11-27 it was still `Testing`). The immutable `v0.2.0` tag was created on 2026-12-02
  from the fully verified promoted commit `57eab676` and its signed release published the
  same day; the canonical v0.1.1 bootstrap (SPEC §4.11 M5) is still with the maintainer. The
  immutable `v0.2.1` tag was created on 2027-01-01 from `3099f94a` and its signed release
  published the same day; its canonical acceptance (M5) is with the maintainer too. The
  history below describes the 0.1 line. The immutable `v0.1.4` attempt passed exact-tag CI,
  Help Center assembly, and Pages publication but stopped before every release
  artifact; it has no GitHub Release, signed plan, signature, digest, or GHCR release
  image and is not installable. The immutable `v0.1.5` attempt built and signed
  candidate image digests but stopped in its anonymous multi-platform pull gate
  before the canonical plan, bundle, GitHub Release, or Stable tags; it is also not
  installable and must never be moved or reused. The immutable `v0.1.6` publication
  completed exact-tag CI, public signed images, plan, bundle, Release, and Help
  Center, but canonical macOS Bash 3.2 bootstrap acceptance failed before supervisor
  installation. The immutable `v0.1.7` publication completed exact-tag CI, public
  signed images, plan, bundle, Release, and Help Center, but canonical Docker Desktop
  acceptance failed when `cap_drop: ALL` denied the updater's unconditional control-
  socket ownership change. The immutable `v0.1.8` publication corrected that
  boundary, then canonical bootstrap failed during signed-plan verification because
  cosign 3 defaulted its TUF cache to `/root/.sigstore` beneath the updater's
  read-only root filesystem. The immutable `v0.1.9` publication corrected that
  trust-state boundary and built, signed, and anonymously proved all three images,
  but its constrained supervisor could not traverse the runner-owned verification
  directory. It published no GitHub Release or installable signed plan. Version
  0.1.10 carried that traversal correction through protected source and exact-tag CI,
  then its signed-release job timed out while the architecture-neutral Web Console
  builder ran under target emulation. It produced no complete three-image set,
  canonical signed plan, GitHub Release, Stable tags, or Stable Help Center and is
  immutable, superseded, and non-installable. Version 0.1.11 then passed protected
  source and exact-tag CI, built, signed, anonymously proved, and verified all three
  images and the canonical plan on the host and inside the constrained updater. Its
  post-verification cleanup trap failed before attestations, GitHub Release,
  canonical asset, Stable-tag, or Stable-documentation publication. It is immutable,
  superseded, and non-installable. Version 0.1.12 subsequently completed every
  protected source, exact-tag, signed-publication, public-image, attestation, Release,
  Stable-tag, and documentation gate. Canonical v0.1.1 acceptance then failed closed
  before application mutation because both legacy images omit the state-schema label
  and its supervisor compared one normalized absence with one raw absence. It is
  immutable, bootstrap-blocked, and superseded. The 0.1.13 correction, carried into
  0.2.0, retains the writable
  updater-state trust cache and least-privilege verification assets, and moves only
  the Python documentation and Node application builder stages to BuildKit's native
  build platform; the final nginx runtime remains target-platform-specific. Its
  cleanup restores the runner-owned verification fixture to private mode only after
  the constrained verifier exits, then removes it. It symmetrically normalizes
  matching absent legacy schema labels while mixed labels and unmanaged later
  releases remain blocked. It changes
  no schema, updater protocol 1, process privilege, trust predicate, or frozen-base
  bytes. Version 0.2.0 moves the publisher identity to `ARYDESTROYER/Kavach-AgenticSOC`
  (the bootstrap refuses an `.env` without `AGENTIC_SOC_UPDATE_REPOSITORY` naming it
  exactly, and never edits `.env`; v0.1.12 and earlier artifacts stay valid under the
  former identity) and is not installable until every signed-publication and canonical
  runtime acceptance gate passes. See
  `docs/releases/channels.md`. Repository administrators remain responsible for enforcing
  the documented branch and environment protections.
- **Current CI contract:** every candidate exposes twenty-one independent quality lanes
  plus the fail-closed **CI passed** aggregate. In addition to the complete backend,
  Console, contract, design, package, and documentation checks, CI runs the verdict
  stability gate and the Hunt evaluation gate (Round 20) in their own lanes, boots the supported
  PostgreSQL+pgvector/Redis state path, boots the previous release on the candidate's
  PostgreSQL data (the N to N-1 rollback lane), runs fail-closed workflow/ShellCheck and fatal
  Python static checks separately from deploy/updater contracts, and builds the
  shipping backend, Console/Help Center, and updater images without publishing them.
  Require **CI passed** on `Testing` and
  `main`; do not merge, tag, publish, skip, or soften a red/pending/cancelled lane.
- **Release identity and supervised updates:** the top-right badge always reads
  `vX.Y.Z · Testing|Stable` (`v0.2.2 · Testing` for this source build); its popover
  reconciles build-time Console and public backend build-info. Any known version/channel/SHA mismatch downgrades to Testing. Local demo auto-
  derives Stable only on literal `main`; Docker release builds must stamp channel/SHA/date.
  The reference standalone PostgreSQL Compose deployment can install a compatible,
  immutable Stable release through a separately bootstrapped updater. The top bar exposes
  server-derived preflight, durable progress, planned reconnect, verification, and rollback
  state; it requires a built-in super-admin, a registered current session, recent reauth,
  verified backup capacity, and a signed digest-pinned release plan. The job creates
  and catalog-verifies the backup before application switching. Target pins remain a
  private pending handoff input until writer quiescence, verified backup, and the
  durable no-cancel switch boundary; only then are they published to the active host
  override. The supported Compose wrapper shares the updater lifecycle lock, keeps
  inspection available, and refuses mutations for the whole transaction. Startup
  removes a leftover marker only for an exact durable terminal job; unknown state
  fails closed. The browser and
  ordinary backend never receive the Docker socket, host commands, arbitrary artifact
  coordinates, or registry credentials. The supported canonical `v0.1.1` deployment
  requires one manual updater bootstrap to install the strictly newer signed 0.2.1
  release from the exact `v0.2.1` tag after its canonical Release, signature, and public
  images verify (a deployment bootstrapped on 0.2.0 needs no second bootstrap and updates
  from the Console's **Update v0.2.1**, which also replaces its supervisor). A
  Testing/source-built 0.1.3 deployment, either non-installable 0.1.4/0.1.5
  publication attempt, or the published-but-
  bootstrap-blocked 0.1.6/0.1.7/0.1.8/0.1.12 artifact records, or failed-publication
  0.1.9/0.1.10/0.1.11 records must instead be reconciled
  according to their actual installed state; none can be relabelled Stable. An
  earlier failed bootstrap that left an inspectable idle older supervisor on an unchanged
  v0.1.1 application is repaired by the v0.2.1 bootstrap, which replaces the
  version-mismatched supervisor before signature verification. An already-running
  0.2.1 deployment cannot bootstrap itself from the same-version plan. Bootstrap
  safely reuses or replaces only inspectable idle supervisor state; an active/unreadable
  state fails closed. Bootstrap transfers
  lifecycle ownership before job submission and reuses a private per-release start key
  until the exact job is terminal, so client interruption cannot restore pins behind
  the supervisor. The updater does not
  transport the base Compose file. Its self-replacement helper is restartable and its
  name-swap transaction is idempotent across ordinary helper, Docker-daemon, and host
  restarts; loss of the trusted host or Docker metadata/storage remains manual. SQLite,
  Elasticsearch-owned state, legacy merged ELK, Kubernetes,
  customized Compose, missing durable secrets, or unsupported migrations fail closed as
  manual upgrade required. PostgreSQL and Redis infrastructure stay operator-managed.
  The existing same-origin coherent-pair check remains only as an activation fallback when
  an external deployment already installed both application components.
  A separate **Source available** section of the release badge's popover (since Round 19,
  marked by a dot on the badge) may come from the cached, authenticated
  `/api/releases/upstream` observation. Fresh preferences watch the public Agentic SOC
  repository at Stable `main` and Testing `Testing`; forks can change that repository
  and either branch in Settings. Stable branch HEAD is review metadata; an update
  candidate uses the immutable commit from the exact annotated `vVERSION` tag. This
  observation suppresses downgrades,
  and cannot authorize installation or change the updater's host-pinned trust policy.
- **Current durable-work contract:** long-running case bulk work, Data export,
  precedent bootstrap, Runbook reindex, Knowledge import, tiered reset, and Storage
  apply submit to one strict-CAS application-job registry. The in-process runner uses
  renewable five-minute leases, rechecks authority, publishes actor-scoped Inbox/SSE
  progress with polling fallback, and supports cooperative cancellation, restart
  recovery, bounded failures, terminal compaction, and verified persistent ZIP
  artifacts. The unified **Analytics → Jobs** surface always shows self-scoped
  application work; `models:read` adds related LLM Batch rows and `automation:read`
  adds list-only worker health for threshold tuning, campaign correlation, Batch, and
  the event-driven `baseline_producer` (`cadence=on_ingest`; independent of the
  cadence-loop runtime flag). Newly accepted local LLM Batch rows freeze a strict,
  generation-bound audience of at most 200 active effective-`models:read` recipients and
  reconcile one stable safe Inbox row per recipient. Strict audience-store outages stay
  pending/retryable; permission or account-generation loss revokes/fail-closed filters
  the note. Later grants/users and legacy rows without a snapshot remain list-only. The
  audience/outbox path is regression-backed across strict-store outage, permission loss,
  account deletion/recreation, stable retry, and factory-reset fencing. CAS job claims do not remove
  the application-wide single-replica boundary: investigation/export concurrency,
  receivers, schedulers, and realtime delivery retain process-local authorities.
  Factory reset leaves only a privileged actorless sanitized system receipt in the
  replaced registry. In the supported single-backend-process profile it closes and
  drains HTTP mutation admission and SSE, quiesces tenant producers and detached writers,
  strictly clears tenant KV/cases/cursors/RAG/usage/audit plus runtime overlays, and
  releases its durable fences only after the new receipt lineage is audited. A factory
  privacy-boundary failure keeps the application fenced/degraded, blocks ordinary work,
  and admits only a new freshly authorized factory retry. Submission/retry and cancel
  `202` responses, plus terminal Inbox/SSE projection, wait for their transition audit;
  durable reconciliation repairs audit gaps before projection. The updater's
  private supervisor jobs are separate and unchanged. See
  `docs/operations/background-jobs.md`.
- **Long-operation compatibility boundary:** Console/user workflows use
  `POST /api/jobs`. Direct archive/segment export, precedent bootstrap, RAG import, and
  full-catalog Runbook reindex remain executable, explicitly OpenAPI-deprecated,
  request-bound compatibility primitives; targeted Runbook reindex remains direct.
  Direct reset and Storage apply mutations are different: they return 410 and have no
  synchronous bypass.
- **Dashboard integrity contract:** Overview posture values are keyed to the selected
  range/comparison, superseded requests abort, response windows are validated, and old
  posture data is hidden during a range transition. The AI-verdict FP rate (called
  False Positive Rate before Round 12), Resolved or closed and Auto-closed therefore
  cannot repaint from an older request. Full Agent health now
  lives on **Analytics → Agent effectiveness** (`#/effectiveness`) and follows its
  24h/7d/30d range; Overview consumes the same reducer but renders only a degradation
  warning, with a stable `#/effectiveness` drill-through (the older
  `#/metrics?tab=effectiveness` link still redirects there). Healthy/unauthorized states cost no
  Overview space, while unknown evidence stays distinct from healthy.
- **Current Console contract:** the shared rail and route-loading states follow
  `docs/development/ui-standard.md`; `webui/src/design-system/` now exposes the one
  centered loading grammar, original source marks, and a serializable catalog for
  future tooling (not a shipped MCP server). The Automated scans page is retired
  (`#/scans` redirects to Case Manager filtered to cases the AI agent closed), the targeted
  Workspace job is **Entity investigation**, Settings is grouped panels (Account, General,
  Integrations, Security & access, Organization) with search, and the bottom **Help Center**
  utility opens the same-origin, version-matched Help Center at `/docs/<major.minor>/`. Installed docs
  are authoritative for that build; Latest Stable/GitHub are secondary upgrade or
  source views, and Development remains preview-only. First run uses the same flat
  Console grammar in a responsive four-stage setup workspace: **Workspace → Data
  sources → AI runtime → Review & launch**. It guards source/key drafts, reports
  limited readiness honestly, and fails closed with Retry when setup status is
  unavailable; Settings re-runs end with **Apply changes** rather than resetting the
  deployment. Workspace Chat now follows the same flat Console grammar with a
  searchable desktop history rail, mobile History Sheet, top-aligned transcript, one
  live thread status, one bottom composer, consolidated **Evidence & execution**, and
  restore/error states that preserve the workspace instead of replacing it. It keeps
  an unsent draft per visited thread, refreshes history on focus, treats history access
  failures as failures rather than an empty account, and marks bounded history as
  incomplete when older material has been removed.
- **Intelligence** exposes **Knowledge corpus**, **Runbooks**, **Operator memory** and
  **Agent personas**. Since Round 14 Runbooks is the one procedure feature (it replaces the
  Reference runbooks page at `#/runbooks`, and the retired Response playbooks links
  `#/playbooks` and `#/catalog` redirect to it): 12 read-only built-ins
  (`backend/app/runbooks/library/`) and governed operator runbooks in the `runbook_library`
  KV store, edited in a structured outline with a Markdown source view, matched to cases by
  code with a stated reason, run per case as a checklist (`runbook_runs`), and projected into
  retrieval from Published versions only. A runbook can recommend; deterministic case policy
  is still the sole close/escalate authority.
- **Intelligence evidence contract:** the threshold tuner observes by default but
  learns only from independently analyst-confirmed outcomes and sends eligible writes
  to Approvals by default; confirmed-evidence auto-apply is an explicit opt-in and
  suppression always requires approval. Agent-authored memory starts pending and is
  fenced until an authorized human approves it. Resolved-case RAG excludes inferred
  model-only/auto-close outcomes, RAG source toggles reconcile their managed projections,
  and embedding changes validate capability/dimension before replacing a vector space.
  Operator runbooks are strict-CAS KV records with Draft, In review, Published and Retired
  versions over the immutable built-ins; edits create a Draft, and only Published text is
  trusted by the AI.
  `/api/schedulers/health` reports process-local worker state. Telemetry-source advice
  accepts only versioned query/tool evidence—never merely an absent connector—and the
  current release reports capture unavailable until that controlled producer exists.
- **Build and retrieval evidence contract:** newly created cases preserve immutable
  creation-build `app_version`/`build_sha`, while each new append-only audit and usage
  row preserves its first append-build. Legacy provenance values remain `null` with no
  backfill.
  `retrieval_history_status` is the authoritative Case lifetime marker and legacy cases
  remain `unavailable`. `knowledge_used` keeps its array wire shape, while
  `retrieval_observation_status` alone makes `[]` a measured empty result; skipped,
  failed, partial, or historically unavailable retrieval is not converted to zero.
  Fail-soft last-known-good/partial context may still be consulted without qualifying as
  a measured observation. Base metrics expose case-level reference coverage only—not
  quality or per-run hit rate—and keep incomplete-lifetime or truncated cohorts `null`.
  This arrived with the never-tagged 0.1.13 candidate and ships additively in 0.2.0: no
  SQL migration, and no auto-remap of existing Elasticsearch templates or indices beyond
  the three additive bootstrap extensions (audit, config and, since 0.2.0, cases).
- **Current feature integration:** Cases is still the table-oriented list, but an
  opened row hands the exact case to the canonical Case Manager detail workspace;
  its desktop split is accessible and persisted. The case's AI investigation tab
  conditionally summarizes the latest investigation run's actual inputs (operator
  memory consulted, RAG knowledge and runbook references retrieved, the runbook that
  guided the run, or a playbook on cases investigated before Round 14, and an immutable
  deterministic platform threshold-tuning snapshot) under Investigation inputs, with
  Review inputs for the detail. It never infers provenance from current
  feature settings, never calls threshold tuning model fine-tuning, and leaves final
  close/escalate routing to deterministic case policy. Overview defaults to
  visibility-aware LIVE refresh and has an expanded Noise Reduction view with a lazy,
  bounded redacted alert→cluster→case→outcome drill-down beneath the aggregate flow.
  The Threat context section of a case's Evidence tab exposes a redacted persisted
  cluster-formation explanation. Demo
  Mode has six sources including Entra ID and a read-only Elasticsearch (ECS logs) source
  (Round 18). The API also provides audited,
  permission-gated portable analysis export with actor/scope/snapshot-bound signed
  continuations; its Intelligence scope carries exact catalog counts, the runbook library
  with every operator version, the read-only legacy procedure groups, and safe bundled
  references (manifest schema 2). It also provides
  guarded default-preference OpenAI
  Flex for supported live case/alert work, with truthful standard fallback. Fresh
  workspaces now assign the bundled OpenAI model ID `gpt-5.6-luna` to router, investigator,
  formatter, standup, Workspace chat, and overview; embeddings remain on
  `text-embedding-3-small`, while persisted assignments and alternate providers stay
  authoritative. The release catalog configures the short-context Luna Standard rate
  at $0.20/M input, $0.02/M cached input, and $1.20/M output; Batch/Flex is recorded
  only from provider-confirmed execution and applies the configured half-rate. Cost now
  reports the execution tier actually recorded by the gateway in fixed Standard,
  Flex, Batch, and Unconfirmed buckets; it never infers that a standard row was a
  Flex fallback when the ledger cannot prove that history. Storage
  & retention now records a deletion-free 180-day Hot + 90-day Warm desired policy;
  explicit preview/apply can enforce only append-only Elasticsearch audit/usage ILM,
  while Glacier stays unconfigured pending an independent verified archive path. Workspace
  Chat conversations are per-user partitions in the selected StateStore (at most 50
  conversations per user plus 10 pinned): newest-first list/detail/rename/delete are
  additive to the existing chat route, and a draft becomes saved only after its first
  response is durably committed. Since Round 12 no message is removed from a
  conversation: every answer is also stored in full in its own exchange document, very
  long conversations move older messages to archive pages, and the detail returns the
  newest 100 messages with older ones paged by `GET /api/chat/conversations/{id}/messages`. Stable
  `idempotency_key` retries return the one committed turn without a duplicate model bill;
  explicit source selection fails closed, and every saved assistant turn records its
  effective source/model. Legacy shared history is lazily migrated through a
  backward-compatible read path, with no operator reset. Saved server history is
  authoritative on resume. Case Manager chat remains case-scoped and never enters
  personal Workspace history; browser-only chats from before this feature cannot be
  recovered. Round 13 adds dynamic, $0 suggested questions: `GET /api/chat/starters`
  (`surface=home|thread|case`; computed by `engine/chat_starters.py` from the suite's own
  state under the caller's grants, no model call, no log read) and
  `POST /api/chat/starters/events` (opaque keys into the per-user `chat_starters` KV
  document), anchored follow-ups (`agents/chat_followups.py`) and conversation titles
  from the first answer; see `docs/research/2026-10-round13/SPEC-chat.md` §10 for what was
  built and what is deferred. **Analytics → Agent effectiveness** (reload-safe at
  `#/effectiveness`; the older `#/metrics?tab=effectiveness` link redirects there) renders the additive
  `GET /api/metrics/agent-improvement` report. It compares the last seven complete UTC days with the
  preceding 28 using weighted analyst-reported agreement, material correction rate,
  and human review turnaround, while exposing two-sided cohort coverage, truncation,
  and evaluable fixed-horizon safety guardrails. It returns no synthetic composite,
  source/case identifiers, raw evidence, or model calls, makes no causal "learning"
  claim, and explicitly shows collecting/insufficient/unavailable states rather than
  turning missing evidence into zero. Agreement and correction form one
  graded-case quality domain rather than two independent headline votes; improvement
  also requires the separate review-turnaround domain to improve. Auto-tuning reuses
  this contract in a dedicated **Outcomes** tab beside its default **Operations** and
  **Policy & history** workspaces; its separate `metrics:view` load cannot block
  tuning controls, and **View full evidence** opens **Analytics → Agent effectiveness**
  (`#/effectiveness`). The Outcomes view plots one selected metric at a time and keeps
  tuning changes in a non-causal disclosure. The report now also carries a separate
  outcome layer: recorded case-linked AI processing cost; observed case-open-to-close
  elapsed-time difference between agent-terminal and human-terminal cohorts (not active
  labor or a human-only benchmark); confirmed-positive rate among outcome-graded cases;
  durable ingested-versus-after-clustering volume; and applied-tuning context with
  `causal_claim=false`. It exposes true 7-day versus prior-7-day and rolling-28-day
  versus prior-28-day trends without calling the latter a calendar month. A
  true-positive/raw-alert yield is explicitly unavailable because cases and alerts are
  different units. That aggregate report still returns source guidance as unavailable;
  separately, Auto-tuning can aggregate a deliberately narrow v1 set of query-proven
  telemetry gaps (outbound DNS, endpoint process, or identity-authentication evidence).
  Missing connectors and free-form model prose never create a recommendation.
  Every missing or undersized cohort remains insufficient/unavailable rather than zero.
  Operations groups recommendations by rule, separates **Collecting**, **Within
  target**, and **Needs attention**, and replaces the wide rules table with a
  searchable diagnosis-first list plus contextual inspector. Every attention row now
  states the evidence minimum, conservative estimate, policy gap in percentage points,
  recommended action, expected effect, and replay status before supporting statistics.
  Processing is represented at its real rule scope: eligible bounded changes are
  rechecked and routed to Approvals by default, while Policy & history shows policy
  before the append-only ledger. An authorized operator can explicitly enable
  `auto_apply_confirmed`, but only independently confirmed evidence that passes the
  sample and shadow gates qualifies; suppression remains approval-only. These are Console
  changes only; deterministic tuning and `decide()` authority remain unchanged.
- **Verification:** the latest fully recorded suites are green; the exact frozen
  acceptance receipt is in `docs/development/testing.md` and the latest `Journal.md`
  milestone. Production build, lint/design gates, packaging, version, Compose, and strict docs
  checks passing. Read the latest `Journal.md` entry, the active `CHANGELOG.md`
  `[Unreleased]` section, and the dated Development snapshots for command-level
  evidence + the finding list. The
  deterministic `decide()` authority was verified clean by the audit and remains untouched;
  the 12 non-negotiables remain mandatory.

---

## 1. What this is (30-second orientation)

**Agentic SOC** is a vendor-agnostic agentic SOC triage system: it ingests
security alerts from pluggable sources, normalises to OCSF, correlates + risk-scores
deterministically, runs a two-tier LLM investigation, and turns the result into audited,
cost-metered, human-reviewable **cases** — with a deterministic close/escalate policy that an LLM
can never override.

- **Backend** (`backend/`) — FastAPI + LangGraph. All agentic logic, connectors, auth/RBAC/MFA/SSO,
  sessions, notifications, demo mode, stores. Python stdlib-first (zero heavy deps).
- **WebUI** (`webui/`) — the **primary** surface: Vite + React + **Tailwind + shadcn/radix**
  (NOTE: the old `@elastic/eui` UI is retired — do not reintroduce it). Talks to the backend via an
  `/api` proxy.
- **Kibana plugin** (`archive/kibana-plugin/`) — **archived**; not built/shipped. Ignore unless reviving.

---

## 2. Quick start (verified commands)

### Backend tests (offline; fake ES + mock LLM; must stay green)
```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt        # greenlet is pinned, so a fresh install is green
python -m pytest -q                         # latest recorded full run: 19,091 passed, 42 skipped, 0 failed with proxy/AWS vars unset; see Journal.md
```

### WebUI build + tests + lint
```bash
cd webui
npm ci
npm run check:types # hard-fail API drift in CI with TLSOC_REQUIRE_TYPEGEN=1
npm run gates       # tokens, contrast, CVD, and raw-style regression guards
npm run test:strict # latest recorded full run: 13,087 passed, 1 skipped / 1,091 files with the stamped build in place; CI-parity quiet-output gate
npm run lint -- --max-warnings=0
npm run build      # version-matched MkDocs Help Center + tsc --noEmit + Vite
npm run docs:check # verify the generated docs artifact matches VERSION
npm run build:app  # app-only typecheck + Vite when docs are intentionally unchanged
```
The docs wrapper first honors `TLSOC_DOCS_PYTHON`, then reuses a compatible existing
Python environment when available, and otherwise bootstraps the ignored
`.docs-venv/` from pinned `docs/requirements.txt`; a normal build does not require a
manual MkDocs install.

### Run the demo locally (the fastest way to SEE everything)
```bash
./scripts/run-demo.sh
# Preflights both ports, then starts the backend (:8088) + webui (:5173) on 127.0.0.1.
# AUTH is enabled. Open http://127.0.0.1:5173 and log in as Admin / Admin@123.
# The script completes local setup and enables the deterministic, isolated, $0 live
# five-source demo (Splunk, QRadar, Wazuh, syslog, Entra ID) with a forced mock LLM.
# Keys are unused until demo exit.
# Set DEMO_MODE=seeded for a static run.
# "Exit & clear" in Demo Mode reverts it.
```
- **Auth is default-OFF** for the library/tests (the no-auth profile stays the out-of-the-box
  default). Direct runs use `AUTH_ENABLED=true` (`run-demo.sh` exports it); Compose maps
  `TLSOC_AUTH_ENABLED=true` to that backend variable. When enabled and the user store is empty, the
  backend seeds **`Admin` / `Admin@123`** (super_admin). Change this for any real deployment
  (`backend/app/config.py` `auth_seed_admin_*`; see `SECURITY.md`).
- Full deploy (Docker) in `DEPLOY.md`; the guided product tour in `DEMO.md`.

---

## 3. Repo map (where to look)

```
backend/app/
  config.py        Secrets (env-only) + Preferences (UI-editable). EVERY new setting lands here.
                   Round 20: `investigator_logs`, the two log read caps and `hunting` (the
                   daily event review's plan, whose sources `repair_hunting_sources`
                   repairs on load and on every save in `state._apply_prefs_locked`)
  constants.py     enums (CaseStatus/Disposition, Verdict, UserRole, IndexRole incl. ignore, ...)
  models.py        Pydantic contracts (Case, User(+profile/MFA/SSO), Session, SavedView,
                   MemoryEntry with approved/pending review state, ...)
  models_hunts.py  Round 20: the hunt outcome and the daily event review's report, lead,
                   schedule, plan, metrics and library models (`HuntPromoted` carries
                   `assignee` and `assignee_kept`, whether Promote kept an open case's owner)
  models_health.py Round 20: the Health page's reading and the support summary
  api/routes.py    THE base FastAPI router (incl. /sources, /auth+/users, /sessions,
                   /account/me, /demo/*, /proposals, /settings/schema, `/chat`, and
                   per-user `/chat/conversations` list/detail/rename/delete).
                   api/deps.py =
                   auth/RBAC gates (+ custom-role union). **57 feature routers total**,
                   ALL auto-discovered at boot
                   (`main.py::discover_feature_routers()` walks `app.api.routes_*`, needs
                   only a top-level `router: APIRouter` — no manual registration):
                   Round 3 added 8: routes_metrics · routes_standup · routes_enrichment ·
                   routes_models · routes_inapp · routes_cases_collab · routes_triage ·
                   routes_roles
                   Round 4 added 6 more: routes_tuning · routes_campaigns · routes_baseline
                   · routes_batch · routes_reset · routes_setup — plus GET /api/logs
                   (unified scatter-gather), /api/cases/{id}/forwarding +
                   /api/sources/health in routes.py
                   Round 5 added routes_rules + routes_dashboards + POST /api/triage/
                   preview-decision (pure what-if over decide() — never bills the LLM) +
                   typed config endpoints (baseline/campaign/batch), and DECOMPOSED
                   routes.py into domain routers with byte-identical paths — including
                   **4 routers commonly missed in docs**: routes_notifications
                   (`/notifications/*`), routes_prefs (`/branding`, `/prefs/*`,
                   `/terminology`, `/views*`), routes_rag (`/rag/*`, `/memory*`),
                   routes_search (`/search`; Round 14 moved `/audit` to routes_audit).
                   None of those paths remain in `routes.py`, and there is no
                   `/branding/presets` endpoint. Current
                   integration adds routes_export (legacy bounded `POST
                   /api/admin/export`, default fresh-auth server-assembled single ZIP at
                   `/api/admin/export/archive`, plus advanced resumable
                   `/api/admin/export/segment` + `/cancel`, all under
                   `data_export:export`) + routes_storage (desired own-state lifecycle
                   and pure capability preview; direct apply returns 410 and canonical
                   fresh-auth Elasticsearch apply is a Job)
                   + routes_runbooks (Round 14: the governed runbook library, versions,
                   publish, import, validation, match preview and metrics) +
                   routes_releases (public source discovery) + routes_schedulers
                   (read-only threshold/campaign/Batch cadence-loop health plus
                   event-driven baseline-producer health) + routes_telemetry (query-backed telemetry
                   gaps; connector absence is never evidence) + routes_diagnostics
                   (read-only precedent/migration/auto-close health) + routes_jobs
                   (self-scoped application job submit/list/detail/cancel/artifact plus
                   permission-scoped LLM Batch and scheduler projections; bounded,
                   generation-bound new-Batch Inbox outbox) + routes_analyst_policy
                   (operator "declared benign" policies) + routes_replay (replay fixture
                   catalogue metadata and purge) + routes_updates (supervised Stable
                   update control plane) + routes_chat (streamed chat turns, rejoin and
                   cancel) + routes_reports (owner-scoped reports). Round 12 added
                   routes_chat_library (feedback, step inspector, message paging, mark
                   read) and routes_chat_entity (Ask AI entity questions); Round 13 added
                   routes_chat_starters (suggested questions and their events); Round 14
                   added routes_audit (the audit log read API: paged list, count and one
                   record), routes_rule_summary (one detection rule's picture for the
                   rule sheet) and routes_case_runbooks (runbook runs on cases, progress
                   and the editor's lookup test); Round 15 added routes_rbac (the
                   role-based access switch), routes_team (Team activity),
                   routes_case_files (case screenshots) and routes_auto_close_review
                   (the auto-close review); Round 16 added routes_investigations (the AI
                   runs in progress), routes_case_events (a case's member events) and
                   routes_case_usage (a case's model usage rows); Round 17 added
                   routes_runbook_trials (runbook trials: start, stop, the reading and
                   the sampled cases); Round 18 added routes_log_event (one raw log event
                   for the View event sheet, read-only client, coalesced audit row);
                   Round 19 added routes_event_activity (the event routing summary and
                   the Event activity suppression and allowlist actions),
                   routes_logs_explore (the Logs explorer's seven routes),
                   routes_source_test (Test connection, the stored report and the parse
                   preview), routes_source_insights (a source page's figures) and
                   routes_nav (the Approvals navigation count); Round 20 added
                   routes_investigator_logs (a case's investigation reads and the log
                   access comparison), routes_hunts (the daily event review's 21 routes
                   under /api/hunts) and routes_health (the Health page's runtime reading
                   and support summary); Round 21 added routes_runbook_selection (what each
                   way of choosing a runbook picks, on a case and on the recent cases, and
                   the trials a change of method ends).
                   Direct reset mutation also returns 410;
                   canonical tiered reset is a Job.
  auth/            passwords (PBKDF2) · tokens (stdlib HS256 JWT, sid/tv claims) · service ·
                   mfa (RFC-6238 TOTP) · oidc (SSO code-exchange)
  rbac/policy.py   the role->resource->action permission matrix + can()
  stores/          backend-agnostic KV-doc stores: users · sessions · user_prefs · memory
                   (strict-CAS; only approved active entries become trusted context) ·
                   chat_conversations (idempotent, per-user-partitioned Workspace
                   transcripts + lazy migration from the legacy shared document; Round
                   12: full-text per-exchange documents, archive pages, the running
                   conversation summary, no message removal) · chat_feedback (Round 12:
                   per-user answer ratings) ·
                   cases/usage/config/cursor · proposals · runbook_library ·
                   runbook_runs (Round 14: operator runbook versions and the migration
                   marker; per-case runs and the monthly run ledger; KV only) ·
                   legacy_procedures (read-only decoder of the retired `playbooks` and
                   `runbooks` namespaces) · sql/ (SQLite/Postgres) +
                   Round-3: case_thread/case_activity/case_tasks · inbox · notif_prefs ·
                   custom_roles · price_overlay · shift_handoff +
                   Round-4: tuning · campaigns (full-set active reconciliation + durable
                   success anchor) · baseline · batch_jobs +
                   Round-5: dashboards (per-user custom-dashboard layouts) · rule_versions
                   (detection-rule version ledger + rollback); NO new index/table needed +
                   Round 15: case_files (case screenshots: per-case index, write-once
                   image and thumbnail documents, usage total) · auto_close_review (the
                   strict-CAS review ledger: a ring of 2,000 picks and 90 days of counts) +
                   Round 19: source_tests (each source's last Test connection report,
                   secret-free; cleared by the sources and factory resets) +
                   Round 20: hunts (the daily event review's schedule, reports, leads,
                   metrics and suppressions; strict CAS; the index's `expired` list holds
                   runs whose documents `HuntStore.purge_expired` removes, 40 a call; the
                   cases and sources resets remove the reports, leads and metrics, the
                   factory reset all of it)
  hunts/           Round 20: catalog.py and usecases/ (18 hunt use cases), library.py and
                   library/ (six built-in hunts); package data
  notifications/   channel SPI · email (SMTP+SES) · resend · webhook/slack/teams · templates
                   (Round 20: the sixth built-in, daily_review) · dispatch ·
                   InAppChannel (Round 3 — fan-out to InboxStore, no network) · jobs
                   (one strict-CAS bounded registry, renewable leases, intent
                   idempotency, bounded failures, terminal compaction, sanitized
                   factory receipt; no new index/table)
  enrichment/      Round 3 — EnrichmentProvider SPI: base/registry/dispatch/aggregate +
                   providers/ (38 registered classes: +17 in Round 3 — abuseipdb/virustotal/
                   greynoise/shodan(+internetdb)/censys/binaryedge/ipinfo/otx/pulsedive/spur/
                   xforce/urlscan/hibp/projecthoneypot/abusech[urlhaus+threatfox+malwarebazaar=3]/rdap —
                   +19 in Round 11: keyless circl_hashlookup/dshield/onionoo [default-on] +
                   spamhaus/cymru_mhr/robtex/crt_sh [default-off]; keyed crowdsec/
                   google_safebrowsing/ipqualityscore/ipdata/apivoid/maltiverse/securitytrails/
                   criminalip/netlas/hybrid_analysis/metadefender/emailrep; manifests carry
                   setup_steps + example rendered by the Settings provider cards)
  realtime.py      Round 3 — multiplexed SSE EventBus (GET /api/events, default ON, polling fallback)
  connectors/      SPI + registry · elastic/opensearch/wazuh · entity_fields (Round 18: the
                   entity role fields and the clause typed per field from `_field_caps`) ·
                   filter_grammar (Round 19: the Logs query language) · demo.py · receivers/
  es/              base · client (two keys) · fake · querybuilder · indices · Round 19
                   source_connection (the one resolver: a saved key goes only to its own
                   address, an environment CONNECTOR_SECRETS key to its source id; the client
                   is built from the address the checks compared) · Round 20
                   fake_sampling (the strict in-memory client's sampling, opt-in)
  engine/          correlation · risk · case_manager (decide()/apply() — #3) · case_id · poller ·
                   poller_manager (Round-4 — fans out over EVERY enabled PULL source) · ingest ·
                   metrics (+ Round-3 posture + evidence-qualified case-level knowledge-reference
                   coverage; unavailable lifetime history/truncation stay null,
                   not-measured cases stay out of the denominator) · mitre_coverage ·
                   shift_report · priority · Round 14 runbooks: runbook_model ·
                   runbook_match · runbook_lookup (pure) · runbook_catalog ·
                   runbook_runs · runbook_migration ·
                   budget (BudgetGate) · threshold_automation · threat_context · mitre · demo_generator/runtime +
                   Round-4: threshold_tuner (nightly deterministic observer, default ON;
                   analyst-confirmed evidence only and review-first writes) · campaigns
                   (cadence-enforced, full-set reconciled shared-entity graph) · baseline
                   (online EWMA/EWMV entity baseline) ·
                   event_detection (EVENT-feed batched agent-driven detection funnel) ·
                   forwarding (explain_forwarding) · reset (tiered danger-zone reset) ·
                   storage_lifecycle (capability-aware append-only ledger ILM; no deletion) ·
                   jobs (in-process durable runner, actor-scoped Inbox/SSE, cooperative
                   cancellation, restart recovery, verified ZIP artifacts) ·
                   investigation_gate (process-local ingest-priority concurrency) ·
                   agent_improvement (pure aggregate complete-day quality headline +
                   additive cost/closure/outcome/volume trends; reporting only) +
                   Round 15: team_activity (pure audit-row fold for Team activity) ·
                   case_images (stdlib image structure check and metadata strip, no
                   pixel decode) · auto_close_review (seeded, capped sampler of automatic
                   closes, run after `apply()`; summary and metrics folds) · review_origin
                   (`is_review_grade`, the rollback-safe review-grade marker) +
                   Round 18: demo_elastic (the read-only Demo Elasticsearch source) +
                   Round 19: events_routing (signal routing for feeds declared as Events,
                   Event activity, the events share) · case_members (the newest 1,000
                   member references and `member_count`) · demo_event_activity ·
                   log_explore (the Logs explorer) · demo_event_logs (the Demo events
                   corpus) · source_test, receiver_test, receiver_status, source_insights
                   and source_posture (Test connection, the receiver checks, a source's
                   figures and the key check) · runbook_performance · demo_inbox +
                   Round 20: record_kind · source_read_limiter · read_audit (LOGS: the
                   record kind, the per-source read limit, the audit row before a read)
                   · investigator_eval and investigator_mode_trial (the corpus lane and
                   the comparison) · runtime_health and health_assess (HEALTH) ·
                   hunt_grammar · hunt_primitives · hunt_reader · hunt_targets ·
                   hunt_rotation · hunt_plan · hunt_schedule · hunt_jobs · hunt_run ·
                   hunt_scoring · hunt_review · hunt_leads · hunt_triage (its
                   `TriageAudit` stamps each row's outcome and actor kind) · hunt_notify ·
                   hunt_standup · hunt_health · demo_hunts · hunt_eval/ (HUNT)
  llm/             gateway (the one cost-ledger choke point) · providers · pricing · batch ·
                   readiness (Round 15: whether the router and investigator models can be
                   called with the credentials held; the wizard's `ai_runtime_ready`)
  agents/          router · investigator · formatter · chat · standup · overview · personas · pipeline ·
                   chat_tools/ (Round 18: log_entity with `investigate_entity` and
                   `log_fields`; the entity filter and read cap in logs.py; Round 20:
                   hunt with `hunt_analyze`, `run_hunt`, `hunt_library` and
                   `hunt_reports`) · Round 20: investigator_logs (v2 log access) ·
                   chat_hunt (the hunt outcome)
  threat/          bundled compact MITRE ATT&CK technique map (+ refresh script)
webui/src/
  soc/pages/       Login, Cases (Round-9c: 6-tile summary strip + monogram Assignee column),
                   CaseManager (additive Active/Mine/Review/All split-pane queue using the
                   shared CaseDetail orchestrator in embedded mode; one primary action,
                   Take action, More options and close controls in the header (Round 15);
                   selection + permission-gated bulk work;
                   Acknowledge/Assign/Add tag/Set status/Set disposition/Reinvestigate/Resolve;
                   successes deselect, failures remain selected; accessible persisted
                   desktop queue resize; the Cases table hands opened rows to this
                   canonical detail workspace; operator contract in
                   `docs/analyst/case-manager.md`),
                   CaseDetail (Round-5 split from a 4210-line god-file into ~1529 LOC +
                   sub-components; **6 tabs since Round 16**, one lane each: overview
                   (Summary) | evidence (Evidence) | investigation (AI investigation) |
                   runbook (Response) | collab (Activity) | chat (Chat) on Alt+1 to
                   Alt+6, where Evidence holds What happened, Threat context and related
                   cases, and `tab=timeline` and `tab=threat` links open those sections;
                   the case facts inspector (`]`, six sections) replaces the facts rail;
                   casedetail/explain/** and casedetail/records/** hold the Round 16
                   explainers and record views, casedetail/files/** the screenshot kit
                   and casedetail/review/ReviewCard.tsx the auto-close review card;
                   casedetail/summary/** draws the Round 18 visual Summary (SituationBand,
                   AiSummaryModule, ResponseModule, AttackChainModule, ActivityModule,
                   ScopeModule, RelatedModule and their pure models). Round
                   15 had 5 tabs (overview | runbook | investigation | collab | chat).
                   Before that: 6 tabs, overview | timeline | investigation
                   | threat | collab | chat; Round 9/9b split the old Investigation tab into a
                   "Timeline" [ONLY the what-happened narrative: input → correlate → Risk
                   Assigned → triage → investigate → Decision; current-weight reconstruction
                   from persisted factors with mismatch warning; Case Manager terminal marker
                   alone pulses] and "Investigation" [the AI's assessment +
                   the pinned deterministic `DecisionCard` + a collapsible full ReAct trace];
                   there is NO standalone "Why" tab or "Agent trace" tab — both live inside
                   Investigation),
                   Dashboards (Round-5 custom dashboards), Settings (Round-5 data-driven registry;
                   the 2673-line hub -> a section-registry + pages/settings/* files, 5 groups,
                   Security promoted to top-level), Account, Sessions, Users, Security, Audit,
                   Workspace(Chat with searchable desktop history rail/mobile Sheet,
                   durable per-user transcripts, and one docked composer + Entity
                   investigation), Analytics(Metrics: Operational+Performance+Posture;
                   Agent effectiveness and Cost pages), Jobs (personal application jobs +
                   permission-scoped related LLM Batch and scheduler projections),
                   Overview group (Cyber Defence Center + the Round 14 Dashboards library
                   and boards + Standup), Intelligence(Knowledge corpus+Runbooks+Operator
                   memory+Agent personas; runbooks/** holds the editor, the run and the
                   shared pieces), Audit (Round 14: scopes, inspector, export), Help
                   Center + Round-3 Models, Roles, Inbox, ... (the Scans page is gone) +
                   Round 15: TeamActivity (+ team/**: range control, per-day chart, person
                   sheet), RbacSwitchPanel (the Role-based access group on Roles &
                   permissions), effectiveness/AutoCloseReviewModule (Agent effectiveness)
                   + Round 20: casedetail/reads/** (the AI investigation tab's What the
                   investigator read) and casedetail/records/FindingRefs (a finding's
                   cited events), settings/investigator-logs.tsx (Investigator log access
                   and its comparison panel) and settings/health.tsx (the Health page)
  soc/pages/settings/  Round-5 — one file per Settings section (general/security/models/detection/
                   cases/automation/enrichment/knowledge/keys/standup/storage/advanced/...) driven by
                   settings-sections.ts (the registry) — replaces the old god-file
  soc/rules/       Round-5 — Detection & Rules editor: DetectionRulesHome · RuleEditor (polymorphic
                   over the 3 tiers) · ConditionBuilder (flat) · lifecycle/ (Test/Preview + version
                   ledger) · adapter/api/types — Preview NEVER calls decide() and NEVER bills the LLM
  soc/dashboard/   Round-5 — custom dashboards: WidgetGrid/EditableGrid (LAZY react-grid-layout) ·
                   WidgetGallery/WidgetConfigSheet · registry (reuses existing tiles/charts) ·
                   DashboardBuilder/DashboardDataProvider
  soc/sources/     Round 19: the lazy source page (seven tabs), the Test panel, the stepped
                   Add a source flow (also embedded in the first-run wizard), draft and save
  soc/hunts/       Round 20 (lazy): the Hunts page (Reports, Leads, Schedule, Metrics), the
                   lead card and its actions, the enable dialog
  soc/health/      Round 20 (lazy): the Health page's verdict, strip, groups, trends and
                   Copy diagnostics
  soc/chat/        the lazy chat package; Round 20 rebuilt its page (one centred column, the
                   process line, answer panels, the inspector host, the offline line)
  soc/registry.tsx Round-5 — the SINGLE FEATURES[] registry that DERIVES nav + routes + the command
                   palette (one source of truth; useNavigate() replaced the onNavigate prop-drill)
  soc/hooks/       Round-5 — useAsync · useDirtyDraft · usePosture · useLiveAnnouncer (a11y) ·
                   usePrefersReducedMotion · useMediaQuery
  soc/components/  RiskGauge, QRCode, CommandPalette, SavedViewsBar, DataTable, NotificationsEditor,
                   DemoIndicator, badges, charts, HelpTip + Round-3 NavSidebar,
                   NotificationBell, GlassSurface, SettingsGrid/Card, theme-tokens resolver,
                   MitreHeatmap, CaseThread, EnrichmentProvidersEditor, BrandingEditor +
                   Round 14 RuleLink/RuleSheet, KpiStrip, Panel/SectionTitle/ListRow/RowActions/
                   StatusDot/Callout (`@/design-system`) + Round 19: logs/ (EventTable,
                   EventSheet, LogLevelBadge, SurroundingEvents, SearchInLogs and the
                   explorer/ Logs page), SeverityWord, DemoNotice, TimeText,
                   DelayedLoadingState and LoadingNumeral + Round 20: logs/RecordKindGlyph +
                   Round-5 ~15 shared primitives (Field, SegmentedControl, ConfirmDialog, NumberField,
                   LabeledSlider, SecretField, TagInput, IconButton, PageContainer, TimeRangePicker,
                   DashboardGroup, collapsible, typography) + shared ComparisonMetric/
                   MetricDefinition evidence presentation, ...
  ui/              shadcn/radix primitives (button, dialog, command, table, ...)
  lib/             api.ts (client) · types.ts (keep in sync with backend models) · format · cn ·
                   Round 20: record-kind.ts (the one home of the kind words and glyphs) ·
                   api-investigator-logs · api-hunts and types-hunts · hunt-prompts (the
                   six hunt promptbooks) · hunt-zone · api-health and types-health
```

---

## 4. The rules you must not break (the 12 non-negotiables)

Full text in `AGENTS.md` §5. The ones that bite hardest:
- **#3 — the deterministic decision.** `engine/case_manager.py` `decide()`/`apply()` decision logic
  is **byte-identical** and is the ONLY producer of CLOSED/auto-close. No LLM, runbook, automation,
  bulk action, or demo path may set a case's status/disposition outside `apply()` or the
  human analyst action path. There is a guard test (`test_wave6_decide_guard` / the bulk + automation
  tests) that fails if `decide()` changes or is bypassed. **Keep it byte-identical.**
- **#9 — untrusted fencing.** Any log/source/user-influenceable text (case fields, session UA/IP,
  display names, avatars, terminology, email vars, search results) renders as **plain text** and is
  **fenced** before any LLM prompt. Email templates auto-escape; `{{{raw}}}` is whitelisted to trusted keys only.
- **#10 — secrets.** Env/in-memory secret tier only; the UI shows `configured ✓` booleans, never values.
- **#1 read-only scoped log key**, **#2 append-only audit**, **#4 durable cursor (no skip/dup)**.

### Engineering conventions (how this codebase stays green)
- **Deps are added only by deliberate decision.** The backend stays **zero-new-runtime-dep**
  (stdlib-first) through all five rounds. The webui composes the already-installed
  radix/shadcn/recharts/lucide/cmdk; Round 5 added exactly ONE webui runtime dep
  (`react-grid-layout`, lazy-loaded only in dashboard edit-mode) and **removed `framer-motion`**
  (zero importers). New dev-only deps in Round 5: self-hosted fonts (`@fontsource-variable/inter`,
  `@fontsource/jetbrains-mono`), `@tailwindcss/container-queries`, `openapi-typescript` (type
  generation), and the a11y tooling (`eslint-plugin-jsx-a11y`, `jest-axe`/`@axe-core`). If you think
  you need a dep, look for an existing one first.
- **Additive + back-compatible.** New stores are KV-doc (no new index/table/migration). New model
  fields are defaulted so old persisted docs load unchanged.
- **eslint `react-hooks/rules-of-hooks` is enforced as an error** (`npm run lint`). All hooks go
  ABOVE any `if (loading) return ...` early return (this caused a real `#310` crash; it's now locked).
- **Auth gates are no-ops when auth is OFF**, so adding a `require_permission(...)` never regresses the
  default profile or the offline tests. **`test_route_auth_coverage.py` now fails CI if any non-GET
  `/api` route lacks an authZ gate** — add the gate when you add a state-changing route.
- **Keep `webui/src/lib/types.ts` in sync with the backend pydantic models.**

---

## 5. What's been built

### Round 1 (commits up to `3e55887`) — the agentic suite + first overhaul
RBAC/OOBE, MFA(TOTP)+SSO(OIDC), status+disposition taxonomy + customizable case-`XXXX` nomenclature +
case overview panel, pluggable notifications (email + slack/teams/webhook), multi-source
Auto-Correlate, playbook automation + threat-context + resolved-case knowledge loop, consolidated
Settings, UI cleanup. (See `CHANGELOG.md` "Waves 1–7" + `docs/research/2026-06-overhaul/`.)

### Round 2 (commits `9ab2954` → `3cd7eec`) — this session
| Commit | Wave | What |
|---|---|---|
| `9ab2954` | W1 | Bug fixes: RiskGauge (dasharray ring), MFA QR (ISO format-info) + clipboard, duplicate close X, chat framing, store-degraded tooltip |
| `317bd5a` | W2 | Login redesign (brand hero + aurora, OTP, SSO icons) + account self-service (profile/avatar/alt-email/timezone) |
| `88cb3c6` | W3 | Sessions registry + revocation + token policy (TTL/idle/absolute), admin terminate (±notify), user activity |
| `9eb7d57` | W4 | **Settings IA**: Account/Users/Security/SSO/Sessions folded under Settings; near-duplicate pages consolidated |
| `93ac735` | W5 | **Demo Mode**: reversible, isolated separate store, $0 mock LLM, hides real data, live-sim + historical spread |
| `2ada050` | W6 | Source **multi-feed**: events/alerts/**ignore** per-feed config + per-feed cursors (back-compatible) |
| `f0909af` | W7a | Email **Resend + SES** + stdlib template engine (5 preloaded, customizable) + preview |
| `36ff656` | W7b | **Customization**: UserPrefsStore + saved views + table columns + terminology + per-user theme (org↔user cascade) |
| `5869f13` | W7c | **Cmd-K command palette** + global search + **bulk case actions** + **audit-log viewer** |
| `aae7a76` | Final | 16-agent adversarial audit + docs refresh + 8 confirmed fixes (RBAC gates, poller isolation, gauge band) |
| `763ded9` | Remediation | Fixed confirmed HIGH/MEDIUM audit findings (+22 regression tests) — see §6 |

Design blueprints (read these before extending a feature): `docs/research/2026-06-round2/ROUND2_DESIGN.md`
(per-wave designs with file:line anchors), `ROUND2_BUGS.md`, `ROUND2_BEST_OF_BEST.md`, `ROUND2_AUDIT.md`,
`ROUND2_PLAN.md` (the live tracker + status log).

### Round 3 (commits `bffe4b8` → `3610147` + the live-wiring/security/docs wave) — "useful, distinctive, fine-grained"
12 user requests delivered across Waves 0–4 (additive, zero new deps, #3 byte-identical, the 12
non-negotiables held). Design: `docs/research/2026-06-round3/PROPOSAL.md`; what-shipped (per-wave
+ endpoints + commit chain): `docs/research/2026-06-round3/IMPLEMENTATION.md`.

| Commit | Wave | What |
|---|---|---|
| `bffe4b8` | W0 | Hot-file foundations: additive `Case` advisory axes + SLA datetimes, 11 model classes + 4 enums + 8 KV namespaces + 4 Preferences blocks + 13 optional `Secrets` provider slots; webui route code-split (`React.lazy` + manual chunks) |
| `59c2999` | W1 | Shared substrate: 8 KV stores · `EnrichmentProvider` SPI (`enrichment/`) · SSE `EventBus` (`realtime.py`, `GET /api/events` default-OFF) · RBAC resource split + custom-role/inheritance/DENY `effective_matrix()` |
| `2295363` | W2 | Backend features: posture metrics + MITRE coverage · shift report · +17 new enrichment providers (19 registered) + multi-indicator · models registry + `BudgetGate` · in-app channel · case collaboration · triage/priority · custom-role CRUD (8 `routes_*.py`) |
| `8b25ca2` | W2.5 | Gap-closure: cloud LLM providers first-class (Azure/Bedrock-SigV4/Vertex/OpenAI-compatible) · server-side custom-role enforcement · `conftest` network guard (offline enrichment tests) |
| `3610147` | W3 | Webui surfaces: hamburger `NavSidebar` + `NotificationBell` · Settings card-grid + `BrandingEditor` · Roles matrix editor · standalone **Models** page · Metrics tabs + MITRE heatmap · Standup attention queue · CaseDetail 4 chips + `TraceTimeline` + collaboration · Inbox · `EnrichmentProvidersEditor` |
| (this wave) | W4 + sec | Live SSE wiring + branding contrast + WCAG 2.2 polish; the **RAG-fencing TRUSTED-allowlist security fix** (operator-imported docs no longer reach the model unfenced — OWASP LLM01); docs sync |

### Round 4 (commits `3aeab6c` → `1df27ac`) — "fix the logic, fine-tune the product"
All **12 user requests + 3 confirmed bugs** delivered across 7 waves (additive, default-OFF,
**zero new deps**, `engine/case_manager.py` **byte-identical** throughout). Design +
what-shipped: `docs/research/2026-07-round4/`.

**The 3 bug fixes:**
1. **Single-source poller** — the poller only ever polled the primary source. NEW
   `engine/poller_manager.py` (`PollerManager` *is* `state.poller`) fans out over EVERY
   enabled PULL source, each on its own `{source.id}:{feed.id}` cursor (with a legacy-`"primary"`-
   cursor-collision guard) and a per-`cluster_signature` in-flight lock so concurrent sources
   never duplicate a case (#4).
2. **`claude-opus-4-8` mispriced** $15/$75 → corrected **$5/$25**; prompt-cache rates now
   applied (read 0.1×, write 1.25× 5m / 2× 1h) + batch 0.5×; wired the previously-dead
   `providers.with_retry()`.
3. **`acknowledge`** now transitions a case to `CaseStatus.INVESTIGATING` (was leaving it `None`).

**The 12 requests (new engine modules, all default-OFF):**
- **Adaptive threshold auto-tuning** — `engine/threshold_tuner.py` + `stores/tuning.py`: a
  nightly deterministic observer over independent analyst-confirmed outcomes (Wilson
  lower-bound + min-samples + EWMA + shadow-eval). Bounded `n` / `severity_floor`
  changes route to a HITL Proposal by default; suppression always does, while explicit
  confirmed-evidence auto-apply is opt-in. Every applied change is audited and reversible.
  It is a config-writer only — it **never** imports `decide()` / risk / signatures.
- **Two-tier alert/event ingestion** — ALERT feeds run realtime per-alert; EVENT feeds run a
  cheap-first `engine/event_detection.py` funnel (pre-aggregate → rules → anomaly → batched
  Haiku detection) whose survivors **re-enter the SAME correlate/decide pipeline** (#3/#4),
  #9-fenced, #7 aggregate-only.
- **Daily campaign correlation** — `engine/campaigns.py` + `stores/campaigns.py`: a
  deterministic shared-entity graph producing full-set reconciled `Campaign` objects
  that only *reference* `case_ids` (never re-clusters or closes, #4).
- **Entity baseline** — `engine/baseline.py` + `stores/baseline.py`: online EWMA/EWMV over
  168 hour-of-week buckets + a bounded t-digest + modified-z |M|>3.5 (warm-up 3× period,
  H=14d); a pure producer.
- **Batch/flex + broadened model catalog** — `llm/batch.py` (`BatchProvider` SPI: Anthropic
  Message Batches + OpenAI Batch; custom_id-keyed idempotent) + separate live OpenAI
  Flex routing + `stores/batch_jobs.py`;
  corrected pricing + cache/batch columns in the Models catalog.
- **Unified logs** — `GET /api/logs` scatter-gather across browse-capable sources + a
  webui `UnifiedLogsSheet` (the Round 19 Logs explorer replaced the sheet).
- **Reset + OOBE** — `engine/reset.py` (tiered cases / sources / factory reset that **never**
  wipes env secrets) + `routes_reset.py` (deprecated direct mutation returns 410;
  canonical reset is a Job); `routes_setup.py` OOBE first-admin (strong-pw, self-locking).
- **Login white-label** — `BrandingConfig.login_*` bounded plain-text hero/illustration.
- **Terminology cleanup** (UI/docs only; wire keys + aliases kept): event / detection / alert
  / case / campaign; "correlate" → Auto-investigate / clustering / campaign-correlation;
  "rule" → detection-rule / case-automation (`AutomationRule` → `CaseAutomationRule` alias,
  wire key `threshold_automation` unchanged).
- Plus a cleaner **CaseDetail** (single primary CTA + unified Close-with-disposition),
  **analytics declutter** (Cost is the single home), and the new tuning / campaigns /
  baseline / batch / DangerZone-reset webui surfaces.

**Audit/harden:** a 16-dimension adversarial audit found **16 confirmed issues** (2 HIGH), all
fixed + regression-tested — the two HIGH were poller concurrency (a per-`cluster_signature`
lock now serialises find-open→save so concurrent sources create exactly one case) and the
EVENT-detection funnel now really creates cases (survivors re-enter via `register_candidate` +
`investigate_cluster`). Others: OpenAI prompt-cache double-bill, the legacy public
`/api/setup/init-admin` (bypassed the strong-pw policy) removed, batch dedup made an atomic
CAS claim-before-bill (#6).

| Commit | Wave | What |
|---|---|---|
| `3aeab6c` | W0 | Price fix (`claude-opus-4-8` $5/$25 + broadened Anthropic family) + wired `with_retry()` + 3 UI glitches + risk-help |
| `41ee54b` | W1 | Hot-file contracts: `UsageDoc` cache/batch fields · Campaign/BaselineState/BatchJob/DetectionRule models · new enums + KV namespaces · Preferences blocks (default OFF) · `AutomationRule`→`CaseAutomationRule` alias |
| `f7509a3` | W2 | **`PollerManager`** — THE multi-source bug fix (per-feed cursor + collision guard + in-flight guard) |
| `b07f172` | W3 | Engine capabilities: threshold_tuner · campaigns · baseline · batch (`BatchProvider`) · event_detection + cache-rate application |
| `11ea46e` | W4 | API surface + runtime wiring: 6 routers + `GET /api/logs` + acknowledge→INVESTIGATING + gated schedulers + EVENT-feed routing |
| `3c68cf5` | W5 | Webui: unified logs · tuning/campaigns/baseline/batch surfaces · cleaner CaseDetail · analytics declutter · login white-label + OOBE · Models cache/batch pricing · DangerZone reset |
| `1df27ac` | W6 | 16-dimension adversarial audit (16 confirmed) + harden (+24 regression tests) |

### Round 5 (commits `5ab7c05` → `05552c7`) — "UI/UX overhaul + rules customization + custom dashboards + loose coupling"
9 delivered goals (G1–G9), additive, `engine/case_manager.py` `decide()` **byte-identical** to the
pre-Round-5 baseline `27f0983`, +1 lazy webui runtime dep (`react-grid-layout`), `framer-motion`
removed. Design + what-shipped: `docs/research/2026-07-round5/` (`PROPOSAL.md` · `DESIGN_STANDARD.md`
· `IMPLEMENTATION.md` · the `RESEARCH_*.md` studies + `AUDIT_FINDINGS.md` + `understand/` maps).

**The goals delivered:**
- **G1 — a cohesive color scheme.** A Radix slate + blue base with **three orthogonal semantic axes**
  (severity / status / verdict), each split into `token` / `-foreground` / `-text` with **measured
  WCAG-AA contrast in both light and dark themes**; Okabe-Ito colour-blind-safe chart ramps + viridis;
  self-hosted **Inter + JetBrains Mono**.
- **G2 — ONE consistent design standard.** A single shadcn / Radix / Tailwind grammar enforced
  end-to-end: shared primitives + one card grammar + a label→token authority + a **codemod** that
  adopted the primitives across the pages. (Blueprint: `DESIGN_STANDARD.md`.)
- **G3 — a decluttered Settings.** The **2673-line** Settings god-file became a **data-driven section
  registry** + `pages/settings/*` section files; **6 → 5** nav groups; **Security promoted to
  top-level**; ≤2 nesting levels; 33 redirect tests keep deep-links working.
- **G4 — a dashboard that uses the real-estate.** A `PageContainer` (wide / fluid) killed the
  `max-w-[1400px]` cap; a three-zone dashboard layout.
- **G5 — a compact hero.** The old ~176 px HeroPanel merged into a ~52 px `PageHeader`.
- **G6 — rules customization.** A **Detection & Rules** home over **3 rule tiers** (detection-match /
  threshold · anomaly / baseline · case-automation); a polymorphic editor + a flat condition builder;
  **Test/Preview against recent data that NEVER calls `decide()` and NEVER bills the LLM** (a pure
  what-if via `POST /api/triage/preview-decision`); a version ledger + rollback; threshold
  `NumberField` / `LabeledSlider`; asset / SLA / priority / suppression editors.
- **G7 — custom dashboards.** A widget registry that **reuses the existing tiles/charts**; a per-user
  drag/resize grid (LAZY `react-grid-layout`, edit-mode only); a zero-migration `DashboardStore`;
  per-role defaults + clone-to-customize.
- **G8 — loose coupling.** A single `FEATURES[]` registry (`soc/registry.tsx`) **derives nav + routes +
  the command palette**; `useNavigate()` replaced the `onNavigate` prop-drill; `React.lazy`
  code-splitting restored (**entry chunk 537 → 264 kB**); `routes.py` decomposed into domain routers
  with **byte-identical paths**; a generic `EntryPointRegistry`; `Protocol` narrowing; and
  `openapi-typescript` type generation.
- **G9 — accessibility + audit.** A non-color signalling pass (`SEMANTIC_ICON`), WCAG-2.2 criteria,
  `jest-axe`, **20 `jsx-a11y` rules at error (48 → 0 violations)**; plus a 16-dimension adversarial
  audit (23 findings, **9 must-fix all resolved** with regression tests).

**Bugs fixed** (from the subsystem maps + audit): the **auto-close dead-field** (the flagship
auto-close toggle did nothing), KpiTile delta-by-sign, the cosmetic wizard demo toggle,
clipboard-over-http, a misc-prefs clobber, an automation impossible-verdict, a roles perm mismatch, a
no-confirm destructive close, a campaigns read-perm gate, the dead `initAdmin` stub, a
`request_approval` dead-end, a tuning row always showing "Active", a SQL sort no-op, a
`derive_priority` disagreement — plus audit **C1** (dashboards couldn't persist), **H2** (a rules
verdict case-bug), **H3** (dashboards billed the LLM), **H4** (19 unnamed comboboxes), and **M1–M4**.

| Commit | Wave | What |
|---|---|---|
| `5ab7c05` | docs | Round-5 research + plan: `understand/` maps + the `RESEARCH_*.md` studies + `PROPOSAL.md` / `DESIGN_STANDARD.md` / `IMPLEMENTATION.md` |
| `0e99c76` | W0.1 | Foundations pt1 — test-anchoring + the color / token system (G1) |
| `9854c36` | W0.2 | Foundations pt2 — primitives · shell width · compact header · coupling infra (G2/G4/G5/G8) |
| `7c86706` | Settings | Settings IA overhaul (2673 → 575 LOC, 5 groups, Security promoted) + the **auto-close bug fix** (G3, bug #1/#7) |
| `f50e0b2` | Dashboard | Dashboard density + hero compaction + three-zone + wide width (G4/G5) |
| `3e447da` | Codemod | Codemod primitives across pages + split the CaseDetail god-file (4210 → 1529) (G2/G8) |
| `b661bc8` | G6 | Rules customization — Detection & Rules home + polymorphic editor + Preview + versioning (bugs #6/#9/#12) |
| `830e836` | G7 | Custom dashboards — widget registry + drag/resize grid + per-user persistence |
| `d3801f9` | G8 | Loose coupling — registry routing + code-splitting (bundle 537 → 264 kB) + router decomposition (bugs #3/#11/#13/#14) |
| `a9e2b49` | G9 | Accessibility pass — `jsx-a11y` 48 → 0, `Field` labels, `jest-axe`, flaky tests stabilized |
| `8b91fc0` | G9 | Resolve all 9 adversarial-audit must-fix findings |
| `05552c7` | Polish | Audit polish items P1–P18 + a page-consistency sweep |

### Round 6 (one commit, 2026-07-02) — "fleet glitch-hunt + integration polish"
A ~500-agent Opus fleet audited **every** webui file (155 units: file groups + 12 thematic +
4 API-contract auditors, each adversarially verified) → 464 real findings; 30 conflict-free
fix batches + a handoff/closer wave resolved 423 of them (47 verified-not-real). `decide()`
untouched; API paths byte-identical (additive only: optional `GET /api/cases` `from`/`to`,
`GET /api/roles` raw defs, a per-provider SSO configured map, `CaseAutomationRule.name`).
Headlines: custom-dashboard VIEW-mode packing (dashboards no longer stack at `(0,0)`);
`PageContainer` as the single width authority; the rules version ledger actually recording;
ONE `SecretField` everywhere (an empty save can never clobber a stored secret); WCAG-AA
contrast fixes in both themes; an `AutomationNudge` beginner journey. See
`docs/research/2026-07-round6/IMPLEMENTATION.md`.

**GREEN (2026-07-02):** backend **1613 pytest** · webui **1051 vitest** / 199 files · build
clean (entry 281.6 kB) · eslint 0 errors (3 warnings) · `decide()` byte-identical · zero new
deps.

### Round 7 (`850600f` → `7355a9a`, PR #23) — Security Command Center + Noise-Reduction funnel
Overview became a **Security Command Center**: an Active Risk Index with a `(?)` explainer,
honest MTTA/MTTR/Dwell tiles, live-delta KPIs, and Top-Contributors; a durable-counter
**Noise-Reduction** funnel (`GET /api/metrics/noise-reduction` + `stores/noise_counters.py` +
`engine/noise_counters.py`); a shared `source|ai|code` `ProvenanceTag`; the Cases
severity-column bug fixed; CaseDetail retold 8→5 tabs as a story (facts → AI assessment →
the pinned deterministic `DecisionCard`); feedback-at-close; an Auto-closed-by-AI badge; a
motion system. See `docs/research/2026-07-round7/`.

**GREEN (2026-07-06):** backend **1678 pytest** · webui **1238 vitest** / 223 files · build
clean (entry ~282 kB) · eslint 0 errors (3 warnings) · `decide()` byte-identical · zero new
deps in Rounds 7–8.

### Round 8 (`58745fa` → `91aae40`, PR #24) — UI cleanup + glitch fixes
The risk index moved into its own card; the Cases sticky-header glitch fixed (root cause: a
double-nested overflow trapping the sticky `<thead>`); a horizontal QRadar-style Sankey
ribbon for Noise-Reduction (superseded twice since — see Round 9/9b below); a de-carded
plain header; reinvestigate rebuilding from a case's stored evidence when the log window has
aged out; chat/collab tidy. See `docs/research/2026-07-round8/`.

### Round 9 (`709e758` → `26c4266`, PR #25, 2026-07-05) — 11-ask UI/UX overhaul
Removed the redundant in-page tab strips that duplicated the left nav; Overview dropped LLM
Spend from the hero (→5 alert/case KPIs) with a bigger Active Risk Index card and tightened
rhythm; Noise-Reduction redesigned to horizontal aligned stage bars (a Sankey is wrong for a
linear reduction); **Sources** rebuilt as a QRadar-style "Log Source Management" `DataTable`
(over the existing `GET /api/sources/health`); CaseDetail's Investigation tab split into
**Timeline** (what-happened + full trace) and Investigation, with the Overview split into
"Reported by source" vs "Our assessment" provenance sections; Login/Wizard jank fixed; a
**local/self-hosted LiteLLM (OpenAI-compatible) model provider** shipped
(`POST/DELETE /api/llm/models/custom`, `POST /api/llm/providers/test`, $0 pricing, a
`litellm_api_key` secret). Adversarial validation also fixed a pre-existing bug: the shared
`POST /api/sources` dropped `configured_secrets`/`created_at` on every toggle/bulk/
make-primary (now carried forward, regression-tested). **No `docs/research/` folder** (done
efficiency-first) — see `Journal.md`'s 2026-07-05 Round-9 entry + git log `709e758..26c4266`.

**GREEN (2026-07-05):** backend **1696 pytest** · webui **1252 vitest** / 227 files · build
clean (entry ~278.7 kB) · eslint 0 errors (3 warnings) · `decide()` byte-identical · zero new
deps.

### Round 9b (`71153f2` → `b0d8747`, PR #26, 2026-07-05 later) — dashboard/case feedback pass
Hover-to-expand sidebar (the collapsed rail now expands to a floating drawer on hover/focus);
Noise-Reduction reverted flat-bars→ribbon (prettier, with per-stage hover detail); the main
dashboard reorganized into a dense multi-zone grid with Response timing (MTTA/MTTR/Dwell) and
only a shallow "Deeper analytics" fold; CaseDetail redesign (Timeline = "what happened" only;
Investigation = AI assessment + the pinned `DecisionCard` + the full trace); the case Sheet
widened to `max-w-[min(98vw,1400px)]` + an "Open in new tab" button; Overview → a
Decision-Brief hero + a SOURCE SAYS/AGENT FOUND/CODE DECIDED provenance row. No research
folder — see `Journal.md`'s Round-9b entry.

**GREEN:** webui **1264 vitest** / 228 files · build clean (entry 279.3 kB); no backend
change this round.

### Round 9c (`20118a7` → `2cc94c5`, PR #27, 2026-07-06, historical) — dashboard from scratch + honest timing
The dashboard rebuilt from scratch (Prisma/XSIAM-style): real **MTTD**
(`Case.first_seen_millis` → case creation) and first-human-response from the **ACK/MTTA
clock** — NOT dwell; a same-round bug where an AI auto-close was miscounted as a human response
was caught and fixed); a burndown chart; the Noise-Reduction ribbon extended with a terminal
"closed by human" stage; the Cases list rebuilt (a 6-tile summary strip, a monogram Assignee
column). No research folder — see `Journal.md`'s Round-9c entry.

**GREEN (2026-07-07):** backend **1708 pytest** · webui **1268 vitest** / 229 files · build
clean (entry 279.32 kB, gzip 82.55 kB) · eslint 0 errors (3 warnings) · all 5 design gates
pass · `decide()` byte-identical · zero new deps.

---

## 6. Known issues / deferred (next-round candidates)

Found by the adversarial audit, **deliberately deferred** (low severity or needs a deliberate
architectural decision). Full detail + file:line in `docs/research/2026-06-round2/ROUND2_AUDIT.md`:
- **Session KV optimistic concurrency** — the session store is lock-free read-modify-write; a revoke
  racing a touch/create could be lost under high concurrency (single-process is fine today).
- **Multi-generation refresh-reuse detection** — only the last rotation generation is tracked.
- **Shared `CONFIG_INDEX` nested-type collision** (ES-only, speculative).

**Round 4 loose ends — now CLOSED in Round 5:**
- The **admin-page consolidation** landed with the Settings IA overhaul (data-driven registry +
  redirect tests; Security promoted to top-level).
- The **dead `api.setup.initAdmin` stub** was removed (one of the Round-5 bug fixes).

**Round 3 follow-ups (still open):** the opt-in row-level data scope (`can_object()` hook
shipped OFF) · OCSF classification/observables surfacing + the 1.4→1.8 version bump. (Live SSE
wiring + `PUT /api/branding` server-side contrast computation shipped in the Round-3 W4 wave.)
See `ROADMAP.md`.

**Best-of-best roadmap (Tier 2/3)** — `ROUND2_BEST_OF_BEST.md`: the dashboard builder
has shipped. SLA policy and aggregate breached/at-risk analytics have also shipped;
persisted per-case deadlines and the Cases at-risk badge/filter remain open. Other
open items include API keys/programmatic access, scheduled reports, watchlists, a
hunting/query builder, case linking/merge, and an integrations marketplace.

---

## 7. Documentation index (what to read for what)

| You want to… | Read |
|---|---|
| Get the rules + current status | `AGENTS.md` (`CLAUDE.md` forwards to it) |
| Onboard / hand off (this) | `docs/HANDOFF.md` |
| Use a feature (how-to + curl) | `docs/USAGE.md` |
| Deploy (Docker, auth, SMTP/SSO env) | `DEPLOY.md` · `docs/ENVIRONMENT.md` · `.env.example` |
| Run a live demo / give a tour | `DEMO.md` · `scripts/run-demo.sh` |
| Security posture + hardening TODOs | `SECURITY.md` |
| What changed, when | `CHANGELOG.md` · `Journal.md` |
| Round-2 design intent (extend a feature) | `docs/research/2026-06-round2/ROUND2_DESIGN.md` |
| Round-3 design + what-shipped (extend a feature) | `docs/research/2026-06-round3/PROPOSAL.md` · `IMPLEMENTATION.md` |
| Round-4 design + what-shipped (extend a feature) | `docs/research/2026-07-round4/PROPOSAL.md` · `IMPLEMENTATION.md` |
| Round-5 design + what-shipped (UI/UX + rules + dashboards + coupling) | `docs/research/2026-07-round5/PROPOSAL.md` · `DESIGN_STANDARD.md` · `IMPLEMENTATION.md` |
| The current Console UI contract — READ before touching webui | `docs/development/ui-standard.md` |
| Durable background jobs, cancellation, recovery, and artifacts | `docs/operations/background-jobs.md` |
| Round-5 design history (color/token/primitives rationale) | `docs/research/2026-07-round5/DESIGN_STANDARD.md` |
| Round-6 what-shipped (fleet glitch-hunt, 464 findings) | `docs/research/2026-07-round6/IMPLEMENTATION.md` |
| Round-7 design + what-shipped (Security Command Center + Noise-Reduction funnel) | `docs/research/2026-07-round7/` |
| Round-8 what-shipped (UI cleanup + glitch fixes) | `docs/research/2026-07-round8/` |
| Round-9 / 9b / 9c what-shipped | **no `docs/research/` folder** (done efficiency-first) — see `Journal.md`'s 2026-07-05/2026-07-06 entries + §5 above |
| Round 12 design + as built (chat without limits, Overview, Case Manager) | `docs/research/2026-10-round12/SPEC.md` §7 |
| Round 13 chat design + as built (starters, follow-ups, titles) | `docs/research/2026-10-round13/SPEC-chat.md` §10 |
| Round 14 design + as built (dashboards library, audit log, rule sheet, Runbooks, console grammar) | `docs/research/2026-10-round14/SPEC.md` §11 |
| Round 19 specs + as built (events routing, Logs explorer, sources, runbook trials, UI) and the hunting plan | `docs/research/2026-12-round19/` (each package's `SPEC.md`; the critiques and `HANDOFF-part2.md` of all but ui-foundations; `ui/AS-BUILT.md`; the measurement notes of events, events-routing, sources and ui; `hunting/PLAN.md`) |
| Round 21 notes, specs + as built (runbook selection, trial runbooks in Start runbook, key guides, presets and marks, loading and fact grammar, guided tours, the fork review's fixes, the integration) | `docs/research/2026-12-round21/` (its `README.md` indexes the seven research notes, `PLAN.md`, `SIGNOFF.md`, `WAVE1.md` to `WAVE3.md`, `W3FIX.md`, `INT.md`, `ENTRY-LEDGER.md` and each package folder with its `SPEC.md`, `CRITIQUE.md`, `AS-BUILT.md` and measurement scripts) |
| Round 20 specs + as built (investigator log access, threat hunting and the daily event review, the chat page, Health, release) | `docs/research/2026-12-round20/` (each package's `SPEC.md` and `CRITIQUE.md`; the hand-offs of logs, hunt, chatui and health; `chatui/AS-BUILT.md`, `health/AS-BUILT.md`, `rel/AS-BUILT.md`; the measurement notes of logs, hunt and health) |
| Audit findings + dispositions | `docs/research/2026-06-round2/ROUND2_AUDIT.md` · `docs/research/2026-07-round5/AUDIT_FINDINGS.md` |
| What's next | `ROADMAP.md` · `ROUND2_BEST_OF_BEST.md` |

---

## 8. For a new AI chat session specifically

1. `AGENTS.md` is canonical — it has the non-negotiables, module map, and status. `CLAUDE.md` forwards to it. Trust it,
   but **verify any file/function/flag it names still exists before acting** (the codebase moves).
2. The memory files (auto-recalled) point back here. The Round-2/Round-3 design docs are the implementation blueprint.
3. **Before committing anything:** `pytest -q` green, `npm run build` clean,
   `npm run test:strict` green, `npm run lint -- --max-warnings=0` clean, and
   `git diff backend/app/engine/case_manager.py` **empty** (decision logic unchanged —
   byte-identical to `27f0983`). The `route_auth_coverage` + `design-gate` tests must also stay
   green. Commit focused changes; **don't push** unless asked.
4. This repo was built with review-gated, self-verifying waves (research → implement → pytest/build/
   vitest/lint → fix-loop → independent re-verify → commit). Keep that rhythm.

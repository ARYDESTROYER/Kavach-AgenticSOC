# Round 16 SPEC: visible AI work, explainable numbers, a segregated Case Manager, a quiet sign-in, What's new, and release 0.2.0

Status: binding for every Round 16 work package. Owner: orchestrator. Branch: `claude/round16`
(starts at `3cd362c`, "Journal: Round 16 start", one commit on top of `3cfd5c0`, the Round 15
merge into `Testing`; reaches `Testing` through a pull request). Version moves from `0.1.13` to
**`0.2.0`**, documentation line **`0.2`** (D1). `CHANGELOG.md` keeps one `[Unreleased]` section
for the round's entries.

This document replaces nothing in `AGENTS.md`. Where it is silent, `AGENTS.md`,
`docs/development/ui-standard.md`, `docs/development/design-system.md` and the Round 12, 13, 14
and 15 specs stay binding. Every override of those documents is listed in §6.4.

Inputs (the evidence base; read the parts your package cites). They are committed beside this
file:

- `research/SYNTHESIS.md` **[syn]**: the proposed scope and nineteen work packages. It is the
  backbone of §4; this SPEC adjusts it for the operator decisions D1 to D14.
- Ten research reports in `research/`, cited by key and recommendation id (for example
  [cmux] R4, [expl] D-API-2):
  - `competitors.md` **[comp]**;
  - `oss-ecosystem.md` **[oss]**;
  - `case-manager-ux.md` **[cmux]**;
  - `explainability.md` **[expl]**;
  - `ai-investigating.md` **[ai]**;
  - `login.md` **[login]**;
  - `whats-new.md` **[wn]**;
  - `release.md` **[rel]**;
  - `backend-roadmap.md` **[be]**;
  - `data-visibility.md` **[dv]**.
- `review/bug-hunt.md` **[bugs]**: the 81 confirmed bugs with evidence, failure scenario,
  proposed fix and the skeptic's minimal fix, ids B01 to B81 (Appendix A allocates them).

Every file path, function name and line reference below was checked against the tree at
`3cd362c`. Line numbers are the `def` line unless stated; they drift as packages land, so a
package re-reads the code before it edits.

Copy rule for every string that reaches a screen or a document: plain, specific, sentence case,
no em dashes, no en dashes used as dashes, no U+00A0 and no Cf characters, numbers with thousands
separators, only the product name "Agentic SOC", never the word "Round" in Console copy, never
"playbook" in Console-authored copy, and never "Investigating" alone for the AI (it is the human
acknowledged status, `CaseStatus.INVESTIGATING`).

---

## 1. Operator asks

The operator's message is not stored in the repository word for word. The orchestrator's Journal
entry of 2026-11-24 19:00Z records it as: show when the AI agent is investigating a case (and keep
the run's result authoritative), use the wasted space at the top of the Case Manager detail pane,
a cleaner and segregated Case Manager from deep research, a cleaner login page and animation with
"Remember me" and no duration, a bug hunt across the application, research agents on what to
build next (competitors, features, backend), every number explainable on hover or click with its
exact math (for example the risk score), a first-login "What's new" screen for each update plus a
Communication page that tracks every release with notes and screenshots, and to ship this as the
next release.

The discovery reports recorded these phrases verbatim:

- "whenever a new update is delivered, if a user logs in, a first time welcome to that update,
  what's new upfront screen shall be shown" ([wn] header).
- "it should be in the communication tab, all changes, well documented and screenshotted like a
  release tracker" ([wn] header).
- "this should be the next release" ([wn] header).
- "super clean and aesthetic" (the sign-in page, [login] §0), and the Remember me row that says
  only "Remember me".
- "a lot more cleaner and segregated" (the Case Manager, [syn] §2).
- "notification while AI investigates" ([cmux] §5.4).
- "81, show me the math" (the risk score, [bugs] B13 area) and "All data visible in some way"
  ([syn] WP14).
- "free for the world" (the goal behind the license decision, [rel] B9).
- On a close made while the AI runs: "Nope" to changing the rule that the run's result wins (D10).

Read as ten deliverables:

1. **A1 Visible AI work.** Anyone can see that the AI is working on a case, from the queue, the
   case, the navigation and the close dialog. The run's result stays authoritative; the Console
   now says so before a person acts, and notifies after.
2. **A2 Reclaimed space.** The Case Manager detail pane starts its content near the top: the
   first content of the active tab at most 210 px from the top of the window at 1440 by 900 and
   at 390 by 844, down from 324 px ([cmux] §2.1; WP03 defines the measured point).
3. **A3 A segregated Case Manager.** One question per region: tabs that each hold one lane
   (Brief, Evidence, AI investigation, Response, Activity, Chat) and an inspector column.
4. **A4 A quiet sign-in page.** Console tokens, one short entrance, nothing moving afterwards,
   and "Remember me" with no duration.
5. **A5 Bug hunt.** Every confirmed bug fixed (D12).
6. **A6 What to build next.** A ranked backlog (§7).
7. **A7 Explainable numbers and reachable data.** Hover any number for a one-line formula with
   the real numbers; click for inputs, steps, rounding and provenance. Every stored case field is
   visible somewhere.
8. **A8 What's new and Communication.** A once-per-update welcome after sign-in and a release
   tracker page with notes and screenshots under a "Communication" navigation group.
9. **A9 The next release.** Ship as 0.2.0, installable only after canonical acceptance (D1, D2).
10. **A10 Free for the world.** An Apache-2.0 license (D3).

---

## 2. Decisions

### 2.1 Operator decisions (binding)

**D1. Version 0.2.0, documentation line 0.2.** The never-tagged 0.1.13 candidate (the legacy
bootstrap correction) folds into 0.2.0.

- Code facts:
  - `VERSION` is `0.1.13`; no `v0.1.13` tag exists ([rel] §2). `docs/releases/channels.md`
    "Semantic versioning before 1.0" makes a new capability set a MINOR ([rel] B6).
  - `scripts/check_version.py` `main()` (line 75) derives the documentation line from `VERSION`
    (line 78) and requires: the same version in `backend/app/__init__.py`, `UPDATER_VERSION`
    (`updater/agentic_soc_updater/__init__.py:6`), `backend/pyproject.toml`, `webui/package.json`,
    both lockfile roots and `webui/openapi.json`; a dated heading `## [VERSION] - YYYY-MM-DD` in
    `CHANGELOG.md`; `docs/releases/{VERSION}.md` with seven markers; `docs/releases/{line}.md`
    naming the version; `mkdocs.yml` `product_version` and `docs_version` (lines 78 and 79) and a
    nav entry `releases/{VERSION}.md`; and the line in `docs/index.md`, `channels.md` and
    `documentation-versions.md`.
  - `CHANGELOG.md` has `## [Unreleased]` at line 13 and `## [0.1.13] - 2026-08-05` at line 2360.
  - `scripts/build_upgrade_plan.py:45` defaults `--max-version-exclusive` to `0.2.0`, so a 0.2.0
    install could never accept a 0.2.1 plan. Its test
    `test_release_plan_builder_emits_protocol_and_digest_pins` (`updater/tests/test_updater.py`,
    about line 401) asserts only the minimum.
  - `scripts/build_docs_bundle.py` writes the Help Center under `/docs/<line>/` and alias pages
    through `_redirect_page` (line 65). 51 files outside `docs/research/` and the Journal name
    `/docs/0.1`. The chat citation grammar `DOC_REF_PATTERN` (`backend/app/agents/blocks.py`,
    about line 284) accepts any `/docs/N.N/` line, so stored citations stay valid; redirect stubs
    keep them working.
  - `UPDATER_VERSION` is only reported (`updater/agentic_soc_updater/service.py:122, 381`); no
    updater or backend code restricts a target to the 0.1 line ([rel] B6).
- Decision: WP05 part 1 moves every current-version string to 0.2.0 as the second merge of the
  round (§3.8 lists exactly what moves and what does not). `check_version.py` stays green at every
  merge.

**D2. Repository identity: `ARYDESTROYER/Kavach-AgenticSOC`** is the update trust root and every
identity: the GHCR prefix, OCI source labels, the bootstrap default, the release-discovery
default, Console links and the public docs URL ([rel] B1, Option A).

- Code facts: the old name is the default in `updater/agentic_soc_updater/__main__.py:21`,
  `scripts/bootstrap-updater.sh:45`, `backend/app/config.py:2408`
  (`ReleaseUpdateConfig.repository_url`), `backend/Dockerfile:13`, `webui/Dockerfile:48`,
  `updater/Dockerfile:9`, `.env.example:46`, `mkdocs.yml` lines 3 to 5, 80 and 91,
  `webui/src/soc/pages/Docs.tsx:44, 46, 51` and `webui/src/soc/pages/settings/release-updates.tsx:25`.
  `INSTALL.md:266` tells operators to keep the old name. The old name is also a live default in
  `docs/ENVIRONMENT.md:211`, `docs/reference/configuration.md:211`, the "Observe upstream source
  revisions" block of `docs/operations/upgrades.md` (line 869), `docs/HANDOFF.md:9` and the
  updater smoke step of `.github/workflows/ci.yml` (line 918, `UPDATE_TRUSTED_REPOSITORY`). 44
  files name it outside the research folders. The frozen base `deploy/docker-compose.agnostic.yml`
  hard-codes the old default at lines 200 and 209, and its SHA-256 is pinned by
  `deploy/update-base-v1.sha256`, so that file cannot change under protocol 1.
  `release_discovery.py` rejects redirects by design ([rel] §2). The updater passes the trusted
  repository verbatim to `cosign --certificate-identity`
  (`updater/agentic_soc_updater/runtime.py:209-213`), an exact, case-sensitive match.
  `_canonical_public_github_repository` (`config.py:2330`) strips `.git` and slashes and keeps
  the case. The legacy ELK Compose file and its install steps use a local checkout directory
  named `agentic-kibana` (`deploy/docker-compose.tlsoc.yml:20-23, 32`, `DEPLOY.md:865`,
  `INSTALL.md:1105-1202`); that is a directory name, not a repository identity.
- Decision: WP05 part 2 adopts the new name. The frozen Compose file keeps its old default. The
  bootstrap script refuses an `.env` without `AGENTIC_SOC_UPDATE_REPOSITORY`, or whose value
  matches `ARYDESTROYER/Agentic-Kibana` ignoring case, with remediation text; it also refuses a
  value equal to `ARYDESTROYER/Kavach-AgenticSOC` ignoring case but not exactly, with the
  message that the signing identity is case-sensitive. It never edits `.env`. In
  `ReleaseUpdateConfig`, after the existing canonicalisation, a value whose owner and repository
  equal `ARYDESTROYER/Agentic-Kibana` ignoring case becomes
  `https://github.com/ARYDESTROYER/Kavach-AgenticSOC`; any other value is kept. The local
  checkout directory `agentic-kibana` stays as a compatibility literal in the legacy ELK files.
- Migration notes (written into `docs/operations/upgrades.md`, `INSTALL.md`, the 0.2.0 release
  page and What's new for administrators): set
  `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in `.env` before bootstrapping;
  the publisher identity, GHCR namespace and source label changed; v0.1.12 artifacts stay valid
  under the old identity; old Pages URLs answer 404 because GitHub does not redirect project Pages
  after a rename.

**D3. License: Apache-2.0.**

- Code facts: no `LICENSE` file; `README.md:647-650` says the repository publishes no license;
  `docs/releases/known-limitations.md:26-34` files "No project license" under release gates; the
  three Dockerfiles set OCI labels (`backend/Dockerfile:15-21`, `webui/Dockerfile:50-56`,
  `updater/Dockerfile:11-17`) but no `org.opencontainers.image.licenses`. The signed plan's label
  set is fixed by `updater/agentic_soc_updater/contract.py:196` and does not include the license
  label, so adding it changes no plan.
- More code facts: `backend/pyproject.toml:2` requires `setuptools>=68`; the SPDX string form
  `license = "Apache-2.0"` (PEP 639) needs setuptools 77 or later, and PEP 639 forbids a
  `license-files` path that leaves the project directory. The backend and updater images build
  from the `backend/` and `updater/` contexts (`release.yml:251, 290`), so the root `LICENSE` is
  not in those contexts; the root `.dockerignore` (webui context) and `updater/.dockerignore`
  allow only listed paths. `backend/tests/test_distribution_contract.py:89` asserts the license
  label is absent. The Console bundles OFL-1.1 fonts (`@fontsource-variable/inter`,
  `@fontsource/jetbrains-mono`); `agents/chat_role_lookalikes.py` vendors Unicode data; the
  ATT&CK corpus ships in `threat/`.
- Decision: WP05 part 2 adds:
  - `LICENSE`: the verbatim Apache License 2.0 text from
    `https://www.apache.org/licenses/LICENSE-2.0.txt` (11,358 bytes, ASCII, LF line ends,
    SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`), checked by a
    test; `backend/LICENSE` and `updater/LICENSE` are byte-identical copies checked by the same
    test;
  - `backend/pyproject.toml`: `license = "Apache-2.0"`, `[build-system].requires` raised to
    `setuptools>=77`, no `license-files` entry outside `backend/` and no License classifier; the
    CI wheel lane proves the build;
  - `webui/package.json` `"license": "Apache-2.0"`, with the lockfile root regenerated so
    `packages[""]` carries it;
  - `org.opencontainers.image.licenses="Apache-2.0"` in the three Dockerfiles, and the license
    text in each image at `/usr/share/doc/agentic-soc/LICENSE` (webui from the root context with
    `!LICENSE` added to the root `.dockerignore`; backend and updater from their own copies, with
    `!LICENSE` added to `updater/.dockerignore`);
  - a README "License" section that states it, and a short third-party notices paragraph naming
    the OFL fonts, the Unicode data and the MITRE ATT&CK corpus;
  - a resolved note in place of the known-limitations entry.

**D4. Default branch.** GitHub reports `Testing` as the default branch ([rel] B8); `channels.md`
line 16 and `INSTALL.md` line 204 say `main`. This is a maintainer setting. The SPEC records it
as maintainer action M1 (§4.11): set the default branch back to `main` after the promotion merge
to `main` (so `main` already carries D13's Dependabot configuration) and before tagging. The docs
keep saying `main`.

**D5. Communication.** The "Notifications" navigation group is renamed "Communication" and holds
Inbox and a new What's new page. The top-bar bell keeps the name "Notifications".

- Code facts: `webui/src/soc/registry.tsx:428` (row label `Notifications`, group
  `notifications`) and `:532` (`FEATURE_GROUPS` entry). A single-child group renders as a row; two
  children render as a disclosure automatically (`NavSidebar.tsx` `toDestinations()`, [wn] §2.3).
- Decision: only the labels change; the group id stays `notifications` so stored navigation state
  and tests keyed on it keep working. The console map crumb becomes "Communication > Inbox" and is
  regenerated in the same change.

**D6. Remember me.** The sign-in row shows only "Remember me", with no duration line and no
accessible description.

- Code facts: the hint is computed in `RememberMeControls.tsx:87-91` ("Stay signed in on this
  device for up to ${duration}"). The one-time disclosure after a deliberate click exists: the
  warning prompt (`promptOpen`, with `acceptedFor` so re-checking the same name does not nag,
  lines 76 to 79) states the duration and the inactivity limit. Round 14 D3 (Round 14 SPEC line
  222) kept the hint as the disclosure.
- Decision: the row is label-only. The warning dialog keeps its facts and becomes the disclosure
  (this reverses Round 14 D3 for the row only). When the administrator turned Remember me off, or
  the connection is insecure, the row stays visible and disabled with its one-line reason.
- *Amendment (2026-11-26, FXC, §8.6):* at the operator's ask, the warning dialog states no
  duration either. It is titled "Stay signed in on this device?" and keeps its warning about
  shared devices: anyone who uses this browser can open the Console until they sign out or the
  session ends, and it belongs only on a device they trust. It states no duration or limit in
  hours, minutes or days; the administrator's limits stay in Settings and the Help Center.

**D7. What's new show rule.** Shown once per newest release-notes **update id** (not the version
string) after sign-in. Accounts created after an update start with it marked seen. The
acknowledgement is an audited preference change like `dismissed_intros`. Re-openable from the
Communication page. Never blocks sign-in.

- Code facts: the version did not bump across Rounds 12 to 15 ([wn] F2). `routes_prefs.py:231`
  audits `_AUDITED_MISC_KEYS` (`dashboards_hidden`, `dismissed_intros`) before saving. The
  dismissed-intro id grammar is `^[a-z0-9][a-z0-9_.:-]{0,63}$` (`_ROUND14_LIST_PREFS`,
  `models.py:990`). Accounts are created in `create_user` (`routes.py:5999`),
  `_provision_sso_user` (`routes.py:5608`, its create branch) and `POST /api/setup/account`
  (`routes_setup.py:119`). The backend image copies only `backend/app` (`backend/Dockerfile:46`)
  and the Web build stage only `webui/` ([wn] F1).
- Decision:
  - The marker is `UserPrefs.misc.whats_new_seen` (the dismissed-intro grammar). Any close of the
    dialog writes it once through `PUT /api/prefs/user`, which audits it (`whats_new_seen` joins
    `_AUDITED_MISC_KEYS`).
  - New accounts: after a successful create in each of the three paths, the backend writes
    `whats_new_seen` = the newest update id bundled with this backend build, best effort (a
    failure never fails the create; no separate audit row, the `user.created` row already exists).
    The id comes from a generated `backend/app/whats_new_latest.json`, written by
    `scripts/build_release_notes.py` and checked by its `--check` mode.
  - Fresh installs: the wizard completion stamps the marker through the audited prefs route.
  - No `release_history` KV namespace and no `GET /api/whats-new` route ([wn] R5 is not built).
  - An absent marker on an existing account means the account predates this feature: the dialog
    shows the newest version's featured highlights once.
  - The personal switch `misc.whats_new_auto` ("Show What's new after updates", absent means on)
    stays, per [wn] R6.
  - With sign-in off every caller shares the `default` prefs bucket, so the marker is per
    installation ([wn] F4); this is documented.

**D8. Case tabs.** Six tabs this round, Chat last: Brief, Evidence, AI investigation, Response,
Activity, Chat.

- Code facts: `CASE_TABS = ['overview', 'runbook', 'investigation', 'collab', 'chat']`
  (`webui/src/soc/case-tabs.ts:15`); legacy ids `timeline` and `threat` rewrite through
  `LEGACY_CASE_TABS` (`case-tabs.ts:25`).
- Decision: ids `['overview', 'evidence', 'investigation', 'runbook', 'collab', 'chat']` with the
  labels above, on Alt+1 to Alt+6. Alt+2 (Runbook to Evidence), Alt+4 (Collaboration to
  Response) and Alt+5 (Chat to Activity) change meaning, and Chat moves to Alt+6; What's new
  announces it. Chat moves into the inspector in a later round, which brings the tabs back to
  five (§7).

**D9. Sign-in identity contract.** Approved: replace the recorded "Identity surfaces" and
"Identity accents" sections of `docs/development/ui-standard.md` (lines 1907 and 1976) and retire
`webui/scripts/gate-login-accents.mjs` (with `gate-login-accents.d.mts` and step 6 of
`webui/scripts/gates.mjs`) as **subject removal**, with replacement contrast pairs added to
`webui/scripts/gate-contrast.mjs` in the same change. This is not gate softening: the gate's
subject (the identity accents) is deleted.

**D10. A close during an AI run.**

- The run's result stays authoritative. The Console shows the AI working (header chip, queue
  mark, navigation count), warns in the close dialogs that the run's result will replace a close
  made now, and notifies (Inbox) when a manual run finishes or replaces a close.
- An automatic drain skips a candidate that a person closed before the run started (outcome
  `unchanged`).
- Requester display: the requester sees "You started it". Others see "Started by a person",
  without the name, unless they hold the grant that lets them see accounts.
- Code fact and correction: there is no `users:read` permission; `RESOURCES["users"]` is
  `["manage"]` (`backend/app/rbac/policy.py:55`). The SPEC uses **`users:manage`**, the existing
  grant that lists accounts (built in for super_admin and soc_manager). No new permission is
  minted. The name never rides an SSE frame; only the caller-scoped route adds it (§4.5 WP08).

**D11. Standup.** `GET /api/standup` and the standup reads in `routes_standup.py`
(`/standup/report` at line 104, `/standup/action-items` at 168, `/standup/acknowledgements` at
251) require `metrics:view`. Code facts: `standup` (`routes.py:8604`) declares no permission
today ([bugs] B01); every built-in role holds `metrics:view` (`rbac/policy.py`, the role grants),
so defaults do not change. The navigation `standup` child (`registry.tsx:280`) gains
`perm: METRICS_VIEW`.

**D12. Bugs.** All 81 confirmed bugs are handled this round. Six are duplicates of another bug
and are merged into it, so 75 fixes land:

| Merged bug | Into | Shared root cause |
|---|---|---|
| B58 | B26 | The SLA response clock never stops for a case the agent closed (`engine/metrics.py` `sla_metrics`, about line 947) |
| B47, B65 | B35 | The Demo precedent corpus is seeded before the Demo cases exist (`state.py:3615`) |
| B62 | B13 | A stored risk breakdown cannot be reproduced from recorded inputs (the Demo seed is the second site) |
| B69 | B48 | Demo case cost has no ledger rows behind it (`demo_generator.py:1096`) |
| B70 | B01 | Case read routes skip `cases:read` |

Each bug goes to the package that owns its files (Appendix A). Security highs land first: B15 and
B16 ship in WP15A, the first merge of the round. No bug is deferred: none needs the maintainer to
fix. One needs the maintainer to verify: B81 (iOS focus zoom) cannot be reproduced without WebKit;
the fix ships and a device check is maintainer action M6.

Where the skeptic's minimal fix conflicts with a non-negotiable, this SPEC replaces that step:

- B13: the minimal fix fills inputs inside `compute_risk` (`engine/risk.py`). `engine/risk.py`
  stays byte-identical; the inputs come from the new pure `engine/risk_explain.py::explain_risk`,
  recorded beside `compute_risk` (S3).
- B09: the three link fields (`related_case_ids`, `cross_source_cluster_id`, `source_breakdown`)
  are a recorded open contract in `ROADMAP.md` section I. This round takes it up, with
  `automation_actions`: all four are carried, and `link_cross_source` (`engine/ingest.py:518`)
  re-reads each case under its signature lock before saving the link fields. `campaign_id` has no
  writer on the case (campaigns store `Campaign` objects), so it is not carried.
  *Amendment (2026-11-26, XFB, §8.5):* `link_cross_source` re-reads each linked case under
  `pipeline.case_lock(case.case_id)`, taken alone (the signature lock only for a pipeline
  without `case_lock`), and saves only the three link fields; threshold automation and the
  notifier hold the same lock from their re-read to their save, never during a send.
- B20: the seeded Demo Admin stays unflagged on purpose (`config.py:232-236`, pinned by
  `tests/test_oobe.py:104-110`); the docs are corrected instead, and the server enforces the flag
  for every other account.
- B24: no refresh token is issued; the docs become honest and the route is marked deprecated. No
  new credential readable from browser JavaScript is added.
- B48: option (b): the Demo seed writes one ledger row per seeded case with a cost, so the case
  figure, the per-case usage view and the Cost page agree. The flat synthetic embedding rate stays
  (intended).

Where the code review of this SPEC tightened a minimal fix (Appendix C), this SPEC also replaces
that step: B11 (the drain page size), B15 (every SSO change needs a Super admin), B16 (no
re-binding of an existing subject), B19 (the bound covers `/auth/mfa/disable`), B23 (the
recovery hash is matched off the event loop), B45 (the one-time theme copy is idempotent) and
B62 (the seeded score equals its breakdown and the seeded decision stays coherent).

**D13. Dependabot forward-port.** The four main-only action bumps on `origin/main` (commits
`18eb316`, `4c1edc8`, `928949b`, `c3f1fa3`: `actions/upload-pages-artifact` 4.0.0 to 5.0.0,
`actions/configure-pages` 5.0.0 to 6.0.0, `actions/upload-artifact` 4.6.2 to 7.0.1,
`actions/setup-go` 6.5.0 to 7.0.0, six lines in `ci.yml` and `docs.yml`) are applied on this
branch with the same SHA pins, and every block of `.github/dependabot.yml` (four today, none with
a target branch) gains `target-branch: Testing`. The `/backend` and `/webui` docker blocks also
gain `ignore: [{dependency-name: python, update-types: [version-update:semver-major,
version-update:semver-minor]}]`, because the shipping images pin Python 3.11
(`test_distribution_contract.py:76-79`).

- Proof: CI on the round's pull request proves `upload-artifact` 7.0.1 and `setup-go` 7.0.0.
  `configure-pages` 6.0.0 and `upload-pages-artifact` 5.0.0 (beside `deploy-pages` 4) run only in
  the tag-gated `publish` and `deploy` jobs of `docs.yml` (lines 79 to 81 and 320 to 322), so the
  required dress rehearsal M7 (§4.11) proves them before the real tag.
- Dependabot reads its configuration from the default branch, so `target-branch: Testing` takes
  effect on `main` only after the promotion merge, which is why M1 follows it. Dependabot
  security updates ignore `target-branch` and always target the default branch; `channels.md`
  says they are forward-ported to `Testing`.
- The open Dependabot pull requests against `Testing` (for example #134 and #141, which move the
  Python base image to 3.15) stay unmerged from WP19's frozen preparation until `v0.2.0` is
  tagged, so the candidate does not move.

**D14. Cut line.** Applied only if the round must shrink, in this order ([syn] §3):

1. WP06 vector search.
2. The WP12 samples route (keep the tile arithmetic lines).
3. The WP14 events view and usage popover (keep the WP14 fields sheet, findings and reasons).
4. The WP09 navigation count.
5. The WP07 "Earlier release records" group and the version rail (the page keeps the newest
   release). This replaces [syn]'s "WP07 install history", which D7 removed.
6. The WP08 per-case lock.

Never cut: the route gating and the security fixes (WP15A); every other bug fix (D12); the
release identity, version 0.2.0 and the license; the AI chip, queue mark and close warnings; the
Case Manager header and lanes; the risk explanation; Remember me; What's new.

### 2.2 Synthesis decisions (adopted, with the code facts behind them)

| # | Topic | Decision | Code facts |
|---|---|---|---|
| S1 | The live AI signal in the case header | A chip on the existing meta row with a popover; a 6 s success tint and one polite announcement on finish; no new row | A2 asks for less height; the meta row exists (`casedetail/CaseHeaderMeta.tsx`) |
| S2 | AI state copy | Chip and row: "AI working · m:ss", "AI queued". Popover title "AI investigation running" or "AI investigation waiting". Announcement "AI investigation finished: <status words>". Never "Investigating" alone | `CaseStatus.INVESTIGATING` is the human acknowledged status ([ai] F8) |
| S3 | Recording the risk inputs | New pure `engine/risk_explain.py::explain_risk`, recorded as `RiskBreakdown.inputs` (inputs plus the weights in force), with a property test against `compute_risk` | `engine/risk.py` last changed in `ba17965` and stays byte-identical; `compute_risk` is called at `agents/pipeline.py:942, 1415, 1564`; `RiskBreakdown` (`models.py:282`) holds only the five factors and the total |
| S4 | Release-notes source | One curated JSON per release under `docs/releases/notes/`, a stdlib generator, checked-in generated outputs; no backend notes route | The Web build stage cannot see `docs/` ([wn] F1, `webui/Dockerfile:28-29`) |
| S5 | What's new marker | The newest update id (D7) | [wn] F2 |
| S6 | Case tabs | Lanes, verdict first inside the Brief, key findings capped at five; six tabs (D8) | [cmux] R4, [comp] R4 |
| S7 | Realtime connection budget | One EventSource per page, reference-counted topics, in `useEventStream` | `webui/src/lib/useEventStream.ts` (`STREAM_CHANNELS` at line 89) |
| S8 | Shell-level AI signal | A count on the Case Manager navigation item from a low-volume `investigations` topic | `_REALTIME_TOPICS` (`routes.py:445`) and `_REALTIME_TOPIC_GRANTS` (`routes.py:451`) gate topics by permission |
| S9 | Per-case SLA | The server reading is served in `GET /api/cases/{id}/triage` | `GET /api/cases/{case_id}` is `response_model=Case` (`routes.py:7150`) and `_with_advisory_bands` returns a `Case` copy (`routes.py:6350`), so a non-field key would be filtered |
| S10 | Per-call price basis on `UsageDoc` | This round, still one row per call written only by the gateway | #6; `UsageDoc` at `models.py:2363` |
| S11 | Explain triggers inside queue rows | A mouse-only HoverCard with no focusable content; the accessible name carries the number; the keyboard path is the header chip | No nested interactive content inside a row button |

### 2.3 Corrections found while verifying the inputs

- Paths in [syn] corrected: the login parts live under `webui/src/soc/components/auth/`
  (`loginParts.tsx`, `ShineButton.tsx`, `ThemeModePill.tsx`, `LoginAuthBackdrop.tsx`,
  `RememberMeControls.tsx`); the gates under `webui/scripts/` (`gate-login-accents.mjs`,
  `gates.mjs`, `gate-contrast.mjs`); `CaseActivityFeed.tsx` under `webui/src/soc/components/`.
- `state.cluster_for_case` is at `state.py:1677` (B06 cites 1644).
- B01's skeptic asks to review `/api/llm/models` and `/api/personas`. Both are auth-only today by a
  recorded choice (`registry.tsx` comments near lines 368 and 400). This round gates
  `GET /api/llm/models` (`routes_models.py:130`) with `models:read`, which every built-in role holds
  through `_settings_like` (`rbac/policy.py`), and gives the Models navigation child the same
  `perm`. `GET /api/personas` (`routes.py:2543`) serves a static product catalog with no case data;
  it stays auth-only and goes on the reviewed GET allowlist with that reason.
- `risk_breakdown` is mapped as a dynamic object in Elasticsearch (`es/indices.py:81`) and the
  cases index has date detection on (only `AUDIT_MAPPING` sets `date_detection: false`, line 101).
  A source-controlled string inside `RiskBreakdown.inputs` (a rule value that looks like a date)
  could map a field as `date` and fail every later case save, so `inputs` is mapped explicitly
  as stored and never indexed (§3.4), as `trigger_reason` already is (line 89).
- `awaiting_reason` is not in `CASES_MAPPING` (`es/indices.py:48`); it maps dynamically as text
  with a `keyword` subfield. B11's query relies on that subfield (§4.4 WP15B).
- `check_version.py` requires a dated heading for the current version at all times, so the version
  move writes `## [0.2.0] - <date of the move>` with an honest Testing-candidate note, as the
  repository did for 0.1.13 since 2026-08-05; WP19 re-dates it to the tag date (§3.8).
- [syn] WP15 assumed one bug package. The bugs touch most of the tree, so this SPEC splits them
  into seven packages by file ownership (WP15A to WP15G) and gives the rest to the feature package
  that owns the file.

---

## 3. Shared contracts

### 3.1 Entry bundle

- Baseline `PRE_REVAMP_ENTRY_BYTES = 329_080` (`webui/src/soc/__tests__/bundle-first-paint.test.ts:185`);
  budget baseline plus 1,024 B; ceiling 400,000 B never moves. The stamped build adds about 13 B
  (Round 15: 329,093 B stamped, 329,080 B with `build:app`).
- Every Console package reports its measured entry delta with `npm run build:app`.
- New UI lives in lazy chunks. Only these may reach the entry: the investigation store (WP09), the
  navigation glyph and count (WP09), the NavSidebar investigations subscription and the reconcile
  client it calls (WP09), the `useEventStream` multiplexer (WP09; `useEventStream` is already an
  entry module because the shell imports `NotificationBell` and `JobMonitor` statically,
  `AppShell.tsx:110, 124`), the What's new gate (marker compare plus one dynamic import thunk, at
  most 450 B, WP07), the channel string (WP01), the Communication labels, the new `whats_new`
  route thunk and one lucide icon for the What's new row (WP07), and the new `perm` fields
  (WP15A).
- WP09 reports the multiplexer's measured delta separately from the rest of its entry growth.
  WP07's total entry growth (the gate, the registry row, the route thunk, the labels, the prefs
  `loaded` flag, the `localStorage` fallback, the wizard stamp and the `ReleaseBadge` link) is
  reported and is at most 700 B.
- WP04 frees about 7 KB (the prototype measured 329,080 B to 321,910 B, [login] §9).
- WP16 measures the integrated entry and ratchets `PRE_REVAMP_ENTRY_BYTES` down once to the merged
  measurement, recorded in §8 and in the `test_docs_round12_records.py` pin.
- `motion`, the Explain kit, the What's new page and dialog, and the notes JSON never reach the
  entry; WP16 asserts each.

### 3.2 Demo Mode

| Store, route or writer | Demo behaviour |
|---|---|
| Investigation registry and `GET /api/investigations/active` | The DemoStack holds its own registry; the route answers from it while Demo is active |
| `case.investigation` frames | Published on the same topics; Demo case ids are distinct |
| `GET /api/cases/{id}/events` | Reads Demo cases through the Demo log source connector |
| `GET /api/cases/{id}/usage` | Reads the Demo usage store |
| Seeded Demo ledger rows (B48) | One UsageDoc per seeded case with a cost, in the Demo usage store, `price_basis: "demo_simulated"` |
| Seeded risk breakdowns (B62) | Built by `compute_risk` and `explain_risk` from each case's own synthetic cluster |
| Demo precedent corpus (B35) | Seeded after every Demo case and review exists |
| Rule Test and preview (B34) | Reads the Demo sources through the shared `GET /api/logs` Demo reader |
| Setup wizard Demo rows (B43) | Read-only in the Console; the backend answers `409 source_demo_readonly` for a write to a Demo overlay id |
| Data export (B49) | The button is disabled in Demo with a reason; the backend refusal is unchanged |
| `case.close_replaced`, `case.events_viewed` audit rows | The Demo audit sink |
| What's new marker and personal switch | Real user prefs (not Demo-swapped), as `dismissed_intros` |
| Metrics explain samples | The Demo case store |

A test per new writer asserts the sink with Demo Mode on and off.

### 3.3 Permissions

No permission is added to the vocabulary. New and changed uses:

| Grant | Who (built-in defaults) | Used by |
|---|---|---|
| `cases:read` | every role | `GET /api/cases/{id}/export`, `/trace`, `/rationale`, `/activity`, `/thread`, `/tasks`, `GET /api/scans`, `/api/scans/notifications` (B01); `GET /api/investigations/active` and the `investigations` SSE topic (WP08); `GET /api/cases/{id}/events` together with `sources:read` (WP13) |
| `sources:read` | every role | `GET /api/sources/{source_id}/feeds` (its sibling `GET /api/sources` already requires it, `routes.py:950-953`) |
| `settings:read` | every role | `GET /api/settings` (B01); the read-time `asset_cidr` in `GET /api/cases/{id}/triage` (WP10) |
| `metrics:view` | every role | the standup reads (D11); `GET /api/metrics/explain` (WP12) |
| `models:read` | every role | `GET /api/llm/models` (§2.3), `GET /api/models` (it returns custom-model `base_urls`, `routes.py:2479-2486`) and `GET /api/llm/providers` (`routes_models.py:175`) |
| `roles:read` | every role | `GET /api/roles` (its sibling `GET /api/roles/simulate` already requires it) |
| `cost:view` | every role | `GET /api/cases/{id}/usage`; cost values in the "View all fields" sheet |
| `users:manage` | super_admin, soc_manager | the requester's name on an AI run (D10) |
| `cases:reinvestigate` | super_admin, soc_manager, analyst_tier2 | `POST /api/cases/{id}/reinvestigate` (unchanged) |
| stored super_admin plus strict fresh sign-in | super admins | every `PUT /api/settings` that changes the `sso` block (a provider added, removed or edited in any field, or `sso.enabled` changed) and every `POST /api/auth/sso/providers/{id}/secret` (B15) |

The GET rule skips `PUBLIC_API_PATHS` and `PUBLIC_GET_PATHS` (`api/deps.py:26, 70`: health,
`auth/me`, setup status, `auth/sso/*`, branding). The reviewed GET allowlist (auth only, each
entry with a one-line reason in `test_route_auth_coverage.py`) holds:

- self-service reads of the caller's own bucket: `/api/account/me`, `/api/account/activity`,
  `/api/account/permissions` (the Console's permission bootstrap), `/api/prefs/effective`,
  `/api/prefs/user`, `/api/prefs/org` (the cascade every page needs), `/api/sessions` (the
  caller's own sessions), `/api/views`, `/api/terminology` (labels every page needs),
  `/api/notifications/prefs`, `/api/notifications/inbox` and
  `/api/notifications/inbox/unread-count`;
- static catalogs with no tenant data: `/api/connectors`, `/api/connectors/{source_type}` and
  `/api/personas`;
- `/api/events`, the SSE endpoint, whose topics are gated separately (`_REALTIME_TOPIC_GRANTS`).

Two GETs enforce their grants inside the handler and sit on a separate reviewed "gated in body"
list: `/api/metrics/breakdown` (an in-body `require_permission(...)(request)` chosen by `kind`,
`routes_metrics.py:1492`) and `/api/rules/summary` (per-section grants through `resolve_access`,
`routes_rule_summary.py:1188`). The test asserts each listed endpoint's code still references
`require_permission` or `resolve_access`, so neither can lose its gate silently.

### 3.4 Storage (#12) and the Elasticsearch mapping budget

KV only. No new KV namespace, index, table or SQL migration. New stored fields, all additive and
defaulted, each a fixed key set:

- `Case.risk_breakdown.inputs` (`RiskInputs`, about 20 leaf fields; `weights` is the fixed
  five-key object). `CASES_MAPPING.risk_breakdown` gains
  `properties: {inputs: {type: object, enabled: false}}` (stored, never indexed, like
  `trigger_reason`). Bootstrap adds it to the stored cases template and to each live cases index
  that lacks it, an additive change like `extend_config_mapping` (WP15B, before WP10's first
  write). When it cannot (the client cannot read or extend mappings, or the call fails), the
  Elasticsearch case store leaves `inputs` out of the stored document, logged once, so a case
  always lands and reads "not recorded". `rule_values` holds at most 50 entries;
  `rule_type_count` is exactly `len(cluster.rule_values)`, as `compute_risk` counts it; `scored_at`
  is the only date.
- The DECISION audit row's `tool_input.gate` (11 keys).
- `UsageDoc`: `input_rate_per_million`, `output_rate_per_million`, `cache_read_rate_per_million`,
  `cache_write_rate_per_million`, `cache_write_ttl`, `price_basis`.
- `UserPrefs.misc.whats_new_seen` and `misc.whats_new_auto`.
- `User.mfa_failed_count` and `User.mfa_locked_until` (the one `users` KV document).
- `Citation.case_number` (inside chat transcripts, opaque).
- `CASES_MAPPING` gains an explicit `awaiting_reason` of type `text` with a `keyword` subfield
  (`ignore_above: 256`), identical to the dynamic default, so new indices match existing ones.
- The investigation registry is memory only (`process_local: true`).

### 3.5 Non-negotiables cross-check

- #1: the events route reads through `fetch_by_keys` (index-qualified members) or `fetch_by_ids`
  (legacy bare ids and sources without the keyed read), on the read-only client only (CDX2, §8.2).
- #2: every new writer audits: `case.close_replaced`, `case.events_viewed` (coalesced),
  `auth.mfa_locked`, the What's new acknowledgement; the security fixes add denied rows where a
  request is refused.
- #3: `decide()` (`engine/case_manager.py`) and `engine/risk.py` stay byte-identical (guard in
  §3.6). Recorded inputs and the recorded gate are written beside `compute_risk` and after
  `apply()`, and nothing reads them to decide. The registry never feeds a decision. Spine fixes
  (WP15B) change which runs happen and what is carried, never the decision function.
- #4: WP15B fixes four #4 defects (B04, B05, B10, B11) without touching `engine/signatures.py`.
- #5: chat stays one engine; WP15G changes only display fields.
- #6: no new model call anywhere; the usage route reads the ledger; the gateway still writes one
  row per call; the seeded Demo rows are seeds of the Demo store, not calls.
- #7: frames and explanations carry ids, enums and our own numbers only.
- #8: enrichment stays Redis-cached; WP13 only exposes per-provider results.
- #9: every case, source, model or person derived string renders as a text node, `InlineCode`,
  `CodeBlock` or `JsonTree`; provider `raw` and prompt excerpts stay fenced; the sign-in page
  never renders a query-string value (B25).
- #10: defaults unchanged; What's new on by default; the personal switch is opt-out.
- #11: spine fixes first, each with a regression test that fails before the fix.
- #12: KV only (§3.4).

### 3.6 Static guards

- `backend/tests/test_round16_spine_guards.py` (WP01): the SHA-256 of `engine/risk.py` and of
  `inspect.getsource(decide)` equal their values at `3cd362c`.
- Import bans: `engine/risk_explain.py`, `engine/investigation_registry.py`,
  `engine/sla_reading.py` and `engine/stats.py` import nothing from `engine/case_manager.py`, and
  `engine/case_manager.py` and `engine/risk.py` import none of them (pattern
  `test_overhaul_b2_autopilot.py:307-316`). The registry is never imported by `agents/**` other
  than `agents/pipeline.py`, nor by `tools/**`.
- GET route coverage (WP15A): every `/api` GET that is not in `PUBLIC_API_PATHS` or
  `PUBLIC_GET_PATHS` declares a permission dependency or an in-body `_enforce`, or sits on the
  reviewed allowlist or the reviewed "gated in body" list of §3.3.
- Popover names (WP15F): every `PopoverContent` in `webui/src` has `aria-label` or
  `aria-labelledby` (a source scan test).
- What's new (WP07): the notes JSON and the dialog title are not in the entry chunk; the generator
  rejects HTML, raw URLs and hidden characters.
- Sign-in (WP04): an arbitrary `sso_error` value never reaches the DOM; `theme.css` login keyframes
  touch only `opacity` and `transform`, sit inside `prefers-reduced-motion: no-preference`, have no
  `infinite` and last at most 300 ms (600 ms for the brand wash).
- Copy: the existing banned-character gate covers new Console copy.

### 3.7 Rollback

- Every new stored field is additive. At `3cd362c`, `RiskBreakdown`, `User` and `UsageDoc` use
  Pydantic's default `extra` handling (they ignore unknown fields), and the pinned previous release
  (`45a4c31`, `scripts/rollback_previous_release.json`) is expected to behave the same: it loads
  new documents and drops the new fields when it rewrites one. The lane plants below prove it. Losses on rollback, documented in `known-limitations.md` and the rollback docs:
  recorded risk inputs on cases the old build rewrites (they then read "not recorded"); MFA
  lockout counters (reset); the route gating and the server-side forced password change (they
  revert). Ledger rows are append-only and keep their rate fields. `UserPrefs.misc` is a free
  dictionary in the old build, so What's new markers survive.
- Rollback lane plants (WP16, `scripts/rollback_lane.py` and `scripts/test_rollback_lane.py`), in
  `phase_n`: a case with recorded inputs, a usage row with rates, a user with a lockout counter and
  a What's new marker; in `phase_return`, assert the previous release loaded them and that the
  current build reads a rewritten case as "not recorded".
- WP19 rehearses image-only rollback to v0.1.1 (`scripts/rollback_lane.py --previous-release
  ba179651a7b63d6352ad346fd633e1460f3a4d39`) on PostgreSQL and records the narrower pass condition
  of [rel] B5.

### 3.8 Versioning to 0.2.0

What moves (WP05 part 1):

- Current-version strings: `VERSION`; `backend/app/__init__.py` `__version__`;
  `backend/pyproject.toml`; `webui/package.json` and both lockfile roots;
  `updater/agentic_soc_updater/__init__.py` `UPDATER_VERSION`; `webui/openapi.json` (regenerated);
  `deploy/docker-compose.tlsoc.yml` (lines 26, 30, 32); `mkdocs.yml` `product_version: "0.2.0"` and
  `docs_version: "0.2"`; the design-system catalog strings that name the shipping version
  (`webui/src/design-system/catalog.ts:6, 431`); every operator doc sentence that names the current
  version; tests that assert the current version or line.
- The Help Center moves to `/docs/0.2/`. `scripts/build_docs_bundle.py` also writes a redirect stub
  at `/docs/<old>/<page>/index.html` for every page of the current tree and every line in a
  constant `LEGACY_DOC_LINES = ("0.1",)`, which each later minor release extends. A stub is the
  existing `_redirect_page` (meta refresh plus canonical to `/docs/0.2/<page>/`) with, before the
  meta refresh, `<script>location.replace(TARGET + location.hash)</script>` (the target
  JSON-encoded), so a fragment such as `#sources` survives; the meta refresh stays the no-script
  fallback. The installed nginx sets no Content-Security-Policy that blocks an inline script.
  `validate_bundle` checks the stubs and one anchored stub. Assets are not redirected. Stored chat
  citations (`/docs/0.1/analyst/chat/#sources`), report links and bookmarks keep working.
  `scripts/test_docs_theme.py` derives the line it reads from `VERSION` instead of `"0.1"`.
- `scripts/build_upgrade_plan.py` `--max-version-exclusive` defaults to `0.3.0`; the updater test
  asserts it. The 0.2.0 plan's `from` range `0.1.1..<0.3.0` still admits the v0.1.1 baseline.
- `CHANGELOG.md`: `## [0.1.13] - 2026-08-05` becomes
  `## Development snapshot - 2026-08-05 - 0.1.13 Testing candidate (never tagged; folded into 0.2.0)`
  (hyphens, not the em dashes of older snapshot headings). A new
  `## [0.2.0] - <date of the move>` heading follows `[Unreleased]` with one paragraph: "Testing
  candidate for the 0.2 line, not yet tagged. The frozen release preparation moves the
  `[Unreleased]` notes here and sets the tag date." WP19 does that.
- Release pages: new `docs/releases/0.2.md` (the line page) and `docs/releases/0.2.0.md` (a
  skeleton with the seven `check_version.py` markers, marked Testing candidate); `0.1.13.md`
  becomes "unpublished candidate, folded into 0.2.0", like `0.1.2.md` and `0.1.3.md`; `0.1.md`
  points to the 0.2 line for current work; `channels.md` gains a "Version 0.2" section (the 0.1
  nomenclature stays as history); `documentation-versions.md` gains the 0.2 row; `docs/index.md`
  names the 0.2 line; nav entries in `mkdocs.yml`.
- Generated: the app knowledge corpus (its manifest records `product_version` and
  `docs_version`), the console map if labels changed, `api-types.gen.ts`.

What does not move:

- Stored data: `app_version` and `build_sha` on cases, audit and usage rows stay as written
  (provenance is never backfilled).
- Historical release pages `0.1.2.md` to `0.1.12.md` and their identities.
- Test fixtures that model stored historical values (for example `app_version: "0.1.13"` in chat
  report fixtures) and the many `/docs/0.1/...` citation fixtures, which stay valid.
- The frozen Compose base, the updater protocol (1), the plan schema (1) and the state schema (1).
- Comments that describe history (for example `stores/sql/engine.py:74`, "through 0.1.13") are
  reworded only when they name the current version.

`AGENTS.md` sentences such as "This is an additive `0.1.13` contract" are updated by WP18 to say
the contract arrived with the 0.1.13 candidate and ships in 0.2.0.

### 3.9 Generated files

`webui/src/lib/api-types.gen.ts`, `webui/openapi.json`, `backend/app/knowledge/console_map.json`,
the app knowledge corpus and manifest, `webui/src/soc/whats-new/release-notes.gen.json`,
`backend/app/whats_new_latest.json` and `docs/releases/whats-new.md` are resolved by re-running
their generator, never by hand merging. Each package regenerates what it touches; WP16 regenerates
everything on the integrated tree.

---

## 4. Work packages

### 4.1 Rules

- **Isolation.** Each package builds in its own git worktree from the round branch, on a local
  branch `r16-<wp>` (never pushed), and reports its branch and commit. It edits only the files it
  owns (§4.10) and the named hunks it is allowed in shared files. A finding in another package's
  file is reported to that package, not fixed in place.
- **Stub-first mount points.** WP01 creates every cross-package component with its final props
  and a no-op body. WP02 and WP03 mount the stubs while they restructure the pages. The feature
  packages replace the stub bodies, so almost no mounting is left for integration.
- **Regression first.** Each bug fix ships with one regression test that fails before the fix.
- **Reports.** CHANGELOG, Journal and Help Center text are returned in each package's final report;
  WP18 writes them. Every report ends with a Journal entry in the `AGENTS.md` format (no em
  dashes).
- **Router counts.** WP08 and WP13 add feature routers (`routes_investigations.py`,
  `routes_case_events.py`, `routes_case_usage.py`), so the router count in `AGENTS.md` and
  `HANDOFF.md` moves from 43 to 46. `test_docs_round13_records.py` pins it; packages list that test
  as expected-red and WP18 updates the count at merge.
- **The newest-round record.** `test_docs_round13_records.py::test_the_start_here_records_name_the_newest_round`
  is red from the round's start (the `2026-11-round16` research folder exists; HANDOFF and
  AGENTS still name Round 15 as the newest). The orchestrator's opening commit, before WP15A
  branches, fixes it: HANDOFF's round list gains `**Round 16 (newest, in progress):**` with one
  line pointing at this SPEC and the Round 15 line drops `newest, `; `AGENTS.md` §10 gains
  `**Round 16 is the newest work** (in progress; see the Round 16 SPEC)` and the Round 15
  sentence stops saying "is the newest". It then runs `backend/tests/test_docs_*.py` green.
  WP18 later writes the full Round 16 text. The expected-red list of every package is then only
  the two router-count tests.
- **Gates per package before hand-off:**
  - `cd backend && python -m pytest -q` (from a worktree:
    the main checkout's `backend/.venv/bin/python -m pytest -q -p no:cacheprovider`);
  - `cd webui && npm run typecheck && npm run lint && npm run gates && npm run test:strict && npm run check:types && npm run build`
    (worktree: link `webui/node_modules` to the main checkout's `webui/node_modules`);
  - `python3 scripts/check_version.py`, `python3 scripts/check_ci_contract.py`,
    `python3 scripts/check_docs.py`,
    `backend/.venv/bin/python scripts/build_app_knowledge.py --check`;
  - the §3.6 guards;
  - a scan of changed files for U+2014, U+2013 used as a dash, U+00A0 and Cf characters;
  - a package that changes `registry.tsx`, `settings-sections-meta.ts` or Settings anchors runs
    `npm run gen:console-map` and `scripts/build_app_knowledge.py` in its branch.

### 4.2 Package list

| Package | Title | Wave | Effort | Depends on | Bugs fixed |
|---|---|---|---|---|---|
| WP15A | Security and access fixes | 0, opening | L | nothing | 13 (B01 with B70, B15 to B24, B51, B55) |
| WP05 | Release: version 0.2.0, identity, license, guards | 0, opening (part 1) and 0 (part 2) | L | WP15A; part 2 also WP07 | 2 (B52, B54) |
| WP01 | Contracts and foundations | 0, opening | M | WP05 part 1 | 0 (contracts for B13, B42) |
| WP02 | Case Manager queue and frame | 0 | M | WP01 stubs | 0 |
| WP03 | Case detail: compact header, lanes, inspector | 0 (critical path) | L | WP01 stubs; merges after WP10 (its triage fields) | 2 (B27, B28) |
| WP04 | Sign-in page | 0 | M | nothing | 2 (B25, B50) |
| WP06 | Performance extras | 0 | M | nothing | 0 |
| WP07 | What's new and Communication | 0 | M to L | WP01, WP15A | 0 |
| WP15B | Pipeline, ingest and job spine fixes | 0 | L | WP01 merged | 11 (B04 to B12, B14, B33) |
| WP15C | Metrics, SLA and time-window fixes | 0 | M | WP01 merged | 7 (B02, B03, B26 with B58, B39, B59, B60, B68) |
| WP08 | AI run tracking: backend | 1 | M to L | WP01, WP15B | 0 |
| WP09 | AI run Console and one stream per page | 1 | M to L | WP01; live with WP08; merges after WP03 (the dialog mount) | 0 |
| WP10 | Case numbers explained: backend | 1 | M to L | WP01, WP08 | 2 (B13 with B62's contract, B63) |
| WP11 | Explain kit and case explainers: Console | 1 | M | WP01; live with WP10 | 1 (B32) |
| WP12 | Metrics explained | 1 | M to L | WP01, WP15C, WP11 primitive | 4 (B29, B64, B66, B67) |
| WP13 | Case records reachable: backend | 1 | M | WP01 | 0 |
| WP14 | Case records reachable: Console | 1 | M | WP01; live with WP13, WP10 | 2 (B30, B31) |
| WP15D | Demo Mode correctness | 1 | M | WP01, WP15B; merges after WP08 | 5 (B34, B35 with B47 and B65, B41, B48 with B69, B61) plus the B62 Demo hunk |
| WP15E | Console fixes: setup, settings, administration | 0 (part 1) and 1 | M to L | WP01; part 2 also WP03, WP15B | 10 (B36, B37, B43, B44, B45, B46, B49, B53, B56, B57) |
| WP15F | Accessibility fixes | 1 | M | the feature packages that own the files (merge late) | 11 (B71 to B81) |
| WP15G | Chat and local-model fixes | 1 | S to M | WP01 | 3 (B38, B40, B42) plus [oss] B1 and B3 |
| WP16 | Integration, entry budget, cross-cutting review | 2 | M | WP01 to WP15G merged | 0 |
| WP17 | Screenshots and What's new content | 3 | M | WP16 | 0 |
| WP18 | Records and docs | 3 | M | WP16 | 0 |
| WP19 | Frozen release preparation and acceptance | 3 (release track) | M | WP17, WP18 | 0 |

Total: 75 fixes plus 6 merged duplicates, 81 bug ids (Appendix A).

### 4.3 Wave 0, opening (sequential on the round branch, in this order)

#### WP15A. Security and access fixes (L; backend and a little Console; merges first)

- **Goal.** Close every confirmed access-control and account-security defect before any feature
  lands.
- **Implements.** [dv] R1 (moved here from [syn] WP13), D11, the B01 skeptic note on
  `/api/llm/models`.
- **Owned files.**
  - `backend/app/auth/passwords.py`, `backend/app/auth/service.py` (async wrappers);
  - `backend/app/auth/mfa.py` (async recovery helpers `averify_recovery_code` and
    `ahash_recovery_codes`, B18 and B23);
  - `backend/app/auth/oidc.py` (`identity_from` reads `hd` only for Google, B16);
  - `backend/app/stores/users.py` (`consume_mfa`, the failure counters);
  - `backend/app/api/deps.py` (`require_auth` forced-change gate; `session_metadata` IP);
  - `backend/app/api/routes_cases_collab.py` (the three GET dependencies at lines 412, 462, 709);
  - `backend/app/api/routes_models.py` (`llm_models`, line 130, and `llm_providers`, line 175);
  - `backend/app/api/routes_standup.py` (the GETs);
  - `backend/app/api/routes_setup.py` (async hashing at about line 192);
  - `backend/tests/test_route_auth_coverage.py` and the new `backend/tests/test_round16_security.py`;
  - the new `backend/tests/_auth_helpers.py` (`ready_user`: signs in as an account created
    through `POST /api/users` and changes its temporary password), and the existing tests that
    sign in as such an account (43 files POST `/api/users` and sign in; each calls `ready_user`
    first, no assertion is weakened and no application-side bypass is added);
  - `webui/src/soc/pages/Sessions.tsx` (B55);
  - `webui/src/soc/pages/settings/case-policy.tsx` and `settings/general.tsx` (B51 inline errors);
  - docs: `SECURITY.md` (line 20 and the "Refresh-token rotation & reuse (theft) detection"
    section at line 506), `docs/administration/authentication.md` (line 35), `DEMO.md` (line
    129), the auth passages of `docs/USAGE.md` (about lines 2001 to 2004, 2373 to 2374 and 2476
    to 2490) and `DEPLOY.md` (the `refresh_ttl` rows near line 1120 and line 1158).
- **Allowed hunks in shared files.**
  - `backend/app/api/routes.py`: the auth, MFA, session, account, users and SSO handlers (from
    `_register_session`, line 3919, to `set_sso_provider_secret`, line 5784, plus `create_user`
    at 5999 and the administrator reset in `update_user`, `PUT /api/users/{username}`, at 6098);
    `get_settings` (1770); `put_settings` (2089: a new `_guard_sso_settings_change` beside
    `_guard_rbac_settings_change` at 2048, and a new `_reject_incoherent_settings` beside
    `_reject_out_of_range_caps` at 1874); `account_activity`
    (4558); the case read GETs `case_export` (8192), `case_trace` (8499), `case_rationale`
    (8518), `scans` (8580), `scan_notifications` (8592) and `standup` (8604); `source_feeds`
    (1726), `models` (2480) and `list_roles` (5817), the dependency only.
  - `backend/app/models.py`: the `User` class only.
  - `backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts`:
    `auth.mfa_locked`.
  - `webui/src/soc/registry.tsx`: `perm` on the `standup` and `models` children.
  - `webui/src/soc/pages/Users.tsx`: the `GET /api/roles` read becomes best effort (the role
    summary hides when it is refused), so a role with `users:manage` but no `roles:read` still
    lists accounts.
  - `webui/src/lib/api.ts`: delete the dead `refresh` method of `api.auth` (about lines 860 to 863).
  - `webui/src/lib/types.ts`: `ActivityEvent.event_label`.
- **Contracts.**
  - **Read gating (B01).** `cases:read` on the eight case reads of §3.3; `settings:read` on
    `GET /api/settings`; `metrics:view` on the standup reads (D11); `models:read` on
    `GET /api/llm/models`, `GET /api/models` and `GET /api/llm/providers`; `sources:read` on
    `GET /api/sources/{source_id}/feeds`; `roles:read` on `GET /api/roles`.
    `test_route_auth_coverage.py` gains the GET rule, the reviewed allowlist and the "gated in
    body" list (§3.3, §3.6). A denied read writes the existing Access denied row. Every built-in
    role holds each of these grants, so defaults do not change.
  - **Forced password change (B20).** `require_auth` answers
    `403 {"code": "password_change_required", "message": "Change your temporary password to continue."}`
    for a flagged account on every `/api` route except `/api/auth/me`, `/api/auth/change-password`,
    `/api/auth/logout`, `/api/auth/refresh`, `/api/account/me`, the self-service reads
    `GET /api/account/permissions`, `GET /api/prefs/effective` and `GET /api/prefs/user` (no case
    data; the Console reads them once per session at sign-in, `prefs.tsx:159-186`) and the public
    reads. The flag is read live. The seeded Demo Admin stays unflagged; the docs say so and say the
    forced change applies to accounts an administrator creates or resets.
  - **Hashing off the event loop (B18).** `averify_password`, `ahash_password` and
    `AuthService.acheck_password` run PBKDF2 through `asyncio.to_thread` under a semaphore of
    `max(2, cpu_count // 2)`; every login, change, re-auth, MFA, user create and reset path uses
    them; a six-digit TOTP-shaped code never runs the recovery-code PBKDF2 loop.
  - **MFA attempts (B19).** 10 consecutive failures lock second-factor checks for 5 minutes,
    doubling to at most 60 minutes, answering 429 without verifying; each lock writes
    `auth.mfa_locked`; a success resets `mfa_failed_count` and `mfa_locked_until`. The counter,
    the lock and the row apply to every second-factor check: `/auth/mfa/verify`,
    `/auth/mfa/enroll-confirm`, `/auth/mfa/confirm` and `/auth/mfa/disable` (today
    `mfa_disable`, `routes.py:5354`, checks codes with no bound from a bare session).
    `/auth/mfa/disable` also requires a fresh sign-in. The pending token carries a random `jti`
    held in a bounded process-local map; it is rejected after 5 failures or once used.
  - **MFA enrolment (B17).** `/auth/mfa/setup` and `/auth/mfa/confirm` answer 409 ("MFA is already
    enabled; turn it off with a current code before enrolling a new authenticator.") when the
    account is enrolled, and require a fresh sign-in.
  - **MFA single use (B23).**
    `UserStore.consume_mfa(username, *, step: int | None = None, recovery_hash: str | None = None) -> bool`.
    The route finds the matching stored hash off the event loop (`averify_recovery_code` under
    the B18 semaphore, only when the normalised code has the 8 hex characters of a recovery code).
    The CAS mutator then removes that exact stored hash string if it is still present (a string
    comparison, no PBKDF2 inside the mutator or its retries), or for TOTP requires
    `step > mfa_last_step`. A lost race is a failure.
  - **Sessions after a password change (B21).** A self-change revokes the caller's other sessions
    (the current one stays) and stops their chat turns; an administrator reset revokes every
    session of the target; both write `session.revoked` rows and return `sessions_revoked`.
  - **Session IP (B22).** `session_metadata` derives the IP with `audit_client_ip`
    (`audit/context.py`, `TRUSTED_PROXIES`), never the leftmost `X-Forwarded-For` entry.
  - **Refresh tokens (B24).** No sign-in issues one. `POST /api/auth/refresh` (line 4435) stays,
    marked `deprecated=True`, answering 401 `{"code": "session_invalid", "reason":
    "unknown_refresh"}` as it does today (line 4481). The docs say a session lasts until its
    access token expires within the idle and absolute limits.
  - **SSO (B15, B16).**
    - Linking: after step 1 (an account linked to this provider and subject) misses, link by
      verified email only when the candidate is linked to this provider and has no `oauth_sub`.
      Any other match, including an account that already holds a different `oauth_sub` for this
      provider or one linked to another provider, is refused with the `auth.login_failed` denied
      row; an existing subject is never re-bound by email (OIDC's stable identifier is issuer
      plus subject). Microsoft accounts are already keyed on `oid`, so no re-link exception is
      needed.
    - `oidc.identity_from` reads `hd` only when the provider type is `google`; otherwise
      `domain` is the verified email's domain (empty when the email is unverified), so a generic
      IdP cannot pass `allowed_domains` by asserting `hd`.
    - Every `PUT /api/settings` that changes the `sso` block (a provider added, removed or edited
      in any field, or `sso.enabled` changed) and every
      `POST /api/auth/sso/providers/{id}/secret` requires a stored Super admin with a strict fresh
      sign-in, otherwise `403 super_admin_only` and nothing is saved. A capability test on the
      role values is not enough: a settings editor could repoint the issuer of a provider that a
      stored Super admin is linked to, and step 1 would sign them in as that Super admin.
    - Role values must be a `UserRole` value or a known custom role id, otherwise 422.
    - `_provision_sso_user` never changes the role of a stored super_admin through a group map.
  - **Settings coherence (B51).** `_reject_incoherent_settings` answers 422 with a field message
    when `sla.timezone` is not `UTC`, `Z`, a `+HH:MM` offset or a zone `zoneinfo` accepts; when a
    merged SLA target has `response_minutes > resolve_minutes`; or when `investigate_lookback` does
    not parse to an instant earlier than now. A stored bad value still loads. The two Settings
    pages show the same checks inline.
  - **Sessions activity labels (B55).** `GET /api/account/activity` adds `event_label` from
    `audit.events.classify`; the Console renders it.
- **Bugs fixed.** B01 (with B70), B15, B16, B17, B18, B19, B20, B21, B22, B23, B24, B51, B55.
- **Tests.** One regression per bug, failing before the fix, including: a custom-role deny of
  `cases:read` gets 403 from all eight reads and the settings dump; a custom-role deny of
  `sources:read` gets 403 from the feeds read; the GET coverage rule; a forged
  `X-Forwarded-For` from an untrusted peer is not shown in `GET /api/sessions`; N wrong codes then
  429 until the window passes; 10 wrong codes on `/auth/mfa/disable` from one session, then 429
  even for a correct code, and MFA stays enabled; two concurrent redemptions of one recovery code,
  exactly one wins, with no PBKDF2 call inside the mutator;
  a concurrent request is answered while ten logins hash; a flagged bearer token gets 403 on
  `/api/cases` and `POST /api/users` and 200 after a change, while `GET /api/prefs/effective`
  answers 200 before the change; the two-provider SSO takeover is refused; a same-provider email
  match onto an account holding a different subject is refused; a generic provider asserting
  `hd: corp.test` with `email: x@evil.test` is refused by `allowed_domains: [corp.test]`; B15:
  a soc_manager with RBAC on who changes `discovery_url` on a provider (`default_role` analyst,
  no group map) that a stored super_admin is linked to gets 403 and `prefs.sso` is unchanged, a
  custom role holding only `settings:manage` that sets `default_role: soc_manager` gets 403, and
  a Super admin with a fresh sign-in gets 200; the settings 422 cases and the stored-bad-config
  load; the Sessions label render.
- **Acceptance.** Every probe in [bugs] for these ids flips. Defaults are unchanged for every
  built-in role. The Console changes only the Sessions labels, two Settings inline errors, two
  navigation `perm` fields and the best-effort roles read on Users.
- **Depends on.** Nothing. Merges first.
- **Effort.** L.

#### WP05. Release: version 0.2.0, repository identity, license and guards (L; two merges)

- **Goal.** The tree is 0.2.0, a tag cut from it can pass canonical bootstrap under the new
  identity, it is Apache-2.0, and the release records cannot silently omit content again.
- **Implements.** D1, D2, D3, D13; [rel] R1, R2, R7, R9, R11, R14, R15 (runbook text), R17;
  [wn] R10; B52, B54.
- **Part 1 (merge 2): the version move.** Everything in §3.8 "What moves".
- **Part 2 (Wave 0, after WP07's notes skeleton): identity, license, Dependabot, guards, B52,
  B54.**
- **Owned files.**
  - Version: `VERSION`, `backend/app/__init__.py`, `backend/pyproject.toml`, `webui/package.json`,
    `webui/package-lock.json`, `updater/agentic_soc_updater/__init__.py`,
    `deploy/docker-compose.tlsoc.yml`, `scripts/build_upgrade_plan.py`,
    `scripts/build_docs_bundle.py` and its tests, `scripts/test_docs_theme.py` (the line derived
    from `VERSION`), `updater/tests/test_updater.py`.
  - Identity: `updater/agentic_soc_updater/__main__.py`, `updater/Dockerfile`, `backend/Dockerfile`,
    `webui/Dockerfile`, `scripts/bootstrap-updater.sh`, `updater/tests/test_bootstrap_shell.py`,
    `backend/tests/test_release_discovery.py`, `backend/tests/test_system_updates.py`,
    `webui/src/soc/pages/settings/release-updates.tsx`, `.github/ISSUE_TEMPLATE/*.yml`, and the
    Console tests that name the old repository (`upstream-release.test.ts`,
    `SystemUpdateControl.test.tsx`, `useDeploymentUpgrade.test.tsx`, `Docs.test.tsx`,
    `release-updates.test.tsx`).
  - `webui/src/soc/pages/Docs.tsx` (URL constants, version-line strings, B54), except WP07's helper
    move.
  - `backend/app/engine/update_service.py` and `webui/src/soc/components/SystemUpdateControl.tsx`
    (B52).
  - License: `LICENSE`, `backend/LICENSE` and `updater/LICENSE` (new, byte-identical);
    `backend/tests/test_distribution_contract.py` (the absent-label assertion at line 89 becomes
    `'org.opencontainers.image.licenses="Apache-2.0"' in dockerfile` for all three Dockerfiles,
    plus the LICENSE hash and copy checks); the `!LICENSE` lines in the root `.dockerignore` and
    `updater/.dockerignore`.
  - `.github/dependabot.yml`.
  - `scripts/check_version.py` and its tests.
  - Docs: `docs/releases/0.2.md` and `0.2.0.md` (new), `0.1.13.md`, `0.1.md`, `channels.md`,
    `documentation-versions.md`, the license and identity entries of `known-limitations.md`,
    `docs/index.md` (version lines), `.env.example`, `INSTALL.md`, `DEPLOY.md`, `README.md` (license
    section, third-party notices and version mentions), `docs/operations/upgrades.md` (bootstrap
    step 2, the identity note and the "Observe upstream source revisions" default block at line
    869), `docs/ENVIRONMENT.md` (the `AGENTIC_SOC_UPDATE_REPOSITORY` default, line 211),
    `docs/reference/configuration.md` (the `repository_url` default, line 211),
    `docs/development/testing.md` (line 13), `docs/reference/compatibility.md`,
    `COMPATIBILITY.md`, every other doc sentence that names the current version. `docs/HANDOFF.md:9`
    (the repository line) is a WP18 item.
- **Allowed hunks in shared files.**
  - `mkdocs.yml`: `site_url`, `repo_url`, `repo_name`, `stable_docs_url`, `product_version`,
    `docs_version`, the footer link and the release-page nav entries.
  - `backend/app/config.py`: `ReleaseUpdateConfig` only.
  - `.github/workflows/ci.yml` and `docs.yml`: the four action pins and the identity strings,
    including the updater smoke step's `UPDATE_TRUSTED_REPOSITORY` (`ci.yml:918`).
  - `CHANGELOG.md`: the two headings of §3.8 only.
  - `webui/src/design-system/catalog.ts`: the two version strings.
  - Generated files by regeneration only (§3.9).
- **Contracts.**
  - §3.8 in full.
  - Identity: the new name everywhere in D2's list; the frozen Compose file byte-identical; the
    bootstrap refusals of D2 (missing; the old name in any case; the new name in the wrong case),
    with remediation text and no `.env` edit; the repair in `ReleaseUpdateConfig` runs after
    canonicalisation and compares owner and repository ignoring case (any other URL is kept); the
    legacy ELK checkout directory `./agentic-kibana` stays.
  - License: D3.
  - Dependabot: D13.
  - Guards in `check_version.py`:
    - on every ref, `docs/releases/notes/<VERSION>.json` exists and names `VERSION`;
    - on `refs/heads/main`, a `v*` tag or a pull request into `main` (read from
      `GITHUB_BASE_REF == "main"`, which GitHub sets on `pull_request` events; tests set it
      explicitly; no workflow change): the `[Unreleased]` body is
      exactly `No changes yet.`; the release-commit marker plus `docs/releases/<VERSION>.md` stay
      at most 100,000 characters; the notes file has `status: released` and a `date` equal to the
      dated CHANGELOG heading.
  - B52: `bootstrap_required` is true only when the state backend is PostgreSQL; on SQLite or
    Elasticsearch with no socket it is false and `postgres_state_required` is among the blockers,
    so the top bar shows "Updates unavailable".
  - B54: `PUBLIC_STABLE_DOCS_URL` points at `https://arydestroyer.github.io/Kavach-AgenticSOC/stable/`;
    the false Testing-channel sentence "Stable site publishes with the first Stable release"
    (`Docs.tsx`, about lines 603 to 617) is removed and the Latest Stable link always renders.
  - The Dockerfile marker loop of `check_version.py` (line 194) also requires
    `org.opencontainers.image.licenses="Apache-2.0"`, so the label cannot regress.
  - GHCR visibility runbook text ([rel] B2) in `channels.md` and the 0.2.0 release page, with the
    recovery steps of M2 (§4.11); a `channels.md` note that Dependabot security pull requests
    target the default branch and are forward-ported to `Testing` (D13).
- **Bugs fixed.** B52, B54.
- **Tests.** The [rel] B1 test list; the bootstrap shell test refuses the three bad `.env` cases
  (missing, `arydestroyer/agentic-kibana`, `ARYDESTROYER/kavach-agenticsoc`); the preference repair
  maps `https://github.com/arydestroyer/Agentic-Kibana.git/` and keeps a fork; `check_version`
  cases (missing notes, testing status on a release ref, date mismatch, non-empty `[Unreleased]`
  on main, the same with `GITHUB_BASE_REF=main`, oversize release page, a missing license label);
  the plan builder's `max_exclusive` is `0.3.0`; the docs bundle writes and validates the
  `/docs/0.1/` stubs and one stub keeps `#sources`; the LICENSE hash and its two copies; B52's
  parametrized backends; B54's Docs test.
- **Acceptance.**
  - `sha256sum deploy/docker-compose.agnostic.yml` equals `deploy/update-base-v1.sha256`.
  - `check_version.py` passes on the branch; simulated main and tag contexts fail only on the
    records WP19 writes.
  - `/docs/0.1/analyst/case-manager/` in the built bundle redirects to
    `/docs/0.2/analyst/case-manager/`.
  - `grep -ri agentic-kibana` finds only the historical release pages 0.1.2 to 0.1.13, the frozen
    Compose file, the bootstrap refusal and repair code, migration notes, tests of the old value,
    `archive/`, `docs/research/` and the Journal, and the legacy ELK checkout directory
    `./agentic-kibana`, kept as a local compatibility literal in `deploy/docker-compose.tlsoc.yml`,
    `DEPLOY.md` and `INSTALL.md`.
  - `python -m build` in `backend/` produces a wheel whose metadata carries
    `License-Expression: Apache-2.0`.
- **Depends on.** WP15A (part 1); WP07's notes skeleton (part 2).
- **Effort.** L (part 1 M, part 2 M).

#### WP01. Contracts and foundations (M; backend and Console; no visible behaviour)

- **Goal.** Land every shared contract and stub so later packages run in parallel without touching
  shared files.
- **Implements.** [ai] the pure registry of R1 and the R2 constants; [expl] R1 (types and the
  contract file) and R7 (rounding helper); [be] R8 (`explain_risk`); [cmux] R2 (the weight
  snapshot, merged into the inputs); [dv] the R3 and R14 store methods; [wn] R3 (prefs keys); the
  B13 and B42 model contracts.
- **Owned files.**
  - `backend/app/models.py` (all but the `User` class):
    - `RiskInputs`, and `RiskBreakdown.inputs: RiskInputs | None = None`;
    - `InvestigationView`, `InvestigationSlots`, `InvestigationsActive`;
    - `TraceSpanDetail`, plus optional `TraceSpan.detail` and `TraceSpan.cost_basis`;
    - the six optional `UsageDoc` rate fields (§3.4);
    - `CaseEventsPage` and `CaseUsagePage`;
    - `Citation.case_number: str | None = Field(default=None, max_length=200)` (B42);
    - `UserPrefs.misc` keys `whats_new_seen` (dismissed-intro grammar) and `whats_new_auto`
      (bool, absent means on), normalised on load like `_ROUND14_LIST_PREFS` (invalid values
      removed, never coerced).
  - `backend/app/engine/risk_explain.py` (new, pure):
    `explain_risk(cluster, prefs, reputation, *, reputation_source, scored_at) -> RiskInputs`.
  - `backend/app/engine/investigation_registry.py` (new, pure): `begin`, `started`,
    `attach_case`, `phase`, `end`, `active`, `for_case`, `recent`, `new_runs`, `clear` ([ai]
    §4.2). Every method swallows its own errors.
  - `backend/app/realtime.py`: `CASE_INVESTIGATION_EVENT = "case.investigation"` in
    `SSE_EVENT_TYPES`; `INVESTIGATIONS_TOPIC = "investigations"`;
    `EventBus.publish_many(topics, event_type, data, *, audience=None, retain=True)`, which
    publishes ONE event (one `seq`, one SSE id) into each topic's ring and offers it once per
    subscriber, and dedupes by `seq` on a `Last-Event-ID` replay across a subscriber's topics;
    `publish_case_investigation(bus, view, *, active, new_runs)`, built on `publish_many` with
    `retain=False` on `cases`, `cases:{id}` and `investigations`.
  - `backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts`:
    `case.close_replaced` ("Close replaced by an AI investigation") and `case.events_viewed`,
    both under `case_work`.
  - Store methods in `stores/base.py`, `stores/usage.py` and `stores/sql/repositories.py`:
    `UsageRepository.records_for_case(case_id, limit=500)`, and
    `AuditRepository.count_for_case(case_id, *, cap)` as a base default built on the existing
    `count_matching` (exact up to its cap, the relation reported), so no audit store file beyond
    `stores/base.py` changes (the Elasticsearch audit store, `audit/audit_log.py`, inherits it).
  - `webui/src/lib/useEventStream.ts`: the `'case.investigation'` channel string only.
  - `webui/src/soc/investigations/aiRunText.ts`:
    `aiRunAccessibleText(view: InvestigationView | null) => string | null` (null in the stub;
    WP02 appends it to the queue row's accessible name, WP09 fills it). *Amendment (2026-11-26,
    FXB, §8.6):* the signature had a `now: number` argument for an elapsed time; FXB dropped
    it, and the row's name ends "AI investigation running" or "AI investigation waiting"
    with no elapsed time.
  - `webui/src/lib/explain/types.ts` (the `Explanation` interface, [expl] §5.3) and
    `webui/src/lib/explain/explain.contract.json`.
  - Stubs with final props and no-op bodies:
    - `soc/investigations/AiRunChip.tsx` `{caseId, compact?}`, `AiRunMark.tsx` `{caseId}`,
      `AiQueueNotice.tsx`, `useAiRun.ts` `(caseId) => InvestigationView | null`;
    - `soc/investigations/ReinvestigateDialog.tsx`
      `{caseRecord, open, onOpenChange, models}`, whose stub body is today's inline Reinvestigate
      dialog moved verbatim from `CaseDetail.tsx` (blocking, as today), so nothing breaks before
      WP09 replaces it;
    - `casedetail/explain/RiskExplain.tsx` `{caseId, score, breakdown, children, variant?: 'row'}`
      (the `row` variant is the mouse-only HoverCard of S11), `DecisionExplain.tsx`
      `{caseRecord, children}`, `FactExplain.tsx` `{explanation, children}`;
    - `webui/src/lib/explain/builders.ts` with the final signatures `explainRisk`,
      `explainDecision`, `explainSla`, `explainPriority`, `explainSeverity`, `explainShare`,
      `explainPercentile`, `explainWilson` and `explainCost`, each returning `null`;
      `webui/src/design-system/explain/index.ts` `ExplainTrigger`
      `{explanation, children, mode?: 'interactive' | 'row-hover'}` rendering its children only;
    - `casedetail/records/CaseEvents.tsx`
      `{caseId, filterEventIds?: string[] | null, onClearFilter?: () => void}`,
      `CaseUsageButton.tsx` `{caseId, totalCost}`, `AllFieldsSheet.tsx`
      `{caseId, open, onOpenChange}`,
      `FindingsList.tsx` `{findings, onShowEvents?: (eventIds: string[]) => void}` (today's
      first-sentence form), `AwaitingReason.tsx` `{caseRecord}`.
  - `casedetail/ConfirmActionDialog.tsx` and `BulkCloseDialog.tsx`: an optional `caseIds` prop
    only (no behaviour); WP03 and WP02 pass it, and WP09 makes each dialog read the investigation
    store for those ids itself.
  - `backend/tests/test_round16_spine_guards.py` (§3.6) and `backend/tests/test_explain_contract.py`.
  - Regenerate `api-types.gen.ts` and `openapi.json`; update `webui/src/lib/types.ts`.
- **Allowed hunks.** `backend/app/utils.py`: `round_half_up(x) -> int` (`floor(x + 0.5)`) only.
  `backend/app/engine/auto_close_review.py`: `publish_review_frame` (line 539) publishes its two
  topics through `publish_many`, one line.
- **Contracts.**
  - `RiskInputs`: `event_count`, `span_seconds`, `effective_window_seconds`,
    `rate_per_minute | null`, `velocity_rule` (`below_min_events | rate`), `rule_values` (the
    distinct list, at most 50 entries) and `rule_type_count` (exactly `len(cluster.rule_values)`);
    `reputation_input` and `reputation_source`
    (`enrichment | not_ip_entity | enrichment_off | not_looked_up`); `asset_value`, `asset_match`
    (`network | exact | none`); `weights` (the five keys), `total_weight`,
    `zero_weight_fallback`; `refs` (`volume 50`, `velocity 10.0`, `diversity 5`); `scored_at`,
    `inputs_version: 1`. The matched CIDR is not stored: every route that returns a case document
    would return it to any `cases:read` holder. WP10's triage route adds it at read time for
    `settings:read` holders only (§4.5 WP10).
  - `InvestigationView` carries no person name; the route adds `requested_by_you: bool` and, for
    `users:manage` holders only, `requested_by: str | null` (D10).
  - Contract vectors: rounding at 80.5, 73.5, 73.6, 47.5 and 21.5; the [expl] §3 risk worked
    example, plus count 2, span 0 and all-zero weights; Wilson 27/30 (0.7438 to 0.9654) and the
    14/20 lower bound 0.4810; percentile of [4, 9, 31, 62] (p50 20.0, p90 52.7); priority lookups
    including `low/high` = P3; SLA states.
- **Bugs fixed.** None directly; it lands the B13 and B42 model contracts.
- **Tests.** A property grid of `explain_risk` against `compute_risk` (count 0 to 120, span 0 to
  3,600 s, reputation, rules 0 to 7, weights including all zero): factor equality; the total
  re-derives from full-precision factors recomputed from the inputs within 0.005, and from the
  stored 2-dp factors within 0.01 (each stored factor is rounded once, then the total). Registry
  lifecycle, pruning of done tasks, the recent
  ring bound and TTL. The SSE registry parity tests on both ends (`test_sse_agent_step_channel.py`,
  `webui/src/lib/__tests__/useEventStream.test.tsx`). `publish_many`: a subscriber on all three
  topics receives one frame with one id, and a replay after a reconnect does not repeat it. The
  prefs normaliser. The store methods on
  the ES fake and on SQLite. `test_explain_contract.py` for the existing functions. `check:types`
  without drift.
- **Acceptance.** All gates green; no visible change; entry within plus or minus 50 B; the §3.6
  guards pass.
- **Depends on.** WP05 part 1.
- **Effort.** M.

### 4.4 Wave 0, parallel (worktrees from the WP01 merge; WP02, WP03 and WP07 may start structural work earlier and rebase)

#### WP02. Case Manager queue and frame (M; Console)

- **Goal.** Reclaim the route's top band and calm the queue.
- **Implements.** [cmux] R1 (frame part, §5.1), R7 (queue rows), the §5.2 focus mode and the §5.9
  empty pane.
- **Owned files.** `webui/src/soc/pages/CaseManager.tsx` and its tests
  (`pages/__tests__/CaseManager.test.tsx`, the `route-visual-standard.test.ts` matched pair, the
  `console-grammar.guard.test.ts` exception modelled on Chat); the new
  `docs/research/2026-11-round16/acceptance/measure-case-manager.mjs` (global Playwright at
  `/opt/node22/bin/playwright`, seeded Demo, outside the build and the npm dependency graph),
  which prints the band height, the frame top, the header height and the top of the active tab's
  first child at 1440 by 900 and 390 by 844. WP02, WP03 and WP16 use it, and its output is
  recorded in §8.
- **Allowed hunks.** `docs/development/ui-standard.md` "Queue and detail workspaces", from the
  section start to the line before `**Case header.**` (the queue paragraphs).
- **Contracts.**
  - Frame: no routed `PageHeader`; an `sr-only` h1 "Case Manager"; Live, Refresh and "About Case
    Manager" in band row 1; `-my-2` and `h-[calc(100dvh-5.5rem)]`.
  - Queue row: a 40 px leading slot that shows the severity glyph and becomes the checkbox on
    hover, focus, any selection, a running bulk job, and always under `(pointer: coarse)`; "Risk
    N" in neutral `text-foreground/80 tabular-nums`, wrapped in `RiskExplain variant="row"` (S11);
    the `AiRunMark` stub inside the status node (or the outcome node), never in the case-chat
    glyph slot before the age, so a row can show both signals; `aiRunAccessibleText(useAiRun(id))`
    appended to the row's accessible name array (the `aria-label` overrides descendant text,
    `CaseManager.tsx:392-405, 492`; the `now` argument was dropped by FXB, §8.6).
  - The bulk confirm passes `caseIds` to `BulkCloseDialog`.
  - `AiQueueNotice` mounted in the band.
  - `[` collapses the queue to a 44 px strip; J and K keep working;
    `soc.caseManager.queueCollapsed` stored with try/catch.
  - `responsiveQueueWidth` clamps to 340 to 520.
  - Empty pane: "No case open", with up to three counted filter shortcuts.
  - `caseManagerShortcuts()` lists only the keys the viewer can use.
- **Bugs fixed.** None.
- **Tests.** X toggles a row whose checkbox is hidden; the checkbox shows after one selection and
  under a coarse pointer (matchMedia mock); the empty-state buttons apply the right filters; the
  shortcuts dialog is truthful.
- **Acceptance.** Measured by `measure-case-manager.mjs`: at 1440 by 900 the split frame starts
  at y = 72 and the band is 92 px when no AI notice shows; the notice shares row 1 or adds at most
  20 px.
- **Depends on.** WP01 stubs.
- **Effort.** M.

#### WP03. Case detail structure: compact header, lanes, inspector (L; Console; critical path)

- **Goal.** One question per region. First content at y at most 210 px at 1440 by 900 for every
  case.
- **Implements.** [cmux] R1 (header, §5.3), R4 (lane tabs, §5.5), R5 (inspector phase 1, §5.6),
  R8 (humanised automation records; the Tasks pointer removed), the §5.10 keyboard model and the
  §5.11 phone layout; [comp] R4 (verdict first inside the Brief, key findings capped at five);
  D8.
- **Owned files.**
  - `webui/src/soc/pages/CaseDetail.tsx` and `webui/src/soc/pages/casedetail/**` except the
    exceptions in §4.10 (`DecisionCard.tsx`, `StageTimeline.tsx`, `SignalProfile.tsx`,
    `caseFacts.ts` to WP11; `ConfirmActionDialog.tsx`, `BulkCloseDialog.tsx` to WP09;
    `CaseHistory.tsx`, `grading.tsx`, `ThreatContextPanel.tsx`, `WhyPanel.tsx`, `files/**`,
    `records/**` to WP14; `explain/**` to WP11).
  - `webui/src/soc/case-tabs.ts`, `webui/src/ui/tabs.tsx` (`density="compact"`).
  - New `casedetail/EvidencePanel.tsx`.
  - The tests of these files, including the `CaseDetail.*` header, tab and focus suites,
    `router-case-tabs.round15.test.tsx`, `router-deep-links.round14.test.tsx`, `OverviewPanel`,
    `InvestigationPanel`, `case-visual-dialect` and `FactsRail`.
- **Allowed hunks.** `webui/src/soc/router.tsx`: the case-tab legacy rewrite only.
  `docs/development/ui-standard.md`: "Case header", "Case tab bodies" and the G17 rule.
  `webui/src/soc/pages/Investigate.tsx`: the look-back seed reads `GET /api/settings` only when
  the caller holds `settings:read` (lines 410 to 428).
- **Contracts.**
  - **Tabs (D8).** Ids `['overview', 'evidence', 'investigation', 'runbook', 'collab', 'chat']`,
    labels Brief, Evidence, AI investigation, Response, Activity, Chat, on Alt+1 to Alt+6 (the
    key handler accepts `Digit1` to `Digit6`, `CaseDetail.tsx:1727`; each trigger's
    `aria-keyshortcuts` follows). Alt+2 (Runbook to Evidence), Alt+4 (Collaboration to Response)
    and Alt+5 (Chat to Activity) change meaning; Chat moves to Alt+6. Legacy rewrites:
    `timeline` opens `evidence` at `what-happened`; `threat` opens `evidence` at
    `threat-context`; `tab=investigation&section=threat-context` opens `evidence`;
    `section=related-cases` opens `evidence`. `tab=investigation` itself is unchanged (the audit
    "Open case trace" links). Response shows to everyone: tasks always, the runbook with
    `runbooks:read`.
  - **Header.** Row 1 (44 px): title, primary action, Take action, Ask AI, More, the inspector
    toggle (`]`), Back. Row 2: a 24 px meta strip that never wraps. Its items, in priority order:
    case number; severity; status or outcome; the Risk chip (wrapped in `RiskExplain`); the AI
    verdict chip (wrapped in `DecisionExplain`) with `AiRunChip` right after it; owner; SLA; the
    review chip. Items hide by container query in reverse priority, but the owner control never
    hides (only its name, below 44rem), because it is the owner's editable home and the anchor of
    the M shortcut's popover. A hidden SLA or review chip stays reachable: the SLA in the
    inspector's Signal section, the review sentence in the Brief's first block. Tabs: 36 px. Total
    height 118 px for every case, review samples included: the `ReviewBand`
    (`CaseDetail.tsx:2242`) leaves the header; its sentence moves to the review chip's hover and to
    a one-line review note as the Brief's first block.
  - **Panel padding.** `CASE_MANAGER_PANEL_PADDING` (`casedetail/shared.tsx:44`) becomes
    `'px-4 pt-4 pb-6 @[48rem]/case:px-5 @[64rem]/case:px-6'` (top padding 16 px at every width;
    today it is 20 px from `sm`). With the 56 px top bar, the 16 px frame inset, the 118 px
    header and its 1 px hairline, the first content sits at 207 px.
  - **Inspector.** A column from `@[52rem]/case`, 272 px, or 304 px from `@[72rem]/case`; `]`
    toggles it, persisted in `soc.caseManager.inspector`; six collapsible sections with persisted
    open state: Outcome, Signal, Times, Source and entity, Tags and campaign, Record (collapsed).
    Record mounts "View all fields" (`AllFieldsSheet`) and `CaseUsageButton`; Outcome mounts the
    hold-reason fact (`AwaitingReason`).
  - **Brief.** A 48 px Next step row; four lanes tagged with the existing `ProvenanceTag` kinds:
    Evidence (`source`), AI (`ai`), Decision (`code`, holding `DecisionCard` and the
    `AutomationApplied` disclosures), People (`analyst`); a folded "How this case was built"
    (`StageTimeline`). The lanes follow the ui-standard one-home rule: they summarise without
    repeating the header's verdict, confidence, risk, status or owner, and each lane links to its
    tab. The header Risk chip and the inspector's Signal meter are the sanctioned pair (the
    inspector is the rail, not a tab).
  - **Evidence.** What happened (fenced), the `CaseEvents` stub, entities, threat context,
    related cases, baseline.
  - **AI investigation.** Assessment (`FindingsList`), inputs, the trace (expanded while
    `useAiRun` reports a run), gradings, one muted advisory line. `FindingsList`'s
    `onShowEvents` switches to the Evidence tab with `CaseEvents` filtered to those ids
    (`filterEventIds`, cleared by `onClearFilter`).
  - **Reinvestigate.** The inline dialog (`CaseDetail.tsx:1579, 2556`) is replaced by the mounted
    `ReinvestigateDialog` stub (WP01); WP09 fills its body. The close dialog receives `caseIds`.
  - **Settings reads.** Case detail calls `GET /api/settings` only when the caller holds
    `settings:read` (`CaseDetail.tsx:1287-1308`), so a `cases:read` holder without it neither
    loses the case facts nor writes an Access denied row on every open. Without it, the auto-close
    policy for the case's verdict and the SLA reading come from `GET /api/cases/{id}/triage`
    (WP10's `auto_close_policy` and `sla`), and the runbook-preference and notification-channel
    facts hide.
  - **Activity.** Discussion, files, history.
  - **B27.** Case detail reads `prefs.auto_close` (the `AutoClosePolicy`, or the triage route's
    `auto_close_policy` without `settings:read`), not the deprecated
    `prefs.fp_auto_close` (`CaseDetail.tsx:1295`); a helper `policyForVerdict(policy, verdict)` in
    `casedetail/shared.tsx` returns the false-positive entry for false-positive or benign verdicts,
    the true-positive entry for true positives, and `{enabled: false}` for needs-human or any other
    verdict; `FactsRail` and `InvestigationPanel` use it.
  - **B28.** "Change owner" and "Edit tags" open only after the Take action menu has closed: a
    pending-editor ref, and `onCloseAutoFocus` that prevents Radix's trigger refocus and then
    opens the editor.
- **Bugs fixed.** B27, B28.
- **Tests.** The updated suites; a segregation guard (no `ProvenanceTag kind="code"` in the AI tab,
  no `kind="ai"` in Evidence); one deep-link test per legacy id; the key handler accepts 1 to 6
  and Alt+5 opens Activity, Alt+6 Chat; the meta strip is `flex-nowrap` with its hide classes; M
  opens the owner popover at a 30rem pane; `[` and `]` honour `shortcutBlocked`; jest-axe; B27 with
  `fp_auto_close` and `auto_close` disagreeing; B28 opens each editor and keeps it open; with
  `settings:read` denied, the case page makes no `GET /api/settings` call and shows the policy
  line from the triage route; "Cites N events" filters the Evidence table.
- **Acceptance.** Measured by `measure-case-manager.mjs` (WP02): the top of the active tab panel's
  first child (`data-testid="case-tab-first"`) is at most 210 px from the top of the window at
  1440 by 900 and at 390 by 844, for a normal case and a pending review case; the header is at
  most 120 px; at 1440 px with the navigation collapsed the inspector shows as a column.
- **Depends on.** WP01 stubs; WP10's triage `auto_close_policy` for live data (fixtures until
  then; WP03 merges after WP10).
- **Effort.** L.

#### WP04. Sign-in page (M; Console)

- **Goal.** A quiet sign-in page on the Console's own tokens; "Remember me" without a duration.
- **Implements.** [login] R1 to R12 and R14 (R15 optional); D6, D9.
- **Owned files.**
  - `webui/src/soc/pages/Login.tsx`, `webui/src/soc/components/auth/loginParts.tsx`,
    `webui/src/soc/components/auth/RememberMeControls.tsx`.
  - Deleted with their tests: `components/auth/LoginAuthBackdrop.tsx`, `components/auth/ShineButton.tsx`,
    `components/auth/ThemeModePill.tsx`.
  - Gates: delete `webui/scripts/gate-login-accents.mjs` and `.d.mts`; drop step 6 in
    `webui/scripts/gates.mjs`; add the replacement pairs in `webui/scripts/gate-contrast.mjs`; drop
    the login blocks in `webui/src/soc/__tests__/design-gates.test.ts` and
    `webui/src/design-system/__tests__/foundations.test.ts`.
  - `webui/src/soc/theme.tsx` (a `brandingFresh` flag), `webui/src/soc/components/BrandingEditor.tsx`
    (the preview and B50), the login tests of [login] §7, `docs/getting-started/first-run.md` (text).
- **Allowed hunks.** `webui/src/styles/theme.css`: the login block (deleted, replaced by about 20
  lines). `webui/src/soc/App.tsx`: `CenterSpinner` delayed reveal only. `ui-standard.md`: "Identity
  surfaces" and "Identity accents" (rewritten, D9). `bundle-first-paint.test.ts`: the eager-chain
  list.
- **Contracts.**
  - **Remember me (D6).** When available, the row is the label "Remember me" with no accessible
    description. The two unavailable states keep their one-line reason. The warning dialog keeps
    its facts. *Amendment (2026-11-26, FXC, §8.6):* the dialog states no duration (D6).
  - **SSO errors (B25).** The ten backend `sso_error` codes map to fixed sentences; anything else
    shows "Single sign-on failed. Try again." The URL is still cleaned.
  - **Appearance.** A three-button group: "Use system theme", "Light theme", "Dark theme".
    *Amendment (2026-11-26, XFSIGN, §8.5):* the first button is named "Use the organization
    default theme" while Branding sets a light or dark default, and "Use system theme"
    otherwise; the pressed button matches the theme on screen, by the Console's theme rules.
  - **Heading and fields.** H1 "Sign in to {org_name}", or "Welcome back" when the device remembers
    a username; Continue always rendered; an empty submit shows "Enter your username."; OTP
    submits automatically, once, guarded by `busy`.
  - **Column.** *Amendment (2026-11-26, FXC, §8.6):* from the small breakpoint up the column is
    top aligned at `max(4rem, 18dvh)` instead of centred in the viewport (a phone keeps
    `max(4rem, 12dvh)`), so a step change or an error grows the page downward and never moves
    the heading or the field being retyped. The forced password change shows its errors under
    its fields.
  - **Motion.** CSS only, `transform` and `opacity` only, at most 300 ms (the brand wash at most
    600 ms), `backwards` fill, inside `prefers-reduced-motion: no-preference`, no `infinite`.
  - **Order.** The What's new dialog appears only after the hand-off into the Console.
  - **B50.** The Branding editor's unset accent placeholders and preview come from the live tokens
    (`resolvedTokenHex('--primary')`, `--accent2`), not the hard-coded violet and teal.
- **Bugs fixed.** B25, B50.
- **Tests.** The [login] R1 to R14 cases; no timers or re-renders after first paint (fake timers,
  60 s); the `theme.css` keyframe source guard; one `/api/branding` call on a cold load and two
  after a sign-out; every backend `sso_error` code maps to a sentence (the test reads the codes
  from `routes.py`) and an arbitrary value such as "Call 555" never reaches the DOM; B50's preview
  shows the token accents.
- **Acceptance.** The entry shrinks by about 7 KB; the global CSS by about 13.9 KB; login field
  edges use `--input` (3.27:1); no assertion is weakened except by subject removal, recorded as
  such.
- **Records.** Reverses Round 14 D3 for the row (D6), replaces the recorded Identity contract and
  retires `gate-login-accents` as subject removal (D9).
- **Depends on.** Nothing.
- **Effort.** M.

#### WP06. Performance extras (M; backend)

- **Goal.** Remove three measured hot spots without touching decisions or storage layout.
- **Implements.** [be] R2 layer 1, R4, R1, and R5 (optional).
- **Owned files.** `backend/app/api/metrics_shared.py` (an all-time population TTL of 60 s with
  stale-while-revalidate; windowed reads keep 5 s); `backend/app/stores/auto_close_review.py`
  (a memo keyed by revision, plus a `case_id` to entry dict); `backend/app/api/routes_auto_close_review.py`
  (pass the loaded ledger into `_repair`); `backend/app/stores/sql/vectorstore.py` (pgvector `<=>`
  over the existing JSON column with a `dim` filter on PostgreSQL; a normalised float32 matrix
  cache on SQLite and as the fallback, invalidated directly by the store's own `add`, `delete`
  and `clear`, fingerprinted by `count(*)` and `max(id)`, and expiring after 60 s, because a
  foreign upsert that deletes the highest row and inserts its replacement reuses the same SQLite
  rowid (`RagChunkRow.id` has no `AUTOINCREMENT`, `stores/sql/models.py:109`) and leaves count,
  maximum and sum unchanged; numpy is imported behind a guard that falls back to today's Python
  path);
  `backend/app/stores/sql/engine.py` (one `pg_extension` probe at start);
  `backend/app/api/routes_diagnostics.py` (the loop-lag gauge).
- **Allowed hunks.** `backend/app/state.py`: the loop-lag task.
- **Contracts.** Stale all-time figures are never presented as fresh (`generated_at`).
- **Bugs fixed.** None.
- **Tests.** At most one all-time read across N LIVE ticks inside the TTL, and stale-while-revalidate
  serves the previous value during a refresh; one ledger decode per revision; vector top-k parity
  across the Python, numpy and pgvector paths in the PostgreSQL lane; cache invalidation on add,
  delete and clear, a foreign insert seen through the fingerprint, and a foreign
  same-rowid upsert seen once the 60 s expiry passes; the Python fallback when numpy is not
  importable; a dimension mismatch still raises `EmbeddingSpaceMismatch`;
  2,000 chunks answer in under 50 ms warm on SQLite; the loop-lag gauge rises with a blocking
  coroutine.
- **Acceptance.** Posture and metrics parity tests unchanged; no new dependency (numpy arrives
  through `pgvector==0.4.2`, which requires it and is in `requirements.txt`, so both images carry
  it; confirm with `pip check` in the final image).
- **Depends on.** Nothing.
- **Effort.** M.

#### WP07. What's new and the Communication page (M to L; scripts, Console, small backend)

- **Goal.** After an update, a user sees a short welcome once. Every release is documented with
  screenshots in Communication, What's new.
- **Implements.** [wn] R1, R2, R3, R4, R6, R8, R9; [comp] R6; [be] R9 (superseded by this design);
  D5, D7.
- **Owned files.**
  - Generator: `scripts/build_release_notes.py` and `scripts/test_build_release_notes.py`.
  - Notes: `docs/releases/notes/0.2.0.json` (the skeleton: structure and dated update ids from
    the [wn] §6 backfill table renamed from `0.1.13.` to `0.2.0.`; WP17 writes the content);
    `docs/assets/releases/0.2.0/` (WP17 fills it).
  - Generated: `webui/src/soc/whats-new/release-notes.gen.json`, `backend/app/whats_new_latest.json`,
    `docs/releases/whats-new.md`.
  - `webui/src/soc/whats-new/**`: `decide.ts`, `WhatsNewHost.tsx`, `WhatsNewDialog.tsx`, the
    figure, a generic lightbox, the rows and the version rail.
  - `webui/src/soc/pages/WhatsNew.tsx` (lazy).
  - `webui/src/soc/registry.tsx`: the group label "Communication", children Inbox and What's new,
    `PageId 'whats_new'`, the lazy route.
  - `webui/src/lib/docs-url.ts` (moved from `Docs.tsx`, re-exported there) and
    `webui/src/lib/semver.ts` (from `upstream-release.ts`).
  - `webui/src/soc/prefs.tsx` (a `loaded` flag, [wn] F3); `webui/vite.config.ts` (the
    `__AGENTIC_SOC_WHATS_NEW_LATEST__` define; a new name, because no new compatibility-prefixed
    identifier is minted) and `webui/src/vite-env.d.ts`.
  - `backend/app/whats_new.py` (`latest_update_id()`, fail-open to `None`).
  - The personal Settings switch "Show What's new after updates": one row in the Appearance
    section (`components/CustomizationSection.tsx`, owned by WP15E; WP07 adds only this row and
    merges first), plus the "what's new" and "release notes" search keywords of the
    `customization` section in `pages/settings/settings-sections-meta.ts`, with the console map
    regenerated.
  - Tests: `route-registry.test.tsx`, `nav.behaviour.test.tsx`, `nav-titles.round14.test.ts`,
    `route-visual-standard.test.ts`, `console-map.contract.test.ts`, the new What's new tests.
- **Allowed hunks.**
  - `webui/src/soc/App.tsx`: the gate beside `ReauthDialog` and the stamp on wizard completion.
  - `webui/src/soc/AppShell.tsx`: the `ReleaseBadge` link "What's new in vV".
  - `webui/src/soc/pages/Docs.tsx`: the helper move and a "What's new" entry in `DOC_CATEGORIES`.
  - `webui/src/soc/router.tsx`: the `whats_new` deep-link keys `v` and `h`.
  - `backend/app/api/routes_prefs.py`: `whats_new_seen` joins `_AUDITED_MISC_KEYS`.
  - `backend/app/api/routes.py` (`create_user`, the create branch of `_provision_sso_user`) and
    `backend/app/api/routes_setup.py` (`POST /setup/account`): the creation stamp (D7).
  - `mkdocs.yml`: one nav line, "What's new: releases/whats-new.md", first under "Releases and
    versions".
  - `.github/workflows/ci.yml`: the docs lane step `python scripts/build_release_notes.py --check`
    and the generator test (and `scripts/check_ci_contract.py` if it pins lane steps).
  - `.github/workflows/ci.yml`: the wheel check adds `app/whats_new_latest.json` to its
    `required` set (about line 120).
  - `backend/pyproject.toml` (WP05 owns it; after WP05 part 1): `[tool.setuptools.package-data]`
    gains `"whats_new_latest.json"`, so the wheel and the sdist carry it.
  - `scripts/build_app_knowledge.py`: `GUIDE_EXACT` gains `releases/whats-new.md`.
  - `docs/USAGE.md`: the "Notifications" group mentions (about lines 65 and 1953).
  - `docs/development/ui-standard.md` "Navigation and information architecture": the sentences
    that name Notifications as a single-page group (about lines 1292 and 1343 to 1345) become
    Communication with Inbox and What's new.
  - `bundle-first-paint.test.ts`: the not-in-entry assertions.
- **Contracts.**
  - Notes schema 1 with every [wn] §4.1 rule: plain text only; closed `kind` and `area` lists;
    `open.page` validated against `console_map.json`; WebP screenshots at most 2,880 px wide and
    250 KB with dimensions read from the header; alt text of at least 40 characters; featured
    highlights need light and dark images; no hidden characters and no em dashes; titles never say
    "Round".
  - The show rule of D7 and [wn] §4.2 (without the eligibility route). Never shown over sign-in,
    setup, a forced password change, the wizard, re-authentication, another open dialog, or a deep
    link to a record (a deep link defers to the next landing page). Any close writes the marker
    once; a `localStorage` mirror (`soc.whatsNew.seen:<user>`, try/catch, in the existing `soc.`
    key style such as `soc.nav.collapsed`, never a new `tlsoc_` name) is the fallback when the
    write fails.
  - The dialog ([wn] §4.3): 40rem, focus on the title, closing focus to `#socMain`, at most 5
    highlights, a theme-matched hero figure, "See all changes" and "Got it"; announces the six tabs,
    the Alt+2, Alt+4 and Alt+5 changes and Chat on Alt+6 (D8).
  - The page ([wn] §4.4): `#/whats_new?v=&h=`, a version rail from 1,280 px, area and kind chips,
    Copy link, "Show the welcome screen", and an "Earlier release records" group (0.1.2 to 0.1.13
    as one line each; 0.1.13 reads "Unpublished candidate, folded into 0.2.0").
  - With sign-in off the marker is per installation (documented).
- **Bugs fixed.** None.
- **Tests.** The [wn] §8 list without the eligibility rows; plus: the creation stamp in each of
  the three create paths, a stamp failure never fails the create, an older marker lists the newer
  updates, a deep link defers, the generator `--check` reports drift in each of the three outputs.
- **Acceptance.** The seeded Demo admin sees the welcome once on a landing page after sign-in; a
  reload shows nothing; a newly created account sees nothing; the gate at most 450 B and WP07's
  total entry growth reported and at most 700 B (§3.1); the notes JSON and the dialog title are
  not in the entry; the generator `--check` runs in CI; the wheel carries
  `app/whats_new_latest.json`; the WP05 notes guard passes with the skeleton.
- **Depends on.** WP01 (prefs keys), WP15A (it edits the same create paths first).
- **Effort.** M to L.

#### WP15B. Pipeline, ingest and job spine fixes (L; backend)

- **Goal.** No run wipes a decided case, overrides a person, mints a duplicate, loses spend or
  misses a configured window. #3 and #4 hold under the confirmed failure scenarios.
- **Owned files.** `backend/app/engine/ingest.py`, `engine/poller.py`,
  `engine/poller_manager.py` (the drain), `engine/jobs.py` (`_case_reinvestigate`),
  `engine/threshold_automation.py` (except B36's one line), `backend/app/ocsf/identity.py`,
  `backend/app/es/indices.py` (`CASES_MAPPING`, the explicit `awaiting_reason` and
  `risk_breakdown.inputs` mappings, and a new `extend_cases_mapping` called by
  `bootstrap_indices`), tests.
- **Allowed hunks.**
  - `backend/app/agents/pipeline.py`: `_register_candidate_locked`, `_investigate_cluster_run`
    (the lookup and the attach-only guard), the `except` path and `_fail_to_human_case`,
    `_carry_case_work`, the analyst-policy builder, the `ThresholdAutomation.run` call site.
  - `backend/app/state.py`: `cluster_for_case` (line 1677) and `_reenter_detections` (line 2086).
  - `backend/app/engine/demo_runtime.py`: `DemoStack.route_event_batch`.
  - `backend/app/config.py`: `Preferences.widest_correlation_window_seconds()` only.
  - `backend/app/stores/base.py`, `stores/cases.py`, `stores/sql/repositories.py`:
    `list_deferred_candidates` only; in `stores/cases.py` also the save-path rule that leaves
    `risk_breakdown.inputs` out of the stored document when bootstrap could not extend the cases
    mapping (§3.4).
  - `backend/app/engine/poller.py` and `engine/ingest.py` call sites of `link_cross_source` (both
    owned).
- **Contracts.**
  - **B04.** `register_candidate` on an open case that has a verdict, or that a person moved
    (`decision_by == ANALYST`), attaches the events and returns the case without a rebuild;
    `_reenter_detections` and `route_event_batch` skip `investigate_cluster` for it.
  - **B05.** `handle_clusters` (`engine/ingest.py:348`) treats a candidate with
    `decision_by == ANALYST` as attach-only; `_investigate_cluster_run` does the same for a
    non-forced run, with an audit row, so the drain and the event-detection path are covered.
    `decide()` and `apply()` are unchanged.
  - **B06.** `state.cluster_for_case` delegates to `engine.case_cluster.cluster_for_case` with
    `self.prefs`, `self.poller.source_for_id(...)` and `allow_stored_reconstruction=True`, so the
    drain, the job and the route compute the same risk for the same stored case.
  - **B07.** `Preferences.widest_correlation_window_seconds()` returns the largest of the default
    window, every `correlation_rules[*].window_seconds` and every enabled catalog rule's effective
    window (mode `NEVER` skipped); `Poller._correlation_lookback_seconds` (`poller.py:247`) and the
    push look-back in `IngestService` use it, keeping the formula and the cold-start clamp. On a
    push source the effective look-back is the lesser of the widest window and the per-source
    in-memory ring of 500 events (`ingest.py:722-723, 833-836`; lost on restart), so on a busy
    push source a long window still sees only the last 500 events. This is recorded in
    `known-limitations.md`, and the push regression test uses an event rate under the ring.
  - **B08.** `ThresholdAutomation.run` takes `fetch`, re-reads the case before saving and applies
    only its own deltas (new tags within `CASE_TAG_MAX_COUNT`, new comments, new
    `automation_actions`); a failed read falls back to today's save.
  - **B09.** `_carry_case_work` also carries `automation_actions`, `related_case_ids`,
    `cross_source_cluster_id` and `source_breakdown`; the analyst-policy builder carries
    `automation_actions`. `link_cross_source` (`ingest.py:518`, today
    `(clusters, prefs, *, cases)`) gains a `pipeline` keyword, and both call sites
    (`ingest.py:911`, `poller.py:740`) pass `pipeline=self._pipeline`. For each linked case it
    re-reads the case by id under `pipeline.signature_lock(case.cluster_signature)` (through the
    existing `_sig_lock` helper) and saves only the three link fields; without a pipeline it keeps
    today's behaviour. This closes the `ROADMAP.md` section I link contract.
    *Amendment (2026-11-26, XFB, §8.5):* `link_cross_source` re-reads each linked case under
    `pipeline.case_lock(case.case_id)`, taken alone (the signature lock only for a pipeline
    without `case_lock`), and saves only the three link fields; threshold automation and the
    notifier hold the same lock from their re-read to their save, never during a send. The
    analyst-policy builder carries `automation_actions`, `notifications_sent` and the three link
    fields.
  - **B10.** The identity lookup in `_investigate_cluster_run` runs before the `try`, so a lookup
    failure reaches the existing retry boundaries and no case is minted.
  - **B11.** `CaseRepository.list_deferred_candidates(*, older_than, limit)`: the base default keeps
    today's paged scan; Elasticsearch runs one search (`status: open`, prefix `deferred:` on
    `awaiting_reason.keyword`, `updated_at < older_than`, no `verdict`, sorted by `created_at`); SQL
    filters the JSON document the same way; `CASES_MAPPING` gains the explicit `awaiting_reason`
    of §3.4. `_drain_deferred` (`poller_manager.py:457`) asks
    `list_deferred_candidates(older_than=..., limit=max(50, 2 * limit))` and iterates until
    `limit` candidates are investigated, as today's page size does; a candidate whose cluster
    cannot be rebuilt is skipped without counting, so it never blocks the candidates behind it.
  - **B12.** `_fail_to_human_case` keeps the stored `token_cost`; the `except` path raises it to the
    ledger's `recorded_case_pipeline_cost` when that is higher (never `cost + sum(cost_accum)`).
  - **B14.** `_case_reinvestigate` fails the item with a fixed message when the returned case
    carries this run's `error` or a `[FAILED]` title.
  - **B33.** `native_event_uid` (`ocsf/identity.py`) skips the `event_id` path for LEEF records
    (the header EventID names an event type), so LEEF events take the hash-plus-ordinal fallback;
    the record shape and `rec["event_id"]` stay (saved mappings and the Demo use it).
- **Bugs fixed.** B04, B05, B06, B07, B08, B09, B10, B11, B12, B14, B33.
- **Tests.** One regression per bug, modelled on the [bugs] reproduction, and
  `test_round15_wp1_carry.py` extended to the new carried fields in all three builders.
  B11: the oldest candidate cannot be rebuilt and a tick with an allowance of 1 still drains the
  next one. The cases mapping: a fresh bootstrap maps `risk_breakdown.inputs` with
  `enabled: false`; an upgraded index gains it; a client that cannot extend leaves `inputs` out
  of the stored document and the save succeeds; a rule value `2026-01-01` followed by an ordinary
  rule name saves both cases on the Elasticsearch fake with dynamic mapping simulated.
  `test_wave6_decide_guard.py` stays green.
- **Acceptance.** Every probe flips; no model call added; the §3.6 guards pass.
- **Depends on.** WP01 merged.
- **Effort.** L.

#### WP15C. Metrics, SLA and time-window fixes (M; backend)

- **Goal.** The numbers explanations will describe are right first.
- **Owned files.** `backend/app/engine/shift_report.py`, `engine/case_aggregate.py`,
  `backend/app/stores/chat_feedback.py`, `backend/app/api/routes_chat_library.py` (the summary
  route), tests.
- **Allowed hunks.**
  - `backend/app/engine/metrics.py`: `sla_metrics` (line 897) and `compute_metrics` (line 295,
    the MTTR loop).
  - `backend/app/api/routes_metrics.py`: the breakdown `other` count (about line 1410).
  - `backend/app/utils.py`: `millis_to_iso_utc` and `relative_to_iso_utc_strict`.
  - `backend/app/api/routes.py`: `_millis_to_iso` (about line 8718).
  - `backend/app/agents/chat_tools/cases.py`: the shift snapshot "Needs attention" item (about
    line 1470).
  - `backend/app/engine/chat_starters.py`: the two `sla_aging` calls (about lines 1381 and 1496)
    pass `prefs=b.prefs`.
- **Contracts.**
  - **B26.** In `sla_metrics`, a terminal case with no human response stops its response clock at
    its terminal instant (`timings.terminal_any or timings.updated_iso`); a genuinely open,
    unresponded case keeps the live clock; a close after the target still counts as late. The
    per-case rules inline in the `sla_metrics` loop (`metrics.py:897-1000`: the response anchor,
    the terminal stop, the resolution fallback and at-risk) move into one pure
    `metrics.sla_case_reading(case, target, timings, *, now)`, which `sla_metrics` calls and
    WP10's `sla_reading.py` reuses.
  - **B59.** Operational MTTR uses the first terminal transition (`_resolved_dt`, line 471) over
    every terminal case; the wire shape is unchanged.
  - **B60.** `sla_aging` takes `prefs`, resolves the level with `metrics._sla_priority` (line 881)
    and stops the response clock at the first human response (`_CaseTimings`). Its two callers in
    `engine/chat_starters.py` (lines 1381 and 1496) pass `prefs=b.prefs`, so the starter cards
    ("N past target") agree with Standup.
  - **B68.** `build_case_result` adds `groups_counted`; the breakdown's `MetricsBreakdownOther`
    counts only groups with cases in the window.
  - **B39.** The attention queue row and the shift-brief item carry `created_at`.
  - **B02.** The two ISO conversions clamp to the representable datetime range instead of raising,
    so an out-of-range relative window answers 200.
  - **B03.** `ChatFeedbackStore.breakdown` compares instants (`_instant` with UTC normalisation);
    the summary route answers 422 for an unparseable `since` or `until`.
- **Bugs fixed.** B02, B03, B26 (with B58), B39, B59, B60, B68.
- **Tests.** One regression per bug; the posture parity tests stay green; the SLA vectors of
  `explain.contract.json` agree with `sla_metrics`; the chat starter "past target" count equals
  the Standup count for the same population; `sla_metrics` output is unchanged by the
  `sla_case_reading` extraction on the existing fixtures.
- **Acceptance.** An agent-closed case older than its target no longer becomes a breach over time;
  one comment no longer moves MTTR.
- **Depends on.** WP01 merged.
- **Effort.** M.

#### WP15E, part 1 (merges in Wave 0): B43 and B46

The Demo wizard and Make primary fixes land early because B43 writes Demo data into the live
configuration. Contracts and tests are in §4.5 WP15E.

### 4.5 Wave 1 (after WP01, WP15B and WP15C merge)

#### WP08. AI run tracking: backend (M to L)

- **Goal.** The server knows, and says, which investigations are queued or running, and how each
  ended.
- **Implements.** [ai] R1 (wiring), R2 (route and frames), R3 (terminal frame), R4 (non-blocking
  Reinvestigate and `409`), R5 (reinvestigate a closed case in place), R8 (finish notices and the
  close-replaced record), R11 (narrow the lost-update window), R13 (optional); [be] R7; the backend
  part of [comp] R1; D10.
- **Owned files.** The new `backend/app/api/routes_investigations.py`;
  `backend/app/engine/demo_runtime.py` (the Demo registry, except WP15B's hunk); the lock-only
  hunks of `backend/app/api/routes_cases_collab.py` writers; `backend/tests/test_round16_investigation_registry.py`.
- **Allowed hunks.**
  - `backend/app/agents/pipeline.py`: the registry wrapper in `_investigate_cluster_locked`
    (line 817); new keywords `trigger`, `requested_by`, `known_case_id`, `target_case_id` and
    `run_id`, all defaulted; the `_emit_step` (line 406) phase hook and outcomes at the early
    returns; close-replaced detection; the terminal `decision failed` frame in the `except` path; a
    per-case lock from the re-read to the save, taken only inside the signature lock.
  - `backend/app/api/routes.py`: `case_reinvestigate` (8364) and the investigate handler (8313);
    `investigations` in `_REALTIME_TOPICS` and `_REALTIME_TOPIC_GRANTS` (`cases:read`); the case
    lock around read and save on the case action path. No key is added to `_case_view`: `GET
    /api/cases/{id}` returns the `Case` model (`response_model=Case`, `routes.py:7150`), so a
    non-field key would show after a mutation and vanish on the next read. The Console reads run
    state only from `GET /api/investigations/active?case_id=` and the frames; the `wait=false`
    202 body carries the `run_id`.
  - `backend/app/engine/jobs.py` (`_case_reinvestigate`, after WP15B) and
    `backend/app/engine/poller_manager.py` (`_drain_deferred`, after WP15B).
  - `backend/app/engine/ingest.py` (after WP15B): `attach_cluster` (line 235) gains an optional
    `pipeline` keyword; with a pipeline that exposes `case_lock`, it re-reads the case by id under
    `case_lock(case_id)` (inside the signature lock its caller holds) and applies the attach to
    the fresh copy before saving, so a person's concurrent close is not overwritten. Its three
    call sites (`ingest.py:349, 444`, `poller.py:839`) pass the pipeline; without one it keeps
    today's behaviour.
  - `backend/app/state.py`: the registry on `AppState` and an `investigations` property with the
    Demo split; `_investigation_finished`, started with `spawn_mutation_task`; the case-lock
    registry, cleared on factory reset; `_reenter_detections` (line 2086, after WP15B) passes
    `trigger="detection"` only.
    *Amendment (2026-11-26, XFB, §8.5):* `_reenter_detections` passes `trigger="detection"` and
    `known_case_id`; the D10 re-read in `_investigate_cluster_run` covers both the drain and
    detection triggers (`_KNOWN_CANDIDATE_TRIGGERS`), and the Demo `route_event_batch` passes
    both too. `handle_clusters` still passes no `known_case_id` (#4).
- **Contracts.**
  - **The frame.** `case.investigation` carries exactly: `run_id`, `case_id|null`; `state`
    (`queued|running|finished`), `phase` (`queued|triage|specialist|evidence|verdict|decision`);
    `trigger` (`automatic|manual|job|drain|detection`); `queued_at`, `started_at`, `deadline_at`,
    `time_cap_seconds`, `finished_at`; `outcome`
    (`decided|routed_to_person|closed_by_policy|unchanged|cancelled|failed`), `status_after`,
    `verdict_after`; `active` and `new_runs`. No person name. Sent on start, on a late case attach
    and on end; a queued frame only when the gate is full.
  - **`GET /api/investigations/active?case_id=`** (`cases:read`, memory only, Demo split):
    `items` and `recent` (the last 120 s), `new_runs`, `slots{in_use, cap}`, `process_local: true`,
    `generated_at`; each item adds `requested_by_you` and, for `users:manage` holders,
    `requested_by` (D10).
  - **`POST /api/cases/{id}/reinvestigate`** body `wait: bool = True`: `wait=false` answers
    `202 {run_id, case_id, state: "queued"}`; a second request answers
    `409 {"code": "investigation_running", "run": ...}`, checked before the audit row and the
    cluster rebuild. The check matches an active run by case id or by `cluster_signature`, so an
    automatic run on the same signature that has not yet attached its case is found too.
  - **A closed target (R5).** A closed case is reinvestigated in place (no second case) only when
    no open case holds its signature. When `target_case_id` is closed and another open case holds
    the signature (new events arrived after the close), `POST /api/cases/{id}/reinvestigate` and
    `/investigate` answer `409 {"code": "open_case_exists", "case_id": <open id>}` before the
    audit row and the rebuild (the route looks up `find_open_by_signature` on the stored
    signature), and the job item fails with the same reason. If the open case appears between
    that check and the run, the run, inside the signature lock, finds it, does not reopen the
    target, and ends with outcome `unchanged`, returning the target as stored.
  - **Inbox notices**, built from enums only ([ai] §4.5 copy): to the requester of a manual run
    when it finishes; to a person whose close was replaced, with a `case.close_replaced` audit row.
    Job and automatic runs get no item.
  - **D10 drain skip.** The drain passes `trigger="drain"` and `known_case_id=case.case_id`. For a
    non-forced run with trigger `drain`, `_investigate_cluster_run` re-reads that case inside the
    signature lock (after the gate). If the case is no longer open, or a person moved it
    (`decision_by == ANALYST`), the run returns it unchanged (registry outcome `unchanged`) and
    never mints a case. This closes the window in which a close made while the run waited for the
    lock or the gate would make `find_open_case_for_cluster` miss and mint a second case for the
    same events. `handle_clusters` passes no `known_case_id`, so new events after a close still
    open a new case (#4).
  - **The case lock.** A process-local per-case `asyncio.Lock` registry in a
    `weakref.WeakValueDictionary` (the pattern of `_sig_locks`, `pipeline.py:383-388`), shared by
    the real and Demo pipelines, exposed as `pipeline.case_lock(case_id)`. The pipeline takes it
    only inside the signature lock; a person's action and the collaboration writers take it alone;
    so no path holds the case lock while waiting for a signature lock.
    *Amendment (2026-11-26, XFB, §8.5):* the cross-source link write, the notifier (from its
    detached task) and the Demo HITL seed's automation take the case lock alone; a run's
    threshold automation takes it inside the signature lock, after the run let go of its own
    hold. Each holds it only from its re-read to its save, never during a send, and none holds
    the review store lock. The order is still signature lock, then case lock, never the reverse.
- **Bugs fixed.** None (B05 and B10 land first in WP15B).
- **Tests.** The [ai] flip probes F1 and F6; F5 close-replaced (one Inbox item, one audit row); no
  item for job or automatic runs; cancellation empties the registry; the queued state with a cap of
  1; the run id equals the audit `run_id`; factory reset cancels a spawned run; a close injected
  during the ledger read survives in `status_history`; 403 without `cases:read`; the Demo split;
  the exact frame key set; the name only for `users:manage`; close X, new events open Y, then
  reinvestigate X answers `409 open_case_exists` and the store still holds one open case; a person
  closes a deferred candidate while its drain run waits on the gate and no second case is minted;
  a second Reinvestigate while an automatic run on the same signature has not attached its case
  answers 409; `attach_cluster` racing a person's close keeps the close; the case-lock registry
  holds no lock after its users finish. `test_round15_wp1_carry.py` stays green.
- **Acceptance.** All probes flipped; no persistent field and no model call; the registry never
  raises into a run.
- **Depends on.** WP01, WP15B.
- **Effort.** M to L.

#### WP09. AI run Console and one stream per page (M to L)

- **Goal.** Anyone can see what the AI is doing now, from the queue, the case, the navigation and
  the close dialog.
- **Implements.** [ai] R3 (narration UI), R6, R7, R9 (generalised into a page multiplexer), R10,
  R12; the UI parts of [cmux] R3; the Console part of [comp] R1; D10.
- **Owned files.**
  - `webui/src/lib/useEventStream.ts`, the multiplexer (the bullets below).
  - `webui/src/lib/api-investigations.ts`; `webui/src/soc/investigations/**` (`store.ts` with
    `useSyncExternalStore`, keyed by case id, plus `newRuns` and `slots`; the WP01 stub bodies;
    `AiRunPopover.tsx`; the non-blocking `ReinvestigateDialog.tsx` body).
  - `webui/src/soc/pages/casedetail/ConfirmActionDialog.tsx` and `BulkCloseDialog.tsx` (each reads
    the investigation store for its `caseIds` prop, which WP01 added).
  - `webui/src/soc/components/CaseActivityFeed.tsx` (the "Investigation finished" heading, cleared
    on the next `router` frame).
  - `webui/src/soc/components/NavSidebar.tsx` (the Case Manager item, from the `investigations`
    topic, subscribed only for `cases:read` holders).
- **The multiplexer.**
  - One EventSource per page over a reference-counted topic union. An SSE frame does not say
    which topic it came from (`realtime.py:141-154`), so the client routes each frame by its
    channel through a static `CHANNEL_TOPICS` table in `useEventStream.ts`: `inapp` to
    `notifications` and `inbox`; `job` to `jobs`; `chat.turn` and `chat.read` to `chat`;
    `case.changed` to `cases`; `case.activity` and `agent.step` to `cases:{id}`; `case.review` to
    `cases` and `cases:{id}`; `case.runbook` to `runbooks`; `case.investigation` to `cases`,
    `cases:{id}` and `investigations`; `message` and `overflow` to every hook.
  - A hook receives only the channels its topics can carry, and a `cases:{id}` hook only frames
    whose `data.case_id` matches, so the bell (which refreshes on any frame,
    `NotificationBell.tsx:123-129`) and the job monitor (`JobMonitor.tsx:257-266`) never see a
    `case.changed` or `agent.step` frame.
  - Frames are deduped by event id; the backend's `publish_many` (WP01) gives a frame published
    on several topics one id.
  - A union change is debounced (300 ms), reopens with `Last-Event-ID` and counts as a reconnect
    for reconciliation. The last unsubscribe closes the stream. The hook API is unchanged.
- **Two signals, two places.** The queue rows and the Case Manager navigation item already show
  the turning `ActivityGlyph` for case chat (`CaseManager.tsx:512, 521`, `NavSidebar.tsx:142-161`).
  `AiRunMark` replaces the status glyph inside the status node (or the outcome node) with the
  turning ring and the words "AI working" or "AI queued"; it never sits in the case-chat glyph
  slot before the age, so a row can show both. In the navigation, the Case Manager item keeps the
  chat glyph's meaning; the AI count is a separate numeric badge with its own `sr-only` text ("AI
  investigating N cases"), joined to the existing `nav-activity-case_manager` description, and
  the ring turns if either source is running.
- **Contracts.**
  - The [ai] §4.6 copy, with S2. Popover lines by trigger: "You started it" (the requester),
    "Started by <name>" (`users:manage` holders), "Started by a person" (others), "Started
    automatically", "Started by a background job", "Started when an investigation slot came
    free" (`drain`) and "Started by event detection" (`detection`).
  - Close and bulk-close warning: "An AI investigation is running on this case. When it finishes,
    its result replaces a close you make now." It never blocks the submit; after the run it turns
    into a "finished" note.
  - A 1 s hold-off before showing anything; reconciliation through the route on mount, reconnect
    and `overflow`; a client expiry at `deadline_at + 60 s`, then a re-read; a 5 s polling
    fallback while a run is known and the stream is not live.
  - Announcements polite, at most one per step change and one per 10 s. Reduced motion shows a
    static ring. Every popover has an accessible name (§3.6).
  - *Amendment (2026-11-26, FXB, §8.6):* below a 30rem strip the header chip shows its mark
    with the word "AI" and no clock, never a bare ring, so a still ring under reduced motion
    is never alone. A run that failed or was cancelled reads "AI stopped" with an alert mark,
    and its popover is titled "AI investigation stopped". The end of a run is said once.
- **Bugs fixed.** None.
- **Tests.** The store reducer (frame, finish, expiry, reconcile); the QueueRow accessible name
  ending ", AI investigation running" or ", AI investigation waiting", with no elapsed time
  (from `aiRunAccessibleText`; amended by FXB, §8.6, from "started 40 seconds ago"); the chip
  timer and the popover for each of the five triggers and for the queued state; the dialog alert
  only for status-moving actions, turning into the finished note, submit enabled; the bulk count;
  the multiplexer (N hooks share one EventSource; a union change reopens with `Last-Event-ID`; the
  last unsubscribe closes it; a bell hook gets no `case.changed` frame; a `cases:{id}` hook gets no
  frame for another case; a frame on three topics reaches a union subscriber once); a row with case
  chat running and an AI run active shows both signals, and the navigation item shows the chat
  glyph and the AI count together; `bundle-first-paint`, with the multiplexer's delta reported.
- **Acceptance.** In a browser, Case Manager with a case open on Activity holds one EventSource
  per tab; the seeded Demo manual Reinvestigate flow works end to end with WP08, through the
  dialog WP03 mounted; the entry delta is reported.
- **Depends on.** WP01; live with WP08 (fakes until then); merges after WP03, which mounts the
  `ReinvestigateDialog` and passes `caseIds` to the close dialog.
- **Effort.** M to L.

#### WP10. Case numbers explained: backend (M to L)

- **Goal.** Every case-level number has recorded inputs, and its explanation agrees with it.
- **Implements.** [expl] R2 (record the inputs at the three `compute_risk` call sites with
  `reputation_source`; `_risk_calculation` prefers them with `weight_basis: recorded_at_scoring`;
  the wording that fixes D5), R3 (D-API-2, the gate on the DECISION audit row; `_decision_span`
  reports the recorded decision plus `current_policy` and `policy_changed`, which fixes D1, the
  same defect as [dv] DV-3 and R10), R6 backend (D-API-3, the SLA reading in `/triage` as `sla`,
  fixing D2 with WP11), R7 (`round_half_up` in the `routes_triage` headline and `displayed_score`),
  R16 (D7, and the triage route on `execution_prefs`), R10 (one Wilson in `engine/stats.py`); [dv]
  R4 backend (span kinds by `actor_type`: `person`, `chat`, `agent`, `system`; a bounded `detail`;
  exact per-call cost and latency with `cost_basis`) and R14 (`rows_total`, `truncated`, a lifetime
  usage window); the routing total in `explain_forwarding` ([comp] R3 backend); B13; B63.
- **Owned files.** `backend/app/api/routes_triage.py`; new `backend/app/engine/sla_reading.py`
  (calls WP15C's pure `metrics.sla_case_reading` and imports `_CaseTimings` and `_sla_priority`
  read-only; it re-derives no clock rule); `backend/app/engine/priority.py`; new
  `backend/app/engine/stats.py` (used by `threshold_tuner.py`, `engine/auto_close_review.py` and
  `agent_improvement.py`, each a one-call hunk); `backend/app/engine/forwarding.py`; tests.
- **Allowed hunks.** `backend/app/agents/pipeline.py`: the three `compute_risk` call sites (942,
  1415, 1564), the DECISION audit `tool_input`, and one line right after `apply()` that stamps
  `run_id` on the decision history entry (after WP08).
- **Contracts.**
  - **B13.** At each call site `explain_risk` runs beside `compute_risk` and its `RiskInputs` is
    stored as `breakdown.inputs`. `_risk_calculation` uses the recorded weights when present,
    otherwise today's current-weights path with its mismatch note; `routes_triage.py:704` passes
    `state.execution_prefs`. A case without inputs reports `not_recorded`.
  - **Read-time additions to `GET /api/cases/{id}/triage`** (it is `cases:read`-gated and builds
    its own response, so these never ride the stored case):
    - `asset_cidr`, for `settings:read` holders only: the CIDR of the current
      `prefs.asset_networks` entry that contains the stored `asset_value`, labelled "current
      configuration";
    - `auto_close_policy`: the `AutoClosePolicy` entry for the case's verdict class (the
      `policyForVerdict` rule of B27), so Case detail can state the policy without
      `GET /api/settings` (WP03).
  - **DECISION gate.** `tool_input.gate` is `{verdict, confidence, risk_score, class_enabled,
    min_confidence, max_risk_score, objection_window_minutes, escalation_confidence,
    critical_severity, outcome, demo}`, written after `apply()`. The `result_summary` stays
    byte-identical. Legacy rows read "re-derived with today's policy".
  - **Pairing the history entry with its gate.** One run writes several DECISION audit rows (the
    reinvestigate request, actor `reinvestigate`; the P1 no-change row, actor `pipeline`; the B05
    attach-only row; and the `case_manager` row, `pipeline.py:1242`), and `apply()`'s history
    entry carries no run id (`case_manager.py:182-189`). Right after `apply()`, the pipeline sets
    `case.history[-1]["run_id"] = current_investigation_run_id()` on the decision entry
    `apply()` just appended; `engine/case_manager.py` is unchanged.
  - **B63.** `_decision_span` (`routes_triage.py:393`) builds the span from the last
    `history` entry with `event == "decision"` (its `ts`, `rationale`, `status`, `decision_by`,
    `escalate`) and the stored `objection_window_expires_at`, marked `source: "recorded"`. It
    reads the gate from the `actor == "case_manager"` DECISION row whose `run_id` matches the
    entry's, and falls back to "re-derived with today's policy" when none matches. It calls
    `decide()` only when no decision entry exists, marked "re-derived with today's policy".
  - **SLA reading.** `{clock, start_at, anchor (created|acknowledged|status_history), responded_at,
    target_minutes, due_at, elapsed_minutes, state, priority, priority_source}`, consistent with
    WP15C's `sla_metrics`.
  - **Trace.** A span `detail` holds `tool_input` (16 KB, with a `truncated` flag), `query_text`,
    `tool_output_summary` (8 KB), `prompt_excerpt` (only with `prefs.trace.include_prompts`),
    `result_summary`, `outcome`, `run_id`, `app_version` and `build_sha`.
- **Bugs fixed.** B13 (the B62 Demo hunk is in WP15D), B63.
- **Tests.** The [expl] D1 reproduction fails before and passes after; the [dv] DV-3 policy-change
  scenario; the same case through `sla_reading` and `sla_metrics` agrees on breach; escalate then
  read shows the resolution clock; the SLA vectors; Wilson golden vectors over a grid pin each of
  the three old call sites' outputs exactly, before and after (the tuner keeps the unrounded lower
  bound; the review and effectiveness modules round to 4 dp at their call sites); the decision
  span pairs the right gate when a reinvestigate request row and a P1 row precede it; `asset_cidr`
  only for `settings:read`; `auto_close_policy` for each verdict class; person and chat span kinds;
  a 40 KB tool input comes back truncated;
  `include_prompts=false` hides the excerpt; 501 audit rows give `truncated`; an investigator
  prompt snapshot is unchanged; B13: score a 3-event cluster, attach 47 more, the stored inputs
  still say 3; the §3.6 guards.
- **Acceptance.** The [expl] risk 81.11 worked example reproduces from stored inputs; a legacy case
  reports `not_recorded`.
- **Depends on.** WP01, WP08 (merge after it on `pipeline.py`).
- **Effort.** M to L.

#### WP11. The Explain kit and the case explainers: Console (M)

- **Goal.** Hover any number for a one-line formula with real numbers; click for the full
  arithmetic.
- **Implements.** [expl] R1 (the primitive: a HoverCard per WCAG 1.4.13 with Escape, a Popover on
  click, Enter, Space and touch, "Copy calculation"), R2 UI (`RiskExplain`, from `RiskDerivation`
  extracted out of `StageTimeline`), R3 UI (`DecisionCard` shows the recorded decision and a
  "policy changed since" note; `DecisionExplain` shows the comparison table), R4 (D8, both
  auto-close conditions), R5 (the priority, impact, urgency and severity explainers, and D9), R6
  client (`caseFacts.slaReading` counts the same human status moves and formats the server
  reading; a "First event" fact from `first_seen_millis` with the per-case MTTD), R7 client (round
  half up; band the displayed integer), R10 UI (Wilson lines in the review and effectiveness
  modules; the D6 Tuning fix), R13 (the Cost KPI arithmetic); [dv] R9 (the precedent line); the
  [cmux] §5.7 small explainers; the [comp] R3 sentence ("Why was this investigated?"); B32; the
  B13 Console hunk.
- **Owned files.** `webui/src/design-system/explain/**` (a separate entry, never the barrel);
  `webui/src/lib/explain/**` builders (`risk`, `decision`, `priority`, `severity`, `sla`, `share`,
  `percentile`, `wilson`, `cost`, replacing WP01's `builders.ts` stub bodies) and
  `webui/src/lib/format.ts`; `casedetail/explain/**` (the stub
  bodies); `casedetail/DecisionCard.tsx`, `StageTimeline.tsx`, `SignalProfile.tsx`,
  `caseFacts.ts`; `webui/src/soc/components/badges.tsx` and `riskCopy.ts`; `pages/Tuning.tsx` and
  `pages/Cost.tsx`; `pages/effectiveness/AutoCloseReviewModule.tsx` and the Agent effectiveness
  quality popover.
- **Allowed hunks.** `webui/src/design-system/catalog.ts`: one `components` entry
  `feedback.explain` (module `@/design-system/explain`, the hover and click contract, the WCAG
  1.4.13 note). `docs/development/design-system.md` and `webui/src/design-system/README.md`: the
  subpath import paragraph, beside the `@/design-system/material` exception.
- **Contracts.**
  - **B13 Console.** `caseRiskFactors` and `riskFactorCaseReason` (`SignalProfile.tsx`, about line
    271) read count, span, rules, reputation and asset from `risk_breakdown.inputs`; without them
    they never pair `member_event_keys.length` with the Volume factor, and the member count shows
    only as "the case now holds N events; the score was computed from the events in its scoring
    run".
  - **B32.** `shortDuration` takes a rounding function; the "due in" line floors the time left, so
    it never claims more time than remains.
  - **B80 caption hunk.** In `StageTimeline` `StoryStep`, the trust marker "Untrusted source data"
    wraps as one unit instead of truncating (WP15F fixes `CodeBlock`).
- **Bugs fixed.** B32 (and the Console part of B13).
- **Tests.** Explain: hover line, click panel, Escape, touch tap, focus return, axe; the builders
  print the `explain.contract.json` vectors exactly; risk: the recorded-weight sum of the stored
  2-dp factors equals the score within 0.01, a legacy mismatch note, a case with no breakdown;
  decision: met and not met, NEEDS_HUMAN fixed by
  code, an analyst close "agrees"; the SLA vectors; Tuning shows "not recorded" instead of
  fabricated counts; the cost lines; first paint has no `explain` module in the entry; hostile
  strings render literally; B32 at 94 minutes reads "1h".
- **Acceptance.** The [expl] §3 hover line and click panel render exactly for the worked example;
  every number in the meta strip and the inspector has a trigger; row buttons carry the accessible
  name only.
- **Depends on.** WP01; WP10 for live data (fixtures until then).
- **Effort.** M.

#### WP12. Metrics explained (M to L; backend and Console)

- **Goal.** Dashboard numbers can be cross-checked against the cases behind them.
- **Implements.** [expl] R8 (`GET /api/metrics/explain?metric&window` for `mtta`, `mttr`, `dwell`,
  `mttd`, `active_risk_index`, `fp_rate` and `sla_attainment`, at most 200 samples, object scope per
  row), R9 (`mttr_by_decider`; the Analytics MTTR now equals the lifecycle p50 after WP15C's B59
  fix; the legacy field stays one release), R11 (arithmetic lines on the share tiles and on Alert
  reduction), D10 (agreement is `None` when nothing is graded; each panel names its population);
  [be] R2 layer 3 (a LIVE tick refreshes `getMetrics` at most once per 30 to 60 s); [comp] R5; B29,
  B64, B66, B67.
- **Owned files.** `backend/app/api/routes_metrics.py` (except WP15C's hunk);
  `webui/src/soc/pages/Overview.tsx`, `pages/Metrics.tsx`, `components/NoiseFunnel.tsx`,
  `components/KpiDrilldownPanel.tsx`, `components/MetricHoverTrend.tsx`,
  `dashboard/widgets/kpi.tsx`, `dashboard/widgets/lifecycle.tsx` and
  `dashboard/widgets/detection.tsx` (it holds `PARTIAL_COVERAGE_NOTE`, B64).
- **Allowed hunks.** `components/KpiTile.tsx` and `components/KpiStrip.tsx`: an optional explain
  slot prop only (both are shared by many pages, including WP11's Cost and Tuning and WP15E's
  Team activity).
  `backend/app/engine/metrics.py` (after WP15C): the explain samples, `mttr_by_decider` and the
  agreement population.
- **Contracts.**
  - **B29.** The drill-down "Source" column, its CSV and its facet use
    `source_name || source_id`; a `source_name` CSV column is added before `detection_source`.
  - **B64.** A Simple-view stage whose share mixes a counter parent with a case-tally stage reads
    "not measured: partial coverage" when `counters.incomplete` is true (the
    `PARTIAL_COVERAGE_NOTE` wording of `webui/src/soc/dashboard/widgets/detection.tsx`).
  - **B66.** The Respond sub-line and help say "First human acknowledgement, or a move to
    investigating, escalated or on hold"; assignment alone does not stop the clock; MTTD help says
    "Median (p50)".
  - **B67.** Latest cases labels `closed` "Closed" and `resolved` "Resolved".
- **Bugs fixed.** B29, B64, B66, B67.
- **Tests.** On a seeded population, the explain p50 equals the posture p50 for the window and the
  sample count equals the stat-block count; truncation markers; object scope filters samples;
  `mttr_by_decider` sums to the total; the Analytics MTTR equals the Overview p50; the tile lines
  show real counts; the LIVE cadence test; one test per bug.
- **Acceptance.** Each Overview KPI opens formula, numerator, denominator, window and a
  filtered-list link; MTTA, MTTR and dwell show p50, p90, mean and count, plus "Show all N".
- **Depends on.** WP01, WP15C, WP11's primitive (it can start on the stub API).
- **Effort.** M to L.

#### WP13. Case records reachable: backend (M)

- **Goal.** Every stored case record can be read by the people entitled to it, and only by them.
- **Implements.** [dv] R2 backend (`GET /api/cases/{id}/events` under `cases:read` and
  `sources:read`), R3 backend (`GET /api/cases/{id}/usage` under `cost:view`, with pipeline and chat
  totals and `reconciles`; the gateway writes the rate fields), R7 backend (IP indicators also
  return `providers`, `method` and `errors`), DV-6 (the docstring). [dv] R1 moved to WP15A.
- **Owned files.** New `backend/app/api/routes_case_events.py` and `routes_case_usage.py`;
  `backend/app/llm/gateway.py` and `llm/pricing.py` (expose the rates `cost_for` used without
  changing results); `backend/app/engine/threat_context.py` and the IP path of the enrichment
  dispatch; tests.
- **Contracts.** The events route reads through `fetch_by_keys` or `fetch_by_ids` (CDX2, §8.2) on
  the read-only client and keeps
  only `member_event_keys`; the envelope is `{available, reason: aged_out |
  push_source_not_retrievable | source_unavailable | null, returned, expected, truncated}`; limit
  1 to 200; one coalesced `case.events_viewed` row per viewer per case per 10 minutes. Usage stays
  exactly one UsageDoc per call (#6).
  - **Rate fields.** `price_basis` is one of `catalog` (the bundled price table or registry),
    `overlay` (an operator price override), `custom` (a registered self-hosted model, $0),
    `mock` and `demo_simulated`; `pricing_source` (`exact | heuristic | zero | default`) stays as
    it is. The four `*_rate_per_million` fields are the undiscounted per-million rates `cost_for`
    resolved for that call (`resolve_price` and `cache_rates`), and `cache_write_ttl` the TTL it
    used. The stored `batch` flag applies the 0.5 factor; `processing_tier` is recorded only
    (`cost_for` applies no Flex factor today). The recompute is exactly
    `round((prompt * in + completion * out + cache_read * read + cache_write * write) / 1e6 *
    (0.5 if batch else 1), 8)`, the `cost_for` formula (`llm/pricing.py:384-420`).
- **Bugs fixed.** None.
- **Tests.** Every `GET /api/cases/{case_id}/*` has a permission dependency; the events route keeps
  only member keys, answers `push_source_not_retrievable` and `aged_out`, and leaves HTML-looking
  values as strings; the pipeline total equals `token_cost` on a multi-run case; the recompute
  formula above over the stored rates equals the stored cost for a plain, a cached, a Batch and a
  Flex call, and each `price_basis`; 403 without `cost:view`; the IP and domain paths both return
  `providers`.
- **Acceptance.** No Console change needed for the backend contracts.
- **Depends on.** WP01.
- **Effort.** M.

#### WP14. Case records reachable: Console (M)

- **Goal.** "All data visible in some way": one click or hover from the case.
- **Implements.** [dv] R2 UI (the `CaseEvents` table; a side sheet with Table and JSON tabs, Copy
  and an NDJSON page download; "Open in Logs"; the signal event count links to the table), R3 UI
  (the `CaseUsageButton` popover, one row per call, the formula with that call's own numbers, a
  case chat footer), R4 UI (`TraceTimeline` Details, cost-basis labels, People and Chat filters,
  AI-only step counts), R5 (`FindingsList` "More" and "Cites N events"), R6 (`CaseHistory` shows
  status reasons, resolution notes and attach entries, plus a hold-reason fact), R7 UI (provider
  lines, "Checked when you opened this case" against "At investigation"), R8 (the full grading
  record), R11 (the `AllFieldsSheet`; `JsonTree` moves to `soc/components/JsonTree.tsx` with search,
  Copy and Download; cost withheld without `cost:view`), R13 UI (`AwaitingReason` from
  `/forwarding`), R15 (notifications "Show all", the lifetime retrieval markers); B30, B31.
- **Owned files.** `casedetail/records/**` (the stub bodies); `casedetail/files/**`;
  `webui/src/soc/components/TraceTimeline.tsx`; `casedetail/CaseHistory.tsx`, `grading.tsx`,
  `ThreatContextPanel.tsx`, `WhyPanel.tsx`; `webui/src/soc/components/audit/JsonTree.tsx` (moved and
  re-exported); `webui/src/soc/components/caseActivityText.ts`; new `webui/src/lib/api-case-records.ts`.
- **Contracts.**
  - **B30.** `activityText()` renders `file_attached ...` as "Screenshot added (PNG, 107 B)." and
    `file_deleted ...` as "Screenshot deleted.", keeping the recorded text under Details; audit
    summaries stay free of captions and filenames; the delete dialog's promise is kept (the
    gallery shows the deleted tombstone or the dialog no longer promises the caption).
  - **B31.** Files over the remaining room are listed as "not added. This case allows N
    screenshots." through `CaseFileUploader.skip`.
- **Bugs fixed.** B30, B31.
- **Tests.** The [dv] Vitest lists; a value `<img onerror>` renders literally; the JSON tab copies
  the exact record; the finding filter narrows the table; the usage formula numbers and the
  "estimated" badge; the Agent filter excludes person rows; B30 and B31.
- **Acceptance.** Every field [dv] §3 marks "Never" or "Partly" has a visible path, except the
  intentional ones; the checklist is recorded in §8.
- **Depends on.** WP01; WP13 and WP10 for live data.
- **Effort.** M.

#### WP15D. Demo Mode correctness (M; backend)

- **Goal.** The seeded Demo tells the truth: its numbers cross-check, its health is real and it
  never touches live data.
- **Owned files.** `backend/app/engine/demo_generator.py`, `backend/app/engine/demo_chat.py`,
  `backend/app/api/routes_rules.py` (`_read_recent_events`), `docs/getting-started/demo.md` (line
  46 and step 6), tests.
- **Allowed hunks.** `backend/app/state.py`: `_enable_demo_unlocked` (the seeding order and the
  seeded ledger rows).
- **Contracts.**
  - **B35 (with B47, B65).** The eager `demo_stack.rag_service.ensure_seeded()` (`state.py:3615`)
    moves after every seeded case and review is saved and before the `mutate_prefs` commit, fail
    open; the first projection includes the analyst-confirmed seeded cases.
  - **B48 (with B69).** The rng draw stays (determinism); each seeded case with `token_cost > 0`
    gets one UsageDoc in the Demo usage store: `role: investigator`, its `case_id`, `ts` its
    `created_at`, its cost, prompt tokens derived at the gateway's `_DEMO_IN_RATE`
    (`llm/gateway.py:361`), the WP01 rate fields and `price_basis: "demo_simulated"`. The demo
    docs say Demo spend is simulated.
  - **B61.** `_with_seeded_decision` appends the `analyst_action` history entry with the classified
    disposition for an analyst-closed case, as the live close writes.
  - **B62 (the Demo hunk of B13).** Each seeded case's breakdown comes from `compute_risk` and
    `explain_risk` over a synthetic cluster from the case's own entity, rules and member count, with
    a window from the case's own seeded Random (the main seed stream is unchanged), reputation only
    for IP entities and the Demo asset map, so asset criticality matches the impact chip.
    `case.risk_score = breakdown.total` at all three seeding sites (`demo_generator.py:1074, 1281,
    1320`). For IP entities the seeded reputation is solved (clamped to 0 to 100) toward the
    template's risk. The seeded decision stays coherent: `seeded_decision` re-runs `decide()` over
    `case.risk_score` (`demo_generator.py:850-860`) and writes the history decision entry from it
    (`:879-888`), so the synthetic member count and window are chosen within the template's ranges
    such that `seeded_decision(case).status` agrees with the templated status class (an agent
    close only where `decide()` closes).
  - **B34.** In Demo Mode, rule Test and preview reads the Demo sources through the shared
    `GET /api/logs` reader (`engine/log_rows`).
  - **B41.** Demo chat ranks open cases by risk for "needs attention" and "first" questions, unless
    the question names a status or sort.
- **Bugs fixed.** B34, B35 (with B47 and B65), B41, B48 (with B69), B61, and the B62 hunk.
- **Tests.** One regression per bug; enabling seeded Demo raises no agent-health alert; the Demo
  per-case cost equals its ledger rows; for every seeded case the breakdown reproduces from its
  inputs (volume, diversity, reputation and asset), `risk_score` equals `breakdown.total`, and
  `seeded_decision(case).status` agrees with the templated status class; the Demo determinism test
  (`test_demo_runbooks.py:124`) stays green.
- **Acceptance.** A fresh seeded Demo shows no "Agent health needs attention" banner, the Executive
  "Confirmed threats" counts the analyst true-positive closes, and every seeded risk popover
  reproduces.
- **Depends on.** WP01 (the rate fields and `RiskInputs`), WP15B; merges after WP08 (`state.py`).
- **Effort.** M.

#### WP15E. Console fixes: setup, settings and administration (M to L)

- **Goal.** Setup, Settings and administration pages do what they say.
- **Owned files.** `webui/src/soc/pages/Wizard.tsx` (except WP15F's skip-link hunk),
  `pages/Sources.tsx`, `pages/Approvals.tsx`, `pages/settings/data-export.tsx` (and the Job guards in
  `settings/storage.tsx`, the DangerZone reset and the Knowledge job buttons),
  `components/CustomizationSection.tsx`, `pages/Inbox.tsx`, `components/NotificationPrefs.tsx`,
  `pages/TeamActivity.tsx`, `pages/team/PersonSheet.tsx`, `pages/Roles.api.ts`, `pages/Roles.tsx`,
  `components/RoleMatrixEditor.tsx`, `components/RolePermissionSummary.tsx`,
  `backend/app/stores/user_prefs.py` (`resolve_effective_prefs`), tests.
- **Allowed hunks.** `webui/src/soc/router.tsx`: the `onHashChange` blocker (after WP03).
  `backend/app/api/routes.py`: `upsert_source`, `delete_source` and `set_source_secrets` (the Demo
  refusal). `backend/app/engine/threshold_automation.py`: line 449 only (after WP15B).
  `backend/app/config.py`: one `Preferences` after-validator for B45 (after WP15B).
  `components/CustomizationSection.tsx` is owned here; WP07's What's new switch row in it lands
  first.
- **Contracts.**
  - **B43.** Demo rows in the wizard's Data sources step show "Managed by Demo Mode" and no actions;
    the backend answers `409 source_demo_readonly` for a write to a Demo overlay id while Demo is
    active (real-source adds stay allowed).
  - **B46.** Make primary shows only for pull sources; success is toasted only when the response
    confirms it; otherwise "Only a pull source can be the primary source."
  - **B44.** A browser Back or a typed hash that leaves a page with an unsaved draft runs the same
    blocker as `navigate()`, restoring the committed hash with `history.pushState` first.
  - **B45.** Branding `default_theme` is the only organization theme default; Appearance shows a
    read-only line linking to it; `resolve_effective_prefs` stops letting the legacy
    `CustomizationConfig.default_theme` override Branding. One `Preferences` after-validator in
    `config.py` keeps an administrator's earlier choice: when `customization.default_theme` is not
    `system` and `branding.default_theme` is at its factory default, it copies the value into
    Branding and sets `customization.default_theme` to `system` in the same load, so the copy
    happens once and an administrator who later resets Branding does not get the legacy theme
    back.
  - **B36.** `threshold_automation.py:449` stops inventing 0.5; Approvals shows the confidence pill
    only for proposals an agent scored.
  - **B37.** A decided proposal shows a read-only footer (Approved, Acknowledged or Rejected, with
    the decider and time) and no expiry chip.
  - **B49.** Data export and the other Job submitters are disabled in Demo with "Data exports are
    not available in Demo Mode. Turn Demo Mode off to export."
  - **B53.** The Inbox Preferences sheet uses `size="xl"`.
  - **B56.** The person sheet's "Open in Audit log" carries the window's absolute bounds.
  - **B57.** One `RESOURCE_LABELS` map with a `resourceLabel()` fallback names every resource
    (`rag` "Knowledge corpus", `inapp` "In-app notifications", `data_export` "Data export",
    `system_updates` "System updates") everywhere the Roles and Users pages list them.
- **Bugs fixed.** B36, B37, B43, B44, B45, B46, B49, B53, B56, B57.
- **Tests.** One regression per bug; B43's backend 409 and unchanged `prefs.sources` after Demo off;
  B45's copy is idempotent (a second load changes nothing, and a Branding reset after the copy
  stays at the reset value).
- **Acceptance.** Every [bugs] reproduction for these ids flips.
- **Depends on.** WP01; part 2 also WP03 (router) and WP15B (threshold automation).
- **Effort.** M to L.

#### WP15F. Accessibility fixes (M; Console; merges late)

- **Goal.** The confirmed keyboard, focus, naming and reflow defects are fixed.
- **Owned files.** `webui/src/soc/components/DataTable.tsx`, `components/CodeBlock.tsx`,
  `webui/src/ui/table.tsx` (B78's `scrollLabel` prop),
  `components/CommandPalette.tsx`, `webui/src/ui/command.tsx`, `components/NotificationBell.tsx`,
  `components/audit/AuditTable.tsx`, `pages/Audit.tsx`, `pages/Runbooks.tsx`,
  `webui/src/soc/runbooks/editor/RunbookEditor.tsx`, `webui/src/ui/input.tsx` (if needed),
  `webui/src/soc/hooks/useElementWidth.ts` (moved from `chat/composer/`, re-exported), the popover
  name guard test, tests.
- **Allowed hunks.** `webui/src/soc/AppShell.tsx`: the skip link (about line 1425) and the phone
  navigation sheet (about lines 1442 and 1508). `webui/src/soc/pages/Wizard.tsx`: its skip link
  (about lines 503 to 508). `webui/src/styles/theme.css`: one coarse-pointer rule in `@layer base`.
  Any file with a `PopoverContent`: `aria-label` or `aria-labelledby` only (B75).
  `pages/effectiveness/AutoCloseReviewModule.tsx` (WP11) and `pages/team/PersonSheet.tsx` (WP15E):
  the `scrollLabel` prop only, and in `PersonSheet` the removal of its extra overflow wrapper so
  one focusable scroller remains (B78).
- **Contracts.**
  - **B71.** The skip links move focus to their target in code and never reach the hash router.
  - **B72.** The Audit table layout follows the list's measured width (phone below 816 px, medium
    below 992 px, wide above).
  - **B73.** The phone navigation sheet returns focus to the menu button on close, or to `#socMain`
    after a navigation.
  - **B74.** A sticky first column sets `scroll-padding-inline-start` to its measured right edge
    (WCAG technique C43).
  - **B75.** Every popover dialog has an accessible name (a visible heading by `aria-labelledby`,
    else an `aria-label` matching the trigger); the static guard of §3.6.
  - **B76.** The cmdk separator is `aria-hidden`.
  - **B77.** Opening a runbook or going back to the library focuses the heading once, as Dashboards
    does.
  - **B78.** `CodeBlock` becomes a focusable named region only when it overflows; `ui/table.tsx`
    gains an optional `scrollLabel` that makes its wrapper a focusable named region, passed at
    `AutoCloseReviewModule.tsx:149` and `PersonSheet.tsx:288`.
  - **B79.** Phone audit times wrap at the space instead of truncating.
  - **B80.** The `CodeBlock` caption wraps (`min-w-0 break-words`); WP11 does the `StageTimeline`
    caption.
  - **B81.** Under `(hover: none) and (pointer: coarse)`, text inputs, textareas and selects use
    `max(1rem, 16px)`; pinch zoom stays enabled.
- **Bugs fixed.** B71, B72, B73, B74, B75, B76, B77, B78, B79, B80, B81.
- **Tests.** One per bug, with axe rules where they apply (`aria-dialog-name`,
  `aria-required-children`, `scrollable-region-focusable`); the popover guard; B71 keeps
  `window.location.hash` unchanged from a Case Manager deep link.
- **Acceptance.** axe serious and critical counts on the swept routes are zero; B81 is verified on
  an iOS device by the maintainer (M6).
- **Depends on.** The feature packages that own the touched files merge first.
- **Effort.** M.

#### WP15G. Chat and local-model fixes (S to M)

- **Goal.** Chat exports and citations say what really happened, and a local model URL ending in
  `/v1` works.
- **Owned files.** `webui/src/soc/chat/report/model.ts`, `webui/src/soc/pages/Chat.tsx` (the delete
  dialog), `webui/src/soc/chat/stream-events.ts`, `webui/src/soc/chat/message/SourcesDisclosure.tsx`,
  `backend/app/llm/providers.py`, `webui/src/soc/pages/Models.tsx` (example URLs), tests.
- **Allowed hunks.** `backend/app/agents/chat_tools/cases.py`: the case citation (about line 938).
  `webui/src/lib/types.ts`: `ChatCitation.case_number`.
- **Contracts.**
  - **B38.** A conversation export names a log source only when a lookup read it (the server's
    `_scope_for` rule).
  - **B40.** "Its report stays in Reports" appears only when the conversation has a report.
  - **B42.** The citation chip shows `case_number` (display only; navigation uses `case_id`).
  - **[oss] B1.** `_make_openai_compatible` (`providers.py:1755`) and the custom `base_url` branch
    normalise one trailing `/v1` and slash; the stored URL stays as typed.
  - **[oss] B3.** The Models page examples use `host.docker.internal` inside Compose.
- **Bugs fixed.** B38, B40, B42 (plus [oss] B1 and B3).
- **Tests.** One per bug; an httpx `MockTransport` records `request.url.path` for `http://h/v1`,
  `http://h/v1/`, `http://h` and `http://h/openai/v1`, for both `complete` and `embed`; a gateway
  test: a custom model with a `/v1` URL produces one completion and one $0 UsageDoc.
- **Depends on.** WP01 (`Citation.case_number`).
- **Effort.** S to M.

### 4.6 Wave 2

#### WP16. Integration, entry budget and cross-cutting review (M)

- **Goal.** One tree in which the operator flows work together, inside every budget.
- **Mounts.** Wire the events link on the signal count and the trace People and Chat filters in
  `InvestigationPanel`. (WP03 already mounts the `ReinvestigateDialog` and `AwaitingReason`
  stubs, which WP09 and WP14 fill.)
- **Regeneration.** Every generated file on the merged tree (§3.9).
- **Budget.** Measure the entry; set `PRE_REVAMP_ENTRY_BYTES` to the merged measurement; assert
  `motion`, the Explain kit, the What's new page and dialog and the notes JSON are off the entry
  path. Record the value in this SPEC's §8.1 "Entry bundle" item, add the pointer sentence to the
  Round 15 SPEC §8.1 "Entry bundle" item (§6.4), and move `test_docs_round12_records.py` to read
  the current value from Round 16 §8.1.
- **Rollback lane.** The §3.7 plants.
- **Records.** Consolidate `ui-standard.md`.
- **Review.** The full gates, then a cross-cutting adversarial review of the integrated tree (the
  Round 15 practice): backend correctness and #3, security, statistics integrity, UI against the
  standard with screenshots, test honesty; each finding verified before it is fixed.
- **Browser checks** (Playwright 1.63, Chromium at `/opt/pw-browsers`, seeded Demo): the Case
  Manager geometry with `measure-case-manager.mjs`; one EventSource per tab; no timers on the sign-in page after paint; What's new
  on first sign-in only; the AI chip across a full Reinvestigate; the risk popover numbers; the
  `/docs/0.1/` redirect stubs.
- **Acceptance.** All gates green, the entry inside the ratcheted budget, zero unexplained console
  errors.
- **Effort.** M.

### 4.7 Wave 3

#### WP17. Screenshots and What's new content (M)

- **Goal.** The release tracker is documented and screenshotted.
- **Notes content.** Fill `docs/releases/notes/0.2.0.json` from the [wn] §6 backfill table, with
  ids `0.2.0.<date>`: dated updates from 2026-08-05 to the release, newest first, each titled by
  user-visible change, never "Round"; the 0.1.1 entry; the earlier records group. The newest
  update (this round) highlights the AI indicator, the segregated Case Manager, explainable numbers,
  the sign-in page, What's new and Communication, the six tabs with the Alt+2, Alt+4 and Alt+5
  changes and Chat on Alt+6, the
  license, and the administrator's repository step (D2). Update ids never change after WP17
  merges.
- **Capture.** Light and dark, from seeded Demo only, at 1440 by 900 and DPR 2, WebP at most
  250 KB with explicit dimensions and alt text; the §5.3 list.
- **Docs screenshots.** WP17 owns the refresh of `docs/assets/screenshots/` (§5.3). Before
  refreshing any file, it copies each image a backfilled What's new update reuses (for example
  `case-manager.webp`, `users-rbac.webp`, `install-05-setup-ai-runtime.webp`) into
  `docs/assets/releases/0.2.0/` and points the notes at the copy, so older updates keep showing
  the interface they describe.
- **Acceptance.** The generator passes; an upgraded account sees the newest update; the page
  renders every release.
- **Effort.** M.

#### WP18. Records and docs (M)

- **Goal.** Every record says what shipped.
- **Scope.** The CHANGELOG `[Unreleased]` Round 16 section from the package reports; the Help Center
  pages of §6.1; `docs/USAGE.md`; `AGENTS.md` §4 layout, §5 contract wording (§3.8), §10 (a Round 16
  bullet, the baseline, the Communication group, the router count, and the new process rule "every
  update that reaches users adds a What's new entry with screenshots, enforced by
  `check_version.py`", and the cases index added to the list of additive Elasticsearch bootstrap
  exceptions beside audit and config, §3.4); `ROADMAP.md` (§7 of this SPEC); `docs/HANDOFF.md`
  (the full Round 16 text, the router count and the repository line 9, which names
  `ARYDESTROYER/Agentic-Kibana`); `docs/analyst/case-manager.md:121` ("Alt+1 to Alt+5" becomes
  Alt+1 to Alt+6, with the Alt+2, Alt+4 and Alt+5 changes); `Journal.md`; this SPEC's §8; the
  `testing.md` browser matrix rows ([rel] §5.3); the regenerated knowledge corpus.
- **Effort.** M.

#### WP19. Frozen release preparation and acceptance (M; release track)

- **Goal.** A candidate that becomes installable only after canonical runtime acceptance passes.
- **Records.** The CHANGELOG release section for 0.2.0 (the `[Unreleased]` content moved under the
  dated heading, a one-paragraph summary at the top, and the body of the "Development snapshot ...
  0.1.13" section of §3.8 moved into a "Legacy bootstrap correction" subsection; the snapshot
  heading keeps one line, "Folded into [0.2.0]; see Legacy bootstrap correction.", so the
  correction is described once) and a fresh `[Unreleased]` containing only `No changes yet.`;
  `docs/releases/0.2.0.md` per the [rel] §5.2 outline, under about 60,000 characters, with the
  seven markers; the other files of [rel] §5.3; the notes file `status: released` with the tag date.
- **Migration and rollback evidence.** Measure the `audit.id` widening at 1, 5 and 10 million rows
  ([rel] B4) and raise `--backend-timeout` to 900 in `release.yml` if 10 million rows exceed about
  200 s; document the large-table pre-step; rehearse the v0.1.1 rollback (§3.7) and record the
  result in `known-limitations.md`.
- **Receipts.** The local gates of [rel] §5.4 and the browser receipt of [rel] §6.
- **Effort.** M.

### 4.8 Waves and merge order

```
Opening (sequential): WP15A -> WP05 part 1 -> WP01
Wave 0 (parallel):    WP15B  WP15C  WP04  WP06  WP07 -> WP05 part 2   WP15E part 1   WP02  WP03 (L, critical)
Wave 1:               WP08 -> WP10   WP15D   WP13 -> WP14   WP09   WP11 -> WP12   WP15E part 2   WP15G   WP15F (last)
Wave 2:               WP16
Wave 3:               WP17   WP18   ->   WP19 (release track)
```

Merge order into `claude/round16`:

1. WP15A (security highs first).
2. WP05 part 1 (version 0.2.0).
3. WP01.
4. WP15B, then WP15C.
5. WP04, WP06 (independent).
6. WP07, then WP05 part 2 (the notes guard needs the skeleton).
7. WP15E part 1 (B43, B46).
8. WP08, then WP10 (shared `pipeline.py`); WP15D after WP08 (its `state.py` hunk follows
   WP08's).
9. WP13.
10. WP02, then WP03.
11. WP09, WP11, WP12, WP14, WP15E part 2, WP15G.
12. WP15F.
13. WP16.

WP03 is the longest package and starts first among the parallel ones. WP16 cannot start until WP03
lands.

### 4.9 Risks

- **Test churn in the Case Manager.** About 20 suites assert ids and structure. WP03 plans a
  dedicated test pass; no assertion is weakened except where its subject is removed.
- **Test churn from the forced password change.** 43 backend test files create an account through
  `POST /api/users` (which sets `must_change_password`) and sign in as it; once the server
  enforces the flag they fail. WP15A, which merges first and blocks the round, updates them through
  one helper (`_auth_helpers.ready_user`) and budgets for it; no assertion is weakened and no
  application-side bypass is added.
- **The spine.** WP15B, WP08 and WP10 edit `pipeline.py` in that order. Every new keyword has a
  default, the registry never raises, and the case lock is taken only inside the signature lock.
- **The realtime client.** The multiplexer changes the transport of every live page; fake
  EventSource tests and a browser connection count gate it.
- **Security changes users will notice.** Denied roles now get 403 from eight case reads, the
  settings dump and the standup; flagged accounts must change their password before any other
  call; MFA locks after 10 failures; a password change signs out other sessions. These go in
  CHANGELOG and What's new.
- **Behaviour changes users will notice.** Reinvestigate updates a closed case in place (or
  answers that an open case already holds its signature); Alt+2, Alt+4 and Alt+5 change meaning
  and Chat moves to Alt+6; risk banding at exact .5 boundaries can move one band; the Analytics
  MTTR changes definition; agent-closed cases stop counting as late responses forever; only a
  Super admin with a fresh sign-in can change single sign-on settings.
- **The Decision card.** It stops presenting a read-time re-run as the recorded decision; older
  cases show "thresholds not recorded".
- **Release identity.** Hosts whose `.env` keeps the old repository fail closed. That is correct
  but adds support load, so it is the first upgrade step in every record.
- **Version churn.** The 0.2.0 move touches many files; it lands second so every other package
  builds on it.
- **Single replica.** The registry, the gate and the SSE bus stay process-local; the route says
  `process_local: true`.

### 4.10 Ownership of shared files

| File | Owner | Other packages allowed a distinct hunk (merge order) |
|---|---|---|
| `backend/app/models.py` | WP01 | WP15A (`User` class; merges first) |
| `backend/app/realtime.py` | WP01 (`publish_many`, the channel, the topic) | none |
| `backend/app/engine/auto_close_review.py` | none (by hunk) | WP01 (`publish_review_frame` through `publish_many`; first), WP10 (the Wilson call) |
| `backend/app/engine/ingest.py`, `engine/poller.py` | WP15B (incl. the `link_cross_source` call sites) | WP08 (`attach_cluster` case-lock re-read and its three call sites; after) |
| `backend/app/engine/chat_starters.py` | none (by hunk) | WP15C (the two `sla_aging` calls) |
| `backend/app/auth/oidc.py`, `auth/mfa.py` | WP15A | none |
| `backend/app/es/indices.py` | WP15B (`awaiting_reason`, `risk_breakdown.inputs`, `extend_cases_mapping`) | none |
| `backend/app/audit/event_categories.json`, `webui/src/soc/components/audit/events.ts` | WP01 | WP15A (`auth.mfa_locked`; first) |
| `backend/app/utils.py` | WP01 (`round_half_up`) | WP15C (the ISO clamps) |
| `backend/app/agents/pipeline.py` | WP15B | WP08 (registry wrapper, keywords, lock), then WP10 (risk call sites, DECISION gate) |
| `backend/app/api/routes.py` | none (by region) | WP15A (auth, sessions, users, SSO, `get_settings`, `put_settings` guards, `account_activity`, the case read GETs, the `source_feeds`, `models` and `list_roles` dependencies); WP15C (`_millis_to_iso`); WP15E (source writes); WP08 (reinvestigate, investigate, topic maps, case lock; no `_case_view` key); WP07 (creation stamps) |
| `backend/app/api/routes_cases_collab.py` | WP15A (GET dependencies) | WP08 (writer locks) |
| `backend/app/api/routes_triage.py` | WP10 | none |
| `backend/app/api/routes_metrics.py` | WP12 | WP15C (breakdown `other`; first) |
| `backend/app/engine/metrics.py` | WP15C (`sla_metrics`, `compute_metrics`) | WP12 (explain samples, `mttr_by_decider`, agreement; after) |
| `backend/app/engine/threshold_automation.py` | WP15B | WP15E (line 449; after) |
| `backend/app/engine/demo_runtime.py` | WP08 | WP15B (`route_event_batch`; first) |
| `backend/app/engine/jobs.py`, `engine/poller_manager.py` | WP15B | WP08 (after) |
| `backend/app/state.py` | WP08 | WP15B (`cluster_for_case`, `_reenter_detections`; first), WP06 (loop-lag task), WP15D (`_enable_demo_unlocked`; after WP08) |
| `backend/app/config.py` | WP05 (`ReleaseUpdateConfig`) | WP15B (`widest_correlation_window_seconds`), WP15E (the B45 `Preferences` after-validator; after WP15B) |
| `backend/app/stores/base.py`, `stores/usage.py`, `stores/cases.py`, `stores/sql/repositories.py` | WP01 (`records_for_case`, `count_for_case`) | WP15B (`list_deferred_candidates`; the `inputs` save rule in `stores/cases.py`) |
| `backend/pyproject.toml` | WP05 (version, license, build requirement) | WP07 (`whats_new_latest.json` package data; after WP05 part 1) |
| `backend/tests/test_distribution_contract.py` | WP05 | none |
| `backend/app/llm/gateway.py`, `llm/pricing.py` | WP13 | none |
| `backend/app/llm/providers.py` | WP15G | none |
| `backend/app/agents/chat_tools/cases.py` | WP15G (citation) | WP15C (shift snapshot item) |
| `scripts/check_version.py` | WP05 | none |
| `.github/workflows/ci.yml` | WP05 (action pins, identity, including line 918) | WP07 (docs lane step, the wheel `required` entry) |
| `mkdocs.yml` | WP05 (URLs, version, release nav) | WP07 (What's new nav line), WP18 (new Help Center pages) |
| `CHANGELOG.md` | WP18 (`[Unreleased]` content) | WP05 part 1 (the two headings), WP19 (the frozen prep) |
| `webui/src/lib/useEventStream.ts` | WP09 | WP01 (the channel string; first) |
| `webui/src/lib/types.ts` | WP01 | WP15A (`ActivityEvent.event_label`), WP15G (`ChatCitation.case_number`) |
| `webui/src/soc/registry.tsx` | WP07 | WP15A (two `perm` fields; first) |
| `webui/src/soc/investigations/**` | WP09 | WP01 (the stubs, incl. `aiRunText.ts` and `ReinvestigateDialog.tsx`; first) |
| `webui/src/lib/explain/**`, `webui/src/design-system/explain/**` | WP11 | WP01 (`types.ts`, the contract file, the `builders.ts` and `ExplainTrigger` stubs; first) |
| `webui/src/design-system/catalog.ts` | WP05 (the two version strings) | WP11 (the `feedback.explain` entry) |
| `docs/development/design-system.md`, `webui/src/design-system/README.md` | none (by hunk) | WP11 (the explain subpath paragraph) |
| `webui/src/soc/pages/Users.tsx` | none (by hunk) | WP15A (the best-effort roles read) |
| `webui/src/soc/pages/Investigate.tsx` | none (by hunk) | WP03 (the `settings:read` guard on the look-back seed) |
| `webui/src/soc/components/CustomizationSection.tsx` | WP15E (B45) | WP07 (the What's new switch row only; merges first) |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` | none (by hunk) | WP07 (the `customization` keywords) |
| `webui/src/ui/table.tsx` | WP15F | none |
| `webui/src/soc/pages/effectiveness/AutoCloseReviewModule.tsx` | WP11 | WP15F (`scrollLabel`; last) |
| `webui/src/soc/pages/team/PersonSheet.tsx` | WP15E | WP15F (`scrollLabel`, the extra wrapper; last) |
| `webui/src/soc/components/KpiTile.tsx`, `components/KpiStrip.tsx` | none (by hunk) | WP12 (an optional explain slot prop) |
| `webui/src/soc/router.tsx` | WP03 (case-tab rewrite) | WP07 (`whats_new` keys), WP15E (hashchange blocker) |
| `webui/src/soc/App.tsx` | WP07 (gate, wizard stamp) | WP04 (`CenterSpinner`) |
| `webui/src/soc/AppShell.tsx` | WP07 (`ReleaseBadge` link) | WP15F (skip link, phone navigation focus) |
| `webui/src/soc/pages/Wizard.tsx` | WP15E | WP15F (skip link) |
| `webui/src/soc/pages/CaseManager.tsx` | WP02 | WP16 (final mounts) |
| `webui/src/soc/pages/CaseDetail.tsx`, `casedetail/*` | WP03 | exceptions: `DecisionCard.tsx`, `StageTimeline.tsx`, `SignalProfile.tsx`, `caseFacts.ts`, `explain/**` (WP11); `ConfirmActionDialog.tsx`, `BulkCloseDialog.tsx` (WP09; WP01 adds the `caseIds` prop first); `CaseHistory.tsx`, `grading.tsx`, `ThreatContextPanel.tsx`, `WhyPanel.tsx`, `files/**`, `records/**` (WP14); WP16 final mounts |
| `webui/src/soc/pages/Overview.tsx`, `Metrics.tsx`, `components/NoiseFunnel.tsx`, `components/KpiDrilldownPanel.tsx` | WP12 | none |
| `webui/src/soc/pages/Login.tsx`, `components/auth/*` | WP04 | none |
| `webui/src/styles/theme.css` | WP04 (login block) | WP15F (one `@layer base` rule) |
| `webui/src/soc/pages/Docs.tsx` | WP05 | WP07 (helper move, `DOC_CATEGORIES` entry) |
| `docs/development/ui-standard.md` | WP16 (consolidation) | WP02 ("Queue and detail workspaces" up to the line before "**Case header.**"), WP03 ("Case header", "Case tab bodies", G17), WP04 ("Identity surfaces", "Identity accents"), WP07 (the Notifications sentences of "Navigation and information architecture") |
| `webui/src/soc/__tests__/bundle-first-paint.test.ts` | WP16 (ratchet) | WP04 (eager-chain list), WP07 and WP11 (not-in-entry assertions) |
| `docs/USAGE.md` | WP18 | WP15A (auth passages), WP07 (group mentions) |
| `backend/app/knowledge/*`, generated files | regeneration only (§3.9) | every package regenerates; WP16 on the integrated tree |
| `AGENTS.md`, `HANDOFF.md`, `ROADMAP.md`, `Journal.md` | WP18 (Journal entries appended by the orchestrator per package report) | the orchestrator's opening commit (the newest-round sentence in `HANDOFF.md` and `AGENTS.md`, §4.1) |
| `docs/research/2026-11-round15/SPEC.md` | none | WP16 (one pointer sentence in §8.1 "Entry bundle") |
| `docs/research/2026-11-round16/acceptance/**` | WP02 (`measure-case-manager.mjs`) | WP16, WP19 (the receipts) |

### 4.11 Release track and maintainer actions

Owners: [A] an agent in this sandbox, [M] the maintainer on GitHub, [H] the maintainer on a Docker
host. Condensed from [rel] §4; that report holds the commands.

1. [A] The Round 16 pull request (WP15A to WP18) into `Testing`, with `CI passed` green on its head
   (D13's bumps ride in it).
2. [H or A] The `audit.id` widening timings and the v0.1.1 rollback rehearsal on PostgreSQL
   (WP19). The sandbox cannot pull images; Ubuntu `postgresql-16` and `postgresql-16-pgvector`
   packages are an untried fallback.
3. [A] WP19, the frozen prep pull request; then the browser receipt on the exact stamped build.
4. [H] Shipping-image acceptance; [A] a journal-only pull request. The resulting commit is the
   accepted candidate.
5. [M, H] Dress rehearsal in a disposable test repository (required, M7): tag CI, the release
   workflow, the Documentation publish and deploy jobs (the first run of `configure-pages` 6.0.0
   and `upload-pages-artifact` 5.0.0), packages made Public, and a v0.1.1 bootstrap under the new
   identity.
6. [M] Tree-replacement promotion of the accepted candidate to `main`; the trees must be equal.
   [A] A Stable rebuild and the full matrix on `main`.
7. [M] The annotated tag `v0.2.0`, three workflows watched; never moved or reused.
8. [H] Canonical bootstrap from v0.1.1 on PostgreSQL Compose with
   `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` set first. Only then is v0.2.0
   installable. [A] Record it and bump `scripts/rollback_previous_release.json`.

Maintainer actions this SPEC depends on:

- **M1** Set the GitHub default branch back to `main` (D4) after the step 6 promotion merge (so
  `main` carries D13's `target-branch: Testing`) and before the tag.
- **M2** When the release job's "Prove anonymous pullability and exact OCI release labels" step
  fails on the first publish, set `ghcr.io/arydestroyer/kavach-agenticsoc/backend`, `/webui` and
  `/updater` to Public (irreversible; [rel] B2), confirm the repository has write access under
  each package's "Actions access", and re-run the failed release job. If the Documentation run's
  2-hour wait for the signed release (`docs.yml` line 197) expired meanwhile, run the
  Documentation workflow by `workflow_dispatch` on the `v0.2.0` tag.
- **M3** Verify the `stable-release` and `github-pages` environment policies and the required
  `CI passed` check on `main` and `Testing`.
- **M4** Authorize the promotion and push the tag.
- **M5** Run the PostgreSQL timings, the v0.1.1 rollback rehearsal and the canonical bootstrap on
  a Docker host.
- **M6** Check B81 on an iOS device (focus on a text input does not zoom).
- **M7** Run the step 5 dress rehearsal in a disposable repository and see it pass before M4.

---

## 5. Verification

### 5.1 Tests per package

Offline tests for every rule each package introduces, listed under each package in §4. The
must-haves across the round:

- one regression per bug id that fails before its fix (75 fixes; the six merged ids are covered by
  their primary's test);
- the `explain_risk` property grid and the explain contract vectors on both ends;
- the §3.6 guards, including the `decide()` and `engine/risk.py` hashes;
- the GET route coverage rule;
- the investigation registry lifecycle, the exact frame key set and the Demo split;
- the six-tab deep links for every legacy id;
- the What's new decision table, the creation stamps and the generator `--check`;
- the version move: `check_version.py` on the branch and in simulated main and tag contexts, the
  docs bundle stubs, the plan builder's range;
- the rollback lane plants.

### 5.2 Gates (integrated tree)

`pytest -q` (record the count); ruff fatal; `npm run test:strict` (zero stderr); `npm run lint`;
`npm run gates` (with the D9 contrast pairs); `npm run check:types`; `npm run build` (docs plus app;
entry within the ratcheted budget); `npm run docs:check`; `scripts/check_docs.py`;
`scripts/build_app_knowledge.py --check`; `scripts/build_release_notes.py --check`;
`scripts/check_version.py` (and the tag-context dry run); `scripts/check_ci_contract.py`; the docs
bundle and theme tests; `python3 -m unittest discover -s updater/tests -v`;
`bash -n scripts/bootstrap-updater.sh scripts/run-demo.sh scripts/agentic-soc-compose.sh`;
`python3 -m unittest scripts.test_rollback_lane -v`; `sha256sum deploy/docker-compose.agnostic.yml`
equals `deploy/update-base-v1.sha256`.

### 5.3 Screenshots (light and dark, seeded Demo, 1440 by 900 unless stated)

1. Case Manager queue with an AI-working row mark and the band notice.
2. Case header with the AI chip and its popover open ("You started it").
3. Brief tab: Next step row and the four lanes.
4. Evidence tab with the events table and its side sheet.
5. AI investigation tab with the trace and an expanded step detail.
6. Response tab (tasks and a runbook run).
7. Activity tab (discussion, files, history with status reasons).
8. The close dialog with the AI-running warning.
9. Risk explain: the hover line and the click panel for one case.
10. Decision explain with "policy changed since".
11. The inspector with the "View all fields" sheet open.
12. The usage popover with per-call formulas.
13. Sign-in: username step, password step with "Remember me", MFA step, an SSO error sentence;
    plus the same at 390 by 844.
14. The What's new dialog after sign-in.
15. Communication, What's new page with the version rail.
16. The navigation with the Communication group open and the Case Manager AI count.
17. An Overview KPI explain panel and the Metrics explain samples.
18. The Inbox item for a finished manual run.
19. Case detail at 390 by 844.
20. Case Manager queue focus mode (collapsed to the 44 px strip) and the empty pane.
21. Sign-in: the Remember me warning dialog, and the row unavailable with its reason.
22. The non-blocking Reinvestigate dialog and the bulk-close warning.
23. The Appearance section with the What's new switch and the read-only Branding theme line.
24. One contact sheet of the Console bug-fix surfaces at 390 and 1440: Sessions activity labels
    (B55), Settings inline errors (B51), Approvals (B36, B37), Inbox preferences (B53), Roles
    labels (B57), wizard Demo rows (B43), Data export in Demo (B49), the Appearance theme line
    (B45), the Audit reflow (B72, B79), the Help Center Latest Stable link (B54), and the Tuning
    and Cost explain lines.

Release screenshots live in `docs/assets/releases/0.2.0/`. WP17 also refreshes the docs
screenshots in `docs/assets/screenshots/`: `hero-overview-light.webp` and `hero-overview-dark.webp`
(used by `README.md` and `docs/getting-started/quickstart.md`; they show the old "Notifications"
group, the "v0.1.13 · Testing" badge, "Enable updates" off PostgreSQL and a closed case labelled
"Resolved"), and every file that shows the expanded navigation or the release badge
(`audit-log`, `dashboards-library`, `help-center`, `runbooks`, `sources`, `settings-models`,
`users-rbac`, `users-add-user`, `workspace-chat`, `case-manager`, the `install-02*` sign-in
images and `install-07-after-launch`), after copying any image a backfilled update reuses (§4.7
WP17).

### 5.4 Browser checks

The WP16 list, then the full [rel] §6 receipt on the stamped build in WP19 (routes from
`console_map.json` and the aliases, 1440 by 900 and 390 by 844, Light, Dark and System, axe serious
and critical zero, no horizontal overflow, no unexplained console errors), with the [rel] §6.4
limits stated in the receipt.

---

## 6. Documentation

### 6.1 Help Center pages

- New: `docs/releases/whats-new.md` (generated, WP07); `docs/releases/0.2.md` and `0.2.0.md`
  (WP05, WP19); `docs/analyst/explainable-numbers.md` (WP18: how to read the hover line and the
  panel, risk inputs, the decision gate, SLA, rounding, "not recorded"), with a `mkdocs.yml` nav
  line under the analyst guide.
- Changed: `docs/analyst/case-manager.md` (header, six tabs, inspector, the AI indicator, close
  during a run), `investigation.md`, `cases.md`, `collaboration.md`, `overview.md`, `analytics.md`,
  `kpi-glossary.md`; `docs/getting-started/first-run.md` (the sign-in page), `demo.md` (simulated
  spend), `install.md`, `quickstart.md`; `docs/administration/authentication.md` (forced change,
  MFA lockout, sessions after a password change, refresh honesty, SSO linking),
  `users-rbac.md` (the new read gates), `customization.md` (one theme default),
  `notifications.md` (the Communication group); `docs/concepts/deterministic-decisions.md` (the
  recorded gate, inputs recorded beside the score), `state-audit-cost.md` (the usage rate fields);
  `docs/reference/api.md` (new routes, `wait=false`, 409s, deprecations), `permissions.md`,
  `configuration.md`; `docs/operations/upgrades.md` (the repository step, the column widening,
  rollback notes); `docs/releases/channels.md`, `documentation-versions.md`, `known-limitations.md`,
  `0.1.md`, `0.1.13.md`; `docs/index.md`.

### 6.2 Repository docs

`README.md` (license, version), `INSTALL.md`, `DEPLOY.md`, `SECURITY.md`, `DEMO.md`, `.env.example`,
`COMPATIBILITY.md`, `docs/USAGE.md`, `AGENTS.md`, `docs/HANDOFF.md`, `CHANGELOG.md`, `Journal.md`,
`ROADMAP.md` (§7 items), `docs/development/testing.md`, `docs/development/ui-standard.md`.

### 6.3 Release records for 0.2.0

- `CHANGELOG.md`: the round's entries under `[Unreleased]`; at WP19 the dated `## [0.2.0]` section
  with its summary and the folded 0.1.13 correction, and a fresh `[Unreleased]`.
- `docs/releases/0.2.0.md`: the GitHub Release body ([rel] §5.2 outline; under about 60,000
  characters; no embedded images; links to What's new).
- `docs/releases/0.2.md`: the 0.2 line page.
- `docs/releases/notes/0.2.0.json` and `docs/assets/releases/0.2.0/`: What's new.
- `docs/releases/known-limitations.md`: the new limits (process-local registry, Chat as a sixth
  tab, the rollback losses of §3.7, the column widening, the v0.1.1 rehearsal result, the identity
  change).
- `docs/research/2026-11-round16/acceptance/`: the browser receipt (excluded from the Help Center
  by `exclude_docs: research/`).

### 6.4 Amendments to earlier documents

- Round 14 SPEC D3 (the Remember me hint): reversed for the row; the warning dialog is the
  disclosure (D6).
- `docs/development/ui-standard.md` "Identity surfaces" and "Identity accents": replaced (D9);
  "Queue and detail workspaces", "Case header", "Case tab bodies" and G17: rewritten for D8 and
  WP02, WP03.
- Round 15 SPEC §2.8 (five case tabs, the facts rail): superseded by D8 and the inspector.
- The registry comments that keep `GET /api/llm/models` auth-only: superseded by §2.3.
- `ROADMAP.md` section I "Re-investigation keeps person-made case state": the link fields are
  carried (B09); the remaining campaign note is closed (no case writer).
- Round 15 SPEC §8.1 "Entry bundle": one pointer sentence to the "Entry bundle" item of this
  SPEC's §8.1 (WP16), which then holds the current value; `test_docs_round12_records.py` reads
  Round 16 §8.1.
- `docs/development/ui-standard.md` "Navigation and information architecture": the Notifications
  single-page-group sentences become Communication with Inbox and What's new (WP07, D5).
- `docs/development/ui-standard.md` "Case tab bodies", the one-home rule: kept and clarified. The
  Brief lanes never repeat the header's verdict, confidence, risk, status or owner; the header
  Risk chip and the inspector's Signal meter are the sanctioned pair, because the inspector is
  the rail, not a tab (WP03).
- `AGENTS.md` and `es/indices.py`'s module docstring: the cases index joins audit and config as
  an additive bootstrap exception (the `risk_breakdown.inputs` mapping, §3.4; WP15B and WP18).
- `AGENTS.md` §5 "This is an additive 0.1.13 contract" and the other current-version sentences:
  reworded for 0.2.0 (§3.8).
- WP08's Inbox notices ([ai] §4.5 copy): the notices about an AI investigation name the
  NEEDS_HUMAN verdict "Needs human review", the case's own word, instead of "Needs a person"
  (XFCM, §8.5).

---

## 7. Not built this round (backlog, ranked by value for a free agentic SOC)

| Rank | Item | Value | Effort | Source |
|---|---|---|---|---|
| 1 | A free local-model path from install to the first verdict | high | M | [oss] R3, [be] R15 |
| 2 | One-command install, `doctor`, measured resource figures, a lite SQLite profile, a container demo and a devcontainer | high | M | [oss] R5, R15 |
| 3 | Source presets for the free stacks (Elastic Security alerts, Security Onion, OpenSearch Security Analytics, Graylog, Wazuh push, Suricata EVE, Zeek, osquery), the Wazuh Integrator push script, an inverted severity ladder, and a "free SOC stack in an afternoon" guide | high | M | [oss] R6, R10 |
| 4 | Restart-safe per-source secrets: document and forward `CONNECTOR_SECRETS` with a missing-secret banner, then opt-in sealed KV persistence after a security review | high | S then M | [oss] R4, B2, B5 |
| 5 | No-loss push: answer HTTP push before investigating, then a durable push receipt with a dead-letter ring | high | M then L | [be] R10, R11 |
| 6 | Teach the agent from a close: pending, scoped, expiring memory with origin case and usage counts, plus per-step and per-summary feedback | high | M | [comp] R8, R9 |
| 7 | Offline threat intel: MISP warninglists, public MISP feeds, TAXII 2.1 and OpenCTI, and a MISP server, into a bounded KV IOC store | high | M to L | [oss] R7 |
| 8 | Hand-off to DFIR-IRIS (and TheHive), plus a STIX 2.1 case export | high | M | [oss] R8 |
| 9 | Ask AI beside the evidence: case chat in the inspector, which brings the tabs back to five | medium to high | M to L | [cmux] R6 |
| 10 | Sigma: metadata import with DRL attribution, then a matcher, with a precompiled rule catalog first | medium to high | M then L | [oss] R9, [be] R14, R6 |
| 11 | Approval-gated response actions and a per-case Resolution Center, with a separate write credential and never model-driven | high | L | [comp] R11 |
| 12 | A read-only MCP server and scoped, revocable API keys (resolve the `ROADMAP.md` C versus G contradiction first) | medium to high | L | [comp] R12, [oss] R14, [be] R19 |
| 13 | New pull connectors: Splunk, then Microsoft Graph `alerts_v2`, then CrowdStrike | high for adoption | M each | [be] R13 |
| 14 | SQL queue projection and filter push-down (0.65 to 2.5 s per filtered view at 20,000 cases today) | medium to high | M | [be] R3 |
| 15 | A global pause and resume of AI investigations; autonomy per rule with an optional settle delay; stopping one run | medium | S to M | [comp] R10, R15, [ai] R15 |
| 16 | Field anonymization before the model, with a reversible per-investigation map | high for regulated users | M to L | [comp] R14 |
| 17 | A push-source evidence snapshot in KV, bounded and with a retention setting | medium | L | [dv] R12 |
| 18 | Observability export (Prometheus text, JSON logs, optional OTEL) and a one-command backup and restore | medium to high | S to M each | [be] R16, R17 |
| 19 | An attack storyline on campaigns; CVE context (CISA KEV, EPSS); a model leaderboard from replay; scheduled digests and ticketing; a PDF case report | medium | M each (PDF S) | [comp] R13, R16, R17, R18, [oss] R11 |
| 20 | Community runbook packs, a Cortex bridge provider, passkeys, administrator announcements in Communication | medium | M to L | [oss] R12, R13, [login] R16, [wn] R12 |
| 21 | Platform depth: versioned SQL migrations, a multi-replica leader lease (including the investigation registry, [ai] R14), cross-process signature claims, SBOM attestation | medium now, high at scale | M to L | [be] R12, R18, [rel] R16 |
| 22 | Install history and server eligibility for What's new (`release_history` KV), only if D7's creation stamp proves insufficient | low | S to M | [wn] R5 |
| 23 | Decide whether people with `sources:read` see real member event ids in the clustering diagram (reverses an earlier #9 decision) | low | S | [dv] R16 |
| 24 | Explainability follow-ups: Standup urgency terms, campaign entity links, the anomaly detection signal on anomaly-born cases | low to medium | M | [expl] R15 |
| 25 | Stretch items not taken: HTTP push answered before investigating, the audit `run_id` filter, condense on scroll | medium | S to M | [be] R10, [ai] R13, [cmux] §5.3 |

What not to copy ([comp] §5): model-written lessons placed in trusted context; autonomous response
by default; browser recording of analysts; vendor-style headline accuracy figures; per-alert pricing
logic.

---

## 8. As built

Recorded by WP18B from the package reports, their independent reviews, the Journal and the code
as built on `claude/round16` at `9a94df2` (WP16C merged). XFD then added, on `5f00529`, WP16P
(the entry trim and the post-integration items), WP17A, WP18B, WP18C, the cross-cutting review
(§8.5) and the fix packages merged by then, from their reports and reviews. XFR then added
XFCM, XFB2 and XFR itself on `f309c9c`. XFREC then added every package merged after XFR, the
acceptance pass (§8.6) and its fix packages, on `ba3fc2a` (FXF merged). The closing records
then added A11Y, the closing accessibility sweep, the second entry ratchet (§8.1) and the
verification record (§8.4), on `16ea902` (A11Y merged). WP19 lands after that and adds to it
where the placeholder below says so. Where this section and §1 to §7 disagree, this section
wins.

### 8.1 Contract resolutions

Decisions taken during the build, each recorded by the orchestrator in the Journal when it was
taken.

- **Entry bundle.** The first-paint baseline is now `PRE_REVAMP_ENTRY_BYTES = 317_962`
  (317,962 B) in `webui/src/soc/__tests__/bundle-first-paint.test.ts`, with the unchanged
  +1,024 B budget over it and the unchanged 400,000 B ceiling; this item is the one record of
  the current value. It was set twice, each time to the merged measurement with `npm run
  build:app`. First, WP16P set it to 330,068 B, as below. Then the closing records lowered it to
  the final tree `16ea902`, 317,962 B (318,008 B stamped as CI builds it), after FXF moved the
  two-factor setup card out of first paint (MfaSetupCard.tsx -10,094 B, ui/card.tsx -1,589 B,
  lib/clipboard.ts -1,146 B, ui/checkbox.tsx -902 B) and A11Y left the entry unchanged. That is
  11,118 B below the Round 15 baseline, so the room the round freed cannot be spent unseen. §3.1
  asked for one ratchet at WP16; the second follows the same rule, and the orchestrator took it
  at the closing gates. The integrated tree `9a94df2` measured 330,279 B with `npm run build:app`,
  175 B over the Round 15 budget of 330,104 B: +1,199 B over 329,080 B. Per file, through the
  source map: useEventStream.ts +2,346 (WP09's one stream per page), Login.tsx +1,404 with
  LoginAuthBackdrop.tsx -5,380, ThemeModePill.tsx -1,350 and ShineButton.tsx -436 (WP04),
  NavSidebar.tsx +958 (the AI count), router.tsx +651, investigations/count.ts +370,
  WhatsNewGate.tsx +359, Wizard.tsx +355, sources-primary.ts +311, AppShell.tsx +289, semver.ts
  +262 with upstream-release.ts -263, registry.tsx +234, theme.tsx +202, SystemUpdateControl.tsx
  +161, case-tabs.ts +93, skip-link.ts +86, main.tsx +72, App.tsx +69, +372 unmapped and +34 of
  small drift. WP16P then moved the case page's agent-step narration (`agentStepFromFrame`,
  `appendAgentStep`, `useAgentSteps`) out of the shell's event stream module into
  `lib/agentSteps.ts`, which only the lazy case activity feed imports (useEventStream.ts -461),
  and the confirm provider gained its focus return (ConfirmDialog.tsx +259, main.tsx -9). The
  result, **330,068 B**, was 36 B inside the Round 15 budget, so the baseline was first set to it:
  988 B above the Round 15 baseline, the round's measured growth at that point. `motion`, the
  Explain kit, the What's new page and dialog, the notes JSON, the agent-step narration and the
  two-factor setup card stay off the entry path (`bundle-first-paint.test.ts`). A CI build stamps
  the SHA and date, about +46 B.
- **What's new entry growth.** WP07 added 807 B to the entry against the 700 B package figure
  of §3.1 (the gate alone is 359 B, inside its 450 B). Accepted: the overrun is Vite preload
  bookkeeping for the two lazy chunks the design needs (the What's new page and the shared
  docs-url chunk), and WP04 had freed 5,544 B. The round budget is judged on the merged
  tree, not per package.
- **Merge order.** WP02 and WP03 merged before WP10, not after it (§4.8 step 10). WP03 reads the
  triage fields through WP01's types and degrades when they are absent, and WP09, WP14, WP15E
  part 2 and WP15F needed the new Case Manager in their base. The WP10 shapes and the WP11
  leftovers on the WP03 case page then went into one small integration package, WP11I.
- **WP05 split.** The WP05 part 1 builder also built the identity, license, Dependabot and
  guard work of part 2, so part 2 was only the release-notes guard in `check_version.py`, the
  `exclude_docs: releases/notes/` line with its bundle check, and the Release notes card on the
  0.2 line.
- **RealESClient reads index templates** (option one of the WP15B review): WP10 added a
  read-only `get_index_template` to `es/client.py`, so an upgraded Elasticsearch deployment
  extends the cases mapping and stores `risk_breakdown.inputs`. It also turns on the Round 14
  audit template upgrade on the shipped client, which WP10 checked is additive only, and the
  Round 15 pin `test_the_audit_upgrade_path_stays_as_it_was_on_the_real_client` now states the
  new truth. A template read that answers 403 or 404 still fails open ("unsupported"), and the
  case store then leaves `inputs` out.
- **Single sign-on role values are built-in roles for 0.2.0.** `User.role` is a `UserRole`, so a
  `default_role` or `group_role_map` value naming a custom role could never provision. WP16B
  refuses such a value with a 422 naming the field. Mapping a group to a custom role is backlog.
- **The MFA step after a spent pending token** returns to the password step, as the enrolment
  path's `expireEnrollLogin` does (WP16C).
- **The B05 guard** (an un-investigated candidate a person moved stays attach-only) applies to
  automated-scan runs only; a person's own request from the Investigate page, which is not
  forced, still runs (WP15B review).
- **Case events viewed rows** appear in `GET /api/cases/{id}/timeline` as spans labelled
  `person` and are left out of the investigation trace (WP10).
- **Whole-document case writers.** The case lock (WP08) covers the pipeline, the case action
  path and the collaboration writers; WP16B extended it to the auto-close review save, the
  precedent ratification, the analyst-policy close and the candidate rebuild. XFB then put the
  cross-source link write, threshold automation and the notifier under it, each only from its
  re-read to its save and never during a send (the B09 amendments in §2 and §4.4), which also
  let the link write leave the signature lock (§8.5).
- **POST /api/investigate** passes `trigger="manual"` and `requested_by`, so the popover names
  the person and they get the finish notice (WP16B).
- **A background job run waiting for headroom** announces itself as queued through a new
  `would_wait` read on `engine/investigation_gate.py` (WP16B).
- **Cost text in audit rows.** A viewer without `cost:view` sees "(amount hidden)" for the
  spend figure of the timeout, decision, runbook AI and budget refusal rows, in the timeline,
  the trace, the rationale, the case activity feed and chat's case rationale. The WP16B review
  narrowed the rule to those rows: tool output and every other row's text are never rewritten,
  so log evidence such as `$5000` stays as recorded (`api/cost_text.py`).
- **The Demo asset map** (WP16B item 15) was not built. A probe gave seeded host and user
  entities criticality 90; verdicts, statuses and the `decide()` agreement did not move, but 20
  of 42 historical seeded risk scores rose by about 9 points and two agent-closed cases lost
  member events to stay under the auto-close bar. It needs new Demo pins and screenshots, so it
  is backlog.
- **The chat starters timing test.** A deadline drop under heavy load is by design; WP16B raised
  the 20,000-case fixture's deadline and kept its speed bound.
- **"Older runbook".** The pre-existing labels "Runbook (before Round 14)" and "Runbook
  automation (before Round 14)" put the word Round in Console copy. WP16C replaced them in the
  Console, the audit table, `backend/app/audit/event_categories.json` and the docs. Stored data
  is shown verbatim.
- **Case Manager geometry.** `measure-case-manager.mjs` reads frame top 72, band 92, header 119
  and first content 207 (CSS pixels, the WP16C review on the seeded Demo), with one Back on a
  phone, inside the 210 px of A2 and the header's 120 px.
- **The forced password change in the tests.** WP15A's `tests/_auth_helpers.ready_user` (sign
  in, change the temporary password to the same value, sign out) serves 48 test files, not the
  43 §4.9 counted; no assertion was weakened and no application bypass was added.
- **Router count.** The orchestrator moved `AGENTS.md` and `HANDOFF.md` to 46 feature routers at
  the WP18A merge, once WP08 and WP13 were in.
- **WP18 split.** WP18A wrote the case workspace docs early (six tabs, the header, the case
  facts, the queue fold) so `test_docs_round15_records.py` turned green; WP18B writes the
  repository records and WP18C the Help Center pages.
- **The cut line (D14) was not used.** Every item it names shipped.
- **Version heading.** `CHANGELOG.md` carries `## [0.2.0] - 2026-11-25`, the date of the version
  move, with the Testing-candidate paragraph; WP19 re-dates it to the tag date.
- **A container restart** stopped every running build and review once (2026-11-25). Each
  interrupted package's uncommitted work was saved as a work-in-progress commit on its own
  branch and the builders and reviewers resumed from it; the resumed reviewers re-proved the
  earlier fixes by reverting them.
- **A second container restart** (2026-11-26) stopped the reviews of WP16P, WP17A, WP18C,
  XFDEMO, XFNUM and XFSIGN at their final full-suite gates, after their review fixes were
  committed. The orchestrator merged them and ran the full suites once on the integrated tree
  instead of once per package.
- **Contract changes from the acceptance fixes** (§8.6), each recorded by its package and
  amended where the contract is written:
  - The queue row's accessible name ends "AI investigation running" or "AI investigation
    waiting" with no elapsed time, and `aiRunAccessibleText` takes the view only (FXB; WP01,
    WP02 and WP09 amended). The row is drawn again only when its run changes, so a time in the
    name stayed at "1 second", and a name that ticks would make a focused row read itself
    again; the header chip has the clock.
  - Below a 30rem strip the header chip shows its mark with the word "AI" (FXB; WP09
    amended), not "AI working": on the 326 px phone strip "AI working" would push the status
    words below their floor and break the XFUI3 give-way order.
  - The Remember me warning dialog states no duration, at the operator's ask (FXC; D6 and WP04
    amended).
  - The sign-in column is top aligned from the small breakpoint instead of centred (FXC; WP04
    amended). Only the forced password change maps a 400 to fixed sentences; the first-admin
    step still shows the server's password rule, as `ui-standard.md` records. The account
    menu says "Sign out".
  - The Brief's AI lane is Assessment, and a lane a person settled keeps the name Decision under
    its Analyst tag (FXA1). The Decision lane and History share one mapping, `decisionWords`.
    Text that matches no known template reads as a neutral sentence, which retires the XFCM rule
    that let other text through, and a routing to a person has one phrasing, "Sent to an analyst
    by the case policy." (FXF).
  - An equal-end severity range is reworded in the Console only. `engine/correlation.py` still
    writes the range, because `tools/rag.py` copies the sentence into the precedent text, so a
    backend change would change retrieval text for new cases (FXA1).
  - The routing score is printed with two decimals and never rounded, because the gate compares
    it unrounded (FXD2), and `awaiting_reason` stores it with two decimals (FXF).
  - The Cases bulk bar wraps its actions; the Round 6 single scrollable row gave way, because
    the administrator's actions are wider than the main column at 1440 px. Entity investigation
    drops Widen lookback, because every run already searches back 365 days (FXE).
  - The startup seed of the built-in Admin stamps What's new as seen only on an installation
    whose setup is complete, so the seeded Demo Admin still sees the welcome once (FXE).
  - On an Overview range change the new figures appear at their value without counting up,
    because a count-up passes through numbers no window holds (FXD1).
  - Every new response field is additive: the usage route's `runbook` total (FXA2), the
    Standup page inputs, `ack_sample_seconds` and `ack_sample_offset`, `routing_terms` and
    `routing_weight_total` (FXD2), and `wilson_z` and the posture rate counts (FXF).

### 8.2 Per package

What each package shipped, the fixes its independent review made, and its deviations. Every
bug fix has a regression test that failed before the fix; each review re-proved them by
reverting.

- **WP15A, security and access** (`7308595`, review `303f0e8`). B01 with B70 (18 read routes
  gated, the GET coverage rule with its reviewed allowlist and "gated in body" list), B15, B16,
  B17, B18, B19, B20, B21, B22, B23, B24, B51 and B55, the standup and Models navigation
  `perm`s and a best-effort roles read on Users. Review fixes: Users keeps an account's custom
  roles when the roles read is refused; Sessions says when the activity read failed; a refused
  single sign-on change says "Only a Super admin can change single sign-on."; a Google account
  without `hd` takes its domain only from a verified email; turning MFA off for an account
  clears its lock. Deviation: the B21 docs line went into `authentication.md` and `SECURITY.md`
  (WP15A did not own `users-rbac.md`).
- **WP05, release** (part 1 `9561830`, review `a52b2b9`; part 2 `4b79c83`, review `1a203ec`).
  Version 0.2.0 and the 0.2 docs line, the fragment-keeping `/docs/0.1/` redirect stubs, the
  plan range below 0.3.0, the `ARYDESTROYER/Kavach-AgenticSOC` identity with the bootstrap
  refusals and the config repair, Apache-2.0 (the verbatim text and its copies, the package
  declarations, the image label and text), the license and release-ref guards, the Dependabot
  forward-port, B52 and B54; then the release-notes guard, the Help Center exclusion of
  `docs/releases/notes/` and the Release notes card. Review fixes: 118 doc lines that still
  named 0.1 as the running line, release-guard tests that no longer depend on the live
  `[Unreleased]`, focus return from the System update panel, and the release-preparation step
  that dates only the undated updates.
- **WP01, contracts** (`a441480`, review `8414d80`). `RiskInputs` on `RiskBreakdown`, the
  investigation registry, `EventBus.publish_many` and the `case.investigation` frame, the
  `UsageDoc` rate fields, the case events and usage pages, `Citation.case_number`, the What's
  new preference keys, `records_for_case`, `count_for_case`, `round_half_up`, the spine and
  import guards, and every Console stub with its final props. Review fix: a NaN or infinite
  asset criticality is recorded clamped, as `compute_risk` scores it.
- **WP02, Case Manager queue and frame** (`1abda6a`, review `f65c615`). No page header, the
  band's first row, the 40 px glyph and checkbox slot, a neutral risk number, `AiRunMark` in the
  status node, the `[` fold, the 340 to 520 px default width, the counted empty pane, a
  truthful shortcuts sheet and `measure-case-manager.mjs`. Review fixes: Previous and Next use
  `aria-disabled`, closing a case while folded lands on Show queue, the empty pane waits for
  the first load, and an empty AI notice adds no height.
- **WP03, case detail** (`454bea1`, review `aec5a60`). Six tabs on Alt+1 to Alt+6 with the
  legacy rewrites, the 118 px header and meta strip, the inspector, the Brief's lanes, the
  Evidence panel, the stub mounts, B27, B28 and C60. Review fixes: T and Edit tags with the
  section folded, the tag editor off screen, the `data-case-header-back` marker (247 px to
  207 px on a phone), and focus after the related-cases link. Not built: the I key and
  condense-on-scroll (backlog).
- **WP04, sign-in** (`f10b75f`, review `4dfa5ef`). The page on Console tokens, the CSS-only
  entrance, the label-only Remember me, the 300 ms spinner delay, one branding request on a
  cold load, B25 and B50, and the D9 subject removal with new contrast pairs. The entry fell by
  5,544 B (the SPEC expected about 7 KB). Review fix: focus returns to the field after a wrong
  recovery code, a refused change or a refused first-administrator setup.
- **WP06, performance** (`9961c6d`, review `727601c`). The 60 s all-time population with
  stale-while-revalidate, the decode-once review ledger, the in-process vector ranking with the
  pgvector path for very large corpora, and the `event_loop` and `case_population` health
  fields. Review fixes: a windowed population never evicts the all-time one, a cancelled shared
  read is retried, both float32 paths re-read near ties, the matrix uses single-threaded
  `einsum`.
- **WP07, What's new and Communication** (`3a5e036`, review `dc63ab1`). The schema 1 notes, the
  stdlib generator with `--check`, the three generated outputs, the Communication group, the
  page and the once-per-update welcome, the audited marker, the creation stamps on three
  account paths, the personal switch, the badge link and the docs lane step. Review fixes: "See
  all changes" under StrictMode, focus return from the reopened welcome and the lightbox, and a
  colon in prose read as a URL scheme. Deviation: the entry growth (§8.1).
- **WP15B, spine fixes** (`492705e`, review `ffcff82`). B04 to B12, B14 and B33, the cases
  mapping (`risk_breakdown.inputs` stored and never indexed, `awaiting_reason`) and
  `extend_cases_mapping`. Review fixes: the B05 guard on scan runs only (§8.1), the deferred
  query leaves out candidates a person acted on, and the mapping warning names the template.
  Residual risk: the drain read one page of `max(50, 2 x limit)` candidates; CDX1 (§8.2) removed
  it.
- **WP15C, metrics and SLA** (`a21b584`, review `805257f`). B02, B03, B26 with B58, B39, B59, B60
  and B68, and the pure `metrics.sla_case_reading` that WP10 builds on. Review fixes: two 500s
  the package introduced (a due time past the datetime range and an instant overflow), both
  now clamped.
- **WP15E, setup, settings and administration** (part 1 `fa852d0`, review `3d8eb5e`; part 2
  `959ab90`, review `b414d60`). B43 and B46, then B36, B37, B44, B45, B49, B53, B56 and B57, with
  three orchestrator additions: read-only single sign-on for anyone who is not a stored Super
  admin, the source editor's Primary switch through `canBePrimary`, and the Demo note after a
  real-source add. Review fixes: the wizard's reload message after a successful Make primary,
  and "Why it was drafted" for proposals the agent did not draft.
- **WP08, AI run tracking** (`482c455`, review `03a2638`). The registry on the app state and the
  Demo stack, `GET /api/investigations/active`, the `investigations` topic, the Reinvestigate
  `202`, `409 investigation_running` and `409 open_case_exists`, the drain skip, the finish
  notices and `case.close_replaced`, the per-case lock, `seed_users` off the event loop.
  Review fixes: a cancelled `wait=false` run frees its reservation, and the frame sent when a
  run takes its slot says triage.
- **WP09, AI run Console** (`d700fa3`, review `8b19ca5`). The investigation store (out of the
  entry behind an entry-safe count), the chip and popover, the queue mark, the band line, the
  navigation count, the non-blocking Reinvestigate dialog, the close and bulk-close notes, the
  "Investigation finished" heading and the `useEventStream` multiplexer (one EventSource per
  page). Review fixes include a retried stream switch and frames kept when newer than a read.
- **WP10, case numbers explained, backend** (`7881dc7`, review `2d50b31` and `3d4daf4`).
  `explain_risk` at the three `compute_risk` sites (B13), the recorded decision and its gate
  paired by `run_id` (B63), the triage additions, the trace kinds and bounded detail, one
  unrounded Wilson interval in `engine/stats.py`, `engine/sla_reading.py`, the forwarding totals
  and `RealESClient.get_index_template`. Review fix: exact per-call cost pairs a call with its
  own row in one direction per role.
- **WP11, the Explain kit** (`e87c2ac`, reviews `d80d438`, `b660962`, `cf2ef63`, `4a85bcc`,
  `c6b86e9`) and **WP11I**, its integration on the case page (`55573b2`, review `e2f3954`). The
  `ExplainTrigger` and `ExplainPanel`, the builders that print the contract vectors, the risk,
  decision and fact explainers, the Decision card's recorded decision, B13's Console part, B32,
  the Tuning, Cost and review explanations; then the server SLA reading, "No priority" when the
  matrix is off (D9), both auto-close conditions (D8) and the meta strip and inspector triggers.
  Review fixes include the Cost panel's provenance line, a running SLA clock kept as the line,
  and stopped clocks worded truly.
- **WP12, metrics explained** (`cbaa793`, review `d17b0cb`). `GET /api/metrics/explain`,
  `mttr_by_decider`, `mttr_lifecycle`, the agreement population, `generated_at` and
  `case_population` on all-time payloads, the KPI hover and drill-down calculation, the timing
  panels and samples sheet, the 30 s LIVE cadence, B29, B64, B66 and B67. Review fixes: true
  rank lines past 200 cases, a reachable drill-down list, singular nouns, the all-time window and
  the server read time on Analytics. Deviation: no explain slot in `KpiStrip.tsx` (the optional
  hunk was not needed).
- **WP13, case records, backend** (`c687b75`, review `c42271e`). `GET /api/cases/{id}/events`
  and `/usage`, the six ledger rate fields and `price_basis`, and the per-provider IP threat
  context. Review fixes: a registered self-hosted model reads `custom`, and an events cursor is
  one to nine ASCII digits (else `400 case_events_bad_cursor`).
- **WP14, case records, Console** (`db4a8a8`, review `2bc834d`). The events table and sheet, the
  usage popover, View all fields (`JsonTree` moved to `soc/components`), findings, the waiting
  and hold reasons, notifications, trace Details, history reasons, gradings, the threat context
  providers, B30 and B31. Review fixes include focus return to the row, the Flex tier label, the
  exact call cost and the Logs link. The [dv] §3 field checklist, each field marked Never or
  Partly there and where it can be seen now:

  | Field | Where it is visible now |
  |---|---|
  | `member_event_ids` and keys | the Evidence events table |
  | `evidence[].summary` | More on a finding |
  | `evidence[].event_ids` | Cites N events |
  | `status_reason` | the inspector's hold fact and History |
  | `status_history[].reason` | History |
  | history attach and resolution entries | History (precedent entries stay out on purpose; the Audit log and View all fields have them) |
  | feedback scores, graded verdict and origin | a grading's full record |
  | `awaiting_reason` | the waiting line and its popover |
  | `token_cost` | the usage popover, with the case chat line |
  | retrieval markers | the Why panel |
  | `notifications_sent` | `NotificationsSent` in the case facts (mounted by WP16C) |
  | `first_seen_millis` and the lifetime `knowledge_used` | View all fields |
  | `risk_breakdown.inputs` and `precedent_signal` | the risk and decision explainers, and View all fields |
  | per-call usage | `CaseUsageButton` |
  | `tool_input` and `prompt_excerpt` | trace Details |
  | per-provider enrichment | the Providers popover |

- **WP15D, Demo Mode** (`ec612e8`, review `1f9002b`). B34, B35 with B47 and B65, B41, B48 with
  B69, B61 and the B62 hunk, the seeded automation call with `fetch=`, and every seeded case
  keeping its own Demo rows. Review fix: the disagreeing seeded review never lands on a case an
  analyst confirmed.
- **WP15F, accessibility** (`1e87ff3`, review `e761b80`). B71 to B81, with the popover name guard.
  Review fixes: B77 on phones and when the library cannot be read. B81's device check is
  maintainer action M6.
- **WP15G, chat and local models** (`20e911b`, reviews `c9f846f` and `7ed7aba`). B38, B40, B42 and
  [oss] B1 and B3. Review fixes: the Models hint names the Docker host and a Compose override and
  is the field's accessible description; a streamed chat call reaches one `/v1`.
- **WP16, integration.** WP16R (`c8ab2f8`, review `4f1ba4f`): the §3.7 rollback lane plants, the
  `ui-standard.md` consolidation and the `api.md` path count (307). WP16B (`abe1f65`, reviews
  `167dcb6`, `15e4add`, `234f559`): fifteen backend items (§8.1), the Demo asset map skipped.
  WP16C (`fe60b2c`, review `122822f`): twenty-four Console items, among them the `]` and W
  shortcut rows, Reinvestigate unavailable during a run, the dimmed verdict, the run chip that
  fits the strip, the bulk Acknowledge note, one Back on a phone, the trace kit in the AI lane,
  `NotificationsSent`, the signal count link, "Older runbook", the Active risk index and SLA
  attainment explanations, and the Help Center banner and version selector. **WP16P**
  (`7a31bda`, review `9a0cb6e`): the entry trim and the ratchet (§8.1), then the
  post-integration items: the confirm dialog returns focus to the control that asked, the close
  note writes the verdict in lower case, `GET /api/audit` and a budget refusal kept in
  `Case.error` withhold spend figures without `cost:view`, the C43 sticky-column rule in
  `ui-standard.md`, the rationale truncation note, a docs test that keeps the `api.md` path
  count equal to `openapi.json`, the Agent effectiveness fold without an `act()` warning, a
  precedent candidate whose case was deleted fails and is never saved back, the header strip's
  give-way order (owner's name, then the verdict's words, then the status words) and the
  dashboards board-title wait. Review fixes: a regression test for the acknowledgement path of
  the deleted-case fix, and `PrecedentCaseGone` now reads "case <id> was deleted", since a case
  deleted after its ratification was ratified. Deviations: the baseline rose to 330,068 B
  instead of falling (§8.1), and `badges.tsx` gained an optional `wordsClassName` on
  `AiVerdictChip`.
- **WP18A, case workspace docs** (`8adb164`, review `8b59c0f`): the six-tab docs and their
  records tests, ahead of the rest of WP18.
- **WP18B, repository records** (`dd1ab4d`, review `646a3de`). The CHANGELOG Round 16 section,
  AGENTS, HANDOFF, ROADMAP section K, USAGE, testing.md, ENVIRONMENT, RUNBOOK,
  TROUBLESHOOTING, DEPLOY, README, INSTALL, SECURITY, COMPATIBILITY and DEMO, the
  `es/indices.py` docstring, the Round 14 and Round 15 SPEC amendments and this §8 at
  `9a94df2`. Review fixes: the Round 14 D3 amendment moved below its table, a new account
  starts with What's new marked seen, the CHANGELOG intro names only the mapping this round
  adds, USAGE's What's new section follows the whole Inbox section, the 0.1 history no longer
  calls 0.1.13 a live candidate, the WP04 entry saving matches its §8.2 note, and the DEMO
  navigation list names Runbooks; `test_round16_wp18b_records.py` pins each.
- **WP18C, Help Center pages** (`c58dddf`, reviews `eed4d81` and `ccbac27`). The new
  `analyst/explainable-numbers.md`, whose worked example and copied calculation were produced
  by `compute_risk` and the Console builder, and the §6.1 pages of the analyst,
  getting-started, administration, concepts, reference, operations and releases guides, with
  the knowledge corpus regenerated. Review fixes: the events table reads 50 at a time, every
  page names both grants of the case usage route, the response clock also stops at a close
  nobody answered, no page claims that every Analytics figure explains itself, an older ledger
  row keeps its stored cost, and the Allowed domains sentence; `test_docs_round16_helpcenter.py`
  reads each code fact first. Deviation: a few new passages were moved or reworded so the
  app-help retrieval and golden-set tests stay green, rather than changing the tests.
- **WP17A, What's new content** (`d97cd71`, review `4e993da`). Twelve dated updates for 0.2.0,
  newest first, with 66 highlights; the newest, `0.2.0.2026-12`, stays undated for WP19. Four
  updates the [wn] table did not list (22 Aug, 9 Sep, 11 Nov and 13 Nov) come from Testing
  merges. A new `docs/releases/notes/0.1.1.json` covers the 0.1 line (9 highlights, no
  screenshots), and eleven reused Help Center screenshots are copied into
  `docs/assets/releases/0.2.0/`. No highlight is featured yet, so the welcome shows the newest
  update's first five highlights until WP17B adds light and dark images. Review fixes: the
  case-tabs summary names the tabs the changed keys open, the 0.1.1 Case Manager line no longer
  lists pages that are not part of it, and `test_round16_release_notes_content.py` reads the tab
  triggers, the 0.1 record and every help anchor. Left: the generator's fixed intro names
  "Settings, Appearance" (WP07's file), and `explain-numbers.help` still points at the KPI
  glossary for WP17B to repoint.
- **XFB, spine and security** (`0b4cd6d`, reviews `b56b587` and `375e2c4`): the four confirmed
  backend findings and the refuted link wait (§8.5). Review fixes: the OpenAPI types
  regenerated for the standup docstring (a real `check:types` failure), the two
  `link_cross_source` call-site comments and the `CaseLocks` order note, and a policy carry test
  that cannot pass on two empty lists. Deviations: the Demo event batch passes
  `trigger="detection"` and `known_case_id`, so Demo event-batch runs show as started by event
  detection, and a WP15B spine stub gained the `case_lock` keyword.
- **XFDEMO, Demo** (`0eb619b`, review `581ed25`): the storyline from the case's own cluster
  block (`CLUSTER_CONTEXT_HEADING` and `SAMPLE_EVENTS_HEADING` in `agents/prompts.py`), and
  `DEMO_INVESTIGATION_STEP_DELAY_S = 2.0` before each model answer of a manual or job run.
  Review fix: one run's pauses stay within `DEMO_PACE_CAP_SHARE` (a quarter) of its own time
  cap, so a short cap no longer turns a paced benign run into a time-cap escalation. Deviations:
  the tests are in `test_round16_xfdemo.py`; the pause reads the private
  `agents.pipeline._CURRENT_INVESTIGATION`; the job trigger never applies today, because
  durable jobs refuse to run in Demo Mode.
- **XFNUM, numbers** (`90fc872`, review `8e24774`): the ten numbers findings (§8.5), with a
  property test that recomputes every risk step, rate row and hover line of the 77 seeded Demo
  cases and a band-edge backend test. Review fixes: percent steps written from the counts
  (129 / 167 x 100 = 77.2%), a whole-percent tile ends on a Shown step that holds, Copy
  calculation ends a worded step with "Result:", strip counts of sources and alerts no longer
  say they were counted over cases, dwell no longer claims to equal time to acknowledge,
  Average risk never says every case, and Standup SLA aging reports the 0.8 fraction its rule
  used. Deviations: fix sites in `strip.tsx`, `posture.format.ts`, `lifecycle.tsx`,
  `test_chat_golden_set.py` and `test_explain_contract.py`; three contract vectors at the band
  edges (47.5, 47.74, 21.5); `Metrics.tsx` reads `avg_risk_case_count` through a local cast.
- **XFSIGN, sign-in and clustering** (`4b20fa2`, review `8cb825c`): the three findings (§8.5);
  the entry fell by 18 B. Review fixes: the 429 sentence no longer promises a minute ("Too many
  attempts. Wait a few minutes, then try again."), because on the code step it can be a lock of
  5 to 60 minutes, and the "Use system theme" test waits for the branding. Deviations: to keep
  the entry from growing, a code-step refusal that is not a 401 reads "Sign in failed. Try
  again." and a single sign-on start failure reuses "Single sign-on failed. Try again."; the
  setup and forced-change steps show only a 400 rule; related rows are `<a href>` links through
  the router; case numbers are added in `threat_context.assemble()`.
- **XFD, docs and records** (`fe3a803` on `5f00529`, reviewed on the same branch): the docs
  findings and these records (§8.5), with `test_round16_xfd_records.py`, whose checks each
  fail on the base. Review fixes: the Demo page and the CHANGELOG name Run investigation on
  Entity investigation, not an Investigate page; the `cost:view` list names the Standup
  summary's AI cost; the audit fallback warnings include "Audit index mappings could not be
  read"; and the sign-in errors bullet of `ui-standard.md` names the setup and
  forced-change sentences.

- **XFCM, Case Manager and AI signals** (`9fd0944`, review `0399c5c`): the queue row always
  says "AI working" or "AI queued" (in a queue narrower than 30rem the status words and the
  outcome badge give way), the header chip keeps its words from a 30rem strip while the
  verdict's label, the owner's name and the SLA make room, a cut queue status word carries
  its whole value as a title, the Decision lane's sentence from the enum tokens with the raw
  record in Policy inputs, the policy's own record on a person's close, the AI investigation
  tab counting the AI's own steps, the open trace re-read on the run's frames, phase changes
  and its end, the analyst classification a later run kept in the Cases outcome note, "Needs
  human review" in the Inbox, the #9 `AiRunMark` test past its hold-off and the motion rule
  in `ui-standard.md`. Review fixes: at the 340 px default queue the severity word and its
  dot give way too, so the run's words no longer run under the owner monogram; the trace
  poll runs for the whole run, since the pipeline sends no frame while the investigator
  works; and the trace on screen stays when the Reinvestigate dialog reads the case at the
  run's end.
- **XFB2, audit log export spend** (`fbe055b`, review `436cb4b`): the `audit_export` job asks
  for the actor's live `cost:view` before the read and at every page boundary, and without it
  withholds the four spend rows' figures through `api/cost_text.py` in both formats; once
  withheld, a figure stays withheld for the rest of the file. Review fixes: an end-to-end test
  that the full application export keeps those rows as stored while the same person's audit
  log export and page hide them, and the export module docstring.
- **XFR, final follow-ups** (`50e15ea` on `f309c9c`, review `f078539`): the export menu and
  dialog say the file hides AI spend for a person without `cost:view` and no longer call JSON
  Lines records unchanged; the replay experiment's spend row (`spend_usd=`, `bound_usd=`) joins
  the narrow cost text rule for `GET /api/audit`, the record read and the export; the
  two-factor card shows a fixed sentence per status, never the server's text; the Standup
  page's empty SLA block carries the server's 0.8 at-risk share; `types.ts` declares
  `avg_risk_case_count` and the nullable `StandupResponse.cost`, and Average risk reads it
  without a local cast; the `ThreatContextPanel` comments name the Evidence tab and the
  clustering links; and the What's new generator's intro names Settings → Account →
  Appearance. Deviation: the replay job's cancel message is written to no audit row (a tripped
  replay proves it), so it stays in the job's own record, shown only to the person who ran it,
  beside the bound they set and the report's spend. Review fixes: a turn-off on an account
  whose two-factor is already off says "Two-factor is already off for this account." instead
  of calling the code wrong; the CHANGELOG and `USAGE.md` name Settings → Account →
  Appearance for the What's new switch; and the CHANGELOG says the AI run signals once, in the
  Added entry, instead of again as a Changed entry.
- **XFINT, integrated-tree test fixes** (`6f110eb` on `3242f16`, review `51628b7`): the five
  failures of the whole backend suite on the integrated tree, with no product code changed.
  The Round 13 SLA tests expect the shared reading (`metrics.sla_case_reading`: at risk from
  0.8, breached only past the target), with a test that pins a case exactly at its target as
  at risk and a check against the triage reading; a Jobs section in `docs/analyst/analytics.md`
  makes chat's help send "Kill the export job" to Analytics → Jobs, where a three-way score tie
  had sent it to Data export; and the registry test waits for the tracked background writers
  before each audit count. Review fix: the Jobs section no longer suggests that a cancelled
  export keeps a partial file. Deviation: `test_chat_golden_set.py` follows the new passage.
- **WP16X, WP16 browser checks** (`5318fa2` on `08db702`, review `326cd29`): the receipt
  `acceptance/wp16-browser-checks.md` for the nine checks of §4.6 WP16 and §5.4. Eight passed;
  check 8 failed on one axe node, the Response tab's selected phase caption at 4.22:1 in light.
  It also recorded the case header's outcome badge cut by its own item. No product code
  changed. Review fix: the receipt gives the measured stream overlap during a topic switch
  (9 to 46 ms, once 924 ms), which the handover opens on purpose, and the review's own rerun.
  Deviation: check 1 ran after the account's What's new marker was made current, because the
  measure script could not pass the welcome.
- **XFUI2, contrast and header badge** (`be6f00b` on `f309c9c`, review `f910caa`): the
  selected phase caption in foreground ink (12.36:1 light, 11.13:1 dark), with contrast-gate
  bar 6 for text on a selected fill; the outcome badge gives way whole, ends in an ellipsis
  inside its border and carries the whole outcome as its title; `measure-case-manager.mjs`
  presses Got it on the What's new welcome. Review fix: with a long operator case number the
  outcome item wraps onto a clipped second line, so the Analyst tag drops whole before the
  words shorten. Deviations: the gate gained bar 6 (`gate-contrast.mjs`, its types and
  `design-gates.test.ts`); the tag gives way at container-query widths (36rem, or 64rem beside
  the AI run chip).
- **WP17B, release screenshots** (`1058f85` on `08db702`; its review found nothing to fix):
  the §5.3 captures from the seeded Demo in light and dark, 76 WebP files at device scale 2 in
  `docs/assets/releases/0.2.0/` (the largest 219,626 B); seven featured highlights of update
  `0.2.0.2026-12` with light and dark images and a non-featured case-records image;
  `explain-numbers.help` repointed to `analyst/explainable-numbers/`; and
  `acceptance/screenshots.md`. Deviations: three §5.3 items cannot be shown in the Demo and
  were substituted (the queue band notice, "policy changed since" and the bulk-close warning);
  the contact sheet is saved at one pixel per CSS pixel; the `docs/assets/screenshots/`
  refresh was left to WP17C.
- **XFUI3, polish** (`5d8e1a7` on `7b30d8c`, review `5d835f1`): the case header's AI verdict
  gets a 5rem floor and hides below a 40rem pane, or 48rem beside the AI run chip; a case
  number longer than twelve characters ends in a middle ellipsis down to its first five and
  last six characters, with a 20-character cap, its whole value the hover title and the screen
  reader text; the give-way order is the owner's name, the verdict's words, the case number,
  then the status; the phase tab list keeps 4 px of room for the focus ring and scrolls a
  focused tab into view; the Analytics intro names its seven pages; in the knowledge aliases
  cancel expands to stop, kill, abort and abandon, and kill and abort to cancel;
  `channels.md` names the Pages source as a GitHub setting; the corpus was regenerated (1,086
  chunks). Review fixes: the default number "CASE-000046" is never cut (the floor became
  twelve characters); the Analytics layout section names the three pages that share the time
  range; abandon joined the aliases, so "Cancel a runbook run" keeps the case's runbook.
  Deviations: the verdict breakpoints moved from 36 to 40rem and from 44 to 48rem; the owner's
  shrink weight rose to 1e18 to make room for the case number's.
- **WP17C, docs screenshots** (`2a4637a` on `817bb7f`, review `b8aa699`): fifteen README,
  INSTALL and Help Center screenshots captured again in place for 0.2.0 (the Communication
  group, the v0.2.0 badge, the Brief tab, the new sign-in page and Enable updates on a fresh
  PostgreSQL install), with matching alt text and captions; the four "from 0.1.13" sentences
  removed; the 60 review-only release captures moved to `acceptance/screenshots/`, so the Help
  Center bundle went from 24,532,194 B to 18,018,912 B. It confirmed the WP17B Demo finding and
  documented it in `demo.md` (§8.3). Review fix: the create-admin and second-factor images
  were still 0.1.13 captures with the retired sign-in chrome; both were captured again, with a
  test that fails on the old bytes. Deviations: the fresh first run used a throwaway local
  PostgreSQL; two INSTALL lines the new images contradicted were corrected; the setup-wizard
  images install-03 to 06 were not captured again.
- **FXB, AI run signals** (`4072720` on `39743bd`, review `01d1ddb`): the seven ai-signals
  gaps of §8.6. The row name without an elapsed time; the word "AI" beside the run mark below
  30rem; "AI stopped" for a failed or cancelled run; a warning toast when a run replaced the
  close on screen; no finish toast while a close or status dialog's run note covers the case;
  the finished note naming the verdict ("finished with the verdict Needs human review"); and
  the end of a run said once (`announce.ts` end marks and dialog cover marks). Review fixes:
  the replaced-close warning follows the server's replaced close (a person's close made at or
  after the run was queued, never a closed case reinvestigated); the dialog note for a failed
  or cancelled run says it stopped or could not finish and that the case was not changed; a
  dialog note's said mark is never overwritten. Deviations: the row name drops the time rather
  than ticking, and the phone chip says "AI", not "AI working" (§8.1); the bulk dialog skips
  the toast but does not mark the end as said (§8.3).
- **FXA1, case page lanes, tabs, facts and history** (`ef74ad6` on `39743bd`, review
  `59198e8`): the eleven gaps. `decisionWords` in `caseActivityText.ts`, one plain wording for
  the Decision lane and History; the History decision reason, and Show more on long notes; the
  Assessment lane; the person-settled lane named Decision under its Analyst tag; the People
  lane's last status change or runbook step; equal-end severity wording; underline tab rows
  that bring the selected tab into view, with edge fades (`ui/tabs.tsx`); the Events column
  join points (44, 56 and 80rem); "Not classified yet" in the case facts; and Reopen reading
  the case first. Review fixes: a count change no longer pulls a swiped tab row back; the Noise
  reduction lineage rows use the same trigger wording; Reopen names a person's reopen ("This
  case was already reopened."); the Activity tab count is singular for one message.
  Deviations: the trigger wording changes in the Console only (§8.1); "Not classified yet" is
  set in `FactsRail.tsx`, not in `caseOutcome()`, which the Cases export also reads;
  `test_docs_round15_records.py` and `quickstart.md` follow the lane rename.
- **FXC, sign-in polish** (`c83cc6f` on `39743bd`, review `d7aa6d4`): the thirteen sign-in gaps
  and two orchestrator items. The column top aligned from the small breakpoint, with the forced
  change's errors under its fields; the required two-factor heading focused without a focus box
  (`[outline:none]`, because forced colours paint `outline-none` as a box); the required setup
  in the sign-in grammar; a wide logo at 40 px high; the forced change's trim and fixed
  sentences; alert icons on the text's centre line; the Remember me box's full focus ring;
  single sign-on names by type from the public route; 44 px phone targets; enabled submits that
  say what is missing; ghost button edges; one 16 px rhythm; "Sign out" in the neutral colour;
  and the Remember me dialog with no duration (D6). The entry was 330,928 B, +69 B, paid for by
  moving "Forgot password?" and the recovery-codes disclosure onto the shared link button.
  Review fixes: in the required setup a refused code shows under the code field, and the setup
  keeps the page's 16 px rhythm; entry 331,046 B. Deviations: the full ring is set on the
  Remember me box only; the first-admin step keeps the server's 400 rule; the optional
  first-run Secure your account step keeps the Settings card layout (§8.3).
- **FXA2, trace, usage and step records** (`faafdd6` on `39743bd`, reviews `5e405fc` and
  `45b4829`): the ten gaps. The trace leaves out `case.events_viewed`, shows its counts once
  ("N of M steps" while filtered) and uses the shared actor labels; the decision span has no
  cost basis and says code made the decision; seeded Demo cases with a ledger row carry the
  investigator's prompt, one read-only log query and the verdict on one run id; the usage route
  adds an additive `runbook` total, and the usage sheet shows Runbook AI help, each row's build
  and its price source; a confirmed runbook step names its AI draft and can show it; the seeded
  notification records use `type`. Review fixes: the price words have no closing period, so the
  cache phrase joins them; the decision step always offers its Details; a failed trace no
  longer reads "Loads when opened"; the seeded AI audit rows name their outcome at the write,
  which the audit outcome guard checks. Deviations: a 3-line hunk in `state.py` and the
  additive `CaseUsageTotals.runbook` in `models.py` and `types.ts`; no router prompt is seeded,
  because the seeded ledger records only the investigator call, and the 32 seeded cases with no
  ledger row keep no AI steps. Its one leftover, the runbook AI help prompt row read as an
  Agent step, was fixed by FXF.
- **FXD2, explainable numbers on Standup, Agent effectiveness and Team activity** (`931b036` on
  `39743bd`, review `6d2e7e8`): the eight gaps. Standup strip, risk, age, SLA total, overage and
  workload explanations from page-only report inputs (`shift_snapshot(explain=True)`; the
  model aggregate leaves them out); the outcome tiles work both windows and the change from the
  server's figures, with plain-word definitions; Team activity gains `ack_sample_seconds` and
  `ack_sample_offset`, and People active is explained; the forwarding explainer gains
  `routing_terms` and `routing_weight_total` and a two-decimal routing score, the gate
  unchanged; in `lib/explain`, percentile operands that reproduce the result, SLA Time left
  and Over by, "1 minute" and the confidence source with its run. Review fixes: the Standup
  "was" figure is the count over today's open cases created before the window, not a count
  taken when the window began; queue ages show their whole minutes and parts; a summary with
  no prior figure says "no comparable prior figure". Deviations: additive hunks in
  `shift_report.py`, `agents/standup.py`, `routes_standup.py`, `team_activity.py`,
  `routes_team.py` and `agent_improvement.py`; the calculations sit in each tile figure's
  panel, while How stays the definition; the routing score is never rounded (§8.1).
- **FXE, entity investigation, Demo chat, Cases bar and What's new** (`f03c999` on `39743bd`,
  review `4bc214d`): the six gaps. With no source named, entity investigation falls back to the
  other Demo sources or to each push source's live-tail ring, read through that source's own
  field mapping; the empty answer reads "the last 365 days" and the page drops Widen lookback;
  Demo chat matches "closed by the AI agent"; the Cases bulk bar centres on the main column,
  wraps its actions and puts the Demo note on its own line; `seed_users` stamps What's new as
  seen only once setup is complete; a long code value wraps on a phone; the page switch reads
  "Show What's new after updates". Review fixes: the push-ring read de-duplicates by event id,
  so a retried delivery counts once (it had made a case read 2 events and scored its risk from
  2); the named-source guard test uses a real, empty pull source; `investigation.md` no longer
  claims that other pull sources are searched. Deviations: the cause was the default source,
  not the field mapping the checker named; the single-row bulk bar gave way to wrapping
  (§8.1); the environment's single administrator is not stamped; pull sources other than the
  primary are not searched (§8.3).
- **FXD1, explainable numbers on the dashboards** (`dd3c81f` on `39743bd`, review `e95ed6d`):
  the nine gaps. Dashboard Explain builders (change, partition share, close share, row sum,
  quotient, Wilson lower bound); explained change chips, Human vs AI shares, the Noisiest
  rules FP rate, Auto-close health, spend per investigated case, strip lower bounds, Cost
  totals and the donut hover; muted figures under "Loading 7 days" on a range change; the SLA
  panel worded for its real population, with a link to the open breaches; the first trends
  bucket clipped to the window (56 cases over 7 days in the seeded Demo, not 57). Review
  fixes: the figures below the Overview strip also read Loading after a range change, and a
  drill-down opened meanwhile shows Loading; the Cost row sum is kept beside the server's
  separately rounded total, and the residue is stated; a total the ten listed models do not
  reach says the list is capped; Today names the UTC calendar day; a stored tuner bound the
  counts do not reproduce is called the stored bound; a count change written as a duration
  names both forms; a strip lower bound's caveat reads "The true figure can be higher."; the
  Metrics change-chip ids lost a doubled separator. Deviations: an optional `explainFigure`
  slot on `HumanVsAiCard.tsx`; the regenerated `openapi.json` and `api-types.gen.ts` for the
  trends docstring; the SLA widget also reads the all-time shift report where `cases:read` is
  granted and no row-level scope applies.
- **FXF, entry headroom and the fix-package leftovers** (`b6d223f` on `39335e5`, review
  `eb068ea`): the two-factor setup card loads through `retryingLoader` only when an enrollment
  starts, with a plain line if it cannot load, so the entry built stamped as CI builds it went
  from 331,181 B (89 B over the 331,092 B budget) to 318,008 B; `PRE_REVAMP_ENTRY_BYTES` stays
  330,068 B, and the ratchet waits for the closing gates. Leftovers: runbook AI help is a
  `runbook_ai` trace span with its own Runbook filter and the exact cost of its own ledger row;
  the Brief People row marks a close an AI run replaced; one routing phrasing in
  `decisionWords`; the Branding preview logo uses the sign-in classes; `rankLineOverRun` uses
  `interpolationOperands`; `awaiting_reason` keeps two decimals, the gate unchanged; explain
  panels on the Agent effectiveness comparison figures, a person's median time to acknowledge
  and the Standup action item and sign-off counts; window words through
  `case_cluster.window_words`; the additive `wilson_z` and posture rate counts; a
  whole-percent share panel ends on the shown figure; and the `ui-standard.md` "Case tab
  bodies" and the `USAGE.md` Remember me sentence. Review fixes: the seven trace filters wrap
  inside their row on a phone; the Standup sign-off explanation names the shift in words; the
  People row reads a `set_status` move to Resolved as a close; a mount test for the Agent
  effectiveness explanations. The stamped entry stayed 318,008 B. Deviations: an optional
  `countExplain` prop on `design-system/panel.tsx`, and additive hunks in `engine/metrics.py`,
  `lib/explain/builders.ts`, `ComparisonMetric.tsx` and `routes.py`.
- **WP17D, release tracker screenshots** (`2c147cc` on `39335e5`, review `0707b0a`): 26
  highlights gained light and dark figures, among them the fourteen the acceptance pass named,
  so Communication, What's new shows 44 figures for 0.2.0, up from 18; seven images of update
  `0.2.0.2026-12` (ai-working, case-workspace, case-tabs, explain-numbers, case-records,
  sign-in and whats-new) and `docs/assets/screenshots/case-manager.webp` were captured again
  under the same name and size; 22 highlights stay text only, each with its reason in
  `acceptance/screenshots.md`; `test_round16_wp17d_records.py` holds the figure-or-reason rule.
  Review fixes: chat-titles was captured again so the whole first question shows; the README
  and quickstart Case Manager screenshot was captured again with the All queue and no search;
  the data-export alt text says the button is unavailable in Demo Mode. The Help Center bundle
  is 22,128,003 B in 333 files. Deviations: twelve visible highlights beyond the fourteen got
  figures; the Brief captures use the auto-closed CASE-000040, which keeps FXF's routing
  sentence out of them.
- **A11Y, closing accessibility and phone sweep** (`a34c056` on `ba3fc2a`, review `5e5fb08`):
  axe-core 4.12.1, read from disk with its default rules, on 75 surfaces of the seeded Demo (the
  navigation pages, the 31 Settings sections, the What's new welcome, the six case tabs, the
  case facts inspector, the risk Explain panel, the usage sheet, the close and Reinvestigate
  dialogs, and the AI run popover and the close dialog during a real Reinvestigate run) in light
  and dark at 1440 by 900 and 390 by 844, plus a scrolled pass with content under the top bar.
  Before: 2 serious runs in every combination. After: none, with no sideways scroll at 390, no
  theme mismatch and no console error. Fixes, each with a regression test that failed first: a
  disabled `NumberField` draws from the muted tokens instead of `opacity-50` (its unit read
  2.18:1); the usage sheet's call list is a focusable region named "AI calls" while it scrolls;
  `.glass-surface` and `.material-surface` point the seven `--<axis>-text` tints at
  `--panel-<axis>-text` (the top bar chips read 4.49:1 with content scrolled beneath); and
  Sessions & activity shows a plain sentence per known action, never the raw audit detail. The
  review re-checked the four fixes live and opened the 13 in-page tabs per combination that the
  sweep did not open. It found three more serious findings, all already on the base tree, each
  fixed with a regression test that failed first: the Sessions & activity Activity table uses a
  fixed layout (Where 30%, When 6rem) instead of scrolling with nothing focusable at 390; the
  Metrics percentile table passes `scrollLabel`; and the MITRE heatmap chip is
  `bg-background/90` in every engine (its muted count read 3.12:1 in dark and 3.54:1 in light
  under the 70% fill). Left, each a change across several pages or a shared primitive:
  `empty-table-header` (minor, 7 tables), `heading-order` from `AlertTitle`'s `h5` (moderate, 3
  places), and `region` on hover content opened by scrolling (moderate). The entry stays
  318,008 B stamped. Deviations: the scrolled pass, which the brief did not ask for; the
  material rule in `theme.css`, outside its §4.10 hunks; every disabled number field now shows
  the muted fill; and the review's one-line fixes in `Metrics.tsx` (WP12's) and
  `MitreHeatmap.tsx`. Receipt: `acceptance/a11y-closing-sweep.md`.

- **CDX1, the deferred drain past a source outage** (PR #144 review, Codex P2; `bac2a0b` on
  `f2d5524`, review `d86e2b5`). `list_deferred_candidates` takes an additive `after` marker and
  returns a `DeferredCandidates` page (a list) carrying `next_after`: a search_after keyset on
  created_at and case_id on Elasticsearch, the same keyset in SQL, and the OPEN-listing offset in
  the base default. `PollerManager._drain_deferred` reads up to `DRAIN_PAGES_PER_TICK` = 4 pages a
  tick, each max(50, 2 x limit) rows and at most `DRAIN_PAGE_MAX` = 1,000. A tick that reads all
  four without filling its allowance keeps `_drain_resume_after` in process memory for the next
  tick; a tick that fills it, or reaches the end of the queue, sends the next tick back to the
  head, so healthy candidates still drain oldest first. A store whose answer carries no marker
  keeps the old single page; a failed continuation clears the marker; a seen set stops a
  candidate being drained twice in a tick. Regression: `test_round16_cdx1_deferred_drain.py` (11
  tests, 4 failing before the fix); the review added 4 coverage tests (SQL resume across ticks,
  oldest-first drain while drained rows leave the queue, the base default, the 1,000-row cap).
  Left: a long outage costs more per tick (§8.3); the in-memory fake Elasticsearch cannot break
  created_at ties on case_id, so the tests use distinct creation times.
- **CDX2, case events behind copies of an id** (PR #144 review, Codex P2; `46587c6` on
  `f2d5524`, review `08ec2ac`). `ElasticConnector.fetch_by_keys`, an optional connector read that
  OpenSearch and Wazuh inherit, matches each index-qualified key on `_index` and `_id` together
  over the source's data view, on the read-only client (#1). `routes_case_events` uses it for
  qualified members and keeps `fetch_by_ids` for bare legacy members and for sources without it,
  in a separate read; the size bound, timeout, reason codes, paging, cursor, audit row and
  response model are unchanged. Regression: `test_round16_cdx2_case_events_copies.py` (a member
  in the third index with the same id read `aged_out` before the fix); the review added a guard
  that a member key naming an index outside the data view reads nothing. Left: reinvestigation
  still reads member events by bare id (§8.3).
- **WP19, the frozen release preparation** (`963cec4` on `4e32d29`, with its receipts and these
  lines in the commit after it; reviewed in `f6a1fe5`, whose receipt and record follow it). CHANGELOG: the `[Unreleased]` notes move
  under `## [0.2.0] - 2026-11-27` with a summary paragraph (compatibility, upgrade steps, the
  rollback boundary, protocol, plan and state schema 1 with the frozen Compose base unchanged);
  the 0.1.13 snapshot body becomes "Legacy bootstrap correction", its boundary rewritten for
  what 0.2.0 changes, and the snapshot heading keeps the one pointer line; a fresh
  `[Unreleased]` reads "No changes yet.". The What's new notes are released and dated
  2026-11-27, update ids unchanged, and the generated notes regenerated.
  `docs/releases/0.2.0.md` is the release body (about 26,400 characters, the seven markers, no
  images). `upgrades.md`, `known-limitations.md`, `channels.md`,
  `documentation-versions.md` and `INSTALL.md` carry the measured widening, the v0.1.1 rollback
  result and the default branch still being Testing; the corpus was regenerated (1,132
  chunks). The tag date rule: if the tag is not created on 2026-11-27, a follow-up change
  re-dates the CHANGELOG heading, the notes and their newest update and the release page's
  intended tag date before the tag, and regenerates the release notes and the knowledge
  corpus. `check_version.py` only requires the heading and the notes to carry the same date;
  no gate compares them with the tag date, so checklist step 4 keeps them true. B4: the `audit.id` widening measured on
  PostgreSQL 16.15 at 1, 5 and 10 million rows (4.9 and 4.1 s, 25.0 s, 44.3 s; 7 to 8 s per
  GB), so the plan keeps its 300 s backend timeout and `release.yml` is unchanged. B5: the
  v0.1.1 rollback rehearsed from source in field order, twice (37 of 38 and 32 of 33 checks):
  v0.1.1 runs healthy on 0.2.0 data, reads and writes cases, audit and accounts, and 0.2.0
  returns healthy; v0.1.1's graceful stop and settings save drop the settings it does not
  model, now a documented limitation. Browser receipt: the stamped Stable build on `vite
  preview` against the seeded Demo reads "v0.2.0 · Stable" with the Console and backend builds
  in agreement; 568 loads (71 routes, two viewports, four themes) found no unexplained error,
  failed request, overflow, blank page or serious axe finding, and 19 interaction checks
  passed. Regression:
  `test_round16_wp19_records.py` (7 tests); `test_round16_xfrec_records.py` now expects this
  line instead of its placeholder. Left: maintainer actions M1 to M7, among them M5
  (the image-level v0.1.1 rollback and the canonical bootstrap on a Docker host); the nginx
  proxy, the Release update supervisor paths, first-run setup on an empty backend, SSO and
  browsers other than Chromium were not exercised. Deviations: B5 rehearsed from source rather
  than only recorded as M5; `--depth 1` left the bootstrap clone (INSTALL.md's full-clone rule);
  the default-branch sentences of four pages; the release page worded so the Help Center's
  golden questions keep their pages. Receipts: `acceptance/release-postgres-receipt.md` and
  `acceptance/release-browser-receipt.md`. The review checked the timings and the rehearsal
  against their raw results, PR #144's CI run and lanes, the default branch through the
  GitHub API, and `check_version.py` as the branch, `main`, the tag and a pull request into
  `main`, then corrected four records, each with a regression test in
  `test_round16_wp19_records.py` that failed before it: the CHANGELOG summary's rollback
  boundary now names the v0.1.1 settings reset; the release page says the 2 audit skips are
  the SQL-store run of Elasticsearch-only tests, which no CI lane runs; the large-table
  pre-step in `upgrades.md` stops the backend first; and seven Help Center pages no longer say
  `main` is already the default branch. It rebuilt the Console stamped Stable with
  `f6a1fe5` and recorded a 19-check review pass in the browser receipt (identity, the What's
  new welcome by keyboard, the What's new page in both themes at both widths, the corrected
  Help Center pages, and the first-run setup on an empty backend).
- **RPR, the review of the release preparation pull request** (#148 at `ac9c698`, fixed in
  the commit after it). Four lenses (the release gates, factual claims, repository rules and
  operator instructions) read the whole diff, and two refuters checked each finding; 12 of 16
  findings held, 7 distinct defects, all in records. Fixed: the Operator bootstrap cloned
  into a new directory with no `.env`, so the bootstrap refused at its first check; it now
  runs in the deployment's own checkout, as 0.1.12's did, and warns never to create a new
  `.env` from `.env.example`. The M5 image-level rollback named the source lane command,
  which cannot pass against v0.1.1; the page now gives the image-level steps (the update
  panel's post-success **Roll back**) and says what the lane is. The v0.1.1 settings reset
  also drops `sources[].severity_scale_max` and `suppression_rules[].approval_proposal_id`,
  found by comparing the two settings models field by field. "Maintainer actions before the
  tag" listed M2, M4 and M5, which come at or after the tag; the section now orders them. The
  tag-slip rule now names every date and both generators. The PostgreSQL receipt's
  byte-identity line now excepts the regenerated corpus. `AGENTS.md` and `CONTRIBUTING.md` no
  longer say `main` is the default branch. Also: the release page's large-table pre-step says
  to start the backend again. A second review of the fix (two lenses, two refuters each; 9 of
  17 findings held) found that the in-place bootstrap still failed for the checkout v0.1.1's
  install guide made (`git clone --branch v0.1.1 --depth 1`, which has no `origin/main`), so
  the block now runs `git remote set-branches origin '*'` and an unshallow fetch, simulated
  on a shallow and a full checkout; that v0.1.1 published no images, so M5 builds it from its
  tag; that untracked backups make the bootstrap refuse, so backups go outside the checkout;
  that the dress rehearsal names its own repository; and that checklist step 4 repeated the
  intended date. Regression: `test_round16_wp19_records.py` gained five tests (the
  bootstrap's `.env` and `origin/main`, the M5 steps, the two settings keys, the
  maintainer-action order, and the tag-slip rule's dates and generators), and its
  default-branch scan now covers `AGENTS.md` and `CONTRIBUTING.md`; the receipt's identity
  line and the large-table pre-step have no test.
- **PTD, the pre-tag change** (after #148 merged as `ec35ae6` and the promotion #149 merged
  into `main` as `55ffc8f`, whose tree equals `Testing`'s). The tag was not created on
  2026-11-27, so the CHANGELOG `[0.2.0]` heading, the notes date, the newest update's date
  and the release page's intended tag date move to 2026-11-30, and both generators ran
  again; update ids are unchanged. It also fixes the one finding of the automated review of
  #149: on a case's Response tab, a runbook read that started before a step update or Start
  runbook could answer late and replace the newer state until the next refresh (the write's
  `case.runbook` frame was skipped as not newer than the merged answer). `useCaseRunbooks`
  now counts the write answers it merges, and a read that was in flight across one is made
  again; a read that starts after the answer arrived sees the write and every other change.
  The server already refused a stale step write with `409 runbook_conflict`, so no work was
  lost. A first version kept the shown state whenever a read's case revision was older; an
  independent review (three lenses, two refuters per finding) showed it could hide another
  runbook's or task's change made in the meantime, because a write's answer carries one run
  but the whole case's revision, and that after a Demo re-seed (a new store, so the revision
  restarts) it never took a read again. Regression: `useCaseRunbooks.stale-read.test.tsx`
  (five tests: a completed step, a newly attached run, another run's change, a lower
  revision after a re-seed, and the same or a newer revision; three fail on the original
  hook and four on the first version). The review also found the Journal's #149 entry
  missing the main push run's second red lane (an intermittent Vitest failure) and three
  date-bound test failures, two of them older than this change: one chat golden test's
  fixed range (2026-08-01 to 2026-09-30) fell outside the 60-day seeded Demo history at the
  end of November, so it now runs 55 to 3 days back; the T15 figure checker read a signed
  change ("+50%") as the true-positive rate on about the 4th and 5th of a month, so a signed
  number no longer names a figure; and the users question asked over "this quarter", which
  early in a quarter holds only a few weeks, so it now asks over 90 days. Checking those
  fixes with the clock pinned to 1 April 2027 found a product bug: the Demo planner wrote
  March as "Mar" but did not read "mar" back as a month, so every March date in its own
  suggestions lost its window; "mar" is now in its month word, with a round-trip test for
  every short month. The second red lane on `main` (55ffc8f), "folds Not applicable, Blocked
  and Assign into More on a phone" in `run-regressions.test.tsx`, was a product focus bug:
  `PhaseTabs` moved focus to a revealed step on an animation frame it never cancelled,
  searching the whole document, so a reveal from the test before (a stale save) could land
  inside the next test after More had focus and before Enter. The frame is now cancelled
  when the panel goes; with frames delayed 40 ms the case failed 30 of 30 runs before and 0
  of 30 after, and a new test ("moves no focus once the panel that asked to open a step is
  gone") fails without the fix.
- **PTD2, the second re-date** (after #151 merged into `Testing` as `c35648e` and the
  promotion #152 merged into `main` as `a012bbf`, whose tree equals `Testing`'s and whose push
  aggregate passed). The tag was not created on 2026-11-30, so the same four dates move to
  2026-12-02 and both generators ran again; update ids are unchanged. The release browser
  matrix was repeated on a Stable-stamped build of `a012bbf`
  (`acceptance/release-browser-receipt.md`, "Release candidate pass"). Its pull request's
  strict Console lane then failed with every test passing: from 2026-12-01 browserslist
  printed its "caniuse-lite is 6 months old" notice on stderr (the locked data's newest
  browser release was 2026-06-04), which the zero-stderr contract rejects on any tree. The
  lockfile's `caniuse-lite` moved from 1.0.30001799 to 1.0.30001829 with `npm update
  caniuse-lite` (no `package.json` change, no new dependency), and `testing.md` now says how
  to refresh it.

### 8.3 Known limitations

- **One backend process.** The investigation registry, the investigation gate, the pending
  sign-in token map (capped at 10,000 entries) and the realtime bus are process local, and the
  route says `process_local: true`. On several replicas only the per-account second-factor lock
  is shared; a spent token evicted from the map could be tried again within its 5-minute life,
  and the per-account counter stays the durable bound.
- **Push sources.** Correlation on a push source looks back over the last 500 events that
  source delivered, held in memory and lost on restart, so a rule with a long window on a busy
  push source sees at most those events. A push-source case's events answer
  `push_source_not_retrievable` even while that ring still holds them; an evidence snapshot is
  backlog ([dv] R12).
- **Recorded inputs and decisions start now.** A case scored before 0.2.0 reads "not recorded"
  and its calculation uses today's weights; a case decided before 0.2.0 shows a decision
  re-derived with today's policy. On Elasticsearch, a template read that answers 403 or 404
  leaves the inputs out.
- **Rolling back.** The previous release drops the new fields when it rewrites a document:
  recorded risk inputs (the case then reads "not recorded") and MFA lockout counters are lost;
  ledger rates and What's new markers are kept (proved by the rollback lane). The route gating
  and the server-side forced password change revert; the lane runs with sign-in off, so these
  two are documented, not proved.
- **Chat is the sixth case tab** until it moves into the inspector (§7 rank 9).
- **Single sign-on.** A provider saved before 0.2.0 with a custom role value stays stored; the
  guard checks only providers that are added or changed.
- **The deferred drain during a source outage.** Since CDX1 the drain reads past candidates that
  cannot be rebuilt, up to four pages a tick, and the next tick resumes after them; candidates a
  person owns never count toward it. Each failed rebuild still costs that source's connect
  timeout while the poll lock is held, so a long outage slows each tick (up to 200 failing
  attempts at the default cap, against 50 before). The resume point is kept in process memory
  and starts again at the head after a restart.
- **A copied event id in a reinvestigation.** The Evidence tab reads each event by index and id
  (CDX2), but rebuilding a case's evidence for a reinvestigation (`cluster_for_case`) and the
  investigate route still read member events by bare id, with a size of the member count. Where
  the same id exists in other indices of the data view, a copy can stand in for the case's own
  event in that run's evidence.
- **Demo Mode.** Without a Demo asset map, honest seeded risk tops out near 50 for IP cases and
  near 30 for user and host cases, and severity comes from each case's own events, so the queue
  shows pairs such as "Critical, Risk 17". Bulk actions are off in Demo, so the bulk-close AI
  note cannot be shown there. A paced manual run's popover does not advance step by step:
  Triage and Specialist tick at once, the run sits on Looking up evidence, and Verdict and
  Deciding pass in its last instant, because every Demo model call falls in the evidence phase.
  Durable jobs refuse to run in Demo Mode, so only Reinvestigate and Entity investigation's
  Run investigation (both `trigger="manual"`) are paced. The Demo runs without the
  investigation gate, so "AI queued", the slot line and the queue band notice never show
  there. A Settings change to the auto-close policy moves the Brief's Decision lane sentence,
  which reads the stored settings, but not the Demo's decision, which uses the Demo's own
  policy (`execution_prefs`), so the two disagree until the change is undone. Seeded decisions
  carry no recorded gate, so their explanations use today's thresholds until a case is
  reinvestigated.
- **What's new with sign-in off** is per installation: every caller shares the `default`
  preferences bucket. The welcome can open over the What's new page itself after the badge
  link; that is harmless.
- **No run state on the case document.** `GET /api/cases/{id}` carries no investigation key; the
  Console reads run state from `GET /api/investigations/active` and the frames.
- **Not built:** the I key and condense-on-scroll on the case page, the audit `run_id` filter and
  deep link ([ai] R13), stopping one run and a global pause ([ai] R15, §7 rank 15).
- **Latent:** `llm/batch.py` joins `/v1/...` onto its base URL the same way the chat client did
  before [oss] B1; it cannot fail today, because the Batch provider only gets the default host.
- **B81** is verified in Chromium with a coarse-pointer touch context; an iOS device check is
  maintainer action M6.
- **Explanations with no arithmetic.** Average risk shows the mean and the case count but no
  sum, because the server does not return the sum. The Detection board's Events per minute
  prints no arithmetic. The noise flow's Detailed "Reduced by" figure is withheld while its
  counters cover only part of the window, as in a fresh seeded Demo.
- **The admin data export** (`data_export:export`) keeps a budget refusal's figure in
  `Case.error` as stored: it is an administrator backup.
- **A failed re-read.** `attach_cluster` saves its earlier copy when its re-read under the case
  lock fails or finds nothing, so a link written just before can be lost. It is the fallback
  WP08 accepted for a person's close, and it needs a store read failure.
- **The header strip.** On a very narrow strip the owner's name can shrink to one letter before
  the verdict gives way, by the give-way order.
- **Lineage rows.** The Noise Reduction lineage view's cross-source related rows still carry no
  case number.
- **Queue status words.** At the default 340 px queue the status words in a row can be cut
  short; the whole word shows on hover, in the row's accessible name and in the case header.
- **Search matches hidden spend.** A person without `cost:view` can still search
  `GET /api/audit`, or an audit log export, by free text such as a cost figure, so a matching
  row shows that the hidden figure exists.
- **Entity investigation** with no source named searches the primary pull source, then the
  other Demo sources or the push sources' live tails; other enabled pull sources are not
  searched. The first source with any match builds the case, even when a later source matches
  in a narrower window.
- **The end of a run in the bulk dialogs.** A bulk close or status dialog skips the finish toast
  for the case on screen, but its note ("The AI investigations on the selected cases
  finished.") does not mark the run's end as said, so the header chip says that case's end
  too.
- **Two-factor setup.** The optional first-run Secure your account step keeps the Settings card
  layout: the QR code beside the text, a cut-off secret and a 36 px code field. In the required
  setup on the sign-in page, the recovery-codes checkbox and the Copy, Copy all and Download
  buttons are under 44 px on a phone. A generic OIDC provider with no display name shows its id
  on its button.
- **Months in a lookback.** `utils.relative_to_millis` lowercases its unit, so a non-default
  lookback written with `M` (months), such as `now-1M`, is queried as minutes, while
  `case_cluster.window_words` words it as a month. The default and the widening windows
  (`now-24h`, `now-7d`, `now-30d`, `now-365d`) agree.
- **Stored trigger sentences.** Chat answers and the knowledge text show a trigger sentence as
  stored, with an equal-end severity range; only the Console reads it as one value.
- **More explanations with no worked figure.** The auto-close review module's medians and the
  review medians on Agent effectiveness print no worked median, and the forwarding
  explanation's sentences still name the feed setting `severity_floor` as the engine spells it.
- **The case facts at 1440 px.** With the navigation expanded, the acceptance pass measured the
  detail pane at 819 px, 13 px short of the 52rem the case facts column needs, so the facts
  open as a sheet until the navigation is collapsed or the queue folded.
- **Three accessibility findings.** The closing sweep (A11Y, §8.2) left `empty-table-header`
  (minor) on the row-action column of seven tables (Intelligence, Knowledge, Models, Sessions &
  activity, Users, Roles and the administrator's sessions), `heading-order` (moderate) from
  `AlertTitle`'s `h5` in three places (Settings, Demo; the Reinvestigate dialog; the close
  dialog while a run works), and `region` (moderate) on hover content that a scroll opens in a
  portal outside the landmarks. Each needs a change across several pages or a shared primitive.

### 8.4 Verification record

The closing gate figures are recorded after every package, the acceptance pass and its fix
packages, A11Y and the closing records of §8.1 and §8.2 were merged; the per-package figures are
in §8.2.

- Closing gates on the integrated tree `6f8a7d2` (A11Y merged, the A11Y lines and the second
  entry ratchet written), run once and in CI's order. The later closing record commits change
  docs and record tests only; their records, docs and knowledge modules were run again.
  - Backend `pytest -q`, with the sandbox's proxy and AWS variables unset as CI runs: 14,038
    tests, 14,009 passed, 29 skipped and 0 failed. The 29 are 27 PostgreSQL-only tests, which
    run in the PostgreSQL lane, and 2 audit tests of point-in-time snapshots, which exist on
    Elasticsearch only. With those variables set, the 5 sandbox-only environment tests fail as
    in Round 15 (the A11Y review's full run: 13,986 passed, 29 skipped, 5 failed).
  - Fatal ruff (`E9,F63,F7,F82` over `backend/app`, `backend/tests`, `updater` and `scripts`):
    clean.
  - Webui `npm run test:strict` without a build, as CI runs it: 786 files, 9,955 passed, 19
    skipped (the cases that need `dist/`), zero stderr.
  - `npm run lint -- --max-warnings=0`: 0 errors, 0 warnings. `npm run typecheck`: clean.
    `npm run gates`: pass. `npm run check:types`: no drift.
  - `npm run build` (Help Center and app) with the release channel, a 40-character SHA and the
    date stamped, as CI builds it: clean, 3,622 modules. Entry chunk 318,008 B (317,962 B with
    `build:app`), inside the 317,962 + 1,024 B budget and under the 400,000 B ceiling;
    `bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1`: 30 passed.
  - `npm run docs:check`, `scripts/check_docs.py` (90 public pages),
    `scripts/build_app_knowledge.py --check` (1,105 chunks, 1,106 after the A11Y limitations
    were added to the Help Center), `scripts/build_release_notes.py --check` (2 releases, newest
    update `0.2.0.2026-12`), `scripts/check_version.py` (app 0.2.0, docs 0.2) and
    `scripts/check_ci_contract.py` (3 workflows, 3 shipping Dockerfiles): pass.
  - `decide()` in `backend/app/engine/case_manager.py` is byte-identical to `3cfd5c0`, the Round
    15 merge, and matches the digest that `test_round16_spine_guards.py` pins; `engine/risk.py`
    and `engine/signatures.py` are byte-identical to `3cfd5c0`.
- CI on the pull request head `f2d5524`: the fail-closed CI passed aggregate and every lane
  succeeded, among them the PostgreSQL and Redis acceptance, the rollback acceptance and the three
  release image builds that cannot run in the sandbox.
- The two review fixes CDX1 and CDX2 (§8.2) change backend code, so the backend gates ran again on
  `fc37505` (both merged, their records written): `pytest -q` with the proxy and AWS variables
  unset, 14,072 tests, 14,043 passed, 29 skipped and 0 failed; fatal ruff 0.12.5 clean;
  `check:types` no drift; `check_version` and `build_app_knowledge --check` (1,107 chunks) pass.
  No Console file changed, so the Console gates above stand.
- The release preparation WP19 (`963cec4`, records and generated artifacts only; its receipts
  and §8.2 line in the commit after it) ran the [rel] §5.4 gates: `check_version.py` on the
  branch, with `TLSOC_SOURCE_REF=refs/tags/v0.2.0 TLSOC_RELEASE_CHANNEL=stable`, as `main`
  Stable and as a pull request into `main`; `check_ci_contract.py` (3 workflows, 3 shipping
  Dockerfiles) and its 75 unit tests; `check_docs.py` (90 public pages);
  `build_app_knowledge.py --check` (1,132 chunks); `build_release_notes.py --check`; 26 records,
  docs, knowledge and version modules, every `test_round16_*records*.py` among them, 865
  passed on the final tree; fatal ruff clean; `typecheck`, `lint` (0 warnings), `gates` and `check:types` (no
  drift); `npm run build` stamped Stable with the commit's SHA, 3,622 modules, entry 318,012 B
  inside the 318,986 B budget; `docs:check` with the same stamps; `bundle-first-paint.test.ts`
  with `REQUIRE_DIST_BUILD=1`, 30 passed; `npm run test:strict` with the stamped `dist/` in
  place (the regenerated notes are Console data), 786 files, 9,972 passed, 1 skipped, zero
  stderr; the updater unit tests (104);
  `bash -n` on `bootstrap-updater.sh`, `run-demo.sh` and `agentic-soc-compose.sh`; the rollback
  lane tests (31); and the frozen Compose base hash. The full backend suite was not run again:
  no backend code changed, only the knowledge corpus, which its modules cover.
- The WP19 review (`f6a1fe5` and the receipt commit after it) ran the package gates on its
  tree: the whole backend suite with the proxy and AWS variables unset, 14,054 passed, 29
  skipped, 0 failed, with the one test that reads this line deselected and then run with the
  records modules once the line existed; 22 records, docs, knowledge and version modules, 760
  passed on the final tree; fatal ruff 0.16.9 clean; `check_version.py` as the branch, the tag
  (`TLSOC_SOURCE_REF=refs/tags/v0.2.0 TLSOC_RELEASE_CHANNEL=stable`), `main` and a pull request
  into `main`; `check_ci_contract.py` and its 75 unit tests; `check_docs.py` (90 public pages);
  `build_app_knowledge.py --check` (1,132 chunks); `build_release_notes.py --check`;
  `typecheck`, `lint`, `gates` and `check:types` (no drift); `npm run build` stamped Stable
  with `f6a1fe5`, 3,622 modules, entry 318,012 B; `docs:check` with the same stamps; `npm run
  test:strict` with that `dist/` in place, 786 files, 9,972 passed, 1 skipped; the updater
  unit tests (104); `bash -n` on the three shell entry points; the rollback lane tests (31);
  and the frozen Compose base hash.

### 8.5 Cross-cutting review

After WP16C merged, seven reviewers read the integrated tree at `9a94df2`, one dimension each:
the spine (backend correctness, #3 and #4), security (access, untrusted data and Demo), numbers
(every number explainable and correct), the Console UI against `ui-standard.md` (light and dark,
desktop and phone), tests (whether each test proves what it claims), flows (whole paths in the
seeded Demo) and docs. They raised 50 findings. 4 duplicated others and were merged first, so an
independent skeptic judged 46 against the code, the SPEC and a live seeded Demo: 40 were
confirmed and 6 were refuted. By dimension, judged and confirmed: spine 4 and 3, security 3 and
1, numbers 8 and 7, UI 11 and 10, tests 1 and 1, flows 7 and 7, docs 12 and 11.

The six refuted findings, and why:

- **The link write waits for a run** (spine). The wait was real: the cross-source link write
  took the signature lock, which a run holds for its whole life. The skeptic judged it the
  design the B09 contract asked for, with no correctness cost (the poll cursor is saved after
  the link pass and nothing can deadlock), and the proposed move unsafe while automation saved
  the whole case without the case lock. It was changed anyway once XFB put automation and the
  notifier under the case lock, which made the move safe (the B09 amendments).
- **The requester's name in case history** (security). D10 covers the AI run indicator: the
  frame never carries a name and the route adds it only for `users:manage`. The trace, timeline
  and activity rows that name who asked for a reinvestigation predate this round (the Round 15
  attribution fix), and every other case row names people the same way.
- **The Demo source guard through `PUT /api/settings`** (security). The B43 guard covers the
  three source routes the SPEC names. A whole-settings write needs `settings:manage`, the Console
  never sends `sources` there, and the same state is reachable through allowed paths, so no
  boundary is crossed.
- **The SLA overdue rounding** (numbers). B32 floors only the "due in" line so it never claims
  more time than remains; the overdue amount keeps nearest rounding, a recorded B32 decision,
  and the hover gives the exact figures.
- **The verdict word** (UI). "Needs a person" in the Inbox notice and "Needs human review" on
  the case are both existing Console words for the verdict, and the Inbox copy is the [ai] §4.5
  text. Judged polish, it was done anyway in XFCM.
- **The word Round in operator docs** (docs). The ban covers Console copy and What's new titles.
  Operator and repository docs use "Round N" as an established convention, and a records test
  requires it.

Six fix packages took the confirmed findings and the two refuted ones done anyway, and two more
took what their reviews left (XFB2 and XFR). Each fix ships with a regression test that failed
before it, and each package was reviewed independently (§8.2):

- **XFB, spine and security.** The cross-source link write, threshold automation and the
  notifier re-read and save under the case lock, so none of them undoes a person's close; the
  link write leaves the signature lock (the refuted wait). Event detection re-entry passes
  `known_case_id`, so a close while its run waits for a slot makes no second case. The
  analyst-policy close keeps the links and `notifications_sent`. `GET /api/standup` withholds
  its AI cost without `cost:view`.
- **XFDEMO, Demo.** The Demo model reads a case's storyline only from its own cluster block, so
  Reinvestigate no longer escalates a benign case into another storyline. A manual Demo run is
  paced, so the AI signals can be seen.
- **XFNUM, numbers.** One SLA rule for Standup, the SOC operations board and chat's past-target
  card; urgency and derived severity band the shown risk; the Velocity step, the Total step and
  the hover line print only arithmetic that holds; the priority and severity explanations print
  the shown score; the noise Detailed headline names its inputs; dwell reads a person's
  response; the Open cases wording; explanations for the figures that had none (Average risk,
  Incident yield, Escalation rate, Containment, the Posture SLA strip, the KPI strip cells and
  the Team activity median); "Not checked" for an indicator no provider checked.
- **XFSIGN, sign-in and clustering.** A fixed sentence for every sign-in failure, the
  organization default name on the first Appearance button, and related cases listed by case
  number as links.
- **XFCM, Case Manager and AI signals.** The AI run row mark
  and header chip words, the cut queue status, the Decision lane's raw record, the AI
  investigation tab count, the trace frozen during a run, the outcome after a replaced close,
  the Brief's repeated outcome, the motion rule in `ui-standard.md`, the verdict word and the
  vacuous `AiRunMark` escaping test.
- **XFD, docs and records.** Of the eleven docs findings, WP18B and WP18C had already fixed two
  (the risk weights on the case pages and the keyboard table) and part of six more. XFD fixed
  the rest: the 1-second window floor in the KPI glossary's Velocity row, the `/docs/0.2/`
  captions and the alt text that described removed layouts (the images are WP17B's), the
  read-gate sentences in the permissions and authentication pages, the automatic audit mapping
  upgrade in the upgrade, deploy and troubleshooting notes, the Communication inbox heading in
  the demo tour, Branding as the one theme default in USAGE, the Response tab in AGENTS, and
  the second route that answers the two `409` codes in the API reference. It also folded the
  packages merged after WP18B into the CHANGELOG, the Help Center and this §8.
- **XFB2, audit log export spend.** The XFD review found that the `audit_export` job still
  wrote the spend text the Audit log page withholds; the export now follows the same
  `cost:view` rule in both formats.
- **XFR, final follow-ups.** The review leftovers of XFD and XFB2: the export dialog's wording,
  the replay spend row, the two-factor card's sentences, the Standup at-risk share, two client
  type fields, a stale panel comment and the What's new intro, with the XFCM and XFB2 records.

### 8.6 Acceptance pass

After XFUI3 merged, an acceptance pass checked each operator ask from the operator's point of
view, not the implementer's, in the seeded Demo on `9343312` ("Journal: WP17C merged"). Eight
checkers ran, one per ask, each in its own worktree with its own Demo, in light and dark at
1440 and 390 px (some also at 1024 and 768). Each reported whether its ask was delivered, every
gap with its repro and the smallest fix, and the known limitations that undercut the ask. Items
already in §8.3 or §7 were not reported as gaps. The record is
[`acceptance/acceptance-pass.md`](acceptance/acceptance-pass.md).

Every checker that reported judged its ask partly delivered. 66 gaps, 23 medium and 43 low,
none high:

- **AI investigating signals, 8 gaps.** Delivered: the chip ticking "AI working · m:ss" from
  the `202`, the popover with its five steps and who started the run, the queue mark, the
  navigation count and its hidden description, Reinvestigate unavailable during a run, the
  close warning that never blocks, the run's result kept over a close made during it, the Inbox
  items and the `case.close_replaced` audit row.
- **Case Manager, 12 gaps.** Delivered: frame 72, band 92, header 119 and first content 207 in
  all 192 states (4 cases, 4 widths, 2 themes and 6 tabs), Alt+1 to Alt+6, the `[` fold, the
  `]` inspector, the counted empty pane and every key in the shortcuts sheet.
- **Sign-in, 13 gaps.** Delivered: a Remember me row with no duration, motion that runs once
  and stops (nothing runs 3 s after the page settles, and nothing under reduced motion), every
  fixed error sentence, contrast in both themes, no sideways scroll at 390 px and the
  organization default theme button.
- **Explainable numbers, 15 gaps.** Delivered: the risk, severity, priority, SLA and confidence
  of ten cases recomputed by hand to the cent, and the Overview, Executive summary, noise flow,
  Metrics and timing figures reproduced exactly.
- **Every record reachable, 9 gaps.** Delivered: View all fields with all 67 Case fields, the
  Evidence events table and sheet, the usage popover, trace Details with the recorded gate,
  history reasons, gradings, runbook steps, files, tasks and the thread.
- **What's new, 4 gaps.** Delivered: the welcome once per update with the update count, the
  hero image in the theme, the deferral on a deep link and the audited acknowledgement; the
  Communication tracker with 66 highlights, its filter, search and links; the Help Center page
  agreeing with the notes.
- **Regressions outside the Case Manager, 5 gaps.** Delivered: all 59 routes and Settings
  sections swept at both widths with no crash, error toast or unexpected failed call and no
  sideways scroll at 390 px, and every flow of the ask exercised (Logs, rule sheets, Runbooks,
  Chat and Reports, Users and roles with RBAC on and off, Settings, Jobs and the Audit log).
- **Accessibility and phone.** Its axe sweep ran, but its report was not collected before the
  pass was stopped; the check was folded into the closing sweep, A11Y.

The workflow gave each gap to an independent skeptic told to refute it. One verdict ran:
`decision-lane-raw-engine-record` was confirmed (medium), with a corrected fix (change the
Console only, and name who settled the case instead of saying the reason again). The
orchestrator then stopped the workflow and sent the gaps to seven fix packages instead, each
told to confirm every gap in the code and, for a Console gap, live in the seeded Demo before
fixing it, and each reviewed independently (§8.2):

| Package | Gaps it took |
|---|---|
| FXB | the 7 other AI signal gaps |
| FXA1 | 8 Case Manager, 2 records and 1 AI signal gap (the stale Reopen) |
| FXA2 | 4 Case Manager and 7 records gaps (two of them one defect, the seeded trace) |
| FXC | the 13 sign-in gaps, with the D6 amendment and the Sign out wording |
| FXD1 | 7 explainable-number gaps on the dashboards and 2 regressions |
| FXD2 | the 8 other explainable-number gaps |
| FXE | 3 regressions and 3 What's new gaps |

The fourth What's new gap, most 0.2.0 highlights without a screenshot, went to WP17D. FXF then
took what the fix-package reviews left, and A11Y ran the closing sweep. The sign-in checker's
one limitation, the warning dialog's duration, was resolved by the D6 amendment; three others
are now in §8.3 (the case facts at 1440 px, "AI queued" in the Demo, and seeded decisions
without a recorded gate).

No package judged a gap not real: each confirmed every gap it took. Five corrected the
checker's cause or fix:

- **FXE.** The push-source miss came from the default source, not the field mapping the checker
  named: with no source named, the route searched only the primary pull source.
- **FXC.** `outline-none` paints a box in forced colours, so the heading uses `[outline:none]`;
  and the empty recovery-code field says "Enter a recovery code.", not the checker's six-digit
  sentence.
- **FXA1.** A lane a person settled is named Decision, not Analyst, which would read "Analyst
  Analyst" beside its tag; and the Events columns join at 44, 56 and 80rem, so the Message
  column keeps its room at every width.
- **FXD2.** The routing score is printed with two decimals, not rounded half up to 33,
  because the gate compares it unrounded.
- **FXB.** The phone chip says "AI", not "AI working", which would not fit the phone strip; and
  the replaced-close warning uses the Inbox's words.

A11Y, the closing accessibility and phone sweep, then ran the check the accessibility checker
had not finished: 75 surfaces in both themes at both widths, then 13 more in-page tabs per
combination in its review. It fixed all six serious findings: two in every combination, one
with content scrolled under the top bar, found while capturing a fix, and three in the review's
tab pass. It left three moderate or minor findings that span several pages (§8.2).

---

## Appendix A. Bug allocation

Every confirmed bug, in the order of `review/bug-hunt.md`. A merged bug is fixed by its primary's
change and tested by its primary's regression test.

| Id | Severity | Area | Title | Owning package | Merged into |
|---|---|---|---|---|---|
| B01 | medium | RBAC: case and settings reads | Older case and settings GET routes skip their read grant, so a role denied cases:read still gets case data | WP15A | - |
| B02 | low | API validation: relative windows | An out-of-range relative window on /api/cases and /api/scans/notifications answers 500 | WP15C | - |
| B03 | low | Chat feedback summary time filter | GET /api/chat/feedback/summary compares `since` as text, so a since value with a zone offset filters the wrong ratings | WP15C | - |
| B04 | high | Pipeline re-entry on a decided case (#3, #4) | register_candidate on a signature whose open case is already decided wipes the verdict and decision, then the follow-up investigate re-bills and can re-decide (auto-close) it | WP15B | - |
| B05 | high | Ingest overrides a person's move | The agent auto-closes an un-investigated candidate that a person escalated, acknowledged or put on hold, on the next tick that carries a new event | WP15B | - |
| B06 | high | Drain and job risk input | state.cluster_for_case (used by the deferred-candidate drain and the bulk reinvestigate job) fabricates member timestamps and rules, inflating risk and changing decide()'s outcome; aged-out pull cases fail in the job but not in the route | WP15B | - |
| B07 | medium | Correlation look-back windows | The correlation look-back ignores rule-catalog (Rules editor) correlation windows, so a configured threshold over a longer window can never fire | WP15B | - |
| B08 | medium | Automation lost update | Post-decision threshold automation saves a stale in-memory case after awaiting notification I/O, overwriting a person's concurrent work | WP15B | - |
| B09 | medium | Rebuild carry-over | Every rebuild of a case drops related_case_ids, cross_source_cluster_id, source_breakdown and automation_actions | WP15B | - |
| B10 | medium | Pipeline failure path duplicate (#4) | A transient case-store read failure at the start of a run mints a second open case for the same signature (#4) | WP15B | - |
| B11 | medium | Deferred drain scale (#4) | The deferred-candidate drain re-scans every OPEN case each tick, and on Elasticsearch it can never reach candidates past the first 10,000 | WP15B | - |
| B12 | low | Failed-run cost (#6 presentation) | A failed run resets the case's token_cost to $0 and drops the run's partial spend | WP15B | - |
| B13 | medium | Risk inputs not recorded | The risk score cannot be cross-verified: the factor inputs are not stored, and the Console pairs the post-attach member count with a volume factor computed from a different count | WP10 | - |
| B14 | low | Bulk reinvestigate job result | A bulk reinvestigate job reports an item as succeeded when the investigation failed | WP15B | - |
| B15 | high | SSO mints a Super admin | A settings:manage holder can mint a stored Super admin through SSO, bypassing the Round 15 Super-admin-only boundary | WP15A | - |
| B16 | high | SSO cross-provider linking | SSO links any account provisioned by another provider when the email matches (cross-provider account takeover, Super admins included) | WP15A | - |
| B17 | medium | MFA enrolment replacement | An existing MFA factor can be replaced from a bare session without proving the old factor or re-authenticating | WP15A | - |
| B18 | medium | Password hashing on the event loop | Password hashing runs on the event loop: unauthenticated logins and wrong MFA codes stall every request | WP15A | - |
| B19 | medium | MFA attempt bound | MFA verification has no attempt bound, and a pending token stays reusable for its whole 5 minutes | WP15A | - |
| B20 | medium | Forced password change | must_change_password is not enforced by the server, and the seeded Admin/Admin@123 is not even flagged (contradicts USAGE.md) | WP15A | - |
| B21 | low | Sessions after a password change | Changing or resetting a password leaves every existing session signed in | WP15A | - |
| B22 | low | Session IP from a forwarded header | The session registry records a client-chosen IP (first X-Forwarded-For entry) in the session list and new-device notices | WP15A | - |
| B23 | low | MFA code single use | A recovery code or TOTP code can be redeemed twice by concurrent requests | WP15A | - |
| B24 | low | Refresh-token rotation unreachable | Refresh-token rotation is never reachable: no sign-in issues a refresh token | WP15A | - |
| B25 | low | Sign-in SSO error text | The sign-in page shows arbitrary attacker text from ?sso_error= | WP04 | - |
| B26 | high | SLA response clock on auto-closed cases | SLA response clock keeps running on cases the agent closed, so every auto-close eventually counts as a permanent SLA breach | WP15C | - |
| B27 | high | Case auto-close policy text | Case detail reads the deprecated prefs.fp_auto_close, so the facts rail and Investigation tab state the wrong auto-close policy | WP03 | - |
| B28 | medium | Take action menu items | Take action → Change owner and Edit tags open and immediately close (dead menu items) | WP03 | - |
| B29 | low | KPI drill-down Source column | KPI drill-down 'Source' column (and CSV) is blank for every alert-sourced case | WP12 | - |
| B30 | low | Screenshot history text | Deleting or adding a screenshot writes raw machine text to case history, without the caption or filename the dialog promises | WP14 | - |
| B31 | low | Screenshot upload over the limit | Choosing more screenshots than the remaining room silently drops the extras | WP14 | - |
| B32 | low | SLA countdown rounding | SLA countdown rounds to the nearest hour or day, overstating the time left | WP11 | - |
| B33 | high | LEEF push event ids | LEEF push events of the same event type collapse to one id, so distinct events are dropped | WP15B | - |
| B34 | medium | Rule preview in Demo Mode | Rule 'Test and preview' ignores Demo Mode: it reads the real tenant sources | WP15D | - |
| B35 | medium | Demo precedent corpus alarm | Seeded Demo raises two CRITICAL agent-health alerts because the demo precedent corpus is never projected | WP15D | - |
| B36 | low | Approvals invented confidence | Automation proposals show a made-up '50% confidence' labelled as the agent's confidence | WP15E | - |
| B37 | low | Approvals decided card | An approved proposal shows a 'Retry approval' button and still says 'Expires in 1mo' | WP15E | - |
| B38 | low | Chat export sources | Conversation export claims 'Sources queried: Splunk…' for answers that queried no log source | WP15G | - |
| B39 | low | Shift brief created time | Shift-brief 'Needs attention' list has no created time, so its 'Created (UTC)' export column is always blank | WP15C | - |
| B40 | low | Chat delete dialog text | 'Delete conversation?' always says 'Its report stays in Reports', even with no report | WP15G | - |
| B41 | low | Demo chat attention question | Demo chat answers a free-text 'need attention first' question with closed, low-risk false positives | WP15D | - |
| B42 | low | Chat citation case number | Chat citation chip shows the internal case id instead of the case number | WP15G | - |
| B43 | high | Wizard writes Demo sources | Setup wizard in Demo Mode writes demo sources into the live source configuration (Make primary / Edit) | WP15E | - |
| B44 | medium | Settings draft lost on Back | Browser Back (or a typed hash) silently discards an unsaved Settings draft | WP15E | - |
| B45 | medium | Two default theme controls | Two 'organization default theme' controls store different values and show contradictory state | WP15E | - |
| B46 | medium | Make primary on a push source | Make primary on a push/queue source reports success but the server silently drops it | WP15E | - |
| B47 | medium | Demo agent health alarm | Fresh Demo Mode raises two Critical 'agent health' alarms (precedent corpus starved) on the bell and Effectiveness | WP15D | B35 |
| B48 | low | Demo cost without ledger rows | Demo cost data is incoherent: cases carry AI spend the cost ledger never records, and the simulated rate contradicts the model price | WP15D | - |
| B49 | low | Data export in Demo Mode | Data export 'Build ZIP in background' is enabled in Demo Mode and fails with a raw 409 | WP15E | - |
| B50 | low | Branding default accents | Branding editor shows wrong default accents (violet/teal) while the Console's real defaults are blue/indigo | WP04 | - |
| B51 | low | Settings coherence validation | Settings accepts incoherent or unparseable values without validation (SLA respond > resolve, unknown timezone, free-text lookback) | WP15A | - |
| B52 | low | Update control off PostgreSQL | Top bar offers 'Enable updates' on deployments that can never enable one-click updates | WP05 | - |
| B53 | low | Inbox preferences width | Notification preferences table is clipped at 1440 px (Telegram column cut off) | WP15E | - |
| B54 | low | Help Center Stable link | Help Center says the Stable site does not exist yet, though Stable documentation was published | WP05 | - |
| B55 | low | Sessions activity labels | Sessions > Activity shows raw event ids ('User.deleted', 'Auth.login', 'Team.viewed') | WP15A | - |
| B56 | low | Team person sheet audit link | Team activity person sheet 'Open in Audit log' drops the window | WP15E | - |
| B57 | low | Permission resource names | Permission resource names shown as raw tokens ('Rag', 'Inapp') | WP15E | - |
| B58 | high | SLA attainment falls over time | SLA response clock never stops for agent auto-closed cases, so SLA attainment falls over time with no change to any case | WP15C | B26 |
| B59 | high | Operational MTTR | Metrics > Operational MTTR uses updated_at − created_at over 'closed' only, so any later edit inflates it (10m to 6h 41m after one comment) | WP15C | - |
| B60 | medium | Standup SLA aging | Standup and SOC operations 'SLA breached' use the unpersisted priority_level (always 120-min default, 'unprioritized') and ignore acknowledgement | WP15C | - |
| B61 | medium | Demo analyst classification | Demo seed: analyst closes carry no classification entry, so 17 human true-positive closes read 'Outcome not recorded' and Executive 'Confirmed threats' shows 1 | WP15D | - |
| B62 | medium | Demo risk factors | Demo risk factors do not reproduce from the case's own inputs (same Volume 72 for 3 and 6 alerts; asset criticality 47 while the impact chip says 0) | WP15D (Demo hunk of B13) | B13 |
| B63 | medium | Timeline decision stage | Timeline 'Decision' stage takes its time from updated_at and re-derives the decision from today's policy instead of the recorded decision | WP10 | - |
| B64 | medium | Noise flow share | Overview noise flow prints 'Cases opened 56 · 147%' of clusters when the alert counters cover only part of the window | WP12 | - |
| B65 | medium | Demo health banner | Demo precedent corpus is seeded before the demo cases exist, so every page shows a false 'Agent health needs attention' banner | WP15D | B35 |
| B66 | low | Overview Respond copy | Overview 'Respond' copy says assignment counts and calls the p50 a mean, but the clock ignores assignment | WP12 | - |
| B67 | low | Overview closed label | Overview Latest cases labels status 'closed' as 'Resolved' | WP12 | - |
| B68 | low | Top rules 'more' count | Top detection rules 'N more rules' counts rules with zero cases in the window | WP15C | - |
| B69 | low | Demo case cost | Demo per-case 'Investigation cost' has no ledger rows behind it | WP15D | B48 |
| B70 | low | Case read routes | Case rationale, trace and export routes skip the cases:read check (outside the data-correctness area) | WP15A | B01 |
| B71 | high | Skip link | The "Skip to main content" link takes keyboard users away from the page they are on, to Overview | WP15F | - |
| B72 | medium | Audit list reflow | Audit log list cuts off the Actor and Summary columns between 640 and about 1000 px; the page scrolls sideways near 768 px | WP15F | - |
| B73 | medium | Phone navigation focus | The phone navigation sheet drops focus to <body> when it closes, and after picking a destination | WP15F | - |
| B74 | medium | Sticky column hides focus | A sticky first column hides the focused control in DataTable on phones (WCAG 2.2 SC 2.4.11) | WP15F | - |
| B75 | low | Popover dialog names | Popover dialogs have no accessible name (axe aria-dialog-name, serious) | WP15F | - |
| B76 | low | Palette separators | The command palette listbox contains role=separator children (axe aria-required-children, critical) | WP15F | - |
| B77 | low | Runbooks focus | Opening a runbook, or going back to the library, leaves focus on <body> with no announcement | WP15F | - |
| B78 | low | Scroll region focus | Scroll regions with no focusable content: CodeBlock pre and the bare table wrapper (axe scrollable-region-focusable) | WP15F | - |
| B79 | low | Phone audit time | Phone Audit list cuts every timestamp's seconds ("24 Nov 20:57:…") | WP15F | - |
| B80 | low | Untrusted caption clipped | Case evidence caption "Untrusted source data" is clipped mid-word with no ellipsis at 390 and 768 | WP15F | - |
| B81 | low | Phone input zoom | Phone text inputs are 13 px, which triggers iOS Safari's zoom on focus (not reproduced: no WebKit here) | WP15F | - |

Per package: WP15A 13 fixes (plus B70 merged), WP15B 11, WP15C 7 (plus B58), WP15D 5 (plus B47,
B65, B69 and the B62 hunk), WP15E 10, WP15F 11, WP15G 3, WP03 2, WP04 2, WP05 2, WP10 2, WP11 1,
WP12 4, WP14 2. Total 75 fixes and 6 merged ids, 81 ids.

## Appendix B. Traceability (research recommendation to package)

| Report | In Round 16 | Backlog or later (§7) |
|---|---|---|
| ai-investigating | R1 to R5, R8, R11 (WP08); R3 UI, R6, R7, R9, R10, R12 (WP09); R13 optional (WP08) | R14 (cross-replica lease), R15 (stop a run) |
| case-manager-ux | R1 (WP02, WP03); R2 explainers (WP11); R3 UI parts (WP09, strip replaced by the chip, S1); R4, R5, R8 (WP03); R7 (WP02) | R6 (Ask AI in the inspector) |
| explainability | R1 to R7, R10, R13, R16 (WP10, WP11); R8, R9, R11 (WP12); R12 (WP14 `AllFieldsSheet`); R14 partly (rates in WP13); the eight drift defects (WP10, WP11, WP12, WP15C) | R15 |
| data-visibility | R1 (WP15A); R2, R3, R7 backend (WP13); R2 to R8, R11, R13, R15 UI (WP14); R4 backend, R10, R14 (WP10); R9 (WP11) | R12, R16 |
| login | R1 to R12, R14 (WP04); R15 optional (WP04) | R16 (passkeys) |
| whats-new | R1 to R4, R6, R8, R9 (WP07); R7 (WP17); R10 (WP05); R11 optional (WP07) | R5 (replaced by D7's creation stamp), R12 (announcements) |
| release | R1, R2, R7, R9, R11, R14, R15, R17 (WP05); R3 to R6, R10, R12 (WP19 and §4.11); R8 maintainer (M1); R13 replaced by the What's new design (S4) | R16 (SBOM) |
| backend-roadmap | R1, R2 layer 1, R4, R5 (WP06); R2 layer 3 (WP12); R7 (WP08); R8 (WP01, WP10); R9 superseded (WP07) | R3, R6, R10 to R19 |
| competitors | R1 (WP08, WP09); R2 (WP01, WP10, WP11); R3 (WP10, WP11, WP14); R4 (WP03); R5 (WP12); R6 (WP07); R7 (D3, WP05) | R8 to R18 |
| oss-ecosystem | R1 (D3, WP05); R2 with B1, and B3 (WP15G) | R3 to R15, B2, B4, B5 |
| bug hunt | B01 to B81 (Appendix A) | none |

## Appendix C. Review resolutions

Three independent reviewers (backend, Console, release and security) read this SPEC against the
tree at `c3014ed`. Each finding was verified against the code before the SPEC changed. Every
finding below was confirmed; none was rejected. Where a finding offered two fixes, or one fix that
would not work as written, the resolution says which was taken and why. Duplicates across
reviewers are marked and resolved once.

| # | Reviewer | Severity | Finding | Resolution |
|---|---|---|---|---|
| C1 | backend | medium | 46 `/api` GETs carry no authz dependency; the allowlist left about 14 uncovered, including `GET /api/sources/{source_id}/feeds` (feed queries without `sources:read`), `GET /api/models` (custom `base_urls`) and `GET /api/llm/providers` | Fixed. Verified with the coverage test's own helpers (46 ungated). §3.3 gates feeds with `sources:read`, `/api/models` and `/api/llm/providers` with `models:read`, `/api/roles` with `roles:read` (its sibling `/roles/simulate` already uses it); every other route is on the allowlist with a reason, or on a "gated in body" list (`/api/metrics/breakdown`, `/api/rules/summary`) whose endpoints must still reference `require_permission` or `resolve_access`; the rule skips `PUBLIC_API_PATHS` and `PUBLIC_GET_PATHS` (§3.6). WP15A gains the `source_feeds`, `models`, `list_roles` and `llm_providers` hunks and a best-effort roles read on Users. Duplicate of C45 |
| C2 | backend | medium | `RiskInputs.rule_values` (source-controlled strings) in a dynamically mapped object on a cases index with date detection on can map a field as `date` and fail every later save | Fixed. Confirmed in `es/indices.py:48-90`. §2.3 and §3.4: `risk_breakdown.inputs` is mapped `enabled: false`; bootstrap extends the stored template and live indices (WP15B, before WP10's first write); when it cannot, the Elasticsearch case store leaves `inputs` out so a case always lands; `rule_values` capped at 50; `rule_type_count` is `len(cluster.rule_values)`. WP18 adds the cases index to the additive bootstrap exceptions (§6.4) |
| C3 | backend | medium | Reinvestigating a closed case "in place" while another open case holds its signature would leave two open cases (#4) | Fixed. WP08: `409 open_case_exists` with the open case id, before the audit row and the rebuild; the job item fails with the same reason; a race inside the lock ends `unchanged`; a test closes X, opens Y, then reinvestigates X |
| C4 | backend | medium | The backend suite is red from the round's start: `test_the_start_here_records_name_the_newest_round` expects Round 16 (confirmed: `['15'] == ['16']`) | Fixed with the reviewer's alternative: the orchestrator's opening commit names Round 16 as the newest round in HANDOFF and AGENTS (§4.1), so no package carries a red test it cannot fix; WP18 writes the full text later |
| C5 | backend | medium | A stored `asset_cidr` cannot be withheld from `cases:read` holders: every route returning a case returns it | Fixed as proposed. WP01 drops `asset_cidr` from `RiskInputs`; WP10's triage route adds it at read time for `settings:read` holders, labelled "current configuration"; §3.3 updated |
| C6 | backend | medium | B62 omits `risk_score = breakdown.total` and the coherence of `seeded_decision`, which re-runs `decide()` over `case.risk_score` | Fixed. WP15D B62 sets the score at the three seeding sites, solves IP reputation toward the template's risk and keeps `seeded_decision(case).status` in agreement with the templated status class, with a test over every seeded case |
| C7 | backend | low | The drain re-read does not close the race (a close while the run waits on the lock or gate mints a new case); `known_case_id` has no semantics; `trigger="detection"` needs a `state.py` hunk; the 409 misses an unattached automatic run | Fixed. WP08: for a non-forced `drain` run, re-read inside the signature lock and return unchanged, never mint; `handle_clusters` passes no `known_case_id` so #4 holds for new events; `_reenter_detections` hunk added; the 409 also matches by `cluster_signature` |
| C8 | backend | low | A read-time `investigation` key in `_case_view` would appear on mutation responses and vanish on `GET /api/cases/{id}` (`response_model=Case`) | Fixed. The hunk is removed; the Console reads run state from the route and frames only |
| C9 | backend | low | `sla_aging` has two callers in `engine/chat_starters.py` (1381, 1496); left alone, starter cards disagree with Standup | Fixed. WP15C hunk passes `prefs=b.prefs`, with a count-agreement test; §4.10 row added |
| C10 | backend | low | `link_cross_source(clusters, prefs, *, cases)` has no access to the signature lock | Fixed as proposed. WP15B adds a `pipeline` keyword passed from both call sites (`ingest.py:911`, `poller.py:740`) and uses `pipeline.signature_lock`. *Amendment (2026-11-26, XFB, §8.5):* `link_cross_source` re-reads each linked case under `pipeline.case_lock(case.case_id)`, taken alone (the signature lock only for a pipeline without `case_lock`), and saves only the three link fields; threshold automation and the notifier hold the same lock from their re-read to their save, never during a send |
| C11 | backend | low | Fetching exactly `limit` deferred candidates blocks behind an unrebuildable one | Fixed. WP15B B11 asks for `max(50, 2 * limit)` and iterates until `limit` are investigated, with a test where the oldest cannot be rebuilt |
| C12 | backend | low | The push look-back reads a 500-event in-memory ring, so a widened window does not reach older events on a busy push source | Fixed by stating it. WP15B B07 records the limit in `known-limitations.md`; the push test uses a rate under the ring |
| C13 | backend | low | B45's one-time copy has no owner hunk and no idempotence rule | Fixed. WP15E gains one `Preferences` after-validator in `config.py` (after WP15B) that copies once and sets the legacy value to `system`, with an idempotence test; §4.10 updated |
| C14 | backend | low | `backend/app/whats_new_latest.json` is not package data, so the wheel would omit it | Fixed. WP07 adds the `package-data` entry (a hunk in WP05's `pyproject.toml`) and the `ci.yml` wheel `required` entry; acceptance checks the wheel |
| C15 | backend | low | The SPDX string license needs setuptools 77 or later; `license-files` cannot reach `../LICENSE` | Fixed in D3: `setuptools>=77`, no outside `license-files`, the CI wheel lane proves it; WP05 acceptance checks `License-Expression` |
| C16 | backend | low | `check_version` cannot tell a pull request into `main` from `TLSOC_SOURCE_REF` | Fixed with C57's signal (`GITHUB_BASE_REF`, set by GitHub on `pull_request` events), so no new workflow variable is needed; the reviewer's `TLSOC_TARGET_REF` was not taken. Duplicate of C57 |
| C17 | backend | low | The three Wilson implementations differ (the tuner is unrounded and takes `z`); a rounding helper would move tuner decisions | Fixed. WP10: one unrounded `wilson_interval(successes, n, *, z=1.96)`; the review and effectiveness modules round at their call sites; golden vectors pin each site exactly |
| C18 | backend | low | `_decision_span` cannot pair the history decision entry with its gate among several DECISION rows | Fixed. WP10 stamps `run_id` on the decision history entry right after `apply()` (`case_manager.py` unchanged) and reads the `case_manager` row with that `run_id`, falling back to "re-derived with today's policy" |
| C19 | backend | low | The ES audit store (`audit/audit_log.py`) is not in WP01's files, so `count_for_case` has no ES implementation | Fixed with the first option: a base default on `count_matching` in `stores/base.py`, inherited by every audit store |
| C20 | backend | low | WP10's `sla_reading.py` would re-implement the per-case clock rules inline in `sla_metrics` | Fixed. WP15C extracts `metrics.sla_case_reading(case, target, timings, *, now)`; WP10 calls it |
| C21 | backend | low | A meta-refresh stub drops the URL fragment of stored citations | Fixed in §3.8: the stub runs `location.replace(TARGET + location.hash)` before the meta refresh; `validate_bundle` checks an anchored stub. Duplicate of C56 |
| C22 | backend | low | The SQLite matrix cache fingerprint (`count(*)`, `max(id)`) misses a same-rowid upsert; numpy is only transitive | Fixed with a different mechanism. Verified that SQLite reuses the highest rowid after a delete (`RagChunkRow.id` has no `AUTOINCREMENT`), and that the proposed `sum(id)` would not detect it either (same id). WP06: direct invalidation by the store's own writes, the count and maximum fingerprint, and a 60 s expiry; numpy behind an import guard with the Python fallback; numpy confirmed as a requirement of `pgvector==0.4.2` |
| C23 | backend | low | The 0.005 tolerance holds only from full-precision factors; from the stored 2-dp factors the total can differ by 0.01 | Fixed in WP01 and WP11 tests (0.005 and 0.01 respectively) |
| C24 | backend | low | An exact raw-string repair misses `.git`, a trailing slash and other case spellings | Fixed in D2 and WP05: the repair runs after canonicalisation and compares owner and repository ignoring case |
| C25 | backend | low | `price_basis` has no vocabulary and the recompute formula is undefined (Batch, Flex) | Fixed in WP13: the five values, undiscounted rates, the stored `batch` factor, `processing_tier` recorded only (verified: `cost_for` applies no Flex factor), and the exact recompute formula |
| C26 | backend | low | The case-lock registry is unbounded, and `attach_cluster` saves a stale case outside any case lock | Fixed. WP08: a `WeakValueDictionary` shared by the real and Demo pipelines; `attach_cluster` gains a `pipeline` keyword and re-reads under the case lock inside the signature lock (a WP08 hunk in `engine/ingest.py` after WP15B); lock ordering stated |
| C27 | console | high | The multiplexer cannot fan out by topic (frames carry no topic) and a frame on three topics arrives three times under three ids | Fixed. WP09 routes by channel through a static `CHANNEL_TOPICS` table, filters `cases:{id}` by `data.case_id`, debounces union changes; WP01 adds `EventBus.publish_many` (one event, one id, replay dedupe) and uses it in `publish_case_investigation` and `publish_review_frame`; tests added |
| C28 | console | medium | Alt+5 changes meaning too (Chat becomes Activity) and Chat moves to Alt+6 | Fixed in D8, WP03 (the key handler accepts 1 to 6), WP07, WP17, §4.9; WP18 updates `docs/analyst/case-manager.md:121` |
| C29 | console | medium | Several cross-package mounts still need edits in another package's file (the row accessible name, the dialog's case id, the findings-to-events filter, the explain builders, the row risk HoverCard, `AwaitingReason` and the Reinvestigate dialog) | Fixed. WP01 adds `aiRunText.ts`, the `caseIds` prop on both close dialogs, the `FindingsList` and `CaseEvents` filter props, `builders.ts` and `ExplainTrigger` stubs, `RiskExplain variant="row"`, and a `ReinvestigateDialog` stub carrying today's dialog; WP03 mounts `AwaitingReason` and the dialog; WP16's mounts shrink accordingly |
| C30 | console | medium | The entry list omits the multiplexer (already an entry module through `NotificationBell` and `JobMonitor`), the NavSidebar subscription and an icon; the 450 B figure is used for two different things | Fixed in §3.1: the additions listed; WP09 reports the multiplexer delta separately; the gate stays at most 450 B and WP07's total growth at most 700 B |
| C31 | console | medium | The geometry targets cannot be met (phone 206 px, desktop 211 px with the current panel padding), the measured point is undefined, the ReviewBand's fate is unstated, and the band height ignores the AI notice | Fixed. WP03: `CASE_MANAGER_PANEL_PADDING` top 16 px, the ReviewBand leaves the header, the point is the active tab's first child, 210 px at both sizes (the frame keeps its inset, so the phone target is 210 px rather than 200 px); WP02: 92 px without the notice, at most 20 px more with it; A2 updated |
| C32 | console | medium | The queue rows and the navigation already use the turning glyph for case chat; the AI signal's placement and drawing were unspecified | Fixed in WP02 and WP09: `AiRunMark` replaces the status glyph inside the status node with the words "AI working" or "AI queued"; the navigation shows a separate numeric badge with its own text; a test with both active |
| C33 | console | medium | The screenshot list misses changed surfaces, stale README and quickstart heroes, and has no owner; backfilled updates would show refreshed images | Fixed in §5.3 (items 20 to 24 and the refresh list) and WP17 (owner, copy reused images into `docs/assets/releases/0.2.0/` first) |
| C34 | console | low | Hiding the owner item at narrow widths would hide the M shortcut's popover anchor | Fixed in WP03: the owner control never hides (only its name below 44rem); hidden SLA and review chips have stated homes; an M test at a 30rem pane |
| C35 | console | low | WP07's personal switch sits in `CustomizationSection.tsx`, which WP15E owns | Fixed with a variant of the proposal: WP07 adds only the switch row and merges first (step 6), WP15E's B45 edit follows (step 11), so WP07 keeps its early merge; the section keywords in `settings-sections-meta.ts` are WP07's; §4.10 rows added |
| C36 | console | low | B78's table half needs `ui/table.tsx`, `AutoCloseReviewModule.tsx` and `PersonSheet.tsx`, none in WP15F | Fixed. WP15F owns `ui/table.tsx` and gains the two `scrollLabel` hunks; §4.10 rows added |
| C37 | console | low | WP02's ui-standard section contains WP03's paragraphs; two Navigation sentences naming Notifications become false under D5 | Fixed. WP02's hunk ends before "Case header."; WP07 owns the Navigation sentences; §4.10 and §6.4 updated |
| C38 | console | low | Popover origin lines for the `drain` and `detection` triggers were missing | Fixed in WP09 ("Started when an investigation slot came free", "Started by event detection") and its test |
| C39 | console | low | The Explain kit has no design-system catalog entry or documented subpath import | Fixed. WP11 hunks in `catalog.ts`, `design-system.md` and `design-system/README.md`; §4.10 rows added |
| C40 | console | low | No measurement script exists for the geometry acceptance | Fixed. WP02 owns `docs/research/2026-11-round16/acceptance/measure-case-manager.mjs` (global Playwright, outside the build); WP02, WP03 and WP16 use it |
| C41 | console | low | WP12's "KPI hover components and lifecycle widgets" names no files | Fixed. WP12 lists the files; `KpiTile.tsx` and `KpiStrip.tsx` are hunks for an explain slot only; §4.10 row added |
| C42 | console | low | The entry ratchet also needs a pointer sentence in the Round 15 SPEC, which the records test reads | Fixed in §6.4 and WP16 (the pointer, the §8.1 value, the test reading Round 16) |
| C43 | console | low | The Brief lanes could repeat header facts, against the one-home rule | Fixed with the first option: the rule is kept; the lanes never repeat the header's verdict, confidence, risk, status or owner and link to their tab; the header chip and the inspector meter are the sanctioned pair (§6.4) |
| C44 | release-security | high | B15's capability test misses a provider a stored Super admin is linked to: repointing its issuer signs the attacker in as that Super admin through step 1 | Fixed. Confirmed in `_provision_sso_user` (`routes.py:5646-5671`). WP15A and §3.3: every change to the `sso` block and every provider secret needs a stored Super admin with a strict fresh sign-in; the three regressions added; the bug hunt header records that the SPEC replaces the minimal fix |
| C45 | release-security | medium | The GET rule cannot pass: twelve authenticated GETs are neither gated nor allowlisted, including the feeds read | Fixed with C1 (duplicate) |
| C46 | release-security | medium | `/auth/mfa/disable` keeps unlimited code guesses from a bare session, the path B17 now routes every replacement through | Fixed. WP15A B19 covers verify, enroll-confirm, confirm and disable, and disable requires a fresh sign-in; a test added |
| C47 | release-security | medium | `consume_mfa(recovery_code=...)` runs PBKDF2 inside the CAS mutator on the event loop and on every retry; `auth/mfa.py` is not owned | Fixed. WP15A B23 takes `recovery_hash`, matches off the loop under the B18 semaphore, removes the exact string in the mutator; `auth/mfa.py` owned |
| C48 | release-security | medium | Enforcing `must_change_password` breaks the 43 test files that create an account and sign in as it; the Console reads `GET /api/prefs/effective` once and would fall back to defaults | Fixed. WP15A owns `_auth_helpers.ready_user` and the test updates (no weakened assertion, no bypass); the self-service reads `account/permissions`, `prefs/effective` and `prefs/user` are exempt; §4.9 risk added |
| C49 | release-security | medium | Adding the license label fails `test_distribution_contract.py:89`, which asserts it is absent | Fixed. WP05 owns the test, flips the assertion for all three Dockerfiles, and the `check_version.py` marker loop requires the label |
| C50 | release-security | low | The license change is loose: the images do not carry the text, the build-backend form is ambiguous, nothing checks the text, and third-party notices are missing | Fixed in D3: the SHA-256 of the verbatim text (11,358 bytes), byte-identical `backend/` and `updater/` copies, the text in each image (with the `.dockerignore` lines), `setuptools>=77`, the lockfile root, and a README third-party notices paragraph |
| C51 | release-security | medium | `configure-pages` 6 and `upload-pages-artifact` 5 run only on a tag, so their first use would be the immutable `v0.2.0`; the dress rehearsal was only recommended | Fixed. D13 states which bumps PR CI proves; §4.11 makes the dress rehearsal required maintainer action M7 before M4 |
| C52 | release-security | low | Dependabot reads its configuration from the default branch; M1's timing, the open pull requests (two move Python to 3.15) and security updates were unaddressed | Fixed. M1 follows the promotion merge; D13 adds Python ignore rules to the `/backend` and `/webui` docker blocks, keeps the open pull requests unmerged from the frozen prep to the tag, and notes that security updates target the default branch |
| C53 | release-security | medium | The identity list omits live defaults (`docs/ENVIRONMENT.md:211`, `configuration.md:211`, `upgrades.md:869`, `HANDOFF.md:9`, `ci.yml:918`), the acceptance grep would fail on the legacy checkout directory, and the trust root is case-sensitive | Fixed. D2 and WP05 list the files (HANDOFF as a WP18 item); the grep acceptance names every kept hit, including the `./agentic-kibana` directory literal; the bootstrap refuses the old name in any case and the new name in the wrong case; the repair ignores case |
| C54 | release-security | low | `identity_from` takes `domain` from `hd` for every provider type, so a non-Google IdP passes any `allowed_domains` | Fixed. WP15A owns `auth/oidc.py`; `hd` only for Google; a test added (the bug hunt's own hardening note) |
| C55 | release-security | low | The linking rule still re-binds an account's `oauth_sub` to a new subject on a same-provider email match | Fixed. WP15A links by email only to an account of this provider with no `oauth_sub`; an existing subject is never re-bound; no Microsoft exception is needed because `oid` is already the key |
| C56 | release-security | low | Redirect stubs drop fragments; `scripts/test_docs_theme.py` reads `0.1/index.html`; a hard-coded `"0.1"` repeats the problem next minor | Fixed in §3.8 and WP05: the fragment-keeping stub, `LEGACY_DOC_LINES`, and `test_docs_theme.py` owned and derived from `VERSION`. Duplicate in part of C21 |
| C57 | release-security | low | The guard for a pull request into `main` has no defined signal | Fixed in WP05: `GITHUB_BASE_REF == "main"`, set by GitHub on `pull_request` events, with a test; no workflow change |
| C58 | release-security | low | The 0.1.13 correction would be described twice in the released CHANGELOG | Fixed in WP19: the snapshot's body moves into the `[0.2.0]` "Legacy bootstrap correction" subsection and the snapshot heading keeps one pointer line |
| C59 | release-security | low | M2 lost its recovery steps and the package names | Fixed in §4.11 M2 (the three package paths, Actions access, re-running the release job, `workflow_dispatch` of the Documentation workflow after its 2-hour wait) |
| C60 | release-security | low | Gating `GET /api/settings` silently drops case-page facts for a `cases:read` holder without `settings:read`, and every case open writes an Access denied row | Fixed. WP03: Case detail and Investigate call it only with `settings:read`; otherwise the policy and SLA come from the triage route, where WP10 adds `auto_close_policy`; WP03 merges after WP10 |

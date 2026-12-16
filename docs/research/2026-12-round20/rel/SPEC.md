# REL: release readiness for 0.2.1 on main

Round 20, package REL. Spec writer's draft for the builder. Branch `claude/round20` (from
`92ace0fe`, Round 19's merge into `Testing`). Version stays **0.2.1**, documentation line **0.2**
(R20-D1). REL builds last: part 1 now (independent of the other Round 20 packages), part 2a
after LOGS, HUNT, CHATUI and HEALTH merge, part 2b as the frozen release preparation and the
promotion to `main`.

Read first: `AGENTS.md` sections 4, 5, 7, 8 and the Round 19 bullet; `docs/releases/channels.md`
(the release checklist); `docs/releases/0.2.0.md` (the shape of a finished release record);
`docs/research/2026-11-round16/acceptance/screenshots.md` (how the 0.2.0 images were taken);
the Journal entries of 2026-11-27 to 2026-12-02 (the 0.2.0 promotion, three promotion pull
requests, two re-dates and the refused tag push). This folder also holds a spec-phase prototype
of the screenshot pipeline's hardest scene (`prototype/`, section 3.5).

---

## 1. Scope and non-goals

### 1.1 The operator's words, mapped

| Operator's words | What REL does |
|---|---|
| "once we push this to testing, next up, we will release this in main" | Section 5.6 to 5.10: the frozen release preparation on `Testing`, the tree-replacement promotion into `main`, the gates, the maintainer's tag and the release workflows, and what must never happen. |
| "ensure all updated docs and things are in place" | Section 3.3: an audit of every stale document and screenshot with file:line and the fix; section 10.1: what each Round 20 package must update, so the records at the end are complete; section 5.4: the one list of release-status statements flipped at the freeze. |
| "pls share screenshots occasionally" | Section 5.1 to 5.3: one screenshot pipeline that retakes every Help Center, README, INSTALL and What's new image in one pass from the seeded Demo and from an empty install, so screenshots can be shared at every milestone and retaken at the end. Spec-phase screenshots are listed in section 3.5. |
| (implied) What's new tracks every release | Section 4.10 and 10.3: one new update for Round 20, its highlights and screenshots, and the dated release entry rules. |

### 1.2 In scope

- (a) The stale-document and stale-screenshot audit, and the fixes (part 1 for what does not
  depend on Round 20, part 2a and 2b for the rest).
- (b) The list of docs each Round 20 package must update (section 10.1).
- (c) The promotion plan from `Testing` to `main` for 0.2.1 (sections 5.5 to 5.10).
- (d) The What's new plan for Round 20 (sections 4.10 and 10.3).
- (e) The screenshot pipeline: `scripts/screenshots/` with a manifest, two scenes (seeded Demo,
  fresh install), WebP encoding inside the release-notes limits, and an offline consistency test
  (sections 4.9, 5.1 to 5.3, 9).
- The rollback lane repinned to the previous release, v0.2.0 (REL-D16).
- The release browser receipts (on the prepared candidate and on the exact `main` commit) and the
  focused What's new check on a Stable-stamped build (REL-D27).

### 1.3 Non-goals

- No product behaviour change, no route, no config key, no model, no new dependency (R20-D1).
  The pipeline uses what the repository and the sandbox already have: the backend virtual
  environment, the Console's `node_modules`, Playwright (already used by every round's
  measurement scripts), ImageMagick `convert` and OpenSSL.
- REL does not write the other packages' Help Center pages. Each package writes its own pages in
  its part 2 (LOGS SPEC section 10, HUNT SPEC section 10.1, HEALTH SPEC section 10, CHATUI SPEC
  section 10 when it lands); REL reconciles cross-links and owns the shared release records.
- REL never edits 0.2.0's published notes or images (`docs/releases/notes/0.2.0.json`,
  `docs/assets/releases/0.2.0/`), the 0.1 records, or any immutable tag.
- REL does not create, push or move a tag, and does not run the release workflow: the maintainer
  does (REL-D14). REL does not merge pull requests without the user's approval.
- No CI workflow change. The one CI-visible change is the rollback lane's pin file, which the
  lane already reads (REL-D16).
- No change to the updater, the signed plan builder, the frozen Compose base
  (`deploy/docker-compose.agnostic.yml`, SHA-256 `e3f7ecbb...086fd4`, equal to
  `deploy/update-base-v1.sha256` today) or the bootstrap script.

---

## 2. Decisions

**REL-D1. One release, 0.2.1, carries everything on `Testing` after v0.2.0.** Rounds 17, 18, 19
and 20 ship together as 0.2.1 (R20-D1). No version bump, no new documentation line. Reason: the
operator asked to release what is on `Testing`; `channels.md:399-418` versions published
changes, not internal rounds.

**REL-D2. Three deliveries.** Part 1 now (pipeline, stale fixes that do not depend on Round 20,
dates of the three earlier 0.2.1 updates). Part 2a in the Round 20 pull request after the four
packages merge (records, the Round 20 What's new update, every image retaken, generated files
regenerated once, the rollback lane repinned). Part 2b after Round 20 is accepted on `Testing`:
the frozen release preparation as its own pull request into `Testing`, then the promotion pull
request into `main`. Reason: the 0.2.0 release followed the same shape (Round 16 #144, frozen
preparation #148, promotion #149, #152, #154) and its failures came from mixing late changes
into the freeze.

**REL-D3. One screenshot pipeline, manifest driven.** `scripts/screenshots/take.py` (stdlib
Python orchestrator) runs `scripts/screenshots/capture.mjs` (Playwright) over
`scripts/screenshots/manifest.json`. Two scenes: `fresh` (an empty install with auth on) and
`demo` (the seeded Demo). Every image under `docs/assets/screenshots/` and
`docs/assets/releases/0.2.1/` is a manifest target. Reason: the 0.2.0 images were taken by
scratch scripts outside the repository (`acceptance/screenshots.md`), so 0.2.1 found five images
still showing 0.2.0 and four showing a retired editor; a committed pipeline makes the final
retake one command.

**REL-D4. The fresh-install source figures use a read-only Elasticsearch stand-in.**
`scripts/screenshots/es_stub.py` serves the Demo's deterministic ECS corpus from the backend's own
in-memory client (`backend/app/es/fake.py`) over HTTPS with a throwaway CA, and a capture-only
`sitecustomize` shim answers `getaddrinfo("elasticsearch", 9200)` with the stub's loopback address
and port. The backend runs under uvicorn `--loop asyncio`. The Console then shows the address an
operator types (`https://elasticsearch:9200`), and Test connection runs all 21 checks for real
against the stand-in. Reason: no Elasticsearch image can be pulled in the build sandbox
(`AGENTS.md` 6a); the old figures used a host that did not exist, so they could only show an
untested editor. Proven in the spec phase over http (section 3.5): 21 checks ran, 12 passed, 5
warnings, 4 info.

**REL-D5. Screenshots show the build as it is.** Captures come from the candidate tree on
`Testing`, so the badge reads `v0.2.1 · Testing`. A capture is never stamped Stable. Reason:
`channels.md:374-384` forbids a Testing build reporting Stable; the 0.2.0 images showed
`v0.2.0 · Testing` for the same reason.

**REL-D6. One image format.** Chromium PNG at device scale factor 2: desktop 1440 by 900 CSS
pixels (2880 by 1800), phone 390 by 844 (780 by 1688); a crop keeps the scale. WebP through
`convert -strip -quality Q -define webp:method=6` with Q stepping 86, 80, 74, 68, 62 until the file
is at most 250,000 bytes; a target that does not fit at 62 fails. Light and dark files of one
pair have the same pixel size. Browser locale `en-GB`, time zone `UTC`. INSTALL, first-run,
README and Help Center figures are light unless the manifest says otherwise (as today); What's
new featured highlights have light and dark. Reason: `build_release_notes.py:96-101` caps a notes
image at 250 KiB and 2,880 pixels wide; the 0.2.0 images used the same settings.

**REL-D7. The source figures follow the stepped flow and are renamed.** New:
`install-04a-choose-connector.webp` (same name, new image), `install-04b-connect.webp`,
`install-04c-test.webp`, `install-04d-choose-data.webp`, `install-04e-review.webp`,
`install-04f-source-saved.webp`. Deleted: `install-04-setup-sources.webp`,
`install-04b-source-index-pattern.webp`, `install-04c-source-save.webp`,
`install-04d-source-saved.webp`. INSTALL figures are renumbered. Reason: the old names describe
the retired `SourceEditor`; reusing them for other content would mislead anyone diffing images.

**REL-D8. Published 0.2.0 records are history.** No edit to `docs/releases/notes/0.2.0.json`,
`docs/assets/releases/0.2.0/`, `docs/releases/0.2.0.md` (except a link), or the 0.1 pages.
Reason: update ids and published notes never change (`AGENTS.md` process rule); the records
tests pin them (`backend/tests/test_round16_wp17d_records.py`).

**REL-D9. Every unreleased 0.2.1 image is retaken where its interface changed, under the same
id and file name.** The Round 17 and Round 18 images show the top bar Round 19 retired (the
**Updates unavailable** button and the amber release chip); the trial view now opens on six
sections; CHATUI replaces the chat page; LOGS adds the Kind column to the event table. Alt texts
are rewritten from the new captures. Reason: users of 0.2.0 receive all four 0.2.1 updates at
once; a highlight's figure must match the build they install.

**REL-D10. Date the three earlier 0.2.1 updates by their `Testing` merge days.**
`0.2.1.2026-12` (Round 17) 2026-12-03, `0.2.1.2026-12-r18` 2026-12-10, `0.2.1.2026-12-r19`
2026-12-14, in part 1. The Round 20 update stays undated on `Testing`; the frozen preparation
gives it the release date (`channels.md:218-221`). Reason: four updates dated on one release day
would render four identical date headings (`build_release_notes.py:695-696`); the 0.2.0 notes
dated each update when it reached `Testing`.

**REL-D11. One Round 20 update, four featured highlights, and the Round 19 order changed.**
Update id `0.2.1.2026-12-r20`. Featured: `chat-page`, `investigator-reads`, `daily-event-review`,
`health-page`. In the Round 19 update, `event-activity` and `logs-explorer` move to the front
(ids unchanged). The welcome for an account that last saw `0.2.0.2026-12` then lists
`chat-page`, `investigator-reads`, `daily-event-review`, `health-page`, `event-activity`
(`decide.ts:53-57` takes the featured highlights of the newer updates, newest first, at most
`MAX_DIALOG_HIGHLIGHTS` = 5 at `decide.ts:33`). Reason: the dialog is what a Stable operator sees
first after the update; the four operator asks of Round 20 and the event logs of Round 19 are the
release's headline.

**REL-D12. REL alone edits the shared release records.** `CHANGELOG.md`, `docs/releases/**`,
`README.md`, `INSTALL.md`, `DEPLOY.md`, `COMPATIBILITY.md`, `updater/README.md`, `AGENTS.md`,
`docs/HANDOFF.md`, `ROADMAP.md`, `docs/assets/screenshots/**`, `docs/assets/releases/0.2.1/**`.
The orchestrator appends `Journal.md`. Packages hand REL their lines (their SPEC section 10 or a
`HANDOFF-REL.md` in their research folder). Reason: five packages writing the same CHANGELOG
section in parallel produced conflict fixes in Rounds 18 and 19.

**REL-D13. Promotion is a tree replacement.** One commit whose parent is `origin/main` and whose
tree is exactly the accepted `Testing` tree, pushed as `claude/promote-0.2.1-<YYYY-MM-DD>` and
squash-merged into `main`. Reason: `Testing` and `main` histories diverge by design (every
promotion is a squash); the 0.1.12 and 0.2.0 promotions used this (Journal, 2026-11-30 06:15Z).

**REL-D14. The maintainer creates and pushes the tag.** REL prepares the exact commands; the
session's git proxy refused a tag push for 0.2.0 (Journal, 2026-12-02 08:20Z) and a tag is the
maintainer's authorisation (M4). Never retried or routed around.

**REL-D15. 0.2.1 is installable only after canonical acceptance, and that now includes the first
Console update.** M5 for 0.2.1: the v0.1.1 to v0.2.1 bootstrap on PostgreSQL Compose, the
Console-initiated supervised update from a bootstrapped 0.2.0 to 0.2.1 (the first time an
installed supervisor replaces itself in the field: `UPDATER_VERSION` moves from 0.2.0 to 0.2.1 at
`updater/agentic_soc_updater/__init__.py:6`), and the image-level rollback from 0.2.1 to 0.2.0.
Until they pass, the records say v0.1.1 remains the last Stable release verified as installable
(today's wording, `README.md:630-632`). Reason: 0.2.0's own M5 is still open (HANDOFF, ROADMAP);
the records must not claim more than the evidence.

**REL-D16. The rollback lane is repinned to v0.2.0.** `scripts/rollback_previous_release.json`
pins `45a4c31f` (the Round 14 merge) today; part 2a pins `57eab67601ea04d8fe21932cca55c2799530f169`
(the `v0.2.0` commit) with `"forward_contract": false`. If CI's "N to N-1 rollback acceptance"
lane then fails, the failure is a real 0.2.1 to 0.2.0 rollback finding: it is fixed or recorded
as a known limitation, never answered by restoring the old pin. Reason: N-1 for 0.2.1 is v0.2.0;
the lane's docstring already describes v0.2.0 as an N-1 (`scripts/rollback_lane.py:43-51`).
`forward_contract: true` is tried in a separate commit only if the false run is green, and kept
only if green.

**REL-D17. Release-status statements are flipped once, from one list.** Section 5.4 lists every
sentence that says what is Stable, what is a candidate, which tag to check out and which build
the bootstrap uses. Part 2b changes all of them in one commit. Part 1 touches only statements
that are false today. Reason: piecemeal flips left `docs/reference/compatibility.md:19` saying
"packages/images use `0.2.0`" a whole round after the version moved.

**REL-D18. Known issues are checked against the code, not carried forward.** The pasted PEM CA
issue (`INSTALL.md:554-557`) is fixed (`backend/app/es/client.py:67-94` builds an SSL context from
pasted text) and the index pattern default issue (`INSTALL.md:569-573`, `:1297`) belongs to the
retired editor (the stepped flow's field holds a real value, section 3.5): both are removed.
Single sign-on behind a TLS ingress (`INSTALL.md:839-848`) remains (the callback is built from
`request.base_url`, `backend/app/api/routes.py:6193-6197`; the backend image runs uvicorn without
trusting the Web container's forwarded headers, `backend/Dockerfile:57`): it reads "known issue
in 0.2.0 and 0.2.1" and gains a known-limitations entry.

**REL-D19. Every notes image is WebP.** HUNT SPEC 10.6 and HEALTH SPEC 10 name `.png` files; the
generator accepts only `.webp` (`build_release_notes.py:70`). REL writes WebP with the same
stems. Reason: avoid a notes build failure at the end.

**REL-D20. Highlight text fits the generator.** HUNT SPEC 10.5's body is longer than the
200-character summary (`build_release_notes.py:90`); REL splits it into a summary and details
(section 10.3). Every summary is checked by `build_release_notes.py --check` before commit.

**REL-D21. The pipeline is documented in the Help Center.** New page
`docs/development/screenshots.md` under **Develop and extend**. Reason: the next release's agent
must find it without reading this spec; `docs/development/testing.md` already holds the release
browser matrix and links to it.

**REL-D22. The pipeline's consistency test runs in the existing backend lane.**
`backend/tests/test_round20_rel_screenshots.py` reads the manifest and every Markdown and notes
reference. No CI workflow change. Reason: CI's docs lane runs named script tests only
(`.github/workflows/ci.yml:600-615`); a backend test runs with the suite automatically.

**REL-D23. The README's CI badge follows `main`.** `README.md:9` reads `branch=Testing`; part 2b
changes it to `branch=main`. Reason: the README is the default branch's landing page and `main`
is what operators install; contributors read `CONTRIBUTING.md`, which keeps `Testing`.

**REL-D24. The release record mirrors 0.2.0's.** `docs/releases/0.2.1.md` takes the sections of
`docs/releases/0.2.0.md` (intended tag date, What is new in subsections, compatibility and API
changes, upgrade steps, rollback, artifacts, signed plan, Help Center line, build identity,
tag checklist, maintainer actions, operator bootstrap and Console update, verification,
evidence, known limitations). Budget 60,000 characters (the 0.2.0 budget,
`backend/tests/test_round16_wp19_records.py:47`); the GitHub Release body cap is 100,000
(`scripts/check_version.py:26`).

**REL-D25. The intended tag date and the slip rule.** The frozen preparation names an intended
tag date; the CHANGELOG `[0.2.1]` heading, the notes `date` and the Round 20 update's date take
it. If the tag slips past it, a re-date goes through `Testing` (heading, notes date, the Round 20
update date, the release page's intended date; regenerate notes and knowledge) and a fresh
promotion follows. The three earlier updates keep their dates. Reason: no gate compares the dates
with the tag day; 0.2.0 slipped twice.

**REL-D26. After the tag, one records change on `Testing`, not promoted.** It records the tag
commit, the release and documentation runs, the M5 results and what is installable, and opens the
next candidate's work. Reason: the tag happens after the frozen tree; the 0.2.0 facts were
recorded the same way in Round 17.

**REL-D27. Browser acceptance twice: on the prepared candidate and on the exact `main` commit.**
The release-candidate browser matrix (`docs/development/testing.md:129-246`) runs on a
Stable-stamped build of the frozen preparation's head (its receipt joins that pull request as a
research-only file, which no build includes), and again on a Stable-stamped build of the merged
`main` commit before the tag, with the focused What's new check (the welcome once per update, new
accounts marked seen, "Released <date>"); that second receipt goes to `Testing` in the records
change after the tag (REL-D26). The harness is committed beside the receipts in
`docs/research/2026-12-round20/rel/acceptance/`. Reason: `testing.md:244-246` requires the complete
matrix on the final promoted `main` commit; the 0.2.0 harness lived in a scratchpad and could not
be rerun.

**REL-D28. Generated files are regenerated once, by REL, on the merged tree.** In part 2a:
`npm run gen:types`, `npm run gen:console-map`, `python3 scripts/build_app_knowledge.py`,
`python3 scripts/build_release_notes.py`. Packages may regenerate on their branches; the merged
tree's regeneration is authoritative. Reason: HEALTH SPEC 7.4 and HUNT SPEC 7.3 both name this as
an integration step; one owner avoids churn.

**REL-D29. No local address, port, path or secret in any image or record.** Before every capture
the pipeline scans the visible text for loopback addresses, the ports it chose, its scratch
directory, the generated passwords and keys; a hit fails that target. Reason: the fresh scene
runs on loopback and the Test step's evidence can name the resolved address.

**REL-D30. The pipeline runs with a clean environment.** Each child process gets an allowlist
(`PATH`, `HOME`, `LANG=C.UTF-8`, `TZ=UTC`, the scene's own variables), never the caller's
provider keys, `AWS_*` or proxy variables. Reason: in the spec phase the sandbox's AWS variables
made a "fresh" install report AWS credentials as configured (section 3.5).

---

## 3. Verified current state

### 3.1 Release machinery (as of `92ace0fe`)

| Fact | Where |
|---|---|
| `VERSION` is `0.2.1`; `UPDATER_VERSION` `0.2.1`; frozen base hash unchanged since v0.2.0 | `VERSION:1`, `updater/agentic_soc_updater/__init__.py:6`, `deploy/update-base-v1.sha256:1` |
| `v0.2.0` exists as an annotated tag on `57eab676`, which is `origin/main`'s HEAD; `origin/Testing` is `92ace0fe` | remote tags and branches, read-only listing |
| A release ref is `refs/heads/main`, a `v*` tag, or a pull request into `main` | `scripts/check_version.py:95-105` |
| On a release ref: notes `released`, dated like the `[X.Y.Z]` heading, every update dated; `[Unreleased]` body exactly `No changes yet.`; release body at most 100,000 characters | `scripts/check_version.py:184-254` |
| On every ref: a dated `## [0.2.1] - YYYY-MM-DD` heading must exist, the release page must carry seven markers | `scripts/check_version.py:844-882` |
| The placeholder heading `## [0.2.1] - 2026-12-09` with "Testing candidate ... not yet tagged" | `CHANGELOG.md:1195-1198` |
| `[Unreleased]` holds Rounds 17 to 19 (Added, Changed, Fixed, Deprecated, Removed, Security, Upgrade notes) | `CHANGELOG.md:13-1193` |
| Notes `0.2.1.json`: status `testing`, no date, three undated updates (`0.2.1.2026-12-r19`, `-r18`, `0.2.1.2026-12`) | `docs/releases/notes/0.2.1.json` |
| Notes limits: title 80, summary 200, detail 280, 12 details, 8 featured, 40 highlights, alt 40 to 400, caption 160, image 250 KiB and 2,880 px, WebP only, featured needs light and dark | `scripts/build_release_notes.py:70`, `:87-101`, `:531-532` |
| Undated updates render under "Not yet released"; each update gets its own `### <date>` heading | `scripts/build_release_notes.py:691-696` |
| The dialog takes the featured highlights of the newer updates, at most five | `webui/src/soc/whats-new/decide.ts:33`, `:53-57` |
| The bundled-notes tests pin the newest id `0.2.1.2026-12-r19` and the welcome order | `webui/src/soc/whats-new/__tests__/decide.test.ts:124-180` |
| The release workflow requires the tag commit to be `origin/main`'s HEAD and runs `check_version.py` as Stable | `.github/workflows/release.yml:29-57` |
| Documentation publishes only from the exact `v*` tag | `.github/workflows/docs.yml:13-24`, `channels.md:167-172` |
| CI: 18 named lanes, the image build matrix of 3, and the fail-closed `CI passed` | `.github/workflows/ci.yml` (job names) |
| Release workflow, documentation workflow, bootstrap script and updater code unchanged since v0.2.0 except the updater version and the backend lane timeout | `git diff 57eab676 HEAD -- .github deploy updater scripts/bootstrap-updater.sh` |
| The rollback lane pins the Round 14 merge `45a4c31f` | `scripts/rollback_previous_release.json:2` |
| Records tests that pin release sentences (keep them green or change them with a reason) | `backend/tests/test_round16_wp19_records.py`, `test_release_version_guards.py`, `test_round16_wp17c_records.py`, `test_round16_wp17d_records.py`, `test_round16_whats_new.py`, `test_docs_round16_helpcenter.py` |

### 3.2 The 0.2.1 records today

- `docs/releases/0.2.1.md` (311 lines, 21,974 characters) is a candidate page: its "What is new"
  lists Round 19 first, then Round 18, then Round 17 without grouping, and it lacks the 0.2.0
  page's artifacts, signed plan, rollback evidence, maintainer actions and verification sections.
- `docs/releases/known-limitations.md:168` heads the section "Version 0.2.1 (Testing candidate)"
  with "listed in the `[Unreleased]` section of the changelog until the release is cut".
- `CHANGELOG.md:482-500` (Changed, "Version 0.2.1") counts Rounds 17, 18 and 19 and 16 images.
- `docs/releases/whats-new.md` is generated; it shows "Testing candidate, not yet released."

### 3.3 The audit: stale documents and screenshots

Each row: what is wrong today, the fix, and the part that fixes it. "2b" rows are release-status
statements flipped by the frozen preparation (section 5.4); they are true but dated today.

**Screenshots**

| Id | File (referenced at) | What is wrong | Fix | Part |
|---|---|---|---|---|
| S1 | `docs/assets/screenshots/install-04a-choose-connector.webp` (`INSTALL.md:519`) | The retired `SourceEditor` catalog (committed `c4227bd8`, 2026-11-13) | Retake: step 1 of the stepped flow with its step rail | 1 |
| S2 | `install-04-setup-sources.webp` (`INSTALL.md:535`) | Top of the retired editor, nonexistent host, empty key | Delete; `install-04b-connect.webp` | 1 |
| S3 | `install-04b-source-index-pattern.webp` (`INSTALL.md:558`) | Retired editor's TLS and mapping fields | Delete; `install-04c-test.webp` | 1 |
| S4 | `install-04c-source-save.webp` (`INSTALL.md:581`) | Retired editor's footer (Add source) | Delete; `install-04d-choose-data.webp`, `install-04e-review.webp` | 1 |
| S5 | `install-04d-source-saved.webp` (`INSTALL.md:590`, `docs/getting-started/first-run.md:267`) | Old list row; the row now reads "Elasticsearch · Pull · 1 secret configured" | Delete; `install-04f-source-saved.webp` | 1 |
| S6 | `install-03`, `install-05`, `install-06`, `install-07` (`INSTALL.md:504`, `:605`, `:636`, `:660`; `first-run.md:194`, `:282`, `:339`, `:378`) | Captured in Rounds 15 and 16; not proven current | Retake in the same fresh pass | 1 |
| S7 | `install-01`, `install-01b`, `install-02a`, `install-02`, `sign-in-code-step` (`INSTALL.md:428`, `:442`, `:465`, `:474`; `first-run.md:72`, `:97`, `:109`, `:141`, `:163`) | Round 17 captures; consistent pass needed | Retake in the same fresh pass | 1 |
| S8 | `workspace-chat.webp` (`README.md:182`) | Shows `v0.2.0 · Testing` and **Updates unavailable** (Round 16 capture, `72eafaf4`); CHATUI replaces the page | Retake in part 1, again in part 2a | 1, 2a |
| S9 | `settings-models.webp` (`README.md:206`) | `v0.2.0 · Testing`, the old top bar, the Settings section **Detection** (now **Correlation, risk, auto-close**) | Retake | 1, 2a |
| S10 | `help-center.webp` (`README.md:210`, `INSTALL.md:1321`, `docs/getting-started/install.md:315`) | "Documentation 0.2 describes Agentic SOC 0.2.0" | Retake from the bundled `/docs/0.2/` | 1, 2a |
| S11 | `users-rbac.webp` (`INSTALL.md:706`) | `v0.2.0 · Testing`, old top bar | Retake with annotations 1 and 2 | 1, 2a |
| S12 | `users-add-user.webp` (`INSTALL.md:761`) | Round 16 capture | Retake | 1, 2a |
| S13 | `hero-overview-light`, `-dark`, `case-manager`, `sources`, `dashboards-library`, `runbooks`, `audit-log` (`README.md:17-18`, `:178`, `:186`, `:192`, `:196`, `:200`, `:214`; `quickstart.md:111-112`, `:248`, `:266`; `INSTALL.md:146-147`) | Current (Round 19, `92ace0fe`); the shell may change in Round 20 | Retake in part 2a only | 2a |
| S14 | `docs/assets/releases/0.2.1/runbook-trials-{light,dark}.webp` (notes `0.2.1.2026-12`) | Retired top bar; the trial view now opens on Overview of six sections | Retake, same names; new alt text | 1, 2a |
| S15 | `sign-in-code-{light,dark}.webp` (notes `0.2.1.2026-12`) | Round 17 capture | Retake, same names | 1 |
| S16 | `investigate-logs-{light,dark}.webp`, `visual-summary-{light,dark}.webp` (notes `-r18`) | Retired top bar (both); CHATUI replaces the chat page (`investigate-logs`) | Retake, same names; `investigate-logs` again after CHATUI | 1, 2a |
| S17 | `logs-explorer`, `event-activity`, `source-test`, `runbook-trial-telemetry` (notes `-r19`) | Current; LOGS adds the Kind column to the event table (`logs-explorer`, `event-activity`) | Retake in part 2a | 2a |

**Documents**

| Id | File:line | What is wrong | Fix | Part |
|---|---|---|---|---|
| D1 | `INSTALL.md:495-500` | "a source is saved when you choose **Add source**" | **Save source** (the stepped flow's last step, `webui/src/soc/sources/add/AddSourceSteps.tsx:67-74`) | 1 |
| D2 | `INSTALL.md:513-600` | Stage 2 describes the retired editor: "19 connectors" with a **?** per card, "source editor generated from the manifest", figures 7 to 9 "top to bottom", **How to add**, **Auto-Correlate**, **Choose a different connector**, the **Feeds** block, **Add source** | Rewrite as the six steps (Choose a connector, Connect, Test, Choose data, Map fields, Review and save) with figures 6 to 11 and their tables; push receivers' steps in one paragraph; the wording matches `first-run.md:203-261` | 1 |
| D3 | `INSTALL.md:553-557` | Known issue in 0.2.0: pasted PEM unusable | Fixed (`backend/app/es/client.py:67-94`, CHANGELOG `[Unreleased]` Fixed "Sources read what they say"); say **CA certificate (PEM)** takes pasted PEM text or a mounted path | 1 |
| D4 | `INSTALL.md:568-573`, `:1297` | Known issue: the displayed index pattern default not counted | Retired with the editor; the Connect step's **Index pattern to test** holds `all-logs-*` as a value; delete the warning and the troubleshooting row | 1 |
| D5 | `INSTALL.md:644` | "as soon as you save it with **Add source**" | **Save source** | 1 |
| D6 | `INSTALL.md:925-926` | "Pull connectors in 0.2 are Elasticsearch, OpenSearch and Wazuh (through its indexer)" | OpenSearch and the Wazuh indexer can be saved but this backend reads Elasticsearch only in 0.2.1 (`COMPATIBILITY.md:62-69`, `docs/sources/support-matrix.md:30-31`) | 1 |
| D7 | `INSTALL.md:932-935` | **Paste a sample record (optional)** and **Suggest mappings** "once the source is saved" | Say where they are today: the source page's **Configuration** tab, field mapping section (`webui/src/soc/sources/sections/FieldMappingSection.tsx`); verify the labels in the capture | 1 |
| D8 | `INSTALL.md:839-848` | SSO behind a TLS ingress "known issue in 0.2.0" | Still true (REL-D18): "known issue in 0.2.0 and 0.2.1"; add a known-limitations entry | 1 |
| D9 | `INSTALL.md:116` | "five simulated sources" omits the Demo's read-only Elasticsearch (ECS logs) source | Add it (as `docs/getting-started/demo.md:84` does) | 1 |
| D10 | `INSTALL.md:369-395` | "real output from a local run of the 0.2.0 demo backend" with `"version": "0.2.0"` | Paste real 0.2.1 output from the pipeline's fresh backend (version, `release_channel`, a commit, `provenance_complete`); no local address in the pasted text beyond the documented `127.0.0.1:8088` the guide already uses | 1 |
| D11 | `INSTALL.md:427-1323` figure numbers | Figures 6 to 10 become six figures, so every later figure moves up one | Renumber to Figures 1 to 17 (AI runtime 12, Review and launch 13, after launch 14, roles 15, Add user 16, Help Center 17); fix every "Figure N" and "figures N to M" reference | 1 |
| D12 | `README.md:74`, `:335` | "3 pull connectors (Elasticsearch, OpenSearch, Wazuh indexer)" with no caveat | Add "OpenSearch and the Wazuh indexer can be saved but are not read yet (see COMPATIBILITY.md)" | 1 |
| D13 | `README.md:171-173` | "(the Workspace Chat, Settings and Help Center views 0.2.0)" | Remove once S8 to S10 are retaken: "The product views show version 0.2.1" | 1 |
| D14 | `README.md:398-402` | "real output from a demo run of 0.2.0" | Real 0.2.1 output | 1 |
| D15 | `docs/getting-started/install.md:270-300` | Sample responses read 0.2.0 | Real 0.2.1 output (same run as D10) | 1 |
| D16 | `docs/getting-started/first-run.md:203-268` | The stepped flow is described in prose with no figure except the old saved list; line 263 omits "1 secret configured" | Add figures `install-04b-connect`, `install-04c-test`, `install-04d-choose-data`, `install-04f-source-saved` with figcaptions; fix the list sentence | 1 |
| D17 | `docs/reference/compatibility.md:19` | "packages/images use `0.2.0`" | `0.2.1` | 1 |
| D18 | `docs/releases/0.2.md:12-14` | "Version 0.2.1 adds runbook trials, the case Summary, the restored sign-in page and longer runbooks" (Round 17 only) | Name Rounds 18 and 19 now (event logs, the Logs explorer, source pages, chat log investigations, the visual Summary); Round 20 in 2a | 1, 2a |
| D19 | `CHANGELOG.md:482-500` | "Version 0.2.1 ... (Rounds 17, 18 and 19)", "three updates", "16 images" | Rounds 17 to 20, four updates, the image count after 2a; the screenshots sentence names every retaken image | 2a |
| D20 | `CHANGELOG.md:13` | No Round 20 entries | Add the packages' lines (section 10.1) under Added, Changed, Fixed, Upgrade notes | 2a |
| D21 | `docs/releases/known-limitations.md` | No Round 20 entries; no SSO ingress entry | Add both (SSO in part 1, Round 20 in 2a) | 1, 2a |
| D22 | `docs/operations/upgrades.md:500-567` | "Changes made for 0.2.1" lacks Round 20 (the `hunts` namespace, the daily review off by default, investigator log access off by default, the `hunts` permission, LOGS's cases mapping extension if it ships) | Add | 2a |
| D23 | `README.md` "Key capabilities" (`:70-170`) | No hunting, daily review, investigator log access, record kinds or Health page | Add four bullets | 2a |
| D24 | `AGENTS.md` sections 4, 5 #10, 7, 10; `docs/HANDOFF.md:8-60`; `ROADMAP.md:14-26`, section L | No Round 20; baseline figures of Round 19 | Round 20 bullet, modules, baseline figures, HUNT's #10 sentence (HUNT SPEC 10.7), ROADMAP L ticks | 2a |
| D25 | `scripts/rollback_previous_release.json:2` | Pins Round 14, not N-1 | v0.2.0 commit (REL-D16) | 2a |
| D26 | `webui/src/soc/whats-new/__tests__/decide.test.ts:124-180` | Pins `-r19` as newest and the Round 19 welcome order | Pin `-r20` and the REL-D11 order | 2a |
| D27 | `CHANGELOG.md:1195-1198` | Placeholder dated heading for a candidate | The release heading with the intended tag date and a summary paragraph like `[0.2.0]`'s | 2b |
| D28 | `docs/releases/0.2.1.md` (whole) | Candidate page | Final record (REL-D24) | 2a draft, 2b final |
| D29 | `docs/releases/known-limitations.md:168-171` | "(Testing candidate)", "[Unreleased] ... until the release is cut" | "Version 0.2.1"; "listed under `[0.2.1]` in the changelog" | 2b |
| D30 | Section 5.4's list | Release-status statements | Flip | 2b |

**Checked and current** (no change): `docs/index.md:14-20` (the "Matched to this app" note reads
0.2.1); `DEPLOY.md:8` (0.2.1); `docs/getting-started/first-run.md:203-261` (the six steps match
the code); `COMPATIBILITY.md:62-69` and `docs/sources/support-matrix.md:30-31` (OpenSearch and
Wazuh); `.github/release.yml`; the 0.1 and 0.2.0 records.

### 3.4 The screenshot inventory

26 images in `docs/assets/screenshots/` (all 2880 by 1800 WebP, 27,910 to 241,280 bytes) and 16
in `docs/assets/releases/0.2.1/` (2880 by 1800, 30,382 to 225,160 bytes). `mkdocs.yml:116-125`
keeps the seven README-only images out of the bundled Help Center. No script in the repository
reproduces any of them (searched: `scripts/`, `webui/scripts/`, `docs/research/**` for
`screenshot(`; only CHATUI's before and mockup scripts exist).

### 3.5 The spec-phase prototype (proof for REL-D4)

`prototype/es_stub.py`, `prototype/hosts_shim/sitecustomize.py` and
`prototype/walk-add-source.mjs` in this folder. Run on loopback against an empty backend with
auth on:

- The real `AsyncElasticsearch` client (8.12) answered `info`, `security.authenticate`,
  `security.has_privileges`, `indices.resolve_index`, `field_caps`, `search` with aggregations,
  `open_point_in_time`, a PIT search, `close_point_in_time` and `indices.get_settings` against the
  stub (5,064 documents in 29 indices).
- `POST /api/sources/test`, five groups, `https://` replaced by `http://elasticsearch:9200`:
  C1 warn (http), C2 pass, C3 pass (key `agentic-soc-read`), C4 warn (the prototype grants
  `monitor`), C5 pass, C6, C7, C11, C12 pass, C13 warn (`user.name` on 64%), C8 pass, C9 info (no
  `event.ingested`), C10 pass, C14 info (0% alerts on `logs-*`), C15 info, C18 warn, C22 pass,
  C23 pass, C16 warn (60 minutes back), C17 pass, C21 pass.
- The wizard walk reached every step: Choose a connector (19 cards, OpenSearch and Wazuh marked
  "Not read by this backend yet"), Connect (fields: Display name, Source ID, Elasticsearch URL,
  API key (read-only), CA certificate (PEM) with **Choose a .pem or .crt file**, Verify TLS
  certificates, Index pattern to test, which holds `all-logs-*` as its value), Test ("Works, with
  5 warnings", 12 passed, 5 warnings, 4 info), Choose data (Feed 1, **Check pattern**, Role with
  "Suggested: Events, because 0% of documents are event.kind: alert."), Map fields (**Test
  again**), Review and save (**Save source**), and the list ("1 enabled", "Production SIEM",
  Primary, "Elasticsearch · Pull · 1 secret configured", Edit, Remove, toast "Source saved. It is
  the primary source.").

Findings the pipeline must handle:

1. uvicorn's default loop (uvloop) resolves names without `socket.getaddrinfo`, so the shim did
   nothing until the backend ran with `--loop asyncio`.
2. The sandbox's AWS variables made the fresh install report AWS keys as configured (REL-D30).
3. A Vite server started through `npx` left an orphan child after its parent was stopped: start
   Vite with `node <webui>/node_modules/vite/bin/vite.js` in its own session and stop the group.
4. The wizard opens in the dark theme on a fresh install; the theme must be set before capture.
5. The "Source saved" toast covers the footer for a few seconds; wait for it to leave.
6. The test's "Tested ... UTC+0" line follows the browser zone (REL-D6 fixes it at UTC).

Spec-phase screenshots for review (PNG, not committed): the scratchpad's `round20/rel/proto-shots/`
folder: `b-datasources`, `c-choose`, `d-connect`, `d-connect-filled`, `e-test`, `f-data`, `g-map`,
`h-review`, `i-saved`.

---

## 4. Contracts

### 4.1 Configuration

No product configuration key. The pipeline reads these environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `PLAYWRIGHT_MODULE` | the Console's `webui` folder, then `node_modules` beside the script | A folder whose `node_modules` holds `playwright` |
| `SHOTS_CONVERT` | `convert` on `PATH`, else `magick` | ImageMagick binary |
| `SHOTS_KEEP_PNG` | unset | A folder to keep the raw PNGs in (outside the repository) |

Validation: a missing Playwright, ImageMagick, OpenSSL, backend virtual environment or Console
`node_modules` stops the run before any process starts, with one sentence naming what is missing.

### 4.2 Models and types

No backend model or `webui/src/lib/types.ts` change. The release-notes schema stays 1
(`build_release_notes.py:46`). New file format: `scripts/screenshots/manifest.json`, schema 1:

```json
{
  "schema": 1,
  "targets": [
    {
      "id": "install-04c-test",
      "out": "docs/assets/screenshots/install-04c-test.webp",
      "scene": "fresh",
      "step": "fresh.test",
      "viewport": "desktop",
      "theme": "light",
      "crop": null,
      "motion": false,
      "annotate": [{"n": 1, "target": "summary"}, {"n": 2, "target": "continue"}],
      "used_by": ["INSTALL.md", "docs/getting-started/first-run.md"]
    }
  ]
}
```

- `id`: unique, `^[a-z0-9][a-z0-9-]{0,63}$`.
- `out`: a repository path under `docs/assets/screenshots/` or `docs/assets/releases/0.2.1/`,
  ending `.webp`; unique.
- `scene`: `fresh` or `demo`. `step`: the name of a step function in `capture.mjs` (one step may
  serve several targets).
- `viewport`: `desktop` (1440 by 900) or `phone` (390 by 844). `theme`: `light` or `dark`.
- `crop`: `null` or `{"x","y","width","height"}` in CSS pixels, or `{"selector": "..."}` (the
  element's box, padded 16 CSS pixels).
- `motion`: `true` keeps animation (the sign-in backdrop); otherwise the context uses
  `reducedMotion: "reduce"`.
- `annotate`: numbered amber outlines; each `target` is a key the step function resolves to a
  locator.
- `used_by`: every file that references the image; the consistency test checks it both ways.
- `pair`: for a `-light`/`-dark` pair, the other target's id (same size enforced).

### 4.3 Routes

None added. The pipeline uses existing routes only: `POST /api/setup/account`,
`POST /api/auth/login`, `PUT /api/prefs/user` (theme), `POST /api/users`, the account password
and MFA enrolment routes, `POST /api/demo/enable` (through `scripts/run-demo.sh`),
`GET /api/health/live`, `/ready`, `/build-info`.

### 4.4 Audit actions

None added. The fresh scene writes ordinary audit rows into its throwaway in-memory store, which
is discarded with the process.

### 4.5 Storage

No KV namespace, index, table or mapping. Images only. `mkdocs.yml` `exclude_docs` lists every
image used only by `README.md` or `INSTALL.md` (today `mkdocs.yml:116-125`); part 1 adds
`install-04a-choose-connector.webp` and `install-04e-review.webp` (INSTALL only) and keeps the
rest of the install figures in the bundle because `first-run.md` uses them. The pipeline writes
nothing into the repository except the manifest's `out` files; logs, PNGs, the throwaway CA and
the run report go to a temporary folder outside it.

### 4.6 SSE

None.

### 4.7 Demo behaviour

No Demo change. The `demo` scene runs `scripts/run-demo.sh` with `DEMO_MODE=seeded` (seed 1337),
signs in with the Demo's documented account, and turns the theme with `PUT /api/prefs/user`.
Counts in alt texts come from the capture (the corpus is relative to the clock; section 5.3).

### 4.8 When a dependency is unavailable

| What | Behaviour |
|---|---|
| A tool (Playwright, ImageMagick, OpenSSL, venv, `node_modules`) | The run stops before starting a process, exit 2, one sentence. |
| A port | The pipeline picks another free loopback port (up to 20 tries), then stops with exit 2. |
| A server that does not answer `GET /api/health/live` (backend) or `/` (Vite) in 120 s | The scene stops, every process it started is stopped, exit 1; nothing written. |
| A step that throws or times out (60 s per wait) | That target fails; the scene continues with the next target whose step does not depend on it; exit 1 at the end. |
| A privacy hit (REL-D29) or a luminance check | That target fails; its file is not written. |
| An image that does not fit 250,000 bytes at quality 62 | That target fails. |
| Interrupted (Ctrl+C, SIGTERM) | Every process group is stopped and confirmed gone; temporary files removed; files already replaced stay (each write is atomic: temporary file, then rename). |

### 4.9 The pipeline's command line

```text
backend/.venv/bin/python scripts/screenshots/take.py
    [--scene fresh|demo|all]       (default all: fresh, then demo)
    [--only ID[,ID...]]            targets to take; their scene starts alone
    [--list]                       print the manifest's targets and exit
    [--check-only]                 run nothing; validate the manifest and every reference
    [--report PATH]                write the run report (JSON) to PATH (outside the repository
                                   unless PATH is under docs/research/)
```

Exit 0 when every requested target was written; 1 when any failed; 2 for a setup error. The
report lists, per target: id, file, pixel size, bytes, quality used, mean luminance, the step's
`facts` (visible strings the step chose to print, for alt texts), duration and failure reason.

### 4.10 The What's new update (contract for part 2a)

- Update id `0.2.1.2026-12-r20` (`UPDATE_ID_RE`, `build_release_notes.py:64`; starts with
  `0.2.1.`). It is the first entry of `updates`. Undated on `Testing`; the frozen preparation
  dates it.
- Title "A rebuilt chat page, investigations that read your logs and a Health page" (73 of 80).
- Highlights in this order (ids, kind, area, featured, requires, open, help, screenshot); the
  exact copy is in section 10.3:

| Id | Kind | Area | Featured | Requires | Open | Help | Screenshot |
|---|---|---|---|---|---|---|---|
| `chat-page` | improved | chat | yes | | `chat` | `analyst/chat/` | `chat-page-{light,dark}.webp` |
| `investigator-reads` | new | cases | yes | `cases:read` | `case_manager` | `analyst/investigation/#what-the-investigator-reads` | `investigator-reads-{light,dark}.webp` |
| `daily-event-review` | new | detection | yes | `hunts:read` | `hunts` | `analyst/daily-event-review/` | `daily-event-review-{light,dark}.webp` |
| `health-page` | new | administration | yes | `settings:read` | `settings` | `operations/health-backup/#the-health-page` | `health-page-{light,dark}.webp` |
| `alerts-and-events` | improved | chat | no | | `chat` | `analyst/chat/#alerts-event-logs-and-undeclared-records` | `alerts-and-events-light.webp` |
| `hunting-in-chat` | new | chat | no | `hunts:run` | `chat` | `analyst/threat-hunting/` | `hunting-in-chat-light.webp` |
| `investigator-log-access` | new | automation | no | `settings:manage` | `settings` | `analyst/investigation/#what-the-investigator-reads` | none |

  `open` takes a Console page id from the regenerated console map
  (`build_release_notes.py:500-505`); `hunts` exists only after HUNT merges and the console map is
  regenerated. A `help` anchor must exist in the merged page; REL adjusts the anchor to the
  heading the package wrote and the generator refuses a page outside the nav.
- The Round 19 update's highlights are reordered: `event-activity`, `logs-explorer`,
  `source-test`, `runbook-trial-telemetry`, `source-keys`, `interface`. No id, text or image
  changes because of the order.
- Release-level fields (part 2a): title "A rebuilt chat page, event logs, a daily review and a
  Health page" (65 of 80); summary in section 10.3 (187 of 200); `docs` stays
  `releases/0.2.1/`.

### 4.11 The release records contract (what `main` and the tag require)

From `scripts/check_version.py:184-254` and `:844-912`, the frozen tree must have: `[Unreleased]`
reading exactly `No changes yet.`; `## [0.2.1] - <date>` with the Rounds 17 to 20 entries under
it; notes `status: released`, `date` equal to that heading's date, every update dated; the
release page with its seven markers and at most 100,000 characters with the commit marker;
`VERSION`, backend, updater, Web package and lock, and OpenAPI all `0.2.1`; `docs/index.md`,
`channels.md` and `documentation-versions.md` naming `0.2`.

---

## 5. Behaviour in detail

### 5.1 The pipeline

**Files.** `scripts/screenshots/take.py` (orchestrator, stdlib only), `capture.mjs` (Playwright
runner; one module, step functions grouped by scene), `manifest.json`, `es_stub.py`,
`hosts_shim/sitecustomize.py`, `totp.py` (RFC 6238 with `hmac` and `struct`, for the MFA
account). Python files pass the fatal ruff selection the CI applies to `scripts/`.

**Order of a run.** (1) Validate the manifest (schema, unique ids and outputs, every `step`
known to `capture.mjs --list-steps`). (2) For each scene in order: start its processes, wait for
health, run `capture.mjs` with the scene's targets (one browser, one context per target), encode
each PNG, check it, replace the output file atomically, stop the processes and confirm they are
gone. (3) Write the report. (4) Print a summary: written, unchanged (byte-identical), failed.

**Ports.** Each server gets a free loopback port: bind a socket on a random port in a high
range, close it, use it; retry up to 20 times. The ports never appear in a capture (REL-D29).

**Processes.** `subprocess.Popen(..., start_new_session=True, env=<allowlist>)`. Stop: `SIGTERM`
to the process group, wait 10 s, `SIGKILL`, then `os.killpg(pgid, 0)` must raise
`ProcessLookupError`. A `try/finally` and a signal handler guarantee the stop on every exit path.
The pipeline never stops a process it did not start.

**Browser context per target.** `viewport` and `deviceScaleFactor: 2`, `locale: "en-GB"`,
`timezoneId: "UTC"`, `colorScheme` equal to the theme, `reducedMotion: "reduce"` unless `motion`.

**Before each capture.** Wait until: `document.fonts.ready`; no element with
`aria-busy="true"`; no toast (the Sonner region empty) or 6 s passed after the last; the What's
new dialog closed (click **Got it**, as `docs/research/2026-12-round20/chatui/before/capture-before.mjs`
does); no route transition in progress (two animation frames with no layout change). Then the
privacy scan: `document.body.innerText` must not contain `127.0.0.1`, `localhost`, `::1`, any
port the pipeline chose, the temporary folder's name, a generated password or the stub's key.
Then annotations, then `page.screenshot` (or the crop).

**Annotations.** An injected overlay (not part of the page's DOM tree that axe or the app reads):
a 3 CSS pixel amber outline (about `rgb(235, 155, 20)`, matching today's figures) with 8 px
radius around the target's box, and a 24 px amber circle with the number in a dark ink at its
top-left corner, offset 10 px outward. Removed after the capture.

**Encoding and checks.** `convert in.png -strip -quality Q -define webp:method=6 out.webp` with
the REL-D6 ladder. Checks: width at most 2,880; desktop targets without a crop exactly 2880 by
1800 and phone 780 by 1688; bytes at most 250,000; mean luminance (`convert out.png -colorspace
Gray -format "%[fx:mean]" info:`) above 0.5 for `light`, below 0.5 for `dark`; a pair has equal
sizes.

**Performance.** The fresh scene takes about 4 minutes (most of it the test step and the Vite
start); the Demo scene about 6 minutes for 40 targets after `run-demo.sh` is ready (its `predev`
builds the Help Center bundle first). Budget: a full run under 20 minutes on the sandbox.

**Restart.** A run is idempotent: it rebuilds both scenes from nothing each time. `--only` reruns
one target.

### 5.2 The fresh scene, step by step

1. **Throwaway TLS.** OpenSSL in the temporary folder: a CA (`CN=Agentic SOC docs capture CA`,
   1 day) and a server certificate for `DNS:elasticsearch`, 1 day. Deleted at the end.
2. **The stand-in.** `es_stub.py --port <p> --cert <server.pem> --key <server.key> --index-prefix
   all-logs-`: the Demo ECS corpus (`engine/demo_elastic.DemoElasticSource(seed=1337)`) copied into
   indices named `all-logs-events-YYYY.MM.DD` and `all-logs-alerts-YYYY.MM.DD`, `@timestamp`
   typed as a date (`set_log_field_types`), identity `agentic-soc-read`, privileges index `read`
   and `view_index_metadata` on `all-logs-*`, no cluster privilege (so C4 passes "Read only" and
   C5 reads Not permitted, as with the documented key, `INSTALL.md:955`). Every request answers
   with `X-Elastic-Product: Elasticsearch`. The handler serialises the in-memory client's calls on
   one event loop thread (`asyncio.run_coroutine_threadsafe`) under a threaded server, so a
   paused `_search` does not block the control path. Control (loopback only, used by the
   pipeline): `POST /_stub/pause` makes `_search` wait until `POST /_stub/resume` or 120 s.
3. **The backend.** From `backend/`: `.venv/bin/python -m uvicorn app.main:app --loop asyncio
   --host 127.0.0.1 --port <b>` with `AUTH_ENABLED=true`, `AUTH_SEED_ADMIN=false`, a random
   `AUTH_JWT_SECRET` of 64 hex characters, `AUTH_COOKIE_SECURE=false`,
   `SECURITY_HEADERS_ENABLED=true`, `TLSOC_VERSION` from `VERSION`, `TLSOC_RELEASE_CHANNEL=testing`,
   `TLSOC_BUILD_SHA` and `TLSOC_BUILD_DATE` from `git log -1`, `AGENTIC_SOC_SHOT_HOSTS=
   elasticsearch:9200=127.0.0.1:<p>`, `PYTHONPATH=<scripts/screenshots/hosts_shim>`, and nothing
   else from the caller (REL-D30). State in memory.
4. **The Console.** `node <webui>/node_modules/vite/bin/vite.js --host 127.0.0.1 --port <w>
   --strictPort` with `BACKEND_URL=http://127.0.0.1:<b>` and the same `TLSOC_*` stamps.
5. **Captures, in order** (light unless stated):
   - `install-01-create-admin`: the first screen; fill `soc-admin`, `SOC Administrator`, a
     generated password twice; annotate 1 to 5 (`INSTALL.md:432-438` table).
   - `install-01b-secure-account`: after **Create admin & sign in**.
   - **Skip for now & continue**; then sign out through the account menu.
   - `install-02a-sign-in-username` (username typed, annotate 1 and 2), `install-02-sign-in`
     (password masked, **Remember me** visible, annotate 1 to 3). `motion: true` for both.
   - Sign in. Set the theme to light (`PUT /api/prefs/user`), reload.
   - `install-03-setup-workspace` (annotate 1 to 3), **Continue**.
   - **Add your first source**: `install-04a-choose-connector` (annotate the search box and the
     Elasticsearch / ELK card).
   - Choose **Elasticsearch / ELK**. Display name `Production SIEM`; Elasticsearch URL
     `https://elasticsearch:9200`; API key a generated throwaway string; CA certificate: paste the
     throwaway CA PEM; Index pattern to test `all-logs-*`. `install-04b-connect` (annotate URL,
     key, CA, index pattern, **Test connection**).
   - **Test connection**; wait until the summary line reads "Works" or a final state and no
     check is running. `install-04c-test` (annotate the summary and **Continue** or
     **Continue with warnings**). The step's `facts` print the summary and every check line.
   - Continue: `install-04d-choose-data` (annotate the pattern, **Check pattern** and the role
     choice with its suggestion).
   - Continue to Map fields, then to Review: `install-04e-review` (annotate **Save source**).
   - **Save source**; wait for the toast to leave: `install-04f-source-saved` (annotate the row and
     **Continue**).
   - **Continue**: `install-05-setup-ai-runtime` (annotate the OpenAI field and **Skip for now**).
   - **Skip for now**: `install-06-setup-review` (annotate the readiness rows and **Launch Agentic
     SOC**).
   - `POST /_stub/pause`; **Launch Agentic SOC**; `install-07-after-launch` (the empty state, as
     the docs describe "before any data has been triaged"); `POST /_stub/resume`.
   - MFA account through the API: `POST /api/users` (`analyst-1`, role Analyst Tier 1, a
     generated temporary password), sign in as `analyst-1` and change the password, enrol TOTP
     (the secret stays in memory; `totp.py` computes codes), sign out.
   - `sign-in-code-step`: sign in as `analyst-1` in the browser; on **Enter your code** type the
     first three digits of the current code; capture with the caret in the fourth box.
     `motion: true`. The same step, switched with the sign-in page's own **Light** and **Dark**
     buttons, gives the notes pair `sign-in-code-light` and `sign-in-code-dark`.
   - The sign-in page has no session theme: every sign-in capture sets its theme with the page's
     own buttons, never the browser preference alone.
6. Stop Vite, the backend and the stand-in; delete the temporary folder.

The URL field in `install-04b-connect` shows `https://elasticsearch:9200`, the address an
operator on the Compose network types (`first-run.md:218-220`); the backend really connects to
the stand-in under that name. If the TLS stand-in cannot be made to pass C2 within the build, the
fallback is `http://elasticsearch:9200` (proven in the spec phase): C1 then warns that the address
uses http, the figure keeps the warning, and the INSTALL table says to use https in production.

### 5.3 The Demo scene, step by step

1. `DEMO_MODE=seeded BACKEND_PORT=<b> WEBUI_PORT=<w> ./scripts/run-demo.sh` in its own session
   (it builds the Help Center bundle, starts the backend and Vite, completes setup and turns on
   the seeded Demo). Wait for `GET /api/health/live` and the Console.
2. Sign in with the Demo's documented account (`scripts/run-demo.sh:143-144`), close What's new,
   set the theme per target.
3. Targets (part 1 list; part 2a adds section 10.3's):

| Target | Route and state |
|---|---|
| `hero-overview-light`, `hero-overview-dark` | `#/overview`, top of the Cyber Defence Center |
| `case-manager` | Case Manager, Active, an escalated case on Summary (the first case with status escalated and a true positive verdict) |
| `workspace-chat` | Chat, a new conversation whose answer ends with a new-cases-by-severity table with top rules and follow-ups (today's image is the conversation "New cases to triage"; the builder records the exact question in `capture.mjs`); after CHATUI, the state CHATUI hands REL |
| `sources` | Sources list |
| `dashboards-library` | Overview's Dashboards library |
| `runbooks` | Runbooks library with the Trials panel |
| `audit-log` | Audit log, default scope |
| `settings-models` | `#/settings?s=models` |
| `users-rbac` | `#/settings?s=roles`, annotate the Enforcement row (1) and **Turn on role-based access** (2) |
| `users-add-user` | `#/settings?s=admin_users`, **Add user** dialog filled (username, full name, a masked temporary password, Analyst Tier 1) |
| `help-center` | `/docs/0.2/` home, light |
| `runbook-trials-{light,dark}` | the Demo trial runbook's Trial view, Overview section |
| `sign-in-code-{light,dark}` | taken in the fresh scene (it needs an MFA account): moved to `scene: fresh` |
| `investigate-logs-{light,dark}` | Chat: "Investigate all logs from 198.51.100.77", end of the answer |
| `visual-summary-{light,dark}` | Case Manager, the same case as `case-manager`, queue folded |
| `logs-explorer-{light,dark}`, `event-activity-{light,dark}`, `source-test-{light,dark}`, `runbook-trial-telemetry-{light,dark}` | as described in their current alt texts (notes `-r19`) |

4. Stop `run-demo.sh`'s process group (backend and Vite) and confirm both are gone.

Counts in alt texts (for example "434 events in 24 hours") come from each run's `facts`; REL
updates an alt text when its numbers changed.

### 5.4 Release-status statements flipped by the frozen preparation (part 2b)

Each item names the statement and the new meaning; the builder writes the sentence in the
file's own style. "After acceptance" means the M5 condition of REL-D15.

| File:line | Today | After the freeze |
|---|---|---|
| `INSTALL.md:3` | installs 0.2.0 | installs 0.2.1 |
| `INSTALL.md:202`, `:209`, `:251` | Stable 0.2.0, `v0.2.0` | Stable 0.2.1, `v0.2.1`; release notes link 0.2.1 |
| `INSTALL.md:1040-1056` | bootstrap to v0.2.0; "cannot bootstrap a deployment that already runs 0.2.0" | bootstrap from v0.1.1 with the exact `v0.2.1` tag; a bootstrapped 0.2.0 updates from the Console's **Update v0.2.1**; "cannot bootstrap a deployment that already runs 0.2.1" |
| `INSTALL.md:1117` | `checkout v0.2.0` | `checkout v0.2.1` |
| `README.md:9` | CI badge `branch=Testing` | `branch=main` (REL-D23) |
| `README.md:627-638` | "a Testing candidate"; "Until 0.2.0 passes that gate"; 0.2.0 notes and the 0.2.1 candidate | 0.2.1 the current release; installability per REL-D15; links to the 0.2.1 record |
| `DEPLOY.md:8-23`, `:49`, `:426`, `:565-600` | 0.2.0 is Stable only when tagged; checkout `v0.2.0`; bootstrap boundary 0.2.0 | 0.2.1 the release; `v0.2.0` published (acceptance open); checkout `v0.2.1`; the boundary is 0.2.1 from v0.1.1 and the Console update from 0.2.0 |
| `docs/getting-started/install.md:59-91`, `:117-125` | Stable 0.2.0 tabs and notes | Stable 0.2.1; "What the 0.2.1 build carries" |
| `docs/getting-started/quickstart.md:12-21`, `:56-70` | `v0.2.0` the first 0.2 release; Stable 0.2.0 tab | `v0.2.1`; Stable 0.2.1 tab |
| `docs/index.md:146-171` | 0.2.1 a Testing candidate; 0.2.0 "remains a candidate until its full signed-publication ... evidence exists" | 0.2.1 the release on `main`; `v0.2.0` tagged and published on 2026-12-02 with canonical acceptance open; installability per REL-D15 |
| `docs/releases/channels.md:68-77`, `:87-88`, `:322-323` | 0.2.1 a Testing candidate; "Until then, the last verified installable Stable release is v0.1.1" | 0.2.1 promoted; `v0.2.0` and `v0.2.1` tagged; the v0.1.1 sentence per REL-D15. Keep "On 2026-11-27 the default was still `Testing`" (pinned by `test_round16_wp19_records.py:198-209`) |
| `docs/releases/0.2.md:8-21`, `:40-45` | 0.2.1 a Testing candidate; 0.2.0 Stable only when tagged | 0.2.1 the line's first patch; links to the 0.2.1 record |
| `docs/releases/documentation-versions.md:49-50` | "0.2 installed Testing guide 0.2.1"; "0.2 prospective 0.2.0 Stable guide" | a 0.2.1 Stable row (tagged, acceptance per REL-D15), a 0.2.0 row (tagged and published 2026-12-02, acceptance open), and the Testing row for the next candidate |
| `docs/concepts/terminology.md:22-23` | 0.2.1 a candidate; `v0.2.0` "only after" | 0.2.1 current; `v0.2.0` published |
| `docs/reference/compatibility.md:8`, `:94` | application 0.2.1 | unchanged wording, checked |
| `docs/operations/upgrades.md:14-27`, `:90`, `:116`, `:120`, `:160-220`, `:242` | 0.2.0 as the candidate and the bootstrap target | 0.2.1 as the release and bootstrap target; the Console update from 0.2.0 |
| `docs/development/testing.md:197-210` | bootstrap to v0.2.0; "exactly matches 0.2.0" | v0.2.1; add the Console update from a bootstrapped 0.2.0 and the supervisor self-replacement |
| `docs/releases/known-limitations.md:56-66`, `:168-171`, `:984-996` | published `v0.2.0` images; "(Testing candidate)"; bootstrap from the `v0.2.0` tag | `v0.2.1`; "Version 0.2.1"; `v0.2.1` |
| `updater/README.md:34-38` | 0.2.1 "the current Testing candidate" | 0.2.1 released; no protocol change |
| `docs/HANDOFF.md:8`, `:215-224`; `ROADMAP.md:14-26`; `AGENTS.md` section 10 | 0.2.1 the Testing candidate | the release preparation, the intended tag date, M5 open (the tag itself is recorded after it happens, REL-D26) |

A records test (`test_round20_rel_records.py`, section 9) fails if any of these files still says
"0.2.1 ... Testing candidate" or checks out `v0.2.0` as the current Stable on the frozen tree.

### 5.5 The frozen release preparation (part 2b), step by step

Preconditions: Round 20 merged into `Testing`; CI `CI passed` green on that `Testing` push; the
operator's acceptance of Round 20 (the user decides); no open change to the candidate.

1. Branch `claude/release-0.2.1-prep` from `origin/Testing`.
2. **CHANGELOG.** Move every entry of `[Unreleased]` under `## [0.2.1] - <intended tag date>`
   (replacing the placeholder at `CHANGELOG.md:1195-1198`), headed by a summary paragraph in the
   style of `[0.2.0]` (`CHANGELOG.md:1200-1214`): what the release brings, the compatibility
   changes, the upgrade and rollback boundary. Keep the sub-headings (Added, Changed, Fixed,
   Deprecated, Removed, Security, Upgrade notes). Open a new `## [Unreleased]` reading exactly
   `No changes yet.`.
3. **Notes.** `docs/releases/notes/0.2.1.json`: `status: released`, `date: <intended tag date>`;
   the Round 20 update gets the same date; the three earlier updates keep 2026-12-03, 2026-12-10,
   2026-12-14 (REL-D10). Run `python3 scripts/build_release_notes.py`; commit the three outputs.
4. **Release page.** `docs/releases/0.2.1.md` final (REL-D24): the intended tag date paragraph
   (with the slip rule), and the evidence sections filled with what exists (section 5.7) and the
   pending list.
5. **Section 5.4's flips**, in one commit.
6. **AGENTS.md, HANDOFF, ROADMAP**: the release preparation, the intended tag date, the Round 20
   baseline figures, M5 open.
7. **Regenerate** `python3 scripts/build_app_knowledge.py` (the corpus records the version and
   docs) and run `npm run gen:console-map` only if navigation changed (it does not in 2b).
8. **Gates, locally**, in four contexts of `check_version.py`: the branch (no env), a pull request
   into `main` (`GITHUB_BASE_REF=main`), `main` (`TLSOC_SOURCE_REF=refs/heads/main
   TLSOC_RELEASE_CHANNEL=stable`), the tag (`TLSOC_SOURCE_REF=refs/tags/v0.2.1
   TLSOC_RELEASE_CHANNEL=stable`); `build_release_notes.py --check`; `build_app_knowledge.py
   --check`; `check_docs.py`; `mkdocs build --strict` through `npm run docs:check`; the full
   backend suite with proxy and AWS variables unset; `npm run test:strict`, `lint`, `gates`,
   `check:types`, `npm run build` (entry chunk within 318,986 B).
9. **Browser matrix** on a Stable-stamped build of the prepared head (REL-D27): build with
   `TLSOC_RELEASE_CHANNEL=stable`, the head's SHA and commit date, serve `webui/dist` with `vite
   preview` against the seeded Demo and against an empty backend, and run the matrix in Light,
   Dark and System at 1440 by 900 and 390 by 844. Commit the receipt and the harness under
   `docs/research/2026-12-round20/rel/acceptance/` on the same branch (research files only; the
   built product is unchanged).
10. **Pull request into `Testing`**: "release: prepare Agentic SOC 0.2.1". CI must pass every
   lane. Merge only with the user's approval (squash).
11. Confirm `origin/Testing`'s tree equals the prepared head's tree.

### 5.6 Promotion into `main`, step by step

1. `git fetch origin main Testing`. Record `T=$(git rev-parse origin/Testing)` and
   `TREE=$(git rev-parse origin/Testing^{tree})`.
2. Build the tree-replacement commit without touching a working tree:

   ```bash
   C=$(git commit-tree "$TREE" -p origin/main -F promote-message.txt)
   test "$(git rev-parse "$C^{tree}")" = "$TREE"
   git push origin "$C:refs/heads/claude/promote-0.2.1-<YYYY-MM-DD>"
   ```

   The message: "release: promote Agentic SOC 0.2.1 to Stable", a body naming `T` and saying the
   tree equals `Testing`'s exactly with no content change, and the attribution lines.
3. Pull request into `main` with the same title. CI runs `check_version.py` in the release
   context (`GITHUB_BASE_REF=main`, `check_version.py:95-105`): the frozen records must hold.
   Every lane and `CI passed` must be green. No review fix lands on this branch: a finding goes
   through `Testing` and a fresh promotion branch (REL-D13).
4. Squash-merge with the user's approval. Confirm `git rev-parse origin/main^{tree}` equals
   `TREE`.
5. The `main` push run: every lane and `CI passed` green on the exact `main` commit `M`.
6. Build `M` stamped Stable (`TLSOC_RELEASE_CHANNEL=stable`, `TLSOC_BUILD_SHA=M`,
   `TLSOC_BUILD_DATE` from `git show -s --format=%cI M`) and repeat the complete browser matrix
   with the focused What's new check (REL-D27). Keep the receipt for the records change after the
   tag; it reaches `main` only with the next promotion, never by a direct commit.
7. Nothing else merges into `main` until the tag is pushed and the release workflow has started:
   the release workflow requires `origin/main` to equal the tag commit
   (`.github/workflows/release.yml:39-40`).

### 5.7 Tag, publication and maintainer actions

**The tag (maintainer, M4).** From a clean checkout of `M`, on the intended tag date:

```bash
git switch main && git pull --ff-only origin main
test "$(cat VERSION)" = "0.2.1"
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "<M>"
git tag -a v0.2.1 -m "Agentic SOC 0.2.1" \
  -m "<one-paragraph operator summary>. Detailed notes: docs/releases/0.2.1.md; CHANGELOG.md."
test "$(git cat-file -t v0.2.1)" = "tag"
test "$(git rev-parse 'v0.2.1^{commit}')" = "$(git rev-parse HEAD)"
git push origin refs/tags/v0.2.1
```

**Then:** exact-tag CI must pass `CI passed`; the release workflow "Stable release images and
update plan" builds, signs and anonymously proves the three images, verifies the plan inside the
constrained updater, and publishes the Release with exactly `upgrade-plan.json` and
`upgrade-plan.sigstore.json` (`channels.md:190-205`); the Documentation workflow publishes the
0.2 line from the tag and moves `stable` and `latest`. The GHCR packages became Public at 0.2.0,
so the anonymous-pull step should not pause; if it does, follow `channels.md:247-261`.

**Maintainer actions for 0.2.1** (in the release page):

- **M1** The default branch is `main` (done 2026-12-02); verify it before the tag.
- **M3** Verify the `stable-release` and `github-pages` environment policies and the required
  `CI passed` check on `main` and `Testing`.
- **M4** Approve the promotion and push the tag.
- **M5** On a Docker host, after publication: the v0.1.1 to v0.2.1 bootstrap on PostgreSQL Compose
  with `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC`; the Console update from a
  bootstrapped 0.2.0 (if 0.2.0's own bootstrap has not been run, run it first: it is the same
  host-authorised step with the `v0.2.0` tag) to 0.2.1, including the supervisor's
  self-replacement; and the post-success **Roll back** to 0.2.0 with the pass condition in the
  release page's Rollback section.
- **M6** On an iOS device: focusing the rebuilt chat composer and the Hunts and Health inputs does
  not zoom.
- **M7** A dress rehearsal in a disposable repository is not required: the release and
  documentation workflows, the bootstrap script and the updater code are unchanged since v0.2.0
  except the updater's version (section 3.1). If Round 20 changes any of them, M7 is required.

### 5.8 What must never happen

- Moving, deleting or reusing a published tag; tagging any commit other than the verified `main`
  HEAD; tagging a `Testing` commit; creating a lightweight tag.
- A promotion with content drift (the `main` tree must equal the accepted `Testing` tree), a
  direct commit to `main`, a review fix applied on the promotion branch, or a merge of `Testing`'s
  history into `main`.
- Merging anything into `main` between the promotion and the release workflow's start.
- Softening a gate: `continue-on-error`, skipping a lane, editing `check_version.py`'s release
  rules, restoring the old rollback pin to turn a lane green (REL-D16).
- Republishing a release with altered artifacts or repairing a published Release; a defect after
  publication becomes 0.2.2.
- Editing 0.2.0's notes or images, or changing a published update id; changing the three earlier
  0.2.1 update ids at any time.
- A Stable-stamped image in the docs (REL-D5), or a local address, port, path or secret in any
  record or image (REL-D29).
- The agent pushing a tag or merging without the user's approval.

### 5.9 Slip and abandonment

- **The tag slips past the intended date:** a change through `Testing` re-dates the `[0.2.1]`
  heading, the notes `date`, the Round 20 update's date and the release page's intended date,
  regenerates the notes and the knowledge corpus, then a fresh promotion (section 5.6) and a new
  browser check of the What's new date.
- **A defect found after the freeze and before the tag:** fix on a feature branch into `Testing`,
  keep the frozen records (amend only what the fix changes: a CHANGELOG Fixed line under
  `[0.2.1]`, a known limitation), fresh promotion.
- **Promotion abandoned:** revert the prepared heading on `Testing` (`[0.2.1]` placeholder back,
  notes `testing` and undated Round 20 update) rather than leave a Testing snapshot that reads as
  published (`channels.md:225-226`).

### 5.10 After the tag

A records change on `Testing` (REL-D26), not promoted until the next release: `AGENTS.md`,
`docs/HANDOFF.md` and `ROADMAP.md` record the tag object and commit, the release and documentation
run outcomes, the published digests by name only (never a credential), the M5 results and what is
installable; `docs/releases/0.2.1.md`'s evidence section is completed in the next release's
records, because a published record on `main` does not change. The Journal records every step.

---

## 6. Console design

REL changes no Console component, route, token or layout. What it changes in the Console:

- **What's new content.** The dialog and **Communication → What's new** render the 0.2.1 notes
  through the existing components (`webui/src/soc/whats-new/**`). After part 2a, the page shows
  0.2.1 with four updates (Round 20 under "Not yet released" on `Testing`, the others under their
  dates) and the release summary of section 10.3. After part 2b it reads "Released <date>".
- **States and copy.** Unchanged components; the generator rejects markup, URLs, dashes, hidden
  characters, "Round" and "playbook" (`build_release_notes.py:230-260`), so the copy obeys the
  console grammar by construction. The copy guard's file list (`webui/src/soc/__tests__/uix-files.ts:65`) covers
  `soc/whats-new/notes.ts`, not the generated JSON, so `test_round20_rel_records.py` runs the same
  British spelling list over `docs/releases/notes/0.2.1.json`.
- **Both themes and axe.** Part 2a's browser check opens the welcome (an account whose marker is
  `0.2.0.2026-12`) and the What's new page in light and dark at 1440 by 900 and 390 by 844, and
  runs axe: 0 serious or critical. Featured images load in the current theme (light and dark
  files) and every figure has its alt text.
- **Entry chunk.** Unchanged by REL: the notes are imported lazily (`build_release_notes.py:9-12`);
  the build-time constant `__AGENTIC_SOC_WHATS_NEW_LATEST__` changes its value only.
- **Screenshots.** The conventions in REL-D6 (sizes, themes, locale, zone), the annotation style of
  section 5.1, and the privacy rule REL-D29. Phone captures (390 by 844) only where a package asks
  for one (HUNT and HEALTH lists).

---

## 7. File ownership

### 7.1 Files REL creates

- `scripts/screenshots/take.py`, `capture.mjs`, `manifest.json`, `es_stub.py`, `totp.py`,
  `hosts_shim/sitecustomize.py`.
- `docs/development/screenshots.md` (REL-D21).
- `backend/tests/test_round20_rel_screenshots.py`, `backend/tests/test_round20_rel_records.py`.
- `docs/assets/screenshots/install-04b-connect.webp`, `install-04c-test.webp`,
  `install-04d-choose-data.webp`, `install-04e-review.webp`, `install-04f-source-saved.webp`.
- `docs/assets/releases/0.2.1/` Round 20 images (section 10.3).
- `docs/research/2026-12-round20/rel/acceptance/` (the browser receipt, its harness, the
  screenshot run report), `docs/research/2026-12-round20/rel/AS-BUILT.md`.

### 7.2 Files REL edits

| Part | Files |
|---|---|
| 1 | `INSTALL.md`, `README.md` (D12 to D14), `docs/getting-started/first-run.md`, `docs/getting-started/install.md` (D15), `docs/reference/compatibility.md:19`, `docs/releases/0.2.md:12-14`, `docs/releases/known-limitations.md` (SSO entry), `docs/releases/notes/0.2.1.json` (three dates), the three generated notes outputs, `mkdocs.yml` (`exclude_docs` and one nav line), `docs/development/testing.md` (a link to the screenshots page), every image in section 3.3 marked 1; deletes the four retired images |
| 2a | `CHANGELOG.md`, `docs/releases/0.2.1.md`, `docs/releases/0.2.md`, `docs/releases/known-limitations.md`, `docs/releases/notes/0.2.1.json`, generated notes outputs, `docs/operations/upgrades.md` (Changes made for 0.2.1), `README.md` (capabilities), `DEPLOY.md` and `COMPATIBILITY.md` (Round 20 lines the packages hand over), `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `webui/src/soc/whats-new/__tests__/decide.test.ts`, `scripts/rollback_previous_release.json`, `scripts/screenshots/manifest.json` and `capture.mjs` (Round 20 targets), every image, the generated files of REL-D28 |
| 2b | Section 5.4's files, `CHANGELOG.md`, the notes and their outputs, `docs/releases/0.2.1.md`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, the knowledge corpus |

### 7.3 Files REL must not touch

- `webui/src/soc/chat/**`, `webui/src/soc/chat-activity/**` and the chat page shell (CHATUI).
- The AI investigation tab's read list, `backend/app/agents/chat_tools/**`, the investigator log
  tools, `backend/app/tools/es_query.py`, `backend/app/engine/record_kind.py` and the limiter
  (LOGS).
- `webui/src/soc/hunts/**`, the hunt promptbooks' backend, the daily review engine and its
  scheduler (HUNT).
- `backend/app/api/routes_health.py`, `backend/app/engine/runtime_health.py`,
  `backend/app/engine/health_assess.py`, `webui/src/soc/health/**`, the Settings section registry
  entries (HEALTH).
- The Help Center pages each package writes (section 10.1), except to fix a cross-link after the
  merge, in the package's own words.
- Any product code: `backend/app/**`, `webui/src/**` except the What's new test file named above.
  `engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py` stay byte-identical (R20-D5).
- `.github/workflows/**`, `deploy/**`, `updater/**` code, `scripts/check_version.py`,
  `scripts/build_release_notes.py`, `scripts/bootstrap-updater.sh`.
- `docs/releases/notes/0.2.0.json`, `docs/assets/releases/0.2.0/**`, `docs/releases/0.2.0.md`
  (REL-D8).

### 7.4 Shared files and merge order

| File | Who edits which part | Order |
|---|---|---|
| `mkdocs.yml` | HUNT: six nav lines (HUNT SPEC 10.1); REL: one nav line under Develop and extend, `exclude_docs` image lines | REL part 1 first; HUNT's lines merge beside it |
| `docs/analyst/chat.md` | CHATUI: the page layout sections; LOGS: "Alerts, event logs and undeclared records"; HUNT: hunt tools and the hunt outcome; REL: cross-links only | CHATUI, LOGS, HUNT, then REL |
| `docs/reference/api.md` | LOGS, HUNT, HEALTH: one section each for their routes | any order; REL checks the index after |
| `docs/reference/configuration.md`, `docs/reference/permissions.md` | LOGS, HUNT, HEALTH rows | any order |
| `docs/administration/settings.md` | HEALTH (Health first in Organization); LOGS (Advanced, Investigator log access) | any order |
| `docs/operations/upgrades.md` | REL only (packages hand lines) | REL part 2a |
| `CHANGELOG.md`, `docs/releases/**` | REL only | REL part 2a, 2b |
| `webui/openapi.json`, `webui/src/lib/api-types.gen.ts`, `backend/app/knowledge/*.json`, the console map, the notes outputs | regenerated by REL on the merged tree (REL-D28) | after all four packages |
| `webui/src/soc/whats-new/__tests__/decide.test.ts` | REL only | part 2a |
| `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md` | REL only (packages hand lines, for example HUNT SPEC 10.7) | part 2a, 2b |

---

## 8. Build split

### Part 1: the pipeline and the stale fixes (about 3 person-days; one commit, or two: pipeline, then docs and images)

1. `scripts/screenshots/` from the prototype: the stand-in with TLS, the pause control, the
   `all-logs-` prefix and the documented privileges; the shim; `totp.py`; `take.py`;
   `capture.mjs` with the fresh and Demo steps of sections 5.2 and 5.3; `manifest.json` with 43
   targets: the 26 images in `docs/assets/screenshots/` minus the four retired ones plus the five
   new install figures (27), and the 16 images in `docs/assets/releases/0.2.1/`.
   About 1,300 lines.
2. `backend/tests/test_round20_rel_screenshots.py` (section 9). About 250 lines.
3. Run the whole pipeline; commit every image it wrote; delete the four retired images.
4. Docs: D1 to D18 (part 1 rows), the SSO known limitation, `docs/development/screenshots.md`,
   the nav line, `exclude_docs`, the three update dates and the regenerated notes outputs, and the
   alt texts of every retaken image. About 600 changed lines.
5. Gates: `check_docs.py`, `build_release_notes.py --check`, `build_app_knowledge.py --check`
   (regenerate if the docs changed the corpus), `mkdocs build --strict` (`npm run docs:check` after
   `npm run docs:bundle`), the backend records tests and the new test, `check_version.py` on the
   branch. Share the fresh-install figures and the retaken Round 17 and 18 images with the
   operator.

Size: about 1,600 lines of code and tests, 600 lines of docs, about 45 images (about 6 MB).

### Part 2a: records and images after the four packages merge (about 2 person-days; one commit in the Round 20 pull request)

1. Regenerate the generated files (REL-D28).
2. Add the Round 20 targets to the manifest and `capture.mjs` (section 10.3 list and the packages'
   lists); run the whole pipeline; commit every image.
3. Notes: the Round 20 update (section 10.3), the Round 19 order, the release title and summary;
   `decide.test.ts`; regenerate the notes outputs.
4. `CHANGELOG.md` `[Unreleased]` Round 20 entries; the Version 0.2.1 bullet (D19).
5. `docs/releases/0.2.1.md` draft in the final structure; `known-limitations.md` Round 20 entries
   and "Rolling back to 0.2.0 after Round 20"; `upgrades.md`; README capabilities; DEPLOY and
   COMPATIBILITY lines; `0.2.md`.
6. `AGENTS.md` (Round 20 bullet, section 4 modules, section 5 #10 sentence, the baseline),
   `docs/HANDOFF.md`, `ROADMAP.md` (section L ticks).
7. Repin the rollback lane (REL-D16).
8. Full gates (section 9.3); the What's new browser check of section 6; the knowledge corpus.

Size: about 1,200 lines of records, 20 lines of test changes, about 20 new and 50 retaken images.

### Part 2b: the frozen release preparation and the promotion (about 1 person-day plus CI and the maintainer's steps)

Sections 5.5 to 5.7. Two pull requests (`claude/release-0.2.1-prep` into `Testing`,
`claude/promote-0.2.1-<date>` into `main`), the browser receipt, the hand-off of the tag commands.
About 500 changed lines.

---

## 9. Tests

### 9.1 Acceptance (each offline unless marked)

Pipeline and images:

1. `take.py --check-only` passes: the manifest is schema 1, ids and outputs are unique, every
   `step` exists in `capture.mjs`, every `out` exists on disk.
2. Every image referenced by `README.md`, `INSTALL.md`, a Help Center page or a notes file is a
   manifest target, and every manifest target is referenced by every file in its `used_by` and by
   no other file outside it.
3. Every image is WebP (RIFF and WEBP magic), at most 250,000 bytes and 2,880 pixels wide;
   desktop targets without a crop are 2880 by 1800, phone targets 780 by 1688; pairs have equal
   sizes (header read as `build_release_notes.py:310-334` does, no decoding).
4. Every image used only by `README.md` or `INSTALL.md` is in `mkdocs.yml` `exclude_docs`; no
   image a Help Center page uses is excluded.
5. Every Markdown image reference has alt text of at least 40 characters that does not start
   with "image of", "picture of", "photo of" or "screenshot of" (the notes rule,
   `build_release_notes.py:513-518`), and no alt text or caption contains a version other than the
   current one when it describes the running Console (pattern: `v?0\.\d+\.\d+` beside "badge",
   "header" or "describes").
6. The four retired images do not exist and nothing references them.
7. The stand-in: started in-process on an ephemeral loopback port, the real `AsyncElasticsearch`
   client reads `info`, `security.authenticate` (identity `agentic-soc-read`),
   `security.has_privileges` (read granted, write and `monitor` not), `indices.resolve_index`
   (`all-logs-*`), `field_caps`, a search with a terms aggregation on `event.kind` (alerts and
   events both present), a PIT open, search and close; every response carries
   `X-Elastic-Product: Elasticsearch`. Pause makes a search wait; resume releases it.
8. The shim maps only the configured name and port and leaves every other lookup unchanged.
9. `take.py`'s pure helpers: the environment allowlist drops `AWS_*`, `*_PROXY`, `OPENAI_API_KEY`
   and `ANTHROPIC_API_KEY`; the quality ladder stops at the first fit; the luminance parser; the
   privacy scan flags loopback addresses, a chosen port and a planted password.
10. (Not offline; part 1 run) The whole pipeline completes with exit 0 in the sandbox; the fresh
   scene's Test step reads all 21 checks with no failure; the run report is attached to the part
   1 Journal entry.

Release records:

11. On `Testing` (part 1 and 2a): `check_version.py` passes as the branch; the notes have status
   `testing`, four updates newest first, the Round 20 update undated and the others dated
   2026-12-14, 2026-12-10, 2026-12-03; update ids unchanged from today's three plus `-r20`.
12. The Round 20 update has the seven highlights of section 4.10, four featured, each featured
   with a light and a dark image; `build_release_notes.py --check` passes.
13. `decide.test.ts`: the newest id is `0.2.1.2026-12-r20`; an account that saw `0.2.0.2026-12`
   gets four updates and the highlights `chat-page`, `investigator-reads`, `daily-event-review`,
   `health-page`, `event-activity`; an account that saw `-r19` gets only Round 20's featured four;
   a viewer without `hunts:read` gets `chat-page`, `investigator-reads`, `health-page`,
   `event-activity`, `logs-explorer`.
14. On the frozen tree (2b), `check_version.py` passes in four contexts (section 5.5 step 8) and
   fails on the pre-freeze tree in the release contexts (a regression check run in a temporary
   copy, as `test_release_version_guards.py` does).
15. On the frozen tree: no file of section 5.4 says "0.2.1 ... Testing candidate" or tells the
   reader to check out `v0.2.0` as the current Stable; `[Unreleased]` reads `No changes yet.`;
   the `[0.2.1]` heading, the notes date and the Round 20 update date are equal; the release page
   is at most 60,000 characters and carries the seven markers and the maintainer actions M1 to M7
   in the order of section 5.7.
16. The 0.2.0 notes and images are byte-identical to `v0.2.0` (`git diff --quiet v0.2.0 --
   docs/releases/notes/0.2.0.json docs/assets/releases/0.2.0`).
17. `scripts/rollback_previous_release.json` names the `v0.2.0` commit (2a).
18. The CHANGELOG `[0.2.1]` section (2b) contains every Round 17 to 20 heading word that
   `[Unreleased]` held before the freeze (no entry lost in the move).
19. `docs/releases/notes/0.2.1.json` passes the Console copy guard's British spelling list (the
   guard's file list does not include the generated notes, section 6).
20. The prepared head's receipt exists under `docs/research/2026-12-round20/rel/acceptance/` and
   names the head's SHA, the Stable stamp, both widths, the three themes and 0 unexplained errors
   (2b).

### 9.2 Test files

- `backend/tests/test_round20_rel_screenshots.py`: acceptance 1 to 9 (imports `take.py` helpers
  and `es_stub.py` from `scripts/screenshots/` by path, as `test_release_version_guards.py`
  imports `scripts/check_version.py`).
- `backend/tests/test_round20_rel_records.py`: acceptance 11, 12, 14 to 20 (the frozen-tree tests
  skip unless the notes read `released`, so they guard 2b without failing part 1).
- `webui/src/soc/whats-new/__tests__/decide.test.ts`: acceptance 13.
- Existing records tests stay green; where one pins a sentence REL must change (for example a
  0.2.1-candidate sentence), the change and its reason go in the same commit.

### 9.3 Gates and budgets

- Part 1: the backend records tests (`pytest backend/tests -k "records or release or whats_new
  or docs or round20_rel"`), `check_docs.py`, the notes and knowledge checks, `mkdocs build
  --strict`, `check_version.py`. The Console suite is unaffected (no `webui/src` change).
- Part 2a and 2b: the complete gate of `AGENTS.md` section 7: full backend suite (proxy and AWS
  variables unset), `npm run test:strict`, `lint`, `gates`, `check:types`, `npm run build`
  (entry chunk at most 318,986 B), `docs:check`, `check_docs`, the knowledge corpus,
  `check_version`, the notes, `check_ci_contract`.
- Image budget: each image at most 250,000 bytes; the Help Center bundle grows by no more than
  the new images it serves (the five install figures and the Round 20 notes images, about 3 MB).
- Pipeline budget: a full run under 20 minutes in the sandbox.

---

## 10. Docs

### 10.1 What each Round 20 package must update (task part b)

This is the floor; a package's own SPEC section 10 may add to it. Each package writes its Help
Center pages in its part 2 and hands REL the shared lines (CHANGELOG, known limitations, What's
new text, screenshots, records) in its SPEC section 10 or a `HANDOFF-REL.md`.

**LOGS** (from LOGS SPEC section 10, checked):

- Pages: `docs/analyst/investigation.md` "What the investigator reads"; `docs/analyst/chat.md`
  "Alerts, event logs and undeclared records"; `docs/analyst/logs-search.md` (the Kind column and
  the event sheet's kind line); `docs/reference/configuration.md` (`investigator_logs.*` and the
  two `caps` rows); `docs/reference/api.md` (the four routes, the new evidence, log-row and
  health-row fields); `docs/concepts/state-audit-cost.md` (audit before send, chat's journal, the
  limiter); `docs/sources/feeds-mapping.md` (why a feed's declared role matters);
  `docs/administration/settings.md` (Advanced, Investigator log access).
- Hands REL: five CHANGELOG lines, seven known limitations, the `investigator-reads` and
  `investigator-log-access` highlight facts, four screenshots, the upgrade note for the cases
  mapping extension (`evidence.queries`) if it ships, `AGENTS.md` section 4 lines for
  `engine/record_kind.py`, `engine/source_read_limiter.py`, `agents/investigator_logs.py`,
  `api/routes_investigator_logs.py`, `engine/investigator_eval*.py`.

**HUNT** (from HUNT SPEC sections 10.1 to 10.7, checked):

- Pages (new, nav lines in `mkdocs.yml`): `docs/analyst/threat-hunting.md`,
  `docs/analyst/daily-event-review.md`, `docs/analyst/hunt-use-cases.md` (generated),
  `docs/intelligence/hunt-library.md`, `docs/development/hunt-evaluation.md`,
  `docs/sources/event-logs-by-push.md`. Updated: `docs/reference/permissions.md`,
  `docs/reference/api.md` (21 routes), `docs/reference/configuration.md`, `docs/analyst/chat.md`,
  `docs/operations/background-jobs.md`, `docs/automation/index.md` (the one default that stays
  off).
- Hands REL: five CHANGELOG lines, eight known limitations, the highlight text (REL splits it,
  REL-D20), screenshots as WebP (REL-D19), `AGENTS.md` section 5 #10 sentence and section 4 lines,
  ROADMAP section L ticks, the `hunts` namespace for the upgrade notes and the reset tables.
- Must also: regenerate `docs/analyst/hunt-use-cases.md` with its script before REL's knowledge
  regeneration.

**CHATUI** (its SPEC is not written yet; this is the minimum REL needs):

- Pages: `docs/analyst/chat.md`, every section that describes the page (19 "The page", 40
  "Conversation width", 67 "Start a chat", 186 "Ask a question", 363 "Follow an answer as it
  runs", 436 "Read an answer", 1230 "Conversation history", 1482 "Keyboard shortcuts", 1505
  "Limits"); `docs/development/ui-standard.md` section on Workspace Chat (from `:1235`); the chat
  parts of `docs/getting-started/demo.md` and `docs/analyst/case-manager.md` where they name chat
  controls; the chat-revamp SPEC and BLOCKS amendments if blocks change.
- Hands REL: CHANGELOG lines (Changed: the chat page), known limitations, the `chat-page`
  highlight text and its screenshots (desktop light and dark; a phone capture if the page changes
  at 390 pixels), the steps to reach each state for `capture.mjs` (the start screen, a finished
  answer with a table, a running answer), and confirmation that `investigate-logs` and
  `workspace-chat` captures stay reachable with the same questions.

**HEALTH** (from HEALTH SPEC section 10, checked):

- Pages: `docs/operations/health-backup.md` "The Health page"; `docs/administration/settings.md`;
  `docs/reference/api.md`; `docs/reference/permissions.md`; `docs/operations/troubleshooting.md`.
- Hands REL: two CHANGELOG lines, five known limitations, the `health-page` highlight text,
  screenshots (loaded page light and dark, a Degraded example, a phone capture, the copy dialog)
  as WebP, the HUNT worker id it displays.

**For every package:** no em dash or en dash, British spelling, no "Round" and no "playbook" in
Console copy and notes; screenshot requests name the route and the state, not a file format.

### 10.2 REL's own docs

- **New page** `docs/development/screenshots.md`: what the pipeline takes, how to run it, the two
  scenes, the stand-in and why it exists (and that it is never shipped or used as a test oracle),
  adding a target, the conventions (REL-D6), the privacy rule, and the run report.
- **Updated:** the files of sections 3.3 and 5.4; `docs/development/testing.md` (the screenshots
  page from "Release acceptance"; the bootstrap and Console update paths in 2b).
- **API reference:** no change by REL; REL checks after the merge that every Round 20 route is
  listed in `docs/reference/api.md` once and that `webui/openapi.json` was regenerated.
- **CHANGELOG lines (REL's own, `[Unreleased]`):**
  - Changed: "The install guide and First-run setup walk through the stepped **Add a source**
    flow with new screenshots taken from a fresh install: Choose a connector, Connect, Test,
    Choose data, Review and save."
  - Changed: "Every README, INSTALL, Help Center and What's new screenshot is retaken from the
    0.2.1 Console by one committed pipeline, `scripts/screenshots/` (see Documentation
    screenshots in the Help Center)."
  - Fixed: "The install guide no longer lists the pasted CA certificate and the index pattern
    default as known issues; both were fixed with the new source flow. It says OpenSearch and the
    Wazuh indexer can be saved but not read yet."
  - Changed (2a): "The N to N-1 rollback lane boots v0.2.0 on this release's data."
- **Known limitations (REL's own):** "Single sign-on behind a TLS ingress" (REL-D18), under
  Version 0.2 constraints; "The documentation screenshots show a Testing build" under Version
  0.2.1 (REL-D5) is not needed, because the captions say so.
- **What's new:** section 10.3.
- **Screenshots to take:** section 3.3 and the Round 20 list in section 10.3.

### 10.3 The What's new plan for Round 20 (task part d)

**Release fields** (part 2a): title "A rebuilt chat page, event logs, a daily review and a Health
page"; summary "Read event logs beside alerts and search them in the Logs explorer, let the AI
read every source, review yesterday's events at 06:00, use a rebuilt chat page and check health in
Settings." (187 characters).

**Update** `0.2.1.2026-12-r20`, title "A rebuilt chat page, investigations that read your logs and
a Health page". Highlights (summaries counted against 200; details at most 280 each; final words
follow what each package ships):

1. `chat-page`, improved, chat, featured. Title "The chat page, rebuilt". Summary "Workspace Chat
   has a new page: a quieter history, one reading column, a composer that stays in reach and
   answers laid out the same way in both themes." (150). Details from CHATUI's SPEC. Screenshot
   `chat-page-{light,dark}.webp`: a finished answer with a table on the new page, desktop.
2. `investigator-reads`, new, cases, featured, requires `cases:read`. Title "See everything the
   investigator read". Summary "The AI investigation tab lists each log read the investigator
   made, with the source, the query it ran, the window and the events it returned." (141).
   Screenshot `investigator-reads-{light,dark}.webp`: the AI investigation tab with the read list
   and a widened read (LOGS SPEC 10).
3. `daily-event-review`, new, detection, featured, requires `hunts:read`. Title "A daily event
   review at 06:00". Summary "Every morning the review reads yesterday's event logs, not the
   alerts, and writes a report of leads found by code, each with its exact query. It is off until
   you turn it on." (173). Details: "Turn it on from the Hunts page after a passing source test.";
   "Each lead can be promoted to a case for a person, investigated, or marked benign for a set
   time."; "The report lists the reads it made and why it found no leads, which never means no
   threat." Screenshot `daily-event-review-{light,dark}.webp`: Hunts, Reports with the report for
   two days ago (HUNT SPEC 10.6 `hunts-reports`).
4. `health-page`, new, administration, featured, requires `settings:read`. Title "A Health page
   in Settings". Summary "Open Settings, Health to see whether this deployment is healthy and why:
   a verdict with its reasons, then the server, store, sources, AI, background work and audit
   trail." (170). Details: "Short trends for the last hour and day."; "**Copy diagnostics** gives
   support a summary with no keys, addresses or names." Screenshot `health-page-{light,dark}.webp`:
   the loaded page (HEALTH SPEC 10).
5. `alerts-and-events`, improved, chat. Title "Chat and investigations tell alerts from event
   logs". Summary "Every row and count says whether it came from an alert, an event log or a feed
   with no declared role, and chat can filter by it." (128). Screenshot
   `alerts-and-events-light.webp` (no dark needed, not featured): a chat answer that counts alerts
   and events separately on the new chat page.
6. `hunting-in-chat`, new, chat, requires `hunts:run`. Title "Hunt from chat". Summary "Chat can
   run code-built hunts: distinct values, sequences, first seen, rare values and samples, six
   library hunts, and the morning's review, saying whether it read alerts or events." (181).
   Screenshot `hunting-in-chat-light.webp`: a hunt answer with its outcome (HUNT SPEC 10.6
   `chat-hunt`).
7. `investigator-log-access`, new, automation, requires `settings:manage`. Title "Let
   investigations read all your log sources". Summary "Off by default. Turn it on in Settings
   after comparing it with your analysts' classifications; reads share a per-source limit that
   keeps chat ahead." (148). No screenshot.

**Images retaken under existing ids** (REL-D9): `runbook-trials`, `sign-in-code` (Round 17
update); `investigate-logs`, `visual-summary` (Round 18); `logs-explorer`, `event-activity`,
`source-test`, `runbook-trial-telemetry` (Round 19). Their alt texts describe the new captures.

**Dated release entry rules:**

- On `Testing`: release `status: testing`, `date: null`; the Round 20 update undated; the three
  earlier updates dated 2026-12-03, 2026-12-10 and 2026-12-14 (REL-D10). Undated updates first.
- At the frozen preparation: `status: released`, `date` equal to the `[0.2.1]` CHANGELOG heading;
  the Round 20 update takes that date; dated updates keep theirs; every date at or before the
  release date and newest first (`build_release_notes.py:420-428`).
- Ids never change once on `Testing`; highlights may be reordered or their images retaken before
  release, never after.
- The generator writes the Console notes, the backend's newest id
  (`backend/app/whats_new_latest.json`, which new accounts are stamped with) and the Help Center
  page; `--check` in CI keeps them current.

---

## 11. Risks and open questions

### 11.1 Risks, with mitigation

1. **The stand-in hides real Elasticsearch behaviour**, so the Test figure could show a result a
   real cluster would not. Mitigation: the stand-in is the same in-memory client every source test
   already runs against; the figure is labelled as a capture from a test cluster in INSTALL; the
   operator probe `scripts/probe_source_test.py` remains the real-cluster check (known limitation
   "Test connection is not proven against a real cluster" stays).
2. **TLS in the stand-in fails C2** with the pasted CA. Mitigation: the http fallback of section
   5.2, proven in the spec phase.
3. **Time-relative Demo data changes counts between runs**, making alt texts wrong. Mitigation: the
   run report's `facts`; REL rewrites alt texts from the final run only.
4. **The rollback lane fails against v0.2.0** (REL-D16). Mitigation: it is a true finding; fix it
   or record it; the lane cannot be softened.
5. **A package ships later than REL part 2a.** Mitigation: its highlight is left out, never
   described in advance; REL re-runs the pipeline for its targets when it lands, before the freeze.
6. **The first Console update (0.2.0 to 0.2.1) fails in the field.** Mitigation: M5 before the
   records call 0.2.1 installable; the release page keeps the manual upgrade path; a failure
   becomes 0.2.2, never a moved tag.
7. **Date-bound tests age out between freeze and tag** (it happened to 0.2.0: a chat golden test
   and the browserslist notice). Mitigation: before the freeze, run the chat golden, Demo round 12
   and round 13 files and the full backend suite with the clock pinned a month ahead, as the 0.2.0
   preparation did (Journal, 2026-11-30 entries), and refresh `caniuse-lite` if its data nears six
   months old (it is dated 2026-11-24, so the notice would start about 2027-05-23;
   `docs/development/testing.md` says how).
8. **Two packages edit `docs/analyst/chat.md` in parallel.** Mitigation: the merge order of section
   7.4; REL reconciles anchors used by the notes (`help` paths are checked by the generator).
9. **Entry chunk growth from Round 20 hides in REL's regeneration.** Mitigation: REL changes no
   `webui/src` code except a test; the build gate measures the merged tree.

### 11.2 Open questions, with the recommended answer

| # | Question | Recommended answer |
|---|---|---|
| Q1 | Has 0.2.0's M5 (the v0.1.1 bootstrap) run? The records say it is open. | Ask the maintainer before part 2b. If not, M5 for 0.2.1 runs it first (it produces the bootstrapped 0.2.0 the Console update needs) and the records describe both results. |
| Q2 | Should the release record call 0.2.1 "Stable" before M5 passes? | No. It is the release on `main` with a signed publication; "installable" waits for M5 (REL-D15). Same as 0.2.0. |
| Q3 | Capture the docs from a Stable-stamped build of `main` instead? | No (REL-D5): the images would reach `main` only through another promotion, and a Testing build must not claim Stable. |
| Q4 | Keep the old install figure names to avoid churn? | No (REL-D7): the names describe the retired editor. |
| Q5 | Should the pipeline run in CI? | Not in 0.2.1: it needs a browser and two servers for about 20 minutes. Its consistency test runs in CI (REL-D22). Revisit if image drift recurs. |
| Q6 | Date the three earlier 0.2.1 updates by their merge days, or all on the release day? | Merge days (REL-D10). |
| Q7 | Feature four Round 20 highlights or three? | Four (REL-D11); the fifth slot shows Event activity after the Round 19 reorder. |
| Q8 | Repin the rollback lane with `forward_contract: true`? | Try it only after the `false` run is green, in its own commit, and keep it only if green. |
| Q9 | Point the README badge at `main`? | Yes, in 2b (REL-D23). |
| Q10 | Is a dress rehearsal (M7) needed? | No, unless Round 20 changes a release workflow, the bootstrap or the updater code (section 5.7). |
| Q11 | What if CHATUI's spec changes the chat routes the Demo questions rely on? | CHATUI hands REL the steps (section 10.1); REL's `capture.mjs` follows them. |

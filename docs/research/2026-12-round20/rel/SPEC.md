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
of the screenshot pipeline's hardest scene (`prototype/`, section 3.5), revised after the
critique to prove the TLS path end to end.

Revised after the independent critique (`CRITIQUE.md`: 1 blocker, 9 majors, 13 minors). Every
point was checked against the code and the other Round 20 specs before acting; section 12 lists
each with how it was resolved or why it was declined.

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
- The rollback lane repinned in part 1 to the previous release, v0.2.0, with the forward
  contract, and given plants for Round 19's data (REL-D16).
- The release browser receipts (on the prepared candidate and on the exact `main` commit) with a
  disposition for every matrix row, and the focused What's new check on a Stable-stamped build
  (REL-D27).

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
- No CI workflow change. The CI-visible changes are the rollback lane's pin file, which the lane
  already reads, its Round 19 plants in `scripts/rollback_lane.py` (REL-D16), and REL's new tests,
  which run in lanes that exist.
- No change to the updater, the signed plan builder, the frozen Compose base
  (`deploy/docker-compose.agnostic.yml`, SHA-256 `e3f7ecbb...086fd4`, equal to
  `deploy/update-base-v1.sha256` today) or the bootstrap script.

---

## 2. Decisions

**REL-D1. One release, 0.2.1, carries everything on `Testing` after v0.2.0.** Rounds 17, 18, 19
and 20 ship together as 0.2.1 (R20-D1). No version bump, no new documentation line. Reason: the
operator asked to release what is on `Testing`; `channels.md:399-418` versions published
changes, not internal rounds.

**REL-D2. Three deliveries.** Part 1 now (the rollback lane repinned with Round 19 plants, the
pipeline, stale fixes that do not depend on Round 20, the fresh-scene figures, dates of the three
earlier 0.2.1 updates). Part 2a in the Round 20 pull request after the four packages merge
(records, the Round 20 What's new update, every Demo image retaken, generated files regenerated
once, plants for any Round 20 data no package planted). Part 2b after Round 20 is accepted on `Testing`:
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

**REL-D4. The fresh-install source figures use a read-only Elasticsearch stand-in over TLS, shown
at a Compose-like address.** `scripts/screenshots/es_stub.py` serves the Demo's deterministic ECS
corpus from the backend's own in-memory client (`backend/app/es/fake.py`) over HTTPS with a
throwaway CA (`CN=Example internal CA (documentation)`) and a server certificate for
`DNS:elasticsearch`, both valid for 400 days, well past C2's 30-day expiry warning
(`backend/app/engine/source_test.py:889-892`); they are deleted at the end of the run. A
capture-only `sitecustomize` shim does two things for one name and port only: it answers
`getaddrinfo("elasticsearch", 9200)` with a private, Compose-like address (`172.18.0.4`, port
9200), and it sends a connect to that address and port to the stand-in's loopback port. So C1 reads
`'elasticsearch' resolves to 172.18.0.4; port 9200.` (`source_test.py:727-732`), never a loopback
address, and C2 verifies the pasted CA and reads `issued by 'Example internal CA (documentation)'`
(`source_test.py:894-897`). The backend runs under uvicorn `--loop asyncio` (uvloop resolves and
connects without these Python functions). The Console shows the address an operator types
(`https://elasticsearch:9200`), and Test connection runs all 21 checks for real against the
stand-in. Reason: no Elasticsearch image can be pulled in the build sandbox (`AGENTS.md` 6a); the
old figures used a host that did not exist, so they could only show an untested editor. The
address remap needs no privilege and changes nothing on the host, unlike adding an address to the
loopback device (root or `CAP_NET_ADMIN`, and `sudo` on a maintainer's laptop); `172.18.0.4` is not
in the link-local ranges C1 refuses (`backend/app/es/source_connection.py:43`, `:222-236`).
Proven end to end in the revised spec phase (section 3.5): over HTTPS with the pasted CA, 14
passed, 3 warnings, 1 not permitted, 3 info, no failure; no loopback address and no expiry warning
on the page. The `http` fallback (C1's warning kept in the figure, INSTALL saying to use `https` in
production) applies only if a later library change breaks the remap; the page's DOM is never edited
to hide text.

**REL-D5. Screenshots show the build as it is.** Captures come from the candidate tree on
`Testing`, so the badge reads `v0.2.1 · Testing`. A capture is never stamped Stable. Reason:
`channels.md:374-384` forbids a Testing build reporting Stable; the 0.2.0 images showed
`v0.2.0 · Testing` for the same reason.

**REL-D6. One image format.** Chromium PNG at device scale factor 2: desktop 1440 by 900 CSS
pixels (2880 by 1800) unless a target declares a taller desktop height (REL-D31), phone 390 by
844 (780 by 1688); a crop keeps the scale; featured notes figures are focused crops (REL-D32).
WebP through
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

**REL-D10. Date the three earlier 0.2.1 updates by their `Testing` merge days, in UTC.** The rule:
an update's date is the UTC day of its round's merge commit into `Testing`, matching the
Journal's UTC times. `0.2.1.2026-12` (Round 17, merge `d1533adc`, 2026-12-03 05:23Z) 2026-12-03;
`0.2.1.2026-12-r18` (merge `b35d7587`, committed 2026-12-10 02:31 at +05:30, which is 2026-12-09
21:01Z) 2026-12-09; `0.2.1.2026-12-r19` (merge `92ace0fe`, 2026-12-14 09:51Z) 2026-12-14; in part
1. The Round 18 day agrees with the CHANGELOG placeholder (`CHANGELOG.md:1195`) and `AGENTS.md`
("2026-12-08 to 09"). The Round 20 update stays undated on `Testing`; the frozen preparation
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
`docs/HANDOFF.md`, `ROADMAP.md`, `docs/ENVIRONMENT.md`, `docs/operations/deployment.md`,
`docs/operations/upgrades.md`, `webui/README.md`, `scripts/rollback_previous_release.json`,
`docs/assets/screenshots/**`, `docs/assets/releases/0.2.1/**`.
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

**REL-D16. The rollback lane is repinned to v0.2.0 in part 1, with the forward contract and
Round 19 plants.** `scripts/rollback_previous_release.json` pins `45a4c31f` (the Round 14 merge)
today, as it did at the `v0.2.0` tag. Part 1's first commit, on its own, pins
`57eab67601ea04d8fe21932cca55c2799530f169` (the `v0.2.0` commit) with `"forward_contract": true`,
and adds Round 19 plants to `scripts/rollback_lane.py`. `v0.2.0` carries the forward contract: its
own lane ran the self-forward scenario with synthetic future data, unknown job kinds included
(`git show v0.2.0:scripts/rollback_lane.py`, lines 43-59), and the preference round trip keeps
unknown keys from 0.2.0 on (`scripts/rollback_lane.py:47-50`, `:195`). So `true` is the expected setting,
and it is the one that tests Round 20's real risk: a new job kind and new preference blocks in
front of 0.2.0.

The Round 19 plants (REL writes them, in step 1 of both scenarios): a case written through the
SQL case repository with `member_count` above its retained member list, a `routing` record and
`origin_role`; an `events_routing` block an operator changed (mode `volume` and a changed
`asset_cooldown_hours`); and one `source_tests` report document. In step 2, 0.2.0 reads the case
and makes a full save of it (a comment), as the Round 15 plant does. In step 3 of the pinned
scenario N asserts what the lane proves: `member_count` reads no lower than the retained list (the
validator at `backend/app/models.py:2309-2314`) when 0.2.0 dropped it; `routing` and `origin_role`
read absent and the Console says "not recorded"; the `events_routing` block survives (unknown
preference keys are kept); the `source_tests` document reads back unchanged (0.2.0 has no reader
for it). In the self-forward scenario N-1 defines every one of them and must keep them, as the
Round 16 plants require (`scripts/rollback_lane.py:29-41`). The builder records the exact
readings in the lane's docstring, as Rounds 15 to 17 did.

Round 20's own plants are written by the package that adds the data, after REL's part 1 commit
and against the `v0.2.0` pin: LOGS an `investigator_logs` block, HUNT a `hunting` block, a
`hunt_run` job row and `hunts` documents (HUNT SPEC 9.1 item 64). Data a package adds and does not
plant is handed to REL, which plants it in part 2a. The lane runs locally on the sandbox's
PostgreSQL 16 server binary and on the Round 20 pull request's CI (`.github/workflows/ci.yml`
runs on every pull request, `:7-11`; the lane is `:454-462`); a failure goes to the owning
package before part 2a, and is fixed or recorded as a known limitation, never answered by
restoring the old pin or turning the forward contract off. The known limitation "Rolling back to
0.2.0" and the `DEPLOY.md` rollback lines (HUNT SPEC 10.8 among them) are written from what the
lane proves, never ahead of it. Reason: N-1 for 0.2.1 is v0.2.0; a lane repinned only in part 2a
would surface a 0.2.0 incompatibility at the last step before the freeze, where REL may not touch
product code to fix it.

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

**REL-D19. Every requested image gets one home, and its name follows the home.** HUNT SPEC 10.6
and HEALTH SPEC 10 name `.png` files; the generator accepts only `.webp`
(`build_release_notes.py:70`), so every shipped image is WebP. For each image a package asks for,
REL decides in part 2a, from the package's final `HANDOFF-REL.md`, one of three homes:

- a **notes figure** in `docs/assets/releases/0.2.1/`, named by the highlight id
  (`<highlight-id>-light.webp`, `<highlight-id>-dark.webp`), one light and dark pair of one scene
  per highlight (the schema holds one screenshot per highlight, `build_release_notes.py:510-532`);
- a **Help Center figure** in `docs/assets/screenshots/`, light, keeping the package's stem, and
  shipped only when the package's own page references it;
- **research only**: kept as PNG in the package's research folder, never in `docs/assets/`.

The table in section 10.1 gives the home of every image asked for today. Reason: an image the notes
or a page do not reference would ship in the Help Center bundle and fail acceptance 2; two
stems for one image (HEALTH's `health-light` beside REL's `health-page`) would leave one of them
unreferenced.

**REL-D20. Highlight text fits the generator.** HUNT SPEC 10.5's body is longer than the
200-character summary (`build_release_notes.py:90`); REL splits it into a summary and details
(section 10.3). Every summary is checked by `build_release_notes.py --check` before commit.

**REL-D21. The pipeline is documented in the Help Center.** New page
`docs/development/screenshots.md` under **Develop and extend**. Reason: the next release's agent
must find it without reading this spec; `docs/development/testing.md` already holds the release
browser matrix and links to it.

**REL-D22. The pipeline's consistency test runs in the existing backend lane, with Python only.**
`backend/tests/test_round20_rel_screenshots.py` reads the manifest, the static step table
`scripts/screenshots/steps.json` (REL-D34) and every Markdown, HTML `img` and notes reference. It
never runs Node or imports Playwright: the backend lane sets up Python only
(`.github/workflows/ci.yml:40-61`). No CI workflow change. Reason: CI's docs lane runs named
script tests only (`.github/workflows/ci.yml:600-615`); a backend test runs with the suite
automatically.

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

**REL-D27. Browser acceptance twice, with a disposition for every matrix row.** The
release-candidate browser matrix (`docs/development/testing.md:129-246`) runs on a Stable-stamped
build of the frozen preparation's head (its receipt joins that pull request as a research-only
file, which no build includes), and again on a Stable-stamped build of the merged `main` commit
before the tag, with the focused What's new check (the welcome once per update, new accounts
marked seen, "Released <date>"); that second receipt goes to `Testing` in the records change after
the tag (REL-D26).

- **Stamps.** The backend and the Console are both stamped with the same `TLSOC_VERSION`,
  `TLSOC_RELEASE_CHANNEL=stable`, `TLSOC_BUILD_SHA` and `TLSOC_BUILD_DATE`: the release badge
  reconciles the Console's stamp with the backend's build-info and reads Testing on any mismatch
  (`AGENTS.md` section 8, release identity). The harness asserts the badge reads
  `v0.2.1 · Stable` before it starts and stops if it does not.
- **Disposition.** The receipt has a table with one row per matrix area of `testing.md:139-152`
  and per release-update and fault-injection paragraph (`:154-228`): run in the sandbox, deferred to the maintainer
  under M5 on the reference PostgreSQL Compose host, or not applicable, each with a one-line
  reason. The Release update area, the updater fault injection, the bootstrap and the
  self-replacement rehearsals need Docker images the sandbox cannot pull (`AGENTS.md` 6a), and the
  shipped same-origin proxy is the Web image's nginx: the sandbox serves `webui/dist` through
  `vite preview` with its `/api` proxy instead, and the receipt says so. A receipt never says
  "complete" for a partial run; it says which rows ran.
- **The harness.** `docs/research/2026-12-round20/rel/acceptance/release-walk.mjs` (Playwright):
  the route walk of every Console page reachable from the navigation, in Light, Dark and System
  (System with both device preferences), at 1440 by 900 and 390 by 844; axe on every route with 0
  serious or critical; the browser console's errors and every failed same-origin request
  captured, with 0 unexplained; the focused What's new check (an account whose marker is
  `0.2.0.2026-12` sees the welcome once, a new account starts with it seen, the page reads
  "Released <date>"). It writes `receipt-<sha>.md` beside it. The keyboard and focus paths of the
  matrix are walked by hand and recorded in the receipt.

Reason: `testing.md:244-246` requires the complete matrix on the final promoted `main` commit; the
0.2.0 harness lived in a scratchpad and could not be rerun; a badge stamped on one side only
would read Testing; and a receipt must not claim rows the sandbox cannot run.

**REL-D28. Generated files are regenerated once, by REL, on the merged tree.** In part 2a:
`npm run gen:types`, `npm run gen:console-map`, `python3 scripts/build_app_knowledge.py`,
`python3 scripts/build_release_notes.py`. Packages may regenerate on their branches; the merged
tree's regeneration is authoritative. A merge conflict in a generated file (the notes outputs, the
knowledge corpus, the console map, `webui/openapi.json`, `api-types.gen.ts`) is resolved by taking
either side and regenerating on the merged tree, never by merging by hand, and every `--check`
gate (notes, knowledge, types) runs again after every merge, part 1's own included. Reason: HEALTH
SPEC 7.4 and HUNT SPEC 7.3 both name this as an integration step; one owner avoids churn; part 1
regenerates the same files the four packages regenerate on their branches.

**REL-D29. No local address, port, path or secret in any image or record.** Before every capture
the pipeline scans everything a capture can show: `document.body.innerText`; the value of every
`input`, `textarea` and `select` (a `password` input's value is masked on screen and skipped,
unless its eye button has turned it into a text input, when it is scanned); the `placeholder`,
`title`, `aria-label` and `alt` attributes; and SVG `text`. Canvas pixels cannot be scanned, so a
target whose captured area holds a `canvas` names it in the manifest with a reason. The forbidden
list: `127.0.0.1`, `localhost`, `::1`, every port the pipeline chose, the temporary folder's path,
the repository's absolute path, `HOME`, the machine's host name and the addresses it resolves to,
the operating system user name, every generated password and the stand-in's key. A hit fails that
target and its file is not written. A documented string that legitimately contains a forbidden
one (for example `localhost` in the Models page's local model help,
`webui/src/soc/pages/Models.tsx:593`) is allowed only by a per-target `allow` entry in the
manifest with its reason, reviewed like code. The run report passes through the same scanner
before it is written anywhere inside the repository; the Journal links the committed report and
never pastes it (the Journal boundary in `AGENTS.md` forbids host-specific paths and transient
runtime details). Reason: the fresh scene runs on loopback and the Test step's evidence can name
the resolved address; `innerText` alone misses input values, attributes and SVG text, all of which
can be visible in a capture. The extended scan ran over the Connect and Test steps in the revised
spec phase and found nothing (section 3.5).

**REL-D30. The pipeline runs with a clean, isolated environment.** Each child process gets an
allowlist (`PATH`, `HOME`, `LANG=C.UTF-8`, `TZ=UTC`, the scene's own variables, and
`PLAYWRIGHT_BROWSERS_PATH` passed through when the caller sets it), never the caller's provider
keys, `AWS_*` or proxy variables. `Secrets` also reads `.env` from the working directory
(`backend/app/config.py:93-95`), so the fresh scene starts uvicorn with its working directory in
the run's temporary folder and `--app-dir` pointing at `backend/`, and the preflight refuses to
run either scene while `backend/.env` exists, naming the file in one sentence (the Demo scene's
`scripts/run-demo.sh` starts uvicorn from `backend/`, `:182-183`). Before capturing
`install-05-setup-ai-runtime`, the step asserts through `GET /api/setup/status` that every
provider key reads not set and `ai_runtime_ready` is false. Reason: in the spec phase the sandbox's
AWS variables made a "fresh" install report AWS credentials as configured; on a maintainer's
machine a `backend/.env` would make the "fresh install" read real provider keys, show them as
configured, and after **Launch Agentic SOC** send the stand-in's alerts to a real provider; and
Playwright's browsers can live outside `HOME` (section 3.5, finding 7). Proven in the revised spec
phase: started this way, the backend reported every provider key and `ai_runtime_ready` as false.

**REL-D31. Every annotated target fits its frame.** A desktop target may declare a taller height
(900 to 1,600 CSS pixels; the checks then require 2880 by twice that height, and the 250,000-byte
cap still applies). Before capture, the step scrolls its pane to a declared anchor (the wizard's
form scrolls inside a pane above a sticky footer, and a `fill` scrolls it), and the pipeline fails
the target when any annotation's box is not wholly inside the captured area or when the topmost
element at its centre or at any of its four corners inset by 4 pixels is not the target or inside
it (the setup footer, about 70 pixels tall, stays over the pane's foot). Measured in the revised spec phase:
`install-04b-connect` at 1440 by 900 cuts **Test connection** (its bottom at 931); at 1440 by 1040
the URL, key, CA, index pattern and **Test connection** are all inside and uncovered.
`install-04c-test` stays 1440 by 900 and annotates only what one frame shows: the summary line with
its counts (1), the URL check (2) and the Reach and TLS check (3); the 21 rows and **Continue with
warnings** run to about 2,130 pixels, so the INSTALL and first-run tables name **Continue with
warnings** in text and say it is at the end of the list. The INSTALL and first-run tables name only
what each figure shows. Every other annotated target (for example `install-04d-choose-data` and
`install-04e-review`) follows the same rule: it declares the height its annotations need,
measured in its first run, or drops an annotation and names that control in the table's text. Reason: a 1440 by 900 frame does not hold either step's annotated targets
(critique point 2, confirmed by measurement), and a figure whose numbers point off screen teaches
nothing.

**REL-D32. Featured notes figures are focused crops.** Each featured highlight's light and dark
images are a selector crop of one 16:10 box, the same box in both themes, recorded in the manifest;
Help Center walkthroughs keep full pages. The What's new dialog shows its hero at 592 CSS pixels
(the 40rem dialog, `webui/src/soc/whats-new/WhatsNewDialog.tsx:93`, less its 24 pixel padding each
side, `:115`), so with the Console's 14 pixel body text a crop at most 752 CSS pixels wide renders
body text at 11 pixels or more; featured crops are therefore at most 752 by 470 CSS pixels (1504 by
940 device pixels), and the pipeline rejects a crop whose smallest body text would render below
11 pixels at 592. Examples: the chat answer column showing what CHATUI made distinctive (the
centred column, the opening process line, a chart on a dashboard panel); the Health verdict band
with its first groups; the read list on the AI investigation tab. Reason: a full 1440 by 900 page
in a 592 pixel figure makes its text a few pixels high and undersells the change, the chat rebuild
above all.

**REL-D33. Part 1 commits only what part 1 makes true.** Part 1 commits the fresh-scene figures
(S1 to S7 and the `sign-in-code` notes pair, S15) and the `help-center` figure, whose text part 1
corrects (S10). Its Demo retakes (S8, S9, S11, S12, S14, S16) go to the scratchpad to share with
the operator; part 2a retakes and commits them once, with their alt texts written once, from the
final run. Reason: nothing ships between part 1 and part 2a, and the chat page those images show
changes in Round 20.

**REL-D34. Steps are declared statically, with their predecessors.**
`scripts/screenshots/steps.json` lists every step: its name, its scene and the step it depends on
(`null` for a scene's first step). `capture.mjs` refuses to start when its step functions and the
file differ; `--only` replays a target's predecessors without capturing them; when a step fails,
the report marks the targets of every step that depends on it as skipped, not failed. Reason: the
backend lane must check step names without Node (REL-D22), and every fresh capture depends on the
ones before it.

**REL-D35. A defect REL finds in the product is reported, not fixed.** The captured wizard shows
two primary actions: the setup footer keeps a filled **Skip for now** while the stepped flow
shows its own filled **Test connection**, **Continue with warnings** or **Save source** (seen
again in the revised spec phase, section 3.5). REL reports it to the orchestrator for the Sources
owner before the part 1 captures, then documents whatever ships. Reason: REL changes no product
code (section 7.3); a figure that teaches two competing primary actions must at least be
explained.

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
| The rollback lane pins the Round 14 merge `45a4c31f` (as it did at the `v0.2.0` tag) and plants Rounds 14 to 17 data only; nothing exercises Round 19's case fields, `events_routing` or `source_tests` | `scripts/rollback_previous_release.json:2`, `scripts/rollback_lane.py:1-60` |
| `v0.2.0` ran the lane's self-forward scenario with synthetic future data, so it carries the forward contract | `git show v0.2.0:scripts/rollback_lane.py`, lines 43-59 |
| CI runs on every pull request and on pushes to `main`, `Testing` and `v*` tags | `.github/workflows/ci.yml:7-11` |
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
| S8 | `workspace-chat.webp` (`README.md:182`) | Shows `v0.2.0 · Testing` and **Updates unavailable** (Round 16 capture, `72eafaf4`); CHATUI replaces the page | Retake and commit in part 2a after CHATUI; part 1 shares a scratch retake only (REL-D33) | 2a |
| S9 | `settings-models.webp` (`README.md:206`) | `v0.2.0 · Testing`, the old top bar, the Settings section **Detection** (now **Correlation, risk, auto-close**) | Retake (REL-D33) | 2a |
| S10 | `help-center.webp` (`README.md:210`, `INSTALL.md:1321`, `docs/getting-started/install.md:315`) | "Documentation 0.2 describes Agentic SOC 0.2.0" | Retake from the bundled `/docs/0.2/` in part 1 (its text is false today); again in 2a if a package changes the home page | 1, 2a |
| S11 | `users-rbac.webp` (`INSTALL.md:706`) | `v0.2.0 · Testing`, old top bar | Retake with annotations 1 and 2 (REL-D33) | 2a |
| S12 | `users-add-user.webp` (`INSTALL.md:761`) | Round 16 capture | Retake (REL-D33) | 2a |
| S13 | `hero-overview-light`, `-dark`, `case-manager`, `sources`, `dashboards-library`, `runbooks`, `audit-log` (`README.md:17-18`, `:178`, `:186`, `:192`, `:196`, `:200`, `:214`; `quickstart.md:111-112`, `:248`, `:266`; `INSTALL.md:146-147`) | Current (Round 19, `92ace0fe`); the shell may change in Round 20 | Retake in part 2a only | 2a |
| S14 | `docs/assets/releases/0.2.1/runbook-trials-{light,dark}.webp` (notes `0.2.1.2026-12`) | Retired top bar; the trial view now opens on Overview of six sections | Retake, same names; new alt text, written once (REL-D33) | 2a |
| S15 | `sign-in-code-{light,dark}.webp` (notes `0.2.1.2026-12`) | Round 17 capture | Retake in the fresh scene, same names | 1 |
| S16 | `investigate-logs-{light,dark}.webp`, `visual-summary-{light,dark}.webp` (notes `-r18`) | Retired top bar (both); CHATUI replaces the chat page (`investigate-logs`) | Retake, same names, after CHATUI (REL-D33) | 2a |
| S17 | `logs-explorer`, `event-activity`, `source-test`, `runbook-trial-telemetry` (notes `-r19`) | Current; LOGS adds the Kind column to the event table (`logs-explorer`, `event-activity`) | Retake in part 2a | 2a |

**Documents**

| Id | File:line | What is wrong | Fix | Part |
|---|---|---|---|---|
| D1 | `INSTALL.md:495-500` | "a source is saved when you choose **Add source**" | **Save source** (the stepped flow's last step, `webui/src/soc/sources/add/AddSourceSteps.tsx:67-74`) | 1 |
| D2 | `INSTALL.md:513-600` | Stage 2 describes the retired editor: "19 connectors" with a **?** per card, "source editor generated from the manifest", figures 7 to 9 "top to bottom", **How to add**, **Auto-Correlate**, **Choose a different connector**, the **Feeds** block, **Add source** | Rewrite as the six steps (Choose a connector, Connect, Test, Choose data, Map fields, Review and save) with figures 6 to 11 and their tables, each table naming only what its figure shows (REL-D31); push receivers' steps in one paragraph; the Choose data and Test prose written from the final run's facts (the `all-logs-` stand-in changes the role suggestion and C14 from section 3.5's `logs-*` run), and the wording matches `first-run.md:203-261` | 1 |
| D3 | `INSTALL.md:553-557` | Known issue in 0.2.0: pasted PEM unusable | Fixed (`backend/app/es/client.py:67-94`, CHANGELOG `[Unreleased]` Fixed "Sources read what they say"); say **CA certificate (PEM)** takes pasted PEM text or a mounted path | 1 |
| D4 | `INSTALL.md:568-573`, `:1297` | Known issue: the displayed index pattern default not counted | Retired with the editor; the Connect step's **Index pattern to test** holds `all-logs-*` as a value; delete the warning and the troubleshooting row | 1 |
| D5 | `INSTALL.md:644` | "as soon as you save it with **Add source**" | **Save source** | 1 |
| D6 | `INSTALL.md:925-926` | "Pull connectors in 0.2 are Elasticsearch, OpenSearch and Wazuh (through its indexer)" | OpenSearch and the Wazuh indexer can be saved but this backend reads Elasticsearch only in 0.2.1 (`COMPATIBILITY.md:62-69`, `docs/sources/support-matrix.md:30-31`) | 1 |
| D7 | `INSTALL.md:932-935` | **Paste a sample record (optional)** and **Suggest mappings** "once the source is saved" | Say where they are today: the source page's **Configuration** tab, field mapping section (`webui/src/soc/sources/sections/FieldMappingSection.tsx`); verify the labels in the capture | 1 |
| D8 | `INSTALL.md:839-848` | SSO behind a TLS ingress "known issue in 0.2.0" | Still true (REL-D18): "known issue in 0.2.0 and 0.2.1"; add a known-limitations entry | 1 |
| D9 | `INSTALL.md:116` | "five simulated sources" omits the Demo's read-only Elasticsearch (ECS logs) source | Add it (as `docs/getting-started/demo.md:84` does) | 1 |
| D10 | `INSTALL.md:369-395` | "real output from a local run of the 0.2.0 demo backend" with `"version": "0.2.0"` | Paste 0.2.1 output from the pipeline's fresh backend (version, `release_channel`, a commit, `provenance_complete`), introduced as "output from a 0.2.1 backend, shown at the documented address": the pipeline's own port is replaced by the documented `127.0.0.1:8088` the guide already uses, and a sentence says `commit_sha` and `build_time` differ for every build (the captured value is a branch commit the squash merge leaves unreachable) | 1 |
| D11 | `INSTALL.md:427-1323` figure numbers | Figures 6 to 10 become six figures, so every later figure moves up one | Renumber to Figures 1 to 17 (AI runtime 12, Review and launch 13, after launch 14, roles 15, Add user 16, Help Center 17); fix every "Figure N" and "figures N to M" reference; acceptance 22 checks the numbering | 1 |
| D12 | `README.md:74`, `:335` | "3 pull connectors (Elasticsearch, OpenSearch, Wazuh indexer)" with no caveat | Add "OpenSearch and the Wazuh indexer can be saved but are not read yet (see COMPATIBILITY.md)" | 1 |
| D13 | `README.md:171-173` | "(the Workspace Chat, Settings and Help Center views 0.2.0)" | Part 1 drops the Help Center from the note once S10 is retaken; part 2a removes the note once S8 and S9 are retaken: "The product views show version 0.2.1" (REL-D33) | 1, 2a |
| D14 | `README.md:398-402` | "real output from a demo run of 0.2.0" | 0.2.1 output, introduced as in D10 | 1 |
| D15 | `docs/getting-started/install.md:270-300` | Sample responses read 0.2.0 | 0.2.1 output from the same run as D10, introduced the same way | 1 |
| D16 | `docs/getting-started/first-run.md:203-268` | The stepped flow is described in prose with no figure except the old saved list; line 263 omits "1 secret configured" | Add figures `install-04b-connect`, `install-04c-test`, `install-04d-choose-data`, `install-04f-source-saved` with figcaptions that name only what each figure shows (REL-D31); fix the list sentence | 1 |
| D17 | `docs/reference/compatibility.md:19` | "packages/images use `0.2.0`" | `0.2.1` | 1 |
| D18 | `docs/releases/0.2.md:12-14` | "Version 0.2.1 adds runbook trials, the case Summary, the restored sign-in page and longer runbooks" (Round 17 only) | Name Rounds 18 and 19 now (event logs, the Logs explorer, source pages, chat log investigations, the visual Summary); Round 20 in 2a | 1, 2a |
| D19 | `CHANGELOG.md:482-500` | "Version 0.2.1 ... (Rounds 17, 18 and 19)", "three updates", "16 images" | Rounds 17 to 20, four updates, the image count after 2a; the screenshots sentence names every retaken image | 2a |
| D20 | `CHANGELOG.md:13` | No Round 20 entries | Add the packages' lines (section 10.1) under Added, Changed, Fixed, Upgrade notes | 2a |
| D21 | `docs/releases/known-limitations.md` | No Round 20 entries; no SSO ingress entry | Add both (SSO in part 1, Round 20 in 2a) | 1, 2a |
| D22 | `docs/operations/upgrades.md:500-567` | "Changes made for 0.2.1" lacks Round 20 (the `hunts` namespace, the daily review off by default, investigator log access off by default, the `hunts` permission, LOGS's cases mapping extension if it ships, and HUNT's eight opaque fields in the config mapping, added by the config contract's one additive exception, which now adds every missing property of `CONFIG_MAPPING`, HUNT SPEC "The config mapping") | Add; the same mapping change also goes into `COMPATIBILITY.md` and the `AGENTS.md` bootstrap-exception sentences (D31) | 2a |
| D23 | `README.md` "Key capabilities" (`:70-170`) | No hunting, daily review, investigator log access, record kinds or Health page | Add four bullets | 2a |
| D24 | `AGENTS.md` sections 4, 5 #10, 7, 10; `docs/HANDOFF.md:8-60`; `ROADMAP.md:14-26`, section L | No Round 20; baseline figures of Round 19 | Round 20 bullet, modules, baseline figures, HUNT's #10 sentence (HUNT SPEC 10.7), ROADMAP L ticks | 2a |
| D25 | `scripts/rollback_previous_release.json:2` | Pins Round 14, not N-1 | v0.2.0 commit with `forward_contract: true`, in its own commit with the Round 19 plants (REL-D16) | 1 |
| D26 | `webui/src/soc/whats-new/__tests__/decide.test.ts:124-180` | Pins `-r19` as newest and the Round 19 welcome order | Pin `-r20` and the REL-D11 order | 2a |
| D27 | `CHANGELOG.md:1195-1198` | Placeholder dated heading for a candidate | The release heading with the intended tag date and a summary paragraph like `[0.2.0]`'s | 2b |
| D28 | `docs/releases/0.2.1.md` (whole) | Candidate page | Final record (REL-D24) | 2a draft, 2b final |
| D29 | `docs/releases/known-limitations.md:168-171` | "(Testing candidate)", "[Unreleased] ... until the release is cut" | "Version 0.2.1"; "listed under `[0.2.1]` in the changelog" | 2b |
| D30 | Section 5.4's list | Release-status statements | Flip | 2b |
| D31 | `AGENTS.md` sections 4 and 10, `COMPATIBILITY.md`, `docs/operations/upgrades.md` (the Elasticsearch bootstrap exceptions) | "three additive exceptions, one per contract"; the config exception named as `case_file_data` | Keep "one additive exception per contract" and say the config exception now adds every missing property of `CONFIG_MAPPING`, HUNT's eight opaque fields among them (HUNT SPEC "The config mapping", 10.7); LOGS's cases extension if it ships | 2a |
| D32 | `DEPLOY.md` rollback notes | No 0.2.1 to 0.2.0 rollback line | HUNT's line (HUNT SPEC 10.8) and the Round 19 readings, written from what the repinned lane proves (REL-D16) | 2a |
| D33 | `docs/operations/deployment.md:42`, `:65-66`, `:84`, `:250-256`, `:279-283`; `docs/ENVIRONMENT.md:10-11`; `webui/README.md:146`, `:152` | Tell readers to check out or bootstrap to `v0.2.0`, or that 0.2.0 is Stable only when tagged | Section 5.4's rows (found by the repository search of 5.4) | 2b |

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

`prototype/es_stub.py`, `prototype/hosts_shim/sitecustomize.py`,
`prototype/walk-add-source.mjs` (first run) and `prototype/walk-add-source-tls.mjs` (second run)
in this folder. Two runs on loopback against an empty backend with auth on; every process they
started was stopped and confirmed gone.

**First run (http, before the critique).** The real `AsyncElasticsearch` client (8.12) answered
`info`, `security.authenticate`, `security.has_privileges`, `indices.resolve_index`, `field_caps`,
`search` with aggregations, `open_point_in_time`, a PIT search, `close_point_in_time` and
`indices.get_settings` against the stub (5,064 documents in 29 indices). `POST /api/sources/test`
with `http://elasticsearch:9200`: C1 warned that the address uses http, C4 warned because that
prototype granted cluster `monitor`, 12 passed, 5 warnings, 4 info. The wizard walk reached every
step: Choose a connector (19 cards, OpenSearch and Wazuh marked "Not read by this backend yet"),
Connect (Display name, Source ID, Elasticsearch URL, API key (read-only), CA certificate (PEM)
with **Choose a .pem or .crt file**, Verify TLS certificates, Index pattern to test, which holds
`all-logs-*` as its value), Test, Choose data (Feed 1, **Check pattern**, Role with "Suggested:
Events, because 0% of documents are event.kind: alert."), Map fields (**Test again**), Review and
save (**Save source**), and the list ("1 enabled", "Production SIEM", Primary, "Elasticsearch ·
Pull · 1 secret configured", Edit, Remove, toast "Source saved. It is the primary source.").

**Second run (TLS, after the critique; the path REL-D4 now specifies).** The revised prototype: a
threaded stand-in whose requests all run on one event-loop thread, HTTPS with a 400-day CA named
"Example internal CA (documentation)" and a 400-day server certificate for `DNS:elasticsearch`,
the documented least-privilege key (no cluster privilege), and the pause control; the shim maps
`elasticsearch:9200` to `172.18.0.4` and remaps connects to that address to the stand-in, with
`install()` and `uninstall()`. The backend started with an allowlisted environment, its working
directory in an empty temporary folder and `--app-dir` pointing at `backend/`; `GET
/api/setup/status` read every provider key and `ai_runtime_ready` as false. `POST
/api/sources/test` with `https://elasticsearch:9200`, the pasted CA, Verify TLS certificates on and
the pattern `logs-*`, all five groups (every check's status and summary, as the run report will
record them):

| Check | Status | Summary |
|---|---|---|
| C1 | pass | 'elasticsearch' resolves to 172.18.0.4; port 9200. |
| C2 | pass | Connected in 6 ms. TLS TLSv1.3, certificate for 'elasticsearch' issued by 'Example internal CA (documentation)', valid until 2028-01-20. |
| C3 | pass | An API key named 'agentic-soc-read', created by 'agentic-soc-read'. |
| C4 | pass | Read only: the key can read every feed pattern and cannot write, delete or manage anything. |
| C5 | not permitted | The version is not visible to a read-only key. That is expected. |
| C11 | pass | 53 fields: 40 keyword, 0 text, 6 ip, 6 number, 1 date, 0 other. No conflicts on mapped fields. |
| C7 | pass | '@timestamp' is a date in all 29 matched indices. |
| C6 | pass | 'logs-*' matches 29 open indices; 490 events in the last 24 hours. |
| C12 | pass | Chat can search IP, user and host values in this source. |
| C13 | warn | 'user.name' is set on 64% of events in 'logs-*'. |
| C8 | pass | Newest event 49 seconds ago in 'logs-*'. |
| C9 | info | Lag cannot be measured: this data has no event.ingested field. |
| C10 | pass | About 20 events per hour in the last 24 hours (483 in all; the busiest hour held 35). |
| C14 | info | 'logs-*' is 0% event.kind: alert. Without feeds every cluster is triaged; split the source into an Alerts feed and an Events feed to treat events differently. |
| C15 | info | No scope filters are set; every event is read. |
| C18 | warn | 2 of 5 samples have no user. They correlate by host. |
| C22 | pass | 72 hosts reported in the last 24 hours (88 in 7 days; 1 new). |
| C23 | pass | 'logs-*' holds 6 datasets (event.dataset) in the last 24 hours; the largest is 'dns.log' (30%). |
| C16 | warn | The first poll starts 60 minutes back; older events in 'logs-*' are not read into cases. |
| C17 | pass | Point in time works, so busy feeds drain consistently. |
| C21 | pass | Every call answered within 2 seconds (slowest: field capabilities, 272 ms). |

In all: 14 passed, 3 warnings, 1 not permitted, 3 info, no failure ("Works, with 3 warnings" in the
Console). The same walk through the wizard in a browser, light theme, read the same C1 and C2
sentences on the Test step; the extended privacy scan of REL-D29 (text, input values, attributes,
SVG text) over the Connect and Test steps found none of the loopback addresses, the three ports,
the temporary folder, the repository path, `HOME`, the host name, the user name or the account's
password. Measured fit (REL-D31): at 1440 by 900 the Connect step's **Test connection** button ends
at 931 pixels (cut); at 1440 by 1040 the URL, key, CA, index pattern and the button are all inside;
on the Test step the summary is at 431, C1 at 542, C2 at 599 to 647, C5 at 872 (under the setup
footer), and **Continue with warnings** at 2,091. The second run's counts are relative to the clock
and the final stand-in reads `all-logs-*` with alert indices, so section 5.2 and INSTALL take their
words from the final run, not from these tables.

Findings the pipeline must handle:

1. uvicorn's default loop (uvloop) resolves and connects without `socket.getaddrinfo` and
   `socket.socket.connect`, so the shim did nothing until the backend ran with `--loop asyncio`.
2. The sandbox's AWS variables made the fresh install report AWS keys as configured (REL-D30).
3. A Vite server started through `npx` left an orphan child after its parent was stopped: start
   Vite with `node <webui>/node_modules/vite/bin/vite.js` in its own session and stop the group.
   Started that way, Vite does not run `predev`, so the fresh scene needs no Help Center bundle.
4. The wizard opens in the dark theme on a fresh install even with the browser in light: the step
   sets `theme_mode: light` with `PUT /api/prefs/user` after sign-in and reloads (proven in the
   second run).
5. The "Source saved" toast covers the footer for a few seconds; wait for it to leave.
6. The test's "Tested ... UTC+0" line follows the browser zone (REL-D6 fixes it at UTC).
7. Playwright's browsers live outside `HOME` in this sandbox: with the allowlisted environment and
   no `PLAYWRIGHT_BROWSERS_PATH`, `chromium.launch()` failed ("Executable doesn't exist"); with it
   passed through, it launched (REL-D30).
8. Playwright's `fill` scrolls the wizard's pane, so a capture's framing depends on the last field
   filled: each step scrolls its pane to a declared anchor before capture (REL-D31).
9. The setup footer's filled **Skip for now** stays beside the flow's own primary action on every
   step (REL-D35).

Spec-phase screenshots for review (PNG, not committed), in the scratchpad's `round20/rel/` folder:
`proto-shots/` (first run: `b-datasources`, `c-choose`, `d-connect`, `d-connect-filled`, `e-test`,
`f-data`, `g-map`, `h-review`, `i-saved`) and `proto-shots-tls/` (second run, light:
`connect-900`, `connect-1040`, `test-900`, and `walk-report.json` with the measured boxes and the
privacy scan's result).

## 4. Contracts

### 4.1 Configuration

No product configuration key. The pipeline reads these environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `PLAYWRIGHT_MODULE` | the Console's `webui` folder, then `node_modules` beside the script | A folder whose `node_modules` holds `playwright` |
| `SHOTS_CONVERT` | `convert` on `PATH`, else `magick` | ImageMagick binary |
| `SHOTS_KEEP_PNG` | unset | A folder to keep the raw PNGs in (outside the repository) |
| `PLAYWRIGHT_BROWSERS_PATH` | unset | Passed through to the capture process when set (REL-D30) |

Validation, before any process starts, each failure with one sentence naming what is missing: a
missing Playwright, ImageMagick, OpenSSL, backend virtual environment or Console `node_modules`;
a `backend/.env` file (REL-D30); and, for the Demo scene, the documentation toolchain. The Demo
scene's `npm run dev` runs `predev`, which builds the Help Center bundle
(`webui/package.json:9`, `:13`) and bootstraps `.docs-venv` from the package index when it lacks
`mkdocs` or `material` (`scripts/run_docs_bundle.py:21-70`), which cannot work with the proxy
variables removed. So the preflight checks that `.docs-venv` imports `mkdocs` and `material`; when
it does not, the pipeline runs `npm run docs:bundle` once, before the scenes, in the caller's own
environment (not the allowlist), and stops with exit 2 if that fails. After that, `predev`
rebuilds the bundle offline.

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
      "height": 900,
      "scroll": "summary",
      "annotate": [{"n": 1, "target": "summary"}, {"n": 2, "target": "check-c1"},
                   {"n": 3, "target": "check-c2"}],
      "allow": [],
      "used_by": ["INSTALL.md", "docs/getting-started/first-run.md"]
    }
  ]
}
```

And `scripts/screenshots/steps.json` (REL-D34), schema 1:

```json
{
  "schema": 1,
  "steps": [
    {"name": "fresh.create-admin", "scene": "fresh", "after": null},
    {"name": "fresh.connect", "scene": "fresh", "after": "fresh.choose-connector"},
    {"name": "fresh.test", "scene": "fresh", "after": "fresh.connect"}
  ]
}
```

- `id`: unique, `^[a-z0-9][a-z0-9-]{0,63}$`.
- `out`: a repository path under `docs/assets/screenshots/` or `docs/assets/releases/0.2.1/`,
  ending `.webp`; unique.
- `scene`: `fresh` or `demo`. `step`: a step named in `steps.json` (one step may serve several
  targets); `capture.mjs` refuses to start when its step functions and `steps.json` differ.
- `viewport`: `desktop` or `phone` (390 by 844). `height`: desktop only, 900 (the default) to
  1,600 CSS pixels (REL-D31). `theme`: `light` or `dark`.
- `scroll`: optional; an annotation key the step scrolls to the top of its scroll pane before
  capture (REL-D31).
- `crop`: `null`, `{"x","y","width","height"}` in CSS pixels, or `{"selector": "..."}` (the
  element's box, padded 16 CSS pixels). A featured notes figure uses `{"selector": "...",
  "box": [W, H]}`: a 16:10 box of at most 752 by 470 CSS pixels around the element, the same box
  in both themes (REL-D32).
- `motion`: `true` keeps animation (the sign-in backdrop); otherwise the context uses
  `reducedMotion: "reduce"`.
- `annotate`: numbered callouts (section 5.1); each `target` is a key the step function resolves
  to a locator; every annotated box must be inside the captured area and uncovered (REL-D31).
- `allow`: optional, `[{"text": "...", "reason": "..."}]`: strings the privacy scan accepts on this
  target only, each with its reason (REL-D29).
- `canvas`: optional reason, required when the captured area holds a `canvas` the scan cannot read
  (REL-D29).
- `used_by`: every file that references the image, the generated outputs included
  (`docs/releases/whats-new.md` for every notes figure, beside `docs/releases/notes/0.2.1.json`);
  the consistency test checks it both ways.
- `pair`: for a `-light`/`-dark` pair, the other target's id (same size enforced).

### 4.3 Routes

None added. The pipeline uses existing routes only: `POST /api/setup/account`,
`POST /api/auth/login`, `PUT /api/prefs/user` (`theme_mode`), `GET /api/setup/status` (the
provider-key check of REL-D30), `POST /api/users`, the account password and MFA enrolment routes,
`POST /api/demo/enable` (through `scripts/run-demo.sh`), `GET /api/health/live`, `/ready`,
`/build-info`.

### 4.4 Audit actions

None added. The fresh scene writes ordinary audit rows into its throwaway in-memory store, which
is discarded with the process.

### 4.5 Storage

No KV namespace, index, table or mapping. Images only. `mkdocs.yml` `exclude_docs` lists every
image used only by `README.md` or `INSTALL.md` (today `mkdocs.yml:116-125`); part 1 adds
`install-04a-choose-connector.webp` and `install-04e-review.webp` (INSTALL only) and keeps the
rest of the install figures in the bundle because `first-run.md` uses them. The pipeline writes
no tracked file except the manifest's `out` files (and the run report when `--report` names a path
under `docs/research/`, after the privacy scan). It also writes ignored build outputs: the Help
Center bundle in `webui/public/docs/` (the Demo scene's `predev`), and `.docs-venv/` with
`.docs-venv.lock` when the preflight bootstraps the documentation toolchain (all ignored,
`.gitignore:19-20`, `:32`). Logs, PNGs, the throwaway CA, the backend's working folder and the run
report go to a temporary folder outside the repository.

### 4.6 SSE

None.

### 4.7 Demo behaviour

No Demo change. The `demo` scene runs `scripts/run-demo.sh` with `DEMO_MODE=seeded` (seed 1337),
signs in with the Demo's documented account, and turns the theme with `PUT /api/prefs/user`.
Counts in alt texts come from the capture (the corpus is relative to the clock; section 5.3).

### 4.8 When a dependency is unavailable

| What | Behaviour |
|---|---|
| A tool (Playwright, ImageMagick, OpenSSL, venv, `node_modules`) or the documentation toolchain | The run stops before starting a process, exit 2, one sentence (the toolchain is first bootstrapped once, 4.1). |
| A `backend/.env` file | The run refuses to start, exit 2, naming the file (REL-D30). |
| A provider key reads configured before `install-05` | The fresh scene stops, exit 1 (REL-D30). |
| A port | The pipeline picks another free loopback port (up to 20 tries), then stops with exit 2. |
| A server that does not answer `GET /api/health/live` (backend) or `/` (Vite) in 120 s | The scene stops, every process it started is stopped, exit 1; nothing written. |
| A step that throws or times out (60 s per wait) | Its targets fail; the targets of every step that depends on it (`steps.json`) are reported skipped; the scene continues with the next step that does not; exit 1 at the end. |
| A privacy hit (REL-D29), a luminance check, an annotation outside the frame or covered (REL-D31), or a featured crop whose text would render below 11 pixels (REL-D32) | That target fails; its file is not written. |
| An image that does not fit 250,000 bytes at quality 62 | That target fails. |
| Interrupted (Ctrl+C, SIGTERM) | Every process group is stopped and confirmed gone; temporary files removed; files already replaced stay (each write is atomic: temporary file, then rename). |

### 4.9 The pipeline's command line

```text
backend/.venv/bin/python scripts/screenshots/take.py
    [--scene fresh|demo|all]       (default all: fresh, then demo)
    [--only ID[,ID...]]            targets to take; their scene starts alone and replays
                                   their predecessors' steps without capturing (REL-D34)
    [--list]                       print the manifest's targets and exit
    [--check-only]                 run nothing; validate the manifest and every reference
    [--report PATH]                write the run report (JSON) to PATH (outside the repository
                                   unless PATH is under docs/research/)
```

Exit 0 when every requested target was written; 1 when any failed; 2 for a setup error. The
report lists, per target: id, file, pixel size, bytes, quality used, mean luminance, the step's
`facts` (visible strings the step chose to print, for alt texts), duration, and failure or skip
reason. For the fresh scene's Test step its `facts` hold every check's id, status and summary
(as section 3.5's table). The report passes through the privacy scan before it is written inside
the repository (REL-D29).

### 4.10 The What's new update (contract for part 2a)

- Update id `0.2.1.2026-12-r20` (`UPDATE_ID_RE`, `build_release_notes.py:64`; starts with
  `0.2.1.`). It is the first entry of `updates`. Undated on `Testing`; the frozen preparation
  dates it.
- Title "A rebuilt chat page, the investigator's reads, a daily review and a Health page" (79 of
  80).
- Highlights in this order (ids, kind, area, featured, requires, open, help, screenshot); the
  exact copy is in section 10.3:

| Id | Kind | Area | Featured | Requires | Open | Help | Screenshot |
|---|---|---|---|---|---|---|---|
| `chat-page` | improved | chat | yes | | `{"page": "chat"}` | `analyst/chat/` | `chat-page-{light,dark}.webp` |
| `investigator-reads` | new | cases | yes | `cases:read` | `{"page": "case_manager"}` | `analyst/investigation/#what-the-investigator-reads` | `investigator-reads-{light,dark}.webp` |
| `daily-event-review` | new | detection | yes | `hunts:read` | `{"page": "hunts"}` | `analyst/daily-event-review/` | `daily-event-review-{light,dark}.webp` |
| `health-page` | new | administration | yes | `settings:read` | none | `operations/health-backup/#the-health-page` | `health-page-{light,dark}.webp` |
| `alerts-and-events` | improved | chat | no | | `{"page": "chat"}` | `analyst/chat/#alerts-event-logs-and-undeclared-records` | `alerts-and-events-light.webp` |
| `hunting-in-chat` | new | chat | no | `sources:read` | `{"page": "chat"}` | `analyst/threat-hunting/` | `hunting-in-chat-light.webp` |
| `investigator-log-access` | new | automation | no | `settings:manage` | none | `analyst/investigation/#what-the-investigator-reads` | none |

  `open` is an object whose only key is `page` (`build_release_notes.py:500-505`), and the page
  must be a console map target of kind `page` (`:165-170`); `hunts` exists only after HUNT merges
  and the console map is regenerated. `health-page` and `investigator-log-access` have no `open`:
  the only page target for Settings is `settings`, which opens on General when the address names
  no section (`webui/src/soc/pages/Settings.tsx:344`), and `settings:health` is a Settings section
  target, not a page; **Open** would land one group away, so these two keep `help` only. If HEALTH
  or the console map later gains a page target that opens the Health section, REL adds it.
  `hunting-in-chat` requires `sources:read`, the grant HUNT's tool registry gives `hunt_analyze`,
  `run_hunt` and `hunt_library` (HUNT SPEC, the chat tool table), as Round 18's
  `investigate-logs` does. A `help` anchor must exist in the merged page; REL adjusts the anchor
  to the heading the package wrote and the generator refuses a page outside the nav.
- The Round 19 update's highlights are reordered: `event-activity`, `logs-explorer`,
  `source-test`, `runbook-trial-telemetry`, `source-keys`, `interface`. No id, text or image
  changes because of the order.
- Release-level fields (part 2a): title "A rebuilt chat page, event logs, a daily review and a
  Health page" (65 of 80); summary in section 10.3 (173 of 200); `docs` stays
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
runner; one module, step functions grouped by scene), `manifest.json`, `steps.json` (REL-D34),
`es_stub.py`, `hosts_shim/sitecustomize.py` (with `install()` and `uninstall()`; it patches at
import only when Python loads it as `sitecustomize`), `totp.py` (RFC 6238 with `hmac` and
`struct`, for the MFA account). Python files pass the fatal ruff selection the CI applies to
`scripts/`.

**Order of a run.** (1) Preflight (4.1) and validate the manifest (schema, unique ids and outputs,
every `step` named in `steps.json`, every annotation key declared). (2) For each scene in order:
start its processes, wait for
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
does); no route transition in progress (two animation frames with no layout change); the pane
scrolled to the target's `scroll` anchor. Then the privacy scan of REL-D29 over text, input values
(masked password inputs skipped), the `placeholder`, `title`, `aria-label` and `alt` attributes
and SVG text, against the forbidden list less the target's `allow` entries. Then the fit check of
REL-D31 (every annotated box inside the frame, its centre and inset corners hit-testing to the
target). Then annotations, then `page.screenshot` (or the crop).

**Annotations (numbered callouts).** An injected overlay (not part of the page's DOM tree that
axe or the app reads), two-toned so it reads on both themes: a 3 CSS pixel amber ring (about
`rgb(235, 155, 20)`, as today's figures) with 8 px radius around the target's box, and a 1 CSS
pixel dark ink line (`rgb(17, 24, 39)`) just inside it; a 24 px amber disc with the number in the
same ink at its top-left corner, offset 10 px outward. The ink line carries the 3:1 the UI
standard asks of meaningful graphics on the light page (16.96:1 against `rgb(248, 250, 252)`;
the amber alone is 2.27:1 against white), the amber ring carries it on the dark page (8.43:1
against `rgb(11, 15, 23)`), and the number is 7.8:1 on its disc. Alt texts say "numbered
callouts". Removed after the capture.

**Encoding and checks.** `convert in.png -strip -quality Q -define webp:method=6 out.webp` with
the REL-D6 ladder. Checks: width at most 2,880; desktop targets without a crop exactly 2880 by
twice their declared height (1800 by default) and phone 780 by 1688; a featured crop within 1504
by 940 at 16:10 (REL-D32); bytes at most 250,000; mean luminance (`convert out.png -colorspace
Gray -format "%[fx:mean]" info:`) above 0.5 for `light`, below 0.5 for `dark`; a pair has equal
sizes.

**Performance.** The fresh scene takes about 4 minutes (most of it the test step and the Vite
start); the Demo scene about 6 minutes for 40 targets after `run-demo.sh` is ready (its `predev`
builds the Help Center bundle first). Budget: a full run under 20 minutes on the sandbox.

**Restart.** A run is idempotent: it rebuilds both scenes from nothing each time. `--only` reruns
one target, replaying its predecessors' steps without capturing them (REL-D34).

### 5.2 The fresh scene, step by step

0. **Prove the TLS path first** (part 1 only, before any other capture work): run steps 1 to 4
   and the Connect and Test steps, and record C1's and C2's sentences in the run report. C1 must
   read `'elasticsearch' resolves to 172.18.0.4; port 9200.` and C2 must pass with the
   documentation CA's name; anything else stops part 1's capture work until it is fixed or the
   `http` fallback below is chosen and recorded.
1. **Throwaway TLS.** OpenSSL in the temporary folder: a CA
   (`CN=Example internal CA (documentation)`, `basicConstraints=critical,CA:TRUE`, 400 days) and a
   server certificate for `DNS:elasticsearch` signed by it (`extendedKeyUsage=serverAuth`, 400
   days), as the revised spec phase made them. Deleted at the end.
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
3. **The backend.** With its working directory in the run's temporary folder (REL-D30):
   `<backend venv python> -m uvicorn app.main:app --app-dir <repository>/backend --loop asyncio
   --host 127.0.0.1 --port <b>` with `AUTH_ENABLED=true`, `AUTH_SEED_ADMIN=false`, a random
   `AUTH_JWT_SECRET` of 64 hex characters, `AUTH_COOKIE_SECURE=false`,
   `SECURITY_HEADERS_ENABLED=true`, `TLSOC_VERSION` from `VERSION`, `TLSOC_RELEASE_CHANNEL=testing`,
   `TLSOC_BUILD_SHA` and `TLSOC_BUILD_DATE` from `git log -1`, `AGENTIC_SOC_SHOT_HOSTS=
   elasticsearch:9200=172.18.0.4>127.0.0.1:<p>` (shown name and port, then the shown address,
   then where connects to it go), `PYTHONPATH=<scripts/screenshots/hosts_shim>`, and nothing else
   from the caller (REL-D30). State in memory.
4. **The Console.** `node <webui>/node_modules/vite/bin/vite.js --host 127.0.0.1 --port <w>
   --strictPort` with `BACKEND_URL=http://127.0.0.1:<b>` and the same `TLSOC_*` stamps.
5. **Captures, in order** (light unless stated):
   - `install-01-create-admin`: the first screen; fill `soc-admin`, `SOC Administrator`, a
     generated password twice; annotate 1 to 5 (`INSTALL.md:432-438` table).
   - `install-01b-secure-account`: after **Create admin & sign in**.
   - **Skip for now & continue**; then sign out through the account menu.
   - `install-02a-sign-in-username` (username typed, annotate 1 and 2), `install-02-sign-in`
     (password masked, **Remember me** visible, annotate 1 to 3). `motion: true` for both.
   - Sign in. Set the theme to light (`PUT /api/prefs/user` with `theme_mode: light`), reload
     (the wizard otherwise opens dark, section 3.5 finding 4).
   - `install-03-setup-workspace` (annotate 1 to 3), **Continue**.
   - **Add your first source**: `install-04a-choose-connector` (annotate the search box and the
     Elasticsearch / ELK card).
   - Choose **Elasticsearch / ELK**. Display name `Production SIEM`; Elasticsearch URL
     `https://elasticsearch:9200`; API key a generated throwaway string; CA certificate: paste the
     throwaway CA PEM into the **CA certificate (PEM)** text box; Index pattern to test
     `all-logs-*`. `install-04b-connect` at 1440 by 1040 (REL-D31), the pane scrolled so the
     **Connection** heading is at its top (annotate 1 URL, 2 key, 3 CA, 4 index pattern, 5 **Test
     connection**).
   - **Test connection**; wait until the summary line reads "Works" or a final state and no
     check is running. `install-04c-test` at 1440 by 900, the pane at its top (annotate 1 the
     summary with its counts, 2 the URL check, 3 the Reach and TLS check). The step's `facts`
     print the summary and every check's id, status and summary; the step fails if the page's
     visible text holds a loopback address or "expires in" (acceptance 21).
   - Continue: `install-04d-choose-data` (annotate the pattern, **Check pattern** and the role
     choice with its suggestion).
   - Continue to Map fields, then to Review: `install-04e-review` (annotate **Save source**).
   - **Save source**; wait for the toast to leave: `install-04f-source-saved` (annotate the row and
     **Continue**).
   - **Continue**: assert through `GET /api/setup/status` that every provider key reads not set
     and `ai_runtime_ready` is false (REL-D30); `install-05-setup-ai-runtime` (annotate the OpenAI
     field and **Skip for now**).
   - **Skip for now**: `install-06-setup-review` (annotate the readiness rows and **Launch Agentic
     SOC**).
   - `POST /_stub/pause`; **Launch Agentic SOC**; `install-07-after-launch` (the empty state, as
     the docs describe "before any data has been triaged"); `POST /_stub/resume`.
   - Part 2a, after HEALTH merges: `health-degraded` (Settings, Health on this in-memory store
     with Demo off, so the verdict reads Degraded for `store_in_memory`; HEALTH SPEC section 10),
     a Help Center figure for `docs/operations/health-backup.md`.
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
the stand-in under that name, through the shim's address remap (REL-D4), and C1 names the
Compose-like address `172.18.0.4`. The INSTALL table says the figure was taken against a test
cluster. Fallback, only if a library change breaks the remap: `http://elasticsearch:9200` (proven
in the first spec-phase run): C1 then warns that the address uses http, the figure keeps the
warning, the INSTALL table says to use https in production, and the run report records why. The
page's DOM is never edited to hide text.

### 5.3 The Demo scene, step by step

1. `DEMO_MODE=seeded BACKEND_PORT=<b> WEBUI_PORT=<w> ./scripts/run-demo.sh` in its own session,
   under the allowlist of REL-D30 (it builds the Help Center bundle offline once the preflight
   has the toolchain, starts the backend and Vite, completes setup and turns on the seeded Demo;
   the preflight has refused a `backend/.env`). Wait for `GET /api/health/live` and the Console.
2. Sign in with the Demo's documented account (`scripts/run-demo.sh:143-144`), close What's new,
   set the theme per target.
3. Targets (part 1 takes them all but commits only `help-center`, REL-D33; part 2a adds section
   10.1's and 10.3's, the featured notes figures as REL-D32 crops):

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
file's own style. "After acceptance" means the M5 condition of REL-D15. The list was built from a
repository search, not by hand, and part 2b runs the search again before the flip commit:

```bash
git ls-files '*.md' | grep -v -E '^docs/research/|^Journal.md$|^archive/' \
  | xargs grep -n -E 'v0\.2\.0|0\.2\.0 is (Stable|actionable)|Testing candidate|to v0\.2\.0|check(out| out) .*v0\.2\.0'
```

Hits the list does not flip are either history (the CHANGELOG sections below `[0.2.1]`,
`docs/releases/0.2.0.md`, the 0.1 pages, the generated `docs/releases/whats-new.md`) or generic
wording that names no current release (`docs/reference/api.md:21` and `:1255`,
`docs/reference/configuration.md:57`, `docs/development/ui-standard.md:1950`,
`.github/PULL_REQUEST_TEMPLATE.md:58`); each is in the records test's reviewed allowlist.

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
| `docs/operations/deployment.md:42` | "check out the accepted `v0.2.0` tag for Stable" | check out the accepted `v0.2.1` tag |
| `docs/operations/deployment.md:65-66`, `:84` | "Version 0.2.0 is Stable only when ..."; "Use `v0.2.0` only when ..." | 0.2.1 the release on `main`, installable per REL-D15; `v0.2.0` published with its acceptance open |
| `docs/operations/deployment.md:250-256`, `:279-283` | the v0.1.1 to v0.2.0 bootstrap from the `v0.2.0` tag | the v0.1.1 to v0.2.1 bootstrap from the `v0.2.1` tag; a bootstrapped 0.2.0 updates from the Console |
| `docs/ENVIRONMENT.md:10-11` | "Version 0.2.0 is Stable only when the exact verified `main` commit has the immutable `v0.2.0` tag" | the same sentence for 0.2.1 and `v0.2.1` |
| `webui/README.md:146`, `:152` | the bootstrap "to v0.2.0"; "Version 0.2.0 is actionable only after ..." | to v0.2.1; 0.2.1 actionable after its own evidence (REL-D15) |

A records test (`test_round20_rel_records.py`, section 9) scans every tracked Markdown file except
`docs/research/**`, `Journal.md`, `archive/**`, the release history pages (`docs/releases/0.1*.md`,
`docs/releases/0.2.0.md`, the generated `docs/releases/whats-new.md`) and the `CHANGELOG.md`
sections below `[0.2.1]`. On the frozen tree it fails on four patterns: "check out" or "checkout"
followed by `v0.2.0` as the current Stable; "Version 0.2.0 is Stable only when"; "0.2.1" followed
within a sentence by "Testing candidate"; and "bootstrap" followed within a sentence by "to
v0.2.0". An explicit allowlist in the test names each historical sentence it accepts, with its
file and reason, and is reviewed like code. On `Testing` before the freeze it only checks that the
allowlist's sentences still exist (a stale entry fails), so the list cannot rot.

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
   the Round 20 update gets the same date; the three earlier updates keep 2026-12-03, 2026-12-09,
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
9. **Browser matrix** on a Stable-stamped build of the prepared head (REL-D27): build the Console
   and start the backend with the same `TLSOC_VERSION`, `TLSOC_RELEASE_CHANNEL=stable`, the head's
   SHA and its commit date; serve `webui/dist` with `vite preview` and its `/api` proxy against the
   seeded Demo and against an empty backend; confirm the badge reads `v0.2.1 · Stable`; run
   `release-walk.mjs` in Light, Dark and System at 1440 by 900 and 390 by 844, then the keyboard
   and focus paths by hand. Fill the receipt's disposition table (run, deferred to M5, not
   applicable). Commit the receipt and the harness under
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
6. Build the Console and start the backend from `M`, both stamped Stable
   (`TLSOC_RELEASE_CHANNEL=stable`, `TLSOC_BUILD_SHA=M`, `TLSOC_BUILD_DATE` from
   `git show -s --format=%cI M`), confirm the badge reads `v0.2.1 · Stable`, and repeat the
   browser matrix with the focused What's new check and the disposition table (REL-D27). Keep the
   receipt for the records change after the tag; it reaches `main` only with the next promotion,
   never by a direct commit.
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
- **M2** Not required for 0.2.1: the GHCR packages are Public since 0.2.0. If the release
  workflow's anonymous-pull step pauses, follow `channels.md:247-261`.
- **M3** Verify the `stable-release` and `github-pages` environment policies and the required
  `CI passed` check on `main` and `Testing`.
- **M4** Approve the promotion and push the tag.
- **M5** On a Docker host, after publication: the v0.1.1 to v0.2.1 bootstrap on PostgreSQL Compose
  with `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC`; the Console update from a
  bootstrapped 0.2.0 (if 0.2.0's own bootstrap has not been run, run it first: it is the same
  host-authorised step with the `v0.2.0` tag) to 0.2.1, including the supervisor's
  self-replacement; and the post-success **Roll back** to 0.2.0 with the pass condition in the
  release page's Rollback section. M5 also covers every row the browser receipts deferred
  (REL-D27): the Release update area, the updater fault injection, the bootstrap and
  self-replacement rehearsals, and the Web image's nginx proxy.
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
  console grammar by construction. The copy guard's file list
  (`webui/src/soc/__tests__/uix-files.ts:65`) covers `soc/whats-new/notes.ts`, not the generated
  JSON, so REL extends the existing guard, `webui/src/soc/__tests__/copy-spelling.guard.test.ts`,
  to read every string value of the generated `webui/src/soc/whats-new/release-notes.gen.json`
  against its one British spelling list. No second list is written in Python.
- **Both themes and axe.** Part 2a's browser check opens the welcome (an account whose marker is
  `0.2.0.2026-12`) and the What's new page in light and dark at 1440 by 900 and 390 by 844, and
  runs axe: 0 serious or critical. Featured images load in the current theme (light and dark
  files) and every figure has its alt text.
- **Entry chunk.** Unchanged by REL: the notes are imported lazily (`build_release_notes.py:9-12`);
  the build-time constant `__AGENTIC_SOC_WHATS_NEW_LATEST__` changes its value only.
- **Screenshots.** The conventions in REL-D6 (sizes, themes, locale, zone), the taller heights
  and fit rule of REL-D31, the focused crops of featured notes figures (REL-D32), the two-tone
  numbered callouts of section 5.1, and the privacy rule REL-D29. Phone captures (390 by 844)
  ship only where a package's page references one (REL-D19); the others stay research only.

---

## 7. File ownership

### 7.1 Files REL creates

- `scripts/screenshots/take.py`, `capture.mjs`, `manifest.json`, `steps.json`, `es_stub.py`,
  `totp.py`, `hosts_shim/sitecustomize.py`.
- `docs/development/screenshots.md` (REL-D21).
- `backend/tests/test_round20_rel_screenshots.py`, `backend/tests/test_round20_rel_records.py`.
- `docs/assets/screenshots/install-04b-connect.webp`, `install-04c-test.webp`,
  `install-04d-choose-data.webp`, `install-04e-review.webp`, `install-04f-source-saved.webp`.
- `docs/assets/releases/0.2.1/` Round 20 images (section 10.3).
- `docs/research/2026-12-round20/rel/acceptance/` (the browser receipts, their harness
  `release-walk.mjs`, the screenshot run report after the privacy scan),
  `docs/research/2026-12-round20/rel/AS-BUILT.md`.

### 7.2 Files REL edits

| Part | Files |
|---|---|
| 1 | First commit: `scripts/rollback_previous_release.json` (the `v0.2.0` pin, `forward_contract: true`) and `scripts/rollback_lane.py` (the Round 19 plants and its docstring). Then: `INSTALL.md`, `README.md` (D12 to D14), `docs/getting-started/first-run.md`, `docs/getting-started/install.md` (D15), `docs/reference/compatibility.md:19`, `docs/releases/0.2.md:12-14`, `docs/releases/known-limitations.md` (SSO entry), `docs/releases/notes/0.2.1.json` (three dates), the three generated notes outputs, `mkdocs.yml` (`exclude_docs` and one nav line), `docs/development/testing.md` (a link to the screenshots page), `webui/src/soc/__tests__/copy-spelling.guard.test.ts` (reads the generated notes JSON), every image in section 3.3 whose part is 1; deletes the four retired images |
| 2a | `CHANGELOG.md`, `docs/releases/0.2.1.md`, `docs/releases/0.2.md`, `docs/releases/known-limitations.md`, `docs/releases/notes/0.2.1.json`, generated notes outputs, `docs/operations/upgrades.md` (Changes made for 0.2.1 and the config mapping, D22, D31), `README.md` (capabilities, D13), `DEPLOY.md` (the rollback line, D32) and `COMPATIBILITY.md` (Round 20 lines the packages hand over, the bootstrap exception, D31), `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `webui/src/soc/whats-new/__tests__/decide.test.ts`, `scripts/rollback_lane.py` (plants for Round 20 data no package planted, REL-D16), `scripts/screenshots/manifest.json`, `steps.json` and `capture.mjs` (Round 20 targets), every image, the generated files of REL-D28 |
| 2b | Section 5.4's files (among them `docs/operations/deployment.md`, `docs/ENVIRONMENT.md` and `webui/README.md`), `CHANGELOG.md`, the notes and their outputs, `docs/releases/0.2.1.md`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, the knowledge corpus |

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
- Any product code: `backend/app/**`, `webui/src/**` except the two test files named above
  (`decide.test.ts` and `copy-spelling.guard.test.ts`).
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
| `webui/src/soc/whats-new/__tests__/decide.test.ts`, `webui/src/soc/__tests__/copy-spelling.guard.test.ts` | REL only (the guard: only its notes-reading part; a package adding a file to the guard's list edits `uix-files.ts`) | part 1 (guard), part 2a (decide) |
| `scripts/rollback_lane.py`, `scripts/rollback_previous_release.json` | REL: the pin, the Round 19 plants, and plants for Round 20 data no package planted; LOGS: an `investigator_logs` plant; HUNT: the `hunting` block, `hunt_run` job row and `hunts` documents (HUNT SPEC 9.1 item 64) | REL part 1 first (pin and Round 19 plants), then LOGS, then HUNT, each against the `v0.2.0` pin; REL part 2a last |
| Generated files (any of the row above's and the knowledge corpus) | anyone may regenerate on a branch | a conflict is resolved by taking either side and regenerating on the merged tree; every `--check` gate runs again after every merge (REL-D28) |
| `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md` | REL only (packages hand lines, for example HUNT SPEC 10.7) | part 2a, 2b |

---

## 8. Build split

### Part 1: the rollback lane, the pipeline and the stale fixes (about 4 person-days; three commits: the lane, the pipeline, then docs and images)

0. **The rollback lane, its own commit, first** (REL-D16): the `v0.2.0` pin with
   `"forward_contract": true`, the Round 19 plants and their readings in the docstring. Run the
   lane locally on the sandbox's PostgreSQL 16 server binary, and push so the Round 20 pull
   request's CI runs it (open the pull request as a draft if none is open). A failure goes to its
   owner (REL for the plants, the Round 19 area's code otherwise) before the packages write their
   own plants. About 200 lines.
1. `scripts/screenshots/` from the revised prototype: the stand-in with TLS, the pause control,
   the `all-logs-` prefix and the documented privileges; the shim with `install()` and
   `uninstall()`; `totp.py`; `take.py`; `steps.json`; `capture.mjs` with the fresh and Demo steps
   of sections 5.2 and 5.3; `manifest.json` with 43 targets: the 26 images in
   `docs/assets/screenshots/` minus the four retired ones plus the five new install figures (27),
   and the 16 images in `docs/assets/releases/0.2.1/`. About 1,400 lines.
2. **Prove the TLS path** (section 5.2, step 0) before any other capture work; record C1 and C2
   in the run report.
3. Report the wizard's two primary actions to the orchestrator for the Sources owner (REL-D35).
4. `backend/tests/test_round20_rel_screenshots.py` (section 9) and the copy guard's notes reading.
   About 300 lines.
5. Run the whole pipeline. Commit the fresh-scene images and `help-center`; delete the four retired
   images; keep the Demo retakes in the scratchpad to share (REL-D33).
6. Docs: D1 to D18 (part 1 rows), the SSO known limitation, `docs/development/screenshots.md`,
   the nav line, `exclude_docs`, the three update dates and the regenerated notes outputs, and the
   alt texts of every committed image. About 600 changed lines.
7. Gates: `check_docs.py`, `build_release_notes.py --check`, `build_app_knowledge.py --check`
   (regenerate if the docs changed the corpus), `mkdocs build --strict` (`npm run docs:check` after
   `npm run docs:bundle`), the backend records tests and the new test, the copy guard
   (`npx vitest run src/soc/__tests__/copy-spelling.guard.test.ts`), `check_version.py` on the
   branch. Share the fresh-install figures and the scratch retakes of the Round 17 and 18 images
   with the operator.

Size: about 1,900 lines of code and tests, 600 lines of docs, 18 committed images (15 install
figures, the `sign-in-code` pair and `help-center`; about 2.5 MB) and about 25 shared from the
scratchpad.

### Part 2a: records and images after the four packages merge (about 3 person-days; one commit in the Round 20 pull request)

1. Regenerate the generated files (REL-D28).
2. Rebuild section 10.1 from each package's final `HANDOFF-REL.md` and decide every image's home
   (REL-D19); add the Round 20 targets to the manifest, `steps.json` and `capture.mjs`, the
   featured notes figures as focused crops (REL-D32); run the whole pipeline; commit every image.
3. Notes: the Round 20 update (section 10.3), each highlight rechecked against the merged
   behaviour, the Round 19 order, the release title and summary; `decide.test.ts`; regenerate the
   notes outputs.
4. `CHANGELOG.md` `[Unreleased]` Round 20 entries; the Version 0.2.1 bullet (D19).
5. `docs/releases/0.2.1.md` draft in the final structure; `known-limitations.md` Round 20 entries
   and "Rolling back to 0.2.0", written from what the lane proves; `upgrades.md` with the config
   mapping change; README capabilities and the README version note (D13); DEPLOY (the rollback
   line) and COMPATIBILITY lines; `0.2.md`.
6. `AGENTS.md` (Round 20 bullet, section 4 modules, section 5 #10 sentence, the bootstrap-exception
   sentences, the baseline), `docs/HANDOFF.md`, `ROADMAP.md` (section L ticks).
7. Plants for any Round 20 data no package planted; the lane green on the merged tree (REL-D16).
8. Full gates (section 9.3); the What's new browser check of section 6; the knowledge corpus.

Size: about 1,200 lines of records, 40 lines of test changes, about 20 new and 50 retaken images.

### Part 2b: the frozen release preparation and the promotion (about 3 person-days plus CI and the maintainer's steps)

Sections 5.5 to 5.7. Two pull requests (`claude/release-0.2.1-prep` into `Testing`,
`claude/promote-0.2.1-<date>` into `main`), the hand-off of the tag commands, and two browser
receipts, each about a day with its fixes: the harness run in three themes and two widths, the
keyboard and focus paths by hand, and the disposition table (REL-D27). A fix found by a receipt
goes through `Testing` and a fresh promotion (REL-D13). About 500 changed lines.

---

## 9. Tests

### 9.1 Acceptance (each offline unless marked)

Pipeline and images:

1. `take.py --check-only` passes: the manifest is schema 1, ids and outputs are unique, every
   `step` is named in `steps.json` (read as JSON, no Node), every predecessor in `steps.json`
   exists and belongs to the same scene, every annotation and `scroll` key is declared, every `out`
   exists on disk.
2. Scoped to images under `docs/assets/screenshots/**` and `docs/assets/releases/0.2.1/**`: every
   such image referenced by `README.md`, `INSTALL.md`, a Help Center page, a notes file or a
   generated notes output (`docs/releases/whats-new.md`), through Markdown or an HTML `img`, is a
   manifest target; every manifest target is referenced by every file in its `used_by` and by no
   file outside it; and no file under those two folders is unreferenced. The 0.2.0 assets
   (`docs/assets/releases/0.2.0/**`, frozen by REL-D8) and the architecture drawings
   (`docs/assets/architecture/*.svg`, not screenshots) are out of scope.
3. Every image is WebP (RIFF and WEBP magic), at most 250,000 bytes and 2,880 pixels wide; desktop
   targets without a crop are 2880 by twice their declared height (1800 by default), phone
   targets 780 by 1688, featured crops 16:10 and at most 1504 by 940; pairs have equal sizes
   (header read as `build_release_notes.py:310-334` does, no decoding).
4. Every image used only by `README.md` or `INSTALL.md` is in `mkdocs.yml` `exclude_docs`; no
   image a Help Center page uses is excluded.
5. Scoped to manifest images, wherever their alt text is written (Markdown alt, an HTML `img`
   `alt`, a notes `screenshot.alt`): at least 40 characters, not starting with "image of",
   "picture of", "photo of" or "screenshot of" (the notes rule, `build_release_notes.py:513-518`),
   and no alt text or caption contains a version other than the current one when it describes the
   running Console (pattern: `v?0\.\d+\.\d+` beside "badge", "header" or "describes"). Badges
   and other images outside the manifest are not checked.
6. The four retired images do not exist and nothing references them.
7. The stand-in: started in-process on an ephemeral loopback port with a throwaway CA, the real
   `AsyncElasticsearch` client, verifying that CA, reads `info`, `security.authenticate`
   (identity `agentic-soc-read`), `security.has_privileges` (read granted; write and `monitor`
   not), `indices.resolve_index` (`all-logs-*`), `field_caps`, a search with a terms aggregation
   on `event.kind` (alerts and events both present), a PIT open, search and close; every response
   carries `X-Elastic-Product: Elasticsearch`. Pause makes a search wait; resume releases it, and
   a paused search does not block a request to `/`.
8. The shim: `install()` maps only the configured name and port to the shown address, and only a
   connect to that address and port goes to the stand-in; every other lookup and connect is
   unchanged; `uninstall()` in the test's teardown restores `socket.getaddrinfo`,
   `socket.socket.connect` and `connect_ex` and the test asserts they are the originals; importing
   the module under any name other than `sitecustomize` patches nothing.
9. `take.py`'s pure helpers: the environment allowlist drops `AWS_*`, `*_PROXY`, `OPENAI_API_KEY`
   and `ANTHROPIC_API_KEY` and passes `PLAYWRIGHT_BROWSERS_PATH` through when set; the preflight
   refuses a planted `backend/.env`; the quality ladder stops at the first fit; the luminance
   parser; the privacy scan flags loopback addresses, a chosen port, a planted password, the
   repository path, `HOME`, the host name and the user name in text, in an input's value, in a
   `placeholder`, `title`, `aria-label` or `alt`, and in SVG text, skips a masked password
   input's value, and accepts a string only through the target's `allow` entry; the fit check
   fails a box outside the frame and a box covered by another element; the crop check fails a box
   whose 14 pixel text would render below 11 pixels at 592.
10. (Not offline; part 1 run) The whole pipeline completes with exit 0 in the sandbox; the fresh
   scene's Test step reads all 21 checks with no failure; the run report, after the privacy scan,
   is committed under `docs/research/2026-12-round20/rel/acceptance/` and the part 1 Journal entry
   links it.

Release records:

11. On `Testing`. Part 1: `check_version.py` passes as the branch; the notes have status
   `testing` and three updates, dated 2026-12-14, 2026-12-09 and 2026-12-03, ids unchanged. Part
   2a: four updates newest first, the Round 20 update `0.2.1.2026-12-r20` first and undated, the
   other three as in part 1.
12. The Round 20 update has the seven highlights of section 4.10, four featured, each featured
   with a light and a dark image; every `open` is an object with a `page` key or absent;
   `build_release_notes.py --check` passes.
13. `decide.test.ts`: the newest id is `0.2.1.2026-12-r20`; an account that saw `0.2.0.2026-12`
   gets four updates and the highlights `chat-page`, `investigator-reads`, `daily-event-review`,
   `health-page`, `event-activity`; an account that saw `-r19` gets only Round 20's featured four;
   a viewer without `hunts:read` gets `chat-page`, `investigator-reads`, `health-page`,
   `event-activity`, `logs-explorer`; for a viewer without `sources:read`, `hunting-in-chat` is
   not usable (`highlightUsable` is false) and the welcome is `chat-page`, `investigator-reads`,
   `daily-event-review`, `health-page`, `event-activity`.
14. On the frozen tree (2b), `check_version.py` passes in four contexts (section 5.5 step 8) and
   fails on the pre-freeze tree in the release contexts (a regression check run in a temporary
   copy, as `test_release_version_guards.py` does).
15. On the frozen tree: the repository-wide scan of section 5.4 finds none of its four patterns
   outside the reviewed allowlist; `[Unreleased]` reads `No changes yet.`; the `[0.2.1]` heading,
   the notes date and the Round 20 update date are equal; the release page is at most 60,000
   characters and carries the seven markers and the maintainer actions M1 to M7, M2 included, in
   the order of section 5.7. Before the freeze, every allowlisted sentence still exists.
16. The 0.2.0 notes and images are byte-identical to `v0.2.0` (`git diff --quiet v0.2.0 --
   docs/releases/notes/0.2.0.json docs/assets/releases/0.2.0`).
17. From part 1: `scripts/rollback_previous_release.json` names
   `57eab67601ea04d8fe21932cca55c2799530f169` with `"forward_contract": true`, and
   `scripts/rollback_lane.py` plants the Round 19 case fields, `events_routing` block and
   `source_tests` document of REL-D16 (a static check of the lane's plant list; the lane itself
   runs in its CI lane).
18. The CHANGELOG `[0.2.1]` section (2b) contains every Round 17 to 20 heading word that
   `[Unreleased]` held before the freeze (no entry lost in the move).
19. The Console copy guard (`webui/src/soc/__tests__/copy-spelling.guard.test.ts`) reads every
   string of the generated `release-notes.gen.json` against its British spelling list, and a
   planted American spelling in a test copy of it fails.
20. The prepared head's receipt exists under `docs/research/2026-12-round20/rel/acceptance/` and
   names the head's SHA, the Stable stamp on both the Console and the backend, the badge reading
   `v0.2.1 · Stable`, both widths, the three themes, the disposition of every matrix row (run,
   deferred to M5, not applicable) and 0 unexplained errors; it does not say "complete" unless
   every row ran (2b).

Added after the critique:

21. (Not offline; part 1 run) The fresh scene's Test step: its visible text, as REL-D29 scans it,
   holds no loopback address and no "expires in"; C1 reads the shown address `172.18.0.4` and C2
   passes with the documentation CA's name; the run report lists every check's id, status and
   summary.
22. INSTALL's figure numbers: the captions are consecutive from 1; every "Figure N" and "figures N
   to M" in `INSTALL.md` resolves to a caption; the same for any page that numbers its figures.
23. Every manifest target with annotations: each annotation key resolves in its step, and the
   target's declared height is one the fit check accepted in the committed run report.
24. (Not offline) Before `install-05` in the fresh scene, `GET /api/setup/status` reads every
   provider key not set and `ai_runtime_ready` false; the run report records it.
25. `mkdocs.yml` and the Help Center bundle contain no image under the two scoped folders that
   acceptance 2 found unreferenced; a requested image with the research-only home (REL-D19) is
   not under `docs/assets/`.

### 9.2 Test files

- `backend/tests/test_round20_rel_screenshots.py`: acceptance 1 to 9, 22, 23 and 25 (imports
  `take.py` helpers and `es_stub.py` from `scripts/screenshots/` by path, as
  `test_release_version_guards.py` imports `scripts/check_version.py`; the shim through its
  `install()` and `uninstall()`; never Node).
- `backend/tests/test_round20_rel_records.py`: acceptance 11, 12, 14 to 18 and 20 (the frozen-tree
  tests skip unless the notes read `released`, so they guard 2b without failing part 1; the
  allowlist existence check runs always).
- `webui/src/soc/whats-new/__tests__/decide.test.ts`: acceptance 13.
- `webui/src/soc/__tests__/copy-spelling.guard.test.ts`: acceptance 19.
- Acceptance 10, 21 and 24 are recorded in the committed run report.
- Existing records tests stay green; where one pins a sentence REL must change (for example a
  0.2.1-candidate sentence), the change and its reason go in the same commit.

### 9.3 Gates and budgets

- Part 1: the backend records tests (`pytest backend/tests -k "records or release or whats_new
  or docs or round20_rel"`), `check_docs.py`, the notes and knowledge checks, `mkdocs build
  --strict`, `check_version.py`, and the Console copy guard with `npm run test:strict` (part 1
  changes one Console test file and no Console source); the rollback lane on the draft pull
  request's CI.
- Part 2a and 2b: the complete gate of `AGENTS.md` section 7: full backend suite (proxy and AWS
  variables unset), `npm run test:strict`, `lint`, `gates`, `check:types`, `npm run build`
  (entry chunk at most 318,986 B), `docs:check`, `check_docs`, the knowledge corpus,
  `check_version`, the notes, `check_ci_contract`, and the rollback lane.
- Image budget: each image at most 250,000 bytes; the Help Center bundle grows by no more than
  the new images it serves (the five install figures, the Help Center figures the packages'
  pages reference and the Round 20 notes images, about 4 MB).
- Pipeline budget: a full run under 20 minutes in the sandbox.

---

## 10. Docs

### 10.1 What each Round 20 package must update (task part b)

This is the floor, checked against each package's SPEC as revised after its critique; a package's
own SPEC section 10 may add to it. Each package writes its Help Center pages in its part 2 and
hands REL the shared lines (CHANGELOG, known limitations, What's new text, screenshots, records,
rollback plants) in a `HANDOFF-REL.md` in its research folder. **In part 2a REL rebuilds this
section from each package's final `HANDOFF-REL.md`, not from this list**, and decides every
requested image's home (REL-D19); a package that ships later than part 2a is left out of the notes,
never described in advance (risk 5).

**LOGS** (LOGS SPEC section 10):

- Pages: `docs/analyst/investigation.md` "What the investigator reads"; `docs/analyst/chat.md`
  "Alerts, event logs and undeclared records"; `docs/analyst/logs-search.md` (the Kind column, the
  event sheet's kind line, and `@role:events` matching undeclared records);
  `docs/reference/configuration.md` (`investigator_logs.*` and the two `caps` rows);
  `docs/reference/api.md` (the four routes, the new evidence, log-row and health-row fields, the
  pre-send `ES_QUERY` rows); `docs/reference/permissions.md`; `docs/concepts/state-audit-cost.md`
  (audit before send for every agent read, the limiter); `docs/sources/feeds-mapping.md` (why a
  feed's declared role matters; data streams matched by stream name).
- Hands REL: seven CHANGELOG lines (investigator log access off by default among them), nine
  known limitations, the `investigator-reads` highlight and the `investigator-log-access` facts,
  four screenshot requests, the upgrade note for the cases mapping extension (`evidence.queries`)
  if it ships, `AGENTS.md` section 4 lines for `engine/record_kind.py`,
  `engine/source_read_limiter.py`, `agents/investigator_logs.py`,
  `api/routes_investigator_logs.py`, `engine/investigator_eval*.py`, and an `investigator_logs`
  rollback plant (REL-D16).

**HUNT** (HUNT SPEC sections 10.1 to 10.8):

- Pages (new, nav lines in `mkdocs.yml`): `docs/analyst/threat-hunting.md`,
  `docs/analyst/daily-event-review.md`, `docs/analyst/hunt-use-cases.md` (generated),
  `docs/intelligence/hunt-library.md`, `docs/development/hunt-evaluation.md`,
  `docs/sources/event-logs-by-push.md`. Updated: `docs/reference/permissions.md`,
  `docs/reference/api.md` (21 routes), `docs/reference/configuration.md`, `docs/analyst/chat.md`,
  `docs/operations/background-jobs.md`, `docs/automation/index.md` (the one default that stays
  off).
- Hands REL: five CHANGELOG lines, twelve known limitations, the highlight text (REL splits it,
  REL-D20), 15 screenshot requests (homes below), `AGENTS.md` section 5 #10 sentence and section 4
  lines, the config mapping change (eight opaque fields; REL writes it into `upgrades.md`,
  `COMPATIBILITY.md` and the `AGENTS.md` bootstrap-exception sentences, D31), ROADMAP section L
  ticks, the `hunts` namespace for the upgrade notes and the reset tables, the `DEPLOY.md`
  rollback line (HUNT SPEC 10.8, written in once the lane proves it, D32), and its rollback plants
  (HUNT SPEC 9.1 item 64).
- Must also: regenerate `docs/analyst/hunt-use-cases.md` with its script before REL's knowledge
  regeneration.

**CHATUI** (CHATUI SPEC sections 10.1 to 10.7):

- Pages: `docs/analyst/chat.md`, every section that describes the page (CHATUI SPEC 10.1, widened
  by its critique to "Suggested questions", "Catching up in an open conversation", "Live steps",
  "Leave and come back", "When nothing matched", "Sources, citations, and console links", "Tokens
  and cost", "Add to a report", "The report panel" and "Conversation history");
  `docs/development/ui-standard.md` on Workspace Chat; the chat parts of
  `docs/getting-started/demo.md` and `docs/analyst/case-manager.md` that name chat controls; the
  chat-revamp SPEC and BLOCKS amendments if blocks change.
- Hands REL: four CHANGELOG lines (Changed), four known limitations, the chat highlight and its
  captures, the steps to reach each capture state for `capture.mjs` (the start screen, a settled
  answer with a chart, an entity answer with record kinds), and confirmation that the
  `investigate-logs` and `workspace-chat` questions still reach their states.
- **One chat highlight, agreed:** id `chat-page` (REL's id, which CHATUI's critique point 17 asks
  CHATUI to adopt), title "A calmer, sharper chat" (CHATUI's words), one light and dark pair of
  one scene, a settled answer with a chart, as a REL-D32 crop of the answer column. CHATUI SPEC
  10.6's "two screenshots, one in each theme" (the start screen in one theme, the answer in the
  other) cannot be expressed in the notes schema, which holds one scene per highlight in light and
  dark (`build_release_notes.py:510-532`); the start screen becomes a Help Center figure instead.

**HEALTH** (HEALTH SPEC section 10):

- Pages: `docs/operations/health-backup.md` "The Health page"; `docs/administration/settings.md`;
  `docs/administration/audit-log.md`; `docs/reference/api.md`; `docs/reference/permissions.md`;
  `docs/operations/troubleshooting.md`; the console map and knowledge corpus (`settings:health`).
- Hands REL: two CHANGELOG lines, eight known limitations, the `health-page` highlight text, five
  screenshot requests (homes below), `AGENTS.md` section 4 lines, a `docs/TROUBLESHOOTING.md` line,
  and the HUNT worker row it displays.

**Image homes (REL-D19), for every image asked for today:**

| Package | Requested | Home | File |
|---|---|---|---|
| CHATUI | a settled answer with a chart, desktop (light and dark) | notes figure of `chat-page`, a REL-D32 crop of the answer column | `docs/assets/releases/0.2.1/chat-page-{light,dark}.webp` |
| CHATUI | the start screen (hero), desktop light | Help Center figure, referenced by `docs/analyst/chat.md` "Start a chat" | `docs/assets/screenshots/chat-start.webp` |
| CHATUI, LOGS | an entity answer that counts alerts and events separately, light | notes figure of `alerts-and-events` (light only, not featured) | `docs/assets/releases/0.2.1/alerts-and-events-light.webp` |
| CHATUI | the phone start screen, light | research only, unless `docs/analyst/chat.md` references it (then Help Center `chat-start-phone.webp`) | CHATUI's `after/` folder |
| CHATUI | the existing README figure of chat | README figure, retaken after CHATUI (S8) | `docs/assets/screenshots/workspace-chat.webp` |
| LOGS | the AI investigation tab with the read list and a widened read (light and dark) | notes figure of `investigator-reads`, a REL-D32 crop of the read list | `docs/assets/releases/0.2.1/investigator-reads-{light,dark}.webp` |
| LOGS | a finding with refs on two sources and the event sheet open on an event read "Event, ECS event logs feed" | Help Center figure, referenced by `docs/analyst/investigation.md` | `docs/assets/screenshots/investigator-evidence.webp` |
| LOGS | Settings, Investigator log access with the comparison panel | research only: in the seeded Demo the panel reads "Not available in Demo Mode" (LOGS-D20, LOGS SPEC "Settings, Investigator log access, in Demo"), and the fresh scene has no investigations to compare; LOGS keeps its own capture | LOGS's research folder |
| HUNT | `hunts-reports` (light and dark) | notes figure of `daily-event-review` | `docs/assets/releases/0.2.1/daily-event-review-{light,dark}.webp` |
| HUNT | `chat-hunt` (light and dark) | notes figure of `hunting-in-chat`, light only (not featured) | `docs/assets/releases/0.2.1/hunting-in-chat-light.webp` |
| HUNT | `hunts-lead`, `hunts-leads`, `hunts-schedule`, `hunts-metrics`, `hunts-enable` (light) | Help Center figures, each shipped only if `docs/analyst/daily-event-review.md` references it | `docs/assets/screenshots/<HUNT's stem>.webp` |
| HUNT | the dark variants of those five, and `hunts-phone-light` | research only | HUNT's research folder |
| HEALTH | `health-light`, `health-dark` (the loaded page) | notes figure of `health-page`, a REL-D32 crop of the verdict band and the first groups, seeded Demo | `docs/assets/releases/0.2.1/health-page-{light,dark}.webp` |
| HEALTH | `health-degraded-dark` (Demo off, in-memory store) | Help Center figure, light (REL-D6), taken in the fresh scene after launch, where the store is in memory and Demo is off (section 5.2) | `docs/assets/screenshots/health-degraded.webp` |
| HEALTH | `health-copy-dialog-light` | Help Center figure if `docs/operations/health-backup.md` references it, else research only | `docs/assets/screenshots/health-copy-dialog.webp` |
| HEALTH | `health-phone-light` | research only | HEALTH's research folder |
| HEALTH | "live Demo for model calls" | dropped from REL's pipeline: it has no live Demo scene, and the notes figure is a crop that need not show model call counts; HEALTH may keep a live capture as research | none |

A Help Center figure is light (REL-D6); a package that wants a dark one says why in its
`HANDOFF-REL.md` and its manifest target declares `theme: dark`.

**For every package:** no em dash or en dash, British spelling, no "Round" and no "playbook" in
Console copy and notes; screenshot requests name the route and the state, not a file format;
images are requested by state, and REL names the file by its home.

### 10.2 REL's own docs

- **New page** `docs/development/screenshots.md`: what the pipeline takes, how to run it, the two
  scenes, the stand-in and the shim's address remap and why they exist (and that they are never
  shipped or used as a test oracle), the preflight (no `backend/.env`, the documentation
  toolchain, `PLAYWRIGHT_BROWSERS_PATH`), adding a target and its step in `steps.json`, the
  conventions (REL-D6, the heights and fit rule of REL-D31, the featured crops of REL-D32, the
  two-tone numbered callouts), the privacy rule and its `allow` entries, and the run report.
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
  - Changed (part 1): "The N to N-1 rollback lane boots v0.2.0, with its forward contract, on this
    release's data, Round 19's case fields, event routing settings and source test reports
    included."
- **Known limitations (REL's own):** "Single sign-on behind a TLS ingress" (REL-D18), under
  Version 0.2 constraints; "The documentation screenshots show a Testing build" under Version
  0.2.1 (REL-D5) is not needed, because the captions say so.
- **What's new:** section 10.3.
- **Screenshots to take:** section 3.3 and the Round 20 list in section 10.3.

### 10.3 The What's new plan for Round 20 (task part d)

**Release fields** (part 2a): title "A rebuilt chat page, event logs, a daily review and a Health
page"; summary "Event logs beside alerts and a Logs explorer, investigations that can read your log
sources, an opt-in daily event review, a rebuilt chat page and a Health page in Settings." (173
characters). The summary claims no default that is off: investigator log access stays off by
default (LOGS-D2), OpenSearch and Wazuh are not read (`COMPATIBILITY.md:62-69`), and the review is
off until an operator turns it on (HUNT SPEC 10.5).

**Update** `0.2.1.2026-12-r20`, title "A rebuilt chat page, the investigator's reads, a daily
review and a Health page" (79). Highlights (summaries counted against 200; details at most 280
each). In part 2a REL rechecks every title, summary and detail against the merged behaviour (a
default, a permission, a page name, a count) and rewrites any that claims more; the same holds for
the CHANGELOG lines REL writes from the packages' hand-offs (LOGS' "Investigations can read all
your log sources" becomes "Investigations can read your log sources", off by default):

1. `chat-page`, improved, chat, featured. Title "A calmer, sharper chat" (CHATUI SPEC 10.6).
   Summary "Chat has a new look: one centred column, a start screen that puts the message box
   first, answers that open with what the assistant did, and charts on the dashboards' panels."
   (173). Details: "Everything you could do before is where you expect it." and CHATUI's final
   list. Screenshot `chat-page-{light,dark}.webp`: a settled answer with a chart, a REL-D32 crop
   of the answer column showing the centred column, the opening process line and the chart on its
   panel; alt texts describe the column, the process line and the panel.
2. `investigator-reads`, new, cases, featured, requires `cases:read`. Title "See everything the
   investigator read". Summary "The AI investigation tab lists each log read the investigator
   made, with the source, the query it ran, the window and the events it returned." (141).
   Screenshot `investigator-reads-{light,dark}.webp`: the AI investigation tab with the read list
   and a widened read, a REL-D32 crop of the read list (LOGS SPEC 10).
3. `daily-event-review`, new, detection, featured, requires `hunts:read`. Title "A daily event
   review at 06:00". Summary "Every morning the review reads yesterday's event logs, not the
   alerts, and writes a report of leads found by code, each with its exact query. It is off until
   you turn it on." (173). Details: "Turn it on from the Hunts page after a passing source test.";
   "Each lead can be promoted to a case for a person, investigated, or marked benign for a set
   time."; "The report lists the reads it made and why it found no leads, which never means no
   threat." Screenshot `daily-event-review-{light,dark}.webp`: Hunts, Reports with the report for
   two days ago (HUNT SPEC 10.6 `hunts-reports`), a REL-D32 crop of the report.
4. `health-page`, new, administration, featured, requires `settings:read`, no `open` (4.10).
   Title "A Health page in Settings". Summary "Open Settings, Health to see whether this
   deployment is healthy and why: a verdict with its reasons, then the server, store, sources, AI,
   background work and audit trail." (170). Details: "Short trends for the last hour and day.";
   "**Copy diagnostics** gives support a summary with no keys, addresses or names." Screenshot
   `health-page-{light,dark}.webp`: the loaded page in the seeded Demo, a REL-D32 crop of the
   verdict band and the first groups (HEALTH SPEC 10's `health-light` and `health-dark`).
5. `alerts-and-events`, improved, chat. Title "Chat and investigations tell alerts from event
   logs". Summary "Every row and count says whether it came from an alert, an event log or a feed
   with no declared role, and chat can filter by it." (128). Screenshot
   `alerts-and-events-light.webp` (no dark needed, not featured): a chat answer that counts alerts
   and events separately on the new chat page.
6. `hunting-in-chat`, new, chat, requires `sources:read` (the grant of HUNT's chat hunt tools,
   4.10). Title "Hunt from chat". Summary "Chat can
   run code-built hunts: distinct values, sequences, first seen, rare values and samples, six
   library hunts, and the morning's review, saying whether it read alerts or events." (181).
   Screenshot `hunting-in-chat-light.webp`: a hunt answer with its outcome (HUNT SPEC 10.6
   `chat-hunt`).
7. `investigator-log-access`, new, automation, requires `settings:manage`, no `open` (4.10).
   Title "Let investigations read your log sources" (40). Summary "Off by default. Turn it on in
   Settings after comparing it with your analysts' classifications; reads share a per-source limit
   that keeps chat ahead." (148). No screenshot.

**Images retaken under existing ids** (REL-D9): `runbook-trials`, `sign-in-code` (Round 17
update); `investigate-logs`, `visual-summary` (Round 18); `logs-explorer`, `event-activity`,
`source-test`, `runbook-trial-telemetry` (Round 19). Their alt texts describe the new captures.

**Dated release entry rules:**

- On `Testing`: release `status: testing`, `date: null`; the Round 20 update undated; the three
  earlier updates dated 2026-12-03, 2026-12-09 and 2026-12-14, the UTC days of their merges into
  `Testing` (REL-D10). Undated updates first.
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
2. **The TLS path or the shim's address remap breaks** (a later `aiohttp`, `elastic_transport` or
   Python change that connects without `socket.socket.connect`, or a C1 or C2 sentence that
   changes). Mitigation: the remap was proven end to end in the revised spec phase (section 3.5);
   part 1 proves it again before any other capture (5.2 step 0) and acceptance 21 checks every
   run; the http fallback of section 5.2, proven in the first spec-phase run, is chosen and
   recorded in the run report only if the remap cannot be repaired. The page's DOM is never
   edited.
3. **Time-relative Demo data changes counts between runs**, making alt texts wrong. Mitigation: the
   run report's `facts`; REL rewrites alt texts from the final run only.
4. **The rollback lane fails against v0.2.0** (REL-D16). Mitigation: it runs in part 1, before the
   packages write their plants, so a failure reaches its owner while there is time to fix it; it
   is a true finding, fixed or recorded; the lane cannot be softened (no old pin, no
   `forward_contract: false`).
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
   `webui/src` code except two tests; the build gate measures the merged tree.
10. **The pipeline reads a maintainer's real configuration** (a `backend/.env`, provider keys in
   the shell). Mitigation: REL-D30's allowlist, the backend's empty working directory, the
   preflight's refusal of `backend/.env`, and the provider-key assertion before `install-05`.
11. **A capture leaks a local value through a field the scan cannot read** (a `canvas`, an image).
   Mitigation: REL-D29 requires a manifest reason for every captured `canvas`; images inside the
   Console are its own assets.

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
| Q8 | Repin the rollback lane with `forward_contract: true`? | Yes, from the start, in part 1's first commit (REL-D16): `v0.2.0` carries the forward contract (its own lane ran the self-forward scenario), and `true` tests Round 20's new job kind and preference blocks in front of 0.2.0. |
| Q9 | Point the README badge at `main`? | Yes, in 2b (REL-D23). |
| Q10 | Is a dress rehearsal (M7) needed? | No, unless Round 20 changes a release workflow, the bootstrap or the updater code (section 5.7). |

---

## 12. Critique resolution

Every point of `CRITIQUE.md` was checked against the code at `92ace0fe`, the other Round 20 specs
as they stand now and, for the blocker and points 2 to 4, a second spec-phase run before acting.
All 23 points are resolved; none is declined.

### Blocker

| Point | Verdict | How |
|---|---|---|
| 1. The TLS stand-in fails the privacy scan and shows a false expiry warning | Resolved | Confirmed: over `https`, C1 prints the resolved address (`source_test.py:727-732`), and a one-day certificate trips C2's 30-day warning (`:889-892`) and prints the issuer (`:894-897`). REL-D4 now uses a 400-day CA named "Example internal CA (documentation)" and a 400-day server certificate, and the shim answers `elasticsearch:9200` with the Compose-like `172.18.0.4` and remaps connects to that address to the stand-in. This refines the critique's preferred loopback alias (which needs root or `CAP_NET_ADMIN`, and `sudo` on a maintainer's laptop) without reversing its goal: no privilege, no host change, the same C1 reading. Proven end to end in the revised spec phase (3.5): C1 `'elasticsearch' resolves to 172.18.0.4; port 9200.`, C2 pass with the documentation CA, 14 passed, 3 warnings, 1 not permitted, 3 info, no failure, and no loopback address or "expires in" on the page. Part 1 proves it again first (5.2 step 0); acceptance 21 checks every run; the `http` fallback is kept only for a library change that breaks the remap; the DOM is never edited. |

### Majors

| Point | Verdict | How |
|---|---|---|
| 2. Connect and Test cannot show their annotated targets in one 1440 by 900 frame | Resolved | Confirmed by measurement (3.5): at 900 **Test connection** ends at 931; the Test step's rows and **Continue with warnings** run to about 2,130. REL-D31: a declared desktop height (900 to 1,600) with the size checks following it; `install-04b-connect` at 1440 by 1040 with all five targets inside; `install-04c-test` at 1440 by 900 annotating only the summary, C1 and C2, with **Continue with warnings** named in text; a pane scroll anchor per target; the pipeline fails a box outside the frame or covered (centre and inset corners hit-tested), and the tables name only what each figure shows (D2, D16, manifest fields in 4.2, acceptance 3, 9, 23). |
| 3. The fresh scene is not isolated; the allowlist breaks the sandbox run | Resolved | Confirmed: `.env` is read from the working directory (`config.py:93-95`); without `PLAYWRIGHT_BROWSERS_PATH` `chromium.launch()` failed in the sandbox; `predev` bootstraps `.docs-venv` from the package index (`package.json:9`, `:13`; `run_docs_bundle.py:21-70`) and writes `webui/public/docs`. REL-D30: the backend runs from the run's temporary folder with `--app-dir` (proven), the preflight refuses `backend/.env` for both scenes (`run-demo.sh:182-183` starts from `backend/`), `PLAYWRIGHT_BROWSERS_PATH` is passed through, the provider keys are asserted not set before `install-05` (proven: all false); 4.1 preflights the documentation toolchain and bootstraps it once outside the allowlist; 4.5 names the ignored outputs (`.gitignore:19-20`, `:32`). |
| 4. The privacy scan misses what a screenshot shows; the run report can leak | Resolved | Confirmed (`innerText` excludes input values and attributes; `Models.tsx:593` holds `localhost`). REL-D29 scans text, input, textarea and select values (masked password inputs skipped unless revealed), `placeholder`, `title`, `aria-label`, `alt` and SVG text; adds the repository path, `HOME`, the host name and its addresses and the user name; allows a documented string only by a per-target `allow` entry with a reason; requires a reason for a captured `canvas`; scans the run report before it is written in the repository; the Journal links it, never pastes it (acceptance 9, 10). The extended scan found nothing on the Connect and Test steps in the revised run. |
| 5. The flip list misses files that send readers to 0.2.0 | Resolved | Confirmed: `docs/operations/deployment.md:42`, `:65-66`, `:84`, and also `:250-256`, `:279-283` (the bootstrap from `v0.2.0`), `docs/ENVIRONMENT.md:10-11`, `webui/README.md:146`, `:152`. Rows added to 5.4 and D33; the list is now built from a stated repository search; the records test scans every tracked Markdown file outside history for four patterns with a reviewed allowlist that is itself checked before the freeze (acceptance 15). REL-D12 and 7.2 add the files. |
| 6. The rollback lane is repinned too late, with the wrong setting and without Round 19 and 20 data | Resolved | Confirmed: `v0.2.0` ran the self-forward scenario (`git show v0.2.0:scripts/rollback_lane.py`, lines 43-59); the lane plants Rounds 14 to 17 only. REL-D16: part 1's first commit repins to `57eab67601ea04d8fe21932cca55c2799530f169` with `forward_contract: true` and adds Round 19 plants (a case with `member_count`, `routing`, `origin_role`; an `events_routing` block; a `source_tests` document) with the readings N must see after 0.2.0 rewrites them (`member_count` held up by `models.py:2309-2314`); the lane runs locally and on the draft pull request's CI before the packages plant; `scripts/rollback_lane.py` joins 7.4 (REL, then LOGS, then HUNT); the known limitation and the `DEPLOY.md` line are written from what the lane proves (D32); Q8 answered; acceptance 17 from part 1. |
| 7. The hand-off lists predate the package specs, and the pipeline cannot take what they ask | Resolved | Confirmed against LOGS 10, HUNT 10.1 to 10.8, CHATUI 10.4 to 10.7 and HEALTH 10. Section 10.1 rewritten from them, with the rule that part 2a rebuilds it from each final `HANDOFF-REL.md`; REL-D19 gives every image one home (notes figure named by highlight id, Help Center figure with the package's stem, or research only) and 10.1's table places every image the four packages request today; one chat highlight agreed (`chat-page`, "A calmer, sharper chat", one light and dark pair of a settled answer; the start screen a Help Center figure); the Degraded Health figure taken in the fresh scene after launch; the live Demo captures dropped; the LOGS comparison panel research only (it reads "Not available in Demo Mode"); HUNT's config mapping change goes into `upgrades.md`, `COMPATIBILITY.md` and the `AGENTS.md` bootstrap-exception sentences (D22, D31); Q11 deleted. |
| 8. The consistency tests would fail in CI or miss their regressions | Resolved | Confirmed (the backend lane is Python only, `ci.yml:40-61`; README badges and its HTML gallery; the architecture drawings and 0.2.0 images referenced but not targets). Step names are static in `steps.json` (REL-D22, REL-D34); acceptance 2 is scoped to the two screenshot folders and counts `whats-new.md` and HTML `img` references, with the 0.2.0 assets and architecture drawings out of scope; acceptance 5 is scoped to manifest images across Markdown, HTML and notes alt texts; acceptance 22 checks INSTALL's figure numbering; acceptance 11 is split by part. |
| 9. The release browser acceptance cannot run as specified, and its badge would not read Stable | Resolved | Confirmed (`testing.md:129-246` includes the Release update area and fault injection on a reference Compose host; the badge reconciles both stamps). REL-D27: both the Console and the backend stamped alike and the badge asserted `v0.2.1 · Stable` first; a disposition table per matrix row (run, deferred to M5, not applicable) and never "complete" for a partial run; the harness `release-walk.mjs` specified (route walk per theme and width, axe 0 serious or critical, console and failed-request capture, the focused What's new check); M5 lists the deferred rows; part 2b budgeted at about a day per receipt plus fixes (section 8). |
| 10. The release summary promises two defaults that are off | Resolved | Confirmed (LOGS off by default, OpenSearch and Wazuh not read, the review off by default). The summary now reads "Event logs beside alerts and a Logs explorer, investigations that can read your log sources, an opt-in daily event review, a rebuilt chat page and a Health page in Settings." (173); highlight 7 is "Let investigations read your log sources"; the update title no longer says investigations read your logs; part 2a rechecks every highlight and the CHANGELOG lines REL writes ("all your log sources" becomes "your log sources") against the merged behaviour (10.3). |

### Minors

| Point | Verdict | How |
|---|---|---|
| 11. The Round 18 date is a day late in UTC | Resolved | Confirmed (`b35d7587` is 2026-12-09 21:01Z). REL-D10 states the rule (the UTC day of the merge into `Testing`) and records the three SHAs; Round 18 is 2026-12-09 everywhere (5.5, 10.3, acceptance 11). |
| 12. `open` is an object, and the Health highlight lands on General | Resolved | Confirmed (`build_release_notes.py:500-505`, `:165-170`; `Settings.tsx:344`). 4.10 writes `{"page": ...}`; `health-page` and `investigator-log-access` drop `open` and keep `help`, because `settings:health` is a section target and not a page; REL adds an `open` only if a page target for the Health section appears. |
| 13. `hunting-in-chat` requires the wrong grant | Resolved | Confirmed: HUNT's tool table gives `hunt_analyze`, `run_hunt` and `hunt_library` `sources:read`. `requires` is `sources:read` (4.10, 10.3), and acceptance 13 adds a viewer without it. |
| 14. M2 is missing but acceptance 15 requires M1 to M7 | Resolved | M2 listed in 5.7 as "Not required for 0.2.1: the GHCR packages are Public since 0.2.0"; acceptance 15 tests the list as written. |
| 15. The amber annotations are below 3:1 on light | Resolved | Confirmed (2.27:1 against white). Section 5.1: a two-tone callout, a 3 px amber ring with a 1 px ink line inside (16.96:1 on the light page; the amber 8.43:1 on the dark page), the number 7.8:1 on its disc; alt texts say "numbered callouts". |
| 16. What's new figures too small to read | Resolved | Confirmed (the dialog's hero is 592 CSS pixels wide, `WhatsNewDialog.tsx:93`, `:115`). REL-D32: featured notes figures are 16:10 selector crops of at most 752 by 470 CSS pixels, the same box in both themes, recorded in the manifest, rejected when 14 pixel text would render below 11 pixels; full pages stay for Help Center walkthroughs; examples per highlight in 10.3. |
| 17. The wizard shows two primary actions | Resolved | Confirmed again in the revised run (the setup footer's **Skip for now** beside **Test connection** or **Continue with warnings**). REL-D35: REL reports it to the orchestrator for the Sources owner before the part 1 captures and documents what ships; REL changes no product code. |
| 18. Part 1 retakes Demo images that part 2a retakes again | Resolved | REL-D33: part 1 commits the fresh-scene figures and `help-center` only; its Demo retakes go to the scratchpad to share; part 2a commits them once (S8, S9, S11, S12, S14, S16 rows; D13 split between parts). |
| 19. No rule for conflicts in generated files | Resolved | REL-D28 and 7.4: take either side and regenerate on the merged tree, never merge by hand; every `--check` gate runs again after every merge. |
| 20. Importing the shim patches name resolution for the whole test run | Resolved | The revised prototype shim has `install()` and `uninstall()` and patches at import only when loaded as `sitecustomize` (`prototype/hosts_shim/sitecustomize.py`); acceptance 8 restores and asserts the originals in teardown. |
| 21. The British spelling list would be copied into Python | Resolved | Section 6 and acceptance 19: the existing guard, `copy-spelling.guard.test.ts`, reads the generated `release-notes.gen.json`; 7.3 widens REL's exception to that test file; no second list. |
| 22. The fresh scene's step dependencies are not recorded | Resolved | REL-D34: `steps.json` declares each step's predecessor; `--only` replays predecessors without capturing; dependants of a failed step are reported skipped (4.8, 4.9). |
| 23. "Real output" transcripts and text written before the final run | Resolved | D10, D14, D15: the transcripts are introduced as the pipeline backend's output shown with the documented address, with a sentence that `commit_sha` and `build_time` differ per build; D2: the Choose data and Test prose are written from the final run's facts, since the `all-logs-` stand-in changes the role suggestion and C14 (3.5 says its tables are not the final words). |

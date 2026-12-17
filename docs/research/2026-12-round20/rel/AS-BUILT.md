# REL as built

What the release package built, part by part, and where it differs from `SPEC.md`. Part 1 was
built on branch `r20/rel` from `d69119f8`, in five commits, before the four feature packages
merge. Parts 2a and 2b add their sections below.

## Part 1: the rollback lane, the wizard fix, the pipeline and the stale fixes

### Commits

| Commit | What it holds |
| --- | --- |
| The lane | `scripts/rollback_previous_release.json` pins `v0.2.0` (`57eab676`) with `"forward_contract": true`; `scripts/rollback_lane.py` plants the Round 19 data and checks it; `scripts/test_rollback_lane.py` (49 tests) |
| The wizard | One filled primary action per setup step, with a Vitest that fails without the fix |
| The pipeline | `scripts/screenshots/` (seven files), `backend/tests/test_round20_rel_screenshots.py`, and the copy guard's reading of the release notes |
| The images | 18 retaken images (14 install figures, `sign-in-code-step`, `help-center` and the `sign-in-code` pair), the four retired source editor images removed, the run report, and the Round 16 records test reading each image's size from the manifest |
| The docs | D1 to D18 (the part 1 rows), the SSO known limitation, the screenshots page, the nav line and `exclude_docs`, the three update dates with the regenerated notes outputs and knowledge corpus, and the alt texts |

The spec planned three commits (lane, pipeline, docs and images); the wizard fix (a decision of
the orchestrator) and a separate images commit make five, each small enough to review alone.

### The rollback lane (REL-D16)

The lane now plants, beside the Round 16 to 18 data: an Event activity case that counts 1,250
members and keeps 5, with its event times, `origin_role` `event` and a routing record; changed
`events_routing` choices (`mode` `volume`, `asset_cooldown_hours` 48); and one stored Test
connection report in the `source_tests` namespace. Each phase checks them, and the docstring
records what the pinned release reads:

- `v0.2.0` keeps everything the Round 16 to 18 plants check: the review grade's marker, the risk
  inputs, the ledger rates, the lockout counter, the What's new marker and the 9,000-character
  guidance limit, and it preserves synthetic future data.
- `v0.2.0` defines none of the Round 19 case fields, so its full save of the Event activity case
  drops them: back on 0.2.1 `member_count` reads the retained list (5, not 1,250), and the origin
  role and the routing record read "not recorded". The forwarding explainer still answers.
- `v0.2.0` keeps unknown preference keys, so the `events_routing` choices survive its preferences
  rewrite; the `source_tests` namespace is unknown to it and reads back unchanged.

Both scenarios passed locally against a PostgreSQL 16 server: `pinned` (N-1 is `v0.2.0`) and
`self-forward` (N-1 is the branch itself, where every Round 19 field survives). The lane was not
pushed; the Round 20 pull request's CI runs it.

### The wizard fix (decision on REL-D35)

The spec had REL report the two filled primary actions to the Sources owner. The orchestrator
moved the fix into REL part 1, since REL captures those figures. In `Wizard.tsx` the footer's
forward button is outlined while the data sources stage shows a source flow of its own (the Add a
source flow is open, or connectors exist and no source is saved yet), and the stage's header
**Add source** button is outlined. Every stage now shows at most one filled primary action: on
Data sources it is **Add your first source** before a source exists, the Add a source flow's own
button while the flow is open (none while a connector is being chosen, and a disabled
**Testing** while the test runs), and the footer's **Continue** once a source is saved.
`Wizard.one-primary.round20.test.tsx` counts them on each stage; three of its four tests
fail without the fix. The existing wizard and sources tests pass. The wizard is in the entry
chunk: built stamped as CI builds it, the entry reads 316,709 B, 87 B over Round 19's 316,622 B
and inside the 318,986 B budget, and the first-paint test passes 33 of 33 on that build.

### The pipeline

Built from the revised prototype, as section 5 and REL-D29 to REL-D34 describe:

- **Two scenes.** Fresh: an empty install with sign-in on, a backend run from an empty working
  folder under uvicorn's asyncio loop, the hosts shim loaded by that backend only, and the TLS
  stand-in serving the Demo's ECS records as `all-logs-events-*` and `all-logs-alerts-*` with the
  documented read-only identity. Demo: `run-demo.sh` with `DEMO_MODE=seeded`.
- **The TLS path, proved first.** The first Test connection of the fresh scene passed C1 and C2,
  with no warning on either: C1 reads `'elasticsearch' resolves to 172.18.0.4; port 9200.`, and C2
  reads `TLS TLSv1.3, certificate for 'elasticsearch' issued by 'Example internal CA
  (documentation)'`. The whole run reads `Works, with 3 warnings`: 14 passed, 3 warnings, 1 not
  permitted (C5, the cluster version a read-only key cannot see) and 3 info.
- **Checks before writing.** The privacy scan (word-bounded; a common account name such as
  `root` is matched only in a path or an account, so `Square-root scale` needs no `allow`
  entry), the canvas rule, the callout fit check, the featured crop
  text size, the size and luminance checks, the WebP quality ladder under 250,000 bytes and the
  atomic replace. `--check-only` checks the manifest, the steps and every reference.
- **Processes.** Each child gets the environment allowlist and its own process group, and is
  stopped and confirmed gone on every exit path; `backend/.env` refuses the run.

The final run, after the fixer pass below, took 506 seconds: 33 written, 10 unchanged, none
failed or skipped, with both scenes on one backend port and one Console port. The 18
fresh-scene and Help Center images are committed (1.44 MB in all). The 25 Demo retakes are kept
in the scratchpad for the operator (REL-D33) and are not committed.

### Deviations from the spec

- **One browser context per scene**, not per target: the fresh scene is one continuous install,
  so a context per target would repeat the walk for each image. The Demo scene also reuses one
  signed-in context and sets the theme through the personal preferences before each target.
- **Callout keys live in `steps.json`.** Each step declares the keys its callouts may name, and
  `take.py` refuses a target whose callout names an undeclared key, so the manifest is checked
  without running a browser.
- **Featured What's new crops are not set yet.** The Demo notes pairs have `crop: null`; part 2a
  sets each crop (REL-D32) when it retakes the Round 20 notes images.
- **`install-01` scrolls its panel into view** (`scroll: panel`, the sign-in slab) at the default
  900 CSS pixels, so its five callouts fit in the same 16:10 frame as its neighbours; the first
  part 1 run had it 1200 pixels tall with an empty band above the panel. The Round 16 records
  test reads each image's expected size from the manifest instead of assuming 1800 pixels.
- **Callout discs sit at the ring's left middle**, not at its top-left corner as section 5.1
  says, so touching targets keep their numbers beside their own rings; a disc that would cover
  another ring, a placed disc, visible text or a control, or leave the frame, takes the
  top-left corner, then above the ring's centre, the top-right corner and the right middle.
- **A `scroll` element lands 24 CSS pixels below its pane's edge**, and the pointer is parked
  on a corner that hovers nothing interactive before every capture.
- **The sign-in pages capture with animations disabled** but keep the caret, so the Enter your
  code figures show the caret in the fourth box.

### Docs (part 1 rows)

- INSTALL.md stage 2 walks the Add a source flow with six figures (6 to 11) and a table per
  figure; the pasted-PEM and index-pattern notes are gone, later figures are renumbered (12 to
  17), **Add source** reads **Save source** where the flow saves, and the health answers are 0.2.1
  output shown at the documented address (D10). The same output replaces the README's (D14) and
  the getting started install page's (D15) samples.
- First-run gains the Connect, Test and Choose data figures and the one-primary-action sentence.
- The README and its Supported sources table say OpenSearch and the Wazuh indexer can be saved but
  are not read yet; the README's screenshot note no longer lists the Help Center as 0.2.0 (D13).
- `docs/reference/compatibility.md` reads 0.2.1 (D17); `docs/releases/0.2.md` names what 0.2.1
  adds (D18); known limitations gain **Single sign-on behind a TLS ingress**, which the install
  guide links.
- `docs/development/screenshots.md` (REL-D21) is in the nav under Develop and extend and is
  linked from the testing page; `exclude_docs` keeps the two figures only INSTALL.md uses out of
  the Help Center build.
- The three 0.2.1 updates are dated 3, 9 and 14 December 2026 (REL-D10), and the notes outputs
  and the knowledge corpus (1,315 chunks) are regenerated.

### Gates (part 1)

All pass on the branch after the fixer pass: `check_docs.py` (92 pages), `build_release_notes.py
--check`, `build_app_knowledge.py --check` (1,315 chunks), `npm run docs:bundle` then `npm run
docs:check`, `tsc --noEmit`, `npm run lint`, `check_version.py`, the ruff fatal set, `take.py
--check-only`, the lane's unit tests (49), the pipeline test (108), the records test (12), and the
copy guard, the relative-time guard, the wizard, Add a source and What's new tests (18 files, 166
tests). The rollback lane ran again locally against a PostgreSQL 16 server: `pinned` and
`self-forward` both passed. The backend records, release and docs tests read 999 passed, 1 skipped
and 1 failed: `test_docs_round13_records.py::test_the_start_here_records_name_the_newest_round`
fails at the base commit too, because the Round 20 research folder exists while HANDOFF still
names Round 19; part 2a's HANDOFF update fixes it. The wizard change since the first gates is one
word of the same length, so the stamped entry chunk (316,709 B) is unchanged.

### Seen while capturing (for their owners)

- The Help Center's stylesheet asks for Space Mono and Unbounded, which the bundle does not ship
  (`font: false`), so the Help Center renders in the fallback fonts in every capture.
- Fixed in the fixer pass below: the setup wizard's "normalizes" and the em dashes and
  "behavior" of `docs/index.md`, which the install and Help Center figures showed.
- The Demo's Case Manager capture opens a Needs human review case, not a true positive; part 2a
  chooses the case when it retakes that figure.

## Part 1 fixer pass (two reviews, 18 findings)

Two reviewers read part 1 against the release contract and the docs. Every finding was checked
against the code and the committed images; 18 were real and fixed, none rejected.

| Finding | Fix |
| --- | --- |
| REL1-B1 (blocker) | The What's new spelling guard read only releases not yet published, so it read nothing once 0.2.1 is marked released (the frozen tree, the promotion and the tag). It now reads every release whatever its status, and exempts only the published history REL-D8 freezes, named update by update in `FROZEN_UPDATES` (the twelve 0.2.0 updates and the one 0.1.1 update, which keep "Demo Mode" and "organization"). Self-tests: a planted spelling is caught in the open release, in the same release marked released, and in an update added to a frozen version; a test checks every frozen id exists in a released version. Acceptance 19's "every string" now holds except that named history. |
| REL1-M1 | The run report and a scene's error were scrubbed with the last scene's forbidden list only. `Run.use_forbidden` starts each scene's list and adds it to `seen_forbidden`, the union the report and the error messages are scrubbed with; a test writes a two-scene report with a fresh-only port and password. |
| REL1-M2, REL1-IMG-05 | The pointer stayed where a step clicked, so `install-04a` drew OpenSearch in its hover style. Before every capture `capture.mjs` parks the pointer on the first corner that hovers nothing interactive; `install-04a` is retaken. |
| REL1-M3 | `docs/releases/0.2.md` says a page for each source and a 21-check Test connection for an Elasticsearch source. |
| REL1-M4 | The canvas rule of REL-D29 is enforced: the snapshot counts visible canvases inside the captured area, `take.py` fails such a target without a `canvas` reason, and the validator accepts the optional `canvas` string and refuses an empty one. No capture holds one today. |
| REL1-M5 | The operating system user name made the scan depend on the machine. A distinctive name is matched as a word; a common account name (`root`, `user`, `admin` and others) or one under five characters only in a path or an account (`/root`, `root@host`). The two `Square-root scale` allow entries are gone. |
| REL1-M6 | `backend/tests/test_round20_rel_records.py` now holds acceptance 11 (the three updates' ids, dates and order, tolerant of the Round 20 update part 2a adds first), 16 (the 0.2.0 notes and its 79 images hashed as git blobs against one digest taken at `v0.2.0`, no git needed) and 17 (the pin and the Round 19 plants, statically). Acceptance 12 and 13 come with part 2a's Round 20 update, and 14, 15, 18 and 20 with part 2b's freeze, in the same file. |
| REL1-M7 | "Records for part 2a" below lists the CHANGELOG lines part 1 owes. |
| REL1-DOC-01 | The release acceptance list in `docs/development/testing.md` retakes the screenshots in step 2, on `Testing` before the frozen preparation; the old step 10 after the tag is gone. |
| REL1-DOC-02 | INSTALL's environment table and the restart troubleshooting row name one Elasticsearch pull source, say 0.2.1 reads Elasticsearch only and point to COMPATIBILITY.md. |
| REL1-IMG-03 | `docs/index.md` has no em dash and says "behaviour" and "normalises"; the knowledge corpus is regenerated and `help-center` retaken. |
| REL1-IMG-04 | The wizard says "normalises"; `Wizard.tsx` joins the copy guard's file list (`uix-files.ts`) and passes both guards; the four figures are retaken. |
| REL1-IMG-06 | Callout discs sit at their ring's left middle with the fallbacks described under Deviations; every annotated figure is retaken. |
| REL1-DOC-07 | INSTALL, first-run and the wizard section above say "at most one filled primary action" and name the primary of each Data sources state; the flow lists its steps once a connector is chosen. |
| REL1-DOC-08 | **Send a test event** is named for the HTTP receivers only (Generic Webhook and Splunk HEC), in INSTALL and first-run. |
| REL1-DOC-09 | The stand-in takes `SHOTS_STUB_PORTS` or a random high port, so a one-port backend range serves the backend; a set range is never left (the run waits up to two minutes for a port an earlier scene closed, then stops with a setup error). The screenshots page says so. |
| REL1-DOC-10 | The README's secrets table and warning name the Add a source flow and a source's Configuration tab. |
| REL1-IMG-11 | `install-01` is back at 900 CSS pixels with its panel scrolled into view, so the README's three thumbnails share one 16:10 frame. |

## Records for part 2a

Part 1 writes no record file (`CHANGELOG.md`, the notes and the release page belong to part 2a).
These lines go under `[Unreleased]` with the Round 20 entries, in the CHANGELOG's own words:

- **Changed.** The setup wizard shows at most one filled primary action per stage: on Data
  sources, **Add your first source** before a source exists, the Add a source flow's own button
  while it is open, and **Continue** once a source is saved; the footer's forward button and the
  list's **Add source** are outlined beside them. The Data sources copy reads "normalises".
- **Changed.** The N to N-1 rollback lane boots `v0.2.0` (`57eab676`, `forward_contract: true`)
  and plants the Round 19 data: an Event activity case counting more members than it keeps,
  changed `events_routing` choices and a stored Test connection report.
- **Documentation.** The install guide and the first-run page walk the stepped Add a source flow
  with six new figures (Choose a connector, Connect, Test, Choose data, Review and save, the
  saved source) retaken from a fresh 0.2.1 install, and the four source editor figures are
  removed; the README and INSTALL say OpenSearch and the Wazuh indexer are saved but not read in
  0.2.1; the health answers quoted are 0.2.1's.
- **Added (development).** `scripts/screenshots/`, one pipeline that retakes every documentation
  screenshot from a fresh install and from the seeded Demo with its privacy, canvas, callout fit,
  crop and size checks (`docs/development/screenshots.md`); never shipped.
- **Known limitations** already carries "Single sign-on behind a TLS ingress" (part 1).

Part 2a also owns: the What's new decision on whether the wizard's one primary action earns a
line in the Round 20 update; `decide.test.ts` (acceptance 13) and acceptance 12 in
`test_round20_rel_records.py`; the featured crops of the Round 20 notes figures (REL-D32); and
the choice of the Demo case the Case Manager figure opens.

## Part 2a: the images

### What the pipeline takes now

`scripts/screenshots/manifest.json` lists 61 targets (43 in part 1), 48 steps. New: the four
featured notes figures as focused crops in light and dark (`chat-page`, `investigator-reads`,
`daily-event-review`, `health-page`, REL-D32), two light notes figures (`alerts-and-events`,
`hunting-in-chat`), the chat start screen (`chat-start`), the investigator's evidence in the
event sheet (`investigator-evidence`), four of the Hunts page (`hunts-leads`, `hunts-lead`,
`hunts-schedule`, `hunts-metrics`), the review's Turn on dialog on a fresh install
(`hunts-enable`, after one Test connection of the saved source so the dialog reads Ready) and
Health on a fresh install (`health-degraded`). The Help Center pages that show them: chat,
investigation, the daily event review and Health and backup.

The final run of both scenes took 648 seconds (report: `acceptance/screenshots-run.json`): 37
written, 24 unchanged, none failed. The served images grow by 1,223,208 bytes (5,104,616 to
6,327,824 in the two screenshot folders), inside the 4 MB the spec allows; every image is under
250,000 bytes. The Demo's figures depend on the day and the time of day (the chat start screen's
"Since" time, the review's lead counts, the Hunts precision), so the alt texts were rewritten from
this run's captures.

### Deviations from the spec

- A desktop target may declare a narrower `width` (1,024 to 1,440 CSS pixels). The chat page
  (1,280), the investigator's reads (1,350), the daily event review (1,264) and the Health page
  (1,280) are taken narrower so the column or panel fits the 16:10 crop whole; the investigator's
  reads crop is 736 by 460 so it ends between two rows.
- A crop may set `top`, the space kept above its element (0 to 64, 16 by default); the chat page
  keeps 8 so the question above the answer stays out.
- `hunts-metrics` is 925 CSS pixels tall so its last row ends inside the frame.

### Steps corrected on the way

The part 1 steps for four Round 19 figures did not reproduce what the figures claimed: the case
link used `case=` (Case Manager reads `caseId`), the Summary figure toggled the queue with `[`
once a theme (the dark figure came out unfolded), Event activity was asked for with an address
key that does not exist (it is an in-memory scope), and the source test looked for button names
the Test tab no longer uses (the figure showed an untested source). The steps now set the saved
Case Manager layout before loading, choose Event activity in the scope control and open "Why is
this waiting?" in the case facts, run the test on every take, and frame the Logs search on the
address's first and last seen times with a quarter of an hour either side.

### Decisions part 2a owned

- The Case Manager figure opens the first escalated true positive the Demo lists (CASE-000044).
- The wizard's one primary action gets no line in the Round 20 update: SPEC 10.3 fixes the
  update's copy, and the change is in the CHANGELOG.
- The 0.2.0 notes figures stay as published (REL-D8); only 0.2.1's are retaken.
- `health/SPEC.md` keeps its quoted Demo notice as written: it is the historical spec, and the
  Console's notice now names the Cost page for the simulated spend.

### The verifier's findings and how they closed

- **Event activity figure (NP1).** With the labelled navigation drawer the case facts opened as
  a sheet over the case and hid its header actions. The step now takes the figure beside the
  64 px icon rail (the saved `nav_collapsed` preference and its local mirror, restored after
  the take), so the case facts dock beside the whole case.
- **Light and dark pairs that differed (NP2).** Every chat step deletes the earlier
  conversations through the API before it opens the chat page, so each figure, and each theme
  of a pair, shows its own conversation alone in the history rail. The durations in a process
  line and the test's timings are live figures and differ between two takes; they stay.
- **No widened read in the investigator's reads (NP3).** Kept as a deviation from SPEC 10.1
  and 10.3. The Demo investigator's plan is fixed (the opening read code makes, then one
  search of the event logs), it reads only the case window and never asks to widen, so no
  Demo case has a widened read to show. Making the Demo widen would change the Demo
  investigation and its evidence for a figure; the Help Center describes the widening ladder
  and the read list's Widened mark instead.
- **The daily review's first lead (NP4).** The step takes the report two days ago, or the
  nearest earlier one (up to six days back) whose first lead is still Open, so the headline
  lead never reads as dismissed.
- **Cut text (NP5).** The alerts and events figure is taken beside the icon rail with the chat
  history folded to its strip, so the Matching records table shows every column. The lead
  sheet's Message cell is cut where the sheet's event table scrolls sideways: that is how the
  table behaves in a side sheet, and the figure keeps it.
- **An Event activity case in the chat attention list (NP6).** A product bug, now fixed: the
  Demo planner's answer to the New cases suggestion listed open Event activity as needing
  attention first and counted it as still open, unlike the open cases to triage, which read
  chat's open filter (the Case Manager's Active scope). It now reads the open ones with that
  filter and says how many of the new cases wait in Event activity
  (`engine/demo_chat.py`, test
  `test_the_new_cases_answer_never_lists_open_event_activity_as_needing_attention`).
- **Synthetic identifiers (NP7).** Kept: `dsingh@lumenpay.example` is a Demo user entity on a
  reserved documentation domain, not a person's address, and the Audit log's
  `session_create sid=` summary shows eight characters of the capture's own session, which
  ended with the run (the Round 19 figure showed the same kind of row). The model names in the
  Models figure are the product's own defaults.
- **Figure order (NP8).** The chat start screen figure sits before "The start screen holds:"
  and its list, and the Leads tab figure comes before the lead sheet, as the text reads.
- **The Kind column (NP9).** It is not a default column: the notes, the CHANGELOG and the 0.2.1
  page now say **Columns** adds it.

### The What's new check (SPEC section 6)

On a seeded Demo with the marker set to the Round 19 update: the welcome shows "One update since
you last looked" with the four featured Round 20 highlights, each with its figure (light and dark
by theme); Open goes to Chat, Case Manager and Hunts; the Health highlight has no Open; the
Communication page lists the update first as "Not yet released".
The check was run again after the final run of the pipeline: each of the four featured
highlights shows its retaken figure in light and in dark, and every figure loads.

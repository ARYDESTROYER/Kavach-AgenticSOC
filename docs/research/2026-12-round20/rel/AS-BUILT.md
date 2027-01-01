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

## Round 20 closing measurement (2026-12-17)

Measured on the release tree (`claude/round20` at `4d42bd53`, every Round 20 change, the
release records and the images) before any heavy test run, on a four-CPU machine that ran
nothing else: a production build stamped as CI builds it (`TLSOC_RELEASE_CHANNEL=testing`,
`TLSOC_BUILD_SHA` the commit, `TLSOC_BUILD_DATE=2026-12-17T00:00:00Z`; entry chunk 318,063 B),
served by `vite preview` over a seeded Demo backend started with `DEMO_MODE=seeded
./scripts/run-demo.sh`. The load during each run is the measurement itself (Chromium, the Demo
backend and `vite preview`).

### The chat page (`chatui/measure-chat.mjs`)

M1 to M10 in both themes, three timed runs a timing measure (load average 0.45 at the start,
0.96 at the end), then a repeat of M2, M3 and M5 with five runs (0.68 at the start, 2.07 at the
end). Every budget passes, M2 and M5 on the repeat. The first run read the light M2 route header
at 110.9 ms against 100 (runs 117.7, 110.9 and 93.3 ms) and lost the dark M5 to a closed page before its reading; the
repeat reads the route header at 89 ms light and 91.8 ms dark and M5 at 0 ms in both themes.
The figures, the table and the summary JSON are in `chatui/AS-BUILT.md` section 5, the full JSON
in `chatui/measure-chat-results.json`.

| Id | Budget | Reading |
|---|---|---|
| M1 CLS, worst of 20 variants | 0.02 | 0.002 (dark, an Ask AI arrival, cold and throttled); the composer never moved before input |
| M2 route header / route ready | 100 / 200 ms | repeat 89 / 158.3 ms light, 91.8 / 165.2 ms dark |
| M3 cold ready | 450 ms (400 the target) | first run 366.3 ms light, 394.1 ms dark; repeat 411.5 and 429.5 ms |
| M4 INP, six interactions | 120 ms each | 16 to 88 ms |
| M5 longest task / TBT | 150 / 100 ms | repeat 0 / 0, both themes |
| M6 geometry | exact | 125 of 125 checks light, 151 of 151 dark |
| M7 axe, 13 states | 0 | 0, both themes |
| M8 reduced motion, three moments | 0 moving | 0, both themes |
| M9 Chat route / blocks / entry | 330,000 / 131,000 / 318,986 B | 326,139 / 123,159 / 318,063 B |
| M10 placeholder against resolved block | 1 px | +0 every block at 1440 x 900, both themes |

### Every page (`2026-12-round19/ui/measure-smoothness.mjs`)

The main run (label `r20-idle-main`) measured all 34 pages (the 33 of the Round 19 sweep and the
Hunts page) in both themes, 5 runs each, 1x CPU, with `--axe --reduced-motion`, from 09:08Z to
09:28Z (load average 0.76 at the start, 0.70 to 2.53 while it ran); the scale run (label
`r20-idle-scale`, `--scale`, 2,000 cases and 500 audit rows a page) followed from 09:28Z to
09:34Z (1.23 to 2.53).

- **axe:** 0 violations on all 34 pages and the 12 overlays, both themes.
- **Reduced motion:** 0 non-identity samples and 0 CSS transform animations on the 34 routes and
  the three overlays (the Audit inspector, the rule sheet and the command palette), both themes.
- **Chat:** a layout shift of 0.000 in both themes, from 0.102 in Round 19 (the rebuilt start
  screen holds its place); cold ready 327 to 363 ms and route ready 124 to 125 ms, inside the
  every-page budgets of 600 and 350 ms.
- **Hunts (Round 20):** cold ready 260 to 274 ms, route header 47 to 48 ms, route ready 65 to
  66 ms, CLS 0.000, the Leads table INP 32 to 40 ms.
- **Over a budget, Demo column:** the Cases INP 128 ms (light) against 120 and its cold ready
  403 ms (dark) against 400; the Knowledge route header 118 ms (light) against 100; the Runbooks
  CLS 0.106 (light) against the every-page 0.1 (0.095 dark).
- **Over a budget, scale column:** the cold loads of Overview (617 to 655 ms against 500),
  Standup (573 to 583), Cases (571 to 623), Investigate (452) and Audit (463 to 484) against
  400; the Cases INP 128 ms and the Audit INP 120 to 128 ms against 120; Case Manager's cold
  ready 602 to 683 ms against the every-page 600.

### Is any of it a Round 20 regression?

Every figure over a budget is higher than the Round 19 idle run of 2026-12-14 (for example the
scale cold loads of the five UIX pages, 280 to 498 ms then, and Case Manager's 403 ms), and
Investigate, a page that reads no generated data, also reads higher at scale (452 ms against 320
to 330). To separate the machine from the code, the Round 19 tree (`92ace0fe`, built stamped the
same way, entry chunk 316,622 B) was served from its own backend and seeded Demo, and the same
script measured both trees on the same machine in the same hour, light theme, 5 runs, one after
the other (load average 0.70 to 1.84):

| Page | Measure | Round 19 | Round 20 |
|---|---|---|---|
| overview | cold ready | 454 | 474 |
| standup | cold ready | 383 | 437 |
| cases | cold ready / route header / INP | 441 / 136 / 152 | 441 / 60 / 144 |
| investigate | cold ready | 294 | 317 |
| knowledge | route header | 120 | 98 |
| runbooks | CLS | 0.095 | 0.095 |
| chat | cold ready / route ready / CLS | 300 / 69 / 0.101 | 371 / 147 / 0.000 |
| account | cold ready | 350 | 451 |
| docs | cold ready | 136 | 172 |
| overview, scale | cold ready | 809 | 705 |
| standup, scale | cold ready | 692 | 665 |
| cases, scale | cold ready / route ready / INP | 663 / 191 / 168 | 636 / 226 / 160 |
| investigate, scale | cold ready | 523 | 526 |
| audit, scale | cold ready / INP | 683 / 160 | 509 / 160 |

That comparison left out Case Manager, whose cold ready at 2,000 cases reads over its every-page
600 ms budget in the closing run (602 and 683 ms), so a second comparison followed after the
closing gates (11:10Z to 11:23Z, load average 0.22 at the start and 1.02 to 2.93 between the
runs): both trees served again by `vite preview` over fresh seeded Demo backends, Cases and Case
Manager in the scale column, both themes, 5 runs, in the order Round 19, Round 20, Round 20,
Round 19 so a drift of the machine falls on both:

| Page, scale | Measure | Round 19 (first, last) | Round 20 (second, third) |
|---|---|---|---|
| case_manager | cold ready, light / dark | 649, 638 / 609, 617 | 587, 633 / 631, 682 |
| case_manager | route ready, light / dark | 285, 241 / 237, 265 | 229, 251 / 258, 295 |
| cases | cold ready, light / dark | 590, 651 / 580, 610 | 639, 662 / 663, 602 |
| cases | route ready, light / dark | 185, 158 / 178, 202 | 196, 200 / 199, 213 |
| cases | INP, light / dark | 152, 152 / 120, 136 | 120, 152 / 144, 144 |

What the two comparisons show:

- **The machine's share.** Case Manager's cold ready at 2,000 cases reads 609 to 649 ms on the
  Round 19 build and 587 to 682 ms on the Round 20 build (means 628 and 633 ms), so its overage
  of the every-page budget is this machine's, not a change of Round 20; on 2026-12-14 the
  Round 19 build read it at 403 ms. The same holds for the Overview, Standup and Audit cold
  loads at scale (Round 19 the same or slower), the Cases interaction delay, the Knowledge route
  header and the Runbooks layout shift, and Investigate at scale reads about the same (523
  against 526 ms). `docs/releases/known-limitations.md` ("Some Console budgets read over on an
  idle machine") carries all of them with the dates.
- **Where Round 20 reads slower.** The Cases route ready at 2,000 cases reads 196 to 226 ms on
  the Round 20 build against 158 to 202 ms on the Round 19 build across the five same-hour
  pairs, about 24 ms slower on average and over its 200 ms budget in three of the five Round 20
  readings (226, 200.4 and 213 ms; the Round 19 build once, 202.3 ms; the closing run itself
  read 150 and 173 ms). The Cases cold ready at scale reads about 20 ms slower on average (602
  to 663 ms against 580 to 663), both far over 400. The Cases page's own code (`Cases.tsx`) is
  unchanged in Round 20; the shell gained the Hunts page and its rail entry. The route ready
  reading is recorded as a known limitation of Round 20.
- **Slower but inside the budgets.** In the Demo column Standup's cold ready reads 437 ms
  against 383 (over its 400 ms budget in this run only; its single runs, 358 to 457 ms, overlap
  Round 19's, 370 to 434 ms, and the main run reads 346 to 393 ms), Overview's 474 against 454
  ms (budget 500), Investigate's 317 against 294 ms, Account's 451 against 350 ms (inside its
  every-page 600 ms; the same build read 304 to 378 ms in the main run) and the Docs page's 172
  against 136 ms. The Chat page's cold ready reads 371 against 300 ms and its route ready 147
  against 69 ms: the rebuilt route waits for the conversation list before it draws,
  holds its place (a layout shift of 0, from 0.101), and passes its own budgets (M2 and M3
  above, M2 on the repeat) and the every-page budgets.

### Tables of the main and scale runs

#### Demo column, light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 447 | 81 | 159 | 0.000 | 96 | 56 |  | loader 5 |
| dashboards | UIX | 197 | 48 | 54 | 0.000 | 0 | 0 |  | busy 5 |
| standup | UIX | 393 | 48 | 103 | 0.000 | 68 | 18 |  | loader 5 |
| cases | UIX | 374 | 61 | 136 | 0.000 | 110 | 60 | 128 | loader 5 |
| case_manager | EVR | 338 | 82 | 199 | 0.025 | 0 | 0 | 80 | loader 5 |
| campaigns | UIX | 241 | 44 | 50 | 0.000 | 0 | 0 |  | loader 5 |
| logs | EVT | 195 | 55 | 162 | 0.000 | 83 | 38 | 168 | loader 5 |
| chat | backlog | 363 | 57 | 124 | 0.000 | 0 | 0 |  | loader 5 |
| investigate | UIX | 293 | 44 | 50 | 0.000 | 0 | 0 |  | loader 5 |
| reports | backlog | 227 | 45 | 52 | 0.000 | 0 | 0 |  | loader 5 |
| hunts | HUNT | 274 | 47 | 66 | 0.000 | 0 | 0 | 32 | loader 5 |
| approvals | UIX | 230 | 47 | 54 | 0.001 | 0 | 0 |  | loader 5 |
| knowledge | UIX | 316 | 118 | 137 | 0.000 | 101 | 51 |  | loader 5 |
| runbooks | TRIAL | 314 | 58 | 108 | 0.106 | 0 | 0 |  | loader 3, busy 2 |
| memory | UIX | 223 | 39 | 44 | 0.000 | 0 | 0 |  | loader 5 |
| personas | UIX | 223 | 40 | 46 | 0.000 | 0 | 0 |  | loader 5 |
| metrics | UIX | 308 | 52 | 86 | 0.000 | 0 | 0 |  | loader 5 |
| team | UIX | 229 | 57 | 64 | 0.000 | 0 | 0 |  | loader 5 |
| effectiveness | UIX | 274 | 60 | 70 | 0.002 | 0 | 0 |  | loader 5 |
| cost | UIX | 228 | 49 | 62 | 0.000 | 0 | 0 |  | loader 5 |
| models | UIX | 256 | 68 | 80 | 0.000 | 55 | 5 |  | loader 5 |
| baseline | UIX | 188 | 40 | 46 | 0.000 | 0 | 0 |  | loader 5 |
| jobs | backlog | 188 | 40 | 45 | 0.000 | 0 | 0 |  | loader 5 |
| inbox | UIX | 201 | 45 | 52 | 0.000 | 0 | 0 |  | loader 5 |
| whats_new | UIX | 209 | 53 | 61 | 0.000 | 0 | 0 |  | loader 5 |
| sources | SRC | 246 | 65 | 80 | 0.003 | 0 | 0 |  | loader 5 |
| audit | UIX | 282 | 48 | 79 | 0.001 | 0 | 0 |  | loader 5 |
| tuning | UIX | 263 | 60 | 79 | 0.010 | 0 | 0 |  | busy 5 |
| settings | backlog | 261 | 45 | 52 | 0.000 | 0 | 0 |  | loader 5 |
| settings_rules | backlog | 264 | 45 | 51 | 0.000 | 0 | 0 |  | loader 5 |
| users | UIX | 233 | 48 | 54 | 0.001 | 0 | 0 |  | loader 5 |
| roles | UIX | 264 | 50 | 72 | 0.000 | 0 | 0 |  | loader 5 |
| docs | UIX | 127 | 45 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| account | backlog | 327 | 89 | 108 | 0.000 | 84 | 34 |  | loader 5 |

#### Demo column, dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 392 | 71 | 133 | 0.000 | 81 | 31 |  | loader 5 |
| dashboards | UIX | 190 | 47 | 54 | 0.000 | 0 | 0 |  | busy 5 |
| standup | UIX | 346 | 43 | 92 | 0.000 | 0 | 0 |  | loader 5 |
| cases | UIX | 403 | 53 | 134 | 0.000 | 86 | 36 | 120 | loader 5 |
| case_manager | EVR | 302 | 81 | 219 | 0.025 | 56 | 6 | 72 | loader 5 |
| campaigns | UIX | 226 | 44 | 50 | 0.000 | 0 | 0 |  | loader 5 |
| logs | EVT | 267 | 58 | 165 | 0.000 | 62 | 12 | 168 | loader 5 |
| chat | backlog | 327 | 57 | 125 | 0.000 | 0 | 0 |  | loader 5 |
| investigate | UIX | 264 | 52 | 56 | 0.000 | 0 | 0 |  | loader 5 |
| reports | backlog | 244 | 44 | 52 | 0.000 | 0 | 0 |  | loader 5 |
| hunts | HUNT | 260 | 48 | 65 | 0.000 | 0 | 0 | 40 | loader 5 |
| approvals | UIX | 188 | 45 | 50 | 0.001 | 0 | 0 |  | loader 5 |
| knowledge | UIX | 328 | 96 | 119 | 0.000 | 89 | 42 |  | loader 5 |
| runbooks | TRIAL | 308 | 56 | 109 | 0.095 | 0 | 0 |  | loader 3, busy 2 |
| memory | UIX | 197 | 48 | 55 | 0.000 | 0 | 0 |  | loader 5 |
| personas | UIX | 239 | 38 | 43 | 0.000 | 0 | 0 |  | loader 5 |
| metrics | UIX | 281 | 55 | 91 | 0.000 | 0 | 0 |  | loader 5 |
| team | UIX | 230 | 49 | 58 | 0.000 | 0 | 0 |  | loader 5 |
| effectiveness | UIX | 302 | 42 | 76 | 0.002 | 0 | 0 |  | loader 5 |
| cost | UIX | 243 | 64 | 79 | 0.000 | 0 | 0 |  | loader 5 |
| models | UIX | 309 | 66 | 76 | 0.000 | 69 | 19 |  | loader 5 |
| baseline | UIX | 231 | 47 | 52 | 0.000 | 0 | 0 |  | loader 5 |
| jobs | backlog | 202 | 43 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| inbox | UIX | 240 | 43 | 51 | 0.000 | 0 | 0 |  | loader 4, busy 1 |
| whats_new | UIX | 228 | 50 | 59 | 0.000 | 0 | 0 |  | loader 5 |
| sources | SRC | 293 | 73 | 95 | 0.003 | 0 | 0 |  | loader 5 |
| audit | UIX | 299 | 49 | 89 | 0.001 | 0 | 0 |  | loader 5 |
| tuning | UIX | 295 | 55 | 91 | 0.010 | 0 | 0 |  | busy 5 |
| settings | backlog | 250 | 47 | 59 | 0.000 | 0 | 0 |  | loader 5 |
| settings_rules | backlog | 290 | 52 | 61 | 0.000 | 0 | 0 |  | loader 5 |
| users | UIX | 283 | 44 | 59 | 0.001 | 0 | 0 |  | loader 5 |
| roles | UIX | 310 | 56 | 78 | 0.000 | 0 | 0 |  | loader 5 |
| docs | UIX | 132 | 44 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| account | backlog | 359 | 100 | 126 | 0.000 | 94 | 44 |  | loader 5 |

#### Budget failures, Demo column

| Page | Column | Measure | Value | Budget | UIX page |
|---|---|---|---|---|---|
| cases | Demo light | inp | 128 | 120 | yes |
| knowledge | Demo light | routeHeader | 118 | 100 | yes |
| runbooks | Demo light | cls | 0.106 | 0.1 | no |
| cases | Demo dark | coldReady | 403 | 400 | yes |

#### Scale column, light

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 655 | 72 | 174 | 0.000 | 94 | 44 |  | loader 5 |
| standup | UIX | 573 | 44 | 99 | 0.000 | 52 | 2 |  | loader 5 |
| cases | UIX | 571 | 65 | 150 | 0.000 | 110 | 60 | 128 | loader 5 |
| case_manager | EVR | 602 | 122 | 280 | 0.025 | 71 | 23 | 88 | loader 5 |
| investigate | UIX | 452 | 44 | 49 | 0.000 | 0 | 0 |  | loader 5 |
| audit | UIX | 484 | 74 | 142 | 0.001 | 62 | 18 | 120 | loader 5 |

#### Scale column, dark

| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |
|---|---|---|---|---|---|---|---|---|---|
| overview | UIX | 617 | 81 | 180 | 0.000 | 76 | 26 |  | loader 5 |
| standup | UIX | 583 | 45 | 96 | 0.000 | 51 | 1 |  | loader 5 |
| cases | UIX | 623 | 74 | 173 | 0.000 | 118 | 73 | 128 | loader 5 |
| case_manager | EVR | 683 | 103 | 247 | 0.025 | 84 | 38 | 96 | loader 5 |
| investigate | UIX | 452 | 41 | 46 | 0.000 | 0 | 0 |  | loader 5 |
| audit | UIX | 463 | 83 | 163 | 0.001 | 65 | 28 | 128 | loader 5 |

#### Budget failures, scale column

| Page | Column | Measure | Value | Budget | UIX page |
|---|---|---|---|---|---|
| overview | scale light | coldReady | 655 | 500 | yes |
| standup | scale light | coldReady | 573 | 400 | yes |
| cases | scale light | coldReady | 571 | 400 | yes |
| cases | scale light | inp | 128 | 120 | yes |
| case_manager | scale light | coldReady | 602 | 600 | no |
| investigate | scale light | coldReady | 452 | 400 | yes |
| audit | scale light | coldReady | 484 | 400 | yes |
| overview | scale dark | coldReady | 617 | 500 | yes |
| standup | scale dark | coldReady | 583 | 400 | yes |
| cases | scale dark | coldReady | 623 | 400 | yes |
| cases | scale dark | inp | 128 | 120 | yes |
| case_manager | scale dark | coldReady | 683 | 600 | no |
| investigate | scale dark | coldReady | 452 | 400 | yes |
| audit | scale dark | coldReady | 463 | 400 | yes |
| audit | scale dark | inp | 128 | 120 | yes |

## Round 20 closing gates (2026-12-17)

The complete gate of `AGENTS.md` section 7 and SPEC section 9.3, run on the release tree after
the measurement above (the measurement commit changes records only). The backend suite ran beside
the Console gates once the measurements were done.

| Gate | Result |
|---|---|
| Backend suite, proxy and AWS variables unset | 17,510 passed, 32 skipped, 0 failed (65 minutes, beside the Console gates) |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean, with the CI-pinned ruff 0.12.5 |
| `npm run test:strict` without a build, as CI runs it | 11,881 passed, 22 skipped / 969 files, zero stderr and no captured console output; the 22 are the first-paint cases that need a built `dist/` |
| `npm run test:strict` with the stamped build in place | 11,901 passed, 1 skipped / 969 files, zero stderr |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | 37 tokens, contrast on 290 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for three dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (355 paths) |
| `npm run build` (Help Center and app) | clean, 3,828 modules, no warning; entry chunk 318,017 B unstamped |
| Stamped `npm run build:app`, then `REQUIRE_DIST_BUILD=1` `bundle-first-paint` | entry chunk 318,063 B against 318,986 B (the 317,962 B baseline plus 1,024 B) and the 400,000 B ceiling; 34 of 34 |
| Chat route (`measure-chat.mjs` M9) | 326,139 B against 330,000 B; blocks 123,159 B against 131,000 B |
| `npm run docs:check` | app 0.2.1, docs 0.2 |
| `scripts/check_docs.py` | 98 public pages |
| `scripts/build_app_knowledge.py --check` | current, 1,522 chunks after the records (1,520 before the measurement commit, 1,521 after it) |
| `scripts/check_version.py` | app 0.2.1, docs 0.2 |
| `scripts/build_release_notes.py --check` | current, 3 releases, newest update `0.2.1.2026-12-r20` |
| `scripts/build_hunt_usecases.py --check` | current, 18 use cases |
| `scripts/check_ci_contract.py` | 3 workflows, 3 shipping Dockerfiles |
| The rollback lane's unit tests (`scripts.test_rollback_lane`) | 49 passed |
| The rollback lane (`scripts/rollback_lane.py`) | both scenarios passed against a private PostgreSQL 16.15 server without pgvector (the backend ranks stored embeddings in process): `pinned`, N-1 the pinned `v0.2.0` (`57eab676`), 29 checks, and `self-forward`, 29 checks, in 57 seconds |
| `decide()`, `engine/risk.py`, `engine/signatures.py`, `engine/case_manager.py` | byte-identical to `92ace0fe` |

Every gate passes, so no fix was needed. The records tests (the `test_docs_*`, `*records*`,
`test_release_version_guards.py` and `test_app_knowledge*` files) were run after the
measurement commit and again after the records: 841 passed each time (25 files).

The verifier of these records then asked for five corrections: the Help Center testing page
still named the Round 18 figures as the latest baseline, Case Manager's scale overage was in
neither comparison nor the known limitation, the chat page's pass leaned on the repeat without
saying so, the comparison's summary understated where Round 20 reads slower, and the records
named a working branch. The second comparison above and the corrected records followed (no
code changed); `check_docs` (98 pages), the knowledge corpus (current, 1,522 chunks) and the
records tests (841 passed, 25 files) were run again, with the 647 other tests that read the
edited pages.

## Part 2b: the frozen release preparation (2026-12-21)

On branch `claude/release-0.2.1-prep` from `6a2bd975` (Round 20's merge into `Testing`, PR
#159, whose push run passed all 22 checks), SPEC section 5.5 steps 1 to 8. Step 9, the browser
matrix on a Stable-stamped build of the prepared head, is a separate step and has not run.

- **CHANGELOG.** The 123 top-level entries of `[Unreleased]` (121 with a bold lead, seven
  sub-headings) moved verbatim under `## [0.2.1] - 2026-12-21`, headed by a summary in the style of `[0.2.0]`; the placeholder
  heading is gone and `[Unreleased]` reads `No changes yet.`.
- **Notes.** `docs/releases/notes/0.2.1.json` reads `released` and `2026-12-21`, and so does the
  Round 20 update; the three earlier updates keep 2026-12-03, 2026-12-09 and 2026-12-14, and no
  id changed. The three generated outputs were regenerated.
- **Release page.** `docs/releases/0.2.1.md` (39,808 characters) names the intended tag date
  with the slip rule, links the changelog at the `v0.2.1` tag, records the evidence that exists
  (the `Testing` push run, the rollback lane, the Round 20 closing gates on `claude/round20`
  at `4d42bd53`, before the pull request's review fixes, the spine) and lists
  the rest as pending; the tag checklist carries section 5.7's commands.
- **M7.** `git diff v0.2.0 6a2bd975 -- .github/workflows scripts/bootstrap-updater.sh updater`
  shows `release.yml`, `docs.yml`, the bootstrap script and the updater code unchanged except
  `UPDATER_VERSION` (and the updater README); only `ci.yml` changed (the Hunt evaluation gate
  lane and the backend test timeout). So M7 is not required, as the page says.
- **Flips (section 5.4).** The spec's search and searches for "Testing candidate", "candidate",
  "0.2.0 is" and "v0.2.0" outside research, the Journal and the archive were run; every
  current-release statement now names 0.2.1 (checkout `v0.2.1`, the bootstrap from v0.1.1 to
  `v0.2.1`, the Console update from a bootstrapped 0.2.0), `v0.2.0` reads tagged and published
  on 2026-12-02 with its acceptance open, and v0.1.1 stays the last Stable release verified as
  installable (REL-D15). The README badge follows `main` (REL-D23). History stays: the
  CHANGELOG below `[0.2.1]`, `0.2.0.md`, the 0.1 pages, the generated What's new page, the
  round bullets that say a round folded into the untagged candidate, and "On 2026-11-27 the
  default was still `Testing`".
- **Tests.** `backend/tests/test_round20_rel_records.py` gains acceptance 14 (`check_version.py`
  in the four contexts, and the same tree with the Testing records refused in the three release
  contexts while it still passes as the branch), 15 (the four-pattern scan with its reviewed
  allowlist of nine historical sentences, the empty `[Unreleased]`, equal dates, the page budget,
  markers and M1 to M7 in order), 18 (the leads of the 123 top-level entries of the pre-freeze
  `[Unreleased]`, 121 bold and 2 plain, as short hashes, all present under `[0.2.1]` with
  the seven sub-headings) and 20 (the receipt's contents, skipping until the receipt is
  committed).
- **Gates on the prepared tree.** `check_version.py` passes as the branch, as a pull request
  into `main`, as `main` and as the `v0.2.1` tag (both stamped Stable); the release body is
  39,886 characters with the commit marker; `build_release_notes.py --check`,
  `build_app_knowledge.py --check` (1,527 chunks), `check_docs.py` (98 pages),
  `check_ci_contract.py` and `build_hunt_usecases.py --check` pass; `npm run build` is clean
  (entry chunk 318,017 B unstamped, inside 318,986 B) and `npm run docs:check` passes; the
  records, docs, knowledge, version, release and What's new backend tests and the What's new
  and copy-spelling Vitest specs pass; ruff's fatal set is clean; the spine is byte-identical
  to `92ace0fe`. The full backend and Console suites are left to the next step.
- **Step 9 and the review (2026-12-21).** The browser matrix ran on a Stable-stamped build of
  the prepared head `30d5fdcd` and its receipt is
  `acceptance/receipt-30d5fdcdde4b3e70009110c885826a2a0359b64c.md` (no browser defect). The
  review of the prepared head confirmed four findings, all fixed: `docs/HANDOFF.md` still named
  0.2.0 as the release the v0.1.1 bootstrap installs, the v0.2.0 bootstrap as the repair and an
  already running 0.2.0 as the one that cannot bootstrap, and now names 0.2.1 as `DEPLOY.md`
  does (the scan gains three patterns for the bootstrap target); the release page's closing
  gate figures now name the commit they ran on, `4d42bd53`, before the pull request's review
  fixes, with the merged tree run in full by the `Testing` CI run; acceptance 18 also covers
  the two plain entries (123 in all); and the README's badge sentence says a build of the
  accepted `main` commit or its tag, stamped Stable, reads Stable. Each fix has a records
  assertion that failed before it. The full backend run on the fixed head failed one test once,
  `test_the_completion_and_embedding_channels_are_independent`: the breaker's open wait is
  drawn with full jitter, uniform(0, 1 s) under the test's policy, and a short draw half-opened
  the key before the check. The test now pins the draw at its upper bound, as
  `test_silence_can_never_shorten_the_open_wait` already does; the product is unchanged.

## Part 2b, re-date (2026-12-22)

The preparation merged into `Testing` as `92ff4810` (PR #160), and the promotion, PR #161, merged
into `main` as `1575c0d2` on 2026-12-21 with the same tree; the `main` push run passed. The browser
check of a Stable-stamped build of `1575c0d2` passed (632 loads, 0 unexplained errors, 44 of 44
checks) and was verified independently. The tag was not pushed on 2026-12-21, so, as REL-D25 and
SPEC section 5.9 say, a change through `Testing` (branch `claude/release-0.2.1-redate` from
`92ff4810`) re-dates the records to 2026-12-22 and a fresh promotion follows. `1575c0d2` is
superseded and is never tagged; part 2b above keeps its own 2026-12-21 history.

- **Re-dated.** The `[0.2.1]` heading, the notes `date` and the Round 20 update's date read
  2026-12-22; the three earlier updates keep 2026-12-03, 2026-12-09 and 2026-12-14, and no id
  changed. The release page names 2026-12-22 as the intended tag date with one sentence on the
  slip, and `AGENTS.md`, `docs/HANDOFF.md` and `ROADMAP.md` name the new date and the superseded
  promotion. The three generated What's new outputs and the knowledge corpus were regenerated, not
  edited.
- **The browser walk.** `acceptance/release-walk.mjs` now expects "22 Dec 2026" by default, and the
  What's new disposition row names the date the check looked for. `RECEIPT_STAGE=main` writes the
  receipt for a Stable-stamped build of the promoted `main` commit (SPEC section 5.6 step 6) and
  names the screenshot folder after `SHOTS_DIR`; the default, `prepared`, keeps the wording of the
  receipt for `30d5fdcd`, which is unchanged. A walk now saves its end time with its results, so a
  `RECEIPT_ONLY` run writes the same Date line: rendered again from the saved `30d5fdcd` results with
  that end time, the receipt is byte for byte the committed one, and without it only the Date line's
  end differs.
- **The review of the re-date.** It raised seven findings, all confirmed; six are fixed here, and
  the seventh, the re-date's missing Journal entry, must go into `Journal.md` before its pull
  request. The three status blocks still listed the preparation's pull request, the matrix on the
  prepared head and the first promotion as next; they now list the re-date's pull request and push
  run, the fresh promotion and its `main` run, the browser check of the new `main` commit (What's
  new reading "Released 22 Dec 2026") and the tag on 2026-12-22 UTC, and the release page's tag
  step says the date is a UTC day. A records assertion reads both from the notes date in each
  block, so a later re-date that leaves a block behind fails. A line of `AGENTS.md` opened a list
  item inside the code span of the CHANGELOG heading; it is reflowed, and a records assertion now
  finds such a line in the records a release reads first. The release page's slip sentence is
  shorter, and its evidence says it was recorded before the preparation's pull request and the
  re-date. The walk refuses a `BUILD_FACTS` file whose Stamps entry does not name `EXPECT_SHA` (the
  prepared head's facts reused for the `main` walk), before a walk and when a receipt is written,
  and drops an earlier run's end time when a walk starts, so a stop at the identity check or a
  later `RECEIPT_ONLY` render cannot print it; the `30d5fdcd` receipt still renders byte for byte.

## Part 2b, second re-date (2026-12-23)

The re-dated records merged into `Testing` as `dfbcd6bf` (PR #162) and were promoted to `main` as
`4ef76639` (PR #163) on 2026-12-22 with the same tree; the `main` push run passed, and the browser
check of a Stable-stamped build of `4ef76639` with `RECEIPT_STAGE=main` passed (632 loads, 0
unexplained errors, 44 of 44 checks, What's new reading "Released 22 Dec 2026") and was verified
independently. No tag was pushed on 2026-12-22 either, so a second change through `Testing`
(branch `claude/release-0.2.1-redate2` from `dfbcd6bf`) re-dates the records to 2026-12-23 and a
fresh promotion follows. `4ef76639` is superseded and is never tagged; its receipt is kept outside
the repository with the first promotion's.

- **Re-dated.** The `[0.2.1]` heading, the notes `date` and the Round 20 update's date read
  2026-12-23; the three earlier updates keep their dates and no id changed. The release page names
  2026-12-23 and says both earlier dates passed without a tag; `AGENTS.md`, `docs/HANDOFF.md` and
  `ROADMAP.md` name the new date, both superseded promotions and the check of the new `main` commit
  (What's new reading "Released 23 Dec 2026"). The generated What's new outputs and the knowledge
  corpus were regenerated, not edited.
- **The browser walk.** `acceptance/release-walk.mjs` now expects "23 Dec 2026" by default.

## Part 2b, third re-date (2027-01-01)

The 2026-12-23 re-date merged into `Testing` as `1d5362b2` (PR #164) and was promoted to `main` as
`1212b34e` (PR #165) on 2026-12-23 with the same tree; the `main` CI and Documentation runs passed,
and the browser check of a Stable-stamped build of `1212b34e` with `RECEIPT_STAGE=main` passed (632
loads, 0 unexplained errors, 44 of 44 checks, What's new reading "Released 23 Dec 2026") and was
verified independently. No tag was pushed on 2026-12-23 either, so `1212b34e` is superseded and is
never tagged. On 2026-12-31 the maintainer chose 2027-01-01 (UTC) as the tag day, and a third
change through `Testing` (branch `claude/release-0.2.1-redate3`) re-dates the records to it. The
branch was first made from `e8adb96e`; pull request 167, the Round 21 follow-ups, then merged into
`Testing` as `dfedfa75` on 2026-12-31, so the branch was rebuilt on `dfedfa75` by cherry-picking
its two commits, regenerating the What's new outputs and the knowledge corpus there and resolving
one `docs/HANDOFF.md` conflict (Round 21's "What is next" sentence) by hand.

- **The route to `main`.** By then `Testing` held Round 21, the 0.2.2 work (merged as `e8adb96e`,
  PR #166), so a tree-replacement promotion would have put 0.2.2 on `main`. The maintainer chose,
  on 2026-12-31, to re-date the records on `Testing` first, as REL-D25 asks, and then to open a
  pull request into `main` from `1212b34e` that carries only the re-date, so 0.2.1 ships as
  accepted on 2026-12-23 apart from its dates. `main`'s tree then no longer equals `Testing`'s.
  That is a one-off exception, made because `Testing` holds the 0.2.2 work, to the promotion
  procedure of `docs/releases/channels.md` (promote the accepted `Testing` tree, with no content
  change), to REL-D13 (a promotion is a tree replacement), which SPEC sections 5.6 and 5.9
  follow, and to SPEC section 5.8's "a promotion with content drift". The re-date itself still
  goes through `Testing` first.
- **Re-dated.** The `[0.2.1]` heading, the notes `date` and the Round 20 update's date read
  2027-01-01; the three earlier updates keep their dates and no id changed, so the newest update
  keeps the id `0.2.1.2026-12-r20`. The release page names 2027-01-01, says the three earlier dates
  passed without a tag and that the maintainer chose to send the last re-date to `main` in the
  date-only pull request, a one-off exception to the promotion rule; its tag checklist's
  promotion step names that exception, and its evidence now reads as recorded before "the
  re-dates above". `AGENTS.md`, `docs/HANDOFF.md` and `ROADMAP.md` name the new date, the three
  superseded promotions, the route and the check of the new `main` commit (What's new reading
  "Released 1 Jan 2027"), and say that the re-date's pull request into `Testing` starts from
  `dfedfa75`. The generated What's new outputs and the knowledge corpus were regenerated, not
  edited.
- **Pull request 167 in the records.** Sentences that still had pull request 167 open or its last
  commits waiting for a push now say the branch was pushed at `e4bf6ba8` on 2026-12-30, whose
  aggregate passed, and that the maintainer merged it into `Testing` as `dfedfa75` on 2026-12-31:
  in `AGENTS.md` (the Round 21 baseline and summary), `docs/HANDOFF.md` (the Round 21 bullet and
  its date line), `docs/releases/0.2.2.md` (the Pending bullet, which first kept `dfedfa75`'s
  `Testing` push run as pending and, since the gate review, says it passed the aggregate on
  2026-12-31) and the ROADMAP section M line on that bullet's wording. The Round 21 research
  records keep their wording of their time.
- **The `[0.2.2]` placeholder.** Its heading first kept 2026-12-25, which put its date before
  0.2.1's, the inversion that Round 21's REC-V9 had removed; since the gate review it reads
  2027-01-01, no longer before 0.2.1's. No gate compares the dates of CHANGELOG headings or their
  order; the 0.2.2 frozen preparation sets that heading's date.
- **On `main`.** The pull request from `1212b34e` makes the same changes in meaning to the files
  `main` holds: the `[0.2.1]` heading, the notes, the release page and the browser walk as on
  `Testing`, the status blocks of `AGENTS.md`, `docs/HANDOFF.md` and `ROADMAP.md` in `main`'s own
  wording of 2026-12-23, this section and the Journal entries. It carries no Round 21 or 0.2.2
  record: `Testing`'s sentences on pull request 167 and on the `[0.2.2]` placeholder heading
  concern text `main` does not hold. Its What's new outputs and knowledge corpus were regenerated
  on `main`'s tree with its own generators, never copied from `Testing`.
- **A test that reads the run date.** On `main`,
  `backend/tests/test_round13_polish_fixb.py::test_demo_numbers_keep_each_cases_own_date` seeds
  the Demo on the day it runs and wants its 365 days of history to cross a January 1, which they
  do not when it runs in the last days of December (from about the 26th): with the seed clock
  pinned it passes at 23:00 UTC on 2026-12-25, fails at 00:30 UTC on 2026-12-26 and at every time
  measured from then to 23:59 UTC on 2026-12-31, on `1212b34e` as on the pull request into
  `main`, and passes from 00:01 UTC on 2027-01-01. Round 21 pinned that test's clock on `Testing`
  (`e8adb96e`); carrying that change would make the pull request into `main` more than a re-date,
  so it carries none, and the pull request is opened on 2027-01-01 UTC, so that its first backend
  run falls on a date the test passes, as do the `main` push run and the tag's runs that day. A
  run before then fails that test, and a failed required lane is not re-run to get green.
- **The browser walk.** `acceptance/release-walk.mjs` now expects "1 Jan 2027" by default.
- **The first CI run on 2027-01-01.** Pull request 169, the pull request into `main` from `1212b34e`
  (head `2020e9cd`), had its first CI run on 2027-01-01 from 00:07Z. Two lanes failed, and the
  `CI passed` aggregate with them. Its Web UI tests lane failed six Console tests in five files that
  had passed on 2026-12-31: they assumed the run year was 2026. The Console prints a date's year
  only when it is not the current year, so their 2026 fixtures now print with one: in
  `RuleSheet.test.tsx` the newest alert's row ("25 Oct 06:12") and the case window of minutes, whose
  label now holds "29 Oct 2026"; in `TimeRangePicker.round19.test.tsx` the phone label of a window
  since 12 Dec, which is dropped when it equals the full label; in `AuditPage.test.tsx` the record
  announcement ("25 Oct 14:58"); in `team-range.round19.test.tsx` the "23 Nov" day cell; and in
  `RunbookPanel.test.tsx` the "Matched automatically" line. They fail on `Testing` (`afcf7289`) and
  on `main` (`1212b34e`) alike. The fix, made on `Testing` first in this change, touches those tests
  only: each pins `Date` alone (`vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime`,
  real timers restored after each test) to an instant of its fixtures' own days, so each expects the
  text it expected on 2026-12-31, in its fixtures' year, on any run date. In five the checked text
  reads as it did on 2026-12-31. The runbook strip, pinned to its fixtures' own time on the day its
  run attached, shows the same-day form that its unchanged pattern allows
  ("Matched automatically · 12:52 UTC", where the run of 2026-12-31 showed
  "Matched automatically · Oct 28, 12:52 UTC"), and `model.test.ts` covers the line's other forms.
  The Team activity test builds its page's update time again after the pin, so the page is not
  stamped weeks after its own clock. The whole Console suite of each tree, run unshifted and with
  its clock shifted to 2027-06-15, to 23:30 UTC on 2027-12-31 and to 2028-02-29, found no other test
  that reads the run date. The same run's backend lane failed two tests in
  `backend/tests/test_hunt_leads.py` (`test_suppressions_bound_expire_and_mark_the_lead` and
  `test_promote_makes_a_held_case_and_refuses_a_second`): `GET /api/hunts/leads` lists the last 14
  review dates up to the run date by default, and the run in these tests reviews the fixed corpus
  date 2026-12-14, so from 2026-12-28 UTC the default list misses its leads. Round 21 had pinned the
  clocks those routes read on `Testing` (ruling I46, in `e8adb96e`), where both pass. The Round 13
  Demo numbering test of the bullet above passed in that run, as that bullet expected. The same
  test-only changes are carried into pull request 169: the six Console pins, whose hunks apply to
  `main`'s copies (three of which differ from `Testing`'s elsewhere), and `Testing`'s hunt leads pin
  unchanged. The bullet above left the Round 13 pin out to keep the pull request a re-date; the pull
  request now carries test fixes, but only for tests that fail, so that test, which passes from
  2027-01-01, still has no pin on `main`, and neither have the other tests that ruling I46 pinned on
  `Testing`, which fail on `main` later on the wall clock: one case of
  `test_runbook_trial_shadow.py` from 2027-01-30, five of `test_investigator_mode_trial.py` from
  2027-03-16, one each of `test_hunt_demo.py` and `test_hunt_finalize_resume.py` from 2027-04-01 and
  one of `test_runbook_stores.py` from 2027-10-01 (UTC; on `main` each passes on the day before its
  date and fails on the day after). A run of pull request 169, of its `main` push or of the tag on
  or after one of those dates fails that lane. Pull request 169 therefore carries the re-date, its
  records and these test fixes: a second part of the same one-off exception, with no product code,
  and the release page's introduction and the promotion step of its tag checklist say so.

## Part 2b, after the tag (2027-01-01)

The records change after the tag (REL-D26, SPEC section 5.10) is on `Testing`, not promoted;
`main` keeps the tree that was tagged.

- **The merge.** Pull request 169 (from `1212b34e`: the re-date, its records and the calendar
  test fix) passed every check on its head `1d47bc3f` (23 passed, the two Stable documentation
  jobs skipped as on every pull request, `CI passed` at 07:02Z), with `main` still at
  `1212b34e` and no review thread open, and the orchestrator squash-merged it on 2027-01-01 at
  07:03Z as `3099f94a988e6731263e802356c7dc82dee8c95e` (tree `f84c1e2d`, the head's tree).
- **The `main` push runs.** CI run 53104342791 passed all 22 jobs (`CI passed` at 07:35Z), and
  Documentation run 53104342809 passed (the validation job; its two Stable jobs run on a tag
  only).
- **The browser check of the `main` commit (REL-D27, the second receipt).** The walk
  (`release-walk.mjs`, `RECEIPT_STAGE=main`, every phase, the full sweep) ran from 07:22Z to
  07:43Z on a build of `3099f94a` stamped `TLSOC_VERSION=0.2.1`, `TLSOC_RELEASE_CHANNEL=stable`,
  the full SHA and `TLSOC_BUILD_DATE=2027-01-01T07:03:26+00:00`, with the backend stamped alike.
  It passed: 44 of 44 interaction checks; 632 sweep loads with 0 overflow, 0 blank, 0 serious
  or critical axe findings and 0 unexplained errors or failed requests; the badge
  "v0.2.1 · Stable", What's new "Released 1 Jan 2027", and the Console and backend stamps
  matching; 3,828 modules, an entry chunk of 318,067 B and a Chat route of 326,139 B, first
  paint 34 of 34, lint 0 errors and 0 warnings, the design gates, `check:types` without drift
  (355 paths) and `test:strict` over 969 files (11,901 passed, 1 skipped). Its receipt is
  `acceptance/receipt-3099f94a988e6731263e802356c7dc82dee8c95e.md`, committed unchanged (its
  Screenshots line repeats the last folder name of `SHOTS_DIR`, "shots/shots/", cosmetic); the
  rows the sandbox cannot run stay deferred to M5.
- **The independent verifier.** With its own servers and its own Playwright script (axe-core
  4.12.1), over 88 loads, it passed every Console, identity, date and first-run check (80
  Console loads and 4 setup loads with 0 overflow, 0 blank, 0 serious or critical findings, 0
  page or console errors and 0 bad responses; the entry chunk and Chat route recomputed to the
  same bytes), and failed one check it added beyond the walk: the Help Center's What's new page
  (`/docs/0.2/releases/whats-new/`) has serious axe findings at 1440x900 and 390x844 in Light
  and Dark. They are link-name, 47 focusable nameless links around the screenshots hidden for
  the other theme (`[![alt](x-light.webp#only-light)](x-light.webp)` and its dark twin), and,
  in Light only, color-contrast, `#737373` on `#efefef`, `#f1f1f1` or `#f5f5f5` at 4.12 to
  4.34:1 against 4.5:1 (the search button's label, the navigation links and the phone table of
  contents label), site-wide in Light (17 nodes on `/docs/0.2/`, 41 on
  `/docs/0.2/releases/0.2.1/`). Both predate 0.2.1: v0.2.0's What's new page already had 70
  `#only-light` and `#only-dark` figure references, and `docs/stylesheets/extra.css` has
  changed no colour since v0.2.0, only its font variables. The walk's Help Center rows H1 to H4
  never run axe. Its minor notes on the walker's report: 656 screenshots (632 JPEG, 24 PNG), not
  657, and the quoted "welcome heading" is the dialog's eyebrow line.
- **The maintainer's decision** (2027-01-01 08:26Z): tag v0.2.1 that day and fix the Help Center
  findings in 0.2.2. A suggested task was queued for the fix and for adding axe to the walk's
  Help Center phase; the findings are in `docs/releases/known-limitations.md` under Version
  0.2.1, and its 0.2.2 section names the fix as planned.
- **Pull request 170.** The calendar test fix into `Testing` (the six Console test pins and
  their records; test files and records only) was merged by the maintainer at 09:26Z as
  `3f671b60`; its push runs passed (CI run 53119148912, `CI passed` at 10:10Z, and
  Documentation run 53119148817).
- **The tag.** The maintainer pushed the annotated tag `v0.2.1` (M4): tag object
  `86fa621c81d581d66a8f8ba379308d68c2eca935`, commit `3099f94a988e6731263e802356c7dc82dee8c95e`,
  tagger date 2027-01-01T19:46:17Z (UTC), subject "Agentic SOC 0.2.1". `main` was still
  `3099f94a` when the release workflow ran.
- **The tag's runs**, all started at 19:46:33Z, passed. CI run 53190112424: 22 of 22 jobs,
  `CI passed` included. Stable release images and update plan run 53190112460: its one job,
  "Publish signed Stable release", ran from 19:46:37Z to 20:36:31Z; it built the three
  dual-platform images, signed each keyless with cosign and verified the signature against the
  release workflow's identity, pulled each anonymously for linux/amd64 and linux/arm64 (six
  "verified anonymous Docker pull" lines), read each back anonymously with its release labels
  (version 0.2.1, revision `3099f94a`, the source, created, channel stable, state schema 1),
  attested the build provenance, uploaded and verified the signed update plan and its Sigstore
  bundle, published the GitHub Release (20:35:58Z), and then published the Stable convenience
  tags `v0.2.1` for the backend, the webui and the updater. Documentation run 53190112426: 3 of
  3 jobs (validate, assemble and deploy the Stable documentation).
- **Published.** The digests: backend
  `ghcr.io/arydestroyer/kavach-agenticsoc/backend@sha256:ddc765530de6e3cfd28701485fbc677b1606eb2e1462d0fca2e6992d8b2210f6`,
  webui
  `ghcr.io/arydestroyer/kavach-agenticsoc/webui@sha256:4f03a351fb615ff9699dceb3ad9a2ba31878dcd1e6dad920ce844706310214dc`
  and updater
  `ghcr.io/arydestroyer/kavach-agenticsoc/updater@sha256:2f4ea45e70d92929f61c9855793b3066da80c76f07607d845f1a5aba8fea70db`.
  The GitHub Release "Agentic SOC v0.2.1" (id 506880308) was published at 20:35:58Z, neither a
  draft nor a prerelease, on `3099f94a`, with a body of 41,437 characters and the assets
  `upgrade-plan.json` (2,141 B) and `upgrade-plan.sigstore.json` (10,532 B). The plan reads
  schema 1, product agentic-soc, tag v0.2.1 on `3099f94a` with published_at 19:46:17Z, sources
  `>=0.1.1,<0.3.0`, the postgres state backend, state schema 1, migration `none`, a backup
  required, updater protocol 1, the Compose SHA-256
  `e3f7ecbb0f749cc9d88f4392c58c9a63ddbd064e80ecde9f21fe9de199086fd4`, rollout timeouts of 300
  s (backend), 180 s (webui) and 30 s of observation, and the three digests above. The public
  `versions.json` lists 0.2 as "0.2 (Stable)" with the `latest` and `stable` aliases and 0.1 as
  "0.1 (Stable)" with none, and `/0.2/releases/whats-new/` reads "Released 1 January 2027".
- **The walker's side findings** (developer tooling, no product defect): stopping
  `scripts/run-demo.sh` by its pid leaves its Vite dev server running (the trap stops npm, not
  its grandchild); `TLSOC_DOCS_PYTHON` refuses a virtual environment's interpreter because
  `scripts/run_docs_bundle.py` resolves the path through the symlink; and the receipt's
  screenshot line repeats the last folder name of `SHOTS_DIR`.
- **Still open.** M5 (the maintainer's): the canonical acceptance, a v0.1.1 bootstrap on
  PostgreSQL Compose with `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in
  `.env` first, the Console update from a bootstrapped 0.2.0 and the rollback to 0.2.0. Until it
  passes, v0.1.1 stays the last Stable release verified as installable (REL-D15); v0.2.1 is
  published and signed. M6 (the maintainer's): the check on an iOS device that focusing the chat
  composer and the Hunts and Health inputs does not zoom, which has no recorded result. The Help
  Center fix is 0.2.2's. `main` still lacks ruling I46's later
  test pins: on `main`'s tree `test_runbook_trial_shadow.py` fails from 2027-01-30,
  `test_investigator_mode_trial.py` from 2027-03-16, `test_hunt_demo.py` and
  `test_hunt_finalize_resume.py` from 2027-04-01 and `test_runbook_stores.py` from 2027-10-01
  (UTC); `Testing` has them, and they reach `main` with 0.2.2.

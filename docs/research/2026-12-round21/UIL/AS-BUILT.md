# R21-UIL as built: one loading language for the Console

Package UIL of Round 21, parts A and B of `UIL/SPEC.md` with SIGNOFF S3 and S4, built on the
round base `05583ede` on branch `r21/uil` in three commits: part A (the language, its
primitives and its guard), part B (the page sweep) and this record with the measurements.
Console only: no backend, API, store or dependency change, and `engine/case_manager.py`,
`engine/risk.py` and `engine/signatures.py` are untouched.

## What shipped

### Part A: the language and its primitives

* `design-system/loading.tsx`: `LoadingState` is a box with its static frame (`aria-busy`,
  `data-loading-layout`, `data-loading-presence`) and, inside it, one status element
  (`role="status"`, `data-loading-status`, the ring and the label) that carries `.loading-reveal`
  and, when it continues a wait, `data-loading-continued` and `--loading-elapsed`. New props
  `presence` (`ring` or `frame`), `reveal` and `startedAt`; `LoadingGlyph size="xs"`;
  `LoadingShape` loses `page`.
* `styles/theme.css`: the 200 ms reveal in CSS (`.loading-reveal`, the reduced-motion hold),
  `.loading-land`, `.console-spin` at 1.35 s, and the route outlines (`.route-frame`, keyed by
  `data-route-fallback`: a title bar, a strip on the strip pages, a rail on Settings, no title on
  Case Manager and Chat). `styles/activity.css`: one period, 1.35 s.
* `PageSkeleton` draws the outline and is the navigation's wait clock (`markRouteStart`,
  `routeStartedAt`, `routePage`, `holdRouteWait`); `App` opens the wait on the render that returns
  the shell; `routeLoadingLabel` in `nav.ts`; the boot spinner keeps its own reveal.
* New lazy modules `RegionLoadingState` (with `useLoadingTurn`) and `PageBodyFrame`.
* `KpiTile loading` and `KpiStrip loading` ("Loading figures" once, for screen readers); a static
  `LoadingNumeral`; `DataTable` draws its first load from its own columns (six rows by default)
  and takes `loadingPage` and `loadingPrimary`; `RefreshButton` turns only after its own press;
  `DelayedLoadingState` is the shared loader; `HealthDiagnostics` and `AutoCloseReviewModule`
  take `loadingPage`. Removed: `useDelayedFlag`, `SkeletonCard`, `Stagger`.
* The four guard rules (`inline-spinner`, `page-local-pulse`, `text-only-loading`,
  `page-layout-in-page`) and `guard-allow/UIL.json`; the docs (`ui-standard.md` "Motion and
  loading" as L1 to L12, `design-system.md` "Loading feedback") and the catalogue.
* SIGNOFF S4: `Wizard.tsx` and `NotificationBell.tsx` import `LoadingState` from
  `@/design-system/loading`.

### Part B: the sweep

* **7.1 Inner page loaders.** Models (tabs that need data disabled while loading), Cost, Auto-tuning
  and Standup draw `PageBodyFrame` with the exported strip constants (`MODELS_TILES`,
  `COST_TILES`, `TUNING_TILES`, `STANDUP_TILES`) that their loaded strips also draw; Case detail's
  loader is a region of `case_manager` and the hidden title keeps its row height; Dashboards, Chat
  and Reports render the route outline for their own page; the report library draws a body frame;
  Inbox draws its Notifications panel with one region; Settings draws its grid with the rail frame
  and a region; Campaigns draws its table.
* **7.2 Regions.** Every first-load loader on the pages of SPEC section 3 joins its page's wait:
  Overview (tiles `loading`, one "Loading figures" beside the strip, four frames as regions),
  Metrics (strip, module frames, the Performance and Posture tab loaders), Cases, Case Manager
  (queue and the case chat's restoring loader), Knowledge, Memory, Runbooks (strip, library table,
  Trials panel, editor and trial frames), Agent effectiveness (Agent health, the auto-close review
  fallback and module, the evidence), Chat (the history rail's six static rows, the starter frames
  under "Loading suggestions", the restoring conversation as the primary region), Hunts (the page
  loader and the report it hands to), Settings and Health, Logs (eight static rows under "Loading
  events", the field lists as a static line until they hold the ring), the report library,
  Campaigns, Sources, Jobs, Team activity, Entity investigation, Approvals, Agent personas,
  Baseline and Audit log.
* **7.3 Layout shift.** The Trials panel body holds one trial row's height in every state (no
  trial, one trial, loading); a viewer who cannot publish sees no panel while it loads; the
  library frame draws twelve rows on desktop and twelve static rows on a phone.
* **7.4 Text-only "Loading".** The 31 sites of the SPEC table, including the setup wizard's Add a
  source step (one `startedAt` for the wizard's fallback and the flow's), the composer's menu
  items, the waiting buttons that keep their label (Load more, Load more events, Load 200 more,
  Show earlier messages) and the header counts "Loading sources" and "Loading campaigns".
* **7.5 Spinners.** Every lucide `Loader2` and `LoaderCircle` (35 source files) is `LoadingGlyph`;
  running jobs (Case Manager, Inbox, the notification bell, the update stage) carry
  `data-live-marker`; the update panel's reconnect and rollback notes use static glyphs; the
  shell's "Checking" icon is static; the Demo controls show the glyph while busy.
* **7.6 Pulses.** Every page-local pulse is a static frame: the runbook editor, the trial and
  performance views, the trial telemetry tab, the Trials phone list, the Logs rows and the chat
  starter frames. The Live dots and the terminal timeline marker are live markers.
* **7.7 Reload bars.** Inbox, Approvals, Memory, Baseline, the Models Providers grid, Storage and
  retention, the enrichment providers and dashboards show the slim bar on a reload of mounted
  content, never on a first load; Storage and the enrichment providers no longer replace their
  rows with a loader on a reload.
* **Copy.** The sentences of SPEC 8.1 to 8.3; the removed descriptions of 8.2; `docs/USAGE.md` and
  `docs/analyst/overview.md` (8.2), with the knowledge corpus regenerated (1,491 chunks). No other
  Help Center page described first-load captions or refresh motion.
* **Guard.** `UIL.json` holds only the permanent floors of SPEC 6.11 (the two Live dots, the
  terminal timeline marker, the pending window caption in Human vs AI, the header counts of
  Campaigns, Cases and Sources, the hidden case title and the Overview's pending caption and
  switcher value) and the two base entries RBT rewrites (`RuleEditor.tsx`,
  `StartRunbookDialog.tsx`). `W3.json` is deleted (its one entry, the shell's turning update
  glyph, is gone).
* **Measurement.** `UIL/measure-loading.mjs` and `UIL/MEASURE.md` (below).

## Deviations from the SPEC

1. **Folder.** The package folder is `docs/research/2026-12-round21/UIL/`, as the base tree named
   it, not `uil/`.
2. **`PageBodyFrame` props.** Beyond the SPEC it takes `leadFullWidth` and `twoColumnFrom` (the
   Standup frame's attention queue full width above two half panels from `lg`) and
   `stripDensity` (the page's own strip density, so the frame's strip is the loaded strip's
   height).
3. **`KpiTile value` is optional**, so a loading tile needs no value.
4. **Overview posture tiles.** On the window's first posture read the posture tiles draw their
   static numeral bars (`KpiItem.loading`) instead of the caption "Loading {window}", and the strip
   carries the one "Loading figures". The after run found six "Loading" words in one frame there
   (cases and metrics land before posture). The SPEC's floor at that line is kept for what it
   names, the window change (FXD1): a new window still captions the previous window's figures.
5. **Region loaders where the SPEC wrote `LoadingState`.** The Runbooks editor fallback, the
   editor's and the trial view's frames and the trial telemetry fallback are `RegionLoadingState`
   of `runbooks`, so a deep link to a runbook continues the navigation's wait instead of starting a
   second ring.
6. **Performance view label.** The SPEC gave all three `RunbookEditor` frames "Loading the trial";
   the one at its 2306 is the Performance view, so it reads "Loading performance".
7. **Hunts report label.** A report region keeps the page loader's label only when it joins the
   same wait the page loader held (`hunts/page-wait.ts`). `continued` alone could not tell: a
   report opened later is a navigation too, which opens its own wait, and joins it at once.
8. **Field lists.** `FieldSidebar` uses `useLoadingTurn` directly: a static bar one line tall
   while it is a frame, the inline ring "Loading the fields" while it holds the turn.
9. **Trials panel box.** The panel body is a shared minimum height (`TRIALS_BODY_CLASS`, a header
   and one two-line row) for the fallback, the loading table, the no-trial sentence and one trial;
   the fallback is that box with one ring, not a drawn table header.
10. **Agent effectiveness at phone width.** The Agent health and auto-close review boxes are taller
    below 640 px (`max-sm:min-h-[41rem]`) and the header holds the Updated stamp's line during the
    first read; the after run read 0.13 to 0.32 there before, 0.000 after.
11. **Case Manager queue description.** Withdrawn in review (UIL-X7): L5 and UIL-D8 are the rule,
    so the queue's first load carries no description line, like every other first-load region.
12. **F11** covers Overview, Metrics, Cases, Runbooks, Knowledge corpus, Operator memory, Agent
    effectiveness, Hunts, Settings, Cost, Standup, Models, Auto-tuning, Logs and Chat (four
    assertions each; Logs and Chat were added in review, UIL-R5), the two ring hand-overs and the
    frame tiles. The chat page's rail to suggestions hand-over is in
    `chat/workspace/__tests__/loading-turns.round21.test.tsx`.
13. **F13.** The page turn machinery is a chunk many lazy pages share, so the entry names it in
    its preload map; the UIL case asserts that the entry never imports it (or the body frame)
    statically, and that a chunk carries the body frame.
14. **F15** sits in each page's existing test file (Inbox, Approvals, Memory, Baseline, Models,
    Storage, the enrichment editor, dashboards), as the SPEC allows.
15. **RBT.** RBT has not merged into this base: the `RuleEditor.tsx` attribute change (`size="sm"`
    to `size="xs"`) and the removal of the two RBT entries from `UIL.json` wait for the rebase on
    RBT's merged tree (SIGNOFF S3). The four `RunbookEditor.tsx` placeholders are done.

## Measurements

### Entry chunk (stamped as CI builds it, `TLSOC_*` set, `vite build`)

| Tree | Entry |
|---|---|
| R21-BASE `05583ede` | 318,059 B |
| R21-BASE with only the S4 imports | 309,457 B |
| Part A | 310,305 B |
| Part B | 310,055 B (310,009 B unstamped with `npm run build`) |
| After the review fixes (this branch) | 310,091 B |

The S4 imports take the design-system barrel out of the entry (8,602 B). Net, the branch is
8,004 B below the round base and inside the 318,986 B budget and the ledger's 300 B UIL allowance
as the ledger measures it (against the base). Measured apart from S4, UIL's own entry code (the
wait clock, the outline markup, the status element, `routeLoadingLabel`, less the removed page
shape and part B's trims) was +598 B after part B and is +634 B after the review (the navigation
mark kept apart from the wait, UIL-R2, adds 36 B), over the 300 B allowance; the orchestrator rules
on it when it attributes the S4 saving (UIL-R7). No SPEC section 12 fallback was taken. The entry CSS is 275,638 B (272,438 B on the
base): the route outlines and the reveal rules.

### The loading language (`measure-loading.mjs`)

The builder's "light" runs were drawn dark (UIL-X4); the review's rerun, in both themes, is the
record (`UIL/MEASURE.md`, "Review rerun"): at 1440x900 every page meets every budget in both
themes; at 390x844 every page does except Chat (CLS 0.244 light and 0.257 dark, 0.247 on the base,
the start screen's grid). The paragraph below is the builder's.

Full tables in `UIL/MEASURE.md`. Before, at 1440x900: Overview showed 11 moving marks and 10
"Loading" words in one frame, Cases 9 and 9, Metrics 9 and 9, Logs 8 marks, Runbooks 7 and 7 with
CLS 0.103, Knowledge 4 and 4, Memory 5 and 5, and twelve pages chained a page loader inside the
route fallback. After, at 1440x900, every page meets every budget in both themes (one mark, at
most two words, only the route fallback of the page, CLS at most 0.039). At 390x844 every page
meets every budget except Chat (CLS 0.242 light and 0.247 dark, 0.242 before). Runbooks with the
trials read answered empty: 0.006 in seven of eight runs (0.121 before); one run beside another
measurement read 0.046.

### Smoothness (`measure-smoothness.mjs` of Round 19)

On the after build axe reads 0 on all 28 pages and twelve overlays in both themes, and the
reduced-motion context reads 0 non-identity samples on all 28 pages and three overlays in both
themes. Timing (light, medians of three runs): 11 readings over budget before and 3 after (Overview
cold ready 540 against 500, Cases INP 192 against 120, Knowledge route header 150 against 100);
repeated runs overlap between the builds for Cases and Knowledge, and the Overview's cold ready now
waits for the posture figures, because its strip stays `aria-busy` until they land (`UIL/MEASURE.md`,
"Smoothness"). Standup's cold ready fell from 508 to 345 ms and Case Manager's route ready from 302
to 109 ms.

### Tests and gates

* Vitest, the whole suite once (`npm run test:strict`, part B tree before the last fixes): 974
  files, 11,976 passed, 1 skipped, 37 failed in 27 files. Each of the 27 was then fixed (the loading
  copy and structure the SPEC changes: the strip's "Loading figures", "Loading the shift handoff",
  "Loading cost", "Loading notifications", the Add a source names, the earlier messages button,
  the update stage's live marker, the restoring loader's removed description, the posture tiles)
  or, for the nine that timed out under the measurement's load (Runbook editor, Case detail runbook
  close and collaboration errors, account, hunts axe, widget grid, Settings Health, Agent health),
  rerun alone, and every one passes: 22 files and 630 tests in one batch, the others in their own.
* `npx tsc --noEmit` clean; `eslint` on every changed file 0 errors, 0 warnings; `npm run gates`
  passed (37 tokens, contrast on 290 axes, CVD, 365 login composites); `npm run build` clean;
  bundle first paint with `REQUIRE_DIST_BUILD=1` 35 of 35; the grammar guard 39 of 39; F11 55 of
  55; `docs:check`, `check_docs` (99 pages), the knowledge corpus (1,491 chunks), `check_version`,
  release notes, hunt use cases (18), the CI contract (3 workflows, 3 Dockerfiles) and the console
  map contract pass. `check:types` skips here (no backend model change). Backend: none added.
* Dash check on every added line against `05583ede`: 0. Spine check: empty.

## Hand-off

### To later packages

* **RBT rebase.** Change `RuleEditor.tsx`'s select glyph to `size="xs"` (keeping
  `className="size-3.5"`) and delete the two RBT entries from `guard-allow/UIL.json`, which should
  then read 0.
* **RBS part 4** owns `RunbookEditor.tsx` after UIL: its four placeholders are static frames with
  regions of `runbooks` ("Loading the editor", "Loading the trial" twice, "Loading performance").
* **New pages and regions.** A first-load loader is a `RegionLoadingState` of its page (or a
  `DataTable` with `loadingPage`, or `PageBodyFrame`); a page with nothing of its own to draw
  renders `<PageSkeleton page=... />`; a new spinner, pulse, text-only "Loading" or inner page
  loader fails the guard.
* **Chat at phone width** (CHATUI's start layout): the suggestion grid's reserved box is shorter
  than the cards at 390 px, so the column grows by about 380 px when the starters land (CLS 0.24,
  unchanged by UIL: 0.247 on the base, 0.244 and 0.257 after the review).
  *Superseded by `INT.md` section 10.4: the cause was the missing reserve while the list is unread.*
* **Plain first-load `LoadingState`s with a description** (review, UIL-R4): the regions of SPEC
  section 3 carry none now, and `RegionLoadingState` refuses one, but first loads outside that
  sweep still pass a description line: the branding editor, the session policy editor, Security's
  two-factor and single sign-on rows, the model providers grid, the case's threat context, decision
  rationale and timeline panels, the campaign policy, the settings schema, the release source, the
  profile, case activity and the case lineages. A later sweep (or a guard rule) can drop them under
  L5.
* **Below the fold** (review, UIL-X2): where a page's first waiting region starts below the fold,
  no ring is on screen until it is scrolled to (the Runbooks list at phone width, about 1.4 s on the
  measurement's held responses; Agent effectiveness's auto-close review once Agent health lands, at
  1366 and 390 px, about 0.65 s). The strip above them is static frames by design (UIL-D9).
* **Pre-existing, outside UIL** (review, UIL-X12): a keyboard press on a `RefreshButton` without
  `holdFocus` (Cases and others) and on the disabled Load more buttons (Audit log, Hunts leads, the
  Team person sheet, case events) drops focus to the page, and the busy button says nothing to a
  screen reader now that its label no longer reads "Loading". `holdFocus` by default for icon-only
  refresh buttons and `aria-disabled` on waiting Load more buttons would fix it (UIG2 or a later
  UIX pass).
* **Models' tab name** (review, UIL-X6): the tab reads "Catalog" beside "Loading the model
  catalogue"; the Help Center names the tab Catalog, so a rename is a copy decision for the
  spelling guard's owner, with the docs and the knowledge corpus in the same change.

### To REC

* **CHANGELOG** `[Unreleased]`: the text of SPEC section 14 ("Loading is calmer and steadier. ...")
  and its contracts line, plus: "`KpiTile` `value` is optional; `PageBodyFrame` takes
  `leadFullWidth`, `twoColumnFrom` and `stripDensity`; the Overview's posture tiles draw their
  numeral bars on the window's first read, and a window change still captions the previous
  figures." And: "The setup wizard's Add a source step no longer calls itself the source editor."
* **What's new** (0.2.2): title "Calmer loading"; text "Pages now draw their own outline while they
  load, with one ring where your data is coming. A quick page shows no spinner at all, and nothing
  jumps when your data arrives."; one figure pair, Overview mid-load before and after, light and
  dark (the measurement's filmstrips are in the builder's scratch area, not in the repository).
* **Known limitations:** "At phone width the Chat start screen still moves when its suggestions
  arrive (layout shift about 0.24)."; "Where a page's first waiting region starts below the fold
  (the Runbooks list on a phone), no ring is on screen until it is scrolled to."; "The Cyber Defence
  Center counts as ready only when its posture figures land, so its route ready reads later than
  the base (about 168 against 180 ms on repeated runs, 209 against 148 in one)."; "The route outline has four shapes, so a page whose top band
  differs (Audit log's filters, Metrics' tabs) draws its first frame a few pixels from where the
  page lands."; "The route outline shows a figures strip on the Cyber Defence Center and the other
  strip pages even for a viewer whose grants leave the strip out; the page replaces it with its
  notice when it loads."
* **Help Center:** done in part B (`docs/USAGE.md`, `docs/analyst/overview.md`, the knowledge
  corpus).
* **AGENTS.md:** the SOC-domain components line names `LoadingBar` motion without `Stagger`; the
  design-system and webui lines gain `RegionLoadingState`, `PageBodyFrame` and the route outline in
  `theme.css`.
* **ROADMAP:** none required.

## Review (fixer, 2026-12-23)

Two independent reviews (contract and correctness; experience, copy and accessibility) reported 20
findings on `8c203c31`. Each was checked on the branch, and all 20 are confirmed. Seventeen are
fixed in code or in the script, each with a test that fails before and passes after where a test
can hold it; R6 and R7 are records, and X12 is pre-existing and handed on.

| Id | Verdict | Fix |
|---|---|---|
| UIL-R1 | Confirmed: the reviewer's probe printed three rings at the end of the commit task | `useLoadingTurn` also listens in the layout phase, so regions mounted together settle before paint; `RegionLoadingState.paint.round21.test.tsx` reads the DOM at the end of a real commit task without `act` (three rings before, one after) |
| UIL-R2 | Confirmed: a shell re-render with the same key replaced a region's wait | The navigation mark is kept apart from the wait (`markRouteStart` compares the last navigation; a region opens its wait with `openRouteWait`); a PageSkeleton case fails before and passes after |
| UIL-R3 | Confirmed: the restarted-start mutation passed 7 of 7 | The hand-over test joins its regions 300 ms after the wait opened; the mutation now fails |
| UIL-R4 | Confirmed | Thirteen first-load regions drop their description (Memory, Knowledge, Approvals, Agent effectiveness twice, Team activity, Case Manager, Baseline twice, Jobs, Entity investigation, Storage, Health twice); `RegionLoadingState` no longer accepts `description`, so the type check refuses one; the Health bundle case finds the page by its read failure title. Plain first loads outside the sweep are handed on |
| UIL-R5 | Confirmed | F11 runs its four checks on Chat and Logs too (63 tests); the rail to suggestions hand-over, one status before and after, is in `chat/workspace/__tests__/loading-turns.round21.test.tsx` |
| UIL-R6 | Confirmed | `MEASURE.md` gains the 10 ms table, both builds timed in one session, with every page over named and timed twice more; Chat's phone CLS is recorded with its cause |
| UIL-R7 | Confirmed (a ledger ruling) | UIL's own entry code is now +634 B against the 300 B allowance (the R2 fix adds 36 B); recorded for the orchestrator, no trim and no SPEC section 12 fallback taken |
| UIL-R8 | Confirmed | The doc comments sit on `costKpiExplanations`, `modelsTab` and the exported `KpiTile` again |
| UIL-X1 | Confirmed | While the chat layout is pending the restoring loader is a static frame that never joins the wait; one region stays visible over the unseen layout and holds the page's wait (a frame beside a loading rail); the phone's 2.2 s without a ring is gone |
| UIL-X2 | Confirmed; fixed for tables, one case recorded | The table ring sits under the header, near the top of the rows (Runbooks at 1366x768: the ring at y 703, from 803); the Runbooks phone list anchors it the same way. Where the first waiting region starts below the fold no waiting region is on screen, so a viewport-aware ring would change nothing; recorded |
| UIL-X3 | Confirmed | The ring's box covers only the frame rows, its words sit on a quiet backing, and a frame of one or two rows (the Trials panel) takes the inline layout |
| UIL-X4 | Confirmed | The script rewrites `prefs/effective` and `prefs/user`, sets the stored choice and the colour scheme, and stops unless the page draws the theme it measures; both themes rerun (`MEASURE.md`, "Review rerun") |
| UIL-X5 | Confirmed | The Cases phone list draws six static rows of its three lines under the page's one ring; the slim bar stays for reloads |
| UIL-X6 | Confirmed | The Models frame selects the tab the page opens and draws that tab's frame ("Loading cost and budget", "Loading providers"); the Catalog tab name is handed on |
| UIL-X7 | Confirmed | With R4: the queue drops "Preparing the case queue." (deviation 11 withdrawn) |
| UIL-X8 | Confirmed | The settings outline is the page's grid (a hairline, the rail, the content unpanelled, the ring where the page puts it): the ring reads at y 266 to 270 through the hand-over, from 470 then 297 |
| UIL-X9 | Confirmed | The suggestions continue the page's wait from the rail (desktop) or the unseen region (phone; it covers the start stack's unseen wait too, also while the list is unread); no second hold and no gap. Showing the frames at once was tried and reverted: it made the start stack's settling visible (desktop CLS 0.089) |
| UIL-X10 | Confirmed | Frame rows leave the actions column and any column headed for screen readers only empty |
| UIL-X11 | Confirmed | The Audit log region says "Loading audit log", the route fallback's words |
| UIL-X12 | Confirmed, pre-existing | Not changed; handed on (above) |

**After the fixes.** Stamped entry 310,091 B. The loading measurement (review rerun, both themes)
meets every budget at 1440x900 and, but for Chat's pre-existing CLS, at 390x844; the ring-in-view
probe reads 0 or 1 frame on Chat, Cases, Settings, Audit log, Models and Runbooks at desktop
widths. axe reads 0 on 46 surfaces and reduced motion 0 on 37 surfaces, in both themes.

**Tests and gates after the fixes.** The whole Console suite (`npm run test:strict`) on the final
tree: 976 files, 12,031 passed, 1 skipped, 0 failed, nothing on stderr. (A first whole run, taken
right after the measurements, read one failure, the palette's Escape focus case in
`appshell.search.test.tsx`; it passes alone three times out of three and in the second whole run.)
`tsc --noEmit` clean; `eslint` over `src` 0 errors and 0 warnings; `npm run gates` passed (37
tokens, contrast on 290 axes, CVD, 365 login composites); `npm run build` clean; bundle first paint
with `REQUIRE_DIST_BUILD=1` 35 of 35; `docs:check`, `check_docs` (99 pages), the knowledge corpus
(1,491 chunks), `check_version`, release notes, hunt use cases (18) and the CI contract (3
workflows, 3 Dockerfiles) pass; the backend knowledge tests pass. Dash check on every added line
against `05583ede`: 0. Spine check: empty. No backend, store, dependency or entry chunk module
was added.


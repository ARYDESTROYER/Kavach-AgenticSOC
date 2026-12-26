# R21-UIG2 as built: one header grammar, panels for Hunts and Logs, one zone spelling

Package UIG2 of Round 21, parts 1 to 3 of `UIG2/SPEC.md` with SIGNOFF S14, S15 and S16, built
on the wave 1 sign-off base `e5109aaf` on branch `r21/uig2`. Console only: no backend, API,
wire field, store, configuration key, audit action or dependency change (UIG2-D1), and
`engine/case_manager.py`, `engine/risk.py` and `engine/signatures.py` are untouched (the spine
diff against `92ace0fe` is empty).

Commits, in order:

1. `8f887980` part 1: one zone spelling, the stamp, the header menu slot, phone strips.
2. `b709ec3c` part 2: Hunts and Logs on panels, Audit and Team headers.
3. `3024a0e3` part 3: Settings chrome, headers, Models, Personas, Baseline and the rest.
4. `f4c94ebd` part 3: the running review tone, the Settings chrome test and the Investigate
   merge follow-up patch.
5. `e4664e71` the Leads tab's first load without a shift, and `measure-uig2.mjs`.
6. This record.

## What shipped

### Part 1: time, zone and the shared primitives

* `lib/time.ts`: `offsetLabel` prints **UTC** for every zero offset (UIG2-D2), the local
  preference included, reversing the Round 19 "UTC+0" rule; an offset off zero keeps its label
  ("UTC+1", "UTC+5:30"). New `formatStamp(value, { zone, now, seconds })` and `stampIsClock`:
  the stamp density (UIG2-D3) prints the time of day and the zone when the instant is today in
  the zone ("18:50:13 UTC"), else the record form ("22 Dec 2026, 18:50 UTC").
* `soc/appearance.ts`: `BoundTimeFormat` gains `stamp` and `stampIsClock`; `TimeText` gains
  `kind="stamp"`, with the full instant for assistive technology when it prints a clock.
* `PageHeader` gains the `menu` slot (UIG2-D7, rules H1 to H6 in its comment), drawn after
  `actions` in `[data-page-header-menu]` inside `[data-page-header-actions]`.
* `KpiStrip` owns the phone collapse (UIG2-D11): below 640px a strip of more than four tiles
  shows four and **Show all figures (n)** (`aria-expanded`, `aria-controls`), opening itself when
  a hidden tile is pressed; `phoneCollapse={false}` is the one opt-out (Health's subsystem strip).
  The words and the class live in `soc/components/kpi-strip-phone.ts`, which the Overview imports.
* `TimeRangePicker`: the cadence trigger reads **Live off** (UIG2-D9) and its accessible name
  starts with its visible words ("Live off, auto-refresh", "30 sec, auto-refresh every 30
  seconds"); the refreshed stamp uses `formatStamp` from `@/lib/time` and the picker's own
  `formatStamp` export is gone.
* The release badge (15.3, SIGNOFF S16): the version stays visible at every width and the
  accessible name gains the channel word ("Agentic SOC v0.2.2, Testing, Pre-release integration
  build"). UIG2-D12 (the channel word alone below 30rem) is not built.

### Part 2: Hunts, Logs, Audit and Team

* Hunts (UIG2-D10, D14, D27, D28): no Demo chip in the header (the page's one `DemoNotice`
  says it); the state is a dot and words (`Mark`), Off and On neutral, Paused warning, Running in
  the info tone of a running job (SIGNOFF S13; `RUNNING_TONE`, a merge follow-up below); on the
  Schedule tab the header has no action and the tab's bar holds Run now and Turn on, with
  **Save the plan first.** as Turn on's reason while the plan is unsaved and no Demo sentence in
  the bar; **Set up the review** moves focus to the Schedule tab. The report's day list is a
  **By day** panel captioned with the zone; Sources reviewed, Leads, Methods, Random review and
  Data problems are panels; a report lead is a row (no border) with an h4 and its AI note an h5;
  the run line reads Started, Ran (one time under a minute) or Stopped, from the run's state.
  A lead's desktop actions are the **Grade** rail, **Promote** and one **More actions** menu
  (Investigate, Mark benign), disabled in Demo; a dialog opened from the menu returns focus to
  the trigger. The Leads tab: one **Leads** panel counting its rows once, selection controls in
  its title row only while something is selected, **Shortcuts** opening the key list, the phone
  list on a panel captioned with the zone, no Demo titles.
* Logs (UIG2-D8, D15, D16, D21): the picker is `size="sm"` and the title sits at 89px; Refresh
  is one `RefreshButton` bound to the search phase; **Shortcuts** is a ghost button in the menu
  slot from 640px, set up as Audit's (it names the `?` key and the dialog, and focus returns to it
  when the dialog closes); Fields, the entity band, the chart (**Events over time** with its bar
  width as the explain caption) and the results are panels; the table and, on a phone, the event
  list sit flush in the results panel. Source names are whole in the strip (no 12rem cap) and
  `shortSourceName` no longer cuts by characters; the table's Source column fits the longest
  short name of the searched sources between 132px and 224px when the room left holds that width,
  else it stays at 132px (`logs/explorer/source-width.ts`, a cached canvas measure in a body
  cell's own font with a per character estimate when there is no canvas). Queries sent has no
  border.
* Audit: Shortcuts is a labelled ghost button in the menu slot (not on a phone), `?` still opens
  the dialog, and focus returns to the button; the scope line says "times in UTC" at offset zero.
* Team activity: the picker is `size="sm"` (UIG2-D21).
* `soc/__tests__/uig2-grammar.test.ts` holds the package's source checks (UIG2-D24).

### Part 3: the rest

* Settings chrome (UIG2-D13, 5.8): `SettingsSection` caps its groups container
  (`data-settings-groups`) at 44rem for a form section, not the section; Settings drops
  `saveWidth` and the form cap from the view-only notice, the grants-unknown notice, the save bar
  and the save note. The title row, Ask about this, the notices, the save bar and the save note
  share the column's right edge in every section. SPEC 15.1 and 15.2 are not built (S15).
* Runbooks (UIG2-D29): New runbook is the one primary action; with `canWrite` the menu slot holds
  **More actions** (Import Markdown, Export all as Markdown), without it one ghost **Export all**
  named **Export all as Markdown**.
* Inbox (UIG2-D23): Preferences moves to the menu slot as a ghost button.
* Dashboards (UIG2-D22): at the 24-board limit the disabled header button has no native title.
* Baseline (UIG2-D17): the policy panel takes the page width; the switch row's content box keeps
  the row cap, one rule across the panel divides it from the fields, and the fields take three
  columns from 1280px.
* Entity investigation (UIG2-D18): the idle **How an investigation works** panel and
  `INVESTIGATE_STEPS` are gone. The case facts in UIG1's words (UIG2-D26) wait for UIG1 (below).
* Personas (UIG2-D19): the bare mark in the muted ink on the title line, no icon chip, no icon in
  the value badges. Models: the capability cell is one line ("1M context, 128K out" and a **+N**
  text button whose name and tooltip use the same words; `fmtWindow` rounds 999,500 to 1M and
  999,499 to 999K).
* Knowledge (UIG2-D20): **No threat-intel notes yet** (first use) and **No resolved cases
  indexed yet** (no data).
* Health: Checked and the newest audit row are stamps ("Checked 18:50:13 UTC").
* Chat (UIG2-D4, 5.10): the catch-up line names the operator zone after a clock label ("Since
  09:12 (UTC): ..."), counts the suffix against the 160-character budget and drops clauses from
  the end, keeping one; `useStartStack` exposes the zone and the thread line passes it.
* Hunts Leads tab: the Suppressions panel waits until the leads have first loaded or failed (a
  0.08 first-load shift on the seeded Demo, now 0; found by the measurements), then stays through
  later reads.

## Deviations

* **Investigate fact words (UIG2-D26) are a merge follow-up**, as SIGNOFF S14 allows: UIG1's
  `fact-words.tsx` is not on the base. `merge-followup-investigate-facts.patch` (this folder)
  converts the result card to `AiVerdictWord labelled={false}`, `RiskFigure` and
  `ConfidenceFigure suffix=" confidence"` beside `CaseStatus` in a baseline row, and the recent
  rows to `AiVerdictWord labelled={false}` and `RiskFigure`; adds
  `Investigate.facts.round21.test.tsx` (three cases); and deletes the `soc/pages/Investigate.tsx`
  entry from UIG1's `fact-grammar.guard.test.ts` `ALLOWANCE` (the only allow entry UIG2 touches,
  and it shrinks it). Checked on a scratch merge of the UIG1 branch at `eeb13174`: tsc, eslint,
  the Investigate suites and the fact grammar guard pass, and the new test fails before the
  conversion. Apply after UIG1 merges (`git apply --3way`); if UIG1's merged API differs, follow
  it (SPEC risks table).
* **`RUNNING_TONE` in `HuntsPage.tsx`** stands for UIG1's `jobState('running').tone` until UIG1
  merges; it is `info`, the value UIG1's branch returns (SIGNOFF S13). The merge step swaps the
  constant for the call; nothing changes on screen.
* **By day is a level 2 panel**, not level 3: under the page's h1 with no h2 between, an h3 fails
  axe's heading order. The report pane's panels are h3 under the report header's h2.
* **The Logs entity band's panel is a `div`**: the band is itself a named section, so a second
  section would name it twice.
* **Shortcuts on Logs** is left out below 640px by `useMediaQuery('(max-width: 639.98px)')`, the
  query Audit uses (changed by the review fixes, below).
* **Settings chrome tests**: besides `settings-chrome.round21.test.tsx`, the page-level checks
  (the save note and the view-only notice carry no cap) sit in `settings.render.test.tsx`, which
  already renders the page with live grants.
* **The measurement script** is at `UIG2/measure-uig2.mjs` (the round's folder is upper case);
  it reads the address and the account from `CONSOLE_URL`, `CONSOLE_USER` and
  `CONSOLE_PASSWORD`, and Playwright from its resolution path or `PLAYWRIGHT_MODULE`.
* **"Before" is the wave 1 base** `e5109aaf` (FIX, RBT, UIL, RBS part 1, KGD part 1 and SRC part
  1), not the tree with KGD part 2, SRC part 2 and UIG1 merged, which did not exist when UIG2 was
  built. The merge step reruns the script on the merged tree.

## Measurements

Seeded Demo, production builds of the base (before) and of this branch (after) served against
the same backend, unthrottled, on a shared machine (load average 5 to 11 from other agents).

**Entry chunk** (`npm run build` stamped as CI builds it: version 0.2.2, channel testing, a
40-character SHA and an ISO date): 310,091 B before, 310,115 B after, **+24 B** (budget 80 B).
Unstamped: 310,045 B before, 310,069 B after, +24 B. `bundle-first-paint.test.ts` with
`REQUIRE_DIST_BUILD=1`: 36 of 36 pass. No new chunk.

**First-load layout shift at 1440px** (budget 0.05 and never above before):

| Page | Before | After |
|---|---|---|
| Hunts, Leads | 0.0818 | 0 (after the Suppressions fix; 0.0818 in the first after run) |
| Hunts, Schedule | 0.0013 | 0.0010 |
| Logs | 0.0271 | 0.0273 |
| Audit | 0.0014 | 0.0014 |
| Dashboards | 0.0180 | 0.0180 |
| Runbooks | 0.0071 | 0.0071 (median of three; one run read 0.0115 when the trials columns arrived late, a timing variance that exists before too) |
| Hunts Reports, Inbox, Baseline, Entity investigation, Personas, Models, Knowledge, Team activity, Settings (Data scope, Health, Roles), Cases, Standup, Metrics, Cost, Chat, Overview | 0 | 0 |

Logs' 0.027 is the table header settling as the results land, the same before and after.

**First-load layout shift at 390px**: Cases 0.0001, Standup 0, Metrics 0.0165, Cost 0, Team
activity 0.0029, before and after alike.

**Title top**: 89px at 1440 and 88px at 1920 on every page measured; Logs and Team activity
read 91px before (their 36px pickers) and 89px after. The chat page's heading sits at 55px in
both builds (its own start layout, outside UIG2).

**Live off**: on Logs ("Live off, auto-refresh") and the Overview ("Live, auto-refresh"), the
trigger's text fits at 100% and with the root font size at 200% (`w-28` kept).

**Settings**: in all 32 sections at 1440 and 1920, the title row, the save note and the
view-only notice end at the column's right edge, and every form section's groups are 704px
wide. Before: 21 sections had the title row and save note at 1248px against a 1416px column at
1440 (1896 at 1920).

**Logs table**: no horizontal overflow at 1280, 1440 and 1920, with Fields shown and hidden, and
no page scroll (before and after).

**Phone (390 and 320)**: no horizontal page scroll on any page; the release badge is 111px at 390
(text "v0.2.2 · Testing") and 55px at 320; Cases, Standup, Metrics and Cost show four figures and
**Show all figures (n)** (7, 6, 6, 7). Before, those strips had no collapse.

**axe** (WCAG 2.0 to 2.2 A and AA) on the 23 pages, light and dark: 0 violations, before and
after. **Reduced motion**: no running transform animation after a route change on any page,
light and dark.

**Gates**: tsc clean; eslint clean on every changed file; `npm run gates` (37 tokens, contrast on
290 axes, no new arbitrary text size or raw hex, CVD separable, 365 login accent composites);
`docs:check`; the console map contract; `check_version`, `build_release_notes --check`,
`build_hunt_usecases --check`, `check_docs` (102 pages), `check_ci_contract`,
`build_app_knowledge --check` (1,530 chunks) and `build_key_guides --check` pass. `check:types`
skips (no backend change). Vitest: the 50 changed or added test files and the Hunts, Logs,
Health and chat starter folders, 83 files and 1,156 tests, pass; the earlier part runs covered
Overview, Standup, Analytics, Team, Runbooks, Cost, Cases, Settings, the guards and the
loading language. A full `vitest run` on the loaded machine timed out three unrelated tests at
5 seconds (overview drill-down depth, independent drill-down, prompt library), which pass when run
alone with a longer timeout; the merge step's `test:strict` is the full gate.

## Screenshots

Seeded Demo, device scale factor 2, light and dark, 1440 and 390, in the round's scratch shots
folder under `UIG2/after` (this branch) and `UIG2/before` (the base), 68 each, named
`<page>-<theme>-<width>.png` for: `hunts_reports`, `hunts_leads`, `hunts_schedule`, `logs`,
`settings_data_scope`, `runbooks`, `investigate`, `audit`, `inbox`, `models`, `personas`,
`baseline`, `knowledge`, `settings_health`, `cases`, `overview`, `chat`. The reviewers' pairs
are Hunts (the three tabs), Logs, Settings Data scope, Runbooks and Entity investigation. The
`hunts_leads` after shots were taken before the Suppressions fix; the fix changes the load, not
the settled page.

## Hand-offs

### To later packages and the merge step

* Merge step: apply `merge-followup-investigate-facts.patch` once UIG1 is on the tree, swap
  `RUNNING_TONE` for `jobState('running').tone`, run `test:strict`, and rerun `measure-uig2.mjs`
  on the merged tree (the before readings above are the wave 1 base).
* RBS part 4 and TOUR: the `menu` slot is `[data-page-header-menu]` inside
  `[data-page-header-actions]`; H1 to H6 are in `PageHeader`'s comment. A tour step naming a
  header menu anchors there.
* SRC part 2 (the source page) and any page with a figure strip: `KpiStrip` collapses above four
  tiles below 640px by default; pass `phoneCollapse={false}` only for a strip that must show all.
* Every package: `offsetLabel(0)` is "UTC"; use `kind="stamp"` for a reading's own time; the
  cadence trigger's visible words are **Live off**, **Live** or the interval.
* UIL: no guard rule and no allow entry changed; the loading language is unchanged.

### To R21-REC

* **CHANGELOG `[Unreleased]`**, user facing: "Hunts and Logs now sit on the Console's panels; a
  lead's actions are a grade rail, Promote and one menu. Logs shows source names whole where they
  fit. The Baseline policy uses the page's full width, Entity investigation no longer shows an
  idle steps panel, Personas and Models rows are calmer, and Knowledge's empty lists say what is
  missing. Every time names its zone one way: UTC is always "UTC". Health says when it last
  checked as "Checked 18:50:13 UTC". The chat catch-up line names its zone. Page headers follow
  one rule for actions: one primary action, one button or menu for the rest, labelled Shortcuts
  on Logs and Audit. The auto-refresh control reads Live off. On a phone the figure strips show
  four figures until you ask for all, and the version badge's name includes its channel. In
  Settings, Ask about this and the save bar sit on one right edge in every section." Once the
  merge applies the Investigate patch, add "Entity investigation shows its case facts as words."
  Contracts: "`PageHeader` `menu`; `KpiStrip` `phoneCollapse`; `kpi-strip-phone.ts`; `TimeText`
  `stamp`; `formatStamp` and `stampIsClock` in `@/lib/time` (the picker's `formatStamp` export
  removed); `offsetLabel(0)` is `UTC`, reversing the Round 19 offset rule; the cadence trigger's
  accessible name; the release badge's accessible name gains the channel."
* **What's new 0.2.2** highlight: "Cleaner Hunts and Logs. The daily event review's reports and
  the Logs explorer now use the same panels as the rest of the Console, a lead's actions are a
  grade rail, Promote and one menu, and source names show whole." Screenshots: `hunts_reports`
  and `logs`, light and dark, 1440, from `UIG2/after`.
* **Help Center**: `analyst/logs-search.md` (the header holds the time range, **Live off** or
  **Live**, **Refresh results** and **Shortcuts**; the panels; whole names; the chart's bar
  caption); `analyst/daily-event-review.md` (the report's panels, the run line, a lead's
  **Grade**, **Promote** and **More actions**, the **By day** list, the Schedule tab's bar holding
  Run now and Turn on, and the lead screenshot's alt text); `analyst/investigation.md` (no steps
  panel; the facts as words after the merge); `administration/audit-log.md` (the Shortcuts
  button); `administration/settings.md` (the chrome's one right edge; the release badge keeps its
  version on a phone and its name includes the channel); `administration/customization.md`
  ("Europe/London, UTC" in place of "UTC+0"); `analyst/chat.md` (the catch-up line names its
  zone).
* **`docs/development/ui-standard.md`**: page anatomy gains H1 to H6 and the `menu` slot; the
  figure strip's phone collapse and its one opt-out; Hunts and Logs on panels; the stamp density
  and the one zone spelling ("UTC" for every zero offset, operator zones in parentheses); the
  catch-up example "Since 09:12 (UTC): ..."; the cadence trigger's words; Settings chrome spans
  the column while form groups keep 44rem; the release badge's accessible name.
* **AGENTS.md**: the layout lines for `logs/explorer/source-width.ts` and
  `components/kpi-strip-phone.ts`; the Round 21 bullet's UIG2 clause.
* **Known limitations (0.2.2)**: the chat catch-up label and the starter cards stay in the
  operator zone (named), not the viewer's; a source name longer than the room left still
  truncates in the Logs table, where the Source column then stays at 132px so Message keeps the
  room (its whole name is in the strip and the cell's title); a model row
  with cache or batch rates is taller than one without; the Help Center, a chat report's page and
  a dashboard board keep their header controls; Settings form sections keep the 44rem measure, so
  their panels end short of the column on wide screens (SPEC 15.1 not built, the operator's
  Round 14 choice), and at 1920px Ask about this and the save bar end about 650px past the form
  groups; on a 390px phone the version badge takes about a quarter of the top bar (SIGNOFF S16
  keeps the version visible).
* **ROADMAP (Round 21)**: move the Baseline policy into Settings; chat starter labels and cards
  in the viewer's zone (server and client); page-scoped actions in the command palette
  (Shortcuts there); move the board view's menu into the `menu` slot.
* Console map and knowledge corpus: current (the contract test and `--check` pass); regenerate
  after the merge if the merged tree's checks ask for it.

## Review fixes

Two reviews of `43efcc2f`: review A (contract, correctness and the non-negotiables, R1 to R10)
and review B (experience, copy, accessibility and the loading and grammar rules, UX-1 to UX-13).
The fixer checked each finding on the branch. The confirmed ones are fixed in `b21db775` and `7ef0e481` (the cell font, R3), each
with a test that fails on `43efcc2f` and passes after, except where the table says otherwise.
The stopped agent before the fixer left nothing uncommitted.

| Finding | Verdict | What was done |
|---|---|---|
| R1 | Confirmed | `Chat.starters.test.tsx` failed at line 368 on the branch (the line now reads "Since 09:12 (Europe/London): ..."); the pin expects the zone. |
| R2 | Confirmed | A filter change empties `rows`, so the `rows \|\| error` gate unmounted Suppressions and read its list again. It now waits only for the first answer (`leadsSettled`). New case: change State with the next read pending; the panel stays and its list was read once. |
| R3 | Confirmed, and wider | Besides the read during render, two more faults kept the cell font from ever being used: the selector list `'[data-testid="logs-table"] td, [data-testid="logs-table"]'` answers in document order, so it returned the table before any cell; and in Chromium the computed `font` shorthand reads empty for the time cell (its tabular figures are a longhand the shorthand cannot spell; seen in the seeded Demo, where the cells are 13px Inter, not the 12px sans-serif the fallback measured). A layout effect now reads a body cell (else the table) after a commit with a table in it, builds the canvas font from the longhands, and corrects the width before the table's first paint; before that the fallback is text-xs at the root font size in the page's font; the names are keyed on their text. New case: a 24px cell whose shorthand reads empty sizes the column on the first answer. |
| R4 | Confirmed | The mutation survived. New case stubs the region width: the name's width plus one pixel fits, exactly the name's width stays at 132px, a region narrower than the other columns stays at 132px. |
| R5, UX-12 | Confirmed | `scopeZoneWords`, `RunLineFormat` and `ranLine` moved above the comments they had displaced. |
| R6 | Confirmed | Logs uses `useMediaQuery('(max-width: 639.98px)')` and its Shortcuts names `aria-keyshortcuts="?"` and `aria-haspopup="dialog"`, as Audit's does. |
| R7 | Confirmed | The two doc examples read "Since 09:12 (UTC): ...". |
| R8 | Confirmed | `const sidebar = <FieldSidebar {...sidebarProps} />`. |
| R9 | Plausible, fixed | Not observed. The rounded region width can read half a pixel wide, so `available` keeps one pixel of slack; the R4 case pins it. |
| R10 | Confirmed, hand-off | TOUR's `hunts.state` step anchors on `hunt-state-chip`, which Demo no longer draws (UIG2-D10), so its Demo variant cannot show. For TOUR part 2: anchor the Demo variant on the page's Demo notice or drop it. |
| UX-1 | Confirmed | Radix's modal dialog sends focus on close to its trigger, and the keys dialog has none, so focus fell to the body. Logs now does what Audit does: Shortcuts, or the control focused when `?` was pressed, gets focus back. Two new cases. |
| UX-2 | Confirmed | Forced colours drew every day row's transparent rule in CanvasText. Unselected rows carry `forced-colors:border-l-[Canvas]` and the selected row `forced-colors:border-l-[Highlight]`. |
| UX-3 | Confirmed | `divide-y` on the fieldset ruled above the switch row (the sr-only legend is its first child) and the row cap shortened that rule. No `divide-y`; the cap is on the row's content box (`baseline-enable-content`); one `border-t` across the panel above the fields. |
| UX-4 | Confirmed | `EventPhoneList` gains an optional `flush` (no edge, radius or fill, a hairline above the first row, rows on the panel inset); Logs passes it. The file is outside SPEC 4.1: the prop is additive, the other callers keep the default, and no other round branch touches the file. |
| UX-5 | Confirmed | The pressed grade's muted fill read about 1.08:1 on the panel. It takes SegmentedControl's `aria-pressed:bg-accent/70`, which SPEC 6.1 copies ("SegmentedControl's look"). |
| UX-6 | Confirmed, not changed | It is UIG2-D13 as approved; one width for the content is SPEC 15.1, which SIGNOFF S15 leaves to the user. The 1920px gap is added to the known limitations above. |
| UX-7 | Confirmed | The column now grows only to a width the room holds whole, else stays at 132px, since a wider column that still cuts the name only takes room from Message. `source-width.ts` and its tests state the rule. This is a narrower reading of UIG2-D16's "within the room" (the 224px cap and whole names where they fit are unchanged). |
| UX-8 | Confirmed | The phone Leads panel counts its rows as the desktop one does. |
| UX-9 | Confirmed | In Demo the Schedule tab's bar is not sticky: its buttons stay (SPEC 6.1, UIG2-D27), all disabled, closing the page instead of covering its end. |
| UX-10 | Confirmed, not changed | SPEC 6.1 keeps the footer's top rule ("the footer's top rule stays"); dropping it in the report's rows is a design call for the orchestrator. |
| UX-11 | Confirmed, pre-existing | The Sample column is `w-24` (96px), so its badge sits inside the cell's padding. |
| UX-13 | Confirmed | The record says "times in UTC", as the Console prints it mid-line. |

**Gates after the fixes**: tsc clean; eslint clean on every changed file; the full
`npm run test:strict` on `b21db775` (997 files, 12,192 passed, 1 skipped, no stderr; the R1 pin
included), and the Logs suites again on `7ef0e481` (16 files, 149 tests); the design gates (37
tokens, contrast on 290 axes, no new arbitrary text size or raw hex, CVD separable, 365 login
accent composites); the console map contract; `docs:check`. The stamped build (version 0.2.2,
channel testing, a 40-character SHA, an ISO date), on `b21db775` and again with `7ef0e481`'s
change, gives an entry chunk of **310,115 B** both times, the figure before the fixes: they add
nothing to the entry. `bundle-first-paint` with `REQUIRE_DIST_BUILD=1`: 36 of 36 both times. No em
or en dash on any line added since `e5109aaf`; the spine diff against `92ace0fe` is empty.

**Seeded Demo check** (a production preview of this branch at 1440 and 390, and forced colours at
1440): Shortcuts on Logs names `?` and `dialog`, and focus returns to it after Escape from both
the keyboard and the mouse; at 1440 with Fields shown the Source column is 132px and Message
284px (the names do not fit the room), with no sideways scroll, and at 1920 Source is 224px; the
Baseline panel has one 1px rule across it, between the switch row (no rule, content 664px) and
the fields; in forced colours only the selected By day row keeps a start rule; on a phone the
Logs event list has no edge, radius or fill of its own, a hairline above it and rows on the
16px panel inset, and the page does not scroll sideways; the phone Leads panel reads 65; the
Demo Schedule bar is not sticky. The screenshots are in the round's scratch folder, not the
repository.

**Left for the orchestrator and the merge step**: R10 (TOUR part 2); UX-6 with the user's SPEC
15.1 answer; UX-10; the file outside SPEC 4.1 (UX-4); and, unchanged, the Investigate patch, the
`RUNNING_TONE` swap and a rerun of `measure-uig2.mjs` on the merged tree, which also covers the
Baseline panel, the Logs phone list and Source column and the Hunts forced colours after these
fixes.


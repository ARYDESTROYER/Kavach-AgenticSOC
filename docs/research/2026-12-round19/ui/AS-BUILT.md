# Round 19 UIX: as built

Package UIX of Round 19 (standardisation sweep and measured smoothness), built on branch `r19/uix` from
`c7088cbd` in two parts, one commit per item of SPEC section 10. Part 1 built the backend and P0, (a) to (g); part 2
built P1, (h) to (n). This file is the acceptance checklist of SPEC 7.4 item 1: every sweep finding critique 4.3
assigns to UIX, where it was closed, and its screenshot, or why it is open. The wire shapes, the error sentences and
the part 1 deviations are in `HANDOFF-part2.md`; the measured smoothness is in `MEASURE.md`.

Screenshots are under the session scratchpad's `round19/shots/UIX/` (seeded Demo, deviceScaleFactor 1,
`<page>-<width>-<theme>.png`). REC copies the ones the What's new entry needs.

## Commits

| Commit | Item | What |
|---|---|---|
| `a0f23542` | Part 1 | `GET /api/nav/counts`, Knowledge case labels, persona and role wording, `modified_builtin_roles`, the Demo Inbox |
| `4abe758c`, `ed60f935` | (a) | `measure-smoothness.mjs` and the before run |
| `84de7b1c` | (b) | solid `accent-bar`, odd last strip tile, enter-only route transition |
| `f5dd1328` | (c) | neutral release chip, source notice and "Updates unavailable" in the release popover, Approvals rail count, breadcrumb leaf |
| `0e296c7c` | (d) | Cases and Standup: `CaseStatus`, `SeverityWord`, loading geometry, one Demo line |
| `15074bf6` | (e) | Audit and Entity investigation ranges, Audit zone and inspector, row density |
| `2425d38c` | (f) | `RuleLink target="block"` (24px) on Auto-tuning |
| `fdb3c2d8` | (g) | axe at 0, the after run, the hand-off |
| `6919095c` | (h) | Team on the shared picker with the days mode, the 92-day clamp, the zone line, the inspector person sheet |
| `3d61f8ef` | (i) | Overview and Metrics without a page ring, the Overview phone strip and help, the drill-down, Cost labels, the Cases truncation note in the queue title row |
| `265a4ddb` | (j) | Knowledge labels and strip, Memory, Models and Auto-tuning filter bars, Baseline, Campaigns |
| `66c96a4c` | (k) | What's new filter bar and Welcome screen panel, Inbox and Approvals Group selects, Roles "By default" and Modified, Users and Roles icon refresh, Help Center panel link |
| `5518d53c` | (l) | rule sheet calendar and custom ranges, density, dashboards, chat files, Effectiveness dates, relative times |
| `c33ce94f` | (m) | the ratchet at four floor entries, the backlog entries D45 assigns, `copy-spelling.guard`, `relative-time.round19`, DataTable's sentence-case loading title |
| `0725d0c4` | (n) | Help Center pages and the knowledge corpus |
| this commit | (n) | this file, the screenshots, the gates, and the fixes the live check found: a visible "Group" label on Inbox and Approvals, the samples sheet's times to the minute with the zone printed once, the Roles description wrapping, the outline "Show the welcome screen" button |

## Checklist (critique 4.3 UIX, SPEC section 2)

| Sweep | Finding | Closed where | Screenshot |
|---|---|---|---|
| 1 | Five range controls | One `TimeRangePicker`: Audit (calendar and custom, bounds resolved in the viewer's zone), Entity investigation (Lookback), Team (presets and whole days), the rule sheet (calendar tokens and custom). `TeamRangeControl` and `AuditCustomRange` are deleted. Overview, Metrics, Cost, Effectiveness, Standup and boards keep rolling windows (known limitation, SPEC 11) | `audit-custom-range-*`, `audit-yesterday-*`, `investigate-lookback-*`, `team-days-form-*`, `team-92-days-*`, `rule-sheet-range-menu-*`, `rule-sheet-yesterday-*` |
| 2 (adoption) | Dates through `Intl` | Every UIX page prints through `@/lib/time` or `TimeText`; server-bucketed and shared readings say UTC (trend hovers, the Human vs AI tick, Effectiveness days, the case snapshot, the rule sheet chart). The ratchet keeps the two IANA computations and the zone-name check | (code) |
| 3 | Tinted status chips | `CaseStatus` on Cases, Standup, the hover card, the shift widget, Investigate, the drill-down, chat `CaseListView`, the rule sheet; `SeverityWord` in rows (Cases, drill-down, Campaigns, chat, rule sheet). `WhyPanel` and chat `TableView` stay for INT (SPEC 11) | `cases-loaded-*`, `overview-*` |
| 4 | Strip density | `useStripDensity()` on Cases, Knowledge, Memory, Models, Auto-tuning, Baseline; Cost's Total tile has one line under its numeral; `useRowPad()` on Audit, the Metrics lifecycle table, the rule sheet's latest alerts and the person sheet | `audit-compact-*`, `knowledge-top-*` |
| 6 | Tracked capitals and arbitrary sizes | Gone from AppShell, BlockCard, ExportMenu, ActiveRiskIndex, BaselineGauge, NotificationBell, RiskGauge, SavedViewsBar, charts-soc | (guard) |
| 7 | Filters outside `FilterBar` | What's new (Search this release, Area), Auto-tuning (Search rules, State), Models (Search models, Provider) on `FilterBar`; Inbox and Approvals keep title-row controls with a "Group" select and a visible "Group" label | `whats-new-*`, `tuning-*`, `models-*`, `inbox-*`, `approvals-group-open-*` |
| 8 (adoption) | Sheets | Audit inspector and Team person sheet on `SideSheet kind="inspector"`; the rule sheet stays a modal at the named `wide` width; the samples sheet at `xl`, its six columns fitting at 1280px with the times to the minute and the zone printed once above the table | `audit-inspector-*`, `team-person-sheet-*`, `metric-samples-sheet-*` |
| 9 | Top bar | Neutral release chip; source notice and "Updates unavailable" with Why inside the release popover | `shell-release-popover-*`, `shell-update-sheet-*` |
| 10 | Panel title links | Metrics "Open Cost" and Help Center "Browse all guides" use the panel link grammar | `metrics-*`, `docs-*` |
| 11 (adoption) | Demo lines | `DemoNotice` on Cases, Audit, Team | `cases-loaded-*` |
| 12 | axe target size on Auto-tuning | `RuleLink target="block"` | `tuning-rule-links-*` |
| 13 | Loading drops the strip or swaps the page | Cases, Overview, Metrics, Knowledge and Memory keep their strip with `LoadingNumeral` tiles; panel frames carry `DelayedLoadingState` (invisible for 200 ms); headers never show a number before the data | `cases-loading-*` |
| 14 | Header actions | Overview help tip; Users and Roles one primary beside an icon refresh; Help Center link | `overview-*`, `users-*`, `roles-*` |
| 15 | Phone strips | Odd last tile spans both columns (Cases "Low"); Overview shows four tiles and "Show all figures (6)" below 640px | `overview-390-*`, `cases-phone-*` |
| 19 | Gradient bars | `accent-bar` is a solid `chart-1` colour | (all bar screenshots) |
| 20 | Disabled idle primary | Entity investigation "Run investigation" is enabled while empty; an empty press explains and moves focus | `investigate-lookback-*` |
| 21 | Models strip above the tabs | The strip is inside the Catalog tab | `models-*` |
| 22 | Knowledge ids and dimensions | "Resolved case CASE-000048", else the closing day, else "Resolved case", newest closed first; the id only in the reader; "Resolved cases" tile; dimensions on the model line | `knowledge-*` |
| 23 | No Approvals count | The rail count from `GET /api/nav/counts` | `shell-approvals-rail-*`, `approvals-*` |
| 25 | Badge overrides | `Badge size="sm"` in Team, Overview's latest cases, Roles; status and severity moved to their components | (code) |
| 27 | Relative times without the instant | Every relative time in a UIX file is a `TimeText kind="relative"` (the full instant for screen readers, `detail` for the tooltip where it stands alone); `relative-time.round19` holds it | (guard) |
| 28 | Spelling and wording | British copy over every UIX file (`copy-spelling.guard`); "Demo mode"; sentence-case persona labels; built-in roles read "By default: ..." with Modified, the description wrapping so it reads whole | `roles-*` |
| 29 | Breadcrumb leaf | The child's label ("Chat", "Inbox") | (part 1 test) |
| 30 (where cheap) | Arbitrary widths | Rule sheet and samples sheet use named widths; other arbitrary widths left unless the file was edited for another reason | (code) |

## Deviations in part 2, with reasons

1. **Team keeps its range in page state, not the URL.** `router.tsx` is not a UIX file (SRC and EVT edit its deep-link
   keys this round). The token codec the SPEC describes for a link or a reload exists and is tested
   (`teamRangeFromToken`, `teamPickerValue`); a `team` deep-link key can be added at INT.
2. **The days-mode form's zone line reads "Whole days".** The picker's zone is the viewer's, but Team counts days in
   the SLA time zone; naming the viewer's zone there would mislead. Team names the counting zone on the trigger
   ("..., days in Asia/Kolkata") and in the zone line under the header.
3. **The Overview loading tiles carry a `-loading` test id** until the data lands, and the hover wrapper is added only
   then, so a tile clicked during the first load still opens its drill-down after the data arrives (the wrapper swap
   remounts the tile otherwise).
4. **The Metrics loading frames are untitled panels** with a labelled loader each: a frame with the module's own title
   was found first by tests and assistive technology before the module itself.
5. **The Cases truncation note** sits in the queue panel's title row (a polite status) rather than a callout above it,
   which closes the CLS 0.033 at scale; the header still says "Newest N of M cases".
6. **The Human vs AI tick keeps "Oct 28"** (no Intl call, UTC parts) so it agrees with the chart kit's own axis ticks
   (`chat/blocks/charts/x-axis.ts`, not a UIX file). Metric trend hovers, Effectiveness days and the outcome review use
   the Console's day order ("6 Oct, 05:00 UTC", "21 to 27 Jul 2026").
7. **The rule sheet's latest alerts for a calendar range** read over the window the summary resolved on the server (the
   operator zone), so the alerts and the figures never disagree about where "today" starts. Its severity cell keeps the
   numeric value beside `SeverityWord`, as the old badge did.
8. **The library card's edit time** keeps its `Intl.RelativeTimeFormat` wording ("Edited 3 days ago"); only its tooltip
   moved to the viewer's zone. It is not a guard offender, and the board library has its own tests for that wording.
9. **`settings/case-policy.tsx`** keeps one `Intl.DateTimeFormat(` call in UIX's ratchet: it validates that a zone name
   exists, it formats nothing.
10. **The audit catalog label "Demo Mode action"** reads "Demo mode action" in both catalogs (the spelling guard; the
    backend catalog test passes).
11. **The `headers.round19` and `filters.round19` tests** of SPEC 7.2 are spread over the suites of the pages they cover
    (`overview.render`, `roles.page.round14`, `Users.admin`, `WhatsNew`, `Docs`, `Models.custom`, `Tuning.render`,
    `Inbox.render`, `Approvals.*`), next to the mocks those pages already have.

12. **The notification bell loads `TimeText` lazily.** The bell is drawn on first paint and `@/lib/time` is lazy
    only; a static import put the time module and `soc/appearance.ts` in the entry chunk (321,661 B). Opening the
    dropdown starts the import beside the inbox read, and each row's time sits in its own `Suspense`.

## Review fixes (the fix round after the two reviews)

Two independent reviews reported 21 findings (UIX-R1 to R9 and UIX-R-1 to R-12). Each was reproduced or confirmed
in the code; every fix has a test that fails without it.

| Finding | Outcome | Where |
|---|---|---|
| R1 | Fixed. The bell's `TimeText` loads through `retryingLoader` and falls back to no time when the chunk cannot load, so the shell never unmounts | `NotificationBell.tsx`, `NotificationBell.lazy.round19.test.tsx` |
| R2 | Fixed. The release popover is bounded to the space Radix measures and scrolls inside | `AppShell.tsx`, `release-badge.test.tsx` |
| R3, R-2 | Fixed: Agent health holds a titled panel of its settled height while its first reads are out (never for a viewer who reads neither), the auto-close review's first load holds about its settled body, Roles holds the six built-in rows' height, the Role-based access caption and the "Checking" status hold their settled geometry. Audit at scale mounts a long set in steps (100 rows in the route's commit, 100 a frame after). Re-measured (`MEASURE.md`, "Review fix round"): CLS 0.002 on Agent effectiveness and 0.000 on Roles; Audit at scale's longest task 77 to 89 ms (was 176 to 226). The Cases and Knowledge route figures and the scale column's cold loads stay over budget under the shared load (see "Still open") | `HealthDiagnostics.tsx`, `health-diagnostics-state.ts` (`reads`), `effectiveness/AutoCloseReviewModule.tsx`, `Roles.tsx`, `RbacSwitchPanel.tsx`, `audit/AuditTable.tsx` |
| R4, R-7 | Fixed. The three Standup "Show all" disclosures have a trailing chevron that turns over when open (`motion-safe:transition-transform`); the shift strip takes `useStripDensity()` | `Standup.tsx`, `standup-report.test.tsx` |
| R5 | Fixed (tests only): Approvals asks the navigation count to refresh after one approve, one reject and a successful bulk run, never after a bulk run that wholly failed; What's new's Area control keeps one weight | `Approvals.navcounts.round19.test.tsx`, `WhatsNew.test.tsx` |
| R6 | Not reproduced: the 110 Vitest files that touch the changed pages passed together twice under a load average of 2 to 4, the analytics suites passed in a mixed batch twice, and the fix round's final batch (the package's specs and its page directories) passed once more. No module cycle reaches `soc/prefs.tsx` (checked with an import walk); see "Still open" | (none) |
| R7 | Kept, for INT: the router's `navTime` line is byte-identical to EVT's, so the merge resolves it; DataTable's sentence-case loading label adds `inSentence`, and no other Round 19 branch asserts a capitalised "Loading <Title>" (checked on `r19/trial`, `r19/src`, `r19/evt` and `r19/evr`); the RouteMotion change is a comment describing the enter-only route | (records) |
| R8, R-11 | Not fixed in UIX: the open Radix `Select` reads `aria-hidden-focus` everywhere in the Console; the remedy is in the shared `ui/select.tsx` (a UIF file). Recorded as a known limitation against acceptance 7.4 item 3 and an INT request | (records) |
| R9, R-6 | Fixed. The empty press says "Enter an IP address to investigate.", "Enter a username to investigate." or "Enter a host name to investigate." | `Investigate.tsx`, the two Investigate tests |
| R-1 | Fixed (option a). A calendar range in the rule sheet is resolved in the viewer's zone, as on the Audit log, and sent as its instants; the sheet names it by its own word ("Yesterday") beside the picker's zone line | `RuleSheet.tsx`, `RuleSheet.window.round19.test.tsx`, `RuleSheet.window.tz.test.ts` |
| R-3 | Fixed. A failed first load shows no count in the Cases header (never "0 cases · all time") | `Cases.tsx`, `Cases.status.round19.test.tsx` |
| R-4 | Fixed. "By category" draws its groups as sections of the one Notifications panel, so the Group select stays mounted and keeps focus; after Mark read or Dismiss focus goes to the same row's first action, else the next row's, never the page body | `Inbox.tsx`, `Inbox.render.test.tsx` |
| R-5 | Fixed. Either answer to the Audit zone Callout moves focus to the Time column's menu (it names the zone now in force), else to the search | `Audit.tsx`, `audit/AuditTable.tsx`, `Audit.range.round19.test.tsx` |
| R-8 | Fixed for Team: its menu is two columns, the rolling ranges as Quick ranges and Today and Yesterday as Calendar ranges, as on the Audit log, so it lists plain words only; a calendar pick still sends the server's day token. The hint itself is `TimeRangePicker`'s own (a UIF file, outside D43's one granted edit): Entity investigation's single-column Lookback menu still shows it, as every single-column picker did before this round. An INT request | `TeamActivity.tsx`, `team/team-format.ts`, `team-range.round19.test.tsx` |
| R-9 | Fixed. The Team activity page quotes "Demo mode: Showing Demo work."; the knowledge corpus is regenerated | `docs/analyst/team-activity.md` |
| R-10 | Fixed. Under reduced motion the routed page starts from a `still` variant with no offset, so even its first frame is at identity; the measurement samples from the frame of the hash change and requires identity on every sample of the route wrapper | `motion/PageTransition.tsx`, `motion/variants.ts`, `measure-smoothness.mjs` |
| R-12 | Fixed. The Demo inbox's "Demo mode is on" line carries the enable instant and lists first; the case items keep their earlier times | `engine/demo_inbox.py`, `test_round19_demo_inbox.py` |

Deviations this round adds, with reasons:

13. **The Investigate empty press words each type** ("an IP address", "a username", "a host name") instead of SPEC
    5.8's "Enter a {type} value to investigate.", which read "a ip value".
14. **The rule sheet resolves calendar ranges in the viewer's zone** (replaces deviation 7 and SPEC 5.13's server
    period token): the same word now means the same window on the rule sheet and the Audit log, under the zone the
    picker names. The latest alerts still read the window the summary resolved.
15. **The Demo inbox's system line is item 1 at age 0, built last** (SPEC 4.4 had it oldest at 1 day 3 hours): it
    says Demo mode was just turned on, so it reads "just now" and lists first. Ids are unchanged.
16. **Inbox "By category" is one panel with a section per category** (it was one panel per category): the panel and
    its title row with the view controls are the same element in both groupings.
17. **`useHealthDiagnosticsData` returns `reads`** (additive), so the panel holds its place only for a viewer who
    will be shown it.
18. **Team's range menu has two columns** (SPEC 5.6 had the four `TEAM_RANGES` as one column): Last 7 days and Last
    30 days as Quick ranges, Today and Yesterday as Calendar ranges (`TEAM_QUICK_RANGES`, `TEAM_CALENDAR_RANGES`),
    so the menu never prints date math (UIX-R-8).
19. **The audit table mounts a long set in steps** (`AUDIT_ROW_STEP`, 100 rows a frame): a keyboard move to a row
    not mounted yet (End in the first few frames of a 500-row page) sets the tab stop there without moving focus; a
    Load more page mounts at once, so J past the last row lands on a row that exists.

## Gates (part 2, on the final tree)

- Entry chunk, built stamped as CI builds it: **315,439 B** (part 1: 314,907 B; base 318,103 B, budget 318,986 B);
  `bundle-first-paint` 33 of 33 with `REQUIRE_DIST_BUILD=1`; `@/lib/time`, `TimeText` and `soc/appearance.ts` are
  not in the entry.
- `tsc --noEmit`, `npm run lint` (0 errors, 0 warnings), `npm run gates` (37 tokens, contrast on 270 axes, CVD,
  365 login composites), `npm run check:types` (no drift), ruff fatal set clean.
- axe on the 23 UIX pages and the overlays, both themes: 0, except the open "Group" select (see `MEASURE.md`,
  "Part 2 (UIX P1): axe"); keyboard and focus, 8 of 8.

## Gates (the fix round, on the final tree)

Measured 2026-12-13 on 4 CPUs shared with other agents (load average 1 to 9 over the session).

- Entry chunk, built stamped as CI builds it (`981a2ce9`): **315,582 B** (part 2: 315,439 B; base 318,103 B, UIX
  allocation 250 B, budget 318,986 B); `bundle-first-paint` 33 of 33 with `REQUIRE_DIST_BUILD=1`. The 143 B are
  the bell's `retryingLoader` fallback (UIX-R1).
- Vitest: every spec the package added or touched plus its page directories (`pages/__tests__`, `pages/team`,
  `pages/effectiveness`, `components/audit`, `components/motion`, `dashboard` and the page suites under
  `soc/__tests__`): 225 files, 2,596 passed, under a load average of 3.4 to 9.0. Each review fix's test fails with
  the fix reverted (21 Vitest tests in 15 files, the Team range test and 7 backend tests).
- Backend: the 24 test files that cover the package's backend changes (the five `test_round19_*` files, the
  knowledge, audit catalog, Demo, chat, RAG and runbook suites that import them): 1,068 passed. Ruff fatal set clean.
- `tsc --noEmit`, `npm run lint` (0 errors, 0 warnings), `npm run gates` (37 tokens, contrast on 270 axes, CVD,
  365 login composites), `npm run check:types` (no drift), `check_docs.py` (91 pages), the knowledge corpus current
  (1,188 chunks).
- The seeded Demo flows (backend 18575, Console 15575, a `vite preview` of the stamped build): each fix checked live
  in both themes (the 1366x768 release popover scrolls inside; a 404 on the time chunk leaves the bell's rows; the
  failed Cases load shows no count; the Audit Callout answer focuses the Time menu; the rule sheet's Yesterday sends
  the viewer's day; Team's menu shows no date math; the Investigate empty press reads "Enter an IP address to
  investigate."; the Inbox Group select keeps focus across a grouping change). The smoothness run and its reading
  are in `MEASURE.md`, "Review fix round". Screenshots: the session scratchpad's `round19/shots/UIX-final/`
  (light and dark, 1440 and 390, 78 files).

## Still open (for INT, REC or a later round)

- The Overview phone strip hides tiles five and six with CSS below 640px; the disclosure is not remembered (SPEC).
- Knowledge labels cover the 200 most recently updated closed cases (SPEC 11).
- `WhyPanel` keeps `StatusBadge`; chat `TableView`'s status cell changes at INT (SPEC 11).
- `BudgetCard` moves to EVR's ratchet at INT.
- An open Radix `Select` (the Approvals and Inbox "Group", and every other select in the Console) reads
  `aria-hidden-focus` in axe while its list is open: the shell is `aria-hidden` behind a modal listbox with focus
  trapped, and axe detects dialogs, not listboxes, as modal. The remedy is in the shared `ui/select.tsx` (not a UIX
  file; for example `inert` on the hidden shell while a list is open); see `MEASURE.md`, "Part 2 (UIX P1): axe".
  Acceptance 7.4 item 3 ("the Approvals queue with Group open" at 0) is not met until INT applies it (UIX-R8,
  UIX-R-11). INT applied it (the page is inert while a list is open): axe reads 0 with the Group select open in
  both themes on the integrated tree (`MEASURE.md`, "Integrated tree on an idle machine (2026-12-14)").
- Calendar ranges on the `window_hours` pages need the window grammar on those endpoints first (SPEC 11).
- A single-column range menu (Entity investigation's Lookback, and every single-column picker before this round)
  prints the date math beside each word (`now-24h`). Hiding it, or showing it only where a page opts in (Logs), is a
  `TimeRangePicker` change (UIF's file), for INT (UIX-R-8; Team is fixed by its two-column menu).
- The smoothness budgets read over the line under the shared load (`MEASURE.md`, "Review fix round"): Cases route
  header (118 to 158 ms against 100), route ready (235 ms light) and INP (120 to 176 ms against 120); Knowledge route
  header (96 to 138 ms) and cold ready; the Overview cold load; Audit's INP at scale (120 to 128 ms); and the scale
  column's cold loads (413 to 741 ms), whose 2,000-case and 500-row answers the generator serves inside the measured
  load. INT re-measured on an idle machine (2026-12-14, `MEASURE.md`, "Integrated tree on an idle machine"): every
  Demo-column budget holds within run-to-run spread (the Knowledge, Overview and Cases route headers sit at the
  100 ms line, medians 47 to 110 ms), Audit's INP at scale reads 88 ms, and the scale column's cold loads read 280 to
  498 ms, over their 400 ms budget only for Cases (382 to 498 ms) and Standup (396 to 498 ms), partly the harness's
  own request interception; Overview (419 to 467 ms) and Case Manager (403 ms) are inside their own 500 and 600 ms
  budgets. The every-page CLS of Chat (0.102) and Runbooks (0.095 to 0.106) reads at or just over 0.1.
- `DataTable`'s sentence-case loading label (`inSentence`) is a UIF file edited by UIX, and `router.tsx`'s `navTime`
  line is the one D42 grants to EVT (byte-identical in both branches): INT signs off both (UIX-R7).
- UIX-R6 (the analytics suites flaking once with "useOptionalPrefs is not a function") was not reproduced in four
  batch runs; if it returns in CI, mock `@/soc/appearance` in `analytics-consolidation.test.tsx`.

# Round 19 UIX: as built

Package UIX of Round 19 (standardisation sweep and measured smoothness), built on branch `r19/uix` from
`c7088cbd` in two parts, one commit per item of SPEC section 10. Part 1 built the backend and P0, (a) to (g); part 2
built P1, (h) to (n). This file is the acceptance checklist of SPEC 7.4 item 1: every sweep finding critique 4.3
assigns to UIX, where it was closed, and its screenshot, or why it is open. The wire shapes, the error sentences and
the part 1 deviations are in `HANDOFF-part2.md`; the measured smoothness is in `MEASURE.md`.

Screenshots are under `/tmp/claude-0/s/579012011390/scratchpad/round19/shots/UIX/` (seeded Demo, deviceScaleFactor 1,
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

## Gates (part 2, on the final tree)

- Entry chunk, built stamped as CI builds it: **315,439 B** (part 1: 314,907 B; base 318,103 B, budget 318,986 B);
  `bundle-first-paint` 33 of 33 with `REQUIRE_DIST_BUILD=1`; `@/lib/time`, `TimeText` and `soc/appearance.ts` are
  not in the entry.
- `tsc --noEmit`, `npm run lint` (0 errors, 0 warnings), `npm run gates` (37 tokens, contrast on 270 axes, CVD,
  365 login composites), `npm run check:types` (no drift), ruff fatal set clean.
- axe on the 23 UIX pages and the overlays, both themes: 0, except the open "Group" select (see `MEASURE.md`,
  "Part 2 (UIX P1): axe"); keyboard and focus, 8 of 8.

## Still open (for INT, REC or a later round)

- The Overview phone strip hides tiles five and six with CSS below 640px; the disclosure is not remembered (SPEC).
- Knowledge labels cover the 200 most recently updated closed cases (SPEC 11).
- `WhyPanel` keeps `StatusBadge`; chat `TableView`'s status cell changes at INT (SPEC 11).
- `BudgetCard` moves to EVR's ratchet at INT.
- An open Radix `Select` (the Approvals and Inbox "Group", and every other select in the Console) reads
  `aria-hidden-focus` in axe while its list is open: the shell is `aria-hidden` behind a modal listbox with focus
  trapped, and axe detects dialogs, not listboxes, as modal. The remedy is in the shared `ui/select.tsx` (not a UIX
  file); see `MEASURE.md`, "Part 2 (UIX P1): axe".
- Calendar ranges on the `window_hours` pages need the window grammar on those endpoints first (SPEC 11).

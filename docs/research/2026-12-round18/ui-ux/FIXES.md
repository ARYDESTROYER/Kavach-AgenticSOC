# Round 18, package UIX: UI/UX fixes from the sweep

Point-in-time record of the Round 18 UI/UX fixes. Evidence and the item numbers come from
the Round 18 UI/UX sweep (25 items); the scope (items 1, 2, 4, 7, 8, 9, 10, 13, 17, 20 and
25) is the orchestrator's decision for this package. Item 3 is deliberate and stays; items
11 and 18 belong to the Summary package and item 15 to the log querying package.

Each item was confirmed in the code and, where it shows, in the seeded Demo before the
fix; each fix is one focused commit with its tests. Before and after screenshots were taken
from the seeded Demo at 1440 px (and 390 px or 1024 px where the item is about narrow
widths), light and dark.

## Item 1: the keyboard highlight in menus, selects and the command palette

- Problem: the highlighted row (keyboard or pointer) was only the `bg-accent` wash,
  1.27:1 against the popover in light and 1.09:1 in dark. That likely fails WCAG 1.4.11
  focus indicator contrast and is hard to see in both themes, worst in dark (the Cases
  status filter, Take action, the palette). The contrast gate measured the wash only as a
  1.10:1 "separation", never against a WCAG bar.
- Fix: the highlighted row keeps the wash and adds a 2px leading rule in `--ring`. The
  rule is the `.menu-highlight` class in `theme.css`: a border on a zero-width `::before`
  that exists only while Radix marks the row `data-highlighted` or cmdk marks it
  `data-selected="true"`, so keyboard and pointer look the same, forced colours keep it
  (they drop the wash) and a resting row draws nothing. The `menuHighlight` recipe applies
  the class to `DropdownMenu` items (plain, checkbox, radio, the sub-menu trigger, which
  became `relative`), `SelectItem`, `CommandItem` and the `menuItem` recipe. A class
  rather than utilities: the utility version grew the entry chunk by 296 B, 115 B over the
  entry budget; the class costs a few bytes. Measured: 3.72:1 on the wash and 4.74:1 on
  the popover in light, 6.52:1 and 7.14:1 in dark. The contrast gate gained bar 7, "the
  highlighted menu row" (`--ring` on `--accent` and on `--popover`, 3:1, both themes).
- Files: `webui/src/styles/theme.css`, `webui/src/lib/ui-recipes.ts`,
  `webui/src/ui/dropdown-menu.tsx`, `webui/src/ui/select.tsx`, `webui/src/ui/command.tsx`,
  `webui/scripts/gate-contrast.mjs` (and `.d.mts`), `docs/development/ui-standard.md`
  (Accessibility and verification).
- Tests: `webui/src/ui/__tests__/menu-highlight.test.tsx` (new: the CSS rule targets only
  the two highlighted states with a 2px `--ring` border; every menu primitive's row wears
  the class beside the wash), `webui/src/soc/__tests__/design-gates.test.ts` (new block:
  both pairs in both themes at 3:1). Screens: `before-menu-select-*`,
  `after1-menu-select-*`, `after1-menu-dropdown-*` and
  `after1-menu-select-light-forced-1440.png` (forced colours).

## Item 2: command palette Enter opened a hidden or wrong row

- Problem: confirmed in the Demo. Typing "case" listed the case hits first while the
  selection (what Enter opens) stayed on the Settings row "Detection & rules", off screen
  below them; "audit" selected Settings "Storage & retention" above the Audit log page;
  "000046" showed the case on top but selected "Search chats". Only a page whose name was
  the whole query led, and cmdk keeps its first selection when the remote hits mount above
  it later (an item mount only selects when nothing is selected).
- Fix: pages whose name is the query (first), starts with it, or has a word that starts
  with it lead under "Go to page", at most five (`pageLeadRank`); a name that merely
  contains the letters does not. The cmdk selection is now controlled: when the remote
  results change, a layout effect selects the first row on screen and keeps it in view,
  unless the person moved the selection with the arrow, Home, End or page keys or with
  the pointer since the query changed. Each opening starts afresh too (review finding
  UIX-R2): the selection and the "moved by the person" flag reset when the palette opens
  or closes, and the first-row effect also runs once the list has mounted (the list is
  held in state through a callback ref; it is not there yet in the render where `open`
  flips) and when the Recent rows load. Before, a value left by the last jump (or by cmdk
  re-selecting a row of the closing list when the query cleared) stayed selected below
  the refreshed Recent rows, so Enter on the reopened palette opened a different row.
- Files: `webui/src/soc/components/CommandPalette.tsx`, `docs/analyst/logs-search.md`,
  `docs/USAGE.md` (section 31), `docs/development/ui-standard.md` (Navigation).
- Tests: `webui/src/soc/__tests__/command-palette.test.tsx`: "appro" leads with Approvals
  and Enter opens it (replaces the Round 14 test that pinned no lead for a partial name);
  "audit" leads with Audit log; "case" leads with Cases and Case Manager and keeps the
  selection on top when case hits arrive; "000046" moves the selection to the case hit
  that arrives above the chat rows and Enter opens the case; a row chosen with ArrowDown
  before the hits arrive is kept. The four new tests fail on the previous code. Review
  fix: after "appro" and Enter, and after a case hit opened with Enter, the reopened
  palette selects the Recent row on top and Enter opens it (both fail on the previous
  code). Measured in the Demo: both reopen paths select the first row on screen, light and
  dark. Screens: `before-palette-{case,audit,000046}-*`, `after2-palette-*` and
  `uix-final/r2-palette-reopen-after-{case,appro}-{light,dark}-1440.png`.

## Item 4: Case Manager on a phone (and below 1280 px) opened case 1, not the queue

- Problem: confirmed in the Demo at 390 px and 1024 px: the first screen was the detail of
  CASE-000046 with no queue. The page opened the first case on arrival at every width, and
  below the xl split the case replaces the queue, so the person landed in a case they did
  not choose (Material 3 list-detail: on a compact window one pane shows, the list until an
  item is chosen). The analyst guide already promised "the queue is the complete first
  screen" on a narrow viewport.
- Fix: the arrival effect opens the first case only when the split shows both panes
  (`splitShown`, the `(min-width: 1280px)` query the page already reads). A link that
  names a case still opens it at any width, and a window widened into the split opens the
  first case as before.
- Files: `webui/src/soc/pages/CaseManager.tsx`, `docs/analyst/case-manager.md`,
  `docs/development/ui-standard.md` (Queue and detail workspaces).
- Tests: `webui/src/soc/pages/__tests__/CaseManager.test.tsx`: the suite now runs in the
  desktop split by default (most tests describe it) and the below-xl tests set the narrow
  window and open their case by link; new tests: below xl nothing opens on arrival and no
  case is read until a row is clicked (fails on the previous code), a link still opens its
  case below xl, and widening into the split opens the first case. Screens:
  `before-cm-phone-*-390`, `before-cm-tablet-*-1024`, `after4-cm-phone-*`,
  `after4-cm-tablet-*`.

## Item 10: queue rows truncated the status on almost every row

- Problem: confirmed in the Demo at 1440 px with the 340px default queue: "Investigat...",
  "Escala..." on most rows. The case number never gave way (`shrink-0`) and sat before the
  status, so the status words got about 40px.
- Fix: line two reads severity, risk, status (or outcome), then the case number. The
  number still never truncates, but below a 26rem queue (about 416px) it shows only its
  trailing sequence ("000046"): `splitCaseNumber` splits "CASE-000046" into the prefix
  that may give way and the sequence that never does, and the prefix carries
  `CASE_NUMBER_PREFIX` (`hidden @[26rem]/queue:inline`). The full number stays in the row's
  accessible name, its hover title and the case header; a case without a number keeps its
  middle-ellipsised internal id. Review fix (UIX-R3): Settings, Cases allows a date after
  the sequence ("CASE-00046-26"), a yearly or fiscal reset ("CASE-2025-0046" and
  "CASE-2026-0046") and a changed prefix (a new sequence), so the trailing digits are not
  always what tells two cases apart. The prefix now hides only when at least two loaded
  rows have a number, every one splits and all share the same prefix
  (`sharedCaseNumberPrefix`, read over every loaded row so the form does not change while
  a search is typed); then two rows with different numbers always differ in the digits on
  screen. Otherwise every row keeps its whole number. Measured in the Demo at the 340px queue: no status word
  cut on any of the 15 active rows (was most of them); at a 461px queue (1920 px window)
  the full "CASE-000046" shows.
- Files: `webui/src/soc/pages/CaseManager.tsx`, `docs/analyst/case-manager.md`,
  `docs/development/ui-standard.md` (Queue and detail workspaces).
- Tests: `webui/src/soc/pages/__tests__/CaseManager.test.tsx`: the status comes before the
  number, whose prefix has the 26rem class while the text, title and accessible name keep
  the whole number; `splitCaseNumber` cases; an unnumbered case keeps its whole id; the
  row anatomy tests read the number from `case-queue-id`. Review fix:
  `sharedCaseNumberPrefix` cases (the default and a year template share; a date after the
  sequence, a yearly reset across years, a changed prefix, a number that does not split
  and a single numbered row keep numbers whole), and a queue numbered "CASE-00046-26" and
  "CASE-00047-26" renders both whole (fails on the previous code, which showed "26"). The
  seeded Demo (default template) still shows "000046" at 1440 px with no status cut
  (`uix-final/r3-case-manager-queue-*`). Screens: `before-cm-queue-*`,
  `after10-cm-queue-*-1440`, `after10-cm-queue-wide-*-1920`.

## Item 7: Metrics, Operational: the "Last 7d" picker did not apply to the page

- Problem: confirmed in the Demo: the header said "Last 7d" while the KPI strip and every
  module but one read "all time"; by design only LLM spend follows the range. A page
  control that silently does not control the page.
- Fix: on the Operational tab the header carries the refresh only, and the range picker
  sits on the LLM spend module (its title row, beside Open Cost), the one module it sets.
  It is the same shared Analytics range, so a range picked there carries to Cost and to the
  Performance and Posture tabs, where the picker is back in the header. The help tip says
  so, and the MTTR explanation's window source no longer points at "the time range above".
  A role without `cost:view` sees no range on Operational, because no figure there uses it.
- Files: `webui/src/soc/pages/Metrics.tsx`, `docs/analyst/analytics.md`.
- Tests: `webui/src/soc/__tests__/analytics-consolidation.test.tsx`: on Operational the
  header has no range and the LLM spend region has the one range control; on Performance
  and Posture the range is in the header (replaces the test that pinned the header pill on
  Operational). The existing range tests (captions keep the range of the figures on
  screen, the range is shared with Cost) pass through the module's picker. Screens:
  `before-metrics-*`, `before-metrics-spend-*`, `after7-metrics-*`,
  `after7-metrics-spend-*`, `after7-metrics-performance-*`.

## Item 8: disposition donut: four categories in two near-identical greys

- Problem: confirmed in the Demo, both themes: False positive and Benign map to `info` and
  Duplicate and Undetermined to the muted grey, so four of six slices were two greys and the
  donut could not be read without the legend.
- Fix: the donut takes its colours from `DISPOSITION_DONUT_TOKEN`: True positive `critical`
  (red), Suspicious `high` (orange) and False positive `info` (blue-grey) keep their
  semantic hues; Benign `chart-5` (sky blue), Duplicate `chart-4` (reddish purple) and
  Undetermined `chart-7` (dark yellow) come from the existing colour-blind-safe chart ramp,
  no new token. The map lives in the lazy Metrics page (the palette module rides the entry
  chunk). The CVD gate gained `CATEGORICAL_SETS.disposition`: the six stay at least ΔE 5.7
  apart under the three dichromacies and 25.1 under normal vision, in both themes (the JND
  floor is 2.3). Green was left out on purpose: it is the status axis's "done" colour.
- Review fix (UIX-R4): the first version drew False positive in `chart-1` (vivid blue)
  while the Verdict mix donut beside it draws False positive in `info`, so one label had
  two colours on the page. False positive is back on `info`. Undetermined moved from the
  grey `chart-8` to `chart-7`: next to `info` the neutral grey read as the same slice in the
  Demo (ΔE 11.7 in light, 9.4 in dark, and the smallest slice sits beside the largest
  around the ring); `chart-7` keeps the set's normal-vision minimum at 25.1 (it was 11.7
  with the grey) and the dichromacy minimum at 5.7 (it was 5.09 before the review).
- Files: `webui/src/soc/pages/Metrics.tsx`, `webui/scripts/gate-cvd.mjs` (and `.d.mts`),
  `docs/development/ui-standard.md` (Evidence-led analytics).
- Tests: `webui/src/soc/__tests__/analytics-consolidation.test.tsx` (new: six outcomes, six
  distinct legend colours, the expected tokens, labels with count and share; review fix:
  False positive and True positive wear the same colour in the Verdict mix legend),
  `webui/src/soc/__tests__/design-gates.test.ts` (the CVD count includes the new group; a
  lockstep test keeps the gate's set equal to the donut's map, and False positive is
  `info`). Screens: `before-metrics-disposition-*`, `after8-metrics-disposition-*` (the
  first version) and `uix-final/r4-metrics-donuts-{light,dark}-1440.png` (both donuts).

## Item 9: trend charts: no Y axis, a series called "Value", a smooth curve

- Problem: confirmed in the Demo on Cost, "Spend over time": no Y axis, the tooltip read
  "Value $0.0855", and seven daily buckets were drawn as a monotone curve that bulged
  between days. `TrendArea` defaulted `showYAxis` to false, hard-coded `name="Value"` and
  used `type="monotone"`.
- Fix: `TrendArea` shows its Y axis by default (four ticks, its width sized to the widest
  formatted label by `trendAxisWidth`, 32 to 80px), takes a `seriesName` (Cost passes
  "Spend"), draws `linear` segments between buckets and marks every bucket as a point when
  there are 14 or fewer (`TREND_POINT_DOTS_MAX`; the 24 hourly buckets of a day stay a
  line). Cost is the only caller.
- Files: `webui/src/soc/components/charts.tsx`, `webui/src/soc/pages/Cost.tsx`,
  `docs/analyst/analytics.md` (Cost), `docs/development/ui-standard.md` (Evidence-led
  analytics).
- Tests: `webui/src/soc/components/__tests__/trend-area.round18.test.tsx` (new, real
  recharts SVG in a fixed box: formatted Y ticks by default and hideable, a path of `L`
  segments with no `C`, seven dots for seven buckets and none for 24, the tooltip says
  "Spend" and not "Value", the axis width rule); the Cost page suites pass unchanged.
  Screens: `before-cost-trend-*`, `after9-cost-trend-*`.

## Item 13: Settings "Detection" sat next to "Detection & rules"

- Problem: the Settings rail listed "Detection" (correlation, risk weights, asset
  criticality, escalation, the auto-close policy, cross-source links) beside "Detection &
  rules" (the rule editor). The auto-close policy, the operator's control over
  non-negotiable 3, hid behind a name that did not say so.
- Fix: the section is titled "Correlation, risk, auto-close" in the rail, its heading, the
  command palette, the console map and the docs. The id stays `detection`, so every
  `#/settings?s=detection` link, its anchors and the chat's `settings:detection` topic keep
  working; "detection", "close policy" and "decision policy" are search keywords. The Agent
  effectiveness review module's hint names the new path. The console map was regenerated
  (`npm run gen:console-map`) and the knowledge corpus rebuilt
  (`scripts/build_app_knowledge.py`); the rebuild also carries the doc edits of items 2, 4,
  7 and 9 above.
- Review fixes: the first title, "Risk & auto-close", left out the section's first group,
  Correlation (Alerts to open a case, Window), so a person looking for it was steered to
  "Detection & rules" next door (UIX-R5). "Correlation, risk & auto-close" names it but
  measured 179 to 181px in the 175px rail label and truncated; "Correlation, risk,
  auto-close" measures 171px (173px in the active weight) and fits. The Case Manager's
  Review lane still said "Turn it on in Settings, under Detection." (UIX-R1), the wording
  item 13 set out to retire; it and the Effectiveness module now say "Turn it on in
  Settings → Correlation, risk, auto-close → Auto-close review." through one helper,
  `settingsPathText` in `settings-sections-meta.ts`, which builds the path from the
  section's own title so a later rename cannot leave a pointer behind. The arrows replace
  the commas because the title now has commas of its own.
- Files: `webui/src/soc/pages/settings/settings-sections-meta.ts`,
  `webui/src/soc/pages/settings/detection.tsx`,
  `webui/src/soc/pages/effectiveness/AutoCloseReviewModule.tsx`,
  `webui/src/soc/pages/CaseManager.tsx` (the Review lane sentence),
  `backend/app/knowledge/{console_map,app_docs,manifest}.json`, and the docs that named the
  section: `docs/administration/settings.md`, `docs/automation/auto-close-review.md`,
  `docs/automation/index.md`, `docs/reference/configuration.md`, `docs/TROUBLESHOOTING.md`,
  `docs/USAGE.md`, `docs/analyst/explainable-numbers.md`, `docs/analyst/kpi-glossary.md`.
- Tests: `webui/src/soc/__tests__/console-map.contract.test.ts` (the committed map equals
  the registry derivation), the Settings and effectiveness suites, and
  `scripts/build_app_knowledge.py --check` (1,151 chunks, current) and
  `scripts/check_docs.py` (91 pages); backend `test_app_knowledge.py`,
  `test_chat_tools_knowledge.py` and `test_chat_contracts.py` pass (371). Review fixes:
  the Case Manager Review lane and the Effectiveness module tests pin the new sentence;
  the console map and the corpus were regenerated again. Screens:
  `before-settings-detection-*`, `after13-settings-detection-*` and
  `uix-final/r5-settings-section-{light,dark}-1440.png` (the rail label whole).

## Item 20: the sign-in demo hint button said only "Use"

- Problem: the seeded Demo's credential hint ends in a ghost button whose visible label was
  the bare word "Use" (its accessible name was "Use demo credentials").
- Fix: the visible label is "Use these", and the accessible name "Use these demo
  credentials" starts with the visible words (WCAG 2.5.3 label in name). The button still
  fills the form and moves to the password step without submitting.
- Files: `webui/src/soc/pages/Login.tsx`, `docs/development/ui-standard.md` (Identity
  surfaces).
- Tests: `webui/src/soc/__tests__/login.render.test.tsx` (visible "Use these", the name
  starts with it, a click fills and does not submit), `login.fxc.test.tsx` (the 44px phone
  target, by the new name); all 14 sign-in suites pass. Screens: the sweep's
  `signin-1440-light.png` (before), `after20-signin-*` (the Demo renders the sign-in page in
  its organisation default, dark).

## Item 25: row checkboxes were 16x16 targets

- Problem: the selection checkboxes on Cases, Sources (both `DataTable`) and the Case
  Manager's "Select all visible cases" were 16x16 targets; they passed WCAG 2.5.8 only
  through the spacing exception. Measuring in the Demo also showed that the Case Manager row
  checkboxes' own `before:-inset-1` target was 22px, not 24px: an absolutely positioned
  pseudo-element is placed from the 14px padding box, inside the 1px border.
- Fix: in `DataTable` the whole leading cell is the target: a click in the body cell
  toggles its row and a click in the header cell selects every selectable row, the cell
  shows a pointer only when it can act, the row's own click never fires, and a click on the
  box itself still toggles once. The Case Manager's "Select all visible cases" gets a
  `::before` 6px around its padding box (26px; 10px, 34px, the band's height, on a touch
  screen), and the row checkboxes go from 4px to 6px (26px). The boxes keep their 16px look.
  Measured in the Demo: the Cases leading cell is 44x36px and a click 10px left of the box
  checks the row; "Select all visible cases" hit-tests 25x25px.
- Files: `webui/src/soc/components/DataTable.tsx`, `webui/src/soc/pages/CaseManager.tsx`,
  `docs/development/ui-standard.md` (Accessibility and verification).
- Tests: `webui/src/soc/components/__tests__/DataTable.select-target.round18.test.tsx` (new:
  the cell toggles its row without opening it, the box toggles once, the header cell selects
  all, a row that cannot be selected neither toggles nor shows a pointer);
  `webui/src/soc/pages/__tests__/CaseManager.test.tsx` (the select-all and row checkboxes'
  target classes, fine and coarse pointer); the six existing DataTable suites pass. Screen:
  `after25-cases-selected-light-1440.png`.

## Item 17: panel header links used three grammars

- Problem: on the Overview, "Detail →" was a ghost button with a tinted hover fill and a
  typed arrow in its name, "View all" a plain text button with no arrow, and the flow's
  "Review →" a typed arrow again.
- Fix: one `PanelLink` (new, `webui/src/design-system/panel-link.tsx`, its own entry
  `@/design-system/panel-link` so the barrel and the entry chunk never carry it): 14px
  medium primary text, underlined on hover with no fill, a decorative `ArrowRight` icon (the
  name is the words only, "Detail", "View all"), a 24px minimum target and the shared focus
  ring; `PANEL_LINK_CLASS` for a link that must stay an `<a>`. The Overview's two panel
  links use it, and the flow's "Review" takes the same icon in place of the typed arrow.
  Catalog entry `navigation.panel-link`. The Summary's links (`casedetail/**`) belong to the
  Summary package and were left alone; Metrics' "Open Cost" stays a router `<a>`.
- Files: `webui/src/design-system/panel-link.tsx`, `webui/src/design-system/catalog.ts`,
  `webui/src/soc/pages/Overview.tsx`, `webui/src/soc/components/NoiseFunnel.tsx`,
  `docs/development/ui-standard.md` (Page anatomy), `docs/development/design-system.md`.
- Tests: `webui/src/design-system/__tests__/panel-link.test.tsx` (new: the name is the words
  with an `aria-hidden` arrow, the grammar classes and no hover fill, no axe violations in
  a panel title row, its own entry and the catalog entry);
  `webui/src/soc/pages/__tests__/overview-panels.test.tsx` (new: both Overview panel links
  are PanelLinks with no typed arrow) and `webui/src/soc/__tests__/overview.inventory.test.tsx`
  (the links by their new names). Screens: the sweep's `overview-1440-light-full.png`
  (before), `after17-overview-links-*` and `after17-overview-link-hover-*`.

## Review findings

The package review reported five findings; all five were confirmed and fixed in one
follow-up commit (details under each item above):

- UIX-R1 (major, item 13): the Case Manager's Review lane still pointed at "Detection".
  Both review-off sentences now name the section through `settingsPathText`.
- UIX-R2 (minor, item 2): reopening the palette after a jump left Enter on a row kept from
  before. The selection now starts afresh on each opening.
- UIX-R3 (minor, item 10): the number's prefix hid even when the trailing digits were a
  date or restarted. It now hides only when every numbered row shares it.
- UIX-R4 (minor, item 8): False positive had two colours on the Metrics page. It is `info`
  in both donuts, and Undetermined moved off the grey beside it.
- UIX-R5 (minor, item 13): the section title left out Correlation. It is now
  "Correlation, risk, auto-close", which fits the rail.

## Gates on the final tree

Run in the package worktree on the tree after the review-fix commit:

- `npm run test:strict`: 10,287 passed, 1 skipped, 817 files, no stderr (the strict
  contract's own 5 checks pass); the review fixes add 4 tests to the first version's 10,283.
- `npx tsc --noEmit -p .` clean; `npm run lint` 0 errors, 0 warnings; `npm run check:types`
  no drift.
- `npm run gates`: token existence (37 tokens), contrast (222 axes in both themes, 4 more
  than before: the highlighted menu row pairs), no new arbitrary text sizes or raw hex, CVD
  (the chart ramp, the semantic axes and the disposition set, now with `info` and
  `chart-7`), login accents (365 composites).
- `npm run build:app` clean; entry chunk 318,865 B, inside the 318,986 B budget
  (`PRE_REVAMP_ENTRY_BYTES` 317,962 B plus 1,024 B) and under the 400,000 B ceiling;
  `bundle-first-paint` 33 of 33 on the built `dist/` (`REQUIRE_DIST_BUILD=1`). The base was
  318,805 B, so the package adds 60 B to the entry (the menu rule's class name and the
  sign-in label); the review fixes touch only lazy chunks.
- `scripts/check_docs.py` (91 public pages) and `scripts/build_app_knowledge.py --check`
  (1,151 chunks, current) pass; backend `test_app_knowledge.py`,
  `test_chat_tools_knowledge.py` and `test_chat_contracts.py` pass (371).

## Seen and left for later

- In forced colours every menu, select and palette row draws an outline, because the rows'
  `outline-none` is Tailwind's 2px transparent outline, which forced colours paint. It was
  there before this package; the new highlight rule shows on top of it.
- The palette keeps the previous query's case hits on screen until the new search answers
  (a 180 ms debounce and the request); Enter in that moment opens a stale hit. The
  selection reset fixes the order once the hits arrive, not the stale window.
- Metrics' "Open Cost" and the other Analytics router links (`RouteTextLink`) stay plain
  text links without the panel-link arrow; moving them to `PANEL_LINK_CLASS` is a small
  follow-up across the Analytics pages.
- A case hit opened from the palette is remembered as a Recent row that opens the Cases
  list, not that case (`pushRecent` stores the page `cases` without the case id). It was
  there before this package; the reopened palette now selects that row first, so the
  shortcut is one Enter away but lands on the list.
- In dark, Undetermined (`chart-7`, sand) is a warm yellow like Needs human (`warning`) in
  the Verdict mix donut beside it. They are different labels in different charts, both
  named in their legends, and the two outcomes are close in meaning (no decision yet).

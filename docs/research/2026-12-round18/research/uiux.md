# Round 18 research: Console UI/UX heuristic review

> **Pre-build research, kept as a record.** Written on 2026-12-08 before the Round 18 build. Where it differs from the specs and as-built notes in `docs/research/2026-12-round18/` (`chat-log-query/SPEC.md`, `case-summary/SPEC.md`, `ui-ux/FIXES.md`, `hunting/PLAN.md`), those are authoritative. Local paths, ports and the research agent's Journal entry were removed from this copy.

Scope: every Console page except the case Summary tab and chat log querying (other agents cover those).
Tree: branch `claude/round18` at `d1533adc` (0.2.1 Testing candidate). Read-only; the repository was not changed.

Method:

- Contract read first: `docs/development/ui-standard.md` and `docs/development/design-system.md`.
- Seeded Demo on private ports (`DEMO_MODE=seeded ./scripts/run-demo.sh`), signed in as Admin.
- Playwright walk at 1440x900 and 390x844, light and dark, deviceScaleFactor 1, What's new dismissed. 25 routes plus the command palette, the sign-in page, a chat answer, the runbook detail and Trial view, Settings panels, the Case Manager shortcuts dialog and the phone navigation drawer.
- axe-core 4 (`webui/node_modules/axe-core`) with the WCAG 2.0/2.1/2.2 A and AA tags on 14 pages in both themes.
- DOM probes: KPI numeral sizes, focus rings, horizontal overflow at 390px, command palette selection per query, under-24px targets.
- All processes I started were stopped at the end.

Screenshots: a scratch folder of the research run, not kept (named `<page>-<width>-<theme>.png`; `-full` is a full-page capture). Files named `*-darkpref.png` were taken while the viewer's stored theme was dark.
Scripts: `uiux-capture.cjs`, `uiux-axe.cjs`, `uiux-interact.cjs`, `uiux-palette.cjs`, `uiux-measure.cjs`, `uiux-menu.cjs` in the same research folder. Raw axe output: `uiux-shots/axe-light.json`, `uiux-shots/axe-dark.json`.

Below, `SHOTS` means that folder.

## Standards used

- Nielsen Norman Group, ten usability heuristics: https://www.nngroup.com/articles/ten-usability-heuristics/ (cited as H1 to H10).
- WCAG 2.2: 1.4.11 Non-text Contrast, which says the visual information that shows a component is "selected or focused" needs 3:1 against adjacent colours: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html ; 2.4.7 Focus Visible: https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html ; 2.5.8 Target Size (Minimum), 24x24 with a spacing exception: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- IBM Carbon: data table usage (space "to display data without truncation"): https://carbondesignsystem.com/components/data-table/usage/ ; categorical palettes ("distinguish discrete categories", applied in sequence to maximise neighbour contrast): https://carbondesignsystem.com/data-visualization/color-palettes/ ; axes and labels ("Axes and labels provide essential context for chart data"): https://carbondesignsystem.com/data-visualization/axes-and-labels/
- Atlassian lozenges (short labels; "truncated text will not be visible"; use consistently; pair colour with text): https://atlassian.design/components/lozenge/usage
- Material 3 adaptive list-detail ("In small windows, only one pane is visible at a time, switching as users navigate"; the detail takes the screen once an item has been selected): https://developer.android.com/develop/ui/compose/layouts/adaptive/list-detail ; Material 3 badges on navigation items: https://m3.material.io/components/badges/guidelines
- Elastic Discover shows results "as a table and, when the data allows it, a chart": https://www.elastic.co/docs/explore-analyze/discover
- Apple Human Interface Guidelines, charting data: https://developer.apple.com/design/human-interface-guidelines/charting-data (the page is script-rendered, so I cite it only as the general reference for labelled chart axes, not for a quote).

## Already good: do not regress

- axe-core found **0 violations** on all 14 scanned pages in both themes: sign-in, Overview, Cases, Case Manager, a case's Evidence tab, Logs, Audit, Runbooks, Settings, Sources, Metrics, Cost, Team activity and Chat (`SHOTS/axe-light.json`, `SHOTS/axe-dark.json`).
- No horizontal page scroll at 390px on any route (`scrollWidth` 390 everywhere). Wide tables scroll inside their own container (`SHOTS/sources-390-dark.png`, probe in `SHOTS/interact-light.json`).
- No console errors on any route in either theme (capture logs `SHOTS/capture-log-*.json`).
- Focus rings on buttons and fields are a 2px ring with a 2px offset (`#0c6ce9` on light), visible on Refresh, Save view, Columns and the status filter (`SHOTS/focus-Refresh-cases-1440-light.png`, `SHOTS/cases-focus-1440-darkpref.png`).
- The Case Manager keyboard model and its `?` shortcuts dialog are excellent (H7) (`SHOTS/cm-shortcuts-1440-darkpref.png`).
- Honesty cues: "Made by code against the auto-close policy, never by the model", "Untrusted source data" on evidence, "Partial coverage" on the noise flow, and "Not enough evidence yet" on the trial reading (`SHOTS/cm-queue-1440-light.png`, `SHOTS/cm-evidence-1440-light.png`, `SHOTS/overview-1440-light.png`, `SHOTS/runbook-trial-1440-darkpref-full.png`).
- The Overview (Cyber Defence Center) panel grammar, KPI strip and dark theme are calm and consistent (`SHOTS/overview-1440-dark.png`).
- The runbook lifecycle stepper (Draft, In review, In trial, Published, Retired) reads at a glance (`SHOTS/runbook-detail-1440-darkpref.png`).
- The phone navigation drawer has large targets and clear grouping (`SHOTS/phone-nav-390-darkpref.png`).
- The sign-in page and code step are a Round 17 operator choice. Keep them.

## Prioritised improvements (25)

Size: S (under a day), M (one to three days), L (more). Risk is the chance of regressions or contract churn.

### P1

**1. Keyboard highlight in menus, selects and the command palette is almost invisible.**
- Where: every `DropdownMenu`, `Select` and `Command` item (status filter, Take action, palette).
- Evidence: the keyboard-highlighted option "Resolved or closed" is barely distinguishable in dark (`SHOTS/menu-keyboard-1440-dark.png`) and faint in light (`SHOTS/menu-keyboard-1440-light.png`); the palette's selected row in dark (`SHOTS/palette-q-audit-1440.png`). The highlight is only `focus:bg-accent` / `data-[selected=true]:bg-accent` (`webui/src/ui/dropdown-menu.tsx:90`, `webui/src/ui/select.tsx:123`, `webui/src/ui/command.tsx:112-113`, `webui/src/lib/ui-recipes.ts:69`). `--accent` is `--slate-5` on a `--slate-1` popover in light and on `--slate-3` in dark (`webui/src/styles/theme.css:46,59,230,240`). I computed 1.27:1 in light and 1.09:1 in dark. The contrast gate treats this wash as a "separation" bar of 1.10:1, explicitly not a WCAG bar (`webui/scripts/gate-contrast.mjs:40-46`, `:150`).
- Breaks: WCAG 1.4.11 (focused or selected state needs 3:1) and 2.4.7; H1.
- Fix: give the highlighted item a 3:1 indicator: a 2px inset ring in `--ring` or a 2px leading rule in `--primary`, on `focus`, `data-[highlighted]` and `data-[selected=true]`, kept in forced colours. Add a "highlighted item indicator >= 3:1 on popover" pair to the contrast gate.
- Files: `webui/src/ui/dropdown-menu.tsx`, `webui/src/ui/select.tsx`, `webui/src/ui/command.tsx`, `webui/src/lib/ui-recipes.ts`, `webui/scripts/gate-contrast.mjs`.
- Size S. Risk low to medium (every menu changes look; snapshot tests may need updating).

**2. Command palette: Enter opens a hidden or wrong item.**
- Where: Ctrl+K palette.
- Evidence: probe in `uiux-palette.cjs`. Typing "case" lists 12+ case hits first, yet the selected item (what Enter opens) is the Settings row "Detection & rules", off screen below them (`SHOTS/palette-q-case-1440.png`). Typing "audit" selects Settings "Storage & retention" above the "Audit log" page (`SHOTS/palette-q-audit-1440.png`). Only a page whose name equals the whole query is ranked first (`webui/src/soc/components/CommandPalette.tsx:300-316`); remote case hits arrive after the local selection was made and render above it (`CommandPalette.tsx:384-410`).
- Breaks: H1 (visibility of what Enter does), H5 (error prevention), H4 (palettes put a page match first).
- Fix: rank pages whose label starts with (then contains) the query into "Go to page"; when remote results arrive, reset the cmdk selection to the first rendered item (controlled `value`) and keep it in view.
- Files: `webui/src/soc/components/CommandPalette.tsx`.
- Size S. Risk low.

**3. "Updates unavailable" sits in the top bar of every page.**
- Where: top bar, beside the version chip.
- Evidence: every desktop screenshot, for example `SHOTS/overview-1440-light.png`. `SystemUpdateControl` makes it visible whenever the supervisor is unsupported or unreachable (`webui/src/soc/components/SystemUpdateControl.tsx:136-147`, `:185-194`). The standard says the update control appears "only when the backend reports a newer Stable candidate and a supported supervisor capability", and that non-actionable update setup goes in the secondary Sheet (`docs/development/ui-standard.md:2206-2218`).
- Breaks: the Console's own contract; H8 (permanent non-actionable chrome); H4.
- Fix: return `visible: false` in the top bar for the non-actionable states and show them in the version chip popover and in Settings, Release updates. Keep "Enable updates" (bootstrap required) for a Super admin only.
- Files: `webui/src/soc/components/SystemUpdateControl.tsx`, `webui/src/soc/AppShell.tsx`.
- Size S. Risk low (update control tests).

**4. On a phone (and below 1280px) Case Manager opens case 1 instead of the queue.**
- Where: `#/case_manager` at 390px and any width below the `xl` split.
- Evidence: the first screen on a phone is the detail of CASE-000046, with no queue (`SHOTS/cm-queue-390-light.png`, `SHOTS/cm-queue-390-dark.png`). The page opens the first case on arrival at every width (`webui/src/soc/pages/CaseManager.tsx:1278-1282`), and below xl the detail replaces the queue (`CaseManager.tsx:1295-1297`).
- Breaks: Material 3 list-detail (one pane on small windows, the list until the person selects); H3 (the person did not choose that case); H6.
- Fix: auto-open on arrival only when the split shows both panes. On compact widths land on the queue; a deep link with `caseId` still opens the case.
- Files: `webui/src/soc/pages/CaseManager.tsx`.
- Size S. Risk low to medium (tests that expect auto-open).

### P2

**5. KPI numerals change size from page to page, and inside one strip.**
- Evidence (measured hero numeral sizes, `uiux-measure.cjs`): Sources and Knowledge 24px, Cases 30.9px, Metrics 37.8px, Overview about 42px, Runbooks and Team 44px. The Cost strip mixes 24.7px ("$0.4702", "$0.1686") with 30.9px ("155K", "$0.0138"), so the headline Total cost is smaller than lesser tiles (`SHOTS/cost-1440-light-full.png`). Each tile sizes itself (`webui/src/soc/components/KpiStrip.tsx:18-20`, `KpiTile.tsx`), and pages pick `compact` or `comfortable` inconsistently.
- Breaks: H4; the "one KPI strip per page, the Overview's strip" rule (`docs/development/ui-standard.md:285`).
- Fix: one density for page-heading strips; let `KpiStripContext` share one rung across the strip (the smallest any tile needs), so tiles in a strip always match.
- Files: `webui/src/soc/components/KpiStrip.tsx`, `webui/src/soc/components/KpiTile.tsx`, `webui/src/soc/pages/Sources.tsx`, `webui/src/soc/pages/Knowledge.tsx`, `webui/src/soc/pages/Cost.tsx`.
- Size M. Risk medium (KpiTile has many tests).

**6. Three different time range controls, and "Off" alone.**
- Evidence: the shared picker (`SHOTS/overview-1440-light.png`, "Last 24h"); Audit's picker plus a separate "Custom" button (`SHOTS/audit-1440-light.png`; `webui/src/soc/pages/Audit.tsx:644-650`); Team activity's own "Today" control (`SHOTS/team-1440-light-full.png`; `webui/src/soc/pages/TeamActivity.tsx:353`, `webui/src/soc/pages/team/TeamRangeControl.tsx`). The standard says a windowed page has one `TimeRangePicker` (`docs/development/ui-standard.md:430-440`). On Logs the cadence trigger reads only "Off" (`SHOTS/logs-1440-light.png`; `webui/src/soc/components/TimeRangePicker.tsx:98-115`).
- Breaks: H4, H6.
- Fix: add a Custom (absolute) range section and calendar presets (Today, This week) inside `TimeRangePicker`, then migrate Audit and Team. Keep the word "Off" (it is the contract) but lead the cadence trigger with the auto-refresh icon so it reads as auto-refresh.
- Files: `webui/src/soc/components/TimeRangePicker.tsx`, `webui/src/soc/components/audit/AuditFilters.tsx`, `webui/src/soc/pages/Audit.tsx`, `webui/src/soc/pages/team/TeamRangeControl.tsx`, `webui/src/soc/pages/TeamActivity.tsx`.
- Size M. Risk medium.

**7. Metrics, Operational: the "Last 7d" picker does not apply to the page.**
- Evidence: header says "Last 7d" while the KPI strip and most panels say "all time" (`SHOTS/metrics-1440-light-full.png`). By design only LLM spend follows the range (`webui/src/soc/pages/Metrics.tsx:21-25`).
- Breaks: H1, H4 (a page control that silently does not control the page).
- Fix: on the Operational tab show a fixed "All time" label instead of the picker, with the range control on the LLM spend panel; the picker returns on Performance and Posture.
- Files: `webui/src/soc/pages/Metrics.tsx`.
- Size S. Risk low.

**8. Disposition donut: four categories share two near-identical greys.**
- Evidence: False positive, Benign, Duplicate and Undetermined are all grey (`SHOTS/metrics-1440-light-full.png`, `SHOTS/metrics-1440-dark.png`). FP and Benign both map to `info`, Duplicate and Undetermined to `muted-foreground` (`webui/src/soc/components/palette.ts:166-175`, `webui/src/soc/pages/Metrics.tsx:897-910`).
- Breaks: Carbon categorical palette guidance; H8 (a chart that cannot be read without the legend).
- Fix: keep True positive red and Suspicious orange, and give the four non-threat outcomes distinct steps of the CVD-safe chart ramp (or merge Duplicate and Undetermined into "Other"). The legend numbers stay.
- Files: `webui/src/soc/pages/Metrics.tsx` (and the chart ramp tokens in `webui/src/styles/theme.css` if a step is missing).
- Size S. Risk low (CVD gate re-run).

**9. Trend charts: no y-axis, the series is called "Value", and seven daily points are drawn as a smooth curve.**
- Evidence: Cost, "Spend over time": tooltip "Value $0.0855", no y-axis, curve bulges between days (`SHOTS/cost-1440-light-full.png`). `TrendArea` defaults `showYAxis = false`, names the series "Value" and uses `type="monotone"` (`webui/src/soc/components/charts.tsx:343-345`, `:400-405`); Cost uses the defaults (`webui/src/soc/pages/Cost.tsx:1183-1189`).
- Breaks: Carbon axes guidance; Apple HIG charting reference; H2.
- Fix: add `seriesName` (Cost passes "Spend"), turn on the y-axis for standalone charts, draw dots when there are 14 points or fewer, and use `linear` (or bars) for daily buckets.
- Files: `webui/src/soc/components/charts.tsx`, `webui/src/soc/pages/Cost.tsx`.
- Size S. Risk low.

**10. Case Manager queue rows truncate the status on almost every row.**
- Evidence: "Investigat...", "Escala..." at 1440 with the default queue width (`SHOTS/cm-queue-1440-light.png`). The case number never gives way and the status truncates first (`webui/src/soc/pages/CaseManager.tsx:693-700`; status words `:532`).
- Breaks: Atlassian lozenges (status labels short, truncation hides them); H6.
- Fix: give the status priority over the case number: put status before the number, and let the number shorten to its sequence ("000046") with the full number in the accessible name and tooltip.
- Files: `webui/src/soc/pages/CaseManager.tsx`.
- Size S. Risk low to medium (row anatomy tests).

**11. Phone case header: icon-only primary action and two overflow menus.**
- Evidence: below a 40rem pane the primary action and Take action become icons; Reopen is a circular-arrows icon, Take action a checklist icon, then a "..." More menu (`SHOTS/cm-evidence-390-dark.png`, `SHOTS/cm-response-390-light.png`; `webui/src/soc/pages/CaseDetail.tsx:2337-2369`). The tooltip that explains them needs hover.
- Breaks: H6 (recognition), H4 (refresh icon usually means reload).
- Fix: keep a short visible word on the primary action ("Close", "Reopen") and merge "..." into Take action on compact widths.
- Files: `webui/src/soc/pages/CaseDetail.tsx`.
- Size S. Risk low.

**12. Phone KPI strips fill the first screen and leave a lone tile.**
- Evidence: Cases (7 tiles) and Cost (7 tiles) take about 560px before any content (`SHOTS/cases-390-dark.png`, `SHOTS/cost-390-dark.png`); Team, Runbooks and Cases leave an odd last tile beside an empty cell (`SHOTS/team-390-dark.png`, `SHOTS/runbooks-390-dark.png`).
- Breaks: H8; the strip rule "two columns below 768px" without an odd-count rule (`docs/development/ui-standard.md:285-291`).
- Fix: below 640px show the strip as one horizontally scrolling row with snap points (or the first four tiles plus "Show all figures"), and span an odd last tile across both columns.
- Files: `webui/src/soc/components/KpiStrip.tsx`, `webui/src/soc/components/KpiTile.tsx` (`KpiTileGrid`).
- Size S to M. Risk low.

**13. Settings: "Detection" sits next to "Detection & rules".**
- Evidence: the Settings rail (`SHOTS/settings-1440-light.png`). "Detection" holds correlation, risk weights, escalation and the auto-close policy; "Detection & rules" holds the rule editor (`webui/src/soc/pages/settings/settings-sections-meta.ts:262-292`). The auto-close policy (non-negotiable 3's operator control) is hidden behind a name that does not say so.
- Breaks: H2, H6, H4.
- Fix: rename the "Detection" section to "Risk & auto-close" (keep the id `detection` so links do not break) and add keywords; regenerate the Help Center console map.
- Files: `webui/src/soc/pages/settings/settings-sections-meta.ts`, docs that name the section, the generated console map (`npm run gen:console-map`, `scripts/build_app_knowledge.py`).
- Size S. Risk low.

**14. Knowledge corpus lists resolved cases by internal id.**
- Evidence: "resolved_case:demo-00000539-0001" and the like (`SHOTS/knowledge-1440-light.png`). The list falls back to `document_id` when a document has no title (`webui/src/soc/pages/Knowledge.tsx:1017-1020`); the backend title falls back to the id (`backend/app/tools/rag.py:4098`, `backend/app/tools/vectorstore.py:131`). The standard says always the case number, never the internal id (`docs/development/ui-standard.md:319`).
- Breaks: H2; the Console's `caseLabel` rule.
- Fix: write a metadata title (case number and case title, as plain text) when a resolved case is indexed; in the Console, show "Resolved case CASE-000039" for older documents.
- Files: `backend/app/tools/rag.py`, `webui/src/soc/pages/Knowledge.tsx`.
- Size M. Risk low (case titles are untrusted text and already render as plain text).

**15. Logs: Message, the column analysts read, is the narrowest.**
- Evidence: Source takes 15rem and Message truncates on every row (`SHOTS/logs-1440-light.png`); fixed widths in `webui/src/soc/components/UnifiedLogsSheet.tsx:784-794`. There is no events-over-time chart above the table, which Discover shows when it can (Elastic docs above).
- Breaks: Carbon data table guidance on space and truncation; H8.
- Fix: Source 10rem with the `SourceMark` and a short name (full name in the tooltip), Message clamped to two lines. Later, an events-over-time band above the table that brushes the time range.
- Files: `webui/src/soc/components/UnifiedLogsSheet.tsx` (later `webui/src/soc/pages/UnifiedLogs.tsx`).
- Size S for the widths, L for the chart. Risk low.

**16. Demo Mode notices come in five styles.**
- Evidence: muted body line on Runbooks (`webui/src/soc/pages/Runbooks.tsx:822`, `SHOTS/runbooks-1440-light.png`), lock line in the editor (`webui/src/soc/runbooks/editor/RunbookEditor.tsx:179`, `SHOTS/runbook-detail-1440-darkpref.png`), plain line on Audit (`webui/src/soc/pages/Audit.tsx:840`), plain line on Team (`webui/src/soc/pages/TeamActivity.tsx:410`), right-aligned header text on Sources (`webui/src/soc/pages/Sources.tsx:131`).
- Breaks: H4; "a live condition is a `Callout`" (`docs/development/ui-standard.md:311`).
- Fix: one shared `DemoNotice` (a Callout, or one chip in the page header) used by all five.
- Files: the five files above plus a small component in `webui/src/soc/components/`.
- Size S. Risk low.

**17. Panel header links use three different grammars.**
- Evidence: on the Overview, "Detail →" is a ghost button with a tinted fill, "View all" a plain text button, "Review →" a link with an icon (`SHOTS/overview-1440-light-full.png`; `webui/src/soc/pages/Overview.tsx:5011-5019`, `:1216-1223`).
- Breaks: H4.
- Fix: one `PanelLink` (text, primary ink, trailing arrow icon, 24px target) in `@/design-system`, used by `Panel` actions.
- Files: `webui/src/design-system/` (panel), `webui/src/soc/pages/Overview.tsx`.
- Size S. Risk low.

### P3

**18. The case header truncates the owner.**
- Evidence: "Unassi..." at 1440 with the queue open (`SHOTS/cm-evidence-1440-light.png`); the owner is `max-w-[10rem] truncate` and gives way to the other chips (`webui/src/soc/pages/casedetail/CaseHeaderMeta.tsx:570-576`).
- Fix: when short of room, show the owner as the monogram only (name in the accessible name and tooltip) rather than a cut word.
- Files: `webui/src/soc/pages/casedetail/CaseHeaderMeta.tsx`. Size S. Risk low.

**19. Agent effectiveness reads as a wall of caveats.**
- Evidence: about 2,150px of mostly "Insufficient sample" and explanatory paragraphs (`SHOTS/effectiveness-1440-light-full.png`).
- Breaks: H8.
- Fix: lead each module with its figure or "Collecting: 6 of 20 cases" and a progress bar to the minimum sample; fold the caveat text into one "Why not yet?" disclosure per module.
- Files: `webui/src/soc/pages/AgentEffectiveness.tsx`, `webui/src/soc/pages/effectiveness/`. Size M. Risk low.

**20. Sign-in demo hint: the button says only "Use".**
- Evidence: `SHOTS/signin-1440-light.png`; `webui/src/soc/pages/Login.tsx:1414-1431` (accessible name "Use demo credentials").
- Fix: visible label "Use these". Size S. Risk low (login render test).

**21. No counts in the navigation rail.**
- Evidence: Approvals has 2 pending and the queue's Review has 4, but the rail shows no badge (`SHOTS/approvals-1440-light.png`, `SHOTS/cm-queue-1440-light.png`).
- Breaks: H1; Material 3 badges on navigation items.
- Fix: a small count badge on Approvals (pending) and Case Manager (Review), from data the shell already polls or one cheap count route.
- Files: `webui/src/soc/registry.tsx`, the nav rail in `webui/src/soc/components/NavSidebar.tsx`. Size M. Risk low.

**22. Communication: breadcrumb and page title disagree, and the Demo Inbox is empty.**
- Evidence: breadcrumb "Communication", heading "Inbox", 0 notifications in the seeded Demo (`SHOTS/inbox-1440-light.png`).
- Fix: the breadcrumb names the page ("Inbox"); seed three to five Demo notifications so the page can be shown.
- Files: `webui/src/soc/AppShell.tsx` (breadcrumb), the Demo seeding in `backend/app/engine/demo_generator.py` or `demo_runtime.py`. Size S. Risk low.

**23. Runbook trial: disagreements look like every other sampled case.**
- Evidence: 32 near-identical "Would close / False positive" rows; the two that differ (CASE-000071 "Left out", CASE-000052 "Would escalate") have no marker (`SHOTS/runbook-trial-1440-darkpref-full.png`).
- Breaks: H6, H8.
- Fix: mark differing rows (a "Differs" label and a light tint) and add a "Show only disagreements" switch.
- Files: `webui/src/soc/runbooks/trial/TrialRecords.tsx`. Size S. Risk low.

**24. Evidence entity row: labels and buttons look the same.**
- Evidence: "Internal" and "IP" (labels) sit beside "Copy" and "Ask AI" (buttons) in the same chip style (`SHOTS/cm-evidence-1440-light.png`).
- Breaks: Atlassian (lozenges are non-interactive; interactive needs its own treatment); H4.
- Fix: render Copy and Ask AI as ghost icon-and-text buttons after a small gap, labels stay badges.
- Files: `webui/src/soc/pages/casedetail/EvidencePanel.tsx` (and `AskAi.tsx`). Size S. Risk low.

**25. Row checkboxes are 16x16.**
- Evidence: probe in `SHOTS/axe-light.json` (`small` lists): Cases, Sources and the Case Manager "Select all" are 16x16. They pass WCAG 2.5.8 only through the spacing exception (axe passes them).
- Fix: make the whole leading cell the hit area (24px minimum, 44px on touch).
- Files: `webui/src/soc/components/DataTable.tsx`, `webui/src/soc/pages/CaseManager.tsx`. Size S. Risk low.

## Suggested order

1. Items 1, 2, 3 and 4: one small package, all S, each fixes a visible problem on every session.
2. Items 7, 8, 9, 13, 16, 17 and 20: copy, colour and chart fixes, S each, low risk.
3. Items 5, 6, 10, 11, 12 and 15 (widths): shared primitives, M, need focused tests and a both-themes check.
4. Items 14, 19, 21, 22, 23, 24, 25 and the Logs chart as capacity allows.

## Notes and limits

- Chat answers were walked once (`SHOTS/chat-answer-1440-darkpref.png`); chat log querying and the case Summary tab were out of scope.
- The What's new dialog did not appear after the first sign-in (already seen), so it was not reviewed.
- The sign-in page renders dark in a light OS: it follows the organisation default in the Demo. Not raised as an issue.
- axe-core cannot judge the menu highlight (item 1) because the highlight is a background wash, not an outline; the 1.09:1 and 1.27:1 figures are computed from the `theme.css` tokens.

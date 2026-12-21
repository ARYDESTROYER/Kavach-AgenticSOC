# Round 19 UIX specification: independent critique

Critic of `docs/research/2026-12-round19/ui/SPEC.md` (package UIX, standardisation sweep and measured
smoothness). Read only: no repository file other than this one was changed. Written 2026-12-13.

Inputs: the SPEC, `DECISIONS.md`, `critique.md` sections 1 to 3 and 4.3 UIX, `sweep.md`, the other Round 19
specs (`events/`, `events-routing/`, `sources/`, `runbook-trials/`), the main checkout at `c8cf92ca` and the UIF
branch `r19/uif` at `3aa7581b` (worktree `.claude/worktrees/wf_af42928c-c0e-1`). A seeded Demo was run on ports
18525 and 15525 to check data claims, then stopped.

## 0. Verdict

Not ready to build as written: **2 blockers, 18 majors, 15 minors**. The spec is well researched and most of its
code citations hold (section 1), but two instructions would ship wrong data, several sheet and top bar changes
regress behaviour that earlier rounds chose deliberately, the smoothness measurement can be fooled by the spec's
own loading change, and the "one grammar" goal stops at UIX's file boundary in ways a SOC lead will see on the
first day (severity drawn two ways, status chips left in chat and the Overview drill-down, density ignored by the
Audit table, no calendar ranges on any analytics page).

## 1. Claims checked against the code (what holds)

| Claim | Result | Evidence |
|---|---|---|
| Five range controls (Audit picker plus `AuditCustomRange`, Team control, Investigate `Select`) | holds | `pages/Audit.tsx:644-650`; `components/audit/AuditFilters.tsx:447`; `pages/Investigate.tsx:93-97`, `:570-580` |
| Audit zone in `localStorage`, default UTC, radio in the Time header menu | holds | `pages/Audit.tsx:95-108`, `:201`; `components/audit/AuditTable.tsx:126-130`; `audit-model.ts:36` |
| `StatusBadge` in Cases table and phone rows | holds | `pages/Cases.tsx:1424`, `:2333` |
| Cases header count and `pageEmpty` | holds | `pages/Cases.tsx:1649-1659`, `:2023` |
| Amber Demo badge on the queue panel; bulk refusal copy | holds | `pages/Cases.tsx:2088-2093`, `:2210` |
| `bg-accent-bar` is a gradient; 11 product users plus `BarList` | holds | `webui/tailwind.config.js:210`; grep lists 14 lines in 11 files |
| Release badge tone `warning` for Testing | holds | `AppShell.tsx:568` |
| Breadcrumb leaf uses `navItem(page)?.label` first | holds | `AppShell.tsx:1290-1292`; `nav.ts:182` exports `NAV_CHILDREN` |
| Phone controls sheet titles use tracked capitals; one `text-[11px]` | holds | `AppShell.tsx:1902`, `:1946`, `:1980`, `:2010`, `:1820` |
| Route transition waits for a 120 ms exit | holds | `components/motion/PageTransition.tsx` (`AnimatePresence mode="wait"`); `variants.ts:72-76` |
| `GET /api/rag/documents` is a loose dict envelope, so an additive key survives the response model | holds | `api/routes_rag.py:118-123`, `:163-170` |
| `has_permission` exists and writes no audit row | holds | `api/deps.py:1056-1067` |
| Persona labels reach no prompt; only `persona.id` is logged | holds | `agents/pipeline.py:1459`, `:1466-1469`; `agents/investigator.py:404`, `:438` |
| Resolved-case document ids are `resolved_case:<case_id>` with no `title` | holds | `tools/rag.py:2896-2919`, `:3008-3012`; Demo: 56 of 70 documents are `resolved_case`, titles equal the id |
| Demo has 2 pending approvals; Demo inbox is empty | holds | Demo: `GET /api/proposals?status=pending` count 2; `GET /api/notifications/inbox` total 0 |
| `state.proposals` and `state.inbox` are Demo aware | holds | `state.py:1227-1229`, `:1252-1254` |
| Demo enable audits on the real log | holds | `api/routes.py:3751-3794` |
| UIX guard ratchet has 27 exact entries | holds | `soc/__tests__/guard-allow/UIX.json` (UIF branch); it names 14 date files, not 15 (nit) |

## 2. Findings

Severity: **blocker** (wrong or unsafe), **major** (missing what the operator asked for or what a builder needs),
**minor**.

### Blockers

**UIX-CR-01 (blocker). Knowledge "Last indexed", the date fallback and the "newest 200" order all read
`added_at`, which resolved-case, seed and runbook documents never carry.**
- Evidence: only the import path stamps `added_at` (`tools/rag.py:4010-4022`); the resolved-case projections
  carry no such key (`tools/rag.py:2896-2919`, `:3008-3030`), and `_group_documents` falls back to `""`
  (`tools/vectorstore.py:136`). In the seeded Demo, 0 of 70 documents have `added_at`.
- Consequence: "Last indexed" reads the dash on a corpus built from resolved cases, or the last manual import
  date where one exists (a figure that looks like freshness and is not); every resolved-case row's "closed date"
  fallback reads the dash; "the 200 newest by `added_at`" is an arbitrary 200 ordered by id.
- Fix: have `resolve_case_labels` return `{case_id: {label, closed_at}}` from the case it already reads
  (`case.case_number`; `closed_at` or the terminal status-history time); order the 200 by the case's
  `closed_at` descending (ties by id) and say so; render "Resolved case CASE-000048" else "Resolved case, closed
  12 Dec 2026". Replace "Vector dimensions" with a count the store has ("Resolved cases 56", or "Sources 4"),
  not "Last indexed". Add a backend test with a resolved-case chunk that has no `added_at`.

**UIX-CR-02 (blocker). Emptying `UIX.json` forces two IANA-zone computations onto `@/lib/time`, which only
knows `local` and `utc`.**
- Evidence: `ViewerZone = 'local' | 'utc'` (`lib/time.ts:24` on UIF). `chat/blocks/charts/rebin.ts:10`,
  `:55-70` builds an `Intl.DateTimeFormat` with the axis's IANA `timeZone` to decide which calendar period each
  fine bucket belongs to (a computation, not a label). Team counts days in the operator zone and shows the person
  sheet's event times in the same zone on purpose: "event times are shown in the same zone, so an event and its
  day agree" (`pages/team/PersonSheet.tsx:218-220`, `team-format.ts` `eventClock`).
- Consequence: SPEC 5.16 ("rebin bucket labels `formatDay`") and 5.6 (person sheet times in the viewer zone,
  `eventClock` deleted), enforced by 7.2's last bullet and 7.4 #4 (`UIX.json` deleted), give wrong rebinned sums
  for any operator zone other than UTC or the browser's, and list a 23:30 event under a different day than the
  one that counted it.
- Fix: either (a) UIF adds an IANA option to `@/lib/time` (`zone: ViewerZone | { iana: string }`) before UIX
  starts, or (b) keep `rebin.ts` (1) and `team-format.ts` `eventClock` in the ratchet with a written reason and
  delete only the display formatters. In both cases the person sheet keeps the operator zone and names it, and a
  test pins an event at 23:30 operator time under its counted day.

### Majors

**UIX-CR-03 (major). Moving "Updates unavailable" into the release popover removes the only entry to the
blockers and their remediation, and mislabels a transient failure.**
- Evidence: the control opens a sheet listing `capability.blockers` with `message` and `remediation`
  (`components/SystemUpdateControl.tsx:411-425`). "Updates unavailable" has two causes:
  `!capability.supported` (`:137-143`) and `connection === 'unavailable'`, a status read failure (`:187-193`).
- Fix: the popover row reads "Unavailable on this deployment" only for the first cause and "Update status could
  not be read" for the second, and carries a "Why" button that opens the existing update sheet (same component,
  same permission gate). Test both causes.

**UIX-CR-04 (major). The source notice change contradicts operator and maintainer documentation the spec does
not list.**
- Evidence: `docs/operations/upgrades.md:1052` ("an amber Source available notice beside the version badge"),
  `docs/administration/settings.md:333`, `docs/development/ui-standard.md:1844-1847` (UIF), `AGENTS.md` section 8
  ("A separate amber source notice"), `docs/HANDOFF.md:280`; tests `soc/__tests__/release-badge.test.tsx:226`,
  `:239` find `upstream-source-notice` in the bar.
- Fix: add `docs/operations/upgrades.md` and `docs/administration/settings.md` to UIX's Help Center pages; list
  the `AGENTS.md` and HANDOFF sentences for REC and the ui-standard text for UIF; name the two tests to rewrite.

**UIX-CR-05 (major). The rule sheet becomes a non-modal inspector against a recorded operator choice, and its
keys would reach the Case Manager behind it.**
- Evidence: `components/RuleSheet.tsx:5-11`: "A modal side sheet ... (it is a destination, not an inspector) ...
  A modal owns the keyboard: no key typed in it reaches a shortcut of the surface behind it" (Round 14 operator
  choice C4 option A). `RuleLink` is hosted in the Case Manager facts rail (`pages/casedetail/FactsRail.tsx:591`),
  whose page binds J, K, `[`, `]` and Alt+1 to Alt+6. UIF's inspector is non-modal from 1280px
  (`ui/side-sheet.tsx:33`, `:79`).
- Fix: keep the rule sheet modal and only name its width: `SheetContent size="wide"` (or a `SideSheet
  kind="task"` with `width="wide"`). If the round wants it as an inspector, that is a new operator decision, not a
  sweep fix.

**UIX-CR-06 (major). Sheet width changes shrink content that needs the room.**
- Evidence: the Team person sheet is `size="xl"` (56rem) and holds a per-day table with one column per counted
  kind (`pages/team/PersonSheet.tsx:226`, `:325-342`); the spec moves it to `record` (35rem). The metric samples
  sheet is `lg:max-w-5xl` (64rem, `metrics-explain/SamplesSheet.tsx:89`); the spec moves it to `wide` (46rem).
- Fix: person sheet `xl`, samples `xl` (both exist in `SHEET_WIDTH`, UIF `ui/sheet.tsx:65-76`); add both to the
  7.4 #7 screenshots at 1440 and 1280 and to the axe overlay list.

**UIX-CR-07 (major). The spec says UIF stops inspectors stealing focus; UIF's primitive does not, and the Audit
inspector's focus and phone rules would be deleted with "its own modality code".**
- Evidence: SPEC 5.18 "inspector sheets beside a list never steal focus from the list (UIF)". `ui/side-sheet.tsx`
  has no `onOpenAutoFocus` handling (grep), so Radix focuses the content on open. Today
  `AuditInspector.tsx:660-667` focuses the title only for a click, Enter or the modal form so J and K keep focus
  on the row, and `:655-658` sizes the close button to 44px on a phone.
- Fix: 5.7 says "delete only `modal`, `onInteractOutside` and the Escape guard; keep `onOpenAutoFocus` with
  `focusTitleOnOpen`, `onCloseAutoFocus`, `aria-labelledby` and the close button classes"; the person sheet keeps
  its title focus. Add a test: open with J, focus stays on the row; open with Enter, focus on the title.

**UIX-CR-08 (major). Calendar presets and custom ranges reach no analytics page, so "one time range picker"
under-delivers.**
- Evidence: SPEC adds `custom` to Audit and Team only and `calendar` to none. The sweep's fix asked for calendar
  presets and a custom range "on every windowed page, not only Audit and Team" (sweep finding 1). The backend's
  window grammar already accepts calendar tokens and ISO ranges (`engine/time_windows.py:21-35`) and is used by
  `routes_metrics.py`, `routes_rule_summary.py`, `routes_reports.py`.
- Consequence: a SOC lead still cannot see "last week" or "this month" on the Overview, Metrics, Cost, Standup,
  Agent effectiveness, a dashboard or a rule sheet, and the Audit log has no "Yesterday".
- Fix: per page, state the wire mapping and turn on `calendar` (and `custom` where the endpoint takes ISO
  bounds): picker `now/d` maps to the server token `today` resolved in the operator zone, so the trigger names the
  zone when it differs from the viewer's (the Team zone line pattern). Where an endpoint cannot take it, record a
  known limitation per page.

**UIX-CR-09 (major). Severity is drawn two new ways in Round 19.**
- Evidence: UIX's `SeverityWord` is glyph plus word, no fill (SPEC 5.3); EVT's `LogLevelBadge` is a tinted
  `Badge size="sm"` with the severity token (`events/SPEC.md:556-557`); UIF's `SeverityBadge` stays
  (`soc/components/badges.tsx:147-162`, UIF) and is still used by the Overview drill-down and chat renderers.
- Fix: the orchestrator picks one row grammar for severity across Cases, Logs, case Evidence and chat (recommend
  `SeverityWord`, placed next to `CaseStatus` in `badges.tsx` by the INT step or exported for EVT to reuse), and
  INT checks it.

**UIX-CR-10 (major). `CaseStatus` adoption stops short of "everywhere a case status shows".**
- Evidence: remaining `StatusBadge` users: `pages/Investigate.tsx:233` (UIX file, absent from 5.8 although 7.4
  #4 will fail on it), `components/KpiDrilldownPanel.tsx:1949` (the Overview drill-down, not in the file plan),
  `chat/blocks/renderers/CaseListView.tsx:30` and `TableView.tsx:227` (the sweep named "chat case lists"),
  `pages/casedetail/WhyPanel.tsx:194`.
- Fix: add `Investigate.tsx:233`, `KpiDrilldownPanel.tsx` and `CaseListView.tsx` to UIX's plan; coordinate the
  `TableView.tsx` line with EVT (it owns one import there); give `WhyPanel.tsx` to its owner or list it as a known
  limitation.

**UIX-CR-11 (major). The Appearance density choice (D24) is not applied to UIX's own tables.**
- Evidence: UIF applies density in `DataTable` only (UIF diff). Raw tables remain in
  `components/audit/AuditTable.tsx`, `pages/Metrics.tsx`, `pages/Overview.tsx`, `components/RuleSheet.tsx` and
  `pages/team/PersonSheet.tsx` (grep for `<table` and `<Table`). The SPEC never mentions `useTableDensity`.
- Consequence: an analyst who picks Compact sees Cases tighten and the Audit log, the busiest record list, stay as
  it was.
- Fix: those tables read `useTableDensity()` for row height (or UIF makes `ui/table` read it); a test that Compact
  changes the Audit row class; a screenshot of Audit compact.

**UIX-CR-12 (major). The filter rows cannot be built as written.**
- Evidence: `FilterBar` has no start slot: its anatomy is search, up to three filters, More filters, then `meta`
  and `end` (`components/FilterBar.tsx:4-24`, props `:107-138`); the Case Manager puts its scope control outside
  the bar. SPEC 5.11 puts a `SegmentedControl` "at its start" on Inbox and Approvals; What's new is not said to
  use a `FilterBar`, yet 7.2 `filters.round19.test.tsx` requires one; Inbox grouping becomes a primary `Select`
  while Approvals grouping becomes a "More filters" checkbox (two grammars for one job, and grouping is not a
  filter); What's new would get a `SegmentedControl` of up to 11 options (`whats-new/notes.ts:103-114`).
- Fix: scope `SegmentedControl` in the panel title row (the Case Manager pattern), `FilterBar` below it with the
  search and filters; grouping is a primary `Select` "Group" on both Inbox and Approvals; What's new "Area" is a
  primary `Select` filter in its `FilterBar`. Update the 7.2 test to match.

**UIX-CR-13 (major). The measurement script's "ready" can be fooled by the spec's own delayed loader.**
- Evidence: SPEC 7.3 defines ready as "no visible `[data-loading-layout]` remains"; SPEC 5.0 makes a
  `LoadingState` `invisible` for its first 200 ms. During those 200 ms the page reads as ready before any data.
  Table skeleton rows do not carry the attribute (`design-system/loading.tsx:192` is the only emitter).
- Fix: ready means no `[data-loading-layout]` in the DOM (visible or not), no `[aria-busy="true"]` inside `main`,
  and a per-page ready selector (first data row, or the page's empty state); the JSON records which signal ended
  the wait.

**UIX-CR-14 (major). The reduced-motion check cannot see the transforms it is meant to catch.**
- Evidence: SPEC 7.3 counts `document.getAnimations()` with transform keyframes. motion.dev animates independent
  transforms such as `y` (the route and tab variants, `variants.ts:72-82`) by writing styles each frame, not
  through Web Animations, so they never appear in `getAnimations()`; the check passes vacuously.
- Fix: after each trigger, sample `getComputedStyle(el).transform` on the route wrapper, the opened sheet and the
  palette every animation frame for 300 ms and require identity throughout; keep `getAnimations()` as a second
  check for CSS.

**UIX-CR-15 (major). "Smooth" is measured only at Demo scale.**
- Evidence: the seeded Demo has 77 cases (Demo `GET /api/cases`) and 2 pending approvals; the INP probes (Cases
  sort, checkbox, search) run on that. A working SOC holds thousands of cases and a busy audit log.
- Fix: a `--scale` mode in `measure-smoothness.mjs` that serves 2,000 synthetic cases and 500 audit rows per page
  through Playwright route interception (no backend change), with the same INP and long-task budgets; record both
  columns in `MEASURE.md`.

**UIX-CR-16 (major). The Team custom range shows times the page ignores.**
- Evidence: UIF's custom form always has date and time fields and emits ISO bounds with a `formatRange` label
  that prints times (UIF `TimeRangePicker.tsx:493-541`); Team counts whole days in the operator zone. The mapping
  `to = toZonedParts(ms(to) - 1)` turns "30 Nov 00:00" into 29 Nov. The reverse mapping (URL token
  `2026-08-01..2026-11-30` back to a picker value and label) is not specified; after the 92-day clamp the trigger
  still names the full range.
- Fix: UIF adds `custom="days"` (date fields only), or Team sets the emitted range's `label` itself from the day
  tokens ("1 Aug to 30 Nov 2026, days in Asia/Kolkata"); specify the token to value mapping; relabel the trigger
  after a clamp.

**UIX-CR-17 (major). The Demo Inbox advertises a notification the product never sends, and the seed design has
gaps.**
- Evidence: `NotificationCategory.APPROVAL` is defined (`constants.py:809`) but emitted nowhere (grep of
  `NotificationCategory.` users: ASSIGNMENT, CASE_ESCALATED, CASE_NEW, CASE_RESOLVED, DIGEST, MENTION, SYSTEM).
  The Inbox empty line "Case escalations, assignments and approvals for you appear here" repeats the claim.
  `reset_demo` already runs `_enable_demo_unlocked` (`state.py:4294-4312`), so seeding "beside :4175 and in
  `reset_demo`" seeds twice after a reset. `InAppNotification.id` defaults to a random `new_id` (`models.py:1624`),
  against "deterministic". "The first seeded escalated case" has no order. With auth off the inbox key is the
  `default` bucket (`stores/inbox.py:69-73`), which a user-store loop never reaches.
- Fix: replace the approval item with a `mention` item on a seeded case; empty line "Case escalations,
  assignments, mentions and finished jobs appear here."; seed only inside `_enable_demo_unlocked` after
  `_seed_demo_runbook_trial`; ids `ntf-demo-{seed}-{n}-{user}`; cases ordered by `case_number` (and EVR's
  event-born candidates excluded); include `default` when auth is off; one `fanout` call instead of 50 appends.

**UIX-CR-18 (major). Chart and snapshot dates lose the zone the server used.**
- Evidence: `components/MetricHoverTrend.tsx:110-122` and `dashboard/widgets/mix.tsx:277` format UTC buckets with
  `timeZone: 'UTC'`; `chat/message/case-snapshot.ts:43` is UTC "so the same snapshot reads the same for everyone";
  `RuleSheet.tsx:1203` says "times in UTC". `formatDay` defaults to `local` (UIF `lib/time.ts:171-176`), and SPEC
  5.0 covers only `YYYY-MM-DD` strings. Flow 2 claims "every page follows at once".
- Fix: a 5.0 rule: an instant the server bucketed or a shared artefact is formatted in the server's zone
  (`zone: 'utc'` for these four), the axis names it, and flow 2 lists the surfaces that stay in a server zone
  (charts, rule sheet, Team) with their labels.

**UIX-CR-19 (major). The EVR adoption cannot compile in a parallel worktree.**
- Evidence: SPEC 5.3 imports `caseMemberCount` and passes `compact=true`, `activity=exclude`; both are EVR's
  (`events-routing/SPEC.md:485`, `:716`) and absent from UIX's base. EVR also asked for the Overview's open-case
  counts, which 5.2 omits.
- Fix: UIX ships without the EVR adoption; INT applies the three call sites (Cases, Investigate, Overview) after
  merging EVR, with the test; or EVR's `lib/case-members.ts` lands first as a small serial commit.

**UIX-CR-20 (major). Part 2 is about 40 files in one pass with no cut line.**
- Evidence: SPEC section 10 (a) to (j) spans 23 pages, about 20 components, a script, axe on 33 routes in two
  themes and four docs pages.
- Fix: mark P0 (top bar, CaseStatus on Cases and Standup, ranges on Audit and Investigate, target-size, loading
  geometry on Cases, script and axe) and P1 (the rest), and say what becomes a known limitation if P1 slips.

### Minors

**UIX-CR-21 (minor). `approvals: null` is unreachable, and "pending" includes `applying`.** `ProposalStore.list`
is fail-soft (`_load` returns `[]` on any exception, `stores/proposals.py:422-427`) and returns `pending` plus
`applying` (`:474-484`). Fix: say the count is "pending or applying" (as the Approvals Pending tab shows); either
read through `list_strict` with the expiry projection to make `null` real, or drop `null` and the test. On a 403
the poller clears the count and stops.

**UIX-CR-22 (minor). `RuleLink target="block"` breaks truncation on Auto-tuning.** `inline-flex` turns the text
into an anonymous flex item, so `truncate` (`Tuning.tsx:1445-1450`) no longer ellipsises. Fix: `block` adds
`block py-1` (16px line plus 8px makes 24px) or wraps the text in an inner `truncate` span; test both.

**UIX-CR-23 (minor). Investigate's empty-press copy regresses.** The type-aware error already exists
(`Investigate.tsx:445-449`, `:561-563`: "Enter a {type} value to investigate.", `role="alert"`); only the
`disabled` condition (`:596`) changes. Fix: keep the existing sentence and mechanism.

**UIX-CR-24 (minor). Built-in role descriptions can lie after an override.** The built-in matrix can be
overridden (`rbac/policy.py:543-553`); tier 1's "closing is for Tier 2 and above" ignores the responder. Fix:
prefix "By default:" and show "Modified" when the effective grants differ from `DEFAULT_MATRIX`; a test pins each
sentence against `DEFAULT_MATRIX`; align with `docs/administration/users-rbac.md:107-114`.

**UIX-CR-25 (minor). A third loading-tile grammar, and an endless "Loading" on error.** KpiTile has `pending`
(`KpiTile.tsx:524-529`) and Runbooks a `LoadingNumeral` (`Runbooks.tsx:256`, `:687`); `pageEmpty` covers errors
too (`Cases.tsx:1659`). Fix: one `loading` treatment (the `LoadingNumeral` shape, promoted) and, on a failed first
load, tiles read the dash beside `LoadError`.

**UIX-CR-26 (minor). The Overview keeps its page-level ring.** `Overview.tsx:4318` (`layout="page"`) is the
landing page; only Metrics' ring is replaced. Fix: same treatment as Metrics.

**UIX-CR-27 (minor). Relative times still lack the instant.** `humanizeAge` (101 uses) at `Cases.tsx:1495`,
`:2328`, `Users.tsx:322`, `:329`, `Approvals.tsx:488`, `:659`, `Inbox.tsx:203`, `Overview.tsx:1239`, `:1646` has
no title, against SPEC 5.0. Fix: list them for `TimeText kind="relative"` and add a test.

**UIX-CR-28 (minor). The entry budget figure omits the real base and two other router edits.** UIF measured
317,879 B stamped (`events/SPEC-CRITIQUE.md:41`); SRC and TRIAL also edit `router.tsx`
(`sources/SPEC-CRITIQUE.md:308-313`, `runbook-trials/SPEC-CRITIQUE.md:143-153`). Fix: state the base and a
per-package delta table owned by the orchestrator, not an absolute ceiling that assumes only EVT's 80 B.

**UIX-CR-29 (minor). Shared-file adjacency.** UIX's seed call sits at `state.py:4175-4179` beside TRIAL's
`_seed_demo_runbook_trial`, where EVR also adds its Demo seed (`events-routing/SPEC.md:597`); the
`tailwind.config.js` change repaints EVR's widgets (`widgets/detection.tsx:117`, `:132`) and TRIAL's strips; the
`KpiTile.tsx` class is in UIF's file. Fix: name the exact insertion line, tell EVR and TRIAL their screenshots
change, and get the orchestrator's sign-off for the UIF file.

**UIX-CR-30 (minor). Records and tests outside the list.** A new router breaks
`backend/tests/test_docs_round13_records.py:54` (router count in `AGENTS.md`) and
`test_docs_round16_integration.py:28-35` (`docs/reference/api.md` path count against `webui/openapi.json`);
`soc/components/motion/__tests__/motion.test.tsx:67`, `:84-99` assert `pageVariants.exit`. Fix: list all three
for INT and REC.

**UIX-CR-31 (minor). The spelling guard misses single words and "color".** It reads only strings "that contain a
space", so a label such as "Organization" passes, and it has no `colou?r` or `behavio` rule (D26 names "colour").
Fix: include JSX text nodes without a space and those two stems, excluding `className` and prop names.

**UIX-CR-32 (minor). "Header actions collapse into the overflow menu" has no primitive.** `PageHeader` has no
overflow support (grep). Fix: name the pages that need it at 390px and add one `actionsOverflow` pattern, or drop
the rule.

**UIX-CR-33 (minor). Case labels can add 2 s to Knowledge and read whole cases for a number.** A 2 s deadline
sits inside a page budgeted at 200 ms warm. Fix: a 300 ms deadline (a miss reads "Resolved case"); read only
`case_number` and `closed_at` where the store can project; respect the row-level scope hook when it is on.

**UIX-CR-34 (minor). Overlays and exit code.** The axe and reduced-motion overlay list lacks the person sheet,
the samples sheet, the FilterBar phone sheets, the custom range error state and the seeded Inbox; "exits 1 when a
budget fails" does not say whether the reported "every page" column counts (Chat 0.105 and Sources 0.106 already
fail it). Fix: add them; exit 1 only on UIX-page budgets, the rest reported.

**UIX-CR-35 (minor). Audit's zone flip drops explicit choices.** A viewer who chose UTC on Audit
(`soc.audit.timezone`, `audit-model.ts:36`) silently gets local. Fix: on first load after the change, if that key
says `utc` and `time_zone` is absent, show one Callout "Audit times now follow your Appearance time zone" with
"Use UTC", then delete the key.

## 3. Against the operator's words

- "standardizing things up": met on UIX's own pages; not yet across the console (UIX-CR-09, -10, -11, -12).
- "theming, feel": neutral chrome, solid bars and one numeral rung are good; the density half of D24 is missing
  (UIX-CR-11) and there is no dark-theme review of the new `SeverityWord` tokens on hovered and selected rows
  (add those pairs to the contrast gate).
- "excellent and smooth": the script is the right idea, but its ready signal, reduced-motion check and data scale
  need fixing before its numbers mean anything (UIX-CR-13, -14, -15).
- What a demanding SOC lead would still miss: calendar ranges on analytics pages (UIX-CR-08); counts for Review
  and Inbox in the rail (deferred); J and K paging on the Approvals and Inbox lists like Audit; page-aware browser
  tab titles (deferred to ROADMAP); one severity look between Logs and Cases (UIX-CR-09).

## 4. Non-negotiables

No breach found: no log read (#1), no new write path beyond the existing preference write from the Audit menu
(#2), `decide()`, `risk.py` and `signatures.py` untouched (#3), no model call (#6), plain-text labels and
notifications (#9), no new KV namespace, index, table or dependency (#12). #10: the Audit default changes from UTC
to local; it is declared, and UIX-CR-35 handles existing choices.

## 5. Security and privacy

`GET /api/nav/counts` is gated by `proposals:read` and denials are coalesced (`api/deps.py:952-955`); case labels
are gated by `cases:read`; the Demo seed writes only the Demo store. Two notes: the approval notification would
reach users without `proposals:read` (UIX-CR-17 removes it), and label resolution should respect the row-level
scope hook when it is on (UIX-CR-33).

## 6. Journal entry (for the orchestrator)

### 2026-12-13 01:00Z, Round 19 UIX spec critic: independent critique of the UIX specification
- Context: adversarial review of `docs/research/2026-12-round19/ui/SPEC.md` against the code, DECISIONS, the binding
  critique and the other Round 19 specs.
- Did: checked about 40 cited lines on `c8cf92ca` and `r19/uif`; ran the seeded Demo on 18525/15525 (RAG
  documents, approvals, inbox, case mix), then stopped it; wrote this file. No other file changed.
- Tests: none run (read only).
- Status: done. 2 blockers (Knowledge `added_at`; IANA zones forced onto `@/lib/time`), 18 majors, 15 minors.
- Next: the UIX spec writer revises sections 4.2, 4.4, 5.1, 5.6, 5.7, 5.9, 5.11, 5.13, 5.16 and 7.3; the
  orchestrator decides one severity grammar (UIX-CR-09), the rule sheet modality (UIX-CR-05) and the entry byte
  allocation (UIX-CR-28).

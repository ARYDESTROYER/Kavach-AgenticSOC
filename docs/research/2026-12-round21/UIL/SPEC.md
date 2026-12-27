# R21-UIL: one loading language for the Console (SPEC)

Package R21-UIL of Round 21. Size L, wave 1, two build parts, Console only. Written against the tree
`dfbcd6bf` (`origin/Testing`, 0.2.1 re-dated) and checked in a read-only worktree of it. Line numbers
are from that tree; FIX, RBT, RBS part 1, KGD part 1 and SRC part 1 merge before this package
(plan 5.4) and touch no file named here except where section 15 says so, so the builder finds each
site by the symbol named beside the line.

Revised after an independent critique; section 19 records how each of its 24 items was resolved.

Sources: the round plan (sections 2.4, 3, 5.2 R21-UIL, 5.3, 5.5, 5.6, 5.9 item 4, 5.10), the UIX
research note (section 3, rules L1 to L12, and the inventory), the EXT note (A6), the code, and a
production-build measurement made for this specification (section 3).

---

## 0. Summary

* Every page today shows a chain of two or three loaders in different places, up to eleven moving
  marks at once (Overview: four rings, six pulsing numerals and the Live dot), the word "Loading" up
  to ten times on one screen, a route skeleton that draws the pre-Round-14 page, four spinner shapes
  and four rotation periods. Runbooks moves by a layout shift of 0.103 when its data lands. This was
  re-measured on a production build for this specification and holds (section 3).
* UIL replaces that with one loading language: a route fallback drawn as today's page outline;
  static frames that draw at once and hold the page's height; one turning ring per view, in the
  region you are waiting for, handed to the next waiting region when its own region lands; no ring
  and no loading words for the first 200 ms of a wait, so a fast load never flashes a spinner; one
  label per region; one ring glyph and one period (1.35 s); a refresh glyph that turns only after
  you press it, with a slim bar for a reload you did not press; and a quiet landing. Four new guard
  rules keep it that way.
* It also fixes the four stale "source editor" strings in the setup wizard (EXT A6).
* No backend change, no new dependency, no state, no model call. The route outlines are chosen in
  CSS from the page id, so the entry chunk pays for markup and the navigation's wait clock only; the
  package may spend at most 300 B of entry (plan 5.5) and section 12 says what gives way if it would
  spend more.

---

## 1. Scope, non-scope and the decisions followed

**User ask served:** item 4, "UI UX standardization ... Loading animations better and cleaner".

**Round decisions followed:** D10 (this package ships first and alone on the Console; its guard rules
apply to every later package), D20 (0.2.2 Testing candidate, documentation line 0.2), the entry ledger
(plan 5.5: at most 300 B), plan 2.4 item 5 (measure on a production build), plan 2.8 (KGD's and TOUR's
loading states cite these rules).

**In scope**

1. The loading rules L1 to L12 (section 4), as UIX proposed them, corrected where the code says
   otherwise (section 2).
2. The shared primitives: `LoadingState`, `LoadingGlyph`, `LoadingShape`, `DelayedLoadingState`,
   `LoadingNumeral`, `KpiTile`, `KpiStrip`, `DataTable`, `RefreshButton`, `PageSkeleton`, the theme
   and activity stylesheets, the navigation's wait clock (section 6.4), and two new lazy modules:
   `RegionLoadingState` with `useLoadingTurn` (the turns of one page's wait, section 6.5) and
   `PageBodyFrame` (section 6.6).
3. Every product site that breaks a rule today (section 7): the 12 inner page loaders, the
   text-only "Loading" lines, the 35 files that use lucide `Loader2` or `LoaderCircle`, every
   `animate-spin` and page-local `animate-pulse`, the pages that show several rings at once, every
   page's first-load region (it joins its page's wait), the Runbooks layout shift, and the eight
   places where a reload of mounted content shows nothing once the refresh glyph stops turning by
   itself.
4. Four new rules in `console-grammar.guard.test.ts` with a ratchet allow file.
5. `docs/development/ui-standard.md`, `docs/development/design-system.md`, the design-system
   catalogue, and the two Help Center pages that describe first-load figures (`docs/USAGE.md`,
   `docs/analyst/overview.md`), with the knowledge corpus regenerated.
6. EXT A6: the four stale strings in `webui/src/soc/pages/Wizard.tsx`.
7. A measurement script and the before and after measurements on a production build.

**Not in scope**

* Fact grammar, chips, the Case Manager severity rail (UIG1). Panels, headers, phone strip collapse,
  time formats (UIG2). Source marks and presets (SRC). Key guides (KGD). The tour (TOUR).
* The boot spinner and the sign-in hand-off (`CenterSpinner` in `App.tsx`, the sign-in page's own
  glyph): they keep their own 300 ms reveal on the identity canvas (Round 17). `CenterSpinner` passes
  `reveal={false}` so the new default reveal never reaches it (section 7.8).
* Button labels that say what the action is doing ("Saving…", "Generating…") stay; only labels that
  switch to a sentence starting "Loading" change (L7).
* `webui/README.md` (FIX owns it, plan 5.2 R21-FIX).
* `webui/src/soc/runbooks/run/StartRunbookDialog.tsx` and `webui/src/soc/rules/RuleEditor.tsx` (RBT
  owns them and applies these rules itself, RBT-D13). After rebasing on RBT's merged tree UIL changes
  one attribute in `RuleEditor.tsx` (section 7.4) and nothing else in either file.
* `webui/src/soc/pages/settings/keys.tsx` and `webui/src/soc/pages/wizard/RuntimeReviewSteps.tsx`:
  plan 5.3 lists them under "UIL, then KGD part 2", but neither has a loading site, so UIL edits
  neither. `webui/src/soc/components/NotificationsEditor.tsx` has no loading site either.
* No backend, API, config, audit, realtime, storage or mapping change (section 6.1).

---

## 2. What the code says, and corrections to the research

Every claim below was checked in the tree. "UIX" is the research note.

| Claim (UIX) | Check | Result |
|---|---|---|
| `LoadingState` in 93 render sites, 80 files | `<LoadingState` and `<DelayedLoadingState` in product files | 73 `LoadingState` sites in 61 files plus 20 `DelayedLoadingState` sites in 14 files: 93 sites. Holds. |
| `DelayedLoadingState` in 16 files | grep | 14 files render it (16 mention it, counting its own file and the catalogue). |
| 12 inner `layout="page"` sites | grep | Holds: `Models.tsx` 242, `CaseDetail.tsx` 2837, `Dashboards.tsx` 346, `Cost.tsx` 1067, `Campaigns.tsx` 314, `Settings.tsx` 640, `Tuning.tsx` 948, `Standup.tsx` 502, `Workspace.tsx` 48, `Inbox.tsx` 732, `Reports.tsx` 62, `chat/report/ReportsLibrary.tsx` 355. The two sanctioned sites are `PageSkeleton.tsx` 30 and `App.tsx` 54. |
| `Loader2` or `LoaderCircle` in 35 files, 104 sites | grep | 35 files hold. 104 is the count of every token (imports included); there are 68 JSX elements plus one `icon: Loader2` reference (`AppShell.tsx` 443, the health pill's static "Checking…" icon). |
| `animate-spin` | grep | 38 files: the 35 above plus `DemoIndicator.tsx` 192 and `DemoModeSection.tsx` 422 (a turning `RotateCcw`) and `RefreshButton.tsx` 91. `AppShell.tsx` 684 turns a `RefreshCw` (allowed today by `guard-allow/W3.json`). |
| `animate-pulse` in 10 files | grep | Holds: 16 sites in 10 files. Without `motion-reduce`: `Runbooks.tsx` 701 and 1184, `RunbookEditor.tsx` 1561, `DemoModeSection.tsx` 415. Sanctioned live markers: `TimeRangePicker.tsx` 868 and 883, `StageTimeline.tsx` 250. |
| 13 text-only "Loading" sites | detector of section 6.11 | 13 is an undercount. The detector finds 49 today: the 38 sites of section 7.4 and the 11 first-load KPI captions of section 7.2 (`sub="Loading"`). |
| `Skeleton` in 16 files, 101 sites | grep | 16 files, 47 JSX sites (101 counts every mention). |
| `SkeletonCard` draws a bordered card with an icon chip | grep | True, and it has no caller. UIL deletes it with its test. |
| Periods 1.0, 1.2, 1.35, 1.6 s | `tailwind` default spin, `styles/activity.css` 95 and 103, `styles/theme.css` 518 | Holds, with one correction: 1.6 s is the chat brand ring around the navigation logo (`chat-brand-ring`), not the AI run ring. The AI run ring (`AiRunMark`) is the chat activity glyph at 1.2 s. |
| The route skeleton draws the pre-Round-14 page | `LoadingShape kind="page"`, `loading.tsx` 121 to 139 | Holds (an eyebrow, a title, a description line and three tiles pinned to the bottom, at 30% opacity). |
| `LoadingShape kind="rows"` ignores the table's columns | `loading.tsx` 84 to 101 | Holds: three fixed columns `1.1fr 1.6fr .8fr`. |
| Runbooks moves by CLS 0.103 | production build, section 3 | Holds (0.103). The cause, from the shift entries: the Trials panel's 96 px Suspense fallback and its three-row loading table grow and shrink above the library, then the library's 208 px loading box grows to its rows. |
| Recordings ran on the Vite dev server | plan 2.4 item 5 | Re-run on a production build for this specification (section 3). Every chain, mark count and label count reproduces. |
| The route fallback label names the page | `App.tsx` 220 passes `navLabel(page)` | It names the navigation group, not the page, for three pages: `chat` reads "Loading Workspace", `inbox` "Loading Communication", `overview` "Loading Overview" (its title is "Cyber Defence Center"). `navCurrentLabel` (`nav.ts` 263) already returns the right names; section 6.4 uses it. |
| L3 "the reveal ... become instant" under reduced motion | `theme.css` 1478 global reset | Taken literally, the global reset also removes the 200 ms hold, so a reduced-motion reader would see a flash on every fast load. Section 4 keeps the hold (it is not motion) and drops only the fade. |
| Count-up on a first load | `AnimatedNumber.tsx`, `useCountUp.ts` | Already static on first mount: a tile that shows `LoadingNumeral` and then gets `countTo` mounts the number at its value. UIL pins it with a test rather than changing code. |
| The KPI entrance stagger | `Overview.tsx` 4536 `Stagger` | Holds: 40 ms a tile, on first mount only. It is the only `Stagger` caller, and `Stagger` is not in the design-system catalogue. |
| Entry chunk | `vite build`, stamped as CI builds it | 318,063 B on `dfbcd6bf` against the 318,986 B budget: 923 B of headroom, as plan 5.5 expected. Lucide icons live in the separate `icons` chunk, so replacing `Loader2` changes the entry only by the props written at each site. |
| (critique) Overview's eleven marks | `Overview.tsx` 2231, `TimeRangePicker.tsx` 868 | They are four rings, six pulsing numerals (six tiles, `Overview.tsx` 4555) and the time range picker's pulsing Live dot: Overview's refresh starts on Live. The dot is a sanctioned live marker; it had no selector, so section 6.12 gives it `data-live-marker`. Overview is the only page whose picker starts on Live. |
| (critique) Refresh as the only reload feedback | `refreshing={loading}` callers with no `DataTable`, `LoadingBar` or stale state | Approvals, Baseline, Memory, Inbox (its comment at 725 to 727 relies on the glyph), `settings/storage.tsx`, `EnrichmentProvidersEditor`, `dashboard/BoardView` and the Models page's Providers tab show nothing else while a reload of mounted content runs. Models' catalogue table and AdminSessions' `SessionsTable` are `DataTable`s and already show its bar. Section 7.7 adds the bar. |
| (critique) Running job glyphs | `NotificationBell.tsx` 274, `Inbox.tsx` 231, `CaseManager.tsx` 610 and 662, `SystemUpdateControl.tsx` 85, 433, 551 | They show background work in progress (L11), not a region waiting for data. Section 7.5 makes them live markers; the update panel can show three at once today. |

---

## 3. Before measurements (production build)

**Method.** `vite build` of `dfbcd6bf`, stamped as CI builds it (`TLSOC_RELEASE_CHANNEL`,
`TLSOC_BUILD_SHA`, `TLSOC_BUILD_DATE`), served by `vite preview` against a seeded Demo backend. Chromium
at 1440x900, light theme (by rewriting the preferences response in the browser, nothing written to
the account), no reduced motion. Each page: a fresh context, sign in, settle on Inbox (Memory for the
Inbox row), then every `/api` request except the realtime stream waits 1.4 s and every not yet loaded
`/assets/*.js` chunk waits 0.7 s; the hash changes and eight frames are read at 60, 250, 600, 1000,
1600, 2400, 3400 and 5000 ms. A mark counts when its box is non-empty and it is visible. "Marks" is
the most moving marks in one frame (rings, loading bars, `animate-spin`, `animate-pulse`); "Rings",
"Pulsing" and "Turning" are each column's own maximum; "Words" is the most visible text nodes
starting with "Loading" in one frame; "Chain" is the sequence of loaders as they replace each other
(`page` is a page-layout ring in the page centre); "CLS" is layout shift from the hash change to 5 s.

This run did not exclude sanctioned live markers and counted any text whose box was non-empty. The
builder's before run on the round branch uses the definitions of section 13.4 (live markers
excluded, text at least 2 px in each dimension and not clipped). On the table below that changes
only Overview's row, shown with both readings: Overview is the only page whose time range picker
starts on Live, and no page drew visually hidden "Loading" text in these frames.

| Page | Marks | Rings | Pulsing | Turning | Words | Chain | CLS |
|---|---|---|---|---|---|---|---|
| Overview | 11 (10 without the Live dot) | 4 | 7 (6 numerals and the Live dot) | 0 | 10 | route ("Loading Overview") > four panel rings | 0.000 |
| Dashboards | 1 | 1 | 0 | 0 | 1 | route | 0.018 |
| Standup | 1 | 1 | 0 | 0 | 1 | route > page ring | 0.000 |
| Cases | 9 | 1 | 7 | 1 | 9 | route > table ring, seven numerals, turning refresh | 0.000 |
| Case Manager | 1 | 1 | 0 | 0 | 1 | route > panel ring | 0.041 |
| Campaigns | 2 | 1 | 0 | 1 | 2 | route > page ring | 0.000 |
| Logs | 8 | 1 | 8 | 0 | 1 | route > eight pulsing rows | 0.027 |
| Chat | 1 | 1 | 0 | 0 | 1 | route ("Loading Workspace") > page ring ("Loading chat") > inline ring | 0.001 |
| Entity investigation | 1 | 1 | 0 | 0 | 1 | route > panel ring | 0.001 |
| Reports | 1 | 1 | 0 | 0 | 1 | route > page ring > table ring | 0.000 |
| Hunts | 1 | 1 | 0 | 0 | 1 | route > nothing > panel ring > a second panel ring | 0.000 |
| Approvals | 2 | 1 | 0 | 1 | 1 | route > panel ring | 0.002 |
| Knowledge corpus | 4 | 1 | 3 | 0 | 4 | route > nothing > panel ring | 0.001 |
| Runbooks | 7 | 2 | 6 | 0 | 7 | route > table ring > two table rings | **0.103** |
| Operator memory | 5 | 1 | 4 | 0 | 5 | route > nothing > panel ring | 0.001 |
| Agent personas | 1 | 1 | 0 | 0 | 1 | route > panel ring | 0.001 |
| Metrics | 9 | 3 | 6 | 0 | 9 | route > nothing > three panel rings | 0.000 |
| Team activity | 1 | 1 | 0 | 0 | 1 | route > panel ring | 0.001 |
| Agent effectiveness | 3 | 3 | 0 | 0 | 3 | route > two panel rings > three rings | 0.011 |
| Cost | 1 | 1 | 0 | 0 | 1 | route > page ring | 0.000 |
| Models | 2 | 1 | 0 | 1 | 1 | route > page ring | 0.000 |
| Baseline | 2 | 1 | 0 | 1 | 1 | route > panel ring | 0.000 |
| Jobs | 2 | 1 | 0 | 1 | 1 | route > panel ring | 0.000 |
| Inbox | 2 | 1 | 0 | 1 | 1 | route ("Loading Communication") > page ring | 0.001 |
| What's new | 1 | 1 | 0 | 0 | 1 | route | 0.042 |
| Sources | 2 | 1 | 0 | 1 | 2 | route > table ring | 0.003 |
| Audit log | 2 | 1 | 0 | 1 | 1 | route > table ring | 0.002 |
| Auto-tuning | 2 | 1 | 0 | 1 | 1 | route > page ring | 0.011 |
| Settings | 1 | 1 | 0 | 0 | 1 | route > page ring | 0.000 |
| Settings, Health | 1 | 1 | 0 | 0 | 1 | route > page ring > panel ring | 0.000 |

The "nothing" in a chain is today's `DelayedLoadingState` hiding the page's first ring for 200 ms
after the route fallback has gone; UIL removes it by letting the page's first ring continue the
navigation's wait (section 6.4).

Cold loads (unthrottled) are not in this table: the Round 19 and Round 20 records already measured
them with `docs/research/2026-12-round19/ui/measure-smoothness.mjs`, and Runbooks and Chat read a
first-load layout shift of 0.095 to 0.106 there. The after run repeats both measures (section 13.4).

**Page anatomy at 1440x900 (production build, Demo data), used for the route outlines.** The content
column starts 264 px from the left (rail pinned) and is 1,152 px wide. The page header's title row
sits at y 89 (header box from y 80, 40 px tall). The first module starts 24 px below the header
(y 144). A KPI strip is 106 to 128 px tall on most pages (Cost 199, Standup 152). Pages with a strip
directly or after a control band: Overview, Standup, Cases, Knowledge corpus, Runbooks, Operator
memory, Metrics, Team activity, Cost, Models, Baseline, Sources, Auto-tuning. Case Manager and Chat
have no page header. Settings draws a 248 px section rail and a content column. At 390x844 the title
row sits at y 88 to 91, strips are two columns and 213 px tall (up to 546 px on Cost), and every
page is one column.

---

## 4. The loading language (normative)

These are the rules every Console surface follows from this package on. They replace the first two
paragraphs of "Motion and loading" in `ui-standard.md` (section 14).

* **L1 One wait, one mark.** A view shows at most one moving loading mark at a time: the shared ring
  (`LoadingGlyph`). Every other region still loading is a static frame. The ring sits in the page's
  primary region while that region waits (its main table, the conversation being restored, the Logs
  results), else in the first waiting region in reading order, and never in the page centre once the
  page header is drawn. When the ring's region lands, the next waiting region takes the ring on the
  same clock (section 6.5), so a view that still waits always shows one ring and says what it waits
  for. A `LoadingBar` over content that is already mounted counts as the view's one mark while it
  runs. Not loading marks: the sanctioned live markers (the time range picker's Live dot, the newest
  terminal timeline marker, the chat activity glyph, the AI run mark, the chat brand ring, and the
  glyph of a running background job), each marked with `data-live-marker` or its own `chat-activity`
  or `chat-brand-ring` class; and a control's
  own glyph while the action the person started on it runs (a waiting button, a pressed Refresh).
* **L2 Frames match the final layout.** The route fallback draws today's page outline: a title bar
  where the page title sits, a KPI strip frame on pages that have a strip, a panel frame for the main
  region, a section rail on Settings, and no title on Case Manager and Chat. A table's first load
  draws its own rows, with its own displayed columns, at the viewer's density. Frames are static and
  draw at once: no pulse, no shimmer, no hold.
* **L3 The ring waits 200 ms.** On every blocking loader, the route fallback included, the ring and
  its words, and any loading status a screen reader would hear, stay unseen and unannounced for the
  first 200 ms of the wait, then fade in over 120 ms. Frames draw at once, so the page keeps its
  shape. It is CSS (`.loading-reveal` on the loader's status element), not a timer. A wait is
  one-shot (section 6.4): it opens when you navigate, or when a region of the page starts waiting
  while none is open; every region that starts waiting while it is open shares its clock, so a
  hand-over never restarts the hold or the ring's phase; it closes one frame after its last waiting
  region lands, and a later wait (a filter change, another report) opens its own, with the full
  200 ms.
* **L4 Never chain page loaders.** Only the route fallback is a page-level loader. A page that still
  waits after its chunk arrived draws its header and the controls that do not depend on the data,
  then frames, and puts the ring in its region. A page that has nothing of its own to draw yet
  (Dashboards before the board resolves, the chat chunk inside Workspace, the reports chunk) renders
  the route fallback for the same page, which continues the same wait.
* **L5 One label per region.** The ring's label names the wait ("Loading cases"). First-load states
  carry no description line. KPI tiles on a first load show a static numeral bar and no caption; the
  strip carries one `aria-busy` and one screen reader line, "Loading figures", which holds 200 ms like
  the ring. A header count keeps "Loading {noun}" until it has a number (Round 19). A control whose
  options are still loading shows the glyph followed by its words (a select's placeholder included),
  never the words alone.
* **L6 Refresh is for refreshes.** `RefreshButton` turns only after its own press, never during a
  first load and never during a reload it did not start. A reload of mounted content the person did
  not press (a filter, a range, a tab, a realtime update) shows the slim `LoadingBar` on the region
  it reloads; a page whose reloads keep content mounted has one (section 7.7).
* **L7 One glyph, one period.** A button or inline wait uses `LoadingGlyph size="xs"` (16 px) in the
  place of the icon it replaces, never lucide `Loader2` or `LoaderCircle`. A waiting button keeps its
  action label (never "Loading…", "Loading 200 more"). A running background job's glyph is the same
  ring (a live marker, L1). One period, 1.35 s, for the ring, the refresh glyph, the chat activity
  glyph, the AI run mark and the chat brand ring. `animate-spin` does not appear in product code.
* **L8 Hold the height.** A frame is as tall as what replaces it. A panel that appears only after its
  data draws its frame from the first paint. First-load CLS is at most 0.05 on every page, on a
  production build, throttled and cold.
* **L9 Land quietly.** Content replaces a frame with a 120 ms opacity fade (`.loading-land`) on the
  shared primitives (table rows, KPI numerals). No KPI entrance stagger, and a figure never counts up
  on a first load (counting stays for changes the person caused).
* **L10 Reduced motion.** The ring is its static partial arc (unchanged). The 200 ms hold of the ring
  and its words stays (it is not motion); the fades are instant. Frames are static already.
* **L11 Long work is a job.** Work over about 10 s (exports, imports, bulk work, the supervised
  update) shows the existing Jobs progress (determinate when known, with Cancel), never a ring alone.
* **L12 Guarded.** The grammar guard enforces L1, L4, L5 and L7 through four rules (section 6.11).

---

## 5. Decisions

| Id | Decision | Basis |
|---|---|---|
| UIL-D1 | Scope is L1 to L12 and EXT A6 (section 1). | plan 5.2 |
| UIL-D2 | The route fallback's outline is chosen in CSS from the page id: `PageSkeleton` renders one fixed set of frame parts on an element carrying `data-route-fallback="<page id>"`, and `theme.css` shows or hides parts per page. Four outlines: **list** (title bar, main panel; the default for any id not named), **strip** (title bar, strip frame, main panel), **workspace** (no title, one full-height main region), **settings** (title bar, hairline, section rail from 1024 px, content panel). The entry pays for markup only; adding a page to an outline is a CSS edit. | plan 5.5 (UIL at most 300 B); UIX section 3.4 budget note |
| UIL-D3 | The fallback's title is a static bar, not text. | the navigation label differs from the page title on some pages (section 2); a title that changes on landing reads as a flash |
| UIL-D4 | The fallback's label is `Loading {routeLoadingLabel(page)}`, where `routeLoadingLabel(page)` is `navCurrentLabel(page) ?? navLabel(page)`, kept as written when any later word starts with a capital letter (a product name such as "Case Manager"), otherwise with its first letter lower-cased. | section 2 (wrong labels); Round 19 sentence case inside a sentence; `navCurrentLabel` already exists |
| UIL-D5 | The reveal is CSS on the **status element** of every `LoadingState` (the ring and its words) and on the KPI strip's status line; a loader's box, its frame geometry and every static frame draw at once. Opt out with `reveal={false}` for a wait the person just started and can see on the control. The boot spinner (`CenterSpinner`) opts out and keeps its own 300 ms `login-delayed-reveal`. Under reduced motion the 200 ms hold stays and the fade is instant: `.loading-reveal` overrides the global reduced-motion reset for that one class. | L3, L10; section 2 correction; critique items 2 and 12 |
| UIL-D6 | Waits are one-shot. App opens the navigation's wait (`markRouteStart`), the route fallback holds it while mounted, a page's first-load regions join it (`useLoadingTurn`), and it closes one animation frame after its last holder leaves. A region that starts waiting while no wait is open for its page opens a new one. A loader that continues a wait sets `--loading-elapsed` on its status element, so the hold runs from the wait's start and the ring keeps its phase; every other status element resets `--loading-elapsed` to 0. | UIX 3.2 ("three positions in three seconds read as three different waits"); critique items 1 and 17 |
| UIL-D7 | `LoadingState` gains `presence: 'ring' \| 'frame'`. The regions of one page's wait take turns: the primary region while it waits, else the first waiting region in reading order, holds the ring; the others are frames (static, hidden from assistive technology); when the ring's region lands the next waiting region takes it. | L1; critique item 3 |
| UIL-D8 | First-load states drop their description line. The `description` prop stays for compatibility (dialogs that explain a wait may keep one). | L5 |
| UIL-D9 | KPI first load is `KpiTile loading` (static numeral, no caption, caption line kept) and `KpiStrip loading` (`aria-busy` and "Loading figures" inside `.loading-reveal`). `LoadingNumeral` becomes static. Pages stop passing `sub="Loading"`. | L5, L2, L3 |
| UIL-D10 | `RefreshButton` turns only after its own press, with the new `.console-spin` (1.35 s). The eight places of section 7.7 gain the slim `LoadingBar` for reloads of mounted content. | L6, L7; critique item 4 |
| UIL-D11 | Button and inline waits use `LoadingGlyph size="xs"` (16 px, the Button primitive's icon size; outside a Button a smaller slot passes `className="size-3"` or `size-3.5`). | L7 |
| UIL-D12 | One period, 1.35 s, for the ring, `.console-spin`, `.chat-activity` and `.chat-brand-ring`. | L7 |
| UIL-D13 | `DataTable`'s first load draws `loadingRows` frame rows from its own displayed columns and density, with one ring centred over them. The default `loadingRows` becomes 6 (216 px at the default compact density, the nearest to today's 208 px box), so an untuned table keeps today's first-load height. `LoadingShape kind="rows"` stays for regions that are not tables. | L2, L8; critique item 14 |
| UIL-D14 | `LoadingShape kind="page"` is removed; the route outline lives in `PageSkeleton` and CSS. `LoadingShapeKind` is `'none' \| 'panel' \| 'rows'`. | L2, entry bytes (the page geometry leaves the entry) |
| UIL-D15 | A new lazy `PageBodyFrame` draws a page body that waits after the header (strip from the page's own exported tile labels, panel frames, one ring). | L4, L2; critique item 21 |
| UIL-D16 | Quiet landing: Overview's strip stops using `Stagger` (a plain wrapper per tile keeps its classes), and `Stagger.tsx` is deleted (no other caller, not in the catalogue, no test); `.loading-land` on table rows and KPI numerals that replace a frame; a test pins "no count-up on first load". | L9; critique item 24 |
| UIL-D17 | Four guard rules (section 6.11). Sanctioned permanent floors (header counts, the pending window sub, the two live markers) are recorded in `guard-allow/UIL.json` with a note, as Round 19's `UIX.json` records its floors. `KNOWN_PACKAGES` gains `UIL`; it gains `RBS` only under the UIL-D20 fallback and `RBT` only if RBT's merged files still break a rule. There is no `placeholder=` exemption: RBT's revised specification (its 5.12 and RBT-D13) draws the rule editor's pending select as a glyph followed by words, which rule (a) sanctions. | L12; critique items 5 and 19 |
| UIL-D18 | Acceptance budgets: section 13.4. | L8, plan 5.9 item 4 |
| UIL-D19 | EXT A6 copy as written in section 8.3, not the fork's wording. | EXT A6 |
| UIL-D20 | `RunbookEditor.tsx` is edited at its four placeholder lines (1561, 2279, 2284, 2306), not only at 1561 as plan 5.3 says: the other three are the same kind of pulsing placeholder, RBS part 4 (the file's next owner) starts after UIL merges, and RBS part 4's specification does not plan to touch them. **Orchestrator sign-off needed.** If refused, UIL edits line 1561 only, records the other three in `guard-allow/RBS.json` (`KNOWN_PACKAGES` gains `RBS`), and in the same decision the orchestrator adds their removal to RBS part 4's scope, so the entries do not become permanent. | plan 5.3 row `runbooks/editor/*`; critique item 19 |
| UIL-D21 | The health pill's "Checking…" state uses lucide `CircleDashed` (static) instead of a static `Loader2`. | L7, guard rule `inline-spinner` |
| UIL-D22 | The repository measurement script takes the Console address and the account name as required arguments and the password from the environment variable `MEASURE_PASSWORD` (it exits with a message when the variable is unset), with no default address, port or credential. `MEASURE.md` and `AS-BUILT.md` record neither the address nor the account. | the repository rule on addresses and credentials; critique item 22 |
| UIL-D23 | A running background job's glyph (the Jobs rows in the bell and Inbox, Case Manager's bulk-job marks, the supervised update's stage list) is the shared ring at `size="xs"` carrying `data-live-marker`: a live marker, not a loading mark. The supervised update panel turns at most one glyph at a time, the running stage's; its reconnecting and rollback callouts use static icons. | L1, L11; critique item 16 |
| UIL-D24 | Every first-load loader of a page joins its page's wait (section 7.2), so the route fallback, the page's first ring and any hand-over read as one wait. | L3, L4; critique items 1 and 3 |
| UIL-D25 | UIL updates the two Help Center pages that describe first-load figures and regenerates the knowledge corpus in the same change. | critique item 15 |

---

## 6. Contracts

### 6.1 Backend

None. No model, route, grant, error code, config key, audit action, realtime frame, KV namespace, table
or mapping changes. `backend/` is not touched; the backend test count does not change.

### 6.2 `webui/src/design-system/loading.tsx`

```ts
export type LoadingLayout = 'page' | 'panel' | 'table' | 'inline';        // unchanged
export type LoadingShapeKind = 'none' | 'panel' | 'rows';                 // 'page' removed (UIL-D14)
export type LoadingPresence = 'ring' | 'frame';                           // new (UIL-D7)

export interface LoadingGlyphProps extends React.HTMLAttributes<HTMLSpanElement> {
  size?: 'xs' | 'sm' | 'md' | 'lg';   // xs new: 'size-4' (16 px); sm 'size-5', md 'size-8', lg 'size-10' unchanged
}

export interface LoadingShapeProps extends React.HTMLAttributes<HTMLDivElement> {
  kind: Exclude<LoadingShapeKind, 'none'>;
  rows?: number;                       // unchanged
}

export interface LoadingStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  label: string;                       // unchanged: the visible and accessible words, "Loading {noun}"
  description?: string;                // kept for compatibility; first-load states pass none (UIL-D8)
  layout?: LoadingLayout;              // default 'panel'
  shape?: LoadingShapeKind;            // default 'none'
  shapeRows?: number;
  presence?: LoadingPresence;          // new, default 'ring'
  reveal?: boolean;                    // new, default true: the CSS hold and fade of the ring and words (L3)
  startedAt?: number;                  // new: epoch ms of the wait this loader continues (UIL-D6)
}
```

Rendering (normative). The loader has two parts, so that its frame draws at once and only the ring
and its words wait (UIL-D5):

* **The root** (`ref` and every other prop, `data-testid` and `className` included, go here): the
  box (`LAYOUT_CLASS[layout]`), the optional `LoadingShape`, `aria-busy="true"`,
  `data-loading-layout={layout}` and `data-loading-presence={presence}`. It has no `role` and no
  `aria-label`. It draws at once.
* **`presence="ring"`**: the root holds the **status element**, `<div role="status"
  aria-live="polite" aria-atomic="true" aria-label={label} data-loading-status="">`, which holds the
  glyph, the visible label and the optional description, laid out as today.
* **`presence="frame"`**: the root also carries `aria-hidden="true"` and holds only the shape; no
  status element, no glyph, no words. The caller's region carries `aria-busy` where it is not
  already the root.
* **The clock.** The status element is a small inner component that reads `startedAt` once, at its own
  mount (a `useState` initialiser), and computes `elapsed = max(0, now - startedAt)`. When `startedAt`
  is a finite number it carries `data-loading-continued=""` and the style `--loading-elapsed:
  <elapsed>ms`. It carries the class `loading-reveal` when `reveal` is true and either `startedAt` is
  absent or `elapsed` is under 200 ms; at 200 ms or more the hold is over and it draws at once.
  Because the status element mounts when a region takes the ring, a region that turns from frame to
  ring reads the elapsed time at that moment, not at its own first render.
* `LAYOUT_CLASS.page` becomes `w-full`: its height now comes from the route outline (section 6.3);
  the boot spinner passes `min-h-dvh` as today.
* The `shape="page"` branch of `LoadingShape` is deleted.
* `LoadingGlyph` keeps `aria-hidden="true"` and `data-testid="console-loading-glyph"`, and passes
  other attributes through (so a live marker can carry `data-live-marker`).

Exports from `@/design-system` gain `type LoadingPresence`. Tests that read the status by role keep
working (`getByRole('status', { name })`); tests that read the box's attributes through the status
now read the root (`getByTestId`, or the status's `closest('[data-loading-layout]')`); section 13.1
F12 names them.

### 6.3 Stylesheets

`webui/src/styles/theme.css`, in `@layer utilities` beside the progress ring (around line 479):

```css
/* Round 21 (UIL L3): the ring and its words wait 200 ms, unseen and unannounced, then fade in over
   120 ms; frames draw at once. --loading-elapsed (set by a loader that continues an earlier wait)
   shortens the hold and keeps the ring's phase. */
@keyframes loading-reveal { from { opacity: 0; visibility: hidden; } }
@keyframes loading-hold   { from, to { visibility: hidden; } }
@keyframes loading-land   { from { opacity: 0; } }
@keyframes console-spin   { to { transform: rotate(360deg); } }

.loading-reveal {
  animation: loading-reveal 120ms var(--motion-ease-standard, ease-out)
    calc(200ms - var(--loading-elapsed, 0ms)) backwards;
}
/* A status that continues no wait never inherits a parent's elapsed time. */
[data-loading-status]:not([data-loading-continued]) { --loading-elapsed: 0ms; }
[data-loading-continued] .console-progress-ring,
[data-loading-continued] .console-progress-ring__arc {
  animation-delay: calc(-1 * var(--loading-elapsed, 0ms));   /* the ring keeps its phase */
}
@media (prefers-reduced-motion: no-preference) {
  .loading-land { animation: loading-land 120ms var(--motion-ease-standard, ease-out) both; }
  .console-spin { animation: console-spin 1.35s linear infinite; }
}
```

and in the global reduced-motion block (line 1478, unlayered), after the `*` rule, so the hold
survives the reset (the class outranks the universal selector; both are `!important` and unlayered):

```css
@media (prefers-reduced-motion: reduce) {
  .loading-reveal {
    animation: loading-hold calc(200ms - var(--loading-elapsed, 0ms)) linear !important;
  }
}
```

Because a status whose elapsed time is 200 ms or more drops `loading-reveal` (section 6.2), the
computed hold and delay are never negative. The builder verifies in Chromium that a fast load draws
the frame at once and never the ring, a slow one fades the ring in at 200 ms, a continuation draws at
the remaining time with the ring in phase, a nested status without `startedAt` holds the full 200 ms,
and the reduced-motion hold survives the global reset.

The route outline (UIL-D2), in `@layer components`:

```css
/* Round 21 (UIL L2): the route fallback draws today's page outline, chosen by page id. */
.route-frame {
  display: grid; grid-template-columns: minmax(0, 1fr); row-gap: 1rem;
  width: 100%; max-width: 1760px; margin-inline: auto;
}
@media (min-width: 1280px) { .route-frame { row-gap: 1.25rem; } }
@media (min-width: 1536px) { .route-frame { max-width: 1920px; } }
@media (min-width: 1920px) { .route-frame { row-gap: 1.5rem; } }
.route-frame__title  { height: 2rem; width: min(14rem, 60%); margin-top: .5rem;
                       margin-bottom: calc(1.5rem - 1rem); border-radius: 6px;
                       background: hsl(var(--muted) / .75); }   /* 24 px to the first module */
@media (min-width: 1280px) { .route-frame__title { margin-bottom: .25rem; } }
@media (min-width: 1920px) { .route-frame__title { margin-bottom: 0; } }
.route-frame__strip  { display: none; height: 13.25rem; }        /* two-column strip on a phone */
@media (min-width: 768px) { .route-frame__strip { height: 8rem; } }
.route-frame__rail   { display: none; }
.route-frame__main   { min-height: clamp(18rem, calc(100dvh - var(--header-h) - 12rem), 48rem); }
/* strip outline */
:is([data-route-fallback='overview'], [data-route-fallback='standup'], [data-route-fallback='cases'],
    [data-route-fallback='knowledge'], [data-route-fallback='runbooks'], [data-route-fallback='memory'],
    [data-route-fallback='metrics'], [data-route-fallback='team'], [data-route-fallback='cost'],
    [data-route-fallback='models'], [data-route-fallback='baseline'], [data-route-fallback='sources'],
    [data-route-fallback='tuning']) .route-frame__strip { display: block; }
/* workspace outline */
:is([data-route-fallback='case_manager'], [data-route-fallback='chat']) .route-frame__title { display: none; }
:is([data-route-fallback='case_manager'], [data-route-fallback='chat']) .route-frame__main {
  min-height: calc(100dvh - var(--header-h) - 3rem); }
[data-route-fallback='chat'] .route-frame__main { background: transparent; }
/* settings outline */
@media (min-width: 1024px) {
  [data-route-fallback='settings'] { grid-template-columns: 248px minmax(0, 1fr); column-gap: 1.25rem; }
  [data-route-fallback='settings'] .route-frame__title { grid-column: 1 / -1; }
  [data-route-fallback='settings'] .route-frame__rail { display: block; align-self: start;
    height: 20rem; border-right: 1px solid hsl(var(--border));
    background: repeating-linear-gradient(to bottom, hsl(var(--muted) / .75) 0 .875rem, transparent .875rem 2.25rem)
                no-repeat 0 1.25rem / calc(100% - 1.25rem) 15rem; }
}
@media (forced-colors: active) { .route-frame__title { background: GrayText; } }
```

`.route-frame__main` is the `LoadingState` root inside the outline (section 6.4); `LoadingState`
already lays its box out as a centred flex container, so the outline sets only its height. Values are
starting points from section 3; the builder tunes heights so the after run meets L8, and records the
final values in the as-built note. The ids named must be page ids (a test reads the CSS, section 13.1
F3). These values encode today's page anatomy, so a later package that changes a page's header,
strip or column geometry owns their update (section 15, cross-package contracts).

`webui/src/styles/activity.css`: `chat-activity-spin` runs at `1.35s` in both rules (lines 95 and 103).

`webui/tailwind.config.js` is not changed (`animate-spin` simply stops being used).

### 6.4 The navigation's wait and the route fallback: `PageSkeleton.tsx`, `nav.ts`, `App.tsx`

```ts
// soc/nav.ts (entry)
/** Round 21 (UIL-D4): the page a route fallback names, as a reader reads it inside "Loading …". */
export function routeLoadingLabel(page: PageId): string;

// soc/components/PageSkeleton.tsx (entry)
/** Open the wait for `page` (UIL-D6). Idempotent per key: a call with the same page and key as the
 *  last call does nothing, so a re-render or a discarded concurrent render keeps the open wait. */
export function markRouteStart(page: PageId, key: unknown): void;
/** Start (epoch ms) of the open wait when it is for `page`, else undefined. */
export function routeStartedAt(page: PageId): number | undefined;
/** The page of the last wait opened, open or closed (the page on screen). */
export function routePage(): PageId | undefined;
/** Hold the open wait while a loader that continues it is mounted; returns the release. */
export function holdRouteWait(): () => void;

export interface PageSkeletonProps {
  page: PageId;             // required (was absent)
  /** The noun after "Loading", when it is not the page's own name ("the dashboard"). */
  noun?: string;
}
export const PageSkeleton: React.FC<PageSkeletonProps>;
```

**The wait** (one at a time; the Console shows one page):

* `markRouteStart(page, key)`: when `page` and `key` equal the last call's, nothing happens.
  Otherwise a new wait opens for `page`, starting now, with no holders, and one animation frame
  later it closes unless a holder has joined.
* `holdRouteWait()`: adds a holder to the open wait (a no-op returning a no-op when none is open).
  Its release removes the holder; when the last holder of that wait leaves, the wait closes one
  animation frame later unless a holder joins within that frame. A release for a wait that has since
  been replaced does nothing.
* `routeStartedAt(page)`: the open wait's start when it is for `page`, else undefined.
* `routePage()`: the page of the last wait opened; it stays after the wait closes. Only App and the
  regions of that page open waits (section 6.5), so it is the page on screen.
* No timer runs while a wait is open. A wait stays open exactly as long as something is still
  waiting for it; a wait that lasts more than about 10 s is L11's business, not the clock's.

`routeLoadingLabel(page)`: `const l = navCurrentLabel(page) ?? navLabel(page)`; return `l` when any
word after the first starts with a capital letter, otherwise `l` with its first character
lower-cased. Examples: `cases` "cases", `overview` "Cyber Defence Center", `chat` "chat", `inbox`
"inbox", `case_manager` "Case Manager", `docs` "Help Center", `whats_new` "what's new", `batchjobs`
"jobs", `memory` "operator memory". No current navigation label starts with an acronym; F4 pins every
page id, so one added later is caught.

`PageSkeleton` renders exactly:

```html
<div data-testid="route-loading-fallback" data-route-fallback="{page}" aria-busy="true" class="route-frame">
  <span class="route-frame__title" aria-hidden="true"></span>
  <span class="route-frame__strip surface-panel" aria-hidden="true"></span>
  <span class="route-frame__rail" aria-hidden="true"></span>
  <LoadingState layout="page" label={label} startedAt={routeStartedAt(page)}
                className="route-frame__main surface-panel" />
</div>
```

where `label` is a variable, `` `Loading ${noun ?? routeLoadingLabel(page)}` `` (no literal "Loading"
after a `>`, so the guard's rule (a) has nothing to count), and no description is passed. The frame
parts and the panel draw at once; the ring and the words hold until 200 ms after the wait started.
`PageSkeleton` holds the wait while mounted (`useLayoutEffect(() => holdRouteWait(), [])`), so the
hand-over from the fallback to the page's first ring, which happens in one commit, keeps the wait
open.

`App.tsx`: `Boot` calls `markRouteStart(page, opts)` on the render that returns the shell, after the
boot, sign-in, setup and wizard branches have returned, so the first page after sign-in or a slow
boot opens its own wait at that moment. The call is idempotent per navigation key (the page id and
the `opts` object of the route), so re-renders, a preference change and a discarded concurrent render
do no harm; a new navigation inside a page (another dashboard board) is a new key and a new wait. The
Suspense fallback becomes `<PageSkeleton page={page} />`. The `navLabel` import leaves `App.tsx` if
nothing else there uses it.

### 6.5 `webui/src/soc/components/RegionLoadingState.tsx` (new, lazy callers only)

The turns of one page's wait (UIL-D6, UIL-D7, UIL-D24).

```ts
export interface LoadingTurn {
  /** 'ring' for the region that holds the ring, else 'frame'. */
  presence: LoadingPresence;
  /** Start of the wait this region shares (epoch ms), for LoadingState `startedAt`. */
  startedAt: number | undefined;
  /** True when the region joined a wait it did not open (it continues an earlier loader). */
  continued: boolean;
  /** Attach to the region's loader root: its place in reading order. */
  ref: React.RefCallback<HTMLElement>;
}
/** A region of `page` waiting for its first load while `waiting` is true. */
export function useLoadingTurn(page: PageId, waiting: boolean, options?: { primary?: boolean }): LoadingTurn;

export interface RegionLoadingStateProps extends Omit<LoadingStateProps, 'presence' | 'startedAt'> {
  page: PageId;
  /** The page's primary region (its main table, the conversation, the Logs results). */
  primary?: boolean;
}
/** A LoadingState that joins its page's wait while mounted. */
export const RegionLoadingState: React.ForwardRefExoticComponent<RegionLoadingStateProps>;
```

Behaviour (normative):

1. When a region starts waiting (it mounts with `waiting` true, or `waiting` turns true), it reads
   `routeStartedAt(page)`. When a wait is open for `page` it joins that wait (`continued` true).
   Otherwise, when `page` is `routePage()` (the page on screen), it opens a new wait with
   `markRouteStart(page, <a fresh key>)` and joins it (`continued` false). A region whose `page` is
   not the page on screen (a component shown inside another page) never opens or replaces a wait: it
   waits on its own, with `presence: 'ring'` and its own clock. It captures the wait's start once, at
   that moment.
2. While waiting, the region holds the wait (`holdRouteWait`, taken in a layout effect and released in
   its cleanup or when `waiting` turns false). The wait therefore closes one frame after its last
   waiting region lands.
3. Among the regions of the wait still waiting, the first `primary` region in reading order, else the
   first region in reading order (`compareDocumentPosition` of each `ref` element), has `presence`
   `'ring'`; the others `'frame'`. When the ring's region stops waiting, the next region in that
   order takes the ring with the same `startedAt`; its status element mounts then and, the elapsed
   time being usually past 200 ms, draws at once, in phase.
4. A region's first painted frame already has its final presence and start: the join happens during
   render, and the order is corrected in a layout effect (never a passive effect), so no frame is
   painted with the wrong presence. The membership list lives in this module and is published through
   `useSyncExternalStore`.
5. A region that is not waiting returns `presence: 'ring'`, `startedAt: undefined`, `continued:
   false` (unused by its caller).

`RegionLoadingState` is `useLoadingTurn(page, true, { primary })` feeding a `LoadingState`
(`presence`, `startedAt` and the merged `ref`). Callers render it only while the region waits, so its
mount and unmount are the region's start and landing.

### 6.6 `webui/src/soc/components/PageBodyFrame.tsx` (new, lazy callers only)

```ts
export type PageBodyPanel = 'rows' | 'chart' | 'list';
export interface PageBodyFrameProps {
  /** The page whose wait the body joins (section 6.5). */
  page: PageId;
  /** The ring's words, "Loading {noun}" (L5). */
  label: string;
  /** The KPI strip's tile labels: the page's exported constant, the same the loaded strip draws;
   *  absent: no strip. */
  tiles?: readonly string[];
  /** The strip's accessible name, as the loaded page names it. Default "Figures". */
  stripLabel?: string;
  /** Panel frames in reading order; the first carries the ring when the body holds the turn.
   *  Default ['rows']. */
  panels?: readonly PageBodyPanel[];
  /** Two panels a row from 1280 px. Default 1. */
  columns?: 1 | 2;
  /** Rows in a 'rows' or 'list' frame (default 6, clamped 1 to 20). */
  rows?: number;
  'data-testid'?: string;
}
```

It renders `<div class="flex min-w-0 flex-col {PANEL_GAP}" aria-busy="true" data-page-body-frame>`
holding, when `tiles` is given, `<KpiStrip label={stripLabel} loading>` with one
`<KpiTile label={l} loading />` per label, then a grid (`xl:grid-cols-2` when `columns` is 2) of
`<Panel padding="none">`, each holding a `LoadingState`. The body is one region: it calls
`useLoadingTurn(page, true, { primary: true })` once; its first panel's `LoadingState` takes the
turn's `presence` and `startedAt` (and the `ref`), the others are `presence="frame"`. `rows` and
`list` use `layout="table" shape="rows" shapeRows={rows}`, `chart` uses `layout="panel"
shape="panel"`. Frame heights: `rows` 2.25rem plus 2.5rem a row, `list` 3.25rem a row, `chart` 18rem;
tuned per page by the builder against the after run.

Tile labels: each page that uses `PageBodyFrame` with `tiles` exports a module-level constant of its
strip's labels (as `Metrics.tsx` already keeps `OPERATIONAL_TILES`), used by both the loaded strip and
the frame; a tile that the loaded strip draws only with certain data is left out of the constant and
drawn by the page after it. F11 asserts the frame's labels equal the constant and the loaded strip
draws them in that order.

### 6.7 KPI tiles: `KpiTile.tsx`, `KpiStrip.tsx`, `LoadingNumeral.tsx`

* `KpiTile` gains `loading?: boolean`. When true: the numeral is `<LoadingNumeral />`; no caption is
  drawn; the line under the numeral keeps its slot (an empty `aria-hidden` span, one line tall at the
  caption's text size, two for a hero tile as today); `value`, `countTo`, `sub`, `context`, `bound`,
  `delta` and the spark are not rendered; the root carries `data-kpi-loading=""`. The numeral bar
  draws at once (a frame, L2). On the render where `loading` turns false, the numeral carries
  `loading-land` (once per tile mount).
* `KpiStrip` gains `loading?: boolean`. When true the panel group carries `aria-busy="true"` and the
  strip renders one `<span class="sr-only loading-reveal" role="status" data-loading-status="">Loading
  figures</span>`: silent for its first 200 ms like the ring, so a fast load says nothing. Its clock
  starts at its own mount.
* `LoadingNumeral` loses `animate-pulse` and `motion-reduce:animate-none`; it stays
  `data-loading-numeral`, `aria-hidden`, `inline-block h-[0.9em] w-12 rounded bg-muted align-middle`.
* Callers move to `loading` (section 7.2) and never pass `sub="Loading"` again.

### 6.8 `webui/src/soc/components/DataTable.tsx`

* New props `loadingPage?: PageId` and `loadingPrimary?: boolean`. With `loadingPage` the first-load
  ring is a `RegionLoadingState` of that page (`primary` from `loadingPrimary`); without it, a plain
  `LoadingState` with a wait of its own.
* `loadingRows` defaults to 6 (was 8; today it only hinted the shape, clamped to 6 rows inside the
  208 px box). The 7 call sites that pass it keep their value, except the Runbooks library and the
  Trials panel (section 7.3).
* When `loading && rows.length === 0` the body renders `min(max(loadingRows, 1), 20)` rows, each
  `<TableRow data-loading-row="" aria-hidden="true" class="hover:bg-transparent">` with: the
  selection cell (when `selectable`) holding a static 16 px square; one `TableCell` per displayed
  column, with the same `density`, padding, edge inset and alignment as a data cell, holding
  `<span class="block h-3.5 rounded-sm bg-muted/75">` whose width is
  `['72%', '56%', '88%', '64%'][(row + column) % 4]` (right-aligned for a right-aligned column); the
  row action cell when present, empty. The rows draw at once. The old single `colSpan` row with
  `LoadingShape kind="rows"` is removed.
* Over the rows, the ring with `data-testid="data-table-initial-loading"`, `label={loadingLabel}`,
  `layout="table"`, no description, positioned `absolute inset-0 min-h-0` inside the table container
  (pointer events off). The container keeps `aria-busy`.
* The first render with rows after an initial load gives the `<tbody>` the class `loading-land`.
* Refresh with rows mounted is unchanged (`LoadingBar`).

### 6.9 `webui/src/soc/components/RefreshButton.tsx`

* A press (`onClick` while not `refreshing`) arms the glyph for the next busy period that starts
  within 1 s; the glyph turns while `refreshing` is true and armed; the arm clears when `refreshing`
  returns to false or after 1 s without a busy period. A busy period that starts without a press
  never turns the glyph.
* The glyph's class is `console-spin` (never `animate-spin`); the button carries
  `data-refresh-spinning=""` while it turns.
* `aria-busy`, `disabled`, `holdFocus`, the label and the tooltip are unchanged.

### 6.10 Other primitives

* `DelayedLoadingState` stays exported with the same props minus `delayMs`; it is
  `<LoadingState {...props} />` (the CSS reveal is the delay). `data-loading-delayed` is retired.
* `webui/src/soc/hooks/useDelayedFlag.ts` and its test are deleted (no other caller);
  `soc/__tests__/uix-files.ts` drops the entry.
* `SkeletonCard` and its test case are deleted from `webui/src/ui/skeleton.tsx` and
  `webui/src/ui/__tests__/skeleton.test.tsx` (no caller).
* `webui/src/soc/components/Stagger.tsx` is deleted (UIL-D16).
* `HealthDiagnostics` and `soc/pages/effectiveness/AutoCloseReviewModule.tsx` gain `loadingPage?:
  PageId`; with it, their first-load loader is a `RegionLoadingState` of that page.
* `DESIGN_SYSTEM_CATALOG` (`webui/src/design-system/catalog.ts`): `feedback.loading-state` variants
  add `presence ring`, `presence frame`, `reveal`, `startedAt`; its purpose reads "One blocking load
  for a region: a frame that draws at once, and one ring with its label that waits 200 ms"; its
  accessibility reads "the status element is role=status with one label; the box and frames are
  static; reduced-motion safe"; `feedback.loading-glyph` variants add `xs`;
  `feedback.delayed-loading-state` purpose becomes "The shared LoadingState (the delay is the CSS
  reveal every LoadingState has since Round 21); kept for its callers"; `feedback.loading-numeral`
  purpose becomes "A KPI tile's numeral on a first load: a static bar the size of a numeral, drawn by
  KpiTile loading (Round 21)"; new entries `feedback.route-fallback` (module
  `@/soc/components/PageSkeleton`, export `PageSkeleton`, purpose "The route fallback: today's page
  outline chosen by page id in CSS, one ring in the main region", accessibility "one status, frame
  parts aria-hidden, reduced-motion safe") and `feedback.region-loading-state` (module
  `@/soc/components/RegionLoadingState`, exports `RegionLoadingState` and `useLoadingTurn`, purpose
  "A region of a page waiting for its first load: it shares the page's wait and takes the ring in
  turn", accessibility "one status a view; the other regions are aria-hidden frames").

### 6.11 The grammar guard: `webui/src/soc/__tests__/console-grammar.guard.test.ts`

Four rules join `GUARD_RULES`. Each counts violations per file. "Code" is the lexer's `code` (comments
blanked, every string kept in place, including strings nested inside `${...}`, which the lexer's
`strings` list leaves out); the rules below match on it.

| Rule | Files | Counts |
|---|---|---|
| `inline-spinner` | `PRODUCT_FILES` | (1) each import specifier from `'lucide-react'` whose imported name matches `/^(Lucide)?Loader(2\|Circle\|Pinwheel)?(Icon)?$/` (with or without `as`); (2) each class token matching `(?<![\w-])(?:[\w-]+:)*animate-spin(?![\w-])` in code (so `motion-safe:animate-spin` counts once); (3) in every file but `soc/components/RefreshButton.tsx`, each token matching `(?<![\w-])(?:[\w-]+:)*console-spin(?![\w-])` in code |
| `page-local-pulse` | `PRODUCT_FILES` | each class token matching `(?<![\w-])(?:[\w-]+:)*animate-pulse(?![\w-])` in code |
| `text-only-loading` | `PRODUCT_FILES` under `soc/` | (a) each match of `(?<!=)>\s*Loading\b` in code (newlines included in `\s`), unless the opening tag that `>` ends has `sr-only` in its attributes, or the `>` ends a self-closing `<LoadingGlyph .../>` (a glyph followed by words is sanctioned); (b) each string or template literal starting with `Loading\b` that follows `?`, `:`, `??`, `\|\|`, `&&`, `{`, `(` or `return` (white space allowed), unless the text from the start of its line to the literal contains `label=`, `label:`, `aria-label=`, `ariaLabel=`, `ariaLabel:`, `title=`, `title:`, `alt=`, or an identifier ending in `Label` or `label` followed by `=`; (c) each `sub="Loading` or `sub='Loading` |
| `page-layout-in-page` | `PRODUCT_FILES` except `soc/components/PageSkeleton.tsx` and `soc/App.tsx` | each match of `(?<![\w-])layout=(?:"page"\|'page'\|\{'page'\})` in code (so `data-loading-layout="page"` never counts) |

There is no exemption for `placeholder=` (UIL-D17). `spinning-refresh` is unchanged; a turning
`RefreshCw` outside `RefreshButton.tsx` with `console-spin` is caught by `inline-spinner` (3).

`KNOWN_PACKAGES` gains `'UIL'` (and `'RBS'` or `'RBT'` only as UIL-D17 says). New allow file
`guard-allow/UIL.json`; at the end of part B it holds exactly these permanent floors, and its note
says why each stays:

| Rule | File | Max | Why it stays |
|---|---|---|---|
| `text-only-loading` | `soc/pages/Cases.tsx` | 1 | header count "Loading cases" (L5) |
| `text-only-loading` | `soc/pages/Sources.tsx` | 1 | header count "Loading sources" (L5) |
| `text-only-loading` | `soc/pages/Campaigns.tsx` | 1 | header count "Loading campaigns" (L5) |
| `text-only-loading` | `soc/pages/CaseDetail.tsx` | 1 | the case title's visually hidden "Loading case", kept so focus lands on the heading (CM-9) |
| `text-only-loading` | `soc/pages/Overview.tsx` | 2 | the pending window caption "Loading {window}" and the drill-down switcher value on a window change (FXD1) |
| `text-only-loading` | `soc/components/HumanVsAiCard.tsx` | 1 | the pending window caption on a window change (FXD1) |
| `page-local-pulse` | `soc/components/TimeRangePicker.tsx` | 2 | the Live dot, a sanctioned live marker |
| `page-local-pulse` | `soc/pages/casedetail/StageTimeline.tsx` | 1 | the newest terminal timeline marker, sanctioned |

The `W3.json` entry (`spinning-refresh`, `soc/AppShell.tsx`, 1) is deleted (section 7.5). `RBT.json`
is created only if RBT's merged `StartRunbookDialog.tsx` or `RuleEditor.tsx` still break a rule;
RBT's revised specification says they will not (RBT-D13 and its 5.12: the dialog's `DelayedLoadingState`
and the select's glyph followed by words). If they do, UIL records the exact count, notes it as RBT's,
and tells the orchestrator.

### 6.12 Data attributes (the test and measurement contract)

`data-loading-layout` (kept), `data-loading-presence` (`ring` or `frame`, new, on the root),
`data-loading-status` (new, the status element), `data-loading-continued` (new, on a status that
continues a wait), `data-route-fallback` (new, the page id), `data-page-body-frame` (new),
`data-kpi-loading` (new), `data-loading-row` (new), `data-refresh-spinning` (new),
`data-live-marker` (new: the time range picker's Live dots at `TimeRangePicker.tsx` 868 and 883, the
terminal timeline marker at `StageTimeline.tsx` 250, and every running job glyph of section 7.5),
`data-loading-numeral` (kept), `data-testid="console-loading-glyph"`, `"route-loading-fallback"` and
`"data-table-initial-loading"` (kept). `data-loading-shape="page"` and `data-loading-delayed` are
retired. The chat activity glyph keeps its `chat-activity` class, which the measurement and F11 treat
as a live marker.

---

## 7. Changes site by site

### 7.1 The 12 inner page loaders (L4)

| Site | Today | After |
|---|---|---|
| `pages/Models.tsx` 240 | header, page ring "Loading model catalog" with a description | header and the tab list as loaded (tabs that need data are disabled while loading), then `PageBodyFrame page="models" label="Loading the model catalogue" tiles={MODELS_TILES} panels={['rows']} rows={10}` |
| `pages/CaseDetail.tsx` 2835 | page ring "Loading case" inside the detail pane | `RegionLoadingState page="case_manager" primary layout="panel" shape="panel" label="Loading case"`, no description; the hidden title's cell keeps the loaded title row's height (`min-h-8`, `@[40rem]/case:min-h-8`) so the header does not grow when the title lands |
| `pages/Dashboards.tsx` 346 `BoardLoading` | page ring "Loading dashboard" | the library and auth waits render `<PageSkeleton page="dashboards" />`; the board chunk and board resolution render `<PageSkeleton page="dashboards" noun="the dashboard" />` (same outline, same wait: a board change is a new navigation key, so a new wait) |
| `pages/Cost.tsx` 1067 | header, page ring "Loading cost data" | header, `PageBodyFrame page="cost" label="Loading cost" tiles={COST_TILES} panels={['chart','rows','rows']}` |
| `pages/Campaigns.tsx` 314 | page ring "Loading campaigns" | the review workspace's Panel with its `DataTable` (`loading`, `loadingPage="campaigns"`, `loadingPrimary`, `loadingRows={6}`, its real columns) |
| `pages/Settings.tsx` 640 | header, page ring "Loading settings" | header, then the page's own grid (`border-t`, `lg:grid-cols-[248px_minmax(0,1fr)]`) with a static rail frame (the same bars as the route outline) and a content column holding `RegionLoadingState page="settings" layout="panel" shape="panel" label="Loading settings"` |
| `pages/Tuning.tsx` 948 | page ring "Loading auto-tuning" | `PageBodyFrame page="tuning" label="Loading auto-tuning" tiles={TUNING_TILES} panels={['rows']} rows={10}` |
| `pages/Standup.tsx` 502 | page ring "Loading shift handoff" | `PageBodyFrame page="standup" label="Loading the shift handoff" tiles={STANDUP_TILES} panels={['rows','list','list']} columns={2}` (the attention queue full width, then the two half panels; the builder places the first panel full width with `xl:col-span-2`) |
| `pages/Workspace.tsx` 48 | page ring "Loading chat" | `<PageSkeleton page="chat" />` |
| `pages/Inbox.tsx` 732 | page ring "Loading inbox" | the "Notifications" Panel with its view controls, holding `RegionLoadingState page="inbox" primary layout="table" shape="rows" shapeRows={6} label="Loading notifications"` |
| `pages/Reports.tsx` 62 | header, page ring "Loading reports" | `<PageSkeleton page="reports" />` (the chunk wait continues the route wait) |
| `chat/report/ReportsLibrary.tsx` 355 | header, page ring "Loading report" | header (as today), `PageBodyFrame page="reports" label="Loading the report" panels={['list']} rows={10}` |

`MODELS_TILES`, `COST_TILES`, `TUNING_TILES` and `STANDUP_TILES` are the exported constants of
section 6.6, each used by its page's loaded strip too.

### 7.2 Every first-load region joins its page's wait; one ring a view (L1, L3, L5)

Every page of section 3 gives its first-load loaders its page id, so the route fallback, the page's
first ring and any hand-over read as one wait. "Region" below is a `RegionLoadingState`, a
`DataTable` with `loadingPage`, or a `PageBodyFrame`; `primary` marks the page's primary region. Pages
not named keep the route fallback only (Dashboards, What's new) or are covered by section 7.1.

| Page (id) | After |
|---|---|
| Overview (`overview`) | The strip's tiles use `KpiTile loading` (no "Loading" caption). Overview draws its own strip rather than `KpiStrip`, so it adds the same status by hand: while `firstLoading` the strip container carries `aria-busy` and one sr-only "Loading figures" with `role="status"`, `data-loading-status` and `.loading-reveal`. The strip stops using `Stagger` (UIL-D16): a plain `<div>` keeps its `id`, `data-testid` and `className`, and each tile keeps a wrapper `<div>` with the same `itemClassName` classes and no `animate-rise-in` or delay, so the strip's divider rules see the same tree. The four first-load frames (4734 to 4750) are regions of `overview` in reading order, so the ring is on "Loading the alert flow"; they land together (one flag). |
| Metrics (`metrics`) | `KpiStrip loading` with `KpiTile loading` from `OPERATIONAL_TILES`; the module frames (754 to 768) are regions of `metrics`, so the ring is on the first. The performance (1452) and posture (1930) tab loaders are regions too, so a tab opened later opens its own wait with the full hold. |
| Cases (`cases`) | `KpiStrip loading`, tiles `loading` (1694, 2078, 2093); the table is a region (`loadingPage="cases"`, `loadingPrimary`); the header count stays "Loading cases". |
| Case Manager (`case_manager`) | the queue's first-load "Loading cases" loader is a region (`primary`); the detail pane's "Loading case" (section 7.1) is a region; the case-scoped chat's restoring loader is a region of `case_manager`. |
| Knowledge corpus (`knowledge`), Operator memory (`memory`) | strips use `loading` tiles (Knowledge 1791, 1800, 1814; Memory 812); their panel or table loader ("Loading knowledge corpus", "Loading memory") is a region (`primary`). |
| Runbooks (`runbooks`) | strip tiles `loading` (866, 1069, 1100); the library table is a region (`loadingPrimary`), so it holds the ring while it waits; the Trials panel's table (`runbooks/library/TrialsPanel.tsx`) is a region of `runbooks` and takes the ring if the library lands first; its phone list draws static rows (226). Layout: section 7.3. |
| Agent effectiveness (`effectiveness`) | `HealthDiagnostics loadingPage="effectiveness"` (535), the auto-close review's Suspense fallback (537, a small component rendering `RegionLoadingState page="effectiveness"` with the module's `min-h-96`) and the module's own loader (`soc/pages/effectiveness/AutoCloseReviewModule.tsx` 247, `loadingPage`), and "Loading agent effectiveness evidence" (`AgentEffectiveness.tsx` 578) are regions in reading order: the ring starts on Agent health and moves down as each region lands (UIL-D7). |
| Chat (`chat`) | The history rail's first load (`chat/workspace/HistoryRail.tsx` 685) is a region: six static row frames, with the ring "Loading conversations" while it holds the turn. The start screen's starter frames (`chat/workspace/StartLayout.tsx` 205) are static (no pulse) and, while the starters are read, a region with an absolute ring "Loading suggestions" over them; the reserved, unseen grid of D8 (c) is unchanged. The conversation being restored (`RestoringLoader`, `chat/message/Transcript.tsx` 389, without its description; `page` from its caller: `chat`, or `case_manager` in a case's chat) is the `primary` region. So a fresh chat shows one ring, in the rail (or on the starters when the rail is closed or has landed), and a restored one shows it on the conversation. |
| Hunts (`hunts`) | `HuntsPage`'s "Loading the daily event review" (236) is a region drawn from the page's first render, under the header and tabs. The `ReportView` it opens (`hunts/ReportView.tsx` 153) is a region too: when it joins the wait the page loader opened (`continued` true) its label is "Loading the daily event review", so the hand-over changes nothing on screen; a report opened later opens its own wait and reads "Loading the report". Both use the report region's box (`min-h-[32rem]`). |
| Settings (`settings`), Health | the content column's "Loading settings" (section 7.1) and the Health section's "Checking health" (`pages/settings/health.tsx` 36, `health/HealthSection.tsx` 103) are regions of `settings`, so the section's ring continues the page's wait. |
| Logs (`logs`) | the eight pulsing rows (`components/logs/explorer/LogsExplorer.tsx` 1034 to 1040) become eight static rows at the table's row height (2.375rem) inside the results region, with `RegionLoadingState page="logs" primary layout="table" label="Loading events"` over them; the `aria-label` on the plain `div` goes; `data-testid="logs-rows-skeleton"` stays. The field sidebar's first load (`FieldSidebar.tsx` 321) is a region (`RegionLoadingState page="logs" layout="inline" label="Loading the fields"`), a static bar one line tall while it is a frame. |
| Standup, Cost, Models, Auto-tuning (`standup`, `cost`, `models`, `tuning`) | `PageBodyFrame` (section 7.1). |
| Reports (`reports`) | the library table (`ReportsLibrary.tsx` 757) is a region (`loadingPage="reports"`, `loadingPrimary`). |
| Campaigns, Sources, Jobs, Team activity (`campaigns`, `sources`, `batchjobs`, `team`) | their first-load `DataTable`s pass `loadingPage` and `loadingPrimary`; Team activity's "Loading team activity" and Jobs' "Loading jobs" loaders are regions. |
| Entity investigation (`investigate`), Approvals (`approvals`), Agent personas (`personas`), Baseline (`baseline`), Audit log (`audit`), Inbox (`inbox`) | the page's first-load loader ("Loading approvals", "Loading agent personas", "Loading anomaly baseline", "Loading the audit log", the investigation panel at `Investigate.tsx` 607, Inbox's of section 7.1) is a region (`primary`). An investigation the person starts later opens its own wait. |

### 7.3 Layout shift (L8)

* **Runbooks.** Measured cause in section 2. After:
  * The Trials panel body holds at least the height of one trial row (the table header and one row),
    whether it lists no trial (the "No runbook is in trial" sentence sits in that box) or one, so the
    common cases, none and one, land at the same height. Its Suspense fallback (`Runbooks.tsx` 1105)
    and its loading table are a Panel titled "Trials" at exactly that height (`loadingRows={1}`).
  * A viewer who cannot publish sees no Trials panel when there is no trial (`TrialsPanel.tsx` 156).
    For that viewer the fallback renders nothing, and the panel is inserted only when the answer
    lists a trial; the shift then happens only where a trial runs.
  * The library table's frame holds the library panel's minimum height: 12 rows, the number of
    read-only built-in runbooks every deployment ships, on desktop, and twelve static list rows on a
    phone (1184); if the library's default view lists fewer on the rebased tree, the builder sizes the
    frame to the panel's minimum height there and records it.
  * Target: throttled CLS at most 0.05 (from 0.103), measured twice: with the shared Demo's one trial,
    and with the trials read answered as an empty list by the browser (request interception, nothing
    written).
* **Case Manager** (0.041) and **What's new** (0.042) are under budget; the builder re-measures and
  fixes either if the after run reads over 0.05.
* **Untuned tables.** `DataTable`'s default of 6 frame rows keeps today's first-load height (UIL-D13).
  CLS is checked on every page of section 3 that has a `DataTable`.
* Every page in section 3 must read at most 0.05, throttled and cold (section 13.4).

### 7.4 Text-only "Loading" (L5, L7)

| Site | Today | After |
|---|---|---|
| `sources/page/tabs.tsx` 77 | `<p>Loading feeds</p>` | `LoadingState layout="inline" label="Loading feeds"` |
| `sources/page/tabs.tsx` 437 | `<p>Loading</p>` in a history panel | `LoadingState layout="inline" label="Loading the history" className="px-4 py-3"` |
| `sources/add/AddSourceSteps.tsx` 269 | `<p>Loading the connector catalogue</p>` | `LoadingState layout="panel" shape="rows" shapeRows={6} label="Loading the connector catalogue"` |
| `sources/test/CheckRow.tsx` 160 | Suspense fallback `<p>Loading samples</p>` | `LoadingState layout="inline" label="Loading samples"` |
| `sources/add/WizardSourceFlow.tsx` 91 | Suspense fallback `<p>Loading the source steps</p>` | `LoadingState layout="panel" label="Loading the Add a source step" startedAt={startedAt}`, where `startedAt` is a new optional prop the wizard passes (the time it opened the flow), so the wizard's own fallback (`Wizard.tsx` 1340, same label, same `startedAt`) and this one read as one wait |
| `sources/page/OverviewTab.tsx` 454 | Panel "Insights" with `<p>Loading insights</p>` and an `h-96 xl:h-72` spacer | the Panel holds `LoadingState layout="panel" label="Loading insights" className="h-96 xl:h-72"` (one element, the same reserved height) |
| `components/logs/explorer/FieldSidebar.tsx` 321 | `<p>Loading the fields</p>` | a region of `logs` (section 7.2) |
| `pages/Inbox.tsx` 773 | turning `LoaderCircle` and "Loading more…" | `LoadingState layout="inline" label="Loading more notifications"` |
| `components/HumanVsAiCard.tsx` 388 | the pending caption "Loading this window", then a dash, then "the previous window's counts are withheld." | "Loading this window. The previous window's counts are withheld." (a pending-window caption, kept as a floor; the dash goes) |
| `sources/SourcePage.tsx` 92 | `{loading ? 'Loading source' : …}` in a `<p>` | while loading, `LoadingState layout="panel" label="Loading the source"`; the not-found sentence unchanged |
| `hunts/ScheduleTab.tsx` 650 | `<p>Loading the sources</p>` | `LoadingState layout="inline" label="Loading the sources"` |
| `hunts/ScheduleTab.tsx` 1083 | `<p>Loading the library</p>` | `LoadingState layout="inline" label="Loading the library"` |
| `hunts/LeadsTab.tsx` 499 | `{loadingMore ? "Loading" : "Load more"}` | label stays "Load more"; `LoadingGlyph size="xs"` before it while loading; `aria-busy`, disabled |
| `hunts/LeadsTab.tsx` 1071 | `<p>Loading</p>` (suppressions) | `LoadingState layout="inline" label="Loading the suppressions" className="px-4 pb-4"` |
| `pages/casedetail/records/CaseUsageButton.tsx` 186 | `<p>Loading the AI calls.</p>` | `LoadingState layout="inline" label="Loading the AI calls"` |
| `pages/casedetail/records/CaseEvents.tsx` 333 | `{loading ? 'Loading' : 'Load more events'}` | label stays "Load more events" with the glyph while loading |
| `pages/casedetail/InvestigationPanel.tsx` 325 | trace count slot "Loading…" | nothing while loading (the trace body below holds the ring: `TraceTimeline`'s loading branch, `components/TraceTimeline.tsx` 745, becomes `LoadingState layout="panel" shape="panel" label="Loading the trace"`) |
| `pages/Audit.tsx` 879 | `{loadingMore ? 'Loading' : 'Load more'}` | "Load more" with the glyph |
| `pages/team/PersonSheet.tsx` 411 | `{events.loading ? 'Loading' : 'Load more'}` | "Load more" with the glyph |
| `components/logs/explorer/LogsExplorer.tsx` 1075 | `'Loading 200 more'` | "Load 200 more" with the glyph |
| `chat/composer/ScopeControls.tsx` 184 | `<p>Loading sources…</p>` | `LoadingState layout="inline" label="Loading sources"` |
| `chat/composer/PromptLibrary.tsx` 444 | `<p>Loading your prompts…</p>` | `LoadingState layout="inline" label="Loading your prompts"` |
| `chat/composer/PromptLibrary.tsx` 560 | `'Loading starter prompts…'` | `LoadingState layout="inline" label="Loading starter prompts"` in place of the paragraph |
| `chat/composer/ComposerOptions.tsx` 266, 276 | disabled menu items "Loading models…", "Loading…" | disabled menu items `<LoadingGlyph size="xs" />Loading models` and `<LoadingGlyph size="xs" />Loading prompts` (a glyph and words, so the menu keeps only menu items) |
| `chat/message/Transcript.tsx` 336 | button text "Loading earlier messages…" | label stays "Show earlier messages"; the glyph replaces the chevron while loading; `aria-busy` |
| `components/metrics-explain/SamplesSheet.tsx` 103 | description "Loading the cases." | while loading the description is visually hidden and reads "The cases behind this figure."; the body shows `LoadingState layout="table" label="Loading the cases"` until the data arrives |
| `components/audit/AuditInspector.tsx` 715 | description "Loading the record." | while loading the description is visually hidden and reads "One audit record and its details."; the body's existing "Loading the record" ring (765) is the one label |
| `dashboard/widgets/kpi.tsx` 213, 241 | definition values "Loading" | `<LoadingNumeral />` and `<span class="sr-only">Loading</span>` |
| `pages/Sources.tsx` 694 | header count "Loading" | "Loading sources" (floor, section 6.11) |
| `pages/Campaigns.tsx` 447 | header count "Loading" | "Loading campaigns" (floor) |
| `pages/Cases.tsx` 1669, `pages/CaseDetail.tsx` 2378, `pages/Overview.tsx` 3368 and 4198 | header count, hidden title, pending caption, switcher value | unchanged (floors) |
| `soc/runbooks/run/StartRunbookDialog.tsx` 287, `soc/rules/RuleEditor.tsx` 575 | | RBT's (RBT-D13: the dialog's `DelayedLoadingState` "Loading runbooks"; the select's glyph followed by "Loading runbooks", which rule (a) sanctions). RBT writes the select's glyph as `size="sm" className="size-3.5"`, because `xs` does not exist before UIL merges; after rebasing on RBT's merged tree UIL changes that one attribute to `size="xs"` (keeping `className="size-3.5"`) and records it in its hand-off. |

### 7.5 Spinners (L7)

Every lucide `Loader2` and `LoaderCircle` in the 35 files of section 2 becomes `LoadingGlyph` with
`size="xs"`, in the place of the icon it replaced, keeping the button's label and its disabled and
`aria-busy` state:

* Inside a `Button`, `<LoadingGlyph size="xs" />` (the Button primitive sizes every icon to 16 px).
* Outside a `Button`, the same box as before: `className="size-3"` (`CaseTasks.tsx` 130,
  `NotificationBell.tsx` 274, `CaseManager.tsx` 610 and 662), `size-3.5` (`CaseManager.tsx` 3277 and
  3563, `Inbox.tsx` 231, `Tuning.tsx` 896 and 1784, `ExportMenu.tsx` 114,
  `CloseScreenshots.tsx` 68), `size-5` through `size="sm"` (`Wizard.tsx` 953).
* **Running background jobs are live markers** (UIL-D23): the glyphs at `NotificationBell.tsx` 274,
  `Inbox.tsx` 231, `CaseManager.tsx` 610 and 662 and `SystemUpdateControl.tsx` 85 (`StageIcon`,
  the running stage) carry `data-live-marker=""`. In `SystemUpdateControl.tsx` the reconnecting
  callout (433) uses the static lucide `CircleDashed` and the rollback note (551) the static lucide
  `RotateCcw`, so the update panel turns at most one glyph, the running stage's, which already shows
  its job progress (L11).
* `pages/casedetail/files/CaseFiles.tsx` 301 (`aria-label="Loading the screenshot"` on an icon):
  `<LoadingGlyph size="sm" />` with `<span class="sr-only">Loading the screenshot</span>`.
* `AppShell.tsx` 443 (static "Checking…" icon): lucide `CircleDashed` (UIL-D21). `AppShell.tsx`
  684 (the update button's turning `RefreshCw` while `activating`): `<LoadingGlyph size="xs" />`
  while activating, the `RefreshCw` otherwise; the `W3.json` entry is deleted.
* `DemoIndicator.tsx` 192 and `DemoModeSection.tsx` 422 (turning `RotateCcw` while resetting) and
  `DemoModeSection.tsx` 415 (pulsing `Siren` while generating): the glyph in the icon's place while
  busy; the labels stay ("Reset", "Reset (re-seed)", "Generating…").
* `RefreshButton.tsx` 91: section 6.9.

### 7.6 Page-local pulses (L2)

| Site | After |
|---|---|
| `pages/Runbooks.tsx` 701 (editor Suspense fallback) | `PageHeader` as today, then a Panel with `LoadingState layout="panel" shape="panel" label="Loading the runbook"` |
| `pages/Runbooks.tsx` 1105, 1184 | section 7.3 |
| `runbooks/editor/RunbookEditor.tsx` 1561, 2279, 2284, 2306 (UIL-D20) | `surface-panel h-64` frames with `LoadingState layout="panel" label="Loading the editor"` at 1561 and `label="Loading the trial"` at 2279, 2284 and 2306 |
| `runbooks/trial/TrialPanel.tsx` 348 | `LoadingState layout="panel" shape="panel" label="Loading the trial"` in an `h-64` panel |
| `runbooks/library/TrialsPanel.tsx` 226 | static rows (section 7.2) |
| `components/logs/explorer/LogsExplorer.tsx` 1037 | section 7.2 |
| `chat/workspace/StartLayout.tsx` 205 | static frames (drop `motion-safe:animate-pulse`), section 7.2 |
| `components/DemoModeSection.tsx` 415 | section 7.5 |
| `components/LoadingNumeral.tsx` 13 | static (section 6.7) |
| `pages/Overview.tsx` 4536 (`Stagger`, `animate-rise-in`) | section 7.2 |

### 7.7 Periods, refresh and reload bars (L6, L7)

`styles/activity.css` 95 and 103 to 1.35 s; `RefreshButton` per 6.9.

Once the refresh glyph turns only after its own press, a reload of mounted content that the person
did not press must still show that work is happening. These eight places show nothing else today,
and each gains a slim `LoadingBar` (`size="sm"`, `label="Loading {noun}"`) at the top edge of the
region it reloads, active while the reload runs with content mounted (the page's existing has-data
condition) and never on a first load:

| Place | Region | Bar label |
|---|---|---|
| `pages/Inbox.tsx` | the Notifications panel (the comment at 725 to 727 is rewritten to name the bar) | "Loading notifications" |
| `pages/Approvals.tsx` | the approvals queue panel | "Loading approvals" |
| `pages/Memory.tsx` | the memory list panel | "Loading memory" |
| `pages/Baseline.tsx` | the baseline panel | "Loading the baseline" |
| `pages/Models.tsx` | the Providers tab's grid (`ProvidersGrid`, 1080); the catalogue tab is a `DataTable` and has its bar | "Loading providers" |
| `pages/settings/storage.tsx` | the storage lifecycle panel | "Loading storage" |
| `components/EnrichmentProvidersEditor.tsx` | the providers grid | "Loading providers" |
| `dashboard/BoardView.tsx` | the board's widget grid | "Loading the dashboard" |

AdminSessions (`SessionsTable` is a `DataTable`), Users, Roles, Jobs, Sources, Knowledge, Campaigns,
Sessions, Cases, Case Manager and Auto-tuning already show a bar on a reload, and Audit dims its rows
(`aria-busy`, 70% opacity); they need no change. Pages that already pass `refreshing={loading &&
data !== null}` (Cost, Standup, Metrics, Team activity, Agent effectiveness) may keep doing so. The
builder confirms the list on the rebased tree and adds a bar to any other place a reload of mounted
content would show nothing; F15 tests each.

### 7.8 The boot and the setup wizard

* `CenterSpinner` (`App.tsx` 50 to 57) passes `reveal={false}`, so its own 300 ms
  `login-delayed-reveal` stays the only delay and nothing changes under reduced motion.
* The Wizard's "Loading setup" (609) and its step fallback (143) keep the default reveal: they are
  region waits inside the setup flow (frame at once, ring after 200 ms). "Loading setup" drops its
  description (section 8.2).
* No other `LoadingState` opts out at merge; a later opt-out is a wait the person just started and
  can see on its control (UIL-D5).

---

## 8. Copy

All new or changed sentences, British spelling, sentence case, no dashes, no retired word.

### 8.1 Loader labels

Route fallbacks: "Loading {routeLoadingLabel(page)}", for example "Loading cases", "Loading Cyber
Defence Center", "Loading chat", "Loading inbox", "Loading Case Manager", "Loading the dashboard".
KPI strips: "Loading figures" (screen readers only). Inner pages and regions: "Loading the model
catalogue", "Loading case", "Loading cost", "Loading campaigns", "Loading settings", "Loading
auto-tuning", "Loading the shift handoff", "Loading notifications", "Loading the report", "Loading
feeds", "Loading the history", "Loading the connector catalogue", "Loading samples", "Loading the
source", "Loading the sources", "Loading the library", "Loading the suppressions", "Loading the AI
calls", "Loading the trace", "Loading insights", "Loading more notifications", "Loading sources",
"Loading your prompts", "Loading starter prompts", "Loading models", "Loading prompts", "Loading the
screenshot", "Loading the cases", "Loading events", "Loading the fields", "Loading the runbook",
"Loading the editor", "Loading the trial", "Loading the daily event review", "Loading suggestions",
"Loading the Add a source step". Reload bars (screen readers only): "Loading notifications", "Loading
approvals", "Loading memory", "Loading the baseline", "Loading providers", "Loading storage",
"Loading the dashboard". Header counts: "Loading sources", "Loading campaigns".

### 8.2 Other sentences

* SamplesSheet description while loading (screen readers only): "The cases behind this figure."
* Audit inspector description while loading (screen readers only): "One audit record and its details."
* Removed descriptions: "Preparing the workspace.", "Preparing the latest records.", "Preparing model
  routing, pricing, and provider status.", "Retrieving the case record and its evidence.",
  "Preparing spend, token usage, and model efficiency.", "Preparing related-case groups and shared
  threat context.", "Retrieving your preferences and access controls.", "Reading rule feedback,
  bounded recommendations, and policy state.", "Preparing the attention queue, SLA pressure, and
  action items.", "Preparing notifications, assignments, and approvals.", "Loading the saved answers
  and their evidence.", "Preparing workspace choices and deployment readiness." (Wizard's "Loading
  setup"). Dialog descriptions that explain a wait in progress stay, and so does the boot spinner's
  "Preparing your secure workspace." (out of scope).
* Help Center (UIL-D25):
  * `docs/USAGE.md` 128 to 130: "only a first load, with nothing yet to show, says `Loading …` on the
    tiles" becomes "only a first load, with nothing yet to show, draws a quiet bar where each figure
    will be".
  * `docs/analyst/overview.md` 141 to 142: "A **first** load, with nothing yet to show, says so on the
    tiles." becomes "A **first** load, with nothing yet to show, draws a quiet bar where each figure
    will be, and a screen reader hears "Loading figures" once." The sentence about the refresh button
    turning while a reload you pressed is in flight stays (it is still true).

### 8.3 EXT A6: the setup wizard (`pages/Wizard.tsx`)

| Line | Today | After |
|---|---|---|
| 87 | "The source editor could not load. Reload the page to try again." | "The Add a source step could not load. Reload the page to try again." |
| 735 | "The source editor has unsaved work. Leaving this step will discard the draft." | "This source has not been saved. Leaving this step discards it." |
| 1331 | `aria-label="Source editor"` | `aria-label={editing ? 'Edit source' : 'Add a source'}` |
| 1340 | `label="Loading the source editor"` | `label="Loading the Add a source step"` |

The comments at 70 and 104 that say "source editor" read "Add a source flow". The identifiers
`SourceEditor`, `SourceEditorUnavailable` become `SourceFlow`, `SourceFlowUnavailable`
(`SourceEditorProps` in `sources/add/WizardSourceFlow.tsx` keeps its name and gains only the optional
`startedAt` of section 7.4, which the wizard sets to the time it opened the flow).

---

## 9. The twelve non-negotiables

| # | How UIL holds it | Test |
|---|---|---|
| 1 Read-only scoped log key | no backend or connector change | backend suite unchanged; `git diff --stat backend` empty in both parts |
| 2 Audit append-only | no new action, no new write | same |
| 3 `decide()` deterministic | not touched | `verdict-stability` lane green; `git diff` shows no file under `backend/app/engine` |
| 4 Durable cursor, idempotent cases | not touched | same |
| 5 One chat engine | the chat page changes only its loading frames | chat Vitest suites green |
| 6 One gateway and ledger | no model call | no backend change |
| 7 Aggregate then summarise | not touched | as 1 |
| 8 Enrichment cached | not touched | as 1 |
| 9 Untrusted values fenced | no log value reaches a new place; frames carry no data; loader labels are fixed strings | the guard and the copy table; no label is built from data except the existing DataTable `ariaLabel` |
| 10 Sane defaults | no setting added | `check:types` without drift |
| 11 Spine first and tested | the shared primitives change first (part A) with their tests | part A gates before part B |
| 12 Read-only consumer, cold-deployable | Console only, no dependency | `package.json` and the lockfile unchanged |

---

## 10. Demo behaviour at $0

No backend and no model call: the seeded Demo shows the new loading states as soon as the Console is
rebuilt. What the user sees in the seeded Demo on a slow load: a page outline drawn at once in the
page's place (title bar, strip frame where the page has one, a panel); a fifth of a second later one
ring in the panel with "Loading {page}"; then the page's own header and frames, with the same ring,
in phase, in the region being read, moving to the next region as each lands; then the figures
appearing in place without a jump. On a fast load the outline is replaced before any ring shows.
Refresh buttons stay still until pressed; a reload you did not press shows a slim bar on the region.
In Case Manager and Chat the outline has no title. The Demo's reset and incident buttons show the
ring in place of their turning or pulsing icons. Nothing writes to the Demo's state; nothing costs
anything.

---

## 11. Accessibility

* **Screen readers.** While a wait is open a view has one ring status, the ring's status element
  with its label, plus the KPI strip's "Loading figures" on a page with a strip. Frames are `aria-hidden` inside an `aria-busy` region. The status element and the
  KPI strip's "Loading figures" are `visibility: hidden` for the first 200 ms of the wait, so they are
  out of the accessibility tree and a fast load says nothing. A hand-over mounts the next region's
  status, which names that region's wait once. The sr-only descriptions of the two sheets name the
  sheet while it loads. A reload bar is a `progressbar` named "Loading {noun}".
* **Keyboard and focus.** Frames hold no focusable element. A waiting button keeps focus where
  `RefreshButton holdFocus` already does; other waiting buttons are disabled as today. The case title
  heading still takes focus on open (CaseDetail 2378 is kept).
* **Reduced motion.** The ring is the static partial arc; `.console-spin` and the activity glyphs do
  not turn; the hold stays and every fade is instant; no transform animates (the measure-smoothness
  `--reduced-motion` check passes on every touched page).
* **Forced colours.** Panels draw their forced-colours border (existing `.surface-panel` rule); the
  title bar draws `GrayText`; frame bars on `bg-muted` disappear, which is acceptable because the ring
  (Highlight and GrayText) and its label remain.
* **Zoom and phone.** Frames are in rem and full width; at 390 px the outlines are one column, the
  strip frame is 13.25rem, Settings has no rail and Case Manager and Chat draw one region. No
  horizontal scroll at 390 px or at 400% zoom of 1280 px.

---

## 12. Performance

* **Entry chunk.** Allowance at most 300 B over the base UIL rebases on (plan 5.5), measured stamped
  as CI builds it and recorded in the as-built note with the unstamped figure. What enters the entry:
  the wait clock (`markRouteStart`, `routeStartedAt`, `routePage`, `holdRouteWait`, about 200 B),
  `PageSkeleton`'s new markup and its hold, `routeLoadingLabel` (a one-line wrapper over the existing
  `navCurrentLabel`), the `LoadingState` status element with its clock and the `presence` and
  `reveal` props, the `CircleDashed` import in `AppShell.tsx` (the icon itself lands in the separate
  `icons` chunk), the Wizard's `startedAt` state for the source flow, and `reveal={false}` on
  `CenterSpinner`. What leaves it: `LoadingShape kind="page"`, the old fallback props and description,
  and the class strings of about twenty `Loader2` sites in entry modules (`AppShell`, `Login`,
  `Wizard`, `ConfirmDialog`, `ReauthDialog`, `NotificationBell`, `SystemUpdateControl`,
  `DemoIndicator`). `useLoadingTurn`, `RegionLoadingState` and `PageBodyFrame` are lazy. The net is
  expected near zero.
* **If the measure is over 300 B**, in this order, never rebasing the baseline:
  1. **One archetype** (plan 5.5's fallback): `PageSkeleton` drops the strip and rail parts and the
     per-page CSS selectors go; every page's fallback is the **list** outline (title bar, main panel),
     Case Manager and Chat included. L2 then holds only approximately, and the after run's CLS budget
     still applies.
  2. **No navigation clock in the entry**: `markRouteStart`, `routeStartedAt`, `routePage` and
     `holdRouteWait` move into the lazy `RegionLoadingState` module, App no longer marks navigations,
     and `PageSkeleton` passes no `startedAt`. L3 then degrades to: the route fallback holds from its
     own mount, and the page's first ring opens its own wait, so after the route fallback goes the
     first ring holds a further 200 ms (the gap today's `DelayedLoadingState` pages already have).
     `routePage()` then returns the page of the last wait a region opened, so a region of another
     page shown inside a page may open a wait of its own. Hand-over inside a page is unchanged,
     `routeStartedAt` keeps its signature for the cross-package contract and returns the lazy wait's
     start, and the as-built note records the degradation.
  The label casing rule is never dropped (it is a copy rule).
* **CSS.** The global stylesheet grows by about 2 KB uncompressed (reveal, land, spin, outlines);
  reported in the as-built note, not budgeted.
* **Lazy chunks.** `RegionLoadingState` and `PageBodyFrame` land in a shared lazy chunk; no page chunk
  may grow by more than 2 KB; reported per chunk.
* **Runtime.** No timer per loader (the JS delay is gone); one animation frame per wait close;
  `RefreshButton` adds one 1 s timer only after a press; `useLoadingTurn` compares document positions
  only when a region joins or leaves.
* **CLS and smoothness.** Section 13.4.

---

## 13. Tests

### 13.1 Vitest (webui), by file and name

**F1 `src/design-system/__tests__/design-system.test.tsx`** (updated)
* "LoadingState draws its frame at once and one ring and its label in a revealed status"
  (`data-loading-presence="ring"` on the root, which has no `role`; one `[data-loading-status]` with
  `role="status"` and the label, class `loading-reveal`; no description when none is passed)
* "LoadingState presence frame draws only static geometry, hidden from assistive technology"
  (`aria-hidden` root, no status element, no glyph)
* "LoadingState reveal false draws at once" (no `loading-reveal`)
* "LoadingState startedAt continues the wait" (`data-loading-continued`, `--loading-elapsed`; at
  200 ms or more no `loading-reveal`)
* "the status element reads startedAt at its own mount" (a frame that turns to ring later reads the
  elapsed time then)
* "a status without startedAt never carries --loading-elapsed or data-loading-continued"
* "LoadingGlyph xs is 16px, keeps the ring classes and passes data attributes through"
* "LoadingShape has no page kind" (a `// @ts-expect-error` render of `kind="page"`)
* the catalogue test lists `feedback.route-fallback` and `feedback.region-loading-state`

**F2 `src/soc/components/__tests__/PageSkeleton.test.tsx`** (rewritten)
* "draws the route outline keyed by the page id" (`data-route-fallback`, three frame parts and the
  main `LoadingState` with `data-loading-layout="page"`, one glyph)
* "names the page as a reader reads it" (cases, overview, chat, inbox, case_manager, docs, whats_new)
* "takes a noun for a continued wait" (`noun="the dashboard"`)
* "continues the navigation's wait and drops the hold after 200 ms" (fake timers and
  `markRouteStart`)
* "marking is idempotent per navigation key" (the same page and key keep the start; a new key opens a
  new wait)
* "the wait closes one frame after its last holder leaves; a loader that mounts after that holds the
  full 200 ms"
* "a wait no holder joins closes after one frame"
* "a release for a replaced wait does nothing"
* "has no detectable accessibility violations" (axe)

**F3 `src/soc/__tests__/route-fallback.css.round21.test.ts`** (new)
* "every page id the outlines name is a routable page" (parse `styles/theme.css` for
  `data-route-fallback='…'` values; each is in `PAGE_IDS`)
* "the strip outline names exactly the pages with a strip" (the list in section 6.3)
* "the reveal holds 200 ms, a status without a wait resets its elapsed time, and the reduced-motion
  block keeps the hold"
* "every infinite loading animation runs at 1.35s" (`console-progress-ring`, `console-spin`,
  `chat-activity-spin` uses in `theme.css` and `activity.css`)

**F4 `src/soc/__tests__/nav.route-loading-label.round21.test.ts`** (new)
* "every page id has a label" (`PAGE_IDS.map(routeLoadingLabel)` non-empty, and no label's first
  word is an acronym it would lower-case)
* "keeps product names, lower-cases the rest" (table of section 6.4)

**F5 `src/soc/components/__tests__/DataTable.skeleton.test.tsx`** (rewritten)
* "draws the first load as the table's own rows" (`loadingRows` rows with `data-loading-row`, one cell
  a displayed column plus the selection and action cells, the density padding class of a data cell)
* "defaults to six frame rows"
* "puts one ring over the rows" (`data-table-initial-loading`, a status named "Loading test table",
  no `data-loading-shape="rows"`)
* "with loadingPage the ring takes turns with the page's other regions"
* "keeps existing rows visible and shows only the refresh bar" (kept)
* "rows that replace the frame land with loading-land"

**F6 `src/soc/components/__tests__/LoadingNumeral.test.tsx`** (rewritten)
* "is a static decorative bar" (no `animate-pulse`)
* "KpiTile loading shows the bar, no caption, and keeps the caption line" (`data-kpi-loading`, no
  text "Loading", the reserved span)
* "a tile that loads and then gets countTo shows the number without counting" (the `count-up` node
  renders the final value on its first render)

**F7 `src/soc/components/__tests__/KpiStrip.loading.round21.test.tsx`** (new)
* "a loading strip is busy and says Loading figures once, inside the reveal" (`aria-busy`, one
  `role="status"` with class `loading-reveal`)
* "a loaded strip is not busy and says nothing"

**F8 `src/soc/components/__tests__/RefreshButton.test.tsx` and `RefreshButton.round14.test.tsx`** (updated)
* "does not turn during a busy period it did not start"
* "turns after its own press until the busy period ends" (`data-refresh-spinning`)
* "a press with no busy period within a second disarms"
* "uses console-spin, never animate-spin"

**F9 `src/soc/components/__tests__/DelayedLoadingState.round21.test.tsx`** (new)
* "is the shared LoadingState with the CSS reveal and no timer" (no `data-loading-delayed`)

**F10 `src/soc/__tests__/console-grammar.guard.test.ts`** (extended; the existing rule and allow-list
tests pick up the new rules)
* "inline-spinner counts lucide loader imports, their alias exports, animate-spin and console-spin"
  (`Loader2Icon`, `LucideLoader2`, `LoaderCircleIcon` counted; `console-spin` counted outside
  `RefreshButton.tsx`, not in it)
* "the class-token rules read strings nested in template expressions"
  (`` `x ${busy ? 'animate-pulse' : ''}` `` counted once)
* "page-local-pulse counts animate-pulse with any variant prefix"
* "text-only-loading reads JSX text, string children and KPI subs, but not labels, sr-only text,
  words after a LoadingGlyph, arrows or longer words" (positive and negative cases from section 6.11,
  including `label={x ? 'Loading a' : 'b'}` and `title: 'Loading'` not counted, `{busy ? 'Loading' :
  'Load more'}` counted, `=> LoadingNumeral` and `>LoadingSomething` not counted, and a label rendered
  from a variable, as `PageSkeleton` does, not counted)
* "page-layout-in-page counts layout page outside the route fallback and the boot spinner, but never
  data-loading-layout"

**F11 `src/soc/__tests__/loading-language.round21.test.tsx`** (new): for Overview, Metrics, Cases,
Runbooks, Knowledge corpus, Operator memory, Agent effectiveness, Hunts, Settings, Logs and Chat
rendered on their first load (every API promise pending, with the harness each page's existing test
uses):
* "draws one ring" (exactly one `[data-loading-status]` with a glyph outside `[data-live-marker]`)
* "never draws a page loader inside the page" (no `[data-loading-layout="page"]`)
* "shows no Loading words outside a status or a header count"
* "nothing pulses or turns" (no element with `animate-pulse`, `animate-spin` or `console-spin`
  outside `[data-live-marker]` and `.chat-activity`)
* "the ring moves to the next waiting region" (Agent effectiveness: resolve Agent health, the ring
  moves to the auto-close review; Runbooks: resolve the library first, the ring moves to Trials)
* "a fresh chat has one ring" (no conversation to restore: the ring is in the history rail; resolve
  the rail, the ring moves to the starters while they are read)
* "the frame's tiles are the loaded strip's" (Cost, Standup, Models, Auto-tuning: the frame's labels
  equal the exported constant, which the loaded strip draws in order)

**F12 page tests updated** for the new states, structure and copy (each with its new assertion: the
status by role and name, the box by test id, or a data attribute):
* `soc/pages/__tests__/Wizard.round14.test.tsx` (region "Add a source", the new notice and dialog
  sentences) and `Wizard.onboarding.test.tsx` 125 to 126 (the box's layout read from the root)
* `soc/__tests__/overview.render.test.tsx` and `overview.commandcenter.test.tsx` (no "Loading"
  captions, no `animate-rise-in` on the strip)
* `soc/__tests__/analytics-consolidation.test.tsx`, `soc/pages/__tests__/Cases.status.round19.test.tsx`,
  `Knowledge.labels.round19.test.tsx`, `Intelligence.loading.test.tsx`, `Campaigns.render.test.tsx`,
  `Inbox.render.test.tsx`, `Tuning.render.test.tsx` (including 314, the box's layout),
  `soc/__tests__/standup-report.test.tsx`, `dashboards-page.test.tsx`
* `soc/pages/settings/__tests__/automation.render.test.tsx` (the `data-loading-delayed` assertion at
  117 becomes the reveal class) and `advanced-schema.test.tsx` 117 to 119 (the layout and shape read
  from the root)
* `soc/components/__tests__/HealthDiagnostics.test.tsx`, `SystemUpdateControl.test.tsx` (one turning
  glyph, `data-live-marker`), `NotificationBell.severity.test.tsx`, `BrandingEditor.preview.test.tsx`
  115 to 116, `DataTable.round14.test.tsx` 328
* `soc/chat/message/__tests__/Message.test.tsx`, `RunLog.test.tsx` and `Transcript.earlier.test.tsx`
  119, `soc/pages/__tests__/Chat.earlier.test.tsx` 332 (the button is "Show earlier messages" with
  `aria-busy`)
* `soc/chat/starters/__tests__/StartScreen.test.tsx` 841 (the starter frames carry no pulse),
  `soc/chat/composer/__tests__/PromptLibrary.test.tsx` 491 (a status named "Loading starter
  prompts"), `soc/chat/workspace/__tests__/HistoryRail.test.tsx` 518 (the rail's status while it holds
  the turn)
* `soc/components/logs/explorer/__tests__/FieldSidebar.test.tsx` 153 (the region named "Loading the
  fields")
* `soc/pages/__tests__/Runbooks.management.test.tsx` 330 to 338 (no "Loading" captions in the strip;
  five tiles with `data-kpi-loading`)
* `soc/pages/effectiveness/__tests__/AutoCloseReviewModule.test.tsx` 133 (the box's `min-h-96` read
  from the root; a status only when the module holds the turn)
* `soc/pages/__tests__/Cost.race.test.tsx` 51 and 83 (a status named "Loading cost")
* `soc/pages/__tests__/CaseManager.test.tsx` 456 to 457 and `CaseDetail.live.test.tsx` 119 to 120 (the
  box's attributes read from the root)
* `Baseline.render.test.tsx`, `src/ui/__tests__/skeleton.test.tsx` (SkeletonCard case deleted)
* `soc/__tests__/auth-boot-gates.test.tsx`: "the boot spinner keeps its own reveal and has no
  loading-reveal" (section 7.8)

`soc/hooks/__tests__/useDelayedFlag.test.ts` is deleted with the hook. This is the list known at
`dfbcd6bf`; the builder runs the whole suite on the rebased tree and updates any other test that reads
loading copy or loader structure, naming each in the as-built note.

**F13 `src/soc/__tests__/bundle-first-paint.test.ts`** (one additive case; RBT's case comes first,
because RBT merges before UIL, then UIL's, then later packages append theirs in merge order)
* "the route outline is CSS keyed by the page id (UIL)": with a build present, the entry JS contains
  `data-route-fallback` and no `"data-loading-shape":"page"`, the entry CSS contains
  `[data-route-fallback=`, and the entry JS does not contain the `RegionLoadingState` or
  `PageBodyFrame` modules.

**F14 `src/soc/components/__tests__/RegionLoadingState.round21.test.tsx`** (new)
* "regions of one page show one ring, in reading order"
* "a primary region takes the ring first"
* "the next waiting region takes the ring on the same start when the ring's region lands"
* "a region that starts waiting after the wait closed opens its own, with the full hold"
* "continued is true only for a region that joined a wait it did not open"
* "presence is final on the first committed render" (no intermediate render paints the wrong presence)
* "regions of different pages never share a wait"

**F15 reload bars** (in each page's existing test file, or `src/soc/__tests__/reload-bars.round21.test.tsx`
for pages without one): for each place of section 7.7, "a reload with content mounted shows the slim
bar, a first load does not, and the refresh glyph turns only after a press".

### 13.2 Backend

None added; `pytest -q` passes with the same count as the base UIL rebases on.

### 13.3 Compatibility

Console only, no API change: an older backend serves this Console unchanged and this backend serves an
older Console unchanged. Demo determinism is unaffected (no data change).

### 13.4 Measurements and budgets (part B)

Script: `docs/research/2026-12-round21/uil/measure-loading.mjs` (new, Node, runs outside the npm
graph like the Round 19 script, loads Playwright from its resolution path or `PLAYWRIGHT_MODULE`):
the method of section 3, with `--url` and `--user` required and the password read from
`MEASURE_PASSWORD` (UIL-D22; the script exits with a message when either argument or the variable is
missing), `--pages`, `--themes` (by rewriting the preferences response, never written),
`--api-delay` (1400), `--chunk-delay` (700), `--viewport` (1440x900 or 390x844), `--scenario`
(`default`, or `no-trials`, which answers the trials read with an empty list in the browser),
`--label`, `--out`, `--markdown`.

Definitions, used for the before run on the round branch and for the after run alike:

* **Visible.** An element or text node whose box is at least 2 px wide and 2 px tall, that is not
  clipped to less than that (by `clip`, `clip-path` or the `sr-only` class on it or an ancestor), whose
  computed visibility is visible, and the product of whose own and ancestors' opacity is at least
  0.05.
* **Marks.** `[data-testid="console-loading-glyph"]`, `[data-testid="loading-bar-indicator"]`, and
  elements with the class `animate-spin`, `console-spin`, `animate-pulse` or
  `motion-safe:animate-pulse`, each when visible, excluding anything inside or carrying
  `[data-live-marker]`, `[data-motion="pulse"]`, `.chat-activity` or `.chat-brand-ring`.
* **Words.** Visible text nodes starting with "Loading".
* **Chain.** As section 3.

Exit code 1 when a budget below fails.

Budgets, every page of section 3, production build, 1440x900 and 390x844, light and dark:

| Measure | Budget |
|---|---|
| Moving loading marks in one frame | at most 1 |
| Visible "Loading" words in one frame | at most 2 (the ring's label and a header count) |
| `page` layout loaders in the chain | only the route fallback for the page navigated to, which may render again as a continuation for the same page id (Dashboards' board, the chat chunk, the reports chunk) |
| Throttled CLS (hash change to 5 s) | at most 0.05; Runbooks in both scenarios |
| Cold first-load CLS (`measure-smoothness.mjs --runs 3`, its CLS column, on the builder's own seeded Demo) | at most 0.05 |
| axe (`measure-smoothness.mjs --axe`) and the reduced-motion check (`--reduced-motion`) | 0 on every touched page, both themes |
| Route header and route ready (`measure-smoothness.mjs`, the Round 19 budgets) | no page worse than its before figure by more than 10 ms |

The before run is section 3, repeated by the builder on the round branch before part B with the
definitions above (label "before", for a like-for-like pair); the after run is recorded in
`docs/research/2026-12-round21/uil/MEASURE.md` with both tables and the filmstrips of Overview, Cases,
Runbooks, Metrics, Chat, Hunts and Settings in both themes at both widths (kept in the scratch area;
a curated handful go to REC). `MEASURE.md` and `AS-BUILT.md` name the setup as "a seeded Demo on the
builder's machine" and record neither its address nor the account.

---

## 14. Docs and records

UIL edits (part A):

* `docs/development/ui-standard.md`, "Motion and loading": the first two paragraphs become the rules
  L1 to L12 of section 4 as a numbered list; the "Manual page and queue reloads" paragraph says the
  refresh glyph turns only after its own press, at 1.35 s, and a reload you did not press shows the
  slim bar; the continuous-animation paragraph says "a period of 1.35 s" (not "about 1.2 to 1.35 s");
  the "guard and its allow-list" paragraph lists the four new rules.
* `docs/development/design-system.md`, "Loading feedback": `layout="page"` is the route fallback and
  boot only; the loader's two parts (a frame that draws at once, a status that waits 200 ms);
  `presence`; the page's wait and `RegionLoadingState`; `PageBodyFrame`; `LoadingGlyph size="xs"` for
  button and inline waits; live markers; the route outlines live in `theme.css` keyed by page id.
* `webui/src/design-system/catalog.ts` (section 6.10).

UIL edits (part B):

* `docs/USAGE.md` and `docs/analyst/overview.md` (section 8.2), then the knowledge corpus
  (`python3 scripts/build_app_knowledge.py`) and the console map (`npm run gen:console-map`)
  regenerated in the same change. The builder also searches the other Help Center pages for a
  description of first-load captions or refresh motion and corrects any it finds.

Handed to REC in the as-built note:

* **CHANGELOG** `[Unreleased]`: "Loading is calmer and steadier. A page that is loading draws its own
  outline at once, with one turning ring in the place you are waiting for. The ring waits a fifth of a
  second before it shows, so a quick page never flashes a spinner. Each wait says what it is loading
  once, and the page lands without moving. Refresh buttons turn only when you press them, a reload you
  did not press shows a slim bar, and every spinner is the same ring at the same speed." Contracts:
  "`LoadingState` gains `presence`, `reveal` and `startedAt`, and its status (the ring and its words)
  is now an element inside the loader's box; `LoadingGlyph` gains `xs`; `LoadingShape` loses `page`;
  `KpiTile` and `KpiStrip` gain `loading`; `DataTable` gains `loadingPage` and `loadingPrimary`, draws
  its first load from its own columns and defaults to six frame rows; `PageSkeleton` takes `page`; new
  `RegionLoadingState` and `useLoadingTurn`; `DelayedLoadingState` is a CSS reveal; `Stagger` is
  removed; four new grammar guard rules." And: "The setup wizard's Add a source step no longer calls
  itself the source editor."
* **What's new highlight** (0.2.2): title "Calmer loading"; text "Pages now draw their own outline
  while they load, with one ring where your data is coming. A quick page shows no spinner at all, and
  nothing jumps when your data arrives."; one figure pair (Overview mid-load before and after, light
  and dark).
* **Known limitations:** any page the after run reads over a budget, by name and figure; "The route
  outline has four shapes, so a page whose top band differs (Audit log's filters, Metrics' tabs) draws
  its first frame a few pixels from where the page lands."; "The route outline shows a figures strip
  on the Cyber Defence Center and the other strip pages even for a viewer whose grants leave the strip
  out; the page replaces it with its notice when it loads."
* **AGENTS.md:** the SOC-domain components line names `LoadingBar` motion without `Stagger`, and the
  design-system and webui lines gain `RegionLoadingState` and `PageBodyFrame`.
* **ROADMAP:** none required.
* **Journal entry:** section 16, end of part B.

---

## 15. Files

**Owned (written by UIL):**

* `webui/src/design-system/loading.tsx`, `index.ts`, `catalog.ts`, `__tests__/design-system.test.tsx`
* `webui/src/styles/theme.css`, `webui/src/styles/activity.css`
* `webui/src/soc/App.tsx`, `soc/nav.ts` (one export), `soc/AppShell.tsx` (section 7.5)
* `webui/src/soc/components/`: `PageSkeleton.tsx`, `RegionLoadingState.tsx` (new), `PageBodyFrame.tsx`
  (new), `DelayedLoadingState.tsx`, `LoadingNumeral.tsx`, `KpiTile.tsx`, `KpiStrip.tsx`, `DataTable.tsx`,
  `RefreshButton.tsx`, `Stagger.tsx` (deleted), `TraceTimeline.tsx`, `HealthDiagnostics.tsx`,
  `DemoIndicator.tsx`, `DemoModeSection.tsx`, `TimeRangePicker.tsx` (`data-live-marker` only),
  `EnrichmentProvidersEditor.tsx` (section 7.5 and its reload bar), and every component file of
  section 7.5
* `webui/src/ui/skeleton.tsx` and its test
* `webui/src/soc/hooks/useDelayedFlag.ts` (deleted) and its test
* every page and module file named in sections 7.1 to 7.8, among them `pages/Approvals.tsx`,
  `pages/Memory.tsx`, `pages/Baseline.tsx`, `pages/settings/storage.tsx`, `dashboard/BoardView.tsx`,
  `pages/casedetail/StageTimeline.tsx` (`data-live-marker` only), `pages/effectiveness/AutoCloseReviewModule.tsx`,
  `pages/Security.tsx` (its `Loader2` sites)
* `webui/src/soc/pages/Wizard.tsx` (EXT A6)
* `webui/src/soc/rules/RuleEditor.tsx`: one attribute, after RBT has merged (section 7.4)
* `webui/src/soc/__tests__/console-grammar.guard.test.ts`, `guard-allow/UIL.json` (new),
  `guard-allow/W3.json` (entry removed), `uix-files.ts` (entry removed), `bundle-first-paint.test.ts`
  (one additive case)
* `docs/development/ui-standard.md`, `docs/development/design-system.md`, `docs/USAGE.md`,
  `docs/analyst/overview.md`, the regenerated knowledge corpus and console map
* `docs/research/2026-12-round21/uil/measure-loading.mjs`, `MEASURE.md`, `AS-BUILT.md`

**Read only:** `webui/src/soc/runbooks/run/StartRunbookDialog.tsx` and `webui/src/soc/rules/RuleEditor.tsx`
(RBT; RuleEditor except the one attribute), `webui/README.md` (FIX), `webui/src/soc/sources/sections/**`
and `webui/src/soc/components/HelpTip.tsx` (KGD part 2), `webui/src/soc/pages/settings/keys.tsx`,
`webui/src/soc/pages/wizard/RuntimeReviewSteps.tsx` and `webui/src/soc/components/NotificationsEditor.tsx`
(no loading site; UIL edits none of them), `webui/src/soc/registry.tsx`, `webui/tailwind.config.js`,
everything under `backend/`.

**Shared-file protocol (plan 5.3).** UIL is the only wave 1 package on the Console besides RBT's two
files. It merges last in wave 1 (after FIX, RBT, RBS part 1, KGD part 1, SRC part 1), rebased on their
merged tree. `App.tsx`, `AppShell.tsx`, `KpiStrip.tsx`, `KpiTile.tsx`, `PageHeader.tsx` (not edited),
`CaseManager.tsx`, `soc/hunts/**`, `components/logs/explorer/**`, `EnrichmentProvidersEditor.tsx` and
`Security.tsx` pass to UIG1, UIG2, KGD part 2 and TOUR part 2 after UIL merges. UIL also edits six
files under `soc/sources/**` (`page/tabs.tsx`, `page/OverviewTab.tsx`, `add/AddSourceSteps.tsx`,
`add/WizardSourceFlow.tsx` (its Suspense fallback and an optional `startedAt` on `SourceEditorProps`),
`test/CheckRow.tsx`, `SourcePage.tsx`) at the loading sites of section 7.4 only; SRC part 2 starts
after UIL merges and rebases on them. The guard's allow files may only shrink after UIL.
`RunbookEditor.tsx` passes to RBS part 4 (UIL-D20 sign-off). `bundle-first-paint.test.ts`: RBT's case
first (RBT merges before UIL), then UIL's, then each later package appends its case in merge order.

**Cross-package contracts.**

* Every later package uses `LoadingState` (with `presence`), `RegionLoadingState` or `useLoadingTurn`
  for a page's first-load regions, `PageBodyFrame`, `KpiTile loading`, `DataTable loadingPage` and
  `LoadingGlyph size="xs"` for its own loading states, and must pass the four guard rules without new
  allow entries. TOUR's "Opening Case Manager" wait and KGD's guide skeleton follow L1 to L12
  (plan 2.8).
* Wording for specifications that cite the reveal (KGD, RBS, TOUR): "the ring and its words wait
  200 ms; frames draw at once". For a loader with no frame geometry that is the same as "nothing for
  200 ms".
* **Page geometry.** `theme.css`'s route outlines encode today's header, strip and column geometry. A
  package that changes a page's header, strip or column geometry (UIG2-D11's phone strip collapse,
  UIG2-D13's Settings width, any later page) updates the outline values and selectors in the same
  change and re-runs the throttled CLS budget of section 13.4 for the pages it touched. A page added
  later to an outline other than **list** adds its id to the selectors; F3 fails on a stale id.

---

## 16. Build parts and gates

### Part A: the language and its primitives

1. `design-system/loading.tsx` API (6.2), the stylesheet additions (6.3), the wait clock, `PageSkeleton`
   and `routeLoadingLabel` (6.4), `App.tsx` wiring, `RegionLoadingState` and `useLoadingTurn` (6.5),
   `PageBodyFrame` (6.6), `KpiTile` and `KpiStrip` `loading` and the static `LoadingNumeral` (6.7),
   `DataTable` frame rows and `loadingPage` (6.8), `RefreshButton` (6.9), the other primitives and the
   catalogue (6.10), `CenterSpinner reveal={false}` (7.8).
2. The guard rules (6.11). `guard-allow/UIL.json` starts with today's exact counts for every file
   that breaks a new rule (so part A is green), each entry noted "lowered in part B" or "floor".
3. `ui-standard.md` and `design-system.md` (section 14).
4. Tests F1 to F10, F13 and F14, the `auth-boot-gates.test.tsx` case, and the existing tests the
   primitives touch.
5. Gates (plan 5.10, Console subset): `npm run build` (record the stamped and unstamped entry),
   `npm run test:strict` with zero stderr, `npm run lint` 0 errors and 0 warnings, `npm run gates`,
   `npm run check:types` without drift, `npm run docs:check`, `python3 scripts/check_docs.py`,
   `python3 scripts/build_app_knowledge.py --check`, `python3 scripts/check_version.py`,
   `python3 scripts/build_release_notes.py --check`, `python3 scripts/build_hunt_usecases.py --check`,
   the CI contract check, `pytest -q` (count unchanged), `REQUIRE_DIST_BUILD=1` for
   `bundle-first-paint.test.ts`.
6. Hand-off note `docs/research/2026-12-round21/uil/HANDOFF-partA.md`: the entry figures, the
   starting allow counts, anything moved from part B, and the `RuleEditor.tsx` attribute if RBT has
   merged by then.

### Part B: the sweep and the measurements

1. Sections 7.1 to 7.8, page by page, lowering `UIL.json` in the same change as each fix until only
   the floors of section 6.11 remain.
2. EXT A6 (8.3).
3. The Help Center pages, the knowledge corpus and the console map (section 14).
4. F11, F12 and F15.
5. The measurement script, the before run on the round branch, the after run (both Runbooks
   scenarios), `MEASURE.md`; fix any page over a budget or record it as a known limitation with the
   orchestrator's agreement.
6. Seeded Demo screenshots (before and after, both themes, both widths) for the review lenses
   (experience and accessibility, performance).
7. Gates as part A, plus axe and the reduced-motion check on every touched page in both themes and
   the smoothness measurement.
8. `AS-BUILT.md` (what shipped, entry and CSS bytes, per-chunk sizes, the final CSS values of 6.3, the
   floors, the measurements, any entry fallback taken and what it degraded) and the Journal entry for
   the orchestrator:

```
### YYYY-MM-DD HH:MMZ, R21-UIL builder, one loading language   (use the Journal's own header format)
- Context: Round 21 item 4 (loading), plan R21-UIL; rules L1 to L12; EXT A6.
- Did: <primitives, page waits and turns, outlines, guard rules, reload bars, pages swept, Help Center, Wizard strings>
- Tests: <pytest count unchanged, Vitest count, lint, gates, entry stamped/unstamped, measurements>
- Status: <done | blocked: why>
- Next: UIG1, UIG2, KGD part 2, SRC part 2, RBS part 4 and TOUR follow L1 to L12, the guard and the page-geometry contract.
```

---

## 17. Open user questions

None of the four open questions (plan section 4) changes this package, so this specification stands
whatever the answers are:

* **If the user answers question 1 yes** (start a trial version by hand): RBT's specification grows
  (its 14.2); any new waiting state it adds follows L1 to L12 and the guard. Nothing here changes.
* **If the user answers question 2 otherwise** (vendor logos or screenshots): SRC and KGD change;
  their images load inside regions that already follow these rules. Nothing here changes.
* **If the user answers question 3 with option B** (a native pull connector this round): SRC changes;
  its source pages use the same loaders. Nothing here changes.
* **If the user answers question 4 yes** (the fork's autorun): a new runbook flow would follow L1 to
  L12 and L11 for long work. Nothing here changes.

---

## 18. Risks

| Risk | Mitigation |
|---|---|
| A page's outline differs from what lands, so the fallback looks wrong for a moment | static, replaced rather than shifted (inserted nodes do not count as layout shift); tuned per outline against the after run; later geometry changes own their outline values (section 15) |
| The CSS hold hides a ring that should show at once | `reveal={false}` for waits the person started on a control; buttons use the glyph, which has no hold; the frame always draws at once, so the region never looks empty |
| A region never lands, so its page's wait stays open | the wait is open only while something still waits; a later region joining it shares a ring already on screen, which is the intended reading; F14 covers joining and closing |
| The turn order picks a small region over the page's main one | `primary` on the main region (section 7.2); F11 checks the ring's place on each page |
| Overriding the global reduced-motion reset | one class, one keyframe that only changes `visibility`; F3 pins it |
| Moving the status into an inner element breaks tests that read the box through the role | F12 names the known ones; the box keeps every attribute and the test id on the root |
| Many files changed at once | part A lands the primitives and the guard with exact starting counts; part B lowers them page by page with the guard as the checklist; UIL is alone on the Console in wave 1 |
| Entry overrun | section 12 fallbacks, each with its stated degradation; measured in part A before the sweep |
| Tests that read loading copy break widely | F12 lists the ones known at `dfbcd6bf`; the builder names any others; the guard and F11 replace text assertions with attribute assertions |

---

## 19. Critique resolutions

1. Accepted. Waits are one-shot (UIL-D6, sections 4 L3, 6.4, 6.5): a wait is held by the loaders that
   continue it and closes one frame after its last holder leaves, so a ring that mounts later (a
   `DataTable` after a scope change) opens its own wait with the full 200 ms. The status element reads
   `startedAt` once at its own mount; every status without a wait resets `--loading-elapsed` (6.3);
   Hunts' first report is defined by the turn's `continued` (7.2). F2 and F14 add the cases. No fixed
   ceiling: a wait stays open exactly while something waits for it.
2. Accepted, with the critique's recommended rule: frames draw at once and only the ring and its words
   hold 200 ms. The status element carries the reveal (6.2); the KPI strip's status line sits inside
   `.loading-reveal` (6.7). Sections 0, 4 (L2, L3, L5, L10), 10, 11, 14 (CHANGELOG, What's new) say the
   same; F1 and F7 pin it.
3. Accepted. `RegionLoadingState` and `useLoadingTurn` (6.5) hand the ring to the next waiting region
   on the same clock, primary region first, else reading order. A fresh Chat has one ring (the history
   rail, then the starters), a restored conversation holds it (7.2); Agent effectiveness follows
   reading order (Agent health first); `AutoCloseReviewModule`'s path is corrected and it gains
   `loadingPage`. F11 adds the hand-over and fresh-chat cases.
4. Accepted, first option. The sentence "no page needs to change" is gone; section 7.7 adds the slim
   bar to eight places, each tested (F15). AdminSessions is not among them: its `SessionsTable` is a
   `DataTable` and already shows the bar; Models needs the bar only on its Providers tab.
5. Accepted in substance; the premise has moved on. RBT's revised specification (its 5.12, RBT-D13 and
   its critique resolution 2) no longer keeps a text-only placeholder: the select shows the glyph
   followed by "Loading runbooks", which rule (a) sanctions, so no `placeholder=` exemption is added
   (UIL-D17) and L5 now states the rule for a control's pending options. RBT writes `size="sm"
   className="size-3.5"`; UIL changes it to `size="xs"` on rebase (7.4). `RBT.json` is still created
   only if RBT's merged files break a rule.
6. Accepted. `PageSkeleton` renders its words through `LoadingState` from a `label` variable (6.4), so
   rule (a) has nothing to count; F10 adds the variable case.
7. Accepted. Section 6.11 gives the exact patterns: rule (a) `(?<!=)>\s*Loading\b`; the lucide alias
   regex; class tokens matched on the lexer's code (nested template strings included); `console-spin`
   counted everywhere but `RefreshButton.tsx` (replacing the `spinning-refresh` extension);
   `page-layout-in-page` anchored with `(?<![\w-])`; `title:` added to rule (b). F10 adds the cases.
8. Accepted. Overview's eleven marks are four rings, six numerals and the Live dot (sections 0, 2, 3).
   The two Live dots and the timeline marker gain `data-live-marker` (6.12); the script and F11
   exclude `[data-live-marker]`, `.chat-activity` and `.chat-brand-ring`; the builder's before run
   uses the same exclusions (13.4).
9. Accepted. Visible text is at least 2 px in each dimension and not clipped (`clip`, `clip-path`,
   `sr-only`), in both runs (13.4).
10. Accepted. The chain budget allows the route fallback to render again for the same page id
    (13.4); the board wait is a continuation by design (7.1).
11. Accepted. Each named test is in F12 with its new assertion, together with the tests the status
    element's move affects; the completeness claim is replaced by "known at `dfbcd6bf`" and the
    builder names any others (F12, section 18).
12. Accepted. `CenterSpinner` passes `reveal={false}`; the Wizard's "Loading setup" and step fallback
    keep the default reveal by design; no other opt-out at merge (7.8); `auth-boot-gates.test.tsx`
    gains the assertion (F12).
13. Accepted. The Trials panel body holds one trial row's height whether it lists none or one, a
    viewer who cannot publish gets no fallback and an inserted panel only when a trial runs, and the
    library frame holds the 12 built-in runbooks every deployment ships rather than a Demo count; a
    zero-trial scenario is measured (7.3, 13.4).
14. Accepted. The default `loadingRows` becomes 6, today's box at compact density (UIL-D13, 6.8), and
    CLS is checked on every page with a `DataTable` (7.3).
15. Accepted. `docs/USAGE.md` and `docs/analyst/overview.md` are corrected with the corpus and console
    map regenerated in the same change (UIL-D25, 8.2, 14).
16. Accepted, first option, with one-at-a-time in the update panel: running job glyphs are live
    markers with `data-live-marker`, and the update panel turns only the running stage's glyph, its
    callouts using static icons (UIL-D23, 4 L1, 7.5).
17. Accepted. `Boot` marks the wait on the render that returns the shell, and the call is idempotent
    per navigation key (6.4); F2 and `auth-boot-gates.test.tsx` cover it.
18. Accepted. The page-geometry contract is added (section 15), naming UIG2-D11 and UIG2-D13; the
    strip outline for a viewer without the strip's grant is recorded as a known limitation (14).
19. Accepted. `NotificationsEditor.tsx` is removed from the touched lists; "UIL edits neither" for
    `settings/keys.tsx` and `wizard/RuntimeReviewSteps.tsx` (1, 15); the `bundle-first-paint` order
    is RBT, UIL, then merge order (F13, 15); UIL-D20's fallback adds the three lines to RBS part 4's
    scope in the same decision.
20. Accepted. `routeLoadingLabel` is `navCurrentLabel ?? navLabel` with the product-name casing rule;
    the acronym branch is dropped, and F4 catches a future acronym label (UIL-D4, 6.4). DataTable's
    `inSentence` is not shared: it lower-cases "Cyber Defence Center", which this label must keep.
21. Accepted. Each `PageBodyFrame` page exports its strip labels as a constant used by the loaded
    strip and the frame; F11 asserts they agree (6.6, 7.1).
22. Accepted. The password comes from `MEASURE_PASSWORD`; the records omit the address and account
    (UIL-D22, 13.4).
23. Accepted. Section 12 lists every entry addition (the `CircleDashed` import and the Wizard's
    `startedAt` included) and states each fallback's degradation: one archetype, then the clock moved
    out of the entry with the first ring's extra 200 ms and a `routeStartedAt` that keeps its
    signature.
24. Accepted. Overview stops using `Stagger` (a plain wrapper per tile keeps the divider classes) and
    `Stagger.tsx` is deleted, since it has no other caller, no test and no catalogue entry (UIL-D16,
    7.2); REC updates the AGENTS.md line that names it.

**For the orchestrator (cross-package):**

* Sign off UIL-D20. If refused, add removing the three `RunbookEditor.tsx` placeholders (2279, 2284,
  2306) to RBS part 4's scope in the same decision.
* Confirm that `guard-allow/RBT.json` is not needed given RBT's revised 5.12, and that UIL may change
  the one glyph attribute in `RuleEditor.tsx` after RBT merges.
* Correct the plan 5.3 rows: `settings/keys.tsx`, `wizard/RuntimeReviewSteps.tsx` and
  `NotificationsEditor.tsx` have no UIL edit; `bundle-first-paint.test.ts` runs RBT, UIL, then merge
  order.
* Tell UIG2 that its phone strip collapse (UIG2-D11) and Settings width (UIG2-D13) carry the
  page-geometry contract of section 15; tell KGD, RBS and TOUR the reveal wording of section 15.

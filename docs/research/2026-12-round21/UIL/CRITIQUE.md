# R21-UIL SPEC: independent critique

Reviewer: an adversarial critic, read only. Checked against the tree `dfbcd6bf` (`origin/Testing`),
the round plan (sections 2.4, 3, 5.2 to 5.6, 5.9, 5.10), the UIX and EXT research notes, the RBT,
RBS, SRC, KGD, UIG1 and UIG2 specifications, and AGENTS.md. Paths are repository relative. Line
numbers are from `dfbcd6bf`.

## What holds

I re-ran the load-bearing counts and they hold: 12 inner `layout="page"` sites plus the two
sanctioned ones; 35 files and 68 JSX elements plus one icon reference for lucide `Loader2` and
`LoaderCircle`; 38 files with `animate-spin`; 16 `animate-pulse` sites in 10 files; 73
`LoadingState` and 20 `DelayedLoadingState` render sites; `useDelayedFlag` has no caller but
`DelayedLoadingState`; `SkeletonCard` has no caller; the periods (1.2 s chat activity, 1.6 s brand
ring, 1.35 s ring); the route label naming the navigation group on chat, inbox and overview; the
line numbers in sections 7.4 and 8.3. A port of the guard's own lexer with the section 6.10
`text-only-loading` semantics finds exactly 49 sites, the 38 of section 7.4 and the 11 KPI captions.
Tailwind 3.4 keeps the class-less `[data-route-fallback=...]` rules and the class rules once their
class is used, so the CSS approach compiles. No non-negotiable is touched (Console only, no backend,
no dependency, no model call, no storage). The open questions of plan section 4 do not affect this
package.

## Items

### 1. The route clock never expires, so later waits lose the 200 ms hold (major)

**Evidence.** Section 6.4: `routeStartedAt(page)` returns "Epoch ms of the current route wait when
it is for `page`", and nothing ever clears it while the person stays on the page. Section 6.2
computes `--loading-elapsed` at the loader's mount and drops `loading-reveal` at 200 ms or more.
Section 6.4 then says "Later waits (a filter change, another report) start their own clock" but
gives no mechanism. The cross-package contract tells every later package to pass
`startedAt={routeStartedAt(<page id>)}` as a static prop. `DataTable` remounts its first-load ring
whenever `loading && rows.length === 0` (`webui/src/soc/components/DataTable.tsx` 733), for example
after a scope change that empties rows, so with `loadingStartedAt={routeStartedAt('cases')}` a fast
reload five minutes later draws the ring at once, with no hold and no fade, which is the flash L3
exists to stop. The Hunts row ("the `ReportView` it opens first") needs state the spec does not
define. `--loading-elapsed` is a custom property and inherits, so a nested loader without
`startedAt` inherits a shortened hold.

**Fix.** Make the route wait one-shot and say how: `routeStartedAt(page)` returns a value only
until the route's first wait has ended (a `settleRoute(page)` call from the first ring that lands,
or a fixed ceiling such as 10 s after `markRouteStart`, matching L11), and `undefined` afterwards.
Consumers capture it once at mount (a `useRouteWaitStart(page)` hook in the entry module, a few
bytes). Every loader root without `startedAt` sets `--loading-elapsed: 0ms`. Add to F2: "a ring that
mounts after the route settled holds 200 ms" and "a loader without startedAt inside a continued one
holds the full 200 ms".

### 2. The 200 ms hold covers some frames and not others, and the records claim it covers all (major)

**Evidence.** Section 6.2 puts `loading-reveal` only on `LoadingState` (both presences) and
`PageSkeleton`. `KpiTile loading` (6.6), the `DataTable` frame rows (6.7), the `KpiStrip` inside
`PageBodyFrame` (6.5), the static rows of `HistoryRail`, `LogsExplorer`, `TrialsPanel`'s phone list
and the Runbooks phone list (7.2, 7.3) and the `FieldSidebar` bar (7.4) carry no reveal. On a fast
load the KPI bars and table frame rows therefore flash while the ring beside them stays hidden, and
a `presence="frame"` panel next to a KPI frame appears 200 ms later than the KPI frame. The
`KpiStrip` screen reader line (`<span class="sr-only" role="status">Loading figures</span>`, 6.6)
is announced at once, contradicting section 11 ("The 200 ms hold keeps a fast load silent").
Section 0 ("nothing shown for the first 200 ms") and the CHANGELOG line in section 14 ("shows
nothing for the first fifth of a second") would be untrue.

**Fix.** Decide one rule and write it into L3, L10, sections 0, 6.2, 6.5 to 6.7, 11 and 14. The
simpler and layout-safe choice: static frames draw at once (they hold the height, L8); only the
ring and its words hold 200 ms; the `KpiStrip` status line sits inside an element with
`loading-reveal` so it is silent for 200 ms too. Then reword the CHANGELOG and What's new lines
("no spinner for the first fifth of a second"). Pin it with an F1 or F7 case.

### 3. One ring per view has no hand-over; some views end with no ring and no status at all (major)

**Evidence.** L1 and UIL-D7 give the ring to one region and make the rest `aria-hidden` frames.
Independent loads finish in any order, so when the ring's region lands first the remaining frames
wait with no motion, no words and nothing for assistive technology:

* Chat, a fresh visit: today the only status is the history rail's "Loading conversations"
  (`webui/src/soc/chat/workspace/HistoryRail.tsx` 685). Section 7.2 turns it into static frames and
  says "the conversation region keeps the ring (`RestoringLoader`)", but `RestoringLoader` renders
  only when restoring (`chat/workspace/ChatWorkspace.tsx` 699 to 700), and the start screen's
  starters become static (`StartLayout.tsx` 205). A fresh Chat has zero rings and zero status, and
  F11 "draws one ring" fails for it.
* Agent effectiveness: section 7.2 gives the ring to the evidence, which renders last
  (`pages/AgentEffectiveness.tsx` 535 Agent health, 537 auto-close review, 544 evidence), against
  UIL-D7's "first in reading order". The three regions fetch independently.
* Runbooks: the library ring and the Trials panel frame load independently.

`AutoCloseReviewModule` also needs a presence prop like `HealthDiagnostics` gets, and its path is
`webui/src/soc/pages/effectiveness/AutoCloseReviewModule.tsx`, not `effectiveness/...`.

**Fix.** Add a hand-over rule to L1 and a small lazy primitive for it: regions of one view register
with a page-level loading context; the first still-waiting region in reading order renders
`presence="ring"` (continuing the same clock), the rest frames; when it lands, the next takes the
ring. Without that, name per page which region takes the ring when the first lands, and keep the
rail's ring on Chat while no conversation is restoring. Correct the Effectiveness row to UIL-D7.
Add F11 cases "the ring moves to the next waiting region" and "a fresh Chat has one ring".

### 4. Refresh only after a press removes the only reload feedback on several pages (major)

**Evidence.** Section 7.7: "no page needs to change for L6". L6 itself says a background refresh of
mounted content uses `LoadingBar`, but these `RefreshButton` callers pass `refreshing={loading}`
and have no `LoadingBar` or `DataTable` of their own: `pages/Inbox.tsx`, `pages/Approvals.tsx`
1045, `pages/Memory.tsx` 764, `pages/Baseline.tsx` 139, `pages/Models.tsx` 233,
`pages/AdminSessions.tsx`, `pages/settings/storage.tsx`, `components/EnrichmentProvidersEditor.tsx`,
`dashboard/BoardView.tsx`. Inbox states the dependency outright: "Refresh and filter reloads keep
the current list on screen (stale-while-revalidate), with the header Refresh's own spinner
signalling the in-flight fetch" (`pages/Inbox.tsx` 725 to 727). After UIL-D10 a filter, range or
tab reload on those pages shows stale rows with no sign of work.

**Fix.** In part B, list each such page and add the slim `LoadingBar` (or a panel's refreshing
state) for reloads of mounted content, with a test per page. Or keep `RefreshButton` turning for any
busy period while content is mounted and use the press only to suppress first loads (callers pass
`refreshing={loading && hasData}`, as Cost, Standup and Metrics already do). Remove the "no page
needs to change" sentence either way.

### 5. The RBT seam does not close: RBT's merged files will break UIL's guard (major)

**Evidence.** RBT SPEC 5.12 keeps the Select placeholder "Loading runbooks" ("a control's own state
... stays", `soc/rules/RuleEditor.tsx` 575). UIL 6.10 rule (b) flags it (my run of the detector
counts it), because `placeholder=` is not an exemption. UIL 6.10 says `RBT.json` is created only if
needed and "RBT-D13 says they will not". Plan 5.4 merges RBT before UIL, so RBT cannot follow L7 as
written: `LoadingGlyph size="xs"` (UIL-D11) does not exist in RBT's tree. RBT's critique (item 2)
raised the same conflict without a decision from UIL, which owns the rule.

**Fix.** UIL decides and the orchestrator signs off: either add `placeholder=` and `placeholder:`
to the rule (b) exemptions as "a control's own pending state" and say so in L5, or ship
`guard-allow/RBT.json` with `text-only-loading`, `soc/rules/RuleEditor.tsx`, 1, recorded as a
floor. State that RBT uses an existing glyph size (`size="sm" className="size-4"`) and UIL converts
it to `xs` when it rebases, recording the line in its hand-off.

### 6. The specified `PageSkeleton` markup breaks UIL's own `text-only-loading` rule (minor)

**Evidence.** Section 6.4 renders `<p class="text-sm font-medium text-foreground">Loading
{noun}</p>`. Rule (a) counts a `>` followed by `Loading` unless the tag is `sr-only` or a
self-closing `LoadingGlyph`; `soc/components/PageSkeleton.tsx` is under `soc/` and is excluded only
from `page-layout-in-page`. The floor table in 6.10 has no entry for it, so part A's guard fails or
the builder invents an allowance.

**Fix.** Render the words from a variable (`const text = \`Loading ${noun}\`` then `<p>{text}</p>`),
or exclude `PageSkeleton.tsx` from `text-only-loading` as it is from `page-layout-in-page`. Add the
case to F10.

### 7. The detector semantics leave gaps a builder would have to guess (minor)

**Evidence and fix**, each against section 6.10:

* Rule (a) should require a word boundary and skip arrows: match `(?<![=])>\s*Loading\b`, so
  `=> LoadingNumeral` or `>LoadingSomething` never counts.
* `inline-spinner` misses lucide's alias exports (`Loader2Icon`, `LucideLoader2`,
  `LoaderCircleIcon`); match `/^(Lucide)?Loader(2|Circle|Pinwheel)?(Icon)?$/`. It also never counts
  `console-spin` outside `RefreshButton.tsx` (only on `RefreshCw` via `spinning-refresh`), so
  `<RotateCcw className="console-spin" />` would pass. Count `console-spin` everywhere but
  `RefreshButton.tsx`.
* "in a string or template literal": the lexer's `strings` list skips strings nested inside
  `${...}` (`readTemplate` in the guard), so `` `x ${busy ? 'animate-pulse' : ''}` `` is missed. Say
  the class-token rules match `lexed.code` with
  `(?<![\w-])(?:[\w-]+:)*animate-(pulse|spin)(?![\w-])`.
* `page-layout-in-page` must not match the substring inside `data-loading-layout="page"`; anchor it
  with `(?<![\w-])layout=`.
* Rule (b) misses `title:` (object form) beside `title=`; add it or say it is intended.

### 8. The before figures count a sanctioned live marker, and F11 fails on Overview (minor)

**Evidence.** Section 0 and section 3 say Overview shows "four rings and seven pulsing numerals".
Overview has six KPI tiles (`pages/Overview.tsx` 4555, "SIX tiles"), and its auto-refresh defaults
to Live (`Overview.tsx` 2231), which draws the time range picker's pulsing live dot
(`components/TimeRangePicker.tsx` 868). So 11 marks are four rings, six numerals and the live dot,
which L1 sanctions. The after budget excludes the live dot but the before run did not, so the pair
is not like for like. The dot has no selector (only `StageTimeline.tsx` 254 carries
`data-motion`), so the script cannot exclude it as written, and F11's "nothing pulses or turns" on
Overview fails on it.

**Fix.** Add `data-live-marker=""` to both live dots (`TimeRangePicker.tsx` 868, 883) and the
timeline marker; exclude `[data-live-marker]` and `.chat-activity` in the script and in F11;
correct the section 0 and 3 wording; re-run the before figures with the same exclusions.

### 9. The word budget counts screen-reader-only text (minor)

**Evidence.** Section 13.4 counts a mark or word as visible when its box is non-empty, its
visibility is visible and its opacity is at least 0.05. A `sr-only` span has a 1 by 1 box and
passes all three, so Cases after UIL reads three words (the table ring's label, the header count
"Loading cases", the strip's sr-only "Loading figures") against a budget of two. The case title's
hidden "Loading case" (`pages/CaseDetail.tsx` 2378) counts too.

**Fix.** Define visible text as rendered at least 2 px wide and tall and not clipped (exclude
`clip`, `clip-path` and `sr-only`), in both the before and after runs.

### 10. Dashboards breaks the stated chain budget (minor)

**Evidence.** Section 7.1 renders `<PageSkeleton page="dashboards" noun="the dashboard" />` after
the route fallback "Loading dashboards"; section 13.4 allows a second page loader "only as a
continuation with the same label".

**Fix.** Allow "the same page id" in the budget, or keep the noun for the library wait and say the
board wait is a new label by design.

### 11. F12 misses existing tests that the specified copy and states break (minor)

**Evidence.** Not in F12 but asserting what UIL changes: `soc/pages/__tests__/Cost.race.test.tsx`
51 and 83 (status "Loading cost data"); `soc/chat/starters/__tests__/StartScreen.test.tsx` 841
(`motion-safe:animate-pulse`); `soc/chat/composer/__tests__/PromptLibrary.test.tsx` 491 ("Loading
starter prompts…"); `soc/chat/message/__tests__/Transcript.earlier.test.tsx` 119 and
`soc/pages/__tests__/Chat.earlier.test.tsx` 332 (button "Loading earlier messages…");
`soc/chat/workspace/__tests__/HistoryRail.test.tsx` 518 (status "Loading conversations");
`soc/components/logs/explorer/__tests__/FieldSidebar.test.tsx` 153 ("Loading the fields");
`soc/pages/__tests__/Runbooks.management.test.tsx` 336 (five "Loading" in the strip);
`soc/pages/effectiveness/__tests__/AutoCloseReviewModule.test.tsx` 133 (a status role, if the
module defaults to a frame); `soc/components/__tests__/DataTable.round14.test.tsx` 328 and
`soc/pages/settings/__tests__/advanced-schema.test.tsx` 119 (loading structure). Section 18 says
"F12 lists them".

**Fix.** Add these to F12 with the new assertion each gets (role and label, or the data attribute),
and drop the completeness claim or make it true.

### 12. Out-of-scope loaders change behaviour through the new default reveal (minor)

**Evidence.** `reveal` defaults to true on every `LoadingState`. The boot spinner (`soc/App.tsx`
50 to 57, `CenterSpinner`) is a `LoadingState` with its own unlayered `.login-delayed-reveal`; under
reduced motion the new unlayered `!important` `.loading-reveal` rule gives it a 200 ms hold it does
not have today, though section 1 says it stays as it is. The Wizard's "Loading setup" and its
step fallbacks (`pages/Wizard.tsx` 143, 609) change the same way without mention.

**Fix.** `CenterSpinner` passes `reveal={false}`; list every site that opts out (or confirm none
besides the boot spinner) and add an assertion to `auth-boot-gates.test.tsx`.

### 13. The Runbooks layout shift fix is tuned to the Demo's data (minor)

**Evidence.** Section 7.3 sizes the Trials fallback to "one trial, the common case", but
`runbooks/library/TrialsPanel.tsx` 156 returns `null` when there are no trials and the viewer cannot
publish, and a publisher with none sees a one-line sentence (216 to 219); most deployments run no
trial, so the fallback appears and vanishes. The library frame of 12 rows assumes the Demo's
library size; "the panels below sit under the fold" does not hold, because CLS counts elements
that move into view when the table shrinks.

**Fix.** Size the Trials fallback to the empty sentence's height (or render nothing until the
answer, then insert below the library), keep the library frame at the panel's minimum height rather
than a guessed row count, and add a measurement row with zero trials (a second Demo scenario or a
stubbed response).

### 14. The new `DataTable` default changes every untuned table's first-load height (minor)

**Evidence.** `loadingRows` defaults to 8 (`DataTable.tsx` 585) and only 7 call sites pass it.
Today the first load is a `min-h-52` (208 px) box; after 6.7 it is eight compact rows, about 290 px
plus the header. A table that lands with three rows now shrinks and moves what is below it.

**Fix.** Default to the row count that matches today's box (5), or list every `DataTable` call in
part B with its `loadingRows`, and say the CLS budget is checked on each page that has one.

### 15. User-facing Help Center pages describe the old behaviour (minor)

**Evidence.** `docs/USAGE.md` 128 to 130 ("only a first load ... says `Loading …` on the tiles") and
`docs/analyst/overview.md` 137 to 143 (the tiles say so on a first load; the refresh button spins
while a reload you pressed is in flight) are not in section 14, which edits only developer pages.

**Fix.** Add both pages to section 14 (or the REC hand-off) and regenerate the knowledge corpus
(`build_app_knowledge.py`) in the same change.

### 16. Background job glyphs are not loading waits (minor)

**Evidence.** `components/NotificationBell.tsx` 274, `pages/Inbox.tsx` 231, `pages/CaseManager.tsx`
610 and 662 and `components/SystemUpdateControl.tsx` 85 (`StageIcon`) spin for a running job (L11
work), not a region waiting for data. Section 7.5 turns them into `LoadingGlyph`, which the
measurement counts as loading marks, so a running job in the shell plus the page's ring fails L1.
`SystemUpdateControl` alone can show the stage list glyph, the callout glyph (433) and the warning
glyph (551) at once.

**Fix.** Classify job progress glyphs as live activity markers (sanctioned like the AI run mark,
with `data-live-marker`), or give the update panel one glyph at a time; say which.

### 17. The route clock starts at boot, so the first route after sign-in flashes (minor)

**Evidence.** `markRouteStart` runs in `Boot`'s render keyed by `page` and `opts` (6.4). `Boot`
renders the boot spinner and the sign-in page first (`soc/App.tsx` 173 to 177), so the first
`PageSkeleton` after sign-in reads an elapsed time of seconds, skips the hold and draws at once
even when its chunk arrives in 50 ms. Calling a module-level setter during render is also a side
effect in render.

**Fix.** Also mark when the shell first renders (the render that first reaches `AppShell`), and say
the call is idempotent per navigation key so a discarded concurrent render does no harm.

### 18. Page anatomy encoded in `theme.css` has no owner once UIG2 changes it (minor)

**Evidence.** UIG2-D11 makes `KpiStrip` collapse to four tiles below 640 px and UIG2-D13 changes the
Settings content width, both after UIL. UIL's outline fixes the phone strip at 13.25rem and the
Settings column in CSS. The strip outline also draws on Overview for a viewer without
`metrics:view`, where no strip comes (`MetricsRestrictedNotice`).

**Fix.** Add to the cross-package contracts: a package that changes a page's header, strip or
column geometry updates the outline values in `theme.css` and re-runs the CLS budget for that
page. Record the permission case as a known limitation or key it with a second attribute.

### 19. Ownership and file lists are inaccurate in places (minor)

**Evidence.** Section 15 and the cross-package contract list `NotificationsEditor.tsx` as touched
by UIL, but no section 7 row edits it (it has no loading site). Plan 5.3 puts `settings/keys.tsx`
and `wizard/RuntimeReviewSteps.tsx` under "UIL, then KGD part 2"; the spec does not say UIL leaves
them alone. The `bundle-first-paint.test.ts` order omits the cases RBS part 4, SRC, UIG1 and RBT
also add. Under UIL-D20's fallback, `guard-allow/RBS.json` entries become permanent, because RBS
part 4's specification (its section 13 file list) does not plan to remove the three pulses.

**Fix.** Correct the lists; say "UIL edits neither" for the two KGD files; state that UIL's case is
first and later cases append in merge order; and if UIL-D20 is refused, add the three lines to RBS
part 4's scope in the same decision.

### 20. `routeLoadingLabel` re-implements `navCurrentLabel` (minor)

**Evidence.** `soc/nav.ts` 263 already returns "the label of the navigation element that is
current for `page`" (child by `navDest`, else the top-level row), which gives "Cyber Defence
Center", "Chat" and "Inbox" for the three wrong labels. The casing rule's acronym branch matches no
current navigation label.

**Fix.** `routeLoadingLabel = (p) => sentenceInSentence(navCurrentLabel(p) ?? navLabel(p))`, reusing
the existing `inSentence` helper the DataTable label uses if it can be shared, to spend fewer entry
bytes against the 300 B allowance.

### 21. `PageBodyFrame` copies tile labels as literals (minor)

**Evidence.** Section 7.1 passes `tiles={...the strip labels}` per page "exactly as the loaded page
shows them"; nothing ties the two lists, so a later rename leaves a frame that differs from the page
it stands for.

**Fix.** Each page exports its strip label array, used by both the loaded strip and the frame, and
F11 asserts the frame's labels equal the loaded strip's.

### 22. The measurement script takes a password on the command line (minor)

**Evidence.** UIL-D22 makes `--password` a required argument, which leaks into process listings and
shell history; MEASURE.md is not told to omit the address and account.

**Fix.** Read the password from an environment variable (the script fails without it), and state
that MEASURE.md and AS-BUILT.md record neither the address nor the account.

### 23. The entry fallbacks drop part of the contract without saying what replaces it (minor)

**Evidence.** Section 12's second fallback removes the route clock, which UIL-D6, L3 and the
cross-package contract (`startedAt={routeStartedAt(...)}`) depend on; plan 5.5's fallback is "one
archetype for every page". The estimate omits the `CircleDashed` import in `AppShell.tsx` and the
Wizard's new `startedAt` state, both in the entry.

**Fix.** Say what L3 becomes without the clock (each loader holds from its own mount) and that the
cross-package contract then degrades to a no-op `routeStartedAt`; count both entry additions.

### 24. `Stagger` gains a prop for its only caller (minor)

**Evidence.** `Overview.tsx` 4536 is the only `Stagger` caller; UIL-D16 adds `animate` so that caller
can pass `false`.

**Fix.** Drop `Stagger` from Overview (keep its wrapper element and classes) and leave `Stagger`
unchanged, or delete it if the catalogue does not list it.

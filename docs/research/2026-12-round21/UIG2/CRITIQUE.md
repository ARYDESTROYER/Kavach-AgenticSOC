# R21-UIG2 critique: panels, headers, phone layout, time and zone

Independent critique of the UIG2 SPEC, checked against the Console at `dfbcd6bf`, the round plan
(PLAN sections 3, 4, 5.2 to 5.11), the research note UIX, the UIL, UIG1, SRC, KGD, RBS and FIX
specifications, AGENTS.md and the Round 14 and Round 19 records. File references are
repository-relative; line numbers are those at `dfbcd6bf`.

**Verdict: revise before building.** 7 major and 24 minor items. The research corrections in
section 2 mostly hold (Promote filled, the Demo chip, the keyboard buttons' names, the cadence
states, the 31-character cut, `offsetLabel(0)`, the report's own overflow, the 36px picker, the
Overview's private collapse, `fmtTokens`, the eleven full sections and the release pill's missing
channel all check out). The majors are a new accessibility gap, test and call-site breakage the
file and test lists do not cover, one false premise about the code, one unanswered cross-package
request, and a Settings redesign whose reach and authority are under-specified. No
non-negotiable is violated: the package stays presentation only (#1 to #12 hold as section 7
says), adds no dependency and keeps every source value a text node.

---

## Major

### 1. "Live off" breaks label in name (WCAG 2.5.3), the gap the spec fixes on the release pill

* **Evidence.** UIG2-D9 and 5.6 change the visible trigger word to **Live off** and keep the
  accessible name "Auto-refresh interval: Off" (`webui/src/soc/components/TimeRangePicker.tsx`
  153 to 154 for the trigger words, 859 for `aria-label={`Auto-refresh interval: ${refreshLabel}`}`).
  "Live off" is not contained in "Auto-refresh interval: Off", so speech input users saying
  "click Live off" miss it. The UI standard's Page data controls rule says a trigger's name "starts
  with the words on the trigger and then says what they are". Today every other cadence word is
  inside its name ("5 sec" in "5 seconds", "1 min" in "1 minute"); this change makes Off the one
  exception.
* **Fix.** Name the trigger from what it shows: `aria-label={`${refreshTriggerLabel}, auto-refresh`}`
  (or "Auto-refresh: Live off"), keep the menu items' words, and add to
  `TimeRangePicker.round21.test.tsx` "the accessible name contains the visible words" for every
  cadence. Update section 9 and 12.3 (the name moves) and the overview and Logs tests that query
  `/Auto-refresh interval/` (`overview.render.test.tsx` 268, `overview.commandcenter.test.tsx` 142,
  `overview.inventory.test.tsx` 252, `LogsExplorer.test.tsx` 386, `TimeRangePicker.round19.test.tsx`
  110 and 115).

### 2. `offsetLabel(0)` = "UTC" fails tests the spec does not list, in CI's own zone

* **Evidence.** Non-`tz` test files run in the host zone (`webui/vitest.config.ts` comment at line
  30: only `*.tz.test.*` pin a zone); CI and this sandbox run at offset zero. These assertions
  expect a signed offset for the local zone and fail once offset zero prints "UTC":
  `soc/components/__tests__/TimeRangePicker.round19.test.tsx` 218 (`\(UTC[+-]\d+...\)`) and 346
  (`/^\d\d:\d\d UTC[+-]\d+/`), `soc/components/__tests__/CustomizationSection.appearance.round19.test.tsx`
  108 and 110 (`/UTC[+-]\d/`), `soc/__tests__/appearance.test.tsx` 95 (`/2026, \d\d:\d\d UTC[+-]\d/`).
  None is in 12.2, and 12.3 says any other failing assertion "is a defect to fix, not a pin to
  move", which would send the builder after the wrong cause. D2 also reverses a Round 19 rule
  without naming it: `webui/src/lib/time.ts` 117 to 120 ("so a local reading is never mistaken for
  UTC").
* **Fix.** Add the five assertions to 12.2 and 12.3 with the new pattern (`UTC([+-]\d+(:\d\d)?)?`),
  and move their offset-specific cases into a `*.tz.test.ts` that pins Europe/London in January and
  Asia/Kolkata, so they test both shapes on any host. In D2, cite the Round 19 rule it replaces and
  why (one spelling beats the sign) so REC can record the reversal.

### 3. Entity investigation always has a page header: the embedded help tip would duplicate it

* **Evidence.** 6.5 says "Embedded under Workspace (no page header), the same text is a help tip
  in the New investigation panel's title row." The only render of `Investigate` is
  `webui/src/soc/pages/Workspace.tsx` 81 (`<Investigate embedded ...>`), under Workspace's own
  `PageHeader` at 58 to 60 with the same help sentence (the `investigate` route renders Workspace,
  `webui/src/soc/registry.tsx` 720). Investigate's standalone header branch
  (`webui/src/soc/pages/Investigate.tsx` 516 to 522) is never rendered. Building 6.5 as written
  ships two "About ..." help tips with the same text on one page. The 6.10 row for Entity
  investigation describes Workspace's header, a file 4.1 does not list.
* **Fix.** Drop the embedded help tip: removing the idle panel and `INVESTIGATE_STEPS` is the
  whole change (UIX V7 asks only that the explanation live in the help tip, which it already
  does). Optionally add `Workspace.tsx` to 4.1 to import `INVESTIGATE_HELP` instead of repeating
  the sentence, and delete the dead standalone header branch. Rewrite the 6.10 row and 12.1 to
  match.

### 4. UIG1's request for Entity investigation's fact chips is left unanswered

* **Evidence.** UIG1 SPEC section 15 item 2 and its section 1.4 table hand UIG2 a one-line request:
  convert `VerdictBadge`, `RiskBadge` and `ConfidenceBadge` in `Investigate.tsx` (229 to 231 and
  690 to 691) to UIG1's `AiVerdictWord`, `RiskFigure` and `ConfidenceFigure` and lower the fact
  grammar guard's allowance; otherwise UIG1 hands REC a known limitation ("Entity investigation ...
  still show case facts as chips"). The UIG2 SPEC never mentions it, and UIG2-D24 forbids touching
  any allow file, which would block the conversion even if the builder chose it.
* **Fix.** Decide in the SPEC. Recommended: accept, since UIG2 owns the file and merges after
  UIG1: convert the five chips in part 3, shrink UIG1's fact grammar allow entry for
  `Investigate.tsx` (PLAN 5.3 lets later packages shrink allow files; amend D24 to say "adds no
  rule and no allow entry, and may shrink one"), and add a test. If declined, say so and hand REC
  UIG1's limitation sentence.

### 5. Removing `width` breaks call sites and tests outside the owned list

* **Evidence.** 5.8 removes `width` from `SettingsSection`, `SettingsPageSection` and
  `SettingsSectionContextValue`. Call sites that pass it and are not in 4.1:
  `soc/pages/Users.tsx` 344, `soc/pages/Roles.tsx` 367, `soc/pages/Sessions.tsx` 624,
  `soc/pages/AdminSessions.tsx` 148, `soc/pages/settings/health.tsx` 49,
  `soc/pages/settings/detection-rules.tsx` 20, and the context value in `soc/pages/Settings.tsx`
  671. Tests not in 12.2: `soc/__tests__/notifications.test.tsx` 168 to 170 (pins `max-w-[44rem]`),
  `soc/health/__tests__/health.a11y.test.tsx` 30 (passes `width="full"`),
  `soc/__tests__/account.render.test.tsx` 234 and
  `soc/pages/settings/__tests__/primitives.visual-standard.test.tsx` 60 to 66 (pin
  `data-settings-section` as `form` and `full`). Without them `check:types` and the suite fail.
  The spec also does not say what `data-settings-section` (primitives.tsx 232) becomes, nor what
  caps a standalone `SettingsPageSection` page (an old bookmark), which loses its 44rem cap and
  gets no 72rem one.
* **Fix.** Either keep `width?: 'form' | 'full'` as an accepted, ignored, `@deprecated` prop for one
  release (no call-site edits, and the test list shrinks to the pins), or add every file above to
  4.1 and 12.2. State the new `data-settings-section` value (for example `section`) and give
  `SettingsPageSection`'s standalone branch the same 72rem cap.

### 6. The one-width rule widens far more than the five bodies it names

* **Evidence.** Twenty-one form sections (profile, account security, general, models, discounted
  inference, chat assistant, detection, cases, case policy, automation, standup, knowledge,
  runbooks, security, keys, release updates, advanced, all settings, storage, data export, danger)
  go from 704px to 872px at 1440 and up to the cap at 1920. The reach cap in 5.8 covers labelled
  rows and `block width="form"`, but a `block` row without `width` spans the panel
  (`soc/pages/settings/primitives.tsx` block branch, `formContent` only when `width === 'form'`).
  Block rows today in form sections, none with `width="form"`: `settings/case-policy.tsx` 235, 250,
  265 (priority matrix, suppression and analyst policy builders), `settings/detection.tsx` 184 and
  197 (weights, asset criticality editor), `settings/storage.tsx` 304, 319, 329, 391 (Callouts and
  the tier timelines), `settings/cases.tsx` 121 and 152, `pages/Security.tsx` 649 (`MfaSetupCard`
  with its QR code) and the `Account.tsx` blocks. Callouts and section-level prose widen to about
  1,100px at 1920, well past a readable measure. `Security.tsx` and `settings/keys.tsx` belong to
  KGD part 2 and `settings/runbooks.tsx` to RBS part 4 (PLAN 5.3), so fixes there are ownership
  questions the SPEC does not raise. The acceptance check in 11.3 would only find these in part 3's
  measurement, after the code is written.
* **Fix.** Invert the default: a `block` row caps its content at `SETTINGS_ROW_CONTENT_MAX_WIDTH`
  unless it is `bleed` or a new explicit `width="full"` (tables, previews that need room), and
  `Callout` and paragraph children of a section take the same cap. Then list, per form section, the
  blocks that opt into `full`. Add `Security.tsx`, `settings/keys.tsx` (after KGD part 2) and a
  note to RBS part 4 to 4.3 and to the PLAN 5.3 table, and run the 11.3 reach check in part 1 on
  the primitives alone so the default is proven before part 3.

### 7. The Settings width change reverses an operator-approved design and needs the user's answer

* **Evidence.** Section 2 calls the 44rem form cap "by design since Round 14"; it was the
  operator's approved choice: Round 14 SPEC decision C9 ("A, grouped panels") and section 4.9.6
  ("Max width 44 rem (704 px) for form sections; table sections ... take the full content width").
  The open question asks the orchestrator to sign off a 72rem cap, but a user choice cannot be
  reversed by the orchestrator alone, and the SPEC has no branch that stands if the user keeps C9 A
  (PLAN 5.6 asks every SPEC to stand either way).
* **Fix.** Add "If the user keeps the Round 14 form width" as a subsection: keep 44rem form
  sections and fix V13's jitter by giving the section title row ("Ask about this"), the save bar
  and the save note the column width in every section, so the right-hand chrome stops moving while
  the forms keep their approved measure. Build the width change as its own commit in part 3 so it
  can be dropped without touching the rest, and record the reversal (or its rejection) for REC.

---

## Minor

### 8. An empty other-zone line leaves empty tooltips and titles

`otherZoneText` returning `''` (5.2) leaves `TimeText kind="event" detail`
(`soc/components/audit/AuditInspector.tsx` 722) with a focusable trigger and an empty tooltip,
since `full` is only set for `relative` and `clock` (`soc/components/TimeText.tsx` 61, 85). It also
leaves a trailing newline in the row title of `soc/components/logs/EventTable.tsx` 249 and an empty
`title` in `soc/components/logs/EventSheet.tsx` 350. **Fix:** in `TimeText`, render no tooltip (and
no tab stop) when both lines are empty, or always show the full instant first; build the two titles
from the non-empty parts only; add a test for each.

### 9. "Live off" may not fit the fixed cadence trigger

The trigger is `w-28` (112px) with `px-2`, a 14px timer, a 6px gap, an 8px gap and a 16px chevron
(`TimeRangePicker.tsx` 863, `webui/src/ui/select.tsx` 18 and 33), leaving about 52px for words; "Live
off" at 14px is about 46 to 50px and `[&>span]:line-clamp-1` would cut it under a wider font or 200%
text zoom. **Fix:** measure it in 11.3, and if needed widen to `w-32` and record the header
geometry change on Overview and Logs.

### 10. Two `formatStamp`s and three ways to say "when this was read"

`TimeRangePicker.tsx` 503 already exports `formatStamp(ms, zone)` ("14:35 UTC+5:30", no seconds,
Overview's last-refreshed stamp at 897). The new `lib/time` `formatStamp` has another shape. Metrics,
Cost, Team and Effectiveness say "Updated 4m ago" (`soc/pages/analytics-shared.tsx` 366 to 373) and
Standup "Generated 4m ago". The density table calls the stamp "when a reading was taken", which
describes all of them, so after UIG2 the Console has three freshness grammars, not one. **Fix:**
rename the picker's helper (or make it call the new one), and state in 6.9 which freshness lines are
Relative and which are Stamp and why (Health's seconds matter), so "one format per density" is
true as written.

### 11. The stamp's screen reader rule has no predicate

5.3 says `TimeText kind="stamp"` adds the hidden full instant "when the visible text is the time of
day only", but `formatStamp` returns a string and nothing tells `TimeText` which form it took.
**Fix:** export `isStampClock(value, { zone, now })` (or return `{ text, clockOnly }`) and test the
midnight boundary.

### 12. The run line keys on `finished_at`, not on the run's state

5.11 prints "Started ..." whenever `finished_at` is missing. A failed or interrupted run can lack
`finished_at` (`webui/src/lib/types-hunts.ts` 323 to 327 and 352 to 357 allow it), and would then
read as if it were still running; a failed run that did finish reads "Ran ...". **Fix:** use
`state === 'running'` for "Started", and for `failed` print "Stopped ..." (or keep "Ran" and say so
in the copy table).

### 13. Lead headings stay level with their panel

Report panels become `h3` (6.1), but each lead's entity heading is also `h3`
(`soc/hunts/LeadCard.tsx` 271, `headingLevel = 3`). **Fix:** pass `headingLevel={4}` from the
report's Leads panel and pin it in `panels.round21.test.tsx`.

### 14. The Leads tab panel repeats its count and puts a disclosure in its title row

The selection bar shows "{n} leads" when nothing is selected (`soc/hunts/LeadsTab.tsx` near 720)
while the new panel shows `count={rows.length}`; the **Keyboard** `<details>` expands its list
inline inside the panel's title-row actions. The same help is **Shortcuts** on Logs and Audit.
**Fix:** drop the "{n} leads" span when the panel counts, move the keyboard list into a popover or
under the title row, and use one word for the concept ("Shortcuts") across the three pages.

### 15. Hunts breaks H5 and D10 on its own Schedule tab

The Schedule tab's sticky bar repeats **Run now** and **Turn on** / **Turn on again**
(`soc/hunts/ScheduleTab.tsx` 342 to 367), which the header also shows (H5), and prints "Demo mode:
these reports cannot be changed." (329) under the page's `DemoNotice` (D10). The Leads tab's bulk
grade buttons keep `title={DEMO_DISABLED_REASON}` (`LeadsTab.tsx` 707, 1098) while 6.1 removes the
lead actions' titles. **Fix:** on the Schedule tab let the header carry the run and turn-on actions
(or hide the header action there), drop the Demo sentence from the bar, and remove the remaining
Demo titles, or record these as stated exceptions.

### 16. The chart's explanation does not fit a Panel title

`VolumeChart`'s heading wraps its title in an `ExplainTrigger`
(`soc/components/logs/explorer/VolumeChart.tsx` 211 to 213), but `Panel` only renders a string
title (`webui/src/design-system/panel.tsx` 108). Built literally, 5.9 loses the chart's explanation,
a Round 16 "every number explainable" path. **Fix:** pass `titleId="logs-volume-title"`, keep the
title text plain, and move the explanation to the panel's `count` with `countExplain` (the total)
or to `aside`.

### 17. The grammar test would fail on a box the spec leaves alone

`uig2-grammar.test.ts` bans a bordered `bg-card` box in `soc/components/logs/explorer/*.tsx`, but
the source strip's **Queries sent** list is one (`SourceStrip.tsx` 170) and 6.2 does not change it.
**Fix:** put that list on the canvas without the box (or in the results panel), or name it as an
exception in the test.

### 18. `shortSourceName`'s cut is described wrongly

The code cuts at `/\s[(:]/` (a space then "(" or ":"), `soc/components/logs/event-columns.tsx`
108 to 111; 5.9 says "the part before the first ' (' or ':'". A builder following the prose would
start cutting "Splunk:HEC" style names. **Fix:** say "keeps its regular expression, drops the
32-character cut" and pin a name with a bare colon.

### 19. The measured Source column needs a real font and an injectable measure

`measureCellText` measures at a fixed 12px, but cells use `text-xs` (0.75rem), which follows the
viewer's root font size. In tests the canvas stub's `measureText` returns width 0
(`webui/src/test/setup.ts` 148 to 155), so "the Source column width follows the strip's names"
cannot pass without injection. "The table never scrolls sideways" (D16) contradicts "never less
than 132" once a person adds field columns (160px each). **Fix:** read the font from a rendered cell
(`getComputedStyle`), inject the measure in the explorer test, and reword D16 to "never forces a
scroll that the other columns do not already force".

### 20. The phone collapse reaches strips the SPEC does not list, and misses some it names

The dashboard strip and lifecycle widgets, Metrics' `StripPanel`, Agent effectiveness and Jobs
compose `KpiTileGrid` directly (`soc/dashboard/widgets/strip.tsx` 614 to 626, `lifecycle.tsx` 171,
`soc/pages/analytics-shared.tsx` 274 to 301, `AgentOperationalOutcomes.tsx` 399, `BatchJobs.tsx`
578), so the two dashboard opt-outs in 6.12 are no-ops. Meanwhile strips that do collapse are not
named or measured: Cost (seven tiles, `Cost.tsx` 955), Team activity (five, `TeamActivity.tsx`
461) and the source page (six, `soc/sources/page/OverviewTab.tsx` 405, owned by SRC). The wrapper
also leaves open where `className` and `data-testid` go, and the toggle's
`data-kpi-strip-more` differs from the Overview's `data-testid="kpi-strip-more"`. UIL's route frame
draws a 13.25rem phone strip, which matches a collapsed strip, so phone CLS should improve, but 11.3
does not measure CLS at 390px. **Fix:** enumerate every strip over four tiles with its decision,
drop the two no-op opt-outs (and their files from 6.12), tell SRC its source page strip collapses,
keep `className` and `data-testid` on the panel, align the two toggles' markers, put the shared
words in a tiny module so Overview does not import `KpiStrip`, and add 390px first-load CLS for
Cases, Standup, Metrics, Cost and Team to 11.3.

### 21. The release pill needs a branch for "declined", and its fallback is not 0 B

The pill change reverses the AGENTS.md release identity sentence, and the SPEC has no path if the
orchestrator or user declines it. The 0 B fallback (UIG2-D25) still changes the accessible name,
which costs bytes in the entry. "·" in an `aria-label` is read as "dot" or skipped depending on the
reader. **Fix:** add "If declined: keep the version and the 360px rule, and only add the channel to
the name"; count the name change in both budgets; use a comma in the name ("Agentic SOC v0.2.1,
Testing, Pre-release integration build").

### 22. The 72rem cap sits on a padded column

The active column carries `lg:pl-8` (`soc/pages/Settings.tsx` 925); a `max-w-[72rem]` on it gives
sections 1,120px, not the 1,152px 6.14 and the docs promise. **Fix:** cap an inner wrapper, or
state 1,120px.

### 23. The Hunts state's tone is unspecified against UIG1's vocabulary

6.1 keeps the state's words and moves it to a bare `StatusDot`, but `headerState` still returns
`success` for On and `info` for Running. UIG1 makes a system state's healthy default neutral and
colours only exceptions (UIG1 SPEC UIG1-D2). **Fix:** take the tone from UIG1's `system-states.ts`
once merged (On neutral, Running info, Paused warning) and pin it.

### 24. The catch-up zone suffix can break the line's budget

The server keeps the whole line within 160 characters (`soc/chat/starters/CatchUpLine.tsx` 5) and
the start screen holds it in a slot reserved for two lines (`docs/development/ui-standard.md`
1334). A client-side " (America/Argentina/Buenos_Aires)" adds up to about 35 characters.
**Fix:** measure the start screen with the longest IANA name, and fall back to the offset form
("UTC-3") when the line would exceed the budget, or ask the server to count the suffix.

### 25. Models: the summary and its tooltip disagree, and V12's other half stays

The cell would read "1M context" while the **+5** tooltip and name still list `capabilityChips`
labels ("1000K ctx", `soc/components/ModelsCatalog.tsx` 60, 63, 114 to 121). `fmtWindow` rounds
999,500 and up to "1000K". UIX V12 also names the price cell's three lines; it is left as is
without a note. **Fix:** build the tooltip and name from the summary labels, round 999,500 and up to
"1M", and either fix the price cell or record it as a known limitation.

### 26. The Trials panel reverses a stated reason

`soc/runbooks/library/TrialsPanel.tsx` 188 keeps minutes on purpose ("To the minute, so two trials
started on one day read apart"). D5 removes them without answering that, and the runbook
`formatDay` returns `''` for a missing time, giving " by you". **Fix:** say why a day is enough
(rows differ by runbook name and the list orders by start) or keep the time on the desktop column,
and guard the missing value.

### 27. Ownership and order statements need correcting

4.3 says UIL edits `PageHeader.tsx`; UIL's SPEC says it does not. FIX edits `soc/health/**` first
(FIX SPEC ownership row), which 4.3 omits though UIG2 edits `HealthToolbar.tsx`, `AuditGroup.tsx`
and `SubsystemStrip.tsx`. RBS part 4 merges after UIG2 (PLAN 5.4), so its editor headers must follow
H1 to H6 when built, not "align at INT". 4.1 omits the files items 3, 5, 6 and 20 add. **Fix:**
correct 4.3 and 4.4 and complete 4.1.

### 28. The header rules will be false on pages UIG2 does not touch

H2 allows one button "or the freshness stamp"; Standup's header has both a stamp and **Copy
summary** (`soc/pages/Standup.tsx` 461 to 480). The rules go into the UI standard as binding.
**Fix:** state whether a stamp plus one button is allowed, and list the pages that still differ as
recorded exceptions so the standard is true on the day it ships.

### 29. Records text overstates the change

The CHANGELOG line says Baseline, Personas, Models and Knowledge "now sit on the Console's panels";
they already did (UIG2 changes width, chips and empty titles). The What's new line says a lead has
"three controls instead of six"; the new actions are three grade buttons, Promote and More actions,
five tab stops. The docs list misses `docs/administration/customization.md` 62 ("Europe/London,
UTC+0") and `docs/development/ui-standard.md` 515 ("Europe/London (UTC+0)") and 1368 (the catch-up
example). **Fix:** reword both lines and add the three doc places for REC.

### 30. The gate list is short of PLAN 5.10

Section 14 omits `scripts/build_hunt_usecases.py --check` and the new `build_key_guides.py --check`
(present once KGD part 1 merges), both required "every part". **Fix:** add them.

### 31. Small layout and Demo details

* The selected day row's `border-l-2` shifts its content 2px against the others; give every row a
  transparent 2px start border.
* The day list panel is titled **Reports** directly under the **Reports** tab; a title such as
  **By day** says what the list is.
* In Demo every lead menu item is disabled while the **More actions** trigger stays enabled; say
  whether the trigger opens (and test it) or is disabled.
* Personas: the details' indent at 1280px and wider is 20 + 16 + 12 = 48px (`pl-12`), not the
  `sm:pl-11` alone (`soc/pages/Personas.tsx` 101 has an `xl:` variant today).
* Logs on a phone: with `Shortcuts` hidden below 640px and no `actions`, `PageHeader` still renders
  an empty trailing container and its gap; render `menu` only when it shows, or accept and say so.
* 6.2 does not say what `RefreshButton`'s `refreshing` binds to on Logs (UIL L6 needs it); name it.

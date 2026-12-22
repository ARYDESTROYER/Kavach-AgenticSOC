# R21-UIG2: panels, headers, phone layout, time and zone

Package R21-UIG2 of Agentic SOC Round 21, version 0.2.2 Testing candidate. Specification for the
builder. Sources: the round plan (PLAN sections 3, 4, 5.2 R21-UIG2, 5.3, 5.4, 5.5, 5.6, 5.10), the
research note UIX (work packages WP-U3 without the Source page, WP-U4 without the Source page,
and WP-U5; findings V3, V4, V5, V7, V8, V9, V11, V12, V13, V14, V16, V17), the UIL, UIG1, FIX, KGD,
SRC and RBS specifications, the Round 14 and Round 19 records, and the Console code at `dfbcd6bf`
(`origin/Testing`). Every code claim below was read in that tree; every Demo claim was read from
the research screenshots of the seeded Demo, taken without changing any setting.

Revised after an independent critique (`CRITIQUE.md` beside this file): section 17 gives each of
its 31 items a resolution. The revision also found two more items the critique did not raise
(the Round 14 dashed **New dashboard** tile is an operator choice too, and the read-only Runbooks
menu holds one item); both are in section 17.

Decisions are numbered UIG2-D1 onwards. Words in **bold** are Console copy, exactly as shipped.
Line numbers are those at `dfbcd6bf`; FIX, UIL, KGD part 2, SRC part 2 and UIG1 merge first and
move them, so the builder locates each place by the named function or element, not by the number.

---

## 0. Summary

The Console's grammar is mostly in place. What still reads uneven on the pages this package owns:

1. **Hunts** is not on panels: a bordered day list, every lead a bordered card with up to six
   buttons, bordered source chips, a bordered methods list, a bordered "running" box, a "Demo"
   chip beside the title on top of the Demo line, and Run now and Turn on twice on the Schedule
   tab.
2. **Logs** mixes grammars: the table in its own bordered box, the sidebar, chart and entity band
   flat on the canvas, every source name cut to about 18 characters in the table and to 12rem in
   the source strip, an icon-only keyboard button, a hand-rolled refresh icon and a title 2px
   lower than every other page.
3. **Times** use two spellings for one offset ("UTC" and "UTC+0"), Health prints its freshness
   stamp in the raw event form ("Checked 2026-12-22 18:50:13 UTC+0"), and the chat catch-up line
   names no zone ("Since 10:48").
4. **Headers** differ page to page: Runbooks shows an overflow alone that drops to its own line
   on a phone, Inbox puts Preferences where a primary action goes, Logs and Audit end on an
   unlabelled keyboard icon, and the cadence trigger reads a bare **Off**.
5. **Phones**: only the Overview collapses its KPI strip (Cases and Cost show seven tiles,
   Standup and Metrics six), and the release pill takes a quarter of a 390px bar.
6. **Settings**: at 1440px "Ask about this", the save bar and the save note sit at 704px in a
   form section and at 872px in a table section, so the section's chrome jumps as you change
   section. The 704px form measure itself is the operator's Round 14 choice (C9 A) and stays
   unless the user approves one width (15.1).
7. Smaller items: the Baseline policy at half width, Entity investigation's explainer panel and
   its case facts as chips (UIG1's request), Personas' bordered icon chips, Models' capability
   chips on three lines with "1000K ctx", and Knowledge's "Nothing here yet".

UIG2 fixes these in the Console only. No backend, wire, storage, configuration, audit or
realtime change; no model call; no new dependency; at most 80 B in the entry chunk (only the
release pill's classes and accessible name reach it).

---

## 1. Scope and non-scope

**User ask served:** item 4, "UI UX standardization and more aesthetic, clean and appealing to
the eye as usual please" (the panels, headers, phone and time parts; loading belongs to UIL, the
fact grammar to UIG1, sources and marks to SRC).

**Plan decisions followed:** D10 (UIL ships first and alone; its loading rules L1 to L12 bind
every later package), D11 (UIG1's fact grammar: state facts as glyph and words), D17 (Browse
connectors is SRC's), D20 (0.2.2 Testing candidate). PLAN 5.2 R21-UIG2, 5.3 (ownership), 5.4
(wave 2, merge position after UIG1), 5.5 (UIG2 at most 80 B in the entry).

**In scope**

* WP-U3 without the Source page: Hunts (reports, report view, lead card, leads, schedule) on
  panels; the Logs explorer modules on panels with whole source names; Baseline policy placement;
  Entity investigation's explainer panel removed and its case facts in UIG1's words (UIG1 SPEC
  section 15 item 2); Personas and Models rows; Knowledge's empty titles.
* WP-U4 without the Source page: one zone spelling; one instant format per density on Health,
  Hunts and the chat start screen (and the Audit scope line, which the spelling change rewords);
  one freshness grammar rule (6.9).
* WP-U5: header action slot rules (Runbooks, Hunts, Inbox, Logs, Audit, Team activity); the
  cadence trigger's off word and its accessible name; the keyboard button labelled (Logs, Audit,
  the Hunts Leads tab); one Demo indicator per page; `KpiStrip` owning the phone collapse; the
  release pill collapsing below a 30rem (480px) bar; one right edge for every Settings section's
  chrome (PLAN 5.2's "one Settings content width", read as the chrome's width until the user
  answers 15.1).

**Not in scope**

* The Source page header, its status panel and its chart times (UIX V5 and V10): SRC part 2.
  The Source page's KPI strip collapses on phones through `KpiStrip` with no SRC edit (4.4).
* Loading states, the route fallback, `LoadingNumeral`, `RefreshButton` spin rules, text-only
  "Loading" strings and the 8 pulsing rows of the Logs first load: UIL. UIG2 keeps whatever UIL
  merged and never reintroduces a pattern UIL removed.
* Chips against words for case facts on Cases, Standup and Case Manager, `StatusDot` vocabulary,
  the Case Manager severity rail: UIG1. (UIG2 converts only Entity investigation, at UIG1's
  request.)
* The Overview's own strip and its "times in UTC" footnotes (the Overview, Metrics, rule sheet
  and Effectiveness captions name the zone the server buckets in, which is UTC by design and true;
  they are not a spelling defect).
* Moving the Baseline policy into Settings (UIG2-D17, ROADMAP).
* The chat starter cards' own "since 10:48" text (server-written in the operator zone; UIG2-D4).
* The library's Trials panel start time: it stays to the minute (UIG2-D5, withdrawn).
* The Models price cell (UIX V12, second half): its up to three lines carry the list, cache and
  batch rates, each a separate rate the Cost page and the ledger use; folding them would hide a
  rate. Kept on purpose and recorded in the as-built note.
* The Settings form measure of 44rem and the Dashboards dashed **New dashboard** tile: both are
  the operator's Round 14 choices (C9 A and C2) and change only if the user approves (15.1, 15.2).
* Headers of pages UIG2 does not own that differ from H1 to H6: recorded as exceptions in 6.10.
* `data-tour` anchors: TOUR part 2.

---

## 2. Corrections to the research

Each UIX claim this package relies on was checked in the code.

| Claim (UIX) | Truth at `dfbcd6bf` |
|---|---|
| V3: Hunts leads have "3 outline buttons plus 3 text grade buttons" | Holds in effect. In code Promote is the filled `default` variant (`LeadActions.tsx` desktop branch, `variant={i.key === "promote" ? "default" : "outline"}`); in the Demo it is disabled, and a disabled primary renders neutral, so it reads as an outline. |
| V3: a "Demo" badge beside the title | Holds: `headerState()` in `HuntsPage.tsx` returns chip `Demo` when Demo is on, rendered as an outline `Badge` in the header's `controls`. |
| V4: "an unlabelled keyboard icon" (Logs, Audit) | Partly wrong. Both have an accessible name ("Keyboard shortcuts", through `IconButton label` on Logs and `aria-label` on Audit) and a tooltip. What they lack is a visible word. |
| V4: "the live control reads Off where Overview reads Live" | Wrong as a naming conflict. It is the same `TimeRangePicker` cadence trigger in two states: Overview's default cadence is `live` (`Overview.tsx`, `useState<RefreshValue>('live')`), Logs' is `off` (`LogsExplorer.tsx`). The defect is that a bare **Off** does not say what is off (UIG2-D9). |
| V4: "the source column truncates every name" | Holds, two causes: `shortSourceName` cuts a name to 31 characters plus an ellipsis (`event-columns.tsx` line 111), and the Source column is a fixed 132px at 12px text with a 16px mark and 24px of padding, about 86px of text. The source strip caps each name at `max-w-[12rem]` (`SourceStrip.tsx` lines 107, 114). |
| V5: "UTC" and "UTC+0" both appear for the same zone | Holds. `offsetLabel(0)` returns "UTC+0" (`lib/time.ts` line 129) for a local zone at offset zero, while the UTC preference prints "UTC" (`zoneLabel`, line 122). They name the same offset. The "+0" is a Round 19 UI foundations rule (the `zoneLabel` doc comment, lines 117 to 120: the device offset "so a local reading is never mistaken for UTC"); UIG2-D2 reverses it on purpose. |
| V5: Health "Checked 2026-12-22 18:50:13 UTC+0" | Holds: `HealthToolbar.tsx` lines 48 and 65 use `TimeText kind="event"`, the raw event form, in a sentence. HEALTH SPEC critique item 30 asked only for a zone on "Checked 10:42:05". |
| V5: Overview footnote "times in UTC" | True and correct: the trend buckets are UTC days. Not a defect (section 1). |
| V7: "Runbooks and Hunts show only a ... overflow on the right" | Partly wrong. Runbooks shows only its overflow when `canWrite` is false (Demo, or a reader without `runbooks:manage`); with it, New runbook sits beside it. In the read-only branch the overflow holds a single item (**Export all as Markdown**). The Hunts page header has no overflow: the "..." in the screenshot is the report's own **More actions for this report** menu in the report header (`ReportView.tsx` `DownloadMenu`). |
| V7: Dashboards duplicates New dashboard as a dashed tile | Holds, and both are the operator's binding Round 14 choice C2 (Round 14 SPEC section 2.1 C2 and section 2.2 rules 8 and 10: "a 'Yours' section with personal boards and a dashed 'New dashboard' tile"; the header's "New dashboard (outline button with a Plus glyph)"). UIG2-D22 keeps them unless the user approves (15.2). |
| V7: Entity investigation explains itself in a panel | Holds. Also found: `Investigate` renders only embedded, under Workspace's own `PageHeader`, which already carries the same help sentence (`Workspace.tsx` 58 to 60 and 81; the `investigate` route renders Workspace, `registry.tsx` 720). The standalone header branch (`Investigate.tsx` 516 to 522) is rendered only by tests. |
| V7: Logs and Team activity titles sit 2px lower | Holds; cause found: both render `TimeRangePicker` at its default size (36px, `triggerH` `h-9`), so the 32px title row grows to 36px and the title centres 2px lower. Every other page passes `size="sm"`. |
| V8: phone KPI strips differ | Holds. The Overview's collapse is its own (`Overview.tsx` `PHONE_KPI_COUNT = 4`, a `Stagger` grid, not the shared `KpiStrip`); `KpiStrip.tsx` has no collapse. The dashboard widgets, Metrics' `StripPanel` modules, Agent effectiveness and Jobs compose `KpiTileGrid` directly, not `KpiStrip` (6.12). |
| V12: "1000K ctx" | Holds: `fmtTokens` (`lib/format.ts` line 121) never reaches millions. The price cell's three lines are kept (section 1). |
| V13: Settings 704px against 872px | Holds. The 44rem form cap is the operator's approved Round 14 choice C9 A (Round 14 SPEC section 2.1 C9 and section 4.9.6, "Max width 44 rem (704 px) for form sections"), not only a design note; eleven sections are `width: 'full'` (four of them, notifications, customization, appearance and demo, are not tables). UIG2-D13 keeps the measure and fixes the moving chrome; one width is 15.1. |
| V16: the release pill takes about a quarter of a 390px bar | Holds. The pill already drops "· Testing" below a 360px viewport (`min-[360px]:inline`); at 390px it shows both. Also found: its accessible name ("Agentic SOC v0.2.1, Pre-release integration build") does not contain the visible word "Testing", a WCAG 2.5.3 gap UIG2-D12 closes. |
| V17: "Since 10:48" names no zone | Holds; cause: the label is written by the server in the operator zone (`chat_starters.py` `since_label`, `chat_starter_text.format_since`), and `ChatStartersInfo.timezone` already carries that zone's IANA name. The server keeps the whole line within 160 characters (`CATCHUP_LINE_MAX_CHARS`). |
| Finding not in UIX | Logs' refresh is a hand-rolled `IconButton` with `RefreshCw` (`LogsExplorer.tsx` header), not the `RefreshButton` the UI standard requires. |
| Finding not in UIX | `TimeRangePicker.tsx` 503 already exports a `formatStamp(ms, zone)` (no seconds) for the Overview's last-refreshed stamp; UIG2-D3 moves it into `@/lib/time` so one function exists. |
| Finding not in UIX | The trial list prints a trial's start to the minute on purpose (`TrialsPanel.tsx` 188, "To the minute, so two trials started on one day read apart"). That is the record density, not a defect; UIG2-D5 is withdrawn. |

---

## 3. Decisions

| Id | Decision |
|---|---|
| UIG2-D1 | Presentation only. No backend, API, wire field, storage, configuration key, audit action or realtime frame changes. `api-types.gen.ts` does not move. |
| UIG2-D2 | **One zone spelling.** An offset of zero prints **UTC** for every viewer, the local preference included: `offsetLabel(0)` returns `UTC`. "UTC+0" never prints again. A local zone off zero keeps its offset ("UTC+1", "UTC+5:30"); a local zone at zero in winter and one hour ahead in summer reads "UTC" then "UTC+1", which is true. This reverses the Round 19 UI foundations rule written in `zoneLabel`'s doc comment (the device offset "so a local reading is never mistaken for UTC"). Reason: at offset zero a local reading is UTC at that instant, and one spelling for one offset reads better than a sign that adds nothing; the viewer's choice stays visible where it is named (the Appearance help, the custom range line "Times in Europe/London (UTC)", the tooltip's "In local time (Europe/London): ..."). `otherZoneText` is unchanged: it always names the other zone, so a tooltip is never empty. REC records the reversal. |
| UIG2-D3 | **One instant format per density** (the table in 6.9). A new density, the **stamp** ("when this reading was taken"), prints the time of day and the zone when the instant is today in the viewer's zone ("18:50:13 UTC", seconds unless the caller turns them off), else the record form ("21 Dec 2026, 18:50 UTC"). It is `formatStamp` in `@/lib/time`, a `TimeText` kind and `useTimeFormat().stamp`; `stampIsClock` says which form was printed. The picker's own `formatStamp(ms, zone)` export retires; the Overview's last-refreshed stamp calls the lib function with `seconds: false` and prints exactly what it prints today. |
| UIG2-D4 | A time written in an operator zone (the SLA policy's zone or the review's zone) names that zone in parentheses after it, as the Hunts page already does ("06:00 (UTC)", "06:00 (Europe/London)"); a time in the viewer's zone prints its offset label without parentheses ("06:00 UTC+1"). The chat catch-up line follows the first rule: **Since 10:48 (UTC):**. The client counts the suffix against the server's 160-character budget and, as the server does, drops clauses from the end until the line fits (one clause always fits). Converting the catch-up label and the starter cards to the viewer's zone needs the server's card text to move too; that is a ROADMAP item. |
| UIG2-D5 | **Withdrawn** (critique item 26). The library's Trials panel keeps a trial's start to the minute (the record density, which after UIG2-D2 reads "4 Dec 2026, 18:44 UTC"), honouring its stated reason; the trial views print days because they count days ("Day 18 of at least 14"). UIG2 does not edit `TrialsPanel.tsx`. |
| UIG2-D6 | A daily event review report says when it ran once, with the zone once, keyed on the run's state: **Started 22 Dec 2026, 06:00 UTC** while it runs; **Ran 22 Dec 2026, 06:00 UTC** when it finished under a minute after starting, **Ran 22 Dec 2026, 06:00 to 06:14 UTC** otherwise; **Stopped** in place of **Ran** for a failed run; **Started 22 Dec 2026, 06:00 UTC, end not recorded** for a run that is not running and has no end. |
| UIG2-D7 | **Header action slots** H1 to H6 (6.10). `PageHeader` gains one slot, `menu`, for a page's secondary actions; `actions` holds at most one button, optionally after a freshness stamp or release line. |
| UIG2-D8 | The keyboard button becomes a ghost button with a visible word, **Shortcuts**, in the `menu` slot of Logs and Audit, passed only from 640px (a phone has no keyboard and draws no empty slot). The Hunts Leads tab's **Keyboard** disclosure becomes the same **Shortcuts** word, as a ghost button opening a popover. It is not moved to the command palette: the palette has no page-scoped actions today, and adding them is a palette change outside this package. |
| UIG2-D9 | The cadence trigger reads **Live off** when no auto-refresh runs, on every page; the menu item keeps **Off**, and **Live** and the intervals are unchanged. The trigger's accessible name starts with its visible words, then says what they are (WCAG 2.5.3, the UI standard's Page data controls rule): **Live off, auto-refresh**, **Live, auto-refresh**, **5 sec, auto-refresh every 5 seconds**, **30 sec, auto-refresh every 30 seconds**, **1 min, auto-refresh every minute**, **5 min, auto-refresh every 5 minutes**. |
| UIG2-D10 | **One Demo indicator per page**: the top bar chip (global) and at most one `DemoNotice` on the page, plus one in a sheet that covers the page's notice. The Hunts header's "Demo" chip goes, the Schedule tab's save bar drops its Demo sentence, and the Hunts lead, bulk grade and suppression buttons drop their native Demo `title`s (the page's notice explains). |
| UIG2-D11 | **`KpiStrip` owns the phone collapse.** Below 640px a strip of more than four tiles shows its first four and **Show all figures (n)**; the strip opens itself when a hidden tile is pressed. The one opt-out is the Health subsystem strip (`phoneCollapse={false}`: a status strip must never hide a failing part). Every strip and its decision is in 6.12. The Overview keeps its own strip but takes the words, the count and the hide class from one small shared module (`kpi-strip-phone.ts`), so the two never differ. |
| UIG2-D12 | **The release pill** below a 30rem (480px) top bar shows the channel word alone (**Testing** or **Stable**); from 30rem, **v0.2.1 · Testing** as today. Its accessible name gains the channel, with commas ("Agentic SOC v0.2.1, Testing, Pre-release integration build"), so the visible word is always in the name. The width follows the top bar container (`@container/topbar`), like every other bar tier. AGENTS.md and the UI standard are amended ("the shell shows vX.Y.Z · Testing\|Stable, and on a bar under 30rem the channel word, with the version in the popover and the accessible name"). Rationale: on a phone the channel is the operational fact (is this a test build); the version is one tap away and is read aloud. PLAN 5.2 and 5.5 plan this change; if the orchestrator or the user declines it at sign-off, 15.3 applies. |
| UIG2-D13 | **One right edge for every Settings section's chrome.** The section title row (the `h2`, its help tip, **Ask about this** and the section's actions), the view-only notice, the grants-unknown notice, the sticky save bar and the save note take the active column's full width in every section. The settings themselves keep the operator's Round 14 measure (C9 A): a form section's groups are capped at 44rem (704px), a table section's span the column. So at 1440px "Ask about this" and the save bar end at the same 872px edge in every section, and form panels end at 704px as approved. One width for every section's content is 15.1, built only if the user approves. |
| UIG2-D14 | **Hunts on panels.** The day list is a panel; the report header stays on the canvas as the record's header; sources, leads, methods, random review and data problems are panels; leads are rows divided by hairlines; a lead's actions are the **Grade** rail, **Promote** and a **More actions** menu (Investigate, Mark benign). The phone keeps its one **Actions** menu. In Demo every lead control is disabled, the **More actions** trigger included. |
| UIG2-D15 | **Logs on panels.** The query bar and source strip stay on the canvas as the page's control band (they scope everything below, as a filter bar does); the Fields sidebar, the entity band, the chart and the results are panels; the event table sits flush in the results panel; the strip's **Queries sent** list takes the muted code surface (no border, no card fill). |
| UIG2-D16 | **Whole source names.** The strip shows each name whole (no 12rem cap). The table's Source column fits the longest short name of the searched sources, between 132px and 224px, within the room the other visible columns and the Message minimum leave: it never forces a sideways scroll that the other columns do not already force, and when they do (a person added field columns) it stays at 132px. A name still too long truncates with its whole name in the cell title. `shortSourceName` keeps its regular expression (`/\s[(:]/`: a space, then "(" or ":") and drops only its 32-character cut. |
| UIG2-D17 | The Baseline policy stays on the Baseline page, full width (no new Settings section and no second save path); moving it to Settings is a ROADMAP item. |
| UIG2-D18 | Entity investigation's idle "How an investigation works" panel and `INVESTIGATE_STEPS` go. No new help tip: the page renders under Workspace's `PageHeader`, whose help tip already holds the same two sentences. The standalone header branch stays (tests render the page standalone). |
| UIG2-D19 | Personas rows lose their bordered icon chips and the icon in every value badge. Models' capability cell is one line ("1M context, 128K out" and a **+5** button whose name and tooltip use the same summary labels); the price cell is unchanged (section 1). |
| UIG2-D20 | Knowledge's two corpus lists name the outcome when empty: **No threat-intel notes yet** (`first-use`) and **No resolved cases indexed yet** (`no-data`). |
| UIG2-D21 | Header controls are 32px on every page: Logs and Team activity pass `size="sm"` to `TimeRangePicker`, so their titles sit at 89px like every other page. |
| UIG2-D22 | **Dashboards keeps the operator's Round 14 C2 design**: the outline header **New dashboard** and the dashed tile at the end of **Yours** (a recorded exception to H2 and H5). The one change: at the 24-board limit the disabled header button loses its native `title` (the tile already shows the limit sentence; the UI standard allows no native title). Removing the tile and filling the header button is 15.2, built only if the user approves. |
| UIG2-D23 | Inbox: **Preferences** moves from `actions` to the `menu` slot as a ghost button. |
| UIG2-D24 | UIG2's grammar checks live in a package-owned test file (`soc/__tests__/uig2-grammar.test.ts`). UIG2 adds no rule to the shared guards (UIL owns them this round, PLAN 5.3) and no allow entry; it may shrink an allow entry, which PLAN 5.3 permits, and does so once: it deletes the `soc/pages/Investigate.tsx` entry from UIG1's fact grammar `ALLOWED` (UIG2-D26). |
| UIG2-D25 | Entry chunk: at most 80 B over UIG1's merged, measured entry, all of it the release pill (its classes and the channel in its accessible name). Fallback if over: keep today's viewport classes (the 360px rule) and change only the accessible name (about 20 B). |
| UIG2-D26 | **Entity investigation's case facts in UIG1's words** (UIG1 SPEC section 15 item 2): the result card's `VerdictBadge`, `RiskBadge` and `ConfidenceBadge` and the recent rows' `VerdictBadge` and `RiskBadge` become `AiVerdictWord labelled={false}`, `RiskFigure` and `ConfidenceFigure suffix=" confidence"`; `CaseStatus` stays. Built in part 3, after UIG1 has merged. |
| UIG2-D27 | **Hunts Schedule tab, one copy of each action (H5).** On the Schedule tab the page header leaves out its primary action; the tab's save bar keeps **Run now**, **Turn on** or **Turn on again**, **Turn off** and **Save**, because turning the review on waits for a saved plan and only the bar knows the draft. Elsewhere the header keeps its action. **Set up the review** moves focus to the Schedule tab's trigger when it switches the tab. The bar's **Turn on** gives its reason ("Save the plan first.") through the page's `ReasonButton`, not a native `title`. |
| UIG2-D28 | **Hunts state tones** follow UIG1-D2 (neutral for the healthy default, colour for an exception): **Off** neutral, **On · next run ...** neutral, **Running · ...** the tone of UIG1's `jobState('running')` (the review's run is a `hunt_run` job, so it reads as the Jobs page reads it), **Paused** warning (the review paused itself and needs a person). |
| UIG2-D29 | **One secondary action is a ghost button, two or more are a menu (H3)**, applied to Runbooks: with `canWrite` the header holds **New runbook** and a **More actions** menu (**Import Markdown**, **Export all as Markdown**); without it (Demo, a reader) it holds one ghost button, **Export all**, whose accessible name is **Export all as Markdown**. |

---

## 4. Files

### 4.1 Owned (edited or created)

Shared primitives and lib:

* `webui/src/lib/time.ts`: `offsetLabel`, the `zoneLabel` and `otherZoneText` doc comments, new
  `formatStamp` and `stampIsClock`.
* `webui/src/soc/appearance.ts`: `bindTimeFormat` gains `stamp` and `stampIsClock`.
* `webui/src/soc/components/TimeText.tsx`: kind `stamp`.
* `webui/src/soc/components/PageHeader.tsx`: the `menu` slot.
* `webui/src/soc/components/KpiStrip.tsx`: the phone collapse; new
  `webui/src/soc/components/kpi-strip-phone.ts` (the shared words, count and hide class).
* `webui/src/soc/components/TimeRangePicker.tsx`: the off trigger word, the trigger's accessible
  name, the retired `formatStamp` export (its call site uses `@/lib/time`), the cadence trigger
  width if 11.3 finds the words clipped.
* `webui/src/soc/AppShell.tsx`: `ReleaseBadge` classes and accessible name, `TOP_BAR_TIERS.pill`.
* `webui/src/soc/pages/settings/primitives.tsx` (`SettingsSection`: the 44rem cap moves from the
  section element to its groups container) and `webui/src/soc/pages/Settings.tsx` (the chrome's
  width classes). The files of the one-width branch are listed in 15.1.

Pages and features:

* `webui/src/soc/hunts/HuntsPage.tsx`, `ReportsTab.tsx`, `ReportView.tsx`, `LeadCard.tsx`,
  `LeadActions.tsx`, `LeadsTab.tsx`, `ScheduleTab.tsx`, `text.ts` (one new helper).
* `webui/src/soc/components/logs/explorer/LogsExplorer.tsx`, `SourceStrip.tsx`, `FieldSidebar.tsx`,
  `VolumeChart.tsx`, `EntityBand.tsx`, new `source-width.ts`.
* `webui/src/soc/components/logs/event-columns.tsx`: `shortSourceName` only.
* `webui/src/soc/pages/Audit.tsx`, `Inbox.tsx`, `Dashboards.tsx` (`NewDashboardLink`'s native
  title only), `Runbooks.tsx` (the library view's `headerActions` and `PageHeader` call only),
  `TeamActivity.tsx` (one prop), `Overview.tsx` (the import of `kpi-strip-phone.ts` in place of
  `PHONE_KPI_COUNT` and the two phone strip strings, and `data-kpi-strip-more` on its toggle;
  nothing else), `Baseline.tsx`, `Investigate.tsx`, `Personas.tsx`, `Knowledge.tsx`
  (`CorpusSourceSection` and its two call sites only).
* `webui/src/soc/components/ModelsCatalog.tsx`: the capabilities cell.
* `webui/src/soc/health/HealthToolbar.tsx`, `webui/src/soc/health/groups/AuditGroup.tsx` (one
  kind each), `webui/src/soc/health/SubsystemStrip.tsx` (one prop), after FIX's edits to
  `soc/health/**` merge.
* `webui/src/soc/chat/starters/CatchUpLine.tsx`, `useStartStack.ts` (expose the zone),
  `ThreadCatchUp.tsx`, `webui/src/soc/chat/workspace/StartLayout.tsx` (pass the zone).
* `webui/src/soc/__tests__/fact-grammar.guard.test.ts` (UIG1's): the `soc/pages/Investigate.tsx`
  entry of `ALLOWED` is deleted (UIG2-D24, D26), nothing else.
* Tests in 12, and `docs/research/2026-12-round21/uig2/measure-uig2.mjs` (the measurement in 11).

### 4.2 Read only

`webui/src/design-system/panel.tsx` (`Panel`, `PANEL_PADDING_X`), `list-row.tsx`, `status-dot.tsx`
(UIG1 owns it), `webui/src/soc/components/fact-words.tsx` and `system-states.ts` (UIG1),
`webui/src/soc/components/HelpTip.tsx` (KGD part 2), `RefreshButton.tsx` and `KpiTile.tsx` (UIL
owns their behaviour), `EventTable.tsx` (its `className` already lets a page sit it flush),
`EventSheet.tsx`, `EmptyState.tsx`, `SegmentedControl.tsx` (its rail look is copied, not changed),
`webui/src/soc/hooks/useElementWidth.ts`, `useMediaQuery.ts`, `webui/src/soc/pages/Workspace.tsx`
(its header already follows H1 to H6), `webui/src/soc/dashboard/Library.tsx` (unless 15.2),
`webui/src/soc/runbooks/library/TrialsPanel.tsx` (UIG2-D5 withdrawn), `webui/src/soc/components/RuleSheet.tsx`
and `webui/src/soc/dashboard/widgets/**` (no opt-out needed, 6.12), `webui/src/soc/sources/**`
(SRC), `webui/src/soc/runbooks/run/**` (RBT, RBS), `webui/src/lib/types.ts`.

### 4.3 Merge position and the shared-file protocol

Wave 2, merge order (PLAN 5.4): SRC part 2, KGD part 2, UIG1, **UIG2**, RBS parts 2 to 4, TOUR part
1. Before wave 2: FIX (wave 1) edits `soc/health/**` first (FIX SPEC ownership row), and UIL merges
last in wave 1. UIG2 rebases on the tree with FIX, UIL, SRC part 2, KGD part 2 and UIG1 merged.

* UIL edits `KpiStrip.tsx` (a `loading` prop), `KpiTile.tsx`, `AppShell.tsx`, `soc/hunts/**`,
  `components/logs/explorer/**`, `Runbooks.tsx`, `Settings.tsx`, `Inbox.tsx`, `Dashboards.tsx`,
  `Models.tsx` and `runbooks/library/TrialsPanel.tsx`; it does not edit `PageHeader.tsx` (UIL SPEC
  section 13). UIG2 keeps UIL's `loading` behaviour on the strip's panel (5.5).
* KGD part 2 edits `HelpTip.tsx`, `Security.tsx`, `settings/keys.tsx` and `NotificationsEditor.tsx`
  before UIG2. Under UIG2-D13 none of them changes; under 15.1 only `NotificationsEditor.tsx` is
  edited (after KGD part 2 merges).
* UIG1 adds `fact-words.tsx`, `system-states.ts` and the fact grammar guard; UIG2 uses the first
  two and shrinks the guard's `ALLOWED` once.
* SRC part 2 merges before UIG2: UIG2 checks the source page header against H1 to H6 on its rebase
  and reports any difference to INT (it does not edit `soc/sources/**`).
* RBS part 4 merges after UIG2: its runbook editor headers and its Settings group ("How a runbook
  is chosen", `pages/settings/runbooks.tsx`) are built to UIG2's rules (4.4).
* UIG2 keeps every FIX, UIL, KGD, SRC and UIG1 test green unchanged except the pins this spec
  moves (12.3). The grammar guards' allow files are not touched except the one deletion of
  UIG2-D24.

### 4.4 Cross-package contracts UIG2 publishes

1. `PageHeader menu` and rules H1 to H6 (6.10). RBS part 4 (merging after UIG2) builds its editor
   headers to them; SRC's source page header (merged before) is checked on UIG2's rebase and any
   difference is reported to INT; TOUR part 2 anchors on `[data-page-header-menu]`.
2. `KpiStrip` collapses on phones by default above four tiles; `phoneCollapse={false}` opts out;
   the toggle carries `data-kpi-strip-more`. SRC is told that its source page strip (six tiles)
   collapses with no SRC edit.
3. Settings: under UIG2-D13 a new Settings group (RBS part 4's "How a runbook is chosen") uses
   `SettingsGroup` and `SettingRow` exactly as today. If 15.1 lands first, its block rows are
   capped at the row width unless they pass `width="full"` or `bleed`.
4. `@/lib/time`: offset zero prints **UTC**; any package test that pins "UTC+0" pins "UTC" after
   this merge, and a host-zone test pins `UTC([+-]\d+(:\d\d)?)?`. A new instant on screen picks
   its density from 6.9. `formatStamp` lives in `@/lib/time`; `TimeRangePicker` no longer exports
   one.
5. `TimeText kind="stamp"`, `useTimeFormat().stamp` and `stampIsClock` exist.
6. The cadence trigger reads **Live off** when off, and its accessible name starts with its
   visible words (TOUR copy and screenshots must use them).
7. `shortSourceName` no longer cuts by characters (SRC's source Events tab, case Evidence and the
   phone list truncate by width).

---

## 5. Contracts

### 5.1 Backend, API, storage, config, audit, realtime

None (UIG2-D1). No model, route, grant, error code, config key, KV namespace, mapping, audit action
or realtime frame is added or changed. The Elasticsearch bootstrap extension rule is untouched.

### 5.2 `@/lib/time` (lazy only; never imported by the entry path)

```ts
/** An offset east of UTC in minutes as the Console prints it: "UTC", "UTC+5:30", "UTC-4". */
export function offsetLabel(minutesEast: number): string;
// Math.round(minutesEast) === 0 returns "UTC"; otherwise unchanged ("UTC+1", "UTC+5:30", "UTC-8").

/**
 * When a reading was taken: the time of day and the zone when the instant falls on today in the
 * zone ("18:50:13 UTC", or "18:50 UTC" with `seconds: false`), else the record form,
 * "21 Dec 2026, 18:50 UTC". `now` injectable for tests.
 */
export function formatStamp(
  value: TimeInput,
  opts?: ZoneOption & { now?: number; seconds?: boolean }, // seconds default true
): string;

/** Whether `formatStamp` prints the time-of-day form for this instant (today in the zone). */
export function stampIsClock(value: TimeInput, opts?: ZoneOption & { now?: number }): boolean;
```

`formatStamp` returns the shared dash for missing input, like every formatter, and
`stampIsClock` returns false for it. "Today" is the calendar day of `now` in the zone, so an
instant at 23:59:59 yesterday prints the record form and one at 00:00:00 today the clock. The doc
comments of `zoneLabel` (lines 117 to 120), `offsetLabel` and `otherZoneText` (lines 254 to 256)
are rewritten to the new spelling (no "UTC+0" example remains); `otherZoneText`'s behaviour is
unchanged.

### 5.3 `soc/appearance.ts` and `TimeText`

* `BoundTimeFormat` gains `stamp: (value: TimeInput) => string` and
  `stampIsClock: (value: TimeInput) => boolean`, bound to the viewer's zone.
* `TimeTextKind` gains `'stamp'`. `TimeText kind="stamp"` renders `t.stamp(at)` and, when
  `t.stampIsClock(at)`, follows it with the visually hidden full instant (", 2026-12-22 18:50:13
  UTC"), as for `clock` and `relative`. With `detail`, the tooltip holds that full instant (when the
  stamp is the clock form) and the other-zone line, which is never empty.

### 5.4 `PageHeader` (`soc/components/PageHeader.tsx`)

```ts
export interface PageHeaderProps {
  // ...unchanged props...
  /**
   * The page's secondary actions (Round 21, UIG2-D7): one ghost button with a visible word
   * ("Shortcuts", "Preferences", "Export all"), or one outline "More actions" overflow menu when
   * there are two or more. It sits at the far end of the header: after `actions` on one line from
   * 640px, and on a phone on the title row's end when `actions` is empty, else after the primary
   * action on the actions line.
   */
  menu?: React.ReactNode;
}
```

Render rules (replacing the `actions` block at lines 340 to 347, and the outer row's classes at line 305):

* The trailing container renders only when `actions` or `menu` is given. `actions` and `menu`
  share it, `actions` first, `menu` last, marked `data-page-header-actions` (unchanged); `menu`
  sits in its own wrapper marked `data-page-header-menu=""`.
* With `actions` present the layout is today's: the outer row is `flex-col sm:flex-row`, the
  trailing container `w-full sm:w-auto`.
* With `menu` alone the outer row is `flex-row` at every width (`items-start justify-between`) and
  the trailing container keeps its natural width and `min-h-8`, so the menu stays on the title
  row on a phone.
* DOM order is title row, then actions, then menu, so the focus order follows the visual order at
  every width.
* A page that hides its menu on a phone passes `menu` only when it shows (Logs, Audit), so no empty
  container or gap is drawn.

### 5.5 `KpiStrip` (`soc/components/KpiStrip.tsx`) and `kpi-strip-phone.ts`

```ts
// soc/components/kpi-strip-phone.ts (new, no React, no imports)
export const PHONE_STRIP_TILES = 4;
export const SHOW_ALL_FIGURES = (n: number) => `Show all figures (${n})`;
export const SHOW_FEWER_FIGURES = 'Show fewer figures';
/** The grid class that hides every tile after the fourth below 640px. */
export const PHONE_STRIP_HIDE = 'max-sm:[&>*:nth-child(n+5)]:hidden';

// KpiStrip.tsx
export interface KpiStripProps {
  // ...unchanged props, UIL's `loading` included...
  /**
   * Below 640px a strip of more than `PHONE_STRIP_TILES` tiles shows the first four and a
   * "Show all figures (n)" button (UIG2-D11). Default true.
   */
  phoneCollapse?: boolean;
}
```

Behaviour:

* When `phoneCollapse` and `tiles.length > PHONE_STRIP_TILES`, `KpiStrip` returns a wrapper `div`
  marked `data-kpi-strip-wrap=""` holding the panel and, after it, a ghost `Button` (`size="sm"`,
  `mt-2 w-full sm:hidden`) with `aria-expanded`, `aria-controls` set to the tile grid's id
  (`useId`), and `data-kpi-strip-more=""`. Its words are `SHOW_ALL_FIGURES(tiles.length)` or
  `SHOW_FEWER_FIGURES`. The open state is component state, not remembered. The panel keeps
  `className`, `data-testid`, `role="group"`, the label and UIL's `aria-busy`; the wrapper carries
  none of them. With four tiles or fewer, or `phoneCollapse={false}`, the output is today's.
* Closed, the tile grid gets `PHONE_STRIP_HIDE` (through `gridClassName`, merged by `cn`). The
  panel grid (`KpiTileGrid surface="panel"`) draws only the rule above and before each cell and
  hangs the first row's and first column's rules outside its clip, so hidden cells leave no stray
  rule, and the four shown cells form two closed rows; the odd-last-tile span rule only touches a
  hidden tile. No further rule class is needed. A test pins this (12.1).
* Opens itself: a `useLayoutEffect` after each render checks whether any grid child from the
  fifth on contains `[aria-pressed="true"]`; if so the strip is open (before paint, so no shift).
  `Show fewer figures` is then still offered and closes it until the next pressed change.
* Nothing changes at 640px and wider.
* `Overview.tsx` keeps its `Stagger` strip and imports `PHONE_STRIP_TILES`, `SHOW_ALL_FIGURES`,
  `SHOW_FEWER_FIGURES` and `PHONE_STRIP_HIDE` from `kpi-strip-phone.ts` (its own extra
  `max-sm:[&>*:nth-child(n+3)]:border-b-0` stays, its grid draws other rules); its toggle gains
  `data-kpi-strip-more=""` and keeps `data-testid="kpi-strip-more"`. The module is a few constants,
  so the Overview never imports `KpiStrip` for them.

### 5.6 `TimeRangePicker`

* `REFRESH_TRIGGER_LABEL.off` becomes `'Live off'` (line 154). `REFRESH_OPTIONS` (the menu items)
  are unchanged.
* New `REFRESH_TRIGGER_NAME: Record<RefreshValue, string>` holds the trigger's accessible names of
  UIG2-D9; the `SelectTrigger`'s `aria-label` (line 859) reads it. Each name starts with the
  trigger's visible words.
* The exported `formatStamp(ms, zone)` (line 503) is removed; the last-refreshed stamp (line 897)
  renders `formatStamp(lastRefreshedMs, { zone, seconds: false })` from `@/lib/time`.
* If 11.3 finds **Live off** clipped in the `w-28` trigger (at 100% or with 200% text zoom), the
  trigger becomes `w-32` on every page and the as-built note records the header geometry change on
  Overview, Logs, Audit and every windowed page.

### 5.7 `ReleaseBadge` (`soc/AppShell.tsx`, the entry chunk)

* `TOP_BAR_TIERS` gains `pill: '30rem'` (documentation of the literal class).
* Children: `<span className="hidden @[30rem]/topbar:inline">v{version}</span>`,
  `<span className="hidden @[30rem]/topbar:inline" aria-hidden="true">·</span>`,
  `<span>{channelLabel}</span>`, then the source dot unchanged.
* `aria-label` becomes `` `Agentic SOC v${version}, ${channelLabel}, ${contextLabel}` `` followed by
  today's mismatch, provenance and source notice suffixes (all comma-joined, as today).

### 5.8 Settings chrome (`primitives.tsx`, `Settings.tsx`)

* `SettingsSection`: the `section` element loses its own cap (`min-w-0` only); the groups container
  (`mt-6 space-y-10 xl:mt-8`) takes `SETTINGS_FORM_MAX_WIDTH` when the measure is `form`. The title
  row therefore spans the column. `data-settings-section` keeps its value (`form` or `full`); the
  `width` prop, `SettingRowMeasureContext` and the row cap rules are unchanged.
* `Settings.tsx`: the view-only `Callout`, the `GrantsUnknownNotice`, `StickySaveBar` and the save
  note drop `saveWidth === 'form' && SETTINGS_FORM_MAX_WIDTH` (the bar is passed no `width`);
  `saveWidth` is removed; `fullWidth` stays (it feeds the section context).
* `SettingsPageSection`, `SectionTitle` and every section body are unchanged.
* Acceptance (11.3): at 1440px and 1920px, in every section, the title row's right edge, the save
  bar's right edge and the save note's right edge are equal; form sections' group panels end at
  704px from the column's start.

### 5.9 Explorer and table helpers

* `soc/components/logs/explorer/source-width.ts` (new, pure):

```ts
export const SOURCE_COL_MIN = 132;
export const SOURCE_COL_MAX = 224;
/** Cell padding (24), mark (16) and gap (6) around the name. */
export const SOURCE_CELL_CHROME = 46;
/**
 * The Source column's width: the widest name among `names` measured by `measure` plus the cell
 * chrome, between 132 and 224 px, and never more than `available` (the region width less the
 * other visible columns and the Message minimum); never less than 132, so when the other columns
 * already overflow the region it stays at 132.
 */
export function sourceColumnWidth(names: readonly string[], available: number | null, measure: (text: string) => number): number;
/**
 * The text width of `text` in `font` (a CSS font shorthand read from a rendered cell), from one
 * cached canvas context; `null` where no canvas exists or the context measures 0.
 */
export function measureCellText(text: string, font: string): number | null;
/** The fallback where `measureCellText` returns null: 6.6px a character at a 12px font, scaled by the font size. */
export function estimateCellText(text: string, fontSizePx: number): number;
```

* `LogsExplorer` reads the font once per page visit from the first rendered body cell of the
  table (`getComputedStyle(cell).font` and its `fontSize`; before a cell exists, from the table
  element), so a viewer's root font size and text zoom are followed. The measure it passes is
  `(t) => measureCellText(t, font) ?? estimateCellText(t, size)`; widths are cached by name.
* `event-columns.tsx` `shortSourceName(name)`: returns `name.trim().split(/\s[(:]/)[0] || name.trim()`
  (today's regular expression); the 32-character cut is removed. "Splunk:HEC" stays whole;
  "Wazuh Manager (endpoint telemetry)" reads "Wazuh Manager".
* `FieldSidebar` gains `heading?: boolean` (default `true`); `false` leaves out its own `h2`
  ("Fields") because the panel around it names it.
* `VolumeChart` renders inside a `Panel` (6.2) with `titleId="logs-volume-title"` and the plain
  title ("Events over time"); the chart's explanation (`explainChart`) moves to the panel's
  `caption`, as `<ExplainTrigger explanation={explanation}>{`${intervalWords(interval)} bars`}</ExplainTrigger>`
  ("one-hour bars"), so the Explain path is kept and the status line's total is not repeated; the
  **Split by** control and the zoom **Back** are the panel's `actions`.
* `EntityBand` drops its own border and card fill (`rounded-md border border-border bg-card`); the
  page wraps it in a `Panel`.
* `SourceStrip`'s **Queries sent** list (line 170) becomes the muted code surface:
  `space-y-2 rounded-md bg-muted/40 p-3 text-xs` (no border, no card fill).

### 5.10 Chat catch-up

* `CatchUpLine` gains `zone?: string | null` (an IANA name). The line reads
  `` `Since ${since_label}${zoneSuffix}: ` `` then the clauses, where `zoneSuffix` is ` (${zone})`
  when `zone` is non-empty and `since_label` holds a clock (`/\d\d:\d\d/`), else empty ("Since 12
  Oct:" names a day, which needs no zone).
* Budget: the client counts the whole line, suffix included, against `CATCHUP_LINE_MAX_CHARS`
  (160, exported to the Console as a constant in `CatchUpLine.tsx`) and, as the server does, drops
  clauses from the end until it fits. One clause always fits: "Since " (6), the longest label
  ("yesterday 18:40", 15), a 32-character zone in parentheses (35), ": " (2), one clause (at most
  60) and the full stop make 119.
* `useStartStack` exposes `zone: string | null` (`info?.timezone ?? null`); `StartHead` passes
  `stack.zone`; `ThreadCatchUp` passes the zone of the starters answer it already reads.

### 5.11 Hunts text helper

`text.ts` gains `ranLine(report, t)`:

* `state === 'running'`: `Started {t.dayTime(started_at)}`;
* not running and no `finished_at`: `Started {t.dayTime(started_at)}, end not recorded`;
* otherwise the verb is `Stopped` for `state === 'failed'`, else `Ran`; then
  `{verb} {t.dayTime(started_at)}` when it finished less than 60 s after starting, else
  `{verb} {t.range(started_at, finished_at)}`.

An older report without `state` follows the same rules on `finished_at` alone.

### 5.12 Models helpers (`ModelsCatalog.tsx`)

* `fmtWindow(n)`: from 999,500 up, millions with at most one decimal and no trailing zero ("1M",
  "1.5M", "2M"); from 1,000, whole thousands ("128K", "64K", "999K"); else the number.
* `capabilitySummary(row)`: the labels of `capabilityChips(row)` with context and output reworded
  through `fmtWindow` (**1M context**, **128K out**), then the rest as today (**Vision**,
  **Tool JSON**, **Cache**, **Reasoning**, modalities). `capabilityChips` and
  `VISIBLE_CAPABILITY_CHIPS` stay exported.

---

## 6. The changes, surface by surface

### 6.1 Hunts (`#/hunts`)

**Header (`HuntsPage.tsx`).**
* `headerState()` returns `chip: null` in Demo (no "Demo" chip; the page's `DemoNotice` says it).
* The state renders as the bare `Mark` (a dot and words) in `controls`, keeping
  `data-testid="hunt-state-chip"`; the outline `Badge` around it goes (UIG1's grammar: a state is
  glyph and words, not a chip). Words unchanged: **Off**, **On · next run Thu 06:00 (UTC)**,
  **Paused**, **Running · Indicator sweep, 2 of 7**. Tones per UIG2-D28.
* On the Schedule tab the header passes no `actions` (UIG2-D27); on the other tabs it keeps
  today's action. **Set up the review** moves focus to the Schedule tab trigger after the switch.
* The running box (lines 245 to 251, bordered) becomes a `Panel as="div"` with no title, the same
  sentence and `Progress`, `data-testid="hunt-running"` kept.

**Reports tab (`ReportsTab.tsx`).**
* Desktop day list: `Panel` renders section, div or article (not `nav`), so a
  `Panel padding="none" title="By day" level={3} caption={`dates in ${zone}`}` holds the
  `nav aria-label="Reports by day"` and its `ul`; the bordered box, the header line "Dates in
  {zone}" and `bg-card` go. Rows keep their content and `data-testid="hunt-day-row"`; rows are
  divided by hairlines (`divide-y divide-border/70`), padded on the panel inset
  (`PANEL_PADDING_X`, `py-2`), and every row carries a 2px start border (`border-l-2
  border-transparent`), so the selected row's rule shifts nothing; the selected row keeps
  `aria-current="true"` and draws `bg-muted` and `border-l-primary` (a border, so forced colours
  keep it). The panel stays sticky from `lg` (`lg:sticky lg:top-4 self-start`), `max-h-[70vh]`
  scroll kept.
* Phone: unchanged (the labelled select), its label stays **Report (dates in {zone})**.

**Report view (`ReportView.tsx`).** The right pane reads, top to bottom:
1. The record header on the canvas, as today (title `h2`, mark, Manual badge, summary,
   **More actions for this report** menu), except the meta line: `Started` and `Finished` become
   one leading item, `ranLine()` (UIG2-D6), followed by **Reads**, **Time**, **Cost**, **History**
   and **Records: Events** as today. Flags, trimming lines and the failed `Callout` unchanged.
2. `Panel title="Sources reviewed" level={3} count={n} padding="none"`
   (`data-testid="hunt-report-scope"`): one row per source (hairline-divided, panel inset): the
   `Mark` with the name, **Read** or **Newest 500 events**, the **Feeds:** line, the skip reason.
   The bordered chips go.
3. `Panel title="Leads" level={3} count={n} padding="none"`: the leads as rows (below), each lead's
   heading an `h4` and its AI note an `h5`; empty: **No leads in this report.** on the panel inset.
4. `Panel title="Methods" level={3} padding="none"`: the slots as hairline-divided rows (the
   bordered `ol` goes); each row's content unchanged, `data-testid="hunt-slot"`. The query blocks
   keep their muted code surface (a code block, not a card).
5. `Panel title="Random review" level={3} aside={Sampled ...}`: per stratum the source line and
   the table; the panel keeps its padding (a `padding="none"` panel would cut the source lines'
   inset) and each table's bordered wrapper goes, the table bleeding to the panel edge with
   `-mx-4 xl:-mx-5 3xl:-mx-6`.
6. `Panel title="Data problems" level={3}`: the list or **The telemetry check found no problem in
   the sampled events.**
7. The suppressed sentence on the canvas, unchanged.

**A lead (`LeadCard.tsx`, `LeadActions.tsx`).**
* `LeadCard` gains `headingLevel?: 3 | 4` (default 3), passed to `LeadBody`; the report's Leads
  panel passes 4. `LeadBody`'s AI note heading is one level below the lead's (`h4` under an `h3`,
  `h5` under an `h4`).
* `LeadCard` renders an `article` row (`tabIndex={-1}`, `aria-label`, `data-testid="lead-card"`,
  `data-lead-key` kept) with the panel inset (`PANEL_PADDING_X py-4`) and no border, radius or
  card fill; rows are divided by the list's hairlines. Its focus ring is inset
  (`focus-visible:ring-inset`).
* `LeadBody`: unchanged content; the AI note loses its box (`rounded-md border bg-muted/40 p-3`)
  for a start rule (`border-l-2 border-border pl-3`); the footer's top rule stays.
* Desktop actions (`LeadActions`, not `compact`), in order on the footer's end:
  * **Grade** (a visible muted word) and the grade rail: one `role="group"` named **Grade this
    lead** holding three buttons **Useful**, **Benign**, **Not enough information** with
    `aria-pressed`, drawn as one rail with `SegmentedControl`'s look (a 1px input edge around the
    three, 28px segments, the pressed one on the muted fill and in the foreground ink, plus a
    `forced-colors:outline` of 1px so forced colours show it). Each segment is still a button: a
    grade is a write, not a value choice.
  * **Promote**, `variant="outline"` (a list of many leads never shows many filled buttons).
  * **More actions for the lead on {entity}**: an outline icon button (`MoreHorizontal`, 32px)
    opening a menu with **Investigate** (only with `cases:reinvestigate`, as today) and **Mark
    benign** (only at the manage floor). With neither item the menu is not rendered. Each item
    opens the same `ConfirmDialog` as today; closing the dialog returns focus to the menu trigger.
  * A promoted lead: Promote and Investigate go as today; the grade rail stays.
* Demo: every control disabled as today, the **More actions** trigger included (UIG2-D14); the
  native `title` attributes (`title={disabledReason}`) are removed (the page's `DemoNotice`
  explains; the sheet keeps its reason line under the actions).
* Phone (`compact`): unchanged, one **Actions** menu.

**Leads tab (`LeadsTab.tsx`).**
* Desktop: the table's bordered wrapper (line 751) becomes
  `Panel title="Leads" count={rows.length} padding="none"`, the table flush. The panel's title-row
  `actions` hold, in order: the selection controls (`data-testid="hunt-leads-selection"`) only
  while something is selected (**{n} selected**, the three bulk grade buttons, **Clear**), then a
  ghost **Shortcuts** button (Keyboard icon) opening a `Popover` with today's list
  (`data-testid="hunt-leads-keys"`). The "{n} leads" span goes (the panel counts). The row keeps
  its 32px height, so selecting shifts nothing below it.
* The bulk grade buttons and the suppression **Remove** buttons lose their Demo `title`s
  (UIG2-D10).
* Phone: the bordered `ul` (line 409) becomes the body of a `Panel padding="none"` titled
  **Leads**; the zone line **Reviewed dates in {zone}** becomes the panel's caption
  (`reviewed dates in {zone}`), `data-testid="hunt-leads-zone"` kept on it.
* **Suppressions** is already a panel; unchanged.

**Schedule tab (`ScheduleTab.tsx`).**
* Inner bordered rows become hairline-divided rows on the panel (no border, no radius): the
  sources list (line 669), the four method switches (line 746, a two-column grid becomes one
  list of rows, label on the start, switch on the end), the lead triage row (line 774), the
  library hunts (line 1089).
* The sticky save and discard bar (line 307) takes the Settings save bar's chrome: `sticky
  bottom-0 z-20 -mx-1 border-y border-border/90 bg-background px-4 py-3`, no radius and no
  shadow. Its left side drops the Demo sentence (line 329) and keeps the conflict, error and
  **Unsaved changes** words. Its buttons stay (**Run now**, **Turn on** or **Turn on again**,
  **Turn off**, **Save**; UIG2-D27); **Turn on**'s reason moves from `title` to `ReasonButton`.

### 6.2 Logs (`#/logs`)

**Header.** `controls`: `TimeRangePicker size="sm"` (UIG2-D21) and
`RefreshButton display="icon" label="Refresh results" onClick={tryAgain}
refreshing={search.phase === 'loading'}` in place of the hand-rolled `IconButton` (UIL's L6:
it turns only after its own press). `menu` (only from 640px, `useMediaQuery('(max-width:
639.98px)')` false): a ghost `Button` with the `Keyboard` icon and the word **Shortcuts**, opening
the existing **Keyboard shortcuts** dialog; focus returns to it when the dialog closes. `actions`:
**Back to the answer** when the page was opened from a chat answer, now `variant="outline"` (H2:
it opens another page; it is ghost today).

**Layout** (inside `PageContainer variant="wide"`, `data-testid="logs-explorer"` kept):
1. Header, `DemoNotice`, the narrowed-window and dropped-link notes, the query bar, the skip
   link and the note line: on the canvas, unchanged.
2. The source strip on the canvas (UIG2-D15) with whole names (Source names below) and the
   **Queries sent** list on the muted code surface (5.9).
3. The partial-failure `Callout`, unchanged.
4. The work area, `flex gap-4` as today:
   * Sidebar (wide screens): `aside data-testid="logs-sidebar"` holding
     `Panel title="Fields" as="div"` and inside it `FieldSidebar heading={false}`. The panel's
     own `h2` names it; the `nav aria-label="Fields"` inside is kept. The phone **Fields** sheet
     keeps `heading` (default true).
   * Main column, `gap-4`:
     * the entity band, when shown, in `Panel as="section" aria-label="Entity"` (no title; a
       named section, since a name on a generic `div` is not allowed);
     * the chart: `VolumeChart` as a `Panel` (5.9), `data-testid="logs-volume"` on the panel;
     * the results: `Panel as="section" aria-label="Results" padding="none"`
       (`data-testid="logs-results"`): a header strip on the panel inset (`PANEL_PADDING_X pt-4
       pb-3`) holding the status line and the Live line; the table flush,
       `EventTable className="rounded-none border-0 bg-transparent"`; the empty states inside the
       panel on its inset; the footer on the panel inset (`PANEL_PADDING_X pb-4`).
   The `LoadingBar` stays on the main column's top edge; the stale veil and the first-load frame
   are UIL's.

**Source names.**
* `SourceStrip`: the two `max-w-[12rem] truncate` classes become `truncate` only (a chip is
  still bounded by the strip's width through `max-w-full`); the native `title` on the name stays.
* Table: `LogsExplorer` measures the main column with `useElementWidth` and passes
  `columnWidths={{ source: sourceColumnWidth(names, available, measure) }}` where `names` are the
  `shortSourceName` of every source in the strip (stable across searches of the same sources),
  `available = regionWidth - (sum of the other visible columns' widths) - MESSAGE_MIN_WIDTH` and
  `measure` is 5.9's; before the first measurement the width is 132 (today's). The phone list is
  unchanged except `shortSourceName`.

**The cadence.** The trigger reads **Live off** (5.6), named **Live off, auto-refresh**.

### 6.3 Audit (`#/audit`)

* `menu` (only from 640px, as Logs): the keyboard `DialogTrigger` becomes a ghost button with the
  icon and **Shortcuts** (`aria-keyshortcuts="?"` kept); `actions`: **Export** as today. The `?` key
  and the dialog are unchanged at every width.
* The scope line (line 700): **times in UTC** when the zone is `utc` or the local label at now is
  `UTC`, else **times in local time (UTC+5:30)** (the label at now).

### 6.4 Baseline (`#/baseline`)

* The policy panel (`data-testid="baseline-policy"`) drops `max-w-[44rem]` and spans the page.
* The **Enable anomaly baseline** row's content box takes `SETTINGS_ROW_CONTENT_MAX_WIDTH`, so the
  switch sits within reach of its label.
* The five fields: `grid gap-x-6 gap-y-4 py-4 sm:grid-cols-2 xl:grid-cols-3` (three then two at
  1280px and wider).

### 6.5 Entity investigation (`#/investigate`, rendered inside Workspace)

* The idle panel **How an investigation works** and `INVESTIGATE_STEPS` are removed, with the
  icon imports only they used. No help tip is added: Workspace's header carries the page's help.
* The case facts (UIG2-D26): the result card's badge row reads
  `<AiVerdictWord verdict={c.verdict} labelled={false} />`, `<RiskFigure score={c.risk_score} />`,
  `<ConfidenceFigure confidence={c.confidence} suffix=" confidence" />` and `CaseStatus`, in a
  `flex flex-wrap items-baseline gap-x-4 gap-y-1` row; each recent row reads
  `<AiVerdictWord verdict={r.case.verdict} labelled={false} />` and
  `<RiskFigure score={r.case.risk_score} />` ("Risk 21 Low": the row has no column header to name
  the number). No `Badge` remains for a case fact.
* `INVESTIGATE_HELP` and the standalone header branch stay (tests render the page standalone).

### 6.6 Agent personas (`#/personas`)

* `PersonaRow`: the bordered icon square (`size-9 rounded-md border bg-card text-primary`) is
  replaced by the bare icon at 16px in the muted ink, aligned with the title line
  (`mt-0.5 size-4 shrink-0 text-muted-foreground`); the details' indent follows the new icon
  (16px pad, 16px icon, 12px gap): `sm:pl-11`, and at 1280px with the 20px pad `xl:sm:pl-12`
  (the classes read `px-4 ... sm:pl-11 xl:px-5 xl:sm:pl-12`).
* `ValueList`: the icon inside every badge goes; the `icon` prop is removed.

### 6.7 Models (`#/models`, Catalog tab)

* `CapabilityChips` becomes one line, `whitespace-nowrap`: the first two summary labels
  (`capabilitySummary`, 5.12) joined by ", " in the foreground ink, then, when more exist, a
  **+5** text button (muted, underline on hover, 24px target) named **+5 more capabilities:
  Vision, Tool JSON, ...** from the summary labels, with the tooltip listing every summary label
  (`data-testid="capability-more"`). No `Badge`.
* The price cell is unchanged (section 1).

### 6.8 Knowledge (`#/knowledge`)

* `CorpusSourceSection` gains `emptyTitle: string` and `emptyState: 'first-use' | 'no-data'`;
  **Threat intel**: `first-use`, **No threat-intel notes yet**, description unchanged ("Import a
  threat-intel note below to seed this corpus."); **Resolved cases**: `no-data`, **No resolved
  cases indexed yet**, description unchanged.

### 6.9 Time and zone

**The density table** (it goes into the UI standard's Times section):

| Density | Where | Shape | Formatter |
|---|---|---|---|
| Row | a table cell under a header that names the zone | 18:50:13 | `clock` under `header('Time')` |
| Record | a time in a sentence, a meta line or a list cell of records across days | 22 Dec 2026, 18:50 UTC | `dayTime` |
| Stamp | when a reading that refreshes on its own was last taken | 18:50:13 UTC today, else 21 Dec 2026, 18:50 UTC | `stamp` |
| Event | a raw event or audit record's own time | 2026-12-22 18:50:13 UTC | `event` |
| Day | a date with no time, or a count of days | 22 Dec 2026 | `day` |
| Relative | an age that only needs to be rough | 5m ago | `relative` |
| Operator zone | a time in the SLA or review zone | 06:00 (UTC), Thu 06:00 (Europe/London) | page text |
| Axis | chart ticks | 03:00, 21 Dec | caption names the zone once |

**Freshness lines.** Two densities, by how the page refreshes:

| Line | Density | Why |
|---|---|---|
| Health **Checked 18:50:13 UTC**, **Refresh failed · figures from 18:50:13 UTC** | Stamp, seconds | The reading refreshes every few seconds; "just now" would never change and the seconds tell one reading from the next |
| Overview last refresh **· 14:35 UTC** | Stamp, no seconds | Live refreshes every 5 seconds; a clock to the minute says the page is live without ticking |
| Health audit trail **Last saved** | Stamp, seconds | A last write compared with the Checked line beside it |
| Metrics, Cost, Team activity, Agent effectiveness **Updated 4m ago** | Relative | Figures read once and ageing; the full instant is in the screen reader text and the tooltip |
| Standup **Generated 4m ago** | Relative | The same |

**Changes:**
* `lib/time`: UIG2-D2 and D3 (5.2).
* Health: `HealthToolbar` lines 48 and 65 and `AuditGroup` line 50 use `kind="stamp"`:
  **Checked 18:50:13 UTC**, **Refresh failed · figures from 18:50:13 UTC**, and the audit trail's
  last write. Every other Health time stays as it is.
* Overview: the last-refreshed stamp calls `@/lib/time` `formatStamp` with `seconds: false`
  (visible text unchanged).
* Hunts: the report's `ranLine` (6.1); every other Hunts time already follows the table (the
  review day and next run in the operator zone in parentheses, instants as records).
* Chat start screen and thread line: **Since 10:48 (UTC): 40 new cases (6 critical) and 1 new
  campaign.** (5.10).

### 6.10 Header action slots

The rules (they go into the UI standard's Page anatomy item 2):

* **H1.** `controls`, beside the title: the page's data controls only (the one time range, Live,
  Refresh, a count or a state). Every control there is 32px tall (`size="sm"` pickers,
  `RefreshButton display="icon"`), so the title sits at 89px on every page.
* **H2.** `actions`, on the end: at most one button, the page's primary action, optionally after
  one line of text that is not a control (a freshness stamp or a release line). Filled (`default`)
  when it creates or starts something (**New runbook**, **Run now**, **Turn on**); outline when it
  takes the page's data elsewhere or opens another page (**Export**, **View cases**, **Back to the
  answer**, **Copy summary**). Never a settings link.
* **H3.** `menu`, after `actions`: the page's secondary actions. One ghost button with a visible
  word, or one outline **More actions** overflow menu when there are two or more.
* **H4.** Phone (below 640px): `actions` takes its own line under the title row with `menu`
  after it; with no `actions`, `menu` stays on the title row's end.
* **H5.** An action in the header is not repeated in the page body, except a first-use empty
  state's own action (outline).
* **H6.** A state is not an action: a page state (Hunts' **On · next run ...**) is a dot and words
  in `controls`; Demo mode is never a header chip (the `DemoNotice` says it).

**Pages changed:**

| Page | controls | actions | menu |
|---|---|---|---|
| Runbooks (library) | none | **New runbook** (filled; when `canWrite`, as today) | with `canWrite`: **More actions** (**Import Markdown**, **Export all as Markdown**); without: the ghost **Export all** (UIG2-D29) |
| Hunts | the state `Mark` (not in Demo) | as today (**Set up the review**, **Turn on**, **Turn on again**, **Run now**), none on the Schedule tab | none |
| Inbox | the count and Refresh | none | **Preferences** (ghost, `Settings2` icon) |
| Logs | range (`size="sm"`), cadence, Refresh | **Back to the answer** (outline) when opened from a chat answer | **Shortcuts** (ghost, from 640px) |
| Audit | range, Refresh | **Export** (outline) | **Shortcuts** (ghost, from 640px) |
| Team activity | range (`size="sm"`), Refresh | as today | none |

Runbooks keeps one overflow menu in the `canWrite` branch; the read-only branch's one-item menu
becomes the ghost button.

**Pages that already follow the rules:** Entity investigation (Workspace's header: help tip,
**View cases** outline), Standup (the **Generated** stamp then **Copy summary**, H2), Sources,
Approvals, Tuning, Metrics, Cost, Agent effectiveness, What's new, Jobs.

**Recorded exceptions** (pages UIG2 does not change; the UI standard lists them so it is true on
the day it ships):
* Dashboards library: the outline **New dashboard** and the dashed tile, the operator's Round 14
  choice C2 (UIG2-D22; 15.2 if the user approves the change).
* Help Center (`Docs.tsx`): the release line, the **Browse all guides** link and a ghost button in
  `actions`.
* A chat report's own page (`ReportsLibrary.tsx`): **Download PDF**, the **Export** menu and the
  **More report actions** menu in `actions`, the record's own export controls.
* A dashboard board (`BoardView.tsx`): **Duplicate to customise** and its menu sit in `actions`
  (the look of H2 and H3; the menu moves to `menu` when the file is next edited).
* The runbook editor (`RunbookEditor.tsx`): RBS part 4 builds it to H1 to H6.
* The source page header: SRC part 2; differences go to INT.

### 6.11 One Demo indicator per page

Hunts loses its chip, the Schedule bar's Demo sentence and the Demo `title`s (6.1). No other page
in this package adds or keeps a second page-level Demo word. A sheet that covers the page's notice
keeps its own line (the lead sheet).

### 6.12 Phone KPI strips

`KpiStrip` behaviour in 5.5. Every strip of more than four tiles and its decision:

| Strip | Tiles | Below 640px |
|---|---|---|
| Cases (`cases-summary-strip`) | 7 | collapses; a pressed severity or state tile after the fourth opens it |
| Cost (`cost-kpi-strip`) | 7 | collapses |
| Standup (`standup-strip`) | up to 7 | collapses when more than 4 are present |
| Metrics Operational (`analytics-kpi-strip`, loading and loaded) | 6 | collapses |
| Source page (`source-kpis`, SRC) | 6 | collapses (SRC told, 4.4) |
| Runbooks (`Runbook figures`) | 5 | collapses |
| Team activity (`team-kpis`) | 5 | collapses |
| Health subsystem strip (`health-strip`) | 8 | `phoneCollapse={false}`: a status strip never hides a failing part |
| Overview | 6 | its own strip, the shared words and count (5.5) |
| Metrics' `StripPanel` modules, Agent effectiveness outcomes, Jobs Batch summary, dashboard strip and lifecycle widgets | 3 to 6 | unchanged: they compose `KpiTileGrid` directly (titled modules or person-sized widgets, not a page's headline strip) |

Every other `KpiStrip` (Models, Knowledge, Memory, Baseline, Tuning, Sources coverage, Hunts
Metrics, rule sheet, runbook Performance, Metrics timing) holds four tiles or fewer and is
unchanged.

### 6.13 Release pill

5.7. At 390px the bar shows **Testing**; at 480px and wider, **v0.2.1 · Testing**.

### 6.14 Settings

5.8. At 1440px every section's title row ("Ask about this" on its end), view-only notice, save bar
and save note span the 872px column; a form section's group panels keep 704px (C9 A) and a table
section's panels reach 872px, as today. At 1920px the chrome spans the whole column. The one-width
change is 15.1.

---

## 7. The 12 non-negotiables

| # | How UIG2 holds it | Test |
|---|---|---|
| 1 | No read path changes; the Logs explorer still reads only through the read-only routes. | `LogsExplorer.test.tsx` unchanged request assertions |
| 2 | No write path changes, so audit-before-visible is untouched; the lead actions send the same requests. | `LeadCard.test.tsx` request assertions |
| 3 | No decision code touched; `decide()`, `engine/risk.py`, `engine/signatures.py` untouched. Entity investigation's words show the same verdict and risk the server returned. | backend `pytest -q` and the `verdict-stability` lane unchanged |
| 4 | No cursor or ingest change. | backend suite unchanged |
| 5 | The chat engine is untouched; the catch-up line only names the zone. | `CatchUpLine.zone.round21.test.tsx` |
| 6 | No model call is added. | no gateway diff; backend suite |
| 7 | No log value reaches a model. | not applicable (Console) |
| 8 | Enrichment untouched. | not applicable |
| 9 | Every source value (source names, entity values, lead values) stays a React text node; the measured column width reads text widths only, never inserts markup. | `source-width.test.ts`, `SourceStrip.round21.test.tsx` (a name with `<b>` renders as text) |
| 10 | No default changes (the cadence words are presentation; the Logs default stays off). | `TimeRangePicker.round21.test.tsx` |
| 11 | Spine untouched; breadth degrades gracefully (no canvas or a zero measure: the per-character estimate; no `timezone`: no suffix). | `source-width.test.ts`, `CatchUpLine.zone.round21.test.tsx` |
| 12 | No storage, index, table, namespace or dependency. | `package.json` diff empty; backend suite |

---

## 8. Demo at $0

Nothing here calls a model or changes data; the seeded Demo shows every change at $0:

* **Hunts**: no "Demo" chip; the report pane on panels, nine leads as rows with the Grade rail,
  Promote and the More actions trigger all disabled, **Ran 22 Dec 2026, 06:00 UTC**; the day list
  a **By day** panel captioned **dates in UTC**; on the Schedule tab no header action and a save
  bar without a Demo sentence.
* **Logs**: Fields, chart, results on panels; the strip names **Splunk Enterprise Security (HEC)**,
  **Wazuh Manager (endpoint telemetry)**, **Network & Linux (RFC 5424 Syslog)** and **Microsoft
  Entra ID / Active Directory** whole; the table's Source column shows **Splunk Enterprise
  Security** whole with the Fields panel hidden at 1440px (with it shown, whatever fits the room);
  the chart caption **one-hour bars** opening its explanation; **Live off**; **Shortcuts**.
* **Times**: **Checked 18:50:13 UTC** on Health; **Time (UTC)** and **times in UTC** on Audit (in a
  browser at offset zero, as in the research screenshots); **Since 10:48 (UTC):** on the chat start
  screen (the Demo's SLA zone is UTC); the Trials panel's **4 Dec 2026, 18:44 UTC by you**.
* **Headers**: Runbooks (Demo has no `canWrite`) shows only the ghost **Export all**, on the title
  row at 390px; Inbox **Preferences** at the header's end; Dashboards as today.
* **Entity investigation**: the form alone before a run; the result's facts as words.
* **Phones (390px)**: Cases, Cost, Standup and Metrics show four figures and **Show all figures
  (n)**; the release pill reads **Testing**.
* **Settings**: Data scope, Models, Health and Roles put "Ask about this" on one right edge; Data
  scope's panels stay at 704px.
* **Elsewhere**: Baseline policy full width; Personas without icon squares; Models' **1M context,
  128K out** and **+5**; Knowledge's **No threat-intel notes yet**.

Demo determinism: the Demo's hunt reports and starters are deterministic; the new formatters are
pure; tests pin `now` and `TZ`.

---

## 9. Copy

Every new or changed sentence, British spelling, sentence case, no dashes, no retired word, the
naming contract held (no product name in any new string; the release pill's name keeps today's
product words).

| Where | Text |
|---|---|
| Release pill below 30rem | **Testing** / **Stable** |
| Release pill accessible name | Agentic SOC v0.2.1, Testing, Pre-release integration build (then today's suffixes) |
| KPI strip toggle | **Show all figures (7)** / **Show fewer figures** |
| Cadence trigger, off | **Live off** |
| Cadence trigger names | **Live off, auto-refresh**; **Live, auto-refresh**; **5 sec, auto-refresh every 5 seconds**; **30 sec, auto-refresh every 30 seconds**; **1 min, auto-refresh every minute**; **5 min, auto-refresh every 5 minutes** |
| Logs, Audit menu; Leads tab | **Shortcuts** |
| Inbox menu | **Preferences** (unchanged word) |
| Runbooks, read-only menu | **Export all** (name **Export all as Markdown**) |
| Hunts day list panel | **By day**, caption **dates in UTC** |
| Hunts report run line | **Ran 22 Dec 2026, 06:00 UTC** / **Ran 22 Dec 2026, 06:00 to 06:14 UTC** / **Stopped 22 Dec 2026, 06:00 to 06:14 UTC** / **Started 22 Dec 2026, 06:00 UTC** / **Started 22 Dec 2026, 06:00 UTC, end not recorded** |
| Hunts report panels | **Sources reviewed**, **Leads**, **Methods**, **Random review**, **Data problems** |
| Lead menu trigger | **More actions for the lead on 10.40.1.16** (accessible name; the entity in plain text) |
| Lead menu items | **Investigate**, **Mark benign** |
| Leads tab panel | **Leads**; selection **3 selected**; phone caption **reviewed dates in UTC** |
| Logs chart caption | **one-hour bars** (the interval words, then "bars") |
| Health | **Checked 18:50:13 UTC**; **Refresh failed · figures from 18:50:13 UTC** |
| Chat catch-up | **Since 10:48 (UTC):** ... (the clauses unchanged) |
| Audit scope | **times in UTC** / **times in local time (UTC+5:30)** |
| Entity investigation | the fact words of UIG1 (for example **Risk 21 Low**, **82% confidence**) |
| Models | **1M context, 128K out**, **+5**, name **+5 more capabilities: ...** |
| Knowledge | **No threat-intel notes yet**; **No resolved cases indexed yet** |

Removed: the Hunts **Demo** chip, the Schedule bar's Demo sentence, **How an investigation works**
and its three steps, **Dates in UTC** as a header line (now the caption), the Leads tab's
"{n} leads" and **Keyboard** disclosure (now **Shortcuts**), **Nothing here yet**, the cadence
name "Auto-refresh interval: ...".

Loading rules: no new loader. Every waiting state on these pages is UIL's (L1 to L12). UIG2 adds
no "Loading" text, no spinner, no pulse and no page-level ring.

---

## 10. Accessibility

* **Keyboard and focus.** The header's DOM order (title, help, controls, actions, menu) is the
  visual order at every width. The lead **More actions** menu follows Radix menu keys; a dialog
  opened from it returns focus to the trigger. The grade rail's three buttons are ordinary tab
  stops with `aria-pressed`. The KPI toggle is a normal tab stop after the strip; focus stays on
  it when it toggles. **Shortcuts** returns focus to itself when its dialog or popover closes.
  **Set up the review** moves focus to the Schedule tab trigger (6.1).
* **Screen readers.** The release pill's name and the cadence trigger's name start with or contain
  their visible words (WCAG 2.5.3). The KPI toggle has `aria-expanded` and `aria-controls`; hidden
  tiles are `display: none` (out of the tree, as on the Overview). `TimeText kind="stamp"` carries
  the full instant when it shows only the time of day. Panel titles name their regions; the Logs
  results region is named **Results**; the report's panels are `h3` under the pane's `h2`, each
  lead an `h4` and its AI note an `h5`. The lead row keeps its `aria-label`.
* **Reduced motion.** Nothing animates newly; the existing motion-reduce rules stand.
* **Forced colours.** Panels keep their forced-colours edges (`theme.css`); the selected day row
  and the pressed grade show by a border or outline, never by fill alone.
* **Zoom and reflow.** At 320px and at 200% zoom: no horizontal page scroll; the Logs Source
  column never forces a sideways scroll the other columns do not (the `available` bound); the
  cadence trigger's words are checked at 200% text zoom (11.3); Settings rows stack below 640px as
  today.
* **Phone width.** The checks in 11.3 run at 390px and 320px.
* **Targets.** Every new control is at least 24px (the **+5** button, the menu triggers at 32px,
  the KPI toggle full width).
* axe 0 on every touched page in both themes (11.3).

---

## 11. Performance

### 11.1 Entry bytes

Only `AppShell.tsx`'s `ReleaseBadge` reaches the entry: its classes and the channel in its
accessible name, at most 80 B over UIG1's merged entry, measured stamped (as CI builds it) and
unstamped with `npm run build`, both recorded in the hand-off. `lib/time.ts` and
`TimeRangePicker.tsx` are lazy; if the build shows any of their code in the entry (through
`format.ts`'s `formatTimestamp` re-export), the `offsetLabel` change is counted in the same 80 B.
Over budget: the fallback in UIG2-D25. `bundle-first-paint.test.ts` gains no case (no new entry
module); `PRE_REVAMP_ENTRY_BYTES` is not rebased.

### 11.2 Lazy chunks and runtime

No new chunk. `source-width.ts` lives in the Logs chunk; `measureCellText` creates one canvas
context per page visit and caches widths by name and font. `kpi-strip-phone.ts` is a few
constants in the chunks that import it. The KPI layout effect reads at most eight children. No new
request on any page.

### 11.3 Measurements (seeded Demo, production build)

A script, `docs/research/2026-12-round21/uig2/measure-uig2.mjs`, modelled on the Round 19
`measure-smoothness.mjs` (no address, port or credential in it; it reads them from the
environment like its model), records before (FIX, UIL, KGD part 2, SRC part 2 and UIG1 merged) and
after:

* first-load CLS per page at 1440px, budget at most 0.05 and never above the before reading, on
  Hunts (Reports, Leads, Schedule), Logs, Audit, Inbox, Dashboards, Runbooks, Baseline, Workspace
  (Entity investigation), Personas, Models, Knowledge, Team activity, Settings (Data scope, Health,
  Roles), Cases, Standup, Metrics, Cost, the chat start screen;
* first-load CLS at 390px on Cases, Standup, Metrics, Cost and Team activity (the collapsed strips
  against UIL's phone strip frame), same budget;
* the page title's top at 1440px on every page above: 89px (88 at 1920);
* the cadence trigger: **Live off** unclipped in the trigger at 100% and with 200% text zoom on
  Logs and Overview (if clipped, 5.6's `w-32` and a re-measure);
* Settings: in every section at 1440 and 1920, the title row's, save bar's and save note's right
  edges equal; form sections' panels 704px at 1440;
* the Logs table: no horizontal overflow at 1440 with and without Fields, at 1280 and at 1920 with
  the default columns;
* axe 0 and the reduced-motion check on each page in light and dark;
* phone (390 and 320): no horizontal page scroll; the release pill's width; four KPI figures
  plus the toggle on Cases, Standup, Metrics and Cost.

The before and after screenshots (light, dark, 1440 and 390) of Hunts, Logs, Settings Data
scope, Runbooks and Entity investigation go to the hand-off for the reviewers.

---

## 12. Tests

All Vitest (`npm run test:strict`, zero stderr). No backend test changes; the backend suite and
the `verdict-stability` lane run unchanged.

### 12.1 New files

* `webui/src/lib/__tests__/time.spelling.tz.test.ts` (`process.env.TZ` pinned per case):
  * `offset zero prints UTC for the local preference` (Europe/London in January: `zoneLabel('local')`
    is `UTC`; `formatDayTime(.., {zone: 'local'})` ends in `UTC`; `timeHeader('Time','local')` is
    `Time (UTC)`);
  * `summer prints its offset` (Europe/London in July: `UTC+1`);
  * `half-hour offsets keep their minutes` (Asia/Kolkata: `UTC+5:30`);
  * `a range across a clock change names each end` (London, 29 Mar: `... UTC to ... UTC+1`);
  * `the other zone line always names the other zone` (London at zero: "In local time
    (Europe/London): ... UTC"; never empty);
  * `the stamp is the time of day today and the record form otherwise` (`formatStamp` with an
    injected `now`, seconds kept, the zone printed; yesterday gives `21 Dec 2026, 18:50 UTC`;
    `seconds: false` gives `09:05 UTC`, the Overview stamp's old case moved here from
    `TimeRangePicker.round19.test.tsx` 346);
  * `stampIsClock turns at midnight in the zone` (23:59:59 yesterday false, 00:00:00 today true,
    in London and Kolkata).
* `webui/src/soc/components/__tests__/zone-spelling.tz.test.tsx` (`TZ` pinned per case): the
  custom range zone line (`Times in Europe/London (UTC)` in January, `(UTC+1)` in July,
  `Times in Asia/Kolkata (UTC+5:30)`), the Appearance help and example line in the same three
  cases, and `TimeText`'s default day-time ending in each label. These carry the offset cases the
  host-zone tests no longer can (12.2).
* `webui/src/soc/components/__tests__/TimeText.stamp.round21.test.tsx`: `stamp kind renders the
  time of day with the full instant for a screen reader`; `a stamp from yesterday is the record
  form and adds no hidden instant`; `detail shows the other-zone line, never empty`.
* `webui/src/soc/components/__tests__/PageHeader.menu.round21.test.tsx`: `menu renders after
  actions in one trailing container`; `menu alone keeps the header row a row on every width`
  (class assertions: no `flex-col` on the outer row, no `w-full` on the trailing container);
  `with actions the trailing container takes a line below 640px`; `menu carries
  data-page-header-menu`; `DOM order is title, actions, menu`; `no trailing container without
  actions or menu`.
* `webui/src/soc/components/__tests__/KpiStrip.phone.round21.test.tsx`: `more than four tiles adds
  the toggle with its count`; `four or fewer adds nothing`; `closed hides the fifth tile on and
  after below 640px` (the grid class); `the toggle names its state, controls the grid and carries
  data-kpi-strip-more`; `a pressed tile after the fourth opens the strip`; `phoneCollapse false
  never collapses`; `className, data-testid and the loading aria-busy stay on the panel`.
* `webui/src/soc/components/__tests__/TimeRangePicker.round21.test.tsx`: `off reads Live off on
  the trigger`; `the menu keeps Off and Live`; `every cadence's accessible name starts with its
  visible words` (all six); `the last-refreshed stamp comes from @/lib/time`.
* `webui/src/soc/__tests__/release-badge.round21.test.tsx`: `below 30rem only the channel shows`
  (the version and dot spans carry `hidden @[30rem]/topbar:inline`, the channel span none);
  `the accessible name holds the version and the channel, comma-joined`; `a mismatch still says
  so`.
* `webui/src/soc/hunts/__tests__/panels.round21.test.tsx`: `the day list is a By day panel
  captioned with the zone`; `every day row has a 2px start border and the selected one is the
  primary`; `the report pane holds the five panels in order as h3`; `a report lead is an h4 and its
  AI note an h5`; `a lead is a row without a border`; `desktop lead actions are the grade rail,
  Promote and one menu`; `Investigate and Mark benign are menu items under their grants`; `a
  dialog opened from the menu returns focus to the trigger`; `the run line` (running, under a
  minute, a range, failed, no end: five cases); `Demo shows no state chip, exactly one Demo notice,
  no Demo titles and a disabled More actions trigger`; `state tones: On neutral, Running as a
  running job, Paused warning`; `the Schedule tab's header has no action and its bar has no Demo
  sentence`; `Set up the review moves focus to the Schedule tab`.
* `webui/src/soc/hunts/__tests__/LeadsTab.panel.round21.test.tsx`: `the Leads panel counts the
  rows once`; `selection controls appear in the title row only while something is selected`;
  `Shortcuts opens the key list and returns focus`.
* `webui/src/soc/components/logs/explorer/__tests__/source-width.test.ts`: `fits the longest
  name`; `never below 132 or above 224`; `never more than the room left, and 132 when there is
  none`; `falls back to the estimate without a canvas or with a zero measure`; `the estimate
  scales with the font size`; `a name with markup is measured as text`.
* `webui/src/soc/components/logs/explorer/__tests__/SourceStrip.round21.test.tsx`: `names are
  whole, without a 12rem cap`; `a name holding <b> renders as text`; `Queries sent has no border or
  card fill`.
* `webui/src/soc/components/logs/explorer/__tests__/panels.round21.test.tsx`: `Fields, the chart
  and the results are panels`; `the table sits flush in the results panel`; `the chart caption
  opens the chart explanation`; `Refresh is a RefreshButton bound to the search phase`; `Shortcuts
  is in the menu from 640px and absent below`; `the picker is size sm`; `the Source column width
  follows the strip's names` (with `measureCellText` mocked through `vi.mock` of `source-width`,
  since the test setup's canvas measures 0).
* `webui/src/soc/components/logs/__tests__/shortSourceName.round21.test.ts`: `a long name is not
  cut by characters`; `"Splunk:HEC" stays whole`; `" (" and " :" still cut`.
* `webui/src/soc/pages/__tests__/Audit.header.round21.test.tsx`: `Shortcuts is a labelled menu
  button`; `the ? key still opens the dialog`; `the scope line says times in UTC at offset zero`.
* `webui/src/soc/pages/__tests__/Runbooks.header.round21.test.tsx`: `with canWrite: New runbook
  and one More actions menu`; `without: one ghost Export all named Export all as Markdown`.
* `webui/src/soc/pages/__tests__/Investigate.facts.round21.test.tsx`: `the result shows the AI
  verdict, risk and confidence as words, not chips`; `a recent row shows the verdict and the risk
  figure`; `no idle steps panel before a run`.
* `webui/src/soc/pages/settings/__tests__/settings-chrome.round21.test.tsx`: `a form section's
  title row spans the column and its groups keep 44rem`; `a table section spans the column`;
  `the view-only notice, the save bar and the save note carry no form cap`; `data-settings-section
  keeps form and full`.
* `webui/src/soc/pages/__tests__/ModelsCatalog.summary.round21.test.tsx`: `a million-token window
  reads 1M context`; `999,500 reads 1M and 999,499 reads 999K`; `thousands read whole`; `two
  labels then +N on one line`; `+N names the rest with the summary labels`.
* `webui/src/soc/chat/starters/__tests__/CatchUpLine.zone.round21.test.tsx`: `a clock label names
  the operator zone in parentheses`; `a date label names no zone`; `no zone given, no suffix`;
  `the thread line names it too`; `a 32-character zone drops clauses from the end until the line
  is at most 160 characters, keeping at least one`.
* `webui/src/soc/__tests__/uig2-grammar.test.ts` (source-level, no build): no class string matching
  `rounded-(md|lg) border border-border` in `soc/hunts/*.tsx` and `soc/components/logs/explorer/*.tsx`
  unless it also holds `bg-popover` (popovers and tooltips; the source strip's chips draw
  `rounded-md border px-2` with the colour in another string and do not match); no `kind="event"`
  in `soc/health/HealthToolbar.tsx`; no `TimeRangePicker` without `size="sm"` in a `PageHeader
  controls` of `LogsExplorer.tsx` and `TeamActivity.tsx`; no `chip: 'Demo'` in `HuntsPage.tsx`; no
  `DEMO_DISABLED_REASON` passed as a `title` in `soc/hunts/*.tsx`; `Overview.tsx` imports
  `PHONE_STRIP_TILES`, `SHOW_ALL_FIGURES`, `SHOW_FEWER_FIGURES` and `PHONE_STRIP_HIDE` from
  `kpi-strip-phone.ts` and defines no phone strip words of its own; `TimeRangePicker.tsx` exports
  no `formatStamp`.

### 12.2 Updated files

* Time and zone: `lib/__tests__/time.test.ts` (`offsetLabel(0)` is `UTC`),
  `soc/components/__tests__/BudgetCard.events-share.test.tsx` (line 89, `00:00 UTC`),
  `soc/components/__tests__/TimeRangePicker.round19.test.tsx` (line 218 to the pattern
  `\(UTC([+-]\d+(:\d\d)?)?\)`; lines 28 and 345 to 346 move to `time.spelling.tz.test.ts`),
  `soc/components/__tests__/CustomizationSection.appearance.round19.test.tsx` (lines 108 and 110 to
  `UTC([+-]\d+(:\d\d)?)?`), `soc/__tests__/appearance.test.tsx` (line 95 to
  `/2026, \d\d:\d\d UTC([+-]\d+(:\d\d)?)?$/`). These run in the host zone (offset zero in CI); the
  signed cases move to the two `tz` files of 12.1.
* Cadence name: `TimeRangePicker.test.tsx` (224, 247, 273, 291, 314),
  `TimeRangePicker.round19.test.tsx` (110, 115), `TimeRangePicker.round14.test.tsx` (76, 90),
  `logs/explorer/__tests__/LogsExplorer.test.tsx` (386), `soc/__tests__/overview.render.test.tsx`
  (268), `overview.commandcenter.test.tsx` (142), `overview.inventory.test.tsx` (252): each queries
  the new name (`/, auto-refresh/` or the exact name). The Round 19 research script
  `docs/research/2026-12-round19/events/measure-explorer.mjs` is a record and is not edited;
  `measure-uig2.mjs` uses the new name.
* Shared primitives: `KpiStrip.test.tsx` and `KpiStrip.rung.round19.test.tsx` (the wrapper),
  `PageHeader.test.tsx`, `soc/__tests__/release-badge.test.tsx` and the top bar tests
  (`appshell.topbar.test.tsx`, `AppShell.topbar.round19.test.tsx`) for the name.
* Pages: the Hunts suite (`HuntsPage.states`, `ReportView`, `LeadCard`, `LeadsTab.keyboard`,
  `ScheduleTab`, `phone`, `axe`), `LogsExplorer.test.tsx`, `FieldSidebar.test.tsx`,
  `VolumeChart.test.tsx`, `EntityBand.test.tsx`, `Inbox.render.test.tsx`,
  `Inbox.prefs-width.round16.test.tsx`, `dashboards-page.test.tsx` (no native title at the limit),
  the Runbooks header tests, `Investigate.round6.test.tsx`, `Investigate.fxe.test.tsx`,
  `Investigate.lookback.round19.test.tsx`, `Investigate.settings-gate.test.tsx` (the idle panel and
  the chips), `Baseline.render.test.tsx`, the Personas test, `Models.tab.test.tsx`,
  `Knowledge.round14.test.tsx`, `soc/health/__tests__/HealthSection.test.tsx`, `StartScreen.test.tsx`,
  `ThreadCatchUp.test.tsx`, `TeamActivity.test.tsx`, the Overview phone strip test
  (`overview.render.test.tsx` 1744, the marker).
* Settings: `primitives.round14.test.tsx` (line 97: the 44rem class moves from the section region
  to its groups container).
* UIG1's `soc/__tests__/fact-grammar.guard.test.ts`: the `soc/pages/Investigate.tsx` entry is
  deleted (its count is 0; the ratchet requires deletion).

### 12.3 Pins this spec moves (and only these)

"UTC+0" to "UTC" (and the five host-zone offset patterns of 12.2 widened to allow "UTC"); "Off"
to "Live off" on the cadence trigger and the trigger's accessible name; the picker's
`formatStamp` export; the release badge's name; the Hunts "Demo" chip, state tones, the Schedule
tab's header action and Demo sentence, and the Demo `title`s; the lead actions' layout and heading
levels; "Started" and "Finished" to the run line; the Leads tab's count span and Keyboard
disclosure; the Settings section region's 44rem class (now on its groups); "Nothing here yet";
the Investigate steps panel and its chips (and UIG1's allowance for them); the Personas chips; the
Models chips; the keyboard icon on Logs and Audit; Inbox's Preferences placement; the read-only
Runbooks menu; the Dashboards limit button's native title. Any other FIX, UIL, KGD, SRC or UIG1
assertion that fails is a defect to fix, not a pin to move.

### 12.4 Compatibility

No wire change, so older servers and older clients are unaffected. An older server without
`ChatStartersInfo.timezone` (none exists since Round 13) leaves the suffix out. A hunt report
without `state` reads its run line from `finished_at` (5.11). Demo determinism: the Hunts and chat
tests use the seeded fixtures and an injected clock.

---

## 13. Docs and records handed to R21-REC

UIG2 hands this text in its as-built note; REC writes it.

* **CHANGELOG `[Unreleased]`**, user facing: "Hunts and Logs now sit on the Console's panels; a
  lead's actions are a grade rail, Promote and one menu. Logs shows source names whole where they
  fit. The Baseline policy uses the page's full width, Entity investigation shows its case facts
  as words, Personas and Models rows are calmer, and Knowledge's empty lists say what is missing.
  Every time names its zone one way: UTC is always "UTC". Health says when it last checked as
  "Checked 18:50:13 UTC". The chat catch-up line names its zone. Page headers follow one rule for
  actions: one primary action, one button or menu for the rest, labelled Shortcuts on Logs and
  Audit. The auto-refresh control reads Live off. On a phone the figure strips show four figures
  until you ask for all, and the version badge shows its channel. In Settings, Ask about this and
  the save bar sit on one right edge in every section." Contracts: "`PageHeader` `menu`;
  `KpiStrip` `phoneCollapse`; `kpi-strip-phone.ts`; `TimeText` `stamp`; `formatStamp` and
  `stampIsClock` in `@/lib/time` (the picker's `formatStamp` export removed); `offsetLabel(0)` is
  `UTC`, reversing the Round 19 offset rule; the cadence trigger's accessible name." (If 15.1
  lands, its line replaces the Settings sentence; if 15.2 lands, its line is added.)
* **What's new 0.2.2** highlight (with Demo screenshots, light and dark, of Hunts and Logs):
  "Cleaner Hunts and Logs. The daily event review's reports and the Logs explorer now use the
  same panels as the rest of the Console, a lead's actions are a grade rail, Promote and one menu,
  and source names show whole."
* **Help Center:** `analyst/logs-search.md` (line 15: "The header holds the time range, **Live
  off** or **Live**, **Refresh results** and **Shortcuts**"; the panels; whole names; the chart's
  bar caption); `analyst/daily-event-review.md` (the report's panels, the run line, a lead's
  **Grade**, **Promote** and **More actions**, the **By day** list, the Schedule tab's bar holding
  Run now and Turn on, lines 109 to 160 and 314 to 341; the lead screenshot alt text at line 148);
  `analyst/investigation.md` (no steps panel; the facts as words); `administration/audit-log.md`
  if it names the keyboard icon; `administration/settings.md` (the chrome's one right edge, the
  release badge on a phone near line 342); `administration/customization.md` line 62 ("for example
  Europe/London, UTC" in place of "UTC+0", and summer's "UTC+1"); `analyst/chat.md` (the catch-up
  line names its zone).
* **`docs/development/ui-standard.md`:** Page anatomy item 2 gains H1 to H6, the `menu` slot and
  the recorded exceptions of 6.10; item 5 gains the phone collapse and its one opt-out; Visual
  character names the Hunts and Logs migration; Theme and appearance, Times: the density table and
  the freshness table, the one spelling ("UTC" for every zero offset, operator zones in
  parentheses); line 515's example becomes "Times in UTC" or "Times in Europe/London (UTC)"; line
  1368's catch-up example becomes "Since 09:12 (UTC): ..."; Page data controls: "The auto-refresh
  trigger reads **Live off** or **Live** (or the interval), and its name starts with those words";
  Forms, Settings: the chrome spans the column, form groups keep 44rem; Release identity: the
  30rem rule; Activity and audit logs: "times in UTC" wording.
* **AGENTS.md:** the release identity sentence (UIG2-D12); the layout lines for
  `logs/explorer/source-width.ts` and `components/kpi-strip-phone.ts`; the Round 21 bullet's UIG2
  clause.
* **Known limitations (0.2.2):** the chat catch-up label and the starter cards stay in the
  operator zone (named), not the viewer's; a source name longer than the room left still
  truncates in the Logs table (its whole name is in the strip and the cell's title); a model row
  with cache or batch rates is taller than one without (the price cell keeps each rate on its
  line); the help center, a chat report's page and a dashboard board keep their header controls
  (6.10). If 15.1 does not land: Settings form sections keep the 44rem measure, so their panels end
  short of the column on wide screens (the operator's Round 14 choice).
* **ROADMAP (Round 21 section):** move the Baseline policy into Settings; chat starter labels and
  cards in the viewer's zone (server and client); page-scoped actions in the command palette
  (Shortcuts there); move the board view's menu into `menu`.
* **Journal entry** at start, each part and end (the orchestrator appends it).
* Console map and knowledge corpus regenerated (`npm run gen:console-map`, then
  `scripts/build_app_knowledge.py`), checked with `--check`.

---

## 14. Build parts and gates

Each part ends with the full gates of PLAN 5.10, as they apply to a Console-only package:

* run in every part: `pytest -q` with the count (proxy and AWS variables unset, as CI runs); ruff
  fatal clean (CI-pinned version) over `backend/app`, `backend/tests`,
  `updater/agentic_soc_updater` and `scripts`; the `verdict-stability` lane; `npm run build` clean
  with the stamped entry recorded; `npm run test:strict` with zero stderr; `npm run lint` 0 errors
  and 0 warnings; the design gates (`npm run gates`); `check:types` without drift; `docs:check`;
  `scripts/check_docs.py`; `scripts/build_app_knowledge.py --check`; `scripts/check_version.py`;
  `scripts/build_release_notes.py --check`; `scripts/build_hunt_usecases.py --check`;
  `scripts/build_key_guides.py --check` (present once KGD part 1 has merged); the selection corpus
  gate (present once RBS part 1 has merged); the CI contract; axe and the reduced-motion check on
  the part's touched pages in both themes; the smoothness measurement on the part's touched pages;
* not applicable (no SQL, storage or config change): the PostgreSQL acceptance lane and the
  rollback lane; recorded as not applicable in each hand-off.

Each part ends with a hand-off note (what changed, the measured entry, the tests added, the pins
moved) and a Journal entry for the orchestrator.

* **Part 1, foundations.** `lib/time` (5.2), `appearance` and `TimeText` (5.3), `PageHeader`
  (5.4), `KpiStrip` and `kpi-strip-phone.ts` (5.5) with the Health opt-out and the Overview's
  shared words (6.12), `TimeRangePicker` (5.6), `ReleaseBadge` (5.7), their tests (12.1, 12.2
  parts), the entry measurement. Gate: entry within 80 B.
* **Part 2, Hunts and Logs.** 6.1, 6.2, 6.3, Team activity's picker, `shortSourceName`,
  `source-width.ts`, their tests, the grammar test file, the measurement script's Hunts, Logs,
  Audit and Team pages.
* **Part 3, the rest.** 6.4 to 6.8 (Entity investigation's fact words after UIG1's merge, with the
  guard entry deleted), 6.9 (Health, Overview stamp, chat), 6.10 (Runbooks, Inbox, Dashboards'
  title), 6.14 Settings chrome, their tests, the full measurement (11.3) with before and after
  screenshots, the console map and knowledge regeneration, the as-built note with the docs text of
  section 13. Then, only if the user has approved, 15.1 and 15.2 as their own commits at the end
  of part 3, each with its own gates, so either can be dropped without touching the rest.

---

## 15. If the user answers ...

**The round's four open questions (PLAN section 4).** None of UIG2 depends on them (trial versions
started by hand, vendor logos and screenshots, more log sources, the fork's autorun). Whatever the
answers, this specification stands as written. If question 2 is answered with permission for
vendor logos, the logos land in SRC's marks; the Logs source strip and table show whatever
`SourceMark` draws, with no UIG2 change.

**Open items for the orchestrator.** Two parts of UIX's plan reverse the operator's binding Round
14 choices (C9 A, the 44rem Settings form measure; C2, the dashed **New dashboard** tile beside an
outline header button). The orchestrator cannot reverse a user's choice alone, so this spec builds
neither by default (UIG2-D13, D22) and writes each as a subsection below. The orchestrator decides
whether to ask the user (as a fifth question or with the round's sign-off). The release pill
change (UIG2-D12) amends an AGENTS.md convention that PLAN 5.2 and 5.5 already plan; if it is
declined at sign-off, 15.3 applies. SRC is told that its source page strip collapses on phones.

### 15.1 If the user approves one Settings width (reversing Round 14 C9 A)

Built as its own commit at the end of part 3, after UIG2-D13's chrome change.

* **Width.** New `SETTINGS_SECTION_MAX_WIDTH = 'max-w-[72rem]'` in `SettingsGrid.tsx`, on an inner
  wrapper inside the active column (`data-testid="settings-active-section"` keeps its `lg:pl-8`),
  so a section's content is at most 1,152px. At 1440px every section is 872px wide, forms and
  tables alike; at 1920px every section is 1,152px. `SETTINGS_FORM_MAX_WIDTH` is deleted;
  `SETTINGS_ROW_CONTENT_MAX_WIDTH` is unchanged.
* **Props kept, ignored.** `SettingsSection`, `SettingsPageSection` and
  `SettingsSectionContextValue` keep `width?: 'form' | 'full'` as an accepted, ignored
  `@deprecated` prop for one release, so `Users.tsx`, `Roles.tsx`, `Sessions.tsx`,
  `AdminSessions.tsx`, `settings/health.tsx`, `settings/detection-rules.tsx` and their tests
  compile unchanged. `data-settings-section` reads `section` on every section. A standalone
  `SettingsPageSection` page caps its body at the same 72rem. `StickySaveBar` keeps its `width` prop
  (Settings passes none).
* **Registry.** `settings-sections-meta.ts`: the eleven `width: 'full'` entries, the `width` field
  of `SectionMeta` and `FULL_WIDTH_SECTIONS` are removed; `settings-sections.ts` stops re-exporting
  it; `Settings.tsx` stops putting `width` in the section context (the Health fallback at line 671
  included).
* **Reach.** `useRowContentCapped()` returns true everywhere, so every labelled control row and
  every field row caps its content box at `SETTINGS_ROW_CONTENT_MAX_WIDTH`, and a `wide` control row
  caps its content box the same way.
* **Block rows invert their default.** A `block` row caps its content at
  `SETTINGS_ROW_CONTENT_MAX_WIDTH` unless it is `bleed` or passes a new explicit `width="full"`;
  `width="form"` stays as an alias of the default for one release. So a Callout, a paragraph, a
  loading or error state, a QR card or a field group in a block row stays within reach and never
  spans 1,100px. The block rows that need the room opt in with `width="full"`:
  `settings/case-policy.tsx` (the priority matrix, the suppression rule builder and the analyst
  policy builder, lines 235, 250, 265), `settings/detection.tsx` (the asset criticality editor,
  197), `settings/storage.tsx` (the two tier timelines, 319 and 391), `settings/investigator-logs.tsx`
  (the comparison, 192) and `NotificationsEditor.tsx` (the template editor, 1185). Every other block
  row in `Security.tsx`, `Account.tsx`, `settings/knowledge.tsx`, `event-routing.tsx`,
  `release-updates.tsx`, `data-export.tsx`, `cases.tsx`, `detection.tsx` (the weights, 184),
  `storage.tsx`, `EnrichmentProvidersEditor.tsx`, `SessionPolicyEditor.tsx` and
  `NotificationsEditor.tsx` takes the capped default with no edit. `NotificationsEditor.tsx` loses
  its four `SETTINGS_FORM_MAX_WIDTH` group classes (after KGD part 2 merges).
* **Self-laid bodies.** `DangerZone.tsx` (each tier's title and button row), `BrandingEditor.tsx`,
  `DemoModeSection.tsx` and `CustomizationSection.tsx` cap any row whose control sits on the row's
  end with `SETTINGS_ROW_CONTENT_MAX_WIDTH`.
* **Ownership.** `Security.tsx`, `settings/keys.tsx` and `NotificationsEditor.tsx` belong to KGD
  part 2, which merges before UIG2, so UIG2 may edit them after it; only `NotificationsEditor.tsx`
  needs an edit. `pages/settings/runbooks.tsx` belongs to RBS part 4, which merges after UIG2: RBS
  part 4 builds its group to these rules. PLAN 5.3's table gains a row for the Settings bodies this
  subsection names.
* **Order and proof.** The commit starts with the primitives and their tests (a `SettingRow` of
  every variant in a 72rem section meets the reach rule), then the opt-ins, then the measurement:
  in every section at 1440px and 1920px no control's right edge lies more than 42rem past its
  row's content start, no Callout or paragraph is wider than 42rem, and every section's right edge
  is equal.
* **Tests.** `settings-width.round21.test.tsx` (every section renders without a cap of its own;
  the column's inner wrapper is capped at 72rem; every labelled, field, wide and default block row
  caps its content; a `width="full"` and a `bleed` block span the panel; the chrome follows the
  column); updated `account.render.test.tsx` (234) and `primitives.visual-standard.test.tsx` (66)
  for `data-settings-section="section"`; `primitives.round14.test.tsx` (the 44rem and full-section
  pins); `notifications.test.tsx` (168 to 170: the groups capped at the row width, the templates
  spanning); `settings-sections.test.ts` (the `FULL_WIDTH_SECTIONS` block removed);
  `danger-zone.test.tsx` (each tier's row capped); `health.a11y.test.tsx` passes `width="full"`
  and keeps passing.
* **Records.** CHANGELOG: "Every Settings section now has one width; settings stay within reach of
  their labels." Known limitation removed. REC records the reversal of Round 14 C9 A with the
  user's answer and its date. The UI standard's Forms, Settings section describes one width.

### 15.2 If the user approves dropping the dashed New dashboard tile (reversing Round 14 C2)

Built as its own commit at the end of part 3. `Dashboards.tsx`: `NewDashboardLink` uses
`variant="default"` (filled, H2: it creates); at the limit it is a disabled button without a
native `title`. `dashboard/Library.tsx` (then owned): `NewBoardTile` is removed; when `atLimit` the
**Yours** `SectionTitle` caption is `BOARD_LIMIT_TEXT` ("You have 24 dashboards, the most allowed.
Delete one to add another."). Tests: `dashboards-library.test.tsx` and `dashboards-page.test.tsx`
(no tile, the filled header button, the caption at the limit). Docs: `analyst/dashboards.md` lines
16, 202 and 213 (no dashed tile, the limit caption). The UI standard drops the Dashboards
exception from 6.10. REC records the reversal of Round 14 C2 with the user's answer. Demo: the
library's **New dashboard** filled and no dashed tile.

### 15.3 If the orchestrator or the user declines the release pill change

The pill keeps `v{version}` at every width and today's 360px rule for "· {channel}"; only its
accessible name changes, to "Agentic SOC v0.2.1, Testing, Pre-release integration build" (with
today's suffixes), so the visible channel word is in the name (about 20 B in the entry). No
`TOP_BAR_TIERS.pill`; AGENTS.md and the UI standard keep their release identity sentence;
`release-badge.round21.test.tsx` keeps only its name cases; V16 is recorded as a known limitation
("on a 390px phone the version badge takes about a quarter of the top bar").

---

## 16. Risks

| Risk | Mitigation |
|---|---|
| "UTC" for a local zone at zero reads as if the viewer chose UTC | The value is identical; Appearance names the choice and the device zone; the custom range line and the tooltip name the zone; summer prints "UTC+1". The reversal of the Round 19 rule is recorded. |
| Settings chrome spanning the column while form panels stay 704px looks unbalanced | It is the approved measure; the chrome stops moving between sections, which is V13's defect. 15.1 is ready if the user wants one width. |
| The one-width branch leaves a control far from its label | Inverted block default, opt-ins listed by line, the reach rule proved on the primitives first and measured in every section at two widths (15.1). |
| Grading in the report moves from three free buttons to a rail (same clicks) and Investigate into a menu (one more click) | Grading stays one click; Investigate is rare and gated; bulk grading on the Leads tab is unchanged. |
| The measured Source column moves between searches | It follows the strip's source list, not each answer's rows. |
| The cadence trigger's new words do not fit | Measured at 100% and 200% text zoom; `w-32` fallback (5.6). |
| Merge drift with FIX, UIL, KGD, SRC and UIG1 on shared files | UIG2 rebases after all of them; 12.3 limits the pins it may move. |
| Release pill change contradicts the documented identity contract | AGENTS.md and the UI standard are amended in the same candidate (section 13); the accessible name always holds version and channel; 15.3 if declined. |
| Entry budget | Only class strings and the name in `AppShell`; fallback of about 20 B (UIG2-D25). |
| UIG1's fact words change after UIG2's spec | UIG2 converts Investigate after UIG1 merges, against UIG1's merged API; if UIG1's API differs, the builder follows the merged API and records it. |

---

## 17. Critique resolutions

One line per critique item (`CRITIQUE.md`), then the two items this revision found.

1. **Accepted.** UIG2-D9 and 5.6 name the trigger from what it shows (`REFRESH_TRIGGER_NAME`, each
   name starting with the visible words); the listed tests and the Overview and Logs tests move
   (12.2); `TimeRangePicker.round21.test.tsx` checks every cadence; 9 and 12.3 list the change.
2. **Accepted.** The five host-zone assertions are listed (12.2) with the widened pattern; the
   offset cases move to `time.spelling.tz.test.ts` and the new `zone-spelling.tz.test.tsx`
   (London in January and July, Kolkata); UIG2-D2 cites the Round 19 rule it reverses and why.
3. **Accepted.** No embedded help tip (UIG2-D18, 6.5): Workspace's header already holds the help;
   `Workspace.tsx` is not owned and needs no edit (importing the constant would pull the
   Investigate chunk into Chat's); the standalone branch stays because tests render it; the 6.10
   row for Entity investigation moves to "already follow the rules".
4. **Accepted.** UIG2-D26 converts the five chips in part 3 after UIG1 merges; UIG2-D24 is amended
   to allow shrinking an allow entry and deletes UIG1's `Investigate.tsx` entry;
   `Investigate.facts.round21.test.tsx` added.
5. **Accepted, by the critique's first option.** Under the default (UIG2-D13) no prop is removed;
   under 15.1 `width` stays as an accepted, ignored `@deprecated` prop for one release (no
   call-site edits), `data-settings-section` reads `section`, the standalone page caps at 72rem,
   and every affected test is listed.
6. **Accepted.** 15.1 inverts the block default (capped unless `bleed` or `width="full"`), lists the
   opt-ins by file and line, covers Callouts and prose through the cap, names the ownership of
   `Security.tsx`, `settings/keys.tsx` (KGD part 2) and `settings/runbooks.tsx` (RBS part 4), and
   proves the rule on the primitives before the bodies.
7. **Accepted, with the default inverted.** The orchestrator cannot reverse C9 A alone, so the
   default keeps 44rem forms and gives the chrome the column width (UIG2-D13, 5.8); one width is
   15.1, its own commit, built only on the user's approval and recorded by REC either way.
8. **Accepted by removing the cause.** `otherZoneText` keeps its behaviour (it always names the
   other zone), so no tooltip or title is ever empty; D2's "left out" clause is dropped and a test
   pins the London-at-zero line.
9. **Accepted.** 11.3 measures **Live off** at 100% and 200% text zoom; 5.6 widens the trigger to
   `w-32` if it clips and records the geometry change.
10. **Accepted.** One `formatStamp` in `@/lib/time` (with `seconds`), the picker's export retired;
    6.9 gains the freshness table (Stamp for readings that refresh on their own, Relative for
    figures read once) with the reason.
11. **Accepted.** `stampIsClock` exported and bound; `TimeText` uses it; the midnight boundary is
    tested in two zones.
12. **Accepted.** `ranLine` keys on `state === 'running'`, prints **Stopped** for a failed run and
    "end not recorded" for a run with no end (5.11, UIG2-D6, 9).
13. **Accepted.** The report's Leads panel passes `headingLevel={4}`; the AI note heading sits one
    level below (`h5`); pinned in `panels.round21.test.tsx`.
14. **Accepted.** The "{n} leads" span goes; selection controls show in the title row only while
    something is selected; the keyboard list is a **Shortcuts** popover (one word on Logs, Audit and
    Leads).
15. **Accepted.** UIG2-D27: on the Schedule tab the header leaves out its action and the bar keeps
    the actions it must guard; the bar's Demo sentence and every Hunts Demo `title` go (UIG2-D10).
16. **Accepted.** The chart's Panel title is plain text with `titleId="logs-volume-title"`; the
    explanation moves to the caption ("one-hour bars"), not the count, which would repeat the
    status line's total.
17. **Accepted.** The **Queries sent** list takes the muted code surface (5.9); the grammar test's
    pattern is defined so the source strip's chips do not match.
18. **Accepted.** 5.9 keeps the regular expression `/\s[(:]/` verbatim and drops only the
    32-character cut; a test pins "Splunk:HEC" whole.
19. **Accepted.** `measureCellText` takes the font read from a rendered cell; a per-character
    estimate scaled by the font size covers no canvas and the test stub's zero; the explorer test
    mocks the measure; UIG2-D16 is reworded ("never forces a sideways scroll the other columns do
    not already force").
20. **Accepted.** 6.12 enumerates every strip over four tiles with its decision; the dashboard and
    rule sheet opt-outs are dropped (no-ops: those widgets use `KpiTileGrid`, the rule sheet has at
    most four tiles); SRC is told; `className`, `data-testid` and UIL's `aria-busy` stay on the
    panel; both toggles carry `data-kpi-strip-more`; the shared words live in `kpi-strip-phone.ts`;
    390px CLS is measured on Cases, Standup, Metrics, Cost and Team.
21. **Accepted.** 15.3 is the declined branch; the name change is counted in both budgets
    (UIG2-D25's fallback is about 20 B, not 0 B); the name uses commas.
22. **Accepted.** Only 15.1 uses the 72rem cap, and it sits on an inner wrapper so content is
    1,152px; the default branch adds no cap.
23. **Accepted.** UIG2-D28 takes the tones from UIG1's vocabulary (On neutral, Running as
    `jobState('running')`, Paused warning) and pins them.
24. **Accepted.** 5.10 counts the suffix against the 160-character budget and drops clauses from the
    end as the server does; the arithmetic shows one clause always fits; a test uses a
    32-character zone.
25. **Accepted.** The **+5** name and tooltip use the summary labels; `fmtWindow` rounds 999,500 and
    up to "1M" (5.12); the price cell is kept on purpose with its reason (section 1) and a known
    limitation line.
26. **Accepted: D5 withdrawn.** The Trials panel keeps its minute, as its stated reason asks; the
    "by you" guard is moot because `started_at` is required (`types-runbooks.ts` 1838) and the
    record formatter prints the shared dash for a missing value. `TrialsPanel.tsx` leaves 4.1.
27. **Accepted.** 4.3 corrected: UIL does not edit `PageHeader.tsx`; FIX edits `soc/health/**`
    first; SRC part 2 merges before UIG2 and RBS part 4 after, so 4.4 item 1 says who aligns with
    whom; 4.1 completed (`kpi-strip-phone.ts`, `SubsystemStrip.tsx`, UIG1's guard test, the
    15.1 files listed there).
28. **Accepted.** H2 allows one line of text (a stamp or release line) before the one button, so
    Standup conforms; 6.10 lists the pages that follow the rules and the recorded exceptions (Help
    Center, a chat report's page, a dashboard board, the runbook editor, the source page,
    Dashboards' C2 design).
29. **Accepted.** The CHANGELOG line no longer claims Baseline, Personas, Models or Knowledge moved
    onto panels; the What's new line drops "three controls instead of six"; REC's doc list gains
    `administration/customization.md` 62 and `ui-standard.md` 515 and 1368.
30. **Accepted.** Section 14 lists every PLAN 5.10 gate, `build_hunt_usecases.py --check`,
    `build_key_guides.py --check` and the selection corpus gate included, and names the two that do
    not apply.
31. **Accepted, all six.** Every day row carries a transparent 2px start border; the day list panel
    is **By day**; the Demo **More actions** trigger is disabled like every lead control (tested);
    the Personas indent is `sm:pl-11` and `xl:sm:pl-12`; Logs and Audit pass `menu` only from
    640px, so a phone draws no empty container; the Logs `RefreshButton` binds `refreshing` to
    `search.phase === 'loading'`.

Found in this revision:

* **Round 14 C2.** The dashed **New dashboard** tile and the outline header button are the
  operator's binding Round 14 choice (Round 14 SPEC section 2.1 C2, section 2.2 rules 8 and 10), the
  same kind of authority as C9 A. UIG2-D22 now keeps them by default (only the native title at the
  limit goes) and 15.2 holds the change for the user's answer.
* **Runbooks' one-item menu.** The read-only Runbooks header shows a **More actions** menu with a
  single item, which H3 forbids (a menu is for two or more). UIG2-D29 makes it a ghost **Export
  all** button.

# HUNT part 3, step B (the Console): as built

Round 20, package HUNT, SPEC section 8 part 3, the Console step: REV-04 (the Hunts page and the
enable flow, SPEC 6) with its small edits elsewhere in the Console, and the checks of SPEC 9.3.
Branch `r20/hunt-3`, on top of step A (`STEP-3A.md`). Step C writes the Help Center pages and the
screenshots for the records. Where this note and the SPEC differ, this note says what exists and
section 4 says why.

## 1. What exists

| Item | Files |
|---|---|
| The page | `webui/src/soc/hunts/` (a lazy chunk): `HuntsPage.tsx` (title row, state chip, one primary action, banners, four tabs), `ReportsTab.tsx` and `ReportView.tsx` (day list, report header, scope strip, lead cards, slots with their queries, Copy and Open in Logs, the random review, data problems, the NDJSON and CSV download), `LeadsTab.tsx` (the lead table, its keyboard, the selection bar, the lead sheet, the suppressions), `LeadCard.tsx` and `LeadActions.tsx` (the card and the Promote, Investigate, grade and Mark benign dialogs), `ScheduleTab.tsx` (When, What it reads, Limits, Expected reads, Library with ES\|QL and Copy, Owner and history, Save, Turn on, Turn off, Run now, the zone-change warning), `MetricsTab.tsx` (precision with the Wilson interval, the KPI row, leads per day, the per-method table), `EnableDialog.tsx` (R20-D3), `useHunts.ts` (the reads and the `hunts` topic's frames), `text.ts` (every sentence of SPEC 6.5), `explain.ts` (the Explain builders), `parts.tsx` |
| Library code | `webui/src/lib/api-hunts.ts` (every route of SPEC 4.5, `huntErrorCode`, `huntErrorMessage`), `webui/src/lib/hunt-zone.ts` (the zone's clock, known IANA names, the first fire), `webui/src/lib/types-hunts.ts` (`HuntScheduleState.zone`) |
| Registry and router | `registry.tsx` (`PageId` `hunts`; a Workspace child after Reports, `ScanLine`, `perm: hunts:read`; the lazy import), `router.tsx` (`hunts: { tab, run, lead }`, each the router's `navId` check; `VIEW_KEYS.hunts = ['tab']`), `nav-types.ts` (`run`, `lead`) |
| The stream | `useEventStream.ts` (channels `hunt.run`, `hunt.schedule`, `hunt.lead` on the `hunts` topic); backend `realtime.py` (the three frame names in `SSE_EVENT_TYPES`, `HUNTS_TOPIC`), `api/routes.py` (`hunts` in `_REALTIME_TOPICS`), the three engine publishers read the constants |
| Mirrors | Settings, Automation: the "Daily event review" group with anchor `automation-daily-event-review` (a line and "Open schedule"; the editor is the Schedule tab, `409 hunting_moved`), `settings-sections-meta.ts` (keywords and the anchor), `advanced-schema.tsx` (`hunting` kept out of the generic editor); Inbox `hunt_report` category (off by default with its note) in `Inbox.api.ts` and `NotificationPrefs.tsx`; the Notifications editor's "Daily event review finished" switch (`on_daily_review`, off by default); Jobs: `jobs/job-kind.ts` (the kind label, lazy), `jobs.ts` (`jobDestination` for `hunt_run` opens `#/hunts?run=`), `JobMonitor.tsx` (no terminal toast for `hunt_run`; the Inbox notice carries it); Standup: the line with "Open the report" (`Standup.tsx`, `Standup.report.api.ts`); the audit inspector opens the Hunts page for a `hunt` target (`AuditInspector.tsx`); Roles reads the `hunts` resource from the existing mirror |
| Backend, additive | `models_hunts.py` `HuntScheduleState.zone` and `engine/hunt_schedule.py` `view()` (section 4, item 1); `engine/hunt_standup.py` `_demo_line` (section 4, item 2); `webui/openapi.json` and `api-types.gen.ts` regenerated; `samples/schedule.json` gains `"zone": "UTC"` |
| Console map and knowledge | `console-map.contract.test.ts` (the Hunts page keywords, a `PAGE_TABS` overlay giving `page:hunts.leads`, `page:hunts.schedule` and `page:hunts.metrics` their own targets that open the tab, the Settings anchor; `audit event history` on the audit log); regenerated `backend/app/knowledge/console_map.json` and `manifest.json` (1,362 chunks) |
| Measurement | `docs/research/2026-12-round19/ui/measure-smoothness.mjs`: the Hunts page (owner HUNT) with its ready signal and its Leads interaction (Leads tab, Space on ten rows with Down, then `1`) |

`decide()`, `engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py` are untouched. No
new route, audit action, KV namespace, index, table, setting or dependency.

## 2. Behaviour worth knowing

- **Address.** `#/hunts?tab=reports|leads|schedule|metrics&run=<run id>&lead=<lead key>`. The
  `lead` parameter is the lead's key (16 hex), never its id; the sheet finds the lead by key in the
  Leads table. An unknown tab reads as Reports. Jobs, the Inbox and the Standup link with `run`.
- **Frames.** `hunt.run` drives the running banner and its progress bar; `hunt.schedule` reloads
  the schedule; `hunt.lead` refreshes the lead's row and an open sheet. A frame is a nudge: the
  page re-reads. While a run is in flight and the stream is not live, the page polls instead.
- **Events of a lead** are read on request ("Show the event", "Show 3 of them" when the report kept
  fewer than the lead counted), because each read is an audited source read
  (`GET /reports/{run}/rows?lead={key}`); without `sources:read` the card says how many events on
  how many sources and that reading them needs the permission. An event opens in the one
  `EventSheet`. `case_number` is text everywhere.
- **Writes.** Promote (assignee "Me", others with `cases:assign`), Investigate (shown only with
  `cases:reinvestigate`), the grades, and Mark benign as one request per method family, at the
  manage floor; in Demo every write is disabled with the Demo reason (the server answers `409
  hunt_demo_readonly` too). The Leads table's keys `1`, `2`, `3` work only while focus is in the
  table and are announced ("Graded 3 leads Useful.").
- **Zone.** Every time names its zone through `@/lib/time`; the plan's zone, else the SLA policy's,
  comes from `schedule.zone`. The Schedule tab says "The SLA policy's zone, {zone}, until you choose
  one here." while the plan has none, and offers the browser's zone when the plan is UTC.
- **Zone-change warning (HUNT2-R5).** After a zone change the Schedule tab reads the newest
  `hunt.schedule_changed` audit row and shows the unreviewed hours from its
  `tool_input.unreviewed_from` and `unreviewed_to`.
- **Enable flow (R20-D3).** One click: the dialog loads the sources when it opens, names the plan
  in a sentence, lists each source's readiness ("Tested {date}: Ready" or "Test this source first"
  with a link to its Test tab), the fields per method, the time-limit sentence when the plan may
  reach it, and "Run once now (optional)". "Turn on" stays disabled, with its reason, until a
  source is ready ("Run once now" until a source is chosen); a session that is not fresh gets the
  existing step-up first.
- **Metrics.** Precision only from 30 graded sample leads ("Not enough graded leads yet ({n} of
  30)."; per method "{n} of 30 graded"); every KPI has an Explain; leads per day is a stacked bar
  chart (New, Seen before) from the chart kit with its axes and a screen-reader table.

## 3. Checked in the seeded Demo

1440 x 900 light and dark and 390 x 844 light and dark: Reports (newest and a second report),
Leads, the lead sheet, Schedule, Metrics, Settings Automation and the Standup, axe after each
capture: 0 violations everywhere, no horizontal scroll at 390. Interactions checked: Show the event
reads and the `EventSheet` opens, the score Explain, Open in Logs (`#/logs?...q=@ip:"10.40.1.16"`),
Enter opens and Escape closes the lead sheet with focus back on the row, the enable dialog (Demo
turned off for it, then on again; axe 0, focus back to the opener), the Standup's "Open the report"
opening `#/hunts?run=<run id>` on the review of Tuesday 15 Dec 2026.

Smoothness (`measure-smoothness.mjs --pages hunts --runs 3 --axe --reduced-motion`, production
build, seeded Demo, 1x CPU), medians in ms:

| Theme | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP |
|---|---|---|---|---|---|---|---|
| light | 523 | 55 | 100 | 0.000 | 63 | 26 | 48 |
| dark | 373 | 60 | 80 | 0.000 | 60 | 10 | 40 |

Every figure is inside the "every page" budgets (cold ready 600, route ready 350, CLS 0.1); all but
the light cold ready (UIX budget 400) are inside the stricter UIX budgets too. axe 0 on the page and
on the overlays the script opens, both themes; the reduced-motion check finds no transform.

## 4. Deviations from the SPEC, with reasons

1. **`HuntScheduleState.zone` (backend, additive).** An empty plan zone means the SLA policy's
   zone, which the Console could not see: the enable dialog read "06:00 ()". The schedule answer now
   carries the resolved zone (`schedule_zone(prefs)`); no stored field changes.
2. **The Standup line in Demo Mode (backend).** Part 2's `daily_review` answered nothing in Demo
   Mode, so the line could not be seen in the Demo. It now reads the Demo's own computed store
   (never the real `hunts` store, never starting the Demo's computation), so it appears once the
   Hunts page or chat has computed the seeded reports. No age check applies to the seeded reports.
3. **The `hunts` topic was not served (part 2 bug).** `_REALTIME_TOPIC_GRANTS` gated it, but
   `_REALTIME_TOPICS` did not list it, so no frame reached a browser; the frame names were not
   registered channels. Both are fixed (first commit of this step).
4. **A lead's events are read on request**, not when the card renders (section 2): a report holds
   up to about forty leads and each read is an audited source read.
5. **The time field is a text field** labelled "Time (24 hour, HH:MM)": a time input rendered
   "06:00 AM" in a 12-hour browser locale. It refuses the SPEC 4.6 early times as before.
6. **The day list header says "Dates in {zone}"**, not "Times in {zone}": the list holds reviewed
   dates.
7. **One Demo notice.** The page shows the `DemoNotice` once; the Metrics tab says "Demo figures:
   ..." as a plain caption, and a lead repeats the Demo reason only in the lead sheet.
8. **No terminal toast for a `hunt_run` job.** The run's Inbox notice is the one notification; the
   Jobs row opens the report.
9. **Console map.** The Hunts tabs are targets of their own (`page:hunts.leads` and so on) through
   a `PAGE_TABS` overlay in the contract test. "daily event review" is not a page or anchor keyword:
   it moved "How do I export audit events to CSV?" off the audit log (`test_app_knowledge.py`), and
   the audit log gained "audit event history" for the same margin.
10. **Entry bytes.** The first cut cost 1,489 B of the stamped entry; trimmed to 698 B (HUNT holds
    700 B): the Jobs kind label moved to a lazy `jobs/job-kind.ts`, the Settings line reads the
    schedule through the shared request helper, the address keys use the router's `navId`, the
    channels share one topic list, and the enable dialog loads the Sources client when it opens.
    SPEC HUNT-D21 said 200 B; the orchestrator's budget for this step is 700 B.
11. **Two contract tests re-pinned.** `nav-titles.round14.test.ts` gains the Hunts title source
    (`hunts/text.ts`); `reports-route.test.tsx` expects the Workspace children Chat, Entity
    investigation, Reports, Hunts (HUNT-D21's placement).
12. **The Schedule tab's action bar is a solid card bar** (as the source page's Configuration
    bar), not a translucent sticky fill: the material gate allows a translucent bar only through
    `materialBar`, which is meant for page chrome at the top.
13. **The audit inspector's hunt link** takes `canOpenHunts` from the Audit page (`useCan('hunts',
    'read')`), as it takes the case and source grants.

## 5. Left for others

- **Orchestrator:** the `prompt-library.ts` line of part 3 item 1 (after CHATUI merges, DECISIONS).
- **Pre-existing, not HUNT's:** `test_chat_golden_set.py::test_golden_question_answers_end_to_end[where-are-the-runbook-settings-]`
  fails the same with this step's knowledge files and with `4b54c97c`'s (the answer cites Settings,
  Organization, Health and Discounted inference). Two Vitest files print an act warning on
  `4b54c97c` as on this branch, so `npm run test:strict` flags them: `runbookExamples.test.tsx`
  (`TrialsPanel`'s `DataTable`; INT-chat item 6 fixes it on its branch) and
  `HealthSection.review.test.tsx` (a `Tooltip` in the HX-2 Refresh test, HEALTH's).

## 6. What step C must document

- The Help Center pages of SPEC 10.1 (`threat-hunting.md`, `daily-event-review.md`,
  `hunt-use-cases.md` with its generator, `intelligence/hunt-library.md`,
  `development/hunt-evaluation.md`; `sources/event-logs-by-push.md` exists) and HUNT's sections of
  the shared pages (permissions, API, configuration, chat, background jobs, automation), then the
  knowledge corpus again.
- From this step, in `daily-event-review.md`: the page's address and tabs; the zone rule (the plan's
  zone, else the SLA policy's, named on every time); the 24-hour time field; the enable dialog's
  readiness and "Run once now"; a lead's events read on request and audited; the grading keys only
  inside the table; Mark benign per method family at the manage floor; Promote and Investigate with
  their grants; precision from 30 graded sample leads; the zone-change warning; the Inbox category
  and the Notifications switch both off by default; the Jobs row and the Standup line opening the
  report; the Demo's seven read-only reports.
- The screenshots of SPEC 10.6 from the seeded Demo (`docs/assets/releases/0.2.1/hunts-*.png`):
  step B's captures show the layout to expect (Reports, the lead sheet, Leads, Schedule, Metrics,
  the enable dialog, the phone view). The enable dialog needs Demo Mode off for the capture.
- The records for REL (SPEC 10.3 to 10.8), with these from step B: CHANGELOG, the Hunts page under
  Workspace, the enable flow, the Settings, Inbox, Notifications, Jobs, Standup and audit mirrors;
  known limitations, deviations 4 and 7 above are behaviour an operator sees; AGENTS.md section 4,
  `webui/src/soc/hunts/**`, `lib/api-hunts.ts`, `lib/hunt-zone.ts` and `jobs/job-kind.ts`.

## 7. Tests run

- Vitest, new (131): `hunts/__tests__/HuntsPage.states.test.tsx` (16), `ReportView.test.tsx` (13),
  `LeadCard.test.tsx` (22), `LeadsTab.keyboard.test.tsx` (15), `ScheduleTab.test.tsx` (19),
  `EnableDialog.test.tsx` (12), `MetricsTab.test.tsx` (10), `phone.test.tsx` (4), `axe.test.tsx`
  (10, every tab in both themes), `mirrors.test.tsx` (10); extended: `JobMonitor.test.tsx`,
  `standup-report.test.tsx`, `notifications.test.tsx`, `console-map.contract.test.ts`,
  `nav-titles.round14.test.ts`, `reports-route.test.tsx`, `AuditPage.test.tsx` (the hunt target
  link), `automation.render.test.tsx` (the schedule read held pending); with the registry, router, jobs, Inbox, Settings, stream and guard suites they cover,
  green. The full `npm run test:strict` result is in the step's report.
- `npm run lint` (0 errors, 0 warnings), `npx tsc --noEmit`, `npm run check:types` (no drift),
  `npm run gates` (all pass), `npm run build:app` stamped: entry 317,938 B against 317,240 B before
  (+698 B), `bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1` 34 of 34.
- `python3 scripts/check_docs.py`, `npm run gen:console-map`, `build_app_knowledge.py` and
  `--check` (1,362 chunks), backend `test_app_knowledge.py` (224), `test_hunt_standup.py`,
  `test_hunt_routes.py`, `test_hunt_run.py`, `test_hunt_demo.py`, `test_hunt_leads.py`,
  `test_sse_agent_step_channel.py`; the ruff fatal set is clean.

## 8. Review fixes (part 3, after the reviews)

| Finding | What changed |
|---|---|
| C3R-1 | `hunts/grants.ts` (new): `useHuntGrants()` mirrors the server's role floors while role-based access is off with sign-in on (`MANAGE_FLOOR` super_admin and soc_manager; `RUN_FLOOR` adds analyst_tier2, analyst_tier1, responder; `INVESTIGATE_FLOOR` super_admin, soc_manager, analyst_tier2), as `routes_hunts._floor` does. The title row, the Schedule tab, `useLeadGrants` (grades, Promote, Investigate, Mark benign, removing a suppression) and the enable dialog's Run once now read it. |
| C3R-2 | The zone-change warning filters with `event: "hunt.schedule_changed"` (the structured action), not `action` (the action type). |
| X3X-8 (in part) | The warning reads the audit log only while the review is on, for a viewer who may run or change it and read the audit log, once per plan revision in a browser session (`resetZoneGapCache` for tests). Each read is still an audit log view (known limitation; HUNT2-R5 allows no new wire field this round). |
| C3R-3 | `SPEND_BOUNDS` (0 to 5, 0 to 20, 0.1 to 0.9, as `HuntingSpend`) bound the three spend fields. |
| C3R-4 | `useHunts.listAllHuntReports` follows `next` (from the day after it, dropping repeated runs; at most three pages of 100); a linked `run=` opens that run (its report, or "This report is no longer kept"), never the newest. |
| C3R-5 | Turn on and Turn on again need `sources:read` beside `hunts:manage`; without it the title row's button stays focusable with the reason as its tooltip ("Turning the review on also needs permission to read sources.") and the Schedule tab's is disabled with it as its title. |
| X3X-1 | Day toggles are plain toggles: pressed reads `border-primary bg-primary/10 text-foreground` with a check glyph (`DAY_ON`), unpressed a quiet outline; forced colours outline the pressed day. |
| X3X-2 | Never enabled, on the Schedule tab the title row's action is **Turn on** (the enable dialog); elsewhere it stays **Set up the review**. |
| X3X-4 | `leadLogsOpts` opens a pair lead with `q` = both halves (`@user:"sgupta" AND @ip:"10.20.1.0/24"`); "Open in Logs shows it" for one event. |
| X3X-5 | The enable dialog returns focus to the control that opened it (`openerRef`, with the title row's action as the fallback); each lead dialog returns focus to its own button (one ref per action; the phone menu's trigger in the compact layout). |
| X3X-6 | After "Show the event" focus moves to the first event (or the events list, `tabIndex=-1`). |
| X3X-7 | The Leads tab opens the sheet for `lead=` (with `run=`, that run's lead) once the rows hold it, and opening or closing a sheet writes or clears `run=` and `lead=`. |
| X3X-9 | Inbox preferences: a default-off category that is off reads **In-app off** (no always-on check); its note reads "Off by default. The review's owner and whoever starts a run get it unless they turn it off." Both In-app marks are named images (`role="img"`), which also clears an axe `aria-prohibited-attr` on the always-on mark that the page had before. |
| X3X-10 | Report query blocks: **Copy the request** (it copies the request as sent), "Shortened, the full request is in the audit log." beside it, and the indicator sweep's line "Watchlist and case indicators in every role field" (`QUERY_LINES`). |
| X3X-11 | Seen before in Leads per day uses the chart kit's `chart-8` grey (bars and legend). |
| X3X-12 | `METHOD_WORDS` and `FAMILY_WORDS` read the slot names ("First-seen pairs", "Rare values"). |
| X3X-13 | "Records: Events" as one phrase; the lead sheet's subtitle names the report's zone; a grading key in Demo Mode announces the Demo reason. |
| X3X-15 | A watchlist entry stacks below `sm` (Kind and Remove, then Value and Note at full width); on a phone By method is a list of rows in the `ListRows` pattern (plain markup: importing `ListRows` added the `list-row` and `route-link` chunks to the entry's preload map, 7 B over HUNT's 700 B). |

Tests: `HuntsPage.states.test.tsx` (floors, the Schedule tab's Turn on, Turn on without
`sources:read`, focus return, `lead=`, the index paging, a linked run), `ScheduleTab.test.tsx`
(floors, day toggles, spend bounds, the zone warning's filter, state and session cache, the
watchlist row), `LeadCard.test.tsx` (floors, the pair query, the singular, focus after Show the
event, focus back to each action), `LeadsTab.keyboard.test.tsx` (the Demo key, the sheet's
zone), `MetricsTab.test.tsx` (the grey, the phone list), `ReportView.test.tsx` (Copy the
request, the sweep's line, the shortened note, Records: Events), `mirrors.test.tsx` (In-app
off).

Checked in the seeded Demo (ports of this step): the Metrics tab reads 7 runs, 66 leads and 11 reads
a run; Seen before is 4.64:1 (light) and 8.16:1 (dark) against its panel; a pair lead's Open in
Logs opens `@user:"sgupta" AND @ip:"10.20.1.0/24"` with its one event; Show the event moves focus
to "Open event at 08:58:06 from Elasticsearch (ECS logs)"; with Demo Mode off, the never-enabled
Schedule tab's title row reads Turn on, Tue and Sat off read `aria-pressed=false` drawn quiet, and
Escape in the enable dialog returns focus to the Schedule tab's Turn on; Health reads the daily
event review "Paused, Demo mode"; axe 0 on every capture. Stamped entry 317,935 B (+695 B over
317,240 B), `bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1` 34 of 34.


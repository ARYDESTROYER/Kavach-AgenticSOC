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

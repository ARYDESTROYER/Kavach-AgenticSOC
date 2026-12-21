# LOGS: hand-off to REL

What REL's records need from LOGS (investigator log access, and alerts and event logs told apart),
written at the end of part 2 step B. REL edits `CHANGELOG.md`, `docs/releases/**`,
`docs/assets/releases/**` and the round records; LOGS edits none of them. Every figure below was
measured on branch `r20/logs-2`; the integrated tree may move them.

## 1. CHANGELOG `[Unreleased]` lines

From LOGS SPEC section 10, as built:

- Investigations can read all your log sources (Settings, Advanced, Investigator log access; off by
  default).
- Chat and investigations tell alerts from event logs, and never call records from an undeclared
  feed either.
- Every log read by chat or an investigation is written to the audit log before it is sent.
- A shared read limit per source keeps chat ahead of investigations.
- Each investigation's reads are listed on the AI investigation tab with their queries and events.
- Compare reading all sources with your analysts' classifications before switching it on.
- Records on data streams now carry their feed's role when chat, investigations and the Logs page
  read them.

Two more lines from part 2 step B, if REL wants them:

- A finding on the AI investigation tab names the events it cites by source, opens each one in the
  event sheet, and shows the query that found it.
- The Logs page's Kind column and the event sheet say Alert, Event or Undeclared, with one glyph for
  each across the Console.

## 2. What's new highlight

- **Title:** See everything the investigator read
- **Text:** Each investigation now lists the reads it made on the AI investigation tab: the tool,
  the source and the entity, the kinds and the window, the result, and the query, with Open in Logs
  and View events. Findings name the events they cite on each source. Reading all sources is off
  by default: switch it on in Settings, Advanced, Investigator log access, after comparing it with
  your analysts' classifications.
- **Screenshots** (Demo, 1440 x 900). After the part 2 review fixes, take them from
  `shots/LOGS-final/` of the round's scratch folder, which replaces the `shots/LOGS-p2/` figures
  below wherever both exist: `reads-light-1440.png` and `reads-dark-1440.png` (Cited only on
  the Elasticsearch row of the fan-out), `reads-explain-light-1440.png` (the read count's
  Explain), `reads-details-light-1440.png` (a row's details with the counts by kind explained),
  `findings-light-1440.png` (the KQL reproduce query), `cites-evidence-light-1440.png` ("1 is
  on another source"), `view-events-sheet-light-1440.png` ("Event, ECS event logs feed"),
  `v1-reads-light-1440.png` and `v1-reads-dark-1440.png` (a seeded run: "1 read · IBM QRadar
  SIEM · last 24 hours", "at least 7 records"), `norun-light-1440.png` ("No log reads were
  recorded for this case's investigation."), `settings-demo-light-1440.png`,
  `settings-demo-dark-1440.png` and `settings-demo-light-390.png` (the Demo note under the
  switch and the comparison's Demo sentence), `logs-alerts-light-1440.png` and
  `logs-alert-sheet-light-1440.png` (an alert's sheet titled "Alert"),
  `chat-records-by-kind-light-1440.png` ("Counted in 16 of the 36 records"),
  `forced-colors-reads-1440.png` and `reads-light-390.png`. The part 2 figures, in
  `shots/LOGS-p2/`:
  - `reads-light-1440.png` and `reads-dark-1440.png`: CASE-000005's AI investigation tab after
    Reinvestigate, 12 of 12 reads on 6 sources, the Cited rows, Open in Logs on Elasticsearch (ECS
    logs). The lead screenshot.
  - `findings-light-1440.png` and `findings-dark-1440.png`: the finding with "Events: 1 on
    Elasticsearch (ECS logs), 1 on IBM QRadar SIEM" and its KQL query.
  - Also available: `reads-details-*-1440.png` (a row's disclosure with the window, the entity,
    the kinds and the query), `findings-sheet-*-1440.png` (the event sheet on the cited QRadar event,
    "Kind and feed: Event"), `settings-*-1440.png` and `settings-on-*-1440.png` (Investigator log
    access off, and on with its controls and the comparison panel's Demo notice; not saved),
    `logs-kind-*-1440.png` and `logs-sheet-*-1440.png` (the Logs page with the Kind column, Alert
    and Event rows, and the event sheet's kind line "Event, ECS event logs feed"),
    `chat-kinds-light-1440.png` (a chat entity answer with Records 12 and "Records by kind": Alert
    9, Event 3; the chat page as this branch draws it, before CHATUI's rebuild), and
    `reads-light-390.png` and `settings-light-390.png` (phones).
- **Alt text, lead:** "The AI investigation tab of a case: a list titled What the investigator
  read, 12 reads on 6 sources in the case window, each row naming the tool, the entity, the source,
  the kinds read and the result, with Cited badges, Open in Logs and Query."

## 3. Known limitations (Version 0.2.1)

- Reading all sources (v2) is opt-in; its time default (300 seconds) is an estimate, because model
  latency cannot be measured offline. The token default (120,000) is measured on a worst-case
  planner (`MEASURE.md`).
- The per-source read limit is counted in each backend process.
- People's own reads (the Logs page, View event) are not metered by the limiter and keep their
  coalesced audit rows.
- A later separate investigation can see late-indexed events inside the same window (LOGS-D8).
- Replay runs stay on the original access (v1).
- The corpus lane uses scripted planners; its injection marker never reaches a planner, because
  the rows the investigator is shown carry no message text. The lane's forced pass covers the
  injection category instead (`MEASURE.md`).
- The comparison with your analysts' classifications does not run in Demo mode or under row-level
  data scope; its reading is recorded, never asserted, and the default stays the original access.
- The comparison's Inbox notices do not open Settings: the Inbox follows only case and job links,
  not the notice's Settings link (the link itself is in the router's form,
  `/settings?s=advanced&a=advanced-investigator-logs`, since the part 2 review).
- A run recorded before 0.2.1 lists its event lookups with the count it recorded, as a lower
  bound ("at least 7 records"): the old audit row did not say whether the count was exact. Its
  window is the original access's "last 24 hours", not two instants.
- In chat, an entity profile's "Records by kind" can count fewer records than its Records
  figure (a source that counted none by kind, or kinds counted in the rows read); the block's
  caption then says so ("Counted in 16 of the 36 records").
- Chat's compatibility mode does not count by kind.
- `@role` in the Logs query language matches undeclared records as events; the Kind column tells
  them apart.
- A verdict that cites nothing is not sent to a person by the grounding fail-safe (it acts only on
  citations it cannot verify).
- A search's kind counts on the AI investigation tab are counted in the events it returned, not over
  its whole total; when the two differ the row says "returned" ("5 events returned").
- A read filtered by record kind offers no Open in Logs on the AI investigation tab, because the
  Logs query language cannot say a kind yet (LOGS-D28).

## 4. Help Center pages touched (part 2)

- `docs/analyst/investigation.md`: "What the investigator reads" (both accesses, the opening read,
  the case window and its widening, the read cap, the read list, citations and references, the
  fail-safe, limits and cost, switching it on and the comparison).
- `docs/analyst/chat.md`: "Alerts, event logs and undeclared records"; Entity "Records", "Records by
  kind", "Matching records".
- `docs/analyst/logs-search.md`: the Kind column, the event sheet's kind line, `@role:events` and
  undeclared records.
- `docs/reference/configuration.md`: "Investigator log access" (`investigator_logs.*` and the two
  `caps` rows).
- `docs/reference/api.md`: "Investigator log access" (the four routes, the new fields, the pre-send
  `ES_QUERY` rows); the OpenAPI path count is 335.
- `docs/reference/permissions.md`: "Investigator log access".
- `docs/concepts/state-audit-cost.md`: audit before send, the outcome rows, the limiter.
- `docs/sources/feeds-mapping.md`: why a feed's role matters, and data streams.

The console map (`backend/app/knowledge/console_map.json`, from `npm run gen:console-map`) carries the
new Settings anchor "Investigator log access" (`advanced-investigator-logs`), and the knowledge
corpus is regenerated (1,330 chunks).

## 5. Measured figures

- Entry chunk, built stamped as CI builds it: **316,764 B** after the part 2 review fixes (Round 19:
  316,622 B; +142 B, inside the 150 B LOGS was given; 316,684 B before the fixes, the rest is the
  preload list naming the Explain chunk for Settings), inside the 318,986 B budget;
  bundle-first-paint 33 of 33 with `REQUIRE_DIST_BUILD=1`.
- The Console screens (`MEASURE.md`, "The Console screens"): on the AI investigation tab a whole
  cold-load layout shift of 0.026 (0.003 while the reads load), the longest task at most 104 ms,
  total blocking time at most 124 ms; Settings, Advanced 0.000 shift; interaction to next paint on
  the run picker at most 112 ms, the row disclosure at most 56 ms, the Settings switch at most
  64 ms; every figure inside the Round 19 "every page" budgets.
- axe: 0 violations in both themes on the AI investigation tab (a run that read all sources, with a
  row open, and an original-access run) and on Settings, Advanced (switch off and on); after the
  review fixes again on the seeded Demo (the read list with a row's details open, the findings,
  and Settings, Advanced with the Demo note), both themes.
- Reduced motion: no element of the reads module animates a transform.
- Investigator tokens (part 1): median 87,222, p95 88,283 on the worst-case planner; the corpus
  lane (part 2 step A): v2 evidence recall 0.956 against v1 0.000, outcome accuracy 0.911 against
  0.153, no ungrounded citation kept.

## 6. The words CHATUI's golden fixture must match

`webui/src/lib/record-kind.ts` is the one home of these; CHATUI's golden fixture
(`webui/src/soc/chat/**`) must match them exactly:

| Use | Value |
|---|---|
| A kind (cell, sheet, legend) | `Alert`, `Event`, `Undeclared` (`recordKindWord`) |
| A kind filter, plural | `Alerts`, `Events`, `Undeclared`, and `All kinds` for `any` (`recordKindFilterWord`) |
| The dimension | `Record kind` (`RECORD_KIND_DIMENSION`, the backend's constant) |
| The block title | `Records by kind` (`RECORD_KIND_BLOCK_TITLE`) |
| The entity count label | `Records` |
| The entity table | `Matching records` |
| Glyphs (lucide) | Alert `BellRing`, Event `Activity`, Undeclared `CircleDashed` (`RECORD_KIND_GLYPH_NAME`; `RECORD_KIND_GLYPH` in `soc/components/logs/RecordKindGlyph.tsx`) |
| Undeclared explanation | `Undeclared: this record's feed declares no role, so it is not known whether it is an alert or an event.` (`UNDECLARED_KIND_TEXT`) |
| Event sheet heading | `Alert`, `Event`, or `Record` for an undeclared record (`recordKindHeading`, since the part 2 review) |
| Kind tooltip without a feed | `Alert from a source without feeds.`, `Event from a source without feeds.`; a row of an older build keeps `This source has no feeds, so its records read as events.` (`noFeedKindText`) |
| Kind order | alert, event, undeclared (`RECORD_KINDS`) |
| Counts | `3 alerts, 38 events`, `1 undeclared record`: en-US numbers, kind order, zeros dropped (`recordKindCountsText`) |

The sheet's kind line (`recordKindLine`): `Alert, {feed} feed`, `Event, {feed} feed`, `Record,
{feed} feed (the feed declares no role)`, `Record (the source declares no role)`, and `Alert` or
`Event` without a feed.

## 7. Notes for the integration

- `backend/app/knowledge/answer.py` (not a LOGS file; **needs an orchestrator ruling**, review
  LOGS2-R8): `search_targets`'s default `relative` threshold moved from 0.75 to 0.78. Measured:
  "log" is in 13 of the 94 console map targets at the base; the new anchor (label "Investigator
  log access", SPEC 6.4) and the Advanced section (its owned key `investigator_logs`, which the
  dirty dot needs) make 15, and Data export then reaches 0.757 of the Audit log for "How do I
  export the audit log?" (0.737 with either one of the two alone). The anchor's keywords and the
  section's blurb do not move it (the label and the owned key keep the term), so it cannot be
  undone inside LOGS' files without changing the SPEC's label. `test_app_knowledge.py::
  test_the_destination_threshold_keeps_its_margin_on_the_audit_export_question` pins the margin
  (at least 0.01 under the threshold) so the next console map change (HEALTH, HUNT) fails there
  with the measured ratio. Either keep 0.78, or revert it and rename the anchor without "log".
- Entity examples in the Help Center change chat routing: a real Demo user name in a docs example
  ("tell me about jdoe") made the knowledge index claim the question, so the examples say "that
  address" and "that user".
- `backend/tests/test_docs_round13_records.py`: `test_agents_counts_every_feature_router` and
  `test_handoff_counts_and_names_every_feature_router` fail on this branch until the records name
  the 54th feature router (`routes_investigator_logs`, from part 2 step A), besides the known
  `test_the_start_here_records_name_the_newest_round`.
- The Logs Kind column is 100 px (Inter at 12 px draws "Undeclared" at 55 px plus the glyph); the
  case Evidence table gives its Rule column 127 px so its six columns fit the 779 px pane.
- The View event and case events routes now pass the simulator flag, so a Demo simulator's record
  reads Event (or Alert) there, as on every other Demo reader (LOGS-D20).
- The comparison panel (`investigator-logs-comparison.tsx`) draws its own compact figures with the
  comparison's reading words, rather than reusing the runbook trial view's components; since the
  part 2 review each figure has an Explain built from the runbook trial's builders in the
  comparison's words (`settings/investigator-logs-explain.ts`), and the read list's figures from
  `casedetail/reads/reads-explain.ts` (metrics `investigation_reads_used`,
  `investigation_read_result`, `investigation_read_kinds`).
- Part 2 review fixes that change a contract a merge may meet: route 2 answers `available: false,
  reason: "mode_is_v2"` whenever investigations read all sources (the last comparison's view
  stays); the View event and case events rows carry `feed_label`; `FindingsList`'s
  `onShowEvents(eventIds, elsewhere?)` passes the ids on the case's own source and how many it
  cites on other sources (`CaseDetail` and `EvidencePanel` pass `filterElsewhere` to
  `CaseEvents`); `readSourceName(read, names?)` and `rowName(read, names?)` take the sources
  list's names; the reads route marks a fan-out cited only on the sources its evidence holds.

## 8. Integration ruling INT-R11: Open in Logs for alerts

The review of the Round 20 integration relaxed LOGS-D28 for alerts only (ruling INT-R11). The
deep-link key `logRole` (only `alerts`, written into the explorer query as `@role:"alerts"`)
expresses the alert population exactly: `@role:"alerts"` matches the indices of a source's
alerts feeds, the same indices the log tools count as `alert` (`feed_record_kind`); a source
without feeds, or whose feeds declare no alerts role, shows nothing for it, as the tools count
nothing there.

- Chat (`search_logs`, `log_stats`, `investigate_entity`): an answer filtered to alerts offers
  Open in Logs with `logRole` `alerts`, under the existing rules of `logs_console_view` (named
  sources, windows, entity defaults, the other unexpressible filters). `record_kind` left
  `LOGS_UNEXPRESSIBLE_FILTERS` and is judged by `common.logs_kind_opts` (`LOGS_KIND_ROLES`). A
  fan-out source the kind filter answered without a read keeps the view only when the explorer
  shows nothing there either (`common.answered_by_kind`): an exact zero (its feeds declare roles
  but no alerts), or not searchable because its feeds declare no role. A source whose index list
  could not be listed is also not searchable, but its feeds may declare alerts that the explorer
  lists when the link is opened, so the call keeps no view, and the severity breakdown's level
  views keep only each answering source's own view, not the view over every source (review of
  this ruling, NP-1). A fan-out source that failed (a timeout or an error) still keeps the view
  of every kind, as before Round 20; the answer names it.
- `event` and `undeclared` keep Copy query: `@role:"events"` also matches records whose feed
  declares no role. `any` stays no filter.
- An alerts read of a push source's live-tail ring keeps Copy query, a rule-only one included:
  the explorer reads a ring's `@role` from the push source's role as it is set now as well as
  from each record's own, the tools from each record's own, so a source switched to alerts
  would show its earlier records as alerts there. The severity breakdown's level views follow
  the same rule.
- The AI investigation tab's reads list (`logs_link` in `routes_investigator_logs.py`): an
  alerts read opens Logs with `logRole` `alerts` only when its stored query is KQL (positive
  evidence of a native search) and it has an entity, free text or rule; a ring read, a read
  without a stored query and an event or undeclared read keep Query.
- Proof in the tests (`backend/tests/test_chat_logs_record_kind.py`): the explorer, given the
  link's query, shows exactly the records the answer counted (an entity, a source role, a rule,
  a fan-out past answered sources, and the seeded Demo per source and over every source);
  `@role:"events"` shows more than an events answer counted; a ring shows an earlier record as
  an alert that the count leaves out; a source whose index list could not be listed during the
  answer shows its alerts in the explorer afterwards, so that fan-out keeps no link.
- The Logs page counts what an alerts link opens as alerts (review of this ruling, NP-2): when
  the query that ran has a top-level, positive `@role:"alerts"` term and no top-level OR, the
  status line reads "132 alerts" and the chart **Alerts over time** under the Level and Source
  splits (`chartNoun` in `webui/src/soc/components/logs/explorer/explain.ts`); the Kind split
  keeps "records", since it names the kinds itself.
- Known limitations: the line in section 3 ("A read filtered by record kind offers no Open in
  Logs on the AI investigation tab ...") now reads: a read filtered to event logs or to
  undeclared records offers no Open in Logs, because `@role:"events"` also matches records
  whose feed declares no role; an alerts read of a push source's in-memory events offers none
  either, nor does an investigation read whose query was not kept as KQL. Add (NP-4): an alerts
  link carries only the role, and Logs resolves `@role:"alerts"` against the feeds' roles when
  it is opened, so a saved answer reopened after a feed's role changes shows the alerts the
  feeds declare then, not the ones the answer counted.
- Help Center: `docs/analyst/chat.md` ("Open in Logs for alerts, Copy query for event logs"),
  `docs/analyst/investigation.md` (Open in Logs) and `docs/analyst/logs-search.md` (Open in Logs
  on a chat result).
- CHANGELOG lines, if REL wants them: "Chat answers and investigation reads filtered to alerts
  open Logs on those alerts; event log answers offer Copy query." and "The Logs page counts
  alerts when its query keeps only alerts."

Ruling INT-R12, the same review: the Logs chart's legend leaves out a series with no records in
range (no "Undeclared 0" under the Kind split), each remaining series keeping its colour.

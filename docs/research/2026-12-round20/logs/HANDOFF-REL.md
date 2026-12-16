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
- **Screenshots** (Demo, 1440 x 900, in `shots/LOGS-p2/` of the round's scratch folder):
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
  not the notice's Settings link.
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

- Entry chunk, built stamped as CI builds it: **316,684 B** (Round 19: 316,622 B; +62 B, inside the
  150 B LOGS was given), inside the 318,986 B budget; bundle-first-paint 33 of 33 with
  `REQUIRE_DIST_BUILD=1`.
- The Console screens (`MEASURE.md`, "The Console screens"): on the AI investigation tab a whole
  cold-load layout shift of 0.026 (0.003 while the reads load), the longest task at most 104 ms,
  total blocking time at most 124 ms; Settings, Advanced 0.000 shift; interaction to next paint on
  the run picker at most 112 ms, the row disclosure at most 56 ms, the Settings switch at most
  64 ms; every figure inside the Round 19 "every page" budgets.
- axe: 0 violations in both themes on the AI investigation tab (a run that read all sources, with a
  row open, and an original-access run) and on Settings, Advanced (switch off and on).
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
| Kind order | alert, event, undeclared (`RECORD_KINDS`) |
| Counts | `3 alerts, 38 events`, `1 undeclared record`: en-US numbers, kind order, zeros dropped (`recordKindCountsText`) |

The sheet's kind line (`recordKindLine`): `Alert, {feed} feed`, `Event, {feed} feed`, `Record,
{feed} feed (the feed declares no role)`, `Record (the source declares no role)`, and `Alert` or
`Event` without a feed.

## 7. Notes for the integration

- `backend/app/knowledge/answer.py`: `search_targets`'s default `relative` threshold moved from 0.75
  to 0.78. The new Settings anchor's label adds "log" to the console map, which shifted the
  inverse document frequency enough that "How do I export the audit log?" offered a second,
  locked destination at 0.757 of the first. Every knowledge and chat routing test passes at 0.78;
  a later console map change can shift it again.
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
  comparison's reading words, rather than reusing the runbook trial view's components.

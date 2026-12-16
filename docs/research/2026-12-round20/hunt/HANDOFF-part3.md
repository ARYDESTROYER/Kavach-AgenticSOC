# HUNT part 2, items 5 to 8: as built, and what part 3 needs

Round 20, package HUNT, SPEC section 8 part 2, items 5 (REV-05, leads), 6 (the Demo's seven
reports), 7 (chat) and 8 (tests, samples, this hand-off). Items 1 to 4 are in `STEP-2A.md`; part
1's hand-off is `HANDOFF-part2.md`. Where this note and the SPEC differ, this note says what exists
and section 5 says why. Every route's answer from the seeded Demo is in `samples/` beside this file.

## 1. What exists

| Item | Files |
|---|---|
| 5, REV-05 | `engine/hunt_leads.py` (new: lead lookup and day rows, grades and month counters, listing, suppressions, metrics fold, the person's re-reads, Promote); `agents/pipeline.py` `register_held_candidate` with `_policy_matches` and `_note_promotion`; nine routes in `api/routes_hunts.py`; models in `models_hunts.py` |
| 6 | `engine/demo_hunts.py` (new); `hunt_run.QUIET`, `hunt_run.METRICS_PER_RUN` and the per-slot outcome, per-run and overall metrics rows in `engine/hunt_run.py`; `hunt_reader.LIMITER_OVERRIDE`; the Demo branches of the read routes |
| 7 | `hunt_reports` in `agents/chat_tools/hunt.py`; `ChatToolContext.hunts` and `AppState.active_hunt_store`; the `daily_review` family in `engine/chat_starters.py` and its template in `agents/chat_starter_text.py`; `where` on `search_logs` and `log_stats` (`agents/chat_tools/logs.py`, `LogFilterQuery.where_clause` and `where_kql` in `connectors/elastic.py`, the one `ADAPTER_PASSTHROUGH_KEYS` line in `agents/investigator_logs.py`); the Demo planner's `daily_review` intent in `engine/demo_chat.py` |
| 8 | `test_hunt_leads.py`, `test_hunt_promote_property.py`, `test_hunt_demo.py`, `test_hunt_chat_reports.py`, `test_hunt_role_floor.py`, `test_hunt_no_auth.py`; re-pins in `test_chat_golden_set.py` and `test_investigator_logs_adapter.py`; `samples/*.json`; the part 2 figures in `MEASURE.md` |
| Console mirrors | `webui/src/lib/types-hunts.ts` (`HuntLeadState`, `HuntGrade`, the served lead state on `HuntLead`, `HuntLeadsPage`, `HuntPromoted`, `HuntInvestigateStarted`, `HuntReportRow`, `HuntReportRows`, `HuntMethodFamily`, `HuntSuppressionsPage`, `lead_id` on `HuntSuppression`, `case_number` as text on `HuntLeadRow`); pinned in `types-hunts.pins.ts`; `openapi.json` and `api-types.gen.ts` regenerated |

## 2. The routes (prefix `/api/hunts`)

Every write is floored while role-based access is off (`403 hunts_role_required`), answers `409
hunt_demo_readonly` in Demo Mode, and writes its audit row before the write (`audited_write`; a
failed write adds `<resource>.<verb>_failed`). Both audit catalogues list every action.

| Route | Grants (floor) | Body or query | Answer | Errors | Sample |
|---|---|---|---|---|---|
| `GET /reports/{run_id}/rows` | `hunts:read`, `sources:read` (read) | `lead` (the lead KEY, 16 hex, not the lead id) or `candidates=1`; `limit` 1 to 50 (20); `offset` | `HuntReportRows {rows: [{ref, status, row}], total}`; `status` one of `ok`, `aged_out`, `source_unavailable`, `not_in_ring`; `row` is the Logs explorer's compact row, untrusted data | `404 hunt_report_not_found`, `404 hunt_lead_not_found`, `422 hunt_query_invalid` | `report-rows-lead.json`, `report-rows-candidates.json` |
| `GET /reports/{run_id}/download` | `hunts:read` (read) | `format=csv` or `ndjson` | an attachment `daily-event-review-{reviewed date}-{run id}.{csv,ndjson}`: a `report` line, one per slot, one per lead and, with `sources:read`, the lead events re-read (at most 1,000); `cost_usd` only with `cost:view`; every CSV cell defused | `404 hunt_report_not_found` | `report-download-csv.json`, `report-download-ndjson.json` |
| `GET /leads` | `hunts:read` (read) | `state`, `from`, `to` (14 days by default, at most 31), `limit` 1 to 200 (50), `cursor` (`"{date}:{offset}"`) | `HuntLeadsPage {items: HuntLeadRow[], next, more_in_reports}`; newest date first, by score within a date | `422 hunt_query_invalid` (names the 31-day bound) | `leads.json` |
| `POST /leads/{lead_id}/grade` | `hunts:run` (run) | `{grade: useful \| benign \| not_enough_information}` | the `HuntLeadRow`; the month counters move by the difference | `404 hunt_lead_not_found`, `422 hunt_query_invalid` | `demo-write-grade.json` |
| `POST /leads/{lead_id}/promote` | `hunts:run`, `cases:write`; `cases:assign` for another assignee (run) | `{assignee?}` (yourself by default) | `HuntPromoted {case_id, case_number, attached, policy_matched}` | `409 hunt_lead_already_promoted` ("This lead is already case {number}."), `409 hunt_lead_events_gone`, `422 hunt_assignee_invalid`, `403` without `cases:assign` | `demo-write-promote.json` |
| `POST /leads/{lead_id}/investigate` | `hunts:run`, `cases:write`, `cases:reinvestigate` (investigate) | `{assignee?}` | `202 {case_id, run_id}` at once; promotes first, or re-reads the members for the open case it already is | as Promote | `demo-write-investigate.json` |
| `GET /suppressions` | `hunts:read` (read) | none | `HuntSuppressionsPage {items, active, limit: 500}` | none | `suppressions.json` |
| `POST /suppressions` | `hunts:manage` (manage) | `{lead_id, method, days?: 1..180 (the plan's suppression_default_days, 30), reason?: at most 120, no "<"}` | the `HuntSuppression` (stored with the method's family); the lead row reads `suppressed` unless promoted | `409 hunt_suppressions_full`, `404 hunt_lead_not_found`, `422 hunt_query_invalid` (a method that is not the lead's) | `demo-write-suppress.json` |
| `DELETE /suppressions/{id}` | `hunts:manage` (manage) | none | `{removed: true}`; the lead row reads open again | `404 hunt_suppression_not_found` | `demo-write-unsuppress.json` |
| `GET /metrics` | `hunts:read` (read) | none | `HuntMetrics` over 90 days from at most four month documents; precision and its Wilson interval only from 30 graded sample leads; `cost_per_run` withheld without `cost:view` (`cost_withheld: true`); `demo: true` in Demo | none | `metrics.json` |

The part 2A routes answer the Demo set too: `schedule.json`, `reports.json`, `report.json`,
`runs-active.json`, `library.json`, `plan-preview.json`, and the write refusals
`demo-write-put-schedule.json`, `demo-write-enable.json`, `demo-write-disable.json`,
`demo-write-run-now.json`, `demo-write-purge.json`.

**The library.** `GET /library` serves, for a caller with `sources:read`, each hunt's `readiness`
(`[{source_id, ready, missing_fields}]` over the plan's selected sources, or every configured
source, at most eight, while none is selected; `ready` is the run's own rule: a readable source
that holds every field the hunt needs, a push source's fields matched when read) and `esql`
(`{source_id: text}`, the hunt's ES|QL over each Elasticsearch source's event indices, at most
4,000 characters). Without `sources:read` both are `null`. The Demo serves them for its
Elasticsearch source (`library.json`, retaken after the review fixes).

**Re-reads are audited in every sign-in mode.** `GET /reports/{run_id}/rows` and the download's
event lines re-read each source with its `ES_QUERY` row (the person, or `analyst` with sign-in off,
as actor; `tool_input` carries `run_id`, the lead id and the purpose) written before the read is
sent; a read whose row cannot be written is not sent and its rows read `source_unavailable`. A
report or rows read writes its coalesced `hunt.report_viewed` row with sign-in off too.

**The lead's state in the report.** `GET /reports/{run_id}` now serves each lead's `state`,
`grade`, `case_id` and `case_number` from its reviewed date's lead document, so the report and the
Leads tab agree. A `hunt.lead` frame on the `hunts` topic carries `{lead_id, state, grade, case_id}`
after a grade, promotion or suppression.

## 3. Promote and Investigate (HUNT-D17, SPEC 5.4)

`pipeline.register_held_candidate(cluster, SourceSurface.INVESTIGATE, prefs, assignee=, actor=,
history_entries=)` returns `(case, attached, policy_matched)`. Under the signature lock and the case
write hold it registers the candidate with no analyst-policy close and sets `decision_by =
ANALYST`, the assignee and the `assigned` and `hunt_promoted` history entries, so later clusters for
the signature only attach (`is_attach_only`): never forwarded, drained or closed by `apply()`. An
open case with the signature gets the events attached and the entries added, and an unowned case
(Event activity included) is taken, so its MTTA, dwell and response clocks start at the promotion.
A declared-benign policy match leaves the case open and records `policy_matched: true`. The lead's
events are re-read as the person: one `fetch_by_keys` read per native source, a ring by id, or, for
an aggregate-only lead, its members by entity and pair in the report's window; each read writes an
`ES_QUERY` row with a human actor and `surface: "hunts"` before it is sent. Investigate starts a
forced manual run (`trigger: "manual"`, the case as `target_case_id`) and answers before it runs.

## 4. Chat (HUNT-D14)

- **`hunt_reports`** (`platform`, `hunts:read`): `kind` `latest` (the newest finished scheduled or
  Demo report), `report` (`run_id`) or `leads` (`date`, the day document). It reads the active
  view's `hunts` store only (the Demo set in Demo Mode, never the SIEM). The observation holds the
  window, lead and new counts, data problems, telemetry, each slot's outcome in words, up to 40
  leads (entity, pair, methods, score, new) and the report link `#/hunts?run={run_id}`; never an AI
  note. Lead values are a source-provenance table, so they never license `lookup_indicator`; the
  methods table is code provenance.
- **`daily_review` starter**: "Walk me through this morning's daily event review: {n} leads, {k}
  new." (label "Daily event review", reason "Review of {reviewed date}"), shown when the newest
  scheduled report finished within 36 hours with a lead (any Demo report counts). It reads the store
  without waiting (`active_hunt_store(wait=False)`), so the starters never start the Demo's
  computation: in Demo Mode the card appears once a Hunts read or `hunt_reports` has computed the
  set. With `BASE` 38 it ranks below the case cards in the busy seeded Demo.
- **`where` on `search_logs` and `log_stats`**: a condition in the filter grammar, checked under
  `FieldPolicy.MODEL` (`@role`, `@source` and `@feed` refused) and compiled for one native
  Elasticsearch-family source into `LogFilterQuery.where_clause` beside its KQL; with several
  sources, a ring or no field capabilities the tool answers "Invalid input: where reads one
  Elasticsearch source; name it with source_id (hunt_analyze applies conditions across sources)".
  The investigator adapter admits and forwards it through
  its one `ADAPTER_PASSTHROUGH_KEYS` line (confirmed: both tools' schemas list `where` as a string
  of at most 2,048 characters; the other tools still refuse it).
- **Demo**: the planner answers "walk me through this morning's review" and the starter from the
  Demo reports at $0, with a follow-up to investigate the first lead's entity.

## 5. Deviations from the SPEC, with reasons

1. **The `S - 6` Demo pin.** 4.13 pins a first-seen lead on `r.alvarez` with `srv-dc03`. Slot 2
   ranks sign-in pairs before host pairs (HUNT-D10, 9.1 item 71, as built in part 2A), and that day
   has at least four new sign-in pairs, so the host pair falls under the slot's cap of four. The two
   SPEC rules conflict; the test asserts every other pin for seven start weekdays and says why this
   one is left out. Raising the first-seen cap, or ranking host pairs of a host with no user in the
   history first, would restore it; either is a scoring change for the orchestrator to decide. The
   part 2 review raised it again (HUNT2-R9); it stays open for that ruling, before part 3's
   screenshots.
2. **`where` takes one source.** The grammar compiles against one source's field capabilities, so a
   fan-out across sources, a push ring or a source without capabilities is refused with a sentence
   rather than silently matched in Python on some sources and natively on others.
3. **A suppression names one method.** `POST /suppressions` takes the `method` (one of the lead's
   methods, stored as its family); Mark benign on a lead found by two families is two requests.
4. **Plan preview in Demo.** `POST /plan/preview` previews the deployment's real plan while Demo is
   on (it reads no source and changes nothing); the Demo plan itself is shown by `GET /schedule`.
5. **The Demo metrics month counts 16 runs.** The seven reports, plus nine earlier days that carry
   the nine earlier graded sample leads as plain counts (one run each), so the month reads 30 graded
   sample leads and a precision with its interval.
6. **Investigate on a promoted lead** re-reads its members as the person to rebuild the cluster and
   keeps the open case's signature, so the forced run works the same case.

## 5b. The part 2 review fixes (HUNT2-R1 to R8)

- **A review turned off reads nothing more (R1, HUNT-D4).** `POST /schedule/disable`, and
  `POST /schedule/enable` when it starts a new generation, end an unfinished scheduled run in the
  same compare-and-set write (`hunt_schedule.end_scheduled_claim`): a claim with no job is cleared
  and its day reads `failed (cancelled)` with its `hunt.day_failed` row; a claim with a job keeps
  `active_run` and `stop_ended_claim` asks the job to stop (a queued job ends at once and its day is
  ended; a running one stops at its next slot boundary and keeps what it read in a report that
  reads `failed (cancelled)`). A claim records the `generation` that made it; the loop's repair
  submits a claim only while the schedule is `on` in that generation (`claim_current`), else ends
  it `failed (cancelled)`; the claim's write refuses a schedule whose generation moved since the
  pass read it. A scheduled run checks `state == "on"` and its generation at start and at every
  slot boundary and ends `failed (cancelled)`, job `cancelled`, when either moved.
- **`catch_up_hours` 0 (R2).** Lateness is measured against `catch_up_window(prefs)`, the setting
  but never less than two loop passes (120 seconds), so the first pass after the fire claims it and
  a manual run whose job is being created is never cleared as stale.
- **Next fire after a zone change (R5).** `next_fire(..., recorded=)` skips a fire date that
  already holds a day record (a zone moved west can put the next local fire date on one), so
  `GET /schedule`, the `hunt.schedule` frame, the health row and the Run now refusal advertise only
  a run that will happen. `PUT /schedule` names the span a zone change leaves unreviewed while the
  review is on (`zone_change_gap`) in its `hunt.schedule_changed` row (`tool_input.unreviewed_from`
  and `unreviewed_to`, and the summary); nothing on the wire changed, so the Schedule tab may say
  it later from that row.
- **The plan at run time (R6).** The run works to `hunt_run.run_plan(plan, job items)`: a slot
  turned off after the job was created reads "Not run: off" and reads nothing; one turned on after
  it waits for the next run; the read plan and the reservations agree with what runs.
- **No report after a reset (R7).** Every report write (each slot end, the time limit, finalize
  and a stopped run's end) first checks that the schedule still names the run; a reset or factory
  reset that cleared it leaves no report, index row, lead rows, metrics or notice behind.
- **Notices with stored custom roles (R8).** The run and pause audiences resolve the stored
  custom-roles document merged with the settings' roles, once per notice, as the owner check does.

## 6. Measured (SPEC 9.4, part 2; details in `MEASURE.md`)

- The Demo's first read of a Hunts route (the seven reports, single flight): 11.1 seconds in the
  seeded Demo, 10.7 seconds on the light stack the tests use, on a shared four-CPU machine. The
  in-memory fake's scan matching is most of it; later reads answer at once.
- The largest canary report core 14,431 B and detail 24,214 B (bounds 256 KiB each); one review
  on the canary corpus 2.2 to 2.6 s; one full-corpus review (42,161 documents) 16.7 s.
- The canary lane at 50 seeds passes in 2 min 47 s; recall over all seeds: watchlist 50/50,
  first-seen sign-in 50/50, rare process 46/50, fail then success 41/50, burst 50/50.

## 7. What part 3 must do

- The Hunts page: the Leads tab over `GET /leads` (the cursor, `more_in_reports`, the state and
  grade from the rows), grade buttons, Promote with an assignee picker (`cases:assign` for another
  person; `422 hunt_assignee_invalid`), Investigate (`202`, then follow the AI run on the case), the
  events of a lead from `GET /reports/{run_id}/rows?lead={lead key}` (note the key, not the id), the
  download menu, the Suppressions list and Mark benign (one request per method family), and the
  Metrics tab (precision only from 30 graded sample leads; "Demo figures" when `demo`).
- Listen to `hunt.lead` frames on the `hunts` topic to refresh a row.
- Show the Demo's write refusals as the `DemoNotice` and disable the write buttons in Demo.
- REV-08 (`engine/hunt_triage.py`), which turns `triage_available()` true.
- The docs: the leads, Promote, suppressions, the metrics and the chat tool on the Help Center.

## 8. Records for REL (not edited here)

- CHANGELOG: the leads (grade, Promote, Investigate, suppressions), the metrics, the report rows and
  download, the Demo's seven reports, `hunt_reports`, the `daily_review` starter and `where` on
  `search_logs` and `log_stats`.
- Known limitations: deviations 1 to 6 above.
- AGENTS.md and HANDOFF: `engine/hunt_leads.py` and `engine/demo_hunts.py` in the engine list;
  `register_held_candidate` beside the pipeline; the `daily_review` starter family; `hunt_reports`
  in the chat tools; no new KV namespace, index or table (the `hunts` namespace of part 2A holds
  the lead day, metrics and suppressions documents).

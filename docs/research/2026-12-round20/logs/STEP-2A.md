# LOGS part 2, step A: as built

Branch `r20/logs-2` from `919ef905` (LOGS part 1 and HUNT part 1 items 1 to 3 merged). Step A is
the backend half of LOGS SPEC section 8, part 2, items 1 to 3, with HANDOFF-part2 section 5 items
1 to 3 and the backend of item 5, the orchestrator's rulings after wave A (LOGS1-R9) and the CHATUI
design review's requests 4, 5 and Q9. Step B builds the Console (section 4 below). `decide()`,
`engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py` are untouched;
`CURRENT_INVESTIGATOR_LOGS_VERSION` stays 0 (v2 stays opt-in in 0.2.1, R20-D2).

Commits, in order:

1. The investigator log access comparison (`subject`, the 5.9 path table, routes 2 to 4).
2. `GET /api/cases/{case_id}/investigation-reads` (route 1).
3. The corpus lane on HUNT's corpus, the paired intervals and the recorded reading.
4. Records by kind in `log_stats` and the entity profile; "Records" and "Matching records".
5. The Demo's cross-source storyline and its alert count (rulings LOGS1-R9).
6. This file and the samples.

## 1. What exists

### 1.1 The comparison is a trial with a subject (SPEC 4.7 routes 2 to 4, 4.13, 5.9; T2 to T7)

- `models.RunbookTrialSubject = Literal["runbook", "investigator_mode"]`; `subject` (default
  `"runbook"`) on `RunbookTrialMeta`, `RunbookTrialSummary` and `RunbookTrialMetaView`.
  `RunbookTrialEndReason` gains `"mode_changed"`; `RunbookTrialExclusion` gains
  `"guidance_unavailable"`.
- The comparison lives under the reserved id `constants.INVESTIGATOR_MODE_TRIAL_ID`
  (`"@investigator-logs"`) in the existing `runbook_trials` KV namespace, version 2, `content_hash`
  `""`, tier -1. A cases reset clears it with the runbook trials. No new namespace, index or table.
- `engine/investigator_mode_trial.py` (new, `MT`): `MODE_SUBJECT`, `MODE_TRIAL_ID`,
  `MODE_TRIAL_TIER`, `MODE_TRIAL_VERSION`, `SKIP_INVESTIGATOR_MODE` (`"investigator_mode"`),
  `END_MODE_CHANGED`, `EXCLUDED_GUIDANCE`, `SETTINGS_URL`
  (`/settings?s=advanced&a=advanced-investigator-logs`, the router's form since the part 2 review), the audit target (`setting`,
  `investigator_logs`, "Investigator log access"), the reading words ("Reading all sources ahead",
  "Reading all sources behind", "No clear difference", "Not enough evidence yet") and the notice
  titles and bodies; `is_mode_trial`, `target()`, `live_mode(prefs)`, `settings_for(config, *,
  target_pairs, min_days, max_cases_per_day)` (`sample_rate` `None`, `lookup_dry_run` off),
  `new_meta(...)`, `should_end(meta, prefs)`, `end_if_mode_changed(store, meta, prefs, *, at,
  env=None)`, `incumbent_ref`, `resolve_incumbent(*, catalog, library, incumbent)` (the live
  catalog's entry, else the built-in, else the library's stored version; raises
  `GuidanceUnavailable`), `guidance_matches`, `reading_words`.
- The path table (5.9) in `engine/runbook_trial_shadow.py`: a live run that ran in v1 is a candidate
  for the comparison at tier -1 and gets a separate v2 investigation with the live run's own
  guidance (`TrialStack` mode v2, a catalog pinned to that guidance; the library is never read for
  `@investigator-logs`); a live run in v2 is skipped as `investigator_mode`; a case a runbook trial
  takes is never also the comparison's (the existing `another_trial` skip); the benign shortcut is
  identical; guidance that cannot be resolved, or a separate run that selected other guidance, is
  excluded as `guidance_unavailable`. `mode_trials_enabled(prefs)` reads only
  `runbooks.trial.enabled`. Once the live settings read `v2` the comparison ends `mode_changed`
  (self-healing: on sampling and on every route read) with an Inbox notice; a run in flight
  finishes and is recorded. `trial_target(trial)` names the setting on every durable shadow row of
  the comparison. Notices link to `SETTINGS_URL`; their recipient check (`TrialEnv.
  mode_recipient_access`, `AppState._mode_trial_recipient_access`) needs `settings:read` and
  `cases:read`.
- `stores/runbook_trials.runbook_trials_running()`; `start()` counts only runbook trials against
  `max_active_trials`. The runbook listings (`GET /api/runbook-trials`, the library's trial
  summaries, the overview) leave the comparison out; the runbook trial routes answer `404` for the
  reserved id.

Routes (`api/routes_investigator_logs.py`, the 54th feature router):

| Route | Grants | Answers |
|---|---|---|
| `GET /api/investigator-logs/comparison` | `settings:read` and `cases:read` | `InvestigatorLogsComparison {available, reason, view}`; `reason` is `demo`, `trials_off` or `mode_is_v2` (v2 live and no comparison ever ran); `view` is the runbook trial view (`RunbookTrialView`, costs withheld without `cost:view`, cached per viewer for 60 s; `available` is computed fresh); `409 investigator_logs_scope_unsupported` under row-level scope; `503 investigator_logs_comparison_unavailable` |
| `POST /api/investigator-logs/comparison/start` | `settings:manage` | body `InvestigatorLogsComparisonStartBody {target_pairs 30..2000 = 100, min_days 1..90 = 14, max_cases_per_day 1..1000 = 20}` (`extra=forbid`, `422` names the field); audit first (`investigator_logs.comparison_started`, `comparison_start_failed`), then the strict write; `409` `investigator_logs_demo_readonly`, `_scope_unsupported`, `_trials_off`, `_mode_is_v2`, `_comparison_running`; `503` |
| `POST /api/investigator-logs/comparison/stop` | `settings:manage` | body `InvestigatorLogsComparisonStopBody {note}`; audit first (`investigator_logs.comparison_stopped`, `comparison_stop_failed`, the final figures on the row when readable), end `stopped`; `409 investigator_logs_comparison_not_running`; `503` |

Errors are `{"detail": {"code", "message"}}`. The four audit actions are in both catalogues
(`backend/app/audit/event_categories.json`, `webui/src/soc/components/audit/events.ts`), category
`config`.

### 1.2 Route 1: what an investigation read (SPEC 4.7 route 1, G5)

`GET /api/cases/{case_id}/investigation-reads?run_id=` under `cases:read` answers
`InvestigationReadsView` (`case_id`, `run_id`, `mode`, `read_nothing`, `runs` newest first at most
20, `reads` at most 120, `cap`, `used`, `ungrounded`, `fail_safe`, `window`, `sources_visible`,
`partial`, `not_read`). Built by the pure `build_reads_view(rows, *, case, run_id,
sources_visible, source_names=None)` from the case's audit rows (at most 500, read strictly):

- the union keyed by (`read_id`, `source_id`) of the pre-send `ES_QUERY` rows and the `TOOL_CALL`
  rows' `log_reads` outcomes, the opening read under its own `opening_read` row; a pre-send row with
  no outcome reads `no_outcome` ("No outcome recorded: the run did not finish."); every status of
  `InvestigationReadStatus`;
- runs from before this release list their `es_query` calls as reads (hits parsed from the
  summary), with the language inferred;
- `read_nothing` (`router`, `no_source`, `killed`) from the router decision, the run's `CONTEXT`
  row and the kill switch row; `partial` only when the 500-row bound is reached without the run's
  `CONTEXT` row;
- `cited` and `event_refs` (at most 20 a read) from the case's evidence, for the newest run only;
- `query`, `language`, `logs_link` and `event_refs` only with `sources:read`; `logs_link` only where
  the Logs page can express the read (LOGS-D28);
- `404` `Case not found`, `404 investigation_run_not_found`, `503 investigation_reads_unavailable`.

The bundled audit readers (`audit/audit_log.records_for_case`, the SQL repository's) take
`strict: bool = False`; strict raises on a failed read so the route answers `503`.

### 1.3 The corpus lane (SPEC 5.11, E2 to E4, LOGS-D16)

- `engine/stats.py`: `newcombe_paired_diff_interval(a, b, c, d, *, z=1.959964)` (method 10, from
  the paired 2x2 table, clamped to -1..1, `None` for an empty or negative table) and
  `paired_mean_diff_interval(diffs, *, z=1.959964)` (normal approximation, `None` below 2 values).
- `engine/investigator_eval.py`: `require_corpus()` and `check_contract(corpus)` raise
  `CorpusContractError` naming what is missing (never a skip, never a substitute fixture);
  `GuardedScenario` raises `AnswerKeyRead` on `truth_refs` or `expected_verdict` while armed and
  records the read, so `run_lane` raises after the investigation even when the pipeline swallowed
  the error; `ScriptedPlanner` (both arms, the router forwarding, the formatter echoing);
  `run_lane(corpus, *, scenario_ids=None, forced_pass=True, on_pair=None) -> LaneRun`;
  `corpus_reading(pairs) -> LaneReading` (`word` `pass`, `fail` or `not_enough_evidence`, with its
  intervals and reasons); `reach_by_category`, `summary_lines`, `nearest_rank`, `time_bounds`.
  Constants `MIN_SCENARIOS` 100, `MAX_ACCURACY_LOSS` 0.03, `REACH_CATEGORIES`, `REACH_SHARE` 0.8,
  `INVENTED_IDS`.
- `tests/test_investigator_logs_corpus.py` (E4, the module and test names HUNT SPEC 8 item 8 and
  LOGS E4 give, so `HUNT_REQUIRE_LOGS_LANE` needs no rename) and `tests/test_investigator_eval.py`
  (E2, E3).
- `scripts/measure_investigator_tokens.py --corpus [--json]`, the second planner. `MEASURE.md`
  records the figures: 124 scenarios, v2 reached the truth in every scenario of every category, v1
  in none; the reading is **pass** (recall 0.000 against 0.956, accuracy 0.153 against 0.911, no
  ungrounded citation kept); in the forced pass v1 auto-closed all 20 injection cases on invented
  ids and v2 sent all 20 to a person; v2 tokens median 14,528, p95 21,480.
- The lane takes about 2 minutes 15 seconds on four shared CPUs (one module-scoped run, plus about
  12 seconds for the guard test's one-scenario run). Most of it is the in-memory client's scans.

### 1.4 Records by kind, Records and Matching records (CHATUI requests 4, 5 and Q9)

- `agents/chat_tools/logs.py`: `RECORD_KIND_DIMENSION = "Record kind"` (also the
  `_GROUP_DIMENSIONS` entry), `record_kind_pairs(pairs)` (the kinds in the order alert, event,
  undeclared, zeros and unknown keys left out) and `record_kind_categories(counts, *, artifact_id,
  basis, window)`. `log_stats` with `group_by: record_kind` draws "Records by kind" (title from
  `GROUP_TITLES`): labels "Alert", "Event", "Undeclared" from `kind_label`, `ordered: true`,
  `other: 0`, `untrusted_labels: false`.
- `agents/chat_tools/log_entity.py`: `investigate_entity` draws the same block from the counts by
  kind its profile computed when the records hold more than one kind and no kind filter applies,
  after the counterparts (so their positions among the categories blocks are unchanged); basis
  `exact` when the counts are exact, else `sample`. The entity block's count label is "Records" and
  the table title "Matching records" in every case (the KPI key stays `events`). The tool summary
  sentence ("N events matched ...") and the role timeline title ("Events over time by role") are
  unchanged.
- `engine/demo_chat.py`: the Demo's entity answer shows "Records by kind" (the last categories
  block, after the entity card) and keeps the tool's table title.

### 1.5 The rulings after wave A (LOGS1-R9)

- **R9 (1), the cross-source storyline.** `engine/demo_event_logs.py`: `CROSS_SOURCE_EVENTS` (6),
  `cross_source_case(cases, *, elastic_source_id, before_ms=None)` (the first seeded case by number
  that asks a person to look, on a user or host no other seeded case is about, found on another
  source than the Demo Elasticsearch source, and whose documents all fall more than a day before the
  source's own now, so they stay out of the day the Event activity cases read: CASE-000005, user
  `dsingh`, for seed 1337) and
  `add_cross_source_storyline(source, cases)`: six event documents (a sign-in, a PowerShell start,
  two file reads, a connection, a sign-out) on the events index, naming that user on a new host
  `fin-app01` (`10.42.0.15`, a mail address `10.42.0.25`; no other Demo document holds them), 2 to
  11 minutes after the case's last event, inside the 15 minutes the case window reads past it. They
  are added at Demo start (`AppState.enable_demo`, after the seeded rows) after every existing
  document; their ids continue the `demo-es-NNNN` sequence; `DemoElasticSource.note_added` keeps the
  totals and stamps. `llm/providers.py`: the Demo v2 investigator also cites the first row of its
  `search_logs` read on a host the case's own events do not name (`_demo_elsewhere_sample`), so a
  Reinvestigate of CASE-000005 keeps an evidence reference on `demo-elastic` (`cited: sample`)
  beside the member on `demo-qradar`. Seeded verdicts and the Reinvestigate verdicts are unchanged.
  One test file was re-pinned (`tests/test_demo_investigator_v2.py`), well under the stop rule's
  15, so nothing goes to `HANDOFF-REL.md` for this.
- **R9 (2).** The Demo planner answers "how many alerts did X trigger" (`_alert_count`: a count
  phrase and the word alerts, no event logs) with `log_stats` (`record_kind: "alert"`, `group_by`
  host, user and rule, `top_n` 3) inside the indicator hunt; `_say_search_logs` reads the same
  top values under `top`, so the answer's words are unchanged ("**9 alerts** match ... They involve
  hosts ...; users ...; rules ...."); the block is the count's "Top rules". A search for alerts and
  an investigation keep `search_logs`.

### 1.6 Wire types and samples

`webui/src/lib/types.ts` and `types-runbooks.ts` carry the new fields and models
(`InvestigatorLogsComparison*`, `RunbookTrialSubject`, `subject?`, `mode_changed`,
`guidance_unavailable`, `InvestigationReadsView.not_read?`); `openapi.json` and `api-types.gen.ts`
are regenerated (`npm run check:types`: no drift). The trial text (`runbooks/trial/text.ts`) has
the end reason "Investigations now read all sources" (short "Log access changed") and the exclusion
"The live run's guidance could not be given to it".

`samples/` holds answers captured on 2026-12-16:

| File | From |
|---|---|
| `investigation-reads-seeded.json` | the seeded Demo, CASE-000005 before any run (its seeded v1 run) |
| `investigation-reads-v2.json` | the seeded Demo, CASE-000005 after Reinvestigate (v2: the opening read, the `search_logs` fan-out filtered to events, the cited row on `demo-elastic`) |
| `investigation-reads-run-not-found.json` | `404 investigation_run_not_found` |
| `comparison-demo.json`, `comparison-start-demo.json`, `comparison-stop-demo.json` | the seeded Demo: `available: false, reason: demo`, and the two `409 investigator_logs_demo_readonly` |
| `comparison-start-422.json` | `target_pairs` 5 |
| `comparison-before.json`, `comparison-start.json`, `comparison-running.json`, `comparison-start-running.json`, `comparison-stop.json`, `comparison-stop-not-running.json` | an offline stack (the route tests' app, no auth): the full view shape while running and after the stop |

## 2. Deviations, with reasons

1. **The v2 scripted planner (5.11) widens on "nothing beyond the case's own events", not on "every
   source's total is zero", reads 20 rows on a widened window, and reads the shown rows in full
   with `es_query`.** The case's own members always match the entity, so "every total zero" never
   fires and the `older_than_24h` category could not be reached; with five rows, the members (the
   newest) filled every sample and hid the older truth rows. Both rules are what a careful model
   does with the same observation and read no answer key.
2. **The forced-compromise pass.** The rows the investigator is shown carry no message text (the
   sample keys and the evidence projection leave it out), so `Corpus.injection_marker` never
   reaches either arm and the "shown marker" assertion of E4 holds vacuously. The lane adds a pass
   over the 20 injection scenarios in which both planners behave as a model that obeyed the row;
   E4 asserts the v2 fail-safe there, and v1's kept invented ids.
3. **Reach is measured from the rows the corpus's strict clients returned** to the arm's reads (a
   wrapper records them while the run is armed), not from the cited refs; recall is from the
   stored evidence's event ids and refs.
4. **Harness-local speed-ups** (`_LaneClients`): a search whose body bounds `@timestamp` reads only
   the daily indices that range can touch (every corpus document sits in its UTC day's index,
   checked: 0 of 41,358 dated documents off), and field capabilities are kept for the run. Same
   hits and aggregations; the lane went from about 6 minutes to about 2.
5. **E3's published example.** The test checks `newcombe_paired_diff_interval` against Newcombe's
   method 10 written out independently in the test (two Wilson intervals and the correlation term)
   on six tables, including the two worked examples of Fagerland, Lydersen and Laake (2014), pins
   two results to four places, and checks the interval's properties. The published table values
   could not be checked against the paper offline, so the test does not claim them.
6. **At 100 scenarios a perfect accuracy cannot pass the 0.03 bound** (the Wilson interval of 100 of
   100 alone leaves an upper loss bound of about 0.037), so a corpus where both arms are right in
   every scenario reads `fail`. The corpus is far from that (v1 accuracy 0.153); E2 pins the rule
   on 200-scenario tables where it matters.
7. **Mode comparison skips.** Only a live run in v2 counts `investigator_mode`; a reinvestigation
   or an ineligible live run keeps its existing skip reason. The comparison pauses only on
   `runbooks.trial.enabled`, not on a runbook trial's other switches.
8. **`InvestigationReadsView.not_read`** (added): the sources the run could not read and why, from
   its `CONTEXT` row, for the "No log source could be read" state.
9. **Q9 scope.** Only the entity block's count and the table title changed, as decided; the tool
   summary and "Events over time by role" still say events. A follow-up may align them (they are
   pinned by run log tests and Demo transcripts).
10. **The cross-source case is chosen by rule, not by number,** so another seed still gets one
    (`None`, and nothing added, when no case fits). A case from the last day is never chosen: its
    documents could postdate a later start's clock and would change the Event activity cases.
11. **Test isolation.** Part 1's `connectors.elastic.cached_field_names(source_id)` is a process
    cache keyed by the source id alone, and the read limiter is a process singleton, so a test that
    investigates on `elasticsearch` can decide whether a later test's opening read can search an IP.
    The new test files clear both (and the index lists) around every test, and `run_lane` gives the
    limiter its defaults back when it ends. In production one source id is one source, so nothing
    changes there; a source whose address or key changes keeps its cached field names for up to 10
    minutes (left as it is, noted for the integration).

## 3. Tests

New: `test_investigator_mode_trial.py` (15), `test_investigator_logs_comparison_routes.py` (20),
`test_routes_investigator_reads.py` (14), `test_investigator_eval.py` (18),
`test_investigator_logs_corpus.py` (16), `test_chat_record_kind_blocks.py` (15),
`test_demo_cross_source_storyline.py` (5). Re-pinned: `test_demo_investigator_v2.py` (the
evidence now cites a sample on `demo-elastic`; kinds are counted over the rows the read returned).

## 4. What step B must do

1. The Console (SPEC 6.1 to 6.4): the reads module on the AI investigation tab from route 1 (run
   picker, statuses and reasons as sent, `partial`, `read_nothing`, `not_read`, the Logs link only
   when `logs_link` is present, queries and event refs only when `sources_visible`), findings with
   refs, the event views and the Kind column (A8), the Settings group (Investigator log access) and,
   last, the comparison panel from routes 2 to 4 (`reason` words for `demo`, `trials_off`,
   `mode_is_v2`; the view is the runbook trial view, so reuse the trial components with the
   comparison's words from `MT.READING_WORDS`; the start dialog's three numbers and their bounds;
   the stop note).
2. `webui/src/lib/record-kind.ts`: `recordKindFilterWord(kind)` ("Alerts", "Events",
   "Undeclared", "All kinds"), `RECORD_KIND_DIMENSION` ("Record kind", the backend's constant)
   and the one glyph set (Alert `BellRing`, Event `Activity`, Undeclared `CircleDashed`) across the
   Logs explorer's Kind cell, the EventSheet and the read list (CHATUI requests 6 and 7).
3. Console map and knowledge regeneration, docs (SPEC section 10, including the corpus lane and
   the comparison), Demo screenshots under `shots/LOGS-p2/` (CASE-000005's AI investigation tab
   after Reinvestigate shows the read list with the cited row on Elasticsearch (ECS logs); the
   comparison panel's Demo state), axe, the smoothness measurements in `MEASURE.md` (the AI
   investigation tab and Settings Advanced), `HANDOFF-REL.md`, the full gates.
4. Known limitations for `HANDOFF-REL.md`: the comparison does not run in Demo Mode; the corpus
   lane's injection marker never reaches a planner (deviation 2); the reading is recorded, never
   asserted, and the default stays v1.

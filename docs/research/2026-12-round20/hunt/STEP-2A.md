# HUNT part 2, items 1 to 4: as built (STEP-2A)

Round 20, package HUNT, SPEC section 8 part 2, items 1 (contracts), 2 (REV-01), 3 (REV-02) and 4
(REV-03): the daily event review's backend up to the leads. Built on `r20/hunt-2` from `3cce5514`
(part 1 and its review fixes, LOGS part 1 merged). STEP-1A and STEP-1B hold part 1. Where this record
and the SPEC differ, this record says what the code does; section 5 lists every deviation with its
reason. Items 5 to 8 of part 2 and all of part 3 are not built; section 6 says what they must do.

## 1. What exists

| Item | Files |
|---|---|
| 1, contracts | `backend/app/constants.py` (`HUNTS_NS = "hunts"`, `HUNT_LEDGER_SURFACE = "hunt"`, `HUNT_ACTOR = "daily_event_review"`, `NotificationCategory.HUNT_REPORT`, `JobKind.HUNT_RUN`), `backend/app/config.py` (`HuntingConfig` and its parts, the repair, `Preferences.hunting` with the `Preferences` after-validator, `NotificationTriggers.on_daily_review`), `backend/app/models_hunts.py` (the review's wire models beside part 1's), the `models.py` line (`AuditTargetType` gains `hunt`), the `hunts` resource in `backend/app/rbac/policy.py`, both audit catalogues (`event_categories.json`, `webui/src/lib/audit/events.ts`), `backend/app/stores/hunts.py`, the cases-config mapping property in `backend/app/es/indices.py`, the webui mirrors (`types-hunts.ts`, `types-hunts.pins.ts`, `types.ts`, `types-audit.ts`, `Roles.api.ts`, `roles-default.json`) and `npm run gen:types` (`openapi.json`, `api-types.gen.ts`) |
| 2, REV-01 | `backend/app/engine/hunt_schedule.py` (the tick), `hunt_health.py` (the health row), the loop `_hunt_scheduler_loop` and `hunt_store` in `backend/app/state.py`, `backend/app/api/routes_hunts.py` (the 54th feature router), `409 hunting_moved` in `api/routes.py` (`_guard_hunting_settings_change`), the `hunts` realtime topic (`_REALTIME_TOPIC_GRANTS`) |
| 3, REV-02 | `engine/hunt_plan.py`, `engine/hunt_jobs.py`, `engine/hunt_run.py` (the job handler, the slots, finalize), `engine/hunt_notify.py`, `engine/hunt_standup.py`, the handler and Inbox rule in `engine/jobs.py`, `422 hunt_run_not_submittable` in `api/routes_jobs.py`, the template and dispatch in `notifications/templates.py` and `notifications/dispatch.py`, `daily_review` on `GET /api/standup/report` (`api/routes_standup.py`), the reset and factory changes in `engine/reset.py`, the export group in `api/routes_export.py` with `HuntStore.export_rows`, the rollback lane plants in `scripts/rollback_lane.py`, and `REVIEW_SOURCE_FIELDS` plus the `fields` parameter in part 1's `engine/hunt_primitives.py` |
| 4, REV-03 | `engine/hunt_scoring.py` (pure: the entity table, points, merge, caps, the review sample, the pre-rank), `engine/hunt_review.py` (pure: seeds, the sample's scoring, telemetry with fill rates, clock skew, late data, silent feeds) |
| Tests | new: `test_hunt_config.py`, `test_hunt_store_sizes.py`, `test_hunt_schedule.py` (21), `test_hunt_schedule_dst.py` (6), `test_hunt_run.py` (15), `test_hunt_audit_before_send.py` (3), `test_hunt_read_accounting.py` (6), `test_hunt_scoring.py` (24), `test_hunt_random_review.py` (11), `test_hunt_notices.py` (7), `test_hunt_reset_export.py` (4), `test_hunt_routes.py` (18), `test_hunt_owner_check.py` (10), `test_hunt_cost_withholding.py` (2), `test_hunt_standup.py` (2), the shared `tests/hunt_run_support.py`; extended: `test_hunt_canaries.py` (recall and false leads, 12 in all). Re-pinned: `test_round15_wp4_es_mapping.py` (the mapping), `test_round14_contracts.py` (the roles mirror), `test_email_templates.py` (six built-in templates), `test_round4_wave4_wiring.py` (four scheduler loops) |

## 2. Names and signatures

### `engine/hunt_schedule.py`

- `WORKER = "daily_event_review"`, `TICK_SECONDS = 60`, `BACKFILL_DAYS = 7`, the floors
  `MANAGE_FLOOR`, `RUN_FLOOR`, `READ_FLOOR`, `INVESTIGATE_FLOOR` (role sets used while RBAC is off),
  `SCHEDULED_GRANTS` and `MANUAL_GRANTS`, `MISSED_SENTENCES`, `FAILURE_SENTENCES`, the three pause
  sentences, `HEALTH_PAUSED_REASONS = ("demo", "setup", "kill_switch", "owner_lost", "manual")`.
- Time: `schedule_zone(prefs) -> (tzinfo, name)`, `local_instant(day, at, tz)` (a gap moves forward,
  a fold takes the first), `fire_instant`, `review_window(reviewed, tz, now=, delay_minutes=)` (the
  reviewed local day, end clamped to `now - delay`), `manual_window(prefs, now)` (the last 24 hours),
  `due_fire_dates(prefs, now=, enabled_at=)` (at most 8, the backfill), `next_fire(...) -> HuntNextFire`.
- The schedule document: `blank_schedule()`, `with_defaults(doc)`, `day_record`, `put_day` (at most
  120 day records), `manual_runs_today`, `new_run_id()` (`hunt-<12 hex>`), `new_salt()`,
  `pause_sentence(doc)`, `view(doc, rev, prefs, now=, auth_enabled=, ...) -> HuntScheduleState`.
- `owner_check(state, owner, generation, scheduled=) -> OwnerCheck` (`alive`, `lost`, `unverified`);
  the generation is the owner's token generation at enable time.
- `tick(state, now=None) -> TickResult`: repair first (`repair`: an active run whose job is terminal
  or gone ends its day), then the gate (`_gate`: demo, kill switch, setup), the owner check, the claim
  of the oldest due fire date (one CAS takes the day and `active_run`), `submit_scheduled`; a gated or
  ownerless due date is recorded `missed` with a `hunt.day_missed` service row; `pause(...)` writes
  `hunt.schedule_paused` and notifies.
- `write_day_row(state, generation, record)`: the `hunt.day_missed` or `hunt.day_failed` row, with
  `event_id` `hunt-day:<generation>:<fire date>` (colons) and `request_id`
  `hunt-day.<generation>.<fire date>` (dots), so a retried tick never writes two.
- `publish_schedule(state, doc, now=)`: a `hunt.schedule` frame on the `hunts` topic.

### `engine/hunt_plan.py`

- `FIXED_READS = {"first_seen": 2, "rare": 1, "random": 4}`, `INDICATOR_GROUPS` (ip, domain, hash),
  `TRIAGE_READS_PER_LEAD = 4`, `LIBRARY_MAX_READS = 10`.
- `compute(plan, sources, indicator_groups=None) -> HuntPlanReads` (per slot reads, the total, the
  first slot over the cap); `per_source`, `over_cap_sentence`, `library_plan(remaining, hunts, sources=,
  slots=)`.
- Readiness: `static_readiness(prefs, source_id)`, `test_passing(report, now)` (a `ready` or
  `warnings` source test within 7 days), `readiness(state, prefs, source_ids, now=) -> list[SourceReady]`,
  `last_tests`.

### `engine/hunt_jobs.py`

- `SLOT_ITEMS` (`indicators`, `first_seen`, `rare`, `random`, `library_1`, `library_2`,
  `lead_triage`) and `FINALIZE = "finalize"`: the job's item journal (`slot_items(plan)` keeps the
  ones the plan turns on).
- `HuntRunParams` (run id, kind, reviewed date, window, zone, owner, generation, plan hash, seed
  inputs), `plan_hash(plan)`, `slot_items(plan)`, `JobNotCreated`.
- `submit_scheduled(state, doc=, active=, now=)` and `submit_manual(state, actor=, generation=,
  run_id=, reviewed_date=, ...)`: both create a `hunt_run` job with the frozen grants
  (`sources:read`, `hunts:run`, and `hunts:manage` for a scheduled run). `POST /api/jobs` refuses the
  kind.

### `engine/hunt_run.py`

- `start_manual(state, actor=, generation=, context=, now=) -> (run_id, job_id)`: one audited write
  (`hunt.run_requested`, failure row `hunt.run_request_failed`) whose precheck answers `409
  hunt_running`, `429 hunt_runs_exhausted`, `422 hunt_no_sources` or `422 hunt_plan_over_cap`; the CAS
  takes one manual run of the day and `active_run`; a job that is not created refunds both (`503
  hunt_store_unavailable`). Errors are `ManualRunRefused(status, code, message)`.
- `run_job(runner, job, token)`: the `hunt_run` handler. `JobCancelled` ends the day `failed`
  (`cancelled`); `JobAuthorityLost` in Demo ends it `missed` (`demo`), otherwise the owner check pauses
  the schedule (`hunt_owner_lost`) or fails the day (`hunt_owner_unverified`); a superseded run writes
  no report. The job ends `succeeded`, `partial` or `failed` with `error = "<code>: <sentence>"`.
- `Run` (one per job): `read(...)` is the only way a slot reads. Before every request it checks the
  time limit, the breaker (three consecutive error, timeout or busy answers on one source), the read
  cap; it reads through part 1's `hunt_reader` with `read_class=READ_CLASS_REVIEW`, a deadline of
  `read_deadline_seconds` and LOGS' reserve, and its `before_send` callback writes one `ES_QUERY` row
  per request before it is sent (actor `daily_event_review`, actor type `service`, surface `hunt`,
  `query_text` the first body or the ring sentence, `tool_input` with `read_id`, `slot`, `method`,
  `primitive`, `window`, `phases`, `request_budget`, `kql`, `record_kind: "event"`, `on_behalf_of`,
  `status: "sent"`, `read_class`). Three consecutive audit failures stop the run (`hunt_store_down`).
- Slots: `slot_indicators` (the watchlist and the external indicators of true-positive cases of the
  last 30 days, one read per indicator group), `slot_first_seen` (`FIRST_SEEN_KINDS`: user and source
  network for sign-ins, user and destination host for network, with `NOT event.outcome:failure`),
  `slot_rare` (`rare_field(reviewed_date, sources)` rotates `RARE_FIELDS` by day number over the
  fields the sources have), `slot_random` (the random review, below), `slot_library` (two slots, the
  rotation of part 1's `hunt_rotation.rotate`, `ROTATION_OVERRIDE` for the canary harness only).
- `slot_random`: a seeded sample with `REVIEW_SOURCE_FIELDS` (part 1's fields plus `event.ingested`),
  split across sources by the window totals read earlier (equal when unknown), `RarityHistory` on the
  sampled values, the fail-then-success `SequencePrimitive` with a one-hour lookback,
  `HourOfWeek` for the top 20 pre-ranked entities, then `hunt_review.score_sample`; the report's
  `random_review` holds the candidates, the strata with fill rates and the telemetry.
- `finalize(run)`: suppressions, per slot caps, merge, `cap_run`, the lead index (new or seen
  before, with `earlier_reports` and `first_report_date`), the review sample, the report state,
  the lead day document, the index, the month's metrics, the day record, the `hunt.run` frame, the
  notices and the Standup cache.

### `engine/hunt_scoring.py` (pure)

- `POINTS` (indicator 40, first_seen 25, first_seen_success 10, rarity up to 20, library 30,
  fail_then_success 15, outside_hours 10, busy 15), `CANDIDATE_POINTS = 10`, `BUSY_MIN_EVENTS = 50`,
  `BUSY_FACTOR = 10`, `PER_STRATUM = 5`, `PER_ENTITY = 3`, `MAX_LEADS = 40`, `REVIEW_SAMPLE = 3`.
- `entity_of(doc) -> EntityRef | None` (the HUNT-D38 table by event category), `is_internal`,
  `network_of` (a /24 or /64), `kind_of_field(path)`.
- **Lead identity**: `lead_key(kind, value, pair_kind=None, pair_value=None)` is the first 16 hex of
  `sha256("kind|value|pair kind|pair value")`; a lead id is `<run_id>.<lead_key>`. `tie_hash(seed,
  key)` breaks ties.
- `rarity_points(count, total, complete=)`, `rarity_component(...)`, `hour_counts`, `outside_hours`,
  `busy(entry, weekday, hour, day, history_days=)` (at least 50 events and at least ten times the
  median of the same weekday and hour on the other days of the history, a missing day counted as 0;
  failures are not part of it).
- `Score` (components, total, `as_dict`), `Finding(method, family, slot, entity, pair, score, refs,
  event_total, basis, labels, stratum, rank)` with `.key`, `family_of(method)` (a library hunt's
  family is `library`), `order_findings`, `cap_slot(findings, cap, seed, per_stratum=, floor=)`,
  `Lead`, `merge(findings)` (one lead per key, the highest of each component), `cap_run(leads, seed,
  per_entity=3, total=40)`, `review_sample(keys, run_seed, n=3)` (the three smallest
  `sha256(seed|key)`), `pre_rank(entities, seed, limit=20)`.

### `engine/hunt_review.py` (pure)

- `review_seed(salt, source_id=, generation=, reviewed_date=, run_id=)` and `run_seed(...)`: salted
  (HUNT-D42); a manual run seeds from its run id.
- `SampledRow`, `rows_of(source_id, rows)`, `rarity_values`, `auth_users`, `ReviewInputs`,
  `indicator_component`, `score_row(row, inputs, with_hours=)`, `top_entities`,
  `unseen_in_cut_history` (a value the cut history never saw is listed as a candidate, not scored as
  first seen), `history_cut`, `score_sample(rows, inputs, seed=) -> ReviewOutcome`.
- Telemetry: `FILL_FIELDS`, `fill_rates(rows)`, `strata_with_fill(strata, rows)`, `fill_drops(...)`
  (a drop of 0.20 or more against the previous report, at least 10 sampled rows), `clock_and_lateness`
  (clock skew over 5 minutes, late data with a p95 over one hour, from `event.ingested`),
  `silent_feed(source_id, source_name)`.

### `engine/hunt_notify.py`, `hunt_standup.py`, `hunt_health.py`

- `notify_run(state, summary, principal=, sentence=, gap=)`: the Inbox notice to every user who may
  read hunts (the floor while RBAC is off) and has not turned the `hunt_report` category off, at most
  200; `notify_paused(state, sentence)` to the managers. The channel line goes through
  `dispatch.dispatch_daily_review(summary)` (only with `on_daily_review`), template id `daily_review`.
- `hunt_standup.daily_review(state, now=)`: the newest scheduled report finished within 36 hours,
  from the index with a 60 s cache; `drop_cache()`.
- `hunt_health.health_row(state, loop, gated=)`: the `daily_event_review` row (`cadence: "daily"`,
  `local_time`, `zone`, `next_run_at`, `paused_reason` from the closed set, `processed` = the last
  success's leads).

### `stores/hunts.py`

Keys in the `hunts` namespace: `schedule`, `suppressions`, `index`, `lead_index`, `r-<run_id>` (the
report core), `x-<run_id>` (the report detail), `l-<reviewed date>` (the lead day document),
`m-<yyyy-mm>` (the metrics month). `HuntStore(kv)`: `read`, `read_doc`, `mutate(key, change,
expected_rev=)` (strict CAS, four retries, `RevisionConflict`), `blank`, `read_report(run_id)`,
`write_report(run_id, core, detail)` (detail first, then core: the core makes a report visible),
`export_rows(plan)`; `HuntStoreUnavailable` on a store failure. Reports are listed from `index`;
the purge and the resets delete by key prefix (`engine/reset.py`, `clear_hunt_reports`).
Every document has a bound in `BOUNDS` and a `fit_*` trimming in a fixed order (`CORE_STEPS`,
`DETAIL_STEPS`); `test_hunt_store_sizes.py` fills each to its bound.

Shapes items 5 to 8 read and write:

- A lead (in the report core): `lead_id`, `lead_key`, `methods` (at most 6), `entity`, `pair`,
  `score`, `new`, `earlier_reports`, `first_report_date`, `labels`, `event_refs` (newest 5),
  `refs_dropped`, `event_total`, `event_total_basis`, `record_kind: "event"`, `review_sample`,
  `ai_note: null`.
- A lead day row (`l-<date>.rows[]`): `lead_id`, `run_id`, `reviewed_date`, `entity`, `pair`,
  `methods`, `score_total`, `new`, `review_sample`, `event_total`, `state: "open"`; the document also
  has `more_in_reports`. A rerun of the same day replaces its own rows only.
- The lead index (`lead_index.keys[lead_key]`): `[first day number, last day number, reports,
  method bits]` (bits in the order indicators, first_seen, rare, random, library).
- A metrics month (`m-<yyyy-mm>`): `methods` (at most 16) and `days[date]` with `m[method] = [9
  counters]` (index 0 leads, 1 new leads; 2 to 8 are left at 0 for the grade routes), `runs`, `reads`,
  `cost`, `seconds`, `data_problems`, `outcomes`, `missed`.
- A suppression row (`suppressions.rows[]`): the run reads `method` (the method **family**:
  `indicators`, `first_seen`, `rare`, `random` or `library`), `lead_key` and `expires_at` (ISO); an
  expired row is ignored.

### Routes (`api/routes_hunts.py`, prefix `/api/hunts`)

Built: `GET /schedule`, `PUT /schedule`, `POST /plan/preview`, `POST /schedule/enable`, `POST
/schedule/disable`, `POST /runs`, `GET /runs/active`, `GET /reports`, `GET /reports/{run_id}`
(coalesced `hunt.report_viewed`), `DELETE /reports`, `GET /library`. Each write is audited before it
is visible and answers `409 hunt_demo_readonly` in Demo Mode; floors are in `FLOORS` and
`FLOOR_MESSAGES`; `withhold_cost` removes the spend plan without `cost:view`.

### Audit actions written

`hunt.schedule_enabled`, `hunt.schedule_disabled`, `hunt.schedule_changed` (and their `_failed`
rows), `hunt.schedule_paused`, `hunt.day_missed`, `hunt.day_failed`, `hunt.run_requested`,
`hunt.run_request_failed`, `hunt.slot_finished`, `hunt.report_viewed`, `hunt.reports_purged` (and
`_failed`), plus one `ES_QUERY` row per read request. The lead, suppression and download actions are
in both catalogues but nothing writes them yet.

## 3. Behaviour worth knowing

- **One active run.** `active_run` in the schedule document is the lock for both kinds; a scheduled
  claim finding a manual run waits (the day stays due); a manual request finding any run answers
  `409 hunt_running`.
- **The owner.** Enable records the caller, the caller's token generation and whether sign-in was
  off. Each tick and each slot boundary checks that the owner still exists, is enabled and holds the
  grants (the floor while RBAC is off); a lost owner pauses the schedule (`owner_lost`), an owner who
  cannot be checked fails only that day.
- **Partial and failed.** A slot that read some sources and not others is `partial`; the report is
  `partial` when any slot is, `failed` when no slot ran. A time limit marks the rest `not_run` with
  `time_limit` and the report carries `failure_code: hunt_time_limit`.
- **Restarts.** A lease lost mid-slot leaves the item `processing`; recovery marks it failed, the slot
  `inconclusive` and the report flag `slot_interrupted`; finished slots are not read again.
- **Reset.** A cases reset clears the report documents, the index, the lead index, the lead day
  documents and the metrics months, keeps the schedule and the suppressions, and cancels an active
  run first. The factory reset clears the namespace. Export writes the plan, the schedule without
  owner, generation or salt, every report, lead row, suppression and metrics month, each row wrapped
  as `{"kind": ..., <kind>: ...}`.

## 4. Gates run on this branch

- Every new and re-pinned test file above, plus the files that pin behaviour this part changed
  (audit catalogues and record fields, RBAC and roles, jobs and the jobs routes, notifications and
  templates, the Standup, resets, exports, the rollback compatibility tests, the scheduler wiring,
  settings round trips, the realtime and SSE tests, the route auth coverage, the health runtime,
  every `test_hunt_*.py` of part 1) and `scripts/test_rollback_lane.py` with
  `scripts/test_check_ci_contract.py`: all pass.
- Ruff fatal set: clean. `npm run check:types`: no drift; `tsc --noEmit`: clean.
- `engine/case_manager.py`, `engine/risk.py` and `engine/signatures.py` byte-identical to `919ef905`.

## 5. Deviations from the SPEC

1. **Health row with no sources.** A schedule paused for `no_sources` reports `paused_reason: null`
   (the closed set has no such value) with `enabled: true` and `gated: true`; the pause sentence
   still says why.
2. **Plan reads before the first run.** Preview and enable assume all three indicator groups (ip,
   domain, hash), the most a run can read; the run recomputes with the groups it actually has.
3. **Lead triage.** `triage_available()` is false until `app.engine.hunt_triage` exists (part 3,
   REV-08), so turning triage on answers `409 hunt_triage_unavailable` and the triage item is always
   `not_run` (`off`).
4. **Entity kinds.** Besides user, host, ip, domain and hash, a lead's entity may be `network` (a
   first-seen source network or a library hunt's CIDR value) or `value` (a field the entity table
   does not know); one network pair yields one lead.
5. **Identifiers.** Day rows use `event_id` with colons and `request_id` with dots (the request id
   grammar refuses colons).
6. **Aggregate-only leads.** Leads from first seen, rare and the distinct-count primitives carry
   counts but no event references; Promote (item 5) must re-read the members.
7. **Indicators with nothing to sweep.** Slot 1 with no watchlist and no case indicators is `not_run`
   with `not_run_reason: null`, never `partial`.
8. **Case indicators.** The external indicators taken from true-positive cases are the case entity
   when it is an outside ip, a domain or a file hash (cases hold no URLs). The rotation gets the top
   technique of the last 7 days' cases; uncovered techniques are not computed.
9. **Random sample split.** The sample is split across sources by the window totals read earlier in
   the run, equally when none is known.
10. **Run now.** `POST /runs` checks no source test (the SPEC lists none); the source's own read
    decides.
11. **Caps order.** A slot's own cap applies at the slot's end, before merging; the per entity and
    total caps after it.
12. **Busy.** The median is over the same weekday and hour on the other days of the history,
    padded with zeros to `history_days // 7 - 1` days.
13. **Lead index count.** `reports` increments once per report that holds the key.
14. **Template id.** The built-in template is `daily_review` (six built-ins now).
15. **SPEC 9.1 item 34** names a London 02:30 gap; London has none at that time. The test uses
    Berlin (02:30 on the last Sunday of March).

## 6. What items 5 to 8 and part 3 must do

**Item 5, REV-05 (`engine/hunt_leads.py`).** Build `GET /leads` (from the `l-<date>` documents only,
at most 31 per request), `POST /leads/{lead_id}/grade` (update the lead row's grade and state and the
month's counters 2 to 8; write `hunt.lead_graded`), `POST /leads/{lead_id}/promote` with
`register_held_candidate` (no analyst-policy close, the `assigned` entry; refs from the lead, a
re-read for an aggregate-only lead, ring refs for push sources; `hunt.lead_promoted`),
`POST /leads/{lead_id}/investigate`, `GET/POST/DELETE /suppressions` (store `method` as the family,
`lead_key` and `expires_at`, at most 500 rows), `GET /metrics` (90 days from at most four month
documents), and the report reads `GET /reports/{run_id}/rows` and `GET /reports/{run_id}/download`
(`defuse_formula` on CSV cells, `hunt.report_downloaded`). The lead day row's `state` and the
report's lead must stay in step; the lead id splits on the first dot into run id and lead key.

**Item 6 (`engine/demo_hunts.py`).** Seeded reports, lead days and a metrics month in Demo Mode,
single flight and lazy; every route above reads the Demo set while Demo is on; the seven-weekday pin.

**Item 7.** The `hunt_reports` chat tool and the `daily_review` starter family; the `where` input on
`search_logs` and `log_stats` and its `ADAPTER_PASSTHROUGH_KEYS` line.

**Item 8.** Sample answers of every route (`samples/*.json`) and the hand-off for part 3. The name
`HANDOFF-part2.md` is already taken by part 1's hand-off in this folder; item 8 should add its own
section there or choose another name with the orchestrator.

**Part 3.** The Hunts page and the enable flow; the Notifications editor row for `on_daily_review`;
the Inbox category label for `hunt_report`; the Jobs destination for the `hunt_run` kind (today
`jobDestinationForKind` returns null for it, so the Jobs page shows no link; the server's `job_url`
is `#/hunts?run=<run_id>`); the Standup line in the Console; REV-08 (`engine/hunt_triage.py`, which
turns `triage_available()` true); the docs.

**Records for REL** (not edited here): CHANGELOG lines for the review's backend; the known
limitations (deviations 6, 8 and 9 above, the unbuilt rows and download routes until item 5); the
DEPLOY rollback line for the `hunts` namespace (SPEC 10.8); the new feature router count; the fourth
scheduler loop.

# HUNT: hand-off to REL

What REL's records need from HUNT (hunting in chat, the hunt library and use cases, the evaluation
gate, and the daily event review at 06:00 with its Hunts page and lead triage), written at the end
of part 3 step C for all three parts. REL edits `CHANGELOG.md`, `docs/releases/**`,
`docs/assets/releases/**`, `README.md`, `AGENTS.md`, `DEPLOY.md`, `docs/HANDOFF.md`, `ROADMAP.md`
and `Journal.md`; HUNT edits none of them. Every figure below was measured on branch `r20/hunt-3`
(before CHATUI and the chat integration merge); the integrated tree may move them. The as-built
notes are `STEP-1A.md`, `STEP-1B.md`, `HANDOFF-part2.md` (part 1), `STEP-2A.md`,
`HANDOFF-part3.md` (part 2), `STEP-3A.md`, `STEP-3B.md` (part 3) and `MEASURE.md`, all in this
folder.

## 1. CHANGELOG `[Unreleased]` lines

SPEC 10.3, as built (Added):

- Daily event review: every morning at 06:00 in your time zone, one background run reads the
  previous day's event logs (not the alerts) on the Elasticsearch and push sources you choose,
  finds leads by code (an indicator sweep, first-seen pairs, rare values, a seeded random sample
  and two library hunts) and writes a report with the exact queries, an Inbox notice and a Standup
  line. Off by default; a SOC manager turns it on after a passing source test.
- Hunts page (Triage, Workspace, Hunts): reports, leads with grades, Promote to a case held for a
  person, Investigate, Mark benign with an expiry, the schedule with the expected reads and the
  hunt library, and metrics with lead precision from 30 graded leads.
- Threat hunting in chat: `hunt_analyze` (distinct, sequence, first seen, rare, sample), `run_hunt`
  and `hunt_library` with six built-in hunts, a hunt outcome in the answer marked as the
  assistant's reading and checked against the hunt's own outcome, and `hunt_reports` for the
  morning's review. Every hunt says whether it read alerts, events or undeclared records.
- Hunt use cases and an evaluation corpus with a CI gate; the investigator's corpus lane runs on
  its scenarios.
- Permission `hunts` (`read`, `run`, `manage`).

More lines, as built in parts 2 and 3, if REL wants them:

- Lead triage by the investigator (off by default): the top leads of a run each get a short
  investigation in lead mode that writes a note on the lead, inside the run's read limit, its own
  spend limits and the AI budget; it never opens or decides a case.
- Turn the review on in one click from the Hunts page after a passing source test; the dialog shows
  the plan, each source's readiness and "Run once now".
- The daily event review in the rest of the Console: a Daily event review group in Settings,
  Automation; an Inbox category and a Notifications trigger "Daily event review finished" (both
  off by default); a Daily event review row on the Jobs page that opens its report; a Standup line
  with "Open the report"; the Health page's daily event review row opens Hunts; an audit record
  about a hunt opens the Hunts page.
- Chat starts with "Walk me through this morning's daily event review" when a review finished in
  the last 36 hours with a lead.
- `search_logs` and `log_stats` take a `where` condition in the Logs query language for one
  Elasticsearch source.
- A "Hunt evaluation gate" CI lane (the tool gate, the scripted planner, 50 canary seeds, the
  scenario contract and the investigator's corpus lane) in the fail-closed `CI passed` aggregate.
- Help Center: Threat hunting, Daily event review, Hunt use cases (generated), Hunt library, Hunt
  evaluation, and Send event logs to a searchable store.

Fixed (part 3, found while taking the release screenshots): a report's source chip listed every
feed of the source ("Feeds: Detections, ECS event logs" in the Demo) although the review reads the
declared Events feeds only; it now lists the Events feeds it read.

## 2. What's new highlights

Screenshots are in the round's scratch folder, `shots/HUNT-final/` (retaken after the part 3
review fixes; seeded Demo, 1440 x 900 light and dark, 390 x 844 phone, deviceScaleFactor 1); the
enable dialog and `hunts-schedule-off-*`, `hunts-schedule-setup-*` and `hunts-days-*` were taken
with Demo Mode off. File names follow SPEC 10.6 with the view appended. The fixes add
`hunts-report-methods-*` (query blocks), `hunts-pair-lead-card-*` and `hunts-pair-logs-*` (a pair
lead's Logs link), `hunts-days-*` (day toggles), `hunts-schedule-setup-*` (Turn on in the title
row), `hunts-watchlist-phone-*`, `hunts-metrics-methods-phone-*`, `health-workers-*` (Paused,
Demo mode) and `inbox-prefs-*` (In-app off). The older `shots/HUNT-p3/final/` set shows the page
before the fixes (16 runs on the Metrics tab, the old day toggles).

1. **Title:** A daily event review at 06:00
   **Text (SPEC 10.5):** Every morning the review reads the previous day's event logs, not the
   alerts, and writes a report of leads found by code, each with its exact query. Turn it on from
   the Hunts page after a passing source test; it is off until you do. In chat, the assistant can
   now hunt with code-built queries and says whether it read alerts or events.
   **Screenshots:** `hunts-reports-desktop-light.png` (lead figure: the newest Demo report, the
   day list in UTC, "Feeds: ECS event logs", the lead cards), `hunts-reports-desktop-dark.png`,
   `hunts-lead-explain-desktop-light.png` (a lead's score of 100 explained: Known indicator 40,
   First seen 25, a successful sign-in 10, Failures then a success 15, Outside its usual hours
   10), `hunts-library-desktop-light.png` (the Schedule tab's Library with the ES|QL of
   `hunt-auth-spray` open).
   **Alt text, lead:** "The Hunts page on the Reports tab: a list of seven daily reviews by
   reviewed date on the left and, on the right, the Daily event review of Tuesday 15 Dec 2026
   (UTC): Succeeded, 10 leads, the source chip for Elasticsearch (ECS logs) and the first lead
   cards with their score, method, Show the event and Open in Logs."
2. **Title:** Leads you can grade, promote or hide
   **Text:** Each lead lists the methods that found it, a score you can explain and its events,
   read when you ask. Grade it Useful, Benign or Not enough information (keys 1, 2 and 3 in the
   Leads table), open a case held for a person, investigate it now, or mark it benign for a
   number of days. Lead precision is measured from a random sample of graded leads, from 30 of
   them.
   **Screenshots:** `hunts-leads-desktop-light.png`, `hunts-lead-sheet-desktop-light.png` (a lead
   with its three events read), `hunts-metrics-desktop-light.png` (Demo figures with precision and
   its interval), `hunts-leads-phone-light.png`.
3. **Title:** Hunt in chat
   **Text:** Ask chat to hunt ("Run the hunt hunt-auth-spray over the last 7 days", "walk me
   through this morning's daily event review"). Code builds every query; the answer opens with the
   hunt's outcome, marked as the assistant's reading and checked against the hunt's own.
   **Screenshots:** `chat-hunt-desktop-light.png` (the outcome callout of a library hunt) and
   `chat-hunt-reports-desktop-light.png` (an answer from `hunt_reports`), both on the chat page as
   this branch draws it (before CHATUI's rebuild); retake on the integrated tree.
4. **The enable flow** (for the Help Center or a highlight): `hunts-enable-desktop-light.png`,
   `-desktop-dark` and `-phone-light` (Demo Mode off, a push source "Edge proxy events (webhook)"
   declared as events with its receiver test passed: the plan sentence "about 10 reads, at most
   60", "Tested 16 Dec 2026: Ready", the 500-event sentence, what each method reads, "Run once
   now (optional)" and Turn on), `hunts-schedule-off-desktop-*.png` (the Schedule tab behind it),
   and `hunts-schedule-desktop-light.png` (Demo: When, What it reads, Expected reads).

Every capture in `final/`: `hunts-reports-*` (and `-full` page captures), `hunts-lead-card-*`,
`hunts-leads-*`, `hunts-lead-sheet-*`, `hunts-lead-explain-*`, `hunts-schedule-*`,
`hunts-library-*`, `hunts-metrics-*`, `hunts-enable-*`, `hunts-schedule-off-*`,
`chat-hunt-reports-*` (and `-full`), `chat-hunt-*`; `desktop-light` and `desktop-dark` at 1440 x
900 for all, `phone-light` and `phone-dark` at 390 x 844 for the Hunts tabs and the lead sheet. No
page scrolls sideways at 390 (each capture logged `scrollWidth` equal to the viewport), and no page
error was logged.

## 3. Known limitations (Version 0.2.1)

SPEC 10.4, as built:

- The daily event review samples and counts; it does not see every event, and "no leads" is
  never "no threat". Lead precision is measured from graded leads, not assumed.
- Only declared event records are reviewed: a source whose feeds do not declare the events role
  is not read by the review until an Events feed is declared (chat hunts read such records,
  labelled undeclared).
- Hunting and the review read Elasticsearch sources and push sources only; OpenSearch and Wazuh
  sources are not read in this version.
- A push source keeps only its newest 500 events, so it cannot be reviewed or browsed after that;
  forward event logs to Elasticsearch and add that as a pull source.
- Data indexed after the fire time for the reviewed day is not reviewed (the window ends at local
  midnight; the default leaves six hours of slack).
- Turning the review on never reviews earlier days: the first scheduled review is the next fire
  time; "Run once now" covers the last 24 hours.
- `hunt-auth-spray` needs at least 3 accounts and 10 failures from one source in the window; a
  slower spray is missed by that hunt.
- A history read that times out or loses a shard makes its candidates "not seen in the part of
  the history read" and never leads, so a slow cluster can hide a first-seen or rare finding for
  that day (the report says which reads were cut).
- The read limiter is per process; with two replicas each holds its own (one review runs at a
  time everywhere).
- `top_hits` under `composite` with a random score is verified on the in-memory test client and by
  the read-only probe (`scripts/probe_hunt_sampling.py`), not in CI against a real cluster; the
  random score can repeat across shards at equal `_seq_no`, a mild correlation the report states.
- Lead triage by the investigator is off by default.
- The model chooses a hunt, its fields and parameters and may write filter conditions in the
  restricted grammar over a fixed field list; code builds every request body.

Deviations still open, which an operator can see:

- **Only 9 of the 18 hunt use cases are in the gate** (status Tested); the other 9 are Draft:
  written down with their prompts, not yet checked by the tool gate.
- **The Demo shows no AI note**: its seven reports run methods 1 to 6 at no cost; lead triage runs
  only in a real deployment.
- **Lead triage re-reads a lead's events on one source**, the one holding most of them; the
  investigator's own reads can reach the others.
- **Lead triage adds no per-method precision row** (it writes notes, it finds no leads).
- **A lead's events are read when you ask** ("Show the event"), not when the card opens, because
  each read is an audited read of your SIEM.
- **The Hunts page shows one Demo notice**; the Metrics tab says "Demo figures" as a caption.
- **The schedule's time is a 24-hour text field** (`HH:MM`), not a time picker.
- **`where` on `search_logs` and `log_stats` reads one Elasticsearch source**; across several
  sources or on a push source it is refused with a sentence (`hunt_analyze` applies conditions
  across sources).
- **Mark benign stores one suppression per method family**: hiding a lead found by two families
  makes two suppressions (the dialog does it in one step).
- **The Demo's metrics month is seeded**: 30 graded sample leads, 9 of them counted before the
  seven reports so precision shows; the Metrics tab's runs, leads and per-run figures are the
  seven reports'. Grades and promotions are refused in Demo Mode.
- **The zone-change warning reads the audit log**: on the Schedule tab, after a change of time
  zone while the review is on, the warning comes from the change's audit record, so a viewer
  without `audit:view` sees no warning and each read (once per plan change in a browser
  session) is recorded as a view of the audit log. A server-side field would remove both; it
  was not added this round (HUNT2-R5).
- **Plan preview while Demo Mode is on previews the deployment's real plan** (it reads no source
  and changes nothing).
- **Before the first run the expected reads assume every indicator group** (addresses; users and
  hosts; domains, hashes and URLs); a run reads only the groups it has values for.
- **A case's indicators are its entity only** (an outside address, a domain or a file hash; cases
  hold no URLs), and the library rotation counts the top technique of last week's cases.
- **Run now checks no source test**: the source's own read decides.
- **Deleting reports is an API call** (`DELETE /api/hunts/reports`, a fresh sign-in and the phrase
  `DELETE HUNT REPORTS`); the Hunts page has no button for it. A cases reset also deletes them.
- **Report, lead day and metrics documents older than 90 days are not removed by age**: the report
  list keeps the last 90 days (at most 200 reports) and the metrics read 90 days, but the older
  documents stay in the `hunts` namespace (at most about 0.5 MiB a run) until a purge or a
  cases reset. See section 8.
- **A sequence's ES|QL counts first and then events per key**; Agentic SOC checks the order and the
  time bound in code, and the ES|QL says so in a comment.
- **The investigator scenarios' `rule_grouped` clusters carry a host as their entity**: the frozen
  corpus contract has no rule entity kind (an evaluation detail, not a product behaviour).

## 4. DEPLOY rollback line (SPEC 10.8, for `DEPLOY.md`'s rollback notes)

"Rolling back from 0.2.1 to 0.2.0: the daily event review's schedule, reports and `hunt_run` job
rows stay in the store and 0.2.0 ignores them; turn the review off first so no run starts during
the rollback. A 0.2.0 that rewrites the settings may drop the `hunting` block; after returning to
0.2.1 the review then reads the default plan with no sources and stays paused until its sources
are chosen and it is turned on again."

The rollback lane plants a stored `hunting` block, a `hunt_run` job row and `hunts` documents
(`scripts/rollback_lane.py`, step 1).

## 5. AGENTS.md and docs/HANDOFF.md lines

**AGENTS.md section 5, #10** (SPEC 10.7), one sentence: "The daily event review is the one default
that stays off (Round 19 D22): it reads the customer's SIEM on a schedule, so an operator turns it
on after a passing source test."

**AGENTS.md section 4** (the repository layout), beside the related entries:

- `config.py`: `Preferences.hunting` (`HuntingConfig`, the plan only: schedule, sources, read and
  time limits, lead caps, methods, lead triage, watchlist, spend, suppression days; repaired on
  load, `422 hunt_schedule_invalid` on a write, edited only through `PUT /api/hunts/schedule`, `409
  hunting_moved` from `PUT /api/settings`) and `NotificationTriggers.on_daily_review` (off).
- `constants.py`: `JobKind.HUNT_RUN` (`hunt_run`), `HUNTS_NS` (`hunts`), `HUNT_LEDGER_SURFACE`
  (`hunt`), `NotificationCategory.HUNT_REPORT` (`hunt_report`), `HUNT_ACTOR`
  (`daily_event_review`); `models.py`: `ChatResponse.hunt`, `AuditTargetType` `hunt`.
- `models_hunts.py` (new, the `models_sources.py` pattern): the hunt outcome, the review's report,
  leads, schedule, plan reads, metrics and library models.
- `hunts/` (new package): `catalog.py` and `usecases/HUC-NN-*.toml` (18 use cases, a validator),
  `library.py` and `library/*.toml` (six built-in hunts, the outcome rule, ES|QL for copy); package
  data in `pyproject.toml` and `MANIFEST.in`.
- `engine/`: `hunt_grammar.py` (the model's filter conditions under `FieldPolicy.MODEL`,
  `grammar_text`), `hunt_primitives.py` (distinct, sequence, first seen, rare, sample, sweep,
  rarity history, hour of week; at most 12 requests a read), `hunt_reader.py` (one read per source
  on LOGS' seam, audited before it is sent), `hunt_targets.py` (which sources a hunt or the review
  reads, the readiness sentences), `hunt_rotation.py`, `hunt_plan.py` (the read plan, readiness
  from the stored source tests), `hunt_schedule.py` (the 06:00 tick, the strict-CAS day claim,
  the owner check, pauses and missed days), `hunt_jobs.py`, `hunt_run.py` (the `hunt_run` handler,
  the seven methods, finalize), `hunt_scoring.py` (pure: points, caps, lead identity),
  `hunt_review.py` (pure: the random review and the telemetry check), `hunt_leads.py` (grades,
  Promote, suppressions, metrics), `hunt_triage.py` (REV-08 lead triage on its own tagged ledger,
  spend guard and gateway), `hunt_notify.py`, `hunt_standup.py`, `hunt_health.py`,
  `demo_hunts.py` (the Demo's seven reports, lazy and single flight), and `hunt_eval/`
  (`corpus.py`, `gate.py`, `planner.py`, `canaries.py`: the evaluation corpus and gates).
- `es/fake_sampling.py`: the strict in-memory client's sampling features (`InMemoryESClient(
  strict=True)`, opt-in).
- `stores/hunts.py`: the `hunts` key-value namespace (the schedule, report core and detail, the
  index, the lead index, lead day documents, metrics months and suppressions), strict CAS, byte
  bounds with fixed trimming; eight opaque `hunt_*_json` fields in the config mapping (the
  existing additive config exception).
- `api/routes_hunts.py`: the 55th, 56th or so feature router (REL counts them on the merged tree;
  DECISIONS expects 56 with HEALTH and LOGS): 21 routes under `/api/hunts`; `api/routes.py` serves
  the `hunts` realtime topic; `api/routes_jobs.py` refuses `hunt_run` (`422
  hunt_run_not_submittable`); `api/routes_standup.py` adds `daily_review`.
- `agents/chat_tools/hunt.py` (`hunt_analyze`, `run_hunt`, `hunt_library`, `hunt_reports`) and
  `agents/chat_hunt.py` (the hunt outcome: parse, compare with code, blocks); the `## Threat
  hunting` prompt section; the `daily_review` starter family.
- `notifications/`: `dispatch_daily_review` and the sixth built-in template `daily_review`.
- `state.py`: the fourth scheduler loop `_hunt_scheduler_loop` and the `daily_event_review`
  health row (`cadence: "daily"`, `local_time`, `zone`, `next_run_at`, `paused_reason`).
- `webui/src/soc/hunts/**` (the Hunts page, lazy), `webui/src/lib/api-hunts.ts`,
  `types-hunts.ts` and `types-hunts.pins.ts`, `hunt-prompts.ts` (the six promptbooks, plain data),
  `hunt-zone.ts`, `webui/src/soc/jobs/job-kind.ts`; the `hunts` registry child of Workspace.
- `scripts/build_hunt_usecases.py` (writes `docs/analyst/hunt-use-cases.md`, `--check`) and
  `scripts/probe_hunt_sampling.py` (read-only operator probe).
- The new KV namespace is `hunts` (cleared in part by the cases reset, which keeps the schedule and
  the suppressions, and entirely by the factory reset; exported in the `hunts` group).

**AGENTS.md section 8 and docs/HANDOFF.md, CI:** HUNT adds one lane, "Hunt evaluation gate"
(`hunt-evaluation`, 25 minutes, `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`), in the
fail-closed `CI passed` aggregate. AGENTS.md says "twenty independently diagnosable quality lanes"
and `docs/HANDOFF.md` "twenty independent quality lanes": with HUNT's lane it is twenty-one, unless
another package added one (REL counts `.github/workflows/ci.yml` on the merged tree).
`CONTRIBUTING.md`, `README.md` and `docs/development/testing.md` were updated in part 1.

**docs/HANDOFF.md:** a pointer to `docs/research/2026-12-round20/hunt/SPEC.md`, `HANDOFF-part2.md`,
`HANDOFF-part3.md`, `STEP-3A.md`, `STEP-3B.md`, `MEASURE.md` and this file; the Help Center pages
`analyst/threat-hunting.md`, `analyst/daily-event-review.md`, `analyst/hunt-use-cases.md`,
`intelligence/hunt-library.md`, `development/hunt-evaluation.md`, `sources/event-logs-by-push.md`.

**The round summary (AGENTS.md section 10)**, HUNT's part: hunting in chat with four code-built
tools and a checked hunt outcome; six built-in hunts and 18 use cases; an evaluation corpus with a
CI lane; the daily event review at 06:00, off by default, owned by the person who turns it on,
with seven methods (lead triage by the investigator off by default), leads with grades, Promote,
Investigate and Mark benign, the Hunts page under Workspace, and its notices, Standup line, Jobs
row and Health row; one KV namespace (`hunts`), one feature router (`routes_hunts`), one scheduler
loop, one job kind (`hunt_run`), one CI lane; `decide()`, `engine/risk.py`,
`engine/signatures.py` and `engine/case_manager.py` untouched.

## 6. ROADMAP section L

Tick, with "built in Round 20" (HUNT):

- HUNT-01 (use-case catalogue; 9 of 18 tested, 9 draft), HUNT-02 (corpus, canaries and the 124
  investigator scenarios), HUNT-10 (strict fake with sampling; opt-in strict mode, not opt-out),
  PUSH-01 (the guide and the readiness sentences).
- HUNT-03 (the prompt section and six promptbooks; the promptbooks join the prompt library with the
  orchestrator's line after CHATUI), HUNT-05 (`hunt_analyze` with `sample`), HUNT-06 (library v1),
  HUNT-07 (the hunt outcome), HUNT-08 (the tool gate, the scripted planner and the lane), HUNT-09
  (the Help Center pages, the generated use cases, the knowledge corpus; the What's new entry is
  REL's).
- REV-01 to REV-05, and REV-08 (built, not cut: LOGS' lead mode shipped; off by default).

Leave open: REV-06 (narrative, not built, HUNT-D28), REV-07, the beacon, stack and outlier
primitives, the live benchmark job, the hunt answer block, ES|QL execution with a real
Elasticsearch 8.19 CI lane, saved hunts, Sigma import, the lab run, and the 9 draft use cases. Add:
"Remove report, lead day and metrics documents older than 90 days by age" (section 3) and
"Read OpenSearch and Wazuh sources for hunting after a probe on each" (SPEC 11.2 question 11).

## 7. Measured figures

- **Canary recall** over 50 seeds on the canary corpus (`MEASURE.md`): watchlist 50/50, first-seen
  sign-in 50/50, rare process 46/50 (10/10 on its seeds), fail then success 41/50 (17/17 on its
  seeds), burst 50/50; unchanged by slot 2's pair kinds in turn (HUNT2-R9) and the tie-break.
- **Lane times** (shared four-CPU machine): the canary module at 50 seeds 2 min 47 s; the tool gate
  30 s; the scripted planner 44 s; one review on the canary corpus 2.2 to 2.6 s; one review on the
  `full` corpus (42,161 documents) 16.7 s. The full offline suite gains about 75 s (the corpus
  runs) and about 105 s (`test_hunt_demo.py`), both kept in the backend lane (DECISIONS).
- **Report sizes:** the largest canary report core 14,431 B and detail 24,214 B (bounds 256 KiB).
- **The Demo's first read** of a Hunts route (seven reports, single flight): 11.1 s in the seeded
  Demo; later reads answer at once.
- **The Hunts page** (`measure-smoothness.mjs --pages hunts`, production build, seeded Demo, step
  B): cold ready 523 ms light and 373 ms dark (every-page budget 600; the UIX budget 400 is passed
  in light), route ready 100 and 80 ms, CLS 0.000, longest task 63 and 60 ms, TBT 26 and 10 ms,
  INP on the Leads table 48 and 40 ms; axe 0 on every tab in both themes; reduced motion clean.
- **Entry chunk** (stamped build as CI builds it): 317,935 B after step C and again after the
  review fixes, +695 B over 317,240 B before HUNT part 3; HUNT holds 700 B (DECISIONS).
  The Round 19 baseline was 316,622 B and the budget is 318,986 B.
- **Help Center:** 98 public pages (93 before step C); the knowledge corpus 1,450 chunks after
  the review fixes (1,448 after step C, 1,362 before it); the console map is unchanged by step C
  and the fixes.

## 8. Notes for the integration and the orchestrator

- **The `prompt-library.ts` line** (part 3 item 1) is left for the orchestrator after CHATUI
  merges; `r20/int-chat` did it on its branch. The Help Center already describes the Hunt
  promptbooks in the prompt library. `docs/analyst/threat-hunting.md`, "Demo Mode", says the Demo
  answers the promptbooks' first steps; if `r20/int-chat` (its F2) makes the Demo answer every
  step, widen that sentence at the merge.
- **The chat screenshots** (`chat-hunt-*`, `chat-hunt-reports-*`) show the chat page before
  CHATUI's rebuild; retake them on the integrated tree for What's new.
- **Old report documents are never removed by age** (found in step C, not fixed: step C is docs and
  records). `stores/hunts.py` drops reports older than 90 days from the `index` document only; the
  `r-`, `x-`, `l-` and `m-` documents stay until `DELETE /api/hunts/reports` or a cases reset, and
  `GET /api/hunts/reports/{run_id}` still answers for an old run id. A daily review adds at most
  about 0.5 MiB a run at the bounds (typically about 40 KB). A blanking pass in `finalize` (the KV
  has no delete) would bound it; listed as a known limitation and a ROADMAP item until then.
- **The report scope fix** (`engine/hunt_run.py` `_scope_entry`) changes the Demo report's source
  chip; `samples/report.json` and `ReportView.test.tsx` follow; the 7-weekday Demo pins and the
  canary tests pass unchanged.
- **Known failing test, not HUNT's:**
  `test_chat_golden_set.py::test_golden_question_answers_end_to_end[where-are-the-runbook-settings-]`
  fails the same way at `4b54c97c` (the answer cites Settings, Organization, Health and Discounted
  inference); the step C docs did not change it. `test_docs_round13_records.py` waits for REL's
  records (DECISIONS).
- **Knowledge golden questions:** step C pins four hunt questions in `test_app_knowledge.py`'s
  retrieval set; "turn on demo mode" and "difference between a playbook and a runbook" were misses
  before step C and still are (the set's threshold holds).
- **Console map:** unchanged by step C; regenerate it and the knowledge corpus once more on the
  merged tree (CHATUI and the chat integration change chat pages), then rerun
  `test_app_knowledge.py` (DECISIONS LOGS2-R8).

- **Review fixes after step C** (`STEP-3A.md` and `STEP-3B.md`, section 8 each): the Hunts page
  follows the server's role floors while role-based access is off; Turn on needs
  `sources:read`; the zone-change warning reads the right audit filter; spend bounds; the day
  list reads every page; day toggles, the never-enabled Schedule tab, the pair lead's Logs link,
  focus return, `lead=` on the Leads tab, query blocks, the Leads per day grey, one method
  vocabulary, the phone layouts; a lead's AI note is shown only once its audit row is written;
  the Demo's Metrics tab agrees with its reports; Health reads the review paused while Demo Mode
  is on; Inbox preferences say In-app off for the review's category while it is off.
- **Fix after the pull request review (finalize resume):** a `hunt_run` job that resumed after
  finalize had saved the finished report used to compute it again with `_pending` gone (no
  leads, the day's lead rows removed, the lead index and metrics counted twice), and one that
  resumed after the day ended failed as `hunt_superseded`. `engine/hunt_run.py` now saves the
  finished report once with a private `_final` key (the figures the later steps need and whether
  the notice was sent), and a resumed job only finishes the steps left; the lead day, lead index
  and metrics documents record `applied_runs` (the newest 16, `stores/hunts.py`) in the same
  write, so each run applies once; the notice goes before the day ends; a stop met by the
  resumed job ends it with the report's state. `report_payload` drops private keys. A verifier's
  follow-up: a row a person gave a lead (grade, Promote, suppression) between the report's save
  and the lead rows' write stays; the export drops the metrics months' `applied_runs`; and
  `_end` saves a stopped run's failed report the same way (`_final.ended`, the job status and the
  day's ending), so a job resumed after the cause had gone runs no more methods and ends with the
  stop's status and code. Tests: `backend/tests/test_hunt_finalize_resume.py`. Left: a stop
  between the notice and its note sends it once more; the job store's recovery still records the
  interrupted item as failed; and a schedule that cannot be read when a resumed job finishes
  counts as not naming the run, so the job ends with the report's state and the lead rows, lead
  index and metrics are not written (as before the fix; the loop then ends the day).
- **For the orchestrator's ruling (HUNT3-C3R-7):** slot 2's tie-break (the pair's window events,
  most first, after prevalence) goes beyond HUNT2-R9's words; it restores the `S - 6` pin and
  leaves canary recall unchanged (a reviewer's 50-seed rerun matched `MEASURE.md`). Accept it
  into HUNT2-R9, or revert the one `rank=` line in `slot_first_seen` with the `S - 6` lines in
  `test_hunt_demo.py`.
- **CHANGELOG, Fixed (part 3 review)**, if REL wants lines: a tier 1 analyst no longer sees the
  daily event review's manage actions while role-based access is off; the zone-change warning
  shows; a first-seen pair's Open in Logs shows the pair's events.

## 9. Step C gates (branch `r20/hunt-3`)

- `python3 scripts/check_docs.py`: 98 public pages; `scripts/build_hunt_usecases.py --check`: 18
  use cases current; `npm run gen:console-map`: no change; `scripts/build_app_knowledge.py` and
  `--check`: 1,448 chunks current.
- Backend (proxy and AWS variables unset): `test_app_knowledge.py`, `test_hunt_catalog.py`,
  `test_docs_hidden_characters.py`, `test_hunt_push_readiness.py` (282 passed);
  `test_hunt_run.py`, `test_hunt_demo.py`, `test_hunt_routes.py`, `test_hunt_store_sizes.py`,
  `test_hunt_canaries.py`, `test_hunt_leads.py` (96 passed); `test_chat_golden_set.py` with the
  knowledge files: 839 passed and the one known failure of section 8. The ruff fatal set is clean.
- Console: `npx vitest run src/soc/hunts src/lib/__tests__/hunt-prompts.test.ts` (137 passed);
  `npm run lint` (0 errors, 0 warnings); `npm run check:types` (no drift); `npm run gates` (all
  pass: 37 tokens, contrast on 270 axes, no new arbitrary sizes or raw hex, colour-vision
  separable ramps, 365 login accent composites); the stamped `npm run build:app` (no warning) and
  `bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1` (34 of 34).
- No em or en dash in the step's diff (`git diff f0e454d0`, generated API files left out).
- `decide()`, `engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py`: no change
  against `92ace0fe`.

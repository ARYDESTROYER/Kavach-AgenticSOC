# LOGS SPEC critique (investigator log access v2, alerts versus event logs)

Independent critique of `docs/research/2026-12-round20/logs/SPEC.md`, checked against the tree at
`92ace0fe`, the Round 19 hunting plan and its critique resolution, the 12 non-negotiables, R20-D1
to R20-D5 and the HUNT and HEALTH specs. Paths are relative to `backend/app/` unless they start
with `webui/`, `docs/`, `scripts/`, `.github/` or `backend/tests/`.

Totals: 2 blockers, 19 majors, 27 minors. The blockers must be resolved in the SPEC before part 1
starts; every major needs a SPEC change (or an explicit, reasoned rejection recorded in the SPEC)
before the part it affects starts.

---

## What holds (verified, no change needed)

- The send sites: `note_sent_query` at `connectors/elastic.py:1590`, `:1609`, `:1876`; unnoted
  sends at `:925` (`field_presence`), `:1664` (`fetch_by_keys`), `:2173` (`_composite_pages`); poll
  sends at `:1180`, `:1228`; `test_connection` at `:2344`. No other `search_logs` call exists.
- `LogFilterQuery` has no index filter (`connectors/elastic.py:177-219`); the fake answers `terms`
  on `_index` and `_index` clauses in `filters` (`es/fake.py:999-1005`, `:1239-1268`).
- `CapsConfig` floors only, `_clamp_caps` and `_reject_out_of_range_caps` as cited
  (`config.py:628-695`, `:4314`; `api/routes.py:2150-2189`); `put_settings` validator order
  (`api/routes.py:2610-2620`).
- `case_stats` groups by `origin_role` and the aggregator already filters it, `unknown` included
  (`agents/chat_tools/stats.py:89-93`, `engine/case_aggregate.py:757-761`, `:914-915`).
- `AuditOutcome` includes `unknown` (`models.py:2336`); `RunStampedAudit.record_strict` exists and
  stamps the run id (`agents/pipeline.py:396-432`); `ShadowAuditLogger.record_strict` exists
  (`engine/runbook_trial_shadow.py:466-469`).
- A runbook id cannot start with `@` (`models.py:5726-5729`); `RunbookTrialMeta` has no subject
  (`models.py:6842-6880`).
- `coerce_verdict` builds `EvidenceItem` field by field (`agents/common.py:34-43`), so a model cannot
  set the new `event_refs`, `queries` or `read_refs` itself. Keep it that way and say so in 4.6.
- LOGS-D2 (v2 opt-in in 0.2.1 even if the corpus lane passes) is a reasoned refinement, consistent
  with the plan's three-lane release rule (PLAN A.4, lines 320 to 335). Accepted, subject to point
  M18 (the lane as specified cannot fail).

---

## Blockers

### B1. The pipeline tool context follows the global Demo switch, not its stack

**Evidence.** SPEC 4.10 builds eligible targets from `self._chat_browse_targets(prefs)` ("Demo-aware")
and `cases=<the active case store>`, and passes the one `build_pipeline_tool_context` to both the
real pipeline (`state.py:1859`) and the Demo stack. `_chat_browse_targets` chooses Demo or tenant
targets from `self.demo_active` at call time (`state.py:1564-1579`); `self.cases` likewise
(`state.py:1300-1301`). Real push receivers always feed the real ingest path while Demo is on
("Real push receivers ALWAYS feed the REAL ingest path (even while demo is engaged)",
`state.py:3877-3882`), and that ingest service runs the real pipeline (`state.py:1912-1914`). The
Demo stack runs `run_capability_pass()` (`state.py:4417`) before `self._demo` is assigned
(`state.py:4466`), the Demo funnel investigates clusters (`engine/demo_runtime.py:808`), and a Demo
run in flight when Demo is turned off (`state.py:4539`) sees `demo_active` false.

**Failure.** A real alert pushed during a Demo session is investigated against Demo synthetic logs
and the Demo case store; its stored evidence cites Demo events and its verdict reaches `decide()`
on a real case (a verdict changed by fabricated evidence). In the other direction a Demo run reads
a tenant SIEM, breaking the Round 16 rule that Demo Mode never reads a tenant source. SPEC 4.15's
row "a real run keeps reading real sources, a Demo run Demo sources" is not true of the design.

**Required change.** Two factories bound at construction, never reading `demo_active` at call time:
the real one over `tenant_browse_targets(self.prefs.sources, ...)`, the real case store and the real
ingest ring; the Demo one over the Demo stack's own sources overlay, `demo_source_connector` and the
Demo case store. Tests: a push ingest while Demo is on reads only tenant sources; the Demo enable
capability pass reads only Demo sources; Demo turned off mid-run keeps the Demo run on Demo
sources. Same rule for `source_resolver` (`self.chat_source_connector` is also switch-aware).

### B2. R20-D5's "every source read audited before it is sent" is not met on the default paths, and LOGS-D23 says it is

**Evidence.** LOGS-D4 keeps v1's audit rows byte-identical; v1's `es_query` is audited only by the
`TOOL_CALL` row written after `tool.run` returns (`agents/investigator.py:662-670`). The
`before_send` callback is set only by the v2 adapter (4.5, 4.10), and v1 is the default
(LOGS-D2), so every investigation read that 0.2.1 actually runs is audited after the read. Chat
keeps writing its rows when the call ends (`agents/chat_tools/registry.py:436-520`, LOGS-D7).
LOGS-D23 nevertheless states "Every investigator and trial source read has its row written before
the send". The HUNT spec assumes the opposite for chat hunt tools (hunt SPEC lines 96 to 99,
"the `before_send` hook LOGS installs (INV-01) applies to them too").

**Required change.** (a) Set the `before_send` scope around v1's `es_query` as well: one
`ES_QUERY` row with a `read_id` before the send, the outcome on the existing `TOOL_CALL` row. The
seam exists, the cost is one row per read; update LOGS-D4 and C1 to name it. (b) LOGS-D7 departs
from a binding decision; an open question is not enough. Get the orchestrator's explicit ruling
before part 1 starts, record it as a numbered decision, align HUNT-D2's wording with it, and
correct LOGS-D23 to say exactly which reads are audited before the send in 0.2.1.

---

## Majors

### M1. The new before-send rows double every read in the Timeline, the rationale and the trace

**Evidence.** Existing readers treat every `ES_QUERY` and `TOOL_CALL` row of a run as a tool step:
`engine/case_rationale.py:331-341`, `api/routes_triage.py:1527` and `:1555-1560` (the Investigate
stage), `api/routes_triage.py:663-677` (`execute_tool` spans), the trace route
(`api/routes.py:9590`). v2 writes one `ES_QUERY` row per source read plus the `TOOL_CALL` row (4.10).
The trial telemetry counts tool kinds from `TOOL_CALL` rows through `RT.tool_kind`
(`engine/runbook_trial_shadow.py:1219-1239`), which knows none of the new tool names.

**Failure.** Three v2 tool calls over four sources show fifteen tool steps, twelve of them with an
`unknown` outcome and the text "sent"; trial telemetry files the new tools under "other".

**Required change.** State per reader how before-send rows are shown (folded under their
`TOOL_CALL` by `read_id`, or left out of step lists when `tool_input.status == "sent"`), map the new
tool names in `RT.tool_kind`, and add tests on the Timeline, rationale and trace for a v2 run (and
for v1 once B2 (a) lands).

### M2. The opening read rule reads nothing on a deployment with seven or more sources

**Evidence.** 5.3: "One `investigate_entity` per entity ... on every eligible source ..., each only
if its reads fit within `floor(cap / 2)`". With the default cap 12 (6 reads) and 7 eligible sources
the primary entity alone needs 7 reads, so nothing is read; Q6 claims only host and user are
skipped. The chat tools claim reads all or nothing per call (`agents/chat_tools/taint.py:467-477`)
and take one `source_id` or every source (`agents/chat_tools/logs.py:428-479`), so a "subset of
sources" call does not exist.

**Required change.** Read the primary entity on the origin and then on up to `floor(cap / 2) - 1`
other sources in a stated order (sources whose feeds can hold the entity's kind first, then by
name), as single-source calls, listing the rest "Not read: read limit". Restate C3 with a
seven-source case. Also state that a model fan-out that does not fit the reads left is refused
whole, and that the refusal names the reads left and suggests `source_id`.

### M3. The limiter waits inside the per-source timeout

**Evidence.** Each source read runs under an 8 s per-source timeout (`agents/chat_tools/logs.py:210`,
`:907-912`) and its server-side timeout is derived from it (`:931-936`). `announce_send` runs inside
the connector call (4.5), so an investigation waiting up to 20 s and a review waiting "until its
deadline" (4.4 table) are cancelled at 8 s and reported `timeout`, not `busy`; any wait also eats
the request's own server-side deadline. 4.4 also says `acquire` "never raises anything else", which
cannot hold for cancellation.

**Required change.** Take the permit before the per-source timer starts (or bound the wait by the
per-source time left minus the request's own timeout), report a cancelled or expired wait as
`busy`, say that `CancelledError` propagates and removes the waiter from the FIFO, and run L3 with
the real per-source timeout in place.

### M4. Server-side aggregation deadlines outlive the investigator's call deadline

**Evidence.** Aggregate reads take `chat_agent.aggregate_tool_timeout_s` (600 s) less margins
(`agents/chat_tools/logs.py:920-946`), so the body's `timeout` is near 581 s. The adapter cuts each
call at `min(remaining - 5 s, tool_timeout_s)` (45 s by default, 5.5). `investigate_entity`'s native
profile and `log_stats` both aggregate.

**Failure.** Every abandoned call leaves its aggregation running on the SIEM for up to about nine
minutes, per source and per call: exactly the SIEM load the operator worries about.

**Required change.** Build the investigator context's `prefs.chat_agent` with
`aggregate_tool_timeout_s` and `tool_timeout_s` derived from the adapter's per-call deadline, so
every body's `timeout` sits inside it; a test asserts that no sent body's `timeout` exceeds the call
deadline.

### M5. v2's time cap is not applied where the trial worker gives up

**Evidence.** The trial worker abandons a separate investigation at
`snapshot.prefs.caps.timeout_seconds` plus `TIMEOUT_SLACK_S` 30 s
(`engine/runbook_trial_shadow.py:87-89`, `:1000`). LOGS-D14's site list omits it.

**Failure.** Every v2 separate investigation (the mode comparison, and runbook trials whose live run
was v2) is abandoned at 150 s while its own cap is 300 s, and is counted as a time-capped
NEEDS_HUMAN: the comparison is biased against v2.

**Required change.** Use `investigation_caps()` there. List every reader of the three caps
(`agents/pipeline.py:227`, `:1511`, `:1622-1689`; `agents/investigator.py:508`;
`engine/runbook_trial_shadow.py:1000`; `engine/replay/stack.py:493`) in LOGS-D14 and C11, with a
test that the worker's bound follows the mode.

### M6. The token default cannot be shown adequate, and the opening read is never shrunk

**Evidence.** 5.2 step 4 places the opening read (up to three entities at 4,000 characters each) in
the first user message, which every later step resends; the shrinking rule (5.2 step 5) replaces
only tool observations. `budget.add_tokens` adds each call's full prompt
(`agents/investigator.py:617-619`). LOGS-D17 measures the 95th percentile of a scripted v2 planner
that makes about three calls (5.11), while the cap allows 10 tool calls and 13 steps.

**Failure.** A real model that uses its tool calls passes 60,000 cumulative tokens around step six
or seven and ends capped (NEEDS_HUMAN), while the token assertion still passes.

**Required change.** Put the opening read under the digest rule (its refs stay citable), and
measure the default with a scripted worst-case planner that uses every `max_tool_calls` at the
observation bounds; assert `max_tokens >= 1.25 * p95(worst case)` or lower the observation bounds.
MEASURE.md records both planners.

### M7. Demo simulator records would be called undeclared

**Evidence.** 4.8 adds `record_kind_of(ev)` to `log_row` and 4.9 adds it to `render_cluster`, both
without `simulated`. Demo simulators never set `role_declared` (`engine/demo_sources.py:833` sets
only `index_role` for alerts); only the rule sheet passes `simulated=True`
(`api/routes_rule_summary.py:399`, `:507`). The Demo readers call `log_row(ev)`
(`engine/log_rows.py:768`, `:815-830`).

**Failure.** Demo chat and the Demo investigator call every simulator telemetry record "a record
whose feed declares no role"; the 5.13 pin (a `search_logs` filtered to events on Demo sources)
finds nothing on simulators; the What's new screenshots show the wrong word.

**Required change.** Thread `simulated` into `log_row` from the Demo readers and into
`render_cluster` from the Demo pipeline (stamping `role_declared` on simulator events instead would
change EVR's Demo routing and needs its own check). Add Demo rows and a Demo cluster prompt to A1
and A2.

### M8. On data streams every record reads undeclared

**Evidence.** `_feed_for_index` matches the hit's `_index` with `fnmatch` against feed patterns
(`connectors/elastic.py:665-679`). On a data stream the `_index` is the backing index
`.ds-<stream>-<date>-<generation>`, which a feed pattern such as `logs-alerts-*` does not match;
nothing in the application handles `.ds-` (only the fake, `es/fake.py:310-324`).
`log_explore._index_list` returns concrete backing indices from `_field_caps`
(`engine/log_explore.py:399-415`).

**Failure.** On an Elastic Agent or Fleet deployment (data streams by default) every record is
undeclared and every kind filter answers `not_searchable`: R20-D4, the operator's ask, fails on the
most common modern shape. EVR routing has the same gap today.

**Required change.** Decide it in the SPEC: match a backing index by its data stream name (strip
`.ds-` and the trailing `-YYYY.MM.DD-NNNNNN`) in `_feed_for_index` and `KindIndices`; state the EVR
routing consequence (more clusters become declared) for REL's records; add fake tests with backing
index names and a step in `scripts/probe_log_explore.py`.

### M9. Kind filters on a cached index list can miss the newest index and still say "exact"

**Evidence.** SPEC 4.3 and 4.8 say `_index_list` is "cached 10 min"; the TTL is 60 s
(`engine/log_explore.py:67`). The kind filter compiles to concrete `_index` names (`index_any`), and
a source's count is called exact when its indices are of one kind (4.8).

**Failure.** After a daily or size rollover, the newest index, where a fresh case's own events live,
is missing for up to a minute; a kind-filtered read misses it and reports `exact`, or calls a source
"has no alert feed".

**Required change.** Correct the fact. Re-read the list when the read window ends after the list was
fetched, never report `exact` from a list older than the window's end, and test with an index
created after the cache entry.

### M10. "Open in Logs" cannot express a record kind, and the explorer's `@role` disagrees with R20-D4

**Evidence.** The explorer files a no-feed index under events for `@role`
(`engine/log_explore.py:422-437`, `connectors/filter_grammar.py:1691-1701`).
`LOGS_UNEXPRESSIBLE_FILTERS` lists only ip, user, host, severity_gte and ids
(`agents/chat_tools/common.py:758`), so a chat call filtered by `record_kind` gets a Logs link
without the kind. 6.1 opens Logs "with ... entity or kind filter" through `explorerOpts`, which
carries only the query text and window (`webui/src/soc/components/logs/explorer/explorer-url.ts:140-148`).

**Failure.** Opening Logs from an answer about event logs shows another population (alerts or
undeclared records included); `@role:events` counts undeclared records as events, which R20-D4
forbids.

**Required change.** Either add `record_kind` to `LOGS_UNEXPRESSIBLE_FILTERS` and open the reads list
without the kind, with a stated note, or add a `@kind` term to the grammar with a named owner and
merge order (the grammar is EVT's, HUNT-05 adds to it). Decide whether `@role:events` keeps
undeclared indices and say it in the Help Center.

### M11. A legacy single-source deployment gets no v2 targets

**Evidence.** 4.10 builds targets from `tenant_browse_targets(self.prefs.sources, ...)`
(`state.py:1576-1579`, `engine/log_rows.py:833-880`) and sets `log_source=None`. A deployment
attached through the environment's Elasticsearch connection with no configured `sources` has no
targets (the legacy path exists: `api/routes_case_events.py:185-186`, `state.py:1858`), and chat's
plan then answers "No log source is configured" (`agents/chat_tools/logs.py:477-479`).

**Failure.** Switching v2 on for the original ELK attachment (#12) makes the investigator read
nothing, worse than v1.

**Required change.** When `prefs.sources` is empty, the pipeline's `query_source` (the legacy
primary) is the one eligible target (as `log_source`); a test covers it.

### M12. The reads route cannot join outcomes as specified, and the opening read has no outcome row

**Evidence.** 4.7 joins `ES_QUERY` rows to `TOOL_CALL` `reads[]` "by `read_id`", but one `Rn` covers
several sources, each with its own row (4.10, "One row per source read"). Reads refused before the
send (busy, read limit, beyond `max_window`, audit write failed) write no `ES_QUERY` row, yet
`InvestigationRead.status` lists `busy` and `refused`. The investigator writes `TOOL_CALL` rows only
for model tool calls (`agents/investigator.py:662-670`) and 5.2 step 4 never says the opening read
writes one.

**Failure.** Every opening read shows "No outcome recorded: the run did not finish"; fan-out outcomes
attach to the wrong source; busy and refused reads are invisible.

**Required change.** Key reads by (`read_id`, `source_id`); the opening read writes one `TOOL_CALL`
row (`tool_name` `opening_read`, the constant 4.2 already reserves) with its `reads[]`; build the
list as the union of `ES_QUERY` rows and `reads[]` outcomes; G5 tests every status.

### M13. `event_ids` changes meaning

**Evidence.** 5.7 keeps grounded values, `Rn` and `Rn.m` refs included, in `event_ids`. Readers treat
them as native ids: `webui/src/soc/pages/casedetail/records/FindingsList.tsx:42-60` ("Cites N events"
and the events it opens), `webui/src/soc/pages/casedetail/summary/AiSummaryModule.tsx:93`,
`api/routes_case_events.py:196-212` (`in_evidence`), `engine/case_cluster.py:292-296` (rebuilds
members from `evidence[].event_ids` when member ids are missing), `engine/threat_context.py:305`,
`api/routes.py:9264` (the Markdown export).

**Failure.** A finding citing `R2` (up to twenty events) reads "Cites 1 event"; Show events opens
nothing; a rebuilt cluster gets a synthetic member named `R2.3`.

**Required change.** Keep `event_ids` to native ids (member ids, and each cited ref resolved to its
event id); keep refs only in `read_refs`. Or update every reader listed, with tests.

### M14. The corpus contract does not match HUNT's, and the fallback is silent

**Evidence.** SPEC 4.12 imports `engine.hunt_eval.corpus.build_investigator_scenarios(seed)`
returning `InvestigatorCorpus` with `InvestigatorScenario(scenario_id, kind, cluster_member_refs,
ground_truth_refs, expected_verdict, captured_at_ms)` and kinds including `injection_row` and
`benign_control`. Hunt SPEC 4.12.6 (lines 1213 to 1257) defines `build_corpus(seed, now_millis, *,
profile, variant) -> Corpus` with `Corpus.scenarios` of `{id, category, cluster: {...},
truth_refs, expected_verdict, notes}`, category `injection` and no benign controls. LOGS-D16 falls
back "when importable". The fallback fixture also uses `InMemoryESClient(strict=True)` (5.11), which
HUNT-10 adds, so LOGS-D16's "the packages can merge in either order" is not true.

**Failure.** The import of a name HUNT never defines falls back to the 24-scenario fixture forever,
and the lane reads "Not enough evidence yet" with nothing failing.

**Required change.** Agree one contract in both SPECs (names, fields, categories, the
FALSE_POSITIVE controls); fail the test when `engine.hunt_eval` is present but the contract is not;
state LOGS part 2's merge position relative to HUNT-02 and HUNT-10 in 7.3.

### M15. The limiter and record kind interfaces disagree with HUNT's

**Evidence.** Hunt SPEC 4.11 (lines 997 to 1003) binds to `state.source_read_limiter`,
`async with limiter.acquire(source_id, ReadClass.REVIEW, wait_s=...) as grant` (false when refused),
`record_kind(ev)` and `record_kind_indices(...) -> dict`. SPEC 4.4 offers a module `LIMITER`, an
awaitable `acquire` that raises `SourceBusy`, and a permit taken implicitly inside `announce_send`
when a read class is set; 4.12 also says HUNT reads through `_send_logs`, which takes the permit
again. HUNT-D7 sends up to 12 requests per read; without a watched record 4.5 takes a permit and
calls the callback "once per call".

**Failure.** Double permits (HUNT acquires, then `announce_send` acquires), or twelve permits per
review read, or a review that never waits because it expects a boolean.

**Required change.** One acquisition point for every class: inside `announce_send`, keyed on a
watched read record. Publish a `read_scope(...)` helper that HUNT wraps around each read (it starts
the watched record, sets the class and deadline), give the exact names in 4.12, and get HUNT's 4.11
changed to them before either package builds. State `None` semantics of `source_kind_indices` and
the `simulated` flag in the same table.

### M16. The mode comparison bends the runbook trial machinery in places the SPEC does not name

**Evidence.** `TrialShadowService._candidates` reads `library.get(trial.runbook_id)` for every active
trial and calls `RT.end_on_read` (`engine/runbook_trial_shadow.py:789-808`,
`engine/runbook_trial.py:686-708`), which ends any trial whose version is not in review: a trial
under `@investigator-logs` is ended `version_changed` at the first live investigation. The separate
investigation's guidance comes from `_Candidate.definition` and the as-if-published catalog
(`:812-818`); notices link to `/runbooks/{runbook_id}` and `_has_public_version` reads the library
(`:1614-1660`); durable step rows carry target type `runbook` with the runbook id (`:447-449`);
`GET /api/runbooks/{id}/trial` resolves the runbook first (`api/routes_runbook_trials.py:526`); the
daily shadow cap `max_shadow_runs_per_day` is shared by every trial (`engine/runbook_trial_shadow.py:843`).

**Required change.** List each trial path and its behaviour for `subject == "investigator_mode"`:
skipped before the library read and `end_on_read`; the separate investigation gets the guidance the
live run had (the snapshot's selection), never an as-if-published catalog, so the comparison
isolates the mode; notices link to the Settings anchor; the audit target is `setting` /
`investigator_logs`; the view builder's library reads; Move back and Publish from trial refuse it;
what happens when `investigator_logs.mode` flips to v2 while it runs (end with a stated reason).
Add T tests for the self-healing end and for guidance parity.

### M17. A FALSE_POSITIVE verdict keeps auto-close eligibility after grounding removes its citations

**Evidence.** 5.7 drops ungrounded citations and counts them but leaves verdict and confidence
untouched; `decide()` closes on verdict, confidence and risk (AGENTS #3). The corpus includes rows
that ask the reader to mark everything benign (hunt SPEC 4.12.6, `injection`).

**Failure.** A log row persuades the model to answer FALSE_POSITIVE at high confidence citing
invented ids; every citation is dropped, `ungrounded` is counted, and the case auto-closes.

**Required change.** Decide and test it: in v2, a FALSE_POSITIVE verdict that keeps no grounded
citation (or whose ungrounded count passes a stated bound) becomes NEEDS_HUMAN with "the cited
evidence could not be verified", the investigator's own fail-safe (as `_fail_to_human`), never a
change to `decide()`; record it on the `VERDICT` row. Add an injection scenario that asserts it.

### M18. The corpus lane's planners read the answer key, so the lane cannot fail

**Evidence.** 5.11: the v2 planner "cites the reads that returned ground-truth candidates", and both
arms' verdict rule reads the scenario's ground truth and labels; E4 asserts the reading is `pass`
with HUNT's corpus.

**Failure.** Recall and accuracy follow from oracle choices; a regression in grounding or reach that
the oracle masks passes, and E4 asserts its own outcome.

**Required change.** Planners choose citations without ground truth (cite every read with hits on
the entity, capped), derive the verdict from content cues in the cited rows only, and E4 asserts
reach (v2 reads the other-source, other-role and older-than-24h scenarios that v1 misses) and zero
kept ungrounded citations, not the release word.

### M19. The scope does not fit two parts, and part 1 is not releasable alone

**Evidence.** Part 1 (about 7 person-days) lists record kind on every surface, the limiter, the seam
at about a dozen call sites, the configuration with its migration, models, the mapping extension,
the whole adapter, Demo v2 and about 40 backend tests. Part 2 (about 6 person-days) lists the trial
resolver, the mode comparison (with M16's seams), replay arms, the evaluation module, interval
statistics, the reads route, four Console surfaces, Help Center pages, screenshots and
measurements. R20-D2 asks for INV-01, INV-02, INV-03, INV-05 and INV-04's offline corpus lane;
replay arms (5.10) and `release_reading(corpus, replay, live)` go beyond it and only matter for a
default flip this round does not make. After part 1 a v2 live run is skipped by every runbook trial
("counted as `investigator_mode`", section 8), and Demo runs v2, so if part 2 slips 0.2.1 ships
with runbook trials blind to v2 runs and Demo trials stalled. A8 is a part 1 Vitest test while the
EventSheet change is in part 2.

**Required change.** Cut 5.10 and the three-lane `release_reading` to a later round (keep
`corpus_reading`); cut the migration's audit row and notice (see m26); mark a cut line inside part 2
(the comparison panel last); make part 1 releasable alone (with v2 on, a runbook trial's separate
investigation runs in v1 until part 2, instead of skipping); move A8 to part 2.

---

## Minors

- **m1.** C6 ("no other case's verdict, status or disposition reaches any investigator prompt") is
  contradicted by the existing resolved-case retrieval and precedent blocks, which carry prior
  analyst outcomes on purpose (`agents/prompts.py` `render_cluster`, the `resolved_case` baseline
  split after `:603`; `engine/precedent.py`). Scope C6 to log tool observations, so nobody removes
  precedent to make it pass.
- **m2.** `budget.time_left()` does not exist; `CaseBudget.remaining()` does and returns `None`
  without a stamped deadline (`engine/cost_gate.py:165-170`). Say what the adapter does then.
- **m3.** N1 "compares their bytes with `92ace0fe`": the backend CI lane checks out one commit
  (`.github/workflows/ci.yml:50`, no `fetch-depth`). Reuse the pinned hashes in
  `backend/tests/test_round16_spine_guards.py:27-29`.
- **m4.** The sample key `kind` collides with the entity `kind` in the same observation and with
  `InvestigateEntityInput.kind` (`agents/chat_tools/log_entity.py:119-121`). Name it `record_kind`.
- **m5.** v2's prompt section says leave `query` and `reproduce_query` empty while the JSON schema
  in `INVESTIGATOR_SYSTEM` asks for KQL in both (`agents/prompts.py:708-711`). Give v2 its own
  schema line.
- **m6.** The Demo v2 path cites `R2` while the opening read takes `R1` to `R3` (5.3). Cite the ref
  of the read the mock made, and state that its verdict and confidence equal the v1 path's so Demo
  pins and metrics do not move.
- **m7.** When `first_seen - 1 h` is earlier than `last_seen - max_window`, the case window is clamped
  silently yet labelled "case window"; a `24h` widen can be narrower than the case window;
  `first_seen_millis` 0 is not covered (`models.py:449`). Define each.
- **m8.** A cited `Rn` stores "the first 20 of that read's rows", which the model never saw. The
  Findings chips must tell "events from read R2 (not shown to the AI)" apart from cited samples.
- **m9.** `reproduce_query` and the legacy `EvidenceItem.query` are `keyword` without `ignore_above`
  (`es/indices.py:88-98`), and renderings are cut at 4,000 characters elsewhere
  (`agents/chat_tools/logs.py:1255-1257`); a cut KQL is invalid. Fall back to `entity_kql` when a
  rendering exceeds the bound, never truncate.
- **m10.** "Opened from: Not recorded" for `origin_role` `None` mixes older cases with cases from
  feeds that declare no role (`engine/events_routing.py:180-193`). Use "Not known (an older case, or
  a feed that declares no role)" and the same words in the chat prompt.
- **m11.** `announce_send` notes the query, then takes the permit; a chat read refused as busy keeps
  its noted query and is journaled as sent (`agents/chat_tools/logs.py:1286-1303`,
  `agents/chat_tools/registry.py:451-455`). Take the permit first and mark the record `busy`.
- **m12.** The reads module refetches on every `case.changed` frame (4.14); Event activity cases
  attach often. Refetch only when a run ends.
- **m13.** Missing copy: a run the router closed before any read (today it reads "No investigation
  has run"), every source ineligible, the `refused` and "audit log could not be written" results in
  6.1. `partial` is defined as "the run's first row is not among the 500", which cannot be observed;
  define it as the 500-row bound reached without the run's `CONTEXT` row.
- **m14.** The HEALTH SPEC never consumes `read_limiter`; align it or drop "HEALTH shows it". Demo
  health rows come from the overlay (`state.py:1580-1584`) and lack the field: make it optional in
  `webui/src/lib/types-sources.ts`.
- **m15.** Section `advanced` is `perm: SETTINGS_MANAGE`
  (`webui/src/soc/pages/settings/settings-sections-meta.ts:522-531`), so "others see the state read
  only" cannot happen; the caps comment in `webui/src/soc/pages/settings/advanced.tsx:51-56` says
  caps have no maximum and must be updated for the two new caps.
- **m16.** Reads of trial separate investigations take the `investigation` class; give them the
  lowest class so a comparison never delays a live investigation.
- **m17.** Chat's compatibility mode reads through `EsQueryTool` and builds its own summary
  (`agents/chat.py:3394-3530`). Its rows gain `kind`; say whether its summary gains counts by kind or
  record a limitation.
- **m18.** A rebuilt cluster (`engine/case_cluster.py:275-310`) has synthetic members with no feed;
  its `record_kinds` line must read "not known (rebuilt from stored ids)", not undeclared counts.
- **m19.** `es_query` ids mode must wrap each source's read in a watched record (otherwise 4.5 writes
  one row per connector call), and must say what happens for a push-source member (ring lookup, or
  "Not read: this source keeps only its newest events in memory").
- **m20.** The related-case count still includes the current case when it falls outside the five
  listed (`agents/chat_tools/log_entity.py:414-426`). Subtract it whenever its entity matches.
- **m21.** `preferences_roundtrip.py:67-71` lists the version markers a settings write keeps; add
  `investigator_logs.mode_version`.
- **m22.** Comparison routes: answer 409 for a viewer under row-level scope (as the trial view does,
  `api/routes_runbook_trials.py:526`) and 503 when the trial store cannot be read; add the four
  routes to `docs/reference/permissions.md` in section 10.
- **m23.** The reads table holds links and buttons inside rows; specify the grid semantics (one tab
  stop, arrows between rows and cells, Escape back to the row) as the EVT table does, so the
  keyboard and axe tests have a target.
- **m24.** The trial spend rule uses an estimate (`engine/runbook_trial.py:603-640`); state that the
  v2 arm's estimate comes from v2 runs or v2's caps, not v1 history.
- **m25.** E6 has no reasoned expectation. The stability model counts cues inside every untrusted
  fence (`backend/tests/test_verdict_stability_gate.py` docstring), and the opening read adds fenced
  rows; say what it should show and whether exceeding the threshold blocks merges or only reports.
- **m26.** The inactive migration's audit row and Inbox notice "on the startup path that loads
  preferences" have no once-only mechanism; the chat limits migration only stamps the marker in
  memory (`config.py:2155-2180`). Two replicas or two restarts would write two notices. Cut both
  from 0.2.1, or persist the migrated document with strict compare-and-set and write them only on
  the winning write.
- **m27.** The limiter adds a refusal chat never had. Add a test that one chat question at its own
  bound (`chat_agent.max_log_reads_per_turn`, 40) on one source is never refused while no other
  class waits, or set the capacity to at least that bound. Also correct S51: `engine/stats.py` also
  has `mcnemar_chi2_corrected` (`:76`).

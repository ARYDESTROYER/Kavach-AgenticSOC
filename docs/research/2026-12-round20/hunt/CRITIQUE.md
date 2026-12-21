# Critique of the HUNT spec (Round 20)

Independent review of `docs/research/2026-12-round20/hunt/SPEC.md` (2,197 lines, HUNT-D1 to
HUNT-D32) against the code on `92ace0fe`, the Round 19 plan and its critique resolution
(`docs/research/2026-12-round19/hunting/PLAN.md:1250-1296`), the 12 non-negotiables, R20-D1 to
R20-D5, and the sibling specs that exist today (`logs/SPEC.md`, `health/SPEC.md`,
`chatui/SPEC.md`). Code is cited as `path:line` from the repository root; spec lines as
`SPEC:line`, the LOGS spec as `LOGS:line`.

The spec is careful, re-verifies most code facts correctly (the scheduler loops at
`backend/app/state.py:2948-2966`, the shared gate at `:3029-3042`, the fake's gaps at
`backend/app/es/fake.py:1239-1335` and `:1400-1450`, the push ring, the RBAC matrix, the
attach-only rule at `backend/app/engine/ingest.py:235-244`) and makes three justified departures
from the plan. The problems below are mostly where the spec meets LOGS, where its own numbers do
not add up, and where the lead logic would not produce the leads it pins.

Severity: **blocker** (must change before the build starts), **major** (must change in the spec
before the part that builds it), **minor** (fix in the spec or record as a build note).

Summary: 1 blocker, 33 major, 28 minor (62 points).

---

## A. Contracts with LOGS (the merge order is LOGS, then HUNT)

**1. Blocker. The investigator scenario contract does not match the one LOGS consumes, and 100 is
exactly LOGS' minimum.**
Evidence: HUNT ships the scenarios as `Corpus.scenarios` inside
`build_corpus(seed, now_millis, *, profile, variant)` with fields `id`, `category`,
`cluster: {..., member_refs, ...}`, `truth_refs`, `expected_verdict` and categories `other_source`,
`other_role`, `older_than_24h`, `aged_out`, `rule_grouped`, `injection` (SPEC:1216-1253). LOGS
imports `engine.hunt_eval.corpus.build_investigator_scenarios(seed: int = 0) -> InvestigatorCorpus`
with `sources`, `scenarios`, `manifest_sha256`, and `InvestigatorScenario` fields `scenario_id`,
`kind` (`injection_row`, plus `benign_control`), `cluster_member_refs`, `ground_truth_refs`,
`captured_at_ms` (LOGS:895-911). When the import fails LOGS falls back to its 24-scenario fixture
(LOGS:1131-1136), and below 100 scenarios its lane reads "Not enough evidence yet", never a pass
(LOGS:199-203, `:1154`). HUNT supplies exactly 100, so one malformed or filtered scenario also
drops the lane to "not enough evidence". R20-D2 makes v2 the default only if this lane passes, so a
name or shape mismatch silently decides the operator's first ask against v2.
Required change: adopt LOGS' contract verbatim in 4.12.6 (function name, dataclasses, field names,
the `kind` vocabulary including `injection_row` and `benign_control`, `captured_at_ms`,
`manifest_sha256`, the `sources` tuple with stored feed entries), state which profile the scenarios
live in, give the expected verdict per category (which categories are the 25 false positives and
the 15 Needs human), raise the count to at least 120 so the minimum survives exclusions, and add an
acceptance test that imports the corpus through LOGS' loader path and asserts at least 100 usable
scenarios. The orchestrator should freeze this contract before either part 1 starts.

**2. Major. The limiter and send-seam binding in 4.11 is not the interface LOGS specifies, and the
permit unit is wrong for HUNT's reads.**
Evidence: HUNT expects `async with limiter.acquire(source_id, ReadClass.REVIEW, wait_s=...) as
grant`, grant false on refusal (SPEC:999). LOGS gives `read_class_scope("review", deadline=...)`
and a permit taken inside `announce_send` that raises `SourceBusy` (LOGS:416-458, `:470-480`). LOGS
takes the permit once per watched read record, "no record watched -> once per call" (LOGS:475).
HUNT's review reads have no watched record and send up to 12 requests each (HUNT-D7, SPEC:164-172),
so as written each request consumes a permit. With the review class capped at
`floor(0.2 * R)` grants a minute (24 at the default 120, LOGS:440-444), one source's 17 reads at
several requests each take minutes per source and three to eight sources approach
`max_minutes_per_run` (30). HUNT never mentions `announce_send` or `note_sent_query`, yet its
primitives need raw bodies (composite with sub-aggregations, `function_score`, `top_hits`) that no
existing connector method sends: `aggregate_composite` takes no sub-aggregations
(`backend/app/connectors/elastic.py:1942-2040`), so a direct `search_logs` on the read-only client
would bypass both the limiter and the chat journal's query capture
(`backend/app/agents/chat_tools/logs.py:1286-1303`).
Required change: rewrite 4.11 with LOGS' names and semantics; specify one send seam in
`engine/hunt_reader.py` that opens one watched record per read (so the permit and any
`before_send` fire once per read, matching HUNT-D7), calls `announce_send` before every request and
`note_sent_query` with each body, and catches `SourceBusy` as "Not read: the source was busy". Add
a worst-case duration table (sources by reads by requests at 24 permits a minute) and show it fits
`max_minutes_per_run`, or lower the default sources.

**3. Major. HUNT-D2's claim that LOGS' `before_send` hook covers chat hunt tools is false.**
Evidence: SPEC:96-99 and SPEC:1001 say the hook "applies to chat hunt tool reads automatically".
LOGS-D7 says chat does not set the callback this round and names HUNT's statement as wrong
(LOGS:125-135).
Required change: state that chat hunt tools follow chat's in-memory journal (one `ES_QUERY` row
per read written when the call ends) and inherit LOGS' known limitation; only the review writes its
row strictly before the first request.

**4. Major. Prompt section placement and content duplicate LOGS.**
Evidence: LOGS adds `## Alerts and event logs` between "Choosing lookups" and "Lookup results" and
says HUNT inserts after it (LOGS:738-756, `:1372`). HUNT inserts directly after "Choosing lookups"
(SPEC:927-929) and repeats the alert, event and undeclared definitions (SPEC:942-944).
Required change: insert `## Threat hunting` after `## Alerts and event logs`; replace the repeated
definitions with one line that points to that section; update acceptance 21 to name the new
neighbour.

**5. Minor. Ownership lines that disagree with LOGS' table.**
Evidence: LOGS lists `BENCHMARK_LEDGER_SURFACE` in HUNT's constants block (LOGS:1370) and expects
HUNT to add `"where"` to `ADAPTER_PASSTHROUGH_KEYS` in `agents/investigator_logs.py` (LOGS:835,
`:1374`); HUNT lists neither and forbids touching the adapter (SPEC:1780-1782). LOGS says HUNT adds
nothing to `models.py` (LOGS:1371); HUNT adds `ChatResponse.hunt` and `AuditTargetType "hunt"`
(SPEC:1762).
Required change: list the reconciliation explicitly (who owns the benchmark surface constant, the
one adapter line, the two `models.py` additions) so the orchestrator resolves it once.

**6. Minor. HUNT's fallback record-kind helper is a second implementation of the rule.**
Evidence: SPEC:1000 says `engine/hunt_targets.py` holds "the same function" until LOGS merges;
HUNT-D3 says HUNT never writes a second rule (SPEC:121-122). LOGS says its interfaces are stable in
its part 1 (LOGS:875) and the round merges LOGS part 1 first.
Required change: make HUNT part 1 depend on LOGS part 1's `engine/record_kind.py` (it is small and
pure), or keep the fallback behind a test that fails when both exist after merge.

---

## B. Settings, schedule and state

**7. Major. A HuntingConfig validation error on load would reset every setting, including the
auto-close policy.**
Evidence: both preference loaders answer any validation error with a full default `Preferences()`
(`backend/app/config.py:4312-4325`). The spec has cross-field rules described only as write errors:
"the sum of the caps ... a write over 40 answers 422" (SPEC:514) and `sources` "each an existing
source" (SPEC:502). If either is a model validator, a stored document that breaks it (a source
deleted after it was chosen, caps edited by an older build) fails to load and the whole document,
`auto_close` and `rule_catalog` included, reverts to defaults.
Required change: state that every HuntingConfig rule, cross-field ones included, is repaired on
load (caps scaled to fit 40, unknown source ids dropped with a warning) and checked strictly only in
`PUT /api/hunts/schedule`; add a test that loads a `Preferences` with each broken `hunting` form and
asserts `auto_close` and `sources` survive unchanged.

**8. Major. The plan write and the revision bump are two stores with no atomic order.**
Evidence: `PUT /schedule` writes `Preferences.hunting` through `audited_prefs_write`, then bumps the
schedule document's revision by CAS (SPEC:633). `audited_prefs_write` has no revision; it is a
compare-and-swap on the change set (`backend/app/audit/prefs_write.py:1-22`, `:187-226`). Two PUTs
with the same `expected_revision` both pass a pre-check, both save, and the loser of the bump gets
`409 hunt_revision_conflict` after its plan was already saved; a store failure after the prefs save
leaves the revision stale.
Required change: check `expected_revision` inside the `transform` against a strict read of the
schedule document and bump in the same request only after the save, with a stated outcome when the
bump fails (success with a reload hint), or keep a `plan_revision` inside the `hunting` block so the
prefs write is the only write.

**9. Major. Enabling would start an immediate run and write false missed days.**
Evidence: the loop takes the most recent configured date `D` whose fire time is past
(SPEC:1340-1344); a day with no record is claimed when under `catch_up_hours` and recorded
`missed (backend_down)` when over it (SPEC:1352-1353); missed days are back-filled up to seven
(SPEC:804). Enabling at 10:00 with a 06:00 schedule claims today at once; enabling on a Sunday with
`mon` to `fri` records last Friday as "The backend was not running at 06:00"; re-enabling after a
month off back-fills seven false missed days. The copy "The first report arrives after {weekday}
{date}" (SPEC:1645) contradicts this.
Required change: ignore every `D` whose fire time is before `enabled_at` of the current generation
(no claim, no missed record, no back-fill), and say whether a first run for today is offered
(the dialog's "Run once now" already covers it). Add tests for enable after the fire time, enable on
a filtered weekday, and re-enable after a gap.

**10. Major. A transient read failure would pause the schedule permanently.**
Evidence: step 8 pauses on an owner check failure (SPEC:1354-1356); the run pauses on
`job_permission_lost` (SPEC:1405-1407). `_permission_alive` returns false when the users or custom
roles documents cannot be read (`backend/app/engine/jobs.py:586-604`), so a KV blip becomes
`paused (owner_lost)`, a manager notice and a schedule that stays off until someone re-enables it.
Required change: distinguish "owner definitively lost" (account inactive, generation changed, grant
or floor role gone, read successfully) from "could not check" (health error, retry next tick, the
run fails `hunt_store_unavailable` without pausing). Test both.

**11. Major. `active_run` can stick, and a manual run collides with the scheduled claim.**
Evidence: Run now increments the allowance and sets `active_run` in one CAS write before the job
exists (SPEC:1374-1378); the claim also sets `active_run` (SPEC:1357-1358); a run whose `active_run`
differs fails `hunt_superseded` (SPEC:1385). Nothing clears `active_run` when job creation fails,
when the registry is full (SPEC:1318), or when a run dies in `finalize` before clearing it, so every
later run answers `409 hunt_running`. A manual run in progress at 06:00 is either overwritten by the
claim (and fails `hunt_superseded`) or blocks the scheduled day; the spec does not say which.
Required change: define compensation (clear `active_run` and refund the allowance when the job is
not created), a repair rule at startup and on each tick (an `active_run` whose job is absent or
terminal is cleared), and the collision rule (the scheduled claim waits while a manual run is
active, inside `catch_up_hours`). Add tests.

**12. Major. "The date" of a day record and a report is defined two ways.**
Evidence: `D` is the fire date and its window is the day before (SPEC:1340-1344); `HuntReport.
local_date` is "the reviewed day" (SPEC:606); `HuntDayRecord.date` is "(local)" (SPEC:608); the
idempotency key uses `D` (SPEC:1364); the Demo pins "the report for 3 days ago" (SPEC:1290); copy
says "Daily event review for {weekday} {date}" (SPEC:1566). Off-by-one errors across the day ring,
the missed-day copy and the Demo pins follow.
Required change: name two fields (`fire_date`, `reviewed_date`), say which each record, key, copy
string and pin uses, and test one window across a daylight saving change with both dates shown.

**13. Minor. Owner authority differs with role-based access on and off.**
Evidence: with access off the owner must meet the manage floor (SPEC:581-582, `:1355`); with access
on the job checks only `sources:read` and `hunts:run` (SPEC:1363), so an owner demoted to an analyst
keeps owning a schedule they could not enable.
Required change: require `hunts:manage` for a scheduled run's owner in both modes (the loop checks
it; the job carries it in `required_permissions`).

**14. Minor. The no-auth profile is not described.**
Evidence: auth is off by default (AGENTS section 10); `_permission_alive` returns true then
(`backend/app/engine/jobs.py:575-577`) and the floors apply only with auth on
(`backend/app/api/routes_team.py:235-238`). The spec does not say who the owner is, what
`owner_display` shows, or what happens when auth is later turned on (the empty owner fails the
check and the schedule pauses).
Required change: one paragraph and one test for auth off, and for turning auth on with the schedule
on.

**15. Minor. Sources removed under a running schedule.**
Evidence: `hunting.sources` keeps ids after a source is deleted or after the sources reset
(SPEC:770). The schedule stays `on` and fails `hunt_no_readable_source` every morning.
Required change: say what deletion and the sources reset do to `hunting.sources` and the schedule
(drop the id on load; pause with a reason when none is left), with copy.

**16. Minor. A local time near midnight leaves a gap.**
Evidence: the window ends at `min(D 00:00, now - ingestion_delay)` (SPEC:1343-1344). With a fire
time of 00:05 and a 15-minute delay, 23:50 to 00:00 is never reviewed.
Required change: refuse a `local_time` earlier than `ingestion_delay_minutes` after midnight, or
delay the fire until the window can be complete.

---

## C. Reads, primitives and the fake

**17. Major. Read accounting contradicts itself.**
Evidence: HUNT-D7 says one read is one primitive call with its second phase inside it
(SPEC:164-172), and 4.12.4 makes `first_seen`, `rare` and `sample` two-phase single reads
(SPEC:1156-1162). The plan reserves "6 (three pair kinds, window and history each)" for slot 2,
"2 (window and history)" for slot 3, and "6 (strata, draw, ...)" for slot 4 (SPEC:813-818), which
counts phases as reads. `first_seen` may send 10 composite pages and 10 history requests (SPEC:1160),
over HUNT-D7's 12-request cap. The `needed` formula, the over-cap numbers, the property test and the
enable dialog all depend on one rule.
Required change: pick one rule (HUNT-D7's is the one the audit row assumes), recompute the
reservations and the worked example at SPEC:820-824, and give each primitive a per-read request
budget that sums under 12, with "at least" when it is hit.

**18. Major. Truncated history makes false first-seen and rare leads.**
Evidence: composite paging stops at 10,000 buckets (`backend/app/connectors/elastic.py:470-471`)
in key order, not count order. For `first_seen` and `rare`, a value missing from a truncated history
read is reported as new or rare, the opposite of a lower bound; HUNT-D8 only says such reads are
"at least" (SPEC:174-182). For `distinct` and `sequence`, the window composite on a busy field
(a day of `source.ip`) can stop before the attacker's key and the slot then reads "invalidated"
(slot rules at SPEC:1202-1205 have no "at least means inconclusive" clause; only library hunts do,
SPEC:1117-1120).
Required change: a candidate from a truncated history read is not a lead (or is labelled "not seen
in the part of the history read" and scores 0); a truncated window read makes the slot
`inconclusive`, never `invalidated`, for every slot; consider `terms` ordered by the
`cardinality` sub-aggregation for `distinct`. Test each with an injected 10,001-bucket history.

**19. Major. Two-field keys and the `filter` aggregation are not buildable as written, and the fake
list misses them.**
Evidence: `sequence` phase 2 is "`terms` on `by` with `top_hits`" (SPEC:1159), but several hunts
key on two fields (`source.ip` and `user.name`, `source.ip` and `host.name`, SPEC:1127-1131); a
`terms` aggregation takes one field. Phase 1 uses `filter(first)` and `filter(then)`
sub-aggregations; the fake implements `filters` but not `filter`
(`backend/app/es/fake.py:1301-1313`), and HUNT-10's feature list (SPEC:1260-1277) does not add it.
Required change: specify the phase-2 body for one and two keys (a composite on the key fields
restricted by a `bool.should` of the phase-1 keys, with `filter` then `top_hits` sub-aggregations),
add `filter` (and `multi_terms` if used) to HUNT-10 with golden tests, and add both to the probe
script.

**20. Major. A built-in hunt fails its own validator.**
Evidence: `hunt-web-exploit-then-upload` uses `url.path:*upload*` (SPEC:1128); the grammar refuses a
leading wildcard (`backend/app/connectors/filter_grammar.py:180`, `:715`), and the library
validator refuses a query that fails the grammar check (SPEC:1057-1059). `hunt-web-tier-scan` says
"denied network events" without grammar text, and `event.type` is not in `MODEL_FIELDS`
(`backend/app/connectors/filter_grammar.py:123-136`).
Required change: write every built-in query's grammar text in the spec (for example
`event.action:upload OR url.path:/upload*`, and `event.category:network AND
event.outcome:failure` for denied traffic) and pin them in acceptance 18.

**21. Major. The hour-of-week read's bound is wrong and can overflow.**
Evidence: "a 14-day composite with a 1-hour `date_histogram` ... for the top 20 candidates'
entities, at most 3,360 buckets" (SPEC:1186-1188). A 1-hour histogram over 14 days is 336 buckets
per entity, so 20 entities give 6,720; folding to 168 hours of the week happens in Python. With
`history_days` up to 30 (SPEC:508) it is 14,400, over the 10,000-bucket cap. Acceptance 54 asserts
under 3,360 and would fail.
Required change: fix the arithmetic, cap the hour-of-week history at 14 days whatever
`history_days` says (or cut the entities so the product stays under 10,000), and correct the test.

**22. Minor. Fake strict mode and the clock need two more sentences.**
Evidence: HUNT-10 adds a clock that resolves `now-` bounds (SPEC:1274) while "the default keeps
today's behaviour" (SPEC:1263); today a `now-` bound is skipped and matches everything
(`backend/app/es/fake.py:1162-1180`), which Demo pages and older tests rely on.
Required change: say the clock resolves `now` only when a clock is passed (or only in strict mode),
and list `filter`, `multi_terms` and `random_score` with `_seq_no` on rings in the strict feature
table.

**23. Minor. OpenSearch and Wazuh are not addressed.**
Evidence: targets call the review "native for the Elasticsearch family" (SPEC:1145-1146); Round 19
D37 says OpenSearch and Wazuh read "this backend reads Elasticsearch only" for Test connection, and
`random_sampler` does not exist on OpenSearch. The probe targets 8.19 only.
Required change: state which source types the review and the hunt tools read, and the readiness
sentence for the others.

---

## D. The lead logic and the Demo pins

**24. Major. The random-review entity is undefined, and with the obvious choice the HUC-14 trap
becomes a lead.**
Evidence: `outside_hours` and `busy` are scored "for the entity" (SPEC:844-845) but no rule says
which field of a sampled event is its entity. In the Demo scan, `192.0.2.200` makes 80 denied
connections in 15 minutes (`backend/app/engine/demo_event_logs.py:301-324`); the firewall events
carry no `host.name` for the source. If the entity is `source.ip`, it has no history (outside hours,
10) and 80 events against a median of 0 (busy, 15): 25 points, the floor, so a lead names
`192.0.2.200`, which the Demo pin forbids (SPEC:1295-1298) and which defeats HUC-14 as a benign
trap. The pre-rank for "the top 20 candidates" is also undefined, so a burst with no rare field may
never get its hour-of-week read.
Required change: define the entity per event category (for example authentication: `user.name`;
process and DNS: `host.name`; network: `source.ip` only when internal), define the pre-rank used to
pick the 20, and decide how `busy` treats scanning (for example, it never applies to denied
traffic alone). Recompute the Demo pins by running the scoring on paper and pin them in a test that
fails loudly.

**25. Major. First-seen (host, process) pairs flood the slot, and the pinned lead depends on a hash
tie.**
Evidence: HUNT-D10 adds (`host.name`, `process.name`) on any event (SPEC:195-201). In the Demo,
routine process events pick one of 8 processes on one of 60 workstations at about 15% of traffic
(`backend/app/engine/demo_event_logs.py:61-70`, `:75-76`, `:144-155`): 480 pairs against a few
hundred process events of history, so a large share of a day's process events form first-seen
pairs (my estimate is about twenty a day with eight days of history). All score 25, the slot cap is
4 (SPEC:510) and ties break by hash (SPEC:849-850), so the pinned (`r.alvarez`, `srv-dc03`) lead
(SPEC:1294) survives by chance. On a real estate the pair kind is pure noise.
Required change: drop the (host, process) kind or score it by prevalence (a process seen on many
hosts scores nothing), rank first-seen leads by pair kind and prevalence before the hash, and make
the pinned test independent of tie-breaks.

**26. Major. The `fail_then_success` component has no read in slot 4.**
Evidence: the component needs a `sequence` read (SPEC:843); slot 4's six reads are strata, draw, up
to three rarity history reads and the hour-of-week read (SPEC:816, `:1186-1188`). The plan has the
same gap (PLAN:422-427). The `fail_then_success` canary's recall target (SPEC:1987-1989) then
depends on the library rotation (two of six hunts a day).
Required change: either reserve one `sequence` read in slot 4 (and update the plan reads) or drop
the component from the random review and say which slot is expected to find each canary.

**27. Major. The indicator sweep and the 40-point component use internal entities of closed
cases.**
Evidence: slot 1 sweeps "the entities of every case closed in the last 30 days" classified true
positive (SPEC:1202), and `indicator` gives 40 points to any event of such an entity (SPEC:839).
A remediated victim host or user then makes every one of its events a 40-point candidate for 30
days, filling the indicator cap and the random review's per-entity allowance with known,
handled entities.
Required change: sweep only external indicators from those cases (addresses outside the internal
ranges, domains, hashes, URLs) plus the watchlist, and label internal entities "entity had case N"
without points.

**28. Major. The telemetry check has nothing to compare with.**
Evidence: a `fill_drop` compares a stratum's fill rate "against the previous run's stratum"
(SPEC:1191-1193), but `HuntStratum` stores only counts and `sampled` (SPEC:602).
Required change: add the per-field fill rates to `HuntStratum` (or a small per-stratum baseline in
the `metrics` document) and include them in the size budget.

**29. Major. HUC-01's thresholds depart from the research ground truth.**
Evidence: the Round 18 research defines HUC-01 as at least 3 accounts and 10 failures with the
malicious source making 14 failures on 3 accounts (`docs/research/2026-12-round18/hunting/RESEARCH.md:566`);
`hunt-auth-spray` needs 10 users and 20 events (SPEC:1101-1102, `:1126`). Either the new corpus
is built to the hunt's thresholds (a self-fulfilling gate, against PLAN-C25's "acceptance phrases
kept verbatim") or the gate fails.
Required change: keep the research thresholds or state the HUC-01 storyline counts in 4.12.6 with
the reason for the change, and add a low-and-slow variant the hunt is expected to miss, recorded as
a known limitation.

**30. Major. The corpus has no undeclared source, so R20-D4's refusal is untested.**
Evidence: corpus sources are an events and alerts feed, an events-only EDR and a push ring declared
events (SPEC:1219-1223). Acceptance 16 asserts "never an undeclared one" (SPEC:1896-1897). LOGS'
own fixture includes "a second Elasticsearch source with an undeclared data view"
(LOGS:1132-1136).
Required change: add an undeclared source (and an events feed holding `event.kind:alert`
documents, and `event.kind:signal` ones) to the corpus, with tests for the review skipping it and
for chat tools labelling it undeclared.

**31. Minor. Canary recall targets are asserted without saying which slot finds what.**
Evidence: targets of 0.8 and 0.5 (SPEC:1987-1990); `rare_process` is found by slot 3 only on the
day its rotating field is `process.name` (one day in five, SPEC:1204), and by slot 4 only when
sampled.
Required change: give each canary its expected slot and the reasoning for its target, so a lane
failure is diagnosable rather than a flake.

**32. Minor. The Demo cannot show precision and has three small contradictions.**
Evidence: seven reports with three review-sample leads each give 21 sample leads, but the Demo
promises seeded grades "for 30 sample leads" so the precision panel shows (SPEC:1302-1304; precision
appears from 30, SPEC:1430-1433). "No audit rows" and "the Demo stack's audit receives the read
rows" are both stated (SPEC:1286-1287). The Demo corpus has business hours by UTC weekday
(`backend/app/engine/demo_event_logs.py:192`), so the pins depend on the weekday the Demo
starts. Computing seven reports "at Demo start" adds start latency nobody has measured.
Required change: seed the metrics document directly (or raise the Demo's sample size), pick one
audit sentence, pin the reports for seven different start weekdays, and compute the reports lazily
on first read with single flight, measured in MEASURE.md.

**33. Minor. The seed is predictable from data any reader sees.**
Evidence: the seed is derived from the generation, the date and the source id, and stored in the
report (SPEC:1183-1185), so anyone with `hunts:read` can compute tomorrow's seed.
Required change: add a secret salt held in the schedule document (never served), and store the
derived seed in the report after the run for reproducibility, as the Round 17 trial sample is
salted.

---

## E. Storage, reports and the read paths

**34. Major. The worst-case report cannot fit 256 KiB with the stated trimming order.**
Evidence: at the model bounds a lead holds 5 refs of up to about 620 bytes each, 8 score components
with 200-character details, a 512-character value and pair, and an AI note of 2,000 characters
with 5 more refs (SPEC:596-600): about 11 KB, so 40 leads are about 440 KB before candidates
(100 with up to 8 components each, about 200 KB) and queries. The trimming steps (SPEC:760-765)
never touch notes, refs or candidate details, and the test "asserts it fits before and after
trimming".
Required change: recompute the worst case from the field bounds, add trimming steps for candidate
score details, AI note text (the full note stays in the `hunt.lead_triaged` row) and ref
`index`/`id` lengths, or lower the bounds, and state the test as "fits after trimming".

**35. Major. Two other KV documents exceed their own byte bounds.**
Evidence: `lead_state` is a ring of 2,000 `HuntLeadState` at most 256 KiB (SPEC:756); one entry
with `lead_id`, user names, ISO times and a case id is about 300 bytes in JSON, so 2,000 need about
600 KB and writes fail after about 850 graded leads. `metrics` keeps 120 days per method with up to
11 methods (four slots plus six library hunts) and nine counters (SPEC:758), about 130 KB, at its
128 KiB bound.
Required change: size both from the field bounds (fewer entries, compact arrays, or per-month
documents) and add a fill test for each at its maximum.

**36. Major. `GET /leads` reads every report.**
Evidence: leads live only inside `r-<run_id>` documents (SPEC:753); `lead_index` holds keys and day
counts, not rows (SPEC:755). `GET /leads` filters across reports with a cursor (SPEC:644), so one
page can read up to 200 documents of up to 256 KiB each, every time the Leads tab opens.
Required change: keep a compact leads table (one document per local day or a bounded ring of lead
summaries), default the tab to 14 days, and state a read budget per request.

**37. Major. The cases reset as described would delete the schedule, and a running run is not
handled.**
Evidence: `_clear_hunt_reports` deletes "by the `hunt_store` tag" (SPEC:767-771), but every
document in the namespace carries the same tag (SPEC:744), and the existing pattern deletes the whole
namespace (`backend/app/engine/reset.py:621-665`, SQL `where namespace = ...`). The spec wants the
schedule and suppressions kept. A run in progress keeps writing its report and the index after the
reset.
Required change: select by key prefix (`r-`, `index`, `lead_index`, `lead_state`, `metrics`) in
both backends, cancel an active `hunt_run` first (the `_cancel_trial_shadows` pattern,
`backend/app/engine/reset.py:600-618`) and clear `active_run`, and test both backends. Correct
SPEC:1735: there is no factory purge list; `factory_purge_strict` removes every unprotected document
and keeps the jobs registry (`backend/app/stores/memory.py:222-257`), so say what happens to a
`hunt_run` job row that survives a factory reset.

**38. Minor. One query per source per slot cannot show "the exact queries".**
Evidence: `HuntSlotResult.queries` holds one `HuntQueryText` per source (SPEC:601), while slot 2
makes six reads per source.
Required change: one entry per read (bounded by the plan's reads), or say which read's query is
kept and that the rest are in the audit log.

**39. Minor. Downloads need formula defusal and cost needs server-side withholding.**
Evidence: the CSV download carries log values (SPEC:642); the audit export defuses formulas
(`backend/app/engine/audit_export.py:48-49`, `:119-121`). `cost_usd` in reports, notes and metrics
is shown only "with `cost:view`" in the page (SPEC:1567), while Round 16 withholds spend
server-side for viewers without it.
Required change: use `defuse_formula` for every CSV cell, and strip cost fields from
`/reports*`, `/metrics` and `/schedule` (the spend plan) for callers without `cost:view`.

**40. Minor. Export and rollback are not checked.**
Evidence: the spec adds a job kind, a KV namespace, a `Preferences` block and a config mapping
property; the N to N-1 rollback lane exists (`scripts/rollback_lane.py:41-69`) but is not mentioned.
Required change: add acceptance that the rollback lane passes with a stored `hunting` block, a
`hunt_run` job row and `hunts` documents, and a DEPLOY rollback line for REL.

---

## F. Leads, cases and the non-negotiables

**41. Major. Promote can be closed at once by an analyst policy.**
Evidence: `_register_candidate_held` first calls `_close_by_analyst_policy`, which closes a
declared-benign cluster before anything else (`backend/app/agents/pipeline.py:2266-2277`).
`register_held_candidate` "runs the existing candidate registration" (SPEC:254-260), so a person's
Promote can return a closed case.
Required change: say whether Promote skips the analyst-policy close (a person asked for a case) or
reports `{closed_by_policy: true}` with copy; test it.

**42. Major. Promote of an Event activity case leaves no "left" mark.**
Evidence: Round 19 starts MTTA, dwell and the response clock when a case leaves Event activity,
reading `event_activity left`, `assigned`, `analyst_action`, `decision` or status entries
(`backend/app/engine/events_routing.py:729-783`). A `hunt_promoted` entry is none of them, so
setting `decision_by` and the assignee moves the case to Active without a start time.
Required change: write an `assigned` entry (or `event_activity left` with `left_by: person`) in the
same held section, and test the Round 19 metrics on a promoted case.

**43. Major. Promote and lead rows fail for push-source leads.**
Evidence: Promote re-reads refs with `fetch_by_keys` (SPEC:1436-1438) and `/rows` re-reads the same
way (SPEC:641); a push source answers `push_source_not_retrievable`
(`backend/app/api/routes_case_events.py:25-27`), so every ring lead answers
`409 hunt_lead_events_gone` while its events are still in the ring.
Required change: re-read ring refs from the ring by id (the explorer's held events), and only answer
`events_gone` when the ring no longer holds them.

**44. Major. The hunt outcome callout can show the model's claim as code.**
Evidence: the state comes from the model's header and is only checked against four values
(SPEC:958-966); the callout is added by code. Round 7's provenance tags separate `code` from `ai`,
and `callout` is an AI-authored type (`backend/app/agents/blocks.py:236`). After `run_hunt`, code has
computed an outcome (SPEC:1117-1120) the model may contradict.
Required change: mark the callout `provenance: ai`; when the turn ran `run_hunt`, compare the stated
state with the code outcome of the cited runs and show "The hunt's own outcome was {state}" (or drop
the field) on a mismatch; test it. Use tone `info` for Invalidated: green `success` reads as "safe",
which the spec itself forbids (SPEC:945).

**45. Major. The protocol says hunts read event logs, but the default reads everything, and on an
undeclared SIEM the library reads nothing.**
Evidence: the prompt says "Hunts read event logs" (SPEC:942) while `hunt_analyze` defaults to
`record_kind=any` (SPEC:908). `run_hunt` defaults to `event` (SPEC:134-135); on a source whose feeds
declare no role a kind filter is `not_searchable` (LOGS 4.8), and a stored feed declares a role only
when its entry names it (`backend/app/connectors/elastic.py:731-738`), so on an existing attachment
without declarations all six built-ins return nothing. The outcome rule does not define the
outcome when no source can be read for the kind (SPEC:1117-1120). The operator's ask was the
ability to browse all logs.
Required change: make the protocol line say each result names what it read; define `run_hunt`'s
outcome as `failed_no_data` with the gap "no source declares event logs" when no target remains, and
let chat (not the scheduled review) fall back to undeclared records labelled as such, or state why
not; add the case to acceptance 16 and 26.

**46. Major. REV-08's isolated stack cannot be reused without editing trial files.**
Evidence: the spend guard reads `RUNBOOK_TRIAL_LEDGER_SURFACE` directly
(`backend/app/engine/runbook_trial_shadow.py:247-271`), the usage mirror and audit rows are tagged
with it (`:446`, `:994`, `:1071`, `:1255`), and `TrialStack` is built from a `TrialEnv` and a
`ShadowJob` (`:529-606`). HUNT may not edit these files (SPEC:1784-1786) and LOGS edits them for
its mode trial.
Required change: either ask LOGS (or the trial owner) for a surface parameter in the merge table, or
give HUNT its own small isolated stack, and state which, with the `hunt` surface on every usage
row. Also count the lead's member re-read as one audited read inside slot 7, and say that "the
injection gate has passed" means the CI test, not a runtime switch (SPEC:1477-1478).

**47. Minor. The role floor does not equal the default matrix for Investigate.**
Evidence: HUNT-D23 says turning access on "changes nothing" (SPEC:297-302), but Investigate needs
`cases:reinvestigate` (SPEC:647), which Analyst tier 1 and Responder lack
(`backend/app/rbac/policy.py:473-500`), while the run floor lets them Investigate with access off.
Promote to another person needs only `cases:write` (SPEC:646).
Required change: apply the case grants' own floors with access off, and require `cases:assign` when
the assignee is not the caller.

**48. Minor. "Model-written queries: never" is not true of `where`.**
Evidence: SPEC:73-74 and the known limitation at SPEC:2131; HUNT-05 gives the model a `where`,
`first` and `then` in the filter grammar (SPEC:913-917).
Required change: say "the model writes filter conditions in the restricted grammar, checked against
a fixed field list; code builds every request", and say how `@role` and `@source` in `where`
interact with `record_kind`.

**49. Minor. `hunt_reports` taint and notes.**
Evidence: `hunt_reports` returns lead entity values "fenced" (SPEC:229-235); it does not say they
join the taint ledger, nor what happens to `ai_note` text.
Required change: add every value to the taint ledger (so `lookup_indicator` refuses them) and leave
`ai_note` out of the model observation.

**50. Minor. `event.kind:signal` alerts are not excluded.**
Evidence: every review request carries `NOT event.kind:alert` (SPEC:124-126); Elastic Security
alert indices written by older rule engines use `event.kind: signal`.
Required change: exclude both values.

---

## G. Notices, starters, Console and docs

**51. Major. Part 2 does not fit one build part.**
Evidence: part 2 is about 29 person-days and 9,000 lines (SPEC:1825-1846): the schedule loop, the
job, the review, leads and Promote, notices, Demo, the whole L-sized Hunts page with keyboard
grading and phone layout, REV-08, two chat additions and the Help Center. Round 19 split each
package into a backend part and a Console part.
Required change: split into part 2 (backend review end to end, Demo, routes, notices, starter) and
part 3 (the Hunts page, the enable flow, Settings and Standup edits, docs, screenshots), with REV-08
cut by default unless LOGS part 2 has merged before part 3 starts.

**52. Major. The CI time of the canary lane and the full suite is not budgeted.**
Evidence: 50 canary seeds in the lane and 5 in the full suite, each building a corpus and running a
full review on the strict fake (SPEC:313-318, `:2049-2051`); the fake filters linearly in Python.
MEASURE.md records corpus time but no budget (SPEC:2063-2064).
Required change: state a time budget per seed and per lane (and for the scripted planner), measure
it in part 1 before fixing the seed counts, and add the lane's explicit timeout. Remove "when
present" for LOGS' module after merge so the lane cannot pass by skipping it.

**53. Minor. The personal notice category is shown wrongly in Inbox preferences.**
Evidence: `NotificationCategory.HUNT_REPORT` is off for everyone but the owner (SPEC:244-251), but
the Inbox preferences matrix lists categories from `NOTIFICATION_CATEGORIES` with an implicit
default on (`webui/src/soc/pages/Inbox.api.ts:146-167`), and the dispatcher's own default is
deliver (`backend/app/notifications/dispatch.py:447-487`). `Inbox.api.ts` is not in HUNT's file
list; the new trigger also needs a label in the notification templates and a row in the
Notifications editor.
Required change: add the category, its label and a default-off display to `Inbox.api.ts`; list the
template and editor files; say whether the owner's own mute is honoured.

**54. Minor. Extending the `hunt` starter family changes who sees the existing starter.**
Evidence: `FamilyNeeds` is per family (`backend/app/engine/chat_starters.py:164-191`); adding
`hunts:read` to `hunt` would hide the ATT&CK hunt starter from roles without it, and hiding the
family for a day would hide both. CHATUI keys icons by starter id (`chatui/SPEC.md:226-233`).
Required change: add a new family `daily_review` (kind `platform`, needs `hunts:read` and
`hunt_reports`).

**55. Minor. The promptbook module cannot use the library's helper without a cycle.**
Evidence: `book` and `starter` are module-local in `webui/src/soc/chat/composer/prompt-library.ts:164-178`;
`hunt-prompts.ts` would need them while `prompt-library.ts` imports it. CHATUI leaves its insertion
point "at the end of `STARTER_PROMPTS`" (`chatui/SPEC.md:231-232`), not after the Hunt starters
(SPEC:1774).
Required change: export plain data from `hunt-prompts.ts` (slug, title, steps, tools) mapped
through `book` in `prompt-library.ts`, at CHATUI's insertion point. Make promptbook 5 generic
("Is a scan of our web servers a compromise?"), not the Demo's storyline.

**56. Minor. The prompt names a command the model never sees.**
Evidence: "/hunt" is expanded in the Console to an indicator question
(`webui/src/soc/chat/composer/commands.ts:143-149`). Forcing the ABLE hypothesis and a `hunt` header
onto every indicator lookup makes simple answers heavy.
Required change: drop "/hunt" from the protocol and say the loop applies to hypothesis hunts, not
single-indicator lookups. Accept `behaviour` as an alias of the `behavior` header key.

**57. Minor. HEALTH asked for `next_run_at`.**
Evidence: HEALTH reads the `daily_event_review` row and asks for `next_run_at` in ISO UTC
(`health/SPEC.md:1707-1710`); 4.9.3 does not list it (SPEC:891-894).
Required change: add `next_run_at` to the row.

**58. Minor. Shared files missing from the merge table.**
Evidence: HUNT edits `docs/reference/permissions.md`, `api.md`, `configuration.md`,
`docs/analyst/chat.md`, `docs/operations/background-jobs.md` and `docs/automation/index.md`
(SPEC:2086-2090), which LOGS and HEALTH also edit; LOGS expects the
`automation-daily-event-review` anchor in `settings-sections-meta.ts` (LOGS:1382), which HUNT does
not list.
Required change: add these files to 7.3 with owners and order.

**59. Minor. Keyboard grading shortcuts and two copy slips.**
Evidence: `1`, `2`, `3` grade the selection (SPEC:1668-1670); WCAG 2.1.4 needs single-key shortcuts
to be active only on focus or remappable. The day list mixes a kind ("Manual") into outcome marks
(SPEC:1564-1565). The callout cites "4.6's outcome table" (SPEC:965), which is in 6.5.
Required change: say the keys work only while the Leads table has focus; show Manual as a separate
mark; fix the reference.

**60. Minor. Standup per-caller data needs the caller.**
Evidence: `GET /api/standup/report` takes no user and has no 60-second cache in the route
(`backend/app/api/routes_standup.py:108-173`); `daily_review` depends on the caller's `hunts:read`
(SPEC:661-663) and the spec says it is cached "as the Standup does today" (SPEC:1423).
Required change: add the access view to the route and apply the field after any shared cache.

**61. Minor. Day-missed rows across replicas and failure naming.**
Evidence: missed days are audited (SPEC:799-802) and decided by CAS (SPEC:1369-1372); audit first
means the losing replica also writes a row. A pruned job is recorded `failed (hunt_store_unavailable)`
under the action `hunt.day_missed` (SPEC:802).
Required change: write the audit row only from the CAS winner (or a failure row from the loser), and
give a pruned job its own code (`hunt_job_lost`) and a `hunt.day_failed` action.

**62. Minor. Job status and report state can disagree.**
Evidence: a slot that ends `not_run: read_limit` is not an item failure, so the job ends Succeeded
(`backend/app/engine/jobs.py:714-737`) while the report reads Partial; the Jobs page and the Hunts
page then disagree.
Required change: map the report state onto the job result (or hide `hunt_run` rows' status in favour
of the report's) and test it.

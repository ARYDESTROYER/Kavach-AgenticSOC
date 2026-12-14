# Round 19 PLAN (investigator log access and the daily event review): independent critique

Critic for package PLAN (docs only). Subject: `docs/research/2026-12-round19/hunting/PLAN.md` (729 lines) on
branch `claude/round19` at `c8cf92ca`. Read only: no repository file other than this one was written. Written
2026-12-13.

Inputs read: the orchestrator's DECISIONS (house rules, D14, D20 to D23, the PLAN section and the ownership
lists), `critique.md` sections 1 to 3 and 4.3 PLAN, `research.md` sections 3 and 4, `events.md` section 3,
`ROADMAP.md` section L, `docs/research/2026-12-round18/hunting/PLAN.md`, the other Round 19 specifications
(`events/`, `events-routing/`, `sources/`, `runbook-trials/`, `ui/`) for overlaps, and every code line the plan
cites. One probe was run against the in-memory Elasticsearch client in the backend virtual environment (quoted
under PLAN-C18). No Demo was started (the plan ships no code).

**Verdict: a strong research synthesis that is not yet a safe plan to build from.** It meets every item of the
critique 4.3 PLAN list and decisions D20 to D23 on paper (one investigator design, one cap, one window, the
ladder, a 06:00 wall clock in `SlaPolicy.timezone`, the `hunt_run` job and day claim, a person as owner, a
`hunt` surface inside the budget, the slot plan on HUNT-04 to HUNT-06, leads with a Wilson interval from 30,
off by default, the push decision, the fake additions, a rewritten section L). But **three blockers** (an
evaluation the replay harness deliberately cannot express, a "never auto-closed" promise the pipeline does not
keep, and an unattended identity stored where any settings writer can change it) and **twenty-three majors**
would reach the build. Most fixes are a paragraph each. The plan also under-delivers two of the operator's
words: the investigator item the operator called "first" is not first, and "the agent" plays almost no part in
the daily review.

---

## 1. Claims about today's code

Held (cited line read, or behaviour run):

| Claim | Result |
|---|---|
| Investigator tools: `es_query` (originating source only), `enrich`, `rag_retrieve` | true, `backend/app/agents/pipeline.py:683-707`; push sources get `query_source=None` (`engine/case_cluster.py:177`) |
| `es_query` filters, `now-24h` default, 50 rows (200 max), 12,000-character budget | true, `backend/app/tools/es_query.py:27-45`, `:54-84`, `:113-114` |
| One tool per step, `max_tool_calls` 8, at most 11 steps, cumulative `max_tokens` 20,000 | true, `agents/prompts.py:701`, `config.py:646-648`, `agents/investigator.py:508`, `engine/cost_gate.py:106-115` |
| One `TOOL_CALL` row written after the tool returns | true, `agents/investigator.py:664-670` |
| Model-written evidence `query` and `reproduce_query`, normalised, entity fallback | true, `agents/prompts.py:705-711`, `agents/pipeline.py:2310-2315` |
| Chat log tools, `LOG_TOOLS`, `max_log_reads_per_turn` 40, `ENTITY_DEFAULT_WINDOW` 7 days widening once to 30 | true, `agents/chat_tools/registry.py:56-68`, `config.py:2221-2226`, `agents/chat_tools/logs.py:174-177` |
| `ChatToolContext` fields | true, `agents/chat_tools/base.py:243-300` (but see PLAN-C10: "Built ONLY by `AppState.build_chat_tool_context(request, body)`", `:244`) |
| `Cluster.first_seen_millis` and `last_seen_millis`; the Case keeps only `first_seen_millis` | true, `models.py:446-447`, `:2152` |
| `TaintLedger.claim_log_reads` | true, `agents/chat_tools/taint.py:467-477` |
| `capture_renderings` | true, `engine/log_rows.py:405-418` |
| Replay fixture holds only the cluster's members, at most 50 | true, `engine/replay/stack.py:400-418`, `config.py:2705-2735` |
| `ReplayArmSpec` fields; exact McNemar | true, `engine/replay/params.py:45-67`, `engine/stats.py:46` |
| Paged composite on the read-only connector | true, `connectors/elastic.py:1920-1930` |
| Hunt starter reading (most common technique, 7 days) | true, `engine/chat_starters.py:2193-2212` |
| `SlaPolicy.timezone` default `"UTC"` | true, `config.py:1918` |
| Three scheduler loops; the shared gate (setup, kill switch, Demo) | true, `state.py:2825-2843`, `:2906-2919` |
| Registry prune drops the idempotency key with the row; `MAX_JOBS` 1,000; `MAX_RETAINED_ARTIFACTS` 50 | true, `stores/jobs.py:40-43`, `:614-640` |
| `Job.actor`, `actor_generation`, `required_permissions`; `JobAuthorityLost` codes; checkpoint re-checks grants, Demo and step-up | true, `models.py:1465-1495`, `engine/jobs.py:62-73`, `:498-536`, `:543-614` |
| Budget exemption needs `role == "chat"` and `surface == "chat"` | true, `llm/gateway.py:69-74` |
| Trial spend rule: own cap plus a headroom share | true, `engine/runbook_trial.py:449-475` (it also checks the monthly budget, see PLAN-C35) |
| `POST /api/investigate`: `cases:reinvestigate`, trigger `manual`, `requested_by` | true, `api/routes.py:2693-2726` |
| `register_candidate`; only `deferred:` reasons drain | true, `agents/pipeline.py:2139-2160`, `stores/base.py:333`, `:354`, `engine/poller_manager.py:473-560` |
| 30 reviews before an agreement rate | true, `engine/auto_close_review.py:83` |
| Fake Elasticsearch: `composite` with sub-aggregations, `terms`, `cardinality`, `value_count`, `date_histogram`, `filters`, `min`, `max`; no `sum`, `top_hits`, `function_score`, `random_sampler` | true, `es/fake.py:977-1040`, `:1121-1168` (but see PLAN-C18) |
| Push ring 500 per source; case events answer `push_source_not_retrievable` | true, `engine/ingest.py:861`, `api/routes_case_events.py:188` |
| `rbac/policy.py` resources; `engine/source_health.py`; `engine/mitre_coverage.py` | exist |
| Scheduler health route | true, `api/routes_schedulers.py:15-26`, behind `automation:read` |

Wrong or incomplete (each is a finding):

- "one `ES_QUERY` audit row per source read written before the read" (A.1, about chat) is not what chat does.
  Chat journals each read in memory before the send (`agents/chat_tools/logs.py:1286-1303`,
  `agents/chat_tools/common.py:70-75`) and **writes** the rows after the call ends, answered or not
  (`agents/chat_tools/registry.py:388-399`, `:442-469`). PLAN-C04.
- Replay "verdict agreement with the recorded analyst outcome" (A.4 item 2): the harness makes a comparison with
  logged outcomes inexpressible by design (`engine/replay/params.py:1-9`) and scores close-eligibility between two
  arms (`engine/replay/scoring.py:194-216`). PLAN-C01.
- A promoted lead "is never investigated automatically ... and never auto-closed" (B.7 item 3): an open
  candidate is forwarded to an investigation when a later cluster with the same signature is eligible
  (`engine/ingest.py:409-482`; signature = source, entity kind, value, `engine/signatures.py:22-30`). PLAN-C02.
- "Read rows carry actor `daily_event_review` with the owner in `requested_by`" (B.5): `AuditDoc` has no
  `requested_by` field (`models.py:2440-2490`). PLAN-C29.
- "Reads use the owner's source scope" (B.5): there is no per-user source scope today. PLAN-C28.
- "Settings, Agent" (A.3): no such section; the caps are edited in Advanced (`webui/src/soc/pages/settings/
  advanced.tsx:56`). "under Automation" (B.11): `automation` is a section, not a group
  (`settings-sections-meta.ts:92-98`, `:364-366`). PLAN-C30.
- "at most five fenced sample rows" cites `logs.py:174-177`; the constant is `_SAMPLE_ROWS = 5` at `:204`. "Older
  observations shrink to a digest after the next step" cites the per-call structural shrink
  (`chat_protocol.py:704-735`); chat shortens older observations only when a projected prompt passes 60% of the
  context window (`chat_protocol.py:1261-1264`). PLAN-C27.
- "Push sources are searched over their 500-event ring" (A.2 item 11): an entity search on a source that cannot
  match natively reads the newest 200 events (`_ENTITY_SCAN = 200`, `logs.py:183`). PLAN-C42.
- Demo: "the rare outbound port 4444 from `powershell.exe`" as a finding of the last 7 daily reports: EVT puts that
  storyline 9 days ago (`events/SPEC.md:690`). PLAN-C19.
- "the existing enrichment of the case's own entities is unchanged" and "a taint ledger that allows no third-party
  lookup of a log-derived value": the investigator's `enrich` tool takes any public IP the model names
  (`tools/enrich.py:76-91`) and is not a chat tool, so no ledger sees it. PLAN-C06.
- "A lazy `#/hunts` page (nothing on the entry path)": a navigation page needs a `FEATURES[]` row in
  `webui/src/soc/registry.tsx`, which `App.tsx:28` imports on the entry path. PLAN-C22.

---

## 2. Findings

Severity: **blocker** (wrong or unsafe), **major** (missing something the operator asked for or a builder needs),
**minor**.

### Blockers

**PLAN-C01. The replay lane and the release rule measure what the harness forbids.**
Evidence: A.4 item 2 asks the replay lane for "verdict agreement with the recorded analyst outcome (exact
McNemar)", and the release rule requires that "agreement is not significantly worse". The harness's central rule:
"`extra=\"forbid\"` plus this exact field list means a comparison between a fresh replay and outcomes logged
earlier cannot be expressed at all" (`engine/replay/params.py:1-9`). Its paired table is arm A against arm B on
`close_eligible` (`engine/replay/scoring.py:194-216`), and every comparison is NET against the measured
self-consistency floor. The plan never mentions the floor. A builder either breaks the harness's contract or
cannot implement the rule.
Fix: rewrite A.4. Replay lane (no harm): arm `v1` against arm `v2` on the harness's own measures (close-eligibility
pairs with exact McNemar, the NEEDS_HUMAN rate, grounding, reads, tokens, cost, time), each compared NET against
the measured noise floor, plus `excluded` counts by reason. Agreement with people lives in two other places: the
corpus lane (ground truth by construction) and, after v2 ships opt-in, a prospective live comparison on the Round
17 trial machinery (v2 as the separate investigation on sampled live cases, compared with people's
classifications, blinded until closed). State the release rule on those three measures.

**PLAN-C02. "Promote ... never investigated automatically and never auto-closed" is false, and EVR would hide the
case.**
Evidence: a promoted lead goes through `register_candidate` with a non-`deferred:` reason, so the drain skips it
(`stores/base.py:354`). But `handle_clusters` forwards an existing open candidate whenever a new cluster with the
same signature is eligible (alerts role, an allowlisted rule, a signal under EVR): `ingest.py:409-482` checks only
`is_attach_only(existing)`, which is `verdict is not None or decision_by == ANALYST` (`ingest.py:235-244`), and a
fresh candidate has neither. The run then reaches `decide()`, which may auto-close it, and `_candidate_reason`
overwrites the "Daily event review" label on the attach path (`ingest.py:483-503`). Separately, EVR's
`is_event_activity(case)` is "open, `origin_role == \"event\"`, no verdict, `decision_by is None`, no assignee"
(`events-routing/SPEC.md:279-280`): a promoted lead built from event-role rows lands in the Event activity scope,
outside Active and every SLA figure, which is the opposite of "Promote is the path that keeps a case for a person"
(Part F question 3). `hunting.promote = "candidate"` (automatic promotion) has both problems with no person at all.
Fix: Promote is a person's act: set `decision_by = ANALYST` and assign the promoter (or a chosen person) in the same
audited write, so `is_attach_only` holds and EVR's Event activity excludes it; the summary keeps the hunt label as a
separate field, not `awaiting_reason`. Drop automatic promotion, or give it a stored hold marker that
`is_attach_only` also reads (outside `decide()`, #3). Define the cluster built for a promotion (the source that
names the signature, member events from the lead's event keys, the lead's window), and Promote on a lead whose
entity already has an open case (attach the events and a note to that case, never a second case, #4). Acceptance:
a property test that a promoted case is never forwarded by `handle_clusters`, never drained and never closed by
`apply()`, with an alerts-role cluster for the same signature arriving afterwards.

**PLAN-C03. The unattended identity lives in a document any settings writer can change, and with role-based
access off every signed-in user holds `hunts:manage`.**
Evidence: the contracts put `owner` in `Preferences.hunting` "(set by the enable route only)" and also in the
`hunts` KV `schedule` document: two sources of truth, and the first is written by `PUT /api/settings` under
`settings:manage` (`api/routes.py:2338-2344`) unless something stops it. With role-based access off (the default,
`config.py:3633`), an authenticated user is unrestricted (`api/deps.py:571-577`), so an Analyst tier 1 could set the
owner to a Super admin, enable a daily read of everyone's events and have the audit attribute it to that admin.
Team activity met the same problem with a role floor (`api/routes_team.py:235-246`); the role-based access switch
moved its field out of `PUT /api/settings` (`409 rbac_switch_moved`, `api/routes.py:2167-2179`).
Fix: keep owner, owner generation, status and the day claim only in the `hunts` KV `schedule` document, written by
`POST /api/hunts/schedule/enable` (strict CAS, audited before visible); remove `owner` from `Preferences.hunting`;
`PUT /api/settings` preserves `hunting` or answers `409 hunting_moved` with the sentence pointing to the Hunts page.
While role-based access is off, a role floor: enable, owner change and suppressions only for Super admin and SOC
manager; reports for those plus Auditor. Require a fresh sign-in (`require_fresh_auth`) for enable and owner change,
since it authorises a daily read of a whole day of everyone's events. Add the floor and the 409 to the route tests.

### Majors

**PLAN-C04. The per-read audit promise is stronger than the mechanism the plan reuses, and the reused writer
stamps the wrong surface and actor.**
Evidence: chat writes its `ES_QUERY` rows after the call ends (`registry.py:388-399`, `:442-469`), from a journal
filled before each send. A process that stops mid-read leaves no row for the in-flight reads. A.2 item 7 and B.9
promise "written before dispatch"; for a 30-minute unattended run of 60 reads the gap matters. The same writer
hard-codes `surface="chat"` (`registry.py:464`, `:507`) and `actor` = the chat user (`registry.py:219-222`).
Fix: choose and state one guarantee. Either a true before-dispatch row (a `sent` row, then an outcome row: two
append-only rows per read, double the volume, say so) or "journaled before the send, written when the call ends,
answered or not; a process stop loses at most the in-flight reads' rows" (the chat guarantee, stated honestly).
The adapter writes its own rows with `surface` = the pipeline surface (investigator) or `hunt` (review),
`actor` `investigator` or `daily_event_review`, `actor_type` (`agent`, or `service` for the review), `run_id` and
`case_id`; it never routes through `ChatToolbox._record_execution`.

**PLAN-C05. Keeping `es_query` breaks the plan's own row rule (#7).**
Evidence: the principle says rows reach the model "only as at most five fenced samples per read", and `es_query`
"stays for id lookups and compatibility", but `es_query` hands the model up to 50 rows within 12,000 characters
(`tools/es_query.py:27-45`, `pipeline.py:701-703`).
Fix: in v2, `es_query` accepts `ids` (and the case window) only and returns at most five rows to the model with
"N more not shown", the full rows kept as an artifact; or drop it from the v2 tool list and add an `ids` input to
`search_logs`. State which.

**PLAN-C06. The investigator can still send any log-derived address to third parties.**
Evidence: "a taint ledger that allows no third-party lookup of a log-derived value" is a chat ledger rule; the
investigator's `enrich` tool takes `{"ip": ...}` from the model with no provenance check (`tools/enrich.py:84-91`).
v2 shows the model every counterpart address of the entity, so the egress set grows from the cluster's entities to
everything the reads return. The summary repeats "never sends a log value to a third-party lookup".
Fix: in v2, `enrich` accepts only values on a code-built allowlist (the cluster's entities and members' own IPs, as
today's pre-enrichment uses) and answers "Not looked up: this value came from a log read" otherwise; one test per
path. If the team wants counterpart lookups, make it a setting with its own per-run lookup cap, off by default.

**PLAN-C07. The grounding rule would drop the investigator's most common correct citations.**
Evidence: "a cited event id found in no read of the run is dropped and counted as ungrounded" (A.2 item 6). The
investigator's first prompt already carries up to 12 member events of the cluster (`render_cluster`,
`agents/prompts.py:503-563`, `max_events=12`), and today's evidence mostly cites them without a tool read.
Fix: grounded ids are the union of the cluster's member event ids (keys) and the ids returned by the run's reads;
only ids in neither are dropped and counted. Test both paths.

**PLAN-C08. Cross-source evidence has nowhere to live on the case.**
Evidence: v2's main benefit is reading other sources, but `EvidenceItem` is `summary`, `event_ids`, `query`
(`models.py:562-565`), `reproduce_query` is one string, and the case's event reads go through the case's one
source (`api/routes_case_events.py:150-192`). An evidence item citing events from source B can be neither shown nor
re-read nor reproduced. The proposed contracts list no model change.
Fix: add to the contracts `EvidenceItem.event_refs: list[{source_id, index, id}]` (additive, bounded) and
`EvidenceItem.queries: list[{source_id, language, query, grammar}]`; the AI investigation tab and View event
resolve each ref on its own source through `fetch_by_keys` on the read-only client (#1); `reproduce_query` stays the
originating source's rendering for compatibility. Note the Elasticsearch cases mapping (`es/indices.py`, the Round
16 exception list) for the new fields.

**PLAN-C09. The opening read covers one entity, and some clusters have none.**
Evidence: "runs `investigate_entity` for the cluster's primary entity". A cluster grouped by `rule` has no entity
kind `investigate_entity` accepts (`constants.py:759-772`, RULE is the terminal fallback). `events.md` section 3.2
item 1 built the pack for "the cluster entity plus the host and user its member events name"; the plan narrows it
without a reason and drops `surrounding_events` (item 2) and the Evidence tab's "Activity around this case" (item 7),
also without a reason. An aged-out window (Round 16 `aged_out`) is not handled.
Fix: the opening read covers the primary entity plus at most two more (the most frequent host and user among the
members), each counting against the cap; a RULE cluster's opening read is `log_stats` grouped by host and user for
the rule over the case window. Either keep `surrounding_events` (N before and after an anchor event on the same
host) as INV-02 scope or record why it is dropped. When the case window is older than the source's retention, say
"aged out" and never read zero as no activity.

**PLAN-C10. The adapter's mechanics are left to the builder, and they decide behaviour.**
Evidence: (1) `ChatToolContext` is "Built ONLY by `AppState.build_chat_tool_context(request, body)`"
(`base.py:244`); a pipeline builder without a request is a new contract, and it must be stack-aware (live, Demo,
replay, trial). (2) `claim_log_reads` binds only inside `call_scope` with a ledger; "A call outside a chat turn (no
ledger) is never limited" (`logs.py:1200-1214`), so calling the tools' `run` directly silently removes the cap.
(3) Chat's entity tools widen 7 to 30 days on their own when the window is the default (`logs.py:1227-1229`,
`log_entity.py:268-283`), which conflicts with the plan's ladder; and a window is clamped into `ctx.time_range`
(`common.py:616-641`), which is the natural home for `max_window` but is not named. (4) Whether the opening read
counts as a tool call against `max_tool_calls` 8 (with 8 tool calls, 12 reads are reachable only with multi-source
calls). (5) Whether the opening read runs before the router (the plan says "before the first model call", which
is the router), so clusters the router dismisses as benign still load the SIEM.
Fix: specify each: a `build_pipeline_tool_context(stack, case, prefs)` on each stack; every v2 call runs inside a
`call_scope` with a ledger whose `max_log_reads` is the investigation cap; the case window is passed as
`ctx.context_time_range` (so `may_widen` is false) and `max_window` as `ctx.time_range` (a clamp), and widening only
through the ladder input; the opening read counts as one tool call; it runs after the router forwards to the
investigator.

**PLAN-C11. `investigate_entity` would give the investigator other cases' AI verdicts, outside the precedent
rules.**
Evidence: its related cases carry `verdict` (`chat_tools/common.py:1481-1492`). Precedent reaches the investigator
today only through `engine/precedent.py`, where rule identity is the gate and "similarity alone never qualifies"
(AGENTS.md section 4). Same-entity verdicts from earlier AI runs would be a second, unregulated precedent channel,
and a self-reinforcing one: an earlier false positive verdict on an address nudges the next run towards false
positive, which the auto-close policy may then close (#3 is intact, but its input is biased).
Fix: the adapter strips `verdict` and `status` from related cases (ids, titles, times only), or keeps only cases a
person classified (disposition), labelled as such. Test that no AI verdict of another case reaches the prompt.

**PLAN-C12. Trials and replay cannot run v2 as specified.**
Evidence: "Runbook trials and replay use the same mode as the live run". The trial's isolated stack wraps only the
originating connector, anchored to the live run's start, and exposes only `search` and `fetch_by_ids`
(`engine/runbook_trial_shadow.py:162-191`). v2 needs aggregates, composite, field capabilities and every
browse-capable source, each anchored to the same instant, or the separate investigation reads newer data than the
live run did and the trial compares unequal evidence.
Fix: add to INV-01: an anchored, read-only multi-source resolver for the trial stack (every method v2 calls,
every source, the live run's start as `now`), and the replay stack's resolver (the frozen source only, stated). Until
then, v2 runs are not sampled into trials (a counted skip reason), so a trial never compares a v2 live run with a
v1 separate investigation.

**PLAN-C13. The evaluation runs v2 under v1's caps and cannot detect harm with small samples.**
Evidence: the plan estimates 30,000 to 50,000 tokens per v2 run against the 20,000 cap (A.2 item 9) but raises caps
only "when v2 becomes the default"; `ReplayArmSpec` gains only `investigator_logs_mode` and `caps_max_log_reads`
(`params.py:45-67` has no token or timeout field), so arm v2 is token-capped and loses by construction. "Not
significantly worse (exact McNemar, alpha 0.05)" on a small corpus passes with almost any result: the test has no
power, and a non-significant difference is not evidence of no harm.
Fix: give v2 its own `investigator_logs.max_tokens` and `timeout_seconds` (used when `mode = "v2"`, opt-in included)
and add `caps_max_tokens` and `caps_timeout_seconds` to the arm spec. Write the release rule as non-inferiority with
stated margins and minimum sizes, for example: at least 100 corpus scenarios and 200 replay fixtures; the upper
95% bound of the accuracy loss at most 3 points; NEEDS_HUMAN rise at most 5 points; time-capped share at most 1.5
times v1's. Report "not enough evidence yet" below the minimum, never a pass.

**PLAN-C14. One shared limiter, no priority: investigations under load starve the analyst's chat.**
Evidence: A.2 item 11 computes a demand of up to 300 reads per 30 s (600 a minute) against a shared 120 a minute per
source, with a 2 s wait and then "the source is busy". Investigator, chat and the review share it with no order,
so at an alert burst chat answers "busy" and investigations conclude on less evidence (more NEEDS_HUMAN), exactly
when an analyst needs both. The operator asked for "excellent and smooth".
Fix: three priority classes (interactive chat first, investigations second, the daily review last), a reserved
share for chat (for example 30% of the rate), the review never above 20% and never while investigations queue;
the investigator waits up to its remaining time slice, not 2 s; per-class counters on the scheduler health row.
Test that chat keeps its share under a saturating investigator load.

**PLAN-C15. The operator's "first" is not first.**
Evidence: "My next plan is to first let the agent be able to browse all the logs of the source to investigate the
case, and then some scheduled agent runs". The critical path is the daily review; engineer 2 starts with HUNT-03
and REV-01 before INV-01 (Part E), so investigator browsing lands at about the same time as the first review report
and becomes default only after INV-04, which waits for HUNT-02 and HUNT-08.
Fix: reorder engineer 2 to INV-03, INV-01, INV-02 first, shipping v2 opt-in (with C13's caps) at about 10
person-days, with the live comparison of C01 starting then; REV-01 and HUNT-03 follow. Say in the summary which
week each operator item becomes usable.

**PLAN-C16. The read cap starves the method the operator named first ("random event review").**
Evidence: slot reads per source are about 6 + 2 + up to 20 + 3 + 4 (B.2 table) against `max_reads_per_run` 60, and
slots run in order with random review sixth. With three sources the cap is spent before slot 6. Nothing reserves
reads per slot, and nothing checks the plan against the cap at enable time.
Fix: per-slot read reservations computed from the selected sources (random review and the telemetry check
reserved first, for example 25%), a deterministic order that puts slot 6 before the library hunts, and an enable
dialog that shows the expected reads per slot and per source and refuses (`422 hunt_plan_over_cap`, with the sentence
naming the slot) a plan that cannot fit.

**PLAN-C17. The sampling and scoring are ambiguous where they decide results.**
Evidence: (1) is `sample_size` 200 per run or per source (B.3.3 sums over strata, B.3.4 draws per source)?
(2) `clamp(..., 3, 20)` with up to 200 strata gives at least 600 sampled events for `n = 200`. (3) rarity scores
"its rarest key value from slot 2's counts", but slot 2 reads one rotating field a day, so other key values have no
14-day count; reading them is more reads that no budget names. (4) is `leads_per_run` 20 the total across slots or
only for slot 6, and how many leads may slots 1 to 5 each make? (5) the hour-of-week read for 50 entities over 14
days is up to 16,800 hourly buckets, past the 10,000-bucket rule, so it always reads "at least". (6) a value absent
from the history gives `-log10(0)`.
Fix: define `n` per run, split across sources by the square root of their window counts; cap strata at
`n / 3` by merging the smallest into "other"; score rarity only on fields whose history the run read (slot 2's field
plus a fixed list of at most 3, each one read counted in slot 6's reservation); per-slot lead caps (for example
first-seen 5, rare 3, each library hunt 3, indicators all, random 6) inside a run total of 20; hour-of-week for the
top 20 entities; a value with no history scores the full 20.

**PLAN-C18. The fake additions miss what the strata need, and the fake fails silently.**
Evidence: strata are "by (feed, ...)", and a feed is a function of the index. Probe on `InMemoryESClient`:

```
composite on _index: {'c': {'buckets': []}}
top_hits sub: {'c': {'buckets': [{'key': {'ds': 'x'}, 'doc_count': 6}, ...]}}   (no 'h' key, no error)
```

A composite source on `_index` returns nothing, and an unsupported sub-aggregation is dropped without an error, so a
test of the draw could pass with no sample at all. (The EVT critique found the same for `filters` and `terms` on
`_index`.)
Fix: HUNT-10 adds `_index` (and `_id`) as composite and `terms` sources, and makes the fake raise on any aggregation
or query key it does not implement (an opt-out flag for old tests), so every new test fails loudly. Coordinate the
helper module with EVT's fake helper so there is one, not two.

**PLAN-C19. The Demo design does not fit the Demo corpus EVT specifies.**
Evidence: EVT's corpus spans 14 days with the port 4444 storyline 9 days ago (`events/SPEC.md:672`, `:690`); the
Demo computes "the last 7 daily reports", so that storyline is never in a report. First-seen compares a day with the
14 days before it; for any of the last 7 days most of that history predates the corpus, so ordinary pairs read as
first seen and the Demo shows noise as leads.
Fix: Demo reports use `history_days = min(14, days of corpus before the window)` and print "history: N days (Demo)";
or ask EVT (through the orchestrator) for a 21-day baseline. Name the expected leads per Demo day (spray 3 days ago,
tunnelling 2 days ago, administrators changed 6 days ago, the scan 5 days ago as the benign trap) and pin them in a
test; if port 4444 must appear, the Demo computes 10 reports or the storyline moves within 7 days (EVT's call).

**PLAN-C20. Reports keep copies of customer log rows for 90 days, with gaps in access and audit.**
Evidence: B.7 stores leads with "up to 5 sample rows" and "the random review section (sample per stratum)" in KV for
90 days, at most 256 KiB per report; a run samples at least 200 events (600 with C17's clamp), which does not fit, and
the plan does not say which rows are kept. The download route is under `hunts:read` only, while rows elsewhere need
`sources:read`. Viewing a report shows log rows, yet D19 audits people's log searches and `logs.event_viewed` audits a
viewed event; the plan audits neither a report view nor a download. Data export and purge are not addressed (replay
fixtures, which also hold raw rows, have a purge control).
Fix: store event references (`source_id`, `index`, `id`) and code-computed aggregates only; render rows on view by
re-reading them through `fetch_by_keys` on the read-only client (the Round 16 case events pattern, with `aged_out`
and `source_unavailable`); download needs `sources:read` for rows and omits them otherwise; a coalesced
`hunt.report_viewed` row per viewer per 10 minutes and a `hunt.report_downloaded` row; say whether the data export
includes reports, and give a purge (`DELETE /api/hunts/reports`, `hunts:manage`, audited). Compute and test the
worst-case report size.

**PLAN-C21. The schedule has no state machine, no error codes and no copy.**
Evidence: only `409 hunt_running` is named. Missing states: claimed but the job never submitted (a stop between the
CAS claim and the submit loses the day silently); a run that fails with `job_demo_mode` because Demo was turned on
(`engine/jobs.py:517-521`), which is neither `owner_lost` nor `missed`; `partial`; a catch-up when the kill switch
is lifted (does lifting an emergency stop start a SIEM read?); whether Run now uses up the scheduled run's place in
`max_runs_per_day`.
Fix: one table of schedule states and transitions (`off`, `on`, `claimed` with job id, `running`, `succeeded`,
`partial`, `failed` with code, `missed` with reason, `paused` with reason), with the repair on start (a claim
without a job id resubmits with the same idempotency key), `job_demo_mode` as `missed: demo`, no catch-up after a
kill switch, and the scheduled run never counted against Run now's allowance. Error codes with sentences, for example
`409 hunt_running`, `429 hunt_runs_exhausted`, `409 hunt_source_not_ready`, `422 hunt_plan_over_cap`,
`409 hunt_demo_readonly`, `422 hunt_schedule_invalid` (time or zone), `409 hunt_lead_already_promoted`,
`409 hunt_suppressions_full`, `404 hunt_report_not_found`. Copy for the Inbox notice, the Standup line, the four
outcomes, each missed reason, the paused banner and the enable dialog.

**PLAN-C22. The Console is six lines for a feature the operator wants "excellent and smooth", and it is not free on
the entry path.**
Evidence: B.11 lists the tabs and "Explain on every computed figure" but no states (never run, off, running with
per-slot progress, partial, failed, missed, paused, a source not tested, no events-role feed), no lead card content,
no bulk grading, keyboard order, phone layout, reduced motion or smoothness budget, and no screenshots to accept
against. A new navigation page adds a `FEATURES[]` row (label, path, icon import, group, permissions) to
`registry.tsx`, which the entry imports (`App.tsx:28`); with a margin of a few hundred bytes that is not "nothing on
the entry path".
Fix: an REV-04 acceptance list (every state with its copy, the lead card, bulk grade with keyboard, the phone layout
on UIF's stacked rows, UIX's smoothness budgets for the page, axe 0 in both themes, Demo screenshots at 1440x900).
Either put Hunts as a tab of an existing page (Investigate or Logs) or measure and budget the navigation row in the
item.

**PLAN-C23. "The agent" barely takes part in the daily review.**
Evidence: the operator described "the agent randomly goes through the event logs ... and searches for something
specific". The plan's slots 1 to 6 are code, and the model's only role (slot 7, off) is to pick one of three labels
for a lead group. The reasons are sound (low open-ended recall, injection), but a demanding SOC lead will ask where
the agent is.
Fix: add a stage after INV-04 and REV-05: "Lead triage by the investigator" (off by default): the top K leads (default
3) each get one v2 investigation in a lead mode that writes a note and grounded evidence to the report, never a case,
never `decide()`, on the `hunt` surface inside the run's spend cap, with the same injection tests. It joins the
operator's two asks and gives the review an agent without letting model text create leads.

**PLAN-C24. Lead fatigue is only partly handled.**
Evidence: risk 4 relies on the 25-point floor, per-stratum and per-entity limits, Mark benign and per-method
precision. Missing: a lead identity across runs (an indicator sighting or a rare value repeats every morning and
re-appears as new); the known noise of first-seen (user, source IP) pairs (DHCP, VPN pools, mobile addresses); and a
definition of the "lead pattern" a suppression matches and its default expiry.
Fix: a stable lead key (method, entity kind, value, the pair's other value) with "seen in N earlier reports" and "new
today" marks, repeats folded into one row; first-seen of a source address compares at /24 (IPv4) or /64 (IPv6) by
default; a suppression is (method, key) with a default expiry of 30 days and a maximum of 180, shown on the lead.

**PLAN-C25. The ROADMAP block drops acceptance criteria and quietly changes the licence rule.**
Evidence: compared with `ROADMAP.md:650-675`, the pasted block drops HUNT-03's "pinned transcripts updated in the same
change", HUNT-07's "state, findings as artifact refs and data gaps, validated by the engine; unknown refs dropped",
HUNT-08's "passes on the December use cases", HUNT-09's list (use-case page with `--check`, hunt library, evaluation
harness, chat docs, knowledge corpus, What's new) and HUNT-06's "no third-party hunt text vendored". Part F question
12 only recommends loosening that last rule, yet the block REC pastes already has it gone. The new REV and INV items
have no acceptance criteria at all.
Fix: keep every Round 18 acceptance phrase verbatim; keep "no third-party hunt text vendored" until the operator
decides question 12 (then add the NOTICE and attribution handling Apache-2.0 needs); give each REV and INV item one
measurable acceptance line (for example REV-03: canary recall at least the provisional targets over 50 seeds on the
corpus; INV-01: reads never exceed the cap, one row per read, and v1 output byte-identical when `mode = "v1"`).

**PLAN-C26. No test matrix.**
Evidence: the plan describes rules a builder must prove but names almost no tests: daylight saving (spring gap,
autumn fold), two replicas racing the claim, catch-up at 11:59 and 12:01 late, owner disabled mid-run, Demo turned on
mid-run, the Team activity exclusion (named), C02's never-auto-closed property, read accounting (paging inside a read
counts once), the headroom rule daily and monthly, the report size worst case, the ring eviction, both resets, the
role floor, the Round 16 read-gate coverage rule for every new GET route, the injection rows (named), Demo determinism.
Fix: a test list per stage item, at the level of the Round 18 plan's acceptance column.

### Minors

**PLAN-C27.** Citation and semantics slips: five sample rows are `logs.py:204`; chat shortens older observations
when a projected prompt passes 60% of the context window (`chat_protocol.py:1261-1264`), not "after the next step".
v2 needs its own rule under the cumulative token cap. Fix the citations and state v2's rule.

**PLAN-C28.** "Reads use the owner's source scope" names a concept that does not exist (no per-user source scope;
`can_object()` ships off). Say "every enabled source the owner's grants allow (`sources:read`); row-level scope
when it ships".

**PLAN-C29.** `requested_by` is not an `AuditDoc` field (`models.py:2440-2490`). Either add it to the proposed
contracts (bounded like `actor`) or put the owner in `tool_input` and use `actor_type = "service"` ("a service acting
for a person", `models.py:2250`).

**PLAN-C30.** Settings homes: "Settings, Agent" does not exist (caps are in Advanced, `advanced.tsx:56`); "the
section 'Daily event review' under Automation" is ambiguous (an `automation` section exists, no Automation group).
Name the section ids and anchors, and add the console map entries (house rule).

**PLAN-C31.** "A source with no events-role feed is skipped" conflicts with EVT's `@role` ("no feeds: `events`
matches all", `events/SPEC.md:129`). Follow EVT: skip a source whose feeds are all alerts-role; also exclude
`event.kind: alert` documents inside event indices, which the operator's "not the alerts" implies.

**PLAN-C32.** The corpus lane's live arms run "on the `replay` surface", but they are not replays; the Round 18 plan
gave the live benchmark its own surface inside the budget. Use one named surface (`benchmark`).

**PLAN-C33.** Days of week: Part F question 5 says the next run covers up to 3 skipped days; B.4 says the window is
the previous local day and "No backfill of older days". Pick one and state the window.

**PLAN-C34.** D22 says "one-click enable after a passing source test"; B.11's flow is pick sources, see reads, Run
now, Turn on. Say that the dry run is offered, not required, so enabling stays one click after the test.

**PLAN-C35.** The headroom rule omits the monthly budget the trial rule also checks (`runbook_trial.py:449-475`);
three runs a day at $0.50 exceed the $1.00 daily cap, so say the third run's narrative is skipped.

**PLAN-C36.** Notifications: a `hunt_run` job also produces the generic job-terminal Inbox entry and toast, so the
owner gets two notices; "subscribers" is undefined; a morning digest by the existing notification channels (email,
Slack, Teams) is what a SOC lead expects at 06:00. Suppress the generic job notice for `hunt_run`, define
subscribers (`notif_prefs`), and offer the channels (off by default).

**PLAN-C37.** The indicator sweep uses "every case classified true positive in the last 30 days": say a person's
disposition, not the AI verdict, so model output never chooses what the sweep searches.

**PLAN-C38.** INV-02's grammar strings need chat's adoption of the grammar (HUNT-05, "chat and the investigator do
not use the filter grammar yet", `events/SPEC.md:872`), not only HUNT-04. Add the dependency or drop the grammar
string from INV-02.

**PLAN-C39.** The `hunt` row in `GET /api/schedulers/health` sits behind `automation:read`
(`routes_schedulers.py:15-26`); the Schedule tab is for `hunts:read`. Serve the hunt row from a hunts route too.

**PLAN-C40.** Records: when the review ships off by default, AGENTS.md #10 ("smart-autopilot-ON") needs a stated
exception; EVR also asks ROADMAP for entity activity and candidate expiry (`events-routing/SPEC.md:730-731`). Tell
REC that Part D's ACT-01 and ACT-02 are that home, so section L and EVR's list do not duplicate.

**PLAN-C41.** `POST /api/investigate` blocks until the run ends (`routes.py:2718-2723`). Investigate on a lead should
use the non-blocking path (Round 16's `wait=false` pattern) so the Hunts page stays responsive.

**PLAN-C42.** "Push sources are searched over their 500-event ring": the entity path reads the newest 200
(`_ENTITY_SCAN`, `logs.py:183`). State 200, or raise it for push rings.

**PLAN-C43.** The Inbox notice names "11 December": that is the schedule's local date. With UIF's per-viewer time
zone (D24), say "for 11 December (Europe/London)" so a viewer in another zone is not misled.

---

## 3. Against the operator's words

| Operator's words | Plan | Gap |
|---|---|---|
| "first let the agent be able to browse all the logs of the source to investigate the case" | v2 design, one cap, ladder, code queries, replay rule | Not first in the sequence (C15); one entity only (C09); cross-source evidence cannot be shown (C08); evaluation biased (C01, C13). |
| "then some scheduled agent runs ... at 6am everyday" | 06:00 wall clock in the SLA zone, day claim, catch-up, DST | State machine and error codes missing (C21). |
| "randomly goes through the event logs, not the alerts, all the events" | stratified seeded sample, events role only | Starved by the read cap on multi-source sites (C16); ambiguous allocation (C17); alerts inside event indices (C31). |
| "searches for something specific, idk, random event review, sampling, threat hunting" | first-seen, rare, two library hunts, indicator sweep | "The agent" is absent (C23); lead fatigue (C24). |
| "UI UX really needs to be excellent and smooth okay" | lazy Hunts page, Explain | States, copy, keyboard, phone, budgets missing (C22); chat starved under load (C14). |

What a demanding SOC lead would still miss: the morning report in email or Slack (C36); "new today" against "seen
before" on leads (C24); a per-case "read deeper" control on Reinvestigate (a one-off higher read cap and window, audited);
a per-source quiet window for SIEM load; ATT&CK coverage of the hunts that ran (research.md 3.3 listed it, the plan's
programme figures drop it); running one slot or one library hunt on demand over a chosen window.

---

## 4. The 12 non-negotiables

| # | Assessment |
|---|---|
| 1 | Holds: every read on the read-only client; reports should re-read rather than copy rows (C20). |
| 2 | At risk: the before-dispatch promise (C04); no report view or download rows (C20); identity attribution (C03). |
| 3 | `decide()` untouched, but a promoted lead can be auto-closed (C02) and related-case verdicts bias the input (C11). |
| 4 | Promote on an entity with an open case is undefined (C02). |
| 5 | Holds (tools reused, not the chat engine), if the adapter does not reuse the chat audit writer (C04). |
| 6 | Holds: slot 7 and lead triage on the `hunt` surface; corpus lane surface (C32). |
| 7 | At risk: `es_query` rows (C05). |
| 8 | Holds; egress through `enrich` (C06). |
| 9 | Holds for prompts; plain-text rendering of lead values on the Hunts page should be stated (house rule). |
| 10 | Off by default per D22; AGENTS.md exception wording for REC (C40). |
| 11 | Spine first: the reorder in C15 keeps it. |
| 12 | `hunts` and later `entity_activity` namespaces are proposals; no index or table; raw rows in KV (C20). |

---

## 5. Merge and entry chunk

PLAN writes one document, so merge risk is low. Two contact points: REC pastes Part E into ROADMAP section L, where
EVT (HUNT-04 done) and EVR (entity activity, candidate expiry) also ask for edits (C40); and the plan names EVT's
`connectors/filter_grammar.py`, `@role` and `FieldPolicy.MODEL`, so REC should re-check those names against EVT as
built. The proposed fake helper (`es/fake_sampling.py`) must coordinate with EVT's helper and SRC's ownership of
`es/fake.py` this round (C18). Entry chunk: the Hunts navigation row is on the entry path (C22).

---

## 6. Journal entry (for the orchestrator to append)

### 2026-12-13 01:30Z, Round 19 PLAN critic: critique of the investigator log access and daily event review plan
- Context: independent adversarial critique of `docs/research/2026-12-round19/hunting/PLAN.md` against DECISIONS
  (D14, D20 to D23), critique.md 4.3 PLAN, research.md 3 and 4, events.md 3, ROADMAP L, the other Round 19 specs and
  the code it cites.
- Did: checked about 40 code claims (most hold; 12 wrong or incomplete, among them chat's audit timing, the replay
  harness's comparison rule, the promoted-candidate forwarding path, `requested_by`, the 200-event push scan, the
  Demo storyline dates and the entry path); probed the in-memory Elasticsearch client (composite on `_index` returns
  nothing, an unsupported sub-aggregation is dropped silently). Wrote
  `docs/research/2026-12-round19/hunting/PLAN-CRITIQUE.md`: 3 blockers (replay lane measures what the harness
  forbids; promoted leads can be auto-investigated and closed and EVR would hide them; the unattended owner is
  writable through `PUT /api/settings` and every user holds `hunts:manage` with role-based access off), 23 majors,
  17 minors, each with a fix.
- Tests: none (docs only; one read-only probe of `InMemoryESClient`).
- Status: done.
- Next: the plan author fixes the blockers and majors (one paragraph each in most cases); REC carries C25's
  corrected section L block and C40's records notes.

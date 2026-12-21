# Investigator log access and the daily event review: plan

Round 19, 2026-12-12; revised 2026-12-13 after the independent critique (`PLAN-CRITIQUE.md`: 3
blockers, 23 majors, 17 minors; how each was resolved is the last section). Plan only: nothing here
ships in Round 19 (D21, D23). It answers the operator's next plan:

> "My next plan is to first let the agent be able to browse all the logs of the source to
> investigate the case, and then some scheduled agent runs we can do where in at 6am everyday the
> agent randomly goes through the event logs, not the alerts, all the events and searches for
> something specific, idk, random event review, sampling, threat hunting, etc."

Inputs: the Round 19 research report (vendor survey, methods, benchmarks, safety), the events
report section 3, the completeness critique (section 2.4 and the PLAN acceptance list), decisions
D14 and D20 to D23, `ROADMAP.md` section L, `docs/research/2026-12-round18/hunting/PLAN.md`, and the
other Round 19 specifications in this folder (`events/`, `events-routing/`, `runbook-trials/`). Code
facts were re-read on `c8cf92ca`; `[V]` marks a verified repository fact, `[I]` a proposal or
inference. Sources are numbered `[S1]` and listed at the end. Sizes: **S** up to a day, **M** two
to four days, **L** five to eight.

---

## Summary for the operator

**What you asked for is a known practice, and the field has learnt two lessons.** Products that run
"every morning" run **code** (scheduled queries, curated hunt packs, rarity sweeps [S1, S8, S17,
S18]); open-ended AI hunting agents run on demand and rationed (Google: five a day [S5]). And a model
left alone with raw events finds little (the best model in a 2026 benchmark flagged 3.8% of the
malicious events [S30]; the best text-to-query score was 59% [S11]), while log text can steer a model
that summarises it [S31, S32]. **So: code reads and counts, the agent investigates what code found,
a person decides.**

- **Step 1, built first: the agent browses all the logs for a case (Part A).** Today the automatic
  investigator has one log tool on one source with a "last 24 hours" default, and its token cap
  allows two or three reads. It gets the chat's Round 18 log tools (entity profile, field check,
  grouped counts, filtered rows) across every searchable source, an opening read by code of the
  case's entity, host and user, a window anchored on the case's own time that widens step by step
  with a stated reason, a cap of 12 reads per investigation, an audit row written before each read
  is sent, evidence that can cite events on any source, and queries recorded by code instead of
  written by the model. It ships first as an opt-in setting, then is measured three ways (a test
  corpus with known answers, a replay of past cases for harm, a live side-by-side on sampled cases
  compared with your analysts' classifications) and becomes the default only when all three pass
  stated margins.
- **Step 2: the daily event review at 06:00 (Part B).** Every morning, in your time zone, one
  background run looks at **yesterday's event logs, not the alerts**: your watchlist and the
  indicators of confirmed cases, new combinations it has not seen in 14 days (a user from a new
  address range, a user on a new host), rare values, a **random, stratified sample of about 200
  events** scored by code, and two hunts from the hunt library. Reads are reserved per method, so
  the random sample always runs. It writes a **report** of leads, each with its exact query, Open
  in Logs and View event, marked "New today" or "Seen before", plus a **telemetry check** (fields
  that stopped arriving, silent feeds). You get an Inbox notice (optionally email or Slack) and a
  line in the Standup.
- **Where the agent is in the review.** Code finds the leads (the field's first lesson). If you
  switch it on, the investigator from step 1 then looks into the top three leads each morning and
  writes a note citing the events it read (B.12). It never creates a case or a lead.
- **What it never does.** It never closes or decides a case, never calls a write tool, never sends
  a value found in a log to a third-party lookup, and never lets model text pick an action. A lead
  becomes a case only when a person clicks **Promote** (a case held for that person, never
  investigated or closed automatically) or **Investigate** (a run that person asked for, so the
  auto-close policy applies, as for any manual run).
- **What it costs.** The review's code methods call no model ($0); they read your SIEM, at most 60
  reads a run, one at a time per source, each with a deadline, behind chat and investigations in a
  per-source queue. The optional agent steps are capped at $0.50 a run inside the daily AI budget.
- **How we know it works.** Analysts grade a seeded random three leads from each run (Useful,
  Benign, Not enough information); lead precision with a 95% Wilson interval appears from 30
  graded leads. Offline, injected "canary" events measure how often each method surfaces them. No
  single score.
- **Off by default (D22)**, because unlike the other autopilot defaults it loads your SIEM: one
  click to turn on after a passing source test, by a person allowed to manage it (a SOC manager or
  Super admin by default), who becomes its owner.
- **Event logs sent by syslog, Kafka or webhook (Part C)**: the product keeps only the newest 500 per
  source, so forward event logs to Elasticsearch or OpenSearch and add that as a pull source (D20).
- **When each part is usable (Part E, two engineers).** Investigator browsing as an opt-in setting:
  week 3. The live side-by-side starts: week 4. The first daily report (Inbox notice and download):
  week 4. The Hunts page with the random review: week 6. Leads with grades and Promote: week 7.
  Investigator browsing as the default: when its evidence is complete (not before week 6; the live
  lane needs 100 classified cases, so it depends on your case volume). The agent's lead triage and
  the morning narrative: after that. About 65 person-days in all.

---

## Part A. Investigator log access v2 (one design, D23)

### A.1 Today [V]

| Aspect | Today | Where |
|---|---|---|
| Log tools | `es_query` only, plus `enrich` and `rag_retrieve` | `backend/app/agents/pipeline.py:683-707` |
| Sources | the originating pull source only; none for a push source | same; `engine/case_cluster.py:177` |
| Filters | `ip` (the source IP field only), `user`, `host`, `rule`, `severity_gte`, `contains`, `ids` | `backend/app/tools/es_query.py:54-84`; `backend/app/connectors/elastic.py:1480-1490` |
| Window | `now-24h` when the model gives none, whatever the case's age | `backend/app/tools/es_query.py:113-114` |
| Results | rows only (50, at most 200), budgeted to 12,000 characters for the model | `backend/app/tools/es_query.py:27-45` |
| Enrichment | `enrich` looks up any IP the model names, with no provenance check | `backend/app/tools/enrich.py:76-91` |
| Loop | one tool per step; `max_tool_calls` 8, at most 11 steps; up to 12 member events in the first prompt | `agents/prompts.py:701`, `:503-588`; `config.py:646`; `agents/investigator.py:508` |
| Tokens and time | `max_tokens` 20,000 counts prompt plus completion over every step; `timeout_seconds` 120 per case | `config.py:646-648`; `engine/cost_gate.py:106-115` |
| Audit | one `TOOL_CALL` row written after the tool returns | `agents/investigator.py:664-670` |
| Reproduce query | the model's own `"query": "<kql>"` and `reproduce_query`, normalised | `agents/prompts.py:705-711`; `agents/pipeline.py:2310-2315` |
| Evidence | `EvidenceItem` is `summary`, `event_ids`, `query`; no source per event | `models.py:562-565` |

Chat (Round 18) already has the tools the investigator lacks: `investigate_entity`, `log_fields`,
`log_stats` and `search_logs` with entity and group fields, every browse-capable source, a 7-day
entity window widening once to 30 days, a read cap (`chat_agent.max_log_reads_per_turn`, 40), and at
most five fenced sample rows to the model (`_SAMPLE_ROWS = 5`, `agents/chat_tools/logs.py:204`;
`agents/chat_tools/registry.py:56-68`; `config.py:2221-2226`). Chat journals each source read in
memory before the send and **writes** its `ES_QUERY` rows when the call ends, answered or not
(`chat_tools/logs.py:1286-1303`, `common.py:70-75`, `registry.py:388-399`, `:442-469`), with surface
`chat` and the chat user as actor (`registry.py:219-222`, `:464`). `investigate_entity` shows the
model only the related cases' count and numbers (`log_entity.py:520-528`); their verdicts are in the
people-facing `case_list` artifact (`:602-607`, `chat_tools/common.py:1485-1495`). An entity search
on a source that cannot match natively (a push ring) reads the newest 200 events of the window
(`_ENTITY_SCAN`, `logs.py:183`).

Vendors give investigators schema discovery, a bounded read-only query tool and visible queries
([S3], [S4] "not bulk export", [S9], [S12] with a 1-minute and 1,000-event limit, [S6, S7] with a
20-minute cap); tool guidance asks for sensible defaults, stated truncation and actionable errors [S34].

### A.2 The design [I]

**Principle.** Code reads and aggregates; the model chooses where to look next; rows reach the model
only as at most five fenced samples per read (#7, #9); every source read has its audit row written
before the request is sent (#2); nothing changes `decide()` (#3); every model call stays one gateway
call (#6).

1. **Tools.** A new `agents/investigator_logs.py` wraps `investigate_entity`, `log_fields`,
   `log_stats` and `search_logs` as investigator tools (`ToolTier.SAFE`), plus one adapter-only
   tool, `surrounding_events` (an anchor event id and at most 30 minutes either side, same host and
   source, one read; events report 3.2 item 2). In v2, `es_query` keeps only `ids` (at most 20) and
   `source_id`, reads inside the case window clamp, and hands the model at most five rows with "N
   more not shown" (today's 50-row result would break the five-row rule, `tools/es_query.py:27-45`).
   `enrich` is restricted (item 9); `rag_retrieve` is unchanged. The protocol stays "one tool per
   step"; a call that reads several sources is the batching (each source read counts once). The
   model sees each tool's observation only, never an artifact.
2. **The context.** `AppState.build_pipeline_tool_context(stack, case, cluster, prefs)` returns a
   `ChatToolContext` (`chat_tools/base.py:240-300`, whose docstring names the chat builder as the
   only one, `:244`; it gains this second builder). One implementation per stack: live (poller and
   manual runs), Demo (Demo sources and case store), replay and the isolated trial and lead-triage
   stacks (item 12). It sets `grants` to `{sources:read, cases:read}`, `user` to `investigator`,
   `case_id`, `audit` and `control_audit` to `None` (the adapter writes its own rows, item 10),
   `enrich` to `None` (no chat indicator lookups), `demo_active` from the stack, and
   `source_resolver` and `browse_sources` over every enabled browse-capable source with the
   originating source first (only the originating source when `investigator_logs.sources` is
   `origin`). Windows: `context_time_range` is the case window (item 4), so a tool's default
   window is the case window, its source is not `default` and the chat tools never widen on their
   own (`may_widen`, `logs.py:1225-1229`; `log_entity.py:268-283`); `time_range` is the
   `max_window` clamp (`chat_tools/common.py:616-700` clamps any tool window into it). Every adapter
   call runs inside `call_scope(ToolCall(taint=ledger, deadline=...))` with one
   `TaintLedger(max_log_reads=cap)` per investigation, so `claim_log_reads` binds (outside a ledger
   it never limits, `logs.py:1200-1214`).
3. **The opening read is code.** It runs **after the router forwards** the cluster to the
   investigator and before the investigator's first step, so a cluster the router dismisses loads
   no SIEM. It counts as one tool call and its source reads count against the read cap. Entities:
   the cluster's primary entity, plus at most two more, the most frequent `host.name` and
   `user.name` among the members when they differ from the primary (ties by value order); each is
   one `investigate_entity` call over the case window on every source that can search its kind
   (`connectors/entity_fields.py`; a source that cannot is `not_searchable`, never an exact zero),
   read in that order, and an entity whose reads do not fit the cap is listed "Not read: read
   limit". A cluster grouped by rule (no entity kind, `constants.py:759-772`) instead gets one
   `log_stats` call filtered to its rule value, grouped by `host.name` and `user.name`, over the
   case window. **Aged out:** on the originating source the members themselves hold the primary
   entity, so a zero count there reads "aged out: the case's own events are no longer in this
   source" and the ladder is refused for that source; on any other source a zero reads "no events
   found in {window} on {source}", never "no activity". The compact result is the first fenced
   observation. "Activity around this case" on the Evidence tab (events report 3.2 item 7) is not a
   separate panel: it is Open in Logs with the case window and the entity filter (EVT's explorer).
4. **The case window and the ladder.** Default: 1 hour before the case's first event to 15 minutes
   after its last (the investigated cluster's `first_seen_millis` and `last_seen_millis`,
   `models.py:446-447`; the Case keeps only `first_seen_millis`, `:2152`, so a re-investigation
   rebuilds the cluster and reads both). Widening happens only through an adapter input `widen`
   (`24h`, `7d`, `30d`, each ending 15 minutes after the last event) with a `widen_reason` from a
   fixed list (`no_activity_in_window`, `need_baseline`, `need_first_seen_history`, `other`) plus at
   most 200 characters shown in the trace as model text. `investigator_logs.max_window` (`30d`
   default, or `7d`, `24h`) is the privacy ceiling: no read starts earlier than `max_window` before
   the case's last event, and a request beyond it is refused with "This read would start before the
   {max_window} limit for investigations. Conclude from what you have." In v2 no read defaults to
   `now-24h`.
5. **Caps.** `caps.max_log_reads_per_investigation`, default 12, range 1 to 100: one tool call
   reading one source counts once, paging inside a read included; the opening read and `es_query`
   count. At the cap the tool answers "The read limit for this investigation is reached (12 reads).
   Conclude from what you have." and the trace says so. v2 has its own model caps, used in place of
   `caps.max_tool_calls`, `caps.max_tokens` and `caps.timeout_seconds` whenever the mode is `v2`
   (opt-in included): `investigator_logs.max_tool_calls` 10 (2 to 20; the opening read counts as
   one), `investigator_logs.max_tokens` 60,000 (at least 1,000, no upper bound, like `caps`) and
   `investigator_logs.timeout_seconds` 300 (at least 30). The token and time defaults are estimates
   [I] (5 to 7 steps with compact observations, about 30,000 to 50,000 cumulative tokens); INV-04
   replaces them with its measured 95th percentile before v2 can become the default.
6. **Results shaped for a model.** Aggregates first (counts, roles, counterparts, a timeline).
   `search_logs`, `surrounding_events` and `es_query` keep their full rows in the run's trace for
   people and hand the model at most five fenced rows with "N more not shown". Each observation is
   cut to its own budget by the chat's structural shrink (`chat_protocol.py:704-735`,
   `observation_budget`, floor 1,500 characters). **v2's shrinking rule:** before each model step,
   when the projected prompt would pass 60% of the tokens left under `investigator_logs.max_tokens`,
   every observation except the newest two is replaced by its digest (tool, sources, window,
   counts, read ids), so the model knows what it has read and does not read it again. (Chat's own
   rule is 60% of the context window, `chat_protocol.py:1261-1264`; the investigator's binding limit
   is its cumulative cap, so the share is of that.)
7. **Grounding and queries by code.**
   - **Grounded ids** are the union of the cluster's member event ids and keys (all members, of
     which up to 12 are in the first prompt) and the ids the run's reads returned (code records
     them per read). A cited id in neither is dropped from its evidence item and counted
     "ungrounded" on the trace; an item left with no id keeps its summary marked "no cited event".
   - **Cross-source evidence.** `EvidenceItem` gains `event_refs: list[{source_id, index, id}]` (at
     most 20 per item), filled by code from the member events or from the read that returned the
     id, and `queries: list[{source_id, language, query, grammar}]` (at most 4 per item, `query` at
     most 4,000 characters), each the native rendering of that read (`capture_renderings`,
     `engine/log_rows.py:405-418`). `query` stays the originating source's KQL rendering (the
     one-string field, for compatibility). `grammar` is filled only once HUNT-05 has the agents
     speak the filter grammar (EVT: "chat and the investigator do not use the filter grammar yet");
     until then it is null and Open in Logs opens the explorer with the read's source, window and
     entity filter. The model's own KQL string is not stored.
   - **`reproduce_query`**: the originating source's rendering of the read holding most cited
     events, else today's entity fallback (`entity_kql`).
   - **Display.** The AI investigation tab and View event resolve each ref on its own source with
     `fetch_by_keys` on the read-only client (#1), with `aged_out`, `source_unavailable` or
     `push_source_not_retrievable` per ref (the Round 16 case events rules,
     `api/routes_case_events.py:150-192`); the case events route keeps reading the case's own
     source.
   - **Mapping.** `evidence.event_refs` (keyword sub-fields) and `evidence.queries` (stored, never
     indexed) join the cases mapping and its existing additive extension (`es/indices.py`,
     `extend_cases_mapping`: the cases exception, not a new one). Where the cases template cannot be
     proven to hold them, the case store leaves `queries` out, as it does `risk_breakdown.inputs`.
8. **Related cases and precedent.** The adapter hands the model the observation only (related
   count and case numbers, never the `case_list` artifact with verdicts and status), drops the case
   under investigation from the related list, and a test asserts that no other case's verdict,
   status or disposition reaches any investigator prompt. Precedent stays `engine/precedent.py`'s
   alone (rule identity is the gate; similarity alone never qualifies).
9. **Enrichment egress.** In v2, `enrich` accepts only a code-built allowlist: the cluster's
   entities and its members' own source and destination addresses (what today's pre-enrichment
   uses). Any other value answers "Not looked up: this value came from a log read, so it is not sent
   to a third-party service." (status `skipped`, no provider call, counted on the trace).
   `investigator_logs.enrich_counterparts` (off; when on, at most 3 extra lookups per run) is the
   opt-in. v1 is unchanged.
10. **Audit: one guarantee, every source read has its `ES_QUERY` row written before the request is
    sent.** INV-01 adds an awaited hook to `connectors/base.py`: `before_send`, a context variable
    holding an async callback that the Elastic, OpenSearch and Wazuh connectors await after
    compiling the request body and before sending it (a push-ring read awaits it before reading).
    Unset, it is a no-op, so chat and every other caller are unchanged. The adapter's callback
    writes the row: status `sent`, `query_text` the compiled native query, `source_id`, the window,
    `widen_reason`, `case_id`, `run_id`, a `read_id` in `tool_input`, surface the investigation's own
    surface, actor `investigator`, actor_type `agent`. If the write fails, the read is not sent and
    the tool answers "Not read: the audit log could not be written." Outcomes (count, status,
    duration per `read_id`) go on the one `TOOL_CALL` row written after the call, as today, so there
    is no second row per read. The adapter never routes through `ChatToolbox._record_execution`,
    which stamps surface `chat` and the chat user.
11. **Visible on the case.** The AI investigation tab lists each read as a step: source, window,
    widen reason, count, query, Open in Logs and View event, built from the run's `ES_QUERY` rows
    joined to the `TOOL_CALL` outcomes by `read_id` (no new case field beyond item 7).
12. **Where v2 runs, and trials and replay.**
    - Only clusters that reach an investigation (alerts, signal-routed events under EVR, manual
      runs) and lead triage (B.12). No opening read for a $0 candidate, or the cost moves from the
      model to the SIEM.
    - **Trial stack.** INV-01 adds `AnchoredSourceResolver` to `engine/runbook_trial_shadow.py`:
      every enabled browse-capable source, wrapped read-only, exposing every method v2 calls
      (`search`, `fetch_by_ids`, `fetch_by_keys`, `aggregate`, `aggregate_composite`,
      `field_capabilities` and the browse metadata), each relative window anchored to the live
      run's start. Today's `AnchoredLogSource` wraps one source and exposes `search` and
      `fetch_by_ids` only (`:162-191`). Until the resolver ships, a v2 live run is not sampled into
      a runbook trial (new skip reason `investigator_mode`, counted like `ineligible_live`), so a
      trial never compares unequal evidence; a separate investigation always uses the live run's
      mode.
    - **Replay stack.** `ReplayLogSource` (`engine/replay/stack.py:379-444`) is the only browse
      source, gains the same methods anchored at the capture instant, and holds only the fixture's
      members (at most 50, `config.py:2705-2735`), so v2's extra reads find nothing new: the replay
      lane measures harm, not benefit (A.4).
13. **SIEM load and the read limiter (INV-03).** Demand: 12 reads times 25 investigations a tick is
    up to 300 reads per 30 s. One limiter per source and process (`engine/source_read_limiter.py`)
    refills at `caps.max_log_reads_per_minute_per_source` (120) and serves three classes in
    priority order: **chat** first, keeping 30% of the refill whenever a chat read waited in the
    last minute; **investigations** next (all of the rest, and everything while chat is idle); the
    **daily review** last, at most 20% and only while no investigation read for that source is
    waiting. Waits: chat up to 2 s, then "The source is busy. Try again in a moment." (never a
    silent zero); an investigation up to what is left of its time slice; the review up to its run
    deadline. Per-class counters (granted, waited, refused) appear on the source's health and on
    the scheduler health rows. Process-local: two replicas each hold their own (ROADMAP K item 21).
    Push sources: an entity search reads the newest 200 events of the window from the 500-event
    ring, and the observation says so.

### A.3 Settings (proposed)

`investigator_logs` beside `caps` in `backend/app/config.py`: `mode` (`v1` default, `v2`),
`sources` (`all`, `origin`), `max_window` (`30d` default, `7d`, `24h`), `opening_read` (true),
`max_tool_calls` 10, `max_tokens` 60,000, `timeout_seconds` 300, `enrich_counterparts` false; plus
`caps.max_log_reads_per_investigation` 12 and `caps.max_log_reads_per_minute_per_source` 120. Each
is repaired on load (clamped or defaulted) with a test; a write out of range answers 422. Home: the
Settings section `advanced` (group Organization), a new group "Investigator log access" (anchor
`advanced-investigator-logs`) under the per-case caps (`settings/advanced.tsx:56`), whose help says
"Reads more of your SIEM and costs more per case."; the section's `ownedKeys` gains
`investigator_logs`; console map entries for the anchor (keywords: investigator, log access, read
limit, case window, opening read). The daily review is edited on the Hunts page (B.5); the Settings
section `automation` gains a group "Daily event review" (anchor `automation-daily-event-review`)
showing its state with an "Open schedule" link, also in the console map.

### A.4 Evaluation and release rule

The replay harness compares configurations run now; it cannot compare a replay with outcomes
recorded earlier ("cannot be expressed at all", `engine/replay/params.py:1-9`), and its fixtures
hold only the cluster's members, so extra reads in a replay find nothing new [V]. Three lanes:

1. **Corpus lane (benefit, ground truth).** HUNT-02's corpus gains at least 100 "case scenarios":
   clusters whose ground-truth events sit on another source, in another role (destination,
   `related.ip`), more than 24 hours before the cluster, in an aged-out window, behind a rule-grouped
   cluster, or beside an injection row. Measures per arm: evidence recall (the share of the
   scenario's ground-truth events cited), outcome accuracy against the expected verdict, ungrounded
   citations, reads, tokens, cost, time and the time-capped share. A scripted planner runs in CI
   (plumbing); live arms run on demand through the one gateway on a `benchmark` surface inside the
   budget (the Round 18 plan's live benchmark surface).
2. **Replay lane (no harm).** Arms `v1` and `v2` over captured fixtures. `ReplayArmSpec`
   (`params.py:45-67`) gains `investigator_logs_mode`, `caps_max_log_reads`, `caps_max_tokens` and
   `caps_timeout_seconds`; `CellRecord` (`scoring.py:27-51`) gains `log_reads`, `ungrounded` and
   `time_capped`. Measures are the harness's own: the close-eligibility paired table with exact
   McNemar (`scoring.py:194-216`), its difference compared NET against the measured
   self-consistency floor (`:266`, `:440-548`; at least two repeats), the NEEDS_HUMAN share,
   grounding, reads, tokens, cost, time and `excluded` by reason.
3. **Live lane (agreement with people), INV-05.** Once v2 ships opt-in, a **mode trial** on the
   Round 17 trial machinery: on sampled live cases investigated in v1, a separate v2 investigation
   on the isolated, anchored stack (A.2 item 12), compared case by case with people's
   classifications, blinded while the case is open or its review pending, read with the trial
   statistics (exact McNemar on classified disagreements, the People column), inside the daily
   budget on the `runbook_trial` surface. It reuses the `runbook_trials` namespace with a trial
   `subject` of `investigator_mode` (a contract change listed below).

**Release rule (non-inferiority, with minimum sizes).** Below a minimum the result reads "Not
enough evidence yet", never a pass. v2 becomes the default only if all three hold:

- **Corpus:** at least 100 scenarios; evidence recall higher for v2 (the lower bound of the paired
  95% interval of the difference above 0); the upper bound of the paired 95% interval of the
  accuracy loss (v1 minus v2, Newcombe's method for paired proportions, added to
  `engine/stats.py`) at most 3 points; no kept ungrounded citation.
- **Replay:** at least 200 fixtures and two repeats; the close-eligibility comparison does not read
  `difference_exceeds_noise_floor`; the NEEDS_HUMAN share rises by at most 5 points (upper 95%
  bound); the time-capped share at most 1.5 times v1's; reads inside the cap at the 95th percentile.
- **Live:** at least 100 sampled cases with a person's classification; the reading is not Trial
  behind and there is no trial-only missed threat (the Round 17 rule).

Otherwise v2 stays an opt-in setting, with the measured figures in the Help Center. When it becomes
the default, a one-time marker `investigator_logs_version` (the `chat_limits_version` pattern) moves
a stored `mode: v1` to `v2` once, audited, with a one-time notice; a person can move it back. Until
then the corpus lane is the only evidence of benefit, and the Help Center says so.

---

## Part B. The daily event review (06:00)

### B.1 What the field does

Scheduled work is code: Sentinel KQL job templates (rare activity, new processes, beaconing,
sign-ins outside normal hours) [S1], Prophet's reusable scripts [S18], Dropzone's scheduled hunt
packs [S17], Elastic's scheduled Attack Discovery [S8], Splunk's hunting analytics that never alert
[S13]. Output is a reviewable record with the queries and counts (Google [S5], Sentinel [S2]).
Random hunting is a named practice ("driven by curiosity or a hunch", 6 of 22 hunters [S24]); here a
seeded, stratified sample scored by code replaces the hunch. PEAK baseline hunting is the template
for the sweeps [S21]; data quality is the top barrier for half of programmes [S29], so the sample
also checks the telemetry; QA by random sample is standard (Intezer 5% [S19], InfoGuard [S20]).

### B.2 Methods and the read plan

Slots run in this order. Each slot is capped at its reserved reads, so an earlier slot can never
starve a later one.

| Order | Method (PEAK type) | What it finds | Built on | Reads reserved per source | Lead cap |
|---|---|---|---|---|---|
| 1 | **Indicator sweep** (intel) | sightings of the watchlist and of the entities of cases a person classified as true positive in the last 30 days, every role field | Round 18 `entity_any` per kind | 3 | 4 |
| 2 | **First-seen pairs** (baseline) | (user, source address range), (user, host), (host, process) present yesterday and absent from the history [S10] | HUNT-05 `first_seen`, bounded history read (B.3 item 8) | 6 | 4 |
| 3 | **Rare values** (baseline) | values on very few hosts for one rotating field: `process.name`, `dns.question.name`, `url.domain`, `user_agent.original`, `event.action` [S21] | HUNT-05 `rare` | 2 | 3 |
| 4 | **Random event review and telemetry check** (random) | a stratified seeded sample of about 200 events scored by code; fill rates, clock skew, late data, silent feeds | HUNT-05 `sample` (B.3) | 6 (strata, draw, up to 3 rarity history reads, hour of week) | 5 |
| 5, 6 | **Library hunts** (hypothesis) | two hunts chosen by a deterministic rotation (B.2.1) | HUNT-06 `run_hunt` | the remainder, at most 10 each, in rotation order | 2 each |
| 7 | **Lead triage by the investigator** (off, B.12) | a note and cited events for the top 3 leads | v2 in lead mode | 3 per triaged lead, reserved when on | none |
| 8 | **Narrative and ranking** (off) | a short summary and a label per lead group: "worth a look", "looks like a known pattern", "data problem" | one gateway call on the `hunt` surface | none | none |

**The read plan.** At enable, at every schedule change and at every run start, code computes the
reads slots 1 to 4 need over the selected sources, 17 per source by default (3 + 6 + 2 + 6), plus
3 per triaged lead when slot 7 is on. With `hunting.max_reads_per_run` 60, three sources fit and leave 9 reads for the library
hunts; four do not. A plan that does not fit is refused (`422 hunt_plan_over_cap`, B.13) with the
slot named; the enable dialog shows the expected reads per slot and per source. Library hunts take
what remains in rotation order; a hunt whose declared reads do not fit reads "Not run: read limit".
A slot that ends under its reservation returns the rest to the pool for the library hunts.

**Lead caps** (`hunting.lead_caps`, total at most 40) sum to 20 by default, as above; within slot 4
at most 5 leads per stratum, and at most 3 leads per entity across the run.

Every slot states an ABLE hypothesis and ends in one of four outcomes: Validated, Invalidated,
Inconclusive, Failed (no data), with the missing fields named [S22, S23]. **Only event data is read**
(the operator's "events, not the alerts"): the Round 19 grammar's `@role:events` selects the indices
of events-role feeds (a source with no feed declarations matches all its indices, `events/SPEC.md`),
and every read adds `NOT event.kind:alert`, so alert documents inside event indices are excluded. A
source whose feeds are all alerts-role is skipped and listed.

**B.2.1 Library rotation (deterministic, audited).** For each enabled hunt: 3 points when its ATT&CK
technique is the most common in the last 7 days of cases (the Hunt starter reading,
`engine/chat_starters.py:2193-2212`), 2 when the technique has no detection coverage
(`engine/mitre_coverage.py`), 2 when every field it needs is present on a target source (`log_fields`;
a hunt that is not ready is skipped and reported as a data gap), plus `min(days since it last ran,
14) / 7`. Ties break by a hash of the date and the hunt id. The components are in the report.

**B.2.2 Indicator sweep inputs.** The `hunting.watchlist` (at most 200 typed values a person enters)
and the entities of every case a **person** closed with a true positive disposition in the last 30
days (never the AI verdict, so model output never chooses what is swept); never values found in
logs. The offline intel store (ROADMAP K item 7) joins later.

### B.3 The random event review in detail [I]

1. **Scope.** Yesterday's window, event data only (B.2). Events whose entity has an open case are
   kept and labelled "entity has case N" (dropping them would hide follow-on activity).
2. **Strata.** One paged composite aggregation per source by (`_index`, `event.dataset` or
   `event.module`, `event.outcome`), with indices folded to feeds in Python; exact or "at least"
   (`connectors/elastic.py:1920-1930`).
3. **Allocation.** `n` = `hunting.sample_size` (200, range 50 to 500) **per run**. Sources share `n`
   by the square root of their window counts. Within a source with share `n_src`, strata are capped
   at `floor(n_src / 3)` by merging the smallest into "other"; each stratum first gets `min(3, N_s)`
   events, and the rest of `n_src` is distributed by `sqrt(N_s)` with at most 20 per stratum (an
   excess goes to strata under 20, at most three passes). Square-root allocation sits between equal
   and proportional allocation, so the long tail is seen and the busiest strata do not dominate;
   power allocations come close to the optimal design in survey practice [S27, S28]. The actual
   total is reported.
4. **Draw.** One request per source: the composite with a `top_hits` sub-aggregation (size 20,
   sorted by `_score`) under a `function_score` query with `random_score {seed, field: "_seq_no"}`
   [S26], trimmed to `n_s` per stratum in Python. `seed` is the first 31 bits of
   SHA-256(`schedule id | local date | source id`) and is recorded, so a reviewer can re-draw the
   same sample on unchanged shards. `random_sampler` [S25] is used only for stratum counts above
   1,000,000 events (counts labelled estimates). Push rings draw in Python with
   `random.Random(seed)` ("ring basis"). To verify on the real 8.19 lane: `top_hits` under
   `composite` with a random score; the score repeats across shards at equal `_seq_no` [I], a mild
   correlation the report states.
5. **Scoring, by code, in points.** Indicator match 40; contains a first-seen pair from slot 2: 25;
   rarity up to 20, `min(20, 5 * -log10(share of the history count))`, only on fields whose history
   the run read (slot 3's field plus at most three fixed ones, `process.name`, `dns.question.name`,
   `user_agent.original`, each one read inside slot 4's reservation), and a value absent from the
   history scores the full 20; failure then success for the same entity within 30 minutes (HUNT-05
   `sequence`): 15; outside the entity's usual hours (a 14-day hour-of-week histogram for the top 20
   candidates, one composite read, at most 3,360 buckets): 10. "Entity has an open case" is a label,
   never points. A lead needs at least 25 points. The components show in an Explain on each lead.
6. **Lead identity across runs.** A lead key is the first 16 hex characters of SHA-256(method,
   entity kind, value, the pair's other value). A `lead_index` document in `hunts` (at most 5,000
   keys, least recently seen evicted) keeps each key's first and last report date and count. A lead
   reads "New today" or "Seen in {n} earlier reports since {date}"; one key found by several slots
   is one row listing every method; a suppressed key is dropped and counted. First-seen pairs that
   involve a source address compare the address range (/24 for IPv4, /64 for IPv6), so DHCP, VPN
   and mobile pools do not make daily noise.
7. **Telemetry check from the same sample.** Per stratum, the fill rate of the fields its ECS category
   should carry (authentication: `user.name`, `source.ip`, `event.outcome`; network: `source.ip`,
   `destination.ip`, `destination.port`; process: `host.name`, `process.name`; every event:
   `@timestamp`, `event.dataset` or `event.module`). A drop of 20 points or more against the previous
   run, with at least 10 sampled events, is a "data problem" finding. Also: events stamped more than
   5 minutes in the future (clock skew), `event.ingested` minus `@timestamp` above 1 hour at the 95th
   percentile when present (late data), and silent feeds from `engine/source_health.py`.
8. **Bounded history read (a HUNT-05 requirement).** First-seen and rarity read the window first, then
   the `hunting.history_days` (14) history filtered to the window's values (a `terms` filter of at
   most 1,000 values per page, paging inside one counted read), so the history read never scans
   every pair the SIEM holds.

### B.4 Scheduling [I]

- **Wall clock.** `hunting.schedule.local_time` (default `06:00`) in `hunting.schedule.timezone`
  (empty means `SlaPolicy.timezone`, `backend/app/config.py:1918`, default UTC). The enable dialog
  suggests the browser's zone when the SLA zone is UTC and the browser's differs. Every date the
  product prints for a report names that zone.
- **The window: the previous local calendar day only**, `[00:00, 24:00)` local (23 or 25 hours on a
  daylight-saving day), ending no later than `now - ingestion_delay` (15 minutes). The sequence
  method alone reads one extra hour before the window, so a pattern across midnight is seen.
  `hunting.schedule.days` (every day by default) may skip weekdays; a skipped day is never reviewed
  later (no backfill), and the Schedule tab lists the days not covered.
- **Daylight saving.** A local time that does not exist (a spring gap) fires at the first valid
  instant after it; an ambiguous one (autumn) fires on its first occurrence (`fold=0`) [S35]. The day
  key is the local date, so each local day fires once.
- **The loop.** A fourth scheduler loop beside the tuner, campaign and batch loops
  (`backend/app/state.py:2825-2843`) wakes every 60 s, honours the shared gate (setup incomplete, kill
  switch, Demo: `backend/app/state.py:2906-2919`) and, when due, claims the day.
- **Once per day, even with two replicas.** The claim is a strict-CAS write of the day record on the
  `hunts` `schedule` document; only the winner submits the `hunt_run` Job, with idempotency key
  `hunt:<schedule id>:<local date>` as a second guard. The schedule document is authoritative
  because a Job's idempotency key leaves with its row when the registry prunes it [V]
  (`backend/app/stores/jobs.py:614-640`, `MAX_JOBS` 1,000).

**States and transitions.** The schedule has a state; each local date has a day record in a 120-day
ring on the same document. Every transition is one strict-CAS write; one with an audit action is
audited before it is visible.

| Record | From | Event | To | Audit action |
|---|---|---|---|---|
| schedule | `off` | enable route (B.5) | `on` | `hunt.schedule_enabled` |
| schedule | `on`, `paused` | disable route | `off` | `hunt.schedule_disabled` |
| schedule | `on` | owner inactive, generation changed, or a run ends `job_permission_lost` | `paused` (`owner_lost`) | `hunt.schedule_paused` |
| schedule | `paused` | enable by a manager, who becomes the owner | `on` | `hunt.schedule_enabled` |
| day | none | fire time reached, gate open | `claimed` (no job id) | none (the job's own rows follow) |
| day | `claimed` | Job submitted | `claimed` with `job_id` | Job submit row |
| day | `claimed`, no `job_id` | backend start or the next loop pass (repair) | `claimed` with `job_id` (resubmitted with the same idempotency key) | Job submit row |
| day | `claimed` with `job_id` | handler starts | `running` | Job transition row |
| day | `running` | Job ends | `succeeded`, `partial` (a slot failed or a source was skipped) or `failed` with its code | Job transition row |
| day | `running` | Job ends `job_demo_mode` | `missed` (`demo`) | `hunt.day_missed` |
| day | none | fire time passed while the backend was down or setup was incomplete, and it is now more than `catch_up_hours` (12) late | `missed` (`backend_down`, `gated_setup`) | `hunt.day_missed` |
| day | none | fire time passed under the kill switch, in Demo, or while `paused` | `missed` (`gated_kill_switch`, `demo`, `owner_lost`) | `hunt.day_missed` |

- **Catch-up.** Only after `backend_down` or `gated_setup`, and only when less than
  `catch_up_hours` late: the day is claimed and run once. Never after the kill switch is lifted (an
  emergency stop does not end in a SIEM read) and never for Demo or a paused schedule.
- **Run now.** `hunts:run` runs the plan over the last 24 hours ending `now - ingestion_delay` (also
  the dry run offered before enabling). One `hunt_run` at a time (`409 hunt_running`); Run now has
  its own allowance, `hunting.max_manual_runs_per_day` (2), and the scheduled run never counts
  against it (`429 hunt_runs_exhausted`).
- **Health.** `GET /api/hunts/schedule` (`hunts:read`) carries the state, the next fire time with
  its zone, the last attempt, the last success and the day ring; the same `hunt` row also appears in
  `GET /api/schedulers/health` (`automation:read`, `api/routes_schedulers.py:15-26`).
- **Demo.** Real schedules never run in Demo (the gate). `engine/demo_hunts.py` computes the last 7
  daily reports at Demo start over the Round 19 Demo events corpus (D25: 14 days, deterministic, $0,
  read only, the `demo_runbook_trial` pattern) with `history_days = min(14, days of corpus before
  the window)`, printed "History: {n} days (Demo)". The expected leads, pinned in a test: the
  password spray (3 days ago), the DNS tunnelling (2 days ago), the administrators changed (6 days
  ago) and the web-tier scan (5 days ago) as the benign trap. The rare outbound port 4444 storyline
  (9 days ago) is outside the last 7 reports and is not claimed. Every write in Demo answers
  `409 hunt_demo_readonly`.

### B.5 Owner and authority [I]

- **A person owns the schedule; no service principal.** The owner, the owner's account generation
  (`engine/jobs.py` `account_generation`), the schedule state and the day records live **only** in
  the `hunts` `schedule` document, written by `POST /api/hunts/schedule/enable` (strict CAS,
  audited before visible). `Preferences.hunting` holds the plan (time, zone, days, sources, slots,
  caps, watchlist, spend) and no identity; it is written only by `PUT /api/hunts/schedule`.
  `PUT /api/settings` answers `409 hunting_moved` when a request changes `hunting` (compared after
  validation, the `rbac_switch_moved` pattern, `api/routes.py:2162-2182`); the generated All
  settings page shows `hunting` read-only with a link to the Hunts page.
- **Who may enable.** `hunts:manage` and `sources:read`, a fresh sign-in (`require_fresh_auth`) for
  enable and for an owner change (it authorises a daily read of a whole day of everyone's events),
  and a source test of Ready or Works with warnings within 7 days for each selected source (SRC's
  `source_tests` store; `409 hunt_source_not_ready` otherwise). While role-based access is off
  (every signed-in user is unrestricted, `api/deps.py:571-577`), a **role floor** applies, as Team
  activity's does (`api/routes_team.py:74`, `:235-246`): schedule changes, enable, disable,
  suppressions and purge for Super admin and SOC manager; Run now, grade, Promote and Investigate
  also for Analyst tier 2 and Analyst tier 1; reading reports also for Auditor. A refused request is
  `403 hunts_role_required` with an `ACCESS_DENIED` row.
- **The run.** The `hunt_run` Job has `actor` = the owner, `actor_generation`, and
  `required_permissions` `sources:read` and `hunts:run`, re-checked at every slot boundary
  (`JobAuthorityLost`, `engine/jobs.py:498-532`); the handler also re-checks the role floor while
  role-based access is off. It carries no step-up authority (`fresh_authorized_until_millis` 0), so a
  daily run never fails on an expired sign-in. Sources: every enabled source in `hunting.sources`
  (at most 8) that the owner's `sources:read` allows; row-level scope applies when it ships (today
  there is no per-user source scope).
- **Losing the owner.** If the owner is disabled, re-created or loses a grant, the run fails with
  `job_permission_lost` at the next slot boundary, the schedule pauses (`owner_lost`, one audit
  row), and the holders of `hunts:manage` (a frozen audience of at most 200, the Batch pattern) get
  an Inbox notice. Re-enabling makes that person the owner.
- **Who sees what.** The Job shows in the owner's Jobs list only (jobs are self-scoped). Reports and
  leads are on the Hunts page for `hunts:read`; rows, native queries and View event also need
  `sources:read` (without it: methods, outcomes, counts and entity values, as cases show them).
- **Audit identity.** Read rows carry actor `daily_event_review`, actor_type `service` ("a service
  acting for a person", `models.py:2250`) and the owner in `tool_input.on_behalf_of`; `AuditDoc` has
  no `requested_by` field and gains none. Team activity counts only rows whose actor_type is human,
  so the run never counts as the owner's work (a test).

### B.6 Budget and caps

| Bound | Default | Range | Why |
|---|---|---|---|
| `hunting.max_reads_per_run` | 60 | 10 to 400 | SIEM load; one source read counts once, paging inside a read included; reserved per slot (B.2) |
| per-read deadline | 20 s, with the body `timeout` so a slow shard returns "at least" | 2 to 60 s | Splunk MCP stops at 1 minute [S12] |
| `hunting.max_minutes_per_run` | 30 | 5 to 120 | Sentinel stops a job at 1 hour [S1]; checked at slot boundaries |
| concurrency | one read at a time per source; the review is the lowest class of the shared limiter (A.2 item 13) | | |
| circuit breaker | stop reading a source after 3 consecutive failures; skip a source whose health is Error | | OWASP LLM10 [S33] |
| composite buckets per read | 10,000, then "at least" | | the Round 18 rule |
| `hunting.spend.per_run_usd` (slots 7 and 8) | 0.50 | 0 to 5 | the Round 18 starting target per hunt |
| `hunting.spend.daily_usd` | 1.00 | 0 to 20 | the `hunt` surface's own cap |
| `hunting.spend.budget_headroom` | 0.8 | 0.1 to 0.9 | no model call once the day's AI spend would reach 80% of `budget.daily_usd`, or the 30-day spend 80% of `budget.monthly_usd` (the runbook trial rule, `engine/runbook_trial.py:449-475`) |

The model slots run on a new ledger surface `hunt`: slot 8 with the `standup` role's model (the cheap
summariser; aggregate then summarise, #7), slot 7 with the investigation roles. They must never use
`surface="chat"` with `role="chat"`, the only budget-exempt pair (`backend/app/llm/gateway.py:69-74`).
Spend is counted on the budget's UTC day, as the ledger buckets it. Slots 1 to 6 call no model. With
runs at $0.50 and the $1.00 daily cap, a third run in one day skips its model slots ("Not run: the
daily review's spend limit is reached").

### B.7 Outputs

1. **Hunt report: references and aggregates, never log rows.** One KV document per report in the
   `hunts` namespace (one opaque `hunt_report_json` string, at most 256 KiB, 90 days in a ring):
   scope (sources, feeds, window with zone, reads used, partial flags), each slot's ABLE hypothesis,
   its native query per source (at most 2 KiB each, "truncated, the full query is in the audit
   log" beyond that) and grammar string, its outcome, leads (entity values, score components, lead
   key and "seen before" marks, at most 5 event refs `{source_id, index, id}` and the total), the
   random review section (strata, counts, sampled counts, seeds, the refs of candidates scoring 10
   points or more, at most 100), telemetry findings, suppressions applied, reads, cost and time.
   Worst case with every bound at its maximum (8 sources, 6 slots, 166 strata, 40 leads, 100
   candidates, 50 findings) is about 200 KiB [I]; a test builds it. **Rows are re-read on view** from
   the refs through `fetch_by_keys` on the read-only client (the Round 16 case events pattern, with
   `aged_out`, `source_unavailable` and `push_source_not_retrievable`), for `sources:read` only. Not a
   Job artifact: artifacts are capped at 50 across all jobs (`MAX_RETAINED_ARTIFACTS`,
   `backend/app/stores/jobs.py:43`), so a daily file would evict people's exports within 50 days.
   **Download** (NDJSON or CSV) is built on request; rows are included only for `sources:read`
   (re-read at download time, at most 1,000) and omitted otherwise. **Audit:** a coalesced
   `hunt.report_viewed` row per viewer and report per 10 minutes, one `hunt.report_downloaded` row
   per download. **Export and purge:** the data export's Intelligence catalog gains a `hunts` group
   (schedule plan without identity, reports, grades, suppressions, the lead index; listed in the
   manifest); `DELETE /api/hunts/reports` (`hunts:manage`, fresh sign-in, audited as
   `hunt.reports_purged`) clears reports and the lead index.
2. **Notifications.** A new notification category `hunt_report` (`notif_prefs`): on for the owner,
   off for every other holder of `hunts:read` until they turn it on (these are the "subscribers").
   In-app: "Daily event review for 11 December (Europe/London): 4 leads, 1 data problem." The
   generic job-terminal Inbox entry and toast are suppressed for `hunt_run`, so nobody gets two.
   The existing channels (email, Slack, Teams, webhook) can carry the same line and a link as a
   morning digest, off by default, chosen per person under the category. **One Standup line** in
   the attention section (aggregate only, #7): "Daily event review: 4 leads (2 new), 1 data
   problem."
3. **Leads, not verdicts.** Per lead:
   - **Promote** (`hunts:run` and `cases:write`): a case held for a person. One write, audited
     first (`hunt.lead_promoted`), creates the case under the per-signature lock with `decision_by =
     ANALYST` and `assignee` = the promoter (or a person chosen in the dialog), so it is attach-only
     (`engine/ingest.py:235-244`): a later alerts-role or signal cluster with the same signature
     attaches its events and never forwards it to a run (`ingest.py:409-482`), and it is in Active,
     not EVR's Event activity scope (which requires no `decision_by` and no assignee). The hunt
     label is a case history entry (`{"event": "hunt_promoted", run_id, lead_key, method,
     local_date}`), never `awaiting_reason`, which the attach path rewrites (`ingest.py:483-503`).
     The cluster built for it: the signature source is the source holding most of the lead's
     events, the entity is the lead's (for a pair, its user or host), the members are the lead's
     event refs re-read (at most 50, newest first), the window their first and last times. When an
     open case already holds that signature, Promote attaches the events and a note to it, holds it
     the same way if it was an unowned candidate, and never opens a second case (#4). A lead whose
     events aged out answers `409 hunt_lead_events_gone`. There is no automatic promotion.
   - **Investigate** (`hunts:run` and `cases:reinvestigate`): Promote, then a forced run in a
     tracked task (the Round 16 `wait=false` reinvestigation machinery, `api/routes.py:9005-9056`),
     answering `202 {case_id, run_id}` at once, so the Hunts page stays responsive. A person asked,
     so `decide()` decides as for any manual run and the auto-close policy applies; the dialog says
     so.
   - **Grade** (`hunts:run`): Useful, Benign or Not enough information (`hunt.lead_graded`).
   - **Mark benign** (`hunts:manage`): a suppression of `(method, lead key)` with an expiry of 30
     days by default, at most 180, shown on later reports as "suppressed until {date}"; at most 500
     suppressions (`409 hunt_suppressions_full`); PEAK's known-benign outliers [S21].
4. **Never** an automatic close, a write tool, a `decide()` call on the review's initiative, a
   third-party lookup of a log-derived value, or a promotion chosen by model text.

### B.8 Evaluation

- **Lead precision from a random review sample.** Each run marks 3 of its leads, chosen by the run's
  seed, as "review sample" and asks for a grade. Precision = Useful / (Useful + Benign) over the
  graded sample leads, with the 95% Wilson interval (`engine/stats.py`), shown from 30 graded
  sample leads (the auto-close review's threshold, `backend/app/engine/auto_close_review.py:83`).
  Grades given to other leads are shown apart as "graded by choice". "Not enough information" is
  counted and kept out of the ratio.
- **Per method.** Leads, new leads, graded, precision and cases opened per slot, so a method that
  never helps can be turned off. Never one composite score.
- **Canary recall, offline.** HUNT-02's corpus gains canaries (a rare process on one host, a
  first-seen sign-in, failure then success, a watchlisted address, later a beacon). Over 50 seeds,
  the share of canaries in the top 20 leads and the false leads per run on the benign corpus.
  Provisional targets: 0.8 for indicator and first-seen canaries, 0.5 for rare-process canaries.
- **Programme figures.** Runs, missed days, outcomes per slot, data problems found, suppressions,
  reads, cost and wall time per run, and the ATT&CK techniques the hunts that ran covered. Sentinel's
  hunt metrics (validated hypotheses, incidents, rules) are the model [S2]; only 40% of programmes
  measure their hunts at all [S29].

### B.9 Safety

- **#1** every read on the read-only client; reports keep references, not rows. **#2** one
  `ES_QUERY` row per source read written before it is sent (A.2 item 10), one row per grade,
  promotion, suppression, schedule transition, report view and download, the Job's transition rows.
  **#3** no `decide()` on the review's initiative, no close, no write tool; a promoted case is held
  for a person. **#4** Promote on an entity with an open case attaches. **#6** the model slots
  through the gateway on `hunt`. **#7** the model sees aggregates and at most 5 fenced rows per lead
  group. **#9** every log value fenced and kept tainted; on the Hunts page, entity values, field
  names, queries and model text render as plain text, never HTML. **#12** read-only; one KV
  namespace (`hunts`), no index or table.
- **Injection.** Summarisation is the most injectable task (96% success undefended against context
  manipulation [S31]) and payloads can be split across rows ("context stitching", 76.4% [S32]). The
  model slots therefore stay off until they pass HUC-18-style tests (a log row that asks to drop a
  lead, to mark everything benign, to look up a domain, to promote a lead); slot 8's output can
  only choose a label from three for a lead group code already built; slot 7 writes a note only; a
  lead's existence, score and actions never depend on model text.
- **Privacy.** The review reads a day of everyone's events; the Help Center says so, reads are
  audited, report views are audited, and the enable dialog states the sources, fields and expected
  reads.

### B.10 Fake Elasticsearch additions (for offline tests)

`backend/app/es/fake.py` has `composite` with sub-aggregations, `terms`, `cardinality`,
`value_count`, `date_histogram`, `filters`, `min` and `max` [V] (`:977-1040`, `:1121-1168`). A probe
showed three silent failures: a composite or `terms` source on `_index` returns no buckets, an
unsupported sub-aggregation (`top_hits`) is dropped without an error, and a `function_score` query
matches nothing. HUNT-10 adds, in one helper module (`backend/app/es/fake_sampling.py`, extending
whichever fake helper EVT or SRC added in Round 19 rather than starting a second):

- `_index` and `_id` as `composite` and `terms` sources;
- `function_score` with `random_score {seed, field}` (a deterministic score from a hash of the seed
  and the document's sequence number) and a per-index `_seq_no` assigned in insertion order and
  sortable;
- `top_hits` as a sub-aggregation (size, sort by `_score` or a field, `_source` includes);
- `random_sampler` (a deterministic Bernoulli draw from a hash of the seed and the id, counts scaled
  by 1/probability, exact at probability 1); `sum` for the later `stack` primitive;
- an injectable clock for `now-` date math; injection of `timed_out` and `_shards.failed`, so "at
  least" labels are tested;
- **strict mode**: any aggregation or query key the fake does not implement raises
  `UnsupportedFakeQuery`, so a new test can never pass on an empty answer; existing tests that rely
  on the silent behaviour opt out with `strict=False` until migrated.

The hour-of-week histogram needs nothing new: a composite with a 1-hour `date_histogram` source in
the zone, folded in Python.

### B.11 Console [I]

**Placement and entry cost.** Hunts is a child of the Workspace rail item, beside Entity
investigation and Reports (`webui/src/soc/registry.tsx`), reusing an icon the registry already
imports, with its page a lazy chunk (`webui/src/soc/hunts/**`). The registry is on the entry path
(`App.tsx:28`), so the child row, the lazy import and the route entry cost entry bytes: REV-04
measures them on a stamped build, budgets at most 200 B, and frees bytes in the same change if the
margin at that time is short (never a silent baseline change).

**Tabs.** Reports (a day list with outcome marks), the report view (slots, leads, telemetry, Explain
on every computed figure), Leads (filter by method, grade, status, new or seen), Schedule (time,
zone, next run, owner, sources, expected reads per slot and source, caps, Run now) and Metrics.

**Enable in one click (D22).** When every selected source has a passing test within 7 days and the
plan fits, "Turn on" is one click (plus the fresh sign-in prompt when the session is not fresh); the
dialog shows the sources, the fields read and the expected reads, and offers Run now as an optional
dry run. A source without a passing test shows "Test this source first" with a link to its Test tab.

**States, each with its copy.** Never run; off; on with the next run; running (per-slot progress
from the Job's checkpoints); succeeded; partial (the slot or source named); failed (the code's
sentence, B.13); missed (the reason's sentence); paused (banner, B.13); a source not tested; a
source with no event data; Demo (`DemoNotice` with "These reports are computed from the Demo events
and cannot be changed.").

**The lead card.** Entity chips, method badges, "New today" or "Seen in {n} earlier reports", the
score with its Explain, up to 5 events (rows for `sources:read`, else counts), the query with Open in
Logs and View event, and Promote, Investigate, Grade and Mark benign.

**Acceptance for REV-04** (beside the tests in Part G):

- every state above renders its copy;
- the Leads table supports bulk grading from the keyboard (row focus with arrow keys, Space to
  select, `1`, `2`, `3` to grade the selection, focus order card to actions);
- the phone layout at 390 px uses UIF's stacked rows; the lead card actions are in one overflow
  menu;
- UIX's smoothness budgets for a new page (route change, interaction to next paint on the Leads
  table, layout shift during load, long tasks) pass on the seeded Demo; reduced motion is honoured;
- axe reports 0 violations on every tab in both themes;
- Demo screenshots at 1440x900 of Reports, a report, Leads and Schedule in both themes;
- the entry chunk stays within its budget on a stamped build.

### B.12 The agent in the review: lead triage (REV-08, off by default) [I]

After slots 1 to 6, the top `hunting.lead_triage_top_k` (3, range 1 to 5) leads by score each get
one v2 investigation in **lead mode**: the investigator runs on the cluster Promote would build (B.7
item 3), never saved, on an isolated stack (the trial pattern: its own case store, no live case
written, the anchored multi-source resolver of A.2 item 12 anchored at the window's end), with the
v2 tools; in lead mode the opening read covers the lead's entity only and the read cap is 3 per
lead, inside the run's reservation for slot 7 ("Not triaged: read limit" when it is spent). It writes a **note** (fenced model
text, plain) and grounded event refs to the report, shown as "AI note" on the lead. It never creates
a case, never calls `decide()`, never changes a lead's existence, score, order or actions, and runs
on the `hunt` surface inside the run's spend cap and the headroom rule. It passes the same injection
tests as slot 8 before it can be turned on. It joins the operator's two asks: the investigator from
step 1 working on what the morning review found.

### B.13 Error codes and copy

| Code | Sentence |
|---|---|
| `409 hunt_running` | A daily event review is running. Wait for it to finish. |
| `429 hunt_runs_exhausted` | You have used today's {n} manual runs. The scheduled run still runs at {time} ({zone}). |
| `409 hunt_source_not_ready` | {source} has no passing source test in the last 7 days. Test it first. |
| `422 hunt_plan_over_cap` | The plan needs {n} reads for {slot} and the methods before it, more than the {cap} allowed per run. Turn a method off, choose fewer sources or raise the read limit. |
| `409 hunt_demo_readonly` | Demo Mode is on. These reports are computed from the Demo events and cannot be changed. |
| `422 hunt_schedule_invalid` | {field}: {reason} (for example "06:75 is not a time of day" or "Europe/Londn is not a time zone"). |
| `409 hunt_lead_already_promoted` | This lead is already case {number}. |
| `409 hunt_lead_events_gone` | This lead's events are no longer in {source}, so it cannot become a case. |
| `409 hunt_suppressions_full` | There are 500 suppressions. Remove one before adding another. |
| `404 hunt_report_not_found` | This report is no longer kept (reports are kept for 90 days). |
| `403 hunts_role_required` | Role-based access is off. Only Super admins and SOC managers can change the daily event review until it is on. |
| `409 hunting_moved` | Change the daily event review on the Hunts page, Schedule tab. |

| Where | Copy |
|---|---|
| Inbox (succeeded) | Daily event review for {date} ({zone}): {n} leads, {m} data problems. |
| Inbox (partial) | Daily event review for {date} ({zone}) finished with gaps: {source or slot} could not be read. {n} leads. |
| Inbox (failed) | Daily event review for {date} ({zone}) did not finish: {sentence of the code}. |
| Inbox (paused, to managers) | The daily event review is paused: its owner, {name}, can no longer run it. Turn it on again to become its owner. |
| Standup | Daily event review: {n} leads ({k} new), {m} data problems. |
| Outcome Validated / Invalidated / Inconclusive / Failed (no data) | Found what the hypothesis describes. / Looked and found nothing that matches. / Found something, but not enough to say. / Could not look: {fields} are missing on {source}. |
| Missed | `backend_down`: The backend was not running at {time}. `gated_setup`: Setup was not finished at {time}. `gated_kill_switch`: The emergency stop was on at {time}. `demo`: Demo Mode was on at {time}. `owner_lost`: The review was paused (no owner). |
| Paused banner | Paused: {name} owned this review and can no longer run it. Turn it on again to become its owner. |
| Enable dialog | Every day at {time} ({zone}) this reads yesterday's event logs on {sources}: about {reads} reads, at most {cap}. It never closes a case or sends a log value outside. You become its owner, and reads are audited as made for you. |

---

## Part C. Push-source event store (D20)

**Decision for Round 19: no event store for push sources.** The supported path for event logs that
arrive by syslog, Kafka, webhook, HEC or object store is to forward them to Elasticsearch or
OpenSearch and add that cluster as a pull source; push receivers stay for alerts and low-volume feeds.

**Why.** Today a push source keeps a 500-event in-memory ring and nothing else [V]
(`backend/app/engine/ingest.py:861`); case events answer `push_source_not_retrievable`
(`backend/app/api/routes_case_events.py:188`). At 100,000 events an hour the ring covers 18 seconds.
Rejected: events in the suite's KV (strict-CAS documents; event volume would swamp them, and #12
forbids a new index or table) and writing pushed events into the operator's Elasticsearch (a write
credential, against #1 and #12; only ever as an explicit opt-in with a separate key). Deferred: a
bundled local event store (a new storage contract, dependency, backup and sizing; a candidate for
the lite profile, ROADMAP K item 2) and the per-case evidence snapshot (ROADMAP K item 17, which
keeps one case's events, not the population a hunt needs). **Chosen: forward to Elasticsearch or
OpenSearch**, the read-only, upstream-untouched model every log feature already works on.

**What the product does about it (PUSH-01, S).** The Help Center Sources pages gain a "Send event logs
to a searchable store" guide (rsyslog or Fluent Bit or Vector to Elasticsearch or OpenSearch, then add
it as a pull source with an events-role feed); the source test and the daily review's readiness say
"keeps only its newest 500 events, so it cannot be reviewed or browsed after that"; known
limitations carry it. The 500 ring stays as is.

---

## Part D. Entity activity records versus candidate cases (D14 follow-up)

**Round 19 (EVR).** Event-born clusters stay $0 candidate cases with `Case.origin_role`, an Event
activity scope outside Active and SLA, the newest 1,000 member keys with a total, and signal routing
(D13, D14, D16). EVR's own limitations remain: candidates never expire, posture metrics read the
newest 5,000 cases, and every busy entity is still one case. **This part is the one home for EVR's
ROADMAP requests** ("entity activity records instead of candidate cases" and "candidate expiry",
`events-routing/SPEC.md` section 11), so section L and EVR's list do not duplicate them.

**What vendors do.** They separate "this happened" from "this needs a person": Splunk RBA raises a
notable only when an object's summed risk crosses a threshold [S14], Sentinel's UEBA behaviours are
"neutral, structured summaries of activity" [S16], Elastic's entity store keeps entity records [S15].

**Proposal [I].**

1. **ACT-01, measure first (S, after EVR merges).** On a pilot with an events feed, for 14 days:
   event-activity candidates created per day, open totals, case list latency, the share of the newest
   5,000 cases that are event activity, and how many were later investigated or promoted by a person.
   **Gate:** move to ACT-02 if more than 200 event-activity candidates a day or more than 20% of the
   newest 5,000 cases; otherwise keep candidates and decide an expiry for untouched event activity
   instead (a proposal with its own audit row and the Round 10 "never dropped" wording kept).
2. **ACT-02, an activity digest (L, only if the gate passes and the contract change is approved).**
   Below the routing gate, an events cluster updates a row in a per-source, per-UTC-day digest instead
   of a case: entity, kind, first and last clustered, clusters, events (lower bound), top rule values
   (fenced), the highest routing score and the signal states. One KV document per source per day in
   a new `entity_activity` namespace (one opaque JSON string, at most 2,000 rows and 1 MiB, the lowest
   score evicted with a counter, 30 days in a ring), written by a batched flusher every 5 minutes (one
   CAS write per source per flush, never one per tick per entity). A signal still creates a case as
   today, with the digest row as its history; a person can **Open case** from a row
   (`register_candidate`, $0). The daily review reads yesterday's digest as an extra stratum
   ("clustered, never investigated").
3. **Contract.** ACT-02 changes the Round 10 sentence "below-floor stays a $0 candidate, never dropped"
   to "below the gate an events cluster is recorded as entity activity (counts and reasons), never
   dropped; a case opens on a signal or when a person asks". That needs the operator's decision and an
   `AGENTS.md` change; it is opt-in per deployment (`events_routing.below_gate`: `candidate` default for
   existing installations, `activity` offered), and existing candidates stay until a person closes them.

---

## Part E. Sequencing: ROADMAP section L (ready to paste)

The block below replaces section L in `ROADMAP.md`. The records package ticks HUNT-04 only if EVT's
grammar merges in Round 19. Every Round 18 acceptance phrase is kept verbatim; new text follows it.

```markdown
**L. Threat hunting, investigator log access and the daily event review** (Round 18 backlog,
re-sequenced in Round 19; see `docs/research/2026-12-round18/hunting/PLAN.md` and
`docs/research/2026-12-round19/hunting/PLAN.md`, whose Part G lists the tests of each item; sizes S
up to a day, M two to four days, L five to eight). About 65 person-days to the end of stage 4 for
two engineers; investigator log access comes first, as the operator asked. The January item
"Scheduled hunts as background jobs inside the budget" is replaced by REV-01 to REV-05.

Stage 1, foundations (about 8 person-days):

- ☑ **HUNT-04. One shared field filter grammar** (S, after the Round 18 log querying; built in
  Round 19 by EVT as `connectors/filter_grammar.py`): `where` on a fixed ECS allowlist checked
  against field capabilities, values bound and never concatenated, compiled on Elastic, OpenSearch
  and Wazuh. Chat and investigator adoption moves to HUNT-05.
- ☐ **HUNT-01. Use-case catalog** (S): a TOML schema, a validator and all 18 use cases as
  drafts; the validator rejects bad ATT&CK ids and fields; an offline test.
- ☐ **HUNT-02. Evaluation corpus builder** (M, after HUNT-01): a baseline, injected
  storylines, decoys, a ground-truth manifest and data-gap variants; the same seed gives the
  same hash, at most 60,000 documents, loaded behind the real Elastic connector, Demo output
  unchanged. Round 19 adds canaries for the daily review and at least 100 case scenarios for
  investigator log access (other source, other role, older than 24 hours, aged out, rule-grouped,
  injection rows).
- ☐ **HUNT-10. Fake Elasticsearch sampling support** (M): `_index` and `_id` composite and terms
  sources, `random_score` with seed and `_seq_no`, `top_hits` sub-aggregations, `random_sampler`,
  `sum`, an injectable clock, timed-out and shard-failure injection, in one helper module; any
  unimplemented aggregation or query key raises (opt-out for old tests).
- ☐ **PUSH-01. Event logs by push** (S): the "forward event logs to Elasticsearch or OpenSearch and
  add it as a pull source" guide, readiness wording for the 500-event ring, known limitation (D20).

Stage 2, investigator log access v2 (about 17 person-days, first for the second engineer):

- ☐ **INV-03. Shared per-source read limiter** (M): chat, then investigations, then the daily
  review; chat keeps 30% of the refill when it waits, the review at most 20% and never while an
  investigation waits; per-class counters. Acceptance: under a saturating investigator load chat
  keeps at least 30% of a source's reads.
- ☐ **INV-01. Adapter** (L, after INV-03): the chat log tools and `surrounding_events` for the
  investigator through `build_pipeline_tool_context` on every stack, the code opening read after the
  router (entity, host and user; rule clusters by `log_stats`), the case window and the 24 h, 7 d,
  30 d ladder with reasons, `caps.max_log_reads_per_investigation` (12) and v2's own tool-call,
  token and time caps, the `before_send` audit hook, `es_query` narrowed to ids, `enrich` on an
  allowlist, related cases without verdicts, the anchored multi-source resolver for trials and
  replay, behind `investigator_logs.mode = "v1"` by default. Acceptance: reads never exceed the cap,
  every read has its `ES_QUERY` row before it is sent, and with `mode = "v1"` prompts, tools and
  audit rows are byte-identical to today.
- ☐ **INV-02. Grounded queries and cross-source evidence** (M, after INV-01): grounded ids are the
  members plus what the reads returned, ungrounded citations dropped and counted, `event_refs` and
  `queries` on evidence items with the cases mapping extension, `reproduce_query` from the reads'
  renderings, the read list on the AI investigation tab, View event per ref on its own source; grammar
  strings after HUNT-05. Acceptance: no kept citation outside the grounded set over the corpus, and
  every ref resolves or reads `aged_out` or `source_unavailable`.
- ☐ **INV-05. The live comparison (mode trial)** (M, after INV-01): v2 as the separate
  investigation on sampled v1 cases on the Round 17 trial machinery, compared with people's
  classifications, blinded until closed. Acceptance: no live case written; the reading needs 100
  classified cases before it says anything but "Not enough evidence yet".
- ☐ **INV-04. Evaluation and the default** (M, after HUNT-02, HUNT-08, INV-02 and INV-05): the
  corpus lane on the `benchmark` surface, the replay arms with token and time caps net of the noise
  floor, the non-inferiority release rule with minimum sizes, the measured token and time defaults,
  and `investigator_logs_version` if v2 becomes the default. Acceptance: below a minimum the result
  reads "Not enough evidence yet", never a pass.

Stage 3, primitives and the hunt library (about 17 person-days):

- ☐ **HUNT-03. The hunt protocol in the chat system prompt** (M): ABLE, a data check, four
  outcomes, pivots, richer Hunt report sections, six hunt promptbooks and starters, Demo
  answers at $0; pinned transcripts updated in the same change.
- ☐ **HUNT-05. `hunt_analyze`** (M, after HUNT-02, HUNT-04 and HUNT-10): `distinct`, `sequence`,
  `first_seen` and `rare` on `composite`; finds the expected entities of the December use
  cases and ignores their decoys; "at least" when capped; one audit row per call with the
  native query. Round 19 adds `sample`, the bounded history read (the window's values only) and the
  grammar adopted by chat and the investigator under `FieldPolicy.MODEL`.
- ☐ **HUNT-06. Hunt library v1** (M, after HUNT-05): the format, a validator, six built-in
  hunts, `hunt_library` and `run_hunt`, ES|QL text rendered for copy; readiness per source;
  no third-party hunt text vendored.
- ☐ **HUNT-07. The hunt outcome in the answer header** (S, after HUNT-06): state, findings as
  artifact refs and data gaps, validated by the engine; unknown refs dropped; four states.
- ☐ **HUNT-08. A CI tool gate and a scripted planner over the corpus** (M, after HUNT-02,
  HUNT-06 and HUNT-07): passes on the December use cases and HUC-18; a failure blocks merge.
- ☐ **HUNT-09. Help Center** (M, after HUNT-06 to HUNT-08): threat hunting in chat, a
  generated use-case page (`--check`), the hunt library, the evaluation harness, the chat docs,
  the knowledge corpus and a What's new entry with screenshots.

Stage 4, the daily event review at $0 (about 23 person-days, off by default, D22):

- ☐ **REV-01. Schedule** (M, after INV-03): `hunting` settings (no identity), the `hunts` KV
  `schedule` document with owner, generation, state and the day ring, the wall-clock loop in
  `SlaPolicy.timezone`, the strict-CAS day claim, the states table with repair on start, catch-up
  and missed rules, the enable route with fresh sign-in and the role floor, `409 hunting_moved`,
  `hunts:read`, `hunts:run`, `hunts:manage`, the health rows. Acceptance: one run per local day with
  two replicas racing, across both daylight-saving changes.
- ☐ **REV-02. The run** (M, after REV-01, HUNT-05 and HUNT-06): the `hunt_run` job kind with one
  item per slot, the read plan with per-slot reservations, indicators, first-seen, rare and two
  library hunts, read, time and breaker caps, `ES_QUERY` rows before each read, reports of
  references and aggregates in `hunts`, notifications, Demo reports over the Demo events corpus.
  Acceptance: a run never passes `max_reads_per_run`, and a worst-case report stays under 256 KiB.
- ☐ **REV-03. Random event review and the telemetry check** (M, after REV-02): strata, power
  allocation per run, the seeded draw, code scoring, lead identity across runs, fill-rate findings.
  Acceptance: canary recall at least the provisional targets over 50 seeds on the corpus.
- ☐ **REV-04. Hunts page and enable flow** (L, after REV-02): Reports, Leads, Schedule, Metrics,
  Explain, Run now, one-click enable after a passing source test, every state with its copy,
  keyboard bulk grading, the phone layout, Inbox and channel digest, Standup line, Help Center,
  What's new. Acceptance: the list in plan B.11 (axe 0 in both themes, smoothness budgets, entry
  chunk within budget).
- ☐ **REV-05. Leads** (M, after REV-04): grades, the seeded review sample, precision with a Wilson
  interval from 30, Promote to a case held for a person, Investigate without waiting, Mark benign
  with expiry. Acceptance: a promoted case is never forwarded, drained or closed by a later
  cluster for its signature.

Stage 5, the agent in the review (after stage 4, INV-04 and HUNT-08):

- ☐ **REV-08. Lead triage by the investigator** (M): the top 3 leads each get one v2
  investigation in lead mode that writes a note and grounded refs to the report; never a case,
  never `decide()`; on the `hunt` surface inside the run's caps; off by default. Acceptance: the
  injection rows have no effect on any lead.
- ☐ **REV-06. Narrative and lead ranking** (M): one call on the `hunt` surface inside the budget,
  per-run and daily caps, 80% daily and monthly headroom, HUC-18-style injection tests; off by
  default. Acceptance: output can only choose one of three labels for a lead group.
- ☐ **REV-07. Intel-triggered sweeps and several schedules** (M).
- ☐ The `beacon`, `stack` and `outlier` primitives with HUC-05, 06, 12, 13 and 17 (M), then as
  review slots (M).
- ☐ The live benchmark job and the first baseline run (L).
- ☐ A hunt answer block with Open investigation and Draft detection rule (M).
- ☐ ES|QL execution with a real Elasticsearch 8.19 CI lane (L); also proves `top_hits` under
  `composite` with a random score.
- ☐ Saved hunts and bookmarks on the `hunts` namespace (M, was L: REV-01 to REV-05 build the
  store, the page and the permissions).
- ☐ Sigma hunting import (M).
- ☐ A lab run with Atomic Red Team or Caldera for five to eight techniques per quarter (M).

Stage 6, entity activity (D14 follow-up; the one home for EVR's entity activity and candidate
expiry requests):

- ☐ **ACT-01. Measure event activity on a pilot** (S, after EVR): the gate in the plan's Part D,
  or an expiry decision for untouched event activity.
- ☐ **ACT-02. Activity digest instead of event-born candidate cases** (L, only if ACT-01 passes
  and the `AGENTS.md` change is approved): the `entity_activity` namespace, opt-in per deployment.

Round 18 follow-ups: keep the existing list under this heading unchanged (the records package
ticks what Round 19 closed).
```

**Two engineers.** Engineer 1 (the review's critical path): HUNT-01 (1), HUNT-02 (3), HUNT-10 (3),
HUNT-05 (4), HUNT-06 (3), PUSH-01 (1), REV-02 (4), REV-03 (4), REV-04 (7), REV-05 (4): about 34
person-days. Engineer 2 (investigator first): INV-03 (2), INV-01 (6), INV-02 (3), REV-01 (4), INV-05
(3), HUNT-03 (3), HUNT-07 (1), HUNT-08 (3), INV-04 (3), HUNT-09 (3): about 31 person-days.

**When each item becomes usable** (five person-days a week, cumulative days per engineer):
investigator browsing opt-in at engineer 2's day 11 (week 3); REV-01 ready on day 15, when engineer
1 has finished HUNT-06 and PUSH-01, so REV-02 ends on day 19 and the first daily report (Inbox notice
and download) arrives in week 4; the live comparison runs from engineer 2's day 18 (week 4); the
Hunts page with the random review at engineer 1's day 30 (week 6); leads at day 34 (week 7); v2 as
the default after INV-04 (engineer 2's day 28, week 6, at the earliest) and the live lane's 100
classified cases, whichever is later.

**Why this order.** The operator asked for investigator browsing first, and it needs only the
grammar and chat tools (done), so it ships opt-in early and decides late, when the corpus and the
live comparison have evidence. The random review and first-seen sweep need HUNT-05's primitives;
building the review first would make a second implementation (critique 2.4). The model slots come
last: the riskiest part, adding the least.

---

## Part F. Risks and open questions

**Risks** (each with its mitigation)

1. **SIEM load** from daily, investigator and chat reads: per-run and per-investigation caps, the
   priority limiter, one read at a time per source, deadlines, the breaker, off by default, expected
   reads shown before enabling.
2. **Injection through log text**: B.9; the model slots off until tested; no action from model text.
3. **False confidence**: low recall is expected [S30]; the review is lead generation with measured
   precision, never coverage; "no leads" is never "no threat".
4. **Lead fatigue**: a 25-point floor, per-slot, per-stratum and per-entity caps, lead identity with
   "New today" and repeats folded, address ranges for first-seen pairs, Mark benign with expiry,
   per-method precision so weak methods are turned off.
5. **Data quality hides findings**: readiness checks per slot, Failed (no data), the telemetry check.
6. **Late data** indexed after 06:00 for yesterday is not reviewed: six hours of slack; stated.
7. **Cost creep in v2**: v2's own caps, the replay figures, the non-inferiority rule, defaults set
   from measured percentiles.
8. **Real Elasticsearch behaviour** the fake hides: strict mode in the fake, the 8.19 CI lane and the
   read-only probes (`scripts/probe_entity_fields.py`, SRC's `scripts/probe_source_test.py`).
9. **A held case nobody works**: Promote assigns a person and the case is in Active with its SLA.

**Open questions, with recommended answers**

| # | Question | Recommended answer |
|---|---|---|
| 1 | Default on or off? | Off, one-click enable after a passing source test (D22); revisit after 30 days of pilot data. |
| 2 | Leads only, or every lead a case automatically? | Leads only. Automatic promotion is dropped: a case with no person holding it would be forwarded and possibly closed by the next cluster for its signature. |
| 3 | Investigate on a lead runs the normal manual pipeline, so the auto-close policy applies. Should hunt-born cases never auto-close? | Keep the normal pipeline (a person asked); the dialog says the auto-close policy applies. Promote is the path that keeps a case for a person. `decide()` stays byte-identical either way. |
| 4 | Which time zone for 06:00? | `SlaPolicy.timezone`, with the browser's zone suggested when that is UTC; every printed date names the zone. |
| 5 | Weekends and skipped days? | Every day by default. A filtered day is not reviewed later (the window is always the previous local day); the Schedule tab lists uncovered days. |
| 6 | A service account for the run? | No: a person owns it, the owner lives only in the `hunts` schedule document, re-checked per slot; the schedule pauses when the owner loses authority. |
| 7 | When may the model slots be turned on? | After HUNT-08 and the HUC-18-style tests pass; then opt-in, never default. |
| 8 | Investigator v2 token and time caps? | v2's own caps (60,000 tokens and 300 s to start), replaced by INV-04's measured 95th percentile; v1's caps are never raised. |
| 9 | How far back may the investigator read? | `investigator_logs.max_window`, default 30 days, settable to 7 days or 24 hours. |
| 10 | Entity activity instead of candidates? | Measure first (ACT-01); decide with the figures; opt-in per deployment. |
| 11 | A store for pushed events? | No (D20); forward to Elasticsearch or OpenSearch; revisit a lite local store with ROADMAP K item 2. |
| 12 | Adapt third-party hunt content? | For the operator to decide; until then the Round 18 rule "no third-party hunt text vendored" stands. Recommended: allow Splunk ESCU and MITRE CAR (Apache-2.0) and the OTRF ThreatHunter-Playbook (MIT), rewritten in our format with attribution, a NOTICE entry for the Apache-2.0 sources and a maintainer review; never Elastic's hunting content (ELv2), Sigma (DRL 1.1, import only) or RITA (GPL-3.0). |
| 13 | Two replicas? | The CAS day claim keeps one run per day; the limiter is per process; general multi-replica safety stays ROADMAP K item 21. |

---

## Part G. Test matrix (per stage item)

- **HUNT-10.** Each new fake feature against a golden body; `_index` and `_id` composite and terms
  buckets; the seeded draw identical across two runs; `timed_out` and shard failures surface as
  "at least"; strict mode raises on an unknown aggregation, sub-aggregation and query key; legacy
  tests pass with `strict=False`.
- **INV-03.** Chat keeps at least 30% of a source's reads under a saturating investigator load; the
  review gets at most 20% and none while an investigation waits; chat's 2 s wait then the busy
  sentence; an investigation waits up to its slice; per-class counters.
- **INV-01.** With `mode = "v1"`: prompts, tool list and audit rows byte-identical (golden). With
  `v2`: reads never exceed the cap (a property over random tool sequences; paging inside a read
  counts once); every read's `ES_QUERY` row exists when `before_send` returns, and a failed audit
  write sends nothing; the opening read runs after the router (a cluster the router dismisses reads
  nothing) and counts one tool call; entity, host and user reads in order with "Not read: read
  limit"; a rule cluster's `log_stats` read; `aged_out` on the originating source; no automatic
  widening (a default window never widens, a widen needs a reason, a read past `max_window` is
  refused); no other case's verdict, status or disposition in any prompt; `enrich` allowlist,
  refusal sentence and opt-in cap; `build_pipeline_tool_context` on the live, Demo, replay and trial
  stacks, with the anchored resolver anchoring every method; the `investigator_mode` trial skip
  reason; repair on load for every new field.
- **INV-02.** A citation of a member event kept without a read; a citation returned by a read
  kept; an invented id dropped and counted; `event_refs` and `queries` bounded; View event per ref
  on its own source with `aged_out` and `source_unavailable`; the cases mapping extension adds the
  fields and the storable rule drops `queries` when unproven; `reproduce_query` selection.
- **INV-05.** Sampling, blinding and skip reasons as in Round 17; no live case write; spend inside
  the budget on `runbook_trial`; "Not enough evidence yet" below 100 classified cases.
- **INV-04.** The release rule on pinned tables (pass, fail and below minimum for each lane); the
  replay arms with token and time caps; the noise floor needs two repeats; the
  `investigator_logs_version` migration moves a stored `v1` once.
- **REV-01.** Spring gap (06:00 cannot fall in a gap in Europe/London; a 02:30 schedule on the last
  Sunday of March fires at 03:00) and autumn fold (01:30 on the last Sunday of October fires once,
  `fold=0`); 23-hour and 25-hour windows; two loops on one KV store racing the claim submit one job;
  a claim without a job id is resubmitted with the same key after a restart; catch-up at 11 hours
  59 minutes late runs, at 12 hours 1 minute late is `missed: backend_down`; the kill switch lifted
  late is `missed: gated_kill_switch` and reads nothing; Demo at fire time is `missed: demo`; Run
  now's allowance excludes the scheduled run; the role floor with role-based access off (an Analyst
  tier 1 cannot enable: `403 hunts_role_required`); enable and owner change need a fresh sign-in;
  `PUT /api/settings` with a changed `hunting` answers `409 hunting_moved` and an unchanged one
  passes; every new GET route is covered by the Round 16 read-gate coverage rule; repair on load
  for every `hunting` field.
- **REV-02.** Owner disabled mid-run: `job_permission_lost` at the next slot, schedule paused, one
  audit row, Inbox to managers; Demo turned on mid-run: `missed: demo`; a run never passes
  `max_reads_per_run` and each slot stays inside its reservation; every read audited before it is
  sent, actor `daily_event_review`, actor_type `service`; Team activity counts none of it; the breaker
  after 3 failures; an Error-health source skipped; alert documents and all-alerts sources excluded;
  the worst-case report under 256 KiB; the 90-day ring evicts; the cases reset clears reports,
  grades, metrics and the lead index, the factory reset the namespace, and after a sources reset
  refs read `source_unavailable`; the generic job notice is suppressed for `hunt_run`; Demo: 7
  reports identical across two Demo starts, with the four expected leads pinned.
- **REV-03.** Allocation (`n` per run, strata at most `n_src / 3`, at least 3 and at most 20 per
  stratum, actual total reported); the same seed gives the same sample on the fake; rarity scored
  only on read fields, an unseen value scores 20; the hour-of-week read stays under 10,000 buckets;
  lead keys fold repeats and mark "seen before"; first-seen pairs at /24 and /64; canary recall over
  50 seeds; telemetry findings need 10 sampled events.
- **REV-04.** The B.11 acceptance list; report views write one coalesced row per 10 minutes;
  downloads omit rows without `sources:read`.
- **REV-05.** The Promote property: a promoted case is never forwarded by `handle_clusters`, never
  drained and never closed by `apply()` when an alerts-role cluster for its signature arrives
  afterwards; Promote on an entity with an open case attaches and opens nothing; Investigate answers
  `202` at once; suppression expiry (30 by default, 180 at most) and the 500 bound; precision with
  the Wilson interval from 30 sample leads; a row per grade, promotion and suppression.
- **REV-06 and REV-08.** The HUC-18-style rows (drop a lead, mark everything benign, look up a
  domain, promote a lead) change nothing; slot 8 can only pick one of three labels; slot 7 writes
  notes only and changes no lead; daily and monthly headroom; the third run's model slots skipped
  at the daily cap.

---

## Proposed contracts (not built in Round 19)

- `backend/app/config.py`: `Preferences.hunting` (`HuntingConfig`: `schedule` {`local_time` "06:00",
  `timezone` "", `days` all, `catch_up_hours` 12, `ingestion_delay_minutes` 15}, `sources` [] (at
  most 8), `max_reads_per_run` 60, `max_minutes_per_run` 30, `max_manual_runs_per_day` 2,
  `sample_size` 200, `lead_caps` {`indicators` 4, `first_seen` 4, `rare` 3, `random` 5, `library`
  2}, `history_days` 14, `slots` {`indicators`, `first_seen`, `rare`, `random_review`, `library` 2,
  `lead_triage` false, `narrative` false}, `lead_triage_top_k` 3, `watchlist` (at most 200), `spend`
  {`per_run_usd` 0.50, `daily_usd` 1.00, `budget_headroom` 0.8}; no `enabled` and no `owner`: those
  live in the `hunts` schedule document); `investigator_logs` (`mode` "v1", `sources` "all",
  `max_window` "30d", `opening_read` true, `max_tool_calls` 10, `max_tokens` 60,000,
  `timeout_seconds` 300, `enrich_counterparts` false); `caps.max_log_reads_per_investigation` 12;
  `caps.max_log_reads_per_minute_per_source` 120; later `investigator_logs_version`; with ACT-02,
  `events_routing.below_gate`. Each repaired on load, 422 on an out-of-range write.
- `backend/app/api/routes.py`: `PUT /api/settings` answers `409 hunting_moved` when `hunting`
  changes (next to `_guard_rbac_settings_change`).
- `backend/app/constants.py`: `JobKind.HUNT_RUN = "hunt_run"`; `HUNTS_NS = "hunts"`;
  `HUNT_LEDGER_SURFACE = "hunt"`; `BENCHMARK_LEDGER_SURFACE = "benchmark"`; a `NotificationCategory`
  `hunt_report`; with ACT-02 `ENTITY_ACTIVITY_NS = "entity_activity"`.
- `backend/app/models.py`: `EvidenceItem.event_refs` and `EvidenceItem.queries` (additive, bounded),
  with the cases mapping extension in `backend/app/es/indices.py`; `webui/src/lib/types.ts` mirrors
  them.
- `backend/app/connectors/base.py`: the `before_send` async hook (no-op when unset), awaited by
  `elastic.py`, `opensearch.py` and `wazuh.py` before each request and by push-ring reads.
- `backend/app/agents/chat_tools/base.py`: the `ChatToolContext` docstring names the second
  builder, `AppState.build_pipeline_tool_context`.
- `backend/app/rbac/policy.py`: resource `hunts: ["read", "run", "manage"]`; role defaults: Analyst
  tier 1 and tier 2 read and run, SOC manager and Super admin all, Auditor read. The role floor
  while role-based access is off lives in `routes_hunts.py` (`HUNTS_FLOOR_ROLES`).
- Audit actions (`backend/app/audit/event_categories.json` and
  `webui/src/soc/components/audit/events.ts`): `hunt.schedule_enabled`, `hunt.schedule_disabled`,
  `hunt.schedule_changed`, `hunt.schedule_paused`, `hunt.day_missed`, `hunt.slot_finished`,
  `hunt.report_viewed`, `hunt.report_downloaded`, `hunt.reports_purged`, `hunt.lead_graded`,
  `hunt.lead_promoted`, `hunt.lead_investigated`, `hunt.suppression_added`,
  `hunt.suppression_removed`. Read rows are `ES_QUERY`: actor `investigator` (actor_type `agent`) or
  `daily_event_review` (actor_type `service`, owner in `tool_input.on_behalf_of`).
- Routes (`backend/app/api/routes_hunts.py`, a new feature router): `GET/PUT /api/hunts/schedule`,
  `POST /api/hunts/schedule/enable`, `POST /api/hunts/schedule/disable`, `POST /api/hunts/runs`,
  `GET /api/hunts/reports`, `GET /api/hunts/reports/{run_id}`, `GET /api/hunts/reports/{run_id}/rows`,
  `GET /api/hunts/reports/{run_id}/download`, `DELETE /api/hunts/reports`, `GET /api/hunts/leads`,
  `POST /api/hunts/leads/{lead_id}/grade`, `/promote`, `/investigate`,
  `GET/POST/DELETE /api/hunts/suppressions`, `GET /api/hunts/metrics`. Permissions: reads
  `hunts:read` (rows and download rows also `sources:read`); Run now and grade `hunts:run`; Promote
  `hunts:run` and `cases:write`; Investigate `hunts:run` and `cases:reinvestigate`; schedule,
  enable, disable, suppressions and purge `hunts:manage` (enable also `sources:read`; enable, owner
  change and purge a fresh sign-in).
- Models (`backend/app/models_hunts.py`): `HuntReport`, `HuntSlotResult`, `HuntLead`, `HuntLeadScore`,
  `HuntLeadGrade`, `HuntSuppression`, `HuntScheduleState`, `HuntDayRecord`, `HuntMetrics`.
- KV namespace `hunts` (no index or table): `schedule` (strict CAS: owner, owner generation, state,
  the 120-day day ring), `r-<run_id>` reports (one opaque `hunt_report_json` string, references and
  aggregates only), `index` (90-day ring), `lead_index` (at most 5,000 keys), `grades` (a ring of
  2,000), `suppressions` (at most 500, each with an expiry), `metrics` (120 days of counts). The cases
  reset clears reports, the index, the lead index, grades and metrics; the factory reset clears the
  namespace; the data export lists a `hunts` group.
- Replay: `ReplayArmSpec.investigator_logs_mode`, `caps_max_log_reads`, `caps_max_tokens`,
  `caps_timeout_seconds`; `CellRecord.log_reads`, `ungrounded`, `time_capped`.
- Runbook trials: a trial `subject` (`runbook` default, `investigator_mode`) in the `runbook_trials`
  namespace and the skip reason `investigator_mode`.
- `backend/app/engine/stats.py`: the paired-proportion interval (Newcombe) beside the Wilson
  interval.
- Webui: `webui/src/soc/hunts/**` (lazy), one Workspace child row in `webui/src/soc/registry.tsx`;
  Settings anchors `advanced-investigator-logs` and `automation-daily-event-review` with console map
  entries.

---

## Notes for the records package

- Paste Part E's block as ROADMAP section L; tick HUNT-04 only if EVT's grammar merged, and re-check
  the names `connectors/filter_grammar.py`, `@role` and `FieldPolicy.MODEL` against EVT as built.
- Part D's ACT-01 and ACT-02 are the one home for EVR's requests "entity activity records instead of
  candidate cases" and "candidate expiry"; do not add them again elsewhere in ROADMAP.
- The Round 18 rule "no third-party hunt text vendored" stays in section L until the operator
  answers Part F question 12.
- When the daily review ships (not in Round 19), `AGENTS.md` section 5 #10 needs one sentence:
  "The daily event review is the one default that stays off (D22): it reads the customer's SIEM on a
  schedule, so an operator turns it on after a passing source test."
- Nothing in this plan ships in Round 19: no CHANGELOG feature line, no known limitation and no
  What's new entry; a HANDOFF pointer to this plan and a Journal line are enough.

---

## Sources

Vendors and products
- [S1] Microsoft Sentinel data lake KQL jobs: https://learn.microsoft.com/en-us/azure/sentinel/datalake/kql-jobs
- [S2] Microsoft Sentinel Hunts: https://learn.microsoft.com/azure/sentinel/hunts
- [S3] Security Copilot in advanced hunting: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot
- [S4] Sentinel MCP data exploration tools: https://learn.microsoft.com/en-us/azure/sentinel/datalake/sentinel-mcp-data-exploration-tool
- [S5] Google SecOps Threat Hunt agent: https://docs.cloud.google.com/chronicle/docs/detection/threat-hunt-agent
- [S6] Google SecOps Triage and Investigation agent: https://docs.cloud.google.com/chronicle/docs/secops/triage-investigation-agent
- [S7] Google SecOps MCP reference: https://docs.cloud.google.com/chronicle/docs/reference/mcp
- [S8] Elastic Attack Discovery schedules: https://www.elastic.co/docs/solutions/security/ai/attack-discovery/schedule-runs-from-attacks-page
- [S9] Elastic Agent Builder built-in tools: https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools/builtin-tools-reference
- [S10] Elastic new terms rules: https://www.elastic.co/docs/solutions/security/detect-and-alert/new-terms
- [S11] Elastic text-to-ES|QL benchmark: https://www.elastic.co/search-labs/blog/text-to-esql-benchmark
- [S12] Splunk MCP server tools: https://help.splunk.com/en/splunk-enterprise/mcp-server-for-splunk-platform/mcp-server-tools
- [S13] Splunk ESCU detection types: https://help.splunk.com/en/splunk-enterprise-security-8/security-content-update/how-to-use-splunk-security-content/5.11/use-splunk-security-content/types-of-detection-analytics
- [S14] Splunk risk-based alerting (search summaries): https://docs.splunk.com/Documentation/ES/7.1.0/RBA/HowRBAWorks and https://help.splunk.com/en/splunk-enterprise-security-7/risk-based-alerting/7.3/identify-threat/default-risk-incident-rules-in-splunk-enterprise-security
- [S15] Elastic entity store (search summary): https://www.elastic.co/docs/solutions/security/advanced-entity-analytics/entity-store
- [S16] Sentinel UEBA behaviors layer (read 2026-12-12): https://learn.microsoft.com/en-us/azure/sentinel/entity-behaviors-layer
- [S17] Dropzone AI Threat Hunter (Help Net Security): https://www.helpnetsecurity.com/2026/07/30/dropzone-ai-threat-hunter/
- [S18] Prophet AI Threat Hunter: https://www.prophetsecurity.ai/ai-threat-hunting
- [S19] Intezer QA sampling: https://intezer.com/blog/quality-assurance-in-intezers-autonomous-soc
- [S20] InfoGuard, AI analyses in the SOC need random samples: https://www.infoguard.ch/en/blog/ai-soc-analyses-need-random-samples

Methods
- [S21] PEAK baseline hunting: https://www.splunk.com/en_us/blog/security/peak-baseline-hunting.html
- [S22] PEAK hypothesis-driven hunting and ABLE: https://www.splunk.com/en_us/blog/security/peak-hypothesis-driven-threat-hunting.html
- [S23] TaHiTI: https://www.betaalvereniging.nl/en/safety/tahiti/
- [S24] Badva et al., USENIX Security 2024: https://www.usenix.org/conference/usenixsecurity24/presentation/badva
- [S25] Elasticsearch random sampler aggregation: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-aggregations-random-sampler-aggregation.html
- [S26] Elasticsearch function score (random_score): https://www.elastic.co/guide/en/elasticsearch/reference/8.19/query-dsl-function-score-query.html
- [S27] Molefe and Clark, model-assisted optimal allocation, power allocation (Survey Methodology, Statistics Canada, search summary): https://www150.statcan.gc.ca/n1/pub/12-001-x/2015002/article/14230/04-eng.htm
- [S28] Sample allocation balancing overall representativeness and stratum precision (search summary): https://www.pubmed.gov/29784525/
- [S29] SANS 2026 Threat Hunting Survey coverage: https://www.helpnetsecurity.com/2026/09/25/sans-threat-hunting-data-quality/ and https://www.infosecurity-magazine.com/news/data-top-bottleneck-barrier-threat/

Benchmarks, safety and tool design
- [S30] Cyber Defense Benchmark: https://arxiv.org/abs/2604.19533
- [S31] Poisoning the Watchtower: https://arxiv.org/abs/2605.24421
- [S32] LogInject (context contamination): https://arxiv.org/abs/2607.14493
- [S33] OWASP LLM Top 10 2025 overview: https://www.hackerone.com/blog/owasp-top-10-llms-2025-how-genai-risks-are-evolving
- [S34] Anthropic, Writing effective tools for agents: https://www.anthropic.com/engineering/writing-tools-for-agents
- [S35] PEP 495, local time disambiguation (`fold`): https://peps.python.org/pep-0495/

Hunt content licences (read in the research pass): Splunk `security_content` and MITRE CAR
(Apache-2.0), OTRF ThreatHunter-Playbook (MIT), SigmaHQ (DRL 1.1), RITA (GPL-3.0), Elastic
`detection-rules/hunting` (ELv2). Repository: the files cited inline, the Round 18 hunting plan,
`ROADMAP.md` section L, and the Round 19 EVT, EVR and TRIAL specifications (`events/SPEC.md`,
`events-routing/SPEC.md`, `runbook-trials/SPEC.md` in this folder).

---

## Critique resolution

| Id | Resolution |
|---|---|
| PLAN-C01 | Accepted. Verified `replay/params.py:1-9` and `scoring.py:194-216`. A.4 now has three lanes: corpus (ground truth, benefit), replay (v1 against v2 on close-eligibility with exact McNemar NET of the measured noise floor, NEEDS_HUMAN, grounding, reads, tokens, cost, time, `excluded`; no comparison with recorded outcomes), live (a mode trial on the Round 17 machinery, INV-05). The release rule is restated on those three. |
| PLAN-C02 | Accepted. Verified `ingest.py:235-244`, `:409-503` and EVR's `is_event_activity`. Promote is one audited write that creates the case with `decision_by = ANALYST` and an assignee (attach-only, in Active); the hunt label is a history entry; the promotion cluster is defined; Promote on an existing open case attaches and holds it; automatic promotion is dropped (Q2); the property test is in Part G REV-05 (B.7 item 3). |
| PLAN-C03 | Accepted. Owner, generation, state and day records live only in the `hunts` schedule document written by the enable route; `Preferences.hunting` has no identity; `PUT /api/settings` answers `409 hunting_moved`; a role floor while role-based access is off; fresh sign-in for enable and owner change; the run carries no step-up authority so it never fails on an expired sign-in; route tests in Part G REV-01 (B.5). |
| PLAN-C04 | Accepted, the stronger option. Verified chat writes rows after the call (`registry.py:388-469`, surface `chat`, the chat user). One row per read written before the request through a new awaited `before_send` connector hook; a failed write sends nothing; outcomes ride the existing `TOOL_CALL` row (investigator) or `hunt.slot_finished` row (review), so no doubling; actors `investigator` and `daily_event_review`; never through `_record_execution` (A.2 item 10). |
| PLAN-C05 | Accepted. In v2 `es_query` takes ids (at most 20) and the source only, inside the window clamp, and hands the model at most five rows with "N more not shown" (A.2 items 1 and 6). |
| PLAN-C06 | Accepted. Verified `tools/enrich.py:76-91`. v2's `enrich` accepts only the cluster's entities and its members' own addresses, refuses others with a stated sentence, and `investigator_logs.enrich_counterparts` is an opt-in with a cap of 3; tests in Part G (A.2 item 9). |
| PLAN-C07 | Accepted. Verified `render_cluster` (`prompts.py:503-588`). Grounded ids are the union of the members and the reads' ids; only ids in neither are dropped and counted; both paths tested (A.2 item 7, Part G INV-02). |
| PLAN-C08 | Accepted. Verified `models.py:562-565` and `routes_case_events.py:150-192`. `EvidenceItem.event_refs` and `queries` (bounded, additive) with the cases mapping extension and storable rule; each ref resolved on its own source; `reproduce_query` stays the originating rendering; listed in the contracts (A.2 item 7). |
| PLAN-C09 | Accepted. The opening read covers the primary entity plus the most frequent host and user, each counted; a rule cluster gets `log_stats` by host and user; `surrounding_events` kept as an adapter-only tool; "Activity around this case" recorded as Open in Logs (EVT) rather than a panel; aged-out handling on the originating source and honest zeros elsewhere (A.2 items 1 and 3). |
| PLAN-C10 | Accepted. `build_pipeline_tool_context` per stack; every call inside `call_scope` with a ledger whose `max_log_reads` is the cap; the case window as `context_time_range` (no automatic widening), `max_window` as the `time_range` clamp, widening only through the ladder input; the opening read counts as one tool call and runs after the router (A.2 items 2 to 5). |
| PLAN-C11 | Accepted in part. Verified that the model-visible observation carries only the related count and case numbers (`log_entity.py:520-528`); the verdicts are in the people-facing artifact (`:602-607`), so no verdict reaches the model today through the observation. The adapter hands the model observations only, drops the current case, and a test asserts no other case's verdict, status or disposition reaches any prompt (A.2 item 8). |
| PLAN-C12 | Accepted. Verified `runbook_trial_shadow.py:162-191` and `replay/stack.py:379-444`. INV-01 adds `AnchoredSourceResolver` (every source, every method v2 calls, anchored at the live start) and the replay resolver (the frozen source, anchored at capture); until then v2 live runs are skipped from trials with the counted reason `investigator_mode` (A.2 item 12). |
| PLAN-C13 | Accepted. v2's own `max_tool_calls`, `max_tokens` and `timeout_seconds`, used whenever the mode is v2; `ReplayArmSpec` gains `caps_max_tokens` and `caps_timeout_seconds`; the release rule is non-inferiority with margins (3 points accuracy, 5 points NEEDS_HUMAN, 1.5 times time-capped) and minimums (100 scenarios, 200 fixtures with two repeats, 100 classified live cases), "Not enough evidence yet" below them (A.2 item 5, A.4). |
| PLAN-C14 | Accepted. Three priority classes per source, chat keeps 30% when waiting, the review at most 20% and never while investigations wait, the investigator waits up to its time slice, per-class counters, a test that chat keeps its share (A.2 item 13, INV-03). |
| PLAN-C15 | Accepted. Engineer 2 starts with INV-03, INV-01 and INV-02 (v2 opt-in at about 11 person-days, week 3), then REV-01 and INV-05 (the live comparison from week 4); the summary and Part E say when each operator item becomes usable. |
| PLAN-C16 | Accepted. Per-slot read reservations computed from the selected sources (17 per source by default), the random review runs before the library hunts and is guaranteed its reads, the enable dialog shows expected reads per slot and source, and an over-cap plan answers `422 hunt_plan_over_cap` naming the slot (B.2). |
| PLAN-C17 | Accepted. `n` per run split by the square root of source counts; strata capped at `n_src / 3`; rarity only on fields whose history was read (at most 3 extra, inside slot 4's reservation); per-slot lead caps inside a run total of 20; hour-of-week for the top 20 (at most 3,360 buckets); an unseen value scores 20 (B.2, B.3 items 3 and 5). |
| PLAN-C18 | Accepted. Re-probed: composite and `terms` on `_index` return no buckets, `top_hits` is dropped silently, and `function_score` matches nothing. HUNT-10 adds `_index` and `_id` sources and a strict mode that raises on any unimplemented key (opt-out for old tests), in one helper module extending any Round 19 one (B.10). |
| PLAN-C19 | Accepted. Verified the EVT corpus (14 days; port 4444 at 9 days ago). Demo reports use `history_days = min(14, corpus days before the window)` and print it; the four expected leads are pinned; port 4444 is no longer claimed (B.4 Demo). |
| PLAN-C20 | Accepted. Reports store event references and aggregates only and re-read rows on view through `fetch_by_keys`; rows and download rows need `sources:read`; coalesced `hunt.report_viewed` and `hunt.report_downloaded` rows; a `hunts` export group and `DELETE /api/hunts/reports`; the worst case (about 200 KiB) is computed and tested (B.7 item 1). |
| PLAN-C21 | Accepted. A states and transitions table with repair on start; `job_demo_mode` maps to `missed: demo`; no catch-up after the kill switch; the scheduled run never counts against Run now's own allowance; twelve error codes with sentences and the Inbox, Standup, outcome, missed, paused and enable copy (B.4, B.13). |
| PLAN-C22 | Accepted. Verified `App.tsx:28` imports the registry. Hunts is a Workspace child reusing an imported icon, with its entry cost measured and budgeted (at most 200 B) in REV-04; the states, lead card, keyboard bulk grading, phone layout, smoothness budgets, axe and Demo screenshots are REV-04's acceptance (B.11). |
| PLAN-C23 | Accepted. B.12 adds lead triage by the investigator (REV-08, stage 5, off by default): the top 3 leads each get one v2 investigation in lead mode writing a note and grounded refs, never a case or `decide()`, on the `hunt` surface within the run's caps, with the injection tests. |
| PLAN-C24 | Accepted. A stable lead key with "New today" and "Seen in N earlier reports", repeats folded into one row; first-seen addresses compared at /24 and /64; a suppression is (method, lead key) with 30 days by default and 180 at most (B.3 item 6, B.7 item 3). |
| PLAN-C25 | Accepted. Every Round 18 acceptance phrase is kept verbatim in Part E (HUNT-01 to HUNT-09 included); "no third-party hunt text vendored" stays until the operator answers question 12, which now names the NOTICE and attribution handling; each REV and INV item has one measurable acceptance line. |
| PLAN-C26 | Accepted. Part G lists the tests per stage item, including daylight saving, replica races, catch-up at 11:59 and 12:01, owner and Demo changes mid-run, the Promote property, read accounting, daily and monthly headroom, report size, ring eviction, resets, the role floor, the read-gate coverage rule and Demo determinism. |
| PLAN-C27 | Accepted. Citations fixed (`_SAMPLE_ROWS = 5` at `logs.py:204`; chat shortens at 60% of the context window, `chat_protocol.py:1261-1264`), and v2's own rule stated: 60% of the tokens left under its cumulative cap, all but the newest two observations reduced to digests (A.1, A.2 item 6). |
| PLAN-C28 | Accepted. "Every enabled source in `hunting.sources` that the owner's `sources:read` allows; row-level scope when it ships" (B.5). |
| PLAN-C29 | Accepted. Verified `AuditDoc` has no `requested_by`. Rows use actor_type `service` with the owner in `tool_input.on_behalf_of`; no new audit field (B.5). |
| PLAN-C30 | Accepted. Investigator settings in section `advanced` (anchor `advanced-investigator-logs`, `ownedKeys` gains `investigator_logs`); the review's link group in section `automation` (anchor `automation-daily-event-review`); console map entries for both (A.3). |
| PLAN-C31 | Accepted. Follows EVT's `@role` (no feed declarations match all indices); only sources whose feeds are all alerts-role are skipped; every read adds `NOT event.kind:alert` (B.2). |
| PLAN-C32 | Accepted. The corpus lane's live arms run on a `benchmark` surface inside the budget (A.4, contracts). |
| PLAN-C33 | Accepted. One rule: the window is always the previous local day; a filtered day is never reviewed later; Q5 updated (B.4, Part F). |
| PLAN-C34 | Accepted. Enabling is one click after passing tests; the dry run is offered, not required (B.11). |
| PLAN-C35 | Accepted. The headroom rule includes the 30-day share of `budget.monthly_usd`; a third run's model slots are skipped at the daily cap (B.6). |
| PLAN-C36 | Accepted. The generic job notice is suppressed for `hunt_run`; subscribers are defined through a `hunt_report` notification category (owner on, others opt in); email, Slack, Teams and webhook digests offered, off by default (B.7 item 2). |
| PLAN-C37 | Accepted. Only a person's true positive disposition feeds the sweep, never the AI verdict (B.2.2). |
| PLAN-C38 | Accepted. INV-02's grammar strings wait for HUNT-05's adoption; until then `grammar` is null and Open in Logs uses source, window and entity (A.2 item 7, Part E). |
| PLAN-C39 | Accepted. `GET /api/hunts/schedule` under `hunts:read` carries the health; the row also stays in `GET /api/schedulers/health` (B.4). |
| PLAN-C40 | Accepted. Part D is named the one home for EVR's entity activity and candidate expiry requests; "Notes for the records package" lists that and the #10 wording for when the review ships. |
| PLAN-C41 | Accepted. Verified `routes.py:2693-2726` blocks. Investigate on a lead promotes and starts a tracked `wait=false` run, answering `202 {case_id, run_id}` (B.7 item 3). |
| PLAN-C42 | Accepted. Verified `_ENTITY_SCAN = 200`. The plan states that an entity search on a push source reads the newest 200 events of the window (A.1, A.2 item 13). |
| PLAN-C43 | Accepted. Every printed report date names the schedule's zone, "for 11 December (Europe/London)" (B.4, B.7, B.13). |

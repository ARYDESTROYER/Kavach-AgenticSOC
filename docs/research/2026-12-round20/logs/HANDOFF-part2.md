# LOGS part 1: hand-off to part 2

Part 1 (steps A and B, branch `r20/logs` from `45b39b56`) builds everything a live or trial
investigation does (SPEC section 8, part 1). Step A's as-built notes are in `STEP-A.md` (record
kinds, the source read limiter, the send seam, chat's reads audited before the send, the folding
of pre-send rows); this file adds step B (the investigator) and states what part 2 builds.
`decide()`, `engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py` are untouched
(N1 pins their SHA-256 values; `git diff 45b39b56` over the four is empty).

## 1. What exists after step B

### 1.1 The v2 adapter (`backend/app/agents/investigator_logs.py`, SPEC 4.10)

- `LogAccessOptions` (frozen dataclass): `cap`, `max_window="30d"`, `opening="case"`
  (`"case" | "entity_only" | "off"`), `opening_entities=()`, `sources="all"`,
  `enrich_counterparts=False`, `surface=""`, `actor="investigator"`, `actor_type="agent"`,
  `on_behalf_of=None`, `read_class="investigation"`. `options_for(prefs, *, surface,
  read_class=None)` builds one from `investigator_logs` and `caps`.
- Factories (LOGS-D24), bound at construction and never reading `demo_active` at call time:
  `tenant_log_tool_context_factory(state)` (the tenant's `prefs.sources`,
  `es_client_for_source`, the real case store and ingest service; the legacy single-source primary
  `state.log_source` when no source is configured, LOGS-D29), `demo_log_tool_context_factory(stack)`
  (one `DemoStack`: its overlay rows, its source connectors, its case store) and
  `query_source_log_tool_context_factory(query_source, cases)` (one query source, for stacks that
  have only that). `AppState.tenant_log_tool_context` builds the tenant factory once; the live
  pipeline, the real trial environment and HUNT use it. Each returns a `ChatToolContext` with the
  eligible targets first by origin, `read_timeouts`, no audit handle and no enrichment handle.
- `build_log_access_run(factory, cluster, prefs, *, case_id, audit, options, budget) ->
  LogAccessRun`. A run holds the context, a `TaintLedger(max_log_reads=cap)`, the read records,
  the refs, the ungrounded count and the fail-safe record. Its tools (`run.tools(enrich=...)`):
  `investigate_entity`, `log_stats`, `search_logs`, `log_fields` (the chat tools behind the
  adapter, keys checked against `tool_keys(tool)`: the SPEC 4.10 table, where the shared filters of
  `search_logs` and `log_stats`, `filter_keys()`, and their schemas are read from
  `ADAPTER_PASSTHROUGH_KEYS` at call time, so HUNT's one line admits and forwards `where`),
  `es_query` (ids mode: member ids and refs already seen), `surrounding_events` (`ref`,
  `minutes`) and `enrich` behind the allowlist (LOGS-D13).
- Windows: the case window (first seen minus 1 hour to last seen plus 15 minutes, clamped to
  `max_window`), `widen` of `24h`, `7d` or `30d` with a `widen_reason`
  (`no_activity_in_window`, `need_baseline`, `need_first_seen_history`, `other`) and an optional
  note; no automatic widening; a read starting before `max_window` is refused before any claim.
- The opening read (5.3): one `TOOL_CALL` row `tool_name: "opening_read"`, at most half the cap,
  three passes (the primary entity across sources, then host and user on their first source, then
  their next sources); a rule-grouped cluster gets one `log_stats` per source; `entity_only` takes
  `opening_entities` as primary entities in turn.
- Deadlines (C14): `run.call_deadline()` is the smaller of the case budget's time left less 5 s and
  `chat_agent.tool_timeout_s`; `read_timeouts_for(deadline)` gives the context's
  `(min(8, left - 2), left - 2)`; every read runs under `read_class_scope(read_class,
  deadline=...)` and the before-send callback.
- Observations (6,000 characters), the opening read block (2,500 characters per entry) and the
  digest rule (`digest_needed(messages, *, tokens_used, max_tokens)` over `PROMPT_DIGEST_TOKENS`
  or 60% of the tokens left; all but the newest two observations and the opening read become
  digests that keep their refs).
- Grounding (5.7, LOGS-D10, LOGS-D30): `run.ground(verdict, cluster)` keeps member ids
  (`cited: "member"`), sample refs `Rn.m` (`cited: "sample"`, the native id in `event_ids`) and read
  refs `Rn` (`read_refs`, and up to 10 rows the model did not see, newest first, as `cited:
  "read"`, never in `event_ids`); drops anything else and counts it; fills `queries` (at most 4,
  `grammar` from `engine.hunt_grammar.grammar_text` of the read's `where` text when that module is
  present, else null) and the legacy `query`; sets `reproduce_query` from the cited read with most refs on the origin source, else
  `entity_kql`; when dropped citations are at least as many as kept ones on a verdict that cited
  anything, the verdict becomes `NEEDS_HUMAN` at 0.0 with `FAIL_SAFE_ACTION` and `run.fail_safe`
  records the model's verdict (the case manager's `decide()` is not touched).

### 1.2 The investigator, graph and pipeline (5.2)

- `Investigator.investigate(..., logs=None)`: with a run, whatever `investigator_logs.mode` says,
  the registry is the run's tools plus `rag_retrieve`, the system prompt carries the v2 schema line
  and "## Reading the logs", the opening read is appended to the first user message under
  `OPENING_HEADING`, `max_steps` is `budget.max_tool_calls + 3`, the digest rule runs before each
  call, and the `VERDICT` row's `tool_input` gains `ungrounded`, `reads_used` and
  `grounding_fail_safe`. Without a run (v1), `es_query` runs through `run_v1_es_query` (one
  `read_scope` on its source under class `investigation`, one pre-send row per read with `read_id`
  `R1`, `R2`, ...; a query source that cannot announce gets the same row written by the
  investigator before the call), and the `TOOL_CALL` row gains `log_reads`.
- `graph.run_investigation(..., logs=None)`; `pipeline.effective_caps(prefs)` (=
  `prefs.investigation_caps()`) at every reader: the case budget, the outer time cap, the registry
  time cap and `max_steps`; `Pipeline(log_tool_context=..., simulated_source_ids=...)`,
  `pipeline.log_read_class`; `_log_access_run` builds the v2 run (a failure logs a warning and the
  run uses v1's tools under the v2 caps).
- Prompts (LOGS-D4): `render_cluster(..., simulated_source_ids=)` adds `- origin:` and
  `- record_kinds:` and a `record_kind` key per sample event; `INVESTIGATOR_KIND_SENTENCE`;
  `INVESTIGATOR_V1_SCHEMA_LINE`, `INVESTIGATOR_V2_SCHEMA_LINE`, `INVESTIGATOR_V2_LOG_SECTION`,
  `LogAccessPrompt`, `build_investigator_system(tool_defs, persona_addendum="", *, log_access=None)`.
- The formatter's draft leaves out `event_refs`, `queries` and `read_refs` (grounding fills them
  after the formatter), so v1's formatter input is as at `92ace0fe`.

### 1.3 Trials, replay and the Demo (5.9, 5.10, 5.13)

- `TrialSnapshot.investigator_mode` (the live run's mode); the trial stack runs in it
  (`_with_mode`), reads through the environment's factory wrapped by
  `anchored_log_tool_context(factory, anchor)` (`AnchoredConnector`: relative windows anchored at
  the live run's start) under the `review` class; `TrialEnv.log_tool_context` (real env: the
  tenant factory; Demo env: the Demo stack's); the worker's bound is `_trial_timeout(stack.prefs)`
  plus 30 s. `ShadowAuditLogger` writes one durable `runbook.trial_shadow_read` row before each
  read (`MAX_READ_ROWS` 100, then `TRIAL_READ_BOUND`).
- Replay is pinned to v1 (`replay_prefs`), and its log source is unmetered.
- The Demo sandbox forces v2; `DemoMockProvider` plays the v2 investigator (5.13);
  `DemoStack.overlay_rows()` and `DemoStack.source_connector(source_id)`; the Demo health rows
  carry `read_limiter` like the real rows.
- The Demo chat planner asks for `record_kind` when a question names alerts or event logs, counts
  in "alerts", "event log entries" or "records", and says the kinds of a mixed answer.

### 1.4 Measurement

`scripts/measure_investigator_tokens.py` and `MEASURE.md`: median 87,222 and p95 88,283 cumulative
tokens on the worst-case planner, so the shipped `max_tokens` of 120,000 holds by LOGS-D17's rule.

## 2. Wire shapes (captured from the seeded Demo, 2026-12-16)

Captured by a Reinvestigate of CASE-000005 (entity user `dsingh`, origin `demo-qradar`) on the
seeded Demo; values shortened only where marked.

### 2.1 A pre-send row (`ES_QUERY`, one per source a read is sent to)

```json
{
 "actor": "investigator",
 "actor_type": "agent",
 "action_type": "es_query",
 "surface": "automated_scan",
 "case_id": "demo-00000539-0036",
 "source_id": "demo-elastic",
 "tool_name": "investigate_entity",
 "query_text": "(user.name : \"dsingh\" or user.target.name : \"dsingh\" or related.user : \"dsingh\")",
 "tool_input": {
  "read_id": "R2",
  "status": "sent",
  "read_class": "investigation",
  "window_from": "2026-12-04T05:16:38.734000+00:00",
  "window_to": "2026-12-04T06:33:01.876000+00:00",
  "window_label": "case window",
  "widen": null,
  "widen_reason": null,
  "widen_note": null,
  "record_kind": "any",
  "entity": {"kind": "user", "value": "dsingh"}
 },
 "outcome": "unknown",
 "result_summary": "investigator read R2 sent to Elasticsearch (ECS logs)",
 "event_label": "Log query",
 "category": "agent"
}
```

A rendering over the limit is stored as `query_too_long: true` with no `query_text`. In lead mode
the row also carries `on_behalf_of`, and `actor` and `actor_type` are the options'. A v1 read's row
has `tool_name: "es_query"`, `window_from`/`window_to` as given (`now-24h`, `now`) and
`window_label: "last 24 hours"`; a query source that cannot announce adds
`tool_input.model_input` (the model's input) and no `query_text`.

### 2.2 The opening read's own `TOOL_CALL` row (`log_reads`, shortened to three of six)

```json
{
 "actor": "investigator",
 "action_type": "tool_call",
 "tool_name": "opening_read",
 "tool_input": {
  "log_reads": [
   {"read_id": "R1", "source_id": "demo-qradar", "status": "ok", "reason": "", "hits": 7, "exact": true,
    "ms": 4, "record_kinds": {"event": 7}},
   {"read_id": "R2", "source_id": "demo-elastic", "status": "ok", "reason": "", "hits": 0, "exact": true,
    "ms": 577, "record_kinds": null},
   {"read_id": "R6", "source_id": "demo-qradar", "status": "ok", "reason": "", "hits": 7, "exact": true,
    "ms": 2, "record_kinds": {"event": 7}}
  ],
  "window": {"from": "2026-12-04T05:16:38.734000+00:00", "to": "2026-12-04T06:33:01.876000+00:00",
             "label": "case window"}
 },
 "outcome": "success",
 "tool_output_summary": "opening read: 6 read(s) over 5 source(s), 6 of 12 reads used"
}
```

### 2.3 A tool call's `TOOL_CALL` row (one per call; a fan-out names the read once per source)

```json
{
 "action_type": "tool_call",
 "tool_name": "search_logs",
 "tool_input": {
  "entity": "dsingh",
  "record_kind": "event",
  "size": 5,
  "entity_kind": "user",
  "log_reads": [
   {"read_id": "R7", "source_id": "demo-qradar", "status": "ok", "reason": "", "hits": 7, "exact": true,
    "ms": 31, "record_kinds": {"event": 5}},
   {"read_id": "R7", "source_id": "demo-wazuh", "status": "ok", "reason": "", "hits": 0, "exact": true,
    "ms": 31, "record_kinds": null}
  ]
 },
 "outcome": "success",
 "tool_output_summary": "R7: 7 events matched the user across 6 of 6 sources (4 Dec 2026 05:16 \u2013 4 Dec 2026 06:33); showing the newest 5"
}
```

(`\u2013` in `tool_output_summary` is the existing chat time-range formatter's range mark, shown
escaped as the JSON carries it.) `status` is one of `ok`, `timeout`, `error`, `busy`, `not_searchable`,
`refused`, `audit_failed`; `record_kinds` counts the rows read (`null` when nothing matched). At
most 100 entries per row.

### 2.4 The `VERDICT` row's additions

```json
{"reasoning": "...", "ungrounded": 0, "reads_used": 12, "grounding_fail_safe": null}
```

With the fail-safe: `"grounding_fail_safe": {"model_verdict": "FALSE_POSITIVE",
"model_confidence": 0.95, "kept": 0, "dropped": 2}`.

### 2.5 A stored finding (`Case.evidence[]`)

```json
{
 "summary": "The same account signed in from two countries less than an hour apart. ...",
 "event_ids": ["demo-hist-36-0"],
 "query": "{\"ids\": [], \"size\": 5, \"sort_desc\": true, \"time_from\": \"2026-12-04T05:16:38.734000+00:00\", \"time_to\": \"2026-12-04T06:33:01.876000+00:00\", \"timeout_ms\": 7000}",
 "event_refs": [
  {"source_id": "demo-qradar", "index": "demo-qradar-native", "id": "demo-hist-36-0", "cited": "member",
   "read_ref": null}
 ],
 "queries": [],
 "read_refs": ["R7"]
}
```

A sample ref adds `{"cited": "sample", "read_ref": "R4.1"}` and its native id to `event_ids`; a read
ref with unseen rows adds up to 10 `{"cited": "read", "read_ref": "R4"}` (its newest rows the model
was not shown) and one `queries` entry per source that held a cited row: `{"source_id",
"source_name", "language": "kql" | "ring" | "other", "query", "grammar"}`; `grammar` stays null until
HUNT-05 adds `where` (then `engine.hunt_grammar.grammar_text(<the read's where text>)`, left out when
it raises or is over 2,000 characters). On a Demo simulator the legacy `query` is the simulator's announced
structured query (language `other`).

### 2.6 Settings (`GET /api/settings`, `prefs`)

```json
{
 "investigator_logs": {"mode": "v1", "sources": "all", "max_window": "30d", "opening_read": true,
                       "max_tool_calls": 8, "max_tokens": 120000, "timeout_seconds": 300,
                       "enrich_counterparts": false, "mode_version": 0},
 "caps": {"max_tool_calls": 8, "max_tokens": 20000, "timeout_seconds": 120,
          "max_log_reads_per_investigation": 12, "max_log_reads_per_minute_per_source": 120}
}
```

The stored mode stays the person's (Demo forces v2 in its sandbox only).

### 2.7 A source's read limiter (`GET /api/sources/health`, each row's `read_limiter`)

```json
{"granted": {"chat": 1, "investigation": 1, "review": 0},
 "waited": {"chat": 0, "investigation": 0, "review": 0},
 "refused": {"chat": 0, "investigation": 0, "review": 0},
 "capacity": 40, "window_minutes": 60, "process_local": true}
```

### 2.8 A trial's durable read row (`runbook.trial_shadow_read`, no case id)

```json
{"action_type": "es_query", "surface": "runbook_trial", "actor": "runbook_trial", "actor_type": "agent",
 "action": "runbook.trial_shadow_read", "outcome": "unknown", "case_id": null, "source_id": "s1",
 "tool_name": "search_logs", "target": {"type": "runbook", "id": "op-trial", "label": "op-trial"},
 "tool_input": {"trial_id": "rt-1", "record_id": "rec-1", "read_id": "R1", "query_sha": "<16 hex>",
                "window_from": "...", "window_to": "...", "read_class": "review"},
 "result_summary": "runbook trial read record=rec-1 read=R1"}
```

Its event label is "Trial investigation read" (both audit catalogues).

## 3. Sentences (the model and people read them)

No new HTTP route or error code in part 1. The words the adapter and the reads use:

| Where | Sentence |
|---|---|
| A source that cannot be audited before each read | Not read: this source cannot be audited before each read, so investigations do not read it. |
| `sources: origin` | Not read: investigations are set to read only the case's own source. |
| A one-source stack | Only the case's own source can be read on this stack. |
| The opening read's limit | Not read: opening read limit |
| The read cap | The read limit for this investigation is reached ({cap} reads). Conclude from what you have. |
| A fan-out over too many sources | Not read: this call would read {n} sources and {left} reads are left. Name one source with source_id. |
| `widen` without a reason | Invalid input: widen needs widen_reason (no_activity_in_window, need_baseline, need_first_seen_history or other). |
| A widen not wider than the case window | Not widened: the case window already covers {span}. |
| Before `max_window` | This read would start before the {limit} limit for investigations. Conclude from what you have. |
| The origin's events aged out | aged out: the case's own events are no longer in this source |
| Widening an aged-out origin | Not widened: the case's own events have aged out of this source. |
| Time nearly up | Not read: the investigation's time is nearly up. |
| `es_query` on an unseen id | Not read: es_query reads only events this investigation has already seen (a member event id or a ref such as R2.3). |
| A ring that dropped the event | Not read: this source keeps only its newest events in memory, and this event is no longer among them. |
| `surrounding_events` with no host | This event names no host, so there are no surrounding events to read. |
| `enrich` outside the allowlist | Not looked up: this value came from a log read, so it is not sent to a third-party service. |
| A digested observation | shortened to save tokens; the refs stay citable |
| The fail-safe's recommended action | The cited evidence could not be verified, so a person should review this case. |
| The audit store refused the pre-send row | Not read: the audit log could not be written. |
| A trial's 101st read | Not read: the trial's audit bound is reached. |
| The limiter refused | Not read: the source is busy. |
| A chat read refused before its send (its end row) | not read: the source was busy / not read: the audit log could not be written |
| No kind on a source's feeds | this source's feeds declare no role, so its alerts and events cannot be told apart |
| A source without the kind | this source has no alert feed / this source has no event feed |
| A pre-send row with no outcome | Read sent; no outcome recorded |

## 4. Deviations, with reasons

Step A's are in `STEP-A.md` section 2. Step B's:

Deviations 1 and 2 await an orchestrator ruling (review finding LOGS1-R9); part 1 leaves both as
they are.

1. **Demo pin (5.13): no `event_ref` on another source.** No seeded case's entity, host or user
   appears on a second Demo source inside its case window (checked over all 80 seeded cases), so
   the v2 Demo run's evidence references stay on the case's own source. Pinned instead: the opening
   read reaches at least two Demo sources, `search_logs` filtered to events has hits, the verdicts
   and confidences equal those at `92ace0fe` (seeded list SHA-256 and four Reinvestigates). Making
   it hold needs cross-source telemetry in the Demo data, which moves Demo figures many tests pin;
   left for an orchestrator decision.
2. **Demo "how many alerts did X trigger".** The Demo planner answers through its indicator hunt
   (`search_logs` with `record_kind: "alert"`), not `log_stats` as 5.12 says for the model; the
   kind and the words are right (A6 pins them).
3. **A v2 context that cannot be built** (a factory error) logs a warning and the run uses v1's
   tools under the v2 caps, rather than failing the investigation.
4. **A trial's read bound** surfaces as `audit_failed` on the read's outcome (the bound raises
   `AuditWriteFailed` with its own sentence), so nothing is sent.
5. **Widening an aged-out origin** is refused when the call names the origin with `source_id`; a
   widened fan-out still reads the other sources and lists the origin as aged out.
6. **The formatter's draft** leaves out the evidence references (LOGS-D4: v1's formatter input is
   unchanged; grounding fills them after the formatter in v2).
7. **Demo health rows** carry `read_limiter` too (the SPEC named the real rows; HEALTH reads both;
   `webui/src/lib/types.ts` says so: a simulator's row reads zeros).
8. **Undeclared-only Demo answers** count "records", not "log events" (R20-D4). The entity
   profile's count, table title and sentences still choose "events", "alerts" or "records" by what
   it holds; that is NOT CHATUI Q9 as decided (DECISIONS, CHATUI design review: "Records" and
   "Matching records" in every case), which part 2 applies (section 5, item 5).
9. **The token measurement** lifts `max_tokens` (an upper bound: the 60%-left digest clause never
   fires early) and the real tools' observations reach 2,200 to 5,800 characters, not always the
   6,000 bound (MEASURE.md).
10. **A pinned Round 16 test** (`test_round16_xfdemo.py`, the paced Demo under a short time cap)
    now sets the v2 cap, since the Demo investigates in v2 and v2's cap is
    `investigator_logs.timeout_seconds` (at least 30 s).
11. **A chat read of a connector that does not announce its sends** (a third-party pull connector
    with no `announces_sends`, or a fan-out target with `announces=False`) is announced for once in
    `scoped_read(..., announces=False)`, after the permit and before the read, so its pre-send row
    is written before the send; that row names no query (the connector never said it). Every
    shipped connector announces, so no shipped read changes. A tenant pull target of a third-party
    type with `browse` is read through the Elastic family connector but marked by its registry
    class, so its row names no query either (left as is: v2 already leaves such sources out).
12. **The limiter's wake-ups** are one future per waiter, not one `asyncio.Condition` per source:
    the waiter at the head of its line sleeps until the next token's arrival (holding the chat
    reserve until it lapses, and for a review read until a review grant leaves the 60 s window),
    and a waiter behind another sleeps until a waiter ahead leaves its queue (granted, refused or
    cancelled), which wakes the new heads. Same behaviour as SPEC 4.4 asks, and it works with the
    injected sleep the fake-clock tests drive.
13. **`EvidenceQuery.grammar`** calls `engine.hunt_grammar.grammar_text` with the read's `where`
    text; HUNT SPEC 4.12.4 names its argument `conditions`. If HUNT's function takes parsed
    conditions, HUNT part 2 changes the one call in `investigator_logs._grammar_text` (the read
    keeps the text on `ReadRecord.where`).

## 5. What part 2 must do (SPEC section 8, part 2)

1. The mode comparison: `subject` on trials, the path table of 5.9, routes 2 to 4 with their
   permissions, audit, 409 codes and 422 bounds, listing filters (`subject == "investigator_mode"`
   hidden from runbook views), the `start` count, the `mode_changed` end (T2 to T7).
2. `engine/investigator_eval.py`, `engine/stats.py` `newcombe_paired_diff_interval` and
   `paired_mean_diff_interval` (E2, E3), the corpus lane on HUNT's corpus (E4), the recorded
   `corpus_reading`, and the token script's second planner over the corpus (MEASURE.md).
3. Route 1, `GET /api/cases/{id}/investigation-reads` (the models `InvestigationReadsView`,
   `InvestigationRead`, `InvestigationRunRef`, `InvestigationReadStatus` and
   `InvestigationReadNothing` exist from step A; the folding in `engine/read_audit.py` too): the
   union keyed by (`read_id`, `source_id`), the opening read's own row, every status including
   `no_outcome`, `read_nothing`, `partial`, the run picker, `404` and `503
   investigation_reads_unavailable`, the read-gate coverage rule and both audit catalogues (G5).
4. The Console: the reads module (6.1), findings with refs (6.2), the event views and the Kind
   column (6.3, A8), the Settings group (6.4) and, last, the comparison panel; `types.ts` sync,
   console map and knowledge regeneration.
5. `webui/src/lib/record-kind.ts` with the plural filter words `recordKindFilterWord` (CHATUI
   D18 asks LOGS for it). Of the backend side, `record_kind` in the display keys of `search_logs`,
   `log_stats` and `investigate_entity` is done. CHATUI Q9 is NOT done as decided: DECISIONS (CHATUI
   design review) says the entity profile's count "Events" becomes "Records" and the table title
   "Matching events" becomes "Matching records" in every case (`agents/chat_tools/log_entity.py`,
   today chosen by `records_noun` in `agents/chat_tools/logs.py`); part 2 applies it with Requests 4
   to 7 and re-pins the Demo transcripts and CHATUI's golden fixture.
6. Docs (section 10), Demo screenshots, axe, the smoothness measurements, `HANDOFF-REL.md`, the
   full gates.

## 6. The LOGS 4.12 interfaces HUNT consumes (confirmed)

| What | Name and signature as built |
|---|---|
| The limiter handle | `AppState.source_read_limiter` (the process `SourceReadLimiter`; also `engine.source_read_limiter.LIMITER`) |
| One read under a class | `read_scope(source_id: str \| None, *, read_class: str \| None = None, deadline: float \| None = None, reserve_s: float = 0.0, record: dict \| None = None, metered: bool = True, limiter: SourceReadLimiter \| None = None) -> AsyncIterator[ReadScope]`; raises `SourceBusy`; `scope.waited_s` |
| The class name | `constants.READ_CLASS_REVIEW` (`"review"`) |
| A row's kind | `engine.record_kind.record_kind_of(ev, *, simulated: bool = False) -> RecordKindName` |
| A source's indices by kind | `await engine.record_kind.source_kind_indices(conn, prefs, source_id: str, *, fresh_after_ms: int \| None = None) -> KindIndices \| None`; `KindIndices.indices("event")` |
| The event-only filter | `connectors.elastic.LogFilterQuery.index_any` |
| The before-send hook | `connectors.base.before_send_scope(callback: BeforeSend) -> Iterator[None]` |
| Lead mode | `LogAccessOptions(cap=3, opening="entity_only", opening_entities=((kind, value), ...), actor="daily_event_review", actor_type="service", on_behalf_of=<owner>, surface="hunt", read_class=READ_CLASS_REVIEW)`; `await build_log_access_run(tenant_log_tool_context_factory(state), cluster, prefs, *, case_id, audit, options, budget) -> LogAccessRun` (or `state.tenant_log_tool_context`); `await Investigator.investigate(cluster, enrichment, rag_chunks, prefs, budget, *, surface, case_id=None, persona=None, runbook=None, memory=None, precedent=None, cost_sink=None, logs=run)` accepts it whatever `investigator_logs.mode` is (tested in `test_investigator_logs_adapter.py`, lead mode) |
| Evidence grammar | `models.EvidenceQuery.grammar` (null until HUNT-05; HUNT adds `"where"` to `ADAPTER_PASSTHROUGH_KEYS` in `agents/investigator_logs.py`, one line: it is then a key of `search_logs` and `log_stats` with a string schema of at most 2,048 characters, forwarded to the chat tool, kept on `ReadRecord.where`, and grounding fills `grammar` with `engine.hunt_grammar.grammar_text(<where text>)`; tested by patching that tuple in `test_investigator_logs_adapter.py` and `test_investigator_logs_grounding.py`) |
| Nested reads | `read_scope` reuses a watched read record only when it is the same source's; a read of source B inside a read of source A takes B's own permit, record and pre-send row |

## 7. Review fixes after part 1 (LOGS1-R1 to LOGS1-R10)

| Finding | What changed |
|---|---|
| R1 | `tool_keys(tool)` and `filter_keys()` replace the static `TOOL_KEYS`; the filters of `search_logs` and `log_stats` and their schemas (`_FILTER_SCHEMAS`, a bounded string for any other filter) follow `ADAPTER_PASSTHROUGH_KEYS` at call time; `ReadRecord.where`; `_grammar_text` fills `EvidenceQuery.grammar` |
| R2 | `scoped_read(..., announces=)` and `connector_announces(conn)`: a quiet connector or target is announced for before the read on every chat read path (deviation 11) |
| R3 | `read_scope` reuses a watched record only when it is the same source's |
| R4 | a cited read adds its newest unseen rows |
| R5 | the agent loop's legacy read says busy or audit failed (section 3) |
| R6 | the limiter sleeps until a token or a wake-up, never polling (deviation 12) |
| R7 | `LogAccessOptions.max_window` defaults to `"30d"` |
| R8 | section 5, item 5 and deviation 8 say CHATUI Q9 is a part 2 item |
| R9 | not changed: deviations 1 and 2 await an orchestrator ruling |
| R10 | the `SourceHealthRow.read_limiter` comment says Demo rows carry it |

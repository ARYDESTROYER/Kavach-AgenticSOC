# LOGS part 1, step A: as built

Branch `r20/logs` from `45b39b56`. Step A builds the foundations of the LOGS SPEC in the order the
step names: the configuration and wire contracts, record kinds everywhere chat sees a row, the
source read limiter with the send seam and chat's audit rows written before the send, and the
folding of those rows in the readers that list tool steps. Step B builds the investigator half
(the v2 adapter, v1's own pre-send rows, the factories, grounding, the reads route, trials, replay
and the Demo planner's wording). `decide()`, `engine/risk.py`, `engine/signatures.py` and
`engine/case_manager.py` are untouched (N1 pins their SHA-256 values).

## 1. What exists

### 1.1 Configuration (SPEC 4.1)

- `config.CapsConfig` gains `max_log_reads_per_investigation: int = 12` (1 to 100) and
  `max_log_reads_per_minute_per_source: int = 120` (10 to 6,000). `config.CAPS_MAXIMUMS` (from
  `_caps_maximums()`, read off the `le=` metadata) beside `CAPS_MINIMUMS`; `Preferences._clamp_caps`
  repairs a stored value to its floor and now also to its maximum.
- `config.CURRENT_INVESTIGATOR_LOGS_VERSION = 0` beside `CURRENT_CHAT_LIMITS_VERSION`.
- `config.InvestigatorLogsConfig`: `mode: Literal["v1", "v2"] = "v1"`, `sources: Literal["all",
  "origin"] = "all"`, `max_window: Literal["24h", "7d", "30d"] = "30d"`, `opening_read: bool = True`,
  `max_tool_calls: int = 8` (2 to 20), `max_tokens: int = 120_000` (at least 1,000),
  `timeout_seconds: int = 300` (at least 30), `enrich_counterparts: bool = False`, `mode_version: int`
  (default the current constant, read at construction). Its `_repair` before-validator repairs a
  non-dict block, ints, enums and bools (one warning each, never a rejection) and then runs
  `_migrate_investigator_logs(out)`: below the constant and with the constant at least 1, a stored
  or absent `v1` becomes `v2` once and the marker is stamped; with the constant at 0 nothing moves.
  `config.INVESTIGATOR_LOGS_INT_BOUNDS` (`_int_bounds_open`, `None` for no upper bound).
- `Preferences.investigator_logs` (after `caps`) and `Preferences.investigation_caps() -> CapsConfig`
  (v1: `caps` itself; v2: a copy with `max_tool_calls`, `max_tokens`, `timeout_seconds` from
  `investigator_logs`). Nothing calls `investigation_caps()` yet (step B: pipeline, budget, registry,
  trial worker).
- `api/investigator_logs_settings.py` (not a router): `reject_out_of_range_investigator_logs(body)`
  (422 `Invalid settings: investigator_logs.<key> <reason> (received <repr>)`) and
  `keep_mode_version(merged, current)`. `PUT /api/settings` calls both; `_reject_out_of_range_caps`
  answers `must be at most <n>` for the two capped keys.
- `preferences_roundtrip.MIGRATION_STAMP_KEYS` gains `("investigator_logs", "mode_version")`.

### 1.2 Constants (SPEC 4.2)

The "Round 20 (LOGS)" block in `constants.py` after `ROUTING_SIGNAL_RANK`: `RecordKindName`,
`RECORD_KINDS`, `READ_CLASS_CHAT`, `READ_CLASS_INVESTIGATION`, `READ_CLASS_REVIEW`, `READ_CLASSES`,
`INVESTIGATOR_MODE_TRIAL_ID = "@investigator-logs"`, `INVESTIGATOR_OPENING_TOOL = "opening_read"`,
`INVESTIGATOR_READ_REF_PATTERN`, `PRE_SEND_STATUS = "sent"`, `CHAT_READ_ID_PATTERN`,
`INVESTIGATOR_OBSERVATION_CHARS = 6_000`, `OPENING_READ_CHARS = 2_500`, `PROMPT_DIGEST_TOKENS =
12_000`, `DATA_STREAM_BACKING_INDEX_PATTERN`.

### 1.3 Models and the cases mapping (SPEC 4.6, LOGS-D1)

- Before `EvidenceItem`: `RecordKind`, `EVIDENCE_EVENT_REFS_MAX = 20`, `EVIDENCE_QUERIES_MAX = 4`,
  `EVIDENCE_READ_REFS_MAX = 10`, `EvidenceEventRef(source_id, index, id, cited: member|sample|read,
  read_ref)`, `EvidenceQuery(source_id, source_name, language: kql|ring|other, query, grammar)`.
  `EvidenceItem` gains `event_refs`, `queries`, `read_refs` with truncating validators
  (`_valid_first` keeps the first valid entries and drops malformed ones; `read_refs` keeps `R1` to
  `R99`, in order, de-duplicated). `coerce_verdict` is unchanged, so a model cannot set them.
- After `LogEventView`: `InvestigationReadStatus`, `InvestigationReadNothing`, `InvestigationRead`,
  `InvestigationRunRef`, `InvestigationReadsView` (the route is step B).
- `es/indices.py`: `CASES_MAPPING` evidence gains `event_refs` (keyword sub-fields), `read_refs`
  (keyword) and `queries` (`{"type": "object", "enabled": False}`); `extend_cases_mapping` adds
  them to an upgraded template and index and records `cases_evidence_queries_storable(es) -> bool`
  (true for `added`, `present` and `kept` unless a template or index maps `evidence` or
  `evidence.queries` another way). `stores/cases.CaseStore._storable_document` empties `queries`
  when not storable (logged once); the references always stay. The golden
  `deploy/mappings/tlsoc-agent-cases.template.json` is synced.
- `webui/src/lib/types.ts`: `RecordKind`, `EvidenceEventRef`, `EvidenceQuery`, the evidence
  fields, `InvestigationReadStatus`, `InvestigationRead`, `InvestigationRunRef`,
  `InvestigationReadsView`, `CapsConfig` (with `max_auto_investigations_per_tick` and the two
  caps), `InvestigatorLogsConfig`, `Preferences.investigator_logs`, `SourceReadLimiterCounters`
  and `SourceHealthRow.read_limiter?`, `SourceLogRow.record_kind`; `types-logs.ts`
  `LogExploreRow.record_kind`. `openapi.json` and `api-types.gen.ts` regenerated (`npm run
  check:types`: no drift).

### 1.4 Record kinds (SPEC 4.3, 4.8, LOGS-D19, LOGS-D20, LOGS-D26, LOGS-D27, LOGS-D28)

- `engine/record_kind.py` (new, pure apart from `source_kind_indices`):
  `record_kind_of(ev, *, simulated=False) -> RecordKindName`, `feed_record_kind(feed)`,
  `push_source_kind(src)`, `KindIndices(alert, event, undeclared, fetched_at_ms)` with `kinds()`,
  `indices(kind)`, `all_indices()`, `single_kind()`, `kind_of_index(index)`,
  `async source_kind_indices(conn, prefs, source_id, *, fresh_after_ms=None) -> KindIndices | None`
  (native Elasticsearch family only; `None` when the index list cannot be read), `KIND_WORDS`,
  `kinds_sentence(counts)` ("3 alerts and 41 events"), `kind_label(kind)`,
  `normalise_kind_filter(value)` (`any` reads `None`; "events", "event logs", "telemetry" read
  `event`).
- Data streams on read paths only: `ElasticConnector._feed_for_read_index(index)` files
  `.ds-<stream>-yyyy.mm.dd-nnnnnn` by its stream's feed; `_tag_events(..., read_path=False)` (the
  search, id reads and `_to_result` pass `read_path=True`); the poll paths keep `_feed_for_index`
  (#4). The Logs explorer's `_role_feed_indices` uses the read rule.
- Freshness: `engine/log_explore._INDEX_LISTS` holds `(monotonic, wall_ms, indices)`;
  `index_list_with_time(conn, prefs, source_id, *, fresh_after_ms)` re-reads (one `_field_caps`
  metadata call) when the list was fetched before the read window ends.
- Rows: `log_row(ev, *, simulated=False)` adds `record_kind`; the explorer's `compact_row(...,
  simulated=)` adds it (`ExploreTarget.simulated` for the Demo ring targets); chat `event_row(...,
  simulated=)` and `browse_row` carry it; `tools/es_query` rows carry it; the rule sheet's
  `_event_role` wraps `record_kind_of`.
- The filter: `LogFilterQuery.index_any` compiles to `{"terms": {"_index": [...]}}` and the KQL
  `_index : ("a", "b")` (`elastic.index_terms_kql(names)`; an empty list reads `not _index : *`).
  `engine/log_rows.LogFilter.record_kind` (`parse(record_kind=)`, `kind_ok_event`,
  `matches_event(..., simulated=)`, `matches_row`); `async kind_indices_for(conn, prefs, source_id,
  record_kind, sq)`; `KIND_FEEDS_UNDECLARED`, `KIND_INDICES_UNLISTED`, `kind_absent_reason(kind)`,
  `window_end_ms(sq)`; `FilteredRead.reason` and `not_searchable`.
- Chat (`agents/chat_tools/logs.py`, `log_entity.py`): `search_logs`, `log_stats` and
  `investigate_entity` take `record_kind` (`alert|event|undeclared`, `any` reads no filter, words
  normalised). `async plan_record_kinds(ctx, plan, kind, window)` decides per source before any
  claim: native `_index` clause on a source whose feeds declare roles; a declared source without
  that kind answers an exact zero with "this source has no event feed" and is never claimed, sent
  or audited as a read; a source whose feeds declare no role is `not_searchable` with
  `KIND_FEEDS_UNDECLARED`; push rings and Demo simulators filter in Python. `log_stats` groups by
  `record_kind` (`RECORD_KIND_FIELD`, `ElasticConnector.aggregate(..., record_kind_indices=)` splits
  the count by index lists inside the one aggregate request); the entity profile carries
  `record_kinds` and `record_kinds_basis` with no extra request. Observations carry `record_kind`,
  `record_kinds` and `record_kinds_sentence`. Sample keys are ten (`record_kind` added); the event
  table has Kind after Time and leaves Outcome out on a fan-out or entity table
  (`event_columns(*, multi, entity)`, at most 12 columns). `query_artifact(..., record_kind=)` names
  the kind on the query block.
- Logs link (LOGS-D28): `common.LOGS_UNEXPRESSIBLE_FILTERS` includes `record_kind`, so a
  kind-filtered call has no Logs link and keeps Copy query; `any` normalises to `None` and keeps it.
- Case origin (LOGS-D19): `common.CASE_ORIGINS`, `ORIGIN_WORDS`, `case_origin(case)`, `case_row`
  `origin`; `search_cases(origin=)` (in memory and as `origin_role` for the exact aggregate);
  `get_case` fact "Opened from".
- Prompt (SPEC 4.9): the "## Alerts and event logs" section before "## Lookup results" in
  `render_chat_agent_system`; the log bullet names `record_kind`.

### 1.5 The source read limiter and the send seam (SPEC 4.4, 4.5, LOGS-D5, LOGS-D6, LOGS-D31)

- `engine/source_read_limiter.py` (new): `ReadClass`, `CLASS_MAX_WAIT_S` (chat 2 s, investigation
  and review 20 s), `SourceBusy(source_id)` (its `sentence`), `SourceReadLimiter(rate_per_minute,
  burst_floor, *, clock=time.monotonic, sleep=None)` with `rate()`, `floor()`, `capacity()` (max(10,
  R // 4, F)), `async acquire(source_id, cls, *, max_wait_s) -> float` (seconds waited),
  `counters(source_id)`, `health_entry(source_id)`, `snapshot()`, `reset()`. Chat reserve ceil(0.3
  C) for 60 s after chat waited or was refused; review at most floor(0.2 R) a minute and never while
  an investigation waiter is queued. `LIMITER` (process-wide), `configure(rate_per_minute,
  burst_floor, *, clock, sleep)`, `read_class_scope(cls, *, deadline=None)` (context manager),
  `current_read_class()`, `ReadScope(source_id, read_class, waited_s, record)` and
  `async read_scope(source_id, *, read_class=None, deadline=None, reserve_s=0.0, record=None,
  metered=True, limiter=None)` (async context manager yielding `ReadScope`).
- `AppState.source_read_limiter` (configured once from `_limiter_rate` =
  `caps.max_log_reads_per_minute_per_source` and `_limiter_floor` =
  `chat_agent.max_log_reads_per_turn`, read at each acquire); `engine/source_health` adds
  `read_limiter` to each row (`LIMITER.health_entry`).
- `connectors/base.py`: `BeforeSend` (`(source_id, record, query, language)` awaited),
  `ReadNotScoped`, `AuditWriteFailed` (`sentence = "Not read: the audit log could not be
  written."`), `before_send_scope(callback)`, `current_before_send()`, `read_class_context(cls,
  deadline)`, `current_read_class_info()`, `permitted_source(source_id)`,
  `source_permitted(source_id)`, `watched_read_record()`, `RECORD_KIND_FIELD`, and
  `async announce_send(query, language="kuery", *, source_id, metered=True)`: notes the query,
  refuses a metered send under a read class outside `read_scope` (`ReadNotScoped`, nothing sent),
  runs the callback once per watched read record (`_announced`), propagates `AuditWriteFailed`.
- Announcing connectors (`announces_sends = True`): `ElasticConnector` (every log read goes through
  `_send_logs(pattern, body, kql)`: search, id reads, `field_presence`, aggregate and its retry,
  composite pages; aggregate and field presence re-raise `AuditWriteFailed` and `ReadNotScoped`);
  `NativeDemoSource` (search, `search_matching`, `fetch_by_ids`, unmetered); `ReplayLogSource`;
  push rings (`push_reader`, `push_filtered_reader`, unmetered, language `ring`).
  `BrowseTarget.announces`, `BrowseTarget.simulated` and the `metered` property;
  `log_rows.is_simulator(conn)` and `is_simulator_id(source_id)`; `fan_out(..., scope=)` wraps each
  target's timed read.

### 1.6 Chat reads audited before the send (SPEC 5.14, LOGS-D7)

- `ChatToolbox.execute` runs each call under `call_scope(call)` and `_read_scopes(tool, call)`:
  `read_class_scope("chat", deadline=call.deadline)` and, with `ctx.audit`, `before_send_scope(
  _chat_before_send(tool, call))`. The callback writes with `record_strict` (else `record`) one
  `ES_QUERY` row: `surface chat`, the chat user, `actor_type agent`, `case_id`, `source_id`,
  `query_text`, `tool_name`, `tool_input {read_id "c-<12 hex>", status "sent", read_class chat,
  read_window, read_from, read_to}`, `outcome unknown`, `result_summary "{prefix} chat read sent to
  <source name>"`; the read id is stored on the read record; a failed write marks the record
  `audit_failed` and raises `AuditWriteFailed` (nothing is sent).
- Chat reads take their permit and record in `logs.scoped_read(source_id, source_name, window, *,
  metered, announce_id, sink, announces=True)` (`source_read` plus `read_scope`; with
  `announces=False`, a connector or target that does not announce its sends, the read is announced
  for once after the permit and before the read, review fix LOGS1-R2); `target_scope(window, sink)`
  for fan-outs; the exact recount re-enters `read_scope(record=...)` (no second permit, no second row).
  `REFUSED_READ_STATUSES = ("busy", "audit_failed")`, `BUSY_SENTENCE`, `refusal_status(exc)`,
  `refused_read_outcome(exc, source_id, source_name, window)` (status `skipped`).
- End-of-call rows (`_record_reads`) keep every Round 18 field and add `tool_input.read_id`; a busy
  or audit-refused read has no pre-send row and no read id.
- Compatibility mode: `agents/chat.compat_read_scope(log_source, audit, *, actor, case_id, prefix)`
  (async context manager yielding the read record) wraps both `EsQueryTool` sites; their end rows
  name the read id. A read refused before its send reads busy or audit failed at both sites (the
  agent loop's step is `skipped` with the sentence, and its end row ends `status=busy: not read: the
  source was busy` or `status=audit_failed: not read: the audit log could not be written`, review
  fix LOGS1-R5).

### 1.7 Folding in the readers (SPEC 4.16, LOGS-D25)

`engine/read_audit.py` (new, pure): `ORPHAN_LABEL = "Read sent; no outcome recorded"`,
`is_pre_send_row(row)`, `outcome_keys(rows)` (`(run_id, read_id, source_id)` from `TOOL_CALL`
`log_reads[]` and chat end rows), `fold_pre_send_rows(rows)`, `fold_for_display(rows)` (an orphan
returned as a copy with `tool_output_summary = ORPHAN_LABEL`), `is_orphan(row, rows=None)`. Used by
`engine/case_rationale.build_rationale` (tools), `routes_triage` (the Timeline's Investigate stage,
whose orphan step is labelled `ORPHAN_LABEL`, and the trace spans), and `routes.case_trace`.
`engine/runbook_trial.tool_kind` counts the v2 log tools (`V2_LOG_TOOLS`) as `es_query`.

## 2. Deviations, with reasons

1. `read_scope` takes two keywords the SPEC does not list: `metered` (a push ring or a Demo
   simulator is a memory read: it is announced and audited but takes no permit, LOGS-D6) and
   `limiter` (tests and HEALTH can pass a limiter of their own). The defaults keep the SPEC's
   behaviour.
2. Demo browse targets mark a simulator from its source id (`is_simulator_id`, read off
   `DEMO_SOURCE_SPECS`) instead of building its adapter, so a target list asks no connector until it
   is read (an existing test pins that).
3. `log_fields`' `_field_caps` request is metadata, not a log read (SPEC 4.3 says the same of the
   index list): it writes no pre-send row and keeps its Round 18 end row. Its `field_presence` read
   is announced and audited before the send.
4. The compatibility mode's aggregate gives no counts by kind; its rows carry `record_kind` (the
   SPEC's stated limitation, m17).
5. `ChatToolContext.read_timeouts` is not added yet: its only reader is the adapter (C13), so it
   lands with step B rather than as an unused field.
6. Re-pinned tests, each with the reason beside the pin: the chat end-row counts and the `_rows`
   helpers filter the pre-send rows (B4); the event table columns, the ten sample keys and the
   `log_row` and explorer row key sets gain `record_kind`; the chat system prompt length budgets
   rose from 18,500 to 19,700 characters for the new section and inputs.
7. `es/fake.py` belongs to HUNT this round, so `tests/test_record_kind.py` emulates data stream
   resolution in a local subclass (`_StreamClient`) instead of changing the fake.

## 3. What step B must do

- The v2 adapter (`agents/investigator_logs.py`: `LogAccessRun`, `build_log_access_run`, the
  opening read, `surrounding_events`, the digest rule, grounding and the fail-safe), wired through
  `run_investigation` and `do_investigate`, `Preferences.investigation_caps()` at every reader of
  the three caps (budget, outer time cap, registry time cap, `max_steps`, trial worker), and
  `CaseBudget.max_tool_calls`.
- v1's own pre-send rows: the investigator's `es_query` under `read_class_scope("investigation")`
  and a callback writing actor `investigator`, the run id and `read_id` (`R<n>`), with outcomes on
  the `TOOL_CALL` row's `log_reads` (B3, B5); a v1 query source without `announces_sends` gets the
  investigator's own pre-send row.
- `ChatToolContext.read_timeouts` and its use in `_per_source_timeout` and
  `_aggregate_source_timeout`; the factories `tenant_log_tool_context_factory` and the Demo one
  (LOGS-D24, B6, C13).
- `render_cluster` and `INVESTIGATOR_SYSTEM`: the kind line of each sample and the v2 schema and log
  section (SPEC 4.9 investigator half).
- The Demo planner's wording for "how many alerts", "show the event logs" and "investigate <ip>"
  and its pinned transcripts (A6 second half).
- The reads route (`GET /api/cases/{case_id}/investigation-reads`, G5) on the models of 1.3, with
  the read-gate coverage rule; grounding G1, G3, G6, G7 into `tests/test_investigator_logs_grounding.py`;
  C2 to C11, C14, C15 into `tests/test_investigator_logs_adapter.py`; N2 and N3 into
  `tests/test_logs_non_negotiables.py`.
- Trials and replay: `RunbookTrialMeta.subject`, the `mode_changed` end reason, the mode trial
  (`INVESTIGATOR_MODE_TRIAL_ID`), replay cells pinned to v1 (`replay_prefs`), the trial shadow's
  `runbook.trial_shadow_read` pre-send rows.
- HUNT and HEALTH read the limiter through `AppState.source_read_limiter` and the health row's
  `read_limiter`; review reads use `READ_CLASS_REVIEW`.
- Part 2 (Console) consumes the wire types of 1.3 and the row field `record_kind`.

## 4. Tests added in step A

`tests/test_record_kind.py` (A1, A2, A9, A10), `tests/test_chat_logs_record_kind.py` (A3 to A5,
A11), `tests/test_chat_prompt_record_kind.py` (A6 prompt half), `tests/test_chat_cases_origin.py`
(A7), `tests/test_source_read_limiter.py` (L1 to L6), `tests/test_announce_send.py` (B1, B2 and B4
for chat, the compatibility mode, connector id reads, field presence, a push ring and a Demo
simulator), `tests/test_read_audit_fold.py` (B7 on synthetic runs),
`tests/test_investigator_logs_adapter.py` (C12), `tests/test_investigator_logs_grounding.py` (G2,
G4), `tests/test_logs_non_negotiables.py` (N1 and the import guard).

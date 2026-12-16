# HUNT part 1, items 4 to 6: as built (STEP-1B)

Round 20, package HUNT, SPEC section 8 part 1, items 4 (HUNT-05), 5 (HUNT-06) and 6 (HUNT-03).
Built on `r20/hunt-2` from `919ef905` (items 1 to 3 merged, LOGS part 1 merged). STEP-1A holds
items 1 to 3 (the strict fake, the catalogue, the evaluation corpus and the canaries).

## 1. What exists

| Item | Files |
|---|---|
| 4, HUNT-05 | `backend/app/engine/hunt_grammar.py` (the model filter seam and `grammar_text`), `hunt_primitives.py` (the eight primitives and their bodies), `hunt_targets.py` (which sources a hunt reads and how), `hunt_reader.py` (one read per source on LOGS' seam), `backend/app/agents/chat_tools/hunt.py` (`hunt_analyze`, `run_hunt`, `hunt_library`), `scripts/probe_hunt_sampling.py` |
| 5, HUNT-06 | `backend/app/hunts/library.py`, `backend/app/hunts/library/*.toml` (six hunts), `backend/app/engine/hunt_rotation.py` |
| 6, HUNT-03 | the `## Threat hunting` section and the `hunt` header line in `backend/app/agents/prompts.py`, the tools in `backend/app/agents/chat_tools/registry.py`, `webui/src/lib/hunt-prompts.ts`, the Demo plans in `backend/app/engine/demo_chat.py` |
| Tests | `test_hunt_grammar.py`, `test_hunt_primitives.py`, `test_hunt_cut_reads.py`, `test_hunt_library.py`, `test_hunt_chat_tools.py`, `test_hunt_prompt.py`, `test_hunt_demo_chat.py`, `test_probe_hunt_sampling.py`; Vitest `webui/src/lib/__tests__/hunt-prompts.test.ts`. Re-pinned: the prompt length bound in `test_round13_polish_pb1.py`, `test_chat_tools_round12.py` and `test_demo_chat_explain_records.py` (22,100), `LOG_TOOLS` in `test_chat_tools_registry.py`, and LOGS' grounding test now that the real `hunt_grammar` exists |

Every hunt body is built in code, runs on `InMemoryESClient(strict=True)` in the tests with
`client.refusals == []`, and goes out through `ElasticConnector._send_logs` only (a source scan
test pins that no HUNT module calls `search_logs` or `aggregate_composite`).

## 2. Names and signatures

### `engine/hunt_grammar.py`

- `REFUSED_VIRTUAL_FIELDS = {"@role", "@source", "@feed"}`, `MAX_FILTER_CHARS`, `CONDITION_KEYS =
  ("where", "first", "then")`, `GrammarTextError(ValueError)`.
- `ModelFilter(text, parsed, warnings)`: `.ast`, `.canonical`, `.entity_matches()`,
  `.compile(ctx) -> fg.Compiled`, `.matches(ctx, ev) -> bool` (the Python form for a ring).
- `parse_model_text(text) -> ParsedQuery | list[Issue]`;
  `model_where(text, infos, now_ms) -> ModelFilter | list[Issue] | None` (`check_query` under
  `FieldPolicy.MODEL`; `None` for a blank text); `issues_sentence(issues, field_name)`.
- `conditions_node(conditions)` and **`grammar_text(conditions) -> str`**: one text (LOGS'
  `investigator_logs._grammar_text(where)` passes the read's `where`), a `ModelFilter`, a parse, a
  node, a mapping of `where`, `first`, `then` (read as `where AND (first OR then)`) or a list ANDed.
  Normalised text; `""` for none; raises `GrammarTextError` on an unparseable text (LOGS reads
  null).
- `CheckedConditions(where, first, then, warnings)` with `.items()`, `.text()`;
  `check_conditions(texts, infos, now_ms) -> CheckedConditions | str` (the first refusal as an
  engine sentence).

### `engine/hunt_primitives.py`

- Bounds: `MAX_REQUESTS_PER_READ = 12`, `COMPOSITE_PAGE = 1000`, `PRECISION_THRESHOLD = 3000`,
  `BUDGETS` {distinct 11, sequence 10, first_seen 11, rare 4, sample 3, sweep 4, rarity_history 1,
  hour_of_week 1}, `SEQUENCE_KEYS = 100`, `SEQUENCE_HITS = 50`, `HOUR_ENTITIES = 20`,
  `HOUR_DAYS = 14`, `RARITY_FIELDS`, `SAMPLE_SOURCE_FIELDS`, `SAMPLE_OVER = 1_000_000`,
  `SAMPLE_TARGET = 100_000`; `NOT_SEEN_IN_HISTORY_READ` (the note value) and `NOT_SEEN_SENTENCE`
  ("not seen in the part of the history read"), `RING_HISTORY_SENTENCE`.
- `HuntRequest(phase, body, history)`, `Reply(body, complete, failed)` (`Reply.of(resp)`,
  `Reply.failure()`, `.aggs()`), `Candidate(key, count, distinct, first_ms, last_ms, refs, detail,
  note, approximate, raw_key)` with `.as_dict()`, `PrimitiveResult` (`candidates`, `possible`,
  `window_total`, `window_cut`, `history_cut`, `capped`, `requests`, `notes`, `rows`, `kinds`,
  `history_from_ms`, `extra`) with `.basis` (`exact` or `at_least`) and `.cut`.
- `Scope(from_ms, to_ms, time_field="@timestamp", filters=(), must_not=(), kind_split=None,
  feed_of=None, source_id="")` with `.range()`, `.query()`, `.kinds_agg()`, `.first_body(body)`;
  `RingScope(from_ms, to_ms, where, first, then, source_id)`; `HeldEvent`.
- Primitives (each a generator `plan(scope)` of `HuntRequest`s answered with `Reply`s, and
  `run_python(events, ring_scope)` where `ring_ok`):
  `Distinct(by, target, *, min_distinct=2, min_count=1)`,
  `SequencePrimitive(by, first, then, *, within_ms, min_first=1, lookback_ms=0)`,
  `FirstSeen(pair, *, pair_range="exact"|"network", history_days=14, field_types=None)` (`.folds(path)`:
  with `network`, an address folds to its /24 or /64 only on a field whose mapping family in
  `field_types` is `ip`; a field typed otherwise compares exact values with `NOT_IP_TYPED_NOTE`; an
  unknown type falls back to the name, `ip` or `*.ip`; fix HUNT1-R8),
  `Rare(field_name, *, max_hosts=2, history_days=14, host_field="host.name")`,
  `Sample(n, seed, *, dataset_field="event.dataset", per_stratum=20)`,
  `Sweep(values: list[SweepValue(key, clause, matcher)])`,
  `RarityHistory(values: {field: [value]}, *, history_days=14)`,
  `HourOfWeek(entities: [(field, value)], *, zone="UTC", days=14)` with `bucket_bound(entities,
  days)`.
- Pure helpers: `sequence_match(firsts, thens, within_ms, min_first, *, not_before_ms=None)`,
  `network_of(value)` (/24, /64), `largest_remainder`, `allocate`, `merge_strata`, `split_sources`,
  `local_hour_of_week(ms, zone)`, `event_ref`, `hit_row`, `body_sha256`, and
  `run_plan(primitive, scope, answer, *, budget=None)` (the synchronous driver tests and the probe
  use).

### `engine/hunt_targets.py`

- Sentences: `NOT_ELASTICSEARCH_CHAT` ("Hunting reads Elasticsearch sources and push sources only
  in this version."), `NOT_ELASTICSEARCH_REVIEW`, `NO_EVENT_FEED_REVIEW`, `ALERTS_ONLY_REVIEW`,
  `INDICES_UNLISTED_REVIEW`, `RING_KEEPS`, `NOT_BROWSABLE`, `FIELD_ABSENT`, `FALLBACK_SENTENCE`,
  `EVENT_ONLY_SENTENCE`, `NO_EVENT_SOURCE_GAP` ("no source declares event logs"), `SKIP_REASONS`;
  `ALERT_KIND_EXCLUSION` (a tuple of one `terms` clause on `event.kind` alert and signal).
- `HuntSource(source_id, name, mode, status, reason, skipped_reason, conn, prefs, caps,
  kind_indices, read_indices, read_kind, carve_outs, ring_reader, ring_kind, feeds,
  exclude_alert_kinds)` with `.ready`, `.mark()`, `.info()`, `.has_field()`, `.missing()`,
  `.declares(kind)`, `.kind_of_index()`, `.feed_of()`, `.kind_split()`, `.base_filters()`,
  `.must_not()`, `.kql_filters()`.
- `is_elasticsearch(conn)`, `held_from_raw(ev, *, simulated=False)`, `held_from_row(row)`,
  `async prepare_native(source, base_prefs, *, window_end_ms=None)`, `apply_kind(source, kind)`,
  `compile_context(source, entities, now_ms, *, ring_caps=None)`, `async entity_clauses(source,
  matches)`, `ChatSources(sources, name, notes, closers)` with `close()`,
  `async chat_sources(ctx, source_id, all_sources)`, and, for part 2,
  `async review_sources(prefs, source_ids, *, stack, es_client_for_source, ingest_service=None,
  window_end_ms=None, health_errors=(), not_permitted=())`.

### `engine/hunt_reader.py`

- `ReadOptions(read_class=None, deadline=None, reserve_s=0.0, before_send=None, record=None,
  request_budget=12, kql=None)`; `ReadResult(source_id, source_name, mode, status, reason, result,
  requests, request_hashes, first_body, kql, seconds, record)` with `.answered`, `.cut`, `.read_id`;
  statuses `ok`, `busy`, `audit_failed`, `timeout`, `error`, `not_searchable`.
- `async read_native(conn, pattern, primitive, scope, *, source_id, source_name="", opts=None)`:
  one `read_scope` (the one permit), the review's `before_send_scope` when `opts.before_send` is
  set, the read record carries `opts.record` plus `primitive`, `phases`, `request_budget`, `kql`
  and `first_body` (canonical JSON, at most 4,000 characters) before the first send; each body gets
  a `timeout` of the time left; `asyncio.wait_for(conn._send_logs(pattern, body, kql))`. A refused
  first send is `audit_failed` with nothing sent.
- `async read_ring(reader, primitive, scope, *, source_id, source_name="", opts=None,
  lookback_ms=0)`: `not_searchable` when the primitive is not `ring_ok` (a history primitive), else
  its own watched record (`metered=False`) and `announce_send(None, "ring", ...)` before the ring is
  read.
- Sentences `BUSY_SENTENCE` ("Not read: the source was busy."), `AUDIT_SENTENCE`,
  `TIMEOUT_SENTENCE`, `ERROR_SENTENCE`.

### `hunts/library.py` and `engine/hunt_rotation.py`

- Six hunts: `hunt-auth-spray`, `hunt-auth-fail-then-success`, `hunt-web-exploit-then-upload`,
  `hunt-multi-technique-source`, `hunt-new-signin-source`, `hunt-web-tier-scan` (equal to
  `catalog.BUILTIN_HUNT_IDS`; `load_catalog(known_hunts=library_ids())` holds).
- `LibraryError`, `HuntQuery(id, role, primitive, params)` (`.get`, `.fields()`, `.within_ms`),
  `LibraryHunt`, `validate_hunt(data, *, file_name) -> list[str]` (reuses `catalog.query_problems`
  and `grammar_problems`; refuses virtual fields), `validate_library`, `read_documents`,
  `load_library(directory=LIBRARY_DIR)` (cached), `hunt_by_id`, `library_ids`,
  `QueryRun(query_id, role, candidates, cut, failed_sources)`, `counted_candidates(candidates)` (the
  count a query's outcome uses: a candidate noted `not_seen_in_history_read` is listed, never counted;
  fix HUNT1-R2),
  `hunt_outcome(hunt, runs, *, readable_sources, missing_everywhere=()) -> str`,
  `OUTCOME_SENTENCES`, `esql_condition`, `esql_query(query, *, index_pattern, window_days=7,
  time_field)`, `esql_text(hunt, *, index_pattern, window_days=7, time_field) -> str` (at most
  4,000 characters, shown, never run), `grammar_texts(hunt)` (each query's id, role, primitive and
  canonical `grammar`), `checked_queries(hunt)`.
- `RotationHunt(hunt_id, mitre, ready, fields_present, days_since_last_run, enabled)`,
  `RotationPick`, `tie_break(reviewed_date, hunt_id)`, `rotate(hunts, *, reviewed_date,
  top_technique=None, uncovered=(), fixed_order=None)` (3 top technique with sub-techniques, 2 no
  detection, 2 fields present, min(days, 14) / 7; ties by the reviewed date's hash; not ready last
  and skipped), `top_two(picks, slots=2)`.

### Chat tools (`agents/chat_tools/hunt.py`)

- `hunt_analyze(primitive=distinct|sequence|first_seen|rare|sample, by, pair, target, field, where,
  first, then, within, min_first, min_distinct, min_count, max_hosts, pair_range, window or
  time_from/time_to (7 days by default, at most 30), history_days=14, record_kind=any|event|alert|
  undeclared, source_id, all_sources, limit=20)`.
- `run_hunt(id, window, record_kind=auto|any|event|alert|undeclared)`: the observation holds
  `hunt_id`, `name`, `outcome`, `outcome_sentence`, `hypothesis`, `mitre`, `window`, `record_kind`,
  `record_kinds`, `record_kinds_sentence`, `queries` (`id`, `role`, `primitive`,
  `candidates_total`, `basis`, `top`, and `not_seen_in_history_read` when some candidates are only
  that), `data_gaps`, `sources`; artifacts "Finding: <id>" and "Context: <id>" tables, one native
  query block per query and source titled "Query: <query id>" (finding queries first) and an ES|QL
  query artifact. `record_kinds` is each source's widest population (the most of each kind any one
  of its queries counted), summed over sources; never a sum over queries. A push ring is never read
  for a `first_seen` or `rare` query (`RING_HISTORY_PRIMITIVES`); a ring that can answer none of the
  hunt's queries is `not_searchable` with `RING_HISTORY_SENTENCE`, named in `data_gaps` without
  fields, and is neither a source that looked nor a failed read (fixes HUNT1-R1, R5, R6).
- `hunt_analyze`'s basis is `at_least` when a target was read and did not answer (busy, refused,
  timed out, failed), as in `run_hunt` (fix HUNT1-R4); its observation gains
  `not_seen_in_history_read` (a count) when candidates are only that.
- `hunt_library(id?)`: the hunts with readiness per source; one id adds false positives,
  references and the ES|QL text.
- **`run_hunt_outcome(observation) -> {"hunt_id", "state"} | None`**: the code outcome item 7
  compares with the model's stated state.
- Registry: `TOOL_ORDER` gains `hunt_analyze`, `run_hunt`, `hunt_library`, `hunt_reports` after
  `log_fields`; `LOG_TOOLS` gains `hunt_analyze` and `run_hunt`; `DATA_TOOL_MODULES` gains `hunt`.

### Prompt, promptbooks, Demo

- `## Threat hunting` after "## Alerts and event logs", before "## Lookup results" (4.10.2 text);
  the header line `- hunt: only for a hypothesis hunt: {...}` after `answer_kind`. Rendered prompt:
  21,926 characters.
- `webui/src/lib/hunt-prompts.ts`: `HuntPromptbook {slug, title, steps, tools}`,
  `HUNT_REPORT_STEP`, `HUNT_PROMPTS` (six); imports nothing.
- Demo planner intents `hunt_run` ("Run the hunt <id> ..."), `hunt_rare` (rare process names) and
  `hunt_library` ("Which hunts are in the hunt library?"); `Ask.hunt_id`; finals
  `_final_hunt_run`, `_final_hunt_rare`, `_final_hunt_library`; titled "Hypothesis hunt", "Rare
  process names", "Hunt library". Over the Demo's Elasticsearch (ECS logs) source:
  `hunt-auth-spray` validated (192.0.2.150, 180 events, 30 accounts), `hunt-new-signin-source`
  validated, `hunt-auth-fail-then-success` validated, `hunt-web-exploit-then-upload` and
  `hunt-multi-technique-source` not validated, `hunt-web-tier-scan` not validated with the scan
  (192.0.2.200, 80 ports) as context; rare process names `php-fpm` and `rundll32.exe`. The five
  Demo simulators are named as not hunted with the HUNT-D37 sentence.

### The probe

`scripts/probe_hunt_sampling.py --index <data view>` with `ES_URL` and `ES_API_KEY` (read-only):
`_field_caps` once, then `_search` only. Feature checks, each "matches the fake" or what differs:
`random_score` on `_seq_no` under `replace` (scores above 0, two seeds two orders) and `multiply`
(every score 0), `top_hits` under a composite by `_score`, `_index` and `_id` composite sources,
the `filter` aggregation, `filters` with `cardinality`, `terms` with `include` ordered by
`cardinality`, the hourly histogram in `--zone`, `random_sampler` (own count unscaled, a
sub-aggregation scaled). Then the primitives' own bodies through `run_plan`. Exit 0, 1 (a refusal
or a difference) or 2 (no URL or key). It never prints a document value or an error's reason text.

## 3. Deviations, with reasons

1. **`@feed` is refused too** (beside `@role` and `@source`): a feed is a choice of indices, which
   `record_kind` and the source inputs own; the catalogue already refuses it.
2. **Chat's `event` kind does not leave out `event.kind` alert and signal; the review does**
   (`HuntSource.exclude_alert_kinds`, `ALERT_KIND_EXCLUSION`). Chat reads what the feed declares,
   as LOGS' record-kind tools do, so a hunt and a log search agree; the review reads event logs
   only (HUNT-D3). `review_sources` sets the flag.
3. **Sample rows come only from reads that return documents** (the sequence check, `sample`,
   `sweep`); `distinct`, `first_seen` and `rare` return aggregates, so their observation has no
   `samples`. At most five rows per call reach the model (`SAMPLE_ROWS`).
4. **"Join the taint ledger" is the existing rule**: every candidate and sample artifact has
   provenance `source`, which `TaintLedger.observe` never takes as evidence, so `lookup_indicator`
   refuses those values unless the analyst typed them. No new ledger entry kind.
5. **The chat sample seed** is SHA-256 of the turn id, step and source id (`_call_seed`), so a
   re-run of a step draws the same rows and two sources draw independently.
6. **`ToolOutcome.basis` is `None` when a read was cut**: `ChatStepBasis` has no `at_least`. The
   observation and the summary say "at least".
7. **`hour_of_week` reads `[to - 14 days, to)`**, not the 14 days before `from`: the hours a value
   is usually busy include the window itself; the review is to pass its window's end as `to`.
8. **`SequencePrimitive.lookback_ms`** (an addition): chat passes 0; the review can pass up to the
   query's `within` so a `first` just before the window counts, while the `then` must still fall
   inside the window (`not_before_ms`).
9. **`grammar_text` accepts a text** (LOGS' call) as well as the parsed forms the spec lists.
10. **The `hunt` header line is in the prompt now**; its parsing is item 7 (an unknown header key
    is ignored today, so nothing breaks before it lands).
11. **`hunt_reports` is in `TOOL_ORDER` and the prompt names it**; the tool arrives in part 2.
    `TOOL_ORDER` lists names only, so the catalogue skips it until then.
12. **`review_sources` is built now** (part 2 uses it) so the review's target rules sit beside
    chat's in one module.
13. **The ES|QL text for a sequence** counts the first and then events per key
    (`STATS ... SUM(is_first), SUM(is_then)`) with a comment saying Agentic SOC checks the order
    and the `within` bound in code; the text is for an analyst to run elsewhere and is never run
    by Agentic SOC. A `first_seen` text groups by the address and says Agentic SOC compares its
    /24 or /64 range.
14. **Demo**: "Walk me through this morning's review" waits for part 2 (the Demo reports and
    `hunt_reports`). The promptbooks' later steps are not planned (only the first steps are in the
    spec); the Demo answers a run with chips for the next library hunt and the rare process names.
    Background-dependent Demo figures (kind counts, the number of new sign-in pairs) drift with the
    wall clock, so `test_hunt_demo_chat.py` matches them by pattern; storyline figures are exact.
15. **The probe's `_id` composite source**: the fake accepts it; Elasticsearch 8 refuses aggregating
    on `_id` by default (`indices.id_field_data.enabled`). No primitive groups by `_id`, and the
    probe reports the refusal as a difference that does not matter to hunting.

## 4. What items 7 to 9 must do

- **Item 7 (HUNT-07, `agents/chat_hunt.py`)**: parse the header's `hunt` field
  (`parse_hunt_outcome`): drop a fifth state, unknown finding refs and ATT&CK ids outside the
  bundle, read `behaviour` as `behavior`; in the engine's `_finish`, when the turn ran `run_hunt`,
  compare with `run_hunt_outcome(observation)` and add "The hunt's own outcome was {state}." with
  `matches_code` false when they differ; build the AI callout (`provenance: ai`, tones of HUNT-D12,
  never `success`) and the data-gap block from `observation["data_gaps"]`; add `ChatResponse.hunt`,
  store and replay it, and mirror the type in `webui/src/lib/types.ts`. The Demo planner should
  then write a `hunt` header for `hunt_run` answers (the state is `observation["outcome"]`).
- **Item 8 (HUNT-08, the gate)**: per December use case, run its library hunts with `run_hunt` or
  `hunt_analyze` on `load_corpus(build_corpus(0, NOW, profile="full"))` over
  `corpus.manifests[uid].window` (the review profile has no manifests); the data-gap variants
  (`variant="data_gap:HUC-03"`, `HUC-08`) must read `failed_no_data` with the fields named; HUC-14
  ends Invalidated; the low-and-slow spray is missed and recorded; then flip the nine December
  statuses to `tested`, add the scripted planner over the real engine, wire the "Hunt evaluation
  gate" lane and `check_ci_contract`, and add `HUNT_REQUIRE_LOGS_LANE`.
- **Item 9 (PUSH-01 and readiness)**: the readiness sentences exist in `hunt_targets.py`
  (`NOT_ELASTICSEARCH_*`, `RING_KEEPS`, `NO_EVENT_FEED_REVIEW`, `ALERTS_ONLY_REVIEW`,
  `INDICES_UNLISTED_REVIEW`, `SKIP_REASONS`); write the PUSH-01 document and use those constants
  in the Console and docs rather than new wording.
- **Part 2**: add `"where"` to `investigator_logs.ADAPTER_PASSTHROUGH_KEYS` with the `where` input
  of `search_logs` and `log_stats` (HUNT-D27, through `hunt_grammar.model_where`); build the review
  on `review_sources`, `read_native` with `ReadOptions(read_class=READ_CLASS_REVIEW, deadline,
  reserve_s, before_send, record)`, `read_ring`, the primitives, `hunt_outcome` and `rotate`; add
  `hunt_reports` (`hunts:read`, reads no source) and the `daily_review` starter; the Demo reports
  and "walk me through this morning's review".
- **CHATUI**: map `HUNT_PROMPTS` through `book(slug, 'hunt', title, steps, tools)` at the end of
  `STARTER_PROMPTS` in `prompt-library.ts`.

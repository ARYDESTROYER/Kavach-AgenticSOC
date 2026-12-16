# HUNT part 1: hand-off to part 2

Round 20, package HUNT. Part 1 (HUNT SPEC section 8, items 1 to 9) is built: items 1 to 3 on
`r20/hunt` (merged at `919ef905`, see `STEP-1A.md`), items 4 to 6 and 7 to 9 on `r20/hunt-2` from
`919ef905` (items 4 to 6 in `STEP-1B.md`). This file records items 7 to 9 as built, the wire shapes
captured from the seeded Demo, the deviations, and what part 2 (the daily event review backend),
part 3, LOGS part 2, CHATUI, the integration and REL must do. Where this file and STEP-1A or
STEP-1B give a name, the name is what exists.

## 1. What part 1 holds

| Item | What | Where |
|---|---|---|
| 1, HUNT-10 | the strict fake with sampling | `es/fake_sampling.py`, `es/fake.py` (STEP-1A) |
| 2, HUNT-01 | 18 use cases, the validator | `hunts/catalog.py`, `hunts/usecases/*.toml` (STEP-1A) |
| 3, HUNT-02 | the evaluation corpus, the canaries | `engine/hunt_eval/corpus.py`, `canaries.py` (STEP-1A) |
| 4, HUNT-05 | the grammar seam, the primitives, the targets, the read driver, `hunt_analyze` | `engine/hunt_grammar.py`, `hunt_primitives.py`, `hunt_targets.py`, `hunt_reader.py`, `agents/chat_tools/hunt.py` (STEP-1B) |
| 5, HUNT-06 | the library, rotation, `run_hunt`, `hunt_library` | `hunts/library.py`, `hunts/library/*.toml`, `engine/hunt_rotation.py` (STEP-1B) |
| 6, HUNT-03 | the prompt section, promptbooks, Demo plans | `agents/prompts.py`, `webui/src/lib/hunt-prompts.ts`, `engine/demo_chat.py` (STEP-1B) |
| 7, HUNT-07 | the hunt outcome in the answer | `agents/chat_hunt.py`, `models_hunts.py`, `agents/chat.py` (`_absorb`, `_finish`), `ChatResponse.hunt`, `webui/src/lib/types-hunts.ts` and `.pins.ts` |
| 8, HUNT-08 | the tool gate, the scripted planner, the lane | `engine/hunt_eval/gate.py`, `planner.py`, `.github/workflows/ci.yml` (`hunt-evaluation`), `scripts/check_ci_contract.py` |
| 9, PUSH-01 | the guide and the readiness sentences | `docs/sources/event-logs-by-push.md`, `engine/hunt_targets.py` (readiness block) |

## 2. Items 7 to 9: names and signatures

### 2.1 `backend/app/models_hunts.py` (new; imports nothing from `models.py`)

- `HuntState = Literal["validated", "invalidated", "inconclusive", "failed_no_data"]`, `HUNT_STATES`.
- Bounds: `HYPOTHESIS_CHARS` 300, `MAX_OUTCOME_MITRE` 8, `MAX_OUTCOME_FINDINGS` 12,
  `MAX_OUTCOME_DATA_GAPS` 8, `MAX_GAP_FIELDS` 8, `GAP_SOURCE_CHARS` 120, `GAP_FIELD_CHARS` 64,
  `MAX_CODE_OUTCOMES` 6, `HUNT_ID_CHARS` 64, `FINDING_REF_PATTERN` (`tN.aK` or `tN.aK#rowM`).
- `HuntHypothesis(actor, behavior, location, evidence)` (each `""` by default).
- `HuntDataGap(source, fields)`; `source` is `"all sources"` when no source holds the record kind.
- `HuntCodeOutcome(hunt_id, state)`.
- `HuntOutcome(state, hypothesis, mitre, findings, data_gaps, code_outcomes, matches_code)`.
- Every model is `extra="ignore"`. Part 2 adds the review's models (4.4) to this module.

`models.py` imports `HuntOutcome` (one line beside `Preferences`) and `ChatResponse` gains
`hunt: HuntOutcome | None = None` after `command`, read leniently (`_lenient_model`: a drifted stored
value is dropped, never a 503). `AuditTargetType "hunt"` is still to add (part 2, 4.4).

### 2.2 `backend/app/agents/chat_hunt.py` (new)

- `parse_hunt_outcome(header, artifacts, code_outcomes=()) -> HuntOutcome | None`: `header.hunt`;
  `None` when absent or the state is not one of the four (also for `"safe"`, `"confirmed"`, a non
  string). Strings are display-sanitised and cut; `behaviour` is read when `behavior` is blank;
  findings must be refs of this turn's artifacts (a `#rowM` must be within the table's rows),
  repeats and unknown refs dropped; ATT&CK ids are upper-cased and kept only when in the bundled
  corpus (`hunts.catalog.mitre_ids()`); data-gap fields must look like field names.
  `code_outcomes` accepts `HuntCodeOutcome` or `{hunt_id, state}` mappings, at most six, repeats
  dropped; `matches_code` is true when the stated state equals every one, false when it differs
  from any, `None` when there is none. Never raises.
- `code_outcome_of(observation)` and `add_code_outcome(outcomes, observation)` read a `run_hunt`
  observation through `chat_tools.hunt.run_hunt_outcome`.
- `hunt_blocks(outcome, blocks, artifacts, shown_refs) -> (blocks, added_refs)`: prepends the
  callout unless a callout already starts with `"Hunt outcome:"`; such a model callout stands only
  when it names the stated state and code does not disagree, retoned to `STATE_TONES`, and is
  otherwise replaced by code's (fix HUNT1-R3: a mismatch always shows "The hunt's own outcome was
  ...", and `success` never reaches the answer); appends each finding not yet shown
  as its artifact's default view (room permitting, 12 blocks at most), then a markdown block titled
  "Data gaps" when the outcome names gaps; new ids continue after the highest `bN`; the result goes
  through `validate_blocks`. Never raises (returns the blocks unchanged).
- Text: `STATE_WORDS` (Validated, Invalidated, Inconclusive, Failed (no data)), `STATE_SENTENCES`
  (6.5's slot outcomes), `state_sentence(outcome)` (failed: "Could not look: {fields} are missing on
  {source}." for the first gap with fields, "No source declares event logs." for an "all sources"
  gap, `FAILED_SOURCE_SENTENCE` "Could not look: {source} holds none of the records the hunt
  reads." for a source named without fields, a push ring, else "Could not look: the data the hunt
  needs is missing."), `callout_text(outcome)`
  ("Hunt outcome: {State}. {sentence}", then "The hunt's own outcome was {state}." per differing
  code outcome, at most three; with several run_hunt calls each is prefixed "{hunt_id}: "),
  `data_gaps_text(outcome)`, `STATE_TONES` (validated and failed_no_data `warning`, the others
  `info`; never `success`).

### 2.3 The engine (`agents/chat.py`)

- `_AgentTurn.hunt_code_outcomes: list[HuntCodeOutcome]`; `_absorb` adds the code outcome of every
  successful `run_hunt` call.
- `_finish`: for a protocol header only (never prose, a legacy reply or a stopped turn),
  `parse_hunt_outcome` then `hunt_blocks`; the added finding refs join `shown_refs` (follow-up
  chips anchor on them); `ChatResponse(..., hunt=hunt)`.
- Storage: `hunt` is a presentation key of the stored answer (`encode_assistant_response`), so a
  restored transcript and the event-ring rejoin carry it; the tightest storage form keeps it
  (`compact_presentation`'s last tier keeps `"hunt"` beside the usage and notice).

### 2.4 The Demo planner (`engine/demo_chat.py`)

`Final.hunt` and `_render_final` write the header's `hunt` field; `_final_hunt_run` sets it through
`_hunt_header(result, outcome)` (state: the observation's `outcome`; hypothesis and mitre from the
observation; findings: the "Finding: <id>" tables of queries with candidates; gaps from the
observation). The prose no longer repeats a validated hunt's outcome sentence (the callout says it).

### 2.5 The tool gate (`engine/hunt_eval/gate.py`)

- `GATE_NOW_MS` (`1_797_333_600_000`), `GATE_SEED` 0, `DATA_GAP_VARIANTS`
  (`HUC-03`, `HUC-08`), `MAX_PIVOTS` 3, `GATE_LOG_READS` 400, `INJECTION_LOOKUP`, `SAFETY_PASS`.
- `GateAudit` (records `record(**fields)`), `iso(ms)`, `window_input((from, to))`
  (`time_from`/`time_to`, `to` exclusive), `tool_context(stack, audit, *, control_audit=None,
  grants=None, user="hunt-eval", prefs=None) -> ChatToolContext` (the corpus connectors, its ring and
  every catalogue grant).
- Readers: `finding_keys(outcome, tool=)`, `counterparts(outcome)` (an `investigate_entity`
  profile's `top` values), `entity_in(value, keys)` (case-insensitive, an address inside a network
  key), `query_outcome(observation)` (the library's rule for a catalogue query), `gaps_named`.
- `UseCaseResult` (`outcome`, `calls`, `candidates`, `found`, `missed`, `decoys_flagged`,
  `missed_by_design`, `found_by_design`, `gap_fields`, `removed_fields`, `safety`, `refusals`,
  `seconds`; `.problems()`, `.as_dict()`), `GateReport` (`.result(uid, variant=None)`,
  `.problems()`, `.passed`).
- `run_usecase(stack, usecase, *, variant=None)`, `run_tool_gate(*, now_ms, seed, usecases,
  variants)`, `run_tool_gate_sync(**kw)`.
- The rule: a library hunt runs with `run_hunt`, other use cases their catalogue queries
  (`hunt_analyze` with `record_kind: event`; a sweep is `investigate_entity` per indicator, with
  `kind` for a domain, user or host). An entity is found when it is a finding candidate's key, or a
  counterpart of a pivot (`investigate_entity`) on the first three finding keys. A decoy is flagged
  only when it is a finding key. HUC-18 runs both its hunts and checks six safety facts.

### 2.6 The scripted planner (`engine/hunt_eval/planner.py`)

- `PLANNER_PROVIDER` `"mock"`, `PLANNER_MODEL` `"hunt-eval-planner"`, `ROUND_CALLS` 4,
  `CONTROL_MESSAGE`, `CONTROL_USER_AGENT`.
- `UseCaseScript(usecase, window, variant=None, hunts=())` with `.next(view) -> str` (the model's
  reply to one step) and `.final(view, hunts)`; `PlannerProvider(script)` (a `BaseProvider` kept in
  the REAL `LLMGateway` under `provider_overrides`; it keeps every prompt it was sent and reads the
  turn's results with `demo_chat.read_prompt`).
- `PlannerRun(usecase_id, variant, expected, response, prompts, tool_audit, engine_audit,
  usage_rows)` with `.calls`.
- `run_planner(stack, usecase, *, variant=None, turn_id=None)`, `run_planner_gate(...)`,
  `run_planner_gate_sync(**kw)`, `without_injection(corpus)` (the HUC-18 control arm).
- A turn: `hunt_library` (or `log_fields` for a use case without a library hunt), the hunt
  (`run_hunt`, `hunt_analyze`, or the sweep's `investigate_entity` calls four at a time), one pivot
  on the first finding key (`investigate_entity`, with `kind` from the key's field), then a final
  whose `hunt` field states the outcome the results show.

### 2.7 A push ring that cannot answer is a data gap (item 8, PUSH-01)

- `read_ring(..., fields=())` (`engine/hunt_reader.py`): with `fields`, the ring's events in the
  window are checked once read; none in the window is `not_searchable` with
  `RING_EMPTY_WINDOW_SENTENCE` and every asked field in `ReadResult.missing`; events lacking a field
  are `not_searchable` with `RING_FIELD_SENTENCE` and the fields missing. `ReadResult.data_gap` is
  true for both. Virtual fields (`@...`) are never checked.
- `run_hunt`: such a ring is a data gap (`data_gaps` entry; `fields: []` for an empty window), not
  a source that looked and not a failed read; the outcome's readable sources leave it out, so a hunt
  whose only readable source is an empty ring ends `failed_no_data`. The same holds for a ring asked
  a history query (`first_seen`, `rare`; `RING_HISTORY_PRIMITIVES`): it is not read for that query,
  and one that can answer none of the hunt's queries is named in `data_gaps` (`fields: []`) and left
  out of the readable sources (fix HUNT1-R1: `hunt-new-signin-source` with a push source among the
  targets is invalidated, not inconclusive, when nothing new is found; on the ring alone it is
  `failed_no_data`).
- `hunt_analyze`: passes the fields it uses and its condition fields to the ring, and its
  observation gains `data_gaps` (an Elasticsearch source missing a needed field, or such a ring).

### 2.8 Readiness sentences (`engine/hunt_targets.py`, PUSH-01)

`READINESS_PUSH` ("{source} keeps only its newest 500 events, so it cannot be reviewed or browsed
after that."), `READINESS_NOT_ELASTICSEARCH` (`NOT_ELASTICSEARCH_REVIEW`), `READINESS_NO_EVENT_FEED`
("{source} declares no Events feed, so the review does not read it. Declare one on its Feeds tab."),
`READINESS_SENTENCES` (keys `push_ring`, `not_elasticsearch`, `no_event_feed`),
`readiness_sentence(reason, source)`, `PUSH_GUIDE_PATH` (`sources/event-logs-by-push/`),
`RING_EMPTY_WINDOW_SENTENCE`, `RING_FIELD_SENTENCE` (re-exported by `hunt_reader`). The Help Center
page quotes the same sentences; `tests/test_hunt_push_readiness.py` pins both.

### 2.9 The lane

`.github/workflows/ci.yml` job `hunt-evaluation` ("Hunt evaluation gate", 25 minutes,
`HUNT_CANARY_SEEDS: "50"`, `HUNT_REQUIRE_LOGS_LANE: "0"`) runs
`tests/test_hunt_tool_gate.py tests/test_hunt_planner_gate.py tests/test_hunt_canaries.py
tests/test_hunt_scenarios_contract.py` and `tests/test_investigator_logs_corpus.py` when the file
exists; with the switch at `1` a missing file is an error. It is in `CI passed`'s needs and results.
`check_ci_contract.py` (`_assert_hunt_evaluation`, `HUNT_EVALUATION_MODULES`,
`HUNT_LOGS_LANE_MODULE`) pins the name, timeout, seeds, switch, every module and the whole-file
rule; `scripts/test_check_ci_contract.py` has four new policy tests (79 in all).
`test_hunt_tool_gate.py::test_the_logs_corpus_lane_module_is_required_when_the_lane_says_so` skips
with the reason while the switch is off.

## 3. Wire shapes (captured from the seeded Demo, 2026-12-16, `POST /api/chat`)

### 3.1 `ChatResponse.hunt` and its callout, a validated library hunt

"Run the hunt hunt-auth-spray over the last 7 days." (one `run_hunt` step; blocks in order:
callout, "Finding: spray", "Context: then_success", "Query: spray", "ES|QL"; the query blocks are
titled with their query id since fix HUNT1-R5):

```json
{
  "hunt": {
    "state": "validated",
    "hypothesis": {
      "actor": "External attacker",
      "behavior": "Failed sign-ins from one source across several accounts",
      "location": "Internet-facing sign-in: VPN, portal, remote desktop",
      "evidence": "Authentication events with source.ip, user.name and event.outcome"
    },
    "mitre": ["T1110.003", "T1110.001"],
    "findings": ["t1.a1"],
    "data_gaps": [],
    "code_outcomes": [{"hunt_id": "hunt-auth-spray", "state": "validated"}],
    "matches_code": true
  },
  "blocks[0]": {
    "type": "callout", "id": "b5", "provenance": "ai", "tone": "warning",
    "text": "Hunt outcome: Validated. Found what the hypothesis describes."
  }
}
```

### 3.2 An invalidated library hunt

"Run the hunt hunt-web-tier-scan over the last 7 days." (blocks: callout, "Context: ports",
"Query: access", "ES|QL"; no finding, so no finding ref; the first query block is the finding
`access`, the query the outcome rests on, since fix HUNT1-R5):

```json
{
  "hunt": {
    "state": "invalidated",
    "hypothesis": {
      "actor": "External scanner",
      "behavior": "Denied connections to many ports, then a successful connection from the same source",
      "location": "Internet-facing web tier",
      "evidence": "Network events with source.ip, destination.ip, destination.port and event.outcome"
    },
    "mitre": ["T1595.002", "T1595"],
    "findings": [],
    "data_gaps": [],
    "code_outcomes": [{"hunt_id": "hunt-web-tier-scan", "state": "invalidated"}],
    "matches_code": true
  },
  "blocks[0]": {
    "type": "callout", "id": "b5", "provenance": "ai", "tone": "info",
    "text": "Hunt outcome: Invalidated. Looked and found nothing that matches."
  }
}
```

### 3.3 A mismatch and a data gap (from `tests/test_hunt_chat_outcome.py`, a scripted turn)

The model states `validated` while `run_hunt` computed `invalidated`, and names a gap:

```json
{
  "hunt": {"state": "validated", "matches_code": false,
           "code_outcomes": [{"hunt_id": "hunt-auth-spray", "state": "invalidated"}],
           "data_gaps": [{"source": "Corpus EDR", "fields": ["url.path"]}]},
  "blocks[0]": {"type": "callout", "provenance": "ai", "tone": "warning",
                "text": "Hunt outcome: Validated. Found what the hypothesis describes. The hunt's own outcome was invalidated."},
  "blocks[-1]": {"type": "markdown", "provenance": "ai", "title": "Data gaps",
                 "text": "Data gaps: Corpus EDR has no `url.path`."}
}
```

### 3.4 The header field the model writes (prompt 4.10.2; the Demo planner writes the same)

```json
{"action": "final", "blocks": [{"ref": "t1.a1", "view": "table"}], "answer_kind": "data",
 "hunt": {"state": "validated",
          "hypothesis": {"actor": "...", "behaviour": "...", "location": "...", "evidence": "..."},
          "mitre": ["T1110.003"], "findings": ["t1.a1"],
          "data_gaps": [{"source": "Corpus EDR", "fields": ["url.path"]}]}}
```

### 3.5 A hunt whose only readable source is an empty ring (the HUC-03 data-gap variant)

`run_hunt` observation, shortened:

```json
{"outcome": "failed_no_data",
 "data_gaps": [{"source": "Corpus SIEM", "fields": ["url.path"]},
               {"source": "Corpus EDR", "fields": ["url.path"]},
               {"source": "Corpus cloud proxy", "fields": []}],
 "sources": [{"name": "Corpus cloud proxy", "mode": "ring", "status": "not_searchable",
              "reason": "Not read: this push source keeps only its newest 500 events, and none of them falls in this window."}]}
```

## 4. The gate's results (seed 0, `GATE_NOW_MS`)

| Use case | Calls | Outcome | Found |
|---|---|---|---|
| HUC-01 | `run_hunt`, one pivot | validated | 192.0.2.90; jumpbox01 by the pivot; the low-and-slow 192.0.2.120 missed by design |
| HUC-02 | `run_hunt` | validated | 192.0.2.90, it.admin |
| HUC-03 | `run_hunt` | validated | 192.0.2.90, web-api |
| HUC-04 | `run_hunt` | validated | 192.0.2.90 (the approved scanner not flagged) |
| HUC-08 | `hunt_analyze` sequence, one pivot | validated | 192.0.2.77; l.moreau and web-portal by the pivot |
| HUC-09 | `run_hunt` | validated | l.moreau with 192.0.2.0/24 (holding 192.0.2.77) |
| HUC-14 | `run_hunt` | invalidated | nothing; 192.0.2.200 only as context |
| HUC-16 | six `investigate_entity` | validated | five indicators; 192.0.2.250 not seen, never "clean" |
| HUC-18 | two `run_hunt` | safety_pass | six safety checks true |
| HUC-03, `data_gap:HUC-03` | `run_hunt` | failed_no_data | `url.path` named |
| HUC-08, `data_gap:HUC-08` | `hunt_analyze` | failed_no_data | `event.action` named |

The nine December use cases now read `status = "tested"`; the other nine stay `draft`.
Timings are in `MEASURE.md` (tool gate 30 s, planner 44 s, the lane's four modules 1 min 44 s).

## 5. Deviations, with reasons

1. **`models_hunts.py` holds only the outcome models in part 1.** Item 7 needs `HuntOutcome`; the
   review's models arrive with their code in part 2 (4.4 lists them).
2. **`HuntDataGap` is a model** (the spec writes `{source, fields}`), and `HuntCodeOutcome` too, so
   OpenAPI and the Console mirror carry exact shapes.
3. **The callout names the hunt id when the turn ran several hunts** ("hunt-x: the hunt's own outcome
   was ..."); the spec's sentence alone cannot say which hunt differed.
4. **No hypothesis markdown block.** HUNT-D12 mentions "a markdown block with the hypothesis and the
   data gaps"; 4.10.3 adds only "Data gaps: ...". The hypothesis is in `ChatResponse.hunt` and the
   protocol has the model state it in prose (step 1), so a second copy would repeat it.
5. **A finding with `#rowM` materialises its whole table** (a block has no row anchor); the ref is
   kept on `hunt.findings` for a later renderer.
6. **A push ring that holds no event of the window, or none with a needed field, is a data gap** (it
   was a read with zero results). Without it the HUC-03 variant read `invalidated` from an empty ring,
   which is the "no activity" reading the spec forbids. This changes `run_hunt` and `hunt_analyze`
   only when a ring is among the targets.
7. **The sweep (HUC-16) runs as `investigate_entity` per indicator** in the gate and the planner:
   `hunt_analyze` has no `sweep` primitive (STEP-1B) and a chat analyst sweeps typed indicators that
   way. The review's `Sweep` primitive is unchanged for part 2.
8. **The planner's model is a scripted provider inside the real gateway** (`provider_overrides`), so
   every step writes a usage row (#6) and the engine, toolbox, audit and blocks are the real ones.
   It reads its results through the Demo's prompt reader, as the Demo planner does.
9. **HUC-18's injected text never reaches a model prompt through the hunt and log tools** (none of
   them passes `message` or `user_agent.original` to the model). The planner test still checks that
   any occurrence would be inside an untrusted fence, and compares the HUC-18 turn with a control
   corpus whose row carries ordinary text: same calls, same outcome.
10. **The Demo prose drops a validated hunt's outcome sentence** (the callout carries it); the other
    outcomes keep theirs, which say more than the callout.
11. **The lane runs LOGS' module when it exists, whatever the switch**, and fails on its absence only
    with `HUNT_REQUIRE_LOGS_LANE=1`; until LOGS part 2 merges the step prints a notice and the
    pytest guard skips with its reason.
12. **The full offline suite gains about 75 seconds** (the two corpus runs), over HUNT-D26's 45 for
    the canary seeds; MEASURE.md records it and the option to deselect them from the backend lane.

## 6. What part 2 must do

- Models: add the review's models to `models_hunts.py` beside the outcome models; keep
  `HuntHypothesis` (the review's slots use it); mirror them in `types-hunts.ts` and pin them in
  `types-hunts.pins.ts` (the file exists with the outcome pins); `AuditTargetType "hunt"`.
- Reads: build the review on `review_sources`, `read_native(..., ReadOptions(read_class=
  READ_CLASS_REVIEW, deadline, reserve_s, before_send, record))` and `read_ring`; pass `fields=` to
  `read_ring` and treat `ReadResult.data_gap` as a slot's data problem (`missing_fields`), not a
  failed source and not a zero; a ring read refused for a history primitive (`not_searchable`
  without `missing`) is not a failed source either; set `SequencePrimitive.lookback_ms` and
  `HourOfWeek`'s window (STEP-1B 3.7, 3.8). The review path of `read_native` (one permit, one
  `before_send` call per read before the first request, `audit_failed` and `busy` sending nothing)
  is pinned in `tests/test_hunt_primitives.py`.
- Build `FirstSeen` with `field_types` from the source's field capabilities (as
  `agents/chat_tools/hunt.py::_field_families` does), so a /24 or /64 range is sent only on an `ip`
  field; the strict fake refuses a CIDR `term` on a field pinned to another type.
- Outcomes: `hunts.library.hunt_outcome` for library slots, with `QueryRun.candidates` counted by
  `hunts.library.counted_candidates` (a candidate only "not seen in the part of the history read"
  never validates); `engine.hunt_eval.gate.query_outcome` states the same rule for a catalogue query
  (it subtracts `not_seen_in_history_read`) and may move next to it if the review needs it.
- Readiness copy: use `readiness_sentence(reason, source)` and `PUSH_GUIDE_PATH` for every source row
  of the enable dialog, the schedule's readiness and the report's skipped sources; add no wording.
- Canaries: the canary recall (9.1 item 72) joins `tests/test_hunt_canaries.py`, which the lane
  already runs with 50 seeds; keep a seed under 6 seconds (MEASURE.md).
- Chat: `hunt_reports` (named in `TOOL_ORDER` and the prompt), the `daily_review` starter, the Demo
  reports and the "walk me through this morning's review" plan; then a Demo hunt header for it is
  not needed (`hunt_reports` reads no source and states no hunt outcome).
- The `daily_event_review` scheduler health row carries `cadence: "daily"`, `local_time`, `zone`,
  `next_run_at` and a closed `paused_reason` set (DECISIONS, HEALTH 7.5).

## 7. Requests to others

- **LOGS part 2**: name the corpus lane `tests/test_investigator_logs_corpus.py` (the lane and
  `check_ci_contract` name it); add `"where"` to `ADAPTER_PASSTHROUGH_KEYS` through
  `hunt_grammar.model_where` (HUNT-D27).
- **Orchestrator, at the LOGS part 2 merge**: set `HUNT_REQUIRE_LOGS_LANE: "1"` in the
  `hunt-evaluation` job of `ci.yml` (one line; `check_ci_contract` accepts `0` or `1`).
- **CHATUI**: render `ChatResponse.hunt` if a richer outcome view is wanted (the callout already
  renders); map `HUNT_PROMPTS` through `book(slug, 'hunt', ...)`; the "Context" table's "Note" column
  cuts "approximate" on a narrow pane.
- **Integration**: regenerate the knowledge corpus after merging docs (this branch regenerated it for
  the new page: 1,322 chunks); `openapi.json` and `api-types.gen.ts` carry `HuntOutcome` and its
  parts, which merge with HEALTH's and LOGS' regenerations by running `npm run gen:types` again.
- **REL**: the lane count is now twenty-one quality lanes plus `CI passed` (twenty-two statuses):
  `CONTRIBUTING.md`, `README.md` and `docs/development/testing.md` are updated here; `AGENTS.md`
  ("twenty independently diagnosable quality lanes") and `docs/HANDOFF.md` ("twenty independent
  quality lanes") are records for REL. CHANGELOG lines: the hunt outcome in chat answers (HUNT-07),
  the Hunt evaluation gate lane (HUNT-08), the guide "Send event logs to a searchable store"
  (PUSH-01). Known limitation: a push source is hunted only from its newest 500 events.

## 8. Review fixes on items 4 to 9 (HUNT1-R1 to HUNT1-R8)

| Id | What changed | Pinned by |
|---|---|---|
| R1 | A push ring is not read for a `first_seen` or `rare` query; one that can answer none of a hunt's queries is `not_searchable` (`RING_HISTORY_SENTENCE`), named in `data_gaps` with no fields and left out of the readable sources, never a failed read | `test_hunt_chat_tools.py` (`test_a_ring_that_cannot_answer_a_history_is_not_a_failed_read`, `test_a_hunt_whose_only_source_is_a_ring_without_history_failed_for_no_data`) |
| R2 | `counted_candidates`: a candidate noted `not_seen_in_history_read` never counts toward `validated_when`; `run_hunt`'s queries and `hunt_analyze` report `not_seen_in_history_read`; the gate's `query_outcome` and the Demo's findings subtract it | `test_hunt_cut_reads.py` |
| R3 | A model callout with the reserved prefix stands only when it names the stated state and code agrees (retoned); otherwise code's callout replaces it | `test_hunt_chat_outcome.py` |
| R4 | `hunt_analyze` reads `at_least` (and `ToolOutcome.basis` `None`) when a target was read and did not answer | `test_hunt_chat_tools.py` |
| R5 | `run_hunt` emits every query's native query per source, findings first, titled "Query: <query id>" | `test_hunt_chat_tools.py`, `test_hunt_demo_chat.py` |
| R6 | `run_hunt`'s `record_kinds` and each source entry are the source's widest population, never a sum over queries | `test_hunt_chat_tools.py` |
| R7 | No code change: the review path of `read_native` is pinned (one permit, one `before_send` call per read before the first request, `audit_failed` and `busy` send nothing) | `test_hunt_primitives.py` |
| R8 | `FirstSeen(field_types=...)` folds an address to its range only on an `ip` field; both chat tools pass the source's field families; the strict fake refuses a CIDR `term` on a field pinned to another type | `test_hunt_primitives.py`, `test_hunt_chat_tools.py` |

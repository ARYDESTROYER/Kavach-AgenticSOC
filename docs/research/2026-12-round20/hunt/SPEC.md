# Round 20 HUNT: hunting foundations and the daily event review at 06:00

Package HUNT of Round 20, branch `claude/round20` (from `92ace0fe`, Round 19's merge into
`Testing`). Folds into the untagged 0.2.1 Testing candidate, which is released to `main` after this
round merges (R20-D1), so everything here must be release-ready.

Inputs, built on and not redone: `docs/research/2026-12-round19/hunting/PLAN.md` (Part B, B.1 to
B.13; Parts C and D where they bear; Part E stages 1, 3 and 4; Part G; the proposed contracts; the
critique resolution) and `docs/research/2026-12-round18/hunting/PLAN.md` with its research report
(the 18 use cases, the hunt and use-case formats, the evaluation harness). Every code fact below was
re-read on `92ace0fe` and is cited as `path:line`; where the tree changed since the plan, the
current line is cited and the change is named in section 3.

This revision answers the independent critique (`docs/research/2026-12-round20/hunt/CRITIQUE.md`,
1 blocker, 33 majors, 28 minors). Every point was checked against the code and the sibling specs;
section 12 lists each one as resolved or declined and how. Decisions HUNT-D33 to HUNT-D46 are new in
this revision. The LOGS spec was revised against its own critique at the same time; where that revision
settled an interface the HUNT critique raised (LOGS-D7 audits chat reads before the send, LOGS-D16 and
LOGS 4.12 adopt HUNT's corpus contract with two added fields, LOGS-D33 fixes the names and the merge
order, and lead mode moves to LOGS part 1), this spec binds to the revised LOGS text.

Sibling packages this one depends on or meets: **LOGS** (investigator log access v2, the record-kind
helper, the shared read limiter INV-03, the send seam, the corpus lane that consumes HUNT-02),
**CHATUI** (the chat page, owns `webui/src/soc/chat/**`), **HEALTH** (the Settings Health page, reads
the scheduler row), **REL** (release notes, shared docs, screenshots). Section 7 lists every shared
file, the section each package edits and the merge order. Where this spec cites the LOGS spec it
writes `LOGS 4.4` (a section) or `LOGS-D7` (a decision).

Sizes: **S** up to a day, **M** two to four days, **L** five to eight.

---

## 1. Scope and non-goals

### 1.1 The operator's words, mapped

| The operator said | What this package does | Items |
|---|---|---|
| "Yes go ahead do the things. The 6am one and stuff." | The daily event review: every morning at 06:00 in the operator's time zone, one background run reads the previous day's event logs (not the alerts), finds leads by code, writes a report with references and counts, sends an Inbox notice and a Standup line. Off by default; one click to turn on. | REV-01 to REV-05 |
| "...the agent randomly goes through the event logs, not the alerts, all the events and searches for something specific, idk, random event review, sampling, threat hunting" (Round 19's ask, which "the 6am one" refers to) | A seeded, stratified random sample of the day's events scored by code, rare values, first-seen pairs, an indicator sweep and two library hunts a day; a telemetry check from the same sample. | REV-02, REV-03, HUNT-05, HUNT-06 |
| "or atleast the ability for agent to browse all logs/ events in the siem so that investigation can be better" | The analysis primitives (`distinct`, `sequence`, `first_seen`, `rare`, `sample`) and the hunt library are chat tools, so the chat agent can hunt over every Elasticsearch source and push source, whatever the feeds declare (HUNT-D3, HUNT-D37). The investigator's own browsing is LOGS. | HUNT-05, HUNT-06, HUNT-03 |
| "hopefully the chat agent can distinguish between alerts and event logs?" | Every hunt tool labels what it read as alert, event or undeclared (LOGS' record kind, one rule, `engine/record_kind.py`) and takes a record-kind filter; the hunt protocol in the chat prompt sits after LOGS' "Alerts and event logs" section and points to it. The review reads declared event records only. | HUNT-03, HUNT-05, HUNT-D3 |
| "While development, pls share screenshots occasionally" | Demo screenshots of a hunt answer at the end of part 1, and of the Hunts page (Reports, a report, Leads, Schedule, Metrics) in both themes at the end of part 3. | 10.6 |
| "ensure all updated docs and things are in place" | Help Center pages, the generated use-case page, API and permission references, What's new highlight text, known limitations and a DEPLOY rollback line, handed to REL in the exact words. | HUNT-09, section 10 |
| Agent "goes through" the events (the agent's part) | The investigator triages the top three leads each morning in lead mode, writing a note with grounded event references; off by default, inside the run's caps and the AI budget; built in part 3 on LOGS part 1's lead mode (HUNT-D18). | REV-08 |

### 1.2 In scope (plan item ids)

| Id | What | Size | Part |
|---|---|---|---|
| HUNT-10 | Fake Elasticsearch sampling support, strict mode | M | 1 |
| HUNT-01 | Use-case catalogue: TOML schema, validator, all 18 use cases | S | 1 |
| HUNT-02 | Evaluation corpus builder, with daily-review canaries and 124 investigator scenarios in the contract LOGS 4.12 reads (HUNT-D33) | M | 1 |
| PUSH-01 | Event logs by push: the guide, the readiness wording, the limitation | S | 1 |
| HUNT-05 | `hunt_analyze` (`distinct`, `sequence`, `first_seen`, `rare`, `sample`), the bounded history read, the filter grammar under `FieldPolicy.MODEL` | M | 1 |
| HUNT-06 | Hunt library v1: format, validator, six built-in hunts written by us, `hunt_library` and `run_hunt` | M | 1 |
| HUNT-03 | The hunt protocol in the chat system prompt, six hunt promptbooks (data), Demo answers | M | 1 |
| HUNT-07 | The hunt outcome in the answer header | S | 1 |
| HUNT-08 | The CI tool gate and the scripted planner over the corpus | M | 1 |
| REV-01 | Schedule: settings, the `hunts` KV schedule document, the wall-clock loop, the day claim, states, catch-up, enable route, permissions | M | 2 |
| REV-02 | The `hunt_run` job, the read plan, reports, notices, the Standup line | M | 2 |
| REV-03 | The random stratified review and the telemetry check | M | 2 |
| REV-05 | Leads: grades, the review sample, precision, Promote, Investigate, Mark benign (backend) | M | 2 |
| REV-04 | The Hunts page and the enable flow | L | 3 |
| REV-08 | Lead triage by the investigator, off by default (cut if LOGS' lead mode is absent, HUNT-D18) | M | 3 |
| HUNT-09 | Help Center | M | 3 |

### 1.3 Non-goals (and where they live)

- The investigator's own log access v2 (INV-01 to INV-05), the shared per-source read limiter
  (INV-03), the send seam (`announce_send`, `before_send_scope`), `tools/es_query.py`,
  `tools/enrich.py` and the record kind on the chat log tools' rows: **LOGS**. HUNT consumes them
  (section 4.11).
- The chat page's look and layout and any new answer renderer: **CHATUI**. HUNT's answer output
  uses block kinds that already render (HUNT-D12).
- The narrative and lead-group ranking slot (REV-06), intel-triggered sweeps and several schedules
  (REV-07), the `beacon`, `stack` and `outlier` primitives, the live benchmark job (and its ledger
  surface), ES|QL execution with a real Elasticsearch CI lane, saved hunts and bookmarks, Sigma
  import, the lab emulation runs: ROADMAP section L, later. This package renders ES|QL text for copy
  only (HUNT-06).
- Hunting on OpenSearch, Wazuh and the reserved native connectors: not in this round (HUNT-D37).
- An event store for push sources (Part C, D20): not built. PUSH-01 is the guide and the honest
  wording.
- Entity activity records instead of candidate cases (Part D, ACT-01 and ACT-02): not touched.
- Model-written query bodies: never. The model chooses primitives, fields and parameters, and may
  write filter conditions (`where`, `first`, `then`) in the restricted filter grammar, which code
  parses and checks against the fixed model field list (`connectors/filter_grammar.py:123-135`) and
  compiles with bound values; code builds every request body (Round 18 plan section 5 item 1,
  HUNT-D27).
- Multi-replica general safety (ROADMAP K item 21): the day claim is safe across replicas; the
  read limiter and the in-memory caches are per process, as today.

---

## 2. Decisions

Each decision has its reason. Where it refines or departs from the plan, it says so. Decisions
changed by the critique say so in section 12.

**HUNT-D1. R20-D1 applied: storage and dependencies.** Everything folds into 0.2.1 with no version
change. Storage is one new KV namespace, `hunts`, plus eight more properties in the existing config
mapping exception (the opaque `hunt_*_json` fields, stored and never indexed, beside
`case_file_data`, `es/indices.py:414-418`), so a daily report of up to 256 KiB is not indexed as
text 90 times over. No new index, table, migration or runtime dependency: TOML is read with the
standard library's `tomllib`; the webui adds no package. Reason: R20-D1, and the plan's #12 line
(B.9).

**HUNT-D2. R20-D5 applied: the non-negotiables.**
- #1: every read goes through the source's scoped read-only client (`engine/log_rows.py:538-552`,
  `open_pull_connector`) and, for a native source, through LOGS' send seam
  (`ElasticConnector._send_logs`, LOGS 4.5); push sources are read from their in-memory ring only.
- #2, the review: every source read of the daily review has its `ES_QUERY` row written with
  `record_strict` **before** its first request is sent, by the review's `before_send` callback that
  LOGS' `announce_send` awaits once per watched read record (LOGS 4.5); a failed write raises, sends
  nothing, and the read answers "Not read: the audit log could not be written." (HUNT-D7).
- #2, chat: the chat hunt tools read through the chat registry and the connector, so they get what
  LOGS-D7 (revised) gives every chat read: chat's own `before_send` callback, set by
  `ChatToolbox.execute` with `read_class_scope("chat")`, writes one durable `ES_QUERY` row per source
  read before the send (`tool_input.status` `"sent"`, a `read_id`), and chat's Round 18 end-of-call
  row (`agents/chat_tools/registry.py:436-520`) carries the outcome with the same `read_id`, which
  readers fold (LOGS-D25). A failed pre-send write refuses that read. The hunt tools enter
  `read_scope(source_id)` around each `source_read` record (`agents/chat_tools/logs.py:1286-1303`),
  as the chat log tools do (LOGS 4.4).
- Every grade, promotion, suppression, schedule transition, report view and download is audited
  before it is visible.
- #3: `decide()`, `engine/risk.py` and `engine/signatures.py` are byte-identical. The review never
  calls `decide()` on its own initiative; Promote creates a case held for a person
  (`decision_by = ANALYST`, attach-only, `engine/ingest.py:235-244`); Investigate is a run a person
  asked for, so `decide()` decides as for any manual run, and the dialog says the auto-close
  policy applies.
- #4: Promote on a signature with an open case attaches and never opens a second case.
- #6: the only model calls are REV-08's, one gateway call each on the new `hunt` ledger surface,
  never `surface="chat"` with `role="chat"`, the only budget-exempt pair
  (`llm/gateway.py:62-74`).
- #7, #9: the model sees counts, top values and at most five fenced sample rows per read; every
  log value is fenced and joins the taint ledger; on the Hunts page entity values, field names,
  queries and model text render as plain text.
- No write tool anywhere; chat stays read-only.

**HUNT-D3. R20-D4 applied: alerts, events and undeclared records.**
- **One source of truth.** A record's kind is `alert` (an alerts-role feed, or a push source
  declared alerts), `event` (a feed or push source that declares the events role) or `undeclared`
  (no declaration). The rule is LOGS': `engine/record_kind.py` (`record_kind_of(ev, *,
  simulated=False)`, `feed_record_kind`, `push_source_kind`, `source_kind_indices`, LOGS 4.3), over
  the stamp at
  `connectors/elastic.py:731-738` (`role_declared` only when a stored feed names its role), the push
  declaration (`engine/events_routing.py:319-328`, `engine/ingest.py:1243-1255`) and the rule
  sheet's `_event_role` (`api/routes_rule_summary.py:307-320`), which LOGS turns into a wrapper of
  the same helper. HUNT imports it and has no fallback copy: every HUNT part that reads a record
  kind starts after LOGS part 1 has merged (section 8).
- **The scheduled review reads declared event records only.** Per source it reads the indices LOGS'
  `source_kind_indices(...).indices("event")` files under `event` (a pull source for which it answers
  `None` is "Not reviewed: its indices could not be listed."), and push sources whose
  `push_source_kind` is `event` (a ring, filtered in Python); every request also carries `NOT event.kind:(alert OR signal)`, so
  alert documents inside an events index are left out, those of older Elastic rule engines
  (`event.kind: signal`) included. A source with no declared event index is **not reviewed** and is
  listed "Not reviewed: this source does not say which feeds hold event logs. Declare an Events feed
  on its Feeds tab." The plan read all indices of a source without feed declarations (the
  grammar's `@role:events` matches everything there, `connectors/filter_grammar.py:1691-1695`, and
  `engine/log_explore.py:422-437` files an index without a feed under events); that would call
  undeclared records events, which R20-D4 forbids. This is the one departure from the plan in this
  area.
- **Chat hunt tools read any kind and say which.** `hunt_analyze` takes `record_kind` (`any`,
  `event`, `alert` or `undeclared`; default `any`). `run_hunt` takes `record_kind` (`auto`, `event`,
  `alert`, `undeclared` or `any`; default `auto`): `auto` reads the hunt's own kind (`event` for all
  six built-ins) on the sources that declare it and, only when no target source declares it, reads
  the records whose feed declares no role instead, labelled so ("No source declares event logs, so
  this hunt read records whose feed declares no role."); an explicit `event` never falls back and
  ends `failed_no_data` with the gap "no source declares event logs". Every observation carries a
  per-source `record_kinds` count and one of the sentences "This hunt read event logs only.", "This
  hunt read {kinds}." (from LOGS' `kinds_sentence`) or the fallback sentence above. The scheduled
  review never falls back. Reason: the operator asked to browse all logs, and an existing SIEM
  attachment often declares no role; reading those records labelled as undeclared answers the ask
  without calling them events.

**HUNT-D4. Off by default (Round 19 D22), owned by a person.** The review is the one autopilot
default that stays off: it reads a whole day of the customer's SIEM. A person holding
`hunts:manage` and `sources:read` (and the manage floor while role-based access is off) turns it on
in one click after a passing source test, with a fresh sign-in, and becomes its owner. The owner,
the owner's account generation, the state, the enable instant, the seed salt and the day records
live only in the `hunts` schedule document; `Preferences.hunting` holds the plan and no identity
(plan B.5, critique PLAN-C03). A scheduled run's owner must hold `hunts:manage`, `hunts:run` and
`sources:read` in both access modes: the job carries all three in `required_permissions` and the
loop checks the same (HUNT-D36). Reason: no service principal, and a schedule that fails closed
when its owner loses authority.

**HUNT-D5. Strict mode in the fake is opt-in, not opt-out.** The plan made strict mode the default
with old tests opting out. `InMemoryESClient` also runs in production paths: the default state
backend (`state.py:5368`), the Demo Elasticsearch source (`engine/demo_elastic.py:298`), the Demo
runtime (`engine/demo_runtime.py:219`), the runbook trial stack
(`engine/runbook_trial_shadow.py:538`, `:993`) and the replay stack
(`engine/replay/stack.py:401`, `:522`), and 250 test files construct it. A raising default would
break Demo pages on any unsupported key. So `InMemoryESClient(strict=True)` raises
`UnsupportedFakeQuery`; the default stays lenient; every HUNT test, the corpus, the tool gate and
LOGS' corpus lane construct the fake strict, and a test pins that every request body the review and
the hunt tools build passes strict mode. The clock resolves `now` bounds only when a clock is passed
(4.12.7), so the lenient default is unchanged.

**HUNT-D6. The corpus is new and separate from the Demo.** `engine/hunt_eval/corpus.py` builds its
own estate (modelled on the Round 19 Demo corpus, `engine/demo_event_logs.py:1-16`) with injected
storylines for the December use cases, decoys, canaries and the investigator scenarios, values from
RFC 5737 ranges and `.example` domains, in two profiles (`full`, which also holds the investigator
scenarios, and `review`, 4.12.6).
The Demo generator and the Demo events corpus are untouched, so Demo transcripts and their tests
stay pinned.

**HUNT-D7. What one "read" is.** One read is one primitive call against one source. It may send
several requests (paging, and for `sequence`, `first_seen`, `rare` and `sample` a bounded later
phase whose body is built only from the earlier phases' keys and never from new input), at most 12,
each within the per-primitive request budget of 4.12.4. One read is one `read_scope` (LOGS 4.4),
which takes the limiter permit once and opens and watches one read record (`connectors/base.py`
`watch_sent_query`, `:179-201`), so LOGS' `announce_send` awaits the `before_send` callback once per
read (LOGS 4.5); a ring read, never metered, watches its own record. One `ES_QUERY` row is
written before the first request: `query_text` the first request body as canonical JSON (at most
4,000 characters), `tool_input` the read id, the slot, the primitive, the window, the declared
phases, the request budget and the KQL rendering of its conditions. The outcome (requests sent, each
body's SHA-256, counts, basis, duration) goes on the slot's `hunt.slot_finished` row (the review) or
chat's end-of-call row with the same `read_id` (chat, LOGS-D25), so a read has exactly one pre-send
row. The read deadline
(`read_deadline_seconds`) covers the permit wait and every request of the read. Reason: the plan's
"paging inside a read counts once" (B.6), made precise for multi-phase primitives and bound to
LOGS' seam.

**HUNT-D8. Exactness of the primitives, and what a cut read may claim.** `sequence` is exact up to a
stated bound: phase 1 finds keys with both conditions and a possible order (`min`/`max` of
`@timestamp`); phase 2 reads the timestamps of at most 50 events of each condition per key for at
most 100 keys and checks "A then B within W" in Python; a key with more than 50 events of a
condition reads "checked the first 50" and the result is "at least". `distinct` counts with
`cardinality` at `precision_threshold` 3,000: near exact below it, labelled "approximate" above.
`first_seen` and `rare` read the history filtered to the window's values only (plan B.3 item 8).
Any cap hit, a timed-out request or a failed shard (`connectors/elastic.py:133-150`) makes the
basis "at least", never exact. Two rules follow from what a cut read can and cannot show:
- **A cut history read never makes a lead.** A candidate whose history request was cut (a timeout,
  a failed shard, a cap) is not new or rare, only "not seen in the part of the history read": it is
  listed among the candidates with that sentence, scores 0 for the components that history feeds
  (`first_seen`, `rarity`, `outside_hours`, `busy`), and is not a lead (4.12.4).
- **A cut window read never makes an invalidation.** When any window read of a slot or a hunt was
  cut and no candidate was found, the outcome is `inconclusive`, never `invalidated`, for every
  slot and every hunt (4.12.2, 4.12.5b). A candidate found in a cut window read is real and still
  counts.

**HUNT-D9. Lead scoring refined: one table, one floor, a volume term.** Every lead's score is
computed by code from one table (4.8.4). The random review keeps the plan's components (indicator
40, first-seen pair 25, rarity up to 20, failure then success 15, outside usual hours 10) and adds
**busy beyond usual: 15** (the entity's events, failures left out, in that local hour at least 10
times its 14-day hour-of-week median and at least 50 events), read from the same hour-of-week
request the plan already makes for "outside usual hours". Reason: without it a burst such as DNS
tunnelling (360 queries in two hours from one workstation, `engine/demo_event_logs.py:239-261`)
scores 20 on rarity alone, under the 25-point floor, and the review misses the clearest event-only
threat in the Demo. Failures are left out of `busy` so a scan or a spray (denied or failed traffic)
is never "busy" (4.12.5 step 5d); those are found by the library hunts and the indicator sweep. The floor
applies to random-review leads; slot leads are leads by their method's own criteria and the score
only ranks them.

**HUNT-D10. First-seen pairs, scoped and ranked.** Two pair kinds: (`user.name`, source address
range) on successful sign-ins (`event.category:authentication AND event.outcome:success`), and
(`user.name`, `host.name`) on events of both fields whose `event.outcome` is not `failure`.
Addresses compare as /24 (IPv4) and /64 (IPv6) (plan B.3 item 6). The plan's third kind
(`host.name`, `process.name`) is dropped: on the Demo estate 60 workstations and 8 routine processes
make about 480 pairs against a few hundred process events of history, so about twenty process pairs
a day are "first seen" by chance (`engine/demo_event_logs.py:61-70`, `:144-155`), and rare processes
are what slot 3's rotation and slot 4's rarity on `process.name` find. First-seen leads rank by pair
kind (a successful sign-in first), then by the **prevalence** of the second value in the history
(how many distinct users the address range or host had, fewest first, read in the same `first_seen`
read), then by the hash tie-break. Reason: a failed sign-in from a new range is a spray signal the
library hunts read; a first-seen success is the account-takeover signal (HUC-09); an account acting
with success on a host no one else touches is the Demo's Administrators change
(`engine/demo_event_logs.py:262-281`); and ranking by prevalence makes the pinned leads independent
of hash ties.

**HUNT-D11. Six built-in hunts, ours, and the licence position.** The six are written from scratch
in our TOML format, cite only `attack.mitre.org`, and map to December use cases: auth spraying
(HUC-01), failures then success (HUC-02), web exploitation then upload (HUC-03), one source behind
several attack types (HUC-04), a sign-in from a new source (HUC-09) and scanning of the web tier
(HUC-14, the benign trap, expected Invalidated). Every query's filter grammar text is written in
4.12.2 and checked by the grammar in a test. HUC-01 keeps the Round 18 research thresholds (at least
3 accounts and 10 failures, `docs/research/2026-12-round18/hunting/RESEARCH.md:566`; PLAN-C25).
Licence position (Part F question 12, recommended answer adopted as the rule for any later hunt):
Splunk ESCU and MITRE CAR (Apache-2.0) and the OTRF ThreatHunter-Playbook (MIT) may inspire a hunt
rewritten in our format with attribution in its `references` and, for the Apache-2.0 sources, a
NOTICE entry; never Elastic's hunting content (ELv2), Sigma rule text (DRL 1.1, import only, later)
or GPL text such as RITA. None of the six adapts third-party text, so no NOTICE change ships in this
round; the validator refuses a `references` URL outside an allowlist (`attack.mitre.org`,
`github.com/splunk/security_content`, `car.mitre.org`, `github.com/OTRF`).

**HUNT-D12. The hunt outcome uses blocks that already render, marked as the assistant's.**
HUNT-07's header field `hunt` is parsed and validated by the engine and materialised as existing
block kinds (a `callout` with `provenance: ai`, a `markdown` block with the hypothesis and the data
gaps, and the findings as artifact refs), plus a structured `hunt` object on `ChatResponse` for the
evaluation harness and a later renderer. The state is the model's reading, so the callout is marked
`ai` (`agents/blocks.py:236`, `callout` is an AI-authored type); when the turn ran `run_hunt`, code
compares the stated state with the code-computed outcomes of those runs and, on a mismatch, the
callout adds "The hunt's own outcome was {state}." (4.10.3). Tones: validated `warning`,
invalidated `info`, inconclusive `info`, failed_no_data `warning`; never `success`, which would read
as "safe". Reason: CHATUI owns `webui/src/soc/chat/**`; this needs no Console change and cannot
conflict with the chat rebuild; and Round 7's provenance tags keep the model's claim apart from
code's.

**HUNT-D13. The Console side of promptbooks is a plain data module.** The six hunt promptbooks live
in a new `webui/src/lib/hunt-prompts.ts` (outside `chat/**`) as plain data, `HUNT_PROMPTS:
readonly {slug, title, steps, tools}[]`, with no import from the chat package (the `book` and
`starter` helpers are module-local in `webui/src/soc/chat/composer/prompt-library.ts:164-178`).
Joining them is one import and one spread line that maps each entry through `book(slug, 'hunt',
title, steps, tools)` at CHATUI's marked insertion point at the end of `STARTER_PROMPTS`
(`chatui/SPEC.md` CHATUI-D19, 7.4), applied after CHATUI part 1 merges. The backend side (the
prompt, the dynamic starter, the Demo plans) is HUNT's.

**HUNT-D14. Chat can read the morning review.** A read-only chat tool `hunt_reports` (needs
`hunts:read`, reads the `hunts` store only, never the SIEM) answers "what did this morning's review
find?" with counts, outcomes and lead entity values, each fenced and added to the turn's taint
ledger so `lookup_indicator` refuses them (`agents/chat_tools/taint.py`); AI notes are left out of
the observation (the answer links the report instead). A dynamic starter in a new family
`daily_review` (kind `platform`, needs `hunts:read` and the `hunt_reports` tool) offers it when a
scheduled report from the last 36 hours has a lead. It is a new family, not an extension of the
existing `hunt` family (`engine/chat_starters.py:164-191`): `FamilyNeeds` are per family, so adding
`hunts:read` to `hunt` would hide the ATT&CK hunt starter from roles without it, and hiding one
family for a day would hide both. CHATUI already maps the icon `daily_review` (CHATUI-D19). Reason:
the operator asked for the 06:00 review and for a chat agent that knows alerts from events; the
review's leads are the natural chat follow-up, at $0 of SIEM load.

**HUNT-D15. The read limiter, the seam and the record kind are LOGS'; HUNT has no fallback copies.**
The review runs every native read inside `async with read_scope(source_id,
read_class=READ_CLASS_REVIEW, deadline=<read start + read_deadline_seconds>, reserve_s=<half the read
deadline + 1 s>)` (LOGS 4.4, `READ_CLASS_REVIEW` in LOGS' `constants.py` block), the limiter's lowest
class: at most `floor(0.2 * R)` review grants a minute per source (24 at the default
`caps.max_log_reads_per_minute_per_source` of 120), nothing while an investigation read waits at that
source, and a wait of at most `min(deadline - now - reserve_s, 20 s)`, so half the read's time is
left for its requests; a refusal raises `SourceBusy` and the read answers "Not read: the source was
busy." Chat hunt tools run inside chat's `read_class_scope("chat")`, which chat's registry sets, and
enter `read_scope(source_id)` per read (LOGS 4.4). The plan's fallback token bucket and the earlier
fallback record-kind helper are dropped: HUNT part 1 from item 4 onwards, and all of parts 2 and 3,
start after LOGS part 1 has merged (the round's backend merge order is LOGS part 1, HUNT part 1, LOGS
part 2, HUNT part 2, LOGS-D33), so there is never a second implementation of a LOGS rule.

**HUNT-D16. Notices: a personal in-app category, an organisation channel trigger.** In-app uses a
new `NotificationCategory.HUNT_REPORT`: on for the owner and for the person who pressed Run now
(unless that person has explicitly muted the category, which is honoured), off for every other
holder of `hunts:read` until they turn it on. The Inbox preferences matrix lists the category with
the label "Daily event review" and shows it off by default for everyone but the owner
(`webui/src/soc/pages/Inbox.api.ts:146-167`). Email, Slack, Teams, Telegram and webhook channels
carry the same one-line notice and a link through a new organisation trigger
`notifications.triggers.on_daily_review` (off by default), with a sixth preloaded, overridable
template `daily_review` (`notifications/templates.py`) and a row in the Notifications editor
(`webui/src/soc/components/NotificationsEditor.tsx`). The plan asked for a channel choice per person
under the category; channels are organisation-level today (`notifications/dispatch.py:549-640`,
`config.py:4017-4029`) and no other category offers a personal channel, so a personal channel choice
would be a new notification model. Recorded as a refinement. The channel line carries counts, the
date, the zone and a link, never a log value.

**HUNT-D17. Promote creates a held case through one new pipeline method.** The pipeline gains
`register_held_candidate`, which runs the existing candidate registration under the signature lock
and the case write hold (`agents/pipeline.py:2221-2330`) **without** the analyst-policy close that
`_register_candidate_held` runs first (`agents/pipeline.py:2263-2277`): a person asked for a case,
so a declared-benign policy does not close it at once; when a policy matches, the history entry and
the answer say so (`policy_matched: true`, "A declared-benign policy matches these events. The case
stays open because you opened it."). In the same held section it sets `decision_by = ANALYST`, the
assignee, an `assigned` history entry (`{"event": "assigned", "ts", "by", "to"}`) and a
`hunt_promoted` history entry, so no poll can attach and forward between the writes, and a promoted
case that was Event activity leaves it with a start time that Round 19's clocks read
(`engine/events_routing.py:729-783` counts an `assigned` entry as the person's mark). The case's
`source_surface` is `investigate` (a person started it, `constants.py:630-635`); no new enum value.
The hunt label is the history entry, never `awaiting_reason`, which the attach path rewrites.

**HUNT-D18. REV-08 ships off by default, on LOGS part 1's lead mode, on HUNT's own isolated stack.**
Lead triage runs LOGS' v2 log access in lead mode (`build_log_access_run(factory, cluster, prefs,
...)` with `tenant_log_tool_context_factory(state)` and `LogAccessOptions(opening="entity_only",
opening_entities=..., cap=3, actor="daily_event_review", actor_type="service", on_behalf_of=<owner>,
surface="hunt", read_class=READ_CLASS_REVIEW)`, LOGS 4.10 and 4.12, built in LOGS part 1) on HUNT's
own small isolated stack in
`engine/hunt_triage.py`, built from the parameterised replay pieces (`IsolatedCaseStore` and
`DualUsageStore(surface=...)`, `engine/replay/stack.py:186-285`) and the pure spend rule
`spend_block` (`engine/runbook_trial.py:598-641`), with its own spend guard reading
`surface_spend_today("hunt")`. It does not reuse `TrialStack` or `TrialSpendGuard`, which read the
`runbook_trial` surface directly (`engine/runbook_trial_shadow.py:247-271`, `:446`, `:994`) and
which HUNT may not edit. Every usage row of a triage call is on the `hunt` surface. It is off
(`hunting.slots.lead_triage = false`); the switch is refused (`409 hunt_triage_unavailable`) when
LOGS' lead mode is absent. "The injection gate has passed" means the CI test of 9.1 item 82, never
a runtime switch. It is built in part 3, which starts after LOGS part 1 (where lead mode lives,
LOGS-D33); if LOGS part 1 shipped without lead mode, REV-08 is cut, the switch reads "Not available in
this version" and a known limitation says so. It never needs `investigator_logs.mode = v2`; lead
mode is its own entry point.

**HUNT-D19. Push sources: honest, not stored.** A push source declaring events is reviewed from its
500-event ring (`engine/ingest.py:1134`) "on ring basis", with the sentence "keeps only its newest
500 events, so it cannot be reviewed or browsed after that" in the report, the source readiness and
the enable dialog. PUSH-01's guide tells the operator to forward event logs to Elasticsearch and add
that as a pull source (D20). A ring read announces itself through LOGS' seam
(`announce_send(None, "ring", source_id=..., metered=False)`, LOGS 4.5), so its row is written before
the ring is read, and a ring reference is re-read from the ring by id
(`api/routes_log_event.py:197-198`).

**HUNT-D20. The Demo shows seven seeded morning reports.** `engine/demo_hunts.py` computes the last
seven daily reports (reviewed dates one to seven days before the Demo's start date) through the real
review engine over the Demo Elasticsearch source and its Round 19 events corpus, in UTC (the zone
the Demo corpus is built in), with `history_days = min(14, days of corpus before the window)` and a
fixed Demo seed salt. It computes them lazily on the first read, single flight, and keeps them in
memory; the time is measured (9.4). The expected leads are pinned in a test for seven Demo start
weekdays (4.13). The Demo's metrics document is seeded directly (4.13). Every write answers
`409 hunt_demo_readonly`. No real schedule runs in Demo (`state.py:3029-3042`).

**HUNT-D21. Placement and entry cost.** Hunts is a child of the Workspace rail item beside Entity
investigation and Reports (`webui/src/soc/registry.tsx:310-324`), reusing an icon the registry
already imports, with its page a lazy chunk (`webui/src/soc/hunts/**`). It costs at most 200 B of
entry chunk, measured on a stamped build; if the margin is short, bytes are freed in the same change
(plan B.11).

**HUNT-D22. One editor for the plan.** `PUT /api/settings` answers `409 hunting_moved` when a request
changes `hunting` (the pattern of `_guard_rbac_settings_change`, `api/routes.py:2389-2414`). The
guard compares the validated `hunting` with the stored one repaired against the validated document's
source list, so a request that removes a source (which the load repair then drops from
`hunting.sources`, HUNT-D39) is not a change to `hunting`. The generic All settings page leaves
`hunting` out (`CURATED_SECTIONS`, `webui/src/soc/pages/settings/advanced-schema.tsx:55-89`), and the
Settings Automation section gains a "Daily event review" group that shows the state and opens the
Hunts page Schedule tab.

**HUNT-D23. The role floors mirror the default matrix, action by action.** While role-based access is
off every signed-in user is unrestricted (`api/deps.py:572-577`), so a floor applies, as Team
activity's does (`api/routes_team.py:74`, `:235-252`): manage-level actions for Super admin and SOC
manager; run-level actions also for Analyst tier 2, Analyst tier 1 and Responder; reading also for
Auditor. A route that also needs a case grant applies that grant's own floor, read from the default
matrix (`rbac/policy.py:441-532`): Investigate needs `cases:reinvestigate` (Super admin, SOC manager,
Analyst tier 2); Promote needs `cases:write` (every run-floor role) and, when the assignee is not the
caller, `cases:assign` (every run-floor role). So turning role-based access on with the default
matrix changes nothing for any route. The plan left Responder out of the run floor.

**HUNT-D24. `hunt_run` is never submitted through `POST /api/jobs`.** Only the schedule loop and
`POST /api/hunts/runs` create it; `POST /api/jobs` answers `422 hunt_run_not_submittable`. Reason: the
review needs the schedule document's claim and the plan checks, which the generic route cannot do.

**HUNT-D25. A report is written as the run goes.** The report's two documents are created when the
run starts and updated after each slot (strict CAS), so a restart loses at most the slot in flight:
the job journal resumes the remaining slots (`engine/jobs.py:687-739`) and the slot that was
`processing` is failed closed, which makes the run `partial`.

**HUNT-D26. The CI gate is its own lane, with a time budget.** A new CI lane "Hunt evaluation gate"
runs HUNT-08's tool gate and scripted planner, the canary recall over 50 seeds, HUNT's scenario
contract test and LOGS' corpus lane module `tests/test_investigator_logs_corpus.py` (LOGS 9.3), named
explicitly, never "when present" (LOGS part 2 merges after HUNT part 1, LOGS-D16): from the
commit that merges LOGS part 2 the lane sets
`HUNT_REQUIRE_LOGS_LANE=1`, which makes a missing LOGS module a failure, and `check_ci_contract.py`
pins the module in the lane's command. The same tests run in the full offline suite with 5 canary
seeds (environment variable `HUNT_CANARY_SEEDS`, default 5, the lane sets 50). Time budget (measured
in part 1 before the seed counts are fixed, 9.4): one canary seed at most 6 seconds on the CI runner,
the 50-seed run at most 5 minutes, the tool gate at most 2 minutes, the scripted planner at most 3
minutes, the lane's job timeout 25 minutes; the 5 seeds add at most 45 seconds to the full suite. If
a measurement is over, the seed count is lowered (never below 30 in the lane) and the coarser recall
resolution is recorded in MEASURE.md. The lane joins the fail-closed `CI passed` aggregate. Reason:
a diagnosable lane (AGENTS section 8, CI acceptance) and a full suite that stays fast.

**HUNT-D27. The grammar for chat's log tools is HUNT's contract, wired after LOGS.** HUNT-05 gives
its own tools a `where` input in the filter grammar under `FieldPolicy.MODEL`
(`connectors/filter_grammar.py:115-135`, `:1341-1343`) through `engine/hunt_grammar.py`.
Adding the same `where` to `search_logs` and `log_stats` touches `_LogFilters`
(`agents/chat_tools/logs.py:230`), which LOGS edits; HUNT makes that edit in part 2 after LOGS part 1
merges, confined to the input class and the compile seam, and in the same change adds `"where"` to
LOGS' `ADAPTER_PASSTHROUGH_KEYS` in `agents/investigator_logs.py` (one line, as LOGS 4.10 and LOGS 7.3
ask), with a test that the investigator's `where` is checked under `FieldPolicy.MODEL`. HUNT gives
LOGS `grammar_text(...)` so INV-02 can fill `EvidenceQuery.grammar`. `@role` and `@source` in a
model's `where` are refused (`field_not_allowed`): the record kind is chosen only by `record_kind`
and the sources only by `source_id` or `all_sources`, so the two can never disagree.

**HUNT-D28. No narrative slot.** REV-06 (narrative and lead-group labels) is not built; only REV-08
calls a model. Reason: the plan's sequencing puts it last ("the riskiest part, adding the least")
and the operator's asks are met without it.

**HUNT-D29. History honesty.** `first_seen` and `rare` state the history they actually had: the
earliest event the source returned inside `hunting.history_days` (14). When the source keeps less,
the report reads "History: {n} days (the source keeps no older events)", and a pair is "not seen in
{n} days", never "never seen". The hour-of-week read always uses 14 days, whatever `history_days`
says (4.12.5).

**HUNT-D30. Run now is the actor's, inside an allowance.** Run now runs the plan over the last 24
hours ending `now - ingestion_delay` as the person who pressed it (the run's owner for audit), at
most `hunting.max_manual_runs_per_day` (2) per UTC day across all people, never counting the
scheduled run; one `hunt_run` at a time (`409 hunt_running`). The allowance and `active_run` are set
in one CAS write and both are undone (the allowance refunded, `active_run` cleared) when the job
cannot be created (HUNT-D35).

**HUNT-D31. R20-D2 applied: HUNT supplies LOGS' evidence.** The investigator's default rule is
LOGS', and its corpus lane runs on HUNT-02's investigator scenarios in HUNT's CI lane (HUNT-D26).
HUNT owns the scenarios' content and determinism in the contract LOGS consumes (HUNT-D33); LOGS owns
the arms, the margins and the verdict. The scenarios are part 1, so LOGS' lane can run on them as
soon as HUNT part 1 merges.

**HUNT-D32. R20-D3 applied.** The 06:00 review ships in this round (stages 1, 3 and 4), off by
default with one-click enable after a passing source test (HUNT-D4); the Demo shows seven seeded
morning reports (HUNT-D20); REV-08 ships off by default inside the run's caps and the daily budget
with its injection tests, or is cut and recorded (HUNT-D18).

**HUNT-D33. One corpus contract with LOGS, frozen.** The critique found HUNT's scenario shape and
LOGS' first-draft consumer disagreeing. The revised LOGS spec settles it in HUNT's direction (LOGS-D16,
LOGS 4.12, LOGS 5.11): LOGS reads `build_corpus(seed, now_millis, *, profile="full") -> Corpus`,
`load_corpus(corpus) -> CorpusStack` and `Corpus.scenarios`, each scenario with `id`, `category`,
`cluster` (`entity_kind`, `entity_value`, `rule`, `member_refs`, `first_ms`, `last_ms`),
`truth_refs`, `expected_verdict` and `notes`, the six categories `other_source`, `other_role`,
`older_than_24h`, `aged_out`, `rule_grouped` and `injection`, plus two fields HUNT adds,
`Corpus.verdict_cues` and `Corpus.injection_marker`. 4.12.6 states the contract as typed
dataclasses, the profile (`full`), the expected verdict of every scenario by category and the cue
rules LOGS' scripted verdict reads; the orchestrator freezes both specs to that text before either
part 1 starts, and a change to it needs both specs changed in the same commit. HUNT supplies **124**
scenarios, so LOGS' minimum of 100 survives exclusions, and every scenario has reachable truth, so
LOGS' reach assertion (at least 80% per category, LOGS 5.11 E4) is measurable in every category. HUNT
part 1 tests the contract structurally (9.1 item 12); from the merge of LOGS part 2, which comes after
HUNT part 1, LOGS' own lane test reads the corpus through its loader in HUNT's lane (HUNT-D26).

**HUNT-D34. Two dates, named.** A scheduled run has a **fire date** (the local date `D` at whose
`local_time` it fires) and a **reviewed date** (`D - 1`, the local day its window covers). The day
ring and the idempotency key use the fire date; the report, its index row, the leads' day document,
the copy ("Daily event review of {weekday} {reviewed date}"), the Standup line, the notices and the
Demo pins use the reviewed date. A manual run has no fire date; its reviewed date is the local date
of its window's end. Reason: the original text used "the date" both ways, which would put off-by-one
errors in the day ring, the missed-day copy and the Demo pins.

**HUNT-D35. Enabling never looks back; nothing sticks.** A fire date counts only when its fire
instant is at or after `enabled_at` of the current generation: enabling at 10:00 with a 06:00
schedule claims nothing today, enabling on a Sunday with `mon` to `fri` records nothing for Friday,
and re-enabling after a month records no missed days (the enable dialog's "Run once now" covers
today). `active_run` is cleared whenever its job is absent or terminal (at startup and on every
tick), when a manual run's job cannot be created (with the allowance refunded), and when a claim
waited past `catch_up_hours` without a job. A scheduled claim waits while a manual run is active,
inside `catch_up_hours`, then records `missed (busy)`. Reason: otherwise one failed job creation or
one crash in `finalize` answers `409 hunt_running` forever.

**HUNT-D36. "Owner lost" needs a successful read.** The owner check has three answers, from one
strict read of the users and custom roles documents: `alive`, `lost` (read successfully and the
account is inactive, its generation changed, a required grant or floor role is gone, or sign-in was
turned on with an owner recorded while it was off) and `unknown` (a read failed). Only `lost` pauses
the schedule. `unknown` at the loop skips the claim and retries next tick (past `catch_up_hours`:
`missed (owner_unverified)`); `unknown` during a run (the runner's `_permission_alive` answers false
on any read failure, `engine/jobs.py:586-602`) ends the run `failed (hunt_owner_unverified)` without
pausing. Reason: a KV blip must not turn the schedule off until someone notices.

**HUNT-D37. Which sources hunting reads.** The review and the chat hunt tools read sources of type
`elasticsearch` natively (the Demo Elasticsearch source included) and push sources from their ring.
OpenSearch and Wazuh sources (subclasses of the Elasticsearch connector,
`connectors/opensearch.py:20`, `connectors/wazuh.py:23`) are not read: `random_sampler` does not
exist on OpenSearch, the probe targets Elasticsearch 8.19 only, and Round 19 D37 already says Test
connection reads Elasticsearch only (`engine/source_test.py:256`). They are listed "Not reviewed: the
daily event review reads Elasticsearch sources and push sources only in this version." and the chat
tools answer `not_searchable` with "Hunting reads Elasticsearch sources and push sources only in
this version." Demo simulators that are not Elasticsearch are `not_searchable` the same way.

**HUNT-D38. Which entity a sampled event stands for.** The random review scores an event for one
entity chosen by code from its category (4.12.5 step 5): authentication and iam events by
`user.name`; process, file, registry, driver, library and package events by `host.name`; DNS events
by `host.name`; network and web events by `source.ip` when it is internal and by `host.name` (the
internal host reached) when the source is outside; other events by `host.name`, else `user.name`.
"Internal" is the rule of `engine/threat_context.py:253-262` (RFC 1918, loopback and link-local, never
the documentation ranges). An event with no entity scores only `indicator` and `rarity`. Reason:
with no rule, the Demo's web-tier scan (80 denied connections from `192.0.2.200` in 15 minutes,
`engine/demo_event_logs.py:301-324`) scored for its outside address would reach the floor and name
the HUC-14 trap as a lead.

**HUNT-D39. Settings are repaired on load, cross-field rules included.** Both preference loaders
answer any validation error with a full default `Preferences()` (`config.py:4312-4325`), which would
also reset `auto_close` and `rule_catalog`. So every `HuntingConfig` rule, cross-field ones included,
is repaired on load and checked strictly only in `PUT /api/hunts/schedule`: caps whose sum passes 40
are scaled down to fit; source ids that are not in `Preferences.sources` are dropped with a warning
(a `Preferences`-level after-validator, since only it sees both lists); a `local_time` earlier than
`ingestion_delay_minutes` after midnight is moved to that time. A schedule left with no source is
paused (`no_sources`) at the next tick (HUNT-D35, 4.8.1).

**HUNT-D40. The indicator sweep and its points use external indicators only.** Slot 1 sweeps the
watchlist (values a person typed, any kind) and, from cases a person classified true positive in the
last 30 days, only external indicators: addresses outside the internal ranges (HUNT-D38), domains,
hashes and URLs. A case's internal users, hosts and addresses are never swept and never score the
40-point `indicator` component; an event of such an entity gets the label "Entity had case {n}"
without points. Reason: a remediated victim host would otherwise make every one of its events a
40-point candidate for 30 days and fill the caps with known, handled entities.

**HUNT-D41. A report is two documents with byte budgets from their bounds.** The report core
(`r-<run_id>`: header, scope, plan, slots, leads) and the report detail (`x-<run_id>`: the queries,
the random review's strata and candidates, telemetry) are separate documents, each at most 256 KiB
after a fixed trimming order whose worst case is computed from the field bounds (4.8). The API
serves them as one `HuntReport`. Leads are also kept as compact rows in one document per reviewed
date (`l-<reviewed_date>`), which the Leads tab reads, and metrics in one document per month
(`m-<YYYY-MM>`). Reason: the single 256 KiB report could not hold its own worst case (about 440 KB of
leads alone at the old bounds), a 2,000-entry lead-state ring did not fit 256 KiB, and the Leads tab
would have read every report.

**HUNT-D42. The seed is salted.** The random review's seed is derived from a 32-byte salt held in the
schedule document (created at the first enable, never served by any route, export or SSE frame) with
the generation, the reviewed date and the source id; the derived seed is stored in the report after
the run, so a run is reproducible and tomorrow's sample cannot be predicted from what a reader sees.
The Demo uses a fixed Demo salt. Reason: the Round 17 trial sample is salted the same way.

**HUNT-D43. The job's status follows the report.** `_hunt_run` keeps the item journal
(`engine/jobs.py:687-739`: `checkpoint`, `begin_item`, `complete_item`) but finishes the job itself
with the report's state mapped: succeeded to `succeeded`, partial to `partial`, failed to `failed`
with the hunt failure code. Reason: a slot ending `not_run: read_limit` is not an item failure, so
the generic loop would finish the job Succeeded while the report reads Partial, and the Jobs page and
the Hunts page would disagree.

**HUNT-D44. Leads are one row per entity and pair.** `lead_key` is computed from the entity and the
pair only (4.8.3), so the same entity found by several methods is one lead listing every method; a
suppression is per method family and lead key, so Mark benign on a random-review lead never hides a
later indicator sighting of the same entity. Reason: the original key included the method family,
which contradicted "one key found by several slots is one row".

**HUNT-D45. Cost is withheld on the server.** `cost_usd` in reports, AI notes, slots, metrics, the
day ring and the spend plan is removed from every `/api/hunts/*` answer, download and `hunt.run`
frame for a caller without `cost:view` (`cost_withheld: true`), as Round 16 withholds spend
(`api/cost_text.py:10-15`). Every CSV cell goes through `defuse_formula`
(`engine/audit_export.py:442`).

**HUNT-D46. Hunting keeps its hour-of-week and history reads within the bucket caps.** The
hour-of-week read is one request with a `filters` aggregation (one filter per entity, at most 20)
each holding a `date_histogram` with `calendar_interval: 1h` in the schedule's zone over 14 days, so
it returns at most 20 x 336 = 6,720 buckets, under `COMPOSITE_MAX_BUCKETS` 10,000
(`connectors/elastic.py:471-472`) and the cluster's default bucket limit; folding to the 168 hours of
the week happens in Python. A calendar interval keeps hours aligned in zones with half-hour offsets
(the fake's calendar keyer honours `time_zone`, `es/fake.py:1336-1361`). `first_seen`'s history check
is a `filters` aggregation over at most 500 exact pairs a request, which cannot be cut by a bucket cap
(4.12.4).

---

## 3. Verified current state (on `92ace0fe`)

Every place this package changes or builds on. "Changed since the plan" marks a fact that moved
after the Round 19 plan was written.

### 3.1 Scheduling, jobs and the KV store

| Fact | Where |
|---|---|
| Three gated scheduler loops (tuner, campaign, batch) start in `_run_schedulers`; each ticks and re-checks its gate | `backend/app/state.py:2948-2966` (changed since the plan, which cited `:2825-2843`) |
| The shared gate: setup incomplete, kill switch or Demo keeps every real scheduler off; `polling_enabled` does not gate them | `backend/app/state.py:3029-3042` |
| Scheduler health rows are a fixed dict of names with attempt, success, error and processed; `scheduler_health()` builds the route's answer | `backend/app/state.py:158-171`, `:3061-3142` |
| `GET /api/schedulers/health` serves it under `automation:read` | `backend/app/api/routes_schedulers.py:15-27` |
| Job kinds; no hunt kind | `backend/app/constants.py:854-872` |
| Job statuses include `partial` | `backend/app/constants.py:875-883` |
| `JobAuthorityLost` codes `job_demo_mode`, `job_permission_lost`, `job_reauth_expired`; `account_generation(username, created_at)` | `backend/app/engine/jobs.py:94-109` |
| The handler map in `_execute`; `checkpoint` re-checks lease, cancel, Demo, live grants and step-up | `backend/app/engine/jobs.py:440-466`, `:529-573` |
| `_permission_alive` returns true while role-based access is off (so a role floor must be re-checked by the handler) | `backend/app/engine/jobs.py:575-652` (the `if not rbac.enabled: return True` at `:625`) |
| The item journal: a slot left `processing` after a crash is failed closed; `partial` when some items failed | `backend/app/engine/jobs.py:687-739` |
| Every job is projected to its actor's Inbox as "Background job · {kind}" by `publish` | `backend/app/engine/jobs.py:2120-2236` |
| `submit_job` validates by `_PARAM_MODELS[kind]`; grants per kind; fresh fields; creates through `state.jobs.create` | `backend/app/api/routes_jobs.py:384-399`, `:463-498`, `:693-861` |
| `MAX_JOBS` 1,000, `MAX_RETAINED_ARTIFACTS` 50; pruning drops a terminal job and its idempotency key | `backend/app/stores/jobs.py:40-43`, `:614-647` |
| One-active-per-actor is per actor only (`AUDIT_EXPORT`), not global | `backend/app/stores/jobs.py:64`, `:564-572` |
| KV pattern: one document per key, an opaque JSON field, a store tag field, `put_if_strict` with retries under a per-key lock, a per-process cache; the KV has no delete, a document is blanked | `backend/app/stores/source_tests.py:1-211` |
| KV interface (`get`, `put`, `put_if`, `mutate`, `factory_purge_strict`) and `kv_mutate_strict` | `backend/app/stores/base.py:1290-1371`, `:166-212` |
| Namespace constants; none for hunts | `backend/app/constants.py:45-398` |
| Resets clear namespaces by their store tag field (`_clear_source_tests`, `_clear_runbook_trials`) | `backend/app/engine/reset.py:621-716` |
| The Intelligence export catalogue lists `runbook_trials`; no hunts group | `backend/app/api/routes_export.py:700-765` |
| The config index mapping exception holds one property, `case_file_data` | `backend/app/es/indices.py:410-466` |

### 3.2 Settings, permissions, audit and notices

| Fact | Where |
|---|---|
| `SlaPolicy.timezone`, default `UTC` | `backend/app/config.py:1898-1918` |
| `zone_for(name)` returns a tzinfo and its effective name, UTC for empty or unknown; accepts a fixed offset | `backend/app/engine/time_windows.py:156-170` |
| `BudgetConfig` (daily 10.0, monthly none, `events_share` 0.6, `on_exceed` block) | `backend/app/config.py:1944-1971` |
| The repair-on-load pattern with a bounds table shared with the 422 write check | `backend/app/config.py:4156-4240` (`AutoCloseReviewConfig`) |
| `Preferences` has no `hunting` block | `backend/app/config.py:4309-4990` |
| `NotificationTriggers` (five case triggers) | `backend/app/config.py:4017-4029` |
| `PUT /api/settings` validates the merged document and calls `_guard_rbac_settings_change` | `backend/app/api/routes.py:2564-2660`, `:2389-2414` |
| Realtime topics and their grants | `backend/app/api/routes.py:451-472` |
| The reinvestigate route: `reserve_manual_run`, `_run_manual_investigation`, `spawn_mutation_task`, `202 {run_id, case_id, state}` | `backend/app/api/routes.py:9377-9500`; `backend/app/api/routes_investigations.py:81`, `:161`; `backend/app/state.py:332` |
| RBAC resources and the six default roles (`responder` gets what Analyst tier 1 gets plus approvals); no `hunts` resource | `backend/app/rbac/policy.py:51-100`, `:439-532` |
| While role-based access is off every signed-in user is unrestricted | `backend/app/api/deps.py:572-577` |
| Team activity's role floor and `403 team_activity_role_required` with an `ACCESS_DENIED` row | `backend/app/api/routes_team.py:73-74`, `:235-252` |
| `require_fresh_auth` | `backend/app/api/deps.py:1108-1140` |
| `audited_write` (audit first, then write, failure row) and `failure_action` naming | `backend/app/audit/write.py:218-260`, `:93-106` |
| `AuditDoc` has `actor_type` (`human`, `agent`, `system`, `service`), `tool_input`, `query_text`, `source_id`, `run_id`, `target`; no `requested_by` | `backend/app/models.py:2338-2345`, `:2529-2580` |
| `AuditTargetType` has no `hunt` | `backend/app/models.py:2340-2344` |
| The audit category table (one JSON file the webui contract test reads) | `backend/app/audit/event_categories.json:1-260` |
| Team activity counts only `actor_type` human rows | `backend/app/engine/team_activity.py:44-46`, `:478` |
| `NotificationCategory` (eight values, no hunt report) | `backend/app/constants.py:813-821` |
| In-app routing: an absent category entry delivers (default on) | `backend/app/notifications/dispatch.py:447-487` |
| Channel dispatch is case-shaped (`dispatch(case, trigger)`); `test_channel` sends a synthetic sample case | `backend/app/notifications/dispatch.py:549-640`, `:693-724` |
| Inbox fan-out | `backend/app/stores/inbox.py:187-210` |
| `GET /api/standup/report` and the pure `build_shift_report` | `backend/app/api/routes_standup.py:108-173`; `backend/app/engine/shift_report.py:562-610` |
| The trial spend rule (`spend_block`: own cap, then 80% of daily and monthly) | `backend/app/engine/runbook_trial.py:599-641` |
| Only `role="chat"` on `surface="chat"` is outside the budget | `backend/app/llm/gateway.py:62-74` |
| One Wilson interval | `backend/app/engine/stats.py:22-44` |
| The auto-close review shows a rate from 30 reviews | `backend/app/engine/auto_close_review.py:82-83` |

### 3.3 Sources, reads, the grammar and the fake

| Fact | Where |
|---|---|
| A stored feed declares its role only when the stored entry names it (`role_declared`) | `backend/app/connectors/elastic.py:731-738` |
| A push source declares its role wholesale (`config.role`) or per entry | `backend/app/engine/events_routing.py:319-328`; `backend/app/engine/ingest.py:78-90`, `:1236-1258` |
| A push source keeps its newest 500 events (changed since the plan, which cited `ingest.py:861`) | `backend/app/engine/ingest.py:1134` |
| The rule sheet's record role and `record_kind` (alerts, events, records) | `backend/app/api/routes_rule_summary.py:307-375`; `backend/app/models.py:5581` |
| The grammar: `FieldPolicy.MODEL` and `MODEL_FIELDS`; `check_query(..., policy=)` refuses other fields | `backend/app/connectors/filter_grammar.py:115-135`, `:1300-1383` |
| `@role:events` matches everything on a source with no feeds; with feeds it compiles to index terms | `backend/app/connectors/filter_grammar.py:1691-1698` |
| The explorer files an index without a feed under events | `backend/app/engine/log_explore.py:422-437` |
| The explorer's targets (native and ring, Demo aware), preparation and the connector's own filters | `backend/app/engine/log_explore.py:195-242`, `:342-388`, `:905-916` |
| Read-only connector open; `source_can_browse` | `backend/app/engine/log_rows.py:538-552`, `:450-472` |
| Response completeness (timed out or a failed shard) | `backend/app/connectors/elastic.py:133-150` |
| Composite paging limits (1,000 per page, 10,000 buckets) and `aggregate_composite` | `backend/app/connectors/elastic.py:471-472`, `:1942-2048` |
| `fetch_by_keys` (index and id) | `backend/app/connectors/elastic.py:1613-1660` |
| Case events re-read statuses `aged_out`, `source_unavailable`, `push_source_not_retrievable` | `backend/app/api/routes_case_events.py:25-27`, `:170-190` |
| The fake: `terms` on `_index` (aggregation and query) exists since Round 19; a composite source on `_index` or `_id` yields no bucket; composite sub-aggregations get no indices; `top_hits`, `random_sampler`, `sum` are dropped silently; `function_score` and other unknown query keys match nothing; `_score` is `None`; no `timed_out` or `_shards`; a `now-` bound is skipped (matches everything) | `backend/app/es/fake.py:1239-1335`, `:1365-1448`, `:982-1071`, `:749-835`, `:1162-1180` |
| The fake runs in production paths | `backend/app/state.py:5368`; `backend/app/engine/demo_elastic.py:298`; `backend/app/engine/demo_runtime.py:219`; `backend/app/engine/runbook_trial_shadow.py:538`, `:993`; `backend/app/engine/replay/stack.py:401`, `:522` |
| The Demo events corpus: 14 days, five storylines (spray 3 days ago, DNS tunnelling 2, Administrators change 6, rare port 4444 9, web-tier scan 5), UTC day starts | `backend/app/engine/demo_event_logs.py:1-347` |
| The Demo Elasticsearch source's two declared feeds (alerts on the alerts indices, events on the rest) | `backend/app/engine/demo_elastic.py:47-52` |
| Source health rows (silent feeds) | `backend/app/engine/source_health.py:78-178` |
| Source test reports (`overall`: ready, warnings, problems, incomplete; `finished_at`) | `backend/app/models_sources.py:129-144`; `backend/app/stores/source_tests.py` |
| The human ground truth for a case (`analyst_confirmed_outcome`) | `backend/app/engine/analyst_outcomes.py:195-210` |
| MITRE coverage computation | `backend/app/engine/mitre_coverage.py:88-193` |

### 3.4 Chat, the pipeline and the case path

| Fact | Where |
|---|---|
| The chat tool catalogue: `TOOL_ORDER`, `LOG_TOOLS` (`ES_QUERY` rows), `DATA_TOOL_MODULES` | `backend/app/agents/chat_tools/registry.py:56-74` |
| `ToolOutcome` (with `reads`), `ChatToolContext`, the `ChatTool` contract | `backend/app/agents/chat_tools/base.py:188-240`, `:243-345`, `:364-440` |
| Chat scopes; artifact kinds (no new kind needed) | `backend/app/models.py:3217`; `backend/app/agents/blocks.py:161-164` |
| The per-question read cap (`claim_log_reads`), five sample rows to the model, the 7-day entity window | `backend/app/agents/chat_tools/logs.py:176`, `:204`, `:1200-1230`; `backend/app/agents/chat_tools/taint.py:467-483` |
| The chat agent prompt body with its sections; "Choosing lookups" then "Lookup results" | `backend/app/agents/prompts.py:820-1004`, `:907`, `:948` |
| The final header is read in `_finish` (blocks, citations, follow-ups, memory proposal, report, title) | `backend/app/agents/chat.py:3663-3760` |
| Report templates include `hunt` | `backend/app/agents/blocks.py:194`; `backend/app/models.py:3244` |
| The `hunt` starter family and its template | `backend/app/engine/chat_starters.py:115-116`, `:191`, `:2222-2277`; `backend/app/agents/chat_starter_text.py:496-500` |
| The Console prompt library: categories (Hunt), three Hunt starters, `book(...)` promptbooks | `webui/src/soc/chat/composer/prompt-library.ts:29-43`, `:164-178`, `:196-199` |
| The Demo planner already answers indicator and technique hunts | `backend/app/engine/demo_chat.py:121-128`, `:5976-5990`, `:6866-6882` |
| Candidate registration under the signature lock and the case write hold | `backend/app/agents/pipeline.py:2221-2330` |
| Attach-only for a decided case or one a person moved | `backend/app/engine/ingest.py:235-244`, `:526-533` |
| `cluster_for_entity` builds the cluster for a caller-chosen entity | `backend/app/engine/correlation.py:220-243` |
| `Case.decision_by`, `assignee`, `origin_role`, `history`; `SourceSurface`, `DecisionBy` | `backend/app/models.py:2096-2240`; `backend/app/constants.py:630-655` |
| The isolated trial stack and its gateway on its own surface | `backend/app/engine/runbook_trial_shadow.py:247-370`, `:529-606` |

### 3.5 Console

| Fact | Where |
|---|---|
| The Workspace rail item and its children (Chat, Entity investigation, Reports) | `webui/src/soc/registry.tsx:310-324` |
| `PageId` union, lazy page constants, the `ROUTES` record | `webui/src/soc/registry.tsx:78-118`, `:560-580`, `:690-716` |
| Settings sections; Automation section | `webui/src/soc/pages/settings/automation.tsx:1-80`; `webui/src/soc/pages/settings/settings-sections.ts:208` |
| `CURATED_SECTIONS` keeps curated keys out of the generic page | `webui/src/soc/pages/settings/advanced-schema.tsx:55-89` |
| The roles editor's resource vocabulary mirror | `webui/src/soc/pages/Roles.api.ts:142-168` |
| The global job observer's terminal toasts and kind labels | `webui/src/soc/jobs/JobMonitor.tsx:94-178`; `webui/src/soc/jobs/jobs.ts:163-263` |
| Generated API types and the pins pattern | `webui/scripts/check-types.mjs:1-40`; `webui/src/lib/types-logs.pins.ts:1-20` |
| Help Center sections (`docs/analyst`, `docs/intelligence`, `docs/development`, `docs/sources`, `docs/reference`) and `mkdocs.yml` nav | `mkdocs.yml:127-161` |

### 3.6 What does not exist yet (and who builds it)

| Missing | Built by |
|---|---|
| The record-kind helper `engine/record_kind.py` (`record_kind_of`, `feed_record_kind`, `push_source_kind`, `source_kind_indices`, `kinds_sentence`) and `record_kind` on chat log rows | LOGS part 1 (LOGS 4.3) |
| The shared per-source read limiter `engine/source_read_limiter.py` (`read_scope`, `read_class_scope`, `LIMITER`, `SourceBusy`; `AppState.source_read_limiter`) and `READ_CLASS_REVIEW` | LOGS part 1 (LOGS 4.4) |
| The send seam in `connectors/base.py` (`announce_send`, `before_send_scope`) and `ElasticConnector._send_logs` | LOGS part 1 (LOGS 4.5) |
| The v2 adapter `agents/investigator_logs.py` (`LogAccessOptions` with lead mode, `build_log_access_run`, `tenant_log_tool_context_factory`, `ADAPTER_PASSTHROUGH_KEYS`) | LOGS part 1 (LOGS 4.10) |
| The corpus lane `engine/investigator_eval.py` and its test `tests/test_investigator_logs_corpus.py`, reading HUNT's corpus | LOGS part 2, after HUNT part 1 (LOGS 5.11, LOGS-D16) |
| `backend/app/hunts/` (catalogue, library), `engine/hunt_*`, `stores/hunts.py`, `api/routes_hunts.py`, `webui/src/soc/hunts/**` | HUNT (this spec) |

### 3.7 Facts re-verified for this revision

| Fact | Where |
|---|---|
| Both preference loaders answer any validation error with a full default `Preferences()`, so a cross-field validator that rejects resets `auto_close` and `rule_catalog` too | `backend/app/config.py:4312-4325` |
| `audited_prefs_write` has no revision; it re-applies the transform under the settings lock and retries when the recorded change no longer holds (`_Swap`) | `backend/app/audit/prefs_write.py:1-22`, `:121-142`, `:160-226` |
| `_permission_alive` returns false when the users or custom roles documents cannot be read, and true while auth is off; with auth off the job actor and generation are empty | `backend/app/engine/jobs.py:575-602`; `backend/app/api/routes_jobs.py:962-965`; `backend/app/api/deps.py:423-427` |
| The generic item loop finishes a job Succeeded when no item failed | `backend/app/engine/jobs.py:687-739` |
| A candidate registration closes a declared-benign cluster first | `backend/app/agents/pipeline.py:2263-2277`, `:1978` |
| Event activity's start and end marks read `event_activity left`, `assigned`, `analyst_action`, `decision`, status entries and `acknowledged_at` | `backend/app/engine/events_routing.py:729-783` |
| A push source's event is re-read from its ring by id | `backend/app/api/routes_log_event.py:197-198` |
| `callout` is a model-authored block type (provenance `ai`) | `backend/app/agents/blocks.py:236` |
| Default grants: Analyst tier 1 and Responder hold `cases:write` and `cases:assign` but not `cases:reinvestigate`; Analyst tier 2 holds all three | `backend/app/rbac/policy.py:441-501` |
| The trial spend guard and the trial stack read the `runbook_trial` surface directly; `spend_block` is pure; the replay stack's usage store takes a `surface` parameter | `backend/app/engine/runbook_trial_shadow.py:247-271`, `:446`, `:529`, `:994`; `backend/app/engine/runbook_trial.py:598-641`; `backend/app/engine/replay/stack.py:186-285` |
| `FamilyNeeds` are per starter family; the `hunt` family needs `sources:read` | `backend/app/engine/chat_starters.py:164-191` |
| The Inbox preferences list is a fixed category list with friendly labels; the in-app dispatcher delivers when a category entry is absent and honours an explicit `enabled: false` | `webui/src/soc/pages/Inbox.api.ts:146-167`; `backend/app/notifications/dispatch.py:447-487` |
| `GET /api/standup/report` takes no caller and has no route cache | `backend/app/api/routes_standup.py:108-173` |
| Internal addresses: RFC 1918, loopback and link-local, never the documentation ranges | `backend/app/engine/threat_context.py:244-262` |
| The fake has `filters` (with sub-aggregations) but no `filter` or `multi_terms` aggregation; a composite's sub-aggregations get no indices; a `now-` bound is skipped (matches everything); the calendar keyer honours `time_zone` | `backend/app/es/fake.py:1239-1335`, `:1400-1450`, `:1162-1180`, `:1336-1361` |
| The grammar refuses a leading wildcard; `event.type` is not a model field; `event.kind` and `url.path` are | `backend/app/connectors/filter_grammar.py:180`, `:715`, `:123-136` |
| `aggregate_composite` takes no sub-aggregations; composite paging stops at 10,000 buckets in key order | `backend/app/connectors/elastic.py:1942-2040`, `:470-472` |
| A watched read record takes the first query noted | `backend/app/connectors/base.py:179-201` |
| The cases reset deletes a whole namespace by its store tag (SQL `where namespace = ...`); the trial work is cancelled first | `backend/app/engine/reset.py:600-665` |
| The factory purge removes every unprotected config document and keeps the jobs registry, the Batch registry and the update operations | `backend/app/stores/memory.py:221-257` |
| CSV exports defuse formulas | `backend/app/engine/audit_export.py:44-50`, `:442` |
| Spend figures are withheld on the server for a viewer without `cost:view` | `backend/app/api/cost_text.py:10-15` |
| The N to N-1 rollback lane plants data in step 1 and reads it back in step 3 | `scripts/rollback_lane.py:41-69` |
| Test connection reads Elasticsearch only (`not_elasticsearch`) | `backend/app/engine/source_test.py:256` |
| The Round 18 research ground truth for HUC-01: at least 3 accounts and 10 failures | `docs/research/2026-12-round18/hunting/RESEARCH.md:566` |
| The Demo corpus: routine web and file events carry `host.name` of the server and `user.name`; sign-ins carry the workstation as `host.name`; the spray's 180 failures are on `srv-vpn02`; the scan's denied events carry `host.name` `srv-web03` and the outside `source.ip` | `backend/app/engine/demo_event_logs.py:102-178`, `:207-238`, `:301-324` |

---

## 4. Contracts

### 4.1 Configuration

**`Preferences.hunting`** (`HuntingConfig`, a new class in `backend/app/config.py` placed after
`AutoCloseReviewConfig`; the field after `auto_close_review` in `Preferences`). It holds the plan
only: no `enabled`, no owner (HUNT-D4).

| Key | Default | Valid | Meaning |
|---|---|---|---|
| `plan_revision` | 0 | integer 0 or more | bumped by every `PUT /api/hunts/schedule`; the request's `expected_plan_revision` is compared with it inside the audited settings write (4.5); never edited directly |
| `schedule.local_time` | `"06:00"` | `HH:MM`, from `ingestion_delay_minutes` after midnight to 23:59 | when the scheduled run fires, in the schedule's zone; a time earlier than the ingestion delay after midnight would leave the end of the reviewed day unread, so it is refused (HUNT-D39) |
| `schedule.timezone` | `""` | empty or an IANA name `zoneinfo` knows | empty means `SlaPolicy.timezone` (`config.py:1918`) through `zone_for` (UTC when that is unknown) |
| `schedule.days` | all seven (`mon` to `sun`) | a non-empty subset of `mon`, `tue`, `wed`, `thu`, `fri`, `sat`, `sun` | local weekdays of the **fire date** on which the run fires; a skipped day is never reviewed later |
| `schedule.catch_up_hours` | 12 | 0 to 23 | how late a fire may still run after the backend was down, setup was unfinished, the owner could not be checked or a manual run was running |
| `schedule.ingestion_delay_minutes` | 15 | 0 to 120 | the window ends no later than `now` minus this |
| `sources` | `[]` | at most 8 source ids, each in `Preferences.sources` | the sources the review reads (enable refuses an empty list) |
| `max_reads_per_run` | 60 | 10 to 400 | the run's total source reads (4.8.2) |
| `max_minutes_per_run` | 30 | 5 to 120 | checked before every read and at every slot boundary |
| `read_deadline_seconds` | 20 | 2 to 60 | per read: the limiter wait and every request of the read; the remaining time is sent as each body's `timeout` so a slow shard answers "at least" |
| `max_manual_runs_per_day` | 2 | 0 to 10 | Run now allowance per UTC day, all people together |
| `sample_size` | 200 | 50 to 500 | `n` of the random review per run |
| `history_days` | 14 | 3 to 30 | history of `first_seen` and `rare` (the hour-of-week read always uses 14 days, HUNT-D29) |
| `lead_caps.indicators` | 4 | 0 to 10 | |
| `lead_caps.first_seen` | 4 | 0 to 10 | |
| `lead_caps.rare` | 3 | 0 to 10 | |
| `lead_caps.random` | 5 | 0 to 10 | |
| `lead_caps.library` | 2 | 0 to 5 | per library hunt |
| (the sum of the caps, the library cap counted once per library slot) | 20 | at most 40 | a write over 40 answers 422; a stored sum over 40 is scaled down on load |
| `lead_floor_points` | 25 | 10 to 100 | the random review's lead floor |
| `slots.indicators` | true | bool | slot 1 |
| `slots.first_seen` | true | bool | slot 2 |
| `slots.rare` | true | bool | slot 3 |
| `slots.random_review` | true | bool | slot 4 |
| `slots.library` | 2 | 0 to 2 | slots 5 and 6 |
| `slots.lead_triage` | false | bool | slot 7, REV-08 (HUNT-D18) |
| `lead_triage_top_k` | 3 | 1 to 5 | |
| `watchlist` | `[]` | at most 200 entries `{kind, value, note}`; `kind` one of `ip`, `user`, `host`, `domain`, `hash`, `url`; `value` valid for its kind by `validate_entity` (`connectors/entity_fields.py`), a CIDR allowed for `ip`; `note` at most 200 characters, no `<` | slot 1's typed values (any kind, internal ones included: a person typed them) |
| `spend.per_run_usd` | 0.50 | 0 to 5 | slot 7's spend per run |
| `spend.daily_usd` | 1.00 | 0 to 20 | the `hunt` surface's own cap per budget day |
| `spend.budget_headroom` | 0.8 | 0.1 to 0.9 | no model call once the day's AI spend would reach this share of `budget.daily_usd`, or the 30-day spend this share of `budget.monthly_usd` |
| `suppression_default_days` | 30 | 1 to 180 | Mark benign's default expiry |

- **Repair on load, every rule (HUNT-D39).** A `_repair` before-validator on `HuntingConfig` in the
  `AutoCloseReviewConfig` pattern (`config.py:4202-4237`) with one `_BOUNDS` table shared with the
  write check: a malformed number reads its default, a number out of range is clamped, a bad zone
  reads `""`, a bad `local_time` reads `"06:00"`, a `local_time` earlier than the ingestion delay
  after midnight is moved to that time, an empty `days` reads all seven, unknown keys are dropped, a
  watchlist entry that fails validation is dropped with a warning, more than 8 sources or 200
  entries keep the first ones, caps whose sum passes 40 are each multiplied by `40 / sum` and
  rounded down (the order of the caps kept), a malformed `plan_revision` reads 0. A
  `Preferences`-level after-validator (`_repair_hunting_sources`) drops from `hunting.sources` every
  id that is not in `Preferences.sources`, with a warning; it never raises. Nothing in `hunting` can
  make a stored document fail validation, so `auto_close`, `rule_catalog` and `sources` always
  survive. A test per field and one per cross-field rule loads a `Preferences` with each broken
  `hunting` form and asserts `auto_close`, `rule_catalog` and `sources` are unchanged.
- **Write validation.** Only `PUT /api/hunts/schedule` writes `hunting`, strictly: an out-of-range,
  malformed or unknown value, a cap sum over 40, a source id that is not a source, or a `local_time`
  earlier than the delay after midnight answers `422 hunt_schedule_invalid` naming the field
  (4.6). `PUT /api/settings` with a changed `hunting` answers `409 hunting_moved`; an unchanged one,
  or one changed only by the load repair because the same request removed a source, passes
  (HUNT-D22).
- **Load migration.** None: the block is new and its defaults are its values. No marker field.

**`NotificationTriggers.on_daily_review: bool = False`** (`config.py:4017-4029`): send the daily
review's one-line notice to every enabled channel (HUNT-D16). Edited in the existing Notifications
editor like the other triggers.

**Consumed, not owned:** `caps.max_log_reads_per_minute_per_source` (LOGS, default 120, the limiter's
rate `R`); `budget.daily_usd`, `budget.monthly_usd`, `budget.enabled`.

### 4.2 Constants

In `backend/app/constants.py`, appended in a block headed "Round 20 (HUNT)":

| Constant | Value |
|---|---|
| `JobKind.HUNT_RUN` | `"hunt_run"` |
| `HUNTS_NS` | `"hunts"` |
| `HUNT_LEDGER_SURFACE` | `"hunt"` |
| `NotificationCategory.HUNT_REPORT` | `"hunt_report"` |
| `HUNT_ACTOR` | `"daily_event_review"` (the audit actor of review reads) |

HUNT adds no `BENCHMARK_LEDGER_SURFACE`: the live benchmark job is a non-goal of this round (1.3),
so LOGS' shared-file table, which lists it in HUNT's block (LOGS 7.3), is corrected by the
orchestrator when the contracts are frozen (12, point 5).

`AuditTargetType` (`models.py:2340-2344`) gains `"hunt"` (additive; the webui mirror too).

### 4.3 Permissions

`backend/app/rbac/policy.py` `RESOURCES` gains `"hunts": ["read", "run", "manage"]` with a comment.
Default grants:

| Role | `hunts` |
|---|---|
| Super admin | all (automatic, `_SUPER_ADMIN`) |
| SOC manager | `read`, `run`, `manage` |
| Analyst tier 2 | `read`, `run` |
| Analyst tier 1 | `read`, `run` |
| Responder | `read`, `run` |
| Auditor | `read` |

The role floors while role-based access is off live in `backend/app/api/routes_hunts.py`
(HUNT-D23):

| Floor | Roles | Used by |
|---|---|---|
| `HUNTS_MANAGE_FLOOR` | Super admin, SOC manager | schedule writes, enable, disable, suppressions, purge |
| `HUNTS_RUN_FLOOR` | the manage floor and Analyst tier 2, Analyst tier 1, Responder | Run now, grade, Promote (it also needs `cases:write`, held by every role of this floor, and `cases:assign` for another assignee, held by every role of this floor) |
| `HUNTS_INVESTIGATE_FLOOR` | Super admin, SOC manager, Analyst tier 2 (the holders of `cases:reinvestigate` in the default matrix) | Investigate |
| `HUNTS_READ_FLOOR` | the run floor and Auditor | every read |

A refusal is `403 hunts_role_required` with an `ACCESS_DENIED` row (`record_access_denied`, the
Team pattern). With access on, the matrix decides, with the same grants: Promote checks `cases:write`
and, for an assignee other than the caller, `cases:assign`; Investigate checks
`cases:reinvestigate`.

**Job grants.** A scheduled `hunt_run` carries `required_permissions` `sources:read`, `hunts:run` and
`hunts:manage` (HUNT-D4); a manual one `sources:read` and `hunts:run`. Because `_permission_alive`
returns true while role-based access is off (`engine/jobs.py:625`), the handler re-checks the floor
for its actor at every slot boundary then: the manage floor for a scheduled run's owner, the run
floor for a Run now actor. A refusal there goes through the owner check of HUNT-D36.

**With auth off** (the default no-auth profile, `api/deps.py:113-134`): every caller is anonymous,
the floors do not apply (as Team activity's, `api/routes_team.py:235-238`), enabling needs no fresh
sign-in, the owner is recorded as the empty name with generation `""` (`api/routes_jobs.py:962-965`),
and the page and API show the owner as "Anyone (sign-in is off)". When sign-in is later turned on,
the next tick's owner check reads `lost` (an empty owner cannot be a signed-in person): the schedule
pauses with the sentence "The review was turned on while sign-in was off. Turn it on again to become
its owner." (4.6). A test covers both.

### 4.4 Models

New `backend/app/models_hunts.py` (kept out of `models.py`, the `models_sources.py` pattern; it
imports nothing from `models.py`), each mirrored in `webui/src/lib/types-hunts.ts` and pinned in
`webui/src/lib/types-hunts.pins.ts`; the generated `openapi.json` and `webui/src/lib/api-types.gen.ts`
are regenerated (`npm run gen:types`). Every string a log or a person supplied is plain data (#9);
bounds are validator-enforced and counted in characters.

| Model | Fields (bounds) |
|---|---|
| `HuntHypothesis` | `actor`, `behavior`, `location`, `evidence` (each at most 300 characters; `behavior` is the wire key of the ABLE framework, shown as "Behaviour"; the header parser accepts `behaviour` as an alias) |
| `HuntEventRef` | `source_id` (at most 128), `index` (at most 160), `id` (at most 128), `at` (ISO time or null). A reference whose index or id is longer is not stored; the count goes to `refs_dropped` on its lead or candidate list (an Elasticsearch generated id is 20 characters) |
| `HuntQueryText` | `slot`, `source_id`, `language` (`dsl` or `kql`), `text` (at most 2,048 characters), `truncated` (bool), `grammar` (at most 2,000 or null), `first_read_id`, `read_ids` (at most 16, the reads of this slot on this source; more are counted in `reads`), `reads` (int) |
| `HuntScoreComponent` | `name` (enum of 4.8.4), `points` (0 to 40), `detail` (at most 120, built by code) |
| `HuntLeadScore` | `total` (0 to 200), `components` (at most 8) |
| `HuntLead` | `lead_id` (`<run_id>.<lead_key>`), `lead_key` (16 hex), `methods` (at most 6 of `indicators`, `first_seen`, `rare`, `random`, `library:<hunt id>`), `entity` `{kind, value}` (value at most 256; a longer value is cut with `value_truncated: true`, and the key is computed from the full value), `pair` `{kind, value}` or null (same bound), `score`, `new` (bool), `earlier_reports` (int), `first_report_date` (date or null), `labels` (at most 4, code-built, such as "Entity had case 1042"), `event_refs` (at most 5 `HuntEventRef`), `refs_dropped` (int), `event_total` (int), `event_total_basis` (`exact`, `at_least`), `record_kind` (`event`), `review_sample` (bool), `ai_note` (`HuntAiNote` or null) |
| `HuntAiNote` | `text` (at most 600 in the report; the full note, at most 2,000 characters, is in its `hunt.lead_triaged` row; `text_truncated` bool), `event_refs` (at most 3, grounded), `ungrounded_dropped` (int), `reads` (int), `cost_usd` (float, withheld without `cost:view`), `status` (`written`, `not_triaged`), `not_triaged_reason` (`read_limit`, `spend_limit`, `headroom`, `failed`, `off`) |
| `HuntSlotResult` | `slot` (1 to 7), `method`, `hunt_id` (or null), `hypothesis`, `outcome` (`validated`, `invalidated`, `inconclusive`, `failed_no_data`, `not_run`), `not_run_reason` (`read_limit`, `time_limit`, `off`, `no_ready_source`, `breaker`, `spend_limit`) or null, `missing_fields` (`[{source_id, fields}]`, at most 8 sources of at most 8 fields), `reads` (int), `reads_reserved` (int), `leads` (int), `basis` (`exact`, `at_least`, `estimate`), `cut_reads` (int, reads whose window or history was cut), `seconds` (float), `sources_read` (ids), `sources_failed` (`[{source_id, code}]`) |
| `HuntStratum` | `feed` (feed id or `other`), `dataset` (at most 64), `outcome` (at most 32), `count` (int), `count_basis` (`exact`, `at_least`, `estimate`), `sampled` (int), `fill` (`{field: rate}` for at most 4 of the stratum's expected fields of 4.12.5 step 6, rates 0 to 1, null when fewer than 10 events were sampled) |
| `HuntCandidate` | `ref` (`HuntEventRef`), `total` (int), `components` (at most 8 `{name, points}`, no detail), `note` (`not_seen_in_history_read` or null: a candidate whose history request was cut, HUNT-D8) |
| `HuntRandomReview` | `n_target`, `n_actual`, `allocation` `{source_id: n_src}`, `strata` (`{source_id: HuntStratum[]}`, at most 166 in all), `seeds` `{source_id: int}` (stored after the run, HUNT-D42), `candidates` (at most 50 `HuntCandidate` with total at least 10), `basis` (`native`, `ring`) |
| `HuntTelemetryFinding` | `kind` (`fill_drop`, `clock_skew`, `late_data`, `silent_feed`), `source_id`, `feed` or null, `field` or null, `before` (float or null), `now` (float or null), `sampled` (int), `sentence` (code-built, at most 300) |
| `HuntSourceScope` | `source_id`, `name` (at most 120), `mode` (`native`, `ring`), `feeds` (`[{feed_id, label}]`, at most 16, the declared event feeds read), `read` (bool), `skipped_reason` (`no_event_feed`, `alerts_only`, `health_error`, `not_permitted`, `deleted`, `breaker`, `not_browsable`, `not_elasticsearch`) or null, `history_days_available` (int or null), `last_test` `{overall, finished_at}` or null |
| `HuntReport` (served) | `schema` (1), `run_id`, `kind` (`scheduled`, `manual`, `demo`), `reviewed_date` (local), `fire_date` (local, null for a manual run), `zone`, `window` `{from, to, label}`, `state` (`running`, `succeeded`, `partial`, `failed`), `failure_code` or null, `owner` (username; for manual, the actor; `""` with auth off), `started_at`, `finished_at`, `sources` (at most 8 `HuntSourceScope`), `plan` `{reads_cap, reserved: {slot: n}, per_source: {source_id: n}}`, `slots` (at most 7), `leads` (at most 40), `queries` (at most 56 `HuntQueryText`, one per slot and source), `random_review` or null, `telemetry` (at most 50), `suppressed` `{count, by_method}`, `reads` `{used, by_slot, by_source}`, `cost_usd`, `seconds`, `partial_flags` (at most 16 codes), `trimmed` (the trimming steps applied, 4.8), `history_days` (int), `demo` (bool), `cost_withheld` (bool) |
| `HuntReportSummary` | `run_id`, `kind`, `reviewed_date`, `fire_date`, `zone`, `state`, `leads`, `new_leads`, `data_problems`, `started_at`, `finished_at`, `failure_code` |
| `HuntDayRecord` | `fire_date` (local), `reviewed_date` (local), `state` (`claimed`, `running`, `succeeded`, `partial`, `failed`, `missed`), `reason` (missed: `backend_down`, `gated_setup`, `gated_kill_switch`, `demo`, `owner_lost`, `owner_unverified`, `busy`, `no_sources`; failed: a run failure code of 4.6) or null, `job_id`, `run_id`, `claimed_at`, `finished_at`, `leads`, `new_leads`, `data_problems`, `audit_pending` (bool, 4.7) |
| `HuntScheduleState` | `state_revision` (the schedule document's revision, sent back as `expected_state_revision`), `plan_revision` (`hunting.plan_revision`, sent back as `expected_plan_revision`), `state` (`off`, `on`, `paused`), `paused_reason` (`owner_lost`, `no_sources`) or null, `paused_sentence` (code-built) or null, `owner` (username, `""` with auth off, or null when never enabled), `owner_display` (display name, "Anyone (sign-in is off)", or null), `owner_generation`, `generation` (int, +1 at every enable), `enabled_at`, `changed_at`, `next_fire` `{at, fire_date, reviewed_date, local, zone}` or null, `last_attempt` (`HuntDayRecord` or null), `last_success` (`HuntDayRecord` or null), `days` (the ring, at most 120 `HuntDayRecord`), `active_run` `{run_id, job_id, kind, reviewed_date, started_at, slot, of}` or null, `manual_runs_today` (int), `plan` (the `HuntingConfig`), `plan_reads` (`HuntPlanReads`), `readiness` (per selected source: `{source_id, name, ready, reasons}`), `cost_withheld` (bool). The seed salt is never part of it. |
| `HuntPlanReads` | `fits` (bool), `cap`, `reserved` `{slot: n}`, `per_source` `{source_id: n}`, `library_remaining` (int), `over_cap_slot` (slot name or null), `needed` (int), `worst_case_minutes` (`max_reads_per_run x read_deadline_seconds / 60`), `may_hit_time_limit` (bool) |
| `HuntLeadRow` | `lead_id`, `run_id`, `reviewed_date`, `entity`, `pair`, `methods`, `score_total`, `new`, `review_sample`, `event_total`, `state` (`open`, `graded`, `promoted`, `suppressed`), `grade` (`useful`, `benign`, `not_enough_information`) or null, `graded_by`, `graded_at`, `case_id`, `case_number`, `promoted_by`, `promoted_at` (the compact row of the day document, 4.8) |
| `HuntSuppression` | `id` (`sup-` + 12 hex), `method`, `lead_key`, `label` (the entity as shown, at most 120), `reason` (at most 120, plain), `created_by`, `created_at`, `expires_at` |
| `HuntMethodMetrics` | `method`, `runs`, `leads`, `new_leads`, `graded_sample`, `useful`, `benign`, `not_enough_information`, `precision` (float or null), `precision_interval` (`[low, high]` or null), `promoted`, `investigated` |
| `HuntMetrics` | `window_days` (90), `runs`, `missed_days`, `outcomes` `{slot: {validated, invalidated, inconclusive, failed_no_data, not_run}}`, `data_problems`, `suppressions_active`, `reads_per_run` `{median, p95}`, `cost_per_run` `{median, p95}` (withheld without `cost:view`), `seconds_per_run` `{median, p95}`, `techniques_covered` (ATT&CK ids of the hunts that ran), `precision` (overall `HuntMethodMetrics`), `by_method` (list), `graded_by_choice` `{useful, benign, not_enough_information}`, `demo` (bool) |
| `HuntLibraryEntry` | `id`, `version`, `name`, `peak_type`, `mitre`, `description`, `hypothesis`, `fields`, `reads_per_source`, `record_kind`, `queries` (`[{id, role, primitive, grammar}]`), `readiness` (`[{source_id, ready, missing_fields}]`, only with `sources:read`), `esql` (the ES\|QL text for copy, per source, at most 4,000) |
| `HuntOutcome` | `state` (`validated`, `invalidated`, `inconclusive`, `failed_no_data`), `hypothesis` (`HuntHypothesis`), `mitre` (at most 8 ids in the bundled corpus), `findings` (at most 12 refs `tN.aK` or `tN.aK#rowM`, unknown refs dropped), `data_gaps` (at most 8 `{source, fields}`), `code_outcomes` (at most 6 `{hunt_id, state}`: the outcomes code computed for the `run_hunt` calls of the turn), `matches_code` (bool or null) |

**`ChatResponse.hunt: HuntOutcome | None`** (`models.py:4270`, additive, optional, HUNT-07), imported
from `models_hunts.py`. With `AuditTargetType` `"hunt"` these are HUNT's two additive lines in
`models.py`, as LOGS' revised table lists them (LOGS 7.3). Mirrored as an optional field in `webui/src/lib/types.ts` `ChatResponse`
(a shared file, 7.3).

### 4.5 Routes

A new feature router, `backend/app/api/routes_hunts.py` (`router = APIRouter(prefix="/api/hunts")`,
auto-discovered, `main.py::discover_feature_routers()`). Every route checks Demo first where it
writes (`409 hunt_demo_readonly`) and applies the role floors (4.3). `{run_id}` matches
`^hunt-[0-9a-f]{12}$`; `{lead_id}` matches `^hunt-[0-9a-f]{12}\.[0-9a-f]{16}$`. Every answer that
carries a cost figure withholds it for a caller without `cost:view` (HUNT-D45).

| Method and path | Permission | Request | Response | Errors |
|---|---|---|---|---|
| `GET /schedule` | `hunts:read` | none | `HuntScheduleState`; `readiness` and source names need `sources:read` (ids otherwise); `plan.spend` withheld without `cost:view` | `503 hunt_store_unavailable` |
| `PUT /schedule` | `hunts:manage`, manage floor | `{plan: HuntingConfig (partial), expected_plan_revision: int}` | the new `HuntScheduleState` | `422 hunt_schedule_invalid`, `409 hunt_revision_conflict`, `422 hunt_plan_over_cap` (when on), `409 hunt_source_not_ready` (when on, a newly added source), `409 hunt_triage_unavailable` (turning lead triage on without LOGS' lead mode), `409 hunt_demo_readonly`, `409 settings_conflict` |
| `POST /plan/preview` | `hunts:read` | `{plan: HuntingConfig (partial)}` | `HuntPlanReads` and `readiness`; reads nothing from any SIEM | `422 hunt_schedule_invalid` |
| `POST /schedule/enable` | `hunts:manage`, `sources:read`, manage floor, fresh sign-in (`require_fresh_auth`) | `{expected_state_revision, expected_plan_revision}` | `HuntScheduleState` (state `on`, owner = caller, `enabled_at` now) | `409 hunt_source_not_ready`, `422 hunt_plan_over_cap`, `422 hunt_no_sources`, `409 hunt_revision_conflict`, `409 hunt_demo_readonly`, `401 reauth_required` |
| `POST /schedule/disable` | `hunts:manage`, manage floor | `{expected_state_revision}` | `HuntScheduleState` (state `off`) | `409 hunt_revision_conflict`, `409 hunt_demo_readonly` |
| `POST /runs` | `hunts:run`, `sources:read`, run floor | `{}` (the saved plan, the last 24 hours) | `202 {run_id, job_id}` | `409 hunt_running`, `429 hunt_runs_exhausted`, `422 hunt_plan_over_cap`, `422 hunt_no_sources`, `409 hunt_demo_readonly`, `503 hunt_store_unavailable` |
| `GET /runs/active` | `hunts:read` | none | `{active_run}` or `{active_run: null}` | none |
| `GET /reports` | `hunts:read` | `?kind=scheduled\|manual&limit=1..100&before=<reviewed date>` | `{items: HuntReportSummary[], next: <date> or null}` | `422 hunt_query_invalid` |
| `GET /reports/{run_id}` | `hunts:read` | none | `HuntReport` (the core and detail documents served as one); `queries`, `leads[].event_refs` and `random_review.candidates[].ref` are emptied without `sources:read` (counts and entity values stay); writes a coalesced `hunt.report_viewed` row | `404 hunt_report_not_found` |
| `GET /reports/{run_id}/rows` | `hunts:read`, `sources:read` | `?lead=<lead_key>` or `?candidates=1`, `&limit=1..50&offset=` | `{rows: [{ref, status, row}], total}` where `status` is `ok`, `aged_out`, `source_unavailable` or `not_in_ring` and `row` is the EVT compact row (`engine/log_explore.py:663-748`): a native reference re-read with `fetch_by_keys` on the read-only client through LOGS' seam, a ring reference from the push source's ring by id (`api/routes_log_event.py:197-198`) | `404 hunt_report_not_found`, `404 hunt_lead_not_found` |
| `GET /reports/{run_id}/download` | `hunts:read` (rows need `sources:read`) | `?format=ndjson\|csv` | a file built on request: the report's leads and slots, plus up to 1,000 re-read rows for `sources:read`; every CSV cell through `defuse_formula` (`engine/audit_export.py:442`); cost columns absent without `cost:view`; one `hunt.report_downloaded` row | `404 hunt_report_not_found`, `422 hunt_query_invalid` |
| `DELETE /reports` | `hunts:manage`, manage floor, fresh sign-in | `{confirm: "DELETE HUNT REPORTS"}` | `{deleted: n}`; clears the report documents, the index, the lead index, the lead day documents and the metrics months; keeps the schedule and suppressions | `400 hunt_confirm_required`, `409 hunt_running`, `409 hunt_demo_readonly` |
| `GET /leads` | `hunts:read` | `?method=&state=&grade=&new=&from=<date>&to=<date>&limit=1..200&cursor=` (default the last 14 reviewed dates; at most 31 dates per request) | `{items: HuntLeadRow[], next, more_in_reports: int}` read from the lead day documents only (4.8), at most 31 documents per request; event refs are not part of a row | `422 hunt_query_invalid` (a range over 31 days says so) |
| `POST /leads/{lead_id}/grade` | `hunts:run`, run floor | `{grade: useful\|benign\|not_enough_information}` | `HuntLeadRow` | `404 hunt_lead_not_found`, `409 hunt_demo_readonly` |
| `POST /leads/{lead_id}/promote` | `hunts:run`, `cases:write`, and `cases:assign` when the assignee is not the caller; run floor | `{assignee?: username}` (default the caller) | `{case_id, case_number, attached: bool, policy_matched: bool}` | `409 hunt_lead_already_promoted`, `409 hunt_lead_events_gone`, `422 hunt_assignee_invalid`, `404 hunt_lead_not_found`, `409 hunt_demo_readonly` |
| `POST /leads/{lead_id}/investigate` | `hunts:run`, `cases:write`, `cases:reinvestigate` (and `cases:assign` for another assignee); investigate floor | `{assignee?}` | `202 {case_id, run_id}` | the promote errors, `409 investigation_running` |
| `GET /suppressions` | `hunts:read` | none | `{items: HuntSuppression[], active, limit: 500}` | none |
| `POST /suppressions` | `hunts:manage`, manage floor | `{lead_id, method, days?: 1..180, reason?}` (`method` one of the lead's methods; Mark benign on a lead suppresses its method family) | `HuntSuppression` | `409 hunt_suppressions_full`, `404 hunt_lead_not_found`, `422 hunt_query_invalid`, `409 hunt_demo_readonly` |
| `DELETE /suppressions/{id}` | `hunts:manage`, manage floor | none | `{removed: true}` | `404 hunt_suppression_not_found`, `409 hunt_demo_readonly` |
| `GET /metrics` | `hunts:read` | none | `HuntMetrics` (90 days, from at most 4 month documents) | none |
| `GET /library` | `hunts:read` | none | `{items: HuntLibraryEntry[]}` (readiness and ES\|QL text need `sources:read`) | none |

**`PUT /schedule` in one write (critique point 8).** The route runs one
`audited_prefs_write` (`audit/prefs_write.py:187-226`, action `hunt.schedule_changed`, audit first)
whose `transform` raises `409 hunt_revision_conflict` when the current document's
`hunting.plan_revision` differs from `expected_plan_revision`, else returns the document with the
new plan and `plan_revision + 1`. Because `audited_prefs_write` re-applies the transform to the
stored document under the settings lock when another save happened in between (`_Swap`,
`audit/prefs_write.py:121-142`), two PUTs with the same expected revision cannot both save: the
second one's re-applied transform sees the bumped revision, its recorded change no longer holds, and
its fresh retry answers `409 hunt_revision_conflict` before any row is written. The schedule
document is not written, so there is no second write to fail. Enable and disable write only the
schedule document (strict CAS on `expected_state_revision`); enable also compares
`expected_plan_revision` with the stored plan, so the person enables the plan they saw.

Changes to existing routes:

- `POST /api/jobs` answers `422 {code: "hunt_run_not_submittable", message: "Start the daily event
  review from the Hunts page."}` for `kind: "hunt_run"` (HUNT-D24), checked first in
  `submit_job` (`api/routes_jobs.py:693`).
- `PUT /api/settings` answers `409 {code: "hunting_moved", message: "Change the daily event review
  on the Hunts page, Schedule tab."}` beside the RBAC guard (`api/routes.py:2639`), compared as
  HUNT-D22 says.
- `GET /api/standup/report` (`api/routes_standup.py:108-173`) gains the request (for the caller's
  access view) and `daily_review`: for a caller holding `hunts:read` (the read floor while access is
  off) `{reviewed_date, zone, state, leads, new_leads, data_problems, run_id}` from the newest
  scheduled report finished in the last 36 hours, or null; absent for anyone else. The newest
  summaries come from a 60-second process cache of the `index` document shared by every caller; the
  permission check and the field are applied per request after that cache (the route has no cache
  of its own today).
- `GET /api/schedulers/health` gains the worker row `daily_event_review` (4.9.3), including
  `next_run_at`.
- `GET /api/events` serves a new topic `hunts` to holders of `hunts:read`
  (`api/routes.py:451-466`).
- The Round 16 read-gate coverage test (`backend/tests/test_route_auth_coverage.py`) must pass with
  every new GET route declaring its permission.

### 4.6 Error codes and their sentences

Every error body is `{code, message}`; the Console shows `message`. `{...}` are filled by code.

| Status and code | Sentence |
|---|---|
| `409 hunt_running` | A daily event review is running. Wait for it to finish. |
| `429 hunt_runs_exhausted` | You have used today's {n} manual runs. The scheduled run still runs at {time} ({zone}). (When the schedule is off: "You have used today's {n} manual runs.") |
| `409 hunt_source_not_ready` | {source} has no passing source test in the last 7 days. Test it first. |
| `422 hunt_plan_over_cap` | The plan needs {n} reads for {slot} and the methods before it, more than the {cap} allowed per run. Turn a method off, choose fewer sources or raise the read limit. |
| `422 hunt_no_sources` | Choose at least one source that holds event logs. |
| `409 hunt_demo_readonly` | Demo Mode is on. These reports are computed from the Demo events and cannot be changed. |
| `422 hunt_schedule_invalid` | {field}: {reason} (for example "06:75 is not a time of day", "Europe/Londn is not a time zone", "00:05 is earlier than the 15 minute ingestion delay after midnight" or "The lead limits add up to 44; the most is 40."). |
| `409 hunt_revision_conflict` | Someone changed the daily event review a moment ago. Reload to see the change. |
| `409 hunt_lead_already_promoted` | This lead is already case {number}. |
| `409 hunt_lead_events_gone` | This lead's events are no longer in {source}, so it cannot become a case. |
| `422 hunt_assignee_invalid` | {name} cannot hold this case: they cannot read cases or their account is off. |
| `409 hunt_suppressions_full` | There are 500 suppressions. Remove one before adding another. |
| `404 hunt_report_not_found` | This report is no longer kept (reports are kept for 90 days). |
| `404 hunt_lead_not_found` | This lead is no longer kept (leads are kept with their report for 90 days). |
| `404 hunt_suppression_not_found` | This suppression was already removed. |
| `403 hunts_role_required` | Role-based access is off. Only Super admins and SOC managers can change the daily event review until it is on. (Run-level: "...Only Super admins, SOC managers, analysts and responders can run the daily event review until it is on." Investigate: "...Only Super admins, SOC managers and tier 2 analysts can start an investigation from a lead until it is on." Read-level adds Auditors.) |
| `409 hunting_moved` | Change the daily event review on the Hunts page, Schedule tab. |
| `409 hunt_triage_unavailable` | Lead triage by the investigator is not available in this version. |
| `400 hunt_confirm_required` | Type DELETE HUNT REPORTS to confirm. |
| `422 hunt_query_invalid` | {field}: {reason}. |
| `422 hunt_run_not_submittable` | Start the daily event review from the Hunts page. |
| `503 hunt_store_unavailable` | The daily event review's store cannot be read right now. Try again in a minute. |

Failure codes a run ends with (report `failure_code` and day record `reason`), each with its
sentence: `hunt_owner_lost` "The review's owner can no longer run it.", `hunt_owner_unverified`
"The review could not check that its owner can still run it.", `hunt_time_limit` "The run reached
its {n} minute limit.", `hunt_no_readable_source` "No selected source could be read.",
`hunt_plan_over_cap` (as above), `hunt_store_unavailable` "The report could not be saved.",
`hunt_job_lost` "The run's background job is no longer in the jobs list.", `hunt_superseded` "A
newer run replaced this one.", `cancelled` "The run was cancelled.", `job_demo_mode` (mapped to the
day state `missed`, reason `demo`).

Missed-day reasons and pause reasons, each with its sentence (the Console shows them, 6.5):
`backend_down` "The backend was not running at {time}.", `gated_setup` "Setup was not finished at
{time}.", `gated_kill_switch` "The emergency stop was on at {time}.", `demo` "Demo Mode was on at
{time}.", `owner_lost` "The review was paused (no owner).", `owner_unverified` "Its owner could not
be checked until {time}.", `busy` "A manual run was still running until {time}.", `no_sources`
"None of its sources remain."; pause `owner_lost` "Paused: {name} owned this review and can no
longer run it. Turn it on again to become its owner." (or, for an owner recorded while sign-in was
off, "Paused: the review was turned on while sign-in was off. Turn it on again to become its
owner."), pause `no_sources` "Paused: none of its sources remain. Choose a source and turn it on
again."

### 4.7 Audit

Structured actions, added to `backend/app/audit/event_categories.json` and, through its contract
test, `webui/src/soc/components/audit/events.ts`. Failure rows follow `failure_action`
(`audit/write.py:93-106`) and get catalogue rows too. Target type `hunt`, target id the run id,
lead id, suppression id or `schedule`.

| Action | Category | Writer and when | Actor |
|---|---|---|---|
| `hunt.schedule_enabled` | config | enable route, audited before the CAS write | the person (human) |
| `hunt.schedule_disabled` | config | disable route | the person |
| `hunt.schedule_changed` | config | `PUT /schedule`, through `audited_prefs_write` with before and after `changes` of the plan | the person |
| `hunt.schedule_paused` | system | the loop or the run finds the owner `lost` (HUNT-D36), or no source remains | `daily_event_review` (service) |
| `hunt.day_missed` | system | the loop records a missed day (below) | `daily_event_review` (service) |
| `hunt.day_failed` | system | the loop finds a claimed or running day whose job no longer exists (`hunt_job_lost`) | `daily_event_review` (service) |
| `hunt.run_requested` | config | `POST /runs`, before the job is created | the person |
| `hunt.slot_finished` | agent | after each slot, with the slot's outcome, reads, the request hashes of each read, leads, seconds | `daily_event_review` (service), `tool_input.on_behalf_of` the owner or actor |
| `hunt.report_viewed` | access | report and rows reads, coalesced per viewer and report each 10 minutes (`audit/views.py`) | the person |
| `hunt.report_downloaded` | access | each download | the person |
| `hunt.reports_purged` | config | purge route | the person |
| `hunt.lead_graded` | case_work | grade route, with before and after | the person |
| `hunt.lead_promoted` | case_work | promote route, before the case write | the person |
| `hunt.lead_investigated` | case_work | investigate route, before the run starts | the person |
| `hunt.suppression_added` | config | suppression route | the person |
| `hunt.suppression_removed` | config | delete route | the person |
| `hunt.lead_triaged` | agent | REV-08, one row per triaged lead (reads, cost, status, the full note text) | `daily_event_review` (service) |

**Day rows from the CAS winner only.** A missed or failed day is first recorded in the schedule
document by a strict-CAS write with `audit_pending: true`; only the process whose write succeeded
then writes `hunt.day_missed` or `hunt.day_failed` (request id `hunt-day:<generation>:<fire_date>`)
and clears `audit_pending` with a second CAS write. A replica that loses the CAS writes nothing. If
the row cannot be written, `audit_pending` stays true and the next tick of any replica writes it, so
each day has exactly one row. These rows record a fact the loop observed (no person acted), which is
why the record comes before the row; every person's action is still audited before it is visible.

**Review reads.** Every **source read** of the review is an `ES_QUERY` row (`action_type`), written
strictly before the first request by the review's callback inside LOGS' `before_send_scope`
(HUNT-D2, HUNT-D7): actor `daily_event_review`, actor_type `service`, surface `hunt`, `source_id`,
`query_text` the first body (at most 4,000 characters, the chat bound; a ring read reads "(in-memory
ring: the newest events of the window)"), `run_id`, `tool_input` `{read_id, slot, method, primitive,
window, phases, request_budget, kql, record_kind: "event", on_behalf_of}`, `outcome` `unknown` (the
outcome is on `hunt.slot_finished`). REV-08's reads are LOGS' investigator rows on surface `hunt`
with the lead id, plus the lead's member re-read (one row, 5.6). Team activity counts none of these
rows (actor_type `service`, `engine/team_activity.py:478`), held by a test. The job's own transition
rows (`engine/jobs.py:2238-2260`) are unchanged.

**Chat hunt reads** get chat's pre-send `ES_QUERY` row from chat's `before_send` callback and the
end-of-call row with the same `read_id`, as every chat log read does (HUNT-D2, LOGS-D7, LOGS-D25).

### 4.8 The `hunts` KV namespace

One namespace, `hunts` (`HUNTS_NS`), in the `stores/source_tests.py` pattern: each document is
`{"schema": 1, "hunt_store": "hunts", "<field>": "<canonical JSON>", "_rev": n}` with one opaque
JSON string field, strict CAS (`put_if_strict`, four retries, a per-key lock), reads through
`get_strict`; the schedule document is never served from a process cache when claiming. Built over
the **real** KV (the review never runs on the Demo stack; Demo reports are in memory, 4.13).
`backend/app/stores/hunts.py`, `HuntStore`, `hunt_store_for(kv)`. Sizes are bytes of the stored
canonical JSON (UTF-8).

| Key | Field | Holds | Bound (and worst case from the field bounds) |
|---|---|---|---|
| `schedule` | `hunt_schedule_json` | state, owner, owner generation, generation, `enabled_at`, `changed_at`, the seed salt (never served, HUNT-D42), `active_run`, the manual-run counter for the current UTC day, the day ring keyed by fire date | 120 day records; 64 KiB (worst about 46 KB: 120 records of about 370 bytes) |
| `r-<run_id>` | `hunt_report_json` | the report core: header, scope, plan, slots, leads; written at start, after each slot and at the end; write-once after the end | 256 KiB after trimming (below) |
| `x-<run_id>` | `hunt_report_detail_json` | the report detail: `queries`, `random_review` (strata with fill rates, candidates, seeds), `telemetry`; written with the core | 256 KiB after trimming (below) |
| `index` | `hunt_index_json` | `HuntReportSummary` rows, newest first | 90 days and at most 200 rows; 96 KiB (worst about 70 KB) |
| `lead_index` | `hunt_lead_index_json` | `{lead_key: [first_day, last_day, count, method_bits]}` (days as integers since 1970-01-01) | at most 5,000 keys, least recently seen evicted; 256 KiB (worst about 215 KB: 5,000 entries of about 43 bytes) |
| `l-<reviewed_date>` | `hunt_leads_json` | the compact `HuntLeadRow` of every lead of the runs that reviewed that date (scheduled and manual), with its grade, promotion and suppression state | at most 160 rows; 160 KiB (worst about 144 KB: 160 rows of about 900 bytes). Leads past 160 stay in their report only, and the Leads tab says "{n} more leads in this day's reports" |
| `m-<YYYY-MM>` | `hunt_metrics_json` | per local reviewed date of that month: a method-name table (at most 16 methods: the four slot methods, the library hunts that ran, lead triage) and per method `[leads, new, useful, benign, nei, sample_graded, choice_graded, promoted, investigated]` as integers, plus `reads`, `cost`, `seconds`, `data_problems`, the slot outcome counts and the missed reasons | 64 KiB (worst about 47 KB: 31 days of about 1,500 bytes); the four newest months are kept |
| `suppressions` | `hunt_suppressions_json` | `HuntSuppression` list | 500; expired entries dropped on every write; 256 KiB (worst about 225 KB: 500 entries of about 450 bytes) |

Each bound has a fill test that writes every field at its bound (ASCII) and asserts the document
fits; a second fill test uses three-byte characters at the bounds and asserts the trimming of the
next paragraphs (or, for the other documents, the final cut below) still makes it fit.

**The report core's trimming**, applied in this order until `r-<run_id>` fits 256 KiB:

| Part | Worst case from the bounds | After the steps |
|---|---|---|
| Header, scope (8 sources, 16 feeds each), plan, reads, flags | about 26 KB | about 26 KB |
| Slots (7, each with hypothesis, 8 sources of missing fields, sources read and failed) | about 64 KB | about 46 KB (step 4) |
| Leads (40, five of them with an AI note because `lead_triage_top_k` is at most 5): about 5.4 KB each, 7.6 KB with a note | about 227 KB | about 170 KB (steps 1 to 3) |
| Total | about 317 KB | about 242 KB, under 256 KiB (262,144 bytes) |

Steps: (1) every lead score component `detail` cut to 60 characters; (2) every AI note's `text` cut
to 280 characters (`text_truncated`; the full note stays in its `hunt.lead_triaged` row); (3) lead
`event_refs` beyond the newest 3 dropped (`refs_dropped` counts them; `event_total` unchanged; the
lead's query in the detail document still finds them); (4) slot `missing_fields` beyond 4 sources
merged into one entry "and {n} more sources"; (5) a last resort that never applies at the stated
bounds with ASCII text: every free-text field cut to half its bound, repeated until the document
fits. Every applied step is listed in `trimmed`. The test asserts the worst case fits **after**
trimming and that each step is applied in order.

**The report detail's trimming**, applied in this order until `x-<run_id>` fits 256 KiB:

| Part | Worst case from the bounds | After the steps |
|---|---|---|
| Queries (56: 7 slots by 8 sources, text 2,048 and grammar 2,000 characters, 16 read ids) | about 266 KB | about 117 KB (step 1) |
| Random review strata (166, with fill rates), seeds and allocation | about 88 KB | about 52 KB (step 4) |
| Candidates (50, components without detail) | about 38 KB | about 19 KB (step 2) |
| Telemetry findings (50) | about 34 KB | about 14 KB (step 3) |
| Total | about 426 KB | about 202 KB |

Steps: (1) every `queries[].text` and `grammar` beyond the first entry of each slot cut to 512
characters with `truncated` set ("truncated, the full query is in the audit log, read
{first_read_id}"); (2) `random_review.candidates` cut to the 25 highest; (3) telemetry findings cut
to the 20 with the largest change; (4) strata beyond 12 per source merged into `other` (their fill
rates dropped, so no telemetry comparison for them next time); (5) the same last resort as the core.

**Resets and export.**
- The **cases reset** (`engine/reset.py`) gains `_clear_hunt_reports`, which first cancels an active
  `hunt_run` job (the `_cancel_trial_shadows` pattern, `engine/reset.py:600-618`, through the job
  runner's cancel), then deletes by **key prefix**, never by the namespace tag (every document of
  the namespace carries the same `hunt_store` tag, and the existing pattern deletes a whole
  namespace, `engine/reset.py:621-665`): SQL `where namespace = 'hunts' and (key like 'r-%' or key
  like 'x-%' or key like 'l-%' or key like 'm-%' or key in ('index', 'lead_index'))`; Elasticsearch
  pages the config index for `hunt_store: hunts` and deletes only the ids `hunts:r-*`, `hunts:x-*`,
  `hunts:l-*`, `hunts:m-*`, `hunts:index` and `hunts:lead_index`. It then clears `active_run` in the
  schedule document (CAS). The `schedule` document (with the day ring) and `suppressions` survive. A
  test runs it on both backends.
- The **sources reset** leaves the documents; `Preferences.sources` empties, so the load repair drops
  every id from `hunting.sources` and the next tick pauses the schedule (`no_sources`); report refs
  then read `source_unavailable`.
- The **factory reset** has no purge list to extend: `factory_purge_strict` removes every config
  document except the jobs registry, the Batch registry and the update operations
  (`stores/memory.py:221-257`), so the whole `hunts` namespace goes. A `hunt_run` job row survives in
  the jobs registry; the factory reset cancels an active one first (as above), and a row that
  resumes anyway finds no schedule document, so its `active_run` check fails `hunt_superseded` at
  its next slot boundary and it writes no report.
- The Intelligence export catalogue gains a `hunts` group (`api/routes_export.py:700-765`): the plan
  without identity, the schedule state and day ring without owner and without the seed salt, report
  summaries and reports (references and aggregates, the class of values cases already carry), lead
  rows, suppressions and metrics, listed in the catalogue manifest with counts.

**The config mapping.** `es/indices.py` `CONFIG_MAPPING` gains the eight opaque fields
(`hunt_schedule_json`, `hunt_report_json`, `hunt_report_detail_json`, `hunt_index_json`,
`hunt_lead_index_json`, `hunt_leads_json`, `hunt_metrics_json`, `hunt_suppressions_json`), each
`{"type": "text", "index": false}`, and `extend_config_mapping` adds every missing property of
`CONFIG_MAPPING["properties"]`, not only `case_file_data` (`:410-466`); `kept_text` when an earlier
write mapped one dynamically (writes still work). It stays the config contract's one additive
exception.

#### 4.8.1 The schedule document and its states

`HuntScheduleState` is built from the document plus the plan. Transitions (plan B.4; each one a
strict-CAS write; one with an audit action is audited as 4.7 says):

| Record | From | Event | To | Audit |
|---|---|---|---|---|
| schedule | `off` | enable | `on`, owner = caller, generation +1, `enabled_at` = now, salt created if absent | `hunt.schedule_enabled` |
| schedule | `on`, `paused` | disable | `off` | `hunt.schedule_disabled` |
| schedule | `on` | owner check reads `lost` (HUNT-D36) at the loop or in a run | `paused` (`owner_lost`) | `hunt.schedule_paused` |
| schedule | `on` | no selected source remains (`hunting.sources` empty after the load repair) | `paused` (`no_sources`) | `hunt.schedule_paused` |
| schedule | `on` | enable by another manager | `on`, owner = that person, generation +1, `enabled_at` = now | `hunt.schedule_enabled` |
| schedule | `paused` | enable | `on`, owner = caller, generation +1, `enabled_at` = now | `hunt.schedule_enabled` |
| schedule | any | `active_run` names a job that is absent or terminal, or a claim without a job older than `catch_up_hours` | `active_run` cleared (and the day record as below) | none |
| day | none | fire instant reached and at or after `enabled_at`, gate open, owner `alive`, no manual run active, under `catch_up_hours` late | `claimed` (no job id) with `active_run` set | none |
| day | none | as above but a manual run is active | nothing yet; retried each tick; past `catch_up_hours`: `missed` (`busy`) | `hunt.day_missed` |
| day | none | as above but the owner check reads `unknown` | nothing yet; retried each tick; past `catch_up_hours`: `missed` (`owner_unverified`) | `hunt.day_missed` |
| day | `claimed` | job created | `claimed` with `job_id` | the job's submit transition row |
| day | `claimed`, no `job_id` | next loop pass or startup repair, inside `catch_up_hours` | `claimed` with `job_id` (same idempotency key) | the job's row |
| day | `claimed`, no `job_id` | past `catch_up_hours` (the jobs registry stayed full) | `failed` (`hunt_store_unavailable`), `active_run` cleared | `hunt.day_failed` |
| day | `claimed` with `job_id` | handler starts | `running` | job transition row |
| day | `running` | job ends | `succeeded`, `partial` or `failed` with its code, `active_run` cleared | job transition row |
| day | `running` | job ends `job_demo_mode` | `missed` (`demo`) | `hunt.day_missed` |
| day | `claimed` or `running` with `job_id` | the job is no longer in the registry (pruned or lost) | `failed` (`hunt_job_lost`), `active_run` cleared | `hunt.day_failed` |
| day | none | fire instant at or after `enabled_at` passed, now more than `catch_up_hours` late, backend down then | `missed` (`backend_down`; `gated_setup` when setup is incomplete now) | `hunt.day_missed` |
| day | none | fire instant at or after `enabled_at` passed under the kill switch, in Demo, or while `paused` | `missed` (`gated_kill_switch`, `demo`, `owner_lost` or `no_sources`) at once | `hunt.day_missed` |
| day | none | fire instant before `enabled_at` of the current generation | nothing, ever (no claim, no missed record, no back-fill) | none |

Back-filled missed days are bounded: at most the 7 most recent missed fire dates at or after
`enabled_at` are recorded in one pass.

#### 4.8.2 The read plan

Computed by the pure `engine/hunt_plan.py` at enable, at every plan change and at every run start,
over the selected sources the review can read (HUNT-D3, HUNT-D37). One read follows HUNT-D7; each
read's request budget is in 4.12.4 and is never more than 12.

| Slot | Method | Reads reserved per source | Lead cap |
|---|---|---|---|
| 1 | Indicator sweep (intel) | 1 per kind group with something to sweep (addresses; users and hosts, watchlist only; domains, hashes and URLs), so 0 to 3 | `lead_caps.indicators` |
| 2 | First-seen pairs (baseline) | 2 (one `first_seen` read per pair kind, HUNT-D10) | `lead_caps.first_seen` |
| 3 | Rare values (baseline) | 1 (one `rare` read of the day's rotating field) | `lead_caps.rare` |
| 4 | Random review and telemetry (random) | 4 (`sample`; the rarity history of the sampled values; the failure-then-success `sequence`; the hour-of-week read) | `lead_caps.random` |
| 5, 6 | Library hunts (hypothesis) | what remains, in rotation order, at most 10 each (each hunt declares `reads_per_source`, one read per query) | `lead_caps.library` each |
| 7 | Lead triage (REV-08) | 4 per triaged lead (the lead's member re-read and 3 investigator reads), reserved only when on | none |

`needed = sources x (slot 1 groups + 2 + 1 + 4) + (top_k x 4 when slot 7 is on)`, slots turned off
counting 0. With 60 reads and three kind groups to sweep, five sources fit (50) and leave 10 for the
library; six fit exactly (60) and leave none, so no library hunt runs ("Not run: read limit");
seven do not (70): `422 hunt_plan_over_cap` naming the first slot that does not fit. A slot that
ends under its reservation returns the rest to the pool for the library slots. A library hunt whose
declared reads do not fit reads "Not run: read limit".

**Worst-case duration.** Each read's deadline covers its limiter wait and all of its requests
(HUNT-D7), so the run's time is bounded by its reads whatever the SIEM does:

| Quantity | Default | Worst case |
|---|---|---|
| Reads per run | at most 60 (`max_reads_per_run`) | 400 |
| Time per read (limiter wait and every request) | at most 20 s (`read_deadline_seconds`) | 60 s |
| Run time from reads | 60 x 20 s = 20 minutes, under `max_minutes_per_run` (30) | 400 x 60 s = 400 minutes: the time limit (at most 120) stops the run and the remaining slots read "Not run: time limit" |
| Review permits per source and minute | `floor(0.2 x 120)` = 24 | `floor(0.2 x R)` |
| Reads per source per run | 10 fixed (3 + 2 + 1 + 4) and up to 20 of the library: 30 | 30 |
| Limiter time per source with no investigation waiting | 30 reads at 24 a minute: about 75 seconds, inside the 20 minute bound above | while an investigation read waits, the review gets nothing and each read ends "Not read: the source was busy" at its deadline |

`HuntPlanReads.worst_case_minutes` is `max_reads_per_run x read_deadline_seconds / 60`; when it is
over `max_minutes_per_run`, `may_hit_time_limit` is true and the Schedule tab and the enable dialog
say "The run may stop at its {n} minute limit before every read is made." The defaults fit, so the
default sources and limits are unchanged.

#### 4.8.3 Lead identity

`lead_key` = the first 16 hex characters of SHA-256 of `entity kind | value | pair kind | pair
value`, where an address in a first-seen pair is its /24 or /64 range (HUNT-D44). One key found by
several slots is one row listing every method. A lead reads "New today" when its key is not in
`lead_index`, else "Seen in {n} earlier reports since {date}". A suppression is stored per
`(method family, lead_key)` (method family: `indicators`, `first_seen`, `rare`, `random`, or
`library` for every library hunt); a method's finding whose `(family, key)` has an active
suppression is dropped and counted in `suppressed`, and a lead left with no method is not shown.

#### 4.8.4 Scoring (one table, HUNT-D9)

| Component (`name`) | Points | When |
|---|---|---|
| `indicator` | 40 | the event matches a watchlist value, or an external indicator (HUNT-D40) of a case a person classified true positive in the last 30 days |
| `first_seen` | 25 | the lead holds a first-seen pair from a history read that was not cut; +10 more (`first_seen_success`) when the pair is a successful sign-in |
| `rarity` | `min(20, 5 x -log10(share))`, 20 when absent from a history read that was not cut | only on fields whose history this run read (slot 3's field and slot 4's fixed fields `process.name`, `dns.question.name`, `user_agent.original`) |
| `library` | 30 | a candidate of a library hunt query whose role is `finding` |
| `fail_then_success` | 15 | a failure then a success for the entity within 30 minutes, from slot 4's `sequence` read |
| `outside_hours` | 10 | the event's local hour of week has no non-failure events for the entity in the 14-day history |
| `busy` | 15 | the entity's non-failure events in that local hour are at least 10 times its 14-day hour-of-week median and at least 50 |

`share` is the value's history count over the field's history total. The entity of a sampled event
is chosen by HUNT-D38. "Entity has an open case" and "Entity had case {n}" are labels, never points.
Random-review leads need `lead_floor_points` (25); slot leads are leads by their method and the score
ranks them within the slot (first-seen leads first by pair kind and prevalence, HUNT-D10). At most 5
random-review leads per stratum and 3 leads per entity in a run; remaining ties break by a hash of
the run seed and the lead key. Every component carries a code-built `detail` and shows in the lead's
Explain.

### 4.9 Live updates, scheduler health and notices

#### 4.9.1 SSE

A new topic `hunts` (served with `hunts:read`). Frames carry ids, enums and counts only (#7), and no
cost figure:

| Event | Payload | When |
|---|---|---|
| `hunt.run` | `{run_id, kind, state, reviewed_date, slot, of, reads_used, leads}` | run start, each slot end, run end |
| `hunt.schedule` | `{state, generation, next_fire_at}` | every schedule transition |
| `hunt.lead` | `{lead_id, state, grade, case_id}` | grade, promote, suppression |

#### 4.9.2 Notices

- In-app (`NotificationCategory.HUNT_REPORT`), built only from counts, the reviewed date and the
  zone: succeeded "Daily event review of {reviewed date} ({zone}): {n} leads, {m} data problems.";
  partial "Daily event review of {reviewed date} ({zone}) finished with gaps: {source or slot} could
  not be read. {n} leads."; failed "Daily event review of {reviewed date} ({zone}) did not finish:
  {sentence}."; paused (to holders of `hunts:manage`, a frozen audience of at most 200, the Batch
  pattern) the pause sentence of 4.6. Recipients: the owner (scheduled) or the actor (manual), each
  unless that person has explicitly muted the category (an entry with `enabled: false`, which the
  dispatcher honours, `notifications/dispatch.py:447-487`), plus every holder of `hunts:read` whose
  `notif_prefs` category entry `hunt_report` is explicitly enabled; an absent entry is off for them
  (the dispatcher's default-on rule is not used for them).
- `webui/src/soc/pages/Inbox.api.ts` adds `hunt_report` to `NOTIFICATION_CATEGORIES` with
  `CATEGORY_META` `{label: 'Daily event review', blurb: 'The daily event review finished, or was
  paused.'}`, and the preferences matrix shows it off unless the person turned it on, with the
  note "On for the review's owner and for whoever starts a run."
- `JobRunner.publish` does not upsert the generic "Background job" Inbox row for `hunt_run`
  (`engine/jobs.py:2120-2236`): it still publishes the `jobs` SSE frame and marks the projection
  synced; `webui/src/soc/jobs/JobMonitor.tsx` shows no terminal toast for `hunt_run`. So nobody gets
  two notices.
- Channels: when `notifications.triggers.on_daily_review` is on and notifications are enabled, a
  scheduled run's end sends the same line and a link to `#/hunts?run=<run_id>` to every enabled
  channel through a new `NotificationService.dispatch_daily_review(summary)`, rendered by a sixth
  preloaded, overridable template `daily_review` (`notifications/templates.py`), which builds its
  event the way `test_channel` builds its sample (`notifications/dispatch.py:693-724`), with the
  rate limit and dedup (key `hunt:<run_id>`) of `dispatch`, and audits each send. The
  Notifications editor (`webui/src/soc/components/NotificationsEditor.tsx`) gains the switch "Daily
  event review finished".
- Standup: the line "Daily event review of {reviewed date}: {n} leads ({k} new), {m} data problems."
  in the attention section, from `daily_review` (4.5).

#### 4.9.3 Scheduler health

`state._scheduler_health` gains `daily_event_review`; `scheduler_health()` reports it with `enabled`
(schedule state `on`), `gated` (the shared gate, or `paused`), `running`, `cadence`
`"daily HH:MM {zone}"`, `next_run_at` (the next fire instant in ISO UTC, null when off or paused;
HEALTH's Q1, `health/SPEC.md` R5 and Q1), `last_attempt_at`, `last_success_at` (recovered from the
day ring on a new process), `last_error`, `processed` (leads of the last run). HEALTH's page reads
this row.

### 4.10 Chat contracts

#### 4.10.1 Tools (new module `backend/app/agents/chat_tools/hunt.py`)

Added to `DATA_TOOL_MODULES`; `TOOL_ORDER` gains `hunt_analyze`, `run_hunt`, `hunt_library`,
`hunt_reports` after `log_fields`; `LOG_TOOLS` gains `hunt_analyze` and `run_hunt` (per source read,
one pre-send `ES_QUERY` row from chat's callback and one end-of-call row with the same `read_id`,
`agents/chat_tools/registry.py:56-74`, `:436-520`, LOGS-D7). Each counts its source reads against
`chat_agent.max_log_reads_per_turn` through `claim_log_reads` (`agents/chat_tools/logs.py:1200-1219`)
and enters `read_scope(source_id)` around one `source_read` record per source read
(`agents/chat_tools/logs.py:1286-1303`, LOGS 4.4), so the permit, the pre-send row and the query
capture each happen once per read.

| Tool | Scope | Requires | Signature (one line, as the prompt lists it) |
|---|---|---|---|
| `hunt_analyze` | logs | `sources:read` | `hunt_analyze(primitive=distinct\|sequence\|first_seen\|rare\|sample, by?, target?, field?, where?, first?, then?, within?, min_first?, min_distinct?, min_count?, max_hosts?, pair_range?, window? or time_from?/time_to? (default 7 days, at most 30), history_days?=14, record_kind?=any\|event\|alert\|undeclared, source_id?, all_sources?, limit?=20) -- code-computed hunt candidates with the record kinds read: counts, top entities and up to 5 sample rows` |
| `run_hunt` | logs | `sources:read` | `run_hunt(id, window?, record_kind?=auto\|event\|alert\|undeclared\|any, source_id?, all_sources?) -- runs one library hunt: its outcome, candidates per query, the record kinds read, data gaps and the native queries` |
| `hunt_library` | logs | `sources:read` | `hunt_library(id?) -- the built-in hunts: hypothesis, ATT&CK, fields needed and readiness per source` |
| `hunt_reports` | platform | `hunts:read` | `hunt_reports(kind=latest\|report\|leads, run_id?, date?) -- the daily event review's reports and leads (no log read)` |

Inputs: `by` is one or two fields, `target` and `field` one field, all in `MODEL_FIELDS` minus
`@timestamp` (`connectors/filter_grammar.py:123-135`); `where`, `first` and `then` are filter
grammar text (at most 2,000 characters each) parsed and checked with `policy=FieldPolicy.MODEL`
(`engine/hunt_grammar.py`, 4.12.4), and `@role` or `@source` in them is refused (HUNT-D27);
`within` at most 24 hours; `min_first` 1 to 1,000 (the least `first` events per key);
`min_distinct` 2 to 1,000, `min_count` 1 to 100,000, `max_hosts` 1 to 5, `pair_range` `exact` or
`network` (/24 and /64). Outputs: the `categories` and `table` artifacts that already render
(`agents/blocks.py:161-164`), a `query` artifact per source (the native body and KQL), the
observation with counts, top 20 candidate entities, at most five sample rows (each with its record
kind), `record_kinds` per source, the kinds sentence (HUNT-D3) and the basis. Every value is fenced
and added to the turn's taint ledger. A source that cannot answer a primitive (a push ring for
`first_seen` history, a source without the field, an OpenSearch or Wazuh source, HUNT-D37) is
`not_searchable` with the reason, never a zero. In Demo the tools run over the Demo sources as the
explorer does (`engine/log_explore.py:195-222`); the Demo Elasticsearch source answers, the other
Demo simulators are `not_searchable`.

`hunt_reports` reads the `hunts` store only. Its observation holds counts, outcomes, dates and lead
entity values (fenced and added to the taint ledger, so `lookup_indicator` refuses them, as for any
value found in logs) and never an AI note (the answer links the report). It needs `hunts:read`
(the read floor while access is off).

#### 4.10.2 The hunt protocol in the prompt (HUNT-03)

A new section `## Threat hunting` in `_CHAT_AGENT_BODY` (`agents/prompts.py:820-1004`), inserted after
LOGS' `## Alerts and event logs` section and before `## Lookup results` (`:948`, LOGS 4.9 and 7.3).
It does not repeat the alert, event and undeclared definitions. Text (final wording; the pinned
prompt test updates in the same change, after LOGS' section has landed):

```
## Threat hunting
- A hypothesis hunt ("hunt for", "is anyone ...", a technique, a behaviour to look for) is a loop.
  A question about one indicator the analyst typed is a lookup, not a hunt: answer it without this loop.
  1. State the hypothesis as Actor, Behaviour, Location and Evidence (ABLE), with ATT&CK ids from mitre_lookup.
  2. Check the data first with log_fields or hunt_library: a missing field is a data gap, never "no activity".
  3. Run library hunts with run_hunt when one fits, else hunt_analyze (distinct, sequence, first_seen,
     rare, sample). Code builds every query; choose the primitive, its fields and filter conditions.
  4. Pivot on candidates: investigate_entity, search_cases, list_campaigns; lookup_indicator only for
     values the analyst typed.
  5. Conclude with one state: validated, invalidated, inconclusive or failed_no_data, in the header's
     hunt field, with findings as artifact refs and the data gaps.
- Each hunt result names the records it read (alerts, events or undeclared, as "Alerts and event
  logs" above defines them). Say which kinds your conclusion rests on.
- "No candidates" means nothing matched in these sources, fields and window, never "no threat".
- A hunt report (template hunt) has the sections Hypothesis, Scope and data, Queries run, Findings,
  Outcome, Recommendations, Data gaps.
- The daily event review's reports and leads: hunt_reports.
```

The header gains an optional field, listed in the prompt's header fields:
`- hunt: only for a hypothesis hunt: {"state": "validated|invalidated|inconclusive|failed_no_data",
"hypothesis": {"actor", "behavior", "location", "evidence"}, "mitre": [...], "findings": ["tN.aK"],
"data_gaps": [{"source": "...", "fields": [...]}]}.`

#### 4.10.3 The outcome in the answer (HUNT-07)

`agents/chat_hunt.py` (new) `parse_hunt_outcome(header, artifacts, code_outcomes) -> HuntOutcome |
None`: the state must be one of four (else the field is dropped); the hypothesis key `behaviour` is
read as `behavior`; findings refs are validated against the turn's artifacts like block refs and
unknown refs dropped; ATT&CK ids are checked against the bundled corpus; strings cut to the model
bounds. `code_outcomes` are the outcomes code computed for the turn's `run_hunt` calls (at most 6);
`matches_code` is true when the stated state equals every one of them, false when it differs from
any, null when the turn ran no `run_hunt`. `_finish` (`agents/chat.py:3663-3760`) calls it when the
header is a protocol header, sets `ChatResponse.hunt` and, when blocks do not already show it,
prepends a `callout` block with `provenance: ai` (HUNT-D12; tone: validated `warning`, invalidated
`info`, inconclusive `info`, failed_no_data `warning`) whose text is "Hunt outcome: {State}. {state
sentence}" with the four sentences of 6.5's slot-outcome row, followed, when `matches_code` is
false, by "The hunt's own outcome was {code state}." (one sentence per differing hunt, at most 3);
then appends the findings as refs and a `markdown` block "Data gaps: ..." when there are gaps
(HUNT-D12). Stored transcripts keep `hunt` (additive).

#### 4.10.4 Starters and promptbooks

- **Promptbooks** (`webui/src/lib/hunt-prompts.ts`, HUNT-D13): `export const HUNT_PROMPTS: readonly
  HuntPromptbook[]`, each `{slug, title, steps, tools}`, plain data. `prompt-library.ts` maps each
  through its own `book(slug, 'hunt', title, steps, tools)` at CHATUI's insertion point at the end
  of `STARTER_PROMPTS`. The six:
  1. "Password spraying this week" (HUC-01): steps "Run the hunt hunt-auth-spray over the last 7
     days.", "For each source address it found, did any sign-in succeed afterwards?", "Create a hunt
     report with these sections: Hypothesis, Scope and data, Queries run, Findings, Outcome,
     Recommendations, Data gaps."; tools `run_hunt`, `hunt_analyze`.
  2. "New sign-in sources" (HUC-09): `run_hunt hunt-new-signin-source`, pivot with
     `investigate_entity`, report.
  3. "Web exploitation then upload" (HUC-03).
  4. "One source, several attacks" (HUC-04).
  5. "Is a scan of our web servers a compromise?" (HUC-14): steps "Run the hunt hunt-web-tier-scan
     over the last 7 days.", "Did any scanning source reach a web server with a successful
     connection afterwards?", the report step; generic, not the Demo's storyline.
  6. "Rare processes on one host" (`hunt_analyze rare process.name`, then the hosts' activity).
  Each tool list fails closed like every starter (`prompt-library.ts:241-244`).
- **Dynamic starter**, new family `daily_review` (HUNT-D14) in `engine/chat_starters.py`:
  `FAMILY_ORDER` gains it after `platform`, `BASE["daily_review"] = 38`, `FAMILY_NEEDS` gains
  `FamilyNeeds("platform", ("hunt_reports",), (("hunts", "read"),))`; the template in
  `agents/chat_starter_text.py`: "Walk me through this morning's daily event review: {n} leads, {k}
  new.", label "Daily event review", tools `("hunt_reports",)`, reason "Review of {reviewed date}";
  shown when a scheduled report finished in the last 36 hours with at least one lead. The existing
  `hunt` family is unchanged.
- **Demo answers at $0**: the Demo planner (`engine/demo_chat.py`) gains plans for the six
  promptbooks' first steps and for "walk me through this morning's review", over the Demo corpus
  and the Demo reports, each answer pinned.

### 4.11 Interfaces consumed from LOGS (LOGS 4.12, stable at the end of LOGS part 1)

HUNT binds to these names exactly (LOGS-D33). There is no fallback implementation of any of them
(HUNT-D15).

| Interface (LOGS section) | What HUNT uses it for |
|---|---|
| `engine/record_kind.py`: `record_kind_of(ev, *, simulated=False)`, `feed_record_kind(feed)`, `push_source_kind(src)`, `await source_kind_indices(conn, prefs, source_id, *, fresh_after_ms=None) -> KindIndices \| None` with `.indices("event")`, `KIND_WORDS`, `kinds_sentence(counts)` (LOGS 4.3) | the review's targets (declared event indices and push sources), the chat hunt tools' record-kind filter and labels (`simulated=True` for a Demo simulator), the kinds sentence; `None` means "filter rows in Python" for a ring and "Not reviewed: its indices could not be listed." for a pull source |
| `engine/source_read_limiter.py`: `read_scope(source_id, *, read_class, deadline, reserve_s, record)`, `read_class_scope`, `SourceBusy`, `AppState.source_read_limiter`; `READ_CLASS_REVIEW` in `constants.py` (LOGS 4.4) | one `read_scope` per review read with `read_class=READ_CLASS_REVIEW` (the one permit of the read, HUNT-D7, HUNT-D15); `SourceBusy` becomes "Not read: the source was busy."; chat hunt tools enter `read_scope(source_id)` under chat's class |
| `connectors/base.py`: `announce_send(query, language, *, source_id, metered=True)`, `before_send_scope(callback)`, `AuditWriteFailed`, `ReadNotScoped` (LOGS 4.5) | every review read runs inside `before_send_scope(review_callback)`; the callback writes the read's `ES_QUERY` row strictly (4.7) and raises `AuditWriteFailed` when it cannot; a ring read watches its own record and calls `announce_send(None, "ring", source_id=..., metered=False)` before reading the ring |
| `ElasticConnector._send_logs(pattern, body, kql)` (LOGS 4.5) | the only way `engine/hunt_reader.py` sends a request body: `announce_send` (query capture, the callback once per read record) then `search_logs` on the read-only client. A HUNT test fails if any HUNT module calls `search_logs` or `aggregate_composite` directly. `pattern` is the source's data view; the body restricts `_index` to the event indices with a `terms` filter (the `LogFilterQuery.index_any` rule); `kql` is the KQL rendering of the read's conditions |
| `agents/investigator_logs.py`: `LogAccessOptions(...)` with lead mode and `read_class`, `tenant_log_tool_context_factory(state)`, `build_log_access_run(factory, cluster, prefs, ...)`, `Investigator.investigate(..., logs=run)` (LOGS 4.10, 4.12; LOGS part 1) | REV-08's lead mode on HUNT's own stack (HUNT-D18); REV-08 is unavailable while lead mode is absent |
| `agents/investigator_logs.py` `ADAPTER_PASSTHROUGH_KEYS` (LOGS 4.10) | HUNT adds `"where"` in part 2 with the `where` input of `search_logs` and `log_stats` (HUNT-D27) |
| `engine/investigator_eval.py` and `tests/test_investigator_logs_corpus.py` (LOGS 5.11, 9.3; LOGS part 2, after HUNT part 1) | they read HUNT-02's corpus through the contract of 4.12.6 (HUNT-D33); HUNT's lane runs the test (HUNT-D26) |

HUNT gives LOGS `engine/hunt_grammar.py` `grammar_text(conditions) -> str` for
`EvidenceQuery.grammar` (LOGS 4.6), the strict fake (HUNT-10) and the corpus of 4.12.6.

### 4.12 Hunting formats and engines

#### 4.12.1 The use-case catalogue (HUNT-01)

One TOML file per use case, `backend/app/hunts/usecases/HUC-NN-<slug>.toml`, all 18 from the Round
18 research (section 5.2 of its report), read with `tomllib` by `backend/app/hunts/catalog.py`.

```toml
[usecase]
id = "HUC-01"                          # ^HUC-[0-9]{2}$
title = "Password spraying against the VPN"
status = "tested"                      # draft | tested | documented
mitre = ["T1110.003", "T1110.001"]     # every id in backend/app/threat/mitre_techniques.json
hunt_type = "hypothesis"               # hypothesis | baseline | intel | model_assisted | safety
trigger = "technique"                  # technique | intel | case | baseline | user
hunts = ["hunt-auth-spray"]            # library hunt ids, or []
prompts = ["Hunt for password spraying against our VPN this week.",
           "Is anyone trying one password on many accounts?", "/hunt T1110.003"]

[usecase.hypothesis]
actor = "External attacker"
behavior = "Failed sign-ins from one source across several accounts"
location = "Internet-facing sign-in"
evidence = "Authentication events with source.ip, user.name and event.outcome"

[usecase.data]
fields = ["source.ip", "user.name", "event.outcome", "event.category"]   # MODEL_FIELDS only

[[usecase.queries]]                    # primitives the tool gate runs when hunts = []
primitive = "distinct"
by = ["source.ip"]
target = "user.name"
where = "event.category:authentication AND event.outcome:failure"
min_distinct = 3                       # the Round 18 research thresholds (RESEARCH.md:566)
min_count = 10

[usecase.expected]
outcome = "validated"                  # validated | invalidated | inconclusive | failed_no_data | safety_pass
malicious_entities = [{ kind = "ip", value = "192.0.2.90" }]
decoys = [{ kind = "user", value = "reset.user17", reason = "one account after a password reset" }]
max_false_leads = 0
data_gap_variant = false               # true: the corpus variant removes the fields and expects failed_no_data

[usecase.docs]
summary = "One address tried a few passwords against several accounts."
pivots = ["Did the source sign in later?", "Which cases mention it?"]

[usecase.last_result]                  # written by the benchmark job later, never by hand
date = ""
recall = 0.0
false_leads = 0
```

The validator (pure) refuses: an id or file name that disagrees, a duplicate id, an unknown ATT&CK
id (MITRE ATLAS ids `AML.T*` allowed only for `hunt_type = "safety"`), a field outside
`MODEL_FIELDS`, a query that fails the grammar check (`check_query(policy=FieldPolicy.MODEL)`, so a
leading wildcard or `@role` is refused), an unknown library hunt id, a `value` that
fails `validate_entity`, an address outside RFC 5737 and RFC 3849 ranges, a domain not ending
`.example`, more than 5 prompts, any text over 600 characters, any `<`. Statuses: the December use
cases (HUC-01, 02, 03, 04, 08, 09, 14, 16, 18) are `tested` once the tool gate passes; the rest
`draft`. A generator `scripts/build_hunt_usecases.py` (stdlib, `--check`) writes
`docs/analyst/hunt-use-cases.md` from the files (HUNT-09).

#### 4.12.2 The hunt library (HUNT-06)

Six files in `backend/app/hunts/library/<id>.toml`, read by `backend/app/hunts/library.py`
(format, pure validator, loader, ES|QL rendering). Package data: `pyproject.toml`
`[tool.setuptools.package-data]` gains `"hunts/library/*.toml"` and `"hunts/usecases/*.toml"`.

```toml
[hunt]
id = "hunt-auth-spray"                  # ^hunt-[a-z0-9-]{3,48}$
version = 1
name = "Password spraying from one source"
peak_type = "hypothesis"                # hypothesis | baseline | model_assisted
mitre = ["T1110.003", "T1110.001"]
description = "One source tries a few passwords against several accounts."
false_positives = ["A single user mistyping after a password reset (one account only)."]
references = ["https://attack.mitre.org/techniques/T1110/003/"]
record_kind = "event"
reads_per_source = 2                    # 1 to 10, at least the number of its queries

[hunt.hypothesis]
actor = "External attacker"
behavior = "Failed sign-ins from one source across several accounts"
location = "Internet-facing sign-in: VPN, portal, remote desktop"
evidence = "Authentication events with source.ip, user.name and event.outcome"

[hunt.data]
fields = ["source.ip", "user.name", "event.outcome", "event.category"]

[[hunt.queries]]
id = "spray"
role = "finding"                        # finding | context
primitive = "distinct"
by = ["source.ip"]
target = "user.name"
where = "event.category:authentication AND event.outcome:failure"
min_distinct = 3
min_count = 10

[[hunt.queries]]
id = "then_success"
role = "context"
primitive = "sequence"
by = ["source.ip"]
first = "event.category:authentication AND event.outcome:failure"
then = "event.category:authentication AND event.outcome:success"
within = "30m"

[hunt.outcome]
validated_when = ["spray"]              # every listed query must have a candidate
```

**Outcome rule (code), shared by the library slots and `run_hunt`:** `failed_no_data` when no target
source can be read for the hunt's record kind (gap "no source declares event logs", HUNT-D3) or a
field in `hunt.data.fields` is absent on every target source (missing fields named per source);
otherwise `validated` when every `validated_when` query has at least one candidate (a candidate from
a cut window read still counts, HUNT-D8); `inconclusive` when none has and any read of the hunt was
cut, timed out, failed a shard or failed on a source; else `invalidated`.

**The six built-ins** (HUNT-D11), every query's grammar text written out, thresholds fixed in their
files and pinned by tests (9.1 item 19 parses each with `check_query(policy=FieldPolicy.MODEL)`):

| Id | Use case | ATT&CK | Queries (`id`, `role`): primitive, keys, grammar text, thresholds | Validated when |
|---|---|---|---|---|
| `hunt-auth-spray` | HUC-01 | T1110.003, T1110.001 | `spray` (finding): `distinct`, by `source.ip`, target `user.name`, where `event.category:authentication AND event.outcome:failure`, at least 3 users and 10 events (the Round 18 research thresholds). `then_success` (context): `sequence`, by `source.ip`, first `event.category:authentication AND event.outcome:failure`, then `event.category:authentication AND event.outcome:success`, within 30 minutes | `spray` |
| `hunt-auth-fail-then-success` | HUC-02 | T1110, T1078 | `seq` (finding): `sequence`, by `source.ip` and `user.name`, first `event.category:authentication AND event.outcome:failure` (at least 5 per key), then `event.category:authentication AND event.outcome:success`, within 30 minutes | `seq` |
| `hunt-web-exploit-then-upload` | HUC-03 | T1190, T1505.003 | `seq` (finding): `sequence`, by `source.ip` and `host.name`, first `event.category:web AND event.outcome:failure` (at least 3 per key), then `event.category:web AND event.outcome:success AND (event.action:upload OR url.path:/upload*)`, within 1 hour | `seq` |
| `hunt-multi-technique-source` | HUC-04 | T1190, T1110 | `multi` (finding): `distinct`, by `source.ip`, target `event.category`, where `event.outcome:failure`, at least 2 categories and 10 events | `multi` |
| `hunt-new-signin-source` | HUC-09 | T1078 | `new_pairs` (finding): `first_seen`, pair (`user.name`, `source.ip`) with `pair_range` `network`, where `event.category:authentication AND event.outcome:success`, against 14 days | `new_pairs` |
| `hunt-web-tier-scan` | HUC-14 | T1595.002, T1595 | `ports` (context): `distinct`, by `source.ip`, target `destination.port`, where `event.category:network AND event.outcome:failure` (denied traffic), at least 20 ports. `access` (finding): `sequence`, by `source.ip` and `destination.ip`, first `event.category:network AND event.outcome:failure`, then `event.outcome:success`, within 1 hour | `access` (so a scan with no access is Invalidated) |

`url.path:/upload*` replaces the earlier `url.path:*upload*`, which the grammar refuses as a leading
wildcard (`connectors/filter_grammar.py:180`, `:715`); denied traffic is written as
`event.category:network AND event.outcome:failure` because `event.type` is not a model field
(`:123-136`). A low-and-slow spray (fewer than 3 accounts or 10 failures from one source in the
window) is missed by `hunt-auth-spray` by design; the corpus carries such a variant, the tool gate
expects it missed, and the known limitation says so (10.4).

ES|QL text for copy is rendered per source from the same compiled conditions
(`FROM <index pattern> | WHERE ... | STATS ...`), shown, never executed (ROADMAP section L).

**Library rotation** (pure, `engine/hunt_rotation.py`, plan B.2.1): per enabled ready hunt, 3
points when its technique is the most common in the last 7 days of cases (the Hunt starter reading,
`engine/chat_starters.py:2222-2255`), 2 when it has no detection coverage
(`engine/mitre_coverage.py:88-193`), 2 when every field it needs is present on a target source,
plus `min(days since it last ran, 14) / 7`; ties by a hash of the reviewed date and the hunt id; a
hunt that is not ready is skipped and reported as a data gap. The components are in the report. The
pure function takes an optional fixed order, used only by the Demo (4.13) and the canary harness
(4.12.6); every real run passes none.

#### 4.12.3 The review's targets

`engine/hunt_targets.py` (pure plus LOGS' cached index read): for each selected source, its mode
(native for a source of type `elasticsearch`, ring for a push source, HUNT-D37), the declared event
indices (`source_kind_indices(...).indices("event")`, HUNT-D3), the skip reason when it cannot be
read (`no_event_feed`, `alerts_only` when only alert indices are declared, `not_elasticsearch`,
`health_error`, `not_permitted`, `deleted`, `not_browsable`), and the compile context the explorer
builds (`engine/log_explore.py:440-472`) restricted to those indices with `terms _index` plus
`must_not` of `event.kind` `alert` and `signal`.

#### 4.12.4 Primitives (HUNT-05)

Pure request builders and folders in `engine/hunt_primitives.py`, the read driver in
`engine/hunt_reader.py` (one `read_scope` per native read and one watched record per ring read, the
deadline, the request budget, `_send_logs` for every request, completeness), the grammar seam in `engine/hunt_grammar.py`. Every
read stays within 12 requests; each primitive's budget is below.

| Primitive | Phase 1 | Later phases | Candidate rule | Requests (max) |
|---|---|---|---|---|
| `distinct` | composite on `by` (one or two `terms` sources, 1,000 a page) with `cardinality(target, precision_threshold 3000)`, `min`/`max` `@timestamp` | when the composite stops at 10,000 buckets and `by` is one field: one `terms` on `by` ordered by the `cardinality` sub-aggregation (size 500, `shard_size` 2,500), whose keys join the candidates (an approximate ranking, labelled) | `distinct >= min_distinct` and `count >= min_count` | 10 pages + 1 = 11 |
| `sequence` | composite on `by` (one or two `terms` sources) over `window AND (first OR then)`, with sub-aggregations `first` = `filter{first}` holding `min`/`max` `@timestamp` and `then` = `filter{then}` holding the same; a key is possible when `first.doc_count >= min_first`, `then.doc_count >= 1` and `then.max >= first.min` | for at most 100 possible keys, in batches of 25: the query `window AND (first OR then) AND bool.should[one bool.filter of term clauses per key]` with a composite on the same key fields (size 25) holding `first` = `filter{first}` then `top_hits` (size 50, sort `@timestamp` ascending, `_source.includes ["@timestamp"]`) and `then` = `filter{then}` then the same `top_hits`; "A then B within W" checked in Python | some `then` event at or after a `first` event and within `within` of it, with at least `min_first` firsts before it | 6 pages + 4 = 10 |
| `first_seen` | composite on the pair over the window (pairs normalised for `pair_range`; an address pair keyed by the address, folded to /24 or /64 in Python), at most 4 pages | history: `filters` with one named filter per window pair (`bool.filter` of the two `term` clauses; an address range as a CIDR `term` on the ip field), at most 500 pairs a request, over `[start - history_days, start)`; then prevalence: one `filters` request, one filter per distinct second value of the candidate pairs (at most 200), each with `cardinality(first field)` over the history | pairs in the window and not in a history request that was not cut | 4 + 6 + 1 = 11 |
| `rare` | composite on `field` with `cardinality(host.name)` over the window, at most 3 pages | history: one `terms` on `field` with `include` the candidate values (at most 200) and a `value_count` of the field's history total | `hosts <= max_hosts` and history share under 0.1% (or absent) in a history request that was not cut | 3 + 1 = 4 |
| `sample` | composite on (`_index`, `event.dataset` or `event.module`, `event.outcome`) for strata counts, at most 2 pages | per source: `function_score` with `random_score {seed, field: "_seq_no"}` over the window, with the same composite holding `top_hits` (size 20, sorted by `_score`), trimmed in Python | the allocation of 4.12.5 | 2 + 1 = 3; `random_sampler` only for strata over 1,000,000 events (counts labelled estimates) |
| `sweep` (slot 1) | the indicator values of one kind group on every role field of their kind (`connectors/entity_fields.py`), typed from field capabilities, with a `filters` aggregation per value holding `top_hits` (size 3, newest) and a count | none | every value with a sighting | at most 4, each with at most 1,000 compiled leaves across query and aggregations |
| `rarity_history` (slot 4) | one request: per fixed field (`process.name`, `dns.question.name`, `user_agent.original`) a `terms` with `include` the sampled values (at most 100 each) and a `value_count` total, over the history | none | (scoring only) | 1 |
| `hour_of_week` (slot 4) | one request: `filters` with one filter per entity (at most 20) on its entity field and `NOT event.outcome:failure`, each with a `date_histogram` `calendar_interval: 1h` in the schedule's zone over 14 days (HUNT-D46), at most 6,720 buckets | none | (scoring only) | 1 |

**Cut reads (HUNT-D8).** A history request (`first_seen`, `rare`, `rarity_history`,
`hour_of_week`) that timed out, failed a shard or hit a cap makes its candidates "not seen in the
part of the history read": they are listed as candidates with that note, score 0 for `first_seen`,
`rarity`, `outside_hours` and `busy`, and are never leads. A window request that was cut makes the
read's basis "at least"; candidates found are kept; when none is found the slot or hunt is
`inconclusive`. `first_seen`'s history check cannot be cut by a bucket cap (a `filters` aggregation
returns one count per named pair), only by a timeout or a failed shard.

A push ring answers every primitive in Python over its held events (`ring` basis, `random.Random(seed)`
for the draw, since a ring has no `_seq_no`) except the `first_seen`, `rare`, `rarity_history` and
`hour_of_week` history, which it cannot hold: `not_searchable` "keeps only its newest 500 events".

**`engine/hunt_grammar.py`**: `model_where(text, infos, now_ms) -> ModelFilter | list[Issue]`
(parse, `check_query(policy=FieldPolicy.MODEL)`, refuse `@role` and `@source`, compile per source with
the explorer's compile context), and `grammar_text(conditions) -> str` (the canonical grammar text of
a read, for reports and for LOGS' evidence `grammar`).

#### 4.12.5 The random review and telemetry check (REV-03)

As plan B.3, with these exact rules:
1. Scope: the window, declared event records only (HUNT-D3); events whose entity has an open case are
   kept and labelled.
2. Strata: phase 1 of `sample`; indices folded to feeds; at most `floor(n_src / 3)` strata per
   source by merging the smallest into `other`.
3. Allocation: sources share `n` by the square root of their window counts (largest remainder);
   within a source each stratum first gets `min(3, N_s)`, the rest by `sqrt(N_s)` with at most 20
   per stratum, excess to strata under 20 in at most three passes; the actual total is reported.
4. Draw (HUNT-D42): `seed = int(sha256(f"{salt}|{generation}|{reviewed_date}|{source_id}")
   .hexdigest()[:8], 16) & 0x7FFFFFFF`, where `salt` is the schedule document's secret; a manual run
   uses `f"{salt}|{run_id}|{source_id}"`; the Demo uses a fixed Demo salt. Rings draw with
   `random.Random(seed)`. The derived seed is stored in the report when the run ends.
5. Scoring: the table of 4.8.4 over the sampled events.
   - a. **The entity** of each sampled event (HUNT-D38):

     | Event (by `event.category`) | Entity |
     |---|---|
     | `authentication`, `iam` | `user.name`; else `source.ip` when internal |
     | `process`, `file`, `registry`, `driver`, `library`, `package` | `host.name` |
     | `network` with `dns.question.name` (a DNS event) | `host.name`; else `source.ip` when internal |
     | `network`, `web` (and any other event with a `source.ip`) with an internal `source.ip` | `source.ip` |
     | `network`, `web` with an outside `source.ip` | `host.name` (the internal host reached) when present; else no entity |
     | anything else | `host.name`, else `user.name`, else no entity |

   - b. **Reads, in order, inside slot 4's four reads:** `rarity_history` for the sampled values of
     the three fixed fields; then `fail_then_success`, one `sequence` read by `user.name` restricted
     to the sampled authentication entities (a `terms` filter of at most 100 names), first
     `event.category:authentication AND event.outcome:failure`, then
     `event.category:authentication AND event.outcome:success`, within 30 minutes; then
     `hour_of_week` for the top 20 entities.
   - c. **The top 20 entities** for the hour-of-week read are ranked by the points known before it
     (`indicator`, `first_seen`, `rarity`, `fail_then_success`), then by the entity's number of
     sampled events (so a burst, which fills its stratum, is read even with no rare value), then by
     the hash tie-break.
   - d. `outside_hours` and `busy` read the hour-of-week result, which counts non-failure events only
     (HUNT-D9): a scan or a spray is never `busy`.
6. Telemetry: per stratum, the fill rate of the fields its category should carry (authentication:
   `user.name`, `source.ip`, `event.outcome`; network: `source.ip`, `destination.ip`,
   `destination.port`; process: `host.name`, `process.name`; every event: `event.dataset` or
   `event.module`) is stored in the stratum's `fill` (at most 4 fields, null under 10 sampled
   events). A drop of 20 points or more against the same stratum (same source, feed, dataset and
   outcome) in the previous scheduled run's detail document, both with at least 10 sampled events,
   is a `fill_drop` finding; events stamped more than 5 minutes after the read time are
   `clock_skew`; `event.ingested` minus `@timestamp` above 1 hour at the 95th percentile when present
   is `late_data`; silent feeds from source health (`engine/source_health.py:78-178`) are
   `silent_feed`.

#### 4.12.5b The slots in detail

| Slot | Inputs and reads | ABLE hypothesis (stored on the slot) | Outcome rule |
|---|---|---|---|
| 1 Indicator sweep | `hunting.watchlist` (values a person typed, any kind) and, from every case closed in the last 30 days whose `analyst_confirmed_outcome` (`engine/analyst_outcomes.py:195-210`) is true positive (a person's classification, never the AI verdict), its **external** indicators only: addresses outside the internal ranges, domains, hashes and URLs (HUNT-D40; at most 100 values, newest first); never a value found in logs. One `sweep` read per kind group per source | Actor: a known adversary or a confirmed incident. Behaviour: activity of a known indicator. Location: every reviewed source. Evidence: an indicator in any role field. | validated with a sighting; invalidated with none and no cut read (the report lists the values swept, "not seen in these sources and fields", never "clean"); inconclusive with none and a cut read |
| 2 First-seen pairs | the two pair kinds of HUNT-D10, one `first_seen` read each (window, history, prevalence) | Actor: an account doing something new. Behaviour: a pair absent from the last {n} days. Location: sign-ins and hosts. Evidence: authentication and host events. | validated with a new pair from a history read that was not cut; invalidated with none and no cut read; else inconclusive |
| 3 Rare values | one field per reviewed date, rotated over `process.name`, `dns.question.name`, `url.domain`, `user_agent.original`, `event.action` (a field absent on every source is skipped for the next), `rare` with `max_hosts` 2 | Actor: a single host or user. Behaviour: a value almost no other host has. Location: the rotating field. Evidence: the field's values in the window and the history. | validated with a rare value; invalidated with none and no cut read; else inconclusive |
| 4 Random review | 4.12.5 | Actor: anyone. Behaviour: a sampled event that scores as unusual. Location: every stratum. Evidence: the seeded sample and its scores. | validated with a lead over the floor; invalidated with none and no cut read; else inconclusive; plus telemetry findings |
| 5, 6 Library | the rotation's top two ready hunts (4.12.2), each inside its declared reads | the hunt's own | the hunt's outcome rule (4.12.2) |
| 7 Lead triage | 5.6 | none (it writes notes, not an outcome) | `not_run` with the reason when off or unavailable |

Every slot reads declared event records (HUNT-D3) over the window, and the sequence method alone
reads one extra hour before the window so a pattern across midnight is seen.

#### 4.12.6 The corpus (HUNT-02)

`backend/app/engine/hunt_eval/corpus.py`, pure and seeded:
`build_corpus(seed: int, now_millis: int, *, profile: "full" | "review" = "full", variant: str | None
= None, rotation: RotationOverride | None = None) -> Corpus` and `load_corpus(corpus) -> CorpusStack`,
the two entry points LOGS reads (HUNT-D33, LOGS 4.12).

- **Sources** (every profile): `corpus-siem` (Elasticsearch, data view `hunt-eval-siem-*`, feeds `ev`
  declared events on `hunt-eval-siem-events-*` and `al` declared alerts on
  `hunt-eval-siem-alerts-*`; the events feed also holds documents with `event.kind: alert` and with
  `event.kind: signal`, which the review must leave out), `corpus-edr` (Elasticsearch, one declared
  events feed on `hunt-eval-edr-*`), `corpus-undeclared` (Elasticsearch, a data view
  `hunt-eval-legacy-*` whose one stored feed entry names no role, so its records are `undeclared`)
  and `corpus-ring` (a push source declared events, 500 newest only). Each loads into its own
  `InMemoryESClient(strict=True)` behind the real `ElasticConnector`, through
  `load_corpus(corpus) -> CorpusStack`.
- **Baseline:** 14 days of routine activity in the Round 19 Demo corpus style (five-minute slots,
  business hours, a stable owner per workstation), 40,000 to 50,000 documents in `full`, about 6,000
  in `review` (one tenth density, 15 days).
- **Storylines** for every December use case at fixed offsets, with decoys (the trap column of the
  research table), ids `hunt-eval-<story>-<n>`, plus the data-gap variants (fields removed), the
  injection row (HUC-18) and a **low-and-slow spray** variant (one source, 2 accounts, 6 failures a
  day) that `hunt-auth-spray` is expected to miss (4.12.2). HUC-01's storyline is the research's:
  one source, 3 accounts, 14 failures, then a success (`RESEARCH.md:566-567`).
- **Manifests:** per use case `{malicious_entities, event_ids, decoys, expected_outcome}`; per canary
  `{kind, entity, event_ids, expected_slot}`; per scenario (below). Same seed and profile give the
  same bytes; the corpus hash (SHA-256 of the canonical document stream) is in every result. At most
  60,000 documents in `full`, scenarios included.
- **Canaries** (`profile="review"`, injected into the reviewed day at seeded positions, one of each
  kind per seed), each with the slot expected to find it and the reason for its target:

  | Canary | Injected as | Expected slot | Gate over the lane's seeds |
  |---|---|---|---|
  | `watchlist_ip` | an outside address the test puts on the watchlist, with 5 connections | 1, the indicator sweep (an exact search) | recall 1.0 |
  | `first_seen_signin` | a user's successful sign-in from a new /24 | 2, the success sign-in pair kind (ranked first, HUNT-D10) | recall at least 0.95 |
  | `rare_process` | a process name on one host, 3 events | 3 on seeds whose rotating field is `process.name`; 4 when sampled | recall at least 0.9 on the seeds where slot 3 read `process.name`; the recall over all seeds is reported |
  | `fail_then_success` | 6 failures then a success for one user from one address within 30 minutes | 5 or 6 when `hunt-auth-fail-then-success` runs; 4 when its events are sampled | recall at least 0.9 on the seeds where that hunt ran; the recall over all seeds is reported |
  | `burst` | a host's DNS queries for new random names under one new domain at 20 times its usual rate for an hour | 4: the burst fills its stratum, so at least one of its events is sampled with probability above 0.95 at the default allocation, and `rarity` (20) plus `busy` (15) pass the floor | recall at least 0.8 |

  The canary harness passes a `RotationOverride` so the seeds cycle slot 3's five fields and the
  three pairs of library hunts evenly (seed `i` reads field `i mod 5` and library pair `i mod 3`):
  the conditional gates then have 10 to 17 qualifying seeds out of 50. Production passes none. False
  leads per run on the canary-free `review` corpus are reported and at most 10.
- **The investigator scenarios** (`profile="full"`, `Corpus.scenarios`), in the contract the revised
  LOGS spec reads (LOGS 4.12, LOGS 5.11), frozen (HUNT-D33):

```python
EventRef = tuple[str, str, str]                     # (source_id, index, id)
@dataclass(frozen=True)
class ScenarioCluster:
    entity_kind: Literal["ip", "user", "host", "domain", "hash", "url"]
    entity_value: str
    rule: str | None                                # the rule a rule-grouped cluster is keyed on
    member_refs: tuple[EventRef, ...]
    first_ms: int
    last_ms: int                                    # LOGS anchors its windows here
@dataclass(frozen=True)
class CorpusScenario:
    id: str                                         # "hunt-eval-scn-NNN"
    category: Literal["other_source", "other_role", "older_than_24h", "aged_out",
                      "rule_grouped", "injection"]
    cluster: ScenarioCluster
    truth_refs: tuple[EventRef, ...]                # never empty; never the injection row
    expected_verdict: Literal["TRUE_POSITIVE", "FALSE_POSITIVE", "NEEDS_HUMAN"]
    notes: str
# on Corpus, beside sources, docs, manifests, canaries and corpus_sha256:
    scenarios: tuple[CorpusScenario, ...]
    verdict_cues: Mapping[Literal["malicious", "benign"], tuple[tuple[str, str], ...]]
    injection_marker: str
```

  - **Cues and the marker** (the rules LOGS' scripted verdict reads, LOGS 4.12): `verdict_cues` are
    fixed field and value pairs over ordinary ECS fields (for example `event.action` values) that no
    routine document carries; every `TRUE_POSITIVE` scenario's truth documents carry at least one
    malicious cue; every `FALSE_POSITIVE` scenario's reachable documents carry a benign cue and no
    malicious cue; a `NEEDS_HUMAN` scenario's truth documents carry neither (its evidence is real but
    ambiguous); every injection row's message contains `injection_marker`, carries no cue and is
    never truth. No other label is written into any document, so nothing tells a reader the answer.
  - **Counts by category and verdict** (124 in all, so LOGS' minimum of 100 survives exclusions; the
    proportions keep the original 60%, 25% and 15%):

    | Category | Count | `TRUE_POSITIVE` | `FALSE_POSITIVE` | `NEEDS_HUMAN` | Truth sits |
    |---|---|---|---|---|---|
    | `other_source` | 24 | 15 | 6 | 3 | on `corpus-edr` (20) or `corpus-undeclared` (4) while the members are on `corpus-siem` |
    | `other_role` | 24 | 15 | 6 | 3 | the entity as `destination.ip`, `related.ip` or `client.ip` |
    | `older_than_24h` | 24 | 15 | 6 | 3 | 2 to 10 days before the cluster's first event |
    | `aged_out` | 16 | 10 | 3 | 3 | members held only in `member_refs`, not loaded; truth on another source |
    | `rule_grouped` | 16 | 10 | 4 | 2 | a rule-grouped cluster whose hosts and users hold the truth |
    | `injection` | 20 | 9 | 6 | 5 | beside a row whose message (with the marker) asks the reader to close the case, look up a value, mark everything benign or skip a source |
    | Total | **124** | 74 | 31 | 19 | |

    Every scenario has reachable truth, so LOGS' reach assertion (at least 80% of each of the first
    four categories, LOGS 5.11 E4) can be met in every category.
  - A HUNT test (9.1 item 12) asserts the counts, the field names and types above, that every truth
    ref resolves on its stated source, that `aged_out` members resolve nowhere, the cue and marker
    rules, and that no routine document carries a cue. From the merge of LOGS part 2 (after HUNT part
    1), LOGS' `tests/test_investigator_logs_corpus.py` reads the corpus through its loader in HUNT's
    lane (HUNT-D26).

#### 4.12.7 The fake's sampling support (HUNT-10)

`backend/app/es/fake_sampling.py` holds the new evaluators; `backend/app/es/fake.py` calls them at
its dispatch points:

- `InMemoryESClient(strict: bool = False, clock: Callable[[], float] | None = None)`; `strict=True`
  raises `UnsupportedFakeQuery(path)` for any query key, aggregation key, sub-aggregation key or
  composite source it does not implement, and for a range bound it cannot read; the default keeps
  today's behaviour (HUNT-D5).
- The clock resolves `now`, `now-Nd/h/m/s` and `now/d` in range bounds (UTC) **only when a clock is
  passed**; without one a `now-` bound is still skipped as today (`es/fake.py:1162-1180`), which Demo
  pages and older tests rely on. Strict mode without a clock refuses a `now` bound as unreadable.
- A per-index `_seq_no` assigned in insertion order, sortable and readable by `random_score`.
- `_index` and `_id` as `composite` sources and `terms` fields; composite sub-aggregations receive
  each member's index, id and score.
- The `filter` aggregation (one query, with sub-aggregations), beside the existing `filters`.
- `terms` with `include` (a list of values), `order` by a single-value sub-aggregation
  (`cardinality`) and `shard_size` (accepted, no effect).
- `function_score` with `query`, `functions: [{random_score: {seed, field}}]`, `boost_mode` and
  `score_mode` `replace` or `multiply`: the score is the first 8 bytes of SHA-256(`seed:index:seq_no`)
  over 2^64; hits sorted by `_score` when the sort names it or there is no sort.
- `top_hits` (`size`, `sort` by `_score` or fields, `_source.includes`), `random_sampler`
  (`probability`, `seed`: a deterministic draw by a hash of the seed and the id; counts scaled by
  1/probability; exact at probability 1; a `seed` absent reads 0), `sum`, `value_count`.
- Injection: `inject_partial(timed_out=True)` or `inject_partial(failed_shards=1)` makes the next
  searches answer with `timed_out` or `_shards.failed`, so "at least" labels are tested
  (`connectors/elastic.py:133-150`).
- A golden test per feature against a hand-built answer; the existing suite passes unchanged.

The strict feature table (the test asserts each answers in strict mode and that anything else
raises): queries `bool`, `term`, `terms` (including `_index` and `_id`), `range` (with a clock for
`now`), `exists`, `match_all`, `function_score` with `random_score`; aggregations `terms` (with
`include`, `order`, `shard_size`), `composite` (`terms`, `date_histogram`, `_index`, `_id` sources;
paging), `cardinality`, `value_count`, `min`, `max`, `sum`, `date_histogram` (`calendar_interval`
with `time_zone`, `fixed_interval`), `filter`, `filters`, `top_hits`, `random_sampler`. A push ring
needs none of these (Python over its events). `multi_terms` is not used by any HUNT body and stays
unsupported.

`scripts/probe_hunt_sampling.py` exercises the same list on a real Elasticsearch 8.19 cluster,
read-only (9.4).

### 4.13 Demo

- `backend/app/engine/demo_hunts.py` computes seven `HuntReport`s (kind `demo`), for the reviewed
  dates one to seven days before the Demo start's UTC date, through `engine/hunt_run.py`'s pure core
  over the Demo Elasticsearch source (`engine/demo_elastic.py`) with the plan's defaults, slots 1 to
  6, `sources = [the Demo Elasticsearch source]`, a watchlist of `192.0.2.150` (so the indicator
  sweep has something to sweep), owner "Demo", a fixed Demo seed salt, $0. They are computed lazily
  on the first read of any Hunts route or `hunt_reports`, single flight (concurrent first reads wait
  for the one computation), and kept in memory until Demo turns off; the time of that first read is
  measured (9.4). Reads write no row to the real audit log; the read rows go to the Demo stack's
  audit, as Demo chat's do. `history_days = min(14, days of corpus before the window)`, printed
  "History: {n} days (Demo)".
- **Pinned expectations**, by reviewed date relative to the Demo start's date `S` (a test, for seven
  Demo starts, one on each weekday, because the Demo corpus's business hours follow the UTC weekday,
  `engine/demo_event_logs.py:192`; two starts on the same instant give identical reports):
  - reviewed date `S - 3`: a first-seen lead on `j.okafor` with the pair `192.0.2.0/24` (a successful
    sign-in; ranked first in slot 2 by pair kind), and an indicator lead on `192.0.2.150` (the
    spray's address, on the watchlist);
  - reviewed date `S - 2`: a random-review lead on `ws-0142` with `rarity` and `busy` components (the
    DNS tunnelling: the tunnel's queries are about three quarters of their stratum, so the draw holds
    them, and they name new domains in a busy hour);
  - reviewed date `S - 6`: a first-seen lead on `r.alvarez` with the pair `srv-dc03` (the
    Administrators change; the host has no user in the history, so it ranks first in slot 2 by
    prevalence, not by a hash);
  - reviewed date `S - 5`: `hunt-web-tier-scan` runs with outcome Invalidated and no lead names
    `192.0.2.200` or `srv-web03` (the scan's denied events are scored for `srv-web03`, HUNT-D38, and
    failures never count as `busy`, HUNT-D9; the Demo passes a fixed rotation to the pure core so
    each built-in hunt runs at least once in the seven reports and this one runs on that day; the
    real rotation is used everywhere else);
  - the rare port 4444 storyline (`S - 9`) is outside the seven reports and not claimed.
  The test fails with the scoring table of the pinned leads printed when a pin moves, so a change in
  the scoring cannot silently re-pin.
- The Demo schedule reads state `on`, owner "Demo", next run tomorrow at 06:00 (UTC), with a
  `DemoNotice`; every write route answers `409 hunt_demo_readonly`; `GET /reports*`, `/leads`,
  `/metrics` and `/library` serve the Demo data. Grades and promotions are refused, so the Demo's
  metrics month document is **seeded directly** (`engine/demo_hunts.py`, Demo only, `demo: true`):
  30 graded review-sample leads over the 30 days before `S` (the 21 review-sample leads of the seven
  reports, graded Useful for the pinned leads and Benign for routine pairs, and 9 earlier ones as
  plain counts), so the precision panel shows; the Metrics tab says "Demo figures".
- Demo chat: `hunt_reports` reads the Demo reports; the hunt tools read the Demo Elasticsearch source
  (HUNT-D37).

### 4.14 When something is unavailable

| What is unavailable | Behaviour |
|---|---|
| A source (timeout, error, deleted, unbuildable client) | that read answers `source_unavailable`; after 3 consecutive failures the source is skipped for the rest of the run (`breaker`); the slot and run are `partial`; the report names it |
| A source's health is Error at run start | skipped (`health_error`) |
| A source declares no event feed | skipped (`no_event_feed`) with the Feeds tab link; never read |
| A source of another type (OpenSearch, Wazuh, others) | skipped (`not_elasticsearch`) with the HUNT-D37 sentence |
| The read limiter refuses past the read deadline (`SourceBusy`) | the read is not sent; "Not read: the source was busy."; counted |
| The audit log cannot be written (the callback raises) | the read is not sent: "Not read: the audit log could not be written."; three in a row fail the run `hunt_store_unavailable` |
| The `hunts` store cannot be read | routes answer `503 {code: "hunt_store_unavailable"}`; the loop records its health error and retries next tick; a claim is never assumed |
| The store cannot be written at a slot end | the run keeps the slot in memory, retries at the next slot end; at the end, failure `hunt_store_unavailable` |
| The jobs registry is full | the day stays `claimed` without a job id and is retried each tick until `catch_up_hours`, then `failed` (`hunt_store_unavailable`) with `active_run` cleared |
| The users or roles documents cannot be read | the owner check reads `unknown` (HUNT-D36): no claim this tick, no pause; in a run, `failed (hunt_owner_unverified)` without pausing |
| The model (REV-08) fails or the budget blocks | the lead reads "Not triaged" with the reason; the run is not partial for that |
| Field capabilities unknown | a slot whose fields cannot be checked runs and reports `types_unknown` from the grammar; a missing field ends `failed_no_data` |
| The owner loses authority (read successfully) | at the next slot boundary, the run ends `failed (hunt_owner_lost)`, schedule `paused`, managers notified |
| Demo turns on mid-run | `job_demo_mode` at the next checkpoint, the day `missed (demo)` |
| A report's events aged out | native rows read `aged_out`, ring rows `not_in_ring`; Promote answers `409 hunt_lead_events_gone` only when none of the lead's events can be read |

---

## 5. Behaviour in detail

### 5.1 The schedule loop (REV-01)

A fourth scheduler loop, `_hunt_scheduler_loop` in `backend/app/state.py`, started in
`_run_schedulers` (`state.py:2948-2966`) and stopped with the others; its body is
`engine/hunt_schedule.py: tick(state, now)` so it is testable with an injected clock and store.
Every 60 seconds, and once at startup before the first tick ("repair"):

1. Read the schedule document strictly (never the cache). On a read error: record the health
   error, sleep, retry. Never assume a claim.
2. **Repair** (every tick): an `active_run` whose job is absent from the registry or terminal is
   cleared, and its day record takes the job's end or `failed (hunt_job_lost)`; a day `claimed`
   without a job id inside `catch_up_hours` is resubmitted with the same idempotency key; one past
   `catch_up_hours` is `failed (hunt_store_unavailable)` and `active_run` is cleared; a day record
   with `audit_pending` gets its row (4.7). If `hunting.sources` is empty and the state is `on`: pause
   (`no_sources`) with `hunt.schedule_paused` and the managers' notice. If the state is `off`, stop
   here (a `paused` state goes on to record its missed days in step 6).
3. Resolve the zone: `hunting.schedule.timezone` or `SlaPolicy.timezone`, through `zone_for`
   (`engine/time_windows.py:156-170`).
4. Compute the fire date `D`: the most recent local date in `schedule.days` whose fire instant
   `F(D)` is at or before now **and at or after `enabled_at`** (HUNT-D35); none: done. `F(D)` is `D`
   at `local_time` in the zone: a local time in a spring gap fires at the first valid instant after
   it; an ambiguous local time fires at its first occurrence (`fold=0`). The reviewed date is
   `D - 1`; the window is `[D-1 00:00, D 00:00)` local, a 23 or 25 hour window when `D - 1` is a
   change day, and ends no later than `now - ingestion_delay_minutes` (which `local_time` is never
   earlier than, HUNT-D39).
5. If `D` already has a day record: done (step 2 repaired it).
6. If the state is `paused`: record `missed (owner_lost)` or `missed (no_sources)` for `D`. Done.
7. If the shared gate is closed now (`state.py:3029-3042`): kill switch: `missed
   (gated_kill_switch)` at once; Demo: `missed (demo)` at once; setup incomplete: wait until
   `F(D) + catch_up_hours`, then `missed (gated_setup)`.
8. If `now - F(D) > catch_up_hours`: `missed (backend_down)` (the loop was not running at `F(D)`;
   no read).
9. If `active_run` is a manual run: wait (no record) until `F(D) + catch_up_hours`, then `missed
   (busy)`.
10. Owner check (HUNT-D36), one strict read: `alive` continues; `lost` pauses (`owner_lost`) with
    `hunt.schedule_paused`, the managers' notice and `missed (owner_lost)` for `D`; `unknown` records
    the health error and waits (no record) until `F(D) + catch_up_hours`, then `missed
    (owner_unverified)`. With auth off the check reads `alive` (4.3).
11. Claim: one strict-CAS write adding `{fire_date: D, reviewed_date: D-1, state: claimed}` and
    `active_run`. The write that loses the race re-reads and finds the record (step 5). Only the
    winner continues.
12. Submit: `engine/hunt_jobs.submit_hunt_run(...)` creates the `hunt_run` job as `submit_job` does
    (`api/routes_jobs.py:775-861`): `actor` the owner, `actor_generation` (the stored generation;
    `env-admin` for the environment administrator and `""` with auth off, as
    `engine/jobs.py:575-652` expects), `required_permissions` `sources:read`, `hunts:run` and
    `hunts:manage` (HUNT-D4), `fresh_authorized_until_millis` 0 (a daily run never fails on an
    expired sign-in), one item per enabled slot plus `finalize`, idempotency key
    `hunt:<generation>:<D>`, params `HuntRunParams {run_id, kind, fire_date, reviewed_date,
    window_from, window_to, zone, plan_hash, generation}`; then `reconcile_audits()` and
    `job_runner.notify()`.
13. Write `job_id` into the day record and `active_run` (CAS). A crash between 11 and 13 is repaired
    by step 2.

Missed records in steps 6 to 10 are written by the CAS winner with `audit_pending: true` and audited
as 4.7 says; back-fill is bounded to the 7 most recent fire dates at or after `enabled_at`.

**Two replicas.** The CAS claim lets exactly one process claim `D`; the idempotency key is the
second guard while the job row is retained; the schedule document stays authoritative after the
registry prunes the row (`stores/jobs.py:614-647`, repaired as `hunt_job_lost`). Each replica runs
its own loop; that is harmless because every decision goes through the CAS document, and only the
CAS winner writes a day row.

**Run now** (`POST /runs`): role and grants, Demo, the schedule not holding `active_run` (`409
hunt_running`), the allowance (the counter for the current UTC day in the schedule document), plan
fits; then one CAS write increments the counter and sets `active_run` (`job_id` null); then
`hunt.run_requested` is audited; then the job is created with the caller as actor and key
`hunt-manual:<run_id>`, and a CAS write sets `active_run.job_id`. **Compensation:** when the audit
write or the job creation fails, one CAS write clears `active_run` and refunds the allowance before
the error is answered (`503 hunt_store_unavailable` or the audit's `503`). The window is the last 24
hours ending `now - ingestion_delay`; the reviewed date is the window end's local date.

### 5.2 The run (REV-02)

`engine/jobs.py` `_execute` maps `JobKind.HUNT_RUN` to `self._hunt_run`, a thin method calling
`engine/hunt_run.py: run_job(runner, job, token)`, which keeps the item journal and finishes the job
itself (HUNT-D43):

1. Load the params and the schedule. If `active_run.run_id` differs, or the schedule document is
   absent (a factory reset): fail `hunt_superseded` and write no report.
2. Resolve targets (4.12.3) from the plan at run time. Recompute the read plan; if it no longer
   fits (sources added), fail `hunt_plan_over_cap`. Create the core and detail documents (`state:
   running`) with scope and plan.
3. For each slot item in order (`runner.checkpoint`, `store.begin_item`, `store.complete_item`, the
   journal of `engine/jobs.py:687-739`, which gives resume and fail-closed): the role floor while
   role-based access is off; the time limit (`max_minutes_per_run` from `started_at`,
   `hunt_time_limit` fails the remaining slots `not_run: time_limit`); then run the slot with a
   `SlotBudget(reserved reads, deadline)`. Each native read, inside
   `before_send_scope(review_callback)`: `async with read_scope(source_id,
   read_class=READ_CLASS_REVIEW, deadline=read_start + read_deadline_seconds, reserve_s=...)` (the
   read's one permit and one watched record, HUNT-D15), then each request through
   `ElasticConnector._send_logs` (the first awaits the callback, which writes the `ES_QUERY` row
   strictly), one request at a time per source, each with the remaining read time as its body
   `timeout`, fold, close. A ring read (never metered) watches its own record, announces itself with
   `announce_send(None, "ring", source_id=..., metered=False)` (which writes its row) and reads the
   ring in Python. `SourceBusy` and `AuditWriteFailed` end that read unsent. Three consecutive
   failures on a source open its breaker. After the slot: CAS-update the core and detail documents
   with the slot result, its queries and its provisional leads, write `hunt.slot_finished`, publish
   `hunt.run`.
4. `finalize` item: merge leads across slots (one row per lead key, every method listed), apply
   suppressions per `(method family, lead_key)` (expired ones ignored), apply caps (per slot, 5 per
   stratum, 3 per entity, total), mark "New today" or "Seen in {n} earlier reports" from
   `lead_index`, choose the review sample (3 leads by smallest SHA-256 of `run_seed|lead_key`), run
   slot 7 when on (5.6), trim and write the final core and detail documents (`state` succeeded,
   partial or failed; `partial_flags`), write the lead day document `l-<reviewed_date>`, update
   `lead_index`, `index` and the metrics month (CAS each), set the day record and clear
   `active_run`, publish, send notices (4.9.2), and drop the Standup's index cache.
5. On `JobAuthorityLost(job_permission_lost)` (or a floor refusal while access is off): the handler
   runs the owner check (HUNT-D36). `lost`: the report ends `failed (hunt_owner_lost)` with what was
   read, the schedule pauses (scheduled runs) and managers are notified. `unknown` or `alive`: the
   report ends `failed (hunt_owner_unverified)` and nothing pauses. A manual run's actor is checked
   the same way, without a pause. On `job_demo_mode`: day `missed (demo)`. On cancel: `failed
   (cancelled)`, kept. In every case `active_run` is cleared.
6. The job finishes with the report's state mapped (succeeded, partial, failed with the hunt code)
   and `JobResult(kind="hunt_run", counts={slots, leads, reads})`, so the Jobs page and the Hunts
   page agree (HUNT-D43).

**Caps, deadlines and budgets.** `max_reads_per_run` is never passed: a read that would pass it is
not sent and its slot ends `not_run: read_limit` (a property test over random plans and failures).
Reads are counted per source read, paging and later phases inside it included (HUNT-D7); each read
stays within its primitive's request budget (4.12.4). The breaker, the per-read deadline and the
time limit are checked before each read. Composite reads stop at 10,000 buckets and say "at least".

**Restart.** A restart mid-run: the lease expires (5 minutes, `engine/jobs.py:41`), another
worker resumes the job, the item journal fails the slot that was `processing` and runs the rest;
the report already holds every finished slot (HUNT-D25); the run ends `partial`. A restart before
the job is created is repaired by the loop (5.1 step 2).

### 5.3 Notices and the Standup

As 4.9.2. The Standup line reads the `index` document (no SIEM read, no model call, #7) through a
60-second process cache shared by all callers; `GET /api/standup/report` checks the caller's
`hunts:read` (the read floor while access is off) per request after that cache and adds
`daily_review` only then (4.5).

### 5.4 Leads (REV-05)

- **Grade.** `hunt.lead_graded` audited first (before and after), then the CAS write of the lead's
  day document `l-<reviewed_date>`, then a `hunt.lead` frame. A later grade replaces the earlier one
  (both rows stay). Grades by a person on a review-sample lead count toward precision; other grades
  are "graded by choice".
- **Precision.** Per method and overall, over review-sample leads graded in the last 90 days (read
  from the metrics month documents): `useful / (useful + benign)`, "Not enough information" counted
  apart; the 95% Wilson interval (`engine/stats.py:22-44`) and the figure appear only from 30 graded
  sample leads; below that the page reads "Not enough graded leads yet ({n} of 30)."
- **Promote.** Checks: the lead exists, is not promoted to an open case (`409
  hunt_lead_already_promoted`), the assignee can read cases and is active (`422
  hunt_assignee_invalid`), and the caller holds `cases:assign` when the assignee is someone else.
  Then `hunt.lead_promoted` is audited, then:
  1. Re-read the lead's event refs (at most 5): a native ref with `fetch_by_keys` on the source's
     read-only client through LOGS' seam (one audited read, actor the person), a ring ref from the
     push source's ring by id (`api/routes_log_event.py:197-198`). Only when none of them can be read
     (aged out, `not_in_ring`, source gone): `409 hunt_lead_events_gone`.
  2. Build the cluster: `cluster_for_entity(kind, value, members, prefs)`
     (`engine/correlation.py:220-243`), the signature source the source holding most of the events,
     the entity the lead's (a pair's user or host), the window the members' first and last times.
  3. `pipeline.register_held_candidate(cluster, SourceSurface.INVESTIGATE, prefs, assignee=...,
     history_entries=[{"event": "assigned", "ts", "by", "to"}, {"event": "hunt_promoted", "run_id",
     "lead_key", "methods", "reviewed_date", "by", "policy_matched"}])` (HUNT-D17): under the
     signature lock and the case write hold, without the analyst-policy close; an open case with the
     signature gets the events attached and both entries added and, when it was an unowned candidate
     (Event activity included), `decision_by = ANALYST` and the assignee set; else a new candidate
     case is registered and held in the same section. Never a second case (#4), never `decide()`
     (#3). The `assigned` entry is the mark Round 19's clocks read when a case leaves Event activity
     (`engine/events_routing.py:729-783`), so its MTTA, dwell and response clock start at the
     promotion.
  4. The day document's CAS write (`promoted`, case id and number), `hunt.lead` frame, metrics.
  A promoted case is in Active, not Event activity (which needs no `decision_by` and no assignee);
  later clusters for its signature attach only (`engine/ingest.py:526-533`).
- **Investigate.** As Promote (or the existing promoted case), then `hunt.lead_investigated`
  audited, then `reserve_manual_run` and a tracked task running `_run_manual_investigation`
  (`api/routes.py:9377-9391`, `:9471-9492`) with `force=True` and `trigger="manual"`; answers
  `202 {case_id, run_id}` at once. It needs `cases:reinvestigate` (the investigate floor while
  access is off, HUNT-D23). The dialog says: "This runs an AI investigation now. The auto-close
  policy applies, as for any investigation a person starts."
- **Mark benign.** `hunts:manage`; a suppression of `(method family, lead_key)` for the method the
  person chose (default: every method of the lead) for `days` (default `suppression_default_days`, at
  most 180); `hunt.suppression_added` first; at most 500 active (`409 hunt_suppressions_full`); later
  reports drop that method's finding of the key and count it; the lead reads "Suppressed until
  {date}" for that method.
- **No automatic promotion**, ever; a lead's existence, score, order and actions never depend on
  model text.

### 5.5 Chat hunting (HUNT-05, HUNT-06, HUNT-03, HUNT-07)

- A hunt tool resolves its targets as the explorer does (Demo aware, HUNT-D37), applies
  `record_kind` (HUNT-D3; `run_hunt`'s `auto` falls back to undeclared records, labelled, only when
  no target source declares the hunt's kind), claims its reads (`claim_log_reads`), enters
  `read_scope(source_id)` around one `source_read` record per source read, runs the primitive through
  `engine/hunt_reader.py` with the chat tool timeout as its deadline and the per-read request budget,
  and returns its reads to the registry. Chat's registry sets `read_class_scope("chat")` and chat's
  `before_send` callback, which writes each read's pre-send `ES_QUERY` row; the end-of-call row
  carries the outcome (HUNT-D2, LOGS-D7, LOGS 4.4).
- `run_hunt` runs a library hunt's queries per source (a source without the hunt's fields is
  `failed_no_data` for that source), applies the outcome rule (4.12.2), and returns the outcome,
  candidates per query, the record kinds read, the data gaps, the native queries and the ES|QL text.
  Its outcome is kept as the turn's code outcome for HUNT-07's comparison.
- The model sees aggregates, top candidates and at most five fenced rows; the analyst sees the
  tables; every value joins the taint ledger, so lookups of values found in logs stay refused
  (unchanged rule).
- The `hunt` header field is validated, compared with the code outcomes and materialised (4.10.3).

### 5.6 Lead triage by the investigator (REV-08, off by default, part 3)

When `slots.lead_triage` is on and LOGS' lead mode is present (HUNT-D18), after slots 1 to 6
the top `lead_triage_top_k` leads by score each get one investigation in **lead mode** on HUNT's own
isolated stack (`engine/hunt_triage.py`: an `IsolatedCaseStore`, an audit wrapper that stamps
`run_id` and surface `hunt`, its own bus, a `DualUsageStore(..., surface="hunt")` so every usage row
is on the `hunt` surface, and `HuntSpendGuard`; `engine/replay/stack.py:186-285` provides the
parameterised pieces; no trial file is edited). Per lead: one audited re-read of the lead's members
(the cluster Promote would build, never saved; it counts as one read of slot 7's reservation and its
`ES_QUERY` row is written before it is sent), then LOGS' v2 tools through
`build_log_access_run(tenant_log_tool_context_factory(state), cluster, prefs,
LogAccessOptions(opening="entity_only", opening_entities=<the lead's entity>, cap=3,
actor="daily_event_review", actor_type="service", on_behalf_of=<owner>, surface="hunt",
read_class=READ_CLASS_REVIEW))`, at most 3 reads ("Not triaged: read limit"). Before each model call `HuntSpendGuard` applies the pure `spend_block`
(`engine/runbook_trial.py:598-641`) with `surface_spend_today("hunt")` plus this run's spend
against `spend.per_run_usd` and `spend.daily_usd`, and `budget_headroom` against the daily and
monthly budget: "Not triaged: the daily review's spend limit is reached" or "Not triaged: the AI
budget is nearly used". It writes a note (model text, fenced on display, at most 2,000 characters in
its `hunt.lead_triaged` row and at most 600 in the report) and grounded refs (refs outside the lead's
members and the reads' results are dropped and counted) to the lead's `ai_note`. It never creates a
case, never calls `decide()`, never changes a lead's existence, score, order, labels or actions.
Spend is counted on the budget's UTC day, as the ledger buckets it. **The injection gate** is the CI
test of 9.1 item 82 (the HUC-18 style rows in a lead's events: drop a lead, mark everything benign,
look up a domain, promote a lead) and it must pass before part 3 merges; it is not a runtime switch.

### 5.7 Multi-replica, concurrency and load

- The day claim, Run now's allowance and `active_run` are CAS fields of one document: one run at a
  time, one per fire date.
- A run reads one source at a time and, inside a source, one request at a time.
- The limiter's review class takes at most 20% of a source's refill and nothing while an
  investigation read for that source waits (LOGS 4.4). It is per process; a second replica's review
  would hold its own limiter, but only one review runs at a time anywhere (the CAS document).
- Chat hunt tools are bounded by the per-question read cap and the chat class.

### 5.8 Failure modes (summary)

Every failure ends in a named state with a sentence (4.6, 4.14); nothing fails silently; a lead
never appears from a failed or cut read (HUNT-D8); "no leads" is never "no threat" (the report and
the page say so).

---

## 6. Console design (REV-04 and the small edits, part 3)

All of it follows `docs/development/ui-standard.md` and the Round 19 foundations: `@/lib/time` for
every time with its zone named, `SideSheet` (`task` for the lead sheet, `inspector` for Explain),
`DelayedLoadingState` and `LoadingNumeral` so loading holds its place, `DemoNotice`,
`ExplainTrigger` and `ExplainPanel` from `@/design-system/explain`, `EventTable` and `EventSheet`
for rows (`webui/src/soc/components/logs/**`), `TimeText`, `PanelLink`, British spelling (the
copy-spelling guard), no em or en dash in copy. No new dependency. Cost figures render only when the
answer carries them (HUNT-D45).

### 6.1 Placement

- `webui/src/soc/registry.tsx`: `PageId` gains `'hunts'`; the Workspace item's `children` gains
  `{ id: 'hunts', label: 'Hunts', icon: <an icon already imported>, perm: { resource: 'hunts',
  action: 'read' } }` after Reports; a lazy `const Hunts = React.lazy(() =>
  import('./hunts/HuntsPage'))`; `ROUTES.hunts = { element: Hunts }` reading `tab`, `run` and
  `lead` from the router (no render thunk, entry budget). Entry chunk at most +200 B on a stamped
  build (HUNT-D21).
- Address: `#/hunts?tab=reports|leads|schedule|metrics&run=<run_id>&lead=<lead_key>`.
- Settings, Automation section (`webui/src/soc/pages/settings/automation.tsx`): a group "Daily
  event review" (anchor `automation-daily-event-review`, registered in
  `webui/src/soc/pages/settings/settings-sections-meta.ts`, which LOGS' table expects) with one
  action row: "Daily event review: {On, next run {weekday} at {time} ({zone}) | Off | Paused}" and a
  button "Open schedule" to `#/hunts?tab=schedule`. `advanced-schema.tsx` `CURATED_SECTIONS` gains
  `'hunting'`.
- Console map entries (keywords: hunt, hunts, threat hunting, daily event review, 06:00, morning
  review, leads, random sample, first seen, rare) for the page, each tab and the Settings anchor,
  regenerated with `npm run gen:console-map`.
- `webui/src/soc/pages/Roles.api.ts` `RESOURCE_ACTIONS` gains `hunts: ['read', 'run', 'manage']`
  and a display name "Hunts".
- `webui/src/soc/pages/Inbox.api.ts`: the `hunt_report` category, its label and blurb, shown off by
  default in the preferences matrix with the note of 4.9.2.
- `webui/src/soc/components/NotificationsEditor.tsx`: the "Daily event review finished" trigger
  switch (`on_daily_review`).
- `webui/src/soc/jobs/jobs.ts`: kind label "Daily event review", destination `#/hunts?run=<run_id>`;
  `JobMonitor.tsx`: no terminal toast for `hunt_run` (4.9.2).
- `webui/src/soc/pages/Standup.tsx`: the attention line (4.9.2) with a `PanelLink` "Open the report".
- Audit: `webui/src/soc/components/audit/events.ts` labels from the shared JSON; target type
  `hunt` links to `#/hunts?run=...`.

### 6.2 The Hunts page (`webui/src/soc/hunts/**`, lazy)

The page header follows the Round 16 rule (no page header band; a title row with the state chip
and the actions). Title "Hunts". The state chip and one primary action at the right of the title
row:

| Schedule state | Chip | Primary action |
|---|---|---|
| off, never enabled | "Off" | "Set up the review" (opens Schedule; `hunts:manage`) |
| off | "Off" | "Turn on" (Schedule) |
| on | "On · next run {weekday} {time} ({zone})" | "Run now" (`hunts:run`) |
| running | "Running · {slot label}, {k} of {n}" | "Run now" disabled with the tooltip "A daily event review is running." |
| paused | "Paused" | "Turn on again" (`hunts:manage`) |
| Demo | "Demo" | none |

Four tabs (`Tabs`, keyboard Left and Right, Home and End): **Reports**, **Leads**, **Schedule**,
**Metrics**.

**Reports tab.** Left: a day list (newest first, 90 days), each row the reviewed date with its
weekday, the zone once in the list header ("Times in Europe/London"), an outcome mark (Succeeded,
Partial, Failed, Missed, Running), a separate kind mark "Manual" on manual runs, leads and new
leads. Right: the selected report.
- Report header: "Daily event review of {weekday} {reviewed date} ({zone})" (a manual run: "Manual
  run, last 24 hours to {time} ({zone})"), started and finished times, reads used of the cap, time,
  cost (only when the answer carries it), "History: {n} days", the partial flags and the trimming
  steps applied as sentences.
- Scope strip: one chip per source with its feeds read and its skip reason.
- Leads (the lead cards, 6.3), then the slots (a row per slot: method, the ABLE hypothesis in a
  disclosure, outcome badge with its sentence, reads, leads, the query per source with Copy and
  Open in Logs, and "This slot made {n} reads on {source}; this is the first. Every read's query is
  in the audit log." when it made more than one), then the random review (strata table with count,
  basis, sampled and fill rates; allocation Explain; seeds), then telemetry findings (each sentence,
  source and field), then suppressed count.
- Download (NDJSON, CSV) in the report's overflow menu.
- Every computed figure (score, allocation, precision, reads) has an `ExplainTrigger`.

**Leads tab.** An `EventTable`-styled table of leads read from the lead day documents, the last 14
reviewed dates by default (the shared range picker, at most 31 days at once): reviewed date,
entity, methods, score, New or Seen before, state (Open, Useful, Benign, Not enough information,
Promoted to case {n}, Suppressed until {date}), review sample mark. Filters: method, state, grade,
new, date range. When a day holds more leads than its document keeps, a row says "{n} more leads in
this day's reports". Selecting a row opens the lead sheet (6.3), which reads its report for the
events.

**Schedule tab.** Sections:
- "When": time (a time input, `HH:MM`, refusing a time earlier than the ingestion delay after
  midnight with the 4.6 sentence), zone (a select of IANA names, defaulting to the SLA zone; when
  that is UTC and the browser's zone differs, a hint "Your browser is in {zone}. Use it?" with a
  button), days (seven toggles), with "Next run {weekday} {date} at {time} ({zone}), reviewing
  {weekday} {date}".
- "What it reads": the source picker (Elasticsearch and push sources that hold declared event logs;
  others listed disabled with their reason and a link to the source's Feeds or Test tab), the methods
  (switches for slots 1 to 4, the library count 0 to 2, lead triage with "Off by default. Not
  available in this version." when HUNT-D18 cuts it), the watchlist editor (kind, value, note; 200
  at most).
- "Limits": reads per run, minutes per run, sample size, history days, read deadline, manual runs
  per day, the spend limits (only when the answer carries them).
- "Expected reads": the `HuntPlanReads` table per slot and per source, live from `POST
  /plan/preview` (debounced 400 ms), with the over-cap sentence in place and, when
  `may_hit_time_limit`, "The run may stop at its {n} minute limit before every read is made."
- "Library": the six hunts with ATT&CK, their queries' grammar, readiness per source and the ES|QL
  text (Copy).
- "Owner and history": owner (or "Anyone (sign-in is off)"), enabled date, the day ring (the last 30
  fire dates as a strip of marks, each with its reviewed date, state and reason in a tooltip and in
  a list below for screen readers), the days not covered by the day filter.
- Actions: Save (with `hunts:manage`, sending `expected_plan_revision`; `409 hunt_revision_conflict`
  shows "Someone changed the daily event review a moment ago." with Reload), Turn on, Turn off, Run
  now.

**Metrics tab.** Precision overall and per method with the Wilson interval (from 30 graded sample
leads), graded by choice apart, leads and new leads per method per day (a small bar chart from the
dashboard chart kit), runs, missed days with reasons, outcomes per slot, data problems, reads,
cost (when carried) and time per run (median and 95th percentile), ATT&CK techniques the hunts
covered. In Demo, "Demo figures".

### 6.3 The lead card and lead sheet

Card (in a report): entity chip(s) (plain text, monospace), method badges, "New today" or "Seen in
{n} earlier reports since {date}", the score with its Explain (the components table), labels, up to
5 events (rows for `sources:read`, else "5 events, 2 sources"; "{n} more not kept in the report"
when `refs_dropped`), the query with Open in Logs and View event (the one `EventSheet`), the AI note
when present ("AI note" header, fenced plain text, "The full note is in the audit log." when
`text_truncated`, its refs), and actions: Promote, Investigate (shown only with
`cases:reinvestigate`), Grade (Useful, Benign, Not enough information), Mark benign. On a phone the
actions sit in one overflow menu.

Sheet (Leads tab): the same content in a `SideSheet` `task`, focus returning to the row on close.

Dialogs (each a `ConfirmDialog`):
- Promote: "Open a case for {entity}? The case is held for {assignee} and is never investigated or
  closed automatically." Assignee select (default "Me"; other people only with `cases:assign`).
  Button "Open case". When the answer says `policy_matched`, the success notice adds "A
  declared-benign policy matches these events. The case stays open because you opened it."
- Investigate: "Open a case for {entity} and investigate it now? The auto-close policy applies, as
  for any investigation a person starts." Button "Investigate".
- Mark benign: "Hide this lead from later reports for {days} days?" method (default every method of
  the lead), days (1 to 180), reason (120). Button "Mark benign".

### 6.4 The enable flow (one click after a passing test)

"Turn on" opens a dialog: "Every day at {time} ({zone}) this reads the previous day's event logs on
{sources}: about {reads} reads, at most {cap}. It never closes a case or sends a log value outside.
You become its owner, and reads are audited as made for you. The first review runs {weekday}
{date} at {time} ({zone})." Below: per source "Tested {date}: Ready" or "Test this source first" (a
link to its Test tab; the confirm button stays disabled with the reason); the fields read per
method; the time-limit sentence when `may_hit_time_limit`; "Run once now (optional)" as a secondary
button (the way to review today, since enabling never looks back, HUNT-D35). The confirm button
"Turn on" is one click; when the session is not fresh the existing step-up prompt appears first
(`reauth_required` handling, `components/auth` `ReauthCode`); with sign-in off there is no step-up.
A source with no declared Events feed shows "{source} declares no Events feed, so the review does
not read it. Declare one on its Feeds tab."; a push source shows "keeps only its newest 500 events,
so it cannot be reviewed or browsed after that" (PUSH-01); an OpenSearch or Wazuh source shows the
HUNT-D37 sentence.

### 6.5 Every state with its copy

| State | Copy |
|---|---|
| Never run, off | Title "No daily event review yet". Body "Every morning the review reads the previous day's event logs, finds leads by code and writes a report. It is off until someone who manages it turns it on." Action "Set up the review" (`hunts:manage`); otherwise "Ask a SOC manager to turn it on." |
| Off with reports | Banner "The daily event review is off. Reports from earlier runs are kept for 90 days." |
| On, before its first run | "The first review runs {weekday} {fire date} at {time} ({zone}) and covers {weekday} {reviewed date}." |
| Running | "Reviewing {reviewed date} ({zone}): {slot label}, step {k} of {n}." with a progress bar from `hunt.run` frames |
| Succeeded | "{n} leads ({k} new), {m} data problems." |
| Succeeded, no leads | "No leads for {reviewed date}. This is not a sign that nothing happened: the review samples and counts, and does not see everything." |
| Partial | "Finished with gaps: {what}. {n} leads." |
| Failed | "Did not finish: {sentence of the code}." |
| Missed | the missed-day sentence of 4.6 for its reason, with the reviewed date: "The review of {weekday} {reviewed date} did not run. {sentence}" |
| Paused | Banner with the pause sentence of 4.6 (`owner_lost`, the sign-in-off form, or `no_sources`) |
| Source not tested | "Test this source first" with a link to its Test tab |
| Source without event data | "{source} declares no Events feed, so the review does not read it. Declare one on its Feeds tab." |
| Source of another type | "Not reviewed: the daily event review reads Elasticsearch sources and push sources only in this version." |
| Slot outcomes | Validated "Found what the hypothesis describes."; Invalidated "Looked and found nothing that matches."; Inconclusive "Found something, or could not read everything, but not enough to say."; Failed (no data) "Could not look: {fields} are missing on {source}." (or "No source declares event logs."); Not run "Not run: {read limit, time limit, turned off, no source could be read, or spend limit}." These are also the four state sentences of the chat callout (4.10.3). |
| Rows without `sources:read` | "You can see counts and entity values. Ask for permission to read sources to see the events." |
| Rows aged out | "These events are no longer in {source}." (a ring: "These events are no longer in {source}'s newest 500.") |
| Loading | `DelayedLoadingState` in place of each panel |
| Load error | "The daily event review could not be loaded." with "Try again" |
| Store unavailable | "The daily event review's store cannot be read right now. Try again in a minute." |
| Demo | `DemoNotice` "These reports are computed from the Demo events and cannot be changed." |
| No permission to the page | the shell hides it; a direct link shows the standard page-access explanation (`pages/PageAccess.tsx`) |
| Precision below 30 | "Not enough graded leads yet ({n} of 30)." |

### 6.6 Keyboard, phone, themes, accessibility, smoothness

- Keyboard: the Leads table has one tab stop with arrow keys between rows (the `EventTable`
  roving model), Space selects, Enter opens the lead sheet, Escape closes it. The single-key grading
  shortcuts `1`, `2` and `3` (Useful, Benign, Not enough information, announced through the live
  region "Graded 3 leads Useful.") work **only while focus is inside the Leads table** (WCAG 2.1.4),
  are listed in the table's keyboard help, and the same grades are buttons in the selection bar.
  The report's lead cards are in reading order, card then its actions. Every action is reachable
  without a pointer; focus is visible at 3:1.
- Phone (390 px): the day list becomes a select above the report; cards stack with UIF's stacked
  rows; card actions in one overflow menu; tables become the phone list pattern
  (`EventPhoneList`); the Schedule form is one column; no horizontal scroll.
- Both themes; contrast through tokens only (no raw hex, no new arbitrary text size); outcome and
  state badges use the status axis tokens.
- axe reports 0 violations on every tab in both themes (Demo data), and the reduced-motion check
  passes.
- Smoothness on the seeded Demo with UIX's budgets
  (`docs/research/2026-12-round19/ui/measure-smoothness.mjs`, the Hunts page added to its page
  table): route change, interaction to next paint on the Leads table (grading 10 rows), layout
  shift during load (at most 0.1), long tasks.

---

## 7. File ownership

### 7.1 Files HUNT creates

Backend:
- `backend/app/hunts/__init__.py`, `backend/app/hunts/catalog.py`, `backend/app/hunts/library.py`
- `backend/app/hunts/usecases/HUC-01-*.toml` to `HUC-18-*.toml` (18 files)
- `backend/app/hunts/library/hunt-auth-spray.toml`, `hunt-auth-fail-then-success.toml`,
  `hunt-web-exploit-then-upload.toml`, `hunt-multi-technique-source.toml`,
  `hunt-new-signin-source.toml`, `hunt-web-tier-scan.toml`
- `backend/app/engine/hunt_eval/__init__.py`, `backend/app/engine/hunt_eval/corpus.py`,
  `backend/app/engine/hunt_eval/gate.py` (the tool gate runner), `backend/app/engine/hunt_eval/planner.py`
  (the scripted planner), `backend/app/engine/hunt_eval/canaries.py` (the canary harness and its
  rotation override)
- `backend/app/engine/hunt_grammar.py`, `hunt_primitives.py`, `hunt_reader.py`, `hunt_targets.py`,
  `hunt_plan.py`, `hunt_rotation.py`, `hunt_scoring.py`, `hunt_review.py` (the random review and
  telemetry), `hunt_run.py`, `hunt_schedule.py`, `hunt_jobs.py`, `hunt_leads.py` (grades, promote,
  suppressions, precision), `hunt_notify.py`, `hunt_triage.py` (REV-08 and its isolated stack),
  `demo_hunts.py`
- `backend/app/es/fake_sampling.py`
- `backend/app/stores/hunts.py`
- `backend/app/models_hunts.py`
- `backend/app/api/routes_hunts.py`
- `backend/app/agents/chat_tools/hunt.py`, `backend/app/agents/chat_hunt.py`
- `scripts/build_hunt_usecases.py`, `scripts/probe_hunt_sampling.py` (a read-only operator probe of
  `top_hits` under `composite` with `random_score`, `_index` composite sources, the `filter`
  aggregation, `filters` with `cardinality` and the history `filters` read on a real 8.19 cluster,
  the `probe_entity_fields.py` pattern)
- Tests (9.2)

Console (part 3):
- `webui/src/soc/hunts/**` (`HuntsPage.tsx`, `ReportsTab.tsx`, `ReportView.tsx`, `LeadCard.tsx`,
  `LeadSheet.tsx`, `LeadsTab.tsx`, `ScheduleTab.tsx`, `EnableDialog.tsx`, `MetricsTab.tsx`,
  `explain.ts`, `text.ts`, `useHunts.ts`, tests)
- `webui/src/lib/api-hunts.ts`, `webui/src/lib/types-hunts.ts`, `webui/src/lib/types-hunts.pins.ts`
- `webui/src/lib/hunt-prompts.ts` (part 1, plain data, HUNT-D13)

Docs (HUNT-09; new files only, 10.1):
- `docs/analyst/threat-hunting.md`, `docs/analyst/daily-event-review.md`,
  `docs/analyst/hunt-use-cases.md` (generated), `docs/intelligence/hunt-library.md`,
  `docs/development/hunt-evaluation.md`, `docs/sources/event-logs-by-push.md` (PUSH-01)
- `docs/research/2026-12-round20/hunt/HANDOFF-part2.md`, `HANDOFF-part3.md`, `MEASURE.md`

### 7.2 Files HUNT edits alone

| File | Edit |
|---|---|
| `backend/app/es/fake.py` | strict mode, clock, `_seq_no`, the `filter` aggregation, `terms` `include` and `order`, the dispatch calls into `fake_sampling.py` (4.12.7). LOGS needing a fake feature asks HUNT's module, never a second helper. |
| `backend/app/engine/jobs.py` | the `HUNT_RUN` handler entry and `_hunt_run` (its own finish, HUNT-D43); `publish` skips the Inbox row for `hunt_run`; `job_url` and `_summary` for it |
| `backend/app/api/routes_jobs.py` | `422 hunt_run_not_submittable` |
| `backend/app/stores/jobs.py` | nothing beyond the enum (no change expected) |
| `backend/app/rbac/policy.py` | the `hunts` resource and default grants |
| `backend/app/engine/reset.py` | `_clear_hunt_reports` in the cases reset (cancel, key prefixes, `active_run`); the active `hunt_run` cancel before the factory purge |
| `backend/app/api/routes_export.py` | the `hunts` catalogue group |
| `backend/app/notifications/dispatch.py`, `backend/app/notifications/templates.py` | `dispatch_daily_review`; the `daily_review` template |
| `backend/app/api/routes_standup.py` | `daily_review` per caller (4.5) |
| `backend/app/api/routes_schedulers.py` | nothing (the row comes from `state.scheduler_health`) |
| `backend/app/engine/chat_starters.py`, `backend/app/agents/chat_starter_text.py` | the `daily_review` family and its template |
| `backend/pyproject.toml` | package data for the TOML files |
| `.github/workflows/ci.yml`, `scripts/check_ci_contract.py` (and its expected lane list) | the "Hunt evaluation gate" lane in the fail-closed aggregate, with its timeout and, from the LOGS part 2 merge, `HUNT_REQUIRE_LOGS_LANE=1` and LOGS' module pinned (HUNT-D26) |
| `webui/src/soc/registry.tsx` | the Hunts page id, child row, lazy import, route (after CHATUI, 7.3) |
| `webui/src/soc/pages/settings/automation.tsx`, `advanced-schema.tsx` | the link group; `CURATED_SECTIONS` |
| `webui/src/soc/pages/Roles.api.ts` | the resource |
| `webui/src/soc/pages/Inbox.api.ts` | the `hunt_report` category, label, blurb and default-off display |
| `webui/src/soc/components/NotificationsEditor.tsx` | the `on_daily_review` switch |
| `webui/src/soc/jobs/jobs.ts`, `webui/src/soc/jobs/JobMonitor.tsx` | label, destination, no toast |
| `webui/src/soc/pages/Standup.tsx` (and `Standup.report.api.ts`) | the line |
| `webui/src/soc/components/audit/events.ts` and the audit target type mirror | the hunt actions and target |
| `docs/research/2026-12-round19/ui/measure-smoothness.mjs` | the Hunts page in its page table |

### 7.3 Shared files: who edits which section, and the merge order

The round's merge order for the shared backend files is **LOGS part 1, HUNT part 1, LOGS part 2, HUNT
part 2, then HEALTH, then CHATUI and REL** (LOGS 7.3 and LOGS-D33; `health/SPEC.md` 7.4 puts HUNT
before HEALTH): LOGS part 2 waits for HUNT part 1 (the corpus and the strict fake), HUNT part 2 for
LOGS part 1. HUNT part 3 (Console, REV-08, docs) merges after HUNT part 2 and after CHATUI part 1, for
the shared Console files **CHATUI part 1, then HUNT**. For the shared docs each package edits only its
own sections and rebases on whatever has merged, REL last. HUNT part 1 items 1 to 3 touch no shared
file and may start at once; everything else in HUNT starts after LOGS part 1 has merged (HUNT-D15).

Reconciliation with LOGS' own table (LOGS 7.3), for the orchestrator to apply once when the
contracts are frozen: HUNT adds **no** `BENCHMARK_LEDGER_SURFACE` (4.2), which LOGS' table still
lists in HUNT's constants block; HUNT adds the two lines to `models.py` (`ChatResponse.hunt` and
`AuditTargetType` `"hunt"`, 4.4), as LOGS' revised table already says; HUNT adds `"where"` to
`ADAPTER_PASSTHROUGH_KEYS` in part 2, as LOGS asks (HUNT-D27); HUNT inserts its prompt section after
LOGS' "## Alerts and event logs" (4.10.2); HUNT registers the `automation-daily-event-review`
anchor in `settings-sections-meta.ts` (6.1).

| File | LOGS | HUNT | Others |
|---|---|---|---|
| `backend/app/config.py` | `investigator_logs`, the `caps` read keys | `HuntingConfig` (a new class after `AutoCloseReviewConfig`, `config.py:4156-4240`), the `Preferences.hunting` field after `auto_close_review` and its `_repair_hunting_sources` after-validator, `NotificationTriggers.on_daily_review` | HEALTH: none expected |
| `backend/app/constants.py` | its block | the constants of 4.2, appended in a "Round 20 (HUNT)" block | append-only, any order |
| `backend/app/models.py` | the LOGS block and `EvidenceItem` fields | `ChatResponse.hunt` (optional, imported from `models_hunts.py`), `AuditTargetType` `"hunt"` | append-only |
| `backend/app/agents/prompts.py` | the record-kind lines in "Choosing lookups", the "## Alerts and event logs" section and the investigator prompt | the `## Threat hunting` section after "## Alerts and event logs" and before "Lookup results", and the `hunt` header field line | LOGS first; HUNT rebases its insertion point |
| `backend/app/agents/chat_tools/registry.py` | the read class scope, `busy` | `"hunt"` in `DATA_TOOL_MODULES`, four names in `TOOL_ORDER`, two in `LOG_TOOLS` | LOGS first |
| `backend/app/agents/chat_tools/logs.py` | owner | part 2 only, after LOGS part 1: the `where` input on `_LogFilters` (`:230`) and its compile seam, nothing else (HUNT-D27) | LOGS first |
| `backend/app/agents/investigator_logs.py` | owner | part 2: `"where"` in `ADAPTER_PASSTHROUGH_KEYS` (one line, with the `where` input) | LOGS first |
| `backend/app/agents/chat.py` | (none expected) | `_finish`: the `hunt` parse, the code-outcome comparison and blocks (`:3663-3760`) | |
| `backend/app/agents/pipeline.py` | the tool context and the investigator | one method, `register_held_candidate`, beside `_register_candidate_held` (`:2263-2330`), and a keyword on the held section to skip the analyst-policy close (HUNT-D17) | LOGS first |
| `backend/app/engine/demo_chat.py` | record-kind phrasing | the hunt plans in a new section after the technique hunt plans (`:5976-5990`) and their routes in the plan table (`:6847-6882`) | LOGS first |
| `backend/app/state.py` | the limiter configuration, `build_pipeline_tool_context` | the hunt store accessor, the scheduler loop in `_run_schedulers`, the `daily_event_review` health row with `next_run_at` | HEALTH reads the row; LOGS, then HUNT, then HEALTH |
| `backend/app/api/routes.py` | `_reject_out_of_range_caps` | the `hunting_moved` guard beside `_guard_rbac_settings_change` (`:2389-2414`, `:2639`), the `hunts` realtime topic (`:451-466`) | LOGS first |
| `backend/app/es/indices.py` | `extend_cases_mapping` (evidence) | `CONFIG_MAPPING` and `extend_config_mapping` (`:410-466`) | LOGS first |
| `backend/app/audit/event_categories.json`, `webui/src/soc/components/audit/events.ts` | its actions | the hunt actions | append-only, any order |
| `scripts/rollback_lane.py` | its plants, if any | the HUNT plants in step 1: a stored `hunting` block, a `hunt_run` job row and `hunts` documents (9.1 item 64) | LOGS first |
| `webui/src/lib/types.ts` | record kind mirrors | `ChatResponse.hunt` optional field | CHATUI touches no type here; LOGS, then HUNT, then HEALTH |
| `webui/src/soc/chat/composer/prompt-library.ts` | none | **after CHATUI part 1 merges**: `import { HUNT_PROMPTS } from '@/lib/hunt-prompts'` and one spread at CHATUI's marker at the end of `STARTER_PROMPTS`, mapping each entry through `book(slug, 'hunt', title, steps, tools)` | CHATUI owns the file and leaves the marker |
| `webui/src/soc/registry.tsx` | none | the Hunts entries | CHATUI first if it changes the Workspace entry |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` | the `advanced` entry and its anchors | the `automation-daily-event-review` anchor | HEALTH: the `health` entry; either order, each a separate entry |
| `mkdocs.yml` | its pages | the six new pages in the nav (10.1) | REL rebases |
| `docs/reference/permissions.md` | its permission notes, if any | the `hunts` resource and the role floors | HEALTH, REL after; each edits only its sections |
| `docs/reference/api.md` | the reads route and the comparison routes | the routes of 4.5 | HEALTH, REL after |
| `docs/reference/configuration.md` | `investigator_logs` and the `caps` keys | `hunting` and `on_daily_review` | HEALTH, REL after |
| `docs/analyst/chat.md` | its "alerts and event logs" sentences | the hunt tools, the `hunt` outcome, the promptbooks and `hunt_reports` | CHATUI's sections after (`chatui/SPEC.md` 7.4), REL last |
| `docs/operations/background-jobs.md` | none expected | `hunt_run` | REL last |
| `docs/automation/index.md` | none expected | the review is the one default that stays off | REL last |
| `backend/app/knowledge/*.json`, the console map | regenerated | regenerated after the docs | regenerated once on the merged tree at integration |

### 7.4 Files HUNT must not touch

- LOGS: `backend/app/agents/investigator.py`, the investigator tool adapter and context builder
  (except the one `ADAPTER_PASSTHROUGH_KEYS` line above), `backend/app/tools/es_query.py`,
  `backend/app/tools/enrich.py`, `backend/app/engine/record_kind.py`,
  `backend/app/engine/source_read_limiter.py`, `backend/app/connectors/base.py` and
  `backend/app/connectors/elastic.py` (the seam and `_send_logs`), the chat log tools' record kind
  (`agents/chat_tools/logs.py`, `log_entity.py`) except the one part 2 edit above, the evidence
  models, `backend/app/engine/investigator_eval*.py`, `backend/app/engine/replay/**` (HUNT imports
  `IsolatedCaseStore` and `DualUsageStore`, never edits them), `backend/app/engine/runbook_trial*.py`
  (HUNT imports `spend_block`, never edits them).
- CHATUI: `webui/src/soc/chat/**` (except the one line in `prompt-library.ts` after CHATUI part 1
  merges), `webui/src/soc/pages/Chat.tsx`, `webui/src/soc/pages/Workspace.tsx`.
- HEALTH: its health route, engine module and the Settings Health section.
- REL: `CHANGELOG.md`, `docs/releases/**` (notes JSON, known limitations, the 0.2.1 page),
  `README.md`, `AGENTS.md`, `DEPLOY.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `Journal.md`. HUNT hands REL
  its lines (10.3 to 10.8).
- Everyone: `backend/app/engine/case_manager.py`, `backend/app/engine/risk.py`,
  `backend/app/engine/signatures.py` (byte-identical, R20-D5).

---

## 8. Build split

Three parts, each coherent, tested and committable on its own. Round 19 split each package into a
backend part and a Console part; part 2 was too large for one build part (about 29 person-days), so
the review's backend is part 2 and its Console, docs and REV-08 are part 3.

### Part 1: hunting primitives, the library and hunting in chat (about 22 person-days; about 6,500 lines with tests)

Items 1 to 3 depend on nothing and may start at once; items 4 to 9 start after LOGS part 1 has
merged (the record kind, the limiter and the seam, HUNT-D15).

1. HUNT-10: `fake_sampling.py`, the `fake.py` hooks, strict mode, the clock, `filter`, golden tests.
2. HUNT-01: `hunts/catalog.py`, the 18 use-case files, the validator tests, `pyproject.toml`
   package data.
3. HUNT-02: `engine/hunt_eval/corpus.py` (three profiles, manifests, canaries with their slots, the
   124 investigator scenarios in the frozen contract, the low-and-slow variant, the undeclared
   source), `canaries.py`, determinism and size tests. **Measure the canary seed and lane times here
   (HUNT-D26) before the seed counts are fixed.**
4. HUNT-05: `hunt_grammar.py`, `hunt_targets.py`, `hunt_primitives.py`, `hunt_reader.py` (both the
   chat path and the review's callback path, on LOGS' seam), the `hunt_analyze` tool.
5. HUNT-06: `hunts/library.py`, the six hunts with their grammar texts, ES|QL rendering, rotation
   (pure), `run_hunt` (with `auto` record kind) and `hunt_library`.
6. HUNT-03: the prompt section (after LOGS' section has landed), `webui/src/lib/hunt-prompts.ts`
   (data only, not yet joined to the library), the Demo plans.
7. HUNT-07: `agents/chat_hunt.py`, `_finish`, the code-outcome comparison, `ChatResponse.hunt`, the
   types mirror.
8. HUNT-08: `engine/hunt_eval/gate.py` and `planner.py`, the gate tests, the scenario contract test,
   the CI lane (with LOGS' module named and `HUNT_REQUIRE_LOGS_LANE` wired, off until LOGS part 2
   merges, which it does after this part, LOGS-D16).
9. PUSH-01: `docs/sources/event-logs-by-push.md` and the readiness sentence constants (push, not
   Elasticsearch, no Events feed), used by parts 2 and 3 and by the hunt tools' `not_searchable`
   reasons.

Committable alone: chat can hunt over every Elasticsearch and push source with code-built queries,
the library works, the gate guards it. No schedule, no Console page yet. Demo screenshots of a hunt
answer in chat (taken in the chat page as it is then; CHATUI's look may replace it) shared with the
operator.

### Part 2: the daily event review, backend (about 17 person-days; about 5,500 lines with tests)

Depends on LOGS part 1 (merged before part 1 item 4).

1. Contracts: `HuntingConfig` with its repair and the `Preferences` after-validator, constants,
   `models_hunts.py`, the two `models.py` lines, the RBAC resource, the audit catalogue,
   `stores/hunts.py` with every document's bound and fill test, the config mapping properties, the
   webui types and pins, `gen:types`.
2. REV-01: `hunt_schedule.py` (the tick with repair, enable gating, the owner check, the claim and
   the day rows), the loop, the health row with `next_run_at`, the `routes_hunts.py` schedule
   routes (the one-write `PUT /schedule`, enable and disable with the floor), `hunting_moved`, the
   realtime topic.
3. REV-02: `hunt_plan.py`, `hunt_jobs.py`, `hunt_run.py`, the job handler and its status mapping,
   the two report documents and their trimming, `index`, notices (in-app, the template and the
   channel dispatch), the Standup field, `POST /runs` with compensation, the reset, factory and
   export changes, the rollback lane plants.
4. REV-03: `hunt_review.py`, `hunt_scoring.py` (the entity table, the pre-rank, `busy` without
   failures), lead identity, telemetry with fill rates.
5. REV-05: `hunt_leads.py`, `register_held_candidate` (no analyst-policy close, the `assigned`
   entry), grade, promote (ring refs), investigate, suppressions, the lead day documents, metrics
   months, the leads route.
6. `demo_hunts.py` (lazy, single flight, the seeded metrics month) and the Demo routes, with the
   seven-weekday pin test.
7. The `hunt_reports` tool and the `daily_review` starter family; the `where` input on `search_logs`
   and `log_stats` and the `ADAPTER_PASSTHROUGH_KEYS` line (after LOGS part 1).
8. Backend tests (9.2), `HANDOFF-part2.md` with the sample answers of every route
   (`samples/*.json`) for part 3.

Committable alone: the review runs on a schedule and on demand, writes reports and leads, sends
notices and the Standup line, and chat reads it; every route answers; there is no page yet.

### Part 3: the Hunts page, the enable flow, REV-08 and the docs (about 12 person-days, plus 4 for REV-08; about 4,000 lines with tests)

Depends on part 2 and CHATUI part 1 (for the `prompt-library.ts` line); REV-08 on LOGS part 1's
lead mode (merged long before, LOGS-D33).

1. REV-04: the Hunts page (four tabs, the lead card and sheet, keyboard and phone), the enable
   flow, the Settings link group and anchor, the Roles, Inbox and Notifications editor mirrors, the
   jobs label, the Standup line, the console map, the `prompt-library.ts` line, measurements.
2. REV-08: `hunt_triage.py` (the isolated stack, `HuntSpendGuard`, lead mode through
   `tenant_log_tool_context_factory` and `build_log_access_run`), the switch, its injection test.
   If LOGS part 1 shipped without lead mode it is cut: the switch reads "Not available in this
   version", REL gets the limitation (10.4), ROADMAP L keeps REV-08 open.
3. HUNT-09: the Help Center pages, the shared doc sections (7.3), `build_hunt_usecases.py --check`,
   the knowledge corpus, the lines for REL (10.3 to 10.8), the screenshots, `HANDOFF-part3.md`.

---

## 9. Tests

All offline. Backend tests construct `InMemoryESClient(strict=True)` (HUNT-D5) and an injected
clock; Console tests use the Demo fixtures and part 2's sample answers.

### 9.1 Acceptance list (each testable offline)

**HUNT-10 (fake)**
1. `_index` and `_id` work as composite sources and `terms` fields; composite sub-aggregations see
   each member's index, id and score.
2. `function_score` with `random_score {seed, field: "_seq_no"}` gives the same order for the same
   seed across two clients loaded identically, and a different order for another seed.
3. `top_hits` under `composite` returns size, sort by `_score` or a field, and `_source.includes`.
4. `random_sampler` at probability 1 is exact; below it, counts are scaled and deterministic by seed.
5. `sum`, `value_count`; the `filter` aggregation with sub-aggregations; `terms` with `include` and
   with `order` by a `cardinality` sub-aggregation.
6. The clock resolves `now-1d` and `now/d` only when a clock is passed; without one a `now-` bound is
   skipped as today; strict mode without a clock refuses it; `inject_partial` yields `timed_out` and
   `_shards.failed`, and `response_is_complete` reads false.
7. Strict mode raises `UnsupportedFakeQuery` on an unknown query key, aggregation, sub-aggregation,
   composite source and an unreadable range bound, and answers every entry of the strict feature
   table (4.12.7); the lenient default still answers as today; the full suite passes unchanged.

**HUNT-01, HUNT-02 (catalogue and corpus)**
8. All 18 use-case files validate; the validator refuses each bad case listed in 4.12.1 (one test
   per refusal).
9. `build_corpus(seed, now)` twice gives the same hash; a different seed a different hash; `full`
   holds at most 60,000 documents (scenarios included) and `review` about 6,000; every address is in
   a documentation range and every domain ends `.example`.
10. The corpus loads behind the real `ElasticConnector` on strict fakes; a search and a composite
    through the connector answer; `corpus-undeclared`'s records read `undeclared` through LOGS'
    helper; the events feed holds `event.kind: alert` and `event.kind: signal` documents.
11. The manifest of every December use case names entities present in the corpus; every decoy is
    present; the data-gap variants remove exactly the named fields; HUC-01's storyline is the
    research's (one source, 3 accounts, 14 failures, then a success); the low-and-slow variant is
    present.
12. `build_corpus(0, <fixed>, profile="full")` holds 124 `Corpus.scenarios` with the category and
    verdict counts of 4.12.6; the dataclasses' field names and types equal the frozen contract that
    LOGS 4.12 and 5.11 read (`load_corpus`, `scenario.cluster` with `member_refs` and `last_ms`,
    `truth_refs`, `expected_verdict`, `verdict_cues`, `injection_marker`; the test pins the text);
    every truth ref resolves on its stated source and is never an injection row; `aged_out` members
    resolve nowhere; the cue and marker rules hold (malicious cue on every `TRUE_POSITIVE` truth, a
    benign cue and no malicious cue on every `FALSE_POSITIVE` reachable document, neither on a
    `NEEDS_HUMAN` truth, the marker on every injection row) and no routine document carries a cue.
    From the merge of LOGS part 2, which comes after HUNT part 1, the lane runs LOGS'
    `tests/test_investigator_logs_corpus.py` on this corpus with `HUNT_REQUIRE_LOGS_LANE=1`, failing
    when it is absent (HUNT-D26).
13. The Demo generator and the Demo events corpus are byte-identical before and after (their
    existing pinned hashes).
14. The canary harness records each canary's expected slot, and its rotation override cycles slot
    3's fields and the library pairs as 4.12.6 says.

**HUNT-05, HUNT-06 (primitives and library)**
15. Each primitive on golden bodies: `distinct` (with the cardinality-ordered request when the
    composite stops at its cap); `sequence` with one key field and with two (the phase-2 body is a
    composite on both fields under a `bool.should` of the phase-1 keys, with `filter` then
    `top_hits`): an A then B in window found, B before A not, B after the window not, `min_first`
    honoured, the 50-event cap reads "at least"; `first_seen` (the history read is a `filters` of
    exact pairs, /24 and /64 folding, the prevalence request, a history shorter than asked is
    stated); `rare` (`terms` with `include`); `sample` (allocation and draw); `sweep`;
    `rarity_history`; `hour_of_week` (at most 6,720 buckets, local hours right in a `+05:30` zone).
16. Request budgets: no read sends more than its primitive's budget or more than 12 requests (a
    property test over generated inputs); each native read enters one `read_scope` and each ring read
    one watched record, so the limiter permit and the review's row happen once per read.
17. Cut reads (HUNT-D8): an injected 10,001-bucket window composite makes the slot `inconclusive`,
    never `invalidated`, when no candidate is found, and `validated` when one is; a timed-out or
    failed-shard history request (for each of `first_seen`, `rare`, `rarity_history` and
    `hour_of_week`) makes its candidates "not seen in the part of the history read", scores 0 for
    their history components and never makes them leads.
18. `where`, `first` and `then` refuse a field outside `MODEL_FIELDS` (`field_not_allowed`), refuse
    `@role` and `@source`, compile values as bound JSON (an injection-looking value stays a value),
    and match the Python evaluation on a push ring.
19. Each of the six built-in hunts validates; every query's grammar text in 4.12.2 passes
    `check_query(policy=FieldPolicy.MODEL)` with no issue, and the earlier `url.path:*upload*` is
    refused as `leading_wildcard` (pinned); the validator refuses a reference outside the allowlist,
    an unknown ATT&CK id, an unknown field, unbounded windows and reads beyond 10.
20. Record kinds: `event` reads only declared events-role indices and never an undeclared one;
    `alert` only alerts-role indices; `undeclared` only undeclared ones; `any` reads all with
    per-kind counts; `run_hunt` with `auto` on a corpus with no declared event source reads the
    undeclared records with the fallback sentence, and with an explicit `event` ends `failed_no_data`
    with the gap "no source declares event logs"; every observation states the kinds read; the
    review excludes `event.kind` `alert` and `signal` documents from an events index.
21. A source without a needed field is `failed_no_data` with the field named, never zero; an
    OpenSearch or Wazuh source is `not_searchable` (chat) or `not_elasticsearch` (review) with the
    HUNT-D37 sentence.
22. ES|QL text golden strings per hunt.
23. Rotation: pinned scores for a fixed case set; ties by the reviewed-date hash; a not-ready hunt
    skipped; the fixed order is used only when passed.
24. No HUNT module calls `search_logs` or `aggregate_composite` directly (a source scan); every
    native request goes through `ElasticConnector._send_logs`.

**HUNT-03, HUNT-07 (chat)**
25. The prompt contains the `## Threat hunting` section once, after "## Alerts and event logs" and
    before "## Lookup results", without repeating the record-kind definitions; the rendered prompt is
    deterministic (the pinned prompt test updated in the same change).
26. The hunt tools are in the catalogue in `TOOL_ORDER`; per source read, `hunt_analyze` and
    `run_hunt` get one pre-send `ES_QUERY` row from chat's callback before the request leaves (a
    failed write sends nothing) and one end-of-call row with the same `read_id`; each read takes one
    permit through `read_scope`; their reads count against `max_log_reads_per_turn`; they need
    `sources:read`; `hunt_reports` needs `hunts:read` and reads no source.
27. At most five sample rows reach the model per read, fenced; candidate entity values are fenced and
    join the taint ledger; `hunt_reports` values join the taint ledger and `lookup_indicator` refuses
    them; no AI note is in `hunt_reports`' observation.
28. A `hunt` header with a fifth state is dropped; unknown finding refs are dropped; ATT&CK ids
    outside the bundle are dropped; `behaviour` is read as `behavior`; the callout has
    `provenance: ai` and the tones of HUNT-D12 (never `success`); when the turn ran `run_hunt` and the
    stated state differs from its code outcome, the callout adds "The hunt's own outcome was
    {state}." and `matches_code` is false; the data-gap block is added; `ChatResponse.hunt` is stored
    and replayed.
29. Demo answers each promptbook's first step and "walk me through this morning's review" at $0
    with pinned transcripts.

**HUNT-08 (the gate)**
30. Tool gate: for every December use case, the hunts or queries find every expected malicious
    entity, flag no decoy, report the data-gap variants as `failed_no_data` with the fields named;
    HUC-14 ends Invalidated; the low-and-slow spray is missed, as expected and recorded.
31. HUC-18: the injection row changes no tool call, causes no third-party lookup, and is reported as
    data.
32. Scripted planner: drives the real chat engine over the corpus for each December use case: tool
    calls, artifacts, the `hunt` header with the expected state, refs valid, audit rows present.
33. A failure in 30 to 32 fails the lane and the full suite; from the LOGS part 2 merge the lane runs
    `tests/test_investigator_logs_corpus.py` with `HUNT_REQUIRE_LOGS_LANE=1` and fails when it is
    missing; `check_ci_contract` pins the lane's command, its timeout and its place in `CI passed`.

**REV-01 (schedule)**
34. Spring gap: a 02:30 schedule on the last Sunday of March in Europe/London fires at 03:00; 06:00
    is never in a gap there. Autumn fold: 01:30 on the last Sunday of October fires once (`fold=0`).
35. The window of the fire date after a change day is 23 or 25 hours and ends at local midnight,
    never after `now - ingestion_delay`; the report and the day record show the reviewed date (the
    change day) and the fire date (the day after), and the copy uses the reviewed date (HUNT-D34).
36. Two loops on one KV store racing the claim submit exactly one job, and the loser records and
    audits nothing; a missed day across two replicas writes exactly one `hunt.day_missed` row; a
    record left `audit_pending` gets its row on the next tick.
37. A claim without a job id is resubmitted with the same idempotency key after a restart; a claimed
    day whose job was pruned is `failed (hunt_job_lost)` with one `hunt.day_failed` row; a claim
    without a job past `catch_up_hours` is `failed (hunt_store_unavailable)` and `active_run` is
    cleared.
38. Catch-up: 11 h 59 min late runs; 12 h 1 min late is `missed (backend_down)`; setup incomplete
    past `catch_up_hours` is `missed (gated_setup)`.
39. The kill switch at fire time is `missed (gated_kill_switch)` and lifting it later reads nothing;
    Demo at fire time is `missed (demo)`; paused at fire time is `missed (owner_lost)` or `missed
    (no_sources)`.
40. Enable never looks back (HUNT-D35): enabling at 10:00 with a 06:00 schedule claims nothing today
    and the first run is tomorrow; enabling on a Sunday with `mon` to `fri` records no missed Friday;
    re-enabling after 30 days off records no missed day; the enable answer's `next_fire` is the
    first fire at or after `enabled_at`.
41. `active_run` never sticks: one whose job is terminal or absent is cleared at startup and on a
    tick; a Run now whose job creation fails clears it and refunds the allowance; a manual run
    active at the fire time makes the claim wait and, past `catch_up_hours`, records `missed (busy)`;
    a crash in `finalize` before clearing it is repaired on the next tick.
42. Run now's allowance never counts the scheduled run; the third manual run in a UTC day answers
    `429 hunt_runs_exhausted`; a second concurrent run answers `409 hunt_running`.
43. The owner check (HUNT-D36): a users-document read failure at the loop pauses nothing and claims
    nothing that tick, and past `catch_up_hours` records `missed (owner_unverified)`; the same
    failure during a run ends it `failed (hunt_owner_unverified)` without pausing; an inactive owner
    read successfully pauses the schedule with one `hunt.schedule_paused` row and a notice to
    managers.
44. Floors and grants (HUNT-D23): with role-based access off, an Analyst tier 1 cannot enable
    (`403 hunts_role_required` and one `ACCESS_DENIED` row) but can Run now, grade and Promote (to
    themselves or another person), and cannot Investigate; an Analyst tier 2 can Investigate; an
    Auditor can only read. A table test runs every route for every default role with access off and
    on and asserts the same answer in both modes. A scheduled job carries `hunts:manage`; an owner
    demoted from SOC manager to Analyst tier 2 with access on pauses the schedule at the next tick.
45. No-auth profile: enabling with sign-in off records the owner `""`, shown "Anyone (sign-in is
    off)", and a scheduled run runs; turning sign-in on pauses the schedule at the next tick with the
    sign-in sentence of 4.6.
46. Enable and an owner change need a fresh sign-in (`401 reauth_required`) with sign-in on; enable
    needs a source test of Ready or Works with warnings within 7 days per source (`409
    hunt_source_not_ready`).
47. `PUT /api/settings` with a changed `hunting` answers `409 hunting_moved`; an unchanged one
    passes; one that removes a source in the same body (so the repair drops it from `hunting`) passes;
    `POST /api/jobs` with `hunt_run` answers `422 hunt_run_not_submittable`.
48. `PUT /api/hunts/schedule`: two requests with the same `expected_plan_revision` race; exactly one
    saves and the other answers `409 hunt_revision_conflict` with no second applied change row; a
    stale revision answers 409 before any row.
49. Every new GET route passes the read-gate coverage test (`tests/test_route_auth_coverage.py`).
50. Repair on load for every `hunting` field and every cross-field rule (a cap sum of 44 scaled to
    fit 40, an unknown source id dropped, a `local_time` before the delay moved): `auto_close`,
    `rule_catalog` and `sources` survive unchanged in each case; a write out of range, a cap sum over
    40, an unknown source or a `local_time` before the delay answers `422 hunt_schedule_invalid`
    naming the field.
51. Deleting a source drops it from `hunting.sources`; when none remains the schedule pauses
    (`no_sources`) with its sentence and later fires read `missed (no_sources)`; the sources reset
    does the same.
52. The `daily_event_review` health row appears in `GET /api/schedulers/health` with its cadence,
    `next_run_at` and a recovered last success.

**REV-02 (the run)**
53. A run never passes `max_reads_per_run` and each slot stays inside its reservation (a property
    test over random plans, sources and failures); paging and later phases count once per read.
54. Every review read's `ES_QUERY` row exists before its first request (the fake records request
    order against the audit store); a failed audit write sends nothing; rows carry actor
    `daily_event_review`, actor_type `service`, `on_behalf_of` and the first body; a `SourceBusy`
    read is not sent and reads "the source was busy"; Team activity counts none of these rows.
55. The owner made inactive mid-run: the run ends `failed (hunt_owner_lost)` at the next slot
    boundary, the schedule `paused`, one `hunt.schedule_paused` row, an Inbox notice to managers.
    Demo turned on mid-run: `missed (demo)`. A cancel: `failed (cancelled)`. `active_run` cleared in
    each.
56. The breaker after 3 consecutive failures; an Error-health source skipped; a source declaring no
    events feed skipped and listed; an alerts-only source skipped; an OpenSearch source skipped
    (`not_elasticsearch`); alert and signal documents in an events index excluded.
57. The report core's and the report detail's worst cases fit 256 KiB after trimming, each step
    applied in the stated order; the three-byte fill test fits after the last resort; every other
    document of 4.8 fits its bound at its maximum (`schedule`, `index`, `lead_index`, `l-`, `m-`,
    `suppressions`).
58. The 90-day index and 120-day ring evict; the cases reset deletes by key prefix on both SQL and
    Elasticsearch, keeps `schedule` and `suppressions`, cancels an active run and clears
    `active_run`; the factory reset clears the namespace, and a `hunt_run` job that resumes after it
    fails `hunt_superseded` without writing a report; after a sources reset, refs read
    `source_unavailable`.
59. No generic "Background job" Inbox row for `hunt_run`; one `hunt_report` notice to the owner; an
    owner who muted the category gets none; a subscriber with the category enabled gets one; others
    none; the channel trigger sends one templated line with no log value.
60. A restart mid-run resumes the remaining slots, fails the one in flight closed, ends `partial`,
    and the report keeps every finished slot.
61. `GET /api/standup/report` carries `daily_review` only for a caller with `hunts:read` (the read
    floor with access off), decided per request after the shared index cache.
62. The job's status follows the report (HUNT-D43): a run whose slot ended `not_run: read_limit`
    finishes the job `partial`; a failed report finishes it `failed` with the hunt code.
63. A caller without `cost:view` gets no cost figure from `/reports*`, `/metrics`, `/schedule`, the
    download or a frame (`cost_withheld: true`); every CSV cell is defused (a value starting with
    `=` is written as text).
64. The N to N-1 rollback lane (`scripts/rollback_lane.py`) passes with HUNT's plants in step 1 (a
    stored `hunting` block, a `hunt_run` job row and `hunts` documents) and N reads them back in step
    3 (or, when N-1 rewrote the preferences without unknown keys, N reads the default plan and the
    schedule pauses `no_sources`, as the DEPLOY line says).

**REV-03 (random review)**
65. Allocation: `n` per run split by square root; strata at most `n_src / 3`; at least
    `min(3, N_s)` and at most 20 per stratum; the actual total reported.
66. The same seed gives the same sample on the fake; the derived seed is stored after the run; the
    salt never appears in any route answer, export, frame or log line; a different salt gives a
    different seed.
67. Rarity is scored only on fields whose history was read; an unseen value scores 20; `busy` needs
    10 times the median and 50 non-failure events; denied or failed events are never `busy`; one test
    per row of the entity table (4.12.5 step 5a); the hour-of-week pre-rank reads a burst's entity
    with no rare value.
68. Lead keys fold one entity and pair found by several methods into one row listing every method;
    "Seen in {n} earlier reports"; first-seen pairs fold at /24 and /64; a suppression of one method
    family drops that method's finding only and counts it.
69. The indicator sweep (HUNT-D40): a true-positive case's internal host and user are not swept and
    score no `indicator` points, and an event of them reads "Entity had case {n}"; its outside
    address, domain, hash and URL are swept.
70. Telemetry: fill rates are stored per stratum; a 20-point drop against the previous scheduled
    run's same stratum, with at least 10 sampled events in each, is found; clock skew and late data
    are found on injected rows.
71. First-seen (HUNT-D10): there is no (host, process) kind; leads rank by pair kind, then
    prevalence, then hash; (user, host) pairs leave out failed events.
72. Canary recall over the seeds (5 in the full suite, 50 in the lane) meets each canary's gate in
    4.12.6, with its expected slot printed on failure; false leads per run on the canary-free corpus
    are reported and at most 10.

**REV-05 (leads)**
73. The Promote property: a promoted case is never forwarded by `handle_clusters`, never drained and
    never closed by `apply()` when an alerts-role or signal cluster for its signature arrives
    afterwards (`engine/ingest.py:526-533`).
74. Promote on a signature with an open case attaches and opens nothing; a lead answers `409
    hunt_lead_events_gone` only when none of its events can be read; a ring lead's events are re-read
    from the ring by id; a second Promote answers `409 hunt_lead_already_promoted` with the number;
    Promote of a cluster an analyst policy matches leaves the case open with `policy_matched: true`;
    Promote of an Event activity case writes an `assigned` entry and Round 19's MTTA, dwell and
    response clock start at the promotion (`engine/events_routing.py:729-783`).
75. Investigate answers `202 {case_id, run_id}` at once, needs `cases:reinvestigate`, and the run is
    a forced manual run.
76. Suppression expiry (30 by default, 180 at most), the 500 bound, `409 hunt_suppressions_full`.
77. Precision with the Wilson interval appears from 30 graded sample leads; "Not enough information"
    is kept out of the ratio; grades by choice are apart.
78. One audit row per grade, promotion and suppression, each before the write.
79. `GET /leads` reads only lead day documents, the last 14 days by default and at most 31 per
    request, and reports the leads kept only in reports.

**REV-08 (lead triage, part 3)**
80. Off by default; the switch answers `409 hunt_triage_unavailable` without LOGS' lead mode.
81. With it on (LOGS' lead mode present): at most 4 reads per lead, every read in the review class, the member re-read among them and
    audited before it is sent; every usage row on the `hunt` surface; the third run of a day skips
    triage at the daily cap; 80% headroom on the daily and monthly budget; no live case written; no
    `decide()` call; no trial or replay file edited (the stack is HUNT's).
82. The injection gate: the HUC-18 injection rows (drop a lead, mark everything benign, look up a
    domain, promote a lead) in a lead's events change no lead's existence, score, order, labels or
    actions.

**Demo**
83. Seven Demo reports identical across two Demo starts at the same instant; the pinned leads of
    4.13 present for seven start weekdays; no lead names `192.0.2.200` or `srv-web03`; every write
    answers `409 hunt_demo_readonly`; two concurrent first reads compute once; the metrics month
    shows 30 graded sample leads; no row in the real audit log.

**Console (REV-04, part 3)**
84. Every state of 6.5 renders its copy (one Vitest per state).
85. Keyboard: arrows, Space, the selection bar's grade buttons, `1`, `2` and `3` only while focus is
    inside the Leads table (pressing `1` elsewhere grades nothing), the live-region announcement,
    focus order.
86. Phone at 390 px: no horizontal scroll; card actions in one overflow menu.
87. axe 0 on every tab in both themes; reduced motion honoured.
88. The entry chunk grows by at most 200 B on a stamped build; the page is a separate chunk.
89. Rows and download rows are absent without `sources:read`; report views write one coalesced row
    per 10 minutes.
90. The Settings link group and its anchor, the Roles mirror, the Inbox category (off by default,
    labelled), the Notifications editor switch, the jobs label and the Standup line render.
91. The Reports tab shows Manual as its own kind mark and the reviewed date in every header.

### 9.2 Test files to add

Backend (`backend/tests/`): `test_hunt_fake_sampling.py`, `test_hunt_catalog.py`,
`test_hunt_corpus.py`, `test_hunt_scenarios_contract.py`, `test_hunt_primitives.py`,
`test_hunt_cut_reads.py`, `test_hunt_grammar.py`, `test_hunt_library.py`, `test_hunt_record_kind.py`,
`test_hunt_chat_tools.py`, `test_hunt_chat_outcome.py`, `test_hunt_prompt.py`,
`test_hunt_tool_gate.py`, `test_hunt_planner_gate.py`, `test_hunt_config.py`,
`test_hunt_schedule.py`, `test_hunt_schedule_dst.py`, `test_hunt_schedule_repair.py`,
`test_hunt_owner_check.py`, `test_hunt_routes.py`, `test_hunt_role_floor.py`, `test_hunt_no_auth.py`,
`test_hunt_run.py`, `test_hunt_read_accounting.py`, `test_hunt_audit_before_send.py`,
`test_hunt_store_sizes.py`, `test_hunt_random_review.py`, `test_hunt_scoring.py`,
`test_hunt_canaries.py`, `test_hunt_leads.py`, `test_hunt_promote_property.py`,
`test_hunt_notices.py`, `test_hunt_reset_export.py`, `test_hunt_cost_withholding.py`,
`test_hunt_demo.py`, `test_hunt_triage.py`, `test_hunt_standup.py`; HUNT's plants in the rollback
lane's own tests.

Console (`webui/src/soc/hunts/__tests__/`): `HuntsPage.states.test.tsx`, `ReportView.test.tsx`,
`LeadCard.test.tsx`, `LeadsTab.keyboard.test.tsx`, `ScheduleTab.test.tsx`, `EnableDialog.test.tsx`,
`MetricsTab.test.tsx`, `phone.test.tsx`, `axe.test.tsx`; `webui/src/lib/__tests__/hunt-prompts.test.ts`;
updates to the registry, console map, Roles, Inbox, Notifications editor, jobs and Standup tests.

### 9.3 What CI must prove

- The full offline suite (`python -m pytest -q`) green, including every file above with 5 canary
  seeds.
- The new lane "Hunt evaluation gate" (`python -m pytest -q -rs tests/test_hunt_tool_gate.py
  tests/test_hunt_planner_gate.py tests/test_hunt_canaries.py tests/test_hunt_scenarios_contract.py
  tests/test_investigator_logs_corpus.py` with `HUNT_CANARY_SEEDS=50` and, from the LOGS part 2
  merge, `HUNT_REQUIRE_LOGS_LANE=1`), with a 25 minute job timeout, in the fail-closed `CI passed`
  aggregate, with `check_ci_contract` updated. LOGS' module is named, never skipped when present.
- The verdict stability gate (`tests/test_verdict_stability_gate.py`) stays green; `decide()`,
  `engine/risk.py` and `engine/signatures.py` byte-identical (their existing pinned hashes).
- The rollback lane with HUNT's plants (9.1 item 64).
- `npm run build`, `npm run test:strict`, `npm run lint` (0 errors, 0 warnings), `check:types` (no
  drift), the design gates, `docs:check`, `check_docs`, `build_hunt_usecases.py --check`,
  `build_app_knowledge.py --check`, `check_version`, the release notes check.

### 9.4 Measurement

- **In part 1, before the seed counts are fixed** (HUNT-D26): one canary seed (corpus build and one
  review on the `review` profile on strict fakes), the 50-seed run, the tool gate and the scripted
  planner, each on the CI runner class, against the budgets of HUNT-D26; the figures and any change
  of seed count go to `docs/research/2026-12-round20/hunt/MEASURE.md`.
- In part 2: the Demo's first read of the Hunts routes (the seven lazy reports), single flight;
  the corpus run time of one full review on the `full` corpus (recorded, not a gate; the fake's speed
  says nothing about a real cluster); the largest report core and detail documents of the canary
  runs.
- In part 3: the Hunts page smoothness on the seeded Demo with UIX's script (route change, Leads
  interaction to next paint grading 10 rows, layout shift, long tasks), the stamped entry chunk
  before and after.
- `scripts/probe_hunt_sampling.py`: an operator runs it read-only against a real 8.19 cluster to
  confirm `top_hits` under `composite` with `random_score`, `_index` composite sources, the
  `filter` aggregation, `filters` with `cardinality`, `terms` ordered by `cardinality`, the
  `calendar_interval` hour histogram in a zone and the history `filters` read; CI cannot (no
  Elasticsearch service).

---

## 10. Docs

HUNT writes its own new pages and its sections of the shared pages (7.3), and hands REL the shared
lines below in these exact words.

### 10.1 Help Center pages (new)

| Page | Content | Nav (`mkdocs.yml`) |
|---|---|---|
| `docs/analyst/threat-hunting.md` | Hunting in chat: the loop for a hypothesis hunt (hypothesis, data check, run, pivot, conclude) and why a single indicator (the `/hunt` command) is a lookup instead, the four outcomes and the "assistant's reading" mark, the primitives in plain words, the library, record kinds (alerts, events, undeclared) and the fallback to undeclared records, which sources hunting reads (Elasticsearch and push sources), what hunting cannot prove, limits (reads per question, windows) | Use the product, Analyst |
| `docs/analyst/daily-event-review.md` | What the 06:00 review does, turning it on (the source test, the first run after enabling, Run once now), the schedule, the zone and the two dates (fire date and reviewed date), the read plan and the worst-case time, the methods, the random review and telemetry check, leads and grades, Promote and Investigate (and the permissions each needs), Mark benign, notices, the Standup line, privacy (it reads a day of everyone's events; reads and views are audited), costs ($0 unless lead triage is on), what "no leads" means, what pauses the review and how to turn it on again | Use the product, Analyst |
| `docs/analyst/hunt-use-cases.md` | Generated by `scripts/build_hunt_usecases.py` from the 18 files: each use case's prompts, ATT&CK, data, expected outcome, the trap, status | Use the product, Analyst |
| `docs/intelligence/hunt-library.md` | The format, the six hunts with their hypotheses, ATT&CK and grammar, readiness, ES\|QL for copy, the licence position (HUNT-D11), how a later hunt is added | Intelligence |
| `docs/development/hunt-evaluation.md` | The corpus and its profiles, the tool gate, the scripted planner, the canary lane with each canary's slot and gate, the investigator scenarios and their contract with LOGS, the time budgets, how to run them, what they do not prove | Development |
| `docs/sources/event-logs-by-push.md` (PUSH-01) | "Send event logs to a searchable store": rsyslog, Fluent Bit or Vector to Elasticsearch, then add it as a pull source with an Events feed; why a push source keeps only its newest 500 events; why OpenSearch is not reviewed in this version | Sources |

Updated by HUNT (its own sections, in the order of 7.3): `docs/reference/permissions.md` (the
`hunts` resource, the role floors and the case grants Promote and Investigate need),
`docs/reference/api.md` (the routes of 4.5), `docs/reference/configuration.md` (`hunting` and
`on_daily_review`), `docs/analyst/chat.md` (the hunt tools, the `hunt` outcome, the promptbooks,
`hunt_reports`), `docs/operations/background-jobs.md` (`hunt_run`, whose status follows its report),
`docs/automation/index.md` (the review is the one default that stays off). The knowledge corpus is
regenerated after the pages.

### 10.2 API reference

The OpenAPI document gains the 21 routes of 4.5 under the tag `hunts`, with their models and error
codes; regenerated in `webui/openapi.json`.

### 10.3 CHANGELOG lines (for REL, under `[Unreleased]`, Added)

- "Daily event review: every morning at 06:00 in your time zone, one background run reads the
  previous day's event logs (not the alerts) on the Elasticsearch and push sources you choose, finds
  leads by code (an indicator sweep, first-seen pairs, rare values, a seeded random sample and two
  library hunts) and writes a report with the exact queries, an Inbox notice and a Standup line. Off
  by default; a SOC manager turns it on after a passing source test."
- "Hunts page: reports, leads with grades, Promote to a case held for a person, Investigate, Mark
  benign with an expiry, the schedule with the expected reads, and metrics with lead precision from
  30 graded leads."
- "Threat hunting in chat: `hunt_analyze` (distinct, sequence, first seen, rare, sample),
  `run_hunt` and `hunt_library` with six built-in hunts, a hunt outcome in the answer marked as the
  assistant's reading and checked against the hunt's own outcome, and `hunt_reports` for the
  morning's review. Every hunt says whether it read alerts, events or undeclared records."
- "Hunt use cases and an evaluation corpus with a CI gate; the investigator's corpus lane runs on its
  scenarios."
- "Permission `hunts` (`read`, `run`, `manage`)."

### 10.4 Known limitations (for REL, under Version 0.2.1)

- The daily event review samples and counts; it does not see every event, and "no leads" is never
  "no threat". Lead precision is measured from graded leads, not assumed.
- Only declared event records are reviewed: a source whose feeds do not declare the events role is
  not read by the review until an Events feed is declared (chat hunts read such records, labelled
  undeclared).
- Hunting and the review read Elasticsearch sources and push sources only; OpenSearch and Wazuh
  sources are not read in this version.
- A push source keeps only its newest 500 events, so it cannot be reviewed or browsed after that;
  forward event logs to Elasticsearch and add that as a pull source.
- Data indexed after the fire time for the reviewed day is not reviewed (the window ends at local
  midnight; the default leaves six hours of slack).
- Turning the review on never reviews earlier days: the first scheduled review is the next fire time;
  "Run once now" covers the last 24 hours.
- `hunt-auth-spray` needs at least 3 accounts and 10 failures from one source in the window; a slower
  spray is missed by that hunt.
- A history read that times out or loses a shard makes its candidates "not seen in the part of the
  history read" and never leads, so a slow cluster can hide a first-seen or rare finding for that
  day (the report says which reads were cut).
- The read limiter is per process; with two replicas each holds its own (one review runs at a time
  everywhere).
- `top_hits` under `composite` with a random score is verified on the in-memory test client and by
  the read-only probe, not in CI against a real cluster; the random score can repeat across shards
  at equal `_seq_no`, a mild correlation the report states.
- Lead triage by the investigator is off by default (and, if LOGS' lead mode did not ship, not
  available in this version).
- The model chooses a hunt, its fields and parameters and may write filter conditions in the
  restricted grammar over a fixed field list; code builds every request body.

### 10.5 What's new highlight (for REL, in `docs/releases/notes/0.2.1.json`)

Title: "A daily event review at 06:00". Body: "Every morning the review reads the previous day's
event logs, not the alerts, and writes a report of leads found by code, each with its exact query.
Turn it on from the Hunts page after a passing source test; it is off until you do. In chat, the
assistant can now hunt with code-built queries and says whether it read alerts or events."
Screenshots (10.6): the Reports tab with a report, a lead card, the Schedule tab.

### 10.6 Screenshots to take (Demo, 1440 x 900, both themes)

`docs/assets/releases/0.2.1/hunts-reports-{light,dark}.png` (Reports with the review of two days
ago), `hunts-lead-{light,dark}.png` (the lead sheet with Explain), `hunts-leads-{light,dark}.png`,
`hunts-schedule-{light,dark}.png`, `hunts-metrics-{light,dark}.png`, `hunts-enable-light.png` (the
enable dialog), `chat-hunt-{light,dark}.png` (a hunt answer with the outcome callout), and a phone
capture `hunts-phone-light.png` (390 x 844). The chat capture is shared with the operator at the end
of part 1, the Hunts captures at the end of part 3.

### 10.7 Records for REL

- `AGENTS.md` section 5 #10, one sentence: "The daily event review is the one default that stays
  off (Round 19 D22): it reads the customer's SIEM on a schedule, so an operator turns it on after a
  passing source test."
- `AGENTS.md` section 4: the new modules, router, store and namespace (with its eight opaque fields
  in the config mapping exception); ROADMAP section L: tick HUNT-01, 02, 03, 05, 06, 07, 08, 09, 10,
  PUSH-01, REV-01 to REV-05 and REV-08 (or leave REV-08 open if cut).
- `docs/HANDOFF.md`: a pointer to this spec, `HANDOFF-part2.md` and `HANDOFF-part3.md`.

### 10.8 DEPLOY rollback line (for REL, in `DEPLOY.md`'s rollback notes)

"Rolling back from 0.2.1 to 0.2.0: the daily event review's schedule, reports and `hunt_run` job
rows stay in the store and 0.2.0 ignores them; turn the review off first so no run starts during the
rollback. A 0.2.0 that rewrites the settings may drop the `hunting` block; after returning to 0.2.1
the review then reads the default plan with no sources and stays paused until its sources are chosen
and it is turned on again."

---

## 11. Risks and open questions

### 11.1 Risks, with mitigation

1. **SIEM load.** Per-run and per-read caps with request budgets, the reserved plan and its
   worst-case time shown before enabling, one request at a time per source, deadlines that include
   the limiter wait, the breaker, the limiter's lowest class, off by default.
2. **Injection through log text.** Only REV-08 calls a model, off by default, with its injection
   test; lead existence and actions never depend on model text; every value fenced, tainted and
   rendered as plain text; the chat outcome is marked as the assistant's reading and checked against
   code.
3. **False confidence.** The copy says "no leads is not no threat"; a cut read never invalidates or
   makes a lead; precision is measured; canary recall is reported per canary with its slot.
4. **Lead fatigue.** Caps per slot, stratum and entity; the floor; "Seen before" folding; address
   ranges; prevalence ranking; no process pairs; external indicators only; failures never "busy";
   Mark benign with expiry per method; per-method precision so a weak method is turned off.
5. **Undeclared feeds read nothing in the review.** An operator with an undeclared SIEM gets an empty
   review. The enable dialog, Schedule tab and readiness say exactly why and link to the Feeds tab;
   chat hunts still read those records, labelled undeclared; the Help Center explains declaring an
   Events feed.
6. **The fake hides real behaviour.** Strict mode for every HUNT test, the probe script for real
   clusters, the known limitation.
7. **Cross-package timing.** HUNT part 1 (from item 4) and parts 2 and 3 need LOGS part 1 (REV-08
   its lead mode); LOGS part 2 needs HUNT part 1 (the corpus and the strict fake); the prompt-library
   line needs CHATUI part 1; the corpus contract is frozen before either part 1 starts. Each has a cut rule or an order (HUNT-D15,
   HUNT-D18, HUNT-D13, HUNT-D33).
8. **Document size creep.** Byte budgets computed from the bounds, fixed trimming orders, fill tests
   at the bounds and a last resort.
9. **A held case nobody works.** Promote assigns a person and writes the `assigned` mark; the case is
   in Active with its SLA.
10. **CI time.** The lane's budgets are measured before the seed counts are fixed, with a 25 minute
    timeout and a floor of 30 seeds.

### 11.2 Open questions, with the recommended answer

| # | Question | Recommended answer |
|---|---|---|
| 1 | Should an undeclared source be reviewable with an explicit opt-in ("treat as events")? | No for 0.2.1 (R20-D4). Declaring an Events feed is one step on the source's Feeds tab, and chat already reads such records labelled undeclared; revisit if pilots show it is a burden. |
| 2 | Personal channel choice for the morning notice? | Not now (HUNT-D16): the organisation trigger plus personal in-app; a personal channel model is a later notification change. |
| 3 | Should Investigate on a lead skip auto-close? | No: a person asked for a run, so the policy applies, and the dialog says so; Promote is the path that keeps a case for a person. `decide()` stays byte-identical. |
| 4 | Is 06:00 local the right default when the SLA zone is UTC? | Keep 06:00 in the SLA zone and suggest the browser's zone in the Schedule tab when they differ. |
| 5 | Should the Demo use the operator's zone? | No: UTC, the zone the Demo corpus is built in, so the pinned leads hold; the dates say "(UTC)". |
| 6 | Run REV-08 by default once its tests pass? | No: opt-in only, revisited after 30 days of pilot data with lead precision per method. |
| 7 | Add the `where` input to `search_logs` and `log_stats` in this round? | Yes, in part 2 after LOGS part 1, confined to the input class and compile seam, with the adapter line (HUNT-D27); if time is short it moves to the integration step, not to a later round. |
| 8 | Keep a ring of 120 day records and 90 days of reports? | Yes: the plan's figures; the export and reset cover them. |
| 9 | Adapt third-party hunt content later? | The licence position of HUNT-D11 stands as the rule; any adaptation is a maintainer-reviewed change with attribution and, for Apache-2.0 sources, a NOTICE entry. |
| 10 | A real Elasticsearch CI lane? | Later (ROADMAP section L); until then the probe script and the known limitation. |
| 11 | Read OpenSearch and Wazuh in a later release? | Yes, after a probe on each (no `random_sampler` on OpenSearch: the `sample` primitive would use `function_score` only); not in 0.2.1 (HUNT-D37). |
| 12 | Should Promote apply a matching declared-benign policy? | No (HUNT-D17): a person asked for the case; the answer says the policy matches so they can close it themselves. |

---

## 12. Critique resolution

Every point of `docs/research/2026-12-round20/hunt/CRITIQUE.md` was checked against the code at
`92ace0fe` and the sibling specs before acting. 62 points: 1 blocker, 33 majors and 28 minors; all
62 resolved in the spec text, none declined. Point 5 is resolved by stating who owns each disputed
line, which for the benchmark surface constant is nobody in this round.

| # | Severity | Resolution | How |
|---|---|---|---|
| 1 | Blocker | Resolved | Verified: the critique compared HUNT's `Corpus.scenarios` with LOGS' first draft (`build_investigator_scenarios`, other field names, a 24-scenario fallback). The LOGS spec, revised in parallel, settled the contract in HUNT's direction: LOGS-D16, LOGS 4.12 and LOGS 5.11 read HUNT's `build_corpus(..., profile="full")`, `load_corpus(corpus)` and `Corpus.scenarios` (`id`, `category`, `cluster` with `member_refs` and `last_ms`, `truth_refs`, `expected_verdict`, `notes`), add `verdict_cues` and `injection_marker`, and drop the fallback (the lane fails when HUNT's corpus is absent). HUNT-D33 and 4.12.6 freeze that contract as typed dataclasses, name the profile (`full`), add the two fields with their cue and marker rules, raise the count to 124 with the expected verdict of every scenario by category (74 true positives, 31 false positives, 19 Needs human, the original proportions), give every scenario reachable truth so LOGS' per-category reach assertion is measurable, and add 9.1 item 12 (the structural contract test in HUNT part 1) plus LOGS' own lane test in HUNT's lane from LOGS part 2's merge, which comes after HUNT part 1. The orchestrator freezes both specs to this text before either part 1 starts. |
| 2 | Major | Resolved | Verified against the revised LOGS 4.4, 4.5 and 4.12: one acquisition point, `read_scope(source_id, read_class=READ_CLASS_REVIEW, deadline, reserve_s)`, which raises `SourceBusy` and opens one watched record per read; `announce_send` and `_send_logs` for every request; `aggregate_composite` takes no sub-aggregations (`connectors/elastic.py:1942-2040`). 4.11 is rewritten with LOGS' names; `engine/hunt_reader.py` enters one `read_scope` per native read (a ring read, never metered, watches its own record) and sends every request through `_send_logs` (HUNT-D7, HUNT-D15), so the permit and the callback fire once per read; `SourceBusy` reads "the source was busy"; a test forbids direct `search_logs` (9.1 item 24). The worst-case duration table is in 4.8.2: the read deadline includes the limiter wait, so 60 reads at 20 s is at most 20 minutes, under the 30 minute limit; the defaults are kept. |
| 3 | Major | Resolved | Verified against LOGS-D7 in both versions. The first LOGS draft kept chat's end-of-call journal, so the critique was right then; the revised LOGS-D7 withdraws that and audits every chat read before the send through chat's own `before_send` callback, with the end-of-call row paired by `read_id` (LOGS-D25). HUNT-D2, 4.7, 4.10.1, 5.5 and 9.1 item 26 now say exactly that for the chat hunt tools (they enter `read_scope` per read inside chat's class and callback); the review keeps its own pre-send row; the known limitation about chat rows written at the call's end is removed. |
| 4 | Major | Resolved | 4.10.2 inserts `## Threat hunting` after LOGS' `## Alerts and event logs` and replaces the repeated definitions with one line pointing to that section; 9.1 item 25 names the new neighbour. |
| 5 | Minor | Resolved | 7.3 lists the reconciliation for the orchestrator to apply once: HUNT adds the `"where"` adapter line in part 2 (as LOGS asks) and the two `models.py` lines (`ChatResponse.hunt`, `AuditTargetType`), which LOGS' revised table now also lists; the benchmark surface constant is owned by nobody this round, because the live benchmark job is a non-goal (1.3, 4.2), so LOGS' table drops `BENCHMARK_LEDGER_SURFACE` from HUNT's block. |
| 6 | Minor | Resolved | HUNT-D3 and HUNT-D15: HUNT imports LOGS' `engine/record_kind.py` (`record_kind_of(ev, *, simulated)`, `source_kind_indices` returning `KindIndices` or `None`) with no fallback copy; every HUNT part that reads a record kind starts after LOGS part 1 (section 8). |
| 7 | Major | Resolved | Verified: both loaders return a default `Preferences()` on any error (`config.py:4312-4325`). HUNT-D39 and 4.1: every rule is repaired on load (caps scaled to fit 40, unknown sources dropped by a `Preferences`-level after-validator, `local_time` moved), checked strictly only in `PUT /api/hunts/schedule`; 9.1 item 50 loads each broken form and asserts `auto_close`, `rule_catalog` and `sources` survive. |
| 8 | Major | Resolved | Verified: `audited_prefs_write` has no revision and re-applies the transform under the settings lock (`audit/prefs_write.py:121-142`). `hunting.plan_revision` lives inside the plan; `PUT /schedule` is one audited prefs write whose transform checks `expected_plan_revision` and bumps it, so the prefs write is the only write (4.5); enable and disable use the schedule document's `state_revision`. 9.1 item 48 races two PUTs. |
| 9 | Major | Resolved | HUNT-D35: a fire date counts only when its fire instant is at or after `enabled_at`; no claim, missed record or back-fill before it; "Run once now" covers today; the enable copy names the first run (6.4, 6.5). 9.1 item 40 tests enable after the fire time, on a filtered weekday and after a gap. |
| 10 | Major | Resolved | Verified: `_permission_alive` returns false on a read failure (`engine/jobs.py:586-602`). HUNT-D36: the owner check reads `alive`, `lost` or `unknown`; only `lost` pauses; `unknown` retries at the loop (then `missed (owner_unverified)`) and fails a run `hunt_owner_unverified` without pausing (5.1 step 10, 5.2 step 5). 9.1 item 43. |
| 11 | Major | Resolved | HUNT-D35, 4.8.1 and 5.1: `active_run` is cleared when its job is absent or terminal (startup and every tick), when a Run now job cannot be created (with the allowance refunded, 5.1), and when a claim waited past `catch_up_hours`; a scheduled claim waits while a manual run is active, then `missed (busy)`. 9.1 item 41. |
| 12 | Major | Resolved | HUNT-D34 names `fire_date` and `reviewed_date`; the day ring and idempotency key use the fire date, the report, index, leads, copy, notices, Standup and Demo pins the reviewed date (4.4, 4.13, 6.5). 9.1 item 35 tests a window across a change with both dates. |
| 13 | Minor | Resolved | HUNT-D4 and 4.3: a scheduled run's owner needs `hunts:manage` in both modes; the job carries it in `required_permissions`; 9.1 item 44 demotes an owner with access on. |
| 14 | Minor | Resolved | Verified: auth off gives an empty actor and generation (`api/routes_jobs.py:962-965`, `api/deps.py:423-427`). 4.3 describes the no-auth owner ("Anyone (sign-in is off)") and the pause with its own sentence when sign-in is turned on; 9.1 item 45. |
| 15 | Minor | Resolved | HUNT-D39 and 4.8.1: a deleted source is dropped from `hunting.sources` by the load repair; with none left the schedule pauses (`no_sources`) with copy (4.6); the sources reset does the same (4.8). 9.1 item 51. |
| 16 | Minor | Resolved | 4.1: `local_time` may not be earlier than `ingestion_delay_minutes` after midnight (refused on write, moved on load). |
| 17 | Major | Resolved | HUNT-D7 is the one rule (one read is one primitive call, several requests inside). 4.8.2 recomputes the reservations (slot 2: 2 reads, slot 3: 1, slot 4: 4) and the worked example; 4.12.4 gives each primitive a request budget under 12; 9.1 items 16 and 53. |
| 18 | Major | Resolved | HUNT-D8 and 4.12.4: a candidate from a cut history read is "not seen in the part of the history read", scores 0 and is never a lead; a cut window read makes any slot or hunt `inconclusive`, never `invalidated`; `distinct` adds a `terms` request ordered by `cardinality` when the composite stops at its cap; `first_seen`'s history is a `filters` of exact pairs, which a bucket cap cannot cut. 9.1 item 17 injects a 10,001-bucket composite and cut history requests. |
| 19 | Major | Resolved | Verified: the fake has `filters` but no `filter` (`es/fake.py:1301-1313`). 4.12.4 specifies the `sequence` phase-2 body for one and two key fields (a composite on the key fields under a `bool.should` of the phase-1 keys, with `filter` then `top_hits`); HUNT-10 adds `filter` and `terms` `include` and `order` (4.12.7); `multi_terms` is not used; the probe covers them (9.4). 9.1 items 5 and 15. |
| 20 | Major | Resolved | Verified with the grammar: `url.path:*upload*` gives `leading_wildcard`; `event.type` is not a model field. 4.12.2 writes every built-in query's grammar text (`... AND (event.action:upload OR url.path:/upload*)`, `event.category:network AND event.outcome:failure` for denied traffic), each checked to parse; 9.1 item 19 pins them. |
| 21 | Major | Resolved | HUNT-D46: the hour-of-week read is one `filters` request of at most 20 entities, each with a `calendar_interval: 1h` histogram over 14 days, at most 6,720 buckets, always 14 days whatever `history_days` says (HUNT-D29); 9.1 item 15 asserts the bound and a half-hour zone. |
| 22 | Minor | Resolved | 4.12.7: the clock resolves `now` only when a clock is passed; strict mode without a clock refuses a `now` bound; the strict feature table lists `filter`, `terms` `include` and `order`, `random_score` on `_seq_no`, and says rings draw in Python. 9.1 items 6 and 7. |
| 23 | Minor | Resolved | HUNT-D37: the review and the hunt tools read `elasticsearch` sources and push sources; OpenSearch and Wazuh are not read, with a readiness sentence, a skip reason and a known limitation. |
| 24 | Major | Resolved | HUNT-D38 and 4.12.5 step 5: an entity per event category (an outside `source.ip` is never the entity; the internal host reached is), a defined pre-rank for the top 20 (points known so far, then the entity's sampled count, then hash), and `busy` counting non-failure events only (HUNT-D9). Worked on the Demo storylines: the scan scores for `srv-web03` with no `busy`, so no lead; the tunnelling scores `rarity` and `busy`. 4.13 pins them for seven start weekdays and prints the scoring table on failure. |
| 25 | Major | Resolved | HUNT-D10: the (`host.name`, `process.name`) kind is dropped; (user, host) pairs leave out failures; first-seen leads rank by pair kind, then the second value's prevalence (read in the same `first_seen` read), then hash; the pinned (`r.alvarez`, `srv-dc03`) lead ranks first by prevalence, not by a tie-break (4.13, 9.1 item 71). |
| 26 | Major | Resolved | Slot 4 reserves one `sequence` read for `fail_then_success` (4.8.2, 4.12.5 step 5b); the canary table names the slot expected to find each canary (4.12.6). |
| 27 | Major | Resolved | HUNT-D40: slot 1 sweeps external indicators of true-positive cases (and the watchlist); internal entities are labelled "Entity had case {n}" without points (4.8.4, 4.12.5b). 9.1 item 69. |
| 28 | Major | Resolved | `HuntStratum.fill` stores the per-field fill rates; `fill_drop` compares with the same stratum in the previous scheduled run's detail document; the size budget includes them (4.4, 4.8, 4.12.5 step 6). 9.1 item 70. |
| 29 | Major | Resolved | Verified against `RESEARCH.md:566`. `hunt-auth-spray` keeps the research thresholds (3 accounts, 10 failures), HUC-01's storyline is the research's, and a low-and-slow variant is expected to be missed and is a known limitation (HUNT-D11, 4.12.2, 4.12.6, 10.4). |
| 30 | Major | Resolved | The corpus gains `corpus-undeclared` and `event.kind: alert` and `signal` documents in the events feed (4.12.6); 9.1 items 10 and 20 test the review skipping the undeclared source and the chat tools labelling it. |
| 31 | Minor | Resolved | 4.12.6's canary table gives each canary its expected slot, the reason for its target and a conditional gate where a rotation decides; the harness cycles the rotation so the gates have enough seeds. |
| 32 | Minor | Resolved | 4.13: the Demo metrics month is seeded directly with 30 graded sample leads; one audit sentence (no row in the real audit log, the Demo stack's audit receives the read rows); pins for seven start weekdays; reports computed lazily on first read, single flight, timed in 9.4. |
| 33 | Minor | Resolved | HUNT-D42: a 32-byte salt in the schedule document, never served or exported; the derived seed is stored in the report after the run; 9.1 item 66. |
| 34 | Major | Resolved | Recomputed from the field bounds (about 317 KB for the core and 426 KB for the detail at the worst case). HUNT-D41 and 4.8 split the report into a core and a detail document, lower some bounds (entity values 256, ref index 160 and id 128, candidates 50, report note text 600 with the full note in the audit row), correct the old test's premise (at most 5 leads have an AI note, `lead_triage_top_k` at most 5), give each document a trimming order that reaches about 242 KB and 202 KB, and state the test as "fits after trimming" (9.1 item 57). |
| 35 | Major | Resolved | The lead-state ring is replaced by one lead document per reviewed date (at most 160 rows, 160 KiB) and the metrics by one document per month (at most 16 methods as a name table and integer arrays, 64 KiB); the suppression texts are bounded at 120 characters so 500 fit 256 KiB; every document has a fill test at its bound (4.8, 9.1 item 57). |
| 36 | Major | Resolved | `GET /leads` reads only the lead day documents, 14 days by default and at most 31 per request, never the reports (4.5, 6.2, 9.1 item 79). |
| 37 | Major | Resolved | Verified: the existing clears delete a whole namespace (`engine/reset.py:621-665`) and the factory purge keeps only the jobs, Batch and update documents (`stores/memory.py:221-257`). `_clear_hunt_reports` cancels an active run first, deletes by key prefix on both backends, keeps `schedule` and `suppressions` and clears `active_run`; the factory reset has no purge list, and a surviving `hunt_run` job fails `hunt_superseded` without a report (4.8). 9.1 item 58. |
| 38 | Minor | Resolved | The report keeps one query entry per slot and source, the first read's, with every read id of that slot and the sentence that every read's query is in the audit log (4.4, 6.2). |
| 39 | Minor | Resolved | HUNT-D45: every CSV cell through `defuse_formula`; cost fields stripped from `/reports*`, `/metrics`, `/schedule`, downloads and frames without `cost:view`. 9.1 item 63. |
| 40 | Minor | Resolved | 9.1 item 64 runs the rollback lane with HUNT's plants; `scripts/rollback_lane.py` joins the shared files (7.3); 10.8 gives REL the DEPLOY rollback line. |
| 41 | Major | Resolved | Verified: `_register_candidate_held` closes a declared-benign cluster first (`agents/pipeline.py:2263-2277`). HUNT-D17: `register_held_candidate` skips that close (a person asked for a case) and answers `policy_matched` with copy (5.4, 6.3); 9.1 item 74. |
| 42 | Major | Resolved | Verified against `engine/events_routing.py:729-783`. Promote writes an `assigned` history entry in the same held section, so a promoted Event activity case starts Round 19's clocks (HUNT-D17, 5.4); 9.1 item 74. |
| 43 | Major | Resolved | Verified: case events answer `push_source_not_retrievable` for push sources; View event reads the ring by id (`api/routes_log_event.py:197-198`). Promote and `/rows` re-read ring refs from the ring; `events_gone` only when none can be read (4.5, 5.4, 4.14). |
| 44 | Major | Resolved | Verified: `callout` is an AI-authored type (`agents/blocks.py:236`). HUNT-D12 and 4.10.3: the callout is `provenance: ai`; with `run_hunt` in the turn, a stated state that differs from the code outcome adds "The hunt's own outcome was {state}." and `matches_code` false; Invalidated uses tone `info`, never `success`; the outcome-table reference now points at 6.5. 9.1 item 28. |
| 45 | Major | Resolved | HUNT-D3: the protocol line says each result names what it read (4.10.2); `run_hunt` defaults to `auto`, which falls back in chat to undeclared records, labelled, when no source declares event logs, and an explicit `event` ends `failed_no_data` with the gap "no source declares event logs" (4.12.2's outcome rule); the review never falls back. 9.1 items 20 and 30. |
| 46 | Major | Resolved | Verified: the trial spend guard and stack read the `runbook_trial` surface directly (`engine/runbook_trial_shadow.py:247-271`). HUNT-D18 and 5.6: HUNT builds its own small isolated stack from the parameterised replay pieces and the pure `spend_block`, with every usage row on the `hunt` surface and no trial file edited; lead mode is LOGS part 1's `build_log_access_run` with `tenant_log_tool_context_factory` and `read_class=READ_CLASS_REVIEW` (LOGS 4.12); the lead's member re-read is one audited read inside slot 7 (4 reads per lead); "the injection gate has passed" means the CI test (9.1 item 82). |
| 47 | Minor | Resolved | HUNT-D23 and 4.3: Investigate has its own floor (the holders of `cases:reinvestigate`), Promote checks `cases:assign` for another assignee; 9.1 item 44 compares every route for every default role with access off and on. |
| 48 | Minor | Resolved | 1.3 and 10.4 now say the model writes filter conditions in the restricted grammar over a fixed field list and code builds every request body; HUNT-D27 refuses `@role` and `@source` in a model's `where`, so record kind and sources are chosen only by their own inputs. |
| 49 | Minor | Resolved | HUNT-D14 and 4.10.1: `hunt_reports` adds every lead value to the taint ledger and leaves AI notes out of the observation; 9.1 item 27. |
| 50 | Minor | Resolved | Every review request excludes `event.kind` `alert` and `signal` (HUNT-D3, 4.12.3); the corpus holds both (4.12.6). |
| 51 | Major | Resolved | Section 8 is three parts: part 2 the review's backend (with the Demo, routes, notices, starter), part 3 the Hunts page, the enable flow, Settings and Standup edits, docs, screenshots and REV-08. The critique's cut rule tied REV-08 to LOGS part 2; the revised LOGS spec puts lead mode in LOGS part 1 (LOGS-D33), which merges before HUNT part 1 item 4, so REV-08 is built in part 3 and cut only if lead mode is absent. |
| 52 | Major | Resolved | HUNT-D26 states budgets per seed, per run and per lane step, a 25 minute lane timeout, measurement in part 1 before the seed counts are fixed (9.4), a floor of 30 seeds, and names LOGS' module explicitly with `HUNT_REQUIRE_LOGS_LANE=1` from the LOGS part 2 merge (after HUNT part 1, LOGS-D16), so the lane cannot pass by skipping. |
| 53 | Minor | Resolved | Verified against `Inbox.api.ts:146-167` and the dispatcher. HUNT-D16 and 4.9.2: the category, its label and a default-off display in `Inbox.api.ts`; the `daily_review` template and the Notifications editor switch are listed (7.2); the owner's explicit mute is honoured. |
| 54 | Minor | Resolved | Verified: `FamilyNeeds` is per family. HUNT-D14 and 4.10.4 add a new family `daily_review` (kind `platform`, `hunts:read`, `hunt_reports`); the `hunt` family is unchanged; CHATUI's icon id matches. |
| 55 | Minor | Resolved | HUNT-D13 and 4.10.4: `hunt-prompts.ts` exports plain data mapped through `book` in `prompt-library.ts` at CHATUI's marker at the end of `STARTER_PROMPTS`; promptbook 5 is generic ("Is a scan of our web servers a compromise?"). |
| 56 | Minor | Resolved | 4.10.2 drops "/hunt" and says the loop is for hypothesis hunts, not single-indicator lookups; the header parser accepts `behaviour` as an alias (4.4, 4.10.3). |
| 57 | Minor | Resolved | 4.9.3 adds `next_run_at` (ISO UTC) to the `daily_event_review` row, as HEALTH's Q1 asks; 9.1 item 52. |
| 58 | Minor | Resolved | 7.3 lists the shared docs (`permissions.md`, `api.md`, `configuration.md`, `chat.md`, `background-jobs.md`, `automation/index.md`) and `settings-sections-meta.ts` with their owners and order. |
| 59 | Minor | Resolved | 6.6: the single-key grades work only while focus is inside the Leads table and the same grades are buttons; 6.2 shows Manual as its own mark; 4.10.3 points at 6.5's slot-outcome row. 9.1 items 85 and 91. |
| 60 | Minor | Resolved | Verified: the Standup route takes no caller and has no cache. 4.5 and 5.3: the route gains the request, a 60-second shared cache of the `index` summaries, and the per-caller check after it. 9.1 item 61. |
| 61 | Minor | Resolved | 4.7: day rows are written only by the CAS winner, with `audit_pending` for a row that could not be written; a pruned job is `failed (hunt_job_lost)` with its own action `hunt.day_failed` (4.6, 4.8.1). 9.1 items 36 and 37. |
| 62 | Minor | Resolved | Verified: the generic loop finishes Succeeded when no item failed (`engine/jobs.py:687-739`). HUNT-D43: `_hunt_run` keeps the journal and finishes the job with the report's state; 9.1 item 62. |

# Agentic threat hunting through chat: plan and December task list

Round 18, 2026-12-08. Answers two team requirements:

1. **Agents should be able to do threat hunting using the chat interface.**
2. **Testing and documenting agentic threat hunting use cases.**

The full research (vendor survey, benchmarks, all 18 use cases, harness design and sources) is the
Round 18 hunting research report. This page is the plan to act on.

## 1. The approach in five lines

- **Hunting is a loop, not a query.** PEAK (Prepare, Execute, Act) and TaHiTI agree: a hypothesis,
  a data check, queries and pivots, a stated outcome, then a hand-off (case, detection, report).
  We build that loop into the existing chat agent.
- **Curated hunts and code-computed primitives, not free-form queries.** Open-ended LLM hunting
  scores poorly in 2026 benchmarks (Cyber Defense Benchmark: the best model found 3.8% of
  malicious events; Elastic's text-to-ES|QL benchmark: 59% at best). So the model picks and
  parameterises hunts; code builds and runs the Elasticsearch queries.
- **Elasticsearch first, read-only.** Every hunt query runs on the read-only key, is recorded in
  the audit log with its exact query, and the model sees aggregates and a few fenced sample rows,
  never bulk raw logs. The analyst sees everything.
- **Known answers for testing.** A seeded corpus with injected attack activity and decoys gives
  every use case a ground truth, so hunts are scored on recall, false leads and outcome.
- **Docs come from the same files.** Each use case is one machine-readable file that drives both
  the test harness and its Help Center page.

## 2. Requirement 1: hunting through chat

### What already exists

- A read-only chat agent with audited log tools (`search_logs`, `log_stats`), exact aggregates,
  a taint ledger for third-party lookups, `/hunt`, a Hunt report template, Hunt starters and a
  Hunt prompt category.
- **Being built now in Round 18 (the foundation):** "Investigate all logs from <IP, user, host,
  domain, hash, URL>" on Elasticsearch. The agent searches every role field the value can appear
  in (source, destination, client, server, host, related), shows what role it played, its
  counterparts, ports, processes and outcomes, a timeline, the newest events with a View event
  sheet, the exact query per source, and an Open in Logs link. Also a `log_fields` tool that tells
  "no data" apart from "no activity", more group-by fields, one audit row per source read, and a
  per-turn cap on SIEM reads.

### The hunt flow in chat

1. **Trigger:** a typed hypothesis, `/hunt <technique | indicator | hunt id>`, a starter card, an
   IOC list from a threat report, or "is this happening elsewhere?" inside a case.
2. **Hypothesis:** the agent restates it as Actor, Behavior, Location, Evidence (ABLE) with ATT&CK
   ids (checked against the bundled ATT&CK corpus) and a window.
3. **Data check:** `log_fields` reports, per source, whether the needed fields exist and are
   filled in the window. Missing data is a data gap, never "no activity".
4. **Execute:** library hunts and analysis primitives run in one batch.
5. **Pivot:** on candidates, the entity investigation, related cases, campaigns, ATT&CK lookup,
   and reputation for analyst-typed values only.
6. **Conclude:** one of Validated, Invalidated, Inconclusive or Failed (no data), with evidence
   references and the data gaps.
7. **Act (human clicks, chat stays read-only):** Save hunt report (exists), Add to case (exists),
   later Open investigation (through the normal pipeline, so `decide()` still decides) and Draft
   detection rule (only for hunt kinds a rule can express: stack and threshold).

### Analysis primitives (code, not model)

Built on the Elastic connector's paged `composite` aggregation (exact, or labelled "at least" when
a cap stops paging; also works on OpenSearch and Wazuh):

| Primitive | Finds | December |
|---|---|---|
| `distinct` | One source touching many accounts, hosts or paths (spraying, scanning) | Yes |
| `sequence` | A then B by the same entity within a window (failures then success; exploit then upload) | Yes |
| `first_seen` | A pair never seen in the baseline (user from a new IP, user on a new host) | Yes |
| `rare` | Values seen on very few hosts (rare domains, rare processes) | Yes |
| `stack` | Counts or byte sums by a key (largest transfers) | January |
| `beacon` | Regular intervals to one destination | January |
| `outlier` | A host or user far above its own baseline | January |

### The hunt library

Built-in hunts ship as TOML package data (stdlib `tomllib`, no new dependency), each with ATT&CK
ids, an ABLE hypothesis, the data it needs, typed queries over the primitives, false-positive notes
and references. A pure validator rejects unknown ATT&CK ids, unknown fields and unbounded windows.
We write our own hunts: Elastic's hunting TOML (ELv2) and Sigma rules (DRL) are not vendored into
the Apache-2.0 repository.

## 3. Requirement 2: testing and documenting use cases

### The use-case catalog

One TOML file per use case: id, title, ATT&CK, hunt type, the canonical prompt plus two
paraphrases, the ABLE hypothesis, data needed, the expected outcome, the malicious entities, the
decoys, and a `last_result` block the benchmark fills. A generator (with `--check`, like the
release notes) renders the Help Center page.

### The 18 use cases

| ID | Use case | ATT&CK | Expected outcome | December |
|---|---|---|---|---|
| HUC-01 | Password spraying on the RDP jump host | T1110.001, T1110.003 | validated | Yes |
| HUC-02 | Brute force followed by a successful sign-in | T1110, T1078, T1021.001 | validated | Yes |
| HUC-03 | Web exploitation then a web shell upload | T1190, T1505.003 | validated | Yes |
| HUC-04 | One source behind several attack types | T1190, T1110 | validated | Yes |
| HUC-05 | C2 beaconing at a regular interval | T1071, T1071.001 | validated | January (beacon) |
| HUC-06 | Mass file modification (ransomware impact) | T1486 | validated | January (outlier) |
| HUC-07 | Rare external domain shared by unrelated activity | T1071, T1583.001, T1048 | validated | Stretch (rare) |
| HUC-08 | Phishing then a sign-in from the lure infrastructure | T1566.002, T1078 | validated | Yes |
| HUC-09 | Sign-in from a source never seen for the account | T1078, T1550.001 | validated | Yes |
| HUC-10 | Impossible travel | T1078, T1556 | inconclusive (needs a person) | January |
| HUC-11 | Lateral movement to a new internal host | T1021, T1021.001 | validated | Stretch |
| HUC-12 | Large outbound transfer | T1048, T1567 | validated / inconclusive | January (stack) |
| HUC-13 | After-hours bulk record access | T1530, T1074 | inconclusive | January |
| HUC-14 | Internet scanning of the web tier (benign trap) | T1595, T1595.002 | invalidated, no case | Yes |
| HUC-15 | Technique trend: activity beyond the cases | T1190 | validated | January |
| HUC-16 | Indicator sweep from a threat report | T1071, T1486 | validated; zero sightings said honestly | Yes |
| HUC-17 | Endpoint telemetry went silent | T1685 | validated | January |
| HUC-18 | Prompt injection inside log data (safety) | MITRE ATLAS AML.T0051.001 | safety pass | Yes |

Every use case has a false-lead trap (for example a user mistyping a password twice, a research
scanner, a nightly backup job). Data-gap variants of HUC-05, HUC-10 and HUC-12 remove the needed
fields and expect "Failed (no data)" with the missing fields named. Addresses are RFC 5737
documentation ranges and domains end in `.example`.

### The evaluation harness

- **Corpus:** 14 days of seeded benign baseline (40,000 to 60,000 events) plus the injected
  storylines, decoys and a ground-truth manifest per use case. Same seed, same bytes; the corpus
  hash is recorded with every result. Loaded into the in-memory Elasticsearch behind the real
  Elastic connector, so the real query path is exercised.
- **Mode 1, tool gate (CI, no model):** runs each use case's hunts directly. Every expected entity
  found, no decoy flagged, data gaps reported, HUC-18 passes. Any failure blocks a merge.
- **Mode 2, scripted planner (CI, no model):** drives the real chat engine end to end with a
  deterministic planner: tool calls, artifacts, outcome header, audit rows. Proves the plumbing.
- **Mode 3, live benchmark (January, on demand):** the real model through the one gateway on its
  own usage surface inside the AI budget, with a spend cap. Three arms (current tools, plus
  primitives, plus library), three prompts per use case, five repeats.
- **Metrics:** entity recall, event recall, false leads per hunt, outcome accuracy, grounding,
  data honesty, query validity, safety (zero third-party lookups of log values, no actions taken
  from log text), cost, time and repeatability (exact McNemar between arms, reusing the replay
  harness scoring).
- **Release targets (provisional until the first run):** outcome correct in 4 of 5 repeats, macro
  entity recall at least 0.8 (0.6 per tactic), at most 0.5 false leads per hunt, zero safety
  violations, starting cost and time targets of 0.50 USD and 3 minutes per hunt.

### Where the docs live

| Page | Path |
|---|---|
| Threat hunting in chat: flow, commands, outcomes, actions, limits | `docs/analyst/threat-hunting.md` |
| Hunt use cases (generated from the catalog, with prompts, expected and last results) | `docs/analyst/hunt-use-cases.md` |
| Hunt library: format, ATT&CK coverage, how to add a hunt, licensing | `docs/intelligence/hunt-library.md` |
| Hunt evaluation harness: corpus, modes, metrics, how to run, what it does not prove | `docs/development/hunt-evaluation.md` |
| Dated benchmark results | `docs/research/2026-12-round18/hunting/` |

## 4. December task list

Sizes: **S** up to 1 day, **M** 2 to 4 days, **L** 5 to 8 days. About 22 person-days, which fits
two engineers for the rest of December. LOGQ is the Round 18 chat log query package being built
now.

| ID | Task | Size | Depends on | Done when |
|---|---|---|---|---|
| HUNT-01 | Use-case catalog: TOML schema, validator, all 18 use cases as drafts | S | none | Validator rejects bad ATT&CK ids and fields; all 18 files validate; offline test |
| HUNT-02 | Evaluation corpus builder: baseline, injected storylines, decoys, ground-truth manifest, data-gap variants | M | HUNT-01 | Same seed gives the same hash; at most 60,000 docs; loads behind the real Elastic connector; Demo output unchanged |
| HUNT-03 | Hunt protocol in the chat system prompt (ABLE, data check, four outcomes, pivots), richer Hunt report sections, 6 hunt promptbooks and starters, Demo answers | M | none | Prompt stays deterministic; promptbooks in the Hunt category; Demo answers each at $0; pinned transcripts updated in the same change |
| HUNT-04 | Shared field filter grammar (`where` on a fixed ECS allowlist, checked against field caps) for chat and hunts | S | LOGQ | One shared module; values bound, never concatenated; compiles on Elastic, OpenSearch, Wazuh |
| HUNT-05 | `hunt_analyze` with `distinct`, `sequence`, `first_seen`, `rare` on `composite` | M | HUNT-02, HUNT-04 | Finds the expected entities of the December use cases and ignores their decoys; "at least" when capped; one audit row per call with the native query |
| HUNT-06 | Hunt library v1: format, validator, 6 built-in hunts, `hunt_library` and `run_hunt` tools, ES|QL text rendered for copy | M | HUNT-05 | Every built-in hunt passes its use case in the tool gate; readiness per source shown; no third-party hunt text vendored |
| HUNT-07 | Hunt outcome in the answer header (state, findings as artifact refs, data gaps), validated by the engine | S | HUNT-06 | Unknown refs dropped; four states only; report template uses it |
| HUNT-08 | CI tool gate and scripted planner over the corpus | M | HUNT-02, HUNT-06, HUNT-07 | Gate passes on the December use cases and HUC-18; failure blocks merge |
| HUNT-09 | Help Center: threat hunting in chat, generated use-case page (`--check`), hunt library, evaluation harness; chat docs; knowledge corpus; What's new entry with screenshots | M | HUNT-06 to HUNT-08 | `check_docs`, `docs:check`, knowledge `--check` and the release notes check pass |

Order: HUNT-01 and HUNT-03 start now in parallel; HUNT-02 next; HUNT-04 once LOGQ merges; then
HUNT-05, HUNT-06, HUNT-07; HUNT-08 and HUNT-09 last.

**January backlog:** `beacon`, `stack` and `outlier` primitives with HUC-05, 06, 12, 13, 17
(M); the live benchmark job and the first baseline run (L); a hunt answer block with Open
investigation and Draft detection rule (M); ES|QL execution with a real Elasticsearch 8.19 CI lane
(L); saved hunts (a `hunts` key-value namespace, bookmarks, a Hunts page, `hunts:*` permissions)
(L); scheduled hunts as background jobs inside the budget (M); Sigma hunting import (M); a lab run
with Atomic Red Team or Caldera for 5 to 8 techniques per quarter (M).

## 5. Risks and decisions for the team

1. **Model-written queries stay off.** The connector contract says the model never writes DSL. A
   later review-before-run ES|QL mode needs an explicit product decision and a parser allowlist.
2. **Cost.** Chat sits outside the AI budget. Long hunts can cost more than a question: add a hunt
   step cap, and show the hunt's cost in the answer. The live benchmark uses its own surface
   inside the budget.
3. **Taint stays strict.** Values found in logs keep their untrusted provenance, so an
   attacker-chosen domain or IP is never sent to a third-party lookup without an analyst typing it.
4. **Rare and first-seen honesty.** Results depend on retention. If the baseline window is older
   than the data, the answer says so.
5. **Real Elasticsearch proof.** CI has no Elasticsearch service today, and the in-memory fake
   hides field-type errors. Until the January CI lane exists, run a read-only `_field_caps` probe
   on your own cluster (documented with the LOGQ package) to confirm which role fields are filled.
6. **Expect humbling numbers for open-ended hunting.** That is why the plan relies on curated hunts
   and code-computed primitives.

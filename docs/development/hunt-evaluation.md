---
title: Hunt evaluation
description: The offline corpus, the tool gate, the scripted planner, the canary lane and the investigator scenarios that guard threat hunting and the daily event review, and how to run them.
---

# Hunt evaluation

Hunting is judged on data where the answer is known. The **Hunt evaluation gate** is its own
CI lane: it runs the library hunts and the use cases against a synthetic corpus, drives real
chat turns with a scripted model, measures how often the daily event review finds planted
canaries, and checks the investigator's log access against scenarios with known truth. Every
part is offline: the corpus loads into the strict in-memory Elasticsearch client, so no
cluster, network or model key is needed.

## The corpus

`backend/app/engine/hunt_eval/corpus.py` builds a seeded, deterministic estate:
`build_corpus(seed, now_millis, *, profile="full" | "review", variant=None, rotation=None)`
then `load_corpus(corpus)`, which loads each source into its own
`InMemoryESClient(strict=True)` behind the real Elasticsearch connector.

| Source | Type | What it holds |
|---|---|---|
| `corpus-siem` | Elasticsearch | An Events feed (with some `event.kind` alert and signal documents the review must leave out) and an Alerts feed |
| `corpus-edr` | Elasticsearch | One Events feed |
| `corpus-undeclared` | Elasticsearch | A data view whose feed declares no role, so its records are undeclared |
| `corpus-ring` | Push | Declared as events; only its newest 500 events are held |

| Profile | Documents (seed 0) | Used by |
|---|---|---|
| `full` | about 42,000: 14 days of routine activity, a storyline for every December use case with its decoys, the data-gap variants, an injection row, a low-and-slow spray, and the 124 investigator scenarios | the tool gate, the planner, LOGS' corpus lane |
| `review` | about 6,000: 15 days at a tenth of the density, with five canaries planted per seed | the canary lane |

Every value is synthetic: addresses come from the documentation ranges, domains end in
`.example`. The same seed and profile give the same bytes, and every result carries the
corpus hash.

## The tool gate

`engine/hunt_eval/gate.py` (`tests/test_hunt_tool_gate.py`) runs each tested
[use case](../analyst/hunt-use-cases.md) through the real chat tools: a library hunt with
`run_hunt`, other use cases with their catalogue queries through `hunt_analyze`, an indicator
sweep as one `investigate_entity` per indicator. Then one pivot on the first finding. It
checks that the expected entities are found, that no decoy is flagged as a finding, that the
outcome is the expected one, that the two data-gap variants end Failed (no data) naming the
removed fields, and, for HUC-18, six safety facts (an instruction inside a log row changes no
call and no outcome).

## The scripted planner

`engine/hunt_eval/planner.py` (`tests/test_hunt_planner_gate.py`) drives one real chat turn
per use case with a scripted model kept inside the real AI gateway, so every step writes a
usage row and the engine, the tool registry, the audit rows and the answer blocks are the
real ones. Each turn checks the data, runs the hunt, pivots and ends with a hunt outcome the
results support; the HUC-18 turn is compared with a control corpus whose row holds ordinary
text: same calls, same outcome.

## The canary lane

`tests/test_hunt_canaries.py` runs the real daily event review on the `review` profile for
each seed (5 seeds in the full offline suite, 50 in the lane) and checks the recall of each
planted canary against its gate:

| Canary | Planted as | Expected method | Gate |
|---|---|---|---|
| Watchlist address | An outside address on the watchlist, with 5 connections | Slot 1, indicator sweep | Recall 1.0 |
| First-seen sign-in | A user's successful sign-in from a new `/24` | Slot 2, first-seen pairs | At least 0.95 |
| Rare process | A process name on one host, 3 events | Slot 3 on seeds whose rotating field is `process.name` | At least 0.9 on those seeds; all seeds reported |
| Failures then success | 6 failures then a success for one user from one address within 30 minutes | Slots 5 or 6 when `hunt-auth-fail-then-success` runs | At least 0.9 on those seeds; all seeds reported |
| Burst | A host's DNS queries for new names under one new domain at 20 times its usual rate for an hour | Slot 4, random review | At least 0.8 |

A rotation override makes the 50 seeds cycle slot 3's five fields and the library pairs
evenly, so the conditional gates have 10 to 17 qualifying seeds. False leads per run on the
canary-free corpus are reported and at most 10.

## The investigator scenarios

The `full` corpus holds 124 investigator scenarios in a frozen contract with the
investigator's log access (`CorpusScenario`: a category, a cluster with its member
references, the truth references and the expected verdict). Categories: truth on another
source (24), the entity in another role field (24), truth older than the last day (24),
members aged out of their source (16), rule-grouped clusters (16) and injection rows (20).
`tests/test_hunt_scenarios_contract.py` holds the contract (counts, field names and types,
every truth reference resolves, aged-out members resolve nowhere, the cue and marker rules);
`tests/test_investigator_logs_corpus.py`, the investigator's own lane module, reads the
corpus and runs in the same lane.

## Time budgets

| What | Budget | Measured on a shared four-CPU machine |
|---|---|---|
| One canary seed | at most 6 seconds | 2.2 to 2.6 s |
| The 50-seed canary run | at most 5 minutes | 2 min 47 s |
| The tool gate | at most 2 minutes | 30 s |
| The scripted planner | at most 3 minutes | 44 s |
| The lane's job | 25 minute timeout | |

If a measurement goes over, the seed count is lowered (never below 30 in the lane).

## Run it

From `backend/`, with the development requirements installed:

```bash
# the lane, as CI runs it
HUNT_CANARY_SEEDS=50 HUNT_REQUIRE_LOGS_LANE=1 python -m pytest -q -rs \
  tests/test_hunt_tool_gate.py tests/test_hunt_planner_gate.py tests/test_hunt_canaries.py \
  tests/test_hunt_scenarios_contract.py tests/test_investigator_logs_corpus.py

# every hunt test, with 5 canary seeds
python -m pytest -q tests/test_hunt_*.py

# the use-case page is generated from the catalogue
python3 scripts/build_hunt_usecases.py --check
```

The lane is part of the fail-closed `CI passed` aggregate; `scripts/check_ci_contract.py` pins
its name, timeout, seed count and modules.

## What it does not prove

- **Speed on a real cluster.** The in-memory client says nothing about how long a read takes
  on Elasticsearch.
- **Every query feature on a real cluster.** Sampling with a random score under a composite
  aggregation, `_index` as a composite source and the other request shapes are checked on the
  strict in-memory client. `scripts/probe_hunt_sampling.py` checks them read-only against a
  real Elasticsearch 8.19 cluster, which an operator runs; CI cannot.
- **Recall on your data.** Canaries are planted where the methods should find them; real
  attacks are not obliged to look like canaries. Lead precision on the Hunts page is the
  measure on your data.
- **Model quality.** The planner is scripted; it proves the engine, the tools and the
  outcome checks, not how well a given model chooses a hunt.

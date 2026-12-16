# HUNT measurements

HUNT SPEC 9.4 and HUNT-D26. Every figure below is indicative: it was taken on a shared
four-CPU build machine (load average about 0.5 during the runs), not on the CI runner
class. The orchestrator re-measures on an idle machine before the seed counts are final.

## Part 1 (items 1 to 3), 2026-12-16

What exists in part 1 is the strict fake (HUNT-10), the catalogue (HUNT-01) and the
corpus (HUNT-02). The review engine (part 2), the tool gate and the scripted planner
(part 1 item 8) do not exist yet, so the review and the gate are measured through a
proxy: 32 request bodies shaped like one review's reads (16 per declared event source:
the sweep, two first-seen reads with their history and prevalence requests, the rare
read and its history, the strata and the seeded draw with `top_hits` under a composite,
the rarity history, a two-phase sequence, the hour-of-week read and a distinct), sent
to the strict in-memory clients. The script is
`docs/research/2026-12-round20/hunt/measure_part1.py`; run it from `backend/`.

### Corpus size (seed 0, now 2026-12-15 11:20 UTC)

| Profile | Documents | Of which routine | Storylines | Scenarios | Canaries | Ring (held) | Alert and signal rows in the events feed |
|---|---|---|---|---|---|---|---|
| `full` | 42,161 | 40,189 | 366 | 764 | 0 | 800 (500) | 42 |
| `review` | 6,167 | 6,012 | 0 | 0 | 80 | 60 (60) | 15 |

By source (`full`): `corpus-siem` 30,082, `corpus-edr` 9,691, `corpus-undeclared` 1,588,
`corpus-ring` 800. The spec's bounds hold: routine 40,000 to 50,000 and at most 60,000 in
`full`, about 6,000 in `review` (both pinned by `tests/test_hunt_corpus.py`).

### Times

| What | Median | Max | Budget (HUNT-D26) |
|---|---|---|---|
| `build_corpus(profile="full")` | 1.69 s | 1.92 s | none |
| `load_corpus` of `full` (three strict clients and the ring) | 1.22 s | | none |
| `build_corpus(profile="review")` | 0.24 s | 0.46 s | none |
| `load_corpus` of `review` | 0.12 s | | none |
| The review proxy on `review` (32 requests) | 0.19 s | 0.29 s | |
| One canary seed: build, load and the review proxy | 0.59 s | 0.69 s | at most 6 s |
| 50 canary seeds (extrapolated from 10) | about 29 s | | at most 5 minutes |
| The same 32 requests on `full` (a tool gate proxy) | 2.57 s | | tool gate at most 2 minutes |
| One entity search through the real connector on `full` (`corpus-siem`, 30 days) | 0.30 s | | |

The real review adds the read driver, the audit rows, the scoring in Python and the
report writes to the proxy, and sends up to about 60 reads of up to 12 requests each, so
the headroom against the 6 second seed budget is about tenfold, not a hundredfold. Part 2
measures the real review with the same script's corpus and replaces the proxy row.

The fake's address comparison parses every document's address once (a cached parse added
in this part); an entity search over the `full` corpus went from 0.88 s to 0.30 s.

### The test files of items 1 to 3

| File | Tests | Time on this machine |
|---|---|---|
| `tests/test_hunt_fake_sampling.py` | 60 | 0.3 s |
| `tests/test_hunt_catalog.py` | 34 | 2 s |
| `tests/test_hunt_corpus.py` | 19 | 30 s |
| `tests/test_hunt_scenarios_contract.py` | 9 | 15 s |
| `tests/test_hunt_canaries.py` (5 seeds) | 10 | 3 s |

The corpus tests build the `full` corpus several times (determinism, three data-gap
variants, a second seed), which is most of their time.

### Seed counts

Kept as the spec sets them: 5 canary seeds in the full offline suite
(`HUNT_CANARY_SEEDS` unset) and 50 in the lane. The proxy says one seed costs about a
tenth of its budget; part 2 confirms with the real review before the lane is wired
(item 8).

### Not measured in part 1

- The real review per seed and the 50-seed run: part 2 (the review engine).
- The tool gate and the scripted planner: part 1 item 8.
- The Demo's first read of the Hunts routes and the largest report documents: part 2.
- The Hunts page smoothness and the entry chunk: part 3.

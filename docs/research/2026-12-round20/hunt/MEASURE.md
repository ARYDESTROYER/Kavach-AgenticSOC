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
- The Demo's first read of the Hunts routes and the largest report documents: part 2.
- The Hunts page smoothness and the entry chunk: part 3.

## Part 1 item 8 (the tool gate, the scripted planner, the lane), 2026-12-16

Same machine and caveats. The tool gate (`engine/hunt_eval/gate.py`) runs the nine December
use cases on the `full` corpus (seed 0) and the two data-gap variants, each on its own
strict clients; the scripted planner (`engine/hunt_eval/planner.py`) drives one real chat
turn per use case and variant, plus the HUC-18 control arm in its test.

| What | Time | Budget (HUNT-D26) |
|---|---|---|
| The tool gate (11 runs, corpus builds and loads included) | 30 s | at most 2 minutes |
| Of which the slowest use case (HUC-01: `run_hunt` and one pivot, first reads warm the field caps) | 6.5 s | |
| The scripted planner (11 turns and the HUC-18 control, builds included) | 44 s | at most 3 minutes |
| The lane's four modules with `HUNT_CANARY_SEEDS=50` (`pytest` wall time) | 1 min 44 s | job timeout 25 minutes |

In the full offline suite (5 canary seeds) the two new modules add about 75 seconds, over the
45 seconds HUNT-D26 allows the canary seeds: almost all of it is the two corpus runs, which
both lanes need. If the full suite's time matters more than the duplicate, the backend lane
can deselect the two modules (the hunt lane still runs them); nothing does that yet.

Seed counts unchanged (5 and 50): the lane's canary module takes a few seconds at 50 seeds
because the canary recall itself (item 72) arrives with the review in part 2.

## Part 2 items 5 to 8 (the review, the Demo, the canary lane), 2026-12-16

Same caveats: a shared four-CPU machine, the in-memory strict fake (whose scan matching is most of
every figure and says nothing about a real cluster), measured with
`HUNT_CANARY_SEEDS` as stated.

| What | Figure | Budget or bound |
|---|---|---|
| One review on the canary `review` corpus (seeds 0 to 4, the job end to end) | 2.2 to 2.6 s | HUNT-D26: one canary seed at most 6 s on the CI runner |
| `test_hunt_canaries.py` with `HUNT_CANARY_SEEDS=50` (57 tests, `pytest` wall time) | 2 min 47 s | job timeout 25 minutes |
| Canary recall over all 50 seeds (the conditional gates pass on their qualifying seeds) | watchlist 50/50, first-seen sign-in 50/50, rare process 46/50, fail then success 41/50, burst 50/50 | 4.12.6 gates |
| The largest report core of the five canary runs | 14,431 B | 256 KiB |
| The largest report detail document of the five canary runs | 24,214 B | 256 KiB |
| One full review on the `full` corpus (seed 0, 42,161 documents) | 16.7 s; core 8,558 B, detail 18,198 B | recorded, not a gate |
| The Demo's first read of a Hunts route (the seven reports, single flight) | 11.1 s in the seeded Demo; 10.7 s on the tests' light stack | recorded; later reads answer at once |
| `test_hunt_demo.py` (seven start weekdays and one repeat: eight computations, plus the Demo routes) | about 105 s | in the full offline suite |

The Demo's figure is the real review engine run seven times over the Demo corpus on the fake;
a concurrent first read waits for the same computation instead of starting another.

## Part 3 step A (HUNT2-R9, slot 2's pair kinds in turn), 2026-12-16

Same caveats: a shared four-CPU machine and the in-memory strict fake. The ruling HUNT2-R9: slot 2
takes its two pair kinds in turn under its cap of four (round robin in HUNT-D10's order, sign-in
pairs first), so a day of new sign-in pairs no longer leaves no room for a host pair. Measured
with a scratch script that runs the real review over the canary `review` corpus for seeds 0 to
49 under each seed's rotation, as `test_canary_recall_meets_each_gate` does, and also reports
whether slot 2 itself found the first-seen sign-in canary.

| Canary (gate) | Before: gated seeds | After: gated seeds | Before: all seeds | After: all seeds |
|---|---|---|---|---|
| watchlist address (1.0) | 50/50 | 50/50 | 50/50 | 50/50 |
| first-seen sign-in (0.95) | 50/50 | 50/50 | 50/50 | 50/50 |
| rare process (0.9, its rotation seeds) | 10/10 | 10/10 | 46/50 | 46/50 |
| fail then success (0.9, its rotation seeds) | 17/17 | 17/17 | 41/50 | 41/50 |
| burst (0.8) | 50/50 | 50/50 | 50/50 | 50/50 |
| first-seen sign-in found by slot 2 itself | 50/50 | 50/50 | | |
| slot 2 leads over 50 runs (sign-in pairs, host pairs) | 50, 50 | 50, 50 | | |

The canary gate passes unchanged: on the canary corpus slot 2 finds one sign-in pair and one host
pair a run, so the cap never binds there. The 50 seeds took 153 s before and 160 s after.

**The Demo's `S - 6` pin.** Interleaving alone did not restore it: on that reviewed date nine
host pairs share prevalence 0 (their hosts had no user in the history) and the hash decided which
two of them took the slot's two host places; `r.alvarez` with `srv-dc03` lost on all seven start
weekdays. Within a kind the order is now the prevalence (fewest first), then **the pair's events
in the window (most first)**, then the score and the hash: `r.alvarez` on `srv-dc03` has two
events against one for each of the other eight, so it takes a host place. With both changes the
pin holds on all seven start weekdays (`test_hunt_demo.py`, 101 s), and the canary figures above
are the same (measured again with the tie-break: identical). The tie-break is a scoring change
beyond the ruling's words, reported in `STEP-3A.md` for the orchestrator.

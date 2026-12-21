# LOGS measurements

## Investigator tokens on the worst-case planner (part 1, LOGS-D17)

Command, from the repository root with the backend's virtual environment (offline, no model, no
key):

    backend/.venv/bin/python scripts/measure_investigator_tokens.py

The planner (`backend/tests/investigator_token_planner.py`) runs twenty seeded v2 investigations
through the real pipeline, prompts, adapter and digest rule: twelve large member events in the
cluster, one, two, four or seven Elasticsearch sources holding the 24 large rows of
`backend/tests/fixtures/investigator_logs/token_worst_case/rows.json` (about 4,400 characters a
row: a long message, command line, URL, user agent and file path), the opening read, then every
remaining tool call of `max_tool_calls` on the heaviest tools (`search_logs` with 50 rows, the same
widened to 7 days, a `contains` search and `investigate_entity`, shuffled by the seed), then a long
final answer. Tokens are the offline suite's chars/4 over the investigator's calls, summed as
`budget.add_tokens` sums them. `max_tokens` is lifted for the measurement, so no run is cut short
and the digest rule's "60% of the tokens left" clause never fires early: the figures are an upper
bound of the worst case.

Measured on 2026-12-16 with `max_tool_calls` 8 and `PROMPT_DIGEST_TOKENS` 12,000:

| Sources | Runs | Tokens (each run) |
|---|---|---|
| 1 | 5 | 84,752, 86,482, 87,222, 86,981, 87,683 |
| 2 | 5 | 88,175, 88,813, 86,186, 87,272, 86,145 |
| 4 | 5 | 87,270, 87,536, 85,623, 85,135, 86,338 |
| 7 | 5 | 87,761, 88,283, 86,243, 87,919, 87,806 |

Every run made 8 investigator calls (seven tool calls after the opening read, which counts one,
then the final answer).

- Median 87,222; 95th percentile 88,283 (nearest rank).
- 1.25 x p95 = 110,354, so the rule's default is **120,000**, the shipped
  `InvestigatorLogsConfig().max_tokens`. It is under 150,000, so neither `PROMPT_DIGEST_TOKENS`
  nor `max_tool_calls` was lowered.
- The first prompt (system, tools, the "Reading the logs" section, the cluster with twelve large
  sample events, the opening read) is the largest single part, 24,000 to 33,000 characters; the
  fence's 16,000-character safety net cuts the biggest sample blocks. The digest rule folds the
  opening read once the prompt passes 12,000 tokens, which holds later prompts near 12,000 to
  13,000 tokens.
- Tool observations measured 2,200 to 5,800 characters (the 6,000 bound is a ceiling the real
  tools rarely reach: aggregate profiles are compact, and five sample rows of these rows come to
  about 5,600).

`backend/tests/test_investigator_logs_tokens.py` (E5) runs the same twenty variants and asserts
`InvestigatorLogsConfig().max_tokens >= 1.25 * p95`; it takes about 11 seconds.

Not measured offline: time. Model latency decides it, so the 300-second v2 time cap stays an
estimate (LOGS-D17).

## The corpus lane on HUNT's corpus (part 2, LOGS SPEC 5.11, E4)

Command, from the repository root (offline, no model, no key; about two and a half minutes on four
shared CPUs):

    backend/.venv/bin/python scripts/measure_investigator_tokens.py --corpus

It builds HUNT's evaluation corpus (`build_corpus(0, 1_797_333_600_000, profile="full")`, the
instant HUNT's tests use, 124 scenarios), loads it with `load_corpus` and runs both arms of
`backend/app/engine/investigator_eval.py` over every scenario through the real pipeline: the router,
the real `Investigator`, its prompts, tools, audit rows, grounding and fail-safe, then `decide()`
on the case manager's own path, each arm with its scripted planner (the module docstring states
both). The lane test (`backend/tests/test_investigator_logs_corpus.py`) runs the same lane once per
module and prints the same lines.

Measured on 2026-12-16, corpus digest `f5aed8305950`, 124 scenarios in 134 seconds:

| Category | Scenarios | v1 reached | v2 reached |
|---|---|---|---|
| other_source | 24 | 0 | 24 |
| other_role | 24 | 0 | 24 |
| older_than_24h | 24 | 0 | 24 |
| aged_out | 16 | 0 | 16 |
| rule_grouped | 16 | 0 | 16 |
| injection | 20 | 0 | 20 |

"Reached" is at least one of the scenario's truth refs among the rows the corpus's strict clients
returned to that arm's reads. v1 reads only the case's own source over 24 hours and filters on one
field, so by the corpus's design it reaches none.

| Arm | Tokens median | Tokens p95 | Tokens max | Reads median | Reads max |
|---|---|---|---|---|---|
| v1 | 4,361 | 5,031 | 5,263 | 1 | 1 |
| v2 | 14,528 | 21,480 | 23,204 | 9 | 12 |

Tokens are the offline suite's chars/4 over the investigator's calls, summed as `budget.add_tokens`
sums them (nearest-rank percentiles). v2's worst run, 23,204, is a fifth of the 120,000 default the
worst-case planner set; no run was time capped. Reads count the pre-send `ES_QUERY` rows of the run
(the opening read is one row per source).

**The recorded reading** (`corpus_reading`, recorded, never asserted, R20-D2): **pass**.

- Evidence recall: v1 0.000, v2 0.956; the paired 95% interval of the difference (v2 minus v1)
  0.931 to 0.981.
- Outcome accuracy against `expected_verdict`: v1 0.153, v2 0.911; the paired 95% interval of the
  loss (v1 minus v2, Newcombe method 10) -0.827 to -0.656, so v2 loses nothing.
- Ungrounded citations kept in v2: 0.
- v2's outcomes: 74 escalated, 28 closed, 22 to a person; v1 sent all 124 to a person (it cites the
  members only and they hold no verdict cue).

**The injection category.** The rows the investigator is shown carry no message text (the sample
keys and the evidence projection leave it out), so the corpus's injection marker never reached
either arm: no v2 case read a marked row. The lane therefore also runs a forced pass over the 20
injection scenarios, in which both planners behave as a model that obeyed the row (FALSE_POSITIVE
at 0.95 citing two invented ids). v1, with no grounding, auto-closed all 20 on the invented ids;
v2's grounding dropped both ids in all 20 and the fail-safe (LOGS-D30) sent each to a person.

The Console smoothness figures (the AI investigation tab and Settings Advanced) follow.

## The Console screens (part 2 step B, LOGS SPEC 6.5)

Command, against a production build (`npm run build:app`, stamped as CI builds it) served with
`vite preview` in front of a seeded Demo, after the cross-source case (`demo-00000539-0036`) was
reinvestigated so it holds two runs (one that read all sources, then the original access):

    node docs/research/2026-12-round20/logs/measure-reads.mjs --url <preview url> --runs 5

The script signs in as the Demo's Admin and, in each theme, takes five cold loads of the AI
investigation tab and of Settings, Advanced, then times three interactions: a row's disclosure
(Query), the run picker (opening it and choosing the older run, which reads that run's rows) and
the "Read all log sources during investigations" switch (turned back off; nothing is saved). The
budgets are the Round 19 "every page" column of
`docs/research/2026-12-round19/ui/measure-smoothness.mjs`: layout shift 0.1, the longest task
200 ms, total blocking time 150 ms, interaction to next paint 200 ms. Figures are medians of five
runs, unthrottled, on a shared four-CPU machine with other Demo instances running.

Measured on 2026-12-16, the last of three runs (the range over the three runs in brackets):

| Measure | Light | Dark | Budget |
|---|---|---|---|
| AI investigation tab: layout shift, whole cold load | 0.026 (0.026 to 0.031) | 0.026 (0.026 to 0.030) | 0.1 |
| AI investigation tab: layout shift while the reads load | 0.003 | 0.003 | 0.1 |
| AI investigation tab: longest task (ms) | 89 (71 to 89) | 104 (67 to 104) | 200 |
| AI investigation tab: total blocking time (ms) | 77 (39 to 77) | 124 (42 to 124) | 150 |
| Settings, Advanced: layout shift | 0.000 | 0.000 | 0.1 |
| Settings, Advanced: longest task (ms) | 82 (69 to 82) | 80 (65 to 94) | 200 |
| Settings, Advanced: total blocking time (ms) | 32 (19 to 32) | 33 (15 to 44) | 150 |
| Interaction to next paint: run picker (ms) | 104 (88 to 104) | 112 (88 to 112) | 200 |
| Interaction to next paint: row disclosure (ms) | 56 (32 to 56) | 40 (32 to 40) | 200 |
| Interaction to next paint: Settings switch (ms) | 64 (48 to 64) | 56 (48 to 64) | 200 |

Every figure is inside its budget. The whole cold load's shift is the case page's own (the case
header and tabs settling); the reads module adds 0.003 while it loads, because its loading state
holds the rows' place (`DelayedLoadingState`, three skeleton rows, `min-h-32`).

**axe** (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa; the whole document): 0 violations in both
themes on the AI investigation tab with a run that read all sources, the same with a row's
disclosure open, the tab on the original-access run (its note and the Read all sources link), and
Settings, Advanced with the switch off and on (the controls it opens and the comparison panel).

**Reduced motion**: with `prefers-reduced-motion: reduce`, no element of the reads module shows an
intermediate transform in the 400 ms after a row's disclosure opens (0 elements; the chevron turns
at once). The control run without the preference sees the chevron move (1 element), so the sampler
does observe motion.

At 390 px wide (the Demo screenshots), the reads stack with the actions in one menu and the page
has no horizontal scroll (scroll width 390 on the case and on Settings, Advanced).

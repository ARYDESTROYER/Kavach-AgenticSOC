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

The Console smoothness figures (the AI investigation tab and Settings Advanced) are part 2 step B.

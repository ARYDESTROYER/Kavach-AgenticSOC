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

The v2 planner over HUNT's corpus, the recorded `corpus_reading`, and the Console smoothness
figures (the AI investigation tab and Settings Advanced) are part 2.

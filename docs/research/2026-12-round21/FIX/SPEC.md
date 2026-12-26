# R21-FIX: the fork review's defects and two small ideas

Package specification for Agentic SOC Round 21. Status: revised after the independent
critique (`CRITIQUE.md`, 19 items; each resolved in section 16). Base: `origin/Testing` at
`dfbcd6bf` plus R21-BASE (version 0.2.2 Testing, notes file `docs/releases/notes/0.2.2.json`).
Sources: EXT (A1 to A6, B3, B8), PLAN sections 2.7, 3 (D19, D20), 5.2, 5.3, 5.5, 5.6, 5.10.
Every claim below about the code was read in the worktree at `dfbcd6bf`; the two PostgreSQL
claims were run against a local PostgreSQL 16, the three read claims against the in-memory
client, and the B8 rules over the shipped content (section 15).

---

## 0. Summary

R21-FIX ships five fixes to code we share with the reviewed fork, written in our own words
with our own tests, plus two small ideas:

| Id | What ships |
|---|---|
| A1 | The event-born deferred drain works on PostgreSQL: `routing.decided_at_ms` and `member_count` are read as text and cast once to `BIGINT`; a PostgreSQL lane test with real epoch milliseconds; the drain's swallowed failure becomes a named count. |
| A2 | Every poll read is bounded at its own start time by this server's clock, so a feed's cursor never passes the present and no correctly dated event is skipped behind a future-dated one; events dated in the future are held until their time, counted in the background on a slow cadence for the indices each feed owns, reported on the source insights and by a new Test connection check (C24). C8 reads freshness from events dated at or before now. |
| A3 | The IGNORE carve-out mute applies natively to every search and aggregation, not only to `LogFilterQuery` reads, so a plain read is never emptied by muted events. |
| A4 | A rule filter also matches each feed's own rule fields, scoped to that feed's concrete indices (data stream aware, through `_feed_for_read_index`, with the index list's freshness rule), in both the plain `rule` term and `rule_identity_clause`; the audited KQL names each scope by its feed's pattern, so it stays short. |
| A5 | The updater's control socket drops a reply to a client that hung up, and a kept-alive connection the client reset, without a traceback. |
| A6 (half) | `webui/README.md` stops naming the retired `SourceEditor.tsx`, the retired word and the old two-write save; the deprecated `POST /api/connectors/test` description stops naming the source editor. The four Wizard strings belong to R21-UIL (PLAN 5.2); their sentences are fixed in section 14.2. |
| B3 | `engine/fail_open.py`: named counts of steps that are allowed to fail, and one Health note, `steps_skipped`, naming the counts of the last hour. |
| B8 | `backend/tests/test_shipped_content_portable.py`: a guard that fails the build when shipped content (runbook library, hunt library and use cases, the Help Center pages the knowledge corpus is built from and its maps, release notes) carries environment specifics. |

No new route, config key, KV namespace, mapping, audit action, realtime frame, model call or
dependency. One new Health check id and one new Test connection check id. Entry chunk: 0 B.
The Console's reserved Test panel row for C24 belongs to R21-SRC part 2 (FIX-D19).

**Corrections to the research notes** (each verified, section 15):

1. EXT A1 says "cast `decided_at_ms` to `BigInteger`" and that "any such row, or the bound
   parameter itself" raises. PLAN 2.7.1 is right that wrapping `as_integer()` in
   `BigInteger` still overflows (`CAST(CAST(x AS INTEGER) AS BIGINT)`). The full truth on
   PostgreSQL 16 with asyncpg: today the query fails before the server sees it, because
   asyncpg binds the parameter as `int4` ("invalid input for query argument ... value out of
   int32 range"), so the second drain pass fails **every time it runs on every PostgreSQL
   deployment, with or without rows**. EXT's fix moves the failure to the server ("value ...
   is out of range for type integer" on the first row). Reading the value as text and casting
   once to `BIGINT` returns the correct page (FIX-D1).
2. PLAN 2.7.2 says a 10 minute skew lets "correctly dated events in that gap fall outside the
   late-arrival window". Precisely: with a cursor moved N minutes ahead, a correctly dated
   event indexed afterwards is skipped when it is more than 5 minutes (the late-arrival
   overlap) behind the cursor; the last 5 minutes before the cursor are still caught when the
   cursor's ledger is initialised. The conclusion stands: the bound must be the read's own
   start time, with no skew (FIX-D3). Zero skew is also the only strictly safe choice: any
   positive skew relies on the late-arrival window, which `late_arrival_query` turns off when
   the ledger is saturated or not initialised.
3. PLAN 2.7.2 says "compute [the held-back count] only when a page comes back full or on a
   slow cadence". A full page says the feed has a backlog below the bound, not that anything
   lies above it; it is the wrong trigger. The count runs on a slow cadence, in the
   background, and is skipped after a truncated read (FIX-D6).
4. EXT B8 asks for a token list including "documentation-range addresses outside fixtures".
   The documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32)
   are the sanctioned example addresses: our hunt use cases and release notes already use only
   them. The guard allows them everywhere and forbids private and other public addresses
   (FIX-D14).
5. EXT A3 lists plain-read callers; one more matters for verdicts: `engine/case_cluster.py`
   rebuilds a case's cluster for re-investigation and for the deferred drain by re-reading its
   member events by id first (unchanged by A3 and A4) and, when that finds none, **falls back
   to** a plain `StructuredQuery` search (entity or rule filter, 200 newest, widening). A3 and
   A4 change what that fallback returns on sources with carve-outs or per-feed rule fields
   (section 5, #3).
6. A PostgreSQL-only test, `test_case_list_activity.py::test_only_and_exclude_on_postgresql`,
   has never run in CI: the PostgreSQL acceptance step runs only `test_postgres_*` modules and
   the offline suite has no PostgreSQL. It passes on PostgreSQL 16 today; FIX moves it into
   the new lane module (FIX-D16).

---

## 1. Scope and non-scope

**User asks served.** Item 7 (review the fork's Testing branch, take inspiration) and item 8
(highest quality code). PLAN decisions followed: D19 (A1 to A6, B3, B8 in; nothing copied
from the fork; A1's finding credited in the commit message), D20 (0.2.2, documentation line
0.2), D10 (the loading rules L1 to L12 bind any Console surface; FIX adds none).

**In scope:** the eight rows of section 0, their tests, Help Center paragraphs, the generated
API types, the knowledge corpus and console map regenerated, and the records text handed to
R21-REC (section 11).

**Not in scope:**

* B1 autorun and the narrower "AI assists the run" (question 4; section 13).
* B2 silent-host monitoring (HUC-17), B4 observed events in runbook AI prompts, B6
  `event.code` in the global evidence fields, B7 built-in runbook wording, B9 the AD content
  pack, B10 mypy, C1 to C4, D2, D3: ROADMAP items listed in section 11.
* D1, the condensed Help Center index: R21-REC (PLAN 5.11).
* The Wizard's four "source editor" strings: R21-UIL (PLAN 5.2), with the sentences in 14.2.
* Everything under `webui/src/soc/sources/**`: the reserved C24 row and its Vitest case, a
  C24 evidence view, and the display of held-back counts and a read position ahead of now on a
  source's Overview tab. R21-SRC part 2 owns that folder (PLAN 5.3); the contract and
  suggested words are in 14.1 (FIX-D19).
* Projecting union-read rows and rule breakdowns with their owning feed's field mapping
  (FIX-D11): ROADMAP.
* Rewinding a read position an earlier version moved into the future (FIX-D5): ROADMAP.
* Attempt counts and a degraded Health reading for a step that fails on every attempt
  (FIX-D13): ROADMAP.

---

## 2. Files

### 2.1 Owned (edited or created)

Backend:

| File | Change |
|---|---|
| `backend/app/stores/sql/repositories.py` | A1: `BigInteger` import, `_json_bigint`, `_case_sort_column` (`member_count`), `SqlCaseRepository.list_event_deferred_candidates` |
| `backend/app/engine/poller_manager.py` | A1/B3: module-level `from . import fail_open`; one line in `_drain_event_deferred`'s `except` |
| `backend/app/engine/fail_open.py` | B3: new |
| `backend/app/engine/runtime_health.py` | B3: `collect()` sets `inputs.fail_open_1h`; `reset()` resets the fail-open counters (both import `fail_open` inside the function) |
| `backend/app/engine/health_assess.py` | B3: `HealthInputs.fail_open_1h`, `CATALOGUE`, `CHECK_ARGS`, `check_title`, `check_detail`, `_evaluate` |
| `backend/app/models_health.py` | B3: `HealthCheckId` gains `steps_skipped`; the comment reads 46 |
| `backend/app/es/querybuilder.py` | A2: `poll_query(..., until_millis=)`, `future_dated_query` |
| `backend/app/connectors/future_dated.py` | A2: new (process-memory registry, background task holder and constants) |
| `backend/app/connectors/elastic.py` | A2: `count_held_back`, `_poll_until_ms`, `_collect_poll_hits`, `_schedule_held_back_count`, `_count_future`, `_counts_index`; A3: `_log_filter_extra`, `LogFilterQuery` docstring; A4: `FeedRuleScope`, `_winning_patterns` (extracted from `carve_out_clauses`, which then calls it), `_rule_override_feeds`, `rule_scopes_from`, `feed_rule_scopes`, `_rule_scopes_for`, `_scope_index_kql`, `rule_identity_clause`, `_rule_term`, `_log_filter_clauses`, `search`, `_aggregate_filters`, `field_presence`, `aggregate`, `aggregate_composite`, `aggregate_level_series` |
| `backend/app/connectors/filter_grammar.py` | A4: `CompileContext.rule_scopes`, the `@rule` branch of the native compile |
| `backend/app/engine/log_explore.py` | A4: `_role_feed_indices(..., fresh_after_ms=)`, `_prepare_native` builds `rule_scopes` from its own `feed_indices` |
| `backend/app/agents/chat_tools/logs.py` | A4: the `fg.CompileContext(...)` of the model `where` (near line 1085) passes `rule_scopes` |
| `backend/app/engine/hunt_targets.py` | A4: `HuntSource.rule_scopes`, `prepare_native` reads them, `compile_context` passes them |
| `backend/app/engine/demo_elastic.py` | A2: one line, `self.connector.count_held_back = False` after the connector is built (near line 319) |
| `backend/app/engine/source_test.py` | A2: `TITLES`, `GROUP_CHECKS`, `ahead_text`, `_profile_body`, `run_data` (`needs_profile`, `builders`), `_c8`, new `_c24`, `_c16` |
| `backend/app/models_sources.py` | A2: `SourceTestRequest.check` pattern; `SourceInsights.feeds` docstring |
| `backend/app/engine/source_insights.py` | A2: `_feeds_part`, `_demo_feeds` |
| `backend/app/api/routes.py` | A6: the docstring of `test_connector` (`POST /api/connectors/test`) only |
| `backend/app/connectors/receivers/common.py` | A6: the comment at line 38 says "The Add a source flow" instead of `SourceEditor` (comment only) |
| `backend/tests/conftest.py` | `index_wildcards` promoted from `test_logs_rule_filter.py`; autouse `_fresh_fail_open_and_future_counts`; fixture `freeze_poll_until` |
| `backend/tests/test_case_list_activity.py` | FIX-D16: `test_only_and_exclude_on_postgresql` moves out; its helpers stay here |
| `backend/tests/*` | the tests of section 10 |

Updater and CI:

| File | Change |
|---|---|
| `updater/agentic_soc_updater/server.py` | A5: `_DISCONNECTS`, `Handler._json`, `UnixHTTPServer.handle_error` |
| `updater/tests/test_updater.py` | A5: class `DisconnectTests` |
| `.github/workflows/ci.yml` | FIX-D16: `ACCEPTANCE_MODULES` gains `tests/test_postgres_case_json_casts.py` (the CI contract requires every `test_postgres_*` module there) |

Console (small mirrors only; nothing under `webui/src/soc/sources/**`):

| File | Change |
|---|---|
| `webui/src/lib/types-health.ts` | `HealthCheckId` gains `'steps_skipped'` |
| `webui/src/soc/health/copy.ts` | `TITLES.steps_skipped`, `DETAILS.steps_skipped`, `STEP_LABELS` |
| `webui/src/soc/health/__tests__/copy.contract.test.ts` | 45 becomes 46; `STEP_LABELS` against the server catalogue |
| `webui/src/soc/health/__tests__/copy.steps.test.ts` | new |
| `webui/src/lib/types-sources.ts` | `SourceInsights.feeds[]` gains two optional fields |
| `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | regenerated (`npm run gen:types`), never hand-edited |
| `webui/README.md` | A6: the "What's here" section rewritten; the Build line corrected |

Docs (Help Center and repository docs that describe what FIX changes):
`docs/operations/health-backup.md`, `docs/operations/troubleshooting.md`,
`docs/sources/pull.md`, `docs/sources/feeds-mapping.md`, `docs/analyst/logs-search.md`,
`docs/analyst/daily-event-review.md` (one example address, 4.7), `docs/reference/api.md`,
`docs/USAGE.md`, `docs/TROUBLESHOOTING.md`, `docs/INGESTION.md` (22 checks); generated:
`backend/app/knowledge/*.json` (`scripts/build_app_knowledge.py`) and the console map if
`npm run gen:console-map` changes it.

### 2.2 Read only

`backend/app/models.py` (`CaseRouting`, `Case`, `Cursor`), `backend/app/stores/base.py`,
`backend/app/stores/cases.py`, `backend/app/stores/sql/json_read.py`,
`backend/app/engine/poller.py`, `backend/app/engine/case_cluster.py`,
`backend/app/engine/record_kind.py`, `backend/app/engine/log_rows.py` (`window_end_ms`),
`backend/app/engine/events_routing.py`, `backend/app/engine/demo_event_activity.py`,
`backend/app/state.py`, `backend/app/connectors/opensearch.py`,
`backend/app/connectors/wazuh.py`, `backend/app/es/fake.py` (no change: the `_index`
wildcard stays a test fixture, so no existing test changes meaning; `terms` on `_index` with
`sum_other_doc_count` is already answered), `scripts/check_ci_contract.py`,
`scripts/build_app_knowledge.py`, `webui/src/soc/sources/**` (R21-SRC part 2's).

### 2.3 Merge position and shared files

FIX merges first in wave 1 (PLAN 5.4: FIX, RBT, RBS part 1, KGD part 1, SRC part 1, UIL).
Shared files and the rule each follows:

| File | Rule |
|---|---|
| `connectors/elastic.py` | FIX first; KGD part 2 edits `help_code` after FIX merges (PLAN 5.3). FIX does not touch `help_code` or any manifest. |
| `api/routes.py` | FIX edits one docstring; RBS and SRC follow with named functions. |
| `config.py` | FIX makes no change (PLAN 5.3 allowed a poll setting; none is needed, FIX-D17). |
| `connectors/receivers/common.py` | FIX changes one comment line; SRC's envelope work lives in `formats.py`. |
| `engine/demo_elastic.py` | FIX adds one line; no other package lists it. |
| `webui/src/soc/sources/**` | FIX makes no change; SRC part 2 owns the folder and adds the C24 row (FIX-D19, 14.1). |
| `webui/src/soc/health/**` | FIX first; UIL and UIG2 rebase on it. |
| Generated files | regenerated in FIX's worktree for its gates; R21-REC regenerates last (PLAN 5.3). |

---

## 3. Decisions

| Id | Decision |
|---|---|
| FIX-D1 | A1 reads both epoch-scale JSON integers as text and casts once to `BIGINT`: `cast(doc[path].as_string(), BigInteger)` through one helper `_json_bigint`. It compiles on PostgreSQL to `CAST((doc #>> path) AS VARCHAR)` then `AS BIGINT` (a text no-op, then one integer cast), and on SQLite to `CAST(json_extract(...) AS BIGINT)`, the same integer affinity as today. Text, not float, because text to `BIGINT` is exact over the whole 64-bit range; both fields are `int` in the models, so the stored JSON is always integer text. Applied to `routing.decided_at_ms` (drain filter and order) and `member_count` (case sort). `routing.rank` keeps `INTEGER` (0 to 6). |
| FIX-D2 | The drain keeps its behaviour on a failed read (log the existing warning, return 0, the tick continues) and adds `fail_open.note("event_drain_read")`, so the failure is counted and shown on Health. |
| FIX-D3 | A2 bounds every poll read at its own start time `U`, read once per `_collect_poll_hits` call through the seam `_poll_until_ms()` from **this server's clock**, and sent as a separate filter `range(time_field <= U)` on the frontier body (cold start and cursor branches alike). `U` is the same for every page of one read. No skew is added. |
| FIX-D4 | Proof of no skip (#4) is in 4.2.4. An event dated after `U` is delayed until a read whose start passes its time, never skipped. The bound trusts this server's clock: a server clock that runs behind by d delays every event by d (never skips one), and a clock that steps backward only delays reads. Both are documented with the advice to keep time synchronisation on (11.1); C24 and C16 name both clocks in their advice and assert no single cause. |
| FIX-D5 | No post-filter on parsed timestamps (a hit Elasticsearch places at or before `U` but Python parses later would be re-read forever and could stall a feed), and no automatic rewrite of a cursor already in the future (moving a cursor back re-emits events already processed: a duplicate; excluding them needs ledger machinery that covers only the boundary today). Instead, C16 warns and the insights report `cursor_ahead_seconds`; the cursor heals itself once the present passes it. A cursor reaches the future either from a sender's clock before 0.2.2 or from this server's clock moving back; C16 names both. |
| FIX-D6 | The held-back count is started by the connector after a feed's poll read as a **background task the poll never awaits**: at most one in flight per source, at most one attempt every 300 seconds per source and feed (`COUNT_EVERY_S`), never after a truncated frontier read, and never on a connector whose `count_held_back` is False (the Demo Elasticsearch source). It counts the in-scope events dated more than 60 seconds after `U` (`FUTURE_SLACK_MS`), so ordinary clock drift reads zero, and only in the indices the feed owns: a `terms` aggregation on `_index` (at most 100 buckets) summed over the indices `_owns_index` gives the feed (on the union read, the indices no IGNORE feed owns, the `_tag_events` drop rule), so one event is never counted under two feeds and a muted carve-out never reads as held back. More than 100 such indices make the count a lower bound. One `size: 0` request with a 5 second server and client timeout. Its failure is a fail-open (`future_count_read`), never a poll failure. |
| FIX-D7 | Held-back readings live in process memory (`connectors/future_dated.py`): no KV, no mapping, empty after a restart until the next count, at most 1,000 entries (oldest dropped). No delete hook: a reading names the time it was taken. |
| FIX-D8 | Test connection gains C24 "Future-dated events" in the data group, after C8, read from one filter aggregation added to the existing profile request (no extra request); a filter aggregation's count is exact. C8 reads freshness from the newest event dated at or before the test's time (a second filter aggregation in the same request), so one future-dated event can no longer hide stale data; C8's old future branch goes, and a feed whose every event is in the future reads C8 `info` and C24 `warn`. C16 counts with the bound the poll uses and warns when a stored read position is ahead of the present. |
| FIX-D9 | A3 applies `carve_out_clauses()` in `_log_filter_extra` to every query type. The `_tag_events` post-filter stays as the backstop. When a carve-out cannot be expressed natively (`carve_outs_native()` is False) nothing changes from today. Poll paths, `fetch_by_ids`, `fetch_by_keys` and the hunt primitives' own bodies are unchanged. |
| FIX-D10 | A4 scopes each feed's own rule fields to the feed's **concrete indices** in the query body, read from the index list (`engine.log_explore.index_list_with_time`, one `_field_caps` metadata call on the read-only client, cached 60 seconds and read again when the read's window ends after the list was fetched, the record kind filter's rule, LOGS-D27) and filed by `_feed_for_read_index` (the Round 20 single source of truth, which maps a data stream's backing index to its stream's feed). Not `_index` wildcards in the body: they would need the longest-pattern winners excluded and cannot express a backing index by its stream name. A scope exists for an enabled, non-IGNORE feed whose effective rule field differs from the source's (the plain `rule` term) or whose rule field or rule name field differs (`rule_any` and `@rule`); a read with no such feed reads no index list and sends byte-identical bodies. The scoped clauses are **added** beside the source-level ones (no existing match is removed; the source's own rule field is still matched on every index). The KQL names each scope by its feed's pattern minus the patterns that win part of it (the carve-out mute's rule), never by its index list, so the audited text stays short whatever the index count (#2). An unreadable index list leaves today's clauses and counts `rule_scope_read`. |
| FIX-D11 | Rows read through the union path keep their source-level projection, and so do rule breakdowns (Split by rule in Logs, a rule sheet's top rules, chat's rule breakdowns): a raw-feed event a rule filter now matches may show, and group under, a different rule than its case records. Projecting rows by the owning feed's mapping changes every read path's fields and is a ROADMAP item and a known limitation. |
| FIX-D12 | A5 catches `BrokenPipeError`, `ConnectionResetError` and `ConnectionAbortedError` around the whole reply write in `Handler._json` and sets `close_connection`; `UnixHTTPServer.handle_error` drops the same three quietly when they end a connection outside a reply (reading the next request on a kept-alive HTTP/1.1 connection) and keeps the default report for anything else. Neither logs (the handler silences its access log by design). Any other `OSError` still propagates. Job state is durable, so a dropped reply loses nothing. No protocol, base bytes or image contract change. |
| FIX-D13 | B3 is a closed catalogue of three names in `engine/fail_open.py`, counted in the existing `runtime_health.MinuteCounters`, exposed by one Health note `steps_skipped` (PLAN 5.2 asks for one Health check) whose typed `int` arguments name each count. A step that fails on every attempt still reads as a note and does not change the verdict: each of the three keeps its 0.2.1 behaviour when it fails (the drain waits, the count is absent, a rule filter matches as before), the note's count grows with every failed pass and names the step, and `health-backup.md` says how to read a steadily growing count. Attempt counts and a degraded reading for a step that fails every time are a ROADMAP item. No context manager: each fail-open site keeps its explicit `except` and default. Imports run one way at load: `fail_open` imports `runtime_health`; connectors import `fail_open` at the call site and `runtime_health` imports it inside `collect()` and `reset()`. The existing `runtime_health.fail_open()` helper (Health's own probe wrapper, whose failures already surface as unknowns) is unrelated and keeps its name. |
| FIX-D14 | B8 guards five content sets with generic rules: documentation ranges (IPv4 and `2001:db8::/32`), loopback and the unspecified address are allowed everywhere; a private (RFC 1918, `fc00::/7`), shared (100.64.0.0/10) or link-local (169.254.0.0/16, `fe80::/10`) address is forbidden in the runbook and hunt sets and, in the Help Center pages, the knowledge maps and the release notes, allowed only inside inline code or a code block (a copyable example); any other public address is forbidden; no internal host suffix (`.local`, `.lan`, `.corp`, `.internal`, `.intranet`, `.localdomain`, `.home.arpa`) except `host.docker.internal`; not the Demo organisation's name (`lumenpay`), which wins over every `.example` allowance; no e-mail address outside `example.com`, `example.org`, `example.net` and the `.example`, `.test` and `.invalid` names. The knowledge corpus is checked at its source, the Markdown pages its `pages` list names, with image syntax removed as the corpus build removes it, so code spans are whole and a failure names the page to fix. Fixtures, evaluation corpora and Demo generators are out of its scope. |
| FIX-D15 | A6 is split as PLAN 5.2 says: FIX rewrites `webui/README.md` "What's here" and the deprecated route's description; UIL changes the Wizard strings using 14.2. |
| FIX-D16 | The PostgreSQL lane gains `backend/tests/test_postgres_case_json_casts.py` (A1) and receives the stranded `test_only_and_exclude_on_postgresql`, moved with its assertions unchanged. The new module imports the test's helpers (`_case`, `_corpus`, `EXPECTED_ONLY`, `LEGACY_CANDIDATE`, `_postgres_url`) from `tests.test_case_list_activity` (the pattern `tests/round19_trial_helpers.py` uses), imports no `test_` name, and holds only PostgreSQL tests, each skipped offline and each executed in the lane, which refuses any skip. |
| FIX-D17 | No new setting. The bound has no skew to tune; the cadence and slack are module constants. |
| FIX-D18 | The A1 commit carries the credit line: "The PostgreSQL integer overflow in the event-born deferred drain was first reported in the Journal of the Nexus6926/Kavach-AgenticSOC fork." Nothing is copied from the fork. |
| FIX-D19 | FIX edits nothing under `webui/src/soc/sources/**` (PLAN 5.3 gives that folder to R21-SRC part 2). The reserved C24 row in `useSourceTestRun.ts`, its Vitest case and a C24 evidence view are SRC part 2's (14.1). Until it merges, the C24 row appears once the data group answers, because the panel lists the server's rows for a group that has landed (`TestPanel.tsx` 298 to 310), and a stored report lists it too. |

---

## 4. Contracts

### 4.1 A1: the event-born deferred drain on PostgreSQL

`backend/app/stores/sql/repositories.py`:

```python
from sqlalchemy import BigInteger  # beside the existing imports

def _json_bigint(doc: Any, path: str | tuple[str, ...]) -> Any:
    """A JSON integer as BIGINT on every dialect (FIX-D1): read as text, cast once.
    ``as_integer()`` casts to INTEGER first, which overflows past 2,147,483,647 on
    PostgreSQL, and asyncpg then binds the compared parameter as int4 as well."""
    return cast(doc[path].as_string(), BigInteger)
```

* `_case_sort_column("member_count")` returns `_json_bigint(readable_json(CaseRow.doc), "member_count")`.
  Missing values still sort last in both directions (the `is_(None)` term is unchanged).
* `list_event_deferred_candidates`: `decided = _json_bigint(doc, ("routing", "decided_at_ms"))`;
  `rank` unchanged. The WHERE, ORDER BY and `limit` are otherwise unchanged. A case with no
  `routing` reads NULL and is left out by the `>=` filter, as the Elasticsearch and in-memory
  stores leave it out.

`backend/app/engine/poller_manager.py`, `_drain_event_deferred`, the `except` branch:

```python
        except Exception as exc:  # noqa: BLE001 - the second pass never blocks a tick
            fail_open.note("event_drain_read")
            logger.warning("Event-born deferred queue read failed: %s", exc)
            return 0
```

No other change. Elasticsearch and in-memory stores are unchanged.

### 4.2 A2: polls bounded at their start time

#### 4.2.1 Query builders (`backend/app/es/querybuilder.py`)

```python
def poll_query(prefs, cursor, cold_start_from_millis, batch_size=None, *,
               until_millis: int | None = None) -> dict[str, Any]:
```

When `until_millis` is not None, after the lower-bound clause the function appends
`{"range": {prefs.time_field: {"lte": int(until_millis), "format": "epoch_millis"}}}` to
`filters`. When it is None the body is byte-identical to today (the legacy
`test_connection` and every existing caller that does not pass it).

```python
def future_dated_query(prefs: Preferences, after_millis: int) -> dict[str, Any]:
    """The in-scope events dated after ``after_millis``, per index (one size-0 read)."""
    return {
        "size": 0, "track_total_hits": False, "timeout": "5s",
        "query": {"bool": {
            "filter": scope_filters(prefs) + [{"range": {prefs.time_field: {
                "gt": int(after_millis), "format": "epoch_millis"}}}],
            "must_not": scope_must_not(prefs),
        }},
        "aggs": {"by_index": {
            "terms": {"field": "_index", "size": 100},
            "aggs": {"latest": {"max": {"field": prefs.time_field}}},
        }},
    }
```

A shard holds one index, so each `_index` bucket's count is exact; more than 100 indices
leave a `sum_other_doc_count`. `late_arrival_query` is unchanged.

#### 4.2.2 The registry (`backend/app/connectors/future_dated.py`, new, standard library only)

```python
FUTURE_SLACK_MS = 60_000      # counted only when more than a minute after the bound
COUNT_EVERY_S = 300.0         # at most one attempt per source and feed every 5 minutes
COUNT_TIMEOUT_S = 5.0         # client-side bound beside the body's "5s"
MAX_ENTRIES = 1_000
COUNT_ON_POLL = True          # the suite turns it off (autouse); FIX's tests turn it on

@dataclass(frozen=True)
class FutureReading:
    count: int                # events in the indices the feed owns
    at_least: bool            # True when more than 100 indices held such events
    latest_ms: int | None     # the latest such event's time
    checked_at_ms: int        # the read's bound U

def due(source_id: str, feed_id: str, *, mono: float | None = None) -> bool
def mark_attempt(source_id: str, feed_id: str, *, mono: float | None = None) -> None
def busy(source_id: str) -> bool
def start(source_id: str, coro: Coroutine[Any, Any, None]) -> bool
def record(source_id: str, feed_id: str, reading: FutureReading) -> None
def reading(source_id: str, feed_id: str) -> FutureReading | None
async def settle() -> None
def reset() -> None
```

`due` is true when the key was never attempted in this process or its last attempt is at
least `COUNT_EVERY_S` old (attempts, not successes: a failing count retries at most every
5 minutes). `busy` is true while a count task for the source is running. `start` runs `coro`
as a task on the running loop and holds a strong reference until it ends (one per source);
when the source is busy or no loop is running it closes `coro` unrun and returns False.
`settle` awaits every task in flight (tests). `reset` cancels tasks in flight and clears
every reading and attempt (tests). `record` and `mark_attempt` drop the oldest key past
`MAX_ENTRIES`. Every function swallows its own errors; a task's own exception is swallowed
when it ends.

#### 4.2.3 The connector (`backend/app/connectors/elastic.py`)

`connectors/future_dated.py` is imported at module level (same layer, standard library
only); `engine.fail_open` is imported at the call site, the connectors' convention for
`engine` modules.

```python
def _poll_until_ms() -> int:
    """The bound of one poll read: this server's present, read once (a seam the tests freeze)."""
    return to_millis(now_utc())

class ElasticConnector(...):
    #: FIX-D6: count held-back events after a poll read (the Demo Elasticsearch source sets False).
    count_held_back: bool = True
```

`_collect_poll_hits(prefs, cursor, from_millis, *, feed=None)`:

1. `until = _poll_until_ms()` before anything else.
2. `frontier_body = poll_query(prefs, cursor, from_millis, until_millis=until)`; the rest of
   the frontier and late reads unchanged.
3. After the late read, before returning:
   `self._schedule_held_back_count(prefs, feed, until, frontier_truncated)`, which never
   waits for the count.

```python
def _schedule_held_back_count(self, prefs, feed, until, truncated) -> None:
    """FIX-D6: start the held-back count in the background; the poll never waits for it."""
    if not future_dated.COUNT_ON_POLL or truncated or not self.count_held_back:
        return
    feed_id = feed.id if feed is not None else ""
    if future_dated.busy(self.connector_id) or not future_dated.due(self.connector_id, feed_id):
        return
    body = future_dated_query(prefs, until + future_dated.FUTURE_SLACK_MS)
    if feed is not None:
        self._apply_feed_query(body, feed)
    if future_dated.start(self.connector_id, self._count_future(prefs, body, feed, until)):
        future_dated.mark_attempt(self.connector_id, feed_id)

async def _count_future(self, prefs, body, feed, until) -> None:
    """The held-back count itself (fail-open): owned indices only."""
    feed_id = feed.id if feed is not None else ""
    try:
        resp = await asyncio.wait_for(self._es.search_logs(prefs.data_view_pattern, body),
                                      future_dated.COUNT_TIMEOUT_S)
        agg = ((resp or {}).get("aggregations") or {}).get("by_index") or {}
        owned = [b for b in agg.get("buckets") or [] if self._counts_index(feed, str(b.get("key") or ""))]
        ...  # count = sum of owned doc_count; latest = max of owned latest.value;
             # at_least = sum_other_doc_count > 0
    except Exception as exc:  # noqa: BLE001 (fail-open: the poll is long gone)
        from ..engine import fail_open
        fail_open.note("future_count_read")
        logger.info("held-back count for %s failed (%s)", self.connector_id, type(exc).__name__)
        return
    future_dated.record(self.connector_id, feed_id, FutureReading(...checked_at_ms=until))

def _counts_index(self, feed, index) -> bool:
    """A feed counts the indices it owns (``_owns_index``); the union read counts the indices
    whose most specific feed is not an IGNORE feed (the ``_tag_events`` drop rule)."""
```

A feed whose source already has a count in flight is not marked attempted, so it is due on
a later tick; after a restart every feed is due, and the counts spread over the following
ticks at one per source at a time. The read is sent with `self._es.search_logs` on the
read-only log client, as the poll reads are (#1), not through `_send_logs`: it is a polling
read, not an agent read, so it writes no pre-send audit row (Round 20's rule covers chat,
investigations, the daily review and trials), and the tick's own `poll` row is unchanged
(#2). `poll_scan`, `poll_feed_scan` and `poll` reach the bound through `_collect_poll_hits`,
so OpenSearch and Wazuh (subclasses) inherit it, and so do the correlation window read in
`engine/poller.py` (`source.poll`, line 702) and the Demo's one seeding read (4.2.7). A
third-party pull connector registered through `tlsoc.connectors` keeps whatever bound it
implements (a known limitation).

#### 4.2.4 Why nothing is skipped (#4)

Let `C` be a feed cursor and `U` the bound of a read. The frontier reads `(C, U]`
(`newer`) and the boundary at `C`; the cursor advances to the largest time read, so after
the read `C' <= max(C, U)`. Today a cursor can only reach the future when an event dated
after the present is read; with the bound, from a cursor at or before the present, no read
returns such an event, so `C'` never passes the present (FIX-D3). An event `e` dated `t_e`:

* indexed before a read with `U >= t_e` and `t_e > C`: read by it;
* dated after the present: every read with `U < t_e` leaves it out, and the cursor stays at
  or before `U < t_e`, so the first read with `U >= t_e` reads it (delayed, never skipped);
* indexed late, after the cursor passed `t_e`: today's late-arrival overlap, unchanged.

Paging keeps one `U` per read, so a page boundary never splits the bound. Duplicates: no hit
is post-filtered and no cursor is moved back (FIX-D5), so the existing boundary ids, ledger
and case-signature idempotency are unchanged.

**Whose clock.** `U` is this server's clock. If it runs behind the true time by d, every
correctly dated event waits up to d longer before a read takes it (the second bullet with the
present shifted by d): a delay, never a skip. If it steps backward, the next reads return
less and catch up once it passes the old bound; a cursor set at the old bound sits ahead of
the new present and C16 reports it (FIX-D5). The documentation says to keep time
synchronisation on (11.1).

#### 4.2.5 Source insights (`backend/app/engine/source_insights.py`)

Each row of `feeds` in `GET /api/sources/{source_id}/insights` gains two keys (additive, the
model field is `list[dict[str, Any]]`, so the OpenAPI schema does not change):

| Key | Type | Value |
|---|---|---|
| `held_back` | `{"count": int, "at_least": bool, "latest_at": str \| null, "checked_at": str} \| null` | The feed's last held-back count in this process (`future_dated.reading`), `latest_at` and `checked_at` as ISO UTC; `null` when not counted since the backend started, for an IGNORE row and on Demo rows (the Demo connector never counts) |
| `cursor_ahead_seconds` | `int \| null` | `(cursor_millis - now) / 1000` by this server's clock when the stored cursor is more than `FUTURE_SLACK_MS` ahead of now; else `null` |

`lag_seconds` keeps its current formula (it can read negative, as today). The `SourceInsights`
docstring lists the two keys. `webui/src/lib/types-sources.ts` adds both as optional fields
(`held_back?: {...} | null; cursor_ahead_seconds?: number | null;`), so a Console reading an
older server treats them as absent.

#### 4.2.6 Test connection (`backend/app/engine/source_test.py`, `backend/app/models_sources.py`)

* `TITLES["C24"] = "Future-dated events"`; `GROUP_CHECKS["data"] = ("C8", "C24", "C9", "C10",
  "C14", "C15", "C18", "C22", "C23")`.
* `SourceTestRequest.check` pattern: `^(C(1[0-8]|[1-9]|2[1-4])|R[1-6])$`.
* `ahead_text(seconds) -> str` (pure): rounds down, never below one minute; under an hour in
  minutes ("1 minute" to "59 minutes"), from one hour to under two days in hours ("1 hour" to
  "47 hours"), from two days in days ("2 days"), each through `plural()` with an integer.
* `_profile_body(..., dated=True)` adds two filter aggregations beside `newest` and `oldest`:
  `"present": {"filter": {"range": {tf: {"lte": now, "format": "epoch_millis"}}}, "aggs":
  {"newest": {"max": {"field": tf}}}}` and `"future": {"filter": {"range": {tf: {"gt": now +
  FUTURE_SLACK_MS, "format": "epoch_millis"}}}, "aggs": {"latest": {"max": {"field": tf}}}}`.
  A filter aggregation's `doc_count` is exact. C24 counts every event the feed's pattern
  matches (the profile has no scope filter and reads the whole pattern, as C8 does); the
  poll's held-back count counts in-scope events of the indices the feed owns, so the two can
  differ on a source with scope filters or overlapping feeds.
* `run_data`: `needs_profile` includes `"C24"`; `builders["C24"] = _c24`.
* `_c8`: freshness from `present.newest`, the newest event dated at or before the test's
  time. The branch `age < -300` and its sentence go. A feed with events and none at or before
  now reads `info` with no remediation (7.2). The evidence `newest` and `age_seconds` describe
  `present.newest`; `oldest` is unchanged; the evidence shape is unchanged.
* `_c24(ctx)`: `_profile_failure("C24", ctx)` first, as the other profile checks. Per feed
  with a profile: `future = doc_count`, `latest = future.latest.value`. Findings and status in
  7.2; the worst finding wins (`_rank`), as in C8. Evidence:
  `{"future_total": int, "slack_seconds": 60, "feeds": [{"feed_id", "future", "latest"}]}`
  (`stored_check` keeps `future_total` and `slack_seconds`).
* `_c16`: `poll_query(fp, cursor or Cursor(), cold_from, until_millis=now)`. For a polled
  feed whose cursor is more than `FUTURE_SLACK_MS` ahead of `now`, the feed's finding is the
  warning in 7.2 instead of "The next poll of ... reads ..."; its evidence row gains
  `"cursor_ahead_seconds"` and every row gains `"until_millis": now`.
* The Console renders C24 through the existing `GenericView` until SRC part 2 adds a view
  (FIX-D19).

#### 4.2.7 Demo Mode and the poll read

Turning Demo Mode on seeds its Event activity cases through the Demo Elasticsearch
connector's own poll read, once (`state._seed_demo_event_activity` through
`demo_event_activity.connector_reader`, which calls `poll_scan` or `poll_feed_scan`). That
read is now bounded at its start; the Demo corpus is stamped before the Demo source's own
start (`demo_event_logs`: "nothing is stamped at or after now"), so it reads the same events.
`DemoElasticSource` sets `self.connector.count_held_back = False`, so the seeding read starts
no held-back count, records no reading and can count no `future_count_read`.

### 4.3 A3: the carve-out mute on every read

`ElasticConnector._log_filter_extra`:

```python
        clauses, kql = _log_filter_clauses(prefs, query, entity=entity, rule_scopes=rule_scopes)
        mute, mute_kql, _native = self.carve_out_clauses()
        clauses.extend(mute)
        kql.extend(mute_kql)
        return clauses, kql
```

The `isinstance(query, LogFilterQuery)` guard is removed; the docstrings of
`_log_filter_extra` and `LogFilterQuery` ("Every read of this query also leaves out...")
say every read. Reads affected: `search`, `aggregate`, `aggregate_composite`,
`aggregate_level_series` and `field_presence` (all through `_log_filter_extra` or
`_aggregate_filters`), for every query type. The audited `query_text` of a plain agent read
gains the `not _index : ...` part, which describes the read that ran (#2). A plain read with
no other filter renders that part instead of `*`.

### 4.4 A4: a feed's own rule fields in rule filters

`backend/app/connectors/elastic.py`:

```python
@dataclass(frozen=True)
class FeedRuleScope:
    feed_id: str
    pattern: str                      # the feed's pattern (the KQL rendering)
    winners: tuple[str, ...]          # other feeds' patterns that win part of it (the KQL rendering)
    indices: tuple[str, ...]          # concrete indices it owns, sorted, at least one (the body)
    rule_field: str
    rule_name_field: str | None       # None when equal to rule_field or unset

    @property
    def backing(self) -> bool:        # holds a data stream's backing index
        return any(_DATA_STREAM_BACKING_RE.match(i) for i in self.indices)

def _winning_patterns(self, feed) -> list[str]:
    """The patterns of the feeds that would win an index from ``feed`` in ``_feed_for_index``:
    longer, or as long and listed earlier, enabled or not. ``carve_out_clauses`` uses it too."""

def _rule_override_feeds(self, prefs, *, rule_field_only: bool = False) -> list[IndexPattern]:
    """Enabled, non-IGNORE feeds whose ``_feed_prefs`` rule field differs from
    ``_effective_prefs`` (or, unless ``rule_field_only``, whose rule name field differs). No read."""

def rule_scopes_from(self, prefs, feed_indices: Mapping[str, Sequence[str]], *,
                     rule_field_only: bool = False) -> tuple[FeedRuleScope, ...]:
    """Pure: one scope per override feed holding at least one index in ``feed_indices``
    (feed id to indices, filed by ``_feed_for_read_index``)."""

async def feed_rule_scopes(self, prefs, *, rule_field_only: bool = False,
                           fresh_after_ms: int | None = None) -> tuple[FeedRuleScope, ...] | None:
    """() with no override feed (no read); else the index list from
    ``engine.log_explore.index_list_with_time(..., fresh_after_ms=)`` (lazy import), filed by
    ``_feed_for_read_index``, then ``rule_scopes_from``. None when the list cannot be read
    (fail_open ``rule_scope_read``, an INFO log naming the exception class)."""

async def _rule_scopes_for(self, prefs, query) -> tuple[FeedRuleScope, ...]:
    """() unless ``query.rule_any`` or ``query.rule`` is a non-empty string. Otherwise
    ``feed_rule_scopes(prefs, rule_field_only=<rule_any empty>,
    fresh_after_ms=engine.log_rows.window_end_ms(query))`` (lazy import), or () when it
    answered None."""
```

A scope whose index count exceeds 60,000 is left out (Elasticsearch's default
`index.max_terms_count` is 65,536); such a data view is outside the supported range.

**The KQL of a scope.** `_scope_index_kql(scope) -> str` renders where a scope applies:

* when the pattern and every winner match `_INDEX_WILDCARD_RE`: the pattern's `_index`
  wildcard text (`_index_wildcard(p)[1]`), followed by `and not (...)` over the winners'
  texts when there are winners; when the scope holds a data stream's backing index, each
  pattern `p` reads `(_index : p or _index : .ds-p-*)`, the backing indices' names;
* otherwise (a character class or a list in a pattern, rare): `index_terms_kql(list(scope.indices))`,
  today's form (a known limitation: such a scope can push the audited text past its
  4,000-character cut).

The body always names the concrete indices; the KQL names the feed as the operator configured
it, so the audited `query_text`, Copy query and the Discover hand-off stay short whatever the
index count.

`rule_identity_clause(prefs, value, *, feed_scopes: Sequence[FeedRuleScope] = ())`: after
the existing source and catalogue clauses, each scope adds to `should`:

```python
{"bool": {"filter": [
    {"terms": {"_index": list(scope.indices)}},
    {"bool": {"should": [exact_value_clause(scope.rule_field, value)]
              + ([exact_value_clause(scope.rule_name_field, value)] if scope.rule_name_field else []),
              "minimum_should_match": 1}},
]}}
```

and to the KQL list `({_scope_index_kql(scope)} and ({rule_field} : "{_kql_text(value)}"[ or {rule_name_field} : "{_kql_text(value)}"]))`.
With no scopes the clause and KQL are byte-identical to today.

`_rule_term(prefs, value, scopes) -> tuple[dict, str]` replaces the `(query.rule,
prefs.rule_field)` entry in `search` and `_aggregate_filters`. It uses only the scopes whose
`rule_field` differs from `prefs.rule_field` (a scope that differs only in its rule name
field adds nothing to a term on the rule field). With none it returns today's
`{"term": {prefs.rule_field: value}}` and `f'{prefs.rule_field} : "{_kql_text(value)}"'`;
with some, `{"bool": {"should": [that term] + [{"bool": {"filter": [{"terms": {"_index":
[...]}}, {"term": {scope.rule_field: value}}]}} ...], "minimum_should_match": 1}}` and
`(rf : "v" or ({_scope_index_kql(scope)} and srf : "v"))`. The plain term matches the rule
field only, as today.

Plumbing: `_log_filter_clauses(prefs, query, *, entity=None, rule_scopes=())`,
`_log_filter_extra(..., rule_scopes=())`, `_aggregate_filters(..., rule_scopes=())`; the async
callers (`search`, `field_presence`, `aggregate`, `aggregate_composite`,
`aggregate_level_series`) compute `rule_scopes = await self._rule_scopes_for(prefs, query)`
once per call. A read whose query names only a plain `rule` reads the index list only when a
feed's rule field differs (`rule_field_only=True`).

`backend/app/connectors/filter_grammar.py`: `CompileContext.rule_scopes: tuple[Any, ...] = ()`;
the native `@rule` branch calls `rule_identity_clause(ctx.prefs, text, feed_scopes=ctx.rule_scopes)`.
The Python evaluation path (`python_eval`, rings and Demo simulators) is unchanged.

**Context builders for native sources.**

* **Logs explorer** (`engine/log_explore._prepare_native`): when the parsed query names `@rule`
  (`fg.names_virtual(parsed.ast, "@rule")`) and `conn._rule_override_feeds(eff)` is not empty,
  the function reads the role and feed indices with `_role_feed_indices` even when no `@role`
  or `@feed` asked for them; `_role_feed_indices` gains `fresh_after_ms`, passed
  `min(window.to_ms, window.now_ms)` in that case. It builds `rule_scopes =
  conn.rule_scopes_from(eff, feed_indices)` from that same list (no second index read). When
  only the scopes asked for the list and it cannot be read, the context keeps `rule_scopes=()`
  and counts `rule_scope_read`; when `@role` or `@feed` asked for it, a failure behaves as
  today. A query without `@rule` reads exactly as today.
* **Chat model `where`** (`agents/chat_tools/logs.py` near line 1085, already async): when
  `fg.names_virtual(checked.parsed.ast, "@rule")` and the connector has `feed_rule_scopes`,
  the context gets `rule_scopes=(await conn.feed_rule_scopes(ctx.prefs, fresh_after_ms=now_ms) or ())`.
* **Hunts** (`engine/hunt_targets.py`): `HuntSource.rule_scopes: tuple[Any, ...] = ()`.
  `prepare_native` (async, beside `source.caps` and `source.kind_indices`, lines 262 to 273)
  sets `source.rule_scopes = await conn.feed_rule_scopes(base_prefs,
  fresh_after_ms=window_end_ms) or ()` in its own `try` (no read without an override feed; with
  one, the list `source_kind_indices` has just read answers from the cache). The synchronous
  `compile_context` passes `rule_scopes=tuple(source.rule_scopes)` on the native branch.

Values stay bound term values (#9); index names reach the KQL only through
`index_terms_kql`, which escapes them, and feed patterns only through `_index_wildcard`
after `_INDEX_WILDCARD_RE`, which admits no quote, backslash or space.

### 4.5 A5: the updater's reply to a client that hung up

`updater/agentic_soc_updater/server.py`:

```python
import sys  # beside the existing imports

_DISCONNECTS = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)

class UnixHTTPServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, request: Any, client_address: Any) -> None:
        # A client that resets a kept-alive connection ends it while the handler reads the
        # next request line, outside any reply; that is not an error worth a traceback.
        if isinstance(sys.exc_info()[1], _DISCONNECTS):
            return
        super().handle_error(request, client_address)


class Handler(BaseHTTPRequestHandler):
    ...  # unchanged above

    def _json(self, status: int, value: Any) -> None:
        payload = json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")
        try:
            self.send_response(status)
            ...  # the four headers, unchanged
            self.end_headers()
            self.wfile.write(payload)
        except _DISCONNECTS:
            # The backend's bounded-timeout client hung up; every job transition is durable,
            # so the reply has nowhere to go and nothing is lost.
            self.close_connection = True
```

`_handle`, the routes, the socket checks and the Dockerfile are unchanged; the frozen base
bytes (`deploy/update-base-v1.sha256`) are untouched.

### 4.6 B3: named fail-open counts and the Health note

#### 4.6.1 `backend/app/engine/fail_open.py` (new)

Imports only the standard library and `.runtime_health` at module level (`runtime_health`
itself imports only the standard library at load). Callers:

* `engine/poller_manager.py` imports it at module level (engine to engine);
* `connectors/elastic.py` imports it at each call site (`from ..engine import fail_open`),
  the connectors' convention for `engine` modules (`elastic.py` 775 to 778);
* `runtime_health.collect()` and `runtime_health.reset()` import it inside the function, so
  neither module imports the other while it loads.

```python
LABELS: dict[str, str] = {
    "event_drain_read": "Reading event cases that wait for budget room",
    "future_count_read": "Counting events dated in the future",
    "rule_scope_read": "Listing a source's indices for a rule filter",
}
NAMES: tuple[str, ...] = tuple(LABELS)
COUNTERS = runtime_health.MinuteCounters(NAMES)

def note(name: str) -> None        # constant time, never raises; an unknown name is not counted (DEBUG log)
def totals(minutes: int = 60) -> dict[str, int]   # COUNTERS.totals(runtime_health.window_minutes(minutes))
def reset() -> None                # tests; runtime_health.reset() calls it
```

A name is a token (`^[a-z][a-z0-9_]{0,31}$`). Adding a name later means adding it here, to
`CHECK_ARGS["steps_skipped"]`, to the Console's `STEP_LABELS` and to the contract test, in
one change.

#### 4.6.2 The check

| Field | Value |
|---|---|
| Id | `steps_skipped` (appended last to `HealthCheckId` and `CATALOGUE`; 46 checks) |
| Severity, section, link | `note`, `background`, `anchor("background")`; the verdict is unchanged by it (notes never raise it, FIX-D13) |
| Grants | none beyond `settings:read` |
| `CHECK_ARGS` | `{"count": "int", "event_drain_read": "int", "future_count_read": "int", "rule_scope_read": "int"}` |
| Input | `HealthInputs.fail_open_1h: dict[str, int]` (default empty), set in `runtime_health.collect()` from `fail_open.totals(60)` inside its own `try` |
| Holds | when the sum is above 0; `_Hold({"count": sum, **per_name})` with every catalogue name present (0 when not counted), no dwell (an hour's count is already smoothed), no `data_since` (the basis reads observed) |
| Evaluated | always (process memory; never an unknown) |

Server sentences (`check_title`, `check_detail`) and the Console's (`copy.ts`) are the same
words (7.1). The support summary already carries every check id; it gains nothing else.

### 4.7 B8: the portability guard

`backend/tests/test_shipped_content_portable.py`, offline lane, standard library only.

Content sets (`CONTENT_SETS`, a module-level mapping so later packages add their own files):

| Set | Files | Addresses |
|---|---|---|
| `runbooks` | `backend/app/runbooks/library/*.md` | strict |
| `hunts` | `backend/app/hunts/library/*.toml`, `backend/app/hunts/usecases/*.toml` | strict |
| `help_pages` | the Markdown page each key of `backend/app/knowledge/app_docs.json`'s `pages` names, read from `docs/<page>` (the corpus build's source); image syntax (`![alt](src)`) removed first, as the build's `clean_inline` removes it, since an alt text describes its screenshot and never reaches the corpus | examples |
| `knowledge_maps` | `backend/app/knowledge/aliases.json`, `console_map.json` (every string value) | examples |
| `release_notes` | `docs/releases/notes/*.json` (every string value) | examples |

Code is decided per page or per string: a fenced block runs from its fence to the closing
fence (or the end); an inline span runs from a run of backticks to the next run of the same
length; a backtick with no closing run is prose.

Rules (every set):

1. IP literals, IPv4 and IPv6, validated with `ipaddress` (a version string such as `8.19.12`
   or a time such as `12:30:45` is not an address): documentation ranges (192.0.2.0/24,
   198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32), loopback (127.0.0.0/8, `::1`) and the
   unspecified address (`0.0.0.0`, `::`) are allowed everywhere. A private (RFC 1918,
   `fc00::/7`), shared (100.64.0.0/10) or link-local (169.254.0.0/16, `fe80::/10`) address is
   forbidden in `strict` sets and, in `examples` sets, allowed only inside code. Any other
   public address is forbidden everywhere.
2. Host names ending in `.local`, `.lan`, `.corp`, `.internal`, `.intranet`,
   `.localdomain` or `.home.arpa` are forbidden, except `host.docker.internal`.
3. The Demo organisation's name `lumenpay` (case-insensitive) is forbidden everywhere. Other
   names under the reserved `.example` name are allowed (the use cases name the Demo domain
   `updates-win-sync.example`). This rule wins over the `.example` allowances of rules 3 and
   4: `lumenpay.example` and an e-mail address at it are forbidden.
4. E-mail addresses are forbidden unless the domain is `example.com`, `example.org`,
   `example.net` or ends with `.example`, `.test` or `.invalid`.

A failure names the set, the file (for `help_pages`, the page under `docs/` to fix, never the
generated JSON), the rule and the offending text (cut to 80 characters) and says what to use
instead ("Use a documentation range address, 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 or
2001:db8::/32, or put the example in code."). Any hit is fixed in content, never allowlisted
by literal.

These rules were run against `dfbcd6bf` while revising this spec (section 15.4): exactly one
hit, the quoted Promote dialog in `docs/analyst/daily-event-review.md` (line 321), "Open a
case for <address>? ...", whose example is a private address in prose. FIX changes that
example address to `192.0.2.16` and regenerates the corpus. Everything else passes: runbooks
and the hunt library hold no address, use cases and release notes hold documentation ranges
only, the pages' private and loopback examples are all in code, and no IPv6 literal fails.
Two image alt texts on corpus pages name private addresses (a container network address in
`docs/getting-started/first-run.md` and a Demo host's address in
`docs/analyst/daily-event-review.md`); they describe their screenshots, never reach the corpus
and stay outside the guard.

### 4.8 A6: README and API description

`webui/README.md`, the section "What's here" is replaced by this text (and nothing else in
that section remains):

```markdown
## What's here

- **First-run setup** (`src/soc/pages/Wizard.tsx`): four steps, Choose your workspace,
  Connect data sources, Connect an AI runtime, and Review and launch. The sources step uses
  the same Add a source flow as the Sources page (`src/soc/sources/add/`): pick a connector
  from `GET /api/connectors`, fill in the form its manifest describes, run Test connection,
  then save (the source and its secret values in one write to `POST /api/sources`; secrets
  are never echoed back). The AI runtime step takes Anthropic, OpenAI and embedding keys;
  other providers' keys are added later in Settings, and the model for each role on the
  Models page. Review and launch reads "Ready for live triage" only when an enabled source
  exists and the default models can be called (`ai_runtime_ready` from
  `GET /api/setup/status`). The wizard opens by itself while setup is not complete, and
  Settings can run it again.
- **Sources** (`src/soc/pages/Sources.tsx`): every source with its status, newest event and
  last test. Each source opens its own page (`src/soc/sources/SourcePage.tsx`) with its
  overview, configuration, Test connection, events, feeds, fields and history.
- **Settings** (`src/soc/pages/Settings.tsx` and `src/soc/pages/settings/*`): the
  preferences in a data-driven section registry, write-only secrets, Health, and "Re-run
  setup wizard".
- **The rest of the Console**: the Cyber Defence Center and the Dashboards library,
  Standup, Cases and Case Manager, Campaigns, Logs, Chat, Entity investigation, Reports,
  Hunts, Approvals, the Knowledge corpus, Runbooks, Operator memory, Agent personas,
  Metrics, Team activity, Agent effectiveness, Cost, Models, Baseline, Jobs, Inbox, What's
  new, Audit log, Auto-tuning, Users, Roles and the Help Center.

`src/soc/registry.tsx` (`FEATURES[]`) is the single source of truth for navigation: it
derives the navigation rail, the router and the command palette from one typed table,
gated per feature by role-based access.

Connector forms are driven by each connector's manifest (`auth_fields` and
`config_fields`), so any source the backend advertises can be configured without code for
that connector in the Console.
```

The Build block's comment for `npm run build` becomes
`# the Help Center bundle, then tsc --noEmit and vite build into dist/`.

`backend/app/api/routes.py`, `test_connector`: the docstring's first line becomes
"Validate one connector instance in a single call (the legacy test; the Console's Test
connection uses `POST /api/sources/test`)." The rest of the docstring is unchanged.
`npm run gen:types` regenerates `openapi.json` and `api-types.gen.ts`.

`backend/app/connectors/receivers/common.py` line 38, comment only: "The Add a source flow
persists mapping suggestions under this focused config object." (was "SourceEditor
persists ...").

### 4.9 Contract summary

| Kind | Change |
|---|---|
| Routes | none new. `GET /api/sources/{id}/insights`: two keys per feed row. `POST /api/sources/test`: C24; C8's freshness from events at or before the test's time (its evidence `newest` means that); C16's bound and its read-position warning; `check` accepts `C24`. `GET /api/health/runtime` and `/support`: the check id `steps_skipped`. Log reads (`/api/logs`, `/api/logs/explore/*`, chat tools, investigations, the rule sheet): the mute and the feed rule scopes change what they match (4.3, 4.4). Error codes unchanged. |
| Models | `HealthCheckId` gains `steps_skipped`; `SourceTestRequest.check` pattern; no other model field. |
| Config | none (FIX-D17). |
| Audit | no new action. Pre-send `ES_QUERY` rows of agent reads carry the longer KQL (the mute, and each scope by its feed's pattern). |
| KV, mapping, index, table, migration | none. The Elasticsearch bootstrap extension rule is not touched. |
| Realtime frames | none. |
| Updater | no protocol, image or base change. |
| CI | the PostgreSQL acceptance step lists one more module. |

---

## 5. The 12 non-negotiables

| # | How FIX holds it | Test |
|---|---|---|
| 1 | The held-back count, the C24 aggregation and the index list are reads on the read-only log client (`search_logs`, `field_caps_logs`); nothing writes to a source. | `test_poll_future_dated.py::test_the_held_back_count_reads_through_the_log_client_only`, `test_rule_filter_feed_fields.py::test_scopes_read_the_index_list_on_the_log_client` |
| 2 | No agent read is added; agent reads keep their pre-send row, whose `query_text` now names the mute and the scopes it sent, short enough to stay whole. Poll ticks keep their row. | `test_logs_rule_filter.py::test_a_plain_read_names_the_mute_in_its_query_text`, `test_rule_filter_feed_fields.py::test_the_audited_query_text_names_the_scope`, `::test_a_scope_with_many_indices_keeps_the_audited_text_whole` |
| 3 | `decide()`, `engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py` are untouched. A3 and A4 change which events a read returns, which can change the evidence a re-investigation or a drained candidate sees through `case_cluster`'s fallback search on a source with an IGNORE carve-out or a per-feed rule field (more correct, not a decision change); the member id re-read is unchanged; Demo and every source without those features read byte-identical bodies. | the existing spine guards and the `verdict-stability` lane, unchanged and green; `test_rule_filter_feed_fields.py::test_no_feed_override_leaves_every_body_unchanged`, `::test_a_raw_feed_rule_case_rebuilt_through_the_fallback_reads_its_events` |
| 4 | A1 lets deferred candidates drain on PostgreSQL. A2 keeps every cursor at or before the present (proof 4.2.4); no post-filter, no rewind, so no duplicate. | `test_postgres_case_json_casts.py::*`, `test_poll_future_dated.py::test_a_correct_event_indexed_after_a_future_one_is_read`, `::test_a_future_dated_event_is_read_once_its_time_arrives`, `::test_a_poll_tick_never_moves_a_feed_cursor_past_the_present`, `::test_a_server_clock_behind_delays_but_never_skips` |
| 5 | Chat engine untouched. | n/a |
| 6 | No model call. | n/a |
| 7 | Reads still reach models only as aggregated observations or fenced samples. | n/a |
| 8 | Enrichment untouched. | n/a |
| 9 | Rule values are bound term values and escaped in KQL (`_kql_text`); index names through `index_terms_kql`; feed patterns through `_index_wildcard` after `_INDEX_WILDCARD_RE`; Test connection sentences quote patterns with `quote()`; readings are numbers and ISO times. | `test_rule_filter_feed_fields.py::test_values_and_index_names_are_escaped_in_the_rendering` |
| 10 | No new setting; the bound is always on; no default changes. | n/a |
| 11 | A1 and A2 are spine fixes with offline and PostgreSQL tests; the held-back count and Health note degrade gracefully (fail-open, in the background). | `test_poll_future_dated.py::test_a_failed_held_back_count_never_fails_the_poll`, `::test_the_held_back_count_never_delays_the_poll` |
| 12 | No write to the customer's SIEM; no migration; cold-deployable. | n/a |

---

## 6. Demo Mode at $0

What the user sees in the seeded Demo after FIX merges:

* **Sources → Elasticsearch (ECS logs) → Test connection → Data and samples**: a new row,
  **Future-dated events**, Pass, "No event in any feed is dated more than a minute in the
  future." (the Demo corpus stamps nothing at or after the Demo's start;
  `test_source_test_route.py` pins it as `pass`). The row appears once the group answers;
  SRC part 2 adds its place while the group runs (FIX-D19). Freshness reads as today.
* **Settings → Organization → Health**: no new note. Turning Demo Mode on seeds its Event
  activity cases through the Demo connector's own poll read, once (4.2.7); that read is now
  bounded at its start and reads the same events, and that connector never runs the held-back
  count, so there is no reading, no failure and no note. The Demo sources have no per-feed
  rule field, so no rule filter lists indices.
* **Logs, chat, rule sheets, Case Manager**: unchanged. The Demo Elasticsearch source has
  no IGNORE feed and no per-feed rule field, so A3 and A4 send byte-identical bodies there.
* **Source page Overview** (after SRC part 2): no held-back reading on Demo rows
  (`held_back` and `cursor_ahead_seconds` are `null`).

Nothing in FIX calls a model or writes to the Demo. A1, A2's poll path, A5 and B8 are
visible only through tests and CI; the records say so.

---

## 7. Copy

British spelling, sentence case, no dashes, no retired word, plain words. Patterns appear
quoted by `quote()` (`{p}`); counts use `plural()` and thousands separators. `{ahead}` is
`ahead_text()` (4.2.6): rounded down, never below "1 minute"; "59 minutes", "1 hour",
"47 hours", "2 days" are the pinned boundaries.

### 7.1 Health (server `check_title` and `check_detail`; Console `copy.ts`, identical words)

* Title, one: "1 background step failed and was skipped in the last hour"
* Title, many: "{n} background steps failed and were skipped in the last hour"
* Detail: "Work carried on without them." then, for each name with a count above 0 in
  catalogue order, "{Label}: {n}." then "The backend log has each error."
  Labels: "Reading event cases that wait for budget room", "Counting events dated in the
  future", "Listing a source's indices for a rule filter".

Example: "Work carried on without them. Reading event cases that wait for budget room: 12.
The backend log has each error."

### 7.2 Test connection

* C24 title: "Future-dated events"
* C24 pass, one feed: "No event in {p} is dated more than a minute in the future."
* C24 pass, several feeds: "No event in any feed is dated more than a minute in the future."
* C24 warn, one event: "1 event in {p} is dated {ahead} in the future. Polling reads it once
  that time arrives."
* C24 warn, more: "{n} events in {p} are dated in the future; the latest is {ahead} ahead.
  Polling reads each one once its time arrives." (C24's count is exact, so it never says "at
  least".)
* C24 remediation: "Check the sender's clock and time zone, and this server's clock: local
  times labelled UTC look like this."
* C8, a feed with events but none dated at or before now (`info`, no remediation): "Every
  event in {p} is dated in the future. See Future-dated events."
* C8's other sentences are unchanged; its old future sentence ("The newest event in {p} is
  {n} minutes in the future.") goes.
* C16, a read position ahead (warn): "The read position of {p} is {ahead} in the future, so
  polling waits until then. A sender whose clock ran ahead, or this server's clock moving
  back, put it there." Remediation: "Check the sender's clock and time zone, and this
  server's clock. Events indexed late with earlier times are not read into cases; Logs still
  finds them."

### 7.3 Logs

No new sentence. A plain read's rendering may read `not _index : ...` where it read `*`, and
a rule filter's rendering may name a feed's pattern.

---

## 8. Accessibility

FIX adds no interactive element. The Health note renders in the existing Notes list
(title, detail, section link; no colour-only meaning). The C24 row renders in the existing
`CheckRow` once the data group answers (button with its status word, expandable details,
keyboard and focus as today). Gates: axe 0 and the reduced-motion check on Settings, Health
and a source's Test connection tab, in both themes, at desktop and phone width; forced colours
unchanged; the new sentences wrap at 320 px without horizontal scroll.

---

## 9. Performance and entry bytes

| Area | Cost |
|---|---|
| Entry chunk | 0 B (PLAN 5.5: "every other package 0 B"). Health copy is in the lazy Health chunk; FIX adds no Console code elsewhere. Measured stamped and recorded in the hand-off note. |
| A1 | Same plan shape; one cast fewer. |
| A2 poll | One extra range clause per frontier body. Held-back count: in the background, never awaited by the poll; at most one in flight per source, at most one attempt per source and feed every 5 minutes (10 feeds: 2 requests a minute at most), 5 second bound, one `terms` aggregation of at most 100 buckets. |
| A2 Test connection | No new request (two filter aggregations in the existing profile). |
| A3 | One or a few `must_not` clauses on `_index` per read (`_index` queries rewrite per shard to match-all or match-none). |
| A4 | Only on sources with per-feed rule fields and only on rule-filtered reads: one `_field_caps` metadata call per such read whose window ends after the cached list was fetched (the record kind filter's freshness rule, LOGS-D27), else the 60 second cache; one `terms` clause on `_index` per scope. A plain `rule` read on a source whose feeds override only the rule name field reads nothing. The Logs explorer and hunts reuse the list they already read. |
| B3 | Constant-time counter notes; Health route latency unchanged. |
| Insights | `_feeds_part` reads the registry in memory (O(feeds)). |

---

## 10. Tests

Backend, offline lane (`pytest -q`, real in-memory stores and the fake client, never a
mocked store):

`backend/tests/test_sql_epoch_casts.py` (new)
* `test_json_bigint_compiles_to_one_bigint_cast_on_postgresql`
* `test_json_bigint_compiles_unchanged_affinity_on_sqlite`
* `test_member_count_sort_and_drain_filter_use_bigint`
* `test_the_drain_on_sqlite_still_orders_by_rank_then_newest`

`backend/tests/test_postgres_case_json_casts.py` (new; PostgreSQL lane; every test skips
offline and executes in the lane; helpers imported from `tests.test_case_list_activity`,
FIX-D16)
* `test_the_event_drain_reads_real_epoch_milliseconds` (a case decided an hour ago is
  returned, one decided 25 hours ago is not, rank then newest order, a case with no
  `routing` left out)
* `test_member_count_sorts_past_the_32_bit_range` (3,000,000,000 first descending, a
  legacy row with no field last both ways)
* `test_the_poller_drains_event_candidates_on_postgresql` (`_drain_event_deferred` over a
  real `SqlCaseRepository`, `_drain_one` recording; `fail_open.totals()["event_drain_read"] == 0`)
* `test_only_and_exclude_on_postgresql` (moved from `test_case_list_activity.py`, assertions
  unchanged)

`backend/tests/test_fail_open.py` (new)
* `test_note_counts_by_name_over_the_last_hour`
* `test_an_unknown_name_is_not_counted`
* `test_names_are_tokens_and_every_name_has_a_label`
* `test_a_failed_event_drain_read_is_counted` (lister raising; the drain returns 0)
* `test_fail_open_and_runtime_health_load_in_either_order` (two fresh interpreters, each
  importing one module first)
* `test_the_connectors_do_not_load_fail_open_at_import` (a fresh interpreter importing
  `app.connectors.elastic` leaves `app.engine.fail_open` out of `sys.modules`)

`backend/tests/test_health_assess.py` (changed): `HOLDS["steps_skipped"] =
_set("inputs.fail_open_1h", {"event_drain_read": 2})`; 45 becomes 46; new
`test_steps_skipped_names_each_count_in_catalogue_order` (title singular and plural, detail
omits zero counts) and `test_steps_skipped_leaves_the_verdict_healthy`.
`backend/tests/test_runtime_health.py` (changed): `test_collect_reads_the_fail_open_counts`.
`backend/tests/test_routes_health.py` (changed): `test_a_skipped_step_shows_as_a_note`.

`backend/tests/test_poll_future_dated.py` (new; `COUNT_ON_POLL` on, clock frozen with
`freeze_poll_until`, counts awaited with `future_dated.settle()`)
* `test_a_future_dated_event_never_moves_the_cursor_past_the_poll_start`
* `test_a_correct_event_indexed_after_a_future_one_is_read` (the skip reproduced in 15.3,
  now read)
* `test_a_future_dated_event_is_read_once_its_time_arrives`
* `test_a_server_clock_behind_delays_but_never_skips` (the bound frozen behind correctly
  dated events: none read; the next read with a later bound reads every one, none twice)
* `test_the_bound_is_the_same_on_every_page_of_one_read`
* `test_a_cold_start_read_is_bounded_too`
* `test_poll_query_without_until_is_unchanged`
* `test_opensearch_and_wazuh_inherit_the_bound` (parametrised over the two subclasses)
* `test_the_late_arrival_window_is_unchanged`
* `test_the_held_back_count_never_delays_the_poll` (a fake client that holds the count read
  open: the poll's events come back before the count ends)
* `test_one_count_in_flight_per_source` (a second feed due while the first count runs is
  left for a later tick and not marked attempted)
* `test_the_held_back_count_runs_at_most_once_per_five_minutes_per_feed`
* `test_the_held_back_count_is_skipped_after_a_truncated_read`
* `test_the_held_back_count_ignores_events_less_than_a_minute_ahead`
* `test_the_held_back_count_counts_only_indices_the_feed_owns` (a broad events feed, a
  narrower alerts feed and an IGNORE carve-out, all with future events: each feed counts its
  own, the carve-out counts nowhere, the sum equals the events once)
* `test_more_than_a_hundred_indices_make_the_count_a_lower_bound`
* `test_the_held_back_count_reads_through_the_log_client_only`
* `test_a_failed_held_back_count_never_fails_the_poll` (counted as `future_count_read`)
* `test_a_poll_tick_never_moves_a_feed_cursor_past_the_present` (a `Poller` tick with a
  real cursor store and two feeds)
* `test_turning_demo_on_runs_no_held_back_count` (Demo Mode turned on through the state with
  `COUNT_ON_POLL` on: no body with the `by_index` aggregation reaches the Demo client,
  `future_dated.reading("demo-elastic", feed)` is None for every Demo feed, every
  `fail_open.totals()` value is 0, and the seeded Event activity cases equal those seeded
  with the bound frozen far ahead)

`backend/tests/test_source_insights_held_back.py` (new)
* `test_feeds_carry_the_held_back_reading`
* `test_a_feed_never_counted_reads_null`
* `test_a_cursor_ahead_of_now_is_reported`
* `test_demo_feed_rows_carry_null`

`backend/tests/test_source_test_checks.py` (changed): data group order includes C24;
`test_c24_passes_with_nothing_in_the_future`, `test_c24_warns_with_the_count_and_how_far_ahead`,
`test_c24_reruns_alone`, `test_c24_follows_a_failed_profile`,
`test_ahead_text_rounds_down_and_never_below_a_minute` (59 minutes 59 seconds, 1 hour,
47 hours 59 minutes, 2 days, and 10 seconds reading "1 minute"),
`test_c24_and_c16_name_both_clocks_in_their_advice`,
`test_c8_reads_freshness_from_events_at_or_before_now`,
`test_a_future_event_does_not_hide_stale_data` (one event 3 hours ahead and nothing in the
last 6 hours: C8 warn, C24 warn), `test_c8_every_event_in_the_future_is_info`,
`test_c16_counts_with_the_poll_bound`, `test_c16_warns_when_the_read_position_is_ahead`
(its sentence names both causes and asserts neither).
`backend/tests/test_source_test_route.py` (changed): `DEMO_EXACT["C24"] = "pass"`;
`test_check_pattern_accepts_c24`.

`backend/tests/test_logs_rule_filter.py` (changed; `index_wildcards` now from conftest)
* `test_only_a_filtered_read_carries_the_carve_out_clause` becomes
  `test_every_read_carries_the_carve_out_clause` (plain `StructuredQuery` search,
  `aggregate`, `aggregate_composite`, `aggregate_level_series`, `field_presence`)
* `test_a_plain_read_is_not_emptied_by_muted_events` (three muted newest, one live: size 3
  returns the live event and total 1)
* `test_a_plain_read_names_the_mute_in_its_query_text`
* `test_an_unexpressible_carve_out_keeps_the_post_filter_on_plain_reads`
Existing body pins that change are updated to the new body, each with a one-line comment
citing FIX-D9.

`backend/tests/test_rule_filter_feed_fields.py` (new)
* `test_a_raw_feed_rule_matches_on_the_union_read` (`rule_any` and plain `rule`)
* `test_a_feed_field_is_matched_only_on_that_feeds_indices`
* `test_a_data_stream_backing_index_is_scoped_by_its_stream_feed`
* `test_values_and_index_names_are_escaped_in_the_rendering`
* `test_the_audited_query_text_names_the_scope`
* `test_the_scope_kql_names_the_feed_pattern_and_its_winners`
* `test_a_data_stream_scope_renders_its_backing_form`
* `test_a_scope_with_many_indices_keeps_the_audited_text_whole` (500 concrete indices: the
  audited text holds the value, the mute and every other filter part, and stays under the
  4,000-character cut; the body's `terms` lists all 500)
* `test_no_feed_override_leaves_every_body_unchanged` (and no `field_caps_logs` call)
* `test_a_feed_overriding_only_the_rule_name_field_leaves_the_plain_term_unchanged` (byte
  identical body, no `field_caps_logs` call; a `rule_any` read still scopes it)
* `test_an_index_created_after_the_list_was_read_is_scoped` (a rollover after the list was
  cached: a read whose window ends after it reads the list again and scopes the new index)
* `test_an_unreadable_index_list_keeps_todays_clauses_and_counts_a_skipped_step`
* `test_ignore_and_disabled_feeds_get_no_scope`
* `test_scopes_read_the_index_list_on_the_log_client`
* `test_rule_identity_clause_without_scopes_is_unchanged` (golden over the existing cases)
* `test_the_logs_explorer_rule_keyword_uses_the_feed_scopes`
* `test_the_logs_explorer_builds_scopes_from_its_feed_indices` (a query naming `@rule` and
  `@role`: one `field_caps_logs` call)
* `test_the_hunt_compile_context_carries_the_scopes`
* `test_the_chat_where_rule_keyword_uses_the_feed_scopes`
* `test_aggregations_and_counts_use_the_same_scopes_as_search`
* `test_a_raw_feed_rule_case_rebuilt_through_the_fallback_reads_its_events` (a case with no
  member ids rebuilt by `case_cluster.cluster_for_case` through `entity_events_widening`)

`backend/tests/test_shipped_content_portable.py` (new)
* `test_runbook_library_has_no_environment_specifics`
* `test_hunt_library_and_use_cases_have_no_environment_specifics`
* `test_help_center_pages_have_examples_only_in_code`
* `test_knowledge_maps_have_no_environment_specifics`
* `test_release_notes_have_no_environment_specifics`
* `test_the_scanned_pages_are_the_corpus_pages` (the scanned list equals the corpus `pages`
  keys and every page exists, so the guard cannot pass on an empty set)
* `test_the_guard_catches_each_kind` (synthetic strings for every rule: IPv4 and IPv6
  private and public, a link-local address, an unclosed backtick read as prose, a fenced
  block, each suffix, `lumenpay.example`, e-mail domains; so the guard cannot pass vacuously)

`backend/tests/test_webui_readme.py` (new)
* `test_the_console_readme_names_no_retired_component_or_word` (no `SourceEditor`, no
  `playbook` in any case)
* `test_the_console_readme_describes_the_one_write_source_save` (no `sources/{id}/secrets`)

`backend/tests/conftest.py`: `index_wildcards` (moved, unchanged); autouse
`_fresh_fail_open_and_future_counts` (`fail_open.reset()`, `future_dated.reset()`,
`COUNT_ON_POLL = False` through `monkeypatch`); `freeze_poll_until` (monkeypatches
`app.connectors.elastic._poll_until_ms`). A test that polls events dated after the real
clock freezes the bound; the bound is never widened to make a test pass. The builder runs
the whole suite and lists in the hand-off any existing test that needed `freeze_poll_until`.

Updater lane (`python -m unittest discover -s updater/tests`), class `DisconnectTests`:
* `test_a_reply_to_a_client_that_hung_up_is_dropped_quietly` (a handler whose `wfile.write`
  raises each of the three errors; no exception; `close_connection` set)
* `test_a_rejected_request_to_a_client_that_hung_up_is_dropped_quietly`
* `test_other_write_errors_still_raise`
* `test_handle_error_drops_disconnects_and_keeps_others` (inside an `except` of each of the
  three errors, `UnixHTTPServer.handle_error` writes nothing to stderr; inside an `except
  ValueError` it writes the default report)
* `test_the_server_keeps_serving_after_a_client_hangs_up` (real Unix socket: one client sends
  and closes, the next reads status 200)

Console (`npm run test:strict`):
* `webui/src/soc/health/__tests__/copy.contract.test.ts`: 46 ids; `STEP_LABELS` keys equal
  `CHECK_ARGS["steps_skipped"]` minus `count`, and each label equals the server's
  (`LABELS` read from `engine/fail_open.py` source).
* `webui/src/soc/health/__tests__/copy.steps.test.ts`: singular and plural titles; the detail
  lists only names above 0, in order, with grouped numbers.
* The Test panel's reserved-row case is SRC part 2's (14.1).

Compatibility:
* Older Console, new server: insights keys and C24 are additive; an unknown Health id reads
  "A check needs attention" (the existing fallback) until the page reloads.
* New Console, older server: the optional insights keys are absent; `steps_skipped` is never
  sent; a C24 re-run is only offered after a server answered C24.
* A stored source test report from 0.2.1 (no C24) reads unchanged; its C8 `newest` may name a
  future-dated event, as it did then.

Demo determinism: the Demo C24 status is pinned (`pass`); no FIX code reads the clock in
the Demo outside the existing Test connection `now` and the one bounded seeding read.

---

## 11. Docs and records

### 11.1 Help Center and repository docs (FIX writes them)

* `docs/operations/health-backup.md`, "What each check means": a row
  `| Background steps failed and were skipped | Note | A step allowed to fail failed in the last hour: reading event cases that wait for budget room, counting events dated in the future, or listing a source's indices for a rule filter. Work carried on and the step runs again on its next pass | Read the backend log |`,
  and under the table: "This note never changes the verdict. A count that grows by about
  one every poll means the step fails each time it runs; read the backend log for its error."
* `docs/reference/api.md`: "C1 to C18, C21 to C23" becomes "C1 to C18, C21 to C24"; "the 45
  checks" becomes "the 46 checks"; the insights row adds "each feed's held-back count and a
  read position ahead of now".
* `docs/INGESTION.md` line 124: "a preview of the next poll (22 checks)".
* `docs/sources/pull.md`, Test connection table, Data and samples: "Freshness, Future-dated
  events, Ingestion lag, ..." and "The newest event at or before now, events dated in the
  future, the lag, ...". "Polling and cursors" gains: "Each poll reads up to the moment it
  starts by this server's clock, and never past it, so a read position never moves into the
  future. An event dated in the future, from a sender whose clock runs ahead or that writes
  local time labelled UTC, waits until its time arrives and is then read; it is never skipped.
  Keep this server's clock synchronised: a server clock that runs behind delays every event by
  as much. Test connection's **Future-dated events** check counts, for each feed, the events
  dated more than a minute ahead of this server's clock. A read position in the future, which
  an earlier version could leave or this server's clock moving back can cause, reads as a
  warning in **Poll preview**: polling resumes when the time passes it, and events indexed
  late with earlier times stay searchable in Logs."
* `docs/sources/feeds-mapping.md`: the Ignore row reads "The feed is dropped at ingest and
  left out of every read: its events never form cases, and Logs, chat and investigations do
  not show them. A pattern an index wildcard cannot express (a character class or a list) is
  still left out of the rows, but a count may include its events." "Mapping priority" gains:
  "A feed's own rule field works in rule filters too. When a feed maps its own rule or rule
  name field, a rule filter (a rule's sheet, **Open in Logs**, `@rule` in Logs, chat and
  investigations) also matches that field on the feed's own indices; the source's own rule
  field is still matched on every index. Rows and rule breakdowns still use the rule the
  source's mapping gives."
* `docs/analyst/logs-search.md`, the `@rule` row: "a rule, exactly as named; on a feed with
  its own rule field, also that field on the feed's own indices".
* `docs/operations/troubleshooting.md`, two sections:
  * "Events dated in the future are not in cases yet": "A poll reads up to the moment it
    starts by this server's clock. An event dated later, often from a sender whose clock runs
    ahead or that writes local time labelled UTC, waits until its time and is then read. Test
    connection's **Future-dated events** check counts them for each feed, with how far ahead
    the latest is. Fix the sender's clock or time zone. If most recent events read as future
    dated, check this server's clock too: a server clock running behind delays every event by
    as much. If **Poll preview** says a feed's read position is in the future, polling resumes
    when the time passes it, and events indexed late with earlier times stay searchable in
    **Logs**."
  * "Event cases that wait for budget room did not start on PostgreSQL": "Before version
    0.2.2, on the PostgreSQL state backend, the pass that starts event investigations held
    back by the per-tick cap or by the events share of the budget could not read its queue:
    each time it ran, the backend logged "Event-born deferred queue read failed" and those
    cases kept waiting.
    Version 0.2.2 reads the queue. After upgrading, cases decided in the last 24 hours start
    as budget room allows; older ones start when their signal fires again. If the read fails
    again, Health shows the note "background steps failed and were skipped"."
* `docs/USAGE.md` (Test connection table) and `docs/TROUBLESHOOTING.md` (the Data and
  samples list): C24 Future-dated events after C8.
* Generated: knowledge corpus (`scripts/build_app_knowledge.py`), console map if changed.

### 11.2 Handed to R21-REC (text in FIX's hand-off note)

* **CHANGELOG `[Unreleased]`**, Fixed: "On PostgreSQL, event investigations held back for
  budget room start again: the queue read no longer overflows a 32-bit integer." "A sender
  whose clock runs ahead no longer moves a feed's read position into the future and makes
  later events skip: each poll reads up to this server's present time, and such events wait
  for their time." "Logs, chat and investigation reads leave out ignored feeds natively, so a
  page is never emptied by muted events." "A rule filter matches a feed's own rule field on
  that feed's indices." "The update supervisor no longer prints a traceback when the backend
  hangs up." Added: "Test connection's Future-dated events check; Freshness now reads the
  newest event dated at or before now." "Health notes background steps that failed and were
  skipped." Contracts: `steps_skipped`, C24, the two insights keys.
* **What's new 0.2.2**, one highlight: title "Steadier collection"; body "Each poll now reads
  up to this server's present time, so a sender whose clock runs ahead can no longer make
  later events skip: events it dates in the future wait for their time, and Test connection
  counts them. On PostgreSQL, event investigations waiting for budget room start again.
  Health notes any background step that failed and was skipped." Figure: the Test connection
  data group with the Future-dated events row (REC's screenshot run; the Demo shows Pass).
* **Known limitations (0.2.2)**:
  * Polling trusts this server's clock: a server clock that runs behind delays every event by
    as much; keep time synchronisation on.
  * Rows and rule breakdowns (Split by rule, a rule sheet's top rules, chat's rule
    breakdowns) keep the rule the source's mapping gives, though a rule filter also matches a
    feed's own rule field (FIX-D11).
  * A read position an earlier version moved ahead is not rewound; polling resumes when the
    time passes it (FIX-D5).
  * Held-back counts are process memory, empty after a restart until the next count.
  * A carve-out pattern an index wildcard cannot express is dropped after the read, and counts
    may include it.
  * A feed rule scope whose pattern an index wildcard cannot express names its indices in the
    audited query text, which can then be cut at 4,000 characters.
  * A background step that fails on every attempt reads as a Health note, not a degraded
    verdict (FIX-D13).
  * A third-party pull connector keeps its own poll bound.
* **ROADMAP (Round 21 section)**: project union-read rows and rule breakdowns by the owning
  feed's mapping; a per-source "read this window again" action; attempt counts and a degraded
  Health reading for a step that fails on every attempt; a reading of this server's clock
  against its sources' clocks; render the record kind filter's indices by feed pattern in the
  audited query text (Round 20's `index_any` lists every index); HUC-17 per-host silence (B2);
  observed events in runbook AI prompts (B4); `event.code` in the global evidence fields (B6);
  hardened built-in runbook wording with version bumps and a measured replay (B7); an AD
  identity content pack (B9); mypy as a ratcheted lane (B10); a split backend lane (C1);
  Dependabot PRs with their guard edits (C2, needs the maintainer).
* **AGENTS.md**: layout lines for `engine/fail_open.py` and `connectors/future_dated.py`; the
  `engine/source_test` layout line "C1 to C18 and C21 to C23" becomes "C1 to C18 and C21 to
  C24" (the Round 19 summary lines that say 21 checks are history and stay); Health's
  catalogue 46 checks; `routes_health` and HANDOFF figures; the PostgreSQL lane module count.
* **Journal entry** (the builder's, appended by the orchestrator):

```
### YYYY-MM-DD HH:MMZ <separator> R21-FIX builder <separator> fork review fixes
- Context: Round 21 item 7; PLAN D19; SPEC R21-FIX.
- Did: A1 drain casts and PostgreSQL lane module; A2 poll bound, background held-back counts,
  C24, C8 freshness, C16; A3 mute on every read; A4 feed rule scopes; A5 updater disconnects;
  B3 fail-open counts and the steps_skipped note; B8 portability guard; README and API
  description.
- Tests: pytest N passed; PostgreSQL lane N passed; updater lane; Vitest N passed; gates.
- Status: done | in progress | blocked: why.
- Next: SRC part 2 adds the C24 row and shows held_back and cursor_ahead_seconds; UIL changes
  the Wizard strings.
```

(`<separator>` stands for the heading separator of the Journal format in AGENTS.md; every
sentence the builder writes avoids dashes.)

---

## 12. Build parts and gates

**Part 1: spine and lanes.** A1 (repositories, drain note), `engine/fail_open.py` with its
lazy imports, the PostgreSQL module and the moved test, `ci.yml`, A5 (`_json`,
`handle_error`) and its tests, B8 and its tests (with the one content fix).
Gates: `pytest -q` (proxy and AWS variables unset), ruff fatal (CI-pinned) over
`backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts`; the PostgreSQL
module against a local PostgreSQL 16 when one is available (record the count; CI is the
binding evidence); `python -m unittest discover -s updater/tests`; `check_ci_contract`;
`verdict-stability` lane.

**Part 2: reads.** A2 (querybuilder, registry, connector, the Demo connector's attribute,
insights, Test connection C8, C24 and C16, model pattern), A3, A4 (connector, grammar, the
three context builders, `_role_feed_indices`), conftest fixtures, every backend test of
section 10 for these items, body pins updated with FIX-D9 comments.
Gates: as part 1, plus a grep that no test widened the bound, and a seeded Demo turned on
with `COUNT_ON_POLL` on showing no held-back read.

**Part 3: surfaces and records.** B3's check (backend and Console), the Console types,
`npm run gen:types`, README, the API description and the receivers comment, the Help Center
pages and `docs/INGESTION.md`, the knowledge corpus and console map regenerated. Gates: the
full set of PLAN 5.10 that applies: `npm run build` (stamped entry recorded, 0 B over BASE's
figure), `npm run test:strict` with zero stderr, `npm run lint`, `npm run gates`,
`npm run check:types`, `npm run docs:check`, `scripts/check_docs.py`,
`scripts/build_app_knowledge.py --check`, `scripts/check_version.py`,
`scripts/build_release_notes.py --check`, `scripts/build_hunt_usecases.py --check`,
`check_ci_contract`; axe and the reduced-motion check on Settings, Health and a source's Test
connection tab in both themes; a walk of the seeded Demo confirming section 6. Not run: the
rollback lane (no storage or config change), `build_key_guides.py --check` and the selection
corpus gate (they arrive with KGD and RBS; run them if they exist on the base).

Each part ends with a hand-off note (`docs/research/2026-12-round21/fix/HANDOFF-part<N>.md`
in the package branch, no local paths) listing what shipped, test counts, any deviation from
this spec with its reason, and the Journal entry.

---

## 13. If the user answers the open questions

* **Question 1 (start the trial version by hand), either answer:** FIX is unchanged.
* **Question 2 (vendor logos and screenshots), either answer:** FIX is unchanged. If real
  screenshots are allowed in the Help Center, B8's content sets stay as they are (images and
  their alt texts are not scanned).
* **Question 3, if the user answers B (start a native pull connector):** the new connector
  must bound its poll reads at the read's start by this server's clock (FIX-D3), schedule
  held-back counts through `connectors/future_dated.py` (background, owned indices) and use
  `engine/fail_open.py` for its own fail-open reads; its spec cites 4.2. If A (presets only):
  nothing more; R21-SRC adds its preset sample lines to B8's `CONTENT_SETS` with documentation
  range addresses.
* **Question 4, if the user answers yes to the narrower "AI assists the run":** FIX is
  unchanged; that work is its own package after RBT and RBS. Its background lookups use
  `engine/fail_open.py` names for steps allowed to fail (adding them as 4.6.1 says), and B4
  (observed events in runbook AI prompts) becomes its prerequisite. If no: B1 and B4 stay in
  ROADMAP.

---

## 14. Hand-offs to other packages

### 14.1 R21-SRC part 2 (source page and Test panel)

* Owned by SRC part 2 (FIX-D19): in `webui/src/soc/sources/test/useSourceTestRun.ts`, the
  reserved row `{ id: 'C24', title: 'Future-dated events' }` right after C8 in
  `GROUP_CHECKS.data`, and in `webui/src/soc/sources/test/__tests__/TestPanel.test.tsx` the
  case "the data group reserves nine rows while it runs, C24 right after C8".
* Contract: `feeds[].held_back` and `feeds[].cursor_ahead_seconds` (4.2.5); C24, C8's
  `newest` (the newest event at or before the test's time) and C16's `cursor_ahead_seconds`
  and `until_millis` (4.2.6).
* Suggested words for the Overview feed rows (SRC decides layout and applies the loading
  rules): held back, "{n} events dated more than a minute ahead are held until their time;
  the latest is dated {time}." ("At least {n}" when `at_least`) with "Counted {relative
  time}." beside it; read position ahead, "The read position is {ahead} in the future." No
  sentence when the key is `null`.
* A C24 evidence view may list each feed's count and latest time; it must quote patterns as
  text.

### 14.2 R21-UIL (Wizard strings, `webui/src/soc/pages/Wizard.tsx`)

| Today | Replacement |
|---|---|
| "The source editor could not load. Reload the page to try again." | "The Add a source step could not load. Reload the page to try again." |
| "The source editor has unsaved work. Leaving this step will discard the draft." | "The source you are adding has unsaved changes. Leaving this step discards them." |
| `aria-label="Source editor"` | `aria-label="Add a source"` |
| "Loading the source editor" | "Loading the Add a source step" (subject to UIL's loading rules) |

The two Wizard tests that name these strings (`Wizard.round14.test.tsx`,
`Wizard.lazy-steps.round15.test.tsx`) change with them; the code comments at lines 70 and
104 say "the Add a source step".

### 14.3 R21-KGD and R21-RBS

* KGD part 2 edits `connectors/elastic.py` `help_code` after FIX merges; KGD's guide data
  (`backend/app/guides/keys/*.toml`) joins B8's `CONTENT_SETS` as a `strict` set.
* RBS's corpus (`engine/runbook_selection_eval/`) is a fixture outside B8's scope; any wording
  RBS ships in the runbook library is inside it.

### 14.4 R21-INT

Seams to review: the mute and scopes against the Logs explorer, chat log tools and Test
connection; the bound against the correlation window read and the drain; the background
count against shutdown, Demo Mode and a source deleted while a count runs; the Health note
against any fail-open name another package adds.

### 14.5 R21-REC

The records of 11.2. In AGENTS.md only the `engine/source_test` layout line changes its check
range; the Round 19 summary lines that say 21 checks describe that round and stay.

---

## 15. Verification log

### 15.1 Claims checked in the code at `dfbcd6bf`

| Claim | Where | Result |
|---|---|---|
| The drain casts `decided_at_ms` with `as_integer()` to `Integer` | `repositories.py` 456 (rank at 455) | Holds |
| `member_count` sort casts to `Integer` | `repositories.py` 201 | Holds |
| The drain swallows every exception and returns 0 | `poller_manager.py` 644 to 651 | Holds |
| `poll_query` has only a lower bound | `querybuilder.py` 51 to 116 | Holds |
| One function builds every frontier body | `elastic.py` `_collect_poll_hits` 1357 to 1391 | Holds (`poll_scan`, `poll_feed_scan`, `poll` all reach it) |
| A feed's frontier keeps only the hits it owns | `elastic.py` 1492, 1548 to 1556 | Holds (FIX-D6 counts owned indices only) |
| Turning Demo Mode on seeds through the Demo connector's poll read | `state.py` 1026 to 1043, `demo_event_activity.py` 156 to 168 | Holds (4.2.7; the Demo connector skips the count) |
| The Demo corpus is stamped before the Demo source's start | `demo_event_logs.py` 180 to 200, 374 to 421 | Holds |
| C8 takes the overall newest event and already warns about one in the future | `source_test.py` 2224 to 2255 | Holds; FIX reads freshness from events at or before now (FIX-D8) |
| The test's `now` is this server's clock | `source_test.py` 2036 | Holds (FIX-D4 copy) |
| `_log_filter_extra` mutes only `LogFilterQuery` | `elastic.py` 893 to 904 | Holds |
| The in-memory client's `wildcard` reads document fields, not `_index`; it answers `terms` on `_index` with `sum_other_doc_count` | `es/fake.py` 1259, 1720 to 1784 | Holds; `test_logs_rule_filter.py` 1049 has the `index_wildcards` fixture |
| The plain `rule` term and `rule_identity_clause` use source-level fields | `elastic.py` 1601, 1782, 326 | Holds |
| An agent read's audited text is cut at 4,000 characters; the KQL of a search names no time window | `connectors/base.py` 176, 303; `chat_tools/registry.py` 476; `elastic.py` 1667 to 1686 | Holds (FIX-D10 renders scopes by pattern) |
| `index_terms_kql` lists every index; the record kind filter uses it | `elastic.py` 273 to 278, 413 to 418 | Holds (a ROADMAP line for the kind filter) |
| `index_list_with_time(fresh_after_ms=)` reads the list again for a window ending after it | `log_explore.py` 438 to 447; `record_kind.py` 131 to 150; `log_rows.py` 682 to 688 | Holds (FIX-D10) |
| `_prepare_native` already files indices by feed | `log_explore.py` 494 to 512 | Holds (the explorer reuses its list) |
| `hunt_targets.compile_context` is synchronous; `prepare_native` is async and reads caps and kind indices | `hunt_targets.py` 247 to 318 | Holds (scopes read in `prepare_native`) |
| `cluster_for_case` re-reads member ids first and searches only as a fallback | `case_cluster.py` 202 to 229, 86 to 135 | Holds (correction 5) |
| The union read projects rows with source-level prefs | `elastic.py` 2519 | Holds (FIX-D11) |
| `_feed_for_read_index` maps backing indices to the stream's feed | `elastic.py` 747 | Holds |
| `runtime_health` imports only the standard library at load; `elastic.py` imports no `engine` module at load | `runtime_health.py` 34 to 56; `elastic.py` 775 to 778 | Holds (FIX-D13 import rule) |
| `runtime_health` already has a function named `fail_open` | `runtime_health.py` 1310 | Holds; FIX-D13 keeps it |
| Notes never change the Health verdict | `health_assess.py` 1214 to 1219 | Holds (FIX-D13) |
| The CI contract requires every `test_postgres_*` module in the acceptance step, and the step refuses any skip | `check_ci_contract.py` 51 to 58, 795; `ci.yml` 453 to 499 | Holds |
| `test_only_and_exclude_on_postgresql` is not in the lane; its helpers live in its module | `test_case_list_activity.py` 21 to 160, `ci.yml` 452 | Holds; it passes on PostgreSQL 16; FIX-D16 imports the helpers |
| A test module may import another's helpers | `tests/round19_trial_helpers.py` 21 | Holds |
| The Console saves the source and its secrets in one write | `webui/src/lib/api-sources.ts` 47 to 64, `webui/src/soc/sources/save.ts` 33 to 48 | Holds (4.8) |
| The navigation names Campaigns, Approvals and the Knowledge corpus | `webui/src/soc/registry.tsx` 297 to 356 | Holds (4.8) |
| The Test panel lists the server's rows once a group lands | `webui/src/soc/sources/test/TestPanel.tsx` 298 to 310 | Holds (FIX-D19) |
| The updater speaks HTTP/1.1; `socketserver` reports handler errors through `handle_error` | `updater/agentic_soc_updater/server.py` 79 to 86 | Holds (FIX-D12) |
| The Demo Elasticsearch source has no IGNORE feed and no per-feed rule field | `demo_elastic.py` 50, 51 | Holds |
| Health pins 45 checks in two tests | `test_health_assess.py` 226, `copy.contract.test.ts` | Holds |
| `docs/INGESTION.md` says 21 checks | line 124 | Holds (22 after FIX) |

### 15.2 A1 on PostgreSQL 16 (asyncpg), three cases with `decided_at_ms` near 1.77e12 and one `member_count` of 3,000,000,000

| Expression | Drain read | `member_count` sort |
|---|---|---|
| today: `as_integer()` cast to `Integer` | fails: asyncpg rejects the bound parameter (value out of int32 range) | fails: out of range for type integer |
| EXT: `as_integer()` cast to `BigInteger` | fails: out of range for type integer (server) | fails: out of range for type integer |
| FIX: `as_string()` cast to `BigInteger` | correct page, rank then newest; a case with no `routing` left out | correct order |
| `as_float()` cast to `BigInteger` | correct page | correct order |

(The missing-last order of a legacy row without `member_count` is pinned by the new lane
test; it was not part of this check.)

### 15.3 A2, A3, A4 with the in-memory client (today's code)

* A2: cursor one minute behind now, one event 30 seconds ago and one 2 hours ahead: the read
  takes both and the cursor moves 7,200 seconds ahead; an event dated 10 seconds ago and
  indexed afterwards is not read by the next poll.
* A3 (with the `_index` wildcard fixture): three muted events newest, one live event a minute
  older; a plain read of size 3 returns no rows and a total of 4; the `LogFilterQuery` read
  returns the live event and a total of 1.
* A4: a raw feed mapping `event.action` as its rule field; the poll records the event's rule
  as `logon-failed`; `rule_any` and the plain `rule` term on the union read return nothing,
  rendering `(event.module : "logon-failed" or rule.name : "logon-failed")`.

### 15.4 B8 over the shipped content (revision)

The rules of 4.7 were run over the 12 runbooks, the hunt library and 18 use cases, the 70
Markdown pages the corpus names (images removed), `aliases.json`, `console_map.json` and every
release notes file: one hit, the Promote example on `docs/analyst/daily-event-review.md`
line 321. Scanning the generated chunks instead is unreliable: five chunks of pages
`operations/upgrades.md`, `releases/0.2.1.md` and `intelligence/runbooks.md` hold an odd number
of inline backticks outside fences, because the chunker split a code span, so text after the
split would read as code. Scanning the pages without removing images adds two alt texts
(4.7), which the corpus never holds.

---

## 16. Critique resolutions

Answers to the critic's open-question replies: union over replacement (FIX-D10) kept, with the
sentence that the source's own rule field is still matched on every index; the projection
limitation kept and widened (item 19); no rewind kept (FIX-D5); Health carries only
`steps_skipped` (FIX-D13); the reserved Console row moves to SRC part 2 (item 18).

1. **Accepted.** The bound, C24 and C16 now name this server's clock: FIX-D3, FIX-D4 and
   FIX-D5, a "Whose clock" paragraph in 4.2.4, C24 and C16 copy naming both clocks with no
   asserted cause (7.2), `pull.md`, `troubleshooting.md`, What's new and a known limitation
   (11); test `test_c24_and_c16_name_both_clocks_in_their_advice` and
   `test_a_server_clock_behind_delays_but_never_skips`; a server clock reading is a ROADMAP line.
2. **Accepted.** The Demo seeds through the poll read once (verified, `state.py` 1026 to
   1043); `ElasticConnector.count_held_back` (default True) is set False by
   `DemoElasticSource`, checked first in `_schedule_held_back_count`; new 4.2.7, section 6
   reworded, `engine/demo_elastic.py` moved to owned files, test
   `test_turning_demo_on_runs_no_held_back_count` with `COUNT_ON_POLL` on.
3. **Accepted, refined.** Scopes render in KQL by the feed's pattern minus the patterns that
   win part of it (the carve-out rule, through the extracted `_winning_patterns`), with the
   data stream backing form when the scope holds backing indices; the body keeps the concrete
   `terms` (4.4, FIX-D10). One correction to the critique: a search's KQL carries no time
   window (it is recorded beside the text), so the 500-index test asserts the value, the mute
   and every other filter part. Patterns an index wildcard cannot express keep today's list
   form, a stated limitation.
4. **Accepted.** The README states the one write to `POST /api/sources`, adds Campaigns and
   Approvals and says the Knowledge corpus (4.8, verified against `api-sources.ts`, `save.ts`
   and `registry.tsx`); the `receivers/common.py` comment changes too; a README test checks the
   save sentence.
5. **Accepted.** `_rule_scopes_for` passes `fresh_after_ms=window_end_ms(query)` (the record
   kind filter's rule, LOGS-D27), the Logs explorer and hunts pass their window ends, the
   rollover limitation is dropped, and `test_an_index_created_after_the_list_was_read_is_scoped`
   is added. 9 states the cost honestly: a metadata call per rule-filtered read on such a source
   whose window ends after the cached list.
6. **Accepted.** Hunts read scopes in the async `prepare_native` and store them on
   `HuntSource`; the synchronous `compile_context` passes them. The Logs explorer builds scopes
   from its own `feed_indices` with `rule_scopes_from` (no second read). The chat `where`
   builder is already async. All three in 4.4, with tests.
7. **Accepted.** `_rule_term` uses only scopes whose `rule_field` differs, and a plain `rule`
   read asks `feed_rule_scopes(rule_field_only=True)`, so a feed overriding only the name field
   costs no read; test added.
8. **Accepted.** `future_dated_query` aggregates `terms` on `_index` (100 buckets, exact per
   bucket since a shard holds one index); `_counts_index` keeps the indices the feed owns (on
   the union read, those no IGNORE feed owns); `at_least` when `sum_other_doc_count` is above 0
   (FIX-D6, 4.2.1 to 4.2.3); tests for overlapping feeds with an IGNORE carve-out and for more
   than 100 indices.
9. **Accepted.** The count runs as a background task the poll never awaits, one in flight per
   source, through `future_dated.start`, `busy` and `settle` (4.2.2, 4.2.3); test
   `test_the_held_back_count_never_delays_the_poll` and `test_one_count_in_flight_per_source`.
10. **Accepted.** C8 reads freshness from a `present` filter aggregation (newest at or before
    the test's time) in the same profile request; its future branch goes; an all-future feed
    reads C8 `info` (FIX-D8, 4.2.6, 7.2); test `test_a_future_event_does_not_hide_stale_data`.
11. **Accepted.** The knowledge corpus is scanned at its source pages with image syntax removed
    (the build removes it; alt texts describe screenshots), the maps stay JSON scans, an
    unclosed backtick is prose, IPv6 ranges are added, and rule 3 wins over every `.example`
    allowance (4.7, FIX-D14). Rerun: one hit, the same Promote example (15.4). The critic
    counted four split chunks; counting backticks outside fences gives five on three pages,
    which only strengthens the point.
12. **Accepted.** The new lane module imports the helpers from `tests.test_case_list_activity`
    (an existing pattern), imports no `test_` name, and holds only PostgreSQL tests (FIX-D16,
    section 10).
13. **Accepted.** Lazy imports at the connector call sites and inside `runtime_health.collect()`
    and `reset()`; `fail_open` imports `runtime_health` at load (4.6.1, FIX-D13); two
    fresh-interpreter import tests.
14. **Accepted.** Correction 5 now says the rebuild re-reads member ids first and falls back to
    a plain search; #3 in section 5 says the same; test
    `test_a_raw_feed_rule_case_rebuilt_through_the_fallback_reads_its_events`.
15. **Accepted, second option.** PLAN 5.2 asks for one Health check, and each step keeps its
    0.2.1 behaviour when it fails, so FIX-D13 states that a step failing on every attempt reads
    as a note and never changes the verdict, `health-backup.md` says how to read a growing
    count, a known limitation records it, and attempt counts with a degraded reading are a
    ROADMAP item; test `test_steps_skipped_leaves_the_verdict_healthy` pins the choice.
16. **Accepted.** C24's sentences no longer repeat themselves; `ahead_text` rounds down, never
    below one minute, with the four boundaries pinned (7, 4.2.6, a copy test). C24's count is
    exact, so it never says "at least"; the insights hand-off keeps "At least" for the poll's
    bounded count.
17. **Accepted.** `UnixHTTPServer.handle_error` drops the three disconnect errors quietly and
    keeps the default for anything else (FIX-D12, 4.5); test
    `test_handle_error_drops_disconnects_and_keeps_others`.
18. **Accepted.** The reserved row and its Vitest case move to SRC part 2 (FIX-D19, 14.1),
    `useSourceTestRun.ts` leaves FIX's files, `docs/INGESTION.md` (22 checks) joins 2.1, and
    REC gets the one AGENTS.md layout line (the Round 19 summary lines stay as history, 14.5).
19. **Accepted.** FIX-D11, the `feeds-mapping.md` sentence and the known limitation now cover
    rule breakdowns: "Rows and rule breakdowns still use the rule the source's mapping gives."

# R21-FIX: independent critique of the SPEC

Critic's reading of `SPEC.md` against the worktree at `dfbcd6bf`, PLAN.md (2.7, 3, 5.2 to 5.11),
EXT.md and AGENTS.md. Paths are repository relative. Line numbers are those of `dfbcd6bf`.

## Verdict

The spec is sound in its core and can be built after the four major items below are fixed in the
text. I re-checked the main claims and they hold:

* A1: compiled in the worktree's environment, `cast(doc[path].as_string(), BigInteger)` gives
  `CAST(CAST((... #>> ...) AS VARCHAR) AS BIGINT)` on PostgreSQL and
  `CAST(JSON_EXTRACT(cases.doc, ?) AS BIGINT)` on SQLite, as FIX-D1 says. `routing.decided_at_ms` and
  `member_count` are `int` fields (`backend/app/models.py` 2176, 2211). No other SQL read casts an epoch
  value to `Integer` (`repositories.py` 1344 and 2188 are token sums and revisions).
* A2: `poll_query` has only a lower bound (`es/querybuilder.py` 51 to 116). Every frontier body is built
  in `_collect_poll_hits` (`connectors/elastic.py` 1357 to 1391), and the proof of no skip in 4.2.4 is
  correct for a zero skew. Zero skew is the strictly safe choice: any positive skew relies on the
  late-arrival window, which `late_arrival_query` turns off when the ledger is saturated or not
  initialised (`querybuilder.py` 132 to 140).
* A3: `_log_filter_extra` mutes only a `LogFilterQuery` (`elastic.py` 893 to 904). `es_query` reaches
  `connector.search` (`tools/es_query.py` 121), so investigations are covered too.
* B8: the four content sets hold exactly one private address in prose, the Promote example in
  `docs/analyst/daily-event-review.md` line 321, as the spec says.
* The PostgreSQL lane rule holds (`scripts/check_ci_contract.py` 51 to 58 and 795, `ci.yml` 453 to 499),
  and the lane refuses any skipped test (`ci.yml` 481 to 485).

## Answers to the writer's open questions

1. Union over exact replacement (FIX-D10): agree for this round. It loses no match that exists today.
   Say in `feeds-mapping.md` that matches on the source's own rule field remain on that feed's indices.
2. Source-level projection (FIX-D11): acceptable as a known limitation, but the limitation must also
   cover group-by on the rule (Split by rule, the rule sheet's top rules), which still reads the
   source-level field (see item 19).
3. No automatic rewind of a cursor already moved ahead: agree. Rewinding needs exclusion machinery that
   does not exist (`_cursor_key_exclusions` covers the boundary only, `querybuilder.py` 163 to 193).
   Fix the C16 cause sentence (item 1).
4. Health carries only `steps_skipped`: agree.
5. The C24 reserved row: move it to R21-SRC part 2 (item 18).

## Findings

### 1. major: the bound is this server's clock, but the copy and docs blame only the sender

**Evidence.** `_poll_until_ms()` is `to_millis(now_utc())` on the backend host (SPEC 4.2.3), and C24
compares with the same clock (`engine/source_test.py` 2036). FIX-D4 mentions only a clock stepping
backward. With zero skew, a backend clock that runs behind by d delays every correctly dated event by d,
and once d passes 60 seconds C24 reports most recent events as "dated more than a minute in the
future" with the remediation "Check the shipper's clock" (SPEC 7.2), which is the wrong advice. The C16
warning asserts a cause, "An event dated in the future moved it there before version 0.2.2", which is
false after a backend clock correction or a restored cursor store. The Help Center text (11.1) says
"Each poll reads up to the moment it starts" without naming whose clock. Nothing on Health watches the
server clock (`engine/runtime_health.py`, `engine/health_assess.py` have no such reading).

**Fix.** Name this server's clock everywhere the bound is described: `pull.md`, `troubleshooting.md`,
the What's new body and the known limitations ("Polling waits for this server's clock: a server clock
that runs behind delays every event by as much; keep time synchronisation on"). C24 remediation: "Check
the sender's clock and time zone, and this server's clock: local times labelled UTC look like this."
C16 warning: "The read position of {p} is {ahead} in the future, so polling waits until then. A sender
whose clock ran ahead, or this server's clock moving back, put it there." Add a copy test for both.

### 2. major: Demo Mode does run the poll path, so the held-back count runs in the Demo

**Evidence.** Turning Demo Mode on seeds Event activity through the Demo connector's own poll read:
`state.py` 1026 to 1043 calls `connector_reader`, which calls `poll_scan` or `poll_feed_scan`
(`engine/demo_event_activity.py` 156 to 168). Both reach `_collect_poll_hits`, so with
`COUNT_ON_POLL = True` in production `_count_future` sends an extra read to the in-memory client for each
Demo feed and records readings under `demo-elastic`; a failure there would count `future_count_read` and
show the Health note in the Demo. Section 6 says "Demo Mode never polls" and "no new note", and the
autouse fixture that turns `COUNT_ON_POLL` off (section 10) hides the path from every test.

**Fix.** Skip the count on a Demo connector (a connector attribute such as `count_held_back = False`
set where `DemoElasticSource` builds its connector, `engine/demo_elastic.py` near 319, checked first in
`_count_future`). Add `test_turning_demo_on_runs_no_held_back_count` with `COUNT_ON_POLL` on: no read
whose body is a `future_dated_query`, `future_dated.reading("demo-elastic", ...)` is None and every
`fail_open.totals()` value is 0. Reword section 6 to say the Demo seeds through the poll read once,
without a held-back count.

### 3. major: rendering every concrete index in the KQL cuts the audited query text

**Evidence.** SPEC 4.4 renders each scope as `index_terms_kql(list(scope.indices))`, which lists every
index name (`elastic.py` 273 to 278). The audited text of an agent read is cut at 4,000 characters
(`connectors/base.py` 176 and 303; `agents/chat_tools/registry.py` 476). A feed with daily indices or a
data stream with many backing indices passes that within a few hundred names, so the rule value, the
entity, the mute and the time part after the scope fall out of the `ES_QUERY` row, which then no longer
describes the read that ran (#2). The same string is the Copy query and Discover hand-off.

**Fix.** Keep concrete `terms` on `_index` in the body only, and render each scope in the KQL by its
feed pattern with the existing `_index_wildcard` text (`elastic.py` 383 to 386), for example
`(_index : logs-raw* and event.action : "v")`, stating in 4.4 that the rendering names the feed's
pattern. Add `test_a_scope_with_many_indices_keeps_the_audited_text_whole` (500 concrete indices: the
audited text keeps the value, the mute and the window and stays under the limit).

### 4. major: the README rewrite states a save path the Console no longer uses

**Evidence.** SPEC 4.8 says the sources step saves "secrets to `POST /api/sources/{id}/secrets`, the rest
to `POST /api/sources`". Since Round 19 the Add a source flow saves the source and its secrets in one
audited write through `POST /api/sources` (`webui/src/lib/api-sources.ts` 47 to 64, `saveSourceAtomic`;
`webui/src/soc/sources/save.ts` 33 to 48). A6 exists to remove stale README claims, so this one would
ship verbatim. The page list also omits Campaigns and Approvals and calls the Knowledge corpus page
"Knowledge" (`webui/src/soc/registry.tsx` 297 to 345 and 356).

**Fix.** "then save (the source and its secret values in one write to `POST /api/sources`; secrets are
never echoed back)". Add Campaigns and Approvals, and write "Knowledge corpus". Optionally drop the stale
`SourceEditor` comment in `backend/app/connectors/receivers/common.py` line 38 in the same change.

### 5. minor: the index list freshness rule already exists; use it instead of a known limitation

**Evidence.** `log_explore.index_list_with_time(..., fresh_after_ms=)` re-reads the cached list when it
was fetched before the read window's end, precisely so an index created by a rollover is not missed
(`engine/log_explore.py` 438 to 447, used by `engine/record_kind.py` 131 to 150). SPEC 4.4 calls it
without that argument, and 11.2 lists "a newly rolled-over index is matched ... within a minute" as a
limitation.

**Fix.** `_rule_scopes_for(prefs, query)` has the query window; pass
`fresh_after_ms=min(window end, now)` to `feed_rule_scopes`, drop the limitation and add
`test_an_index_created_after_the_list_was_read_is_scoped`.

### 6. minor: two of the three grammar context builders cannot take the change as written

**Evidence.** `engine/hunt_targets.py` `compile_context` (305 to 318) is synchronous and holds neither
the connector nor the parsed query, so "pass `rule_scopes=(await conn.feed_rule_scopes(base_prefs) or
())` ... near line 316" cannot be done there. `log_explore._prepare_native` already computes
`feed_indices` per feed through `_role_feed_indices` when `need_indices` is set (`log_explore.py` 494 to
512), so a second index read is avoidable there.

**Fix.** In hunts, compute the scopes in the async source preparation beside `source.caps` and
`source.kind_indices` (`hunt_targets.py` 262 to 273), store them on `HuntSource` and pass them in
`compile_context`. In the Logs explorer, set `need_indices` when the query names `@rule` and build the
scopes from `feed_indices`. State both in 4.4.

### 7. minor: the plain `rule` term picks up scopes that add nothing

**Evidence.** `FeedRuleScope` exists when either the rule field or the rule name field differs (FIX-D10),
but `_rule_term` adds only `scope.rule_field` (SPEC 4.4). A feed that overrides only the rule name field
then adds a clause identical to the source-level term and costs an index list read on every plain rule
read.

**Fix.** In `_rule_term` use only scopes whose `rule_field` differs from `prefs.rule_field`, and skip the
index read when none does. Test: a feed overriding only the rule name field leaves the plain term body
byte-identical and makes no `field_caps_logs` call.

### 8. minor: the held-back count ignores feed ownership

**Evidence.** A broad feed's frontier read keeps only hits it owns (`elastic.py` 1492 and 1548), but
`future_dated_query` plus `_apply_feed_query` (SPEC 4.2.1, 4.2.3) counts every future event under the
feed's pattern, including those in a narrower feed's indices and in IGNORE carve-outs. The same event is
then counted under two feeds, and a muted feed's events appear as held back.

**Fix.** Add a `terms` aggregation on `_index` (size 100) to the count, sum only the indices
`_owns_index(feed, index)` accepts, and mark `at_least` when the aggregation's other-doc count is above
0. Test with an overlapping IGNORE feed.

### 9. minor: the count sits on the poll's hot path

**Evidence.** `_count_future` is awaited inside `_collect_poll_hits` before the hits are returned
(SPEC 4.2.3 step 3). After a restart every feed is due at once (`due` is true for a key never attempted),
so a slow cluster can add up to 5 seconds per feed to the first tick, and the correlation window read
(`engine/poller.py` 702) also passes through the same function.

**Fix.** Run the count after the tick's own processing or as a background task with one task per source
at a time, keeping the 5 second bound, and say so in 4.2.3. Test with a delayed fake client that the
poll's events are returned without waiting for the count.

### 10. minor: C8 as `info` hides how fresh the present data is

**Evidence.** C8 takes the newest event overall (`source_test.py` 2224 to 2255). With one future-dated
event, C8 now reads an `info` about the future and no longer reports that the feed's real data may be
hours old.

**Fix.** Compute C8's freshness from the newest event at or before `now` (a `max` inside a filter
aggregation `lte now` in the same profile request) and leave the future part to C24. Test: a feed with
one future event and nothing in the last 6 hours reads C8 warn and C24 warn.

### 11. minor: the B8 code rule cannot work on corpus chunks

**Evidence.** The knowledge set is checked per JSON string, with "inside inline code (backticks, which
may span lines)" decided by parity. Four chunks in `backend/app/knowledge/app_docs.json` already hold an
odd number of inline backticks because the chunker split a code span (pages `operations/upgrades.md` and
`releases/0.2.1.md`), so text after the split reads as code. A failure would also point at the
generated JSON, not the page to fix. IPv6 literals are not covered, and rule 3 (`lumenpay` forbidden)
conflicts with rule 4 for an address under `lumenpay.example`.

**Fix.** Scan the Markdown pages the corpus is built from (the `pages` list of the corpus, mapped to
`docs/`), so code spans and fences are whole and the failure names the page; keep the JSON scan only for
`aliases.json` and `console_map.json`. Treat an unclosed backtick as prose. Add IPv6: `2001:db8::/32`
allowed, `fc00::/7` and `fe80::/10` treated as private and link-local. State that rule 3 wins over rule 4.

### 12. minor: "moved unchanged" does not say where the moved test's helpers come from

**Evidence.** `test_only_and_exclude_on_postgresql` uses `_case`, `_corpus`, `EXPECTED_ONLY`,
`LEGACY_CANDIDATE` and `_postgres_url` from `backend/tests/test_case_list_activity.py` (21 to 120).

**Fix.** Say the new module imports them from `tests.test_case_list_activity` (or move them to a small
shared helper module) and that every test in the new module must execute on PostgreSQL, since the lane
refuses a skip (`ci.yml` 481 to 485).

### 13. minor: `engine/fail_open.py` import direction and a cycle

**Evidence.** Connectors import `engine` modules lazily by convention (`elastic.py` 775 to 778). SPEC
4.6.1 invites module-level imports from connectors and stores. `runtime_health.reset()` calling
`fail_open.reset()` while `fail_open` imports `runtime_health` at module level is a cycle unless one side
imports lazily.

**Fix.** Specify lazy imports at the connector and store call sites and inside `runtime_health.reset()`,
or keep the counters in `runtime_health` and make `fail_open` a thin facade. Add both to 4.6.1.

### 14. minor: correction 5 overstates the drain's exposure

**Evidence.** `cluster_for_case` re-reads the member events by id first (`engine/case_cluster.py` 203 to
218); the plain `StructuredQuery` search is only the fallback (220 to 229, `entity_events_widening`
86 to 135).

**Fix.** Say "falls back to a plain `StructuredQuery`" so reviewers test the fallback, and add a test that
a raw-feed rule case rebuilt through the fallback reads its events.

### 15. minor: a step that fails on every attempt is still only a note

**Evidence.** `steps_skipped` is a `note` (SPEC 4.6.2). The A1 defect failed on every tick; under B3 it
would read as a note beside "Demo is on" and "Polling is off".

**Fix.** Either count attempts beside failures for each name and hold a `degraded` reading when a step
failed on every attempt in the last 15 minutes, or state the choice in FIX-D13 and in `health-backup.md`.

### 16. minor: C24 copy and rounding

**Evidence.** "1 event in {p} is dated more than a minute in the future, 3 hours ahead" says the same
thing twice; the rounding of `{ahead}` is not given (SPEC 7.2).

**Fix.** "1 event in {p} is dated 3 hours in the future. Polling reads it once that time arrives." and
"{n} events in {p} are dated in the future; the latest is 3 hours ahead." Round down, never below
"1 minute". Pin the boundaries (59 minutes, 1 hour, 47 hours, 2 days) in the copy test.

### 17. minor: the updater has a second traceback path

**Evidence.** The handler speaks HTTP/1.1 (`updater/agentic_soc_updater/server.py` 86), so the next
request line is read on a kept-alive socket; a reset there propagates from `handle_one_request` to
`socketserver`'s `handle_error`, which prints a traceback, outside `_json`.

**Fix.** Also override `UnixHTTPServer.handle_error` to drop the three disconnect errors quietly and
keep the default for anything else, or say in FIX-D12 that only the reply path is covered. Add a case to
`DisconnectTests`.

### 18. minor: file ownership and stale counts

**Evidence.** PLAN 5.3 gives `webui/src/soc/sources/**` to R21-SRC part 2. Once a group lands, its rows
come from the server's answer (`webui/src/soc/sources/test/TestPanel.tsx` 298 to 310), so C24 shows
without the reserved row. `TestPanel.test.tsx` (section 10) also sits in SRC's folder and is missing from
2.1. `docs/INGESTION.md` line 124 still says 21 checks.

**Fix.** Move the reserved row and its Vitest case to R21-SRC part 2 (14.1 already hands SRC the
contract). Add `docs/INGESTION.md` to 2.1 (22 checks) and hand REC the two AGENTS.md lines that say 21.

### 19. minor: the known limitation for FIX-D11 is too narrow

**Evidence.** Group-by on the rule (Split by rule in Logs, the rule sheet's top rules, chat's rule
breakdowns) uses the source-level rule field, so raw-feed events group under their module value, not
their recorded rule. Only the Rule column is named (FIX-D11, 11.2).

**Fix.** Extend the limitation and the `feeds-mapping.md` sentence: "Rows and rule breakdowns still use
the rule the source's mapping gives."

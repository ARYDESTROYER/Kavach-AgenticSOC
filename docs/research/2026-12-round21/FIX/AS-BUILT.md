# R21-FIX: as built

Package R21-FIX, built on branch `r21/fix` from the Round 21 base `05583ede` in three parts,
one commit each, following `SPEC.md` with the resolutions of `CRITIQUE.md` (SPEC section 16)
and `../SIGNOFF.md` (S1, S7, S18). This note replaces the per-part hand-off notes SPEC section
12 names: it records what shipped, the deviations with their reasons, the measurements, and
what later packages and R21-REC take from here.

| Part | Commit | Scope |
|---|---|---|
| 1 | `3d8f8e47` | A1 drain casts, `engine/fail_open.py`, the PostgreSQL lane module, `ci.yml`, A5 updater disconnects, B8 portability guard and its one content fix |
| 2 | `cb721bec` | A2 poll bound and background held-back counts, Test connection C8, C24 and C16, source insights keys, A3 mute on every read, A4 feed rule scopes |
| 3 | `74ebaae1` | B3 Health note `steps_skipped` (backend and Console), Console types, generated API types, README, the API description and receivers comment, Help Center pages, knowledge corpus |

The spine is untouched: `git diff 92ace0fe -- backend/app/engine/case_manager.py
backend/app/engine/risk.py backend/app/engine/signatures.py` is empty (#3).

## 1. What shipped

### A1: the event-born deferred drain on PostgreSQL

* `stores/sql/repositories.py`: `_json_bigint(doc, path)` reads a JSON number as text and
  casts it once to `BIGINT`. `list_event_deferred_candidates` reads `routing.decided_at_ms`
  through it, and the `member_count` sort uses it too, so neither overflows a 32-bit integer
  on PostgreSQL with asyncpg. SQLite reads the same values as before.
* `engine/poller_manager.py`: a failed drain read notes `event_drain_read` (B3) beside the
  existing log line.
* `tests/test_postgres_case_json_casts.py` (new, 4 tests, PostgreSQL only) holds the drain
  read with `decided_at_ms` near 1.77e12, the `member_count` sort with a value of three
  billion and a legacy row without it, and the PostgreSQL `only` and `exclude` test moved
  from `test_case_list_activity.py`. It imports its helpers from
  `tests.test_case_list_activity` and no `test_` name (FIX-D16). It joins
  `ACCEPTANCE_MODULES` in `.github/workflows/ci.yml`, so the PostgreSQL lane runs it.
* `tests/test_sql_epoch_casts.py` (new, 4 tests) pins the compiled SQL on both dialects.

### A2: polls bounded at their start time

* `es/querybuilder.py`: `poll_query(..., until_millis=None)` adds an `lte` range at the
  bound; `future_dated_query(prefs, after_millis)` is the background count (size 0, a five
  second timeout, `terms` on `_index` with 100 buckets and a `max` of the time field).
* `connectors/future_dated.py` (new, standard library only): the process memory registry of
  held-back readings per source and feed (`due`, `mark_attempt`, `busy`, `start`, `record`,
  `reading`, `settle`, `reset`, and since the review `cancel` and `cancel_and_wait`), at most
  one count every five minutes per feed and one in flight per source, capped at 1,000 entries.
  A poller rebuilt after a source edit or removal cancels the counts in flight before it closes
  its clients, and a poller stopped at shutdown also waits for them (review FIX-R2), so neither
  reads as a skipped step.
* `connectors/elastic.py`: `_poll_until_ms()` is this server's clock at the read's start and
  the frontier body is bounded at it (FIX-D3). After a poll that was not truncated, the
  connector schedules the held-back count in the background (never awaited by the poll) on
  the indices the feed owns, with `at_least` when buckets overflow (FIX-D6). A failed or
  timed-out count notes `future_count_read`. `ElasticConnector.count_held_back` (default on)
  is turned off by the Demo's Elasticsearch source (`engine/demo_elastic.py`).
* `engine/source_insights.py`: each feed row gains `held_back` (`count`, `at_least`,
  `latest_at`, `checked_at`, or `null`) and `cursor_ahead_seconds` (or `null`); the Demo's rows
  read `null` for both.
* `engine/source_test.py`, `models_sources.py`: **C24 Future-dated events** in the data
  group right after C8; C8 reads freshness from a `present` filter aggregation (the newest
  event at or before the test's time), and a feed whose events are all in the future reads
  C8 `info` pointing at C24; C16's poll preview is bounded like the poll and warns when a
  read position is ahead (`until_millis` and `cursor_ahead_seconds` on its rows). The check
  id pattern accepts C24. No new request: C24 is two filter aggregations in the existing
  profile body. `ahead_text` rounds down, never below one minute.

### A3: the carve-out mute on every read

`_log_filter_extra` now adds the ignored feeds' `must_not` on `_index` to every query type,
not only filtered reads, so a page of Logs, chat or investigation rows is never emptied by
muted events. `_winning_patterns` is extracted from `carve_out_clauses` and shared with A4.

### A4: a feed's own rule fields in rule filters

`FeedRuleScope` matches a feed's own rule (and rule name) field on that feed's concrete
indices (`terms` on `_index`), in union with the source's own rule field on every index
(FIX-D10). The KQL rendering names the feed's pattern minus the patterns that win part of it,
with the data stream backing form when the scope holds backing indices. Scopes are built
once per read: `feed_rule_scopes` (one cached index list, read again when the read's window
ends after it was fetched), `rule_scopes_from` for callers that already hold the list (the
Logs explorer's `_prepare_native`), the chat `where` builder in `agents/chat_tools/logs.py`,
and hunts (`HuntSource.rule_scopes`, read in the async `prepare_native`, passed by the
synchronous `compile_context`). `filter_grammar.CompileContext.rule_scopes` carries them to
`@rule`. A plain `rule` read on a source whose feeds override only the rule name field reads
nothing (`rule_field_only`). An index list that cannot be read notes `rule_scope_read` and
the filter matches as in 0.2.1.

Every reader that re-checks a native rule read's rows in Python reads the same fields (review
FIX-R1): `engine/log_rows.feed_rule_fields` gives `event_rule_identities` the rule fields of the
overriding feed an event's index belongs to, and `pull_filtered_reader` (`GET /api/logs?rule=`,
chat's fan-out reads), the Demo's native filtered read, the rule sheet's sample and fallback
reads (`api/routes_rule_summary.py`) and chat's `_rule_rechecked` (`search_logs` on one source)
pass it, so the rows, their exact total and the rule sheet's count agree. A feed whose rule
fields add no field the source does not already match on every index is not an override (review
FIX-R3): no index list is read and the body is unchanged.

### A5: the updater's reply to a client that hung up

`updater/agentic_soc_updater/server.py`: `Handler._json` closes the connection quietly on
`BrokenPipeError`, `ConnectionResetError` or `ConnectionAbortedError`, and
`UnixHTTPServer.handle_error` drops those three without a traceback and keeps the default
for anything else (FIX-D12). Five tests in `updater/tests/test_updater.py`.

### B3: named fail-open counts and the Health note

* `engine/fail_open.py` (new): the closed catalogue `event_drain_read`, `future_count_read`
  and `rule_scope_read` with their labels, counted per minute on
  `runtime_health.MinuteCounters`; `note`, `totals(minutes=60)`, `reset`. Call sites import
  it lazily; `runtime_health.collect()` reads the totals and `reset()` clears them.
* `engine/health_assess.py`, `models_health.py`: the 46th check, `steps_skipped`, a note in
  the background group with the SPEC 7.1 words. It never changes the verdict (S1, FIX-D13).
  Every check title groups its count ("1,214") as the Console does (review FIX-X3).
* Console: `lib/types-health.ts` gains the id; `soc/health/copy.ts` exports `STEP_LABELS`
  and the title and detail; `copy.contract.test.ts` pins the labels to the server's
  `CHECK_ARGS` and to `fail_open.py`'s `LABELS`; `copy.steps.test.ts` (new) pins the words.
  The copy lives in the lazy Health chunk.

### B8: the portability guard

`tests/test_shipped_content_portable.py` (new, 31 tests) scans the shipped content sets
(built-in runbooks and hunts strictly; the Help Center pages, the knowledge maps and the
release notes, where a private address is allowed only inside code) for IP literals outside
the documentation ranges, internal host names, the Demo organisation's name and e-mail
addresses outside the example domains. A hit is fixed in the content, never allowlisted.
Its one hit was the Promote example in `docs/analyst/daily-event-review.md`, a private
address in prose that now comes from the documentation range; the knowledge corpus was
regenerated with it.

### A6: README and API description

`webui/README.md` "What's here" describes the Console as it is today (SPEC 4.8), the
docstring of the deprecated `POST /api/connectors/test` names Test connection's route, and the
`receivers/common.py` comment names the Add a source flow. `tests/test_webui_readme.py` (new,
2 tests) checks the save sentence.

### Docs

`docs/operations/health-backup.md`, `docs/reference/api.md`, `docs/INGESTION.md`,
`docs/sources/pull.md`, `docs/sources/feeds-mapping.md`, `docs/analyst/logs-search.md`,
`docs/operations/troubleshooting.md` (two new sections), `docs/USAGE.md` and
`docs/TROUBLESHOOTING.md` carry the SPEC 11.1 text. `webui/openapi.json` and
`webui/src/lib/api-types.gen.ts` are regenerated; `webui/src/lib/types-sources.ts` gains the
two optional insights keys. The knowledge corpus is regenerated (1,494 chunks); the console
map is unchanged.

## 2. Deviations from the SPEC

1. **One as-built note** in `FIX/AS-BUILT.md` instead of `fix/HANDOFF-part<N>.md` per part,
   as the build task asked; each part's commit message states its scope.
2. **A4 winners filtered by overlap.** `rule_scopes_from` keeps a winning pattern in a
   scope's KQL only when it can overlap the feed's pattern (`_may_overlap`, a literal prefix
   test). Without it an unrelated pattern (another feed's) was rendered as subtracted from a
   feed it cannot touch. The carve-out clause itself is unchanged.
3. **A4 rule name field dropped when it adds nothing.** A scope's `rule_name_field` is left
   out when it equals the feed's own rule field or the source's rule or rule name field, so
   no clause repeats a field already matched.
4. **README kept one Round 15 sentence.** `test_docs_round15_records.py` pins "Without a key
   the default models can call, the AI agent investigates nothing: new cases wait for a
   person as Needs human review." It stays beside the SPEC 4.8 text, which is otherwise
   verbatim.
5. **The whole backend suite was not run** (the build task and the sign-off's process leave
   it to the merge step). Broad related sets ran instead (section 3). The poll bound made
   one existing test read an event dated after the present:
   `test_cursor_poller.py::test_no_event_skipped_after_first_poll` now freezes the bound with
   the new `freeze_poll_until` fixture (FIX-D9). If the merged suite finds another test that
   indexes events after the real present and polls them, the same fixture is the fix.
6. **Test-only helpers moved to `conftest.py`:** `index_wildcards` (from
   `test_logs_rule_filter.py`), `freeze_poll_until`, and an autouse fixture that resets
   `fail_open` and `future_dated` and turns `COUNT_ON_POLL` off unless a test turns it on.
7. **The legacy route docstring** wraps over two lines to stay inside the line length.
8. **Gates not run here:** axe and the reduced-motion check, the walk of the seeded Demo,
   `npm run test:strict` over the whole suite, `npm run lint` over the whole tree, and
   `npm run gates`. FIX adds no interactive element, token, colour or component; the Health
   note renders in the existing Notes list, and the C24 row and held-back words are drawn by
   SRC part 2. The Demo's behaviour is pinned by `test_turning_demo_on_runs_no_held_back_count`
   (with `COUNT_ON_POLL` on) and the Demo Test connection pin (`"C24": "pass"`). The whole
   Console suite runs once on the merged wave.

## 3. Measurements and tests

* **Entry chunk:** stamped `npm run build` (version 0.2.2, Testing, the part 2 SHA, 3,828
  modules, no warnings): **318,059 B**, equal to the R21-BASE figure (0 B change, budget
  318,986 B). `bundle-first-paint` with `REQUIRE_DIST_BUILD=1`: 34 of 34 passed.
* **Backend, every FIX test file on the final tree** (18 files): 691 passed, 4 skipped (the
  PostgreSQL module without a database). New files: `test_postgres_case_json_casts.py` 4,
  `test_sql_epoch_casts.py` 4, `test_fail_open.py` 7, `test_shipped_content_portable.py` 31,
  `test_poll_future_dated.py` 21, `test_source_insights_held_back.py` 4,
  `test_rule_filter_feed_fields.py` 23, `test_webui_readme.py` 2; changed:
  `test_logs_rule_filter.py`, `test_source_test_checks.py` (12 new), `test_source_test_route.py`,
  `test_cursor_poller.py`, `test_case_list_activity.py`, `test_health_assess.py`,
  `test_runtime_health.py`, `test_routes_health.py`.
* **PostgreSQL lane module** on a local PostgreSQL 16 with asyncpg: 4 passed on the final
  tree; with the old casts the drain and sort tests fail with the 32-bit overflow. CI's
  PostgreSQL lane is the binding evidence.
* **Broad related sets** (the read paths, polling, Demo, Health): part 1, 379 passed; part 2,
  128 files with 2,854 passed and 2 skipped, and a second set of 886 passed.
* **Updater lane** (`python -m unittest discover -s tests`): 109 tests OK.
* **Ruff fatal** (CI-pinned 0.12.5, `E9,F63,F7,F82` over `backend/app`, `backend/tests`,
  `updater/agentic_soc_updater`, `scripts`): all checks passed.
* **Console:** `tsc --noEmit` clean; eslint on the changed files 0 errors, 0 warnings;
  `npm run gen:types` then `npm run check:types` without drift; Vitest over the Health
  folder, the console map contract and the sources folder all pass (two cases,
  `HealthSection.review` and one Add a source flow case, failed once under machine load and
  passed when run alone).
* **Docs and records gates:** `npm run docs:check`, `scripts/check_docs.py` (99 pages),
  `scripts/build_app_knowledge.py --check` (1,494 chunks), `scripts/check_version.py`
  (0.2.2, documentation line 0.2), `scripts/build_release_notes.py --check`,
  `scripts/build_hunt_usecases.py --check` (18), `check_ci_contract`: all pass.
* **Test connection's data group layout** (review FIX-X9, the seeded Demo): the group reserves
  8 rows while it runs and draws 9 when it answers; the layout shift measured 0.018 at 1440 px
  and 0 at 390 px, after the input window and under the 0.1 budget. SRC part 2's reserved C24 row
  takes it to 0 (FIX-D19).
* **Dash check** over every added line against `05583ede`: none. No address, port, local
  path or credential is added outside the documentation ranges the guard allows.

## 4. Hand-offs

### R21-SRC part 2

* The reserved row `{ id: 'C24', title: 'Future-dated events' }` right after C8 in
  `GROUP_CHECKS.data` of `webui/src/soc/sources/test/useSourceTestRun.ts`, and the
  `TestPanel.test.tsx` case "the data group reserves nine rows while it runs, C24 right after
  C8" (FIX-D19). Until then the panel shows C24 when the data group answers.
* Contract: `feeds[].held_back` (`count`, `at_least`, `latest_at`, `checked_at`) and
  `feeds[].cursor_ahead_seconds` on `GET /api/sources/{id}/insights`, both `null` when there
  is nothing to say (always in the Demo); C24's results; C8's `newest` now the newest event at
  or before the test's time; C16 rows' `until_millis` and `cursor_ahead_seconds`. The types
  are in `webui/src/lib/types-sources.ts` and the generated API types.
* Suggested words (SPEC 14.1): held back, "{n} events dated more than a minute ahead are held
  until their time; the latest is dated {time}." ("At least {n}" when `at_least`) with
  "Counted {relative time}."; read position ahead, "The read position is {ahead} in the
  future." No sentence when the key is `null`.
* **A C24 evidence view is required, not optional** (review FIX-X1). Until it lands the expanded
  C24 row shows the raw keys "Future total" and "Slack seconds", and the generic view drops the
  per-feed list. Add `case 'C24'` to `CheckEvidence` in `webui/src/soc/sources/test/evidence.tsx`:
  an `EvidenceTable` captioned "Events dated more than a minute ahead, per feed" with the columns
  Feed (`feed_id`, or "All data"), Events (`future`) and Latest (`t.dayTime(latest)`, or "none");
  add `slack_seconds` to `HIDDEN_KEYS` (the sentence already says "more than a minute") and the
  `EVIDENCE_LABELS` entry `future_total: 'Events dated in the future'`, which a stored report's
  metrics also use. Patterns are quoted as text.
* **C16's evidence uses the check's own words** (review FIX-X2): `C16View` reads ", read position
  {time}" instead of ", cursor {time}", and shows a row's `cursor_ahead_seconds` as "{ahead} in
  the future" when present, rounded as the server's `ahead_text` rounds (down, never below one
  minute).
* **Focus after Re-run this check** (review FIX-X7, before FIX): activating it from the keyboard
  leaves focus on the document body on every row, C8 and C24 included. When the re-run lands,
  return focus to the row's toggle button (a ref focused once `rerunning` drops the id), or keep
  the Re-run button mounted and disabled while it runs.
* **Focused rows under the sticky toolbar** (review FIX-X8, before FIX): at phone width the
  sticky Test toolbar (about 210 px) covers a focused row scrolled into view (WCAG 2.4.11). Give
  check rows a `scroll-margin-top` equal to the toolbar's height, or set `scroll-padding-top` on
  the scroll container.

### R21-UIL

The four Wizard strings of SPEC 14.2 in `webui/src/soc/pages/Wizard.tsx` (the source editor
wording becomes the Add a source step) and the two Wizard tests that name them. FIX did not
touch the Wizard.

### R21-KGD and R21-RBS

* KGD's guide data, `docs/guides/keys/*.toml` (S7), joins `CONTENT_SETS` in
  `backend/tests/test_shipped_content_portable.py` as a `strict` set when it lands. KGD part 1
  edits the `elastic.py` manifest after FIX merges.
* RBS's corpus is a fixture outside B8's scope; any wording RBS ships in the runbook library
  is inside it.
* A later package that adds a step allowed to fail adds its name and label to
  `engine/fail_open.py` `LABELS`, `health_assess.STEP_LABELS` and `CHECK_ARGS`, and the
  Console's `STEP_LABELS` in `soc/health/copy.ts`; the contract test fails until all four
  agree.

### R21-INT

Seams to review (SPEC 14.4): the mute and the rule scopes against the Logs explorer, chat
log tools and Test connection; the poll bound against the correlation window read and the
drain; the background count against Demo Mode (a rebuild after a source change and the
poller's stop now cancel the counts in flight, review FIX-R2); the Health note against any
fail-open name another package adds. In the merged backend suite, watch for tests that index
events after the real present and poll them (deviation 5).

### R21-REC

* **CHANGELOG `[Unreleased]`**, Fixed: "On PostgreSQL, event investigations held back for
  budget room start again: the queue read no longer overflows a 32-bit integer." "A sender
  whose clock runs ahead no longer moves a feed's read position into the future and makes
  later events skip: each poll reads up to this server's present time, and such events wait
  for their time." "Logs, chat and investigation reads leave out ignored feeds natively, so a
  page is never emptied by muted events." "A rule filter matches a feed's own rule field on
  that feed's indices." "The update supervisor no longer prints a traceback when the backend
  hangs up." Added: "Test connection's Future-dated events check; Freshness now reads the
  newest event dated at or before now." "Health notes background steps that failed and were
  skipped." Contracts: `steps_skipped`, C24, the two insights keys. Credit: the PostgreSQL
  integer overflow in the event-born deferred drain was first reported in the Journal of the
  Nexus6926/Kavach-AgenticSOC fork.
* **What's new 0.2.2**, one highlight: title "Steadier collection"; body "Each poll now reads
  up to this server's present time, so a sender whose clock runs ahead can no longer make
  later events skip: events it dates in the future wait for their time, and Test connection
  counts them. On PostgreSQL, event investigations waiting for budget room start again.
  Health notes any background step that failed and was skipped." Figure: the Test connection
  data group with the Future-dated events row (the Demo shows Pass), taken after SRC part 2 has
  added both the reserved row and the C24 evidence view (review FIX-X1).
* **Help Center:** written by FIX (section 1, Docs). REC only regenerates what its own
  changes need.
* **Known limitations (0.2.2):** polling trusts this server's clock, so a server clock that
  runs behind delays every event by as much (keep time synchronisation on); rows and rule
  breakdowns keep the rule the source's mapping gives, though a rule filter also matches a
  feed's own rule field (FIX-D11); a read position an earlier version moved ahead is not
  rewound, and polling resumes when the time passes it (FIX-D5); held-back counts are process
  memory, empty after a restart until the next count; a carve-out pattern an index wildcard
  cannot express is dropped after the read, and counts may include it; a feed rule scope
  whose pattern an index wildcard cannot express names its indices in the audited query
  text, which can then be cut at 4,000 characters; a background step that fails on every
  attempt reads as a Health note, not a degraded verdict (FIX-D13), so while the note is
  held the verdict still reads "Every check passed" and the Background work tile reads OK
  above it (review FIX-X6; the `jobs_failed` note behaves the same); a third-party pull
  connector keeps its own poll bound.
* **ROADMAP (Round 21 section):** project union-read rows and rule breakdowns by the owning
  feed's mapping; a per-source "read this window again" action; attempt counts and a degraded
  Health reading for a step that fails on every attempt; a reading of this server's clock
  against its sources' clocks; render the record kind filter's indices by feed pattern in the
  audited query text; HUC-17 per-host silence (B2); observed events in runbook AI prompts
  (B4); `event.code` in the global evidence fields (B6); hardened built-in runbook wording
  with version bumps and a measured replay (B7); an AD identity content pack (B9); mypy as a
  ratcheted lane (B10); a split backend lane (C1); Dependabot PRs with their guard edits (C2,
  needs the maintainer). The item "attempt counts and a degraded Health reading" also covers
  the verdict sentence naming the notes it holds ("Every check passed; N notes.", review
  FIX-X6).
* **AGENTS.md:** layout lines for `engine/fail_open.py` (the closed catalogue of steps allowed
  to fail, counted per minute for Health's `steps_skipped`) and `connectors/future_dated.py`
  (the held-back readings per source and feed, process memory); the `engine/source_test`
  layout line "C1 to C18 and C21 to C23" becomes "C1 to C18 and C21 to C24" (the Round 19
  summary lines that say 21 checks are history and stay); Health's catalogue is 46 checks
  (the `health_assess` line and the Round 20 Health bullet's current-state wording);
  `tests/test_shipped_content_portable.py` as the B8 guard; the PostgreSQL lane gains
  `tests/test_postgres_case_json_casts.py`. `docs/HANDOFF.md` says 45 checks where it
  describes Health today; that becomes 46.

## 5. Review

Two independent reviews of `6a10ded2` (contract and correctness; experience, copy and
accessibility on the seeded Demo). Each finding was verified here; the table gives the verdict
and what changed. The fixes are commits `1efd37bd` to `8b3e49c1`.

| Id | Verdict | Resolution |
|---|---|---|
| FIX-R1 | Confirmed | The Python re-checks of a native rule read (`GET /api/logs?rule=`, the rule sheet, chat `search_logs`) read a feed's own rule fields through `feed_rule_fields`; route tests show exact totals and `search_logs` agreeing with `log_stats` (commit `1efd37bd`). |
| FIX-R2 | Confirmed | `future_dated.cancel` and `cancel_and_wait`; the poller's rebuild cancels and its stop cancels and waits; a read that fails while it is cancelled notes nothing; three tests (commit `d6b56c8d`). |
| FIX-R3 | Confirmed | `_scope_name_field` decides whether a feed's rule name field adds a field; such a feed is no override, reads no index list and leaves the body unchanged; parametrised test (commit `6b70dd43`). |
| FIX-X1 | Confirmed | Hand-off: section 4 makes the C24 evidence view required for SRC part 2 and names its table, hidden key and label; the What's new figure waits for it. |
| FIX-X2 | Confirmed | Hand-off: section 4 gives SRC part 2 the C16 view's "read position" words and the ahead line. |
| FIX-X3 | Confirmed | Check titles group their counts as the Console does; server pins for 1,214 and 1,500 (commit `a420694f`). |
| FIX-X4 | Confirmed | The Health page note now says a count that keeps growing means the step fails each time it tries (commit `8b3e49c1`). |
| FIX-X5 | Confirmed | Troubleshooting names the note **Background steps failed and were skipped** and links the Health page (commit `8b3e49c1`). |
| FIX-X6 | Confirmed, no change (S1) | Recorded for REC in section 4: a known limitation beside FIX-D13 and the ROADMAP item's verdict sentence. |
| FIX-X7 | Confirmed, before FIX | Hand-off to SRC part 2 (section 4): return focus to the row's toggle after Re-run this check. |
| FIX-X8 | Confirmed, before FIX | Hand-off to SRC part 2 (section 4): a scroll margin under the sticky Test toolbar. |
| FIX-X9 | Confirmed, no change | The layout shift figure is recorded in section 3 for SRC part 2 to take to 0. |
| FIX-X10 | Confirmed, before FIX | The Console README has no dash punctuation and says colours, with a guard in `test_webui_readme.py`; the feeds table header reads Behaviour; the knowledge corpus is regenerated (commit `8b3e49c1`). |

Gates after the review fixes (head before this note `8b3e49c1`): the 129 backend test files
that hold FIX's tests or import what the fixes changed (`engine/log_rows`, the rule summary,
chat's log tools, the poller manager, `future_dated`, `health_assess`, rule filters) pass
6,322 with 4 skipped (the PostgreSQL module offline) and none failed; the PostgreSQL module was
not rerun, since nothing under `backend/app/stores` or its tests changed after `6a10ded2`,
where the contract review ran it 4 of 4. Updater lane 109 OK; ruff fatal (0.12.5, the CI
invocation) clean; `check_docs` (99 pages), `build_app_knowledge --check` (1,494 chunks),
`check_version`, `build_release_notes --check`, `build_hunt_usecases --check` (18) and
`check_ci_contract` pass. Stamped `npm run build`: 3,828 modules, entry chunk 318,059 B (no
change); `docs:check` passes; `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` 34 of 34; the
Health Vitest folder 162 of 162; `check:types` without drift. The spine diff against
`92ace0fe` is empty, and no added line or commit message carries a dash.

## 6. Integration fixes

The integration review of the round tree (`30560754`) sent five ingest findings to this track
under rulings I2, I3 and I8 of `../SIGNOFF.md`. Commits `57acc7eb` to `54234fb2` on
`r21/int-ingest`.

| Id | Ruling | Resolution |
|---|---|---|
| PERF-1 | I2 | SRC part 1's `PayloadReceiver._normalise_records` built every OCSF event of a pushed payload before any `RawEvent`, so a large webhook, HEC or object store batch held them all and the cyclic collector rescanned them. A private generator, `_iter_normalised`, now yields each event as it is built and `_normalise_records` drops it once its `RawEvent` exists; the public `normalise_ocsf` still returns a list (a preset test reads it twice). A deterministic test holds that at most two OCSF events are alive at once over 500 records (500 before the fix). Output is byte-identical on 3,000 records and 300 `normalise_ocsf` pairs. CPU per record, minimum of 5, interleaved runs: batch 1 39 to 44 us before, 39 to 41 after; batch 2,000 70 to 79 us before, 41 to 42 after; batch 10,000 72 to 86 us before, 42 to 43 after (a 10,000 record payload about 0.8 s against 0.42 s). |
| SEAM-2 | I3 | C24 counted every event a feed's pattern matched (FIX SPEC 4.2.6's by-pattern basis), so overlapping feeds counted one index twice, an IGNORE carve-out read as if polling would read it, scope filters were ignored, and the warn sentence said polling reads each one. Ruling I3 replaces that basis: the profile's `future` aggregation is now the poll's held-back count (`future_dated_query`: in-scope events dated more than a minute after the test's time, `terms` on `_index`, 100 buckets), still in the one profile request, and each feed keeps only the indices it owns under the poll's rule (`ElasticConnector._counts_index`, not `_feed_for_read_index`). `future_total` sums distinct indices; `at_least` (top level and per feed) marks overflowed buckets. The sentences say "polling reads from {p}" and "held until its time"; the Console's C24 view reads "Events held back until their time" with "at least" when the server says so; `docs/sources/pull.md` and `docs/operations/troubleshooting.md` say what is and is not counted. Tests pin C24 to the poll's own count on the three-feed fixture ({logs: 2, logs-alerts: 3}, total 5; before the fix logs read 9 and the total 12), a severity threshold case, a repeated index and the overflow case. |
| SEAM-1 | I3 (refuted) | No change to the count: it uses the poll's concrete-index ownership rule, so on data streams it counts what each feed's poll reads, carve-outs included, as `docs/releases/known-limitations.md` says the poll does. The `_count_future` docstring now says so instead of claiming a muted carve-out never reads as held back. |
| TST-1 | I8 | `test_the_real_bound_is_this_servers_present` polls with the real `_poll_until_ms`: the event an hour ahead stays unread and the bound sent lies between the clock read before and after the poll. It fails with the bound moved 6 hours later (the event is read) and 30 seconds later (the bound is outside the window). |
| TST-2 | I8 | `test_the_held_back_count_ships_switched_on` loads a fresh copy of `connectors/future_dated.py`, which the autouse fixture never patches, and asserts `COUNT_ON_POLL is True`; it fails with the default set to `False`. |

The knowledge corpus is not regenerated here (ruling I9): `build_app_knowledge --check` reports
the two changed pages, which the merge step regenerates. Section 1's "two filter aggregations"
for C24 and C8 still holds; the C24 one now carries the per-index buckets.

### Second round

The verifier of `0232b78c` confirmed all five and found three new problems in the C24 change,
each fixed with a test that fails before it (commits `9fcc6598` to `09825060`).

| Id | Resolution |
|---|---|
| V-INGEST-1 | When every one of the 100 index buckets belongs to another feed or to an ignored one and more indices hold future-dated events, C24 now reads "More than 100 indices of {p} hold events dated in the future. The 100 counted all belong to another feed or to an ignored one, so polling may hold back events from {p} that are not counted here." (it read "more than one count reads"). The Console's C24 view no longer returns early on a zero count when `at_least` is set: the count reads "none counted, some may be held" and the per-feed table is drawn, so the evidence never says a flat 0 under that summary. A backend overflow fixture (100 carve-out indices ahead, one owned index in the remainder) and a Console case pin it. |
| V-INGEST-2 | C8 reads the whole pattern and C24 only what polling reads, so C8's "See Future-dated events." could send the reader to a check that passes. C8 now says "Future-dated events counts the ones polling holds back.", true on either basis. A test pairs C8 and C24 on a scope filter fixture and on an IGNORE carve-out. |
| V-INGEST-3 | Both Help Center pages said a carve-out's events are not counted. On a data stream the poll matches feeds against the backing index's own name, so it reads a carve-out and C24 counts it. `docs/sources/pull.md` now says so with a link to the data stream known limitation, and `docs/operations/troubleshooting.md` links to that paragraph. A test pins that every paragraph saying a carve-out is not counted also names the data stream case. |

## 7. I24 to I26

Rulings I24 to I26 of `../SIGNOFF.md` (track `r21/p3-flake`), each fixed with a test that fails
before it.

**I24** (this package's A4 code). `test_an_index_created_after_the_list_was_read_is_scoped`
failed in about one run of its file in five because the second search's window ended in the
millisecond the first search's index list was fetched in (a probe of the failing runs showed
both at the same epoch millisecond, under 1 ms apart). `log_explore.index_list_with_time` kept a
cached list unless it was fetched before the window's end, so in that millisecond it served a
list read before the new index existed: a real, if narrow, stale read. A cached list now answers
only when it was fetched in a later millisecond than the window's end; a list the call has just
read still answers at once (the caller took the end, capped at now, before the call), so one
connector search never reads it twice, which is why the earlier `fetched <= fresh_after_ms`
attempt made the file worse. The hunt path is the one exception: when `source_kind_indices` read
the list in the window end's own millisecond, the feed rule scopes read it once more, one more
metadata call (the comment in `hunt_targets.py` says so). Two tests hold the clock on one
millisecond and fail before: the search case misses the new index, and the direct case pins one
read for the call that reads and a second for the cached list. The file then passed 50 runs of
50 alone and 50 of 50 with its neighbours in the suite's order (`test_rule_catalog.py`, the
file, `test_rule_summary.py`), and the 21 files that read the list (record kinds, the Logs
explorer, chat, hunts, investigator logs) 706 of 706 three times.

**I25** (the Console). The `InvestigationReads` act warning came from an effect that closed
every disclosure when a run's reads arrived, which left one render for after the rows were on
screen; under load it landed after the test's last wait, while axe ran, and the run picker's
item text updated outside act (four `SelectItemText` warnings). The same effect drew a newly
picked run's rows once with the old run's disclosures open. The reset now happens in the render
that draws the run. A new case checks every commit while it picks another run whose first row
has the same key (two stale commits before, none after); a scratch probe that lets the wait end
before React's next task reproduced the four warnings before the fix and none after. The sweep
ran the files that run axe right after rows that load (a find or a wait) or that render a lazy
chunk (59 files), 30 times with stderr captured: 28 runs printed nothing (967 tests), and in the
other two a test timed out at 5 s on the loaded machine (load average 5 to 10 on four
processors), once in the Hunts axe case alone and once in `CaseDetail.structure.test.tsx`, where
the timed-out test's work went on into the next test and printed act warnings there. An earlier,
wider pass saw the same in `overview.drilldown.depth.test.tsx`. In those 30 runs no file warned
without a timed-out test before it, and the six files involved, run 30 times together on a quiet
machine, printed nothing (88 of 88 each time). That loop missed five siblings, which only show
when React's scheduler yields after each task, as it does on a loaded machine. The verifier
found the first two with an accelerant that moves the clock 6 ms on every read; a narrower one
that moves only the scheduler's clock (so no timing test breaks) run over the whole suite found
the rest. Each case moved on, or paused outside act, before a second read or a render after the
first had landed, and that render's Radix or Recharts updates then warned. The Case Manager
Event activity axe case ran axe while the side-by-side queue was still opening its first case,
which re-renders the view menu's trigger (V-FLAKE-1). The drill-down case of
`overview.trends.test.tsx` slept 350 ms while the panel's rows and source filter arrived (the
verifier had set this file aside as a clock artefact, but it passed 11 of 11 under that
accelerant and warns the same with only the scheduler's clock moved). B23 of
`spec-independent-drilldown.test.tsx` paused 50 ms while the swapped metric's page and its live
region announcement arrived. The Start runbook In trial axe case ran axe while the best match's
phases were read and the radio group took its tab stop. The Hunts Metrics axe cases ran axe
while Leads per day drew its axes from the reports read. Each case now waits inside the async
wrapper for its settled page: the opened case, the three rows, the completeness badge and the
announcement, the Phases list and the tab stop, the drawn axis. With the scheduler's clock moved
and three busy processes the old cases warned in 5, 3, 1, 1 and 4 runs of 10 and the new ones in
none of 10; with Testing Library's drain removed, and each case run on its own (one case at a
time, never a whole file), every old case warned in 3 of 3 and no new one did (the trend case,
run on its own, prints one notice that a lazy chunk of the tiles finished loading, which the
earlier cases load when the file runs whole). Without the drain, run one case at a time, other
cases warn too: four other Event activity cases, the first trend case, the other Start runbook
dialog cases, the Hunts Leads case, the InvestigationReads run picker and Retry cases, and the
Hunts Metrics case whose router update lands late. They end on their last wait, so the late
render meets the teardown; with the drain kept they printed nothing in any loaded run, and they
were left as they are. The whole suite under the scheduler-only accelerant then printed no
act warning (12,909 passed). Under it 22 or 23 tests in 19 files fail instead, most on a lookup
or an assertion that reads what has not been drawn yet, a set that shifts a little from run to
run; none has failed in a strict run, none is in a file this track touched, and they are left
for the integrator as a list in the track's report. `npm run test:strict` then passed three
times in a row with no byte on stderr, 12,931 passed and 29 skipped in 1,079 files each time, in
735, 626 and 692 s. That did not make the stderr rule hold: the final flake verifier's first
strict run (INT section 13.5) failed it on an act warning in `Runbooks.trials.test.tsx`, a lazy
chunk that finished loading after its case had ended, which this sweep did not reach. A strict
run could fail there until I35 (section 8).

**I26**. The idle half hour sat in the files that call
`runbook_runs.wait_for_background_lookups` and ended when the last of them did. Its registry of
background lookups is process wide, and a lookup left pending when its test's event loop
closed (pytest-asyncio closes the loop without cancelling tasks) can never finish, so every
later wait sat out its whole timeout on it. The stretch's 70 calls add up to 1,640 s, the run's
extra time to within a minute file by file (`test_runbook_trial_shadow.py` alone 37 calls,
1,110 s). The wait now covers only lookups of the running loop and forgets any whose loop has
closed, and the queue bound no longer counts one as waiting; two tests fail before. The stretch
reruns (three, plus two with probes) found no other wait without a bound that held a test: the
tests there that awaited an event, a lock or a semaphore with none now wait at most 10 s, and
the one subprocess without a timeout has 120 s. The likeliest source of the stranded lookup is
the run's one failure: `test_stale_nrt_ledger_total_never_erases_current_run_cost` (before the
first slow file) shuts its state down, which cancels its lookups, only after the assertion that
failed; a scratch test that ends its work there makes the next 30 s wait take 30.0 s before the
fix and 0.0 s after. Why its 1 s cap fired early in that run was not found; it passed in every
rerun, and no rerun stranded a lookup.

## 8. I35 to I37

Rulings I35 to I37 of `../SIGNOFF.md` (track `r21/p4-flake`). No product code changed; each
change is in a test or a test helper. Section 7's I25 paragraph is corrected for V2-FLAKE-2: its
results without Testing Library's drain were read one case at a time, it names the cases that
warn only without the drain, and it says a strict run could fail on `Runbooks.trials.test.tsx`
until I35.

**I35**. React prints "A suspended resource finished loading inside a test, but the event was
not wrapped in act" when a `React.lazy` chunk finishes loading while the act environment is on
and no act scope is open, and it does so after the case's tree is unmounted too, since the
listener stays on the chunk's promise. A case that renders a page with a lazy child on its first
render and ends on a wait that does not include that child warns whenever the chunk is cold and
slower than the rest of the case: the first case of a file to need it, on a loaded machine. That
failed the strict run in `Runbooks.trials.test.tsx`, whose cases end on the trial view while the
library's Trials panel (lazy in `Runbooks.tsx`) is still loading. Each case there that renders
Runbooks with `cases:read` now waits inside the case for the panel to draw, and the file loads
the panel's chunk once in a `beforeAll`.

To show the warning on demand, a scratch Vite plugin (never committed) put a gate at the top of
each of the Console's 121 dynamic import targets: a target first evaluated inside a case is held
until that case has ended or a limit has passed (400 ms unless said otherwise), then released
with the act environment still on, and the case's teardown waits 250 ms for what it released.
Under it the old `Runbooks.trials.test.tsx` printed the warning three times in each of three runs
and the new one none in three; without it the file passes 13 of 13 with nothing on stderr.

The sweep. A first pass that released each held target after 400 ms, with no wait at teardown,
over the whole suite on the base (1,080 files), found the warning in 32 files. Those files, and the
files of the same shape beside them, now load the lazy child's chunk once in a `beforeAll`, with a
comment naming I35. The first round claimed this covered every such file; it did not, and the second
round below names the eleven files it missed:

| Chunks loaded | Files |
|---|---|
| The Trials panel | `Runbooks.trials`, `Runbooks.management`, `tours/first-step.render`, `loading-language.round21` (also the two below) |
| The auto-close review module and the Trials link row | `analytics-consolidation`, `nav-current-title.dom`; `AgentEffectiveness.fold` the link row only |
| The palette's report search | `appshell.search`, `registry-router-round6` |
| The QR code | `login.fxc`, `login.render`, `login.r17-review`, `security-mfa.embedded`, `MfaSetupCard.code-entry` |
| The KPI numerals | `metrics-posture`, `overview.drilldown`, `overview.drilldown.depth`, `overview.deepinspection`, `overview.kpimodal.a11y`, `spec-independent-drilldown`, `standup-explain.fxd2`, `standup-report` |
| The Advanced settings' comparison and events share, and the numerals | `settings.render` |
| Notification times | `NotificationBell.severity` |
| The board grid and the twelve widgets, through the new helper `dashboard/__tests__/widget-chunks.ts` | `dashboard-builder`, `dashboards-routes`, `dashboard-provider-requests`, `edit-list`, `widget-grid-a11y` |
| The case's runbook panel, screenshots and close screenshots | the seven `CaseDetail` files `header-actions`, `keyboard`, `requested-tab`, `resolved`, `runbook-close`, `collaboration-errors` and `grading`, and `structure` (also the chat, I37) |
| The Reports library and the answer blocks | `Reports` |
| The rule sheet | `Tuning.render` |
| The runbook selection cards | `SelectionCards`, `settings/runbooks.guidance` |
| The trial panel | `RunbookEditor` |
| The Wizard's review steps | `Wizard.one-primary.round20` |
| The Wizard's source steps and review steps, the landing page (Home, the Dashboards library and its board), the shell's extras loaded after first paint, times and numerals | `auth-boot-gates` (in a hook with a 30 s timeout, since loading them takes a few seconds) |

A chunk loaded first still makes the first render suspend; it only resolves in microtasks, so a
case that ended synchronously after its render then warned every time. Those cases now wait
inside the case: the Tuning case that opens a rule sheet waits for its dialog (the file's
`@/soc/auth` mock gains `useOptionalAuth`, which the sheet reads), the three runbook guidance
settings cases wait for the selection cards (the file runs on fake timers, so the wait is one
empty async act), and the failed setup status case of `auth-boot-gates` waits for the console's
landing page to draw. `AgentEffectiveness.fold` loads only the Trials link row: the file mocks
the review module with a chunk it holds open, and loading that one in the hook timed out.

With the gate held for 3 s, over the 45 test files this track changed: on the base 37 printed the
warning in a passing case (among them `Runbooks.trials` and `CaseDetail.structure`) and 3 more
only in a failing one; on the head none prints it in a passing case, in two runs. The router and
Wizard files showed it only in a head sweep of the whole suite and are fixed the same way. Under
the 3 s gate 20 cases of those files fail on the head, each waiting a second for a lazy child that
the gate holds three: an artefact of the gate, left as it is, as are its two others (a held
target inside an import cycle evaluates half built, which throws unhandled rejections in
`NavSidebar`, and a static import of a held target adds its hold to the importer's, so the Case
Manager first tour step times out and the rule editor's preview never goes idle). Without the
gate the 45 files pass, 915 of 915, with nothing on stderr.

**I36**. `test_the_demo_reads_serve_the_seven_reports` took the newest report's first lead and
asserted its rows. Which lead comes first follows the hour the Demo was turned on, and from about
22:30 to 22:50 UTC it is a first-seen lead, which keeps no event references by design (its pairs
are counted from aggregations and open in Logs instead), so its rows read empty. The product is
right and is unchanged; the test now takes the newest lead that kept its events and checks the
rows' total against its references. With a scratch pytest plugin that moves the clock
(`time.time`, `time.time_ns` and `datetime` and `date` reads), the old test failed at 22:30 and
22:40 UTC and passed at 23:00; the new one passed at every one of the 48 half hours of a day, and
the whole file (38 tests) passed at 22:40 and at the real time.

**I37**. Timed with a profile under load, each case's cost was:

- Hunts Schedule axe: finding the library 0.8 to 1.2 s, then a fixed 500 ms sleep inside act for
  the expected reads, which are read again 400 ms after the form settles, then axe over the
  form's 481 nodes, 0.55 to 0.73 s (twice a file, once a theme). The sleep is now a wait, inside the async wrapper, for the
  second answer to draw (its "0 of 60" where the first read "10 of 60"), so that read can no
  longer land while axe runs. The rest is CPU, so the case has a 15 s timeout and a one-line
  comment.
- Case page "opens every tab": the render, 350 to 400 ms, then six tabs drawn in turn, 50 to
  220 ms each, all CPU; its lazy chunks load before the file (I35). A 15 s timeout and a comment.
- Case page "Alt+5 opens Activity": up to 5 s waiting on the chat tab's chunk, which the first
  case had started loading. The file now loads it before its cases, so the case needs no timeout.

Before and after, three runs each, in ms, while another Vitest run used the machine (one-minute
load average 2.7 to 7.7 on four processors):

| Case | Before | After |
|---|---|---|
| Hunts Schedule axe, light | 2,598, 2,579, 2,767 | 1,595, 2,021, 1,874 |
| Hunts Schedule axe, dark | 2,045, 2,227, 1,813 | 1,474, 1,837, 1,582 |
| Opens every tab | 1,574, 1,281, 1,527 | 1,533, 1,651, 1,373 |
| Alt+5 opens Activity | 3,203, 4,250, 3,836 | 832, 950, 798 |

The ruling's 3.8 to 4.0 s were read under a heavier load than these runs had.

Checks. `npm run test:strict` then passed three times in a row with no byte on stderr, 12,985
passed and 29 skipped in 1,080 files each time, in 642, 631 and 636 s. `tsc --noEmit` and eslint
over the changed files are clean, the backend change passes ruff, and the spine is untouched.

### Second round

The verifier of the first round found the sweep incomplete (NP-FLAKE-V1-1) and a first-load wait
that the page's own frame satisfies (NP-FLAKE-V1-2). Again no product code changed.

**NP-FLAKE-V1-1**. `settings/__tests__/advanced-caps-bounds` and `pages/__tests__/icon-hit-targets`
render the Advanced section, whose investigator log comparison is a lazy chunk on the first render,
and their cases end at once. Both files now load that chunk in a `beforeAll`, and each case that
renders the section lets the comparison draw, and its read settle, in one empty async act before it
goes on: a chunk loaded first still makes the first render suspend for a moment, so loading it alone
would move the warning into every run.

The two gates of the first round each held or delayed a lazy target for a set time, so a chunk that
happened to resolve inside a later case's act went unseen. A third scratch plugin (never committed)
delays nothing: it counts every dynamic import the product code starts during a case, and when a case
ends with any still loading, it waits, outside act with the act environment on, until they settle. A
lazy child that a case did not wait for then always finishes after the case, where React warns. Over
the whole suite, with the two files above already fixed, it found the warning in nine more files, 13
warnings, every case passing. Over the sixteen test files this round changed, at the first round's
head, it shows the warning in eleven files (15 warnings); after this round, in none, in two runs, and
none in the whole suite again. The nine, and what each now does:

| Lazy child | Files | Fix |
|---|---|---|
| The rolling KPI numeral | `KpiTile.hero-bound`, `KpiTile.round12` | The cases end as soon as they render, so a `beforeAll` draws one tile and waits for the spring to replace the count-up; the helper is `components/__tests__/kpi-chunks.tsx` |
| The KPI sparkline | `KpiTile.round7` | The same helper draws a tile with a sparkline in the file's `beforeAll` |
| The rolling KPI numeral | `LoadingNumeral` | The case reads the count-up on the first render, so the file loads the chunk and the two count cases end on an empty async act |
| The budget's events share | `BudgetCard` | The chunk loads in a `beforeAll`; the cases already wait |
| A report item's answer blocks | `chat/report/__tests__/investigation-brief-advisory` | The chunk loads in a `beforeAll`; the case lets the blocks land before it unmounts the first document |
| The widget bodies | `dashboard/__tests__/widget-grid-view` | The new `loadWidgetBodies` in `widget-chunks.ts` loads the bodies without the editable grid, since the edit mode case checks the drag library loads only on editing; the view mode case waits for a body |
| How a runbook is chosen | `settings/__tests__/runbooks` | Most cases end as soon as they render, so a `beforeAll` draws the section once and waits for the selection rows to replace their frame |
| How a runbook is chosen, and the comparison | `settings/__tests__/settings-rows.round14` | Both chunks load in a `beforeAll`; each case lets them land in one empty async act after it mounts its section |

A file that draws the lazy child in its `beforeAll` leaves `React.lazy` resolved for the rest of the
file, so no case's first render suspends on it, whatever order the cases run in.

**NP-FLAKE-V1-2**. In `Models.tab` the case "opens Cost & budget when the route names cost" waited for
the Cost & budget tab, selected, which the page's first-load frame already draws; the budget card only
the loaded page draws was then read before the catalogue's answer had landed. The same file's Catalog
case waited for the Catalog tab and then picked Providers, which the frame keeps disabled. Both now
wait for what only the loaded page draws: the budget card, and the catalogue's summary strip.

The sweep. A fourth scratch setup (never committed) delivers every mock's async answer 150 ms later
than it would, so a case that waits for something the page draws before its data, then reads or uses
what only the loaded page draws, fails every time. It ran over the 24 test files of the pages that draw
a first-load frame (Models, Cost, Standup, Auto-tuning, the Reports library and the Metrics Operational
strip). At the first round's head 22 cases failed in five files; 20 are this pattern and now wait for
the loaded page:

- `Models.tab`: the two cases above.
- `Models.custom`: three cases waited for the Providers tab or the "Model summary" group, both drawn by
  the frame; they now wait for the loaded summary strip.
- `Reports`: three cases waited for the "Saved reports" panel, which holds the table's loading rows
  from the first paint; they now wait for the first-use state or the loaded table.
- `Tuning.render`: two cases waited for the page title, drawn over the frame; they now wait for the
  rule rows.
- `analytics-consolidation`: ten cases. Nine waited for the Operational strip, which the first load
  draws busy with static numerals; they now wait for the loaded strip, which is a new element and not
  busy. Two, one of those nine and the Agent health case, pressed Refresh straight after a range
  change, while it is disabled for the read in flight; they now wait for Refresh to be enabled.

The other two, the Reports rename and delete case and the Auto-tuning refresh case, wait for the loaded
page and then depend on a mock's answer that, undelayed, always lands in the same microtask checkpoint
(the delete's announcement, the first load's two follow-up reads); only the delay breaks them, so they
are left as they are. After this round the same run fails only those two.

Before and after, the changed files: without either scratch setup they pass, 243 of 243, with nothing
on stderr.

Checks, rerun on this round's head. The import tracker over the eleven files shows the warning 15
times, in all eleven, at the first round's head and nothing at this head. The verifier's own gate (a
400 ms wait at the top of each dynamic import target, drained after each case with the act
environment on) shows it three times in the two Advanced files in each of two runs before and in
neither run after; over the whole suite at this head it prints no act warning, 12,985 passed and 29
skipped in 1,080 files, and its six unhandled rejections in the `NavSidebar` files are the import
cycle artefact described in the first round. The slow answer setup fails 22 cases in the five files
before and only the two named above after. The I36 case passed again at all 48 half hours, and the
old one failed again at 22:30 and 22:40 UTC and passed at 23:00. The 58 Console test files this track
changed pass, 1,054 of 1,054, with nothing on stderr; `tsc --noEmit`, eslint over the 60 changed
files, ruff, the backend file (38 passed) and the spine check are clean. `npm run test:strict` then
passed three times in a row with no byte on stderr, 12,985 passed and 29 skipped in 1,080 files each
time, in 701, 621 and 583 s.

## 9. I43 and I44

Rulings I43 and I44 of `../SIGNOFF.md` (track `r21/p5-flake`). No product code changed; each change
is in a test or a test helper. "Under load" below means six busy loops beside the run on the four
shared processors, started in the same session as the runs, and "side by side" means the base and
the head ran at the same time, so both saw the same load. The kernel here groups processes by
session and shares the processors between groups first, so a loop started in a session of its own,
as the first verifier's were, weighs as much as all the runs together: at the same load figure a run
then gets a quarter to a third of the processor time it gets with the loops in its own session. "Load envelope" below gives, for the two files whose
figures depend on it, the share each run got (its processor time over its wall time) and where the
head stops holding (NP-FLAKE-V1-R1).

**I43 (a), NP-FLAKE-V2-1**. "With the grant, the section renders Health" waited its default second
for the Health verdict. The verdict draws only once two chunks have loaded: the Health section
itself (lazy in `pages/settings/health.tsx`) and its groups, a second chunk the section loads on
mount (`import('./HealthGroups')` in `HealthSection.tsx`, not `React.lazy`). The case is the file's
first to need either, so its one second covered both cold loads. The file now loads both in a
`beforeAll`. Side by side under load, two copies a side, four rounds (load 9.6 to 11.3): the base
failed that case in 8 of 8 runs (the verdict not found, as in the strict run) and the head passed 7
of 7 in 8 of 8, with nothing on stderr. The second round measured it again the same way, three rounds
(load 8.8 to 10.8, each run at 0.40 to 0.48 of a processor): the base failed the case in 6 of 6 runs
and the head passed 7 of 7 in 6 of 6. At about a fifth of a processor the head failed it in 1 of 3
runs, and at an eighth in 6 of 6 (see "Load envelope").

**I43 (b), the B34 warning**. B30 (1.15 s of CPU on an idle machine) and B18/B19 (0.68 s) are the
file's dearest cases after B21 (1.66 s), which already had a 15 s budget. Under load they passed
Vitest's 5 s limit, and Vitest began the next case while the cut case's body ran on: its next menu
read opened the status menu in the next case's freshly drawn panel (B34 then failed on
`pointer-events: none`), and its waits landed as `KpiDrilldownPanel`, `SelectItemText` and other
Radix updates outside act, attributed to the next case. In the interrupted attempt's base runs
(three copies at once, load 7.8 to 12.2), B30 overran in 6 of 9 runs and B18/B19 in the other 3; B34
failed after B30 in 4 of the 6 and printed 47 act warnings in one, and after B18/B19 overran, B33
printed 12 `KpiDrilldownPanel` and 30 `SelectItemText` warnings in one. Both cases are CPU from
start to end (a profile of B30: React rendering two full pages of rows and jsdom queries, no lazy
load, the KPI numerals loaded before the file since I35; B18/B19 pages the same rows), so each now
has a 15 s budget with a one-line comment, as B21 had; no wait or assertion changed. Side by side
under load, three copies a side, two rounds (load 8.1 and 12.9): B30 overran in 6 of 6 base runs and
the head passed 13 of 13 in 6 of 6 with nothing on stderr; at load 12.9 the head's B30 took 7.0 to
7.9 s, B19 4.1 to 4.9 s, B21 9.0 to 10.3 s and every other case under 3.5 s. With Vitest's limit
lowered to 1 s, base B30 overran and nothing on the head did. The second round measured it again
the same way, two rounds (load 8.5 to 14.2, each run at 0.36 or 0.37 of a processor): B30 timed out
in 6 of 6 base runs, with act warnings in 2, and the head passed 13 of 13 in 6 of 6 with nothing on
stderr. Cases of about 0.6 s on an idle machine (B23, B33, B34) reach 5 s at about an eightfold
slowdown: with the file alone at about a fifth of a processor, B23 took 5.1 s in 2 of 2 runs and
still passed. They keep the default limit, so the file fails on the head too once a run gets much
less than a fifth of a processor (see "Load envelope").

**I43 (c), the sweep**. Three scratch gates, never committed. The first held each cold product
`React.lazy` chunk 1.5 s; over the whole suite before the sweep's fixes it failed 42 cases in 29
files. The second judged a chunk cold by whether its modules had been evaluated; over the 34 files
of that first round it failed 40 cases in 31 files at the base and one at the head (an editable grid
case, below). A third gate then put a hold at the top of each of the Console's 121 dynamic import
targets: the first evaluation of a target inside a case waits 1.5 s, as a cold transform does under
load, while one in a hook, or a target already evaluated in the file, passes at once. It catches
what the first two cannot: a chunk loaded by a plain `import()` on mount or on a first interaction,
and a nested chunk such as the Health groups. Over the whole suite after the first round it failed
36 cases in 29 files, 28 of them not yet changed.

Each case found waits its default second for something only a cold chunk draws. Each file now loads
that chunk once in a `beforeAll`, with a comment naming I43, so no case's wait covers a first load:

| Chunks loaded | Files |
|---|---|
| The command palette's chat and report search, and in `appshell.search` the palette itself | `appshell.search`, `command-palette`, `command-palette-chat`, `command-palette.a11y`, `command-palette.tours`, `nav-target.round14` |
| The release badge's popover body | `AppShell.topbar.round19` |
| The shell's extras loaded after first paint | `appshell.health`; with the Analytics page, its charts and times, `nav-current-title.dom` |
| The sign-in page's tiles and Remember me, loaded on mount before the form draws (new helper `__tests__/login-chunks.ts`), and where a case reaches them the code step, the two-factor setup card, the fresh sign-in code entry and the single sign-on error sentences | `auth-boot-gates`, `auth.remember`, `login-branding-sync`, `login-jank-reserve`, `login-layout-fixes`, `login.code-chunk` (Remember me only; the file replaces the tiles), `login.code-length`, `login.code-preload` and `login.mfa-chunk` (not the chunk each file times or replaces), `login.fxc`, `login.quiet`, `login.r17-review`, `login.remember`, `login.render`, `login.sso-errors`, `ReauthDialog.mfa` |
| The QR code | `MfaSetupCard.pending` |
| The Health groups | `HealthSection`, `HealthSection.review`, `health.a11y` |
| The widget bodies (`loadWidgetBodies`), with the rule sheet or a board where a file opens one | `dashboard-explain.board`, `dashboard-rule-sheet`, `dashboard-widget-states`, `widgets.facts.round21`, `dashboard-widget-grid`, `dashboards-page` |
| The event sheet | `round18-logq` |
| The step inspector, Add to case, an answer's blocks, each block's card and its times | `round12-message`, `round14-answer-location` (all but the first two), `inspector-host` (the inspector only) |
| The chart image export, loaded on the first download | `chat/blocks/round12` |
| The library's Trials panel, and the archive writer behind Export all | `Runbooks.focus`, `Runbooks.header.round21`, `runbookExamples` |
| How a runbook is chosen, its Compare methods sheet and its details sheet | `Settings.demoSelection`, `review-fixes`, `SelectionCards`, `WhySelection` |
| The Wizard's AI runtime and review stages | `Wizard.onboarding`, `Wizard.round14`, `Wizard.round15`, `Wizard.lazy-steps.round15` |
| The Event activity tools | `AwaitingReason.events` |
| The key guide panel | `keys.composition`, `sources/sections/keyguides` |
| The rule sheet's preview | `DetectionRulesHome`, `RuleLifecycleSheet` |
| A source's page, Browse connectors, and the last test read the hunt dialog loads | `Sources.save-window.round21`, `Sources`, `EnableDialog` |

Three files check that a chunk loads only when it is needed, so they cannot load it first. Their
cases wait for the load inside the case instead: right after the edit mode render, the two grid
files wait inside act for the editable grid module that render has started loading (the new
`editableGridLoaded` in `dashboard/__tests__/widget-chunks.ts`), and the first rail layer case
waits, after the focus that starts the load, for the layer's module itself (not through the loader,
which would load the layer). The Wizard stage file resets its modules before each case on purpose,
so each case still loads the stages; its `beforeAll` warms the stages' module once, and only the
first case to reach a stage paid the cold transform. That case, "skips the prefetch offline", failed
under real load without any gate: run side by side with the four other files that test a lazy load,
under load (9.7 to 10.6), the base failed it in 3 of 3 runs, each time with a suspended resource
warning in the next case, and the head passed 52 of 52 in 3 of 3 with nothing on stderr.

Before and after. Under the third gate and the busy loops over the 64 test files this track changed,
the base failed 93 cases in 62 files and printed 63 act warnings; the head failed one case and
printed none. That case, the first wait of `Settings.demoSelection`, had no chunk held (the Settings
page's first render ran past its second under the gate and the loops together); run alone under the
gate and the loops twice, the head passed it both times and the base failed both, and without the
gate both pass in three loaded rounds each. Without either gate the 64 files pass, 780 of 780, with
nothing on stderr. Over the whole suite at the head, the third gate then failed one case of 13,001
(13,000 passed and 29 skipped, in 1,081 files) and printed no act warning: the office report's print
export, below. Its eight unhandled rejections are section 8's import cycle artefact (a held module
inside a cycle evaluates half built).

The first verifier's gate held a cold first import 1.5 s and let a later import of the same module
join the hold in flight, as Vitest's module loader does with a module it is still loading. It failed one more case on
the head, which the third gate had passed: `login.quiet`'s first R10 case, whose one second wait for
the code field covered the rest of the code step chunk that an earlier case's failed sign-in had
started loading (NP-FLAKE-V1-R2). The file now loads the code step in its `beforeAll` beside the
tiles and Remember me, as the other sign-in files that reach it do. Under that gate the case failed
in 2 of 2 runs before and the file passed 29 of 29 in 2 of 2 after, with nothing on stderr. At that
head the 64 changed files pass 780 of 780 under the gate, and the whole suite passes under it,
13,001 passed and 29 skipped in 1,081 files, with nothing on stderr.

One strict run of the second round then failed a case no gate holds: `appshell.search`'s "restores
focus to the exact external palette opener after Escape", the palette still open a second after
Escape. Radix adds a dialog to its layer list in an effect and learns that it is the top layer only
on the re-render that follows, a scheduler task; until then the dialog has no inline
`pointer-events: auto` and ignores Escape. The case pressed Escape as soon as the palette's input
was in the page, and on a loaded machine Testing Library's settle timer can fire before that
re-render. The case now waits for the palette's dialog to carry `pointer-events: auto` before each
Escape. A scratch stall of 3 ms after each zero-delay timer, standing in for that load, made the case
fail in 2 of 2 runs before and the file pass 14 of 14 in 3 of 3 after; the 64 changed files pass 780
of 780 under the stall. Over the whole suite the stall finds one more case of the same kind, outside
this track's files and left for a ruling: `RunbookEditor`'s "applies a navigation request once, then
asks the page to drop it", which presses Escape on the Stop trial dialog as soon as the dialog is
found.

Left as they are: the office report's print export case, which has no default wait (it awaits the
export, which loads three chunks one after another, so the gate's three holds came near the 5 s
limit; under the gate it failed in one of the two whole-suite runs); the What's new tour case, whose
chunk is the test's own mock that the case releases itself (the second gate held it after the
release; nothing is left to load, and the third gate does not hold a mock); the six other cases of
the Wizard stage file under the second gate (an artefact of the file resetting its modules); and the
two gate artefacts section 8's final verifier named (`KeyGuideTrigger`, `Standup.facts.round21`).

**I44**. The tours first-step cases imported their page inside the case (`await import(...)` of Case
Manager, Chat, Logs, Sources, Runbooks and Hunts), the first time each page's whole module graph is
transformed and evaluated, so importing was most of the case. The file now loads the six pages, with
the Trials panel I35 loaded, in its `beforeAll`, which has 60 s since loading them takes several
seconds, more under load; a case only renders. Side by side under load, two copies a side, three
rounds (load 9.0 to 11.6), in ms:

| Case | Base | Head |
|---|---|---|
| Case Manager | 5,094, 5,375, 5,275, 5,267, 5,059, 5,096 (timed out each time) | 428, 420, 610, 429, 573, 720 |
| Chat, while the chat layout is pending | 5,326, 5,196, 5,019, 5,004, 5,004, 5,005 (timed out each time) | under 300 in five runs, 303 in one |

The base failed 2 to 7 of the file's 9 cases in each of the six runs, the head none. In the
interrupted attempt's single-copy runs under load (5.7 to 14.7), importing Case Manager took 19.4 s
and Chat 14.8 to 18.2 s on the base; on the head the hook took 14.3 to 21.2 s and the two renders
0.87 to 0.95 s and 0.35 to 0.54 s. With only other work on the machine (load about 7), the base
imports took 2.5 s and 1.1 s, and the head's hook 3.3 s with renders of 210 and 84 ms. What remains
of either case is well under a second, so neither needs a longer limit. The first verifier, with its
loops in sessions of their own, saw the same at two copies a side (load 8.2 to 15.6): the base
failed 7 or 8 of the 9 cases in each of 4 runs and the head passed 9 of 9 in 4 of 4.

**Load envelope, NP-FLAKE-V1-R1**. The first verifier could not reproduce the side by side figures
for I43 (a) and (b): with its loops each in a session of its own, the head still failed the Health
case and most drill-down cases at two or three copies a side. Both sets of figures hold; they come
from different shares of the processors. The second round ran the two files again both ways, and
alone beside more loops, each run's share being its processor time over its wall time:

| How the load was made | Share per run (Health; drill-down) | Health case, base | Health case, head | Drill-down, base | Drill-down, head |
|---|---|---|---|---|---|
| Two copies a side (Health) or three (drill-down), six loops in the runs' session | 0.40 to 0.48; 0.36 or 0.37 | failed, 6 of 6 | passed, 6 of 6 | B30 timed out, 6 of 6 | passed, 6 of 6 |
| Alone, six loops in sessions of their own | 0.38 to 0.42; 0.46 to 0.48 | failed, 3 of 3 | passed, 3 of 3 | passed, 2 of 2 | passed, 2 of 2 |
| Alone, ten such loops | 0.25 to 0.27; 0.29 or 0.30 | not run | passed, 3 of 3 | not run | passed, 2 of 2 |
| Alone, fourteen such loops | 0.19; 0.22 or 0.23 | not run | passed, 2 of 3 | not run | passed, 2 of 2, B23 at 5.1 s |
| Two copies a side (Health) or three (drill-down), six loops in sessions of their own | 0.12 or 0.13; 0.09 or 0.10 | failed with two other cases, 6 of 6 | failed, 6 of 6 | 8 to 12 of 13 failed, 3 of 3 | 10 or 11 of 13 failed, 3 of 3 |

The head holds where a run gets about a quarter of a processor or more; the base fails the Health
case even at 0.4 and the drill-down's B30 at 0.37. Below about a fifth of a processor the head fails
too, with no chunk left to load in either file. The drill-down cases are processor work from start to
end, as above. The Health case, with both chunks loaded, still spends about 0.3 s of processor time
from render to verdict at idle and 0.4 to 0.65 s under load. Of that, 0.22 s at idle and 0.25 to
0.34 s under load is the Health page's first render with the sample, and under load 0.07 to 0.17 s
is the query's failed polls: testing library's default query error prints the page into each failed
poll's message, and the polls grow in number as the case slows. With the bare message instead, in a
scratch copy run beside the default under the same load, the case spent that much less processor
time and its health read began 0.7 to 1.7 s sooner. A cheaper query error for the whole suite would
cut that share, at the price of the page print in every failed query's message; it is a suite-wide
change, left for a ruling. The strict run that failed the Health case at a load of about 11 did not
record its share.

Checks. `npm run test:strict` then passed three times in a row with no byte on stderr, 13,001 passed
and 29 skipped in 1,081 files each time, in 736, 728 and 729 s. `tsc --noEmit` and eslint over the
66 changed files are clean, ruff passes, no backend file changed, and the spine is untouched.

In the second round, the second of three strict runs after the `login.quiet` fix failed the
`appshell.search` case above, its only failure, with 8,200 bytes on stderr; the other two were
clean. After that case's fix `npm run test:strict` passed three times in a row with no byte on
stderr, 13,001 passed and 29 skipped in 1,081 files each time, in 696, 738 and 670 s. The 64
changed test files pass 780 of 780 without a gate, `tsc --noEmit` and eslint over the two files
changed in this round are clean, ruff and the documentation check pass, and the spine is untouched.

## 10. I52

Ruling I52 of `../SIGNOFF.md` (track `r21/p6-polish`), NP-FLAKE-V2R2-1. No product code changed;
each change is in a test or a test helper.

**The wait.** A Radix layer (a dialog, sheet, alert dialog, modal menu or select list) registers
itself in an effect and learns it is the top layer only on the re-render that follows, a
scheduler task when it mounted outside act. Until then it ignores Escape, its outside press
listener (a zero-delay timer started in the same effects) may not be attached, and a modal layer
inherits the page's `pointer-events: none`, so user-event refuses a click inside it. The
re-render that makes a modal layer the top layer gives it an inline `pointer-events: auto`. The
new shared helper `layerReady` in `webui/src/test/radix-layer.ts` waits for that style on the
layer that holds the element it is given, and returns the element; `appshell.search`'s
`openPaletteInput` now calls it instead of its own wait. Only a modal layer, or one inside a
modal layer, carries the style, so the helper is for modal layers.

**The stall model.** A scratch Vitest config outside the repository runs every Radix package
through Vite and rewrites the dismissable layer: a layer that first renders outside act stays not
ready for 300 ms whatever re-renders it (it is not the top layer for Escape, its outside press
handler ignores presses, a modal one carries `pointer-events: none`), and its outside press
listener starts 300 ms late; a layer that first renders inside act is ready at once, as act
flushes its re-render. A second, closer to React, only delays by 40 ms the update event Radix
dispatches to force that re-render, so any other re-render of the layer still makes it ready.
Both RunbookEditor cases and each sweep case, before (the base copy of the file, run beside the
head copy) and after:

| Case | Late layer, 300 ms: base | head | Late re-render, 40 ms: base | head |
|---|---|---|---|---|
| RunbookEditor, applies a navigation request once | failed 7 of 7 | passed 7 of 7 | failed 6 of 6 | passed 6 of 6 |
| RunbookEditor, Move back dialog a library row opened | failed 7 of 7 | passed 7 of 7 | passed 6 of 6 | passed 6 of 6 |
| RuleLink, the rule view could not be loaded | failed 3 of 3 | passed 3 of 3 | failed 2 of 3 | passed 3 of 3 |
| Tuning.rule-links, the rule sheet from the row | failed 3 of 3 | passed 3 of 3 | passed 3 of 3 | passed 3 of 3 |
| HuntsPage.states, lead= opens that lead's sheet | failed 3 of 3 | passed 3 of 3 | passed 3 of 3 | passed 3 of 3 |
| CaseDetail.runbook-close, Start runbook once | failed 3 of 3 | passed 3 of 3 | passed 3 of 3 | passed 3 of 3 |
| WhySelection, the details sheet after the popover | failed 3 of 3 | passed 3 of 3 | failed 2 of 3 | passed 3 of 3 |
| round12-message, a lookup in the step inspector | failed 3 of 3 | passed 3 of 3 | passed 3 of 3 | passed 3 of 3 |
| round12-message, Add to case after a pick | failed 3 of 3 | passed 3 of 3 | passed 3 of 3 | passed 3 of 3 |
| ExplainTrigger, Escape dismisses the hover line | failed 5 of 5 | passed 5 of 5 | passed 3 of 3 | passed 3 of 3 |
| inspector-host, the host says when a record is shown | failed 5 of 5 | passed 5 of 5 | passed 3 of 3 | passed 3 of 3 |

Every base failure under the late layer model is the layer still open after Escape (for
inspector-host, the host never told the sheet closed), or, for the two round12-message cases,
user-event refusing a click inside a dialog with `pointer-events: none`. In the same runs the
eight head files of the first nine rows passed 237 of 237 each time; the last two rows ran on
their own, each head file in full beside its base copy. Under the closer model
one head run timed out at 5 s in another RunbookEditor case (a removed step's id, a load timeout
like those under the checks below) while the cases of the table passed, and the Move back case
passes at the base too: the preview it loads re-renders the dialog before the
case's own wait for an option ends, and that re-render makes the layer ready. The failure the
final flake verifier recorded at that case's line under its scheduler model was the case's
default one second `findByRole('dialog')` timing out (its error was "Unable to find role
dialog"), not an ignored Escape: under the scratch models here that yield after every commit the
dialog opened after 1.5 to 4.7 s, at the base and the head alike. The wait is added as the ruling
asks; it makes the case independent of that preview.

**The sweep.** 115 Console test files press Escape or press outside (a grep for `Escape`,
`pointerDown(`, `[MouseLeft]` and clicks on `document.body`). One run of them under the 40 ms
model failed only the navigation request case (and one axe case that timed out under load); the
repeated runs of the table caught RuleLink and WhySelection too. Under the 300 ms model, with the
RunbookEditor cases
fixed, eleven failed: the seven above, two `overview.drilldown.depth` cases that pass when their
file runs alone under the model (machine load: section 7 saw the same file time out on a loaded
machine), and two cases on a non-modal layer:

* `ExplainTrigger`, "shows the one-line formula on keyboard focus, and Escape dismisses it": a
  hover card that opens on a 300 ms timer, outside act;
* `inspector-host`, "the host says when a record is shown and when it closes": the step inspector
  beside its host, a non-modal sheet drawn by a lazy component after the click.

A non-modal layer on its own never carries the inline style, so nothing on the page shows that
it is ready and the wait cannot apply. Each of the two cases instead opens its layer inside act,
which flushes the re-render that makes it the top layer before it returns: `ExplainTrigger`
moves focus to the trigger and runs the hover line's timer under fake timers inside act (focus
moves inside act too, as Tab moves it, since user-event's own waits need real timers), and
`inspector-host` clicks Inspect inside an async act, so the lazy inspector's load and that
re-render both finish before act returns. Neither waits or retries, and both assertions are
unchanged. The two round12-message cases click inside a modal layer rather than press Escape;
the mechanism and the remedy are the same, so they are fixed with the rest. With every fix in
place, one run of the 300 ms model over the 115 files passed all 2,448 of their cases, with no
act warning (an earlier run, before the two non-modal fixes, had failed those two and load
timeouts only, each timed out file passing when run alone under the model).

**Checks.** At the track's head `npm run test:strict` passed three times in a row with nothing on
stderr, 13,008 passed and 29 skipped in 1,083 files each time, in 687, 935 and 808 s (load
average 6 to 7). Earlier strict runs on this track, before the two non-modal fixes, failed twice
in four, each time in a file outside this ruling: the first wait of `Settings.demoSelection`
("How a runbook is chosen", its default one second) timed out under a load average of 6 to 10,
the load sensitivity this file's section 9 records for that case; it passed in the other runs
and in all three above, and is left to a ruling. tsc and eslint over the changed files are clean.

### Second round

The first round's verifier confirmed both items and found two new problems. Again no product
code changed.

**NP-POLISH-V1-2**. Four cases read React state at once after waiting for something else. The
three `dashboards-routes` cases "board=... that names no board shows the library with a toast"
read the route probe as soon as the address read `#/dashboards`, but the page changes the address
before the router's re-render that reads it. `RunbookEditor`'s "is a tree, and Alt with an arrow
key moves a step and says where" read the selected step as soon as the tree was drawn, before the
effect that selects the first step. Each read now waits, as the other reads in those files do; no
assertion changed.

A third scratch model (never committed) slows React's scheduler and nothing else: each slice of
work it starts outside act begins 1 to 6 ms late on a timer, with a seeded jitter, and ends after
one task, so a commit and the effects it schedules land in separate late slices. A second setting
starts each slice 5 to 25 ms late and does not split it. The base copy of each file ran beside the
head file:

| Case | 1 to 6 ms, split: base | head | 5 to 25 ms: base | head |
|---|---|---|---|---|
| RunbookEditor, the outline tree | failed 8 of 8 | passed 8 of 8 | passed 8 of 8 | passed 8 of 8 |
| dashboards-routes, board=dash-gone | failed 8 of 8 | passed 8 of 8 | passed 8 of 8 | passed 8 of 8 |
| dashboards-routes, board=builtin:no-such-board | failed 7 of 8 | passed 8 of 8 | failed 6 of 8 | passed 8 of 8 |
| dashboards-routes, board=u:00000000 | failed 6 of 8 | passed 8 of 8 | failed 4 of 8 | passed 8 of 8 |

Every base failure is the read seeing the earlier state: the unknown board still in the route, or
no step selected. Both whole files, base copy beside head, ran twice under the split setting: the
four cases failed at the base each time, and every other case passed on both sides.

One run of the split setting over the 137 files that press Escape, press outside or assert on the
document body (the verifier's wider grep), at this head, passed 2,770 cases and failed 5, with no
act warning. Four were timeouts at a load average of 7, two `HuntsPage.states` cases and two
`CaseManager` cases, each passing twice when run alone under the model (the one that presses
Escape opens its dialog with a click, inside act). The fifth was the same read in
`overview.render`, "folds the secondary bands (connectors, volume, full timing) into Deeper
analytics": it waited for the page header, which draws at once, then read the Human vs AI module,
which draws only after the first load. A scan of every Console test for a read before any other
wait after the page header wait found two more in that file, "orders the detect/respond pair ahead
of the live queue" and "reads timing from the SERVER posture", and none elsewhere. The three now
find the module first, so the first case's absence checks also run after the load, where they mean
something. Run on their own under the split setting, the base copies failed 5 of 5 each and the
head passed 5 of 5 each. Plain runs of the three files: 209 passed, nothing on stderr.

**NP-POLISH-V1-1** is for the merge step: two tracks append a section 10 to this file, and since
they branched the integration branch has gained a section 10 of its own, so the merge numbers the
two track sections in merge order. Neither names its own number.

**Checks.** At this round's head `npm run test:strict` passed three times in a row with nothing on
stderr, 13,008 passed and 29 skipped in 1,083 files each time, in 989, 696 and 646 s (load average 5
to 7). The 13 test files this track changed pass 379 of 379 with nothing on stderr; tsc, and eslint
over the 15 files the track changed, are clean.

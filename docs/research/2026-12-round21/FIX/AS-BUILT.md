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

## 10. CI timing failures on 26 December

Track `r21/p6-ci`, from `a16f8992`. The backend job of pull request 166 on `a16f8992` failed two
cases: `test_poller_volume.py::test_a_100000_an_hour_tick_stays_inside_its_bounds` read tick 2 at
8.38 s against its 8 s bound, with 2.95 s in its printed stages, and
`test_source_test_checks.py::test_d9_each_index_privilege_stops[manage_data_stream_lifecycle]` read
C4 `skipped` instead of `fail`. One product change (the cross-source stage below); every other
change is in a test or `conftest.py`.

**The cause: full garbage collections over the session heap.** The suite runs in one process, and
each full collection walks every tracked object while it holds the process, so every event loop
and every bound on the clock stops with it. A full run here in the CI order, on `a16f8992` with a
scratch plugin that logs each collection with the running test and the heap every 500 tests (four
shared processors, other agents' runs beside it, 3,975 s), measured:

| Tests run | Tracked objects | Full collections in the stretch, median and longest |
|---|---|---|
| 500 | 1.21 million | 0.94 s, 1.31 s |
| 3,000 | 1.57 million | 1.77 s, 2.14 s |
| 7,500 | 2.47 million | 3.53 s, 4.28 s |
| 8,000 | 5.27 million | 5.09 s, 6.73 s |
| 9,500 to 19,000 | 5.9 to 7.2 million | 4.6 to 10.2 s, up to 12.2 s |

274 full collections ran during tests, 1,030 s in all (26 percent of the run); 117 took 4 s or
more and 48 took 6 s or more. One of 6.55 s (1,123,071 objects collected) landed inside the poller
volume case: tick 1 read 8.85 s with 2.1 s in its stages, the pause again outside them (the bound
for tick 1 is 15 s, so the case passed there; on CI the pause fell in tick 2). Around the source
test files (97 percent of the run) collections took 7.8 s; in this run none fell inside a group of
`test_source_test_checks.py`, but one did in `test_demo_event_logs.py::test_size_and_build_time`,
which failed: a 3.79 s collection inside the Demo corpus build, which read 4.01 s against 3 s. The
run's two other failures were the sandbox's AWS variables (`test_round3_wave2b_config.py`).

The step at 8,000 tests is three test files that keep their evaluation corpora in module-level
caches, which outlive their files. After a full collection at each file's end, measured alone:
`test_hunt_corpus.py` (its `@cache` corpus builder) left 2,470,831 more tracked objects alive,
`test_hunt_scenarios_contract.py` (`lru_cache` of the loaded corpus) 675,632 and
`test_investigator_logs_corpus.py` (`@cache` of its corpus) 643,696; together a full collection
right after them took 4.36 s, with 4.13 million objects, where it takes 0.33 s with 632,000. They
sit at 41 to 45 percent of the run, before both failing cases.

Ruled out: the poller volume case wires no event funnel, so nothing waits there; of a tick's work
outside the five stages, the cross-source pass took 0.15 to 0.51 s a tick, the poll audit row 0.06
to 0.08 s in tick 1 and nothing later, and the cursor saves under 1 ms, with no sleep, name lookup,
timeout or blocking call among them. In a short session that held the same 4.1 million objects,
the case's ticks spent 0.02 to 0.03 s in collections and none was full, so the pause is not the
poller's own: it falls wherever the session's pending survivors cross the collector's threshold.
Each identity read on the in-memory fake completes in its first step, so `asyncio.wait_for` cannot
time it out across a pause; only the deadline check before the next read can, which is what
skipped C4.

**What changed.**

- `conftest.py` `_steady_source_test_deadlines` (autouse; commit `6a1f7bc7`): `GROUP_DEADLINE_S`
  (every group), `CALL_TIMEOUT_S`, `POSTURE_DEADLINE_S` and `SLOW_CALL_S` read 30 s in the suite,
  as `_steady_starter_budgets` does for the chat starters. It is in `conftest.py` because the key
  check runs on every save of an Elasticsearch, OpenSearch or Wazuh source with a key, in any file.
  A test that sets its own bound keeps it (`test_stalled_cluster_hits_the_deadline` and the route
  file's deadline case keep 0.2 s and 0.1 s), and `test_c21_bands`, which reads the real bands, opts
  out with the new marker `real_source_test_deadlines`. Before: with the first identity read
  blocking the process for 4.2 s, as a collection does, the 14 D9 index privilege cases failed 14
  of 14 with `assert ('skipped' == 'fail'`, as on CI; with one 6.5 s block in each test's first
  fake read over the 13 files that run the groups or the key check, 62 failed and 294 passed.
  After: 14 of 14 pass, and with the same 108 blocks 354 pass and 2 fail, both by design: the
  deadline case keeps its own 0.2 s, and the five feed case bounds its own run's time (next item).
- `conftest.py` `earlier_heap_frozen` (commits `02264ea8`, `4b977f48`): collects the session heap
  once and freezes it (`gc.freeze`) before the test's own fixtures, and unfreezes it afterwards.
  The collector still runs during the test, over what the test allocates, as in the product. Used
  by the poller volume cases (their 15 s and 8 s bounds unchanged), `test_five_feed_run_is_fast`
  (3 s, the sources SPEC's acceptance 6) and `test_size_and_build_time` (3 s). Before, with
  10,000,000 lists held and full collections forced at the point CI's pause fell: the old poller
  case read tick 2 at 10.49 s (four collections of 1.80 to 2.10 s in the cross-source pass) and
  failed `assert 10.486546461004764 <= 8.0`; the five feed run read 3.19 s and the Demo build
  3.13 s (three collections of about 1 s each), both failing `< 3.0`. After, the same collections
  take 0.0 to 0.06 s: tick 2 reads 3.81 s, and both 3 s cases pass.
- `engine/poller.py` (commit `c94476bd`, the product change): `stats["stage_ms"]` gains a sixth
  stage, `cross_source`, so a tick's stages account for its time (tick 2 here: 2.13 s, stages
  2.13 s, `cross_source` 229.4 ms). It was the one pass of a tick with clusters that no stage
  measured, which is why CI's pause read as time "outside the stages". It is not slow: it reads the
  open case for each of the tick's 500 clusters and one page of 200 recent cases, in memory on the
  fake. Nothing but the volume case reads `stage_ms`; SPEC 4.6 of the Round 19 events routing
  package names five stages. Its commit message says the CI pauses landed in this pass; measured,
  they landed outside the five stages, and this pass is the only part of that work that allocates
  much.
- The three corpus files (commit `1f7d3990`): a module-scoped autouse fixture clears each cache
  when its file ends, so each corpus is still built once for its file. After: they leave 2,617, 312
  and 284,582 objects (the last is the app modules that file's lane imports first when it runs
  alone: weak references, builtin methods, functions). With `test_hunt_config.py` and the poller
  volume file, 214 passed and 1 skipped both ways, in 164 s after and 171 s before. Only references
  are dropped.

**The full run after.** The whole suite on the head, in the CI order with the same probe and the
proxy and AWS variables unset: 19,016 passed and 42 skipped, none failed, in 3,268 s. From 9,500
tests on the heap held 2.4 to 3.0 million objects instead of 5.9 to 7.2 million. Full collections
during tests: 385 instead of 274 (a smaller heap reaches the collector's threshold sooner), median
1.76 s instead of 3.34 s, longest 4.71 s instead of 12.2 s, 3 of 4 s or more instead of 117 and
none of 6 s or more instead of 48. Their total, 735 s against 1,030 s, and the run's, 3,268 s
against 3,975 s, come from two runs on a shared machine under different loads, so they are not a
controlled comparison. In the poller volume case the only full collection was the fixture's own,
in setup (1.66 s); tick 2 read 2.25 s with its stages 2.24 s.

**What is left.** The tests that bound their own time on the clock now take `earlier_heap_frozen`
(10.1), and so do those whose short wait a pause can end early (10.2), except those a pause cannot
fail, those on a fake clock and those whose margin is far above any pause measured; limits the
product sets by default and the tests leave alone were not swept (10.2). In the product, the
receiver self check (`engine/receiver_test.py`, UDP) waits 1 s for its own datagram and tests the
deadline before it looks, so a pause of over a second right after the send reads as not received
even when the datagram arrived. Two suite-wide measures are proposed, not made: a `gc.freeze()`
after collection in `conftest.py` would take the 1.2 million objects collection leaves out of every
later full collection, two fifths to a half of each pause on the head; and the rest of the growth,
1.2 to 2.5 million objects by 7,500 tests, is not yet traced to its files. Neither has been measured
over a full run.

### 10.1 The other timed cases

Track `r21/p6-ci2`, from `51ae43f4`. Test signatures only: no product change, no bound changed,
no retry or skip added.

**Which tests took the fixture.** 48 test functions (64 cases with their parameters) in 25 files
now request `earlier_heap_frozen`, first in the signature, before `app_state`, `demo`, `box`, `es`
or any other fixture whose objects the test times. From the list above (18 functions, 33 cases):

- `test_chat_tools_round12_final.py`: `test_log_stats_runs_on_the_long_budget_and_reads_periods_together` (2 s).
- `test_filter_grammar_compile.py`: `test_a_pathological_pattern_over_a_long_value_finishes_at_once` (0.5 s).
- `test_marker_normaliser.py`: `test_pathological_nesting_terminates_without_a_marker` (2 s) and
  `test_pathological_non_ascii_input_terminates` (3 s).
- `test_round16_xfdemo.py`: `test_automatic_runs_and_calls_outside_a_run_never_wait` and
  `test_chat_report_and_runbook_prompts_never_wait_even_inside_a_run` (5 s),
  `test_the_pauses_of_one_run_stay_within_a_share_of_its_time_cap` (0.9 s),
  `test_a_short_time_cap_never_turns_a_paced_demo_run_into_a_timeout` (3 s) and
  `test_an_automatic_demo_run_never_waits` (10 s).
- `test_round21_tour_prefs.py`: `test_a_long_seen_list_is_normalised_in_linear_time` (0.5 s).
- `test_round3_wave2b_netguard.py`: `test_blocking_is_fast_not_a_timeout` (0.5 s) and
  `test_real_keyless_dispatch_on_public_ip_fails_open_fast` (2 s).
- `test_routes_health.py`: `test_a_hanging_dependency_is_an_unknown_within_three_and_a_half_seconds` (3.5 s).
- `test_runbook_lookup_binding.py`: `test_a_long_filter_or_group_by_list_stops_at_the_issue_cap` (0.2 s).
- `test_runbook_lookups_exec.py`: `test_loading_the_case_events_counts_against_the_lookup_bound`
  (0.9 s) and `test_a_lookup_stranded_on_a_closed_loop_is_never_waited_for` (2.5 s).
- `test_runbook_model.py`: `test_validation_of_hostile_text_is_fast` and
  `test_parsing_hostile_lines_is_fast` (3 s).

The sweep's other finds, upper bounds on `perf_counter`, `monotonic`, `time.time`, the loop's
clock or `process_time` that the list did not name (30 functions, 31 cases):

- `test_chat_engine_unlimited.py`: the three Stop cases (1 s) and
  `test_bounded_mode_never_lets_one_call_outlast_the_question` (2 s).
- `test_chat_starters_engine.py`: `test_a_slow_population_read_does_not_drop_the_population_families`
  (the build's real 1.5 s), `test_a_population_read_past_the_build_bound_skips_only_its_families`
  (its other families must answer inside their real 0.8 s) and
  `test_a_background_reading_gives_way_to_a_build` (0.8 s, then 0.05 s).
- `test_chat_starters_route.py`: the Demo and the 20,000 case replies (the best of three under 0.6 s).
- `test_chat_followups.py`: `test_selection_is_bounded_whatever_the_header_and_the_turn_hold` (the
  best of three under 0.05 s).
- `test_round12_agg_final_fixes.py`: `test_a_slow_population_read_never_stalls_the_event_loop` (no
  loop stall of 0.3 s).
- `test_round16_wp06_performance.py`: `test_two_thousand_chunks_answer_in_under_50_ms_warm_on_sqlite`
  (the best of 15).
- `test_round16_xfb_crosscut.py` and `test_round16_investigation_registry.py`: the seven cases that
  wait through their `_wait_for` (2 s on `monotonic`), among them the link write's 0.3 s.
- `test_round21_selection_perf.py`: all three (a 20 ms 95th percentile on `process_time`, 10 s, and
  no loop gap of 0.1 s).
- `test_round21_selection_contract.py`: `test_pattern_glob_matches_case_insensitive_and_linear`
  (0.05 s a shape) and `test_pattern_whole_catalogue_worst_case` (2 s and 0.02 s, best of three).
- `test_runbook_governance.py`: the two reprojection waits (5 s).
- `test_receivers_time_chain.py`: `test_fallback_clock_context` (5 s between the receipt stamp and now).
- `test_investigator_logs_adapter.py`: `test_no_case_deadline_uses_the_lookup_time` (the deadline read
  within 1 s of being set).
- `test_provider_circuit_breaker.py`: `test_the_open_deadline_uses_full_jitter` (1 s of slack over
  the jittered wait).
- `test_source_test_checks.py`: `test_stalled_cluster_hits_the_deadline` (its first search inside
  the group's 0.2 s, from the paragraph above).

**What was left, and why.**

- The nine functions (15 cases) in `test_runbook_model.py` that time through `_timed`, with `_fast`
  and `_grows_linearly`: `_timed` already disables the collector for the timed call
  (`gc.disable()`), so no automatic collection can run inside it, on `thread_time` or on the wall
  clock, and nothing in `backend/app` calls `gc.collect()`. Measured below.
- Lower bounds and brackets, which a pause only satisfies: `elapsed >= _STEP`, the running and
  finish times of `test_a_seeded_demo_reinvestigate_is_running_while_it_waits`,
  `test_rfc3164_gets_receipt_time`, `test_a_kind_list_fetched_before_the_window_end_is_read_again`
  and `test_the_held_back_count_runs_at_most_once_per_five_minutes_per_feed`.
- Bounds a pause only makes easier to meet: `test_no_sent_body_timeout_exceeds_the_call_deadline` (a
  pause lowers the timeouts it sends), `test_a_wait_that_leaves_no_time_is_busy_at_once_and_read_scope_marks_the_record`,
  the route file's `test_deadline_ends_with_skipped_checks` (a pause only skips more),
  `test_a_family_that_raises_or_sleeps_is_skipped` (the evergreen cards come back whatever times
  out) and `test_without_the_published_only_projection_no_reindex_is_asked`.
- Fake or driven clocks: the chat fuse's `_LookupClock`, the starters route's `_monotonic`, the
  metrics, runtime health and read limiter clocks, the circuit breaker's driven clock, and the
  cases in `test_chat_turn_seen.py`, `test_release_discovery.py`, `test_rule_filter_feed_fields.py`
  and `test_demo_native_sources.py`. The attach buffer's `_wall_clock` sets a fake clock 2 s ahead
  of the wall clock; with it set 10 s behind instead, its file passes 102 of 102.
- Margins far above any pause measured (12.2 s before section 10, 4.71 s after): the 60 s job waits
  (`test_round14_bulk_close_job_reason.py`, `test_jobs_request_audit.py`, `test_audit_export.py`,
  `test_job_artifact_permission.py`, `test_jobs_artifact_audit.py`), the Demo reports' 180 s, the
  paced Reinvestigate's 30 s loop, the hunt reads' 20 s deadline, 60 s fresh sign-in windows, a
  30 s code step and token lifetimes in days.
- Not a bound: `test_the_telemetry_route_reads_each_store_once_and_caches` prints its time.
- The timeouts of `asyncio.wait_for` (162 calls in 41 files) and the other short waits are swept
  in 10.2, `test_a_run_without_a_readable_start_or_cap_never_waits` among them.

**Fail before and pass after.** A scratch plugin (not committed) held 10,000,000 lists from the
session's start (10.33 million tracked objects) and, at the first call in the test body of a
function the measured code calls, ran full collections before that call, inside the bound. On the
old signature each took 0.79 to 1.10 s; on the new one 0.0 s (up to 0.003 s in the chat tool case,
and 0.08 to 0.14 s in the Demo client cases, which collect the Demo state the test builds after the
freeze). The same plugin and count, old signature, then new:

| Case | Collections | Old signature | New signature |
|---|---|---|---|
| marker normaliser, nesting (sync) | 4 | 3.45 s, fails `< 2.0` | passes |
| marker normaliser, non-ASCII | 4 | 3.62 s, fails `< 3.0` | passes |
| filter grammar, pathological pattern | 2 | 2.01 s, fails `< 0.5` | passes |
| runbook model hostile text and lines, 11 cases | 4 each | 11 fail `< 3.0` (3.31 to 3.66 s of collections each) | 11 pass, 1 to 4 ms each |
| chat `log_stats` with three periods (async) | 2 | 2.36 s, fails `< 2.0` | passes |
| Demo pauses within the cap's share | 2 | 1.71 s, fails `< 0.9` | passes, 0.50 s |
| Demo short time cap | 4 | 4.85 s, fails `< 3` | passes |
| Demo never waits: four triggers, and the chat and report prompts | 6 | 5 of 5 fail (5.37 and 5.77 s against 5, the others at their 5 s `wait_for`) | 5 pass, 1 to 386 ms |
| automatic Demo run | 11 | fails at its 10 s `wait_for` | passes, 2.05 s |
| chat Stop while the provider is silent | 2 | 1.81 s, fails `< 1.0` | passes |
| chat bounded mode | 3 | 2.85 s, fails `< 2.0` | passes, 0.51 s |
| starters background reading gives way | 1 | 1.46 s, fails `< 0.8` | passes |
| metrics population read, in its worker thread | 1 | a 0.99 s loop stall, fails `< 0.3` | passes |

The `_timed` cases, with the same plugin set to let the measured code's own allocations start the
full collections (the collector's long-lived total reset just before the call and its thresholds at
100, 1 and 1): no collection ran inside `_timed` in any of its 15 cases. As a contrast, with
`gc.disable()` made a no-op, full collections of 0.81 to 0.89 s ran inside it in three
(`test_markdown_links_are_checked_in_linear_time`,
`test_many_duplicate_phases_are_checked_in_linear_time` and
`test_parse_frontmatter_stays_linear_on_long_legacy_documents`). They pass both ways: one
collection of that size fits their 1 s and 2 s budgets, and the linear growth checks take the best
of three.

**File runs.** Each of the 25 files in full, alone, without the plugin: 1,570 passed, none failed
or skipped. All 25 in one process after `test_hunt_corpus.py` and `test_poller_volume.py`: 1,591
passed and 1 skipped (the poller's 1,000,000 an hour case, printed on demand), in 233 s. There, with
a probe that logs every full collection, the 66 cases that run with the fixture saw 23 full
collections in their test bodies, median 0.05 s and longest 0.44 s (the 20,000 case reply, over its
own cases), against 41 in the other cases' bodies, median 0.47 s and longest 1.81 s.

**Cost.** Each case with the fixture collects the session heap once in its setup: 66 collections
in that run, median 0.39 s, 26 s in all, over a heap of up to 0.73 million objects. In a full run,
where section 10 measured a median full collection of 1.76 s after its fixes, the 64 new cases can
add up to about 2 minutes; less in practice, as each forced collection also resets the count that
starts the next automatic one. Not measured over a full run.

### 10.2 The short wait timeouts

Track `r21/p6-ci3`, from `faeace73`. Test signatures only: no product change, no timeout changed,
no retry or skip added.

**What was swept.** Every wait in `backend/tests` and its helper modules that a real-time limit
under 10 s decides: `asyncio.wait_for` (the 162 calls in 41 files of 10.1) and `asyncio.wait` with
a timeout; a thread's `Event.wait` or `join` with a timeout, alone or under `asyncio.to_thread`;
socket timeouts; polling loops on a wall deadline; a real sleep after which the test asserts that
other work is done; a limit a test passes to product code or sets on a product constant (a chat tool
or per-source limit, an investigation cap, `wait_drained`, `cancel_all`, the Logs explorer's
`timeout_s`); and a clock window a test opens (a token 3 s before it expires, the breaker's open
wait, a loop lag bound, the Health reading's 5 s). The tests use no `asyncio.timeout`,
`async_timeout`, `anyio.fail_after` or queue `get(timeout=)`. Limits the product sets by default
and the tests leave alone were not swept (below).

**Why a pause cannot end most of them.** On Python 3.11, CI's, `asyncio.wait_for` sets its timer,
runs the awaited step as a task, and when the timer fires checks that task first: a result that is
ready when the waiting task resumes is returned, however late the timer was. A full collection
stops the loop; after it the overdue timer fires on the next pass and the waiting task resumes on
the pass after, behind any step already queued, so the wait is cut only when the awaited step still
needs three passes of the loop or more. In-memory fakes that never suspend finish in one.
`asyncio.wait` behaves the same way. A thread's wait counts in the kernel and a clock window reads
the clock: neither has that check.

**How it was measured.** A scratch plugin (not committed) held 10,000,000 lists from the session's
start (one full collection over them took 0.74 to 1.08 s) and, in each test body, queued on the
loop at the start of each such wait (`loop.call_soon`: after the wait's timer was set, before the
awaited step's first pass) as many full collections as outlast its timeout, the number fixed from
the time of one. That is the worst place for a pause, with the most of the step still to run. A
first pass paused every wait called from a test file; a second also those in the product modules
that apply the limits the tests set (the chat engine and tools, the pipeline, the log fan-out, the
Logs explorer, the mutation gate, the chat registry and history), a test's own sleeps under 1 s,
and a thread's waits, from another thread. The clock windows took 10.1's target plugin, run at a
chosen call: the second `require_auth`, the first, second or fourth `ProviderHealth.allows`, the
third `complete` of the fake gateway, the third `shared_reading`.

**Classification.** 338 test functions hold such a wait.

- (a) 44 functions, 46 cases: a pause can end the wait early, and the test then fails, reads a
  wrong result or hangs. These took the fixture.
- (b) 36: the limit is what the test checks and expiring is its expected outcome, so a pause only
  ends it sooner: the abandoned call rows and their receipts, the summary 504s, the slow lookup,
  part, case event and breakdown read limits, the time-capped runs left out of a trial, the
  `_interleave` wait in `test_round16_xfb_crosscut.py`, a paused stub search, and two from 10.1's
  list. Where the call must be issued before the limit ends it, it is issued in the call's first
  pass, before the timer can fire.
- (c) 234: 104 where expiry would fail the test but a pause cannot cut the wait, each measured (it
  passed on the old signature with collections longer than its timeout at the start of each of its
  waits, the first six of a test); 77 at 10 s or more (the 60 s job waits, the 30 s trial drains,
  the 10 s guards); 53 on a fake or driven clock, an iteration-count loop (a pause uses up no
  iterations), a lower bound, or no wait at all.
- 24 had the fixture from 10.1.

Of the 162 `wait_for` calls, 56 are at 10 s or more, 7 expire by design and 99 would fail their
test; 37 of those 99 are in the 24 tests a pause at the start of the window broke, and the other 62
in tests it did not.

**Which tests took the fixture.** 44 functions in 22 files, first in the signature. From the first
pass, a test's own waits:

- `test_chat_turn_authority.py`: seven turns the session and account routes stop, each waiting 5 s
  for the stop to end the stream:
  `test_admin_revoke_all_stops_the_turn_mid_call_and_forgets_its_ring`,
  `test_logout_stops_only_the_turns_that_session_started`,
  `test_sign_out_other_devices_keeps_this_devices_turn`,
  `test_disabling_or_deleting_the_account_through_the_routes_stops_its_turns`,
  `test_blocking_chat_answers_401_when_the_session_ends`,
  `test_a_turn_stopped_before_its_first_step_still_ends_cleanly` and
  `test_a_refreshed_session_keeps_its_turn_until_the_refreshed_sign_in_ends`. In five of them the
  wait cut was the one after the stop, and in the blocking one the first, for the provider call to
  start; the turn stopped before its first step has only the one.
- `test_chat_routes_stream.py`: `test_cancel_all_right_after_start_settles_an_unstarted_turn`,
  `test_reset_closing_the_gate_as_a_turn_starts_still_drains` and
  `test_a_turn_cancelled_outside_cancel_all_before_its_first_step_is_settled` (2 s).
- `test_chat_round12_api.py`: `test_the_context_estimate_renders_the_turns_lookups_at_once` (5 s;
  its bounded case was cut, its unlimited one not).
- `test_durable_jobs_adversarial.py`:
  `test_independent_heartbeat_prevents_reclaim_during_blocked_effect` (three of 1 s) and
  `test_factory_closes_existing_sse_before_waiting_for_http_drain` (3 s).
- `test_es_ledger_claims.py`: `test_projection_lease_prevents_rollover_between_concurrent_creates`
  (2 s; after the pause its follower had already finished).
- `test_reports_routes.py`: `test_summary_single_flight_second_request_is_409` (5 s).
- `test_round12_agg_final_fixes.py`: `test_a_windowed_read_never_queues_behind_an_all_time_read`
  (2 s).
- `test_round16_security.py`: `test_b23_one_code_redeemed_twice_concurrently_signs_in_once` (a 5 s
  barrier, both cases).
- `test_round16_wp01_foundations.py`:
  `test_publish_many_delivers_one_frame_with_one_id_to_a_subscriber_on_all_topics` (0.5 and 0.3 s;
  it hangs, below).
- `test_round16_xfb_crosscut.py`:
  `test_a_full_run_with_automation_and_notify_finishes_without_deadlock` (5 s).
- `test_round3_wave1_sse.py`: `test_heartbeat_emitted_on_idle` (3 s).

From the second pass, limits the tests set on product code, and thread waits:

- `test_chat_tools_entity_review.py`:
  `test_a_fan_out_source_that_times_out_is_still_audited_with_its_query` (a 3 s tool limit, 1 s
  a source), `test_a_busy_address_in_a_fan_out_keeps_every_source` (4 s, 2 s a source) and
  `test_a_wide_fan_out_writes_one_row_per_source` (the fan-out's own 8 s a source).
- `test_round3_wave5_isolation.py`: `test_investigation_timeout_accounts_partial_ledger_cost` and
  `test_stale_nrt_ledger_total_never_erases_current_run_cost` (a 1 s investigation cap that their
  first call must finish inside).
- `test_durable_jobs_adversarial.py`:
  `test_factory_http_mutation_gate_drains_and_recovery_paths_stay_bounded` (the gate's 2 s
  `wait_drained`).
- `test_chat_round12_fixes.py`: `test_an_evicted_conversation_is_cleaned_up_off_the_turn_path`
  (`cancel_all(timeout=5)`, then a 0.05 s drain that must find nothing left).
- `test_routes_logs_explore.py`: `test_context_checks_its_parameters_and_writes_event_viewed` and
  `test_a_turned_off_source_is_searched_when_the_query_names_it` (the explorer route's own 8 s).
- Thread waits: `test_round16_security.py::test_b18_a_request_is_answered_while_ten_logins_hash`
  (2 s), `test_export_archive.py::test_cancelled_blocking_writer_finishes_before_archive_unlink`
  (1 and 2 s),
  `test_round21_selection_perf.py::test_cancelled_request_keeps_its_slot_until_the_thread_returns`
  (5 s) and `test_source_key_posture.py::test_reset_cancels_a_refresher_running_on_another_thread`
  (5 s).

Clock windows:

- `test_chat_turn_authority.py`:
  `test_a_token_expiring_during_admission_keeps_the_turn_bound_to_its_sign_in` authenticates 3 s
  before the token expires.
- `test_chat_engine_loop.py::test_turn_timeout_stops_new_steps`: its first lookup batch must start
  inside the turn's 0.01 s.
- `test_provider_circuit_breaker.py`: the seven that check a key is open after it tripped, on
  `_fast()`'s open wait, a draw between 0 and 1 s:
  `test_an_open_breaker_routes_to_needs_human_and_never_closes`,
  `test_open_completion_key_writes_zero_usage_rows_and_one_transition`,
  `test_open_embedding_key_returns_fallback_vectors_and_never_raises`,
  `test_a_partial_per_role_failure_regime_opens_only_the_failing_role`,
  `test_an_operator_defined_role_keys_like_any_other`,
  `test_an_immediate_trip_class_opens_the_coarse_key_across_every_role` and
  `test_a_model_test_bypasses_the_breaker_so_a_fixed_key_is_verifiable`.
- `test_round16_wp06_performance.py::test_the_loop_lag_gauge_rises_with_a_blocking_coroutine`: a
  calm worst lag under 200 ms.
- `test_routes_health.py::test_two_reads_within_five_seconds_build_one_reading`: the reading's 5 s.

**What was left, and why.**

- `test_round16_xfdemo.py::test_a_run_without_a_readable_start_or_cap_never_waits` (4 cases): with
  5.6 to 6.2 s of collections at the start of its 5 s `wait_for`, all four pass on the old
  signature. The Demo provider answers within a pass of the loop, so no pause can end the wait.
- The other 103 measured the same way, among them 32 Logs explorer cases (`tests/explore_support.py`
  gives each source read 5 s; the in-memory reads never suspend) and one that reads nothing, the
  seven fan-outs of `test_engine_extractions.py` (0.05 to 8 s), the gateway's rolled-up calls, the
  provider-entered waits of the other chat turn cases, the realtime frame reads, the step and tool
  limits of `test_chat_engine_loop.py` and `test_chat_engine_unlimited.py`, and the sleeps the chat
  budget, Stop and Logs supersede cases wait out.
- The breaker cases kept a risk the fixture does not remove: their open wait is a draw over 0 to
  1 s, and a draw shorter than the time from the trip to the check half-opens the key with no pause
  at all. `test_the_completion_and_embedding_channels_are_independent` pins the draw at its upper
  bound for that reason. The seven now take the same pin through a fixture in their file,
  `full_open_wait`. None of them waits for its key to half-open (the ones that need a half-open key
  set `open_until` themselves), so the pin costs no time and no bound moves;
  `test_the_open_deadline_uses_full_jitter` keeps the real draw. With a scratch plugin that makes
  every draw one millionth of its range, the seven failed on the old signatures (7 of 7) and pass
  with the pin; the whole file passes 67 of 67 without the plugin.
- Three of the thread waits took the fixture although the plugin's thread mode did not fail them
  (`test_export_archive.py`, `test_round21_selection_perf.py`, `test_source_key_posture.py`). Their
  window is the few milliseconds between a thread starting its wait and the test releasing it, and
  the plugin's collections, on a thread the waiting one started, began after it. A collection that
  starts inside that window and outlasts the limit fails them, and a thread's wait has no check like
  `wait_for`'s.
- Limits the product sets by default and the tests leave alone were not swept. Some are short: the
  runtime health probes (1 to 3 s), a source page part (2 s), the case and Logs event reads (8 s),
  the Logs explorer route (8 s for a search). The three cases the second pass cut at one of them are
  in the list above.

**A hang.** Under the pause,
`test_publish_many_delivers_one_frame_with_one_id_to_a_subscriber_on_all_topics` did not fail: it
hung, the loop idle in `select`, until stopped. Its second `_collect` expects its 0.3 s to run out
after one frame. With the pause, that timer and the frame fall on one pass, the event bus's own
`wait_for` around `sub.drain()` returns the frame and drops the cancellation (a Python 3.11
behaviour, gone in 3.12), and the collector's `async for` goes on waiting through 60 s heartbeats it
skips while its caller waits for it to end. A dump of the tasks 12 s in showed the collector's task
cancelling but still waiting on the generator, and the bus's `drain` pending. With the fixture it
passes.

**Fail before and pass after.** All 22 cases the first pass failed or hung and all 16 of the
second pass pass on the new signature under the same plugin, and so do the targeted ones. The pause
is the collections' time: over the 10,000,000 lists on the old signature (on a shared machine under
load, so longer than their count times 0.8 s), over the test's own objects on the new.

| Case | Old signature | New signature |
|---|---|---|
| heartbeat during a blocked job effect, three 1 s waits | 2.5 to 2.6 s at each, `TimeoutError` | passes, 0.0 s at each |
| factory reset closes the open event stream first, 3 s | 4.1 to 4.5 s, `TimeoutError` | passes, 0.0 s |
| factory mutation gate drain, the gate's 2 s `wait_drained` | 4.1 s in it, `TimeoutError` | passes, 0.0 s |
| admin revoke-all stops a turn mid call, 5 s | 7.5 and 7.7 s, `TimeoutError` at the wait after the stop | passes, 0.001 s at each |
| `cancel_all` right after a turn starts, 2 s | 3.5 s, `TimeoutError` | passes, 0.0 s |
| idle heartbeat frame, 3 s | 4.2 s, `TimeoutError` | passes, 0.0 s |
| one code redeemed twice, a 5 s barrier, both cases | 9.0 to 10.2 s, `TimeoutError` | passes, 0.02 to 0.03 s |
| health while ten logins hash, threads waiting 2 s | 3.5 to 13.3 s beside them, fails "the health check waited for a login's PBKDF2" | passes, 0.01 to 0.17 s |
| token 3 s before it expires | 3.9 s at the second `require_auth`, 401 | passes, 0.05 s |
| breaker open after a trip, seven cases | 1.6 to 1.8 s at the check, 7 of 7 fail | 7 pass, 0.0 to 0.04 s |
| the turn's 0.01 s before its first batch | 0.92 s in the first call, the batch skipped | passes, 0.001 s |
| Health reading inside 5 s | 8.7 s at the third read, built twice | passes, 1.1 s |
| loop lag gauge, calm worst under 200 ms | 1.2 s in the first sleep, fails | passes, 0.0 s |
| publish-many collector, 0.3 s | 0.9 s at its second wait, hangs | passes, 0.0 s |

**File runs.** Each of the 22 files in full, alone, without the plugin: 623 passed, none failed or
skipped. All 22 in one process after `test_hunt_corpus.py` and `test_poller_volume.py`: 644 passed
and 1 skipped (the poller's 1,000,000 an hour case), in 189 s. There, with the probe from 10.1, the
46 new cases saw one full collection in their test bodies (0.0 s), and the 59 cases with the
fixture five (median 0.05 s, longest 0.10 s), against 25 in the other cases' bodies, median 0.50 s
and longest 2.20 s.

**Cost.** Each of the 46 cases collects the session heap once in its setup: 46 collections in that
run, median 0.31 s, longest 0.52 s, 15 s in all, over a heap that held 0.69 million objects at the
run's end. In a
full run, at section 10's median full collection of 1.76 s after its fixes, they can add about 80 s;
less in practice, as each forced collection also resets the count that starts the next automatic
one. Not measured over a full run. The 104 functions a pause cannot cut took no fixture, so they
add nothing.

## 11. I52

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

## 12. I46 and I54

Rulings I46 and I54 of `../SIGNOFF.md` (track `r21/p6-docs`). The only product change is C8's
sentence (V-INGEST-5); everything else is a test, a guard or a page.

**I46, the sweep.** A scratch pytest plugin outside the repository moved the clock every reader
sees, through time-machine installed in a scratch directory (never in the project's environment):
`app.utils.now_utc` (which calls `datetime.now`), `datetime.now` and `utcnow`, `date.today`,
`time.time`, `gmtime`, `localtime` and `strftime`. `time.monotonic` stays real, so asyncio's timers
do. The clock starts at the chosen instant and ticks; the plugin can move it back to that instant
before each test, before each module's first test, or never. Every run below is on a copy of the
base `da99f84c` (1798a715 included). The targeted set is the 223 test files that seed the Demo or
read the calendar (a grep for `enable_demo`, case numbers, reset periods, calendars,
`resolve_window`, hour of week, ISO weeks, SLA clocks, standup and hunt schedules, time windows and
the Demo generators), 9,211 tests; the whole suite is 19,058.

| Instant (UTC) | What ran | Result on the base |
|---|---|---|
| Wall clock, 26 December 2026 near 03:00 | targeted | 9,195 passed, 16 skipped |
| 26 December 2026 01:17 | targeted and `test_hunt_leads.py`, moved back per module | 9,207 passed, 16 skipped |
| 26 December 2026 23:50 | targeted, per module | 9,195 passed, 16 skipped |
| 31 December 2026 01:17 | targeted and `test_hunt_leads.py`, per module | 2 failed (`test_hunt_leads.py`), 9,205 passed |
| 31 December 2026 23:50 | whole suite, moved back per test | 57 failed: 55 in `test_chat_golden_set.py` (the plugin's, below) and 2 in `test_hunt_leads.py` |
| 1 January 2027 00:10 | targeted, per test | 52 failed, all in `test_chat_golden_set.py` (the plugin's) |
| 1 January 2027 00:10 | targeted and `test_hunt_leads.py`, per module | 3 failed: 2 in `test_hunt_leads.py` and 1 timing case (below), 9,204 passed |
| 30 June 2027 12:00 | whole suite, per module | 11 failed in 5 files |
| 29 February 2028 12:00 | whole suite, per module | 12 failed in 6 files |

Every failure that is not the plugin's is a test that assumed where today falls, each confirmed
alone with the clock never moved back and bracketed by the last day it passes and the first it
fails. The product is right in each; each test now pins the clock the code reads or asserts what
holds at any date, as 1798a715 did:

| Test | What it assumed | Fails from (UTC) | Fix |
|---|---|---|---|
| `test_hunt_leads.py`: Suppress, then the suppressed list; Promote, then the promoted list (and, in mid 2027, the metrics read) | the run reviews 14 December 2026 and `GET /api/hunts/leads` lists the 14 reviewed dates up to today | 28 December 2026 | the fixture pins the schedule's and the leads' clocks to the run's fire time (`8c5a2e82`) |
| `test_runbook_trial_shadow.py`: a lower-ranked trial samples a case the first skipped | trials started on 1 and 2 November 2026 still sample (90-day `max_days`) | 30 January 2027 | the trials start two days and one day before now (`67d66543`) |
| `test_investigator_mode_trial.py`: five cases that sample | the comparison started on 16 December 2026 still samples | 16 March 2027 | the comparison starts now (`67d66543`) |
| `test_hunt_finalize_resume.py`, `test_hunt_demo.py`: the metrics month | a run's finalize purges metrics months past retention by the wall clock's date, and the corpus and the Demo starts are in December 2026 | 1 April 2027 | the purge reads the run's own date (`hunt_run_support.purge_on_the_fire_date`, and the Demo test's `_compute`) (`ea5a9348`) |
| `test_runbook_stores.py`: ledger months past retention | `read_ledger_window` keeps the months retained by the store's clock, and the rows are written at 28 October 2026 | 1 October 2027 | the case pins the store's clock to its `NOW` (`29c00ec5`) |

With the fixes `test_hunt_leads.py` passes 12 of 12 on the wall clock, at 31 December 2026 23:50,
1 January 2027 00:10, 30 June 2027 and 29 February 2028, and the other five files pass in full on
the wall clock, on 1 February, 30 June and 31 December 2027 and on 29 February 2028; without them
each fails on the day in the table. The leads' clock pin was tested for need: left unpinned, the
suppression case fails from 14 January 2027 at 06:01 (UTC), once its 30-day suppression, made at
the run's fire time of 15 December 2026 06:01, has expired by the wall clock (it passes at 05:59
and fails at 06:03 that day). The `8c5a2e82` commit message says 20 February 2027, a day it fails
on but not the first; it is not rewritten. On a copy of the fixed tree (`29c00ec5`) the whole
suite passes at both instants it ran at, 19,020 passed and 47 skipped with none failed: started at
29 February 2028 12:00 (3,695 s) and at 31 December 2026 23:50 with the clock moved back per
module (2,779 s). Its nine tests over the base's 19,058 are the I54 guards below.

The plugin's own failures, not findings: `test_chat_golden_set.py` seeds its Demo once per module,
and moving the clock back before each test put that Demo's cases after "now". Alone, with the
clock never moved back, it passes 605 of 605 at 31 December 2026 23:50 and at 1 January 2027 00:10;
alone, moved back per test, 53 fail at 1 January. A control instant before the fixtures' dates (15
June 2026) failed 102 cases in 8 files, each reading dates in that instant's future; the suite never
runs on such a date, so none is a finding (the ledger case is among them and is a finding at its own
date). The one timing case, `test_round16_xfdemo.py`'s "a short time cap never turns a paced Demo run
into a timeout", asserts under 3 s of `time.monotonic`, which the plugin never moves; it took 3.7 s
with the machine's load near 10 and passes alone at that instant and on the wall clock.

**I54.**

* V-INGEST-5 (`cde861c9`): C8's info sentence reads "The Future-dated events check counts the ones
  polling holds back." Its three pins in `test_source_test_checks.py` (two cases) fail with the old
  sentence and pass with the new one (109 of 109). No Console or Help Center page copies it.
* V-INGEST-4 (`b2ba6fb3`): `docs/sources/pull.md` says the check counts, for each feed, the same
  events as that feed's held-back count, that its total counts each index once, and that on a data
  stream a backing index two feeds read is counted under both, so the feeds' counts and the source
  page's **Held until their time** (which adds them up, `heldBackTotal`) can be higher than the
  check's total. A data stream case (per feed 9 and 3 from C24 and from the poll's count; a total of
  9 against 12 added) and a guard that reads the page and `heldBackTotal` are in
  `test_source_test_checks.py`; the guard fails on the old page.
* V2-DOCS-1 and V2-DOCS-3 (`efde87ca`): the two candidate promotion sentences of
  `docs/operations/upgrades.md`, the source build badge of `INSTALL.md` and `README.md`, and Path
  D's Console service excerpt name 0.2.2; lines about the 0.2.1 release itself are unchanged.
  `test_release_version_guards.py` gains the four sentences and their shapes, a scan of the root
  guides by those shapes, and a test that reads Path D's two YAML excerpts against the Compose
  files they quote (version defaults from `deploy/docker-compose.tlsoc.yml`, every other value and
  the authentication lines from `deploy/docker-compose.agnostic.yml`). With the old pages 7 tests
  fail; with the new ones 127 of 127 pass.
* V2-DOCS-2 (`328cb4ac`): `docs/reference/compatibility.md` says a PostgreSQL deployment can read an
  Elasticsearch source, and that version 0.2 registers three pull connectors and reads one:
  OpenSearch and the Wazuh Indexer are registered but not read yet (`read_support` `not_yet`). A test
  in `test_round21_help_center_docs.py` reads the pull connector manifests and the page; it fails on
  the old page, and again with OpenSearch's manifest patched to `supported`.

**The verifier's problems (second round).**

* NP-DOCS-V1-1 (`1db2f9e5`): the leads' clock date above, corrected from a bracket on a scratch copy
  of `ff831285` with that one pin removed.
* NP-DOCS-V1-2 (`93aaa3eb`): the README's first stage said "Three pull connectors read your SIEM or
  log store"; it now says three are registered, this backend reads Elasticsearch, and OpenSearch
  and the Wazuh indexer can be saved but are not read yet. The guard in
  `test_round21_help_center_docs.py` now reads the README and the compatibility page against the
  pull connector manifests: no sentence or table row names a connector marked `not_yet` beside a
  read verb without saying it is not read, and none counts more pull connectors reading than read.
  It fails on the old README and on the old compatibility page, and a second case shows it flags
  each shape the pages used. The same claim on `DEPLOY.md` ("One deployment can read from
  Elasticsearch, OpenSearch, Wazuh"), `docs/concepts/architecture.md` (stage 1, "reads security
  sources through 3 pull connectors") and `docs/ENVIRONMENT.md` ("Pull sources today:
  Elasticsearch / OpenSearch / Wazuh") is outside this track's files and is left for a ruling; run
  over those pages, the guard flags the first two and not the third, which has no read verb.
* NP-DOCS-V1-3 (`b76cea01`): the compatibility page said Agentic SOC registers 19 enrichment
  provider classes; it now says 38 built-in ones, the length of
  `enrichment/providers.BUILTIN_PROVIDERS`, which a test reads.

## 13. I66 to I69

Track `r21/p7-btiming`, from `59904823`. Two product changes, the UDP self check in
`engine/receiver_test.py` and the subscriber's wait in `realtime.py`; everything else is in tests
and `conftest.py`. No product limit and no test bound changed, and nothing was skipped or retried.
Commits: `3e330b77` (I66), `e12378eb` (I67), `47026ddc` and `91051617` (I68), `993be398` and
`ce577bfa` (I69). Python here is 3.11.18; CI pins `PYTHON_VERSION` 3.11.

### 13.1 I66: the UDP self check looks once more after its deadline

The receiver reads its datagrams on the event loop the check runs on. The check tested its 1 s
deadline before each look, so a pause of the whole process longer than the wait, right after the
send, ended the loop before the receiver had read the datagram and reported it as not received.
Each look now follows a `sleep(0.05)` that lets the receiver run, and the deadline is tested after
the look, so the last look always comes after the deadline has passed. The wait is still 1 s.

`test_receiver_checks.py::test_a_pause_after_the_send_still_finds_the_datagram` blocks the process
for 1.2 s in the first callback after the send and, in its second case, inside the first look.
Before, both cases failed (`R4` read `fail`); after, both pass.
`test_an_unanswered_datagram_is_reported_after_the_one_second_wait` shows that a check nothing
answers still waits at least 1 s and says "The listener did not answer a test from this backend."

### 13.2 I67: the realtime bus never loses a cancellation

On Python 3.11, `asyncio.wait_for` runs the awaited step as a task of its own and waits on a
separate future. When the waiting task is cancelled and the step is already done, it returns the
step's result and the cancellation is gone. In `EventBus.subscribe`, a frame published and the
subscriber's task cancelled on one loop pass (its client gone) therefore returned the frame, and the
stream went on waiting through its heartbeats. The wait is now `async with asyncio.timeout(...)`
around `await sub.drain()`. The drain is awaited in the subscriber's own task, so a cancellation
either cancels the future the drain waits on or, when that future is already done, makes the task
raise `CancelledError` at its next step: it always reaches the stream. The timeout's own expiry is
a cancellation too, and `Timeout.__aexit__` turns it into `TimeoutError` only while the task's
cancel count shows no other request (`uncancel()` no higher than at entry); an outside cancellation
on the same pass keeps the count above that and goes on as `CancelledError`. That is the code of
3.11.18, and from 3.12 on `wait_for` is itself written on `asyncio.timeout`, so the bus behaves the
same on both. The other candidate, a check of `cancelling()` after `wait_for`, would have to
re-raise by hand what `asyncio.timeout` already raises. Frames, ids, replay and heartbeats are
unchanged; in a race where the heartbeat deadline and a frame land on one pass, the heartbeat can
now come first, as it already did on 3.12.

`test_round3_wave1_sse.py::test_a_subscriber_cancelled_as_a_frame_lands_ends_at_once` publishes a
frame and cancels the subscriber on one pass, in its second case with the 1 s heartbeat timer due
on that pass too (a 1.05 s block), and gives the task 3 s to end, so the old behaviour fails
instead of hanging the suite. Before, both cases failed with "the subscriber went on after its
cancellation" and two heartbeats after the frame; after, both pass. With the pause plugin of 10.2
(10,000,000 lists held, a pause past each wait's limit queued at its start) and
`earlier_heap_frozen` taken off
`test_publish_many_delivers_one_frame_with_one_id_to_a_subscriber_on_all_topics`, the old bus hung
after its two pauses (1.44 s and 1.40 s at its 0.5 s and 0.3 s waits) until the run was stopped at
90 s; the new one passes, with pauses of 2.83 s and 1.21 s. The test keeps the fixture. Every test
file that touches the bus or the event stream, 33 files, passes on the head: 1,097 passed.

### 13.3 I68: the short limits the product sets by default

**What was swept.** A scratch plugin over a full run in the CI order recorded each wait under 10 s
that code in `backend/app` starts (`asyncio.wait_for`, `asyncio.wait` with a timeout,
`asyncio.timeout`) with the test that reached it: 51 sites in 1,786 test cases.

- The modules the ruling names (the runtime health probes, a source page's parts, the case and Logs
  event reads, the Logs explorer search): 15 sites, reached by 181 cases, 136 of them at a product
  default.
- Twelve other sites that apply a product default: the Knowledge case labels' 0.3 s read
  (`api/case_labels.py`), the chat starters' 0.5 s wait for the daily review's store and their
  refresher's 2 s shutdown wait, the held-back count's 5 s request (`connectors/elastic.py`) and the
  5 s wait for cancelled counts (`connectors/future_dated.py`), the log fan-out's 8 s read a source
  (two sites in `engine/log_rows.py`), the TCP receiver self check's 2 s connect, the release
  discovery's 5 s request, the 8 s guard of the rules routes (`api/routes_rules.py`), the key
  posture refresher's 1 s stop and the source test's 2 s and 3 s call limits: 371 cases, 270
  functions in 56 files.
- The jobs runner's 0.5 s idle wait (`engine/jobs.py`), reached by 1,398 cases: it is how the
  runner idles, and when it expires the runner only looks again.
- The rest take limits the tests set (chat tool and turn limits, investigation request timeouts,
  drain bounds, the starters' build budgets under `real_starter_budgets`): 10.2's sweep.

Two kinds of short window a test reads on the real clock without a wait were found by reading the
modules: the 5 s case page, population and breakdown caches (`api/metrics_shared.py`,
`api/routes_metrics.py`) and the Demo's 5 s manual incident cooldown (`engine/demo_runtime.py`).
The Health reading's 5 s is in 10.2.

**How it was measured.** The pause plugin of 10.2, with two changes. One pause a loop pass: a wait
that starts while a pause is queued and has not run raises that pause's limit instead of queueing
another, as one collection holds every waiting coroutine at once. And a pause stops once it has
outlasted its limit by 0.25 s, or once it has run 2.5 times the count of full collections that would
outlast it at the speed of the first, so over a frozen heap it stays that count of short
collections. Every pause in a case without the fixture outlasted its limit. The windows took the
target plugin at a chosen call: the second or third read inside a cache's 5 s, the second trigger of
an incident.

**Classification.**

- (a) 22 functions a pause failed. They take `earlier_heap_frozen`, requested first, or a clock that
  stands still. In `47026ddc`: the Health sampler read a third store probe (the pauses at its probe
  waits added up past the route probe's 10 s window, `ROUTE_PROBE_TTL_S`, between the first tick's
  store probe and a later tick's collect, which then probed the store again; that window is not a
  product default under 10 s, and the fixture is still the right change, NP-BTIMING-V2-1), a source
  page lost its cases part, and four reads through the 5 s caches read the store again. In
  `91051617`: `test_receiver_checks.py::test_tls_self_check_is_a_tcp_connect` (the connect cut,
  `fail`), three cases of `test_poll_future_dated.py` that hold a held-back count in flight (its 5 s
  request cut, so the count was no longer running), nine cases of `test_round19_rag_case_labels.py`
  (the 0.3 s read cut, so no labels), and the three Demo incident cases, whose second trigger was
  not refused. Two of those take the fixture;
  `test_demo_native_sources.py::test_manual_incident_is_five_source_zero_network_and_cooldown_aware`
  builds its own `DemoSimulator` and gives it a clock that stands still (`monotonic=`), as
  `test_seeded_manual_incident_cooldown_expires_on_monotonic_time` already did.
- (b) The jobs runner's idle wait.
- (c) The rest passed with a pause past each limit: in the named modules, 510 of the 512 tests of
  the 31 files that reach them; of the twelve other sites, 246 functions without the fixture, whose
  read finished within its first pass of the loop, so the timer had nothing to cut, or whose outcome
  holds whether the read finishes or not.
  `test_chat_entity_ask.py::test_every_kind_answers_in_demo_without_sending_the_value_out` passes
  for all seven kinds under one pause of 8.7 to 9.4 s at its fan-out. With a pause queued for each
  of its six reads (six in a row, about 100 s) five kinds failed at the chat tool's own 45 s lookup
  limit, which is not a limit under 10 s.
- 11 functions of the twelve sites already took the fixture (10.1, 10.2). Three of them failed under
  the plugin only because it forces collections over their own heap in each try, with the machine's
  load near 11: the starters route's Demo and 20,000 case replies (0.62 s and 0.72 s against 0.6 s,
  best of three, one forced collection of 0.03 to 0.17 s in each try) and `test_round16_xfdemo.py`'s
  short time cap (3.2 s against 3 s). Without the plugin, at a load of 16, all three pass.

The commit message of `47026ddc` counts 117 cases at the named limits' defaults; recounted from the
census at the product's default values it is 136, and both passes ran every test of the files.

**Fail before and pass after.** The same plugin and the same pauses, on the old test, then the new.

| Case | Pause at | Old test | New test |
|---|---|---|---|
| Health sampler, a store probe every third tick | each 1.5 to 2.5 s probe wait | 2.4 to 4.3 s at each, adding up past the route probe's 10 s window (`ROUTE_PROBE_TTL_S`) between the first tick's store probe and a later tick's collect: a third probe, fails `== 2` | passes, 0.05 to 0.28 s |
| source page cases part, 2 s | the part's wait | 3.2 s, `KeyError: 'per_day'` | passes, 0.24 to 0.39 s |
| case page cache, 5 s | the second read | 5.3 s, the store read twice | passes, 0.00 s |
| population cache, five routes in one burst | the second population read | 5.8 s, a third read | passes, 0.14 s |
| population cache, single flight | the third read | 5.6 s, read again | passes, 0.00 s |
| breakdown answer, 5 s | the second answer | 6.6 s, read again | passes, 0.08 s |
| TCP receiver self check, 2 s connect | the connect | 4.2 s, `fail` | passes, 0.00 s |
| held-back count in flight, 5 s request, three cases | the request | 5.7 to 7.1 s, the count not running | pass, 0.00 to 0.01 s |
| Knowledge case labels, 0.3 s, nine cases | the read | 0.9 to 1.5 s, no labels | pass, 0.00 to 0.31 s |
| Demo incident cooldown, 5 s, three cases | the second trigger | 8.3 to 10.2 s, triggered again | pass: 3.4 and 3.8 s over the test's own heap; the third on its still clock |

**What is left.** `test_round19_rag_case_labels.py::test_demo_mode_reads_the_demo_case_store` turns
the Demo on inside the test, after the freeze, so the Demo is the test's own heap: under three
forced collections of it in a row (0.31 s, the plugin's 2.5 times count) its 0.3 s read is still
cut; under the count that would outlast 0.3 s over the earlier heap (two collections, 0.28 s) it
passes, and with no fixture one collection of that heap (1.08 s) fails it. The jobs idle wait is not
swept; a pause only makes it look again.

### 13.4 I69: a session freeze, and what the tests keep alive

**The session freeze.** `pytest_collection_finish` in `conftest.py` collects once and freezes
(`gc.freeze`) the heap collection leaves, about 1.15 million objects that live for the whole run
(the app, every test module, every test item), so no later full collection walks it again.
`earlier_heap_frozen` used to unfreeze after its test, and `gc.unfreeze()` releases every frozen
object, the session's too; the collector cannot release a part. While the session freeze is on, the
fixture now leaves its own freeze in place and marks the file, and when the file ends
`_refreeze_session_heap` unfreezes, collects and freezes again. It runs from a
`pytest_runtest_protocol` wrapper once the file's last test has let go of its fixture values
(`00b72cda`); in `ce577bfa` it ran inside that test's teardown, which still held them, and froze
them again (13.5). So what the fixture froze and the file then dropped (a file's module fixtures,
cycles among its app objects) is collected once, at the file's end, and is not kept to the end of
the run. Without the session freeze the fixture unfreezes as before.
`test_conftest_heap_freeze.py` holds both: the session freeze is in place, the fixture keeps it
and marks the file, a cycle the fixture froze and the test dropped is out of every collection's
reach until the refreeze and gone after it, and a cycle a test makes is still collected. Before
the refreeze (the first design, which only skipped the unfreeze), a scratch pair of files showed
the cycle the first file froze and dropped still alive in the second: 1 failed; with it, 3 passed.

**The full runs.** Two pairs, each run at the same time on this machine (four shared processors,
other agents' runs beside them), in the CI order (`python -m pytest -q` from `backend`, with the
repository's `addopts`), with a probe that times every collection through `gc.callbacks`.

| | Base, no freeze | Base, first freeze design | Head, no freeze | Head, as committed |
|---|---|---|---|---|
| Commit | `59904823` | `59904823` | `ce577bfa` | `ce577bfa` |
| Result | 19,031 passed, 42 skipped | 19,030 passed, 42 skipped, 1 failed | 19,036 passed, 42 skipped | 19,041 passed, 42 skipped |
| Run | 5,157 s | 4,756 s | 3,899 s | 3,599 s |
| Collections, all generations | 555,217, 1,474 s | 561,541, 977 s | 534,628, 1,031 s | 537,914, 684 s |
| Longest collection | 9.13 s | 3.52 s | 3.52 s | 2.63 s |
| Full collections during tests | 486, 1,285 s, median 2.59 s | 3,363, 776 s, median 0.16 s | 610, 912 s, median 1.48 s | 3,205, 563 s, median 0.10 s |
| Of 2 s or more | 306 | 12 | 69 | 3 |
| Peak memory | 2,208 MB | 2,016 MB | 1,951 MB | 1,915 MB |

The first pair ran from 14:26 UTC on the base, before the release below and the refreeze (the
fixture then only skipped its unfreeze). The second ran from 17:15 UTC on `ce577bfa`; its run
without the freeze is the same tree with `pytest_collection_finish` freezing nothing and
`test_conftest_heap_freeze.py`, which tests the freeze, taken out (five tests, hence 19,036). The
session freeze took 1,151,151 objects. With it, full collections come far more often and each is far
shorter: Python 3.11 starts one when the objects that survived since the last one exceed a quarter
of those it then held, and frozen objects are not counted, so the quarter is a quarter of a much
smaller heap. The refreeze ran at the end of the 54 files that froze their earlier heap: 54 full
collections over the whole heap, 65.6 s in all and 1.89 s at most, in teardown, where no test is
timed. At the end of the run with the freeze, 1,743,275 objects were frozen; one collection after
unfreezing them found 414,789 unreachable, against 342,398 at the end of the run without it, and 15
descriptors were open in both. Between the pairs the release, the I68 fixtures and the machine's
load changed, so the pairs are not a controlled comparison of each other; within a pair both runs
shared the same hours.

The one failure of the first pair,
`test_runbooks_everywhere.py::test_the_demo_seed_attaches_runs_to_the_cases_a_person_works`,
compared two ISO times as text: a step capped at the plan's now reads `...:55Z` when that now falls
on a whole second, and as text it sorts after a now in the same second with a fraction
(`...:55.008693Z`). It failed whenever the check ran within that second, freeze or not; `993be398`
compares the instants (with a scratch clock on a whole second and the check 8.693 ms later it fails
before and passes after).

**What else kept the heap growing.** A full collection at the end of each file, over the first 245
files (8,600 tests) on the base, then with the release below (the figure is the tracked objects
alive after that collection, frozen ones aside):

| Tests run | Base | With the release |
|---|---|---|
| collection | 773,630 | 775,063 |
| 3,390 (after `test_chat_golden_set.py`) | 1,727,548 | 1,090,574 |
| 6,041 | 1,855,657 | 1,166,324 |
| 7,456 (after `test_hunt_audit_before_send.py`) | 2,097,121 | 1,399,504 |
| 7,503 | 2,100,107 | 1,400,852 |

By 7,500 tests the base had grown 1.33 million objects over the heap collection leaves; the top
files: `test_chat_golden_set.py` (596,350), `test_hunt_audit_before_send.py` (105,788),
`test_audit_record_fields.py` (93,750), `test_chat_entity_ask.py` (41,159), `test_audit_export.py`
(38,786), `test_chat_starters_engine.py` (34,179), `test_analyst_classification_wins.py` (30,335),
`test_demo_native_sources.py` (27,877), `test_g1_ground_truth_intake.py` (20,002) and
`test_audit_read_api.py` (18,333). After the golden set, a walk from every module's globals found
its retained objects in three product caches, none in a test module:

- `app.stores.chat_feedback._STORES`, and the same registry in `chat_starters`, `hunts` and
  `source_tests` (205,040 and 55,706 objects there): each maps a KV store weakly to a value that
  holds that store (`ChatFeedbackStore(kv)` keeps `self._kv`), so no entry ever goes, and every
  app a test built stayed alive with its store.
- `app.engine.demo_hunts._TASKS` (321,272 objects): the Demo's computed hunt reports keep the whole
  Demo they were computed on until another Demo computes its own (it holds one).

The release (`ce577bfa`): a module autouse fixture in `conftest.py` clears the four registries and
calls `demo_hunts.reset()` when each file ends, after the file's own module fixtures, as `1f7d3990`
did for the corpus files; each is filled again on its next use. With it the golden set leaves
14,396 objects instead of 596,350, `test_chat_entity_ask.py` 8,419 instead of 41,159, and at 7,503
tests the heap holds 0.63 million objects over collection instead of 1.33 million (0.52 million
without the one app the limiter holds there, below). What is left, by
its holders after the release: `app.main` (88,000 objects, the app built at import, constant), the
LangGraph and LangChain module caches (99,000, bounded: `_create_model_cached` keeps 256 models),
pytest's own reports (`terminalreporter.stats`, about 12 objects a test, 89,000 by 7,900 tests), the
in-memory Elasticsearch fake's `_str_comparable` cache (bounded at 262,144 entries), and
`source_read_limiter.LIMITER`, which holds the last app that configured it through its bound
methods: 105,000 objects at `test_hunt_audit_before_send.py`, released when the next app reads the
limiter (102,849 fewer at `test_hunt_chat_words.py`), so one app at a time.

**Setup collection cost.** Over the head pair, the collections that landed in fixture setup took
516.9 s without the freeze: 214,325 in all, most of them of the young generations, and 305 full
ones, 467.2 s, of which 134 forced by `earlier_heap_frozen` (168.5 s, median 1.22 s, longest 2.10 s)
and 171 automatic (298.7 s). With the freeze, 275.6 s: 1,326 full ones, 223.9 s, of which 136 forced
(7.8 s in all, median 0.00 s, longest 0.60 s, since they walk only what was allocated after the last
freeze) and 1,190 automatic (216.1 s). On the base pair the forced ones were 113, 275.3 s (median
2.31 s) without the freeze and 7.4 s with it. The refreeze adds the 65.6 s above, at the ends of
files.

**Adoption.** Adopted (`ce577bfa`). On the head the run with the freeze passes, 19,041 passed and
42 skipped with none failed, and its longest collection falls from 3.52 s to 2.63 s; the
collections' total falls from 1,031 s to 684 s, full ones of 2 s or more from 69 to 3, and the run
from 3,899 s to 3,599 s. The figures beyond the longest pause come from two runs beside other
agents' work, so they are indicative. `earlier_heap_frozen` keeps working with it, as above.

**For a ruling.** The four KV store registries keep every store they ever saw: in the product a
store lives as long as its app state, so this holds the Demo's store and data after Demo Mode is
turned off or reset until the process ends (one more for each Demo start). A `WeakKeyDictionary`
whose value does not hold its key, or a value that holds the store weakly, would let them go. That
is product code outside this track and is not changed here.

### 13.5 Second round

The first round's verifier confirmed I66 to I69 as fixed and found two new problems. This round
changes no product code. Commits: `00b72cda` (NP-BTIMING-V1-1) and this record.

**NP-BTIMING-V1-1: the refreeze ran too early.** In `ce577bfa` the refreeze ran in the teardown of
`_release_what_the_file_kept`, inside the teardown phase of the file's last test. pytest clears a
test's fixture values (`item.funcargs`) only after that whole phase, so what the last test took,
its module fixtures among them, was still referenced there and was frozen again: garbage that no
later collection reached until a later file that froze its earlier heap refroze, or the run
ended. The refreeze now runs from a `pytest_runtest_protocol` wrapper in `conftest.py`, after the
test's protocol, when the next test is in another file or there is none; the cache release stays
in the module fixture's teardown. pytest's warnings wrapper for the test is outside it (it is
`tryfirst`), so a warning a collected object raises is still recorded against that test; an
exception raised in a `__del__` during the refreeze now reaches Python's own hook instead of
pytest's per phase catcher, as one raised in any automatic collection between phases does.

A scratch probe file run after a target file (it collects, unfreezes, collects again and counts
what it found) read 26,592 frozen unreachable objects after `test_source_insights.py` and 26,315
after `test_demo_api_integration.py` with the `ce577bfa` conftest put back in place, as the
verifier found, and 0 and 0 with `00b72cda`. The new
`test_a_file_s_frozen_heap_is_collected_once_its_last_test_lets_go` runs the wiring in a pytest run
of its own, in a subprocess with this conftest, over three files: the first file's last test holds a
module fixture's cycle beside `earlier_heap_frozen`, the second file checks that the cycle is
collected, and a plugin checks at the end of the run that the third file's cycle is gone too. With
the `ce577bfa` conftest put back: 1 failed, the inner run reading `(1, {'a': True, 'c': False})`
(the second file found the first file's cycle alive, and the third file's was alive at the end);
with `00b72cda`: the file's 6 passed.

**The full runs.** The first round's head `6a65f2ae` and `00b72cda`, each from `git archive` (with
no `.git`, so five more tests skip than in a checkout), ran at the same time in the CI order with
the collection probe, beside other agents' work: 19,036 passed and 47 skipped, against 19,037 passed
(the new test) and 47 skipped, none failed in either; 3,142 s against 3,145 s; the collections
604.5 s against 602.4 s, the longest 1.94 s against 1.84 s, none of 2 s or more in either; peak
memory 1,952 MB against 1,942 MB. The 54 refreezes took 61.6 s inside teardown before and 62.5 s
between tests now, and the collections in teardown fell from 63.8 s to 2.8 s. At each run's end one
collection after unfreezing found 474,584 and 474,373 unreachable objects: before, what a file's
last test held stayed frozen only until the next file that froze its earlier heap refroze, so the
run as a whole barely changes; what changes is that it goes at its own file's end, as the probe
above shows. The track's tests, the 14 test files this track changed and the 49 realtime, SSE and
receiver files (60 files, as three are both), passed 2,001 of 2,001 at `00b72cda` while both runs
went on.

**NP-BTIMING-V1-2: the store registries.** Confirmed again with a scratch script: for each of
`chat_feedback`, `chat_starters`, `hunts` and `source_tests`, a KV store passed to its
`*_store_for` and then dropped is still alive after `gc.collect()`, its registry holding one entry.
That is product code in `backend/app/stores/`, outside this track's scope, so it is not changed here
and stays for a ruling, as the "For a ruling" paragraph above says. No product caller keeps one of
these stores past the call that asked for it (none of the 20 call sites in `backend/app` outside
the four modules does), so a value that holds its KV weakly, or a registry keyed by id with a
`weakref.finalize` as `engine/source_posture.py` has, would not leave a caller with a dead store;
the ruling should say which, with a test that a dropped KV leaves the registry.

## 14. I57 and I58

Rulings I57 and I58 of `../SIGNOFF.md` (track `r21/p7-ctests`), NP-POLISH-V2-1 and NP-POLISH-V2-2
of `../INT.md`. No product code changed; each change is in a Console test.

**Section 11's sweep ran in file order.** The I52 sweep in section 11 ran each of its files whole,
its cases in file order, under both of its models. A case that is safe only because an earlier case
in its file has already drawn a lazy layer, loaded a chunk or settled a read passes there and fails
when it runs alone or first (NP-POLISH-V2-1). The sweep below runs each case alone and the files in
shuffled order.

**The models.** Two scratch models outside the repository, on the pattern of section 11's, in a
Vitest config that extends the tree's own; a setup file in every run fails the file when the model
it asks for is not in force.

* L, the late layer: Radix's dismissable layer is rewritten through Vite so that a layer whose first
  render commits outside act is not ready for 300 ms whatever re-renders it: it is not the top layer
  for Escape, it ignores an outside press, a modal one keeps `pointer-events: none`, and its outside
  press listener starts 300 ms late. A layer first drawn inside act is ready at once.
* S, the scheduler: React's `scheduler` package is rewritten as Node loads it, so each slice of work
  starts 2 to 6 ms late on a timer, the delay drawn from a seeded generator, and runs one task; a
  commit, its effects and the render an effect asks for land in separate late slices. Work inside
  act never reaches the scheduler. A second setting starts each slice 15 to 30 ms late (I58 below).

"Base" below is a copy of the file as it stood before this track changed it (the track's base is
`59904823`), run beside the head file in the same Vitest run; "alone" is one case per run
(`vitest -t`).

**The four named cases.** Each alone, five runs a side:

| Case | L: base | head | S: base | head |
|---|---|---|---|---|
| round12-message, retries a failed lookup and returns focus to Inspect | failed 5 of 5 | passed 5 of 5 | failed 5 of 5 | passed 5 of 5 |
| round12-message, quotes the clarified question plus the pick | failed 5 of 5 | passed 5 of 5 | passed 5 of 5 | passed 5 of 5 |
| RuleLink.hosts, a letter typed in the rule sheet, and Escape | failed 4 of 5 | passed 5 of 5 | passed 5 of 5 | passed 5 of 5 |
| CaseDetail.requested-tab, Loading the trace | passed 5 of 5 | passed 5 of 5 | failed 5 of 5 | passed 5 of 5 |

At the base, after Escape focus was not back on Inspect, or the dialog or sheet was still open (the
first three now wait with `layerReady`); under S the status was read before it drew ("Unable to find
an accessible element with the role status and name Loading the trace"; the case now finds it, then
waits for the empty count slot it reads). Run alone without a model, the two round12-message cases
and the trace read passed at the base in two runs of two.

**The sweep.** A static pass picked 234 Console test files that press Escape, press outside a layer,
click inside a layer they found, or read state at once after waiting for something else. Their 733
such cases (in 190 files) each ran alone under L and under S. A static pass misses some reads, so
the other 851 Console test files ran whole, once under each model. Then the files ran with files and
cases shuffled (`--sequence.shuffle`): the 234 (235 once the placeholder file below was added), then
the whole suite. Each case that failed ran again alone, and its file alone shuffled with the same
seed, under the model and without one, to tell order or a missing wait from load or the model: a
case that failed only in a whole run on a busy machine and passed every rerun is not changed here
(below). Each run was at the head with the fixes before it:

| Run | Cases | Failed | Taken as |
|---|---|---|---|
| Each case alone, L; S | 733 | 29; 23 (20 and 14 at the five second case limit) | fixed below, or load |
| The other 851 files whole, S; L | 9,148; 9,143 | 2; 4 and one file | fixed below, or the model |
| 234 files shuffled, L, seed 1101 | 3,904 | 47 (load near 20, nearly all at the case limit) | fixed below, or load |
| 234 files shuffled, L 2202; S 3303; S 4404 | 3,904 | 5; 6; 5 | fixed below, or load |
| 235 files shuffled, L 5505 | 3,904 | 35 in five files | fixed below (`1d0d59f6`, `00e83849`) |
| 235 files shuffled, S 6606 | 3,904 | 3 | load or the model (below) |
| 235 files shuffled, no model 7707 | 3,904 | 0 | |
| 235 files shuffled, L 9909 | 3,904 | 1 | the `Wizard.round14` artefact of L (below) |
| 235 files shuffled, S 1212 | 3,904 | 5 | `Sources.save-window` fixed (`c5d33e67`); four load or the model |
| Whole suite shuffled, S 2468 | 13,051 | 4 | three fixed (`04545591`); `HuntsPage.states`, the model |
| Whole suite shuffled, S 2468 again | 13,050 | 2 | the model (`HuntsPage.states`, `Tuning.render`) |
| Whole suite shuffled, no model 3579 | 13,050 | 9 in seven files | fixed (`c430728c`) |
| Whole suite shuffled, no model 4680 | 13,048 | 0 | |
| Whole suite shuffled, no model 5791 | 13,048 | 1 | fixed (`9863c406`) |
| Whole suite shuffled, S 6802 | 13,048 | 4 | fixed (`969dc698`) |
| Whole suite shuffled, no model 7913 | 13,051 | 0 | |
| Whole suite shuffled, S 8024 | 13,051 | 2 | fixed (`9054e771`) |

The whole runs before the last two used the list of 1,085 files the sweep began with, which the
three files added after the placeholders file (case-hover.loaded, dashboard-widget-grid.keyboard and
LoadingNumeral.countup) were not in (they ran in shuffled runs of their own, under S and L with
seeds 3579 and 4680, and without a model over eight seeds or more); the last two use all 1,088
files. The section adds four files in all: the placeholders file came first and was in the list
(NP-CTESTS-V2-1).
Each whole run under S found fewer such cases than the one before, but the last still found two, so
more seeds may still find some. Nor was the sweep complete: its static pass chose 733 cases, and
the verifier's own models then found six cases of the shape that it had not reached (round two,
below).

**Fixed.** Each is fixed the way the four are: a press inside a layer, or Escape, waits with
`layerReady`; a read waits for what it reads; an order dependence is taken out. No assertion was
loosened. Some were restated or added: the three modified click cases no longer assert what
`fireEvent.click` returns but the same thing, through a window listener that records whether the
router let each click through; `glyph` adds a check that the title reads as before once the
composer has written it; and reads that raced now wait for what they read (`waitFor` or `findBy` in
place of a read at once). The four named cases are `6765a165`; the sweep's fixes are `0597e4f6`
(layers), `0f6058ae` (reads), `4004dadf` (the modified click) and `a6546074` (the placeholders),
and from the later shuffled runs `1d0d59f6` (three cases that left state for the next), `00e83849`
(two layers), `c5d33e67` (the save window), and from the whole suite's runs `04545591` (three),
`c430728c` (seven files), `9863c406` (the chat activity effects), `969dc698` (four reads) and
`9054e771` (two).

| Case | Shape | Base | Head |
|---|---|---|---|
| SelectionCards, Change how runbooks are chosen? | Escape, alert dialog | L alone: failed 4 of 5 | passed 5 of 5 |
| round14-drill.render, opens a level with its disclosure | Escape, dialog | L: failed 4 of 5; S: failed 2 of 5 | passed 5 of 5 each |
| round12-message, names the answer in an Explain request | Escape, step inspector | L: failed 3 of 5 | passed 5 of 5 |
| round12-message, names which of several answers | Escape, step inspector | L: failed 4 of 5 | passed 5 of 5 |
| inspector-host, returns focus to the Inspect button | Escape, step inspector | L: failed 5 of 5; S: failed 5 of 5 | passed 5 of 5 each |
| RuleLink, focus on the rule link after a refresh | Escape, rule sheet | L: failed 2 of 5 | passed 5 of 5 |
| round14-entity-rules, a link in the rule sheet | click, rule sheet | L: failed 5 of 5 | passed 5 of 5 |
| metrics-explain, TimingExplain lists the cases | click, samples sheet | S: failed 5 of 5 | passed 5 of 5 |
| TestPanel, two cases | read, the announcement | S: failed 3 of 3 each | passed 3 of 3 each |
| RunbookEditor, 19 cases | read, the loaded editor | S: failed 3 of 3 each | passed 3 of 3 each |
| CaseDetail.summary-sheets, View record closes the review sheet | read, Start review | S: failed 3 of 3 | passed 3 of 3 |
| appshell.search, mobile utilities in one sheet | read, the theme | S: failed 3 of 3 | passed 3 of 3 |
| CustomizationSection.orgclobber, System, Light and Dark | read, the preferences | S: failed 5 of 5 | passed 5 of 5 |
| Runbooks.management, four cases | read, the loaded table | S: each failed 3 of 3, alone or in its file | passed 3 of 3 each |
| Roles.descriptions, the roster | read, the loaded table | S: failed in all 7 runs | passed 3 of 3 |
| release-updates, per-channel observations | read, the observation | S: failed 5 of 5 | passed 5 of 5 |
| primitives, route-link, PageHeader: a modified click | order | failed in each of 6 shuffled seeds | passed in each |
| round13-message, the block placeholders | order | failed in each of 8 shuffled runs | passed in all 11 |
| nav.behaviour, the cases after the edge strip case | order | no model, 15 shuffled seeds: failed in 5 (8 to 58 cases) | passed in all 15 |
| overview.inventory, a repeated figure named when equal | order | no model, seed 5505: failed 3 of 3 (1 of 6 seeds) | passed in all |
| Wizard.round14, three cases that open the editor | order | no model, 8 shuffled seeds: failed in 4; seed 5505 3 of 3 | passed in all |
| RuleLink.hosts, Auto-tuning opens a ledger rule | Escape, rule sheet | L, seed 5505: failed 3 of 3 (3 of 6 seeds) | passed in all |
| round12-message, a single-choice case pick | typing, Add to case | L, seed 5505: failed 3 of 3 (1 of 6 seeds) | passed in all |
| Sources.save-window, a read that started before the save | press, Refresh | S alone: failed 5 of 5; S, seeds 1212 to 1214: 2 of 3 | passed in all |
| router-same-page, the hash echo keeps the `__terminal__` facet | order | no model, 8 shuffled seeds: failed in 3; S, seed 2468: 3 of 3 | passed in all |
| LoadingNumeral, a tile that loads and then gets countTo | order | no model, 8 shuffled seeds: failed in 3; S, seed 2468: 3 of 3 | passed in all |
| Overview.permissions, reads metrics with metrics:view | read, Response time | S with 15 to 30 ms slices alone: failed 5 of 5 | passed 5 of 5 |
| glyph, the title waits while the print export holds it | order | no model: seed 3579 3 of 3, 8 more seeds 3 | alone 3 of 3; passed in all |
| NavSidebar.nav-count, up to three cases after "before the first read" | order | no model: seed 3579 3 of 3, 8 more seeds 8 | passed in all |
| openEvent, renders nothing while no event is open | order | no model: seed 3579 3 of 3, 8 more seeds 5 | passed in all |
| case-hover, arms a later block once the preview is loaded | order | no model: seed 3579 3 of 3, 8 more seeds 5; alone 3 of 3 | alone 3 of 3; passed in all |
| CaseChat.starters, the quick actions when no chip can be read | order | no model: seed 3579 3 of 3, 8 more seeds 5; alone 3 of 3 | alone 8 of 8 (5 without a model, 3 under S); passed in all |
| dashboard-widget-grid, edit mode loads the grid library | order | no model: seed 3579 3 of 3, 8 more seeds 5 | passed in all |
| LeadsTab.keyboard, the active suppressions | read, the suppressions | S alone: failed 5 of 5 | passed 5 of 5 |
| effects, two lifetime cases (a clear they did not cause) | order | no model, 16 seeds: failed in 7 | passed in all 16 |
| customization.render, theme mode persists the chosen mode | read, the preferences | S alone: failed 5 of 5 | passed 5 of 5 |
| Cases.askai, no entity chip for a kind it cannot name | read, the Entity column | S alone: failed 5 of 5 | passed 5 of 5 |
| CaseDetail.files, a paste inside the close dialog | paste, the dialog's screenshots | S alone: failed 5 of 5 | passed 5 of 5 |
| Overview.permissions, an empty install without metrics:view | read, Open cases | S alone: failed 5 of 5 | passed 5 of 5 |
| appshell.palette-lazy, the chunk cannot load, then Ctrl+K | key, the shell's listener | S alone: failed 3 of 3, then 3 of 5 | passed 5 of 5 |
| Approvals.round14, groups rows by source or rule | read, the Group select | S alone: failed 5 of 5 | passed 5 of 5 |

Every base above passes in the suite's own runs, which keep file order; the rows marked order fail
without a model too once the cases are shuffled. What each was:

* The Escape and click cases: the layer draws outside act (a lazy sheet, or a dialog that opens once
  a read lands), and the press came before it was the top layer. `metrics-explain` was found by the
  run over the other 851 files: user-event refused the click inside the samples sheet, still at
  `pointer-events: none`.
* `TestPanel`: the panel sets its announcement in an effect after the last group draws.
* `RunbookEditor`: while it loads, the editor already draws a "Runbook" heading beside its "Loading
  the editor" status, so a wait for the page heading could end before the runbook drew. The 20 cases
  that waited for that heading now use one helper that waits for the status to go; one of them
  passes at the base too.
* `CustomizationSection.orgclobber`: the preferences read starts once `GET /api/auth/me` has
  answered and applies the account's colour mode when it lands. Under S it landed after the first
  choice and put System back, so the stored mode read System after Light was chosen. The case now
  waits for that read before the first choice. A first attempt that waited for the stored mode
  instead failed at the head too, 5 of 5, and was replaced.
* `Runbooks.management` and `Roles.descriptions`: the table draws loading rows before the read
  lands, and the cases read the first table drawn; they now wait until no loading row is left. The
  roster's fresh install case ("no Modified mark") read nothing before: in a scratch copy where the
  read does name a modified role, the base copy still passed under S, 3 of 3, and the head copy
  failed, 3 of 3, as it should (without a model both fail, 2 of 2). `Roles.descriptions` was found
  by a check of the table reads in files outside the 234, before the run over the 851.
* `release-updates`: the section heading draws before the observation read.
* The modified click: jsdom follows a link on a ctrl, shift, meta or middle click (it opens no new
  tab) on a task of its own, after the case has ended, so with the cases shuffled the next case
  found the address moved (to `#/sources`, `#/logs` or `#/dashboards` from the case before). The
  three cases now record on the window that the click was left to the browser and stop the follow
  there. Without a model, shuffled with seeds 2202, 3, 8, 10, 11 and 12, the base copies failed one
  to three cases in each seed and the heads none.
* The placeholders: the case relied on being the first in `round13-message` to draw blocks, while
  the lazy blocks kit was still cold. It moves to `round13-message.placeholders.test.tsx`, where the
  kit is cold whatever the order, and `round13-message` loads the kit before its cases (as
  `Tuning.render` loads the rule sheet), so its compact chat case, a one second wait, no longer
  depends on another case loading the kit first. The base failed in every shuffled run (seeds 3303
  to 3305 under S, 3303 and 3304 without a model, and 3304 three more times under S), and its
  compact chat case failed once in four runs at seed 3304; the head file and the new file passed in
  all eleven shuffled runs.
* `nav.behaviour`: jsdom runs animation frames on one interval, which the first frame requested
  while none waits starts. "Collapses from the edge strip too" toggles the rail under fake timers
  and ends there, so that interval started on the fake clock, and once the real timers returned no
  frame ran again in the file: every later case that waits for a frame failed, and one that timed
  out inside act left the rest rendering nothing. The file's `afterEach` now lets that frame run on
  the fake clock (17 ms) before the real timers return.
* `overview.inventory`: "leaves a hidden flow out of the stamp" hides the noise flow, which the page
  keeps in localStorage; only its own describe cleared the key, so a describe that ran after it
  found no flow. Every case now starts with the key cleared.
* `Wizard.round14`: the case whose editor chunk cannot load ended with `vi.doUnmock`, which also
  drops the file's own stub of the editor, so a later case loaded the real editor in its place. The
  stub's factory is now hoisted and the case puts it back (`tours/entry` does the same).
* `RuleLink.hosts` and `round12-message`: the press came before a lazy layer drawn outside act was
  the top layer, as in the first round. Alone they passed because the press came more than 300 ms
  after the layer drew; with the model's delay raised to 3 s, the model's log shows the layer late
  alone too.
* `Sources.save-window`, "keeps the saved source when a read that started before the save lands
  after it": the case pressed Refresh as soon as the Sources table drew, but the table draws while
  the first list read is in flight and Refresh is disabled until it lands, so under S the press did
  nothing. In file order the case before it had already loaded the page, and the base passed there
  under S, 3 of 3, and alone without a model, 3 of 3. The case now waits for Refresh to be enabled.
  The static pass had picked only the file's other case, so it was not run alone; the shuffled run
  found it.
* `router-same-page`: jsdom fires `hashchange` on a zero-delay timer. A case that set the hash and
  ended left those events for the next case: "reopens the Overview facets on refresh" sets it four
  times, and with the cases shuffled the echo case that ran next read them as a Back or Forward and
  replaced the `__terminal__` facet it checks. The file's `afterEach` now lets them fire.
* `LoadingNumeral`: the count-up case reads the `count-up` node, which a KPI tile draws as its
  Suspense fallback the first time its lazy numeral renders. React suspends once for each lazy
  component, so once another case had drawn a counting tile the case found the numeral itself and
  no `count-up`. It moves to `LoadingNumeral.countup.test.tsx`, where no case runs before it, as the
  placeholders did.
* `Overview.permissions`: the case waited for the posture read to be called and then read the
  Response time panel at once, but the panel draws once that read's answer lands. It failed once in
  the whole suite's run under S; alone without a model both copies passed 3 of 3. The read now waits
  for the panel.
* `glyph`, "waits while someone else holds the title": the title composer waits only for a title it
  has written itself, and it writes only on a change. Run first, the case's empty prefix over an
  empty one wrote nothing, so the composer took the borrowed title back at once. In file order the
  case before it had written one. The case now has the composer write the title (a prefix, then
  none) before the title is borrowed. Alone the base failed 3 of 3. (A prefix change that comes
  before the composer has ever written the title does not wait for a borrowed one; that is product
  code and is not changed here.)
* `NavSidebar.nav-count`: "shows nothing before the first read" gave the poller a read that never
  answers. The poller keeps one read in flight and every later read joins it, so each case after it
  in the file saw no count. Its read now answers once the case has looked.
* `openEvent`: the sheet's mock counts renders across the file, so "renders nothing" found the
  render of the case before it. Each case now starts the count from none.
* `case-hover`: the loaded-preview case relied on the first case having loaded the preview (the
  file said so). It moves to `case-hover.loaded.test.tsx`, where an earlier block loads the preview
  the way a pointer does, and the first case keeps the file, so it always sees the preview unloaded.
* `CaseChat.starters`, "shows the quick actions at once when no chip can be read": the tab's shell
  starts the chips read as it mounts, and the lazy chat takes that read when it draws. A failed read
  is forgotten at once, so on a first, cold draw the chat arrived after the failure and read again,
  and the case counted two reads. In file order the case before it had drawn the chat. Loading the
  chat's module first was not enough (alone the case still failed 5 of 5), as a lazy component
  waits once whatever is loaded; the case now draws the chat once, then starts again from a clean
  state and checks the one read.
* `dashboard-widget-grid`: the edit case checks that edit mode is what first runs the grid
  library's module, which runs once a file. With the cases shuffled the keyboard case could run
  first and run it. The keyboard case moves to `dashboard-widget-grid.keyboard.test.tsx`.
* `LeadsTab.keyboard`, "lists the active suppressions": the panel draws while its read is in
  flight, and the case read "No lead is hidden." at once; it now waits for it.
* `effects` (the chat activity effects), "keeps every turn when the shell goes away" and "forgets
  every turn on a sign-out": the effects remember, across shells, whose turns the store holds, so
  that a shell for another user starts clean, and a case's last shell left its user for the next
  case. A case that mounted alice after one that ended with bob, or with auth off, saw a clear it
  did not cause. Each case now starts after a shell that goes away on a confirmed sign-out, which
  forgets the user.
* The last four rows, found by the whole run under S with seed 6802, each passed alone without a
  model at the base, 2 of 2. `customization.render`, theme mode, is
  `CustomizationSection.orgclobber` again: the case waited for "system", which is also the mode
  before the preferences read lands, and its choice was replaced when the read landed; it now waits
  for the read. `Cases.askai`, "offers no entity chip for a kind it cannot name", shows every column
  through the preferences read and read the Entity column's value at once; it now finds the value
  first, so the check that the command line has no chip reads a column that is drawn.
  `CaseDetail.files`, "takes a paste inside the dialog once": the close dialog's screenshots are a
  lazy chunk whose paste listener is attached in an effect after they draw, and the case pasted as
  soon as they drew; it now opens the dialog inside act, which draws them and runs their effects
  before it returns (as `Settings.demoSelection` renders, below). `Overview.permissions`, "never
  takes a quiet window for an empty install": Open cases draws once the second case read lands; the
  case now waits for it. After the fixes each of the 35 cases of these four files ran alone under S
  and passed.
* `appshell.palette-lazy`, "closes, offers a reload and returns focus when the palette chunk cannot
  load": after the failure the case pressed Ctrl+K once focus came back, to show that the next open
  loads again. The focus comes back on an animation frame, and the shell's Ctrl+K listener, which
  knows whether the palette is open, is replaced in an effect once the closed palette has drawn,
  which under S can come later; the press then reached the old listener, which closes the palette,
  and the second load never came (the case reached its five second limit). Nothing on the page
  shows that the listener is new, so before the press the case renders the shell again inside act,
  which runs the shell's pending work and effects first. Without a model the case takes about
  340 ms, base and head.
* `Approvals.round14`, "groups rows by source or rule": the Group select draws with the rows, after
  the panel the case waited for; it now waits for the select.

**Not fixed, load or the model.** Each failed only in a whole run on a busy machine and passed every
rerun, or is the model's own:

* `CaseManager`, four paging cases (S, seed 4404), two of them again (S, seed 6606) and two with
  seed 1212: the file alone, shuffled with 4404, passed twice under S and once without a model, and
  once in file order under S; shuffled with 6606 it passed once under S and once without a model,
  and the two cases alone passed three times under S; shuffled with 1212 it passed under S and
  without a model. Each failed at its one second wait during the run.
* `HuntsPage.states`, "lead= opens that lead's sheet", and `Tuning.render`, "names each monitored
  rule as a RuleLink" (S, seed 3303): alone three times under S and once without a model, and their
  files shuffled with 3303 twice under S, all passed. The `HuntsPage.states` case failed again under
  S with seeds 6606 and 2468 (twice), and `Tuning.render` with 1212 and 2468, each at a one second
  wait; their files shuffled with those seeds passed under S and without a model. Each waits for
  what it reads; what costs the time is the model, which runs one task a slice, and the chain from
  the first read to the sheet or dialog is long. Without a model the two cases took 116 to 168 ms;
  under S the `HuntsPage.states` case took 364 and 894 ms alone and 1,017 to 1,234 ms in the whole
  runs, and `Tuning.render` 665 to 1,377 ms in them.
* `Reports` (two cases) and `Runbooks.trials`, "offers only Open trial" (the alone runs): alone
  three times under S and three under L, all passed.
* `overview.drilldown.depth`, the sort menu and the statuses (L, seed 2202), and the statuses again
  at the five second limit (S, seed 1212, whose file shuffled with 1212 then passed under S and
  without a model): the sort menu read `pointer-events: none` once. Alone five times under L, the
  file three times under both models at once and three times shuffled with 2202 under L, base and
  head passed, so a `layerReady` added for it was taken out again.
* `RunbookEditor`, "shows nothing for an older server" (one alone run under each model, load near
  10): alone five times under S and five under L, three times with 15 to 30 ms slices and three
  times beside six busy loops, the base passed; it is left as it was.
* `Wizard.round14`, "leaves focus on the next stage's heading when the draft is discarded", under L
  only: when the editor chunk failure case (which calls `vi.resetModules`) runs before it, the next
  import, with Radix run through Vite as L needs, loads a second copy of Radix whose tooltip finds
  no provider ("Tooltip must be used within TooltipProvider"). It is the model's artefact: without
  the model Radix is not reloaded, and the head passes the case in all 8 shuffled runs without one
  (under L it failed in 2 of 4). (The same case and two others also failed without a model, from
  the unmocked editor; that is fixed above.)
* `chart-resize.round14` under L: the file mocks `react`, and with Radix run through Vite, Radix
  reads `useEffectEvent` from that mock, which has none, so the file does not load. Also the
  model's.
* Under L over the other 851 files: `Settings.health`, "with the grant, the section renders Health"
  (the case whose load envelope section 9 records), the axe cases of `health.a11y` and
  `SummaryPanel`, and `Settings.demoSelection`'s head at the five second limit; alone under L, three
  times each, all passed (the last also below).
* The rest stopped at the five second case limit during the whole runs, at load 10 to 24, and
  passed when their files ran alone.

**I58.** `Settings.demoSelection`'s cases first waited, for a second, for "How a runbook is chosen";
the page draws it only once several reads have settled. Each case now renders inside an async act,
which settles them, and then reads the group at once (`a462645c`). The case that timed out, "reads
the settings again, and a save of another runbook setting sends no selection", base copy beside the
head, alone:

| Run | Base | Head |
|---|---|---|
| S with 15 to 30 ms slices, 5 runs | failed 5 of 5 ("Unable to find role radiogroup") | passed 5 of 5 |
| S, 3 runs | failed 1 of 3 | passed 3 of 3 |
| L, 3 runs, both files together | failed 3 of 3 | passed 3 of 3 |
| No model, 3 runs | passed 3 of 3 | passed 3 of 3 |
| Four busy loops in the runs' session, two copies a side, 3 rounds | failed 6 of 6 | passed 3 of 6, 3 at the five second case limit |
| Six busy loops (section 9's load), two copies a side, 3 rounds | failed 6 of 6 | passed 1 of 6, 5 at the five second case limit |
| Two busy loops, one copy a side, 4 rounds; no loops, 3 rounds | passed | passed |

A run's share of a processor was 0.26 to 0.27 in the first two rounds of four loops (the base failed
4 of 4, the head passed 3 of 4), 0.14 to 0.17 in the rest of the loaded rounds, and 0.48 to 0.72
with two loops. Under load the head never failed at a wait, only at the case's own five second
limit: at a sixth of a processor the whole Settings page it renders takes longer than that, while
the base fails first, at its one second wait. The limit is left as it is. The other case of the file
passed on both sides in every run. No act warning appears in the head's runs.

**Round two.** The first round's verifier built two models of its own (a load hook on the
dismissable layer, and React DOM's scheduler replaced by a queue of its own) and found six cases of
the ruled shape that the sweep above had not reached, and one untrue sentence in this section:

* NP-CTESTS-V1-1: two Escape cases in `RuleLink`, "opens the sheet, marks itself while open and
  gives focus back on close" and "keeps the sheet open when a refresh drops the row that opened it",
  failed alone under its late layer model. Each pressed Escape on the lazy rule sheet it found, and
  was safe only because an earlier case in the file had drawn the sheet.
* NP-CTESTS-V1-2: `overview.inventory`, "falls back to all-time verdicts", failed without any model
  when its file ran shuffled with seed 72: its `openDeeper` helper read the Deeper analytics trigger
  at once after the case waited for the hero, and the trigger draws in a later render.
* NP-CTESTS-V1-3: three reads from a sample of 450 of the 1,852 read cases its own static scan
  chose, each run alone under its scheduler model: `Approvals.round14`, "lists proposals as rows of
  one queue panel" (the row, after the panel), `AuditPage`, "labels Demo Mode rows" (the grid, after
  the demo note), and `CaseManager`, "J below xl opens the next case" (the queue row, after the
  embedded detail).
* NP-CTESTS-V1-4: "No assertion changed", corrected above.

Each of the six now waits for what it reads, or with `layerReady` before Escape. The verifier's
sample suggested more, so round two ran every case of the shape alone rather than a sample. A wider
static pass, by the TypeScript parser over all 11,323 Console test cases in the 1,088 files, picks a
case when a synchronous DOM read (`getBy`, `queryBy`, `querySelector`, `document.activeElement`) is
the statement right after one that awaits something, directly or through a helper in its file, or
when the case presses Escape, presses outside a layer, or clicks inside a layer it found with
`findBy`, with no `layerReady`. It picked 3,524 cases in 500 files (3,298 reads and 641 presses;
some cases are both). Each ran alone at the head: one case per file in a Vitest run, chosen by an
anchored full name pattern, with the report checked that the file ran that case and no other. Two
names are each shared by two rows of one table in their file (`ReviewCard` and `login.remember`), so
those two pairs ran as pairs; all four rows passed under both models.

| Run | Cases | Failed | Taken as |
|---|---|---|---|
| Each case alone, S | 3,524 | 1 | `dashboards-library`, fixed (`73e563e6`) |
| Each case alone, L | 3,524 | 1 | `round14-drill.render`, fixed (`8d2679a4`) |
| Whole suite shuffled, no model 8191 | 13,022 | 0 | |
| Whole suite shuffled, S 9283 | 13,022 | 0 | |
| Whole suite shuffled, L 1357 | 13,017 | 1 and one file | the `Wizard.round14` and `chart-resize.round14` artefacts of L (above) |

The S run was made with the six fixed, and the L run in two halves, the second after the
`dashboards-library` fix; the whole runs are at `8d2679a4`. Under L the `Wizard.round14` case,
"leaves focus on the next stage's heading when the draft is discarded", failed with "Tooltip must be
used within TooltipProvider" in its log, as above: its file shuffled with seed 1357 failed it under
L 2 of 2 and passed it without a model 2 of 2, and alone under L it passed 3 of 3. The seven files
this round changes also ran on their own, shuffled: without a model with seeds 81 to 86, under S
with 91 to 93 and under L with 95 to 97; all 329 of their cases passed in every run. The whole runs
count 13,022 cases, as the strict runs do: the 29 cases that need a built `dist/` skip, and the
first round's table above counts them with the rest (13,051).

The cases, each alone, five runs a side unless the row says otherwise; "base" is the case before
this round's fix, run in the head tree with the file put back briefly:

| Case | Shape | Base | Head |
|---|---|---|---|
| RuleLink, opens the sheet and gives focus back on close | Escape, rule sheet | L: failed 3 of 3 | passed 5 of 5 |
| RuleLink, keeps the sheet open when a refresh drops the row | Escape, rule sheet | L: failed 3 of 3 | passed 5 of 5 |
| overview.inventory, falls back to all-time verdicts | read, Deeper analytics | S: failed 4 of 4; no model, file shuffled with seed 72: failed 1 of 4 | passed 5 of 5; passed 4 of 4 |
| Approvals.round14, lists proposals as rows of one queue panel | read, the row | S: failed 4 of 4 | passed 5 of 5 |
| AuditPage, labels Demo Mode rows | read, the grid | S: failed 4 of 4 | passed 5 of 5 |
| CaseManager, J below xl opens the next case | read, the queue row | S: failed 4 of 4 | passed 5 of 5 |
| dashboards-library, at 24 dashboards no draft is offered | read, the New tile | S: failed 5 of 5; no model: failed 1 of 2 | passed 5 of 5; passed 3 of 3 |
| round14-drill.render, a rule sheet only opened and closed | Escape, rule sheet | L: failed 3 of 3 | passed 5 of 5; no model 2 of 2 |

* `dashboards-library`, "at 24 dashboards no draft is offered: the tile says why and the header
  action is disabled": the New tile draws as the New dashboard link while the boards load, and
  turns into the limit sentence only once they land; the case found the tile and read it at once.
  It now waits for the last board first. It is the only case of the 3,524 that failed alone under S,
  and alone without a model it failed too, in 1 of 2 runs.
* `round14-drill.render`, "remembers nothing when a rule sheet is only opened and closed": the case
  pressed Escape once the sheet's Logs link drew, while the lazy sheet, drawn outside act when the
  case runs first, was not yet the top layer. It now waits with `layerReady`, as the file's other
  Escape case does.

What the static pass cannot see stays a limit of this sweep: a read inside a helper in another
file, or a wait that the parser does not recognise as one, is not picked, and such a case is
covered only by the whole suite's shuffled runs under the two models.

**Checks.** At `9054e771`, `npm run test:strict` ran three times in a row: 1,088 files, 13,022
passed and 29 skipped each time, with 0 bytes on stderr each time (573, 568 and 516 s). At
`8d2679a4`, after round two, it ran three times in a row again, with the same counts and 0 bytes on
stderr each time (631, 646 and 634 s). `tsc --noEmit` is clean; eslint with no warnings allowed
reports nothing over the 49 Console test files this section changes or adds; the ruff fatal set
is clean (no backend file changed); the spine diff against `dfbcd6bf` is empty; and neither the diff
nor a commit message has an en or em dash. Nothing is regenerated: no Help Center page, response
field or Console map entry changed.

## 15. I59 to I62

Rulings I59 to I62 of `../SIGNOFF.md` (track `r21/p7-docs`, from `59904823`). No product code
changes: pages, the guards beside them, and one proof.

**I59, the rest of NP-DOCS-V1-2 (`0658ecb2`).** The connector manifests mark OpenSearch and the
Wazuh indexer `read_support` `not_yet` (`connectors/opensearch.py`, `connectors/wazuh.py`): they
are registered and save, and this backend cannot read them yet. A grep of every root guide and
documentation page found 20 sentences on 12 pages that said they are read, polled, searched or
listed as working pull sources, and each now says the Elasticsearch connector is read and
OpenSearch and Wazuh indexer sources can be saved but are not read yet:

| Page | What it said |
|---|---|
| `DEPLOY.md` | "One deployment can read from Elasticsearch, OpenSearch, Wazuh"; `TLSOC_ES_URL` "pre-seed an Elasticsearch / OpenSearch / Wazuh pull log source so it's wired at boot" (it pre-seeds one Elasticsearch source); section 3.5 "Today's pull connectors are Elasticsearch, OpenSearch, and Wazuh", polled by `PollerManager` |
| `docs/concepts/architecture.md` | stage 1, "reads security sources through 3 pull connectors (Elasticsearch, OpenSearch, and the Wazuh indexer)" |
| `docs/ENVIRONMENT.md` | "Pull sources today: Elasticsearch / OpenSearch / Wazuh" (no read verb), and the connectivity diagram's "pull: ... [Elastic/OpenSearch/Wazuh]" |
| `docs/USAGE.md` | the suite "ingests from" pull connectors Elasticsearch / OpenSearch / Wazuh; pull sources of all three run the per-source log search; entity values "matched natively on Elasticsearch, OpenSearch and Wazuh" |
| `docs/TROUBLESHOOTING.md` | "the Elasticsearch, OpenSearch and Wazuh connectors list events" |
| `docs/analyst/chat.md` | the entity search "runs in the source itself" and its counts are exact on all three |
| `docs/analyst/logs-search.md` | a pull source of all three "is searched natively", and the advice to forward event logs to "Elasticsearch or OpenSearch" and add it as a pull source |
| `docs/operations/deployment.md` | "Existing Elastic/OpenSearch/Wazuh systems remain external data sources; Agentic SOC consumes them" |
| `docs/reference/api.md` | "Elasticsearch, OpenSearch and Wazuh compile it natively" |
| `docs/releases/known-limitations.md` | the entity counts "cover every matching event ... on Elasticsearch, OpenSearch and Wazuh", and "OpenSearch/Wazuh-compatible endpoints can fall back to offset paging" (the fallback is for an endpoint that declines a point in time) |
| `docs/sources/index.md` and `docs/sources/pull.md` | "Agentic SOC polls a read/search API" for all three, and "the OpenSearch-compatible offset fallback" |

Left as they were: the release pages of earlier versions (0.1 to 0.2.1) and What's new,
generated from their notes, which record what those releases said; `docs/HANDOFF.md`; the design
notes `AGNOSTIC_ARCHITECTURE.md`, `ROADMAP_RESEARCH.md` and `VIGIL_STUDY.md`, which say the three
connectors were built; `AGENTS.md` sections 1 and 4, which name the connectors and claim no read;
and sentences that name the three only as configuration targets (the heading of `DEPLOY.md` section
3.5, its prerequisites line, the USAGE configuration bullet, the OCSF mapper line). The heading of
the 0.2.1 limitation "Sources other than Elasticsearch, OpenSearch and Wazuh match an entity in
their newest events" kept its anchor in this first round (the second round retitled it, below); its
body now says OpenSearch and Wazuh indexer sources are not read at all yet, with a link to that
limitation.

The guard in `test_round21_help_center_docs.py` read the README and the compatibility page; it now
reads every root guide and every documentation page an operator reads for this release (97 pages:
the research notes, What's new, the hand-off, the three design notes and the release pages of other
versions left out, the current version's and its line's kept, read from `VERSION`). It flags a
sentence that names a not-yet connector beside a read verb (read, poll, ingest from, consume,
natively, offset paging, wired at boot, runs in the source itself, cover every matching, list
events), or in a list of today's pull sources with no verb at all, a diagram's `pull:` label or
advice to add one "as a pull source", unless the sentence says it is not read; each sentence is
read in pieces (split at `.`, `;` and `:`) and whole, so a claim across a semicolon is caught; a
fenced block is read line by line. "Wazuh" alone also names the Demo's Wazuh Manager source and
pushed Wazuh alerts, so it counts only beside "indexer", "pull" or another pull connector, and the
"only" of "read-only" is not "reads Elasticsearch only". On the base pages the scan flags exactly
the 20 sentences above, the `ENVIRONMENT.md` line among them, and the page test fails (first on
`DEPLOY.md`); at the head it flags none. The shape case holds each old sentence (all flagged) and
each new one (none flagged).

**I60, NP-DOCS-V2-1 (`610da7c0`).** After Path D's step 6 excerpt, `INSTALL.md` says to keep the
block's two `TLSOC_VERSION` defaults equal to the `tlsoc-backend` default in the checkout's
`agentic-kibana/deploy/docker-compose.tlsoc.yml`, since a tag checked out in step 1 names its own
version there and a Console stamped with another version than its backend reads as Testing. A test
in `test_release_version_guards.py` reads the paragraph right after the excerpt (step 1 checks out
a tag, the excerpt holds two defaults, one sentence there says to keep them equal to that file's
`tlsoc-backend` default, and the file has one); with the base `INSTALL.md` it fails, and the file
passes 128 of 128.

**I61, NP-DOCS-V2-2: the proof.** No pin was loosened and no code changed. A scratch load harness
ran K pure-Python busy loops and pytest on one processor (`taskset`), both at nice 19 in one session
so they share one scheduler autogroup and the test gets about 1/(K+1) of that processor; hogs
started in a session of their own barely slowed it (7.5 s against 5.8 s), because autogroups share
time between sessions, not processes. A scratch plugin wrapped `source_test.c21_latency` to record
each C21 reading: its status, the slowest call and the `SLOW_CALL_S` in force. Other agents' runs
were beside it (one-minute load 16 to 41).

| Tree | Load | Runs | Slowest call | `SLOW_CALL_S` | Result |
|---|---|---|---|---|---|
| head | none of its own | 1 | 100 ms | 30 s | passed, C21 pass |
| head | 15 busy loops | 4 | 4,671, 6,102, 2,915 and 3,603 ms | 30 s | 4 passed, C21 pass each time |
| head | 31 busy loops | 1 | 9,302 ms | 30 s | passed, C21 pass |
| copy marked `real_source_test_deadlines` | none of its own | 1 | 87 ms | 2 s | passed, C21 pass |
| copy marked `real_source_test_deadlines` | 15 busy loops | 2 | 9,388 and 5,287 ms | 2 s | 2 failed: `{'C21': 'warn'} != {'C21': 'pass'}`, the 17 other pinned checks identical |

So on the head the case reads C21 pass under every load measured, because the autouse fixture
`_steady_source_test_deadlines` (`6a1f7bc7`) sets `SLOW_CALL_S` to 30 s; with the real 2 s band
the same load makes it warn, as the docs verifier saw. The bound it keeps is the fixture's: a call
held past 30 s would still warn, about 300 times the case's unloaded slowest call, and above the
longest full collection the section 10 full runs measured (12.2 s before `1f7d3990`, 4.71 s after).

**I62, NP-DOCS-V2-3 (`7734b327`).** README stage 5 said "Event clusters go on at risk 70 or more by
default". It now says what `engine/events_routing.route_decision` does with the defaults
(`EventsRoutingConfig.mode` `signal`, `Preferences.auto_investigate_risk_floor` 70,
`BudgetConfig.events_share` 0.6): alert feeds go straight on; a cluster from a feed declared as
Events goes on when it shows one of the six signals, or at a routing score of 70 or more in
`volume` mode; a cluster from a feed that declares no role goes on at a routing score of 70 or more
or on an allowlisted rule; an event cluster no signal sent waits in Event activity; investigations
of event clusters stop at 60% of the daily budget. The budget gate sentence no longer says it
checks the caps: a capped tick holds a cluster back as a candidate, which the stage's "Anything
held back" covers. Of the other stages, stage 10 said Workspace Chat is the one chat engine; the
one engine (`agents/chat.py`, non-negotiable 5) serves Workspace Chat and the chat on each case,
and the stage says so. Stages 1 (fixed under I54), 2 to 4, 6 to 9 and 11 hold against the code.
Two tests read stages 5 and 10, the floor, the share and the default mode from the config and the
six signal phrases against `constants.ROUTING_SIGNALS`; both fail with the base README.

**Seen and left for a ruling.** `docs/RUNBOOK.md` line 35 says `es_connected` is true "iff a pull
log source (Elasticsearch/OpenSearch/Wazuh) is reachable" (fixed in the second round, below); on
`/api/health` it is the alias of
`state_store_connected` (`api/routes.py`, `HealthResponse`), and on `/api/setup/status` it pings the
deployment's own Elasticsearch client, never a saved source. The manifest descriptions of
`connectors/opensearch.py` ("Poll a read-only OpenSearch index pattern on a durable cursor") and
`connectors/wazuh.py` ("Read Wazuh alerts from the Wazuh indexer ... on a durable cursor"), which
the connector catalogue shows beside "Not read by this backend yet", still describe a read; they are
code, outside this track's files.

**Checks.** `check_docs.py` passes (103 public pages). The docs and version files
(`test_docs_*`, `test_release_version_guards.py`, `test_round21_help_center_docs.py`) pass 245 of
245; the 31 test files that read a page this track changed pass 1,259, with 7 skipped.
`build_app_knowledge.py --check` reports the corpus stale for 12 chunks, all from this track's
pages, as expected: the merge step regenerates it. Ruff is clean, the spine diff against `dfbcd6bf`
is empty, and no Console file changed.

**The verifier's problems (second round).** The docs verifier marked I60, I61 and I62 fixed and
I59 partly fixed, and found six new minor problems, NP-DOCS-V3-1 to
NP-DOCS-V3-6. All six are fixed on `r21/p7-docs` from `326739dc`, each with a test that fails on the
first round's pages; no product code changed.

* I59 and NP-DOCS-V3-1 (`624eccab`): `docs/INGESTION.md` listed OpenSearch and Wazuh as built pull
  connectors ("We poll a search/query API on a durable cursor ... **Built (3):** Elasticsearch,
  OpenSearch, Wazuh", and "Built, all 3 pull connectors") with nothing saying they are not read;
  both lists now say this backend reads Elasticsearch and that OpenSearch and the Wazuh indexer
  are registered and save but cannot be read yet (`read_support` `not_yet`).
  `docs/sources/pull.md` named the three and said in the next sentence "Agentic SOC polls each
  enabled source"; it polls each enabled Elasticsearch source, and OpenSearch and Wazuh indexer
  sources save but cannot be read yet. The 0.2.1 limitation heading is now "Sources other than
  Elasticsearch match an entity in their newest events"; its anchor changes, and only the
  generated knowledge corpus linked to it, which the merge step regenerates.
* NP-DOCS-V3-2 (`624eccab`): the guard was fitted to the old sentences. It now also reads the verbs
  searches, queries and browses (and search, query or browse after "we", "it", "they", "can", "to"
  or "will"), never the nouns; "works out of the box"; a list that opens "pull sources:" (not the
  USAGE configuration step "Pull sources (Elasticsearch / OpenSearch / Wazuh): supply the cluster
  URL"); the connectors "built" (not "built-in"); the sources a limitation is "other than"; and the
  source type ids `opensearch` and `wazuh`. A paragraph pass reads each prose paragraph, list
  item, table row and fenced block, and flags two neighbouring sentences when one names a not-yet
  connector and the pair has a read verb or a list shape, unless the paragraph says it is not
  read. Read whole, paragraphs matched passages that make no claim (Wazuh rule levels, an
  OpenSearch administrator in the credential advice, a Demo paragraph whose suggestions are "built
  from" the demo cases), so the pass reads pairs, takes the name from one sentence of the pair, and
  an administrator account, the Wazuh dashboard or Manager and Wazuh rule levels name another part
  of the product, not its connector. Of the twelve new claims in the shape case, the
  first round's guard flagged one ("are polled"). The scan reads 99 pages: on the base pages
  (`59904823`) it flags 25 sentences on 14 pages (the first round's 20 on 12, the two
  `INGESTION.md` lists, `pull.md`'s pair, the limitation heading and the `SECURITY.md` diagram
  line), on the first round's head (`326739dc`) 5 on 4 pages, the page test failing first on
  `SECURITY.md`, and at this head none.
* NP-DOCS-V3-3 (`624eccab` and this note): the first round rewrote 20 sentences on 12 pages, not
  13: `DEPLOY.md`, `docs/ENVIRONMENT.md`, `docs/concepts/architecture.md` and nine others
  (`TROUBLESHOOTING.md`, `USAGE.md`, `analyst/chat.md`, `analyst/logs-search.md`,
  `operations/deployment.md`, `reference/api.md`, `releases/known-limitations.md`,
  `sources/index.md` and `sources/pull.md`). The section above and the page test's docstring say
  so; the first round's commit message and Journal entry said 13 and are not amended, so the
  entry the integrator appends should say 12.
* NP-DOCS-V3-4 (`1de1e712`): `docs/RUNBOOK.md`'s health table and `docs/TROUBLESHOOTING.md`'s note
  said `es_connected` is true when an Elasticsearch, OpenSearch or Wazuh pull source is reachable,
  `false` being benign without one, and that `store_type` is always the log-surface client's class.
  On `GET /api/health`, `es_connected` is the alias of `state_store_connected`
  (`api/routes.HealthResponse`), the selected state backend's write probe, so `false` is never
  expected on a healthy stack, and `store_type` names the state store (`PostgresStateStore`,
  `SQLiteStateStore`, or the Elasticsearch client on an Elasticsearch state backend, from
  `_state_store_probe`); `GET /api/setup/status` has a field of the same name that pings the
  deployment's own Elasticsearch connection, never a saved source. Both pages now say so, as
  `DEPLOY.md` does. A test reads the description and the probe's names, shows a SQLite store
  passing its probe while setup status reads `es_connected` false, and holds both pages to them;
  it fails on each first round page on its own.
* NP-DOCS-V3-5 (`624eccab`): `SECURITY.md`'s trust boundary diagram listed "pull: ES/OpenSearch/
  Wazuh" under the read-only log sources; it lists Elasticsearch alone, and the guard reads
  `SECURITY.md` and `CONTRIBUTING.md` (which names the connector files only) beside the other root
  guides. The comment in `deploy/docker-compose.agnostic.yml` (lines 15 to 16, "Pull sources today:
  Elasticsearch / OpenSearch / Wazuh") says what I59 fixed in `docs/ENVIRONMENT.md`, but the
  file's bytes are frozen by `deploy/update-base-v1.sha256`, which `scripts/check_version.py`
  checks, so it stays until the next updater base protocol: a known residual for the records.
* NP-DOCS-V3-6 (`7b0d8346`): `INSTALL.md` said this backend reads Elasticsearch only "in 0.2.1"
  four times (the environment table, the connector step, section 7 step 1 and the restart row),
  and its connector step said that in 0.2.1 the OpenSearch and Wazuh indexer cards read **Not read
  by this backend yet**, a card that first shipped in 0.2.2. The four say this backend reads
  Elasticsearch only with no version, and the connector step says that since 0.2.2 their cards
  say so. The version guard of V2-DOCS-3 holds "in X this backend reads" and "this backend reads
  (Elasticsearch only) in X" to `VERSION` on every page it scans (four offenders on the first
  round's `INSTALL.md`), and a test reads the connector step against the Console's
  `NOT_READ_YET_TITLE` and the release the known limitation gives.

Seen and left: `SECURITY.md`'s diagram also says "Enrich: 19 providers", where the registry holds
38 (`enrichment/providers.BUILTIN_PROVIDERS`, as the compatibility page says since NP-DOCS-V1-3);
it is not a read claim and no ruling covers it. The OpenSearch and Wazuh manifest descriptions in
`connectors/opensearch.py` and `connectors/wazuh.py` still describe a read, as the first round
found; they are code.

**Checks (second round).** The track's 40 test files (the docs and version files, the help center
guards, the health tests and every file that reads a page this track changed) pass 1,340, with 7
skipped; `test_round21_help_center_docs.py` passes 27 and `test_release_version_guards.py` 129.
`check_docs.py` passes (103 public pages). `build_app_knowledge.py --check` reports the corpus
stale (12 chunks changed, and the limitation's chunk under its new anchor), all from this track's
pages, as expected before the merge step regenerates it. Ruff is clean, the spine diff against
`dfbcd6bf` is empty, and no Console file changed.

## 16. I73

NP-BTIMING-V1-2, ruled in I73: the four KV store registries in `backend/app/stores/`
(`chat_feedback`, `chat_starters`, `hunts` and `source_tests`) stop keeping a store, and its KV,
alive. Commits: `ed812511` (the four registries and their tests) and this record.

**What changed.** Each `_STORES` was a `WeakKeyDictionary` from the KV to its store, and the
store holds the KV (`self._kv`), so the value kept its own key alive and no entry ever went. Each
is now a dict keyed by `id(kv)` that holds a weak reference to the KV and a weak reference to its
store, with a `weakref.finalize` on the KV (`atexit` off) that removes the entry it registered and
no other: `_forget` compares the weak reference it was given with the entry's. A lookup returns the
store only when the entry's weak reference still names this KV, so a new KV that takes a dead one's
id gets a store of its own. Each `*_store_for` is still synchronous, with no await between the
lookup and the insert, so its thread and async safety is as before; the store is the same class,
built over the KV itself, so `store._kv is kv` still holds; the same live KV gets the same store;
and a KV that is not weakly referenceable still raises `TypeError`, as the weak dictionary did.

**Why not the ruling's pattern as written.** Keyed by id with a finalize but with the store as the
value, the registry still holds the store and the store holds the KV, so the finalize never fires.
With that variant put in all four modules in place (and restored), the new dropped KV test failed
for all four (4 failed, 12 passed): the KV was still alive after `gc.collect()`. The nearest safe
variant keeps the ruling's key, finalize and id guard and moves the one strong reference: the KV
holds its store in an attribute of its own (`_own_chat_feedback_store`,
`_own_chat_starters_store`, `_own_hunt_store`, `_own_source_test_store`), one cycle the collector
frees with the KV, and the registry holds both weakly. A store that held its KV weakly (a
`weakref.proxy`, or a subclass with a weak `_kv`) was not chosen: `store._kv is kv` would no longer
hold, and `test_chat_round12_fixes.py` pins it for the feedback store; and a caller still holding a
store after the KV's owner let go (a request in flight while Demo Mode is turned off) would meet a
dead KV, where now, as before, the store keeps its KV. `engine/source_posture.py`, the pattern the
ruling names, keys by id with a weak reference and an id check and prunes dead entries past 64; it
has no `weakref.finalize`, so the finalize is this change's own. A KV with no attribute dictionary
of its own (none in the product: `EsKVStore` and `SqlKVStore` have one) falls back to the registry
holding its store, as before I73. The conftest fixture that clears the registries at each file's
end is unchanged and still works (each `_STORES` is a dict); its comment still describes the
registries as they were before I73 (NP-KV-V1-1). `conftest.py` is outside this track's scope, so
the merge step rewords only that comment and leaves the fixture's code as it is.

**Tests.** `backend/tests/test_kv_store_registries.py`, four tests for each registry, 16 in all:

- A KV passed to `*_store_for` and then dropped leaves the registry after `gc.collect()` and is
  collected, with its store; a caller that still holds the store keeps the KV and its entry until
  it lets go. On the base `e0dcc478`: 4 failed, each on the assertion that the KV is gone. After:
  4 passed.
- The same live KV gets the same store back, also after a collection with no caller holding the
  store, and `store._kv is kv`; once the registry is cleared, as the conftest fixture does, the next
  call builds a fresh store over the same KV. It passes before and after: the behaviour is kept.
- A new KV whose id holds a dead KV's entry, or another live KV's entry, gets its own store, and the
  other KV keeps its store.
- A KV's finalizer leaves an entry another KV registered under its id.

The last two cannot run on the base, whose registry has no ids (8 failed with `TypeError: cannot
create weak reference to 'int' object`); with the two id checks taken out in place (and restored)
both fail for all four registries (8 failed, 8 passed).

**The Demo.** A scratch test, not committed, turned the seeded Demo on in the test app, asked each
registry for the Demo KV's store, turned the Demo off, waited three seconds for the Demo's work
still in flight and collected. On the base the Demo KV stayed alive in three of three starts in one
process, held by each of the four modules' weak dictionaries, and each registry held one more entry
per start (1, 2, 3). With I73 it was collected in six of six and the four registries were empty.
Collected at once, without the wait, it was still alive in five of the six: a Demo task still in
flight (in one walk, a task in `engine/runbook_runs`'s task set) held it, and the four registries
were not among its holders.

**Checks.** The new file passes 16 of 16. With it, 49 test files in all (those that import these
stores or call their `*_store_for`, those that turn the Demo off or reset it, the other Demo
isolation files, `test_source_key_posture.py` and `test_conftest_heap_freeze.py`) pass 1,499, with
7 skipped. Ruff is clean, and the spine diff against `dfbcd6bf` is empty.

## 17. I74 to I77

Rulings I74 to I77 of `../SIGNOFF.md` (track `r21/p8-docs`, from `e0dcc478`): the docs final
verifier's NP-DOCS-V4-1 to NP-DOCS-V4-3 (`INT.md` section 19.2) and the leftovers section 15
recorded. Product code changes only in manifest text (`connectors/opensearch.py` and
`connectors/wazuh.py`); everything else is pages and the guards beside them. Each test below
was run against the old text, one sentence at a time, and fails on each.

**I74, NP-DOCS-V4-1 (`16f8ff59`).** What the code reports: `_state_store_probe` in
`api/routes.py` answers `PostgresStateStore` or `SQLiteStateStore` on the SQL backends (the name
is fixed by `STATE_BACKEND`, whether or not the probe passes) and otherwise
`type(state.es).__name__`. `state._build_es_client` builds `RealESClient` when
`es_store_enabled` is on and an Elasticsearch key (management or read only) is set, and
`InMemoryESClient` when no key is set, `es_store_enabled` is off or the client cannot be built.
`STATE_BACKEND` defaults to `elasticsearch`, so a deployment that sets no backend and no key reads
`InMemoryESClient`, and its probe passes (the stand-in answers every ping and write). The pages
now say so:

| Place | What it said | What it says |
|---|---|---|
| `docs/TROUBLESHOOTING.md` A1, **How to confirm** | `store_type` "is the unrelated log-surface ES client ... it does not confirm Postgres" | `"store_type":"PostgresStateStore"` names the state store and `status` `ok` says PostgreSQL passed the write probe |
| `docs/TROUBLESHOOTING.md` A3, **How to confirm** | not `store_type`, "which never names `STATE_BACKEND`" | `state_backend` is the `STATE_BACKEND` in force and `store_type` names its store; with no `STATE_BACKEND` the backend is `elasticsearch`, `RealESClient` or, with no key, `InMemoryESClient` |
| `docs/USAGE.md` section 32 | `store_type` "is the log-surface ES CLIENT CLASS ... never reports your STATE_BACKEND" | names the state store on each backend, the default included, and `es_connected` is the state store's write probe |
| `docs/TROUBLESHOOTING.md` note | `elasticsearch` gave the client's class | adds that `elasticsearch` is the default when `STATE_BACKEND` is not set (and the `docs/RUNBOOK.md` row the same) |

Section C's **How to confirm** (`es_connected:true`, `store_type:RealESClient`) holds against the
code. The note right after it said that with `es_store_enabled` on and Elasticsearch unreachable
the backend falls back to an in-memory store; no code does that (the client is built without
connecting, and an unreachable cluster leaves `RealESClient` with `es_connected` false), so the
note now names the three cases that do use the in-memory store and says an unreachable cluster
does not fall back. `test_every_health_page_says_store_type_names_the_state_store` reads the
probe's names for both SQL backends, the keyless client and its probe answer, and a keyed
`RealESClient` whose state ping fails, and holds the four places to them.

**I75, NP-DOCS-V4-2 (`16f8ff59`).** `GET /api/setup/status` answers `es_connected` from
`state.es.ping()`, and `InMemoryESClient.ping` returns `True`; the same response carries
`es_connection_role` (`owned_state_and_log_source` with `STATE_BACKEND=elasticsearch`, else
`log_source_only`) and `es_required_for_state`. The `docs/RUNBOOK.md` row and the
`docs/TROUBLESHOOTING.md` note add: "With no Elasticsearch key it answers `true` from the in-memory
stand-in, whose ping always succeeds, so it proves nothing on its own: read `es_connection_role`
and `es_required_for_state` on the same response for what that connection is for, and use **Test
connection** for a real check of a log source." The `docs/USAGE.md` setup status example says
the same in its comment. `test_the_health_pages_say_setup_status_reads_true_without_a_key`
builds an `AppState` on SQLite with no key, checks the stand-in and the three fields, and holds
the three places to the clause. No API field changed.

Fail before (each old sentence put back on its own, the rest kept): A1, A3, the section C note and
the USAGE note each fail the I74 test; the RUNBOOK row, the TROUBLESHOOTING note and the USAGE
setup status comment each fail the I75 test; all pass when restored.

**I76, NP-DOCS-V4-3 (`556b8580`).** `_READ_VERB` in `test_round21_help_center_docs.py` now also
reads:

* pull as a verb: "pulls", "pulled" and "pulling" (verbs only), "pull" after "we", "it", "they",
  "can" or "will", and "pull from". The noun is never read: "a pull source", "the pull
  connectors", "Pull, read-only key", a diagram's `pull:` label. "Pull in" is left out because
  "under Pull in Browse connectors" is the noun followed by "in", and "to pull" because "applies
  to pull sources" is the preposition and the noun.
* the verb fetch in its forms ("fetch", "fetches", "fetched", "fetching"), never after "a" or
  "the" (the noun) nor in backticks, and the word boundary keeps `fetch_by_ids` out.
* "supported" outside backticks (so the `read_support` value `supported` is never read), never
  after "not", "not yet", "never" or "no longer"; "unsupported" is one word and never matches.

`_NOT_READ` gains the denials of the new verbs ("cannot pull from", "cannot be fetched", "not
fetched", "not supported"), so a true sentence saying so is not a claim. The verifier's six
sentences and four more (pulled, we pull, can fetch, were fetched) join the shape test's claims;
the old guard misses all ten and the new one flags each. The passes gain the verifier's two true
sentences, the noun forms, a backticked and a denied `supported`, and `fetch` as a noun or
inside `fetch_by_ids`. Run over the 99 scanned pages the wider guard flags no sentence, so no page
needed a change and nothing was excluded.

**I77, the provider count (`c8f05e7d`).** `enrichment/providers.BUILTIN_PROVIDERS` registers 38
classes (36 provider files). `SECURITY.md`'s diagram said "Enrich: 19 providers" and its egress
paragraph "19 registered providers across 17 files". Both say 38 (the diagram row keeps its
width, the digits only); the paragraph lists its 19 names as "among them", names the six
keyless providers on by default (Shodan InternetDB, IPinfo, RDAP, and Round 11's CIRCL
hashlookup, SANS ISC DShield and Onionoo, where it named three), and says the other four keyless
ones are off by default and every other provider needs its own key. The I54 registry guard
(`test_the_compatibility_page_counts_the_built_in_enrichment_providers`) also reads
`SECURITY.md`: both counts against the registry, the width of the diagram's content rows around
the count, and the keyless names against the manifests. It fails on the base page at the diagram,
and at the paragraph once the diagram alone is fixed.

**I77, the manifests (`13641967`).** The OpenSearch description ("Poll a read-only OpenSearch index
pattern on a durable cursor and run ad-hoc structured searches ...") and the Wazuh one ("Read Wazuh
alerts from the Wazuh indexer ... on a durable cursor ...") now open "The OpenSearch (Wazuh)
connector is registered and a source can be saved, but this backend cannot read OpenSearch (the
Wazuh indexer) yet", which is the card's first sentence on its own, and add that until it can the
source reads no data and this backend reads Elasticsearch only. Of the other manifest text,
OpenSearch's index pattern help said "the agent reads (read-only)" and now says it names the
pattern and cannot be read yet; its time field help said the field "Drives the durable cursor" and
now names the field's use without a present poll. The setup text and key help already said they
are not read. `read_support`, `capabilities` and the fields are unchanged.
`test_unreadable_connector_descriptions_say_what_read_support_says` (in
`test_round21_kgd_manifests.py`) holds both and fails on the old descriptions. Pins found: no
backend test pinned the old text; the generated types, the Console map and the knowledge corpus do
not carry manifest descriptions; the one Console copy was the `ConnectorPicker.keyboard` fixture,
which now mirrors the new wording (its parenthetical still tests the card's drop). On a seeded
Demo, Browse connectors shows for OpenSearch the card "The OpenSearch connector is registered and
a source can be saved, but this backend cannot read OpenSearch yet." beside **Not read by this
backend yet**, and the detail repeats it before the full description (the detail leads with the
card sentence for every connector, SRC2 X7); Wazuh reads the same with "the Wazuh indexer". The
frozen comment in `deploy/docker-compose.agnostic.yml` is untouched.

**Seen and left.** `COMPATIBILITY.md` (its state backend table) says the Elasticsearch backend
"Falls back to an in-memory store if ES is unreachable", the claim this section removed from
`docs/TROUBLESHOOTING.md`, and the comment on `Secrets.es_store_enabled` in `config.py` says the
same; neither file is in this track. `SECURITY.md`'s Round 3 summary ("19 enrichment providers (§7)
replaced the original 2") records that round's count and stays. In the `SECURITY.md` diagram the
rows with the third box's top and bottom borders, the row below them and the frame's bottom line are
one character shorter than the rows around them, as before this track; aligning them rewrites the
row that holds the em dashes of "UNTRUSTED DATA" and "suite bookkeeping", which the house rules keep
out of new lines. `docs/USAGE.md` section 32 still counts "39 auto-discovered `routes_*.py` feature
routers".

**Checks.** The docs, version and connector manifest files (`test_docs_*`, `test_hunt_docs`,
`test_release_version_guards`, `test_round21_help_center_docs`, `test_rule_versions_store`, the
five connector files and `test_round21_kgd_manifests`) pass 349 of 349; the 19 test files that
read a changed page or connector pass 420 of 420; `test_round21_help_center_docs.py` passes 29.
The Console catalogue tests (the `ConnectorPicker` files, Browse connectors and the key guide
sections) pass 50 of 50, with `tsc` and `eslint` clean. `check_docs.py` passes (103 public pages),
`build_app_knowledge.py --check` reports the corpus current (none of these pages feeds it),
`check_version.py` is consistent, ruff is clean, and the spine diff against `dfbcd6bf` is empty.

**Second round, NP-DOCS-V5-1 to NP-DOCS-V5-4.** The verifier of `b0b75f89` found I74 to I77 fixed
and four minor new problems; this round fixes each, with a test or a measurement that fails on the
first round's text and passes now.

**NP-DOCS-V5-1 (`89d89a35`).** The I77 test had been inserted inside
`test_unreadable_connectors_say_so`, so that test's last assertion, the OpenSearch `docs_url` pin,
ran at the end of `test_unreadable_connector_descriptions_say_what_read_support_says`. The pin is
back where `e0dcc478` had it. With the `docs_url` changed in a scratch copy, the pin failed under
the descriptions test before and fails under `test_unreadable_connectors_say_so` now.

**NP-DOCS-V5-2 (`39130a23`).** `docs/RUNBOOK.md` section 6's **State store unreachable** row said
data is not durable "while degraded to in-memory", the fallback I74 took out of TROUBLESHOOTING
section C. No code swaps a store that cannot be reached for the in-memory one, so the row now says
the store fails its probe: `GET /api/health` reads `status` `degraded` with `state_store_connected`
`false`, and `GET /api/health/ready` answers `503` `not_ready`, until the store passes its write
probe again. `test_every_health_page_says_store_type_names_the_state_store` reads the row
(`_STORE_TYPE_OLD` gains "degraded to in-memory") and calls both endpoints on an Elasticsearch store
whose state ping fails and on a PostgreSQL store with no engine; it fails on the old row.

**NP-DOCS-V5-3 (`4e92793b`).** The read-claim guard now also reads "pull" after "you", "and", "then"
or "to", and "pull" before what it takes ("pull its alerts", "pull OpenSearch alerts"), never the
noun before "sources", "connectors", "group", "requests", "ingestion", "windows" or "receivers"
("applies to pull sources", "push and pull connectors"), nor after "a" or "the", nor in a "pull log
source". So "to pull" is no longer left out as the first round said; it is read as the verb unless a
noun follows. `_NOT_READ` adds "never fetched" (or read, pulled, polled), "only Elasticsearch is
supported" (not after a hyphen or "not", so "read-only Elasticsearch" stays out) and "Elasticsearch
is the only". A denial now counts unless the clause that holds it names another source (a source
type id, such as Splunk or QRadar, or a receiver's display name) and no not-yet connector, and a
clause opened by "which", "that" or "who" is read with the clause before it, so "OpenSearch is
supported, unlike Splunk which is not supported" is a claim. The shape test gains eight claims (the
verifier's four missed pull forms and its "unlike Splunk" sentence among them) and ten true
sentences (its "never fetched" and "Only Elasticsearch is supported" among them). The guard of
`b0b75f89` gets 13 of those 18 wrong, the new one none, and the scan still reads 99 pages and flags
no sentence, so no page needed a change and nothing was excluded.

**NP-DOCS-V5-4.** One prose line of the **Seen and left** paragraph above was 108 characters; the
paragraph is rewrapped at 100 with no word changed, and section 17 has no prose line over 100.

**Seen and left, second round.** The guard is still a reading of sentences, not a parser: a denial
in a clause that names another source is read as that source's, so "OpenSearch saves, but like
syslog it cannot be read yet" is flagged (it fails loudly; it never lets a claim pass), and "Neither
Splunk nor OpenSearch is read" is flagged as before, having no denial word. No scanned page writes
either. `COMPATIBILITY.md` and the comment on `Secrets.es_store_enabled` in `config.py` still claim
the in-memory fallback, outside this track's files.

**Checks, second round.** The docs, version and connector manifest files pass 349 of 349; the 19
test files that read a changed page or connector pass 420 of 420; the 47 test files that name a
changed page, OpenSearch, Wazuh or the provider registry, with `test_app_knowledge`, pass 1,499 of
1,499; `test_round21_help_center_docs.py` passes 29 and `test_round21_kgd_manifests.py` 17. The
Console catalogue tests pass 50 of 50 (no Console file changed this round). `check_docs.py` passes
(103 public pages), `build_app_knowledge.py --check` reports the corpus current (1,610 chunks),
`check_version.py` is consistent, ruff is clean, and the spine diff against `dfbcd6bf` is empty.

## 18. I81 to I84

Rulings I81 to I84 of `../SIGNOFF.md` (track `r21/p9-docs`, from `c4dd6f57`): the docs final
verifier's NP-DOCS-V6-1 to NP-DOCS-V6-4 (`INT.md` sections 20.3 and 20.13) and the leftovers
section 17 recorded. No product behaviour changes: the product code changed is one comment in
`config.py`; everything else is pages and the guards beside them. Each test below was run
against the old text, one page at a time, and fails on each.

**I81, NP-DOCS-V6-1 (`7aa0d49a`).** What the code does: `state._build_es_client` builds
`RealESClient` when `es_store_enabled` is on and an Elasticsearch key is set, and catches a
constructor failure; with no key, with the switch off or when the client cannot be built it
returns `InMemoryESClient`, whose ping and write probe always pass, so `_state_store_probe`
answers `(True, "InMemoryESClient")` and `GET /api/health` reads `status` `ok`. A keyed client
whose cluster cannot be reached is kept and reads `degraded`. With `es_ca_cert` set to a path
that does not exist the backend logs that it could not build the real client and runs on the
in-memory store (checked on this tree). The `docs/RUNBOOK.md` **State store unreachable** row
now says a store that cannot be reached does not fall back, and that on the Elasticsearch
backend a missing key, `es_store_enabled` off or a client the backend cannot build (a CA
certificate path that does not exist, for example) runs on the in-memory store with `status`
`ok` and `store_type` `InMemoryESClient`, its data not durable until fixed, keeping its pointer
to TROUBLESHOOTING sections A and C. The `COMPATIBILITY.md` state backend row ("Falls back to an
in-memory store if ES is unreachable") and the comment on `Secrets.es_store_enabled` ("when ES is
unreachable it automatically falls back") say the same. The new
`test_the_state_store_pages_name_the_cases_that_run_in_memory` builds the three in-memory cases,
reads health and the probe, and holds the row, the compatibility row and the comment to them;
`_STORE_TYPE_OLD` gains the two old phrases, and the existing health test reads the row's new
opening. Fail before: the old RUNBOOK row fails both health tests, the old compatibility row and
the old comment each fail the new test; all pass now.

**I82, NP-DOCS-V6-2 and NP-DOCS-V6-3 (`8b67bd7d`).** `_NOT_READ` in
`test_round21_help_center_docs.py` keeps the narrow denials ("not read", "cannot be read",
"cannot pull from", "not fetched", "not supported") with the V5-3 rule (one counts unless its
clause names another source and no not-yet connector) and gains the natural denials of the verbs
the guard reads: "does not pull" (or fetch, poll, read), "is not polled", and "isn't read" (or
pulled, fetched, polled). The broad denials move to `_BROAD_NOT_READ`: "never read" (or pulled,
fetched, polled), "only Elasticsearch is read" (or supported, polled, searched, pulled,
fetched), "Elasticsearch is the only", "reads Elasticsearch only" (the like of "only
Elasticsearch is read") and the new "nothing is pulled" (or no data, no events; pulled,
fetched, read, polled), "neither is read" and "reads no data". A broad denial counts only when
its clause names a connector this backend cannot read, refers back to one (`_REFERS_BACK`: it,
them, neither, the source) or contrasts Elasticsearch with one: the clause names Elasticsearch
and no other clause of the sentence names a not-yet connector beside a read verb of its own. A
sentence end now ends a clause too, so a paragraph read whole never makes one clause of two
sentences (without it, "This guide is for operators connecting OpenSearch. Agentic SOC polls
each source. Its secrets are never read back." would pass as one clause naming OpenSearch).

The verifier's three missed sentences join the shape test's claims and its eight true sentences
its passes. Table 18.1 is the whole shape table, loaded once from `c4dd6f57` and once from this
head: the 100 sentences already there keep their results (49 claims flagged, 51 true sentences
clear, before and after), and of the 11 new ones the base gets all 11 wrong and the head none.
The pytest form fails the same way: with the base's `_NOT_READ` and `denied` put back in place,
`test_the_read_claim_guard_flags_the_shapes_the_pages_used` fails on the first new claim.

Run over the 99 scanned pages, the base guard flags none; the head guard flagged one true
sentence of `docs/USAGE.md`, 'OpenSearch and the Wazuh indexer stop at identity (C3 reads "The
server answered, but this backend reads Elasticsearch only."):', whose verb "C3 reads" (the
check's message reads) sits beside the not-yet names, so the contrast fails. The page now says
"C3 says", which is what the check does (its message, from `engine/source_test.py`), and the scan
flags none. Nothing was excluded or allow-listed.

Own probes beyond the ruling's sentences, base then head: "OpenSearch is polled each minute, and
the router reads Elasticsearch only." passes then is caught; the three-sentence paragraph above
passes then is caught; "OpenSearch sources save. Nothing is pulled from them yet." and
"OpenSearch doesn't poll yet." are flagged then pass; "Only Elasticsearch is polled; OpenSearch
and the Wazuh indexer wait for a read path." passes on both.

**The guard's limits.** This is its last widening in Round 21 (ruling I82); a later miss is a
ROADMAP line. It is a reading of sentences, not a parser, and on this head it still:

* clears a claim beside a denial whose clause refers back with "it", "them", "neither" or "the
  source" when the word refers back to the connector but the denial is about something else,
  such as reading twice or another reader ("OpenSearch is polled each minute, and it is never
  read twice." passes);
* clears a claim beside a narrow denial whose clause names no source at all, the V5-3 rule
  ("The Wazuh indexer is polled on a durable cursor, and its secrets are not read back." passes);
* reads a claim and a denial with no comma, semicolon, colon, contrast word or sentence end
  between them as one clause ("OpenSearch is polled and its secrets are never read back."
  passes);
* misses a claim whose verb is outside `_READ_VERB` ("Agentic SOC collects alerts from
  OpenSearch and the Wazuh indexer.", "Agentic SOC ingests OpenSearch alerts.");
* flags a true sentence whose denial sits in a clause naming another source ("OpenSearch saves,
  but like syslog it cannot be read yet."), one with no denial word it knows ("Neither Splunk nor
  OpenSearch is read."), and one whose read verb belongs to something else beside a not-yet name
  (the USAGE sentence with "C3 reads"); these fail loudly and never let a claim pass;
* flags a true sentence whose denial follows an abbreviation, because the full stop of e.g.,
  i.e. or etc. ends a clause since ruling I82 made a sentence end one ("OpenSearch (e.g. version
  2) is never read." is flagged; ruling I91, NP-DOCS-V8-1);
* clears a claim beside a denial about something else in a clause that itself names the
  connector, as the guard before ruling I82 did too ("OpenSearch is polled, and OpenSearch keys
  are never read back." passes; ruling I91, NP-DOCS-V8-1);
* names OpenSearch and the Wazuh indexer only by those words (Wazuh only beside "indexer",
  "pull" or another pull connector) and their backticked ids, so a page that calls them by
  another name is not read.

Three of these shapes pass only since ruling I82: the guard of `c4dd6f57` flagged each, and the
refers-back rule and the natural denials the ruling asked for let them through. "OpenSearch is
queried, and neither is read by the router." (a "neither" that refers back), "OpenSearch is
polled, and the Console reads no data from it." ("reads no data" with "it") and "OpenSearch is
browsed in Logs, and it isn't read twice." (the narrow "isn't read" under the V5-3 rule) pass
on this head, beside the limits above, for ROADMAP section M (ruling I86). The new
`test_the_guard_limits_recorded_in_section_18_still_hold` holds each probe of this list, these
three among them, to the guard and to this record, so a later widening that fixes one fails it
until the record says so (NP-DOCS-V7-1).

**I83, NP-DOCS-V6-4 (`dfa2f42c`).** Counted on this tree: `BUILTIN_PROVIDERS` holds 38 classes
with 38 distinct names, all registered, in 36 provider files (`abusech.py` holds URLhaus,
ThreatFox and MalwareBazaar); six are keyless and on by default (`shodan_internetdb`, `ipinfo`,
`rdap`, `circl_hashlookup`, `dshield`, `onionoo`) and four keyless and off (`spamhaus`,
`cymru_mhr`, `robtex`, `crt_sh`), as the verifier counted. The Enrichment bullet of
`docs/TROUBLESHOOTING.md` says 38 and names the six keyless providers on by default and the four
off (it named three); its pointer says "the full list of the 38 providers". The pointer's target,
`docs/ENVIRONMENT.md` section 2.7, names all 38 (Round 3's 19 in its opening and three bullets,
AbuseIPDB and VirusTotal in the opening, IPinfo both as keyless and by its optional token; Round
11's 19 in its three bullets), so the pointer keeps its place and section 2.7 is unchanged. The
Enrichment row of `COMPATIBILITY.md` says 38 providers in 36 files, names every one and the
keyless ones on and off by default, and loses its em dash. The Help Center page
`docs/intelligence/enrichment.md` ("v0.1 registers 19 provider adapters") says "Agentic SOC
registers 38 provider adapters", lists all 38 and names the keyless ones on and off.
`test_the_compatibility_page_counts_the_built_in_enrichment_providers` (the I54 and I77 guard)
now also reads the three: every provider count on them against the registry, every registered
provider's name on the two that list them (`_PROVIDER_WORDS`, whose keys must be the registry's
names, so a new provider fails it until the pages name it), and the keyless lists against the
manifests. It fails on each old page and on the old pointer alone. The records of earlier rounds
stay as history: the HANDOFF commit table, `docs/ROADMAP_RESEARCH.md`, the Round 3 summary in
`SECURITY.md` and the Round 3 framing in `docs/ENVIRONMENT.md` section 2.7.

**I84 (`15c37b0d`).** `main.py::discover_feature_routers()` mounts 57 feature routers (57
`routes_*.py` modules, each with its `router`). `docs/USAGE.md` section 32 says 57 in place of
39, and its opening takes a colon where an em dash followed "under `/api`". The new
`test_the_usage_guide_counts_the_feature_routers` calls `discover_feature_routers` and reads the
number from the page; it fails on the old page (39 against 57). `SECURITY.md`'s trust boundary
diagram is redrawn on fixed columns with its content kept: the browser box is two columns wider,
so "(React/Tailwind)" sits inside its sides; the backend box and the line down from it keep
their columns on every row (the old box moved a column on its last three rows and the line moved
a column at its arrow); the TRUST BOUNDARY 3 frame has its sides on every row, every row 89
characters (the old frame's rows were 87 to 89 and its left side was missing beside the boxes);
and the third box's border rows sit on its sides. The UNTRUSTED DATA row loses both its em
dashes ("UNTRUSTED DATA", "suite bookkeeping"). The I77 width check calls the new
`_security_diagram_misaligned`, which reads every row of the frame, every box's sides and corners
and the line down from the backend; it reports 16 problems on the old diagram and none now. The
repeated card sentence of the connector detail (SRC2 X7) and the frozen Compose comment stay.

**Checks.** All runs with the shared interpreter and the proxy and AWS variables unset.
`test_round21_help_center_docs.py` passes 31 (29 at `c4dd6f57`, with the two new tests). The 34
test files that hold the docs, version and connector manifest guards, the enrichment registry,
provider and key tests, `test_app_knowledge` and every backend test that reads a changed page or
calls `discover_feature_routers` pass 819, with 3 skipped. `check_docs.py` passes (103 public
pages), `check_version.py` is consistent (0.2.2, docs 0.2), the ruff fatal selection is clean,
and the spine diff against `dfbcd6bf` is empty. `build_app_knowledge.py --check` reports the
corpus stale for one chunk, `intelligence/enrichment#built-in-providers:0`, the Help Center page
I83 changed; the corpus is left for the merge step to regenerate. No Console file changed.

**Table 18.1, the shape test before and after.** Each sentence of the shape test's claims and
passes as `c4dd6f57` had them (1 to 100), then ruling I82's eleven (101 to 111), read by the
guard of `c4dd6f57` (Before) and of this head (After); "(wrong)" marks a claim that passes or a
true sentence that is flagged. A line break in a sentence is written `\n`, a pipe `\|`, and row
64's cluster address is written as "(the cluster URL)".

| # | Kind | Before (`c4dd6f57`) | After | Sentence |
|---|---|---|---|---|
| 1 | claim | flagged | flagged | Three pull connectors read your SIEM or log store with a read-only, scoped key. |
| 2 | claim | flagged | flagged | A PostgreSQL deployment can read Elasticsearch/OpenSearch/Wazuh or accept only pushed events; |
| 3 | claim | flagged | flagged | One deployment can read from Elasticsearch, OpenSearch, Wazuh, a webhook, syslog, Kafka, and more. |
| 4 | claim | flagged | flagged | Agentic SOC reads security sources through 3 pull connectors (Elasticsearch, OpenSearch, and the Wazuh indexer) with a read-only, scoped key. |
| 5 | claim | flagged | flagged | Set `TLSOC_ES_URL` to pre-seed an Elasticsearch / OpenSearch / Wazuh **pull** log source so it's wired at boot (you can instead add it in the wizard). |
| 6 | claim | flagged | flagged | > **Honesty about scope.** Today's **pull** connectors are **Elasticsearch, > OpenSearch, and Wazuh** (Wazuh via its indexer). |
| 7 | claim | flagged | flagged | Pull sources today: Elasticsearch / OpenSearch / Wazuh (point `ES_URL` + a read-only `ES_API_KEY` at that cluster). |
| 8 | claim | flagged | flagged | Push receivers and the Elasticsearch, OpenSearch and Wazuh connectors list events. |
| 9 | claim | flagged | flagged | The suite ingests from any number of configured **sources** (pull connectors, Elasticsearch / OpenSearch / Wazuh, or push receivers). |
| 10 | claim | flagged | flagged | - **Pull sources** (Elasticsearch / OpenSearch / Wazuh) run a **bounded (hard-capped at 200), read-only, field-mapping-aware scoped search**, so what you see is exactly what the agent can read. |
| 11 | claim | flagged | flagged | Every event that holds the value is matched natively on Elasticsearch, OpenSearch and Wazuh with clauses typed by `_field_caps` on the read-only client (#1). |
| 12 | claim | flagged | flagged | On Elasticsearch, OpenSearch and Wazuh the search runs in the source itself; |
| 13 | claim | flagged | flagged | **What is exact.** On Elasticsearch, OpenSearch and Wazuh the counts, Matched as, the top values and first and last seen cover every matching record in the window. |
| 14 | claim | flagged | flagged | A pull source (Elasticsearch, OpenSearch, Wazuh) is searched natively over everything its index pattern holds, typed by its own field mapping and read with its read-only key. |
| 15 | claim | flagged | flagged | To search event logs that arrive by push, forward them to Elasticsearch or OpenSearch as well and add that cluster as a pull source. |
| 16 | claim | flagged | flagged | Existing Elastic/OpenSearch/Wazuh systems remain external data sources; Agentic SOC consumes them with least-privilege credentials. |
| 17 | claim | flagged | flagged | Elasticsearch, OpenSearch and Wazuh compile it natively, one exact clause per field typed by `_field_caps`. |
| 18 | claim | flagged | flagged | OpenSearch/Wazuh-compatible endpoints can fall back to offset paging when PIT is not available. |
| 19 | claim | flagged | flagged | \| Pull \| Agentic SOC polls a read/search API \| Elasticsearch, OpenSearch, Wazuh indexer \| |
| 20 | claim | flagged | flagged | The OpenSearch-compatible offset fallback is not claimed exactly-once while a live index refreshes. |
| 21 | claim | flagged | flagged | This backend reads Elasticsearch, OpenSearch and the Wazuh indexer with a read-only key. |
| 22 | claim | flagged | flagged | Agentic SOC searches OpenSearch and the Wazuh indexer with a read-only key. |
| 23 | claim | flagged | flagged | Agentic SOC queries OpenSearch and the Wazuh indexer with a read-only key. |
| 24 | claim | flagged | flagged | We query OpenSearch and the Wazuh indexer with a read-only key. |
| 25 | claim | flagged | flagged | Supported pull sources: Elasticsearch, OpenSearch and Wazuh. |
| 26 | claim | flagged | flagged | The investigator browses Elasticsearch, OpenSearch and Wazuh sources. |
| 27 | claim | flagged | flagged | Elasticsearch, OpenSearch and Wazuh indexer sources work out of the box. |
| 28 | claim | flagged | flagged | OpenSearch and Wazuh indexer sources are polled on a durable cursor. |
| 29 | claim | flagged | flagged | **Built (3):** Elasticsearch, OpenSearch, Wazuh (its indexer reuses the OpenSearch connector). |
| 30 | claim | flagged | flagged | - **Built, all 3 pull connectors:** `elasticsearch`, `opensearch`, `wazuh`, plus the Demo connector. |
| 31 | claim | flagged | flagged | ### Sources other than Elasticsearch, OpenSearch and Wazuh match an entity in their newest events |
| 32 | claim | flagged | flagged | Agentic SOC pulls alerts from OpenSearch and the Wazuh indexer. |
| 33 | claim | flagged | flagged | Agentic SOC fetches events from OpenSearch and Wazuh indexer sources. |
| 34 | claim | flagged | flagged | OpenSearch and the Wazuh indexer are supported pull sources. |
| 35 | claim | flagged | flagged | OpenSearch and Wazuh are fully supported. |
| 36 | claim | flagged | flagged | Pull from Elasticsearch, OpenSearch or the Wazuh indexer. |
| 37 | claim | flagged | flagged | \| OpenSearch \| Pull \| Supported \| |
| 38 | claim | flagged | flagged | Alerts are pulled from OpenSearch on a durable cursor. |
| 39 | claim | flagged | flagged | We pull events from the Wazuh indexer every minute. |
| 40 | claim | flagged | flagged | Agentic SOC can fetch alerts from an OpenSearch cluster. |
| 41 | claim | flagged | flagged | Events were fetched from the Wazuh indexer and correlated. |
| 42 | claim | flagged | flagged | Connect OpenSearch to pull its alerts. |
| 43 | claim | flagged | flagged | Connect OpenSearch and pull its alerts. |
| 44 | claim | flagged | flagged | You pull alerts from OpenSearch. |
| 45 | claim | flagged | flagged | Analysts pull OpenSearch alerts into cases. |
| 46 | claim | flagged | flagged | Then pull events from the Wazuh indexer. |
| 47 | claim | flagged | flagged | OpenSearch is supported, unlike Splunk which is not supported. |
| 48 | claim | flagged | flagged | OpenSearch alerts are read, unlike QRadar alerts, which are not read yet. |
| 49 | claim | flagged | flagged | The Wazuh indexer is polled on a durable cursor, while Kafka topics are not read. |
| 50 | true | passes | passes | Three pull connectors are registered: this backend reads Elasticsearch with a read-only, scoped key, and OpenSearch and the Wazuh indexer can be saved but are not read yet. |
| 51 | true | passes | passes | An OpenSearch or Wazuh Indexer source saves, but this backend reads Elasticsearch only. |
| 52 | true | passes | passes | Pull, read-only key for Elasticsearch, OpenSearch and Wazuh. |
| 53 | true | passes | passes | Pull connectors read your log stores with a read-only key and never modify them. |
| 54 | true | passes | passes | OpenSearch and Wazuh sources are not read. |
| 55 | true | passes | passes | OpenSearch and Wazuh indexer guides wait for their read path. |
| 56 | true | passes | passes | \| SIEM and log stores \| Elasticsearch, OpenSearch, Wazuh indexer \| Pull, read-only key \| |
| 57 | true | passes | passes | One deployment can read from Elasticsearch, a webhook, syslog, Kafka, and more. OpenSearch and Wazuh indexer sources can be saved, but this backend cannot read them yet. |
| 58 | true | passes | passes | Today's **pull** connectors are **Elasticsearch, OpenSearch, and Wazuh** (Wazuh via its indexer), and this backend reads Elasticsearch only: an OpenSearch or Wazuh indexer source saves, but it cannot be read yet. |
| 59 | true | passes | passes | The pull source this backend reads today is Elasticsearch (point `ES_URL` + a read-only `ES_API_KEY` at that cluster); OpenSearch and Wazuh indexer sources can be saved but are not read yet. |
| 60 | true | passes | passes | On an Elasticsearch source the search runs in the source itself; other sources read their newest events and keep the matching ones. OpenSearch and Wazuh indexer sources cannot be read yet. |
| 61 | true | passes | passes | An Elasticsearch source compiles it natively (OpenSearch and Wazuh indexer sources cannot be read yet), one exact clause per field. |
| 62 | true | passes | passes | Agentic SOC registers 3 pull connectors (Elasticsearch, OpenSearch, and the Wazuh indexer). It reads Elasticsearch with a read-only, scoped key; OpenSearch and Wazuh indexer sources can be saved but are not read yet. |
| 63 | true | passes | passes | Forward them to Elasticsearch as well and add that cluster as a pull source (OpenSearch cannot be read yet). |
| 64 | true | passes | passes | ```\n        log source ── pull: (the cluster URL) (read-only ES_API_KEY)  [Elasticsearch]\n```\n |
| 65 | true | passes | passes | Each event's raw severity is read on its own source's scale, so a Wazuh 0 to 15 and a QRadar 0 to 10 source land in the same five levels. |
| 66 | true | passes | passes | An OpenSearch or Wazuh source answers "Hunting reads Elasticsearch sources and push sources only in this version." and is never counted as a zero. |
| 67 | true | passes | passes | Use a credential limited to `read` and index metadata; never use an OpenSearch/Wazuh administrator. |
| 68 | true | passes | passes | **Built (3):** Elasticsearch, which this backend reads, and OpenSearch and Wazuh (its indexer reuses the OpenSearch connector), which are registered and save but cannot be read yet (`read_support` `not_yet`); plus a 4th, `DemoPullConnector`, active only in Demo Mode. |
| 69 | true | passes | passes | - **Built, all 3 pull connectors:** `elasticsearch`, which this backend reads, and `opensearch` and `wazuh` (reuses the OpenSearch connector), which are registered and save but are not read yet (`read_support` `not_yet`); plus the Demo-Mode-only `DemoPullConnector`. |
| 70 | true | passes | passes | This guide is for operators connecting Elasticsearch, OpenSearch, or a Wazuh indexer. Agentic SOC polls each enabled Elasticsearch source and feed on its own cursor and also uses a primary pull source for ad-hoc read-only investigation queries. OpenSearch and Wazuh indexer sources save, but Agentic SOC cannot read them yet. |
| 71 | true | passes | passes | ### Sources other than Elasticsearch match an entity in their newest events |
| 72 | true | passes | passes | ```\n  │  pull: Elasticsearch;    │\n  │   push: webhook/HEC/     │\n```\n |
| 73 | true | passes | passes | - **19 built-in connectors:** 3 pull connectors (Elasticsearch, OpenSearch, Wazuh indexer) and 16 push receivers. OpenSearch and the Wazuh indexer can be saved but are not read yet. |
| 74 | true | passes | passes | - **Pull sources** (Elasticsearch / OpenSearch / Wazuh): supply the cluster URL and a **read-only** API key. |
| 75 | true | passes | passes | An OpenSearch query or a Wazuh indexer search is never sent: the Query blocks name Elasticsearch. |
| 76 | true | passes | passes | The source credential should have only read and index-metadata access. Never supply an OpenSearch administrator, or a Wazuh administrator. The guide names the patterns the source reads. |
| 77 | true | passes | passes | Set the ladder maximum: 16 for Wazuh rule levels. On a pull source the maximum is read each poll. |
| 78 | true | passes | passes | OpenSearch and Wazuh are registered pull connectors this backend cannot read yet. |
| 79 | true | passes | passes | Elasticsearch is the only pull source this backend reads. |
| 80 | true | passes | passes | An OpenSearch pull connector is registered beside the Elasticsearch one. |
| 81 | true | passes | passes | The OpenSearch and Wazuh indexer cards sit under Pull in Browse connectors. |
| 82 | true | passes | passes | \| OpenSearch \| `opensearch` \| Pull \| Registered \| |
| 83 | true | passes | passes | OpenSearch and Wazuh indexer pull sources carry `read_support` `not_yet`, never `supported`. |
| 84 | true | passes | passes | OpenSearch and Wazuh indexer sources are not supported yet. |
| 85 | true | passes | passes | OpenSearch and Wazuh indexer sources are unsupported in this version. |
| 86 | true | passes | passes | The OpenSearch manifest names `fetch_by_ids` among its capabilities. |
| 87 | true | passes | passes | A fetch from an OpenSearch source is never sent. |
| 88 | true | passes | passes | This backend cannot pull from OpenSearch or the Wazuh indexer yet. |
| 89 | true | passes | passes | OpenSearch and Wazuh indexer events are not fetched yet. |
| 90 | true | passes | passes | The same field mapping applies to pull sources such as OpenSearch and the Wazuh indexer. |
| 91 | true | passes | passes | OpenSearch sources are never fetched. |
| 92 | true | passes | passes | OpenSearch and Wazuh indexer sources are never pulled or polled. |
| 93 | true | passes | passes | Only Elasticsearch is supported; OpenSearch and the Wazuh indexer are registered. |
| 94 | true | passes | passes | Only Elasticsearch is read; OpenSearch and Wazuh indexer sources save. |
| 95 | true | passes | passes | Elasticsearch is the only pull source this backend reads; OpenSearch and Wazuh are registered. |
| 96 | true | passes | passes | OpenSearch and Wazuh indexer sources save, but this backend cannot read them yet. |
| 97 | true | passes | passes | OpenSearch is not supported yet, unlike Elasticsearch, which this backend reads. |
| 98 | true | passes | passes | OpenSearch and the Wazuh indexer sit beside push and pull sources. |
| 99 | true | passes | passes | Push and pull connectors both list OpenSearch. |
| 100 | true | passes | passes | - **For a PULL log source** (Elasticsearch / OpenSearch / Wazuh): a **read-only** credential (an ES-compatible API key) and the cluster URL. |
| 101 | claim | passes (wrong) | flagged | The Wazuh indexer is polled on a durable cursor, and its secrets are never read back. |
| 102 | claim | passes (wrong) | flagged | OpenSearch is supported, and only Elasticsearch is read by the router. |
| 103 | claim | passes (wrong) | flagged | OpenSearch alerts are pulled each minute, and Elasticsearch is the only source with a template. |
| 104 | true | flagged (wrong) | passes | This backend does not pull from OpenSearch yet. |
| 105 | true | flagged (wrong) | passes | This backend does not fetch events from OpenSearch yet. |
| 106 | true | flagged (wrong) | passes | OpenSearch isn't read yet. |
| 107 | true | flagged (wrong) | passes | The Wazuh indexer is not polled yet. |
| 108 | true | flagged (wrong) | passes | No data is pulled from OpenSearch or the Wazuh indexer yet. |
| 109 | true | flagged (wrong) | passes | Wazuh indexer sources can be saved, but nothing is pulled from them yet. |
| 110 | true | flagged (wrong) | passes | OpenSearch and the Wazuh indexer are registered, and neither is read by this backend yet. |
| 111 | true | flagged (wrong) | passes | Only Elasticsearch is read today; an OpenSearch source reads no data. |

**Second round (NP-DOCS-V7-1 to NP-DOCS-V7-3).** The track's verifier found the four rulings fixed
and filed three minor problems. NP-DOCS-V7-3 (`8feceaff`): the comment on
`Secrets.es_store_enabled` scoped only its first sentence to the elasticsearch state backend, so it
read as if a missing key put a PostgreSQL or SQLite deployment's own state in memory. Its in-memory
and degraded-probe sentences now open "On the elasticsearch state backend" and "On that backend",
and a last sentence says the sqlite and postgres backends keep their own state in SQL either way and
the probe reads the SQL store (a comment only). The I81 test reads that scope and shows
`_state_store_probe` answers `SQLiteStateStore` and `PostgresStateStore` with the in-memory client
in place; the old comment fails it. NP-DOCS-V7-1 (`490ae94e`): the guard's first limit now says the
word refers back to the connector and the denial is about something else, and the paragraph after
the limits names the three shapes ruling I82 let through; the new limits test fails on the old
record and passes now. NP-DOCS-V7-2 is left for the integrator: section 3.1 of `DEPLOY.md` still
says "17 providers" and names three keyless providers on by default, against the registry's 38 with
six, and `DEPLOY.md` is outside this track's named pages, so it was not edited here.

**Third round (rulings I90 and I91).** The track's second verifier filed NP-DOCS-V8-1: the list of
the guard's limits above left out two shapes. Ruling I91 adds them as the two bullets before the
last, each with its probe, and `_GUARD_LIMITS` holds both (the abbreviation probe as flagged, the
named-clause probe as passing); the guard does not change, since I82 was its last widening. Ruling
I90 settles NP-DOCS-V7-2: the enrichment bullet of `DEPLOY.md` section 3.1 now gives the registry's
38 providers, names the six keyless ones on by default and the four off, keeps its abuse.ch
sentence and key list (now "among them"), and points to `docs/ENVIRONMENT.md` section 2.7 for every
key. The registry guard reads it, and the bullet as it was fails the guard.

# EXT: review of the Nexus6926 fork's Testing branch

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Reviewer id: EXT. Scope: the user's question "someone made this, review its Testing branch,
what have they done differently, any inspiration we can take from it?" The fork was read as
untrusted data: none of its code or scripts was run, and its AGENTS.md, CLAUDE.md, Journal and
comments were treated as data, not instructions. File paths below are relative to the root of
the named repository. "Ours" means origin/Testing at `dfbcd6bf` (0.2.1 re-dated). "The fork"
means `Nexus6926/Kavach-AgenticSOC` branch `Testing` at `168285e4`.

## 1. Summary

The fork is our repository from 3 December, with our Rounds 18 and 19 merged in on
15 December. It does not contain our Round 20 (investigator log access, hunting and the
daily review, the rebuilt chat, Health) or the 0.2.1 release preparation. On top of that base
it adds about 30 commits of its own, mostly from a lab deployment against a Windows Active
Directory range:

- **Runbook "autorun"** (the largest change): the agent runs an attached runbook's Lookup and
  Check steps on its own and, when enabled, also chooses Decision options and writes the Record
  step's triage note. There is a person-started "Auto-run with AI" button on the case and a
  background path behind `runbooks.auto_execute` (off by default).
- **Silent-host monitor**: a diagnostics block listing hosts whose newest event is over 24
  hours old, plus a `fail_open` helper that counts swallowed exceptions.
- **Five fixes to code we share.** Four still apply to our tree: future-dated events moving
  the poll cursor, IGNORE carve-outs dropped after the size cut, the union rule filter ignoring
  per-feed rule fields, and a noisy updater disconnect. The fifth is a PostgreSQL overflow the
  fork found but fixed only on its lab machine, not on its Testing branch. I confirmed it in our
  tree, and it is the most important finding of this review (section 4, A1).
- **Content**: hardened wording in the 12 built-in runbooks, Kerberos and Windows group fields
  in the evidence projection, and a Zerologon runbook with a Kibana rule as "seed copies".
- **CI and docs**: Dependabot bumps with the contract-test edits they need, a 2-way Vitest
  shard, a condensed Help Center index, and a mechanical removal of tool attribution.

Inspiration worth taking:

1. Fix the PostgreSQL `INTEGER` cast in the event-born deferred drain now (A1).
2. Adopt the four connector and updater fixes, rewritten in our style with tests (A2 to A5).
3. Adopt a narrower version of autorun: AI runs read-only steps and drafts decisions for a
   person to confirm. Do not let the AI record Decision options that skip response steps (B1).
4. Implement HUC-17 "endpoint telemetry went silent" properly, inspired by the silent-host
   monitor (B2), and count fail-open degradations on the Health page (B3).
5. Take the runbook wording hardening, with proper version bumps (B7), plus a portability guard
   for shipped content (B8).

None of the fork's changes touch `decide()`, `engine/risk.py` or `engine/signatures.py`, and
its new model calls go through the gateway. Autorun does weaken a product principle: runbook
runs were human workflow, and AI-chosen options can mark response steps Not applicable.

## 2. Provenance: how the fork relates to our history

- **No shared commit ids.** None of our SHAs exist in the fork. Its history was rewritten: the
  same commits (same authors, dates and messages) have different hashes. Comparing trees, our
  Round 19 merge `92ace0fe` and the fork's `237906f9` are byte-identical except `Journal.md`,
  where the fork stripped tool-authorship names from eight entry headings. This rewrite also
  explains the fork's commit `66e44214`: its rollback lane pin pointed at a commit the rewrite
  removed.
- **Topology.** The fork's first-parent line is our history up to Round 17 (`d9b6644f` equals our
  `d1533adc` in content). It then adds three fork-only commits:
  - `d10b1b1b`: future-dated hits, IGNORE mute and updater disconnects (its PR #1).
  - `ee9ff52a`: union rule filter over per-feed rule fields.
  - `8fdbae0d`: Start trial on a published runbook.

  It then merges our Round 18 and 19 (`c7dc3b1a`, "for lab deploy") and adds about 27
  commits, mostly by an "AgenticSOC Ops" identity (`e992a9de` through `168285e4`).
- **Missing from the fork:** all of our Round 20 (`backend/app/engine/hunt_*`,
  `backend/app/agents/investigator_logs.py`, `backend/app/engine/record_kind.py`,
  `backend/app/api/routes_health.py`, `webui/src/soc/hunts/`) and our release commits `92ff4810`
  and `dfbcd6bf`. The fork's CHANGELOG still dates 0.2.1 to 2026-12-09, and its AGENTS.md still
  names Round 19 as the newest.
- **Naming collision.** The fork calls its own autorun work "Round 20 (POC)" in code comments
  (`backend/app/config.py`, `webui/src/soc/pages/settings/runbooks.tsx`). Any port must not
  reuse that label.
- **Its own Journal says the lab tree differs from its Testing branch.** Several fixes exist only
  on the fork's lab machine and are not on its Testing: a PostgreSQL BigInteger cast, a
  `CaseLocks`/`HybridLock` change, a distributed lock and an architecture hardening test. Only
  the first is relevant to us (A1).
- **Size of the difference** (our Round 19 to the fork tip): 195 files, about 4,655 lines added
  and 872 removed. Roughly half is docs, the Journal and generated artefacts.

## 3. Licence and data hygiene

- **Licence: both Apache-2.0.** `LICENSE` and `backend/LICENSE` are byte-identical in both trees
  (same blob). Apache-2.0 section 4 lets us take ideas or code, provided we keep notices on
  anything copied. This review recommends rewriting rather than copying, so no attribution
  obligation arises. If a specific hunk is ever copied verbatim, keep it attributed in the
  commit message.
- **No secrets found.** I scanned every added line for key, password, secret and token
  assignments and found none.
- **Lab specifics are in the fork (values deliberately not reproduced here):**
  - Its Journal names a private jump-host address of a WireGuard-tunnelled Ludus lab range and
    describes a git-bundle deploy method.
  - `backend/tests/test_runbook_library_portable.py` asserts on a private address of its lab
    domain controller and lists its lab's host and domain names as forbidden tokens. The guard
    test therefore ships the very specifics it guards against.
  - `backend/tests/test_elastic_multifeed_rule_search.py` uses a lab host name.
- **Personal data.** Commit metadata carries personal Gmail addresses, an academic address and
  a `.local` ops identity. That is normal for git, but it means nothing from the fork should be
  pasted into our records verbatim.
- **Infrastructure hints.** The Kibana rule export `deploy/detections/ad-zerologon-01.ndjson`
  records `created_by` and `updated_by` as the built-in `elastic` superuser. That suggests the
  lab was administered with the superuser account (not a secret, but contrary to our #1 posture
  for the product's own key).

## 4. Item-by-item review

Legend for the recommendation column:

- **Adopt fix**: the same defect exists in our tree; fix it in our own words with tests.
- **Adopt idea**: rewrite in our style.
- **Ignore**: not useful or superseded.
- **Ask**: the user decides.

| # | Item (fork commits) | Do we have the defect or an equivalent? | Quality | Risk | Recommendation |
|---|---|---|---|---|---|
| A1 | PostgreSQL int4 overflow in the event-born deferred drain (found by the fork; fixed only on its lab tree) | **Defect present** in `backend/app/stores/sql/repositories.py` | n/a (we write the fix) | High on PostgreSQL | **Adopt fix, first** |
| A2 | Hold future-dated poll hits (`d10b1b1b`) | **Defect present** (no upper bound in `poll_query`) | Good intent, post-filter design | Medium | **Adopt idea** (server-side bound plus a counter) |
| A3 | IGNORE mute on every read (`d10b1b1b`) | **Defect present** (`_log_filter_extra` mutes only `LogFilterQuery`) | Small and correct | Low | **Adopt fix** |
| A4 | Union rule filter over per-feed rule fields (`ee9ff52a`) | **Defect present** (plain `rule` term and `rule_identity_clause` use source-level fields only) | Correct but over-broad, KQL unescaped | Low to medium | **Adopt idea** (index-scoped, escaped) |
| A5 | Quiet updater disconnects (`d10b1b1b`) | **Present** (`updater/agentic_soc_updater/server.py` `_json`) | Small and correct | Very low | **Adopt fix** |
| A6 | Stale "source editor" copy (`472c5e2c`) and stale `webui/README.md` | **Present** (4 strings in `webui/src/soc/pages/Wizard.tsx`; README names `SourceEditor.tsx` and "Playbooks") | Fine, but awkward wording | None | **Adopt fix** (our wording) |
| B1 | Runbook autorun and person-started Auto-run (`e992a9de` and 9 follow-ups) | No equivalent | Moderate; mocked tests | **Product and safety** | **Ask**, then adopt a narrower idea |
| B2 | Silent-host monitor in diagnostics (`9c92efbc` and 4 follow-ups) | Partial: per-source `sources_silent` and HUC-17 (draft) | Moderate; several defects | Medium | **Adopt idea** as HUC-17 or Health, not this code |
| B3 | `fail_open` counters (`9c92efbc`) | No equivalent | Good, small | Low | **Adopt idea** into Health |
| B4 | Observed member events in runbook AI prompts (`e0057573`) | No (our runbook `_case_context` has no events) | Good, fenced | Low | **Adopt idea** |
| B5 | Start trial on a published runbook (`8fdbae0d`, `44648591`) | Superseded by our Round 19 Move back to trial | After merge it only shows a disabled button | None | **Ignore** |
| B6 | Kerberos and Windows group fields in the evidence projection (`1dd30115`, `64c49c7c`) | Gap: our default list lacks them | Useful, but global | Low to medium | **Adopt idea** as a source preset; `event.code` globally |
| B7 | Hardened built-in runbook wording (`ec0eef2a`, `2e57253a`) | Our built-ins are unchanged since Round 19 | Good content; versions left unbumped | Low | **Adopt idea**, with version bumps |
| B8 | Runbook library portability guard (`6556e238`) | No equivalent | Good idea; ships lab tokens | None | **Adopt idea** (our token list, generic) |
| B9 | Zerologon runbook and Kibana rule seeds (`c5a790e6`) | No AD-specific runbooks | Weak (see below) | Medium if shipped | **Ignore the files**; consider an AD content pack |
| B10 | mypy advisory config and pinned dev dependency (`6556e238`) | No | Config only, no CI gate | Low | **Ask** (optional dev tool) |
| C1 | Vitest 2-way shard (`47706be6`) | Not needed now (our lane: 14.5 of 25 min) | Fine | Low | **Ignore for now**; note the backend lane takes 31 min |
| C2 | Dependabot bumps plus contract-test edits (`06e522d7`, `0803e9bd`) | Same bumps open on our repo (#115, #121, #147, #150) | Fine | Low | **Adopt the knowledge** when merging our PRs |
| C3 | Rollback lane N-1 re-pin (`66e44214`) | Fork-only (caused by its history rewrite) | n/a | n/a | **Ignore** |
| C4 | Intermittent React act warning failing strict Vitest (fork Journal) | Unknown; same test base | n/a | Low | **Investigate** |
| D1 | Condensed Help Center index (`64d93fcd`) | Ours still lists every failed tag in prose | Good | None | **Adopt idea** |
| D2 | Tool-attribution scrub (`51e87e58`, `64d93fcd`) | n/a | Poor (broken sentences, `CLAUDE.md` deleted) | n/a | **Ignore** |
| D3 | Docs accuracy pass (`f5a64fbe`) and the `0.2.1.2026-12-lab` What's new id | Mostly about fork features | Mixed | n/a | **Ignore** |

### A1. PostgreSQL `INTEGER` overflow in the event-born deferred drain (adopt fix, first)

**Where.** `list_event_deferred_candidates` in `backend/app/stores/sql/repositories.py`, around
line 456:

```python
decided = cast(doc[("routing", "decided_at_ms")].as_integer(), Integer)
...
.where(decided >= int(decided_after_ms))
```

**What goes wrong.** Compiled for PostgreSQL, this becomes
`CAST(CAST((cases.doc #>> '{routing, decided_at_ms}') AS INTEGER) AS INTEGER) >= <epoch ms>`
(I compiled it with SQLAlchemy locally to check). `routing.decided_at_ms` is epoch
milliseconds, about 1.77e12, far above the PostgreSQL `integer` maximum of 2,147,483,647. Any
such row, or the bound parameter itself, raises "integer out of range".

**Why nobody sees it.** The caller, `PollerManager._drain_event_deferred` in
`backend/app/engine/poller_manager.py`, catches every exception, logs "Event-born deferred
queue read failed" and returns 0. On PostgreSQL, the supported Compose state backend, the
Round 19 second drain pass therefore never drains an event-born deferred candidate. Our backend
suite runs on SQLite, where `INTEGER` is 64-bit, so CI cannot see it.

**Credit.** The fork's Journal reported it ("Postgres INTEGER cast of routing.decided_at_ms with
the drain swallowing the error") and says the fix (cast to `BigInteger`) exists only on its lab
tree.

**Fix.** Cast `decided_at_ms` to `BigInteger`. Add a PostgreSQL-lane test (we already have
`POSTGRES_TEST_DB_URL` acceptance tests) that seeds an event-born deferred case with a real
epoch-millisecond `decided_at_ms` and asserts the page is returned. Consider making the
drain's warning visible on the Health page rather than only in a log.

**Related.** `member_count` is cast to `Integer` at line 201 for sorting. The Elasticsearch
mapping uses `long`. An overflow there needs over 2.1 billion attached events on one case, so
it is low priority, but `BigInteger` is the consistent choice.

**Non-negotiables.** Fixes #4 (deferred candidates are meant to drain) and touches nothing else.

### A2. Future-dated events move the poll cursor (adopt idea)

**Fork change.** `ElasticConnector.poll_feed_scan` drops hits dated after now plus 10 minutes
before computing the watermark, and logs a warning each poll.

**Our defect.** `poll_query` (`backend/app/es/querybuilder.py`) has only a lower bound (`gt
cursor`). `late_arrival_query` reads only the short overlap window behind the cursor, and
nothing in `engine/poller.py` clamps the cursor to the present. One event stamped hours ahead
(a host with a wrong clock or time zone) moves the feed's cursor into the future. Every
correctly dated event after it is then below the cursor and outside the overlap window, so it
is skipped until wall-clock time passes the bad timestamp. That breaks #4 (no skip).

**Better design for us:**

1. Put the bound in the query (`lte now + skew`) in `poll_query`, and in the late window if
   needed. Future hits then never consume pages or need a post-filter.
2. Count the held-back events with a cheap `size: 0` count. Surface the count on the source page
   and as a Test connection check ("N events are dated in the future; check the source clock").
   Logging a warning every poll is not visible enough.
3. Make the skew a bounded setting, defaulting to 10 minutes.

**Tests.** A poll with a future-dated document does not advance the cursor past now, and later
correct events are read. Also cover OpenSearch and Wazuh, which inherit the Elastic connector
but are "not readable yet".

**Caveat.** A host whose clock runs far ahead stays invisible until its time arrives. That is
why the count must be shown, not just logged.

### A3. IGNORE carve-outs muted only on filtered reads (adopt fix)

**Fork change.** `_log_filter_extra` always appends `carve_out_clauses()`, not only for a
`LogFilterQuery`.

**Our defect.** `_tag_events` drops IGNORE-owned hits after the size cut on the union read path.
A plain `StructuredQuery` read therefore asks for N newest hits, can get N muted ones, and
returns an empty page while matching events exist. Plain reads come from:

- chat `search_logs` and `log_stats` (`backend/app/agents/chat_tools/logs.py`);
- `/api/logs` (`backend/app/api/routes.py`);
- case clustering (`backend/app/engine/case_cluster.py`);
- runbook lookups (`backend/app/engine/runbook_runs.py`);
- the rule preview (`backend/app/api/routes_rules.py`);
- hunt targets (`backend/app/engine/hunt_targets.py`).

**Fix.** Apply the mute on every read. Update the test
`test_only_a_filtered_read_carries_the_carve_out_clause` in `backend/tests/test_logs_rule_filter.py`
(the fork's version of that edit shows the shape). Check the audited `query_text`: it gains the
`not _index : ...` part, which is honest about what ran.

**When native clauses are impossible.** `carve_out_clauses()` returns no clause when a pattern is
not expressible as an `_index` wildcard. Keep the post-filter as the backstop, and keep
reporting the total as not exact in that case.

### A4. Union rule filter ignores per-feed rule fields (adopt idea)

**Fork change.** The plain `rule` filter becomes a `bool.should` over the source rule field plus
every live feed's `field_mapping.rule_field`.

**Our defect.** Polling resolves a rule through the feed's mapping (`_feed_prefs`). The union read
(plain `rule` term) and `rule_identity_clause` (used by `LogFilterQuery.rule_any`, rule sheets,
"Open in Logs") use only the source-level `rule_field` and `rule_name_field`. On a multi-feed
source, for example `kibana.alert.rule.name` on an alerts feed and `event.action` on a raw feed,
a rule taken from a raw-feed case matches nothing.

**Do better than the fork:**

1. Scope each feed's field to that feed's indices (`bool: [_index wildcard of the feed, term on
   the feed's field]`). Otherwise a value matching `event.action` on an alerts index is a false
   match.
2. Escape values in the KQL rendering with our `_kql_text`. The fork renders `f'{f} : "{value}"'`
   unescaped, which regresses our Round 18 fix.
3. Apply the same rule-field union to `rule_identity_clause`, not only the plain term.

### A5. Updater disconnect noise (adopt fix)

**Fork change.** In `updater/agentic_soc_updater/server.py`, `Handler._json` catches
`BrokenPipeError` and `ConnectionResetError` and closes quietly.

**Ours.** Ours prints a traceback when the backend's bounded-timeout client hangs up.

**Fix.** Small and correct, because job state is durable. Add the disconnect test. This lies
inside the updater's protected surface, so it needs the updater lane and does not change the
frozen base bytes.

### A6. Stale wording (adopt fix)

**Wizard.** `webui/src/soc/pages/Wizard.tsx` still says:

- "The source editor could not load"
- "The source editor has unsaved work"
- `aria-label="Source editor"`
- "Loading the source editor"

The Round 19 flow is Add a source (`WizardSourceFlow`). The fork's replacement reads awkwardly
("Add a source could not load"). Better: "The Add a source step could not load. Reload the page
to try again." and `aria-label="Add a source"`.

**README.** `webui/README.md` still documents `src/soc/components/SourceEditor.tsx` (retired) and
lists a "Playbooks" page (retired in Round 14; the word is banned from Console-authored copy).
This fits the user's item 4 (standardisation) and item 5 (source addition).

### B1. Runbook autorun (ask the user, then adopt a narrower idea)

**What it is.** In `backend/app/engine/runbook_runs.py` (about +550 lines),
`backend/app/agents/prompts.py`, `backend/app/api/routes_case_runbooks.py`,
`webui/src/soc/runbooks/run/AutorunPanel.tsx` and `webui/src/soc/pages/casedetail/RunbookPanel.tsx`:

- **Settings.** `runbooks.auto_execute` (default off), `auto_execute_max_steps` (40, 1 to 400)
  and `auto_execute_decide` (default off).
- **Background path.** When the matcher attaches a per-case runbook (tier 1 or higher, never the
  fallback), `schedule_autorun` works through steps in order as the system actor:
  - Lookup steps: run the lookup, mark Done only when a usable result is stored.
  - Check steps: one AI draft, confirmed as the note.
  - With `auto_execute_decide` on, also Decision steps (the AI picks an option id) and Record
    steps (the AI writes the triage note).
  - It stops at an Action step, an approval-gated step, any failure, or the step budget.
- **Person-started path.** `POST /api/cases/{case_id}/runbooks/{run_id}/autorun`
  (`runbooks:run` and `sources:read`) runs in the background regardless of the setting, always
  with AI decisions on. A process-local registry reports `autorun_running`. The Console shows a
  "How do you want to work this runbook?" card (Auto-run with AI / Triage manually), polls every
  1.5 s for up to 10 minutes, then shows a "Triage conclusion" callout.
- **Where it would sit in ours.** In our Response tab: above the Next step card for the choice,
  below it for the conclusion. See `01-response-tab-runbook-run.png`.

**Strengths:**

- Every model call goes through `_ai_call`, one gateway call on the `runbook` surface inside the
  daily budget (#6).
- Case values, progress and lookup results are fenced as untrusted (#9).
- Writes go through `_audited_runs_write` with `actor_type="system"` (#2).
- It never reads or writes `decide()` or the verdict (#3).
- Lookups for a person-started run respect the caller's grants.
- Failures hand the step to a person.
- It is dropped on a Demo switch.
- It reuses our `_case_events`, `draft_step` and `confirm_draft`.

**Concerns, strongest first:**

1. **AI-chosen Decision options can skip response steps.** `DecisionOption.marks_not_applicable`
   (`backend/app/models.py`) marks later steps Not applicable. Several built-ins use it, for
   example `suspicious-outbound.md` "Suspicious, not confirmed | skips: isolate-host" and
   `web-application-attack.md` "Attempted | skips: patch-component". With `auto_execute_decide`
   on, or on every person-started run, a model choice removes containment steps from the
   person's to-do list.
   - Log values steer that choice. They are fenced, but prompt injection remains a residual
     risk (OWASP LLM01), and the only mitigation is a sentence in the system prompt.
   - This weakens AGENTS.md's line that runbook runs are human workflow. `decide()` is
     untouched, so it does not break #3, but it is a real product-safety change.
2. **No separate switch for person-started AI decisions.** `start_person_autorun` forces
   `decide=True`. An organisation that wants AI drafts but no AI decisions can only turn off
   `ai_step_drafts` entirely.
3. **AI confirms its own drafts.** `confirm_draft` ("Only a person does this") is called by the
   agent, so the AI-confirmed note and a person's note look alike except for `actor_type`.
   Activity, Team activity and Summary readers would need to label AI-completed steps clearly.
4. **Automation bias.** The "Triage conclusion" callout presents the AI note as the conclusion at
   the top of the Response tab.
5. **Console engineering below our bar:**
   - a 10-minute polling loop with no abort on unmount;
   - no use of our `case.runbook` SSE frames or the Round 16 AI-run registry pattern;
   - em dashes in copy.
6. **Background coupling.** `wait_for_background_lookups` waits on every background task in the
   process with a 30 s timeout. Concurrent autoruns can wait on each other's tasks.
7. **Process-local only.** The `autorun_running` registry is process local (single replica),
   which the fork acknowledges.
8. **Weak tests.** The 20 tests in `backend/tests/test_runbook_autorun.py` monkeypatch every
   write (`update_step`, `draft_step`, `decide_step` and others). They check control flow only:
   not prompt parsing, option skips, audit rows or Demo behaviour.
9. **Demo is unhandled.** The new prompt markers (`[agentic-soc runbook-step-decide v1]`,
   `[agentic-soc runbook-triage-note v1]`) are not handled by our Demo planner. In Demo, a
   decision would likely fail to parse and hand off, which is safe but shows nothing.

**Recommendation (ask the user; it links to items 1 and 3 of the Round 21 brief).** Adopt a
narrower "AI assist the run" feature:

- **Run read-only steps.** The AI runs Lookup steps and drafts Check notes automatically
  (opt-in), and marks them done. Drafts stay drafts until a person confirms, or there is an
  explicit per-org "accept AI notes" switch.
- **Recommend decisions, do not record them.** For Decision steps the AI proposes an option with
  a rationale, shown as a suggestion on the step. A person records it, so any
  `marks_not_applicable` skip is a person's act.
- **No AI conclusion banner.** Show "AI suggested" marks on steps instead.
- **Use the existing machinery.** Progress via `case.runbook` SSE frames and the investigation
  registry pattern, not polling.
- **Test against real stores.** Use our real stores in tests, including skips and audit rows, and
  give the Demo planner a deterministic answer for the new prompts so Demo shows it at zero cost.
- **Feedback loop (item 3).** Record each AI suggestion against the person's final choice, the
  same "comparison, not cause" grammar as runbook trials. That gives a measured agreement rate,
  per runbook and per step, without training on it.

### B2. Silent-host monitor (adopt idea, not code)

**What it is.** `backend/app/engine/source_health.py` (`host_last_events`, `silent_hosts`) and
`_host_freshness_block` in `backend/app/api/routes_diagnostics.py`. It runs a `size: 0` terms
aggregation per source, ordered by each host's `max(@timestamp)` ascending, caps it at 500 hosts,
runs a second pass to re-confirm candidates, and raises a "hosts silent" alert past 24 hours.

**Defects to avoid:**

- **Hard-coded fields.** It uses `host.name` and `@timestamp`, ignoring each source's
  `host_field`, `time_field` and feed mappings (wrong for Wazuh, which uses `agent.name`).
- **Inaccurate ordering.** Elastic documents that ordering terms by a sub-aggregation is
  generally inaccurate, and that "the smallest maximum ... wouldn't be accurately computed".
  The "quietest 500" first pass can miss truly silent hosts on multi-shard indices, and the
  second pass only re-checks hosts it already found.
- **Bypasses our read rules.** It runs on every `GET /api/diagnostics/health`, uncached, outside
  our Round 20 per-source read limiter.
- **Fixed thresholds.** The 24-hour threshold is global: a laptop switched off each night or a
  weekend makes noise. Our own HUC-17 lists exactly that decoy.
- **Test code in production.** It imports `InMemoryESClient` from `es/fake.py` in a route to
  detect "no real log surface".

**Adopt the idea as:**

- a hunt method or daily-review section for our draft
  `backend/app/hunts/usecases/HUC-17-endpoint-telemetry-silent.toml`, with a per-host cadence
  baseline (the Round 4 baseline producer already learns per-signature cadence), an
  expected-offline allowlist, and the source's own host field, through the limiter and the
  pre-send audit rows;
- and, if wanted, a Health check (`hosts_silent`) beside the existing per-source `sources_silent`
  in `backend/app/engine/health_assess.py`.

### B3. Fail-open counters (adopt idea)

**Fork change.** `fail_open(event, logger=...)` (a context manager) and `note_fail_open` in
`backend/app/utils.py` log and count every suppressed exception or empty-when-expected result
under a stable name, exposed in diagnostics.

**For us.** Our codebase has many intentional `except Exception` fail-open blocks, for example
in `backend/app/engine/runtime_health.py`. A per-name counter surfaced on the Round 20 Health page
("silent degradations in the last hour") would turn quiet failures into a measured signal. A2's
held-back count and A1's drain failure would be good first users.

### B4. Observed member events in runbook AI prompts (adopt idea)

**Fork change.** `_case_context` gains `observed_events`: up to 6 member events projected through
the same per-source evidence fields and budget as the investigator (`project_evidence`), fenced
as untrusted.

**For us.** Our runbook AI help (`draft_step`, `suggest_runbook`) sees only case-level values.
This follows our evidence contract, per-cluster projection rather than raw logs (#7, #9), and
would improve drafts. It is also useful input for the runbook selection research (item 1). Add a
test that the block is fenced and bounded.

### B5. Start trial on a published runbook (ignore)

**Fork change.** `live_copy_eligibility` in `backend/app/api/routes_runbook_trials.py`,
`backend/app/api/routes_runbooks.py`. After the fork applied our Round 19 rule D5
(`same_as_live`), the feature reduces to explaining a disabled Start trial, because a copy of
live cannot start a trial.

**For us.** Our Round 19 **Move back to trial** already covers the use case properly.

**Note on the user's item 2** ("trial runbooks not in the Start runbook option"). The fork does
not touch it. In our Demo the picker lists only "Fallback" and "All published runbooks", with no
In trial group (`02-start-runbook-picker.png`), which is consistent with the report.

### B6. Kerberos and Windows group fields in the evidence projection (adopt idea)

**Fork change.** It adds these to `DEFAULT_EVIDENCE_FIELDS` in `backend/app/evidence_fields.py`:

- `event.code`
- `winlog.event_data.SubjectUserName`, `TargetUserName`, `TargetSid`, `MemberName`, `MemberSid`
- `PreAuthType`, `Status`, `TicketEncryptionType`

The fork says that without them AS-REP roasting (event 4768 with pre-auth type 0) reached the
investigator as a bare successful ticket request and went to NEEDS_HUMAN.

**Concerns:**

- Default fields also feed `free_text_search_fields()`, so `contains` searches fan out over
  keyword Windows fields. The fork's lab later had to exclude non-text paths from `contains`,
  per its Journal.
- They spend per-event budget on every non-Windows source too.
- Microsoft notes that event 4768 changed layout with the January 2025 cumulative update, so
  field names can drift.

**Recommendation.**

- Add `event.code` to the global default; it is an ECS core field.
- Ship the Windows fields as a "Windows Security (Winlogbeat or Elastic Agent)" source preset of
  per-source evidence fields. This links to ROADMAP K "source presets for the free stacks" and to
  the user's item 4 (more log sources).

### B7. Built-in runbook hardening (adopt idea, with version bumps)

**Fork change.** It changes the wording of all 12 files in `backend/app/runbooks/library/*.md`:

- Every Benign if line gains "missing, empty, capped or failed lookups are not evidence of benign;
  choose suspicious".
- Capped lookups say "read a full result as at least N".
- Eradication steps say to preserve evidence first.
- Blast-radius warnings on account disabling, key rotation, blocking and patching.
- The malware runbook says a signed or dual-use tool (PsExec, procdump, certutil, rundll32) is
  not benign on that basis.
- The web runbook warns that WAF logs record only blocked requests.
- `reduce-privileges` gains `approval=soc_manager`.

**Quality.** The content is good and matches our honesty rules ("an empty result is a gap, not a
zero").

**Problem.** The fork first bumped every version, then reverted the bumps because seven tests
broke. The fork now has the same version numbers with different text, which breaks provenance:
a case's stamped `runbook_version` no longer identifies its text, and trial or performance
comparisons by version mislead.

**For us.** Write our own wording, bump each built-in's version, and update the version-coupled
fixtures properly.

**Behaviour change.** Benign if text reaches the investigator prompt, so expect slightly more
"suspicious" and NEEDS_HUMAN verdicts. `decide()` is unchanged. Measure it with the replay
harness or a runbook trial before shipping.

### B8. Portability guard for shipped content (adopt idea)

**Fork change.** `backend/tests/test_runbook_library_portable.py` fails the build if a built-in
runbook contains an RFC 1918 address or a sample-environment token.

**For us.** Extend the idea to all shipped content:

- runbooks;
- the hunt library (`backend/app/hunts/library/`, `usecases/`);
- the knowledge corpus;
- release notes.

Use a generic token list: our Demo organisation's names, private ranges, and documentation-range
addresses outside fixtures. Never put a real environment's names into the test itself, which the
fork did.

### B9. Zerologon runbook and Kibana rule seeds (ignore the files; consider the idea)

**What they are.** `deploy/runbooks/zerologon_netlogon.md` and
`deploy/detections/ad-zerologon-01.ndjson`.

**Quality problems:**

- The guidance fields are very long and embed verdict vocabulary (TRUE_POSITIVE, NEEDS_HUMAN)
  inside runbook text.
- The first lookup filters `user.name` against `{{entity.user}}`, but the target is
  `TargetUserName` (the machine account).
- The second lookup filters only event 5829. Microsoft's KB4557222 says 5829 is logged only
  during the initial deployment phase, and enforcement-mode DCs log 5827 (machine accounts) and
  5828 (trust accounts). The runbook also describes 5827 and 5828 as the same thing.
- The fork's own reviewers left these open, and its Journal also notes a version mismatch.
- Shipping a Kibana detection rule for import into the customer's SIEM is outside our read-only
  posture (#12) if the product did it. As documentation it is an operator action.

**The idea worth keeping.** An optional AD identity content pack of runbooks and hunt use cases:

- Zerologon (4742 with an anonymous subject, Netlogon 5827 and 5828);
- AS-REP roasting (4768 with PreAuthType 0);
- Kerberoasting (4769 with RC4);
- DCSync (4662 replication rights);
- privileged group changes (4728, 4732, 4756).

Write it in our grammar, with correct field bindings, under the guidance limit, with Demo
fixtures and hunt evaluation cases. This also fits the user's item 1 (better runbook selection
needs richer runbooks to select between).

### B10. mypy advisory (ask)

**Fork change.** A `[tool.mypy]` block in `backend/pyproject.toml` and `mypy==1.13.0` in
`backend/requirements-dev.txt`, advisory, not gated.

**For us.** Type checking the backend is a reasonable quality goal for item 8 ("highest quality
code"). A pinned dev tool with no CI gate adds little. If wanted, add a ratcheted per-module CI
lane, and extend the fail-closed aggregate and CI contract in the same change, as AGENTS.md
requires.

### C. Tests and CI

- **C1. Vitest sharding.** The fork's whole suite took about 22 of 25 minutes on its runners. On
  ours, the Vitest lane for `dfbcd6bf` took about 14.5 minutes, so it is not needed yet.
  - If adopted, `scripts/check_ci_contract.py` must accept a matrix job, and the strict
    zero-stderr gate (`webui/scripts/test-strict.mjs`) must hold per shard.
  - The slower lane is ours: Backend tests (offline) took about 31 minutes under an 85-minute
    hang guard. Splitting it would shorten feedback more.
- **C2. Dependabot.** Our repository has the same bumps open: deploy-pages 5.0.1 (#115),
  setup-qemu 4.4.0 (#121), cosign (#147) and the Python base image (#150). The fork shows which
  guards each needs:
  - `backend/tests/test_release_version_guards.py::test_the_forward_ported_action_pins_match_main`
    for action pins;
  - `backend/tests/test_distribution_contract.py` for the Python base image.

  It also closed the Node, nginx and Docker major bumps because they move documented runtime
  pins. That is a sensible policy for our #156, #122 and #142 too.
- **C3. Rollback re-pin.** Fork-only, caused by its history rewrite. Ignore.
- **C4. Intermittent act warning.** The fork saw strict Vitest fail on an intermittent React act
  warning while all files passed. Our suite has the same Round 19 base. Worth a look if our lane
  ever flakes.

### D. Documentation

- **D1. Help Center index (adopt idea).** The fork replaced the long "Release status" paragraph in
  `docs/index.md`, which lists every failed 0.1.x tag, with:
  - "Which copy to follow", a three-row table: Installed, Latest Stable, Development;
  - "Where the release stands", pointing to the existing `docs/releases/0.1.md`.

  Ours still has the long paragraph. This is a readability win for item 4.
- **D2. Attribution scrub (ignore).**
  - It mechanically deleted branch names, leaving broken sentences in AGENTS.md ("merged  from",
    "on ,", "branch  (from").
  - It deleted `CLAUDE.md`, which only imports AGENTS.md for agents.
  - It rewrote history, which broke its rollback pin.
- **D3. Accuracy pass (ignore).** The pass documents the fork's own features. It also minted a
  What's new update id `0.2.1.2026-12-lab` that will never exist upstream.

## 5. Non-negotiables check

| # | Effect of the fork's changes |
|---|---|
| 1 | Holds. All new reads use the read-only client. The silent-host check resolves each source's own client. |
| 2 | Holds. Autorun writes are audited as `system`. The silent-host reads are diagnostics, not agent reads, and write no pre-send row; acceptable, but under our Round 20 rule an agent-path port would need one. |
| 3 | Holds in code: `decide()`, `engine/risk.py` and `engine/signatures.py` are untouched. **Weakened in spirit** by autorun: AI-chosen Decision options can mark response steps Not applicable, and runbook runs stop being purely human workflow (B1). |
| 4 | The fork **improves** it (A2) and found a defect in ours (A1). |
| 6 | Holds: new calls use `_ai_call` on the gateway. |
| 7 | Holds: runbook prompts carry projected member events, the sanctioned per-cluster evidence path. |
| 9 | Holds: new prompt inputs are fenced, though autorun leans on fencing to protect a consequential choice (B1). |
| 10 | Holds: `auto_execute` and `auto_execute_decide` default off. The person-started button needs no setting, so it is effectively on for anyone with `runbooks:run` and `sources:read`. |
| 12 | Holds for the product. The Kibana rule seed is a docs-level operator action. No new index, table or KV namespace. |

## 6. Relation to the user's Round 21 asks

| Ask | What the fork offers |
|---|---|
| 1. Runbook selection approaches | Nothing on matching. Indirectly: richer content (B7, B9) and observed events (B4) are useful inputs. |
| 2. Trial runbooks missing from Start runbook | Nothing. The bug reproduces in our Demo picker (`02-start-runbook-picker.png`). |
| 3. Overrides and the feedback loop | Autorun is the opposite direction (the AI acts, the person reviews). Its decide step is a natural place to record AI suggestion against human choice (B1). |
| 4. UI standardisation, more sources | Stale copy fixes (A6), the docs index (D1), a Windows source preset idea (B6). No new connectors or logos. |
| 5. Screenshot guides for API keys | Nothing. |
| 6. Guided tour | Nothing. |
| 7. Review this fork | This document. |
| 8. Quality | A1 to A5 are real defects in our tree; C2 is useful merge knowledge. |

## 7. Ranked recommendations

1. **A1**: cast `decided_at_ms` to `BigInteger` and add a PostgreSQL lane test. Small, high value,
   currently silently broken on the reference deployment.
2. **A2**: bound poll queries to now plus a skew, and surface a count of future-dated events on
   the source page and Test connection.
3. **A3 and A4**: mute IGNORE carve-outs on every read; make rule filters honour per-feed rule
   fields, scoped to their indices and escaped.
4. **A5 and A6**: updater disconnect guard; Wizard and webui README wording.
5. **B1 (ask the user)**: a narrower "AI assists the run" (run read-only steps, suggest decisions,
   a person records them) with SSE progress, real-store tests, a Demo planner answer, and
   suggestion-versus-choice telemetry for the feedback loop.
6. **B7 and B8**: runbook wording hardening with version bumps and a measured behaviour check;
   a portability guard over all shipped content.
7. **B2, B3 and B4**: HUC-17 per-host silence done properly; fail-open counters on Health;
   observed events in runbook AI prompts.
8. **B6 and B9**: `event.code` in the default projection; a Windows Security source preset and an
   optional AD identity content pack.
9. **C2 and D1**: merge our open Dependabot PRs with the guard edits; condense the Help Center
   index.
10. **Ignore**: B5, B10 unless wanted, C1 for now, C3, D2, D3, and the fork's files themselves.
    No code should be copied: everything above is better rewritten to our contracts.

## 8. Method

- **Common ancestor.** SHA lookup (none shared), then tree comparison (our `92ace0fe` against the
  fork's `237906f9`: identical except `Journal.md`). Then a graph walk to find the fork's own
  commits, and a diff of our `92ace0fe` against the fork's `168285e4`, using a scratch bare
  repository with object alternates so neither repository was modified.
- **Applicability.** Each fix was checked against our current files at `dfbcd6bf`. A1 was
  confirmed by compiling the SQLAlchemy expression for the PostgreSQL dialect.
- **Our CI timings** come from the GitHub check runs for `dfbcd6bf`. Open PRs come from the
  GitHub REST API.
- **Screenshots** are from the shared seeded Demo, read-only: one case's Response tab, and the
  Add runbook picker opened and cancelled. No state was changed. Files (not kept in the repository):
  `01-response-tab-runbook-run.png` and `02-start-runbook-picker.png`.

## 9. Sources

- PostgreSQL 16 documentation, numeric types (integer range -2147483648 to +2147483647):
  https://www.postgresql.org/docs/16/datatype-numeric.html
- Elastic, terms aggregation, ordering by a sub-aggregation and its accuracy:
  https://www.elastic.co/guide/en/elasticsearch/reference/current/search-aggregations-bucket-terms-aggregation.html
- Microsoft KB4557222, managing Netlogon secure channel changes for CVE-2020-1472 (events 5827,
  5828, 5829): https://support.microsoft.com/en-us/help/4557222/how-to-manage-the-changes-in-netlogon-secure-channel-connections-assoc
- Microsoft Learn, event 4768 (Kerberos TGT requested; the layout changed with the January 2025
  update): https://learn.microsoft.com/windows/security/threat-protection/auditing/event-4768
- OWASP Top 10 for LLM Applications, LLM01 prompt injection (residual risk for AI-chosen
  options): https://genai.owasp.org/llmrisk/llm01-prompt-injection/
- Apache License 2.0, section 4 (redistribution): https://www.apache.org/licenses/LICENSE-2.0

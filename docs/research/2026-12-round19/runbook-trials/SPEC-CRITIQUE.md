# Round 19 TRIAL: independent critique of SPEC.md

Critic: independent adversarial reviewer, 2026-12-12. Branch `claude/round19` at `c8cf92ca`. Read only: no
repository file was changed except this one. No Demo was started (every claim below was settled in code or by an
offline computation with the backend virtual environment, so ports 18521 and 15521 were not used).

Inputs: `SPEC.md` (this folder), the orchestrator's DECISIONS (house rules, D2 to D8, D26, the TRIAL package
section), the binding critique (sections 1 to 3, and 4.3 TRIAL), `trials.md`, the code the spec cites, and the
Round 17 trial screenshots.

Severity: **blocker** (wrong or unsafe), **major** (missing something the operator asked for or a builder needs),
**minor**.

## 0. Verdict

The spec is unusually thorough: every row of its section 2 checks out in code (section 1 below), the McNemar
figures it quotes are exact, the D4 write order, D3 permissions and D5 refusal are honoured, and the move to copy
the live text to a new version number is a sound reading of "published history is never deleted". It is **not
ready to build as written**. Two findings are unsafe:

1. **TC-01 (blocker):** the new breakdown rows send `waiting`, `discordant`, `normal_close` and `trial_close` over
   blinded records, and the new records filters make exact differencing trivial. That reveals an open case's
   disagreement and both arms' actions to the analyst working it, the exact leak the spec refuses for the day series,
   and it contradicts the spec's own blinding acceptance test.
2. **TC-02 (blocker):** the new cost fields go into `RunbookTrialCounters`, which the existing view copies wholesale
   into `RunbookTrialMetaView.counters` for every reader, so trial spend reaches viewers without `cost:view`.

Eleven majors follow: router deep links that fail closed and cost entry bytes, a false "no trial meta exists"
claim in the compensation, a ledger join that drops the binding surface filter, progress sentences that misstate the
reading rules, no per-case side-by-side, ambiguous blinded-filter counts, a Demo screenshot the spec makes
impossible, Performance disappearing in exactly the "no version meanwhile" state, missing Explain copy, no build
priority order, and an unflagged deviation from D4's wording.

## 1. Claims about today's code (all checked)

| Spec claim (section 2 row) | Result | Evidence |
|---|---|---|
| Start trial gate `canPublish && !demo && !builtin && !retired && publishable && !dirty` | true | `webui/src/soc/runbooks/editor/RunbookEditor.tsx:1478` |
| Ineligible reason line | true | `RunbookEditor.tsx:1816-1821` |
| Trial segment only with a current or earlier trial; opens on Steps | true | `RunbookEditor.tsx:577`, `:1843`, initial view `:334` |
| Detail sends `trial_eligibility` only with a working version, no trial, to a publisher | true | `backend/app/api/routes_runbooks.py:533-539`; `routes_runbook_trials.py:214-227` |
| Eligibility order and sentences | true | `backend/app/engine/runbook_trial.py:84-118`, `:156-192` (state check at `:183`) |
| Start route writes the library first, then `runbook_trials.start` | true | `routes_runbook_trials.py:666-681` |
| `end_on_read` ends a trial whose text is live as `published` | true | `runbook_trial.py:536-558` |
| No `published` to `in_review`; `t_restore_version` makes a new draft, no live-text check | true | `backend/app/engine/runbook_catalog.py:1098-1147` |
| `t_save_draft` edits a working version in place | true | `runbook_catalog.py:951-973` |
| `StoredRunbook.live` is the newest published version | true | `backend/app/stores/runbook_library.py:241-261` |
| A built-in stops matching only while a live copy replaces it | true | `runbook_catalog.py:513-522` |
| "Newer version" only when the live number is higher | true | `backend/app/engine/runbook_runs.py:1414-1417` |
| Model line numbers (`:5835`, `:5838`, `:6171`, `:6792`, `:6900`) | true | `backend/app/models.py` |
| Store keys, bounds (250 records, 512 KiB, 8 pages, 120 slots, 64 KiB, 20 ended) | true | `backend/app/stores/runbook_trials.py:54-75` |
| Day docs written per trial, never exposed | true | `backend/app/engine/runbook_trial_shadow.py:873-892` |
| Aggregates include blinded records | true (and see TC-01) | `backend/app/engine/runbook_trial_stats.py:504-575`, `_per_rule` `:471-483` |
| `UsageDoc` has no `run_id`; `AuditDoc` has `run_id` | true; the pipeline stamps `run_id` on every audit row through its logger wrapper | `models.py:2571-2600`, `:2487`; `backend/app/agents/pipeline.py:390-395` |
| `records_for_case` on usage and audit, newest 500 | true, and on SQL too; the audit one never raises (returns `[]`) | `stores/usage.py:101`; `audit/audit_log.py:160-183`; `stores/sql/repositories.py:1485`, `:1796` |
| `metrics.percentile` linear between closest ranks; `metrics` imports `case_manager` | true | `backend/app/engine/metrics.py:49`, `:81-97` |
| Contract vector 4, 9, 31, 62 gives p50 20.0 and p90 52.7 | true (computed by hand from `:93-97`) | |
| Smallest one-sided 8 at 0.01 and 6 at 0.05; `needed_c` 8, 11, 13 for b 0, 1, 2 | true | ran `app.engine.stats.mcnemar_exact` offline |
| Demo records stamped at case creation plus 3 minutes | true | `backend/app/engine/demo_runbook_trial.py:294-295` |
| `DemoRunbookLibraryView` set in `state.py` | true | `backend/app/state.py:975-1022` |
| No lifecycle diagram in `docs/intelligence/runbooks.md`; "A version goes from In trial to Published" | true | `docs/intelligence/runbooks.md:313-320`; grep found no diagram |
| Worst-case record about 1,599 B | close: 1,653 B with a 128-character case id and large numbers; **2,034 B** with every new field at its maximum (63 B under the 2,097 B budget) | offline build of a `RunbookTrialRecord` and `_canonical` |

One citation is loose: `routes_runbooks.py:707-713` is `_live_prompt_chars`, which reads the cached published
catalog; it supports the claim only indirectly. Not a finding.

## 2. Findings

### TC-01 (blocker): breakdown rows and per-day spend reveal blinded answers

**Evidence.**
- Spec 4.6 row 14 to 17 (`SPEC.md:381`) computes each breakdown row "over all paired", with "the Round 17
  discordance fields plus `normal_close`, `trial_close`", and 4.7 (`SPEC.md:444`) keeps them, withholding only a
  row "with fewer than 5 paired and at least 1 blinded record".
- The Round 17 discordance fields include `waiting` and `discordant`. `waiting` counts disagreements whose case can
  still be labelled, which is exactly "blinded and a disagreement" (`runbook_trial_stats.py:330-351`, the
  `can_still_be_labelled` rule at `:128-136`). A rule row of 6 paired cases with 1 blinded and `waiting: 1` tells
  the analyst working that open case that the two arms disagree on it.
- The spec itself refuses this signal for days: "No per-day count of blinded disagreements is sent (it would reveal
  an open case's disagreement on the day it was sampled)" (`SPEC.md:449-450`). A rule, source, severity or entity
  kind row is a sharper selector than a day.
- Exact differencing: the new records attribute filters (`rule`, `source_id`, `severity`, `entity_kind`,
  `SPEC.md:92-98`) return the unblinded members of the same row with their answers. `trial_close` of the row minus
  the visible unblinded closes is the blinded case's trial action, for any row size, whenever one record is blinded.
- The spec's own acceptance test says "changing only a blinded record's trial action changes no field of telemetry
  except the Round 17 whole-trial aggregates and row 4" (`SPEC.md:797-798`). A breakdown row of 5 or more paired
  includes that action in `trial_close`, so the test cannot pass against the spec's own formula.
- Per-day `spend_usd` (row 18, from "records whose day matches") sums the trial cost of blinded records, while the
  record view hides each blinded arm's cost (`blind()` docstring, `runbook_trial_stats.py:581-591`: "Both arms'
  verdicts, actions and costs ... are then withheld"). One blinded record on a day makes its cost exact by
  differencing.
- Row 4 (verdict against decision) is a new aggregate that the spec includes blinded records in "as Round 17's
  `same_verdict`". Combined with the unblinded-only `verdict_cell` filter it differences to the blinded records'
  combined category; with one blinded record in the trial, exactly.

**Why it matters.** The trial's only privacy promise is that nobody working or reviewing an open case learns either
AI path's answer from the trial page. Analysts hold `runbooks:read` and `cases:read`, so they can read every
telemetry route.

**Fix.**
1. Every answer-bearing field of a breakdown row (`discordant`, `waiting`, `normal_close`, `trial_close`) is
   computed over **unblinded** paired records only; the row keeps `paired` (all) and `blinded` (the hidden count);
   `trial_right` and `normal_right` stay classified only. Drop the "fewer than 5" withholding rule (no longer needed)
   or keep it as an extra.
2. Row 4 counts unblinded paired only and reports `verdict_decision_hidden`. Nothing forces a new aggregate to
   include blinded records; only the Round 17 headline is kept for compatibility.
3. Day `spend_usd` sums unblinded records only (and the day point carries the count of blinded records it left
   out), or is dropped in favour of the whole-trial total.
4. Recommend (not required) moving the Round 17 `per_rule` table to the same rule, since the new `rule` filter turns
   its `discordant` into an exact leak too; at least name it as a known limitation.
5. Rewrite the 4.7 table and the acceptance test so they agree: "no field of `/trial/telemetry` or `/trial/records`
   other than the Round 17 whole-trial aggregates changes when only a blinded record's verdict, action, cost,
   confidence, risk, calls, tokens or tools change". Add a differencing test: for every breakdown key, the row's
   answer fields equal the sum over `/trial/records?<attribute filter>` of the visible answers.

### TC-02 (blocker): new cost fields in the counters leak to viewers without `cost:view`

**Evidence.** The spec adds `spend_usd`, and `models` and `roles` maps of `RunbookTrialSpendCell` (with `cost_usd`)
to `RunbookTrialCounters` (`SPEC.md:160-163`). Today `RunbookTrialMetaView` carries `counters:
RunbookTrialCounters` (`models.py:6685-6699`) and `build_view` copies the whole meta into it:
`view.trial = RunbookTrialMetaView.model_validate(meta.model_dump(mode="json"))`
(`backend/app/api/routes_runbook_trials.py:371`). `GET /runbooks/{id}/trial` needs only `runbooks:read` and
`cases:read`. Section 4.1 promises "`cost:view` (cost fields only; otherwise `None` and `cost_withheld: true`)", and
the Console section 5.8 hides cost panels, but the server would already have sent the figures.

**Fix.** Either keep cost out of the stored counters view (a `RunbookTrialCountersView` without `spend_usd` and
with `cost_usd` per cell `None` unless `include_cost`), or null them in `build_view` when `include_cost` is false.
List every `$` field explicitly in 4.1 (telemetry `spend.*`, `distributions[cost_usd]`, `days[].spend_usd`,
`limits.trials_spent_today_usd`, `limits.daily_spend_usd`, overview `spend_usd`, preview `median_case_cost_usd` and
`estimated_cost_usd`, `counters.spend_usd`, `counters.models[*].cost_usd`, `counters.roles[*].cost_usd`) and add one
backend test that walks every response of the package for a viewer without `cost:view` and asserts no non-null cost
field.

### TC-03 (major): the new route parameters are dropped by the router, and the router is entry code

**Evidence.** Section 5.1 relies on `view=...`, `action=...`, `trialTab` and `?panel=trials`
(`SPEC.md:543-547`, `:560`, `:710`, `:744`). The router whitelists hash keys per page and `runbooks` has only `id`
(`webui/src/soc/router.tsx:181`). `parseOpts` drops the **whole** query when any key is unknown
(`router.tsx:360`): a typed, pasted, refreshed or new-tab link `#/runbooks?id=x&view=trial` opens the library, not
the runbook. Same-page view changes replace the history entry only for pages listed in `VIEW_KEYS`
(`router.tsx:419-432`, today only `metrics`). A one-shot `action` must be in `ONE_SHOT_KEYS` (`router.tsx:435`) or
Back and Forward reopen the dialog. None of `router.tsx` or `webui/src/soc/nav-types.ts` (`NavOpts`) is in the
file plan (section 9) or in any package's ownership in DECISIONS. `router.tsx` ships in the entry chunk, which has
296 B of margin; four validators plus `VIEW_KEYS` and `ONE_SHOT_KEYS` entries plausibly cost 200 to 350 B. EVT will
also add `logs` keys to the same object literal.

**Fix.** Choose one and write it into the spec:
- (preferred, zero entry bytes) carry `view`, `trialTab`, `action` and `panel` as in-memory `navigate` opts only
  (`commitNavigation` keeps `target.opts` in memory, `router.tsx:541-560`), render hrefs with `id` only, and accept
  that a new tab lands on the default view (which is Trial for a running trial anyway); add the type fields to
  `NavOpts` (type only, no bytes), next to `id`;
- or add the keys with one compact validator, put `runbooks: ['view', 'trialTab']` in `VIEW_KEYS` and `action` in
  `ONE_SHOT_KEYS`, measure the stamped entry chunk, and get the orchestrator's byte allocation and file ownership
  for `router.tsx` and `nav-types.ts` before the build.
Add a Vitest that a refresh of each link the package emits lands on the intended view.

### TC-04 (major): the compensation's "no trial meta exists unless (b) succeeded" is false

**Evidence.** `SPEC.md:337-339` says no trial meta exists unless step (b) succeeded. `RunbookTrialStore.start`
writes the trial document first and the index second (`backend/app/stores/runbook_trials.py:416-418`); `_set_index`
can raise `RunbookTrialsUnavailable` (`_mutate`, `:307-320`), and `_put_if` can raise after the write landed
(`:298-305`). So (b) can raise with the trial meta stored.
- If the compensation then succeeds, the orphan trial self-heals as `version_changed` (live is N, trial is N+1:
  `runbook_trial.py:553-558`), which is safe but leaves a phantom ended trial in history.
- If the compensation fails, N+1 is in review with the pinned hash, so the trial **is running** while the response
  says "The trial could not start".
- The nested `audited_write` appends its action row before it writes. If that append fails it raises
  `AuditUnavailableError` (`backend/app/audit/write.py:276-289`), no compensation runs, and the outer error becomes
  `503 audit_unavailable`, not `runbook_trial_not_started`.

**Fix.** After (b) raises, re-read the trial document: if `current.trial_id == meta.trial_id`, treat the start as
succeeded (finish the index write best effort, return 200) or end it explicitly with `stopped` and a note before
compensating; never answer "could not start" while it runs. Catch `AuditUnavailableError` from the inner call and
answer `runbook_trial_not_started` with `reverted: false`. Map a stale CAS in step (a) to `409 runbook_conflict`
(through `_raise`). Tests: a store whose `_set_index` fails after the trial write; a store whose `_put_if` raises
after writing; an audit sink that fails only on the revert row.

### TC-05 (major): the live-arm ledger join drops the binding surface filter, unflagged

**Evidence.** DECISIONS (TRIAL): "The live arm's calls and tokens join the ledger by the live investigation's surface
and `run_id` only (critique 2.1 item 4)". The spec joins by `case_id`, `role` in `CASE_PIPELINE_USAGE_ROLES` and a
time window, with no surface filter (`SPEC.md:416-423`), and does not mark this as a deviation. `UsageDoc` has
`surface` (`models.py:2577`) but no `run_id`.

**Fix.** Add the live investigation's surface to the filter (the snapshot can carry the surface the pipeline passed
to the gateway), state explicitly in 4.6.2 and in the known limitations that `run_id` is replaced by a time window
because the ledger has no run id, and ask the orchestrator to accept the deviation (the alternative, a `run_id`
stamped by the gateway, touches `llm/gateway.py` and `UsageDoc`, which no package owns this round). Keep the cost
reconciliation, and add a test where a case-chat row and a `runbook_trial` row with the live case id fall inside the
window.

### TC-06 (major): the progress sentences misstate what it takes to read Trial ahead

**Evidence.** `needed_c_for_ahead` is "the smallest c > b with `mcnemar_exact(b, c) < alpha`" (`SPEC.md:399`) and
the Console says "the trial would need to be right on at least {needed_c_for_ahead} to read Trial ahead"
(`SPEC.md:578-579`). The reading also requires, before the target, at least 10 classified disagreements, 30 paired
cases, the minimum days and a waiting share at most 0.2 (`runbook_trial_stats.py:391-411`). With b = 0 at 0.01,
`needed_c` is 8, but 8 one-sided classified disagreements read "Not enough evidence yet" (10 needed). "If every
classified disagreement favoured one side, {smallest_one_sided} would be enough to show a difference" is true only
for Trial behind (which has no minimum, `:383-390`).

**Fix.** Compute `needed_c_for_ahead = max(smallest c > b with p < alpha, MIN_CLASSIFIED_DISAGREEMENTS - b)` while
`paired < target` (the plain p rule after it), word the sentence as "at least {k}, and the other conditions still
apply: {list}", and give Trial behind its own sentence. Pin with tests at b = 0, 1, 2 before and after the target.

### TC-07 (major): no per-case side-by-side, though the spec already plans the fields

**Evidence.** 4.7 lists "Per-record arm fields (verdict, action, status, cost, confidence, risk, calls, tokens,
tools, seconds)" as hidden while blinded (`SPEC.md:440`), but 4.2 adds none of them to the record view (today
`RunbookTrialRecordArmView` has verdict, action, status, cost only, `models.py:6726-6736`), and 5.2 Cases
is "the Round 17 table plus a filter bar". D6 defers only the reasoning summary; trials.md row 26 asked for "both
arms side by side (verdict, confidence, risk, action, cost, time, tools, lookups)". A SOC lead's first move on a
disagreement is to open it and compare what each arm did.

**Fix.** Add `confidence`, `risk_score`, `seconds`, `calls`, `tokens`, `tool_steps`, `tools` to
`RunbookTrialRecordArmView` (all `None` while blinded, cost only with `cost:view`), plus the record's `lookups`,
`tier`, `severity`, `source_id`, `entity_kind` and exclusion reason; a row opens a UIF `inspector` sheet with the two
arms in two columns, the case link and its own Explain rows. Blinding test covers every new field.

### TC-08 (major): `hidden_by_blinding` and `people=waiting` are undefined in a way that can leak

**Evidence.** `hidden_by_blinding` is "blinded records an answer filter left out" (`SPEC.md:99`). If a builder counts
the blinded records that **would** match the answer filter, `?rule=X&trial_action=close` returning
`hidden_by_blinding: 1` reveals the open case's trial action. `people=waiting` (`SPEC.md:94`) could be implemented
with the Round 17 meaning of `waiting` (a blinded **disagreement**), which would select open cases by their hidden
answer.

**Fix.** Define `hidden_by_blinding` as "blinded records that match the attribute filters", independent of every
answer filter, and `people=waiting` as "no classification and a label can still arrive" (`blinded(label)`),
independent of the arms. Test: the two counts are identical for every value of every answer filter.

### TC-09 (major): the Demo cannot show the Move back dialog the acceptance requires

**Evidence.** 5.1 renders the Demo control "soft-disabled" (`SPEC.md:519`), so the chooser never opens, while
acceptance 9 requires a screenshot of the "Move back dialog (opened with Demo held back)" (`SPEC.md:840`). Part 1 also
hands over `/trial/preview?mode=return` for `brute-force-tuned`, which only a dialog would show.

**Fix.** Decide: in Demo Mode the chooser opens with all three items, Move back to trial opens the dialog with the
live preview, meanwhile options and estimates, and the submit is soft-disabled with UIF's `DemoNotice`. Add the row to
the 5.1 table and a component test.

### TC-10 (major): Performance disappears in the "No version meanwhile" state

**Evidence.** Performance "Works for ... a live or retired version; a runbook with neither answers `404`"
(`SPEC.md:138-141`), and the segment shows only for "any runbook with a live or retired version" (`SPEC.md:542-543`).
After Move back to trial with `none`, the runbook has neither (vN superseded, N+1 in review), so the lead loses the
withdrawn version's live record exactly while deciding whether to re-publish it.

**Fix.** Serve Performance for any runbook with at least one version that has `published_at`, and show the segment
then; the empty-window sentences already cover a runbook with no recent runs.

### TC-11 (major): Explain copy and acceptance are missing for many figures

**Evidence.** The house rule: every new computed figure gets an Explain. 5.3 has no rows for the Limits card,
spend by model and role, calibration bins beyond one line, the day reading, distribution bins, `risk_differs` (only
an inline caveat), and for Performance only "median" and "guided agreed", while 5.7 shows started, completed,
abandoned, p90, attach mix, phase and step medians, auto-closed, escalated, left for a person, auto-closed threats,
MTTR p50 and the cohorts. Acceptance 3 covers only "every figure of 4.6" (`SPEC.md:829`), so Performance has no
Explain acceptance.

**Fix.** Add 5.3 rows (summary, formula, caveats) for each listed figure, a `performance/explain.ts` test per
builder, and extend acceptance 3 to section 4.10.

### TC-12 (major): two build parts, no priority order

**Evidence.** Part 1 carries about 30 new models, eligibility, transitions with compensation, shadow write points,
25 telemetry figures, store changes, overview, filters, preview estimates, Performance, Demo seeding with snapshots
and nine new test files; part 2 carries six sub-views, about 15 charts, about 20 Explain builders, a panel, a row
menu, Performance, docs and screenshots (`SPEC.md:890-911`). There is no must, should, could order and no fallback if
one part runs out of time.

**Fix.** Add an ordered list: must (entry points and reasons, Move back to trial with compensation, TC-01 and TC-02
fixes, Overview additions, Cases filters and the side-by-side, the Trials panel); should (Outcomes, Sample and spend,
Over time); could (Breakdowns beyond rule and incumbent, Performance). Name what ships as a known limitation when a
could item is cut.

### TC-13 (major): the copy-to-N+1 design departs from D4's wording without saying so

**Evidence.** D4: "library first (vN to in review, v(N-1) back to published or nothing live)". The spec copies vN's
text to v(N+1) and supersedes vN (`SPEC.md:301-304`), "decided here", not marked as a deviation. The reasoning is
good (a Send back plus an edit would otherwise rewrite published text in place, `runbook_catalog.py:951-973`), but
two side effects are unhandled:
- runs pinned to vN are offered "a newer version" v(N+1) after it is re-published, though its text is identical
  (`runbook_runs.py:1414-1417`; the spec says only "while K < N", `SPEC.md:351-352`);
- the governance strip prints "Live version: none yet" (`webui/src/soc/runbooks/editor/GovernanceStrip.tsx:265`),
  which is false for a runbook whose live version was withdrawn.

**Fix.** Mark the design as a deviation for the orchestrator's sign-off. Suppress the newer-version offer when the
live hash equals the run's version hash. In the `none` state the strip reads "Live version: none, v{N} moved back to
trial on {date}".

### TC-14 (minor): the spend cap is on the UTC day, not the operator day

**Evidence.** `daily_spend_usd` is "the most all trials may spend in a UTC day" (`backend/app/config.py:1431-1432`;
`budget.surface_spend_today` since 00:00 UTC, `engine/budget.py:141-147`). The Over time caption says "the day the
trial's daily limits use" (`SPEC.md:609-610`) and the Limits card shows "today" without a zone.

**Fix.** Caption: "Days in {zone}, the day the case caps use; the spend cap counts the UTC day." Label the Limits
figure "Spent today (UTC)".

### TC-15 (minor): filtered records need every label, with no stated bound

**Evidence.** Today the records route reads labels for the 50-record page only (`routes_runbook_trials.py:515`).
Answer filters, `people` and blinding need labels for all up to 2,000 records before paging, and the offset cursor
shifts when a label arrives between pages.

**Fix.** State that a filtered request reads all labels (bulk, as the view does), add a time bound to acceptance 5
for `/trial/records` with every filter, and bind the cursor to `generated_at` plus the filter hash (or accept
duplicates and say so).

### TC-16 (minor): return eligibility measures the guidance with the wrong version number

**Evidence.** `return_eligibility` calls `trial_eligibility(live.definition, version=live.version, ...)`
(`SPEC.md:291-294`); the trial version is N+1, and `prompt_chars(defn, version)` renders the version label
(`backend/app/engine/runbook_model.py:672-679`), so v9 to v10 adds a character at the limit boundary.

**Fix.** Pass `version=live.version + 1` (or `doc.next_version_number()`).

### TC-17 (minor): trials ended before the upgrade never reach the Trials panel

**Evidence.** The overview lists ended trials from the new `recent` hint set by `end()` (`SPEC.md:131-135`,
`:482-484`); trials that ended under Round 17 have no entry.

**Fix.** On a missing `recent`, backfill once from the trial documents of the library's operator rows (bounded by the
library size), or list it as a known limitation.

### TC-18 (minor): hand-built histograms instead of the Recharts kit DECISIONS names

**Evidence.** DECISIONS (TRIAL): "Charts reuse the existing Recharts kit (`charts.tsx`, `charts-soc.tsx`)". The spec
adds a hand-built SVG `TrialHistogram` (`SPEC.md:592`) without saying why. The kit has no grouped bar chart
(`charts.tsx` exports DonutChart, HBarChart, TrendArea, MiniBars, Sparkline), so a new primitive is defensible.

**Fix.** Either build it on Recharts `BarChart` inside the lazy chunk, or record the deviation with its reason and
put the component in `charts.tsx` style (tokens, dark mode, reduced motion, `Show as table`).

### TC-19 (minor): paired data drawn as two independent intervals

**Evidence.** Outcomes (1) draws two Wilson interval bars per measure, normal and trial (`SPEC.md:584-586`). The arms
are paired; overlapping intervals do not mean "no difference", and the paired test is the comparison.

**Fix.** Add the Explain caveat "The two arms ran on the same cases, so compare them with the paired test, not by
whether these bars overlap", and a line under the bars with the paired difference (c minus b over classified).

### TC-20 (minor): "runbooks in general" stops at one runbook at a time

**Evidence.** Performance is per runbook (5.7). The library shows Runs (30 days) only; `per_runbook` already carries
`completed`, `abandoned` and `median_minutes_to_complete` (`RunbookMetricsRunbookRow`, `models.py:6097-6105`), never
displayed.

**Fix.** Add Completed and Median to complete columns to the library table from the existing metrics response (no
backend work), sortable, so a lead can compare runbooks without opening each.

### TC-21 (minor): the reading sits below the fold under two control rows

**Evidence.** Screenshot `trials-06-trial-view-top.png`: the Trial content starts at about 530 px of a 900 px
viewport, under the governance strip, the Demo note and a multi-line Applies when block; the spec adds a second
segmented control (sub-views) under the first.

**Fix.** In the Trial and Performance views collapse Applies when to a one-line summary with a disclosure, and make
the sub-view control sticky. Acceptance: at 1440x900 the reading line is above the fold.

### TC-22 (minor): byte bounds need stated inputs

**Evidence.** With every new field at its maximum and a 128-character case id, a record measures 2,034 B, 63 B under
the 2,097 B budget (offline build, section 1). `end_note` is up to 5,000 characters
(`RUNBOOK_TRIAL_NOTE_MAX_CHARS`, `models.py:6359`), so "at least 12 ended" trials in 64 KiB (`SPEC.md:479`) depends
on note sizes the spec does not state.

**Fix.** Name the maximum of every string field in the record test (truncate `consultation_path`, `status` and
`case_number` at write if unbounded) and state the `end_note` length used in the TrialDoc test.

### TC-23 (minor): the projection has no state for an ended or full trial

**Evidence.** `projection` is `reached`, `no_recent_pairs`, `on_track` or `after_max_days` (`SPEC.md:187`). A trial
that ended, or stopped sampling at 2,000 records (`record_bound`), would read `on_track`.

**Fix.** Add `ended` and `sampling_stopped` with sentences.

### TC-24 (minor): a trial-limit race answers 503

**Evidence.** A `TrialLimitError` in step (b) answers `503 runbook_trial_not_started` with `cause: trial_limit`
(`SPEC.md:330-336`); the pre-check answers `409 runbook_trial_limit` for the same condition.

**Fix.** Answer 409 with the same code and `reverted` for the `trial_limit` and `trial_state` causes; keep 503 for
`trial_store`.

### TC-25 (minor): a wall-clock test bound will be flaky in CI

**Evidence.** Acceptance 5: "answers within 3 s on the 4-CPU box (test with a time bound)" (`SPEC.md:831-832`).

**Fix.** Assert the number of store and case reads (one bulk case read, at most 90 day reads, no per-record read), and
keep the wall-clock figure as a measured note.

### TC-26 (minor): source labels need `sources:read`

**Evidence.** Breakdowns label sources "from the source's display name in Settings, else the id" (`SPEC.md:598-599`);
a trial reader may lack `sources:read`, and the Console fetch would fail.

**Fix.** Resolve names on the server only for a viewer with `sources:read`, else send the id; the Console never
fetches `/api/sources` for this.

### TC-27 (minor): UIF primitives not adopted everywhere

**Evidence.** The Demo reason uses "the existing Demo note" (`SPEC.md:519`) rather than UIF's `DemoNotice`; the
Trials panel and Cases tables do not say they use the shared table that honours UIF's density preference; matrix
cells shade with `bg-info/10` to `bg-info/40` (`SPEC.md:588-589`), opacity composites the token contrast gate does
not measure.

**Fix.** Use `DemoNotice`, the shared `DataTable`, and a measured sequential ramp (or a text token proven at 4.5:1 on
the darkest shade in both themes) for the matrix.

### TC-28 (minor): what a demanding SOC lead would still ask for

**Evidence.** The operator asked for "extreme telemetry ... a lot of detail on its effectiveness". Beyond TC-07 and
TC-20 the spec has no export of the trial cases or telemetry, no notice when the reading changes (Round 17 notifies
only completion and a trial-only missed threat), and no link from a returned trial to the evidence its version was
published on.

**Fix.** Offer a CSV of the filtered Cases table (blinded rows keep `Hidden`; audited like other exports, or
client-side from pages already read); an Inbox notice to the starter when the reading changes; in the returned-trial
banner, a link to the earlier trial vN was published from with its final reading.

### TC-29 (minor): Demo deviations not stated

**Evidence.** Critique 4.3 TRIAL item 8 asks for "A Published operator runbook with history and a draft v2"; the spec
seeds no draft (`SPEC.md:764-770`) so the chooser shows, which is reasonable but unrecorded, and the draft path
(primary Start trial, held back) is then never visible in Demo. Demo snapshots are computed "with the seeded labels"
(`SPEC.md:757-758`), while the Explain says "As computed that day with the labels then known".

**Fix.** Record the choice, or seed a second runbook with a draft; add the snapshot caveat to known limitation 11.

### TC-30 (minor): transitions the spec does not list

**Evidence.** "Later transitions need no change" (`SPEC.md:346-353`) omits Retire: retiring K while v(N+1) is in
trial ends the trial as `retired` (`routes_runbooks.py:1437-1455`), and with `none` Retire is refused ("Only a
published runbook can be retired", `runbook_catalog.py:1098-1104`). The `t_discard_draft` retire path changes the
discard route's state without its result summary saying so (`routes_runbooks.py:1209-1235`). History offers "Restore
v{live} as draft", which now creates a draft whose trial is refused (`same_as_live`).

**Fix.** List Retire in both meanwhile states; add "The withdrawn version v{M} is now retired, so the runbook can be
restored." to the discard summary; mark the live row's Restore in History with the `same_as_live` sentence.

## 3. Conformance with DECISIONS and the binding critique

| Item | Status |
|---|---|
| D2 Move back to trial now, holdback later | met (limitation 1) |
| D3 `runbooks:publish`, reason, no distinct approver, no fresh sign-in, re-publish keeps the rule | met (editors of N+1 are vN's writers) |
| D4 library first, compensation audited, never rely on `end_on_read` | order met; compensation claim wrong (TC-04); wording deviation unflagged (TC-13) |
| D5 `same_as_live` with the exact sentence | met |
| D6 no per-arm summary | met; but the structured side-by-side it did not defer is missing (TC-07) |
| D7 Trial view, Trials panel, one link row | met |
| D8 Performance | met; Explain gaps (TC-11), `none` state (TC-10) |
| D26 British spelling, no dashes | met (grep found no American `-ize` spellings and no em or en dashes) |
| TRIAL: ledger join by surface and `run_id` | not met (TC-05) |
| TRIAL: charts reuse the Recharts kit | partly (TC-18) |
| TRIAL: blinding matrix as an acceptance test | present but self-contradictory (TC-01) |
| Critique 2.1 items 1 to 5 | 1 addressed but TC-04; 2 met; 3 met (D3); 4 TC-05; 5 measured |
| Critique 4.3 TRIAL items 1 to 9 | met except 6 (TC-01), 8 (TC-29) |

## 4. The 12 non-negotiables

- **#2** met for the writes (four catalog actions, `audited_write`), with the TC-04 audit-unavailable path to fix.
- **#3** met: nothing feeds `decide()`; `case_manager.py`, `risk.py`, `signatures.py` untouched; the new modules
  avoid `engine/metrics.py` at module level.
- **#6** met: no model call; ledger rows read only.
- **#7** met: tool kinds and counts only, no query text on records (the shadow step rows already hold only a hash,
  `runbook_trial_shadow.py:424-449`).
- **#9** met for rendering; reasons stay out of prompts; the copy in review is untrusted until published.
- **#12** met: no new namespace, key prefix or top-level field (`recent` and `snap` live inside the opaque JSON);
  library versions are inside `runbook_doc_json`.
- RBAC (not a numbered rule but a Round 16 contract): broken by TC-02 until fixed.

## 5. Merge risk and the entry chunk

- Shared files are edited next to related code as the house rule asks (models, both audit catalogs). Low risk.
- Unlisted shared files: `webui/src/soc/router.tsx` and `webui/src/soc/nav-types.ts` (TC-03); EVT edits the same
  `DEEP_LINK_KEYS` literal for Logs.
- Named one-line edits outside TRIAL: `agents/pipeline.py` `_trial_snapshot` (EVR owns other regions),
  `state.py` `_seed_demo_runbook_trial` (EVT and SRC also edit `state.py`, different functions),
  `AgentEffectiveness.tsx` (UIX). Acceptable as named.
- Entry chunk: all new Console code is lazy except the router keys; with 296 B of margin the TC-03 choice decides
  whether TRIAL fits.

## 6. Test and acceptance gaps (beyond those under each finding)

1. A differencing test for every breakdown key against the records filters (TC-01).
2. A cost-withholding walk over every response for a viewer without `cost:view` (TC-02).
3. Store fault injection after the trial write, and an audit sink failing only on the revert row (TC-04).
4. A ledger fixture with case chat and `runbook_trial` rows inside the window (TC-05).
5. Progress sentences at b = 0, 1, 2 before and after the target (TC-06).
6. A refresh test for each emitted link (TC-03).
7. A Trials panel test that nothing is fetched without `cases:read`.
8. Read-count assertions instead of a wall-clock bound (TC-25), and a records-filter bound (TC-15).
9. axe on the Move back dialog in Demo (TC-09).

## 7. Journal entry (for the orchestrator)

```
### 2026-12-12 23:55Z - Round 19 TRIAL spec critic - independent critique of the runbook trials spec
- Context: adversarial review of docs/research/2026-12-round19/runbook-trials/SPEC.md against the code at c8cf92ca,
  DECISIONS and the binding critique.
- Did: re-read every code claim of the spec (all true; one loose citation); recomputed the McNemar thresholds and
  the percentile vector; measured a worst-case trial record with the new fields (2,034 B of a 2,097 B budget); wrote
  SPEC-CRITIQUE.md with 30 findings: 2 blockers (breakdown rows and per-day spend reveal blinded answers and
  contradict the spec's own blinding test; new cost fields in the counters reach viewers without cost:view through
  RunbookTrialMetaView), 11 majors (router deep links fail closed and cost entry bytes; the compensation's "no trial
  meta" claim is false because start() writes the trial before the index; the ledger join drops the binding surface
  filter; progress sentences misstate the Trial ahead rules; no per-case side-by-side; undefined blinded filter
  counts; an impossible Demo screenshot; Performance 404 in the "no version meanwhile" state; missing Explain copy;
  no build priority order; the copy-to-N+1 design unflagged against D4), 17 minors.
- Tests: none (read-only critique); one offline computation with the backend virtual environment.
- Status: done. No repository file changed except SPEC-CRITIQUE.md. No Demo started.
- Next: the spec writer resolves TC-01 to TC-13 before the build; the orchestrator signs off TC-05 and TC-13 as
  deviations and allocates TC-03's router ownership and entry bytes.
```

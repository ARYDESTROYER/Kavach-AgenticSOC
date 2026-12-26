# R21-RBS: independent critique of the specification

Critic: independent adversarial reviewer. Read only. Checked against the tree at `dfbcd6bf`
(`origin/Testing`), the round plan (PLAN), the research notes (RBSEL, RBOVR, TRBUG), the sibling
specifications that share files (RBT, UIL, UIG2) and AGENTS.md. Line numbers are as of `dfbcd6bf`.

## Verdict

The specification is careful and most of its code claims hold: every function, line and model it
names exists where it says (`runbook_match.match` 568, `_rank_key` 559, `evaluate` 457,
`pipeline._select_runbook` 949, the `runbook.selected` row 1617 to 1640, `_assemble_case` 2552,
`RunbookTrialEndReason` 6317, `stores/runbook_trials.py` 171, `RUNBOOK_RESERVED_IDS` 5905,
`_reject_out_of_range_runbooks` 2345, `_note_review_zone_move` 2785, the Demo provider routing at
`llm/providers.py` 1464 and 1512). Its twelve corrections of RBSEL are right, and the rollback-safe
encodings (RBS-D9, RBS-D13) are good. The mapping extension follows the `evidence.queries` rule
exactly, the D call goes through the one gateway with the case id, and replay and trials never call
the model.

Eight problems should be fixed before part 1 starts. The most serious is in the selection model. The
score ranking can make B (and D's code pick) guide fewer cases than Rules, which breaks the
headline guarantee of RBS-D3 (item 1). The posture shown on an attached run does not say whether
the runbook guided the investigation (item 2). Two copy lines claim selection never changes the
verdict (item 3). The spec misses RBT's new running-trials reader (item 4). The corpus gates cannot
fail a method that does nothing (item 5). The D call bypasses per-rule model routing (item 6). The
match preview would block the event loop (item 7). The verdict-pressure test is vacuous on the
fixtures it reuses (item 8). The remaining items are minor.

---

## Major

### 1. Weighted score ranks by raw score, then assigns posture, so it can guide fewer cases than Rules (breaks RBS-D3)

* **Evidence.** SPEC 4.4 ranks "score descending; candidates within 0.01 of each other rank by
  priority descending" (SPEC lines 273 to 275), then 4.7 assigns the posture to whichever runbook
  won (line 383). RBS-D3 (line 154) and the summary (line 25 to 26) promise "a runbook whose
  Applies when matches in full is always a confident candidate ... So no method guides on fewer
  cases than Rules". The `applies_when` factor only adds 0.40. Under Rules today an exact tier 1
  match always guides (`agents/investigator.py` 258 to 296; `runbook_match.evaluate` 488 to 494).
* **Failure at the default bar (tie band).** Take runbook X, an exact match through
  `min_event_count` only, priority 0: B score 0.40. Take runbook Y, which is not exact (its
  `rule_ids` miss) and has `entity_types: [ip]`, top-level `mitre: [T1078.003]` and priority 70,
  on a case whose source reports T1078.004: `technique_family` 0.28, `entity_type` 0.08 and
  priority 0.035 give 0.395. The scores are within 0.01, so priority ranks Y first. Y is below
  `min_score` (0.40), so it is `people_only`. Rules would have guided the investigator with X; B
  guides nobody.
* **Failure with a raised bar.** X, an exact tier 1 match (entity and source), priority 40,
  scores 0.58. Y, not exact, with a source technique, entity, source and priority 100, scores 0.61
  and wins. With `min_score` 0.70, Y is `people_only` and X, which Rules would have guided, is not
  used.
* **Failure after the verdict.** A model technique (`Case.mitre`, 0.8 multiplier, never
  structural) adds 0.40 to a runbook Z, which then outranks the structural runbook that guided the
  investigation. Z becomes the `people_only` attachment, and the runbook that guided the verdict is
  not attached at all.
* **Fix.** Make selection two-stage in B, and use the same rule for D's code pick: (a) if any
  exact match exists, the pick is the best exact match by B's score (as C already does in 4.5);
  (b) otherwise, among candidates that would be `guides_agent` (structural and at least
  `min_score`), take the best; (c) only when none qualifies, take the best `people_only`
  candidate. Add `test_round21_selection_scored.py::test_guided_superset_of_rules`: a property test
  over the golden facts and the corpus, for every `min_score` from 0.20 to 0.90, that every case
  Rules guides is guided under B and C. Add the post-verdict displacement case as its own test.

### 2. The posture on an attached run does not say whether that runbook guided the investigation

* **Evidence.** Attachment re-selects after the verdict on different facts: the known verdict,
  status, tags and model techniques, and for D the reused AI choice (SPEC 4.9 row "Attachment",
  line 406). The run's `attached_reason.selection.posture` is that after-the-verdict posture.
  The strip, the Summary chip and Why this runbook then print "Chosen by Weighted score", "A
  confident choice." or "For people only. This choice was not confident enough to guide the agent."
  (SPEC 8.4, 8.5, 9.3, lines 993 to 997, 1042 to 1044). The investigator's guidance came from the
  before-the-verdict selection (`runbook.selected` row, `pipeline.py` 1617 to 1640;
  `Case.runbook_id`, set only when the guidance was consulted, `pipeline.py` 1855 to 1862).
  Example: a runbook with `verdicts: [TRUE_POSITIVE]` is excluded before the verdict (it never
  guided anyone) but is an exact match after it, so the case says "A confident choice". The reverse
  case happens too: a runbook that guided the investigation is attached `people_only` after the
  verdict.
* **Fix.** Record `guided_investigation: bool` on the attachment's selection record. This is RBOVR
  section 9 item 5, the same shape, needed here so the case can explain itself. Set it from the
  run's `runbook.selected` row, or from `Case.runbook_id` and `runbook_version`. Word the
  attachment posture as an attachment, "Attached for people only" or "Attached automatically", and
  add one line from the guidance record: "The investigation was guided by {title}." or "The
  investigation was not given a runbook." Add tests for both mismatch directions.

### 3. Copy says selection never changes the verdict, which is false and contradicts D1

* **Evidence.** SPEC 9.1 control help (line 968): "Choosing a runbook never closes, escalates or
  changes a case." SPEC 8.4 and 9.3 footer (lines 905, 1003): "Choosing a runbook never changes the
  verdict, the status or the close decision." The PLAN gives D1's rationale as "the selected runbook
  is trusted guidance that moves verdicts `decide()` reads". `config.py` 1618 to 1619: "Guidance
  can change the verdict the model returns, never `decide()`." The verdict-stability lane exists
  because guidance moved the false positive rate from 69% to 32%
  (`backend/tests/test_verdict_stability_gate.py` 1 to 9).
* **Fix.** Use one truthful sentence everywhere (Settings help, Why footer, Help Center): "A
  runbook that guides the agent can change what it concludes. A runbook never closes or escalates
  a case: code decides that against your auto-close policy." Keep "never closes or escalates"; drop
  "never changes the verdict". Pin the sentence in `method-words.test.ts`.

### 4. RBT's new running-trials reader is not covered: the picker keeps listing trials that a method change ended

* **Evidence.** The RBT spec moves the running-trials rule out of `routes_runbook_trials` into a
  new `engine/runbook_trial_running.py` (`read_running_trials`, `running_trials`,
  `running_trial_for`, RBT-D6 "one rule for running"). The picker, the attach paths and
  `trial_summaries` all use it, and it calls `end_on_read` itself (RBT SPEC 5.2). RBS 5.8 changes
  `end_on_read`'s signature and edits `routes_runbook_trials._self_heal` (154) and
  `trial_summaries` (190). RBS never mentions RBT's module, and section 6 lists no edit to it. If
  the eager end fails (the spec says a store failure "leaves that trial to the read-time end"),
  RBT's picker still shows "In trial" for a trial the method change should have ended.
* **Fix.** In part 2, own an edit to `engine/runbook_trial_running.py` after RBT merges: pass the
  method in force (from `execution_prefs`) into `end_on_read` in `read_running_trials` and
  `running_trial_for`. Add a row to PLAN 5.3 ("RBT, then RBS part 2"). Add
  `test_round21_selection_trials.py::test_picker_hides_trial_ended_by_method`.

### 5. The corpus gates cannot fail a method that does nothing, and the holdout author has seen the weights

* **Evidence.** SPEC 13.2 G1 to G9 bound harm (must-not, guided wrong, attached wrong,
  determinism, routine, opaque, injection). The only benefit gate is G4, "acceptable top-1 at
  least Rules'". On a holdout of vendor names that are not in the built-ins' `rule_ids`, Rules
  scores close to zero, so a B or C that returns the fallback every time passes every gate. The
  user asked for "a better approach". The weights table, the bars and the margin are already fixed
  in this specification (4.4 to 4.6, 5.1), and part 1's builder writes `holdout.json` after reading
  them, so "frozen before weights" protects nothing.
* **Fix.** Add G10, an improvement gate: on the holdout's `vendor_rename` and `builtin_positive`
  scenarios, B's and C's acceptable top-1 must beat Rules by at least an agreed margin (the
  orchestrator signs off the number, for example 40 points), with guided coverage at least an
  agreed floor. A method that misses it does not merge. Have `holdout.json` written by a separate
  agent that receives only the scenario schema (13.1) and the anchor list, never sections 4.4 to
  4.6 or 5.1, and record that in STEP-1.md.

### 6. The D call bypasses per-rule model routing

* **Evidence.** SPEC 4.6.1 (lines 367 to 369) sends the D call to `prefs.router_model`. The router
  of the same pipeline uses `prefs.model_for_rule(Role.ROUTER, cluster.primary_rule())`
  (`agents/router.py` 53). Precedence there is the rule's `model_override`, then
  `rule_model_override`, then the role default (`config.py` 5974 to 5992). An operator who pins one
  rule's router calls to a self-hosted model, to keep that rule's data in house, would have that
  rule's values and names sent to the default router provider by the D call.
* **Fix.** Use `prefs.model_for_rule(Role.ROUTER, cluster.primary_rule())`, with `max_tokens` set
  as in item 18. Compute Compare's estimate per case with the same resolution. Add
  `test_round21_selection_ai.py::test_d_call_honours_rule_model_override`.

### 7. The match preview with `method` blocks the event loop, and the performance bounds contradict each other

* **Evidence.** `runbook_catalog.match_preview` (1615 to 1680) runs over 500 cases synchronously
  inside the request (`api/routes_runbooks.py` 944 to 990). SPEC 5.3 adds `method`, so B, C and D
  run per case there. Only the Settings Compare gets `asyncio.to_thread` and the busy limit
  (RBS-D21). SPEC 11 allows 15 ms per selection at the 95th percentile, which is up to 7.5 s on the
  loop for one preview, blocking every request, SSE frame and pipeline step. The same section also
  allows only 3 s for Compare over 500 cases with all four methods, which implies about 1.5 ms per
  case, ten times tighter than the single-selection bound.
* **Fix.** Run non-Rules match previews off the event loop under the same busy limit
  (`429 runbook_compare_busy`), or route them through the Compare engine. Rules keeps today's path.
  State one per-case budget (B and C together, at most 2 ms at the 95th percentile on the
  200-runbook synthetic catalogue) and derive the 500-case bounds from it. Test that the preview
  route does not hold the loop: an `asyncio` probe task keeps ticking while a 500-case preview
  runs.

### 8. The verdict-pressure test is vacuous on the fixtures it reuses

* **Evidence.** SPEC 12.2 reuses the verdict-stability fixtures and sensitivity model.
  `backend/tests/test_verdict_stability_gate.py` `fixture_cluster` (182 to 200) sets
  `rule.name`, `rule_name` and `event.module` all to the rule value and carries no technique field.
  `extract_selection_facts` drops rule names equal to a rule value (SPEC 4.1.1), so B, C and D see
  exactly the facts Rules sees, and the shift is zero by construction. This test is the
  specification's main guard for #3 (SPEC 7, row 3).
* **Fix.** Give the pressure test its own fixture set, without editing the existing gate's file or
  its `recorded` rates. It needs distinct vendor rule names, source-reported techniques and renamed
  rule values, so that B, C and D change the guidance on a known share of the fixtures. Assert both
  that the shift stays within `MAX_RATE_SHIFT` and that the guidance changed on at least N fixtures,
  so the test can never pass vacuously.

---

## Minor

### 9. The Demo "zero cost" test contradicts the Demo gateway

* **Evidence.** SPEC 12.3 and 12.5: `test_demo_planner_zero_cost` expects "ledger cost 0". The
  Demo gateway stamps a synthetic cost on every Demo completion (`llm/gateway.py` 379 to 380 and
  999), and SPEC 5.10 itself shows "a $0 simulated row on Cost".
* **Fix.** Assert no provider or network call, no real spend, and a row cost equal to
  `_demo_synthetic_cost(prompt, completion)`, shown as simulated.

### 10. Ending a trial on a method change loses its final reading and tells nobody

* **Evidence.** Stop trial computes `trial_evidence`, stores `last_reading` and `last_paired` on the
  ended trial and puts the figures on the audit row (`api/routes_runbook_trials.py` 1373 to 1427). A
  publish keeps the evidence too (`end_trial`, 315 to 330). The comparison's mode change notifies
  the starter (`engine/runbook_trial_shadow.py` 2095 `notify_mode_changed`). SPEC 5.8's eager end
  and read-time end do neither.
* **Fix.** Compute and store the reading as Stop does, and send the starter one Inbox notice: "Your
  trial of {title}, version {n}, ended because the runbook selection method changed."

### 11. Demo Mode: a method change ends real trials while every other real runbook write is refused

* **Evidence.** Stop trial, Start trial and Move back to trial call `_demo_guard(state)`
  (`routes_runbook_trials.py` 1283, 1385, 1497; `409 runbook_demo_readonly`). SPEC 5.8 ends real
  trials from a Demo-mode save. It also ends the seeded Demo trial, which stays gone until Demo
  restarts.
* **Fix.** This is the spec's own open question. The critic recommends blocking a change of
  `runbooks.selection.mode` while Demo Mode is on (422 with "Change how runbooks are chosen after
  you leave Demo mode."). Otherwise, never end the seeded Demo trial, and defer real ends until Demo
  is off.

### 12. The AI's choice is lost when the run fails to a person

* **Evidence.** Only `_assemble_case` stamps `ai_choice` (SPEC 4.6.1 last bullet, 5.6). A run that
  paid for the D call and then fails goes through `_fail_to_human_case` (`pipeline.py` 2835), which
  keeps the old facts. After the verdict, attachment then takes the code path (`people_only`) and
  ignores the answer already paid for.
* **Fix.** Pass the run's `ai_choice` to `_fail_to_human_case` as well, and test it.

### 13. A fourth case builder is missed, and seeded Demo cases without a storyline read "not recorded"

* **Evidence.** `pipeline.py` builds cases in four places. SPEC 5.6 names three and misses
  `_close_by_analyst_policy` (Case at 2237). Every analyst-policy close then counts as "created
  before rule names and techniques were recorded" in Compare, and a reopened one attaches without
  facts. `demo_selection_facts` returns None for cases with no storyline (the Demo's
  `demo_noisy_scanner` tune cases and `LP-ES-RISK-0099`, seen in the shared Demo), so the Demo's
  Compare honesty line misfires.
* **Fix.** Stamp facts in the fourth builder. For every seeded case without a storyline, stamp an
  empty recorded facts object (`recorded_at` set, empty lists) instead of None.

### 14. The Demo facts do not match what live extraction produces, and one signature change is unnamed

* **Evidence.** SPEC 5.10 uses the storyline `name` (for example "RDP brute force (jump host)") as
  the rule name. Demo events carry per-hit names in `rule.name` (`engine/demo_generator.py` 244 and
  672 to 688, for example "RDP brute-force attempt"), which is what `extract_selection_facts`
  reads, so seeded and live Demo cases differ under C and in Compare. Separately,
  `demo_trial_meta(*, seed, now, content_hash)` (`engine/demo_runbook_trial.py` 670) has no prefs
  parameter for the method that SPEC 5.8 says it sets.
* **Fix.** Use `_STORY_RULE_NAMES[story]` (the first five) for the seeded names. Name the new
  `demo_trial_meta(..., selection_method=...)` parameter.

### 15. Seeded runs will not read "Chosen by Rules", and the default view does change

* **Evidence.** SPEC 5.10 promises that a seeded case's Response strip reads "Chosen by Rules".
  Seeded runs are built by `plan_demo_runbook_runs` (`demo_generator.py` 1892 to 1990) from
  `plan_attachment`'s explanation, without a selection record, and SPEC 8.5 keeps "Matched
  automatically" for runs without `selection`. In the other direction, 8.5 changes the strip from
  "Matched automatically" to "Chosen by Rules" for every new Rules run, while RBS-D22 claims the
  default view does not change.
* **Fix.** Decide whether seeding writes the Rules record (part 2) and make 5.10 match. Say in
  RBS-D22 that the strip line changes, and list the tests, Help Center pages and tour copy that
  quote "Matched automatically".

### 16. BM25 is underspecified

* **Evidence.** SPEC 4.5 gives k1 and b but not the IDF variant. The classic Robertson IDF is
  negative for terms in more than half the pool, which is common with 12 built-ins. The 2.5 floor
  depends on the variant, and `test_bm25_small_reference_values` needs a defined formula.
* **Fix.** Specify the IDF as `ln(1 + (N - n + 0.5) / (n + 0.5))`, query term frequency 1, and
  document length in tokens after stop words. Record that 2.5 was calibrated in the prototype with
  that variant.

### 17. Rounding and the explain contract are one-sided

* **Evidence.** SPEC 4.4 rounds to 4 decimals without naming the function; Python's `round` rounds
  half to even, while the Console's Explain recomputes the sum in JS. Part 4 adds a `selection`
  entry to `webui/src/lib/explain/explain.contract.json`, but that file is a two-sided contract:
  `backend/tests/test_explain_contract.py` asserts every section from the backend functions.
* **Fix.** Use `utils.round_half_up`, and add the backend assertion for the `selection` section
  (owned by part 2 or part 4, stated in section 6).

### 18. D's output limit is below the project's floor for the same JSON shape

* **Evidence.** SPEC 4.6.1 sets `max_tokens = 200`. Suggest, which returns the same kind of JSON,
  uses at least `_AI_MIN_OUTPUT_TOKENS = 300` (`engine/runbook_runs.py` 225). Reasoning router
  models can spend that budget before writing the JSON, which would turn many close calls into
  `parse` fallbacks.
* **Fix.** Use 300, or the router model's configured `max_tokens`, and keep 120 output tokens for
  the estimate.

### 19. The D call has no PROMPT row, no trace step, and runs outside the time cap while holding locks

* **Evidence.** Every other runbook AI call writes an `ActionType.PROMPT` row (`_ai_call`,
  `runbook_runs.py` 3060 to 3075), and the case trace reads PROMPT rows. SPEC 5.4 writes none, so
  the case usage view shows a `runbook_selection` row that the trace does not explain. The call
  runs in `_select_runbook`, before `budget.start` (`pipeline.py` 1716). For up to 20 s it
  holds the signature lock and the investigation gate permit, the registry shows "triage starting",
  and the time cap does not count it.
* **Fix.** Write one PROMPT row (actor `runbook_selector`, surface `runbook_selection`, model,
  tokens; spend follows `api/cost_text.py`). Emit a step detail "Choosing a runbook". Say in 18
  (Risks) that the 20 s sits outside `caps.timeout_seconds`, or start the case clock before
  selection.

### 20. `method` on the shared `RunbookSourceBody` weakens a strict body

* **Evidence.** `RunbookSourceBody` (`models.py` 7925, `extra="forbid"`) serves create, validate,
  import and match-preview. SPEC 5.2 adds `method` "ignored by the other routes", so those routes
  would silently accept it.
* **Fix.** Add `MatchPreviewBody(RunbookSourceBody)` with `method`, used only by the match-preview
  route.

### 21. Trial eligibility ignores operator-declared techniques

* **Evidence.** SPEC 5.8 and 9.7 make a version with no rule ineligible when source techniques are
  off. Operator-declared techniques (`Preferences.rule_catalog[].mitre`, origin `operator`,
  structural under RBS-D4) still let a technique-only version guide with source techniques off.
* **Fix.** Make such a version eligible when it names a technique and either source techniques are
  on or an enabled rule catalog entry declares a technique it names. Adjust the 9.7 sentence.

### 22. The confirm dialog lists only the trials the viewer may see

* **Evidence.** `GET /api/runbook-trials` hides trials of never-published runbooks from viewers who
  cannot see unpublished versions, and it needs `cases:read`
  (`routes_runbook_trials.py` 737). A Settings editor can see a short or empty list while the save
  ends every trial.
* **Fix.** Return a count of the trials a change would end (no names) from the selection router,
  and add "and {n} more you cannot open" to 9.2.

### 23. The Compare button is not gated

* **Evidence.** Settings Runbooks is edited with the settings grants. Compare needs
  `runbooks:read` and `cases:read` (SPEC 5.3), and SPEC 8.1 does not gate the button.
* **Fix.** Wrap the button in `Can`, with a disabled state and the reason, and add a Vitest case.

### 24. Why this runbook overloads a 24rem popover and nests floating layers

* **Evidence.** `WhyAttached.tsx` is a Radix Popover, `w-[min(24rem,calc(100vw-2rem))]` (183 to
  210). SPEC 8.4 adds factor bars, an Explain panel (a second floating layer), the AI shortlist, a
  three-column table that loads data, and a link that opens the Start runbook Dialog from inside the
  popover.
* **Fix.** Keep the summary, posture and method line in the popover. Move "Other methods" and the
  factor detail into a task `SideSheet` opened from the popover ("Details"). Close the popover
  before opening Start runbook, and return focus to the strip. Add the 320px and 200% zoom checks
  for that sheet.

### 25. Two copy lines are inaccurate

* **Evidence.** SPEC 9.1: "Least similarity: How many distinctive words a runbook must share with
  the detection." BM25 is a score, not a count of words. The Weighted score card says "Conditions a
  runbook states still have to hold.", but rule ids and techniques become graded evidence, not
  conditions (SPEC 4.2).
* **Fix.** "Least similarity: how closely the detection's words must match a runbook's own text.
  Higher is stricter. Default 2.5." and "Its other conditions (entity type, source, severity,
  verdict, status, tags, event count) still have to hold."

### 26. Top-level techniques start routing cases, and a parent match ties an exact sub-technique

* **Evidence.** Under Rules, only `applies_when.mitre` routes. B and C read the top-level `mitre`
  too (SPEC 4.4, 4.5), and every built-in carries top-level techniques (for example
  compromised-account T1078, priority 84; cloud-identity-keys T1078.004, priority 82;
  privileged-misuse-insider T1078.003). A source-reported T1078.004 scores the same 0.40 for the
  parent match (compromised-account) as for the exact match (cloud-identity-keys), and the parent
  wins on priority.
* **Fix.** Score the exact technique above the parent (for example 0.50 and 0.45), or rank exact
  first. Add an editor hint and a Help Center sentence: "Under Weighted score, Similar description
  and AI picks, the ATT&CK techniques in the header also choose the runbook."

### 27. `pattern:` entries need whole-catalogue bounds and a legacy scan

* **Evidence.** SPEC 4.3 bounds one comparison (512 by 200 steps), but `rule_ids` holds up to 500
  entries (`RUNBOOK_APPLIES_MAX_RULES`), times 200 runbooks, times the case's rule values. A stored
  runbook whose literal rule id starts with `pattern:` changes meaning on upgrade, so Rules is not
  byte-identical for it, and its next save fails the new validation. A pattern hit also ties an
  exact id at tier 3.
* **Fix.** Cap `pattern:` entries at 20 per runbook. Add a whole-catalogue worst-case test. Add a
  boot-time scan that logs stored versions with such literal ids (one warning each, no rewrite).
  Rank an exact id before a pattern hit within tier 3, or state that they rank equally.

### 28. The golden Rules table depends on the live Demo seed

* **Evidence.** SPEC 14 regenerates rows from the seeded Demo (seed 1337). Other wave 1 and 2
  packages change Demo data (SRC's Demo catalogue, UIG and UIL Demo views), so the golden would
  churn for reasons that have nothing to do with Rules.
* **Fix.** Store each row's frozen `CaseFacts` and a catalogue fingerprint in
  `rules_golden.json`. The test recomputes from the frozen facts; a separate assertion names a
  changed built-in catalogue.

### 29. The BM25 document cache is shared across threads

* **Evidence.** Settings Compare runs in `asyncio.to_thread`, up to two at once (RBS-D21), while
  the pipeline selects on the loop thread. The module LRU in SPEC 4.5 (last bullet) is not specified
  as thread-safe.
* **Fix.** Guard it with a lock, or use `functools.lru_cache` on a pure function of the key.

### 30. After a method change, later re-evaluations can stack a second runbook

* **Evidence.** SPEC 7 row 4 says "a method change never re-attaches". The next status move,
  reopen or tag change on an old case runs `reevaluate_case` (`runbook_runs.py` 1153) under the new
  method. A different pick with a higher tier then stacks under the tier rule (`plan_attachment`
  1130 to 1150).
* **Fix.** State the real rule ("a method change attaches nothing by itself; a later trigger
  follows the stacking rule under the method in force") and test it. Optionally require the stacked
  pick to be `guides_agent`.

### 31. Ownership table gaps

* **Evidence.** Part 1 edits `state.py`; part 2 edits `engine/demo_runbook_trial.py` (RBT adds
  `manual_catalog` there), `api/routes_runbook_trials.py` (RBT moves `_hashes` and
  `trial_summaries`) and RBT's new reader (item 4); part 4 edits
  `webui/src/soc/__tests__/bundle-first-paint.test.ts`. PLAN 5.3 lists none of these for RBS.
* **Fix.** Add rows to PLAN 5.3, naming RBT as the first owner where it applies.

### 32. Writers other than the Settings control bypass the confirm

* **Evidence.** The Advanced schema editor (`api/settings_schema.py` exposes every `runbooks` key),
  a settings import and direct API calls change `runbooks.selection.mode`. `after_settings_saved`
  then ends trials without any listing.
* **Fix.** Hide `runbooks.selection.mode` from the Advanced schema editor (curated only), and say
  in the Help Center and the API reference that saving another method ends running runbook trials.

### 33. `selection: null` is treated differently from `trial: null`

* **Evidence.** `_reject_out_of_range_runbook_trial` accepts `trial: null` (`api/routes.py` 2376 to
  2377). SPEC 5.1 rejects `selection: null` with "must be an object".
* **Fix.** Treat null as "no change", as for `trial`.

### 34. People-only runs count as rule matches in metrics

* **Evidence.** A `people_only` attachment keeps `attached_by: "rule"` (SPEC 4.8). The Performance
  view counts `attached_by` (`engine/runbook_performance.py` 159 to 160), and so do the library
  metrics.
* **Fix.** Split by `selection_posture` where `attached_by` is counted, or list this in the known
  limitations.

### 35. Rollback round trip can end a valid trial

* **Evidence.** An older build that rewrites a trial document drops `selection_method`. After
  rolling forward, the trial reads `"rules"`, and the read-time end stops it if the method in force
  is not Rules.
* **Fix.** Default a missing `selection_method` to "unknown" and never end such a trial on read;
  or record the case in the known limitations.

### 36. The Journal template deviates from the Journal's own heading form

* **Evidence.** SPEC 16.5 uses `YYYY-MM-DDTHH:MMZ`. The latest Journal headings use
  `YYYY-MM-DD HH:MMZ, role, title`.
* **Fix.** Use the Journal's current form.

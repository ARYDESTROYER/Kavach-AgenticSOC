# R21-RBT: critique of the SPEC

Independent critic. Read only, at `dfbcd6bf` (the r21-demo worktree), against the round plan
(PLAN sections 2.2, 3, 4, 5.3, 5.5, 5.6), TRBUG, RBOVR, UIX, the sibling UIL and RBS specs and
AGENTS.md. One sign-in to the shared seeded Demo, GET requests only.

## Verdict

The spec is careful and mostly right about the code. Most load-bearing claims hold:

* `load_catalog` reads only `state.runbook_library` (`runbook_runs.py` 340 to 373).
* `first_specific` is consumed by a left-out entry (2931 to 2939), and search reads title,
  summary and id only (2943 to 2947).
* `_library_has` gives 409 or 404 (376, 1284).
* Only the two routes read the view (`routes_runbooks.py` 444, `routes_runbook_trials.py` 216).
* `runbook_trials_running` filters on subject (`stores/runbook_trials.py` 471).
* `everything()` feeds the suggestion pool (3323).
* Trials off pauses rather than ends (`config.py` 1503).
* The RBAC role grants match `rbac/policy.py` 452 to 520.

On the seeded Demo:

* The scanning case lists 12 built-ins.
* `demo-hitl-00000539-0000` (compromised account, run attached) and `demo-recent-00000539-0000`
  (phishing, run attached) each list only `fallback` outside All. That confirms the spec's
  correction of the PLAN's root cause.
* The library rows are as the spec states.

Four items are major. Two are cross-package or user-facing contradictions a builder cannot
resolve without guessing. One is a hot-path read cost. One is a #9 hole in the conditional
Part 3.

---

## Major

### 1. RBT-D8 contradicts the Help Center text, section 7, the picker tests and RBOVR's anchoring finding (major)

**Evidence**

* RBT-D8 (SPEC line 115) pre-selects "the Best match" whenever one exists. RBT-D7 (line 114)
  hands Best match to the first specific match not on the case. Take a case whose tier-3 match
  is on it and that also has a tier-2 match. Today the second match sits in Other matches. After
  RBT it is labelled **Best match** and pre-selected.
* The case-manager text says something else (SPEC lines 696 to 700): "When a runbook is already
  on the case, or the AI's suggestion is listed, nothing is selected for you, so choose one."
  That is false in this case. It is also false when a suggestion is listed beside a different
  Best match, because D8 pre-selects Best there.
* Section 7 item 3 (lines 531 to 533) holds only when no second specific match exists.
* Section 11.4 (lines 661 to 664) says "picks nothing when a runbook is on the case; picks nothing
  when the AI suggestion is listed" without fixing whether the fixture has a best entry. A builder
  can write those tests either way.
* RBOVR line 393 says the picker should change its default to "no pre-selection, or Other matches
  first" before override data is collected. It names that anchoring as what inflates "replaced
  with X". RBOVR line 615 says the same.
* D7 plus D8 replace one anchor (the fallback) with another: a weaker runbook relabelled Best
  match. The person replacing a wrong runbook is the case D8 claims to protect.

**Fix.** Pick one rule and state it identically in D8, `picker.ts` `initialChoice`'s docstring,
section 7, the Help Center paragraph, the CHANGELOG and section 11.4. Suggested rule:

* With any run on the case (`attachedIds` non-empty, abandoned runs included), pre-select
  nothing.
* Otherwise pre-select Best match when there is one.
* Otherwise pre-select the fallback only when no AI suggestion is listed.

Keep D7 for the label only. Better still, label the server's slot for this case "Best match not
on this case" or leave it in Other matches. That way "Best match" never names a weaker runbook
than the one already on the case.

Write the picker tests with explicit fixtures:

* best present and a run on the case: `''`;
* best present, nothing on the case: best;
* no best, suggestion listed: `''`;
* no best, nothing on the case, no suggestion: fallback.

Correct the case-manager sentence to match.

### 2. RBT-D13 is wrong: UIL's `text-only-loading` guard will flag `RuleEditor.tsx` line 575 (major)

**Evidence**

* RBT-D13 (line 120) says "R21-UIL's new guard needs no allow entry for them".
* Section 5.12 (lines 494 and 495) keeps the Select placeholder: `placeholder={library === null ?
  'Loading runbooks' : 'Choose a published runbook'}` (`webui/src/soc/rules/RuleEditor.tsx` 575).
* UIL SPEC section 6.10, rule (b) (UIL line 557) flags "each string or template literal starting
  with `Loading` that follows `?` ... unless the line contains `label=`, `aria-label=`, `title=`
  ... or an identifier ending in `Label` or `label` followed by `=`". The `placeholder=` attribute
  is not an exemption, so the literal is flagged.
* UIL line 671 already lists `soc/rules/RuleEditor.tsx 575` as RBT's to resolve. UIL line 577
  creates `RBT.json` only "if RBT's merged ... `RuleEditor.tsx` still break a rule (RBT-D13 says
  they will not)".
* Merge order (PLAN 5.4) puts RBT before UIL. Either UIL's guard fails on RBT's file, or UIL adds
  an allow entry the spec says is unnecessary.

**Fix.** Make RuleEditor comply, and say so in RBT-D13. While `library === null`:

* the placeholder reads "Choose a published runbook";
* the trigger carries `aria-busy="true"`;
* `<LoadingGlyph size="xs" />` sits before the words. UIL sanctions a glyph followed by words.

Alternatively, hand UIL an explicit `RBT.json` allow entry with the reason "a control's own
pending state". Either way, add a Vitest case asserting the editor's pending state. Also check
`StartRunbookDialog.tsx` for any other `Loading` literal after the change (the Suggest button's
"Asking the AI" is fine).

### 3. Hot-path cost: every candidates call reads up to 20 full runbook documents, and the dialog refetches on every search keystroke (major)

**Evidence**

* Section 10 (lines 598 to 602) bounds the reads by count: "N trial documents and N library
  documents ... No cache".
* `read_running_trials` (5.2) calls `active_library(state).get()` for every running trial.
  `RunbookLibraryStore.get` reads and decodes the whole stored document.
* Round 17 raised a runbook's history to `RUNBOOK_DOC_MAX_BYTES` = 20 MiB
  (`stores/runbook_library.py` 107). `max_active_trials` allows 20 (`config.py` 1524 to 1526).
* The dialog refetches candidates on each debounced keystroke (`StartRunbookDialog.tsx` 141 and
  153, 250 ms).
* The candidates are rebuilt server side for every query. So each keystroke can decode hundreds
  of MiB in the worst case, and several MiB on an ordinary deployment with long-lived runbooks.
* The documents for every Published runbook are already in `published_catalog()`'s result, which
  is cached per index revision (784 to 822). `load_catalog` drops them.
* The existing library route reads them once per page load, not per keystroke.

**Fix**

* Have `load_catalog` keep a `docs: Mapping[str, StoredRunbook]` from the published catalog it
  already read (cached), and let `running_trials(state, docs=...)` use those documents for every
  Published runbook.
* Call `library.get` only for running trials whose runbook is not in the published catalog, and
  only when `can_see_unpublished` is true. Non-publishers never need those entries.
* Add a byte-aware assertion to B20: a fixture with a large in-review document; a non-publisher's
  candidates call makes zero library `get` calls.
* Record the candidates route's median for a 5 MiB runbook in trial in the as-built note.

### 4. Part 3 (conditional): the rollback premise is wrong, and losing `trial_version` re-trusts unpublished text (#9) (major if Part 3 ships)

**Evidence**

* Section 14 (lines 833 to 835): "v0.2.0 must start and read both (extra fields ignored). Known
  limitation: a rollback to v0.2.0 that rewrites a trial drops its `people_case_ids`."
* The rollback lane is pinned to v0.2.0 (`scripts/rollback_previous_release.json`, commit
  `57eab676`).
* Runbook trials and the `runbook_trials` namespace arrived in 0.2.1 (Round 17, AGENTS section
  10). v0.2.0 never reads or rewrites a trial. The trial half of the scenario is meaningless, and
  the stated limitation is untrue for v0.2.0. It is true for a rollback to v0.2.1, whose
  `RunbookTrialMeta` is `extra="ignore"` (`models.py` 7032).
* `RunbookRun` has Pydantic's default `extra="ignore"` (`models.py` 6198 to 6219). Any older build
  that rewrites a case's run document (a step update on v0.2.0 or v0.2.1) drops `trial_version`.
* After the forward upgrade, `CaseRunbooks.trial_versions` no longer marks that run. Its snapshot
  is the unpublished trial text, yet `draft_step` (guarded only by that state) sends it to the
  model as trusted guidance (#9). During the rollback itself, Draft note already does so.

**Fix**

* Make the trust decision fail closed and independent of the stored flag. `draft_step` (and
  `run_summary`'s label) accept a run only when its snapshot's content hash equals a version of
  that runbook that is or was Published (live or superseded) in the library; anything else
  refuses with the S-sentence.
* Keep `trial_version` for labels only.
* Fix the rollback text: the v0.2.0 scenario covers the run only. Add a v0.2.1 scenario if
  the lane gains that pin.
* Add a known limitation: during a rollback to an older build, Draft note is not refused on such
  a run.
* Add test T11: a run whose `trial_version` was stripped is still refused by Draft note.

---

## Minor

### 5. `manual_catalog` is specified sync but awaited, and the catch-all would hide the error (minor)

**Evidence**

* Section 5.3, line 311: "`items = await reader()`; an exception ... is logged at info and read as
  `()`".
* Line 323: "`DemoRunbookLibraryView.manual_catalog(self) -> tuple[PublishedRunbook, ...]`".
* Awaiting a tuple raises `TypeError`. The fail-soft branch would then silently drop both Demo
  runbooks.

**Fix.** Declare `async def manual_catalog(self)`, matching `published_catalog`, and narrow the
catch so a `TypeError` from a wrong signature fails the Demo test rather than reading as `()`.

### 6. `end_on_read` is keyword-only (minor)

**Evidence.** Section 5.2, line 268: `end_on_read(meta, *trial_hashes(record.runbook),
at=iso_now())`. The signature (`engine/runbook_trial.py` 695 to 703) is `end_on_read(trial, *,
in_review_version, in_review_hash, live_version, live_hash, at)`. A positional splat raises
`TypeError`.

**Fix.** Write it with the four keywords, as `routes_runbook_trials._self_heal` does (lines 160
to 162).

### 7. "Never writes" is not quite true (minor)

**Evidence**

* The module docstring (line 231) and `read_running_trials` (line 269) say the reader never writes
  "the store's own index-hint repair aside".
* `RunbookLibraryStore.get` also repairs a stale index row when not read-only
  (`stores/runbook_library.py` 764 to 765). The old `_library_has` and the library route share
  this behaviour.

**Fix.** Name both repairs in the docstring and in RBT-D5. Scope B13 to "never calls
`RunbookTrialStore.end` or `update_current`".

### 8. `types-contract-pins.ts` is missing from the owned files; `test:strict` will fail (minor)

**Evidence**

* `webui/src/lib/__tests__/round14-client.test.ts` 751 to 763 fails when an exported mirror in
  `types-runbooks.ts` has a same-named schema but no `SameFields<Name, 'Name'>` pin.
* The new `RunbookCandidateTrial` (section 5.1) is such a mirror.
* Section 4.1 does not list `webui/src/lib/types-contract-pins.ts`.

**Fix.** Add the file to 4.1 and Part 1, with `Expect<SameFields<RunbookCandidateTrial,
'RunbookCandidateTrial'>>`. Part 3 adds `RunbookRunTrialVersion` the same way.

### 9. An existing dialog test changes under RBT-D13, which section 11.3 does not allow (minor)

**Evidence**

* `StartRunbookDialog.test.tsx` 141 to 151 asserts `getByText('Loading runbooks')` carries
  `aria-busy="true"`.
* `DelayedLoadingState` renders the label inside `LoadingState`, invisible for 200 ms, and UIL
  retires `data-loading-delayed`.
* Section 11.3 (lines 655 to 657) permits updates only for RBT-D7, D8 and D10.

**Fix.** Add RBT-D13 to that list. Name the test. Assert the loading region by role and label,
not by `data-loading-delayed`, so UIL's later change does not break it.

### 10. Correction row 2 misstates the Demo pipeline's catalog; B7 misses the Demo path (minor)

**Evidence**

* Line 82 says the Demo pipeline "uses `engine/demo_runtime.py` built-ins with the overlay (line
  154)". Line 154 is only `demo_builtin_catalog`, the no-provider fallback.
* The live Demo pipeline reads `DemoStack.runbook_catalog` (`demo_runtime.py` 508 to 519), which
  calls `AppState._runbook_catalog` (the real library) and applies the overlay (`state.py` 1980;
  `demo_runtime.py` 431).

**Fix.** Correct the row. Add `DemoStack.runbook_catalog()` to B7, or to the Demo test file:
with Demo on and the Demo trial seeded, it never holds `scanner-triage-tuned`,
`brute-force-tuned` or `phishing-sender-checks`.

### 11. Search by joined string costs a lot and matches across value boundaries (minor)

**Evidence**

* Section 5.4 step 10 (lines 368 to 370) searches "the casefolded join" of title, summary, id,
  `rule_ids` and `mitre`.
* `AppliesWhen` allows 500 rule ids of up to 2,560 characters (`models.py` 5971 to 5977), so up
  to about 1.3 MB per runbook, rebuilt for some 214 runbooks on every keystroke.
* A space join also lets a query such as "spray brute" match across two adjacent values.

**Fix.** Use `any(needle in v.casefold() for v in fields)` over the individual values, with
early exit. Optionally, precompute the casefolded values once per catalog revision. Add a B5
case showing that a needle spanning two rule ids does not match.

### 12. The automation skip reason discloses a never-published trial to every case reader (minor)

**Evidence**

* RBT-D4 (line 111) carefully keeps the old 409 sentence for callers without `runbooks:manage` or
  `runbooks:publish`.
* RBT-D11 writes S4 ("The runbook is in trial with no published version ...") into the
  `run.attach_skipped` row's `result_summary` and `tool_input.reason` (`runbook_runs.py` 1335 to
  1344).
* `GET /api/cases/{case_id}/trace` (`api/routes.py` 9676 to 9699, `cases:read` only) projects every
  audit row recorded for the case.
* Every analyst can therefore learn that a named, never-published runbook is in trial. That is
  what critique 14 hides.

**Fix.** Either accept and say so in RBT-D11, with the reasoning that the rule names its target
and the row is an operator record, or keep "The runbook is not published." in the case-scoped
row and show S4 only in the rule editor, whose viewer already sees the library row (C9).

### 13. User-facing docs miss the visibility qualifier and the attach row (minor)

**Evidence**

* The USAGE sentence (lines 701 to 703) says a runbook with no published version "answers `409
  runbook_state` ("Version 1 is in trial ...")". That is true only for callers with
  `runbooks:manage` or `runbooks:publish` (RBT-D4).
* The What's new body (lines 731 to 733) says "Start runbook now shows runbooks in trial". For
  analysts it shows only the mark on Published runbooks.
* The `docs/reference/api.md` row for `POST /api/cases/{case_id}/runbooks` (line 333) is not
  updated with the new 409, though the CHANGELOG lists it.
* The highlight title "Runbooks in trial in Start runbook" repeats "in".

**Fix**

* Add "(to people who manage or publish runbooks; others get 'Only a published runbook can be
  started.')" to USAGE and api.md.
* Add the 409 to the api.md attach row.
* What's new title: "Start runbook shows runbooks in trial". Body: "... and, to people who manage
  or publish runbooks, the ones not published yet".

### 14. Footer C6 misleads and is punctuated unlike C7 (minor)

**Evidence**

* C6 (line 561) says "Version {n} is in trial and can be started once it is published."
* Once v{n} is published, the run started now is not started again. It is offered **Switch to
  v{n}** through `newer_versions` and `switch-version` (`runbook_runs.py` 1399 to 1411 and 1859
  onwards).
* C6 joins its first two clauses with a semicolon, where C7 uses two sentences.

**Fix.** "Attaches published version {v} to this case. Its lookups run now and attach their
results as evidence. Version {n} is in trial; once it is published, this run is offered it. A
runbook never closes a case."

### 15. Focus after **Open the trial** (minor)

**Evidence**

* Section 5.11 (lines 468 to 470) closes the dialog and then calls `navigate`.
* The dialog's `onCloseAutoFocus` (`StartRunbookDialog.tsx` 246 onwards) focuses the opener (or
  `returnFocusTo`) whenever it is still connected.
* With route transitions, the case page can still be mounted when Radix fires close-auto-focus.
  Focus then lands on the old Start runbook button just before the page changes, instead of the
  route taking focus as section 9 (lines 578 and 579) promises.

**Fix.** Set a `navigatingRef` in the link handler. In `onCloseAutoFocus`, call
`event.preventDefault()` and do not refocus when it is set. Have V10 assert that focus is not on
the old opener after navigation.

### 16. PLAN 5.5 requires a first-paint case per new module (minor)

**Evidence**

* PLAN 5.5: "Every other package | 0 B (lazy only; a bundle-first-paint case per new module)".
* Section 10 (lines 595 to 597) says "no `bundle-first-paint` case is added", although
  `run/picker.ts` is new.
* KGD, SRC and UIG1 each add one.

**Fix.** Add one additive case: `runbooks/run/picker` never reaches the entry chunk. Merge it after
UIL's case, or ask the orchestrator to add RBT to the PLAN 5.3 row for that file.

### 17. The seams omit files RBS part 2 also edits (minor)

**Evidence**

* Section 4.3 names only `runbook_runs.py` and `StartRunbookDialog.tsx` as RBS's rebase points.
* RBS SPEC line 800 (part 2) also edits `api/routes_runbook_trials.py` and
  `engine/demo_runbook_trial.py`, both owned by RBT part 1.
* RBS adds a new route module beside `routes_case_runbooks.py` and edits `types-runbooks.ts`.
* PLAN 5.3 lists none of these.

**Fix.** List them in 4.3 with the rule "RBS rebases; `trial_summaries` stays on
`read_running_trials`; `manual_catalog` stays read only". Ask the orchestrator to add the rows to
PLAN 5.3.

### 18. Part 3: race with an in-flight separate investigation (minor, conditional)

**Evidence**

* Section 14 (lines 807 to 810) excludes an existing record or adds the case to
  `people_case_ids`, so a later sample is skipped.
* A case already sampled, whose separate investigation is still running, has no record yet. The
  shadow writes its record after the person started the trial version, and that record counts.

**Fix.** The shadow's record write re-reads `people_case_ids` under the same strict CAS and stores
the record as `excluded` with `people_used_trial_version` when the case is listed. Add a test,
T4b.

### 19. Part 3 narrows the user's possible "yes" without asking (minor, conditional)

**Evidence**

* PLAN question 1 asks whether people may "start the unpublished trial version itself on a live
  case", with no limit to runbooks that lack a Published version.
* RBT-D15 (line 122) narrows it to runbooks with no Published version.

**Fix.** Say in section 14 that the narrowing is a recommendation the orchestrator must confirm
with the user's answer. If the yes covers runbooks with a Published version too, Part 3 needs the
Published-plus-trial path, its contamination guard and its labels.

### 20. Empty states are asymmetric (minor)

**Evidence.** Section 5.11 (lines 472 to 474) has two rules:

* With no query, "No published runbook can be started on this case." shows above a non-empty In
  trial group.
* With a query, "No published runbook matches that search." is hidden when the In trial group is
  non-empty.

Both sentences are true in both situations.

**Fix.** Use one rule: show the line whenever no startable entry is listed, above the In trial
group, in both cases. Change V3 to assert both the line and the group. Alternatively, hide both
lines whenever the In trial group shows. Either way, state the reason.

### 21. The RBAC table row for custom roles omits the read grants (minor)

**Evidence**

* Section 5.9 (line 432), "Custom role with `runbooks:manage` or `runbooks:publish` but not
  `runbooks:run`", reads "same" for listing.
* The candidates route needs `runbooks:read` and `cases:read` (`routes_case_runbooks.py` 160 to
  169), which a custom role need not hold.

**Fix.** Add "and `runbooks:read`, `cases:read`" to that row, and a row for a role holding
`runbooks:publish` without `runbooks:read` (403 on candidates).

### 22. Missing fail-soft tests on the attach path (minor)

**Evidence**

* B6 covers an unreadable trial store for candidates only.
* `attach_by_person` (section 5.5) adds a trial read and a library read on two branches. One
  gives `next_version_in_trial`; the other gives the in-trial 409.

**Fix.** Add tests:

* B6b: with the trial store raising, a Published start answers 201 without
  `next_version_in_trial`, and a never-published start answers 409 "Only a published runbook can
  be started." (never 500).
* B6c: with the library `get` raising, an unknown-to-catalog id answers 404, as today.

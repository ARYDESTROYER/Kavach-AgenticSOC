# R21-RBT: as built

Package R21-RBT, parts 1 and 2 of `RBT/SPEC.md`, built on branch `r21/rbt` from the
`claude/round21` base. Part 3 (starting a trial version by hand) is not built: the user has not
answered PLAN question 1, and `SIGNOFF.md` keeps the default (no). This note records what shipped,
where it departs from the SPEC, the measurements, and the hand-off to later packages and to REC.

## 1. What shipped

### Part 1, backend (commit "RBT part 1")

* `backend/app/engine/runbook_trial_running.py` (new): the one reader of running runbook trials.
  `active_library`, `trial_hashes` (moved from the trial route), `ended_on_read`, `TrialRead`,
  `RunningTrial`, `read_running_trials` (the library chips), `running_trials` (the picker) and
  `running_trial_for` (the attach path). Read only (it never calls `RunbookTrialStore.end` or
  `update_current` and never writes the library), fail-soft, no model call, and it imports nothing
  from `engine/case_manager.py`, `api/*` or any agent.
* `backend/app/engine/runbook_runs.py`:
  * `RunbookCatalog` gains `manual` and `published_docs`, and `startable()`; `published()` also
    reads `manual`; `everything()` is unchanged, so the AI suggestion pool never holds a runbook
    started by hand only.
  * `load_catalog` reads the active library (the Demo view while Demo Mode is on), adds the view's
    `manual_catalog()` (awaited, never caught) to `manual`, and keeps every Published document in
    `published_docs`. `operator`, `replaced` and `matchable` are built from the published catalog
    alone, as before.
  * `_library_record` replaces `_library_has`; `in_trial_message(version)` is the one sentence.
  * `candidates_for_case(..., can_see_unpublished=False)`: the explicit best-slot rule
    `_ranked_groups(result, on_case, suggested_id)` (RBT-D7, the seam RBS part 2 feeds), the
    `trial` mark on a Published entry whose later version is in trial, the `in_trial` entries
    last for a caller who may see unpublished runbooks, and search over the title, summary, id,
    rules and techniques value by value (`_search_values`).
  * `attach_by_person(..., can_see_unpublished=False)`: `404` for an id the active library does
    not hold; `409 runbook_state` with the in-trial sentence to a holder of manage or publish, the
    old sentence to everyone else; `run.attached` records `next_version_in_trial` when a Published
    runbook's next version is in trial.
  * `attach_by_automation`: the library read goes through the active view; reasons unchanged.
* `backend/app/engine/demo_runbook_trial.py`: `DemoRunbookLibraryView.manual_catalog()` (async,
  read only) returns the display-only Demo runbooks with a live version, sorted by id.
* `backend/app/api/routes_case_runbooks.py`: `_sees_unpublished(view)` (manage or publish; an
  unrestricted view may) passed to the candidates and attach engine calls. No new route, grant
  or error code.
* `backend/app/api/routes_runbook_trials.py`: `_hashes = trial_hashes`; `trial_summaries` runs on
  `read_running_trials` and keeps the self-healing end's write here, with the same behaviour.
* `backend/app/models.py`: `RunbookCandidateTrial` (`version`, `extra=forbid`) and the
  `RunbookCandidate` fields `group: in_trial`, `startable`, `unavailable_reason`, `trial`.
* Console contract: `webui/src/lib/types-runbooks.ts` (`RunbookCandidateTrial`, the three
  optional fields, the `in_trial` group), the `types-contract-pins.ts` pin, `webui/openapi.json`
  and `webui/src/lib/api-types.gen.ts` regenerated (`check:types` reads no drift).
* Docs: `docs/reference/api.md` (candidates and attach rows) and `docs/USAGE.md` (the start
  paragraph). Hand-off note `RBT/HANDOFF-part2.md` with a sample answer from a local seeded Demo.
* Tests: `backend/tests/test_round21_start_runbook_trials.py` (B1a to B22, 30 tests) and
  `backend/tests/test_round21_start_runbook_demo.py` (8 tests).

### Part 2, Console (commit "RBT part 2")

* `webui/src/soc/runbooks/run/picker.ts` (new, pure): `IN_TRIAL_GROUP_LABEL`, `isStartable`,
  `inTrialSentence`, `trialVersion`, `trialMark`, `initialChoice` (the one pre-selection rule,
  RBT-D8) and `footerSentence`.
* `webui/src/soc/runbooks/run/StartRunbookDialog.tsx`: the five groups render from the startable
  entries only; the In trial group sits after the radio group inside the same scroll region
  (`role="group"` named by its visible heading, a flask glyph per item, the reason, and **Open the
  trial** with a screen-reader suffix), with `data-start-in-trial` and `data-in-trial-id` for
  tests; **Open the trial** closes the dialog, navigates to the runbook's Trial view and focuses
  `#socMain` in the next frame, and `onCloseAutoFocus` returns focus nowhere while it navigates;
  the no-match line shows above the In trial group whenever nothing can start; the trial mark
  (flask glyph and **v3 in trial**) in a Published entry's meta line and `, version 3 is in trial`
  on its radio name; the footer from `footerSentence`; a suggestion keeps the replaced listing's
  mark; the first load is `DelayedLoadingState` (**Loading runbooks**); `attachedIds` is read
  through a ref and is not an effect dependency.
* `webui/src/soc/rules/RuleEditor.tsx` (`AttachRunbookField` only): the in-trial sentence when the
  viewer's library row reads `state: "trial"`, and the select's ring followed by **Loading
  runbooks** with `aria-busy` while the library loads (`LoadingGlyph size="sm"` with `size-3.5`,
  imported from `@/design-system/loading`).
* `webui/src/soc/__tests__/bundle-first-paint.test.ts`: one case, "Start runbook's picker stays off
  first paint (Round 21, RBT)".
* Help Center: `docs/intelligence/runbooks.md` (While a trial runs), `docs/analyst/case-manager.md`
  (Work the runbook), `docs/automation/rules.md`. Knowledge corpus regenerated (1,492 chunks); the
  console map is unchanged (no new route or Settings key).
* Tests: `run/__tests__/picker.test.ts` (13), additions to `StartRunbookDialog.test.tsx` (11 new),
  additions to `RuleEditor.attach-runbook.test.tsx` (3 new).

## 2. Deviations from the SPEC

1. **Hand-off and as-built folder.** The SPEC names `docs/research/2026-12-round21/rbt/`; the
   package folder is `RBT/`, so both notes are there.
2. **The Case Manager Help Center paragraph is its own paragraph** at the end of the "Work the
   runbook" section ("In **Start runbook**, when no runbook is on the case yet, ..."), not appended
   inside the Start runbook paragraph. Appended there, it changed the knowledge chunking so that
   "How do I start a runbook on a case?" led with the Runbooks page's Starting a trial section and
   four `test_app_knowledge.py` pins failed. As its own paragraph the original chunk is unchanged
   and every knowledge test passes. The text is the SPEC's, with the opening words added.
3. **B20 document size.** A single runbook version cannot reach 5 MiB: a definition is capped at
   2,621,440 characters and its Markdown source at 640 KiB. B20 counts reads with a moderate
   document (the count does not depend on size). The timing below used a runbook whose stored
   document is 11.7 MB of JSON: nine published versions of about 600 KB each, then moved back to
   trial with no version live.
4. **The first-paint case** sits in the build-gated `describe` and checks both the entry literal and
   the first-paint module graph, so the SPEC's one case runs in the build lane only. Without a
   build, Vitest skips one more case than before (22 becomes 23).
5. **Extra pure helper** `trialVersion` in `picker.ts`, used by the dialog for the radio name and
   by `trialMark` and `footerSentence`.
6. **Log text.** `read_running_trials` logs "runbook trials not read: %s" (the SPEC's words) where
   the route logged "runbook trials not read for the library: %s". No test reads it.
7. **`load_catalog`** skips a manual item whose id a built-in or a Published operator runbook
   already holds, and `published_docs` keeps only the manual documents it kept.
8. **Ruff.** The sandbox has ruff 0.16.9, not the CI-pinned 0.12.5; the fatal rules CI runs
   (E9, F63, F7, F82) are clean over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`
   and `scripts`.
9. **Extra tests** beyond the SPEC's list: a built-in or untrialled start records no
   `next_version_in_trial`; `_ranked_groups` as a pure table; the dialog selects nothing once a
   runbook is on the case and never selects the fallback beside a suggestion; the rule editor keeps
   the old sentence for a viewer whose library does not list the runbook in trial.

No other behaviour differs from the SPEC. RBT-D7 changes no server output, and no existing
backend test of the groups changed.

## 3. Tests renamed or updated

* `StartRunbookDialog.test.tsx` "says it is loading until the runbooks are listed" (RBT-D13): reads
  `getByRole('status', { name: 'Loading runbooks' })` with `aria-busy="true"` in place of the text
  node, and keeps its `aria-disabled` and "gone after the answer" checks.

No other test was renamed or changed.

## 4. Measurements

### Entry and chunks (stamped as CI builds it: `TLSOC_VERSION=0.2.2`, `testing`, a 40-character SHA, an ISO date)

| Build | Entry chunk | RunbookPanel chunk (the picker) | Settings chunk (the rule editor) | Modules |
|---|---|---|---|---|
| Base `05583ede` (`npm run build:app`) | 318,059 B | 95,660 B | 273,916 B | 3,828 |
| RBT part 2 (`npm run build`) | **318,059 B** | 98,530 B (+2,870 B) | 274,258 B (+342 B) | 3,829 |
| After the review fixes (`npm run build`, section 7) | **318,059 B** | 99,049 B (+519 B) | 274,288 B (+30 B) | 3,829 |

Entry bytes used: **0 B** (the ledger allowance for RBT is 0 B). `bundle-first-paint.test.ts` with
`REQUIRE_DIST_BUILD=1`: 35 of 35 (34 before, plus the RBT case). Ledger row for the merge step:
`| RBT | 318,059 B | 0 B | 927 B | Start runbook picker lazy, in the RunbookPanel chunk |`.

### Candidates route (median of 20 in-process calls after one warm call; no timing assertion in CI)

| Scenario | Base `05583ede` | RBT |
|---|---|---|
| Fake store, publisher, a runbook in trial with no published version whose document is 11.7 MB | 2.6 ms (12 entries) | 21.8 ms (13 entries) |
| Fake store, analyst tier 1, the same library | 2.9 ms (12 entries) | 3.1 ms (12 entries) |
| Seeded Demo (seed 1337), a scanning case, unrestricted | 33.4 ms (12 entries) | 2.8 ms (15 entries) |

A publisher pays one library read of the never-published runbook in trial per call (RBT-D6); an
analyst pays none. The Demo row's base figure was read on the base tree in the same session; the
RBT figure there lists the two display-only runbooks and the runbook in trial.

### Live check (a local seeded Demo, Playwright, screenshots kept out of the repository)

On `CASE-000045` (a scanning case with no runbook in that seed's numbering), light and dark, 1440
by 900 and 390 by 844: Best match **Scanning and reconnaissance** selected; Fallback **Generic
incident (NIST 800-61)**; All published runbooks lists **Brute force with lockout checks** and
**Phishing with sender checks**; last, **In trial (not published yet)** with **Scanner triage with
the approved scanner list**, the sentence and **Open the trial**. Searching "approved scanner"
shows "No published runbook matches that search." above the In trial group and **Start runbook**
unavailable; searching "lockout" finds **Brute force with lockout checks**. **Open the trial**
closed the dialog, opened `#/runbooks?id=scanner-triage-tuned` with focus on `#socMain`. On a case
whose matched runbook is attached, nothing is selected and the preview reads "Pick a runbook to
see its phases.". axe: 0 violations on the open dialog in all four views; no horizontal scroll.

## 5. Gates run

* Backend: the two new files (38 passed) and every runbook, trial, Demo runbook, contract, replay,
  automation, knowledge, investigator comparison, spine and verdict-stability file listed in
  section 11.3 and beside it: 2,823 passed, 0 failed (proxy and AWS variables unset). The Help
  Center record and docs test files that read the changed pages pass too. Ruff fatal clean.
* Console: `tsc --noEmit` clean; eslint on every changed file, 0 errors and 0 warnings; the strict
  runner over the run, rules, case detail and contract files (29 files, 444 tests, no stderr);
  `npm run gates` (37 tokens, contrast on 290 axes, CVD, 365 login composites); `check:types` no
  drift; `docs:check`; the full `npm run build` (no warnings) and `bundle-first-paint` 35 of 35.
* Repository: `check_docs.py` (99 pages), `build_app_knowledge.py --check` (1,492 chunks),
  `check_version.py`, `build_release_notes.py --check`, `check_ci_contract.py`.
* Dash check on every added line against `05583ede`: 0. Spine check
  (`git diff 92ace0fe -- engine/case_manager.py engine/risk.py engine/signatures.py`): empty.

## 6. Hand-off

### To RBS (parts 2 to 4, which rebase on RBT)

The invariants of SPEC 4.3 hold as built: `candidates_for_case` keeps the in-trial entries, the
trial mark, `manual`, the per-value search and the fail-soft reader outside `_ranked_groups(result,
on_case, suggested_id)`, the one helper RBS feeds from the selector's ranking; `trial_summaries`
stays on `read_running_trials`, and `_hashes` stays an alias of `trial_hashes`;
`manual_catalog` stays async and read only, and its runbooks never enter `published_catalog`;
the `RunbookCandidate` fields keep their meaning; `initialChoice` in `picker.ts` stays the one
place that picks, and the run-on-case rule holds before "Best match by the method in force". The
RBT test files are RBS's gate.

### To UIL

No `guard-allow/RBT.json` is needed: the dialog's only loader is `DelayedLoadingState`, and the rule
editor's select is a glyph followed by words (no string literal starting with `Loading` after `?`).
UIL may change the one `LoadingGlyph size="sm"` in `RuleEditor.tsx` to its `xs` slot (SIGNOFF S3).

### To TOUR

`data-start-in-trial` is for tests only; a tour anchor is TOUR's own `data-tour` attribute.

### To REC (records)

**CHANGELOG `[Unreleased]` (user facing first):**

* Start runbook shows runbooks in trial: a runbook whose next version is in trial starts its
  published version and says which version is in trial, and people who manage or publish runbooks
  also see a runbook in trial with no published version, with why it cannot start yet.
* Start runbook no longer selects a runbook for you once one is on the case, and never selects the
  fallback beside an AI suggestion.
* Start runbook search also matches each runbook's rules and techniques.
* Demo Mode: the two published Demo operator runbooks start by hand on Demo cases, and starting
  the Demo runbook in trial says why instead of "That runbook does not exist."
* The rule editor says when a rule's runbook is in trial with no published version, so the rule is
  skipped until a version is published or another runbook is chosen.
* Contracts: `RunbookCandidate` gains `group: in_trial`, `startable`, `unavailable_reason` and
  `trial {version}`; `POST /api/cases/{case_id}/runbooks` answers `409 runbook_state` with the
  in-trial sentence for a runbook in trial with no published version (to callers who may see
  unpublished runbooks); `run.attached` records `next_version_in_trial`.

**What's new highlight (0.2.2):** title "Start runbook shows runbooks in trial"; body "Start runbook
marks a runbook whose next version is in trial and starts its published version. People who manage
or publish runbooks also see the runbooks not published yet. Once a runbook is on the case, nothing
is selected for you." Screenshot `start-runbook-in-trial`, light and dark, from the seeded Demo's
scanning case (`CASE-000045` in seed 1337 with no runbook on it) with the In trial group visible:
open the case's Response tab, select **Start runbook**, scroll the list to its end.

**Help Center:** done in this package (`intelligence/runbooks.md`, `analyst/case-manager.md`,
`automation/rules.md`, `USAGE.md`, `reference/api.md`); REC need only keep them.

**Known limitations (0.2.2):**

* The trial version itself cannot be started by hand (PLAN question 1 is unanswered; RBT part 3 is
  not built).
* A person without `runbooks:manage` or `runbooks:publish` does not see a never-published runbook
  in trial in Start runbook, by design.
* The seeded Demo has no published runbook with a later version in trial, so "v3 in trial" is not
  visible there.
* A publisher's Start runbook list reads the stored document of each runbook in trial that has no
  published version once per call (about 20 ms for an 11.7 MB document); an analyst's reads none.

**ROADMAP:** "Start a runbook's trial version by hand (off by default, publishers only, the case
left out of the trial's figures)", unless part 3 ships (SPEC section 14).

**AGENTS.md layout line:** `engine/runbook_trial_running.py` (the one reader of running runbook
trials, read only and fail-soft, shared by the picker, the attach path and the library's trial
chips; it reads Published documents from the catalog); `RunbookCatalog.manual` (started by hand
only, never matched) and `published_docs`; `webui/src/soc/runbooks/run/picker.ts` (the one
pre-selection rule).

## 7. Review and fixes

Two independent reviews (contract and correctness; experience, copy and accessibility) reported
seven and five findings. Each was verified before it was fixed: a test gap by a mutation that the
old tests survived and the new test catches, a Console defect on a local seeded Demo before and
after the change.

| Finding | Verdict | What changed |
|---|---|---|
| RBT-R1 | Confirmed | B13's older-build edit now sends version 1 back to review with other text, so the test fails when `_running` drops the content hash check. |
| RBT-R2 | Confirmed | New Demo test: a rule naming the Demo runbook in trial is skipped as "The runbook is not published." and writes only the Demo audit. |
| RBT-R3 | Confirmed | New test: a runbook moved back to trial with no version live is left out of the In trial group on a case that already holds its run. |
| RBT-R4 | Confirmed | V10 listens for focus on the opener and waits past a frame, so it fails without the navigating flag. |
| RBT-R5 | Confirmed | V9 waits past the fetch's zero-delay timer, so it fails when `attachedIds` becomes an effect dependency. |
| RBT-R6 | Confirmed | New test of `load_catalog`: a runbook started by hand only never shadows a built-in or a Published runbook, in `manual` or in `published_docs`. |
| RBT-R7 | Confirmed | The "One entry of the Start runbook picker." comment sits on `RunbookCandidate` again. |
| RBT-X1 | Confirmed | `suggest()` applies `initialChoice` to the new list unless the person has chosen, so the fallback is never left selected beside a suggestion; two new Vitest cases (cleared, and a chosen fallback kept). |
| RBT-X2 | Confirmed | The dialog has a fixed height (42rem, or the full height on a phone) and the list's 24rem cap is gone, so loading, search and the empty states keep one box. |
| RBT-X3 | Confirmed (pre-existing) | Below 32rem of viewport height the dialog scrolls as one and the list takes its full height, so the SPEC 9 claim at 400% zoom now holds. |
| RBT-X4 | Confirmed | When a listed entry carries a trial mark, the footer is sized by the longest sentence a choice can show (an invisible copy in a pseudo-element, never read out), on a phone and on desktop. |
| RBT-X5 | Confirmed | C9 now ends "until a version is published or you choose another runbook." (SPEC 5.12, C9, V7's name and the REC line follow). |

Measurements on a local seeded Demo (seed 1337, the scanning case, candidates delayed 1.5 s for
the loading state), before and after:

* X2, dialog box (top and height in px) while loading, loaded and searched for "approved scanner":
  1440 by 900 went from 170/561, 114/672, 198/505 to 114/672 in all three; 390 by 844 from 90/665,
  16/812, 110/625 to 16/812; 430 by 932 from 134/665, 54/825, 154/625 to 16/900, the list filling
  the space the 24rem cap had left empty.
* X3, at 320 by 256 (1280 by 1024 at 400%) the list region went from 16 px of 1,150 to its full
  1,150 px in a dialog that scrolls (`overflow-y: auto`); at 720 by 450 (200%) from 81 px of 1,010
  to 1,010. No horizontal overflow; Open the trial and Start runbook are reachable by scrolling.
* X4, with a trial mark injected on one entry: the footer went from 32 to 48 px (1440) and from
  48 to 64 px (390) when the marked entry was chosen; it now holds 48 and 64 px for every choice,
  and the list's bottom edge stays where it is.
* X1, on an Event activity case with no Best match: the fallback was selected before Suggest a
  runbook and nothing is selected after it (Start runbook unavailable); reopening selects nothing.
* axe: 0 violations on the open dialog and with the marked entry chosen, light and dark, 1440 and
  390 px.

Gates after the fixes: the two RBT backend files (41 passed; proxy and AWS variables unset) and
ruff's fatal rules; the strict runner over `runbooks/run`, `rules`, `runbooks/shared`, `lib` and the
source guards (72 files, 956 tests; one DetectionRulesHome case that timed out at a load average of
13 passes alone, 31 of 31); `tsc --noEmit`, eslint on every changed file, `npm run gates`,
`check:types` (no drift), `docs:check`; the full stamped `npm run build` (no warnings) and
`bundle-first-paint` with `REQUIRE_DIST_BUILD=1`, 35 of 35; `check_docs.py` (99 pages),
`build_app_knowledge.py --check` (1,492 chunks), `check_version.py`, `build_release_notes.py
--check`, `check_ci_contract.py`. Dash check on every added line against `05583ede`: 0. Spine
check: empty. No Help Center page or knowledge chunk changed.

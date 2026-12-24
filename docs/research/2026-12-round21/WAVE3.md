# Round 21 wave 3: merge and gates

The three wave 3 branches merged into `claude/round21` from `5dc9b92e` (the wave 2 records and
the SIGNOFF rulings W5 to W18), each with `git merge --no-ff`, in the order the task sets: the RBS
gate step (SIGNOFF W6), the wave 3 leftovers (W3FIX: W8, W14, W16) and TOUR part 2. Every package
worktree was clean at its branch head, so none was skipped. The full backend and Console suites
ran on the merged head, and no seam needed a fix.

## 1. Merge order

| Step | Package | Branch head | Merge commit | Conflicts | Follow-up commits |
|---|---|---|---|---|---|
| 1 | RBS gate step (`r21/rbs`) | `34c3d45a` | `bdf91468` | none | none needed (corpus current at 1,540 chunks) |
| 2 | W3FIX (`r21/w3fix`) | `ceaad099` | `a6be5d13` | none | none needed |
| 3 | TOUR part 2 (`r21/tour`) | `83cc9158` | `599a9856` | knowledge manifest | `0e3b1d1c` corpus regenerated |

After every merge `npm run gen:console-map`, `scripts/build_app_knowledge.py` and `npm run
gen:types` ran, and `tsc --noEmit` and an import of `app.main` passed. Wave 3 adds no route and
changes no model the API snapshot reads, so `openapi.json`, `api-types.gen.ts` and the console map
needed no commit at any step. The corpus stayed at 1,540 chunks through RBS and W3FIX and reached
1,549 chunks over 74 pages after TOUR's Guided tours page. `build_release_notes.py`,
`build_key_guides.py` and `build_hunt_usecases.py` with `--check` read current on the merged head,
so they needed no commit either.

## 2. Conflicts and how each was resolved

Every conflict was resolved by keeping both sides' behaviour.

* **`backend/app/knowledge/manifest.json`** (TOUR). Each branch pinned its own corpus hash. The
  merge took the round branch's copy and the generator wrote the merged corpus in its own commit
  (`0e3b1d1c`), as in waves 1 and 2. `app_docs.json` merged without a conflict and the generator's
  output equals the merged file, so only the manifest's hash and counts changed.

Files that merged without a textual conflict but carry two packages' work were read after the
merge:

* **`webui/src/soc/runbooks/selection/__tests__/review-fixes.test.tsx`** (RBS, W3FIX). RBS's editor
  preview case now loops over the three held back methods with Rules shown without the note; W3FIX
  adds the chosen card's forced colours `Highlight` edge and checks no other card carries it. Both
  are kept. The selection Vitest files and `ui/__tests__/forced-colours.round21.test.tsx` passed
  right after the merge (9 files, 84 tests).
* **`webui/src/soc/hunts/ReportView.tsx`** (W3FIX, TOUR). W3FIX's lead list without its row
  divider (W8, one rule between a lead and its footer) and TOUR's `data-tour="hunt.summary"` on the
  report's summary line are both in the merged file.

Nothing under `webui/src/soc/__tests__/guard-allow/` changed in wave 3, and no grammar guard
allowance grew. `bundle-first-paint.test.ts` gained TOUR's two cases (41 to 43).

## 3. The runbook selection outcome (SIGNOFF W6)

The second holdout (103 scenarios, SHA-256 `a4bc8345...`, written by an agent with no file tools,
no checkout and only `RBS/HOLDOUT-BRIEF.md`) decided. Weighted score, Similar description and AI
picks each miss G1 on it, so `config.RUNBOOK_SELECTION_AVAILABLE_MODES` is `("rules",)` on the
merged head (read from an import of the merged `app.config`):

* Weighted score leaves the choices; Similar description and AI picks from a shortlist do not
  enter. Rules stays the default.
* The mechanisms built for a held back method carry it: a stored method reads Rules on load with a
  warning; a settings write naming another method answers the unchanged `422`; the case's Compare
  and Compare methods mark every method but Rules not available and still show what each would
  choose, at no cost;
  `GET /api/runbook-selection/trials-affected` lists `available_methods: ["rules"]`; the Console
  fallback list and the editor's list hold Rules alone; the held back reason reads "it gave the
  investigator a runbook that would have misled it", true of all three; the Help Center paragraph
  and the configuration row say Rules is the only choice.
* `test_gate_holdout2` derives the tuple from the pinned misses and passes on the merged head, so
  a later change to a method or a pin that would change the answer fails until the tuple follows.
* No gate was changed. One scenario decides G1 for all three methods: RS-057, a Suricata command
  and control callback whose only exact match is Scanning and reconnaissance, a runbook on its must
  not list. That ruling, and whether the second holdout stands despite its two recorded breaches of
  the brief, are section 7's first two items.

SIGNOFF W17's reading still holds: Settings shows the four methods, three of them held back with
the reason, each case explains the method that chose its runbook, and Compare methods shows all
four.

## 4. Seams checked on the merged tree

No seam fix was needed. These were read or run because two packages meet there:

* **TOUR TX2-12, closed by the merge.** The tour card's Next and Done are the default Button
  variant, which carries `active:bg-primary/85`, so W3FIX's forced colours rule at the end of
  `styles/theme.css` (W14) gives them the `ButtonText` edge with no entry byte. The tour pass's
  forced colours checks (two tours, 12 steps) pass. The tour marks a busy Next
  with `aria-disabled`, not `disabled`, so it keeps `ButtonText` rather than `GrayText` for that
  instant.
* **The runbooks tour against the gate step.** Its runs step quotes the RBS-D24 sentence from
  `method-words.ts`, which the gate step left unchanged; its library step's Settings variant says
  How a runbook is chosen "sets how a case gets its runbook", still true with Rules alone. No tour
  step names a selection method. The Settings search keywords still name the held back methods,
  whose cards Settings still shows.
* **Sources.** TOUR adds anchors to `Sources.tsx` and W3FIX's KGD step 6 now opens Browse
  connectors from Sources: `KGD/check-guides.mjs` reads 22 of 22 in both themes on the merged
  build.

## 5. Gates on the merged head

Every gate ran on `0e3b1d1c` (the last merge commit and the corpus commit), except the records
commit that adds this note and the ledger rows, which changes no code. The backend suite ran in one
process beside the Console suite, the build and the browser checks, and took about an hour.

| Gate | Result |
|---|---|
| Backend, `pytest` with the proxy and AWS variables unset | 18,743 collected: 18,701 passed, 42 skipped, 0 failed, 0 errors; 114 more collected than wave 2's 18,629, with the same 42 skips |
| Runbook selection gate | `test_runbook_selection_gate.py` 17 passed, `test_gate_holdout2` among them; with the ten `test_round21_selection_*` files and the verdict pressure file, 12 files and 707 passed |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9; CI pins 0.12.5, which W3FIX ran clean on its branch) |
| `npm run build`, stamped as CI builds it | clean, 3,907 modules, no warnings |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` (with the stamped build in place) | 1,073 files, 12,911 passed, 1 skipped, 0 failed, nothing on stderr |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes, no new arbitrary text size or raw hex, chart ramps separable, 365 login accent composites |
| `npm run check:types` | no drift |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` and its 84 unit tests | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check` | current, 1,549 chunks |
| `build_release_notes.py --check` and its 24 tests | current, 4 releases, newest update `0.2.2.2026-12` (REC replaces the placeholder) |
| `build_key_guides.py --check` and its 46 tests | current, 12 ready guides, 2 held, 30 drawings |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| `test_build_docs_bundle.py`, `test_docs_theme.py` | 16 passed and 1 skipped, 5 passed |
| Rollback lane unit tests (backend interpreter) | 64 passed, W3FIX's `Round21RbsPlantTests` among them |
| Dash check on every line added since `5dc9b92e` and on every commit message | 0 em or en dashes |
| Spine check against `92ace0fe` and `5dc9b92e` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

Browser checks on the merged tree, in a seeded Demo started from the round worktree on free ports,
with the stamped build served beside it, all stopped afterwards:

* **The whole Console** (the Round 19 `measure-smoothness.mjs` with `--axe --reduced-motion
  --no-timing`, both themes): axe 0 on 34 pages and 12 overlays in each theme; reduced motion 0 on
  34 pages and 3 overlays in each theme.
* **The tours** (`TOUR/measure-tours.mjs`): 28 runs and 140 steps at 1440 by 900 and 390 by 844,
  light and dark, 0 failures, with its extras passing (Alt+2 and `]` from a triage step, Escape in
  the chat composer, reduced motion, forced colours, the two short windows).
* **The key guides** (`KGD/check-guides.mjs`): 22 of 22 in both themes, step 6 through Sources.
  Its one failed load is the Demo Elasticsearch source's `GET /api/sources/{id}/test`, which
  answers `404 source_test_none` because that source has never been tested; the check expects it.

Not run here: the PostgreSQL acceptance lane and the rollback lane's scenarios on the merged tree
(W3FIX ran both scenarios against a local PostgreSQL 16 on its branch; CI is the binding
evidence), the image builds, and the timing half of the smoothness script and RBS's selection
timings (D-20), since the machine was not idle.

## 6. Entry chunk

Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the 40-character commit id, an ISO
build time), with the full `npm run build`: **310,220 B** on `0e3b1d1c`, 8,766 B inside the
318,986 B budget and under the 400,000 B ceiling, 266 B more than wave 2's 309,954 B. All 266 B
are TOUR part 2's, inside W15's 400 B and its 350 B aim, so the reserve is untouched.

| Step | Commit | Stamped entry | Change |
|---|---|---|---|
| Wave 2 | `12de7044` | 309,954 B | |
| RBS gate step | `bdf91468` | 309,954 B | 0 B |
| W3FIX | `a6be5d13` | 309,954 B | 0 B (the primary Button's forced colours edge is a stylesheet rule) |
| TOUR part 2 | `599a9856` | 310,220 B | +266 B |

Steps 1 and 2 were built with `vite build` on a copy of each merge commit's Console tree, stamped
the same way; the last row is the full build of the merged head, whose Console tree is the TOUR
merge's. TOUR's lazy chunks on the merged build: `TourHost` 40,626 B, the shared start chunk
(`entry`) 7,406 B and `TourStart` 1,600 B. The first-paint graph holds no tour module, and a lazy
page that offers a tour lists one shared tour chunk beside `TourStart` in the preload map. The rows are in `ENTRY-LEDGER.md`.

## 7. Open items

### For the integration package (INT) and the orchestrator

* **RBS RS-057.** G1 meets RBS-D3 and G11 there: the built-in Scanning and reconnaissance names the
  generic rule id `suricata`, so every method, Rules included, must guide it on a Suricata callback.
  Exempting from G1 the exact-match picks Rules also makes (as G8 does for opaque scenarios), or
  dropping `suricata` from the built-in, would let Weighted score and AI picks pass; either needs
  sign-off and a fresh gate run, and Similar description would still miss G10 (93.3% against its
  96.7% bar).
* **The second holdout's two breaches.** Whether it stands as written: 7 opaque scenarios against
  the brief's least of 8 (RS-095 to RS-101), and RS-030's rule value `impossible_travel`, which is
  a Demo storyline id and also a built-in rule id the brief itself lists. Both are pinned in
  `HOLDOUT2_RECORDED_BREACHES`; nothing was edited or excluded.
* **TOUR's host chunk** is 40,626 B against SPEC 11's 34,000 B (37,382 B at the part 2 build); per
  tour definition chunks would take about 13 KB off it at the cost of a load before a tour's first
  step. TR2-C5's trade-off (the welcome rides on the hosts chunk) is recorded for a ruling.
* **The top bar Notifications popover** (handed on by W3FIX): axe reports aria-progressbar-name on
  its five job bars and one heading-order. Its row code is in the entry chunk, where only TOUR may
  spend bytes, and a bell test pins the status wrapper's name, so a fix needs a ruling.
* **Not run in wave 3:** the PostgreSQL lane and the rollback scenarios on the merged tree, the
  image builds, and the idle-machine timings (the smoothness timing half and RBS D-20).

### For the records package (REC)

* **RBS** (AS-BUILT section 39): the known limitation "Rules is the only way a runbook is chosen",
  word for word from section 39, replacing any line that says Weighted score can be chosen or that
  its gate ran on a holdout its builder wrote; the CHANGELOG and What's new must not say Weighted
  score can be chosen (section 16's drafts do), while "Compare methods shows what each method would
  choose, at no cost" stays true; ROADMAP: the `suricata` rule id on the scanning runbook, the G1
  exemption question and a further independent holdout before any method other than Rules ships;
  AGENTS.md: the `runbook_selection_eval` line names `holdout2.json` and
  `gate.GATES_MISSED_HOLDOUT2`, and `RUNBOOK_SELECTION_AVAILABLE_MODES` is `("rules",)`. The section
  13a captures show Weighted score held in the Demo, a state this release cannot reach, so they
  should not illustrate What's new.
* **TOUR** (AS-BUILT "Hand-off to REC"): the CHANGELOG line and contracts (the three `misc` keys,
  the release notes `tour` field, `WhatsNewGate` renamed `OnboardingGate` with the request store in
  the lazy `whats-new/OnboardingHosts.tsx`); the What's new highlight `guided-tours` with the two
  Your queue screenshots taken after the TX2-2 fix; the known limitations it lists, with the host
  chunk at 40,626 B (the review's figure, not the 37,382 B in the part 2 list); the ROADMAP items;
  the AGENTS.md layout lines for `webui/src/soc/tours/**`, `webui/src/soc/onboarding.ts` and
  `webui/src/soc/whats-new/OnboardingHosts.tsx`.
* **W3FIX:** the Notifications popover's axe findings go to the known limitations or ROADMAP unless
  INT fixes them; SRC H3 and X5, UIG1 X8 and the idle-machine timings go to ROADMAP or the known
  limitations (W16).
* **Figures the records quote:** 57 feature routers and 358 API paths (unchanged in wave 3), 103
  public Help Center pages, 1,549 knowledge chunks over 74 pages, the test counts and the entry
  figure of sections 5 and 6.
* **Carried from wave 2:** every item of WAVE2.md section 6 "For the records package (REC)" is
  still open (SRC, KGD, UIG1, UIG2, RBS sections 16 and 23, TOUR after part 2, and the update id
  placeholder `0.2.2.2026-12`).
* **W18:** the Journal entries the agents returned, appended with their real UTC times.

### Known and recorded, no action in wave 3

* AI picks with the none planner misses G10 on the first holdout (75.0% against 78.9%). That split
  is development data under W6 and decides nothing; on the second holdout it clears G10 by 3.3
  points.
* Rules on the second holdout guides two must not runbooks itself (RS-013 and RS-057); Rules is the
  baseline and is not graded.

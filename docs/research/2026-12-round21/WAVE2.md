# Round 21 wave 2: merge and gates

The six wave 2 packages merged into `claude/round21` from the wave 1 head `e5109aaf` (the wave 1
merge and the SIGNOFF rulings W1 to W4), each with `git merge --no-ff`, in the order the task
sets: SRC part 2, KGD part 2, UIG1, UIG2, RBS parts 2 to 4, TOUR part 1. Every fixer finished and
every package worktree was clean at its branch head, so none was skipped. The full backend and
Console suites ran on the merged wave.

## 1. Merge order

| Step | Package | Branch head | Merge commit | Conflicts | Follow-up commits |
|---|---|---|---|---|---|
| 1 | R21-SRC part 2 | `902127cd` | `50e193e8` | none | none needed (types and corpus current) |
| 2 | R21-KGD part 2 | `f82f806b` | `09d73798` | five files (section 2) | `94a1de04` corpus regenerated; `bd75d18c` seam (section 3) |
| 3 | R21-UIG1 | `2f4fd153` | `1098cb35` | knowledge manifest, first paint test | `fdb11e57` corpus regenerated |
| 4 | R21-UIG2 | `238bbba2` | `2c76ae40` | none | `5621a122` and `2164c040`, the merge follow-ups (section 3) |
| 5 | R21-RBS parts 2 to 4 | `8afe41ea` | `7911bd5e` | knowledge manifest, first paint test | `2ecf5ba5` corpus regenerated |
| 6 | R21-TOUR part 1 | `c3ee6aac` | `044547d9` | knowledge manifest | `be88461d` corpus regenerated |
| 7 | seam | | `0ed91412` | | RBS's hand mirror pins (section 3) |
| 8 | seam | | `12de7044` | | the records count RBS's router and paths (section 3) |

After every merge `npm run gen:console-map`, `scripts/build_app_knowledge.py` and `npm run
gen:types` ran; the corpus moved from 1,530 chunks (wave 1) to 1,536 after SRC part 2, stayed at
1,536 through KGD, UIG1 and UIG2, and reached 1,540 after RBS. The console map and the generated
API types needed no commit at any step: every branch that changed the OpenAPI snapshot (RBS, three
paths) already carried its regenerated `openapi.json` and `api-types.gen.ts`.

## 2. Conflicts and how each was resolved

Every conflict was resolved by keeping both sides' behaviour.

* **`backend/app/knowledge/manifest.json`** (KGD, UIG1, RBS, TOUR). Each branch pinned its own
  corpus hash. The merge took the round branch's copy and the generator wrote the merged corpus in
  its own commit, as in wave 1.
* **`webui/src/soc/sources/browse/GuideSlot.tsx`** (KGD, an add/add with SRC). KGD owns the body
  (contract C1): the file is KGD's, `return <ConnectorGuideList manifest={manifest} />`. SRC's
  `ConnectorDetail` still renders it inside `<div data-slot="connector-guides">`. There is one test
  file, KGD's `browse/__tests__/GuideSlot.test.tsx`; SRC had none.
* **`webui/src/soc/sources/sections/ConnectionSection.tsx`** (KGD). The field cell keeps SRC's
  `data-field-key` and takes KGD's wide span (`fieldSpansGrid`); `FieldRow` receives SRC's
  `error` and KGD's `sourceType` and `patterns`.
* **`webui/src/soc/sources/sections/fields.tsx`** (KGD). `FieldRowProps` keeps SRC's `error`
  (a problem from outside the field, the syslog port another source listens on) and KGD's
  `sourceType` and `patterns`. The field reads top down in KGD's order (review KX-9): the input,
  its help, Generate a token, then SRC's error (`role="alert"`, wired into `aria-describedby`) or
  the required line when there is no error, and last the field's guide.
* **`webui/src/soc/__tests__/bundle-first-paint.test.ts`** (KGD, UIG1, RBS). Each package appended
  one case at the end of the build block; all five wave 2 cases are kept, in merge order (SRC's
  marks and Browse connectors, KGD's key guides, UIG1's fact words and system states, RBS's
  runbook selection). The suite reads 41 cases, five more than wave 1.

Files that merged without a textual conflict but carry two packages' work were read or checked
after each merge: `webui/src/lib/types.ts` (SRC's preset types, RBS's selection fields), `models.py`
and `api/routes.py` (RBS, TOUR), `Settings.tsx`, `settings-sections.ts` and
`settings-sections-meta.ts` (KGD's Secret keys patterns, UIG2's chrome, RBS's selection cards),
`design-system/catalog.ts` (SRC's marks, UIG1's vocabulary), `Overview.tsx`, `Inbox.tsx` and their
tests (UIG1, UIG2), `AddSourceSteps.tsx` and `WizardSourceFlow.test.tsx` (SRC, KGD). `tsc --noEmit`
and an import of `app.main` passed after every merge.

The guard allowances only shrank: nothing under `webui/src/soc/__tests__/guard-allow/` changed in
wave 2, and the fact grammar guard's `ALLOWANCE` lost its `soc/pages/Investigate.tsx` row
(section 3). TOUR's `uix-files.ts` lines add files to the guards' reach; they are not allowances.

## 3. Follow-ups and seam fixes

* **`5621a122`, UIG2's Investigate conversion (SIGNOFF S14, UIG2-D26).** As UIG1's AS-BUILT 6.1
  sets out, `UIG2/merge-followup-investigate-facts.patch` was applied without its guard hunk (cut
  before UIG1 commit `d2cb1181`), then `UIG1/merge-followup-guard.patch`. Entity investigation's
  result card and recent rows read `AiVerdictWord labelled={false}`, `RiskFigure` and
  `ConfidenceFigure`, and the Investigate row leaves the guard's `ALLOWANCE`, which now holds only
  the two chat renderers' entries. The guard and
  `Investigate.facts.round21.test.tsx` pass on the merged tree.
* **`2164c040`, the running review's tone (UIG2-D28, SIGNOFF S13).** `HuntsPage.tsx` reads
  `jobState('running').tone` from UIG1's `system-states.ts` in place of the `RUNNING_TONE` stand in
  (the exported name stays, so its test pins the value, `info`). Nothing changes on screen.
* **`bd75d18c`, the Browse connectors guide slot.** SRC part 2 pinned the slot as empty, which held
  only until KGD's body landed. The test now reads the slot's two Elasticsearch guides by title.
* **`0ed91412`, RBS's hand mirrors.** The first full Console run failed two checks in
  `round14-client.test.ts` that RBS's targeted runs did not reach: `CaseSelectionFacts` shares a
  schema name, so it gets its `SameFields` pin in `types-contract-pins.ts`; and the rationale's
  `selection_method` and `posture` come in a conditional spread in `engine/case_rationale.py`, so
  the mirror test reads them apart from the dict literal's own keys and checks the spread is there.
* **`12de7044`, the records' router and path counts.** The full backend run failed three record pins
  RBS left to REC: AGENTS and HANDOFF now count 57 feature routers and name
  `routes_runbook_selection`, and `docs/reference/api.md` counts the snapshot's 358 paths and lists
  the three selection routes (`GET /api/cases/{case_id}/runbooks/selection`, `POST
  /api/runbook-selection/compare`, `GET /api/runbook-selection/trials-affected`) with their grants
  and refusals under a new "How a runbook is chosen" heading. The rest of RBS's REC items (the
  match preview's `method`, the Help Center pages) stay with REC.

## 4. Gates on the merged head

The backend suite ran on `be88461d` (every merge and corpus commit) in one process and took about
46 minutes; the two later seam commits change no backend code, and the files that read the edited
records were rerun on `12de7044`. The Console suite ran again on `0ed91412` after its fix; the final
commit changes no Console file. The build, first paint and documentation checks ran on `12de7044`.

| Gate | Result |
|---|---|
| Backend, `pytest` with the proxy and AWS variables unset | 18,629 collected on `be88461d`: 18,584 passed, 42 skipped, 3 failed, 0 errors. The three were the record pins fixed in `12de7044`; the 18 test files that read AGENTS, HANDOFF or the API reference then read 774 passed and 7 skipped, so the merged head reads 18,587 passed, 42 skipped and 0 failed. Three fewer skips than wave 1: the RBS holdout landed (its two tests run) and KGD part 2's Console half runs |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9; CI pins 0.12.5) |
| `npm run build`, stamped as CI builds it | clean, 3,897 modules, no warnings |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 41 of 41 |
| `npm run test:strict` (with the stamped build in place) | on `0ed91412`: 1,056 files, 12,771 passed, 1 skipped, 0 failed, nothing on stderr. The first run, on `be88461d`, failed the two mirror checks fixed in `0ed91412` |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes, no new arbitrary text size or raw hex, chart ramps separable, 365 login accent composites |
| `npm run check:types` | no drift |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_docs.py` | passed, 102 public pages |
| `scripts/check_ci_contract.py` and its 84 unit tests | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check` | current, 1,540 chunks |
| `build_release_notes.py --check` and its 17 tests | current, 4 releases, newest update `0.2.2.2026-12` (REC replaces the placeholder) |
| `build_key_guides.py --check` and its 46 tests | current, 12 ready guides, 2 held, 30 drawings |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| `test_build_docs_bundle.py`, `test_docs_theme.py` | 16 passed and 1 skipped, 5 passed |
| Rollback lane unit tests (backend interpreter) | 53 passed |
| Dash check on every line added since `e5109aaf` and on every commit message | 0 em or en dashes |
| Spine check against `92ace0fe` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

Browser checks on the merged tree, in a seeded Demo started from the round worktree on free
ports and stopped afterwards:

* **KGD's visibility check** (`KGD/check-guides.mjs`): 22 of 22 in both themes. Its step 6 still
  reports "not run", because it probes an address Browse connectors does not use (the page is a
  sheet opened from Sources). The Browse connectors guide slot was checked by hand in both themes:
  the Elasticsearch card lists **Find your Elastic Cloud endpoint** and **Create a read-only
  Elasticsearch API key** and How to connect, the key guide opens with its ten steps and its
  stamp, axe reads 0 on the sheet and the console shows no error.
* **UIG2's readings** (`UIG2/measure-uig2.mjs`, the stamped build served beside the Demo backend):
  first-load layout shift at 1440 worst 0.027 (Logs) over 23 pages, at 390 worst 0.017 (Metrics);
  axe 0 and reduced motion 0 on all 23 pages in both themes; no page scrolls sideways at 320 or 390;
  the Logs table never overflows at 1280, 1440 or 1920 with the Fields sidebar shown or hidden; the
  Live control's words are never clipped at 100% or 200% text.
* **The whole Console** (the Round 19 `measure-smoothness.mjs` with `--axe --reduced-motion
  --no-timing`, both themes): axe 0 on 34 pages and 12 overlays, reduced motion 0 on 34 pages and 3
  overlays.

Not run here: the PostgreSQL acceptance lane and the rollback lane's scenarios (CI is the binding
evidence; RBS's new rollback step is still to write, section 6), the image builds, the timing half
of the smoothness script (the machine was not idle) and a forced colours pass.

## 5. Entry chunk

Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the 40-character commit id, an ISO
build time), with the full `npm run build`: **309,954 B** on `12de7044`, 9,032 B inside the
318,986 B budget and under the 400,000 B ceiling, 137 B smaller than wave 1's 310,091 B.

Each merge step was built the same way (`vite build`, one fixed build time) to place the change:

| Step | Commit | Stamped entry | Change |
|---|---|---|---|
| Wave 1 | `e5109aaf` | 310,091 B | |
| SRC part 2 | `50e193e8` | 310,091 B | 0 B |
| KGD part 2 | `09d73798` | 310,091 B | 0 B |
| UIG1 | `1098cb35` | 310,070 B | 21 B smaller |
| UIG2 | `2c76ae40` | 310,094 B | 24 B (of its 80 B) |
| UIG2 follow-ups | `2164c040` | 309,954 B | 140 B smaller |
| RBS parts 2 to 4 | `7911bd5e` | 309,954 B | 0 B |
| TOUR part 1 | `044547d9` | 309,954 B | 0 B (part 2 holds its 350 B) |

The 140 B left the entry with the running tone swap: once `HuntsPage` imports `system-states.ts`,
Rollup places `toPercentValue` (`lib/format.ts`) in a lazy shared chunk instead of exporting it from
the entry for `badges`; the entry's preload map is unchanged (172 names) and nothing behaves
differently. As with UIG1's 21 B, these bytes are not an allowance (W1). The rows are in
`ENTRY-LEDGER.md`.

## 6. Open items

### For the orchestrator to rule on

* **KGD C1.** The SecretField chunk grows 6,470 B against SPEC 10's 4,000 B for the trigger, the
  lookup and the index across host chunks; the other 11,469 B outside the panel is host UI SPEC 10
  does not budget. The entry is unchanged (W1 holds). The table is KGD AS-BUILT section 15.
* **RBS-A3 (SIGNOFF S5).** Weighted score stays selectable although its quality gate ran on a
  holdout written by the same builder after reading SPEC 4.4 to 4.6. Keep it (REC adds a known
  limitation) or hold it back (take `scored` out of `RUNBOOK_SELECTION_AVAILABLE_MODES` and mark
  the gate `not_independent` until a fresh agent writes a second holdout from HOLDOUT-BRIEF.md).
* **UIG2 UX-4.** The Logs phone list fix adds an optional `flush` prop to
  `components/logs/EventPhoneList.tsx`, outside UIG2 SPEC 4.1's files; no other branch touched the
  file and it merged cleanly. It needs the ownership sign-off.
* **UIG2 UX-10.** The report lead footer keeps SPEC 6.1's top rule, so the footer shows two rules: a
  design call.
* **UIG2 UX-6.** Settings chrome against the 44rem form groups (about 650px apart at 1920) waits for
  the user's answer on SPEC 15.1 (S15).
* **TOUR part 1.** TX-8 (a first step that waits shows nothing), TX-9 (the switch help and the pause
  toast name part 2's entry points), TX-10 (the section keywords) and TX-11 (no confirmation for
  Don't show again); TX-14 is for a UI package. The best measured gate for part 2 is +351 B against
  its 350 B allowance.

### Handed to later packages

* **TOUR part 2:** the anchors (`data-tour`, SIGNOFF S19), among them KGD's trigger and UIG1's
  `CaseManager.tsx` and `CaseHeaderMeta.tsx` anchors; a closed key guide region has no role or name,
  so a tour finds a guide by its host's `data-key-guide`; the `hunts.state` step's Demo variant
  anchors on `hunt-state-chip`, which Demo no longer draws (UIG2-D10): anchor it on the page's Demo
  notice or drop it (UIG2 R10); the entry gate within 350 B; the Settings anchor
  `runbooks-selection` is in the search catalogue.
* **RBS (merge step items not done here):** the rollback lane step for `Case.selection_facts` and a
  `pattern:` rule (D-27, readings in RBS AS-BUILT section 7), the selection timings and the
  smoothness script on Settings, Runbooks and a case's Response tab on an idle machine (D-20), and a
  forced colours pass for the chosen card (X8).
* **SRC:** when the More actions menu moves into PageHeader's `menu` slot, Open in Logs stays a ghost
  button while it is the only secondary action (H3); the parse preview could return the rule id
  beside the finding title (X5, for SRC part 1's code).
* **KGD:** someone confirms KX-6 (the guide's width inside the setup wizard's Data sources step at
  1440 by 900) in a fresh install; `check-guides.mjs` step 6 should open Browse connectors from the
  Sources page rather than probe an address; the enrichment crops keep an empty band below the
  guide (the 608 by 380 box is the generator's contract, REL-D32); the Secret keys guide reads
  `prefs.sources`, so a change to which sources use the deployment's connection changes the
  patterns it writes in.
* **UIG1:** `_scheduler_failure` in `backend/app/state.py` should also stamp `last_attempt_at`
  (L1-5, for FIX or ROADMAP); X8, a focus ring with room around the shared text explain trigger, for
  ROADMAP; `webui/vite.config.ts`'s `lazy-home-edges` plugin lists the modules it re-exports, so a
  later move of `SeverityWord.tsx` or `system-states.ts` updates it. Two issues that predate UIG1,
  worth their own tasks: axe's aria-progressbar-name on the Jobs and Inbox job progress bars and
  scrollable-region-focusable on the Jobs table at 390px with real job rows (not verified; the Demo
  has no jobs), and the Cases client search, which matches `case_id` but not `case_number` while its
  placeholder says "Search by ID".

### For the records package (REC)

* SRC: the CHANGELOG lines for Turn on being refused while another enabled syslog source listens on
  the same port, and for Browse marking the types the Demo simulates; the log pipeline category
  mark id is `category.log_pipeline.merge-pipe` (SRC SPEC 7.3 said `merge-arrow`); SRC AS-BUILT
  section 14.
* KGD: recapture `install-04b-connect` and `install-05-setup-ai-runtime` after this merge
  (`take.py --scene fresh --only ...`); check the GreyNoise key page and the OpenAI permission names
  by hand in a browser; the CHANGELOG, What's new, known limitations, ROADMAP and layout lines of
  KGD AS-BUILT sections 7 and 14.2.
* UIG1: the known limitation of AS-BUILT 6.2 for L1-5.
* UIG2: the Source column now grows only to a width the room holds, otherwise it stays at 132px
  (UX-7's reading of D16), for the Help Center and `ui-standard.md`.
* RBS: section 16 of its AS-BUILT (CHANGELOG, What's new, the Help Center pages, the configuration
  row, the known limitations); in the API reference, the match preview's `method` and the two `429`
  codes; the copy changes of its section 23 (the held back reason, plain score lines with two
  decimals, the Explain formula).
* TOUR: the CHANGELOG, What's new, Help Center, known limitations, ROADMAP and AGENTS items of its
  AS-BUILT hand-off, after part 2.
* The update id placeholder `0.2.2.2026-12` (ENTRY-LEDGER).

### Known and recorded, no action in wave 2

* The optional parts RBS left (X15, the Least score field's display precision; X14, the held back
  reason once under the grid; A1, a `demo_selection_held` flag on the settings read).
* The Elasticsearch card in Browse connectors shows its plain sentence and then the manifest's
  fuller description (SRC2 X7, by design).

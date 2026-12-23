# Round 21 wave 1: merge and gates

The six wave 1 packages merged into `claude/round21` from the base `05583ede` (version 0.2.2,
the specifications and SIGNOFF), each with `git merge --no-ff`, in the order SIGNOFF sets: FIX,
RBT, RBS part 1, KGD part 1, SRC part 1, UIL. Every package finished; none was skipped. The full
backend and Console suites ran once on the merged wave, as SIGNOFF's build process asks.

## 1. Merge order

| Step | Package | Branch head | Merge commit | Conflicts | Follow-up commit |
|---|---|---|---|---|---|
| 1 | R21-FIX | `e2685399` | `04514228` | none | |
| 2 | R21-RBT | `88665435` | `de65f87b` | knowledge manifest | `b71ca037` corpus regenerated |
| 3 | R21-RBS part 1 | `c48365ff` | `7ccb3ebd` | none | none needed (types and corpus current) |
| 4 | R21-KGD part 1 | `7b0a7e37` | `9a9d3847` | knowledge manifest | `79bc4998` corpus regenerated |
| 5 | R21-SRC part 1 | `3dc69f18` | `d74d275c` | five files (section 2) | `5995cb9c` corpus regenerated |
| 6 | R21-UIL | `76e50862` | `65add67c` | knowledge manifest | `e78a6fa7` corpus regenerated |
| 7 | seam | | `5616538d` | | UIL's rebase items on RBT's tree (section 3) |
| 8 | seam | | `e5fe9315` | | the key guide data joins the portability guard (section 3) |

## 2. Conflicts and how each was resolved

Every conflict was resolved by keeping both sides' behaviour.

* **`backend/app/knowledge/manifest.json`** (RBT, KGD, SRC and UIL merges). Each branch pinned
  its own corpus hash. The merge took the round branch's copy, then
  `scripts/build_app_knowledge.py` (after `npm run gen:console-map`) wrote the merged corpus in its
  own commit: 1,495 chunks after RBT, 1,514 after KGD, 1,530 after SRC and after UIL. The console
  map did not change at any step.
* **`backend/app/connectors/base.py`** (SRC). The connector manifest keeps KGD's `read_support`
  (KGD-D6) and SRC's `presets` (SRC part 1), in that order; both imports were already present.
* **`webui/src/lib/types.ts`** (SRC). `ConnectorManifest` keeps KGD's `read_support` and SRC's
  `presets`, followed by SRC's preset types (`PresetCategory`, `PresetCapability`, `PresetLink`,
  `ConnectorPreset`).
* **`docs/sources/feeds-mapping.md`** (SRC). FIX's paragraph on a feed's own rule field stays at
  the end of the mapping section; SRC's new **Severity values** section follows it.
* **`docs/reference/api.md`** (SRC). The parse preview row is SRC's (the optional
  `severity_scale_max`, `records_path`, `severity_value_map` and `time_source`); the insights row
  is FIX's (each feed's held back count and a read position ahead of now). Neither side's
  sentence is lost.

Files that merged without a textual conflict but carry two packages' work were read after each
merge: `backend/app/api/routes.py` (RBS's runbooks hook; SRC's `_check_source_config_extras`,
`_seed_preset_evidence_fields`, the settings write check and the receiver reconcile after a
sources change, SRC open item 4), `connectors/registry.py` (KGD's manifests, SRC's records list
field and presets), `connectors/elastic.py` (FIX's poll bound, KGD's `READ_ONLY_KEY_REQUEST` and
manifest steps), `config.py`, `models.py` (RBT's `RunbookCandidate`, RBS's selection models),
`lib/types-runbooks.ts`, `bundle-first-paint.test.ts` (RBT's case, then UIL's), `health/copy.ts`,
`mkdocs.yml` (KGD's `/guides/` exclusion and two pages, SRC's presets page) and `docs/USAGE.md`
(five packages; no duplicated heading). `webui/openapi.json` and `api-types.gen.ts` merged
textually and `npm run gen:types` rewrote them byte for byte after every merge, so `check:types`
shows no drift.

## 3. Seam fixes

Two failures came from the merge itself, each fixed in a focused commit with its test.

1. **`5616538d`, UIL on RBT's merged tree (SIGNOFF S3, UIL hand-off).** The grammar guard's stale
   check failed: UIL's allowance still held the two base tree entries for `RuleEditor.tsx` and
   `StartRunbookDialog.tsx` that RBT's rewrite (RBT-D13) removed. The entries are deleted
   (`guard-allow/UIL.json` now holds only the permanent floors) and the Attach a runbook select's
   waiting glyph takes the inline size (`size="xs"`, keeping `className="size-3.5"`). RBT's
   Start runbook loading test read `aria-busy` from the status element; UIL's two-part
   `LoadingState` puts it on the loading box, so the test reads it there and still finds the
   status region by its name. The guard (39 of 39), the rule editor tests and the Start runbook
   tests pass (307 tests in 23 files, the guard among them).
2. **`e5fe9315`, the key guide data in the portability guard (KGD contract C6).** FIX's B8 guard
   was not in KGD's base, so `test_key_guides.py` failed once both were in the tree
   (`CONTENT_SETS` had no `key_guides` set). The set joins as `strict`, and, as the contract
   states, every string value of each parsed guide (`docs/guides/keys/*.toml`) is its own document,
   named by the guide and the value's path. Two new tests: the set is clean and covers every guide
   file, and a finding in a guide names the guide and the value. The guard, the key guide tests,
   the preset tests (SRC's `check_href` seam case now runs and passes) and the manifest tests
   pass.

## 4. Gates on the merged head

The backend suite started on `5616538d` and took 56 minutes in one process; the second seam
commit changes one backend test file, which was rerun at `e5fe9315` with every test file that
imports it. The Console suite ran on `5616538d`, and the final commit changes no Console file.
Every other gate ran on `e5fe9315`.

| Gate | Result |
|---|---|
| Backend, `pytest -q` with the proxy and AWS variables unset | 18,320 collected: 18,275 passed, 45 skipped, 0 failed, 0 errors. On `e5fe9315` the suite collects 18,322 (the two new guard tests), so the merged head reads 18,277 passed and 45 skipped. The skips: 31 PostgreSQL tests with no database configured, 7 Round 20 release record tests on the 0.2.2 tree, 2 holdout tests until the RBS holdout lands, 2 audit tests that need Elasticsearch point-in-time snapshots, KGD part 2's Console half, the hunt tool gate's logs lane switch and the poller volume print |
| `test_shipped_content_portable.py`, `test_key_guides.py`, `test_connector_presets.py`, `test_round21_kgd_manifests.py` on `e5fe9315` | 109 passed, 1 skipped by design (KGD part 2's Console half) |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9; CI pins 0.12.5) |
| `npm run build`, stamped as CI builds it | clean, 3,831 modules, no warnings |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 36 of 36 |
| `npm run test:strict` (with the stamped build in place) | 978 files, 12,067 passed, 1 skipped, 0 failed, nothing on stderr |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 290 axes, no new arbitrary text size or raw hex, chart ramps separable, 365 login accent composites |
| `npm run check:types` | no drift |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_docs.py` | passed, 102 public pages |
| `scripts/check_ci_contract.py` and its 84 unit tests | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check` | current, 1,530 chunks |
| `build_release_notes.py --check` and its 17 tests | current, newest update `0.2.2.2026-12` (REC replaces the placeholder) |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| `build_key_guides.py --check` and its 46 tests | current, 12 ready guides, 2 held, 30 drawings |
| `test_build_docs_bundle.py`, `test_docs_theme.py` | 17 and 5 passed |
| Rollback lane unit tests (backend interpreter, as CI installs it) | 53 passed |
| Rollback lane on a scratch PostgreSQL 16 | both scenarios passed (the pinned `v0.2.0` at `57eab676` and the self-forward), 64 checks, KGD's Teams payload format among them |
| Dash check on every line added since `05583ede` | 0 em or en dashes |
| Spine check against `92ace0fe` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

Not run here: the PostgreSQL acceptance lane (no pgvector on this machine; CI's lane is the
binding evidence, as FIX records), the image builds, and the browser measurements (axe, reduced
motion, smoothness), which each Console package ran on its own pages.

## 5. Entry chunk

Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the 40-character commit id of
`5616538d`, an ISO build time): **310,091 B**, 8,895 B inside the 318,986 B budget and under the
400,000 B ceiling. It equals UIL's own measurement after its review: FIX, RBT, RBS part 1, KGD
part 1 and SRC part 1 add 0 B, as their allowances require. Against the base's 318,059 B the
merged entry is 7,968 B smaller: the SIGNOFF S4 imports take the design-system barrel out of the
entry (8,602 B), and UIL's own entry code adds 634 B, over its 300 B allowance (open item R7). The
row is in `ENTRY-LEDGER.md`.

## 6. Open items

### For the orchestrator to rule on

* **UIL-R7.** UIL's own entry code is +634 B against its 300 B allowance; the branch as a whole
  is 8,004 B below the base because of the S4 imports. No fallback was taken.
* **RBS D-14 (SIGNOFF S6).** RBS built the Demo-held selection method. Part 4 then needs Demo
  copy in place of the SPEC 9.1 refusal sentence, part 2 must read the method from
  `state.execution_prefs` in Demo paths, and `GET /api/settings` and `GET /api/settings/{section}`
  overlay the held method while Demo is on.
* **RBT-X5.** The copy change is the builder's call; reverting `431a801d` restores C9 verbatim.
* **Journal dates.** RBS's entries use 2026-12-23 as assigned; KGD's and SRC's use the UTC
  date of the work, 2026-12-22.

### Handed to later packages

* **SRC part 2:** FIX X1, X2, X7 and X8 in `webui/src/soc/sources/test`, and the reserved C24 row
  (FIX-D19). SRC R1: a type change answers 422, so a Console that carries config keys forward must
  drop `records_path` (syslog and pull types) and `severity_value_map` (pull types) first.
* **RBS part 2:** the rollback lane step for `selection_facts` and `pattern:`; reading the Demo-held
  method. The holdout is unwritten (`HOLDOUT_SHA256` is `None`, so `test_holdout_frozen` and
  `test_gate_holdout` skip).
* **RBS part 4:** owns `RunbookEditor.tsx` after UIL (its four placeholders are static frames).
* **KGD part 2:** the Try a lookup `no_answer` line (KGD-T8), the GreyNoise key page check at
  capture time, and the Console half of `test_console_shows_what_the_docs_name`, which stays
  skipped until `webui/src/soc/key-guides/lookup.ts` lands and must not be removed to pass.
* **CHATUI:** the Chat phone layout shift of about 0.24 (pre-existing, CHATUI's start grid).
* **INT or ROADMAP:** KGD-T12, keeping the "Generated by" comments of
  `scripts/build_app_knowledge.py` out of the chat corpus.

### For the records package (REC)

* FIX X6, the verdict wording limitation, and its ROADMAP note.
* KGD-T4 (the release gate bullet in `docs/releases/channels.md`) and KGD-T6 (the HEC
  "compatible" wording in `README.md`, `COMPATIBILITY.md`, `docs/INGESTION.md`,
  `docs/reference/compatibility.md`, `docs/sources/index.md` and the `constants.py` comment).
* SRC R2, a known limitation and a ROADMAP item: event ids are stable on retry, the rule bucket of
  a retried record with no time is not.
* RBS D-15: the rollback keeps the preferences block; REC must not copy SPEC 15's clause.
* The update id placeholder `0.2.2.2026-12` (ENTRY-LEDGER).

### Known and recorded, no action in wave 1

* UIL: the Cases route header reads in two clusters (about 50 and 110 ms) on both builds; the
  Overview route waits for its strip's posture figures by design; regions whose first frame starts
  below the fold show no ring on screen (the Runbooks phone list, Agent effectiveness's auto-close
  review at 1366 and 390 px); plain first-load loaders with a description remain outside the sweep
  (R4); the Refresh and Load more focus drop is pre-existing (X12); the Models "Catalog" tab name
  is a copy decision.
* RBT: no live before figure for X1; X4 uses an invisible pseudo-element sizer, never read out.
  RBT's note that some Console tests timed out under load is settled: the whole suite passed on the
  merged wave (section 4).
* KGD-T1: no one-day slack on `verified_on` (SPEC 5.1 pins "not after today").
* SRC: `test_receivers_envelope.py` imports two names it does not use (F401, outside the fatal set).

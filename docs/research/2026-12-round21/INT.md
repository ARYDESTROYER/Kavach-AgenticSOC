# Round 21 integration: review, fix tracks, merge and gates

The integration package (INT) reviewed the round tree after wave 3 (`30560754`), ruled on what it
found (SIGNOFF I1 to I10, recorded in `f408c29e`), fixed the confirmed findings in four tracks,
each checked by an adversarial verifier and fixed again where the verifier found more, and merged
the four tracks into `claude/round21` from `f408c29e`. The merged head is `89b8aeba`; this note
and the ledger row are the records commit after it, which changes no code.

## 1. The review

Eight lenses read the round tree, each with an adversarial verifier that tried to refute every
finding: contract, safety, security, experience, performance, tests, records and seams. They
reported 22 findings: **20 confirmed** (4 major, 16 minor) and **2 refuted** (SEAM-1, REC-3). The
severity is the verifier's: the finder rated SEAM-1 and SEAM-2 major, and the verifier rated both
minor (SEAM-2 confirmed with a narrower defect than claimed).

| Id | Lens | Severity | Finding | Verdict | Track |
|---|---|---|---|---|---|
| CON-1 | contract | major | The preset severity value maps read one band higher on the product's severity ladder than the Add source preview and the Help Center said, so a vendor Medium fired the default routing severity signal | confirmed | sev |
| CON-2 | contract | minor | The Help Center said an Applies when rule is an exact rule value, though Rules also matches `pattern:` entries | confirmed | docs |
| CON-3 | contract | minor | The upgrade page described this build as 0.2.1 and had no 0.2.2 section | confirmed | docs |
| CON-4 | contract | minor | The Console and two Help Center pages described choosing another selection method, which the API refuses under W19 | confirmed | console, docs |
| SAFE-1 | safety | major | A push source holding a preset's severity values still accepted a severity ladder maximum, applied after the values, so every event read Critical | confirmed | sev |
| SEC-1 | security | minor | "Nothing a tour does calls a model or reads a log source" was false for the Triage a case tour | confirmed | docs |
| EXP-1 | experience | minor | A key guide on a source page's Configuration tab added an axe heading-order violation | confirmed | console |
| EXP-2 | experience | minor | A source page opened by its address showed chained loaders with an empty gap | confirmed | console |
| EXP-3 | experience | minor | Settings and the Help Center described choosing, saving and tuning another method as possible now | confirmed | console, docs |
| EXP-4 | experience | minor | In forced colours nothing marked the open case in the Case Manager queue (predates Round 21) | confirmed | console |
| PERF-1 | performance | major | Push normalisation built every OCSF event of a payload before any `RawEvent` | confirmed | ingest |
| TST-1 | tests | minor | No test ran the A2 poll bound seam `_poll_until_ms()` with its real value | confirmed | ingest |
| TST-2 | tests | minor | No test pinned the shipped `COUNT_ON_POLL = True` | confirmed | ingest |
| TST-3 | tests | minor | W10's first-step guarantee was not held by any test; the chat tour's first anchor waited for the chat layout | confirmed | console |
| TST-4 | tests | minor | Skips keyed on a staged package's files were still in the merged tree | confirmed | sev |
| REC-1 | records | major | Pages said the preset maps put vendor levels on the same named levels, and "so High reads as High" | confirmed | sev |
| REC-2 | records | minor | The Settings card and two Help Center pages described choosing another method | confirmed | console, docs |
| REC-3 | records | minor | The research folder's README does not index the folder | refuted (I10) | none |
| REC-4 | records | minor | Pages outside the release records still named 0.2.1 as the source version | confirmed | docs |
| REC-5 | records | minor | "The offer's showings are not recorded" and "nothing else a tour does is stored" were false | confirmed | docs |
| SEAM-1 | seams | minor | The held-back count was said not to be data stream aware | refuted | ingest (docstring) |
| SEAM-2 | seams | minor | Test connection's C24 counted a different set of events from the held-back count it is meant to match | confirmed | ingest |

**Refuted.** SEAM-1: the held-back count uses the poll's own ownership rule, so on a data stream it
reports what each feed's poll reads; only the `_count_future` docstring was wrong, and the ingest
track corrected it. REC-3: `docs/research/` is outside the Help Center (`exclude_docs`), the README
says the round's records join it as they are written, and indexing it is the records package's
work (I10).

## 2. Rulings

The rulings are in `SIGNOFF.md`, "Integration rulings (2026-12-24)". In short:

| Id | Ruling |
|---|---|
| I1 | Severity values (CON-1, SAFE-1, REC-1): the four preset maps are re-based so each vendor level reads as the band of its own name; the parse preview shows that band; a source never holds both severity values and a ladder maximum (`422 source_severity_map_invalid` on create, update, `PUT /api/settings` and the parse preview; the Configuration tab disables the ladder field beside values); the pages say what is read, including that a mapped value never reads Informational. S20 stays in ROADMAP |
| I2 | PERF-1: one pass per record through a private generator; `normalise_ocsf` still returns a list; a test holds at most two OCSF events alive |
| I3 | SEAM-2: C24 counts what polling holds back, under the poll's ownership rule; SEAM-1 refuted, its docstring corrected |
| I4 | CON-4, EXP-3, REC-2: the trial-ending sentence and the Demo notice only while another method can be chosen; otherwise Rules is the only method and Compare methods shows the others; the Help Center qualifies the same sentences; both strings join the RBS AS-BUILT section 39 list |
| I5 | TST-3: the chat tour's first step resolves while the chat layout is pending, with a rendered test on each first-step page |
| I6 | EXP-4 fixed although it predates Round 21; EXP-1 and EXP-2 as their verifiers describe; W22's Notifications popover in the same track |
| I7 | CON-2, CON-3, REC-4 (with a version guard), SEC-1 and REC-5 in one docs track |
| I8 | TST-1, TST-2 and TST-4 as their verifiers describe |
| I9 | Only the merge step regenerates the knowledge corpus, the Console map and the generated types |
| I10 | REC-3 refuted as a release defect; REC indexes the research folder's README |

## 3. The four fix tracks

Each track worked in its own worktree from `f408c29e`, ran a first fix round, was checked by an
adversarial verifier, ran a second round on what the verifier found, and was checked again.

### Ingest (`r21/int-ingest`, head `d4ce9265`)

| Commit | Subject |
|---|---|
| `57acc7eb` | PERF-1: normalise each pushed record into its event in one pass |
| `03706bc1` | SEAM-2: C24 counts what polling holds back |
| `1f12257e` | SEAM-1 (refuted): the held-back count docstring names the poll's rule |
| `16d4cfed` | TST-1: pin the real poll bound at this server's present |
| `54234fb2` | TST-2: pin the shipped held-back count default |
| `0232b78c` | FIX AS-BUILT: integration fixes PERF-1, SEAM-2, SEAM-1, TST-1, TST-2 |
| `9fcc6598` | V-INGEST-1: C24 says what it could not count, never a flat 0 |
| `6d231018` | V-INGEST-2: C8's pointer says what Future-dated events counts |
| `09825060` | V-INGEST-3: the Help Center qualifies the carve-out on data streams |
| `d4ce9265` | FIX AS-BUILT: second round of integration fixes V-INGEST-1 to V-INGEST-3 |

The first verifier marked PERF-1, SEAM-2, SEAM-1, TST-1 and TST-2 fixed and found three new minor
problems, all fixed in the second round with a test that fails before each: C24's overflow branch
said "more than one count reads" and the Console drew a flat 0 under it (V-INGEST-1); C8 pointed to
a check that can pass on the same data (V-INGEST-2); two Help Center pages said a carve-out is
never counted, which is not true on a data stream (V-INGEST-3). PERF-1's figures (a 10,000 record
payload about 0.8 s against 0.42 s, byte-identical output) and the per-finding detail are in
`FIX/AS-BUILT.md` section 6. The second verification ran on `d4ce9265` (its scratch folder,
`verify-ingest-2`, holds its before and after runs over 26 test files) and the workflow released the
track for this merge.

### Severity (`r21/int-sev`, head `07d12291`)

| Commit | Subject |
|---|---|
| `b598c805` | CON-1, REC-1: preset severity values read as the band of their own name |
| `f12bbe45` | CON-1, REC-1: Check the mapping names the band the queue shows |
| `86e90db0` | SAFE-1: a source never holds severity values and a ladder maximum |
| `cf6259cd` | CON-1, SAFE-1, REC-1: the pages say what a severity reads as |
| `53ae3a5a` | TST-4: the merged waves' presence-keyed skips become assertions |
| `9254395a` | NP-1: a source saved with both is left as it is until a save changes either |
| `f56183bf` | NP-3: the CEF scale calls 9 and 10 Very-High, the product reads them Critical |
| `07d12291` | NP-1, NP-2, NP-3: the pages say a source saved with both is left as it is |

The first verifier marked CON-1, SAFE-1, REC-1 and TST-4 fixed and confirmed three new problems:
the strict never-both rule blocked every save, toggle and preview of a source that already held
both, which a rollback to 0.2.0 can write (NP-1); pages outside the track disagreed with the new
API (NP-2); the Check Point warning gave the product's word to the CEF scale (NP-3). The second
verifier, on `07d12291`, marked CON-1, SAFE-1, REC-1, TST-4, NP-1 and NP-3 fixed and NP-2 partly
fixed (its two pages outside the track's files were left for the merge step, which fixed them in
`a82d9b16`, section 5), and found two new minor problems: NEW-1 (the Console's held-both sentence
after the ladder is cleared and retyped) and NEW-2 (the 422 row read as refusing a clear). NEW-2 is
fixed in `a82d9b16`; NEW-1 is open (section 8). Detail is in `SRC/AS-BUILT.md` section 8.

### Docs (`r21/int-docs`, head `52c3b648`)

| Commit | Subject |
|---|---|
| `bcf87297` | CON-2: document rule name patterns and the validation warnings |
| `1dffbdde` | CON-4, EXP-3, REC-2 (I4): qualify the change of method in the Help Center |
| `762ce841` | SEC-1, REC-5: say what a tour saves and what the pages it opens read |
| `cdba6ffb` | REC-4: name 0.2.2 where the pages name the source version, with a guard |
| `884a7a79` | CON-3: the upgrade page's 0.2.2 section and rollback note |
| `33fa4f08` | V-DOCS-2 (CON-2, EXP-3 follow-up): the startup log count and the similarity fields |
| `2b416212` | SEC-1 follow-up: name the Search logs tour and the sources condition on the events read |
| `52c3b648` | REC-4, V-DOCS-1: name 0.2.2 in the remaining source version sentences, with a shape guard |

The first verifier found two new problems (V-DOCS-1, source version sentences the first guard
missed; V-DOCS-2, the pattern section's startup log count and the similarity fields) and a SEC-1
follow-up (the Search logs tour and the `sources:read` condition on the events read), fixed in the
second round. The docs tests live in `backend/tests/test_round21_help_center_docs.py` (each page
read against the code that decides it) and `backend/tests/test_release_version_guards.py`. The
second verification ran on `52c3b648` and the track was released for this merge.

### Console (`r21/int-console`, head `74e55f4b`)

| Commit | Subject |
|---|---|
| `4e8cf632` | Settings says Rules is the only method while nothing else can be chosen (CON-4, EXP-3, REC-2, I4) |
| `56b9c691` | A source field's key guide is titled one level under its section (EXP-1, I6) |
| `ccd2db89` | A source page opened by its address is one wait with one ring (EXP-2, I6) |
| `96749f36` | The open Case Manager row keeps its edge in forced colours (EXP-4, I6) |
| `42e07b0e` | Name the bell's job progress bars and give its popover a heading (W22, I6) |
| `ae8a8aef` | The chat tour's first step resolves while the chat layout is pending (TST-3, I5) |
| `ab87752d` | Entry ledger: the INT console track adds 41 B, all W22's (W22) |
| `74e55f4b` | The chat tour opens on the conversation, then rings the composer (V-CON-1, I5) |

The first verifier found one new problem, V-CON-1: the first TST-3 fix moved **Ask in plain
language** onto the title band with its copy unchanged, so the card asked a person to type while
the ring sat on the title and no step rang the composer. The second round split the step: **This
conversation** on the title band first, then **Ask in plain language** on the composer, with a
rendered case that fails on the earlier tree. The second verification ran on `74e55f4b` (its
scratch folder, `verify-console-2`, holds checks of the bell, the open row in forced colours, the
Settings cards, the source page and the chat tour at 1440 and 390 in both themes) and the track was
released for this merge.
Detail is in `TOUR/AS-BUILT.md` "Integration fixes" and `RBS/AS-BUILT.md` section 39.

The step that started this merge received the severity track's fix report and second verdict in
full, and the ingest track's fix report without its second verdict; the docs and console summaries
reached it only as their branches, records and scratch folders. So the ingest, docs and console
verdict paragraphs above are taken from those, and the second verifiers' own words for those three
tracks are not in this note. REC should copy that verdict text from the workflow record when it
writes the release records.

## 4. Merge order and conflicts

Each track merged with `git merge --no-ff` in the order the task sets, one merge commit each:

| Step | Track | Branch head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | ingest | `d4ce9265` | `b7b6a7bc` | none |
| 2 | severity | `07d12291` | `801e494f` | none |
| 3 | docs | `52c3b648` | `bf001327` | none (`docs/reference/api.md` merged automatically) |
| 4 | console | `74e55f4b` | `bfaa69e1` | none |

No textual conflict arose. Files two tracks touch were read after the merge:

* **`docs/reference/api.md`** (severity, docs). The severity track's `422
  source_severity_map_invalid` row and the docs track's version sentences and `POST
  /api/runbooks/validate` warnings row are all in the merged file.
* **`docs/USAGE.md`** (docs) and the severity API. The docs track changed only the tours paragraph
  and the health example's version; the ladder advice the severity track handed on (NP-2) still
  said "any source", which section 5 fixes.
* **`docs/research/2026-12-round21/ENTRY-LEDGER.md`** (console). Only the console track added a row.
* **`webui/src/soc/sources/sections/`** (severity `OtherSections.tsx`, console `fields.tsx`):
  different files, and `src/soc/sources` passes in the strict suite.

After the merges the generators ran from the round worktree:

| Generator | Result | Commit |
|---|---|---|
| `scripts/build_app_knowledge.py` | 13 chunks added and 18 changed, 1,562 chunks (1,549 on wave 3); `--check` current | `b3afd4da` |
| `npm run gen:console-map` | no change | none |
| `npm run gen:types` (the generator `check:types` names) | no change, 358 paths | none |
| `scripts/build_release_notes.py --check` | current, newest update `0.2.2.2026-12` | none |

The generator ran again after the seam fix in `a82d9b16` and changed nothing: `docs/USAGE.md` is
outside the Help Center, and the two API reference rows it changed are not in the corpus.

## 5. Seams fixed on the merged tree

Two seams, each in its own commit with a test that fails before it.

* **`a82d9b16`, the pages the docs track owns say what the severity API does** (NP-2's two
  leftovers, which the severity track handed to the merge step, and NEW-2). The API reference's
  parse preview row now names each event's `level`, the band Logs and Case Manager show; the usage
  guide's ladder advice is for "any source without severity values", says "Declare it whenever
  such a source does not rate severity on 0 to 100", and says a source with severity values takes
  no ladder maximum, with the refusal and a link to Severity values; the 422 row says a change is
  refused only "and it would still hold both", and that clearing either one is accepted. New
  `backend/tests/test_round21_int_seams.py` reads each page against the code (the preview's
  `level`, the refusal code, and the refusal function accepting both clears): 3 failed with the two
  pages at their merged copy, 3 passed after; with the docs, release-version, upsert and preview
  tests, 193 passed.
* **`89b8aeba`, the Runbooks settings axe case waits for its lazy rows.** The first `npm run
  test:strict` on the merged head (`a82d9b16`, run beside the backend suite) passed every case and
  failed the zero stderr rule: six React warnings ("A suspended resource finished loading inside a
  test, but the event was not wrapped in act") in `pages/settings/__tests__/runbooks.test.tsx`, the
  case that runs axe. How a runbook is chosen is its own lazy chunk (RBS, `runbooks-selection`);
  the case ran axe while the chunk was still pending, so under load it landed during axe's wait,
  outside act, and axe read the hidden loading frame instead of the rows. The case now waits for
  the frame to go inside Testing Library's async wrapper, where React's act environment is off,
  before it reads the text and runs axe. A probe asserting the frame is gone when axe runs fails on
  the old case and passes on the new one. The warning did not recur in isolation (six runs under
  three busy cores, and module delays of 5 to 1,200 ms), so the second full strict run is the
  evidence: zero stderr.

The console track's own full strict run (in `int/console/strict.log`, 973 files at the time) once
showed a different load-only act warning, from a Radix select in
`pages/casedetail/reads/__tests__/InvestigationReads.test.tsx`. It did not appear in either full run
on the merged head; it is recorded in section 8.

## 6. Gates on the merged head

Every gate below ran on `89b8aeba`, the merged head; this note's commit after it changes no code.
The stamped build and the second strict run were made on `89b8aeba` itself. Lint, the design gates,
`check:types` and `docs:check` first ran on `a82d9b16` and were run again on `89b8aeba`, since its
one Console test is a file eslint reads; both runs passed with the same figures. A first full
backend run on `a82d9b16`, beside the Console build and the first strict run, stopped at 89 percent
when the session was interrupted, with nothing failed or errored up to that point; the full suite
then ran again on `89b8aeba`, beside the shorter checks in this table but not the build or a strict
run.

| Gate | Result |
|---|---|
| Backend, `pytest -q` with the proxy and AWS variables unset | 18,857 collected: 18,815 passed, 42 skipped, 0 failed, 0 errors, exit 0 (05:12 to 05:56 UTC); 114 more collected than wave 3's 18,743, with the same 42 skips. The project's `addopts` already holds `-q`, so the run was `-qq` and printed no counts line: the figures are counted from its progress lines and the total matches `--collect-only` |
| Runbook selection gate (`test_runbook_selection_gate.py`, the ten `test_round21_selection_*` files and `test_runbook_selection_verdict_pressure.py`) | 12 files, 707 passed, as on wave 3 |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9) |
| Rollback lane unit tests (`python -m unittest scripts.test_rollback_lane` from the root) | 64 passed with the backend interpreter, which CI matches by installing `backend/requirements.txt` first; the system `python3` has no `pydantic`, so three cases error there and 21 skip, as before |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `89b8aebaebb15f7e0d5c37649657f5e9ce3ae63a`, `2026-12-24T04:54:17Z`) | clean, 3,907 modules, no warnings |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` (stamped build in place) | 1,078 files, 12,950 passed, 1 skipped, 0 failed, nothing on stderr (the first run, before `89b8aeba`, had the same counts and failed the stderr rule) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check` | current, 1,562 chunks; one breadcrumb warning (the chat **Log reads** row in the known limitations resolves only to `settings:chat_agent`), which the base `dfbcd6bf` prints too |
| `build_release_notes.py --check` | current, 4 releases, newest update `0.2.2.2026-12` (REC replaces the placeholder) |
| `build_key_guides.py --check` | current, 12 ready guides, 2 held, 30 drawings |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| Dash check on every line added since `dfbcd6bf` (and since `f408c29e`), images left out | 0 em or en dashes |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

Not run here: the PostgreSQL acceptance lane, the rollback lane's scenarios, the image builds, the
browser checks on the merged tree (the tracks and their verifiers ran theirs on their branches:
the chat tour, the bell, the open row, the source page and the Settings cards in the seeded Demo at
1440 and 390 in both themes) and the idle-machine timings. CI is the binding evidence for the
first three.

## 7. Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,261 B** on `89b8aeba`, 8,725 B inside
the 318,986 B budget and under the 400,000 B ceiling, 41 B more than wave 3's 310,220 B. All 41 B
are the console track's W22 Notifications popover fix (each job bar named like its status, the
popover title an h2), inside W22's 96 B; the ingest, severity and docs tracks and the two seam
fixes add nothing to the entry. The first build, on `a82d9b16`, reported the same 310.18 kB entry
from Vite with a stamp of the same length. The row is in
`ENTRY-LEDGER.md`.

## 8. Open items for REC

### Left open by a verifier

* **NEW-1 (severity, minor, Console).** In `webui/src/soc/sources/sections/OtherSections.tsx`, the
  held-both state of the Severity section is latched for the section's life and survives a save
  (`SourcePage` does not remount `ConfigurationTab`). After the held ladder is cleared, the empty
  field still reads "Remove them to set one", and any value typed after that is labelled "An
  earlier version saved this ladder maximum beside the severity values", though the person just
  typed it; saving it is refused with `422 source_severity_map_invalid`. The verifier's fix: keep
  the ladder value seen at mount, show the held sentence only while the draft equals it, say a
  source with severity values takes no ladder maximum for any other value, and say an empty field
  is as it should be; add a clear-then-type Vitest. Not fixed here (outside a merge seam); a fix
  before release or a known limitation needs a ruling.
* **NP-1's repair on load.** A source an earlier build, or 0.2.0 after a rollback, saved with both
  severity values and a ladder maximum keeps reading Critical until someone clears either one; no
  repair on load (in `config.py` or `ocsf/ecs.py`) drops the ladder while a usable map is present.
  Recorded in `SRC/AS-BUILT.md` section 8 and `docs/sources/feeds-mapping.md`.

### Known limitations to add or widen (`docs/releases/known-limitations.md`, Version 0.2.2)

* A pushed event or a mapped severity value never reads Informational in this release: the lowest
  it reads is Low (I1; the pages say so; storing the projected magnitude is S20).
* A source saved with both severity values and a ladder maximum by an earlier build reads Critical
  until a save clears one; other saves, toggles and the preview leave it as it is (NP-1).
* With a ladder maximum of 10, CEF 7 and 8, High on the CEF scale, read Critical; the Check Point
  preset reads its numbers by the CEF scale's names, so 9 and 10, Very-High on that scale, read
  Critical (REC-1, NP-3; `docs/sources/feeds-mapping.md`, `docs/sources/presets.md`).
* On a data stream, polling and C24 count an ignored feed's carve-out, because feeds are matched
  against the backing index's own name; widen the existing limitation "A row's role comes from its
  feed's index pattern" to say so (V-INGEST-3; `docs/sources/pull.md` links to it).
* The source page's held-back row is drawn only when the poll counted more than 0, so the overflow
  case (0 counted, `at_least` set) shows nothing there, while C24 says some may be held (ingest
  track observation).
* Rules is the only way a runbook is chosen (RBS AS-BUILT section 39, I4's strings in the list of
  copy to change when a method ships).

### ROADMAP

* S20: store a push event's projected magnitude, so a mapped value can read Informational (I1).
* The repair on load for a source holding both (NP-1), unless NEW-1's ruling takes it.
* From wave 3, unchanged: the `suricata` rule id on the scanning runbook, the G1 exemption question
  and a further independent holdout before any method other than Rules ships.

### Records

* Index the research folder's README (I10): SIGNOFF, WAVE1 to WAVE3, W3FIX, this note, the entry
  ledger and the package folders.
* Copy the ingest, docs and console second verifiers' verdicts from the workflow record (section 3).
* Two load-only act warnings in the strict suite: the Runbooks settings axe case (fixed in
  `89b8aeba`) and the Radix select in `InvestigationReads.test.tsx` (seen once on the console track,
  not on the merged head). CI runs the same zero stderr rule.
* Not run in INT: the PostgreSQL lane, the rollback scenarios, the image builds and browser checks
  on the merged head.

## 9. Lanes

SIGNOFF W23 asks INT to run what wave 3 did not. These lanes ran on 2026-12-24 between 06:00 and
06:13 UTC on the merged tree at `4fca531d`, which differs from the gated head `89b8aeba` only in
this note and the ledger row. They used the backend interpreter (Python 3.11.18, `pip check`
clean; it holds `requirements-dev.txt`, a superset of the production set the boot step installs)
with the proxy and AWS variables unset. No lane exposed a defect, so this section changes no code.
For the PostgreSQL lane and the rollback scenarios it replaces the "not run" notes in sections 6
and 8; the image builds, the browser checks on the merged tree and the idle-machine timings are
still not run here.

### PostgreSQL and Redis acceptance (`postgres-redis`)

* **Server.** PostgreSQL 16.15 (the Ubuntu `16.15-0ubuntu0.24.04.1` binaries in
  `/usr/lib/postgresql/16/bin`): a scratch cluster made with `initdb` in the round's scratch
  folder, started with `pg_ctl` on `127.0.0.1:55432`, with the job's role `tlsoc` (superuser, the
  job's password, SCRAM) and database `tlsoc`, and stopped with `pg_ctl stop -m fast` afterwards.
  The sandbox runs as root and PostgreSQL refuses root, so the server ran as a mapped unprivileged
  user (`unshare --user --map-user=1000`); nothing outside the scratch folder changed.
* **pgvector** is absent and cannot be built here: there is no `vector.control` and there are no
  server headers (`/usr/include/postgresql/16/server`), so `CREATE EXTENSION vector` answers
  `extension "vector" is not available`. CI's `pgvector/pgvector:pg16` service image has it.
* **Redis** 7.0.15 (`/usr/bin/redis-server`) on `127.0.0.1:56379` with no persistence, stopped
  afterwards.

| Step | Result |
|---|---|
| Boot and verify (`STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off) | `/api/health/ready` answered exactly the job's document, `{"status": "ready", "ready": true, "version": "0.2.2", "store_type": "PostgresStateStore", "checks": {"state_store": true}}`. The readiness sentinel count is 1 and Redis answers `PING`. The step's last assertion, a pgvector extension count of 1, reads 0 here and fails for that reason alone; the backend logged it as one warning ("RAG uses JSON cosine") and served |
| The job's five modules with `POSTGRES_TEST_DB_URL`, `-q -rs` and `--junit-xml` | 31 tests: 29 passed, 2 failed, 0 skipped, 0 errors, in 16 s. By module: `test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1 and `test_postgres_case_json_casts` 4 (FIX A1) |
| The job's report check | every module executed and nothing skipped; the check fails on the two failures. With those two deselected the same check passes: 29 tests, 0 skipped, 0 failures |

Both failures assert that the extension is installed:
`test_pgvector_ranking_matches_the_matrix_and_python_paths` (`pgvector_probed(pg_engine) is True`
reads False) and `test_without_numpy_postgresql_ranks_in_the_database` (`store._pg_native is True`
reads False). Two more vector tests pass here without reaching the database ranking query, so on
this server they prove less than they claim: `test_a_float_near_tie_never_hides_the_best_chunk_on_any_path`
(with no extension its database arm ranks with the in-process matrix) and
`test_pgvector_ranking_still_refuses_another_embedding_space` (each refusal comes from the dimension
read before the `<=>` query). Those four need pgvector, and CI is the evidence for them.
`test_a_store_without_pgvector_on_postgresql_ranks_in_process` is meant to run without it and
passed.

### Verdict stability gate (`verdict-stability`)

The job's command, `python -m pytest -q -rs tests/test_verdict_stability_gate.py` from `backend`:
7 passed, 0 skipped, in 8 s.

### Rollback lane (`rollback-lane`)

* **Unit tests**, `python -m unittest scripts.test_rollback_lane -v` from the root: 64 ran, OK,
  none skipped.
* **Both scenarios**, the job's command (`scripts/rollback_lane.py --database-url ... --work-dir
  ...`, no rehearsal flag) against the cluster above: passed in 42 s with 74 ok lines, 37 for each
  scenario. `backend/requirements.txt` is the same at the pin and at this head, so the previous
  release ran on the same interpreter, as it does in CI. The lane dropped its scratch databases.
* **Pinned v0.2.0** (`57eab676`): 0.2.0 booted healthy on 0.2.2's data, with the corpus served
  and the settings intact, and tolerated and kept the synthetic future data. Its saves dropped the
  Round 19 case fields (`member_count` reads the retained 5, origin role and routing read not
  recorded) and the Round 21 selection facts (the selection read says not recorded). The
  `pattern:` rule, which 0.2.0 compares as a literal, reads back as written and gives the case the
  runbook again. `runbooks.selection.min_score`, the `events_routing` choices, the
  9,000-character guidance limit, the Teams channel's `adaptive_card` format, the daily event
  review's report, its `hunt_run` job row and its 21-day plan history all survived, and the
  source test report reads back unchanged. These are the readings W3FIX recorded on its branch.
* **Self-forward** (this checkout as the previous release, on synthetic future data): passed,
  with every field kept, the selection facts and the Round 19 case fields among them.

### Other offline lanes that Round 21 touched

| Lane | What ran | Result |
|---|---|---|
| Hunt evaluation gate | the job's script with `HUNT_CANARY_SEEDS=50` and `HUNT_REQUIRE_LOGS_LANE=1`: the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 3 min 34 s |
| Deploy and updater contracts | the invalid `DEMO_MODE` start; `docker compose config` on the standalone file (quiet, JSON with the `jq` check, the service list); `python -m unittest discover -s updater/tests -v` with pydantic 2.6.4 and httpx 0.27.0; `py_compile` of the updater, `build_upgrade_plan.py` and `compose_lifecycle_guard.py` | exit 2 with the expected message; the file is valid, the backend does not depend on the updater and the five services match; 109 tests OK, none skipped; compiles clean |
| Workflow and shell contracts | `check_ci_contract.py` and its unit tests with the pinned PyYAML 6.0.2; ShellCheck 0.10.0 (the job's checksum verified) under actionlint v1.7.7, built with Go 1.24.7 where the job pins 1.23.6; `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; actionlint reports nothing; 4 scripts, 0 failed |
| Python static correctness | ruff 0.12.5, the job's pin, `--select E9,F63,F7,F82` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts` | all checks passed; its 12 warnings name an `E704` code in `noqa` comments of `backend/tests/test_round15_wp4_es_mapping.py`, which Round 21 does not touch |
| Repository and version contracts | `check_version.py` with `TLSOC_RELEASE_CHANNEL=testing` | consistent, app 0.2.2, docs 0.2 |
| Help Center and docs | with the pinned MkDocs toolchain: `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `build_key_guides.py --check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,562 chunks, with five breadcrumb warnings that `89b8aeba` prints too (section 6 names one of them); 4 releases, newest update `0.2.2.2026-12`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1) on a `git archive` of `HEAD`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable on port 1, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run here: Bootstrap portability needs macOS Bash 3.2, which this sandbox lacks, and Round 21
does not touch `scripts/bootstrap-updater.sh` or its test; the release image builds need the
container registries. The backend suite, Vitest, lint, the design gates, the type drift check and
the Web UI build ran on `89b8aeba` (section 6), and `4fca531d` changes no code.

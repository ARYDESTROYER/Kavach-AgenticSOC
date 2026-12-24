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

## 10. Browser

These checks ran on 2026-12-24 between 06:18 and 07:30 UTC on the merged tree at `a20b149a` (the
lanes records head, whose code is `89b8aeba`'s) and, after the one fix they led to (`3d125c18`,
below), again on `3d125c18` for everything the fix touches. They replace the "not run here" notes
for the browser checks and the idle-machine timings in sections 6, 8 and 9.

* **Machine.** Four CPUs and 15 GB, no other agent running: before the timing half the load
  average read 0.06 to 0.33 and the only processes besides this session were the ones it started.
* **Build.** `vite build` stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the
  40-character commit, an ISO time) into a scratch folder: 3,907 modules, no warnings, entry chunk
  **310,261 B** on `a20b149a` and on `3d125c18` (section 7's figure).
* **Demo.** A seeded Demo started from the round worktree (backend on 18751, its own development
  server on 15751, unused), the build served by `vite preview` on 16751 against that backend,
  signed in as the seeded Admin. The tours pass writes tour keys and consumes offers, so a fresh
  Demo was started before the timing half. Every process was stopped afterwards.

### 10.1 Accessibility and reduced motion

The Round 19 `measure-smoothness.mjs` with `--axe --reduced-motion --no-timing`, both themes:
**axe 0 violations on 34 pages and 12 overlays in each theme; reduced motion 0 non-identity
samples and 0 CSS transform animations on 34 pages and 3 overlays in each theme.** After the fix,
Chat and the overlays again read 0 and 0 in both themes.

### 10.2 Tours

`TOUR/measure-tours.mjs`, both themes at 1440 by 900 and 390 by 844: **28 runs, 144 steps, 0
failures** (axe 0 inside every step, every ring on its anchor with no edge covered, no step over
its target or the top bar, no layout shift from the tour, focus on every step title, every run
ended on Done). Wave 3 read 140 steps; the four more are the chat tour's **This conversation**
step (V-CON-1). Steps per run at 1440 and 390: Console 6 and 4, Triage a case 6 and 6, chat 6 and
6, Logs 5 and 4, Sources 5 and 4, Runbooks 5 and 5, Hunts 5 and 5. The extras pass: Alt+2 and `]`
from a triage step (the step stays), Escape in the chat composer (the step stays), reduced motion
(no animation, transitions at the 0.000001 s rule), forced colours on the Console and triage tours
(12 steps, no failure), 320 by 256 and 1280 by 450 (the step in view), the offer on Overview with
Alt+T, and no offer on Chat at 390. After the fix the chat tour ran again: 4 runs, 24 steps, 0
failures, with the Escape and phone offer extras passing.

Outside the tour axe listed one finding twice (light and dark, 1440, Triage a case step 6, **Facts
and questions**): `region` on `:root`. A probe found its node: the Diversity risk factor's Explain
hover card, `data-state="closed"`, in its closing animation. The pointer rests where step 5's Next
was until the script moves it onto the step, and the card that moves away uncovers the factor, so
its hover line opens and is still closing when axe runs. TOUR's own pass recorded the same finding
(`TOUR/MEASURE.md`). It is not a tour defect and not budgeted, but it shows a page fact: an Explain
hover line is portalled outside the page's landmarks, so any open one reads as axe's best-practice
`region` rule (the Explain kit is Round 16's, not this round's). Section 10.7 hands it on.

### 10.3 Key guides

`KGD/check-guides.mjs`, both themes: **22 of 22 checks pass.** The one failed load is the Demo
Elasticsearch source's `GET /api/sources/demo-elastic/test` (`404`, the source has never been
tested), which the check expects. With `--cls` (each touched page loaded cold three times per theme
at 1440 by 900): worst **0.022** against 0.05 (Settings, Integrations, Enrichment); the source's
Configuration tab, Secret keys and Alerting and notifications read 0.000.

### 10.4 Loading language

`UIL/measure-loading.mjs`, every API response held 1,400 ms and every lazy chunk 700 ms, 33 pages
with the source page opened by its address (`source_page`), both themes at 1440 by 900 and 390 by
844. Each cell is marks / words / page loaders / first-load CLS; budgets: marks at most 1, words at
most 2, only the page's own route fallback, CLS at most 0.05.

| Page | 1440 light | 1440 dark | 390 light | 390 dark |
|---|---|---|---|---|
| overview | 1 / 1 / overview / 0.000 | 1 / 1 / overview / 0.000 | 1 / 1 / overview / 0.027 | 1 / 1 / overview / 0.027 |
| dashboards | 1 / 1 / dashboards / 0.018 | 1 / 1 / dashboards / 0.018 | 1 / 1 / dashboards / 0.000 | 1 / 1 / dashboards / 0.000 |
| standup | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| cases | 1 / 2 / cases / 0.000 | 1 / 2 / cases / 0.000 | 1 / 2 / cases / 0.000 | 1 / 2 / cases / 0.000 |
| case_manager | 1 / 1 / case_manager / 0.039 | 1 / 1 / case_manager / 0.039 | 1 / 1 / case_manager / 0.002 | 1 / 1 / case_manager / 0.001 |
| campaigns | 1 / 2 / none / 0.000 | 1 / 2 / none / 0.000 | 1 / 2 / none / 0.000 | 1 / 2 / none / 0.000 |
| logs | 1 / 1 / logs / 0.028 | 1 / 1 / logs / 0.028 | 1 / 1 / logs / 0.025 | 1 / 1 / logs / 0.025 |
| chat | 1 / 1 / chat / 0.001 | 1 / 1 / chat / 0.001 | 1 / 1 / chat / 0.248 | 1 / 1 / chat / 0.244 |
| investigate | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| reports | 1 / 1 / reports / 0.000 | 1 / 1 / reports / 0.000 | 1 / 1 / reports / 0.000 | 1 / 1 / reports / 0.000 |
| hunts | 1 / 1 / hunts / 0.000 | 1 / 1 / hunts / 0.000 | 1 / 1 / hunts / 0.000 | 1 / 1 / hunts / 0.000 |
| approvals | 1 / 1 / approvals / 0.001 | 1 / 1 / approvals / 0.001 | 1 / 1 / approvals / 0.023 | 1 / 1 / approvals / 0.023 |
| knowledge | 1 / 1 / knowledge / 0.000 | 1 / 1 / knowledge / 0.000 | 1 / 1 / knowledge / 0.000 | 1 / 1 / knowledge / 0.000 |
| runbooks | 1 / 1 / none / 0.007 | 1 / 1 / none / 0.007 | 1 / 1 / none / 0.038 | 1 / 1 / none / 0.038 |
| memory | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| personas | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| metrics | 1 / 1 / metrics / 0.000 | 1 / 1 / metrics / 0.000 | 1 / 1 / metrics / 0.016 | 1 / 1 / metrics / 0.016 |
| team | 1 / 1 / team / 0.000 | 1 / 1 / team / 0.000 | 1 / 1 / team / 0.003 | 1 / 1 / team / 0.003 |
| effectiveness | 1 / 1 / none / 0.013 | 1 / 1 / none / 0.013 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| cost | 1 / 1 / none / 0.001 | 1 / 1 / none / 0.001 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| models | 1 / 1 / models / 0.000 | 1 / 1 / models / 0.000 | 1 / 1 / models / 0.000 | 1 / 1 / models / 0.000 |
| baseline | 1 / 1 / baseline / 0.000 | 1 / 1 / baseline / 0.000 | 1 / 1 / baseline / 0.000 | 1 / 1 / baseline / 0.000 |
| batchjobs | 1 / 1 / batchjobs / 0.000 | 1 / 1 / batchjobs / 0.000 | 1 / 1 / batchjobs / 0.000 | 1 / 1 / batchjobs / 0.000 |
| inbox | 1 / 1 / inbox / 0.000 | 1 / 1 / inbox / 0.000 | 1 / 1 / inbox / 0.000 | 1 / 1 / inbox / 0.000 |
| whats_new | 0 / 0 / none / 0.000 | 0 / 0 / none / 0.000 | 0 / 0 / none / 0.000 | 0 / 0 / none / 0.000 |
| sources | 1 / 2 / sources / 0.004 | 1 / 2 / sources / 0.004 | 1 / 1 / sources / 0.000 | 1 / 1 / sources / 0.000 |
| source_page | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| audit | 1 / 1 / audit / 0.002 | 1 / 1 / audit / 0.002 | 1 / 1 / audit / 0.007 | 1 / 1 / audit / 0.007 |
| tuning | 1 / 1 / tuning / 0.010 | 1 / 1 / tuning / 0.010 | 1 / 1 / tuning / 0.016 | 1 / 1 / tuning / 0.016 |
| settings | 1 / 1 / settings / 0.000 | 1 / 1 / settings / 0.000 | 1 / 1 / settings / 0.009 | 1 / 1 / settings / 0.009 |
| users | 1 / 1 / none / 0.001 | 1 / 1 / none / 0.001 | 1 / 1 / none / 0.001 | 1 / 1 / none / 0.001 |
| roles | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| account | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |

At 1440 every budget passes in both themes (worst CLS 0.039, Case Manager). At 390 every budget
passes except **Chat: CLS 0.248 (light) and 0.244 (dark) against 0.05**, the reading UIL handed on
(`UIL/AS-BUILT.md`, "Chat at phone width"). No page shows a chained loader and none more than one
moving mark; `source_page` reads 1 / 1 / none / 0.000 at both sizes (its route chunk is already
loaded when the script opens it, so no route fallback is drawn).

**The Chat fix (`3d125c18`).** UIL's note put the shift down to a reserved box shorter than the
cards. A probe at 390 by 844 with every API response held 1,400 ms found otherwise: the reserve and
the cards are both 336 px, but for about 0.4 s while the conversation list is unread
(`readPending`) the stack is waiting and its body drew no grid box at all, because `StartBody`
rendered the reserve only while the cards' read was loading. The bottom anchored docked start drew
the greeting 376 px low, then lifted it to its place when the read started (the shift's source:
the head's box from y 546 to 170). The body now lays out the unseen reserve while waiting too, and
the capability line keeps its two lines then (`reserveCatchUp`), as UIL 7.2 describes for
`readPending` ("laid out but unseen"). The new
`webui/src/soc/chat/starters/__tests__/start-reserve.read-pending.test.tsx` fails on the old code
(no reserve while the list is unread) and passes after; the chat folder's 173 files (2,549 tests),
`tsc --noEmit`, eslint on the three files and the three copy guards pass. On the rebuilt Console
Chat reads **0.002 and 0.002 at 390** and 0.001 and 0.001 at 1440, with 1 mark, 1 word and only its
own route fallback; the probe shows the head at its final place from its first frame.

### 10.5 Timing on the idle machine

The Round 19 `measure-smoothness.mjs` with `--runs 5`, both themes, 1x CPU, the Demo column
(medians of five runs; each cell light / dark; INP only where the script interacts):

| Page | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP |
|---|---|---|---|---|---|---|---|
| overview | 358 / 285 | 83 / 54 | 140 / 130 | 0.000 / 0.000 | 63 / 0 | 13 / 0 |  |
| dashboards | 124 / 110 | 36 / 34 | 42 / 37 | 0.000 / 0.018 | 0 / 0 | 0 / 0 |  |
| standup | 246 / 247 | 62 / 63 | 68 / 75 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| cases | 287 / 211 | 104 / 88 | 126 / 110 | 0.000 / 0.000 | 77 / 59 | 27 / 9 | 88 / 88 |
| case_manager | 219 / 203 | 61 / 57 | 141 / 165 | 0.023 / 0.023 | 0 / 0 | 0 / 0 | 64 / 56 |
| campaigns | 166 / 124 | 49 / 46 | 52 / 50 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| logs | 288 / 294 | 43 / 45 | 110 / 96 | 0.000 / 0.000 | 0 / 0 | 0 / 0 | 112 / 104 |
| chat | 206 / 173 | 49 / 49 | 52 / 53 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| investigate | 149 / 160 | 35 / 35 | 38 / 37 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| reports | 160 / 144 | 42 / 48 | 45 / 51 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| hunts | 174 / 165 | 41 / 40 | 52 / 52 | 0.000 / 0.000 | 0 / 0 | 0 / 0 | 40 / 40 |
| approvals | 139 / 134 | 34 / 36 | 37 / 38 | 0.001 / 0.001 | 0 / 0 | 0 / 0 |  |
| knowledge | 221 / 203 | 66 / 72 | 80 / 96 | 0.000 / 0.000 | 68 / 65 | 18 / 15 |  |
| runbooks | 205 / 230 | 45 / 47 | 76 / 67 | 0.012 / 0.007 | 0 / 0 | 0 / 0 |  |
| memory | 124 / 155 | 35 / 35 | 40 / 38 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| personas | 144 / 126 | 32 / 34 | 36 / 37 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| metrics | 180 / 178 | 52 / 50 | 67 / 66 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| team | 133 / 128 | 46 / 34 | 50 / 37 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| effectiveness | 214 / 194 | 43 / 40 | 49 / 45 | 0.002 / 0.002 | 0 / 0 | 0 / 0 |  |
| cost | 147 / 170 | 52 / 40 | 56 / 51 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| models | 182 / 157 | 47 / 44 | 57 / 48 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| baseline | 134 / 116 | 33 / 33 | 37 / 36 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| jobs | 147 / 121 | 43 / 35 | 46 / 38 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| inbox | 137 / 153 | 33 / 35 | 37 / 38 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| whats_new | 92 / 96 | 32 / 33 | 35 / 42 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| sources | 226 / 185 | 53 / 48 | 66 / 58 | 0.004 / 0.004 | 0 / 0 | 0 / 0 |  |
| audit | 184 / 152 | 52 / 51 | 69 / 68 | 0.001 / 0.001 | 0 / 0 | 0 / 0 |  |
| tuning | 220 / 174 | 42 / 46 | 52 / 51 | 0.010 / 0.010 | 0 / 0 | 0 / 0 |  |
| settings | 155 / 132 | 34 / 33 | 41 / 41 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| settings_rules | 161 / 159 | 40 / 31 | 48 / 37 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| users | 169 / 156 | 40 / 39 | 44 / 42 | 0.001 / 0.001 | 0 / 0 | 0 / 0 |  |
| roles | 188 / 174 | 41 / 43 | 46 / 48 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| docs | 77 / 79 | 34 / 34 | 37 / 37 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| account | 198 / 214 | 69 / 70 | 74 / 74 | 0.000 / 0.000 | 64 / 55 | 14 / 5 |  |

**One budget reads over: Cases, light, route header 104 ms against the UIX budget of 100.** Three
repeats of the Cases page, light, five runs each, read 90, 84 and 83 ms (cold ready 237, 238 and
212 ms; route ready 105, 100 and 105 ms), so it sits at the budget's edge rather than over it.
Every other UIX budget and every "every page" budget passes: Overview's cold ready reads 358 and
285 against 500, Cases' INP 88 against 120, Logs' INP 112 and 104 against 200 (its owner's
budget), Case Manager's CLS 0.023 against its 0.1. After the fix Chat reads cold 244 and 196 ms,
route header 48 and 47 ms, route ready 54 and 53 ms, CLS 0.

The scale column (`--scale`: 2,000 cases cloned from the Demo's with seed 19 and 500 audit rows a
page, through request interception), on the five pages it changes, both themes:

| Page | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP |
|---|---|---|---|---|---|---|---|
| overview | 423 / 416 | 58 / 58 | 142 / 129 | 0.000 / 0.000 | 53 / 0 | 3 / 0 |  |
| standup | 337 / 348 | 64 / 63 | 70 / 70 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |  |
| cases | 314 / 312 | 84 / 81 | 117 / 115 | 0.000 / 0.000 | 74 / 78 | 24 / 28 | 80 / 88 |
| case_manager | 337 / 330 | 81 / 81 | 142 / 144 | 0.023 / 0.023 | 0 / 0 | 0 / 0 | 56 / 56 |
| audit | 233 / 233 | 65 / 63 | 110 / 128 | 0.001 / 0.001 | 0 / 0 | 0 / 0 | 80 / 72 |

Every scale reading is inside its budget on this machine: the cold loads 233 to 423 ms (400, and
500 for Overview; Case Manager's owner budget 600), Cases' INP 80 and 88 against 120. On the
Round 20 release tree the 0.2.1 known limitations recorded 452 to 655 ms for the scale cold loads
of Overview, Standup, Cases, Investigate and Audit and 587 to 683 ms for Case Manager's, on a
machine where the Round 19 build read about the same or slower in the same hour.

### 10.6 Runbook selection timings (RBS D-20)

D-20 asks for the selection timings again on an idle machine (`RBS/AS-BUILT.md`; SPEC 11's design
target: B, C and D's code path at most 4 ms at the 95th percentile per case on a 212-runbook
catalogue with the document cache warm; the case Compare under 10 ms; a 500-case match preview
under one method at most 2.5 s; Settings Compare over 500 cases and four methods at most 3 s). A
scratch script reused the CI test's catalogue and inputs (`test_round21_selection_perf.py`: the 12
built-ins and 200 synthetic runbooks, 120 inputs, the cache warmed on 10), timing each call in the
process's CPU time and in wall time, three rounds, with the Demo stopped (load 0.06). CPU and wall
time agree within 0.05 ms.

| Measure | p50 (three rounds) | p95 (three rounds) | Target |
|---|---|---|---|
| Every method's code path together (`select_all`, the case Compare) | 6.35, 6.38, 6.36 ms | 6.68, 6.73, 6.68 ms | 4 ms p95 for B, C and D; 10 ms for the case Compare |
| Rules alone (`select`) | 2.41 ms each round | 2.46, 2.47, 2.46 ms | "well under 1 ms" |
| Weighted score alone | 5.80, 5.80, 5.81 ms | 6.03, 6.00, 5.97 ms | 4 ms |
| Similar description alone | 5.74, 5.73, 5.71 ms | 5.90, 5.92, 5.89 ms | 4 ms |
| AI picks alone (its code path) | 6.17, 6.16, 6.14 ms | 6.47, 6.45, 6.40 ms | 4 ms |

| Measure | Three runs | Target |
|---|---|---|
| Settings Compare, 500 cases, four methods (`compare_cases`) | 3.68, 3.64, 3.69 s | 3 s |
| Match preview, 500 cases, Weighted score (`_match_preview_cases`) | 3.27, 3.34, 3.25 s | 2.5 s |

The idle machine roughly halves the busy machine's figures (p50 8.7 to 11.4 ms and p95 12.9 to
13.4 ms per case, Settings Compare 5.6 to 6.4 s), but **the design targets are still missed**:
per case 6.7 ms against 4 ms (an upper bound for B, C and D alone, since `select_all` includes
the Rules match the methods share and B, C and D's own part cannot be timed apart; each method
alone, with its own preparation, reads 5.9 to 6.5 ms), Settings Compare 3.6 to 3.7 s against 3 s
and the match preview 3.3 s against 2.5 s. The case Compare (6.4 ms) meets its 10 ms. The CI
bounds pass: `test_round21_selection_perf.py`, 4 passed in 10 s (one case under 20 ms, 500 cases
and four methods under 10 s, no event loop gap over 100 ms during a 500-case preview, the
cancelled request's slot).

### 10.7 Budgets read over, and what is handed on

| Check | Reading | Budget | Outcome |
|---|---|---|---|
| Chat at 390 by 844, first-load CLS (UIL) | 0.248 light, 0.244 dark | 0.05 | fixed in `3d125c18`: 0.002 and 0.002 |
| Cases, light, route header (smoothness) | 104 ms (full run); 90, 84 and 83 ms on three repeats | 100 ms | at the budget's edge, no change |
| Selection per case, every method's path, p95 (D-20) | 6.68 to 6.73 ms | 4 ms | still over on an idle machine |
| Weighted score alone, p95 (D-20) | 5.97 to 6.03 ms | 4 ms | still over |
| Settings Compare, 500 cases (D-20) | 3.64 to 3.69 s | 3 s | still over |
| Match preview, 500 cases, Weighted score (D-20) | 3.25 to 3.34 s | 2.5 s | still over |

For REC:

* **Known limitations.** The D-20 limitation ("slower than its design target on a busy machine")
  should say the targets are missed on an idle machine too, with the figures above. Rules is the
  only method a person can choose in this release (I4), so the readings a person meets are Settings
  Compare over 500 cases (3.6 to 3.7 s) and a match preview under another method (3.3 s); the per
  case figures matter before any other method ships.
* **The Explain hover line and `region`.** An open Explain hover line sits outside the page's
  landmarks and reads as axe's best-practice `region` rule; no budgeted check opens one. A known
  limitation or a ROADMAP item (for example a landmark or a role on the hover card's content) needs
  a ruling; it predates Round 21.
* **UIL's record.** `UIL/AS-BUILT.md`'s "Chat at phone width" note is superseded by section 10.4:
  the cause was the missing reserve while the list was unread, fixed in `3d125c18`.
* **Entry ledger.** `3d125c18` adds 0 B to the entry (310,261 B, the row in `ENTRY-LEDGER.md`).
* **Not run here**: the image builds (the registries are blocked). Everything else W23 lists has
  now run on the merged tree.

## 11. Rulings I11 to I13

SIGNOFF I11 to I13 sent what the integration left open to two tracks: the severity section and a
source holding both severity values and a ladder maximum (I11, I12), and the runbook selection
timings (I13, RBS D-20). This section records the tracks, their verifiers, the merge on
`08248fa4`, the gates on the merged head and what REC still has. It ran on 2026-12-24 between
10:30 and 13:10 UTC.

### 11.1 The two tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| perf | I13 (RBS D-20) | `r21/p2-perf`, `9cb7290b` | `f5582c4a` freeze every selection output in a pinned digest before the performance work; `3a4f3f3c` compile each runbook once and decide Rules without building explanations; `d555ffb3` test the compiled runbook caches and commit the D-20 measuring script; `ba014fd9` let the matcher's purity guard admit weakref; `be0c8691` and `966a459b` the RBS as-built note; `964700a1` PERF-V2, read a definition's list again when it is edited in place; `2da68502` PERF-V1, share a compiled runbook between definitions of the same content; `9cb7290b` the second round in the RBS as-built note |
| sev | I11 (NEW-1), I12 (NP-1) | `r21/p2-sev`, `4d0bbb67` | `992d2331` a source holding severity values ignores its ladder maximum; `dd18d41d` the Severity section reads the stored source on every render; `46a411ec` the feeds page says a source holding both reads by its severity values; `55de3bd0` SRC as-built note and the corrected section 8 limitation; `f2e1686e` NEW-SEV-1, the parse preview reads a saved source with the draft's config; `9ceecced` NEW-SEV-2, the Severity section reads the saved source until the list reload lands; `4d0bbb67` the SRC as-built note on both follow-ups |

* **perf.** `runbook_match.DefinitionCache` holds each runbook's compiled Applies when
  (`CompiledCriteria`) and what Weighted score, Similar description and AI picks read of it
  (`runbook_select._SelectionRunbook`), keyed by the definition object through a weak reference
  and, since PERF-V1, by its content; Rules evaluates in full only the runbooks that match. Every
  output is pinned by `tests/runbook_selection_digest.py` (SHA-256 `8623d544...` over 13,246
  records, computed from `08248fa4` before any engine change) and held by
  `test_round21_selection_identity.py`; `tests/test_round21_selection_cache.py` (26 tests) holds
  the mechanisms; `scripts/measure_runbook_selection.py` is the committed measuring script. The
  record is `RBS/AS-BUILT.md` sections 40 to 43.
* **sev.** `engine/priority.reads_by_severity_values` is true for a receiver type holding a usable
  severity value map, and `declared_severity_scale_max` then returns the default ceiling, so the
  one resolver and its native-ladder half agree: such a source reads by its values wherever a level
  is read, with no rewrite and no repair on load. The parse preview of a saved source reads a copy
  carrying the draft's config. The Severity section reads the stored source (the one the save
  returned, until the list reload lands) and offers **Clear** for a held ladder maximum. The
  record is `SRC/AS-BUILT.md`, "I11 and I12 (2026-12-24)"; the page is
  `docs/sources/feeds-mapping.md`.

### 11.2 The verifiers' verdicts

The step that started this merge received the severity track's two verdicts and the perf track's
work only through its branch and records, and the second severity verdict reached it cut off
inside VSEV2-2. What follows quotes what arrived and names what did not; REC copies the missing
text from the workflow record, as section 3 asks for the earlier tracks.

**Severity, first verifier** (`p2/verify-sev-1/`): I12 and I11 both **fixed**.

* I12: "Stored held-both sources now read by their severity values everywhere, and pull sources
  and receivers without a usable map read exactly as before. I12 is fixed. The one regression it
  introduces is NEW-SEV-1 below." With only the new gate reverted, 43 tests fail.
* I11: "The latch is gone (commit dd18d41d)." and "Fixed in substance, with one minor transient
  (NEW-SEV-2): in the real SourcePage the stored source updates only after the list reload, which
  the test harness does not model."
* New, both minor and both fixed in the second round: **NEW-SEV-1**, "A parse preview by source id
  whose draft removes the severity values from a source holding both now reads the stored ladder
  as ignored, so its levels no longer match what the source reads once that draft is saved"
  (`f2e1686e`); **NEW-SEV-2**, "Between a successful save that clears the held ladder and the
  source list reload, the Severity section still reads the pre-save stored source" (`9ceecced`).
  Each fix has a test that failed before it: `('low', 1) == ('critical', 4)`, and 2 failed and 8
  passed in `SeveritySection.test.tsx`.

**Severity, second verifier** (`p2/verify-sev-2/`, with a real browser at 1440 px on its branch):
I12 and I11 both **fixed**.

* I12: "The stored score is now the band the value names, and every reader of the stored score
  follows it." End to end through `POST /api/ingest` on a held-both Suricata source with a ladder
  of 10: "stored severities were 90/90/90 (all Critical) before and 50/30/10 after", and NEW-SEV-1
  matched what ingest stored for priorities 1 to 4.
* I11: the held, refused, cleared and I1 sentences, Clear and the explicit-null save checked in the
  browser ("80 ms later the field was disabled with the I1 sentence, the same after the reload,
  and the same reopened"); "One minor test-scoping issue and one rare reading mismatch are listed
  as new problems."
* **VSEV2-1** (minor, `SeveritySection.test.tsx`): "The Configuration tab cases' `section()` helper
  never finds the Severity section. It looks up document.getElementById('severity'), but
  SectionShell gives the section the id `source-section-severity`, so the helper quietly falls back
  to document.body." With the fallback made a throw, the three Configuration tab cases fail.
  Confirmed on the merged tree: line 255 reads `document.getElementById('severity') ??
  document.body`, and `SectionShell.tsx` sets `` id={`source-section-${id}`} ``.
* **VSEV2-2** (minor, `OtherSections.tsx`): "The Console decides that a source holds both with
  severityValueMap, which accepts any entry with a finite number. The server's I12 reading and its
  refusal use clean_severity_value_map, which drops keys that fail SEVERITY_MAP_KEY_RE and values
  outside 0 to 1000." The text that arrived stops there ("For a stored map with no usable entry
  beside a ladder, the server applies th"), so its consequence, evidence and fix are not in this
  note. Confirmed on the merged tree: `severityValueMap` filters on `Number.isFinite` only, and
  `clean_severity_value_map` (`connectors/receivers/formats.py`) also drops keys outside
  `SEVERITY_MAP_KEY_RE` and values `_map_value` refuses. Only an earlier build or a direct config
  write can store such a map.

**Perf, first verifier** (`p2/verify-perf-1/`): its words did not reach this step. The track's
record says: "The verifier confirmed the three I13 items (outputs identical, targets met, gates
unchanged) and raised three new problems" (`RBS/AS-BUILT.md` section 43): PERF-V1, a catalogue
decoded again compiled every runbook again where `08248fa4`'s content-keyed cache stayed warm
(fixed in `2da68502`); PERF-V2, a list edited in place kept serving the stale compiled form (fixed
in `964700a1`); PERF-V3, process (below). Its scratch folder holds its differential on both trees,
two outputs of 240,631,476 B each, identical under `cmp`; the pinned digest reproduced under two
seeds (`8623d544...`, 13,246 records); its gate script's output, identical on both trees
(`gates-old.txt`, `gates-new.txt`); and a broad run of 3,169 passed and 1 skipped
(`broad-tests.txt`).

**Perf, second verifier** (`p2/verify-perf-2/`): its verdict did not reach this step. Its scratch
folder shows two differential pairs, `08248fa4` against the track head, each byte-identical under
`cmp` (185,259,490 B over 7,149 records, and 34,526,096 B), its G1 to G11 script printing the same
on both trees (`gates2-old.txt`, `gates2-new.txt`), and a broad run of 2,674 passed and 1 skipped
(`order-run.txt`). On the merged tree the digest test passes, so the outputs are those of
`08248fa4`.

### 11.3 The merge

Each track merged with `git merge --no-ff`, in the order the task sets, one merge commit each:

| Step | Track | Branch head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | perf | `9cb7290b` | `762c00b5` | none |
| 2 | sev | `4d0bbb67` | `c1d13137` | none |

The two tracks touch disjoint files (the perf track the selection engine, its tests,
`tests/test_runbook_model.py`, the measuring script and `RBS/AS-BUILT.md`; the severity track
`engine/priority.py`, `engine/receiver_test.py`, `engine/severity_levels.py`, their tests, the
Severity section, `docs/sources/feeds-mapping.md` and `SRC/AS-BUILT.md`), so no file needed a
second reading. The generators ran from the round worktree after both merges:

| Generator | Result | Commit |
|---|---|---|
| `scripts/build_app_knowledge.py` | 2 chunks changed (`sources/feeds-mapping#severity-values:2` and `:3`, the I12 paragraph), still 1,562 chunks; `--check` current | `0a87e300` |
| `npm run gen:console-map` | no change | none |
| `npm run check:types` (`TLSOC_PYTHON` set to the backend interpreter) | no drift, 358 paths | none |
| `scripts/build_release_notes.py --check` | current, 4 releases, newest update `0.2.2.2026-12` | none |

PERF-V3's process items, as merged:

* **The red intermediate commit.** `3a4f3f3c` fails the matcher's purity guard until `ba014fd9`.
  The merge is `--no-ff` and keeps the track's history; squashing the two would rewrite a branch
  others have read, which the house rules forbid. Both merge parents and the merged head are
  green.
* **D-52** (`weakref` in the purity guard's allowed imports) and **D-56** (the caches stay
  lock-free) are merged as built. Ratifying them, or allowing `threading` and a lock as the track
  describes, is the sign-off's (section 11.8).

No seam needed a code change: section 11.5 explains the two failures and the one strict run that
read over.

### 11.4 Gates on the merged head

Every gate below ran on `0a87e300`, the merged head; this note's commit after it changes no code.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -rfE`, 10:36 to 11:47 UTC) | 18,934 collected: 18,891 passed, 42 skipped, 1 failed, 0 errors, in 4,238 s; 77 more collected than INT's 18,857 (29 in the perf track's two new files, 48 in the severity track's), with the same 42 skips. The failure is `test_round3_wave5_isolation.py::test_stale_nrt_ledger_total_never_erases_current_run_cost` (section 11.5) |
| Backend, the full suite again (12:19 to 13:06 UTC), beside the same suite on a `git archive` copy of `08248fa4` started at the same moment, both with `--durations=60` | merged head: 18,934 collected: 18,892 passed, 42 skipped, 0 failed, 0 errors, in 2,805 s, exit 0. `08248fa4`: 18,857 collected: 18,809 passed, 47 skipped, 1 failed, in 2,882 s; its failure is `test_round21_selection_perf.py::test_compare_500_under_bound` ("compare took 11.67 s" against the CI bound of 10 s), the bound I13 brings the code inside. The copy skips 5 more than the worktree; it is an export, not a checkout |
| The first run's slow stretch alone (101 files, collection indices 15,100 to 17,970, `--durations=30`, 11:49 to 11:55 UTC) | 2,954 collected: 2,953 passed, 1 failed, in 339 s; the failure is `test_rule_filter_feed_fields.py::test_an_index_created_after_the_list_was_read_is_scoped` (section 11.5), and the first run's failing test passed (1.79 s) |
| Runbook selection gate (`test_runbook_selection_gate.py`, the 12 `test_round21_selection_*` files and `test_runbook_selection_verdict_pressure.py`) | 14 files, 736 passed: INT's 707 over 12 files and the 29 tests of the two new files |
| The perf track's named set (the above, `test_runbook_match.py`, `test_runbook_match_preview.py` and `test_runbook_model.py`) | 1,084 passed, as `RBS/AS-BUILT.md` section 43 records |
| The severity track's named set (`test_source_upsert_presets.py`, `test_preset_severity_bands.py`, `test_receiver_checks.py`, `test_parse_preview_presets.py`, `test_round21_int_seams.py`) | 153 passed, as `SRC/AS-BUILT.md` records |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9) |
| Rollback lane unit tests (`python -m unittest scripts.test_rollback_lane` from the root, backend interpreter) | 64 ran, OK |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `0a87e300c3d41d31102477684f49deeb0cd98624`, `2026-12-24T10:41:53Z`) | clean, 3,907 modules, no warnings |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` (stamped build in place) | first run (11:59 to 12:08 UTC): 1,079 files, 12,957 passed, 1 skipped, 0 failed, and the stderr rule failed on four act warnings from `InvestigationReads.test.tsx` (section 11.5); second run (12:08 to 12:19 UTC): the same counts, nothing on stderr, exit 0 |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check` | current, 1,562 chunks, with the five breadcrumb warnings `89b8aeba` prints |
| `build_release_notes.py --check` | current, 4 releases, newest update `0.2.2.2026-12` |
| `build_key_guides.py --check` | current, 12 ready guides, 2 held, 30 drawings |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `08248fa4`, images left out, and on every commit message since `08248fa4` | 0 em or en dashes |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

Not run here: the PostgreSQL lane, the rollback scenarios, the image builds and a browser pass on
the merged head. The severity track's second verifier checked the Severity section in a real
browser on its branch; the perf track changes no Console file; the merge adds 0 B to the entry
(section 11.6).

### 11.5 Failures and readings that are not merge seams

* **The first full run's failure and its 70 minutes.**
  `test_stale_nrt_ledger_total_never_erases_current_run_cost` gives its second investigation
  `caps.timeout_seconds = 1` and a provider whose second investigator call sleeps 5 s, so it passes
  only if the router, the selection and the first priced investigator call finish inside that
  second. In the first run the cap fired first ("exceeded caps.timeout_seconds=1s; capping to human
  (accounted partial cost=0)"), the case kept the stale total and `0.001239 > 0.001239` failed. It
  passed 3 of 3 alone (2.5 s), in the stretch rerun (1.79 s) and in both runs of the pair. The same
  run took 4,238 s against 2,805 s and 2,882 s for the pair: between 80 and 94 percent it crossed
  about 2,650 tests in 30 minutes, much of it with the process idle in its event loop (`py-spy
  dump`: the main thread in `EpollSelector.select` inside a test, the executor threads idle; 3 s of
  CPU in 11 minutes), where the pair crossed the same stretch in about 7 minutes. The pair shows the
  merge is not the cause: the two durations are equal within 77 s, the base's the longer. What held
  the loop idle in that one run was not found.
* **`test_rule_filter_feed_fields.py::test_an_index_created_after_the_list_was_read_is_scoped`**
  (FIX, wave 1) fails in about one run in five of its file, on `08248fa4` as on the merged head: on
  the `git archive` copy of `08248fa4`, 2 of 8 file runs; on the merged head 1 of 3, then 1 of 10
  and 3 of 15. Alone it passes 15 of 15, so it depends on the cases before it in its file. Neither
  track touches the test, `connectors/elastic.py` or `engine/log_explore.py`. Two readings were
  tried in a scratch copy and are not the cause: reading the index list again when it was fetched
  in the same millisecond as the later window end (`fetched <= fresh_after_ms` in
  `log_explore.index_list_with_time`) made the file worse (more of its cases fail), and clearing the
  two process caches keyed on the client's `id()` (`elastic._FIELD_CAPS`,
  `log_explore._INDEX_LISTS`) before each case still failed 2 of 20 runs. Its owner should find the
  shared state; it passed in all three full runs here, where CI runs it.
* **The strict suite's first run** failed the zero stderr rule on four "An update to
  SelectItemText inside a test was not wrapped in act(...)" warnings, all from
  `InvestigationReads.test.tsx`, "lists the reads with their result, kinds, Cited badge and only
  the links the route sent". That case ends with `await axe(container)`, the mechanism `89b8aeba`
  fixed for the Runbooks settings case (section 5): the run selector's Radix `Select` updates its
  item text after the case's last act, and under load the update lands while axe awaits. Section 8
  recorded it once on the console track; this is the second sighting and the first on a merged
  head. Neither track touches the file, and the second strict run had nothing on stderr. A fix at
  the owning case (wait for the select to settle inside Testing Library's async wrapper before axe)
  is for its owner.

### 11.6 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,261 B** on `0a87e300`, the same as
`89b8aeba` and `3d125c18`, 8,725 B inside the 318,986 B budget and under the 400,000 B ceiling. The
perf track changes no Console file; the severity track's Severity section and Configuration tab
changes are in the lazy source page chunk. The row is in `ENTRY-LEDGER.md`.

### 11.7 Runbook selection timings (RBS D-20), before and after

"Before" is section 10.6 (the code of `08248fa4`, idle machine, a scratch script on the CI test's
inputs). "After" is `scripts/measure_runbook_selection.py --rounds 3` on the merged head, run from
`backend` between 11:58 and 11:59 UTC with nothing else running (load average 0.23 before, 0.53
after, on 4 CPUs), the same 212-runbook catalogue and 120 inputs with the caches warmed on 10. CPU
and wall time agree within 0.02 ms on every per case row.

| Measure | Before p50 | Before p95 | After p50 | After p95 | Target |
|---|---|---|---|---|---|
| Every method's code path (`select_all`, the case Compare), per case | 6.35 to 6.38 ms | 6.68 to 6.73 ms | 1.89 to 1.91 ms | 2.25 to 2.29 ms | 4 ms p95 for B, C and D; 10 ms for the case Compare |
| Rules alone (`select`) | 2.41 ms | 2.46 to 2.47 ms | 0.20 ms | 0.24 ms | well under 1 ms |
| Weighted score alone | 5.80 to 5.81 ms | 5.97 to 6.03 ms | 1.55 ms | 1.81 to 1.82 ms | 4 ms p95 |
| Similar description alone | 5.71 to 5.74 ms | 5.89 to 5.92 ms | 1.51 to 1.52 ms | 1.73 to 1.77 ms | 4 ms p95 |
| AI picks alone (its code path) | 6.14 to 6.17 ms | 6.40 to 6.47 ms | 1.90 to 1.91 ms | 2.27 to 2.30 ms | 4 ms p95 |

| Measure | Before (three runs) | After (three runs) | Target |
|---|---|---|---|
| Settings Compare, 500 cases, four methods (`compare_cases`) | 3.64 to 3.69 s | 1.41 to 1.54 s | 3 s |
| Match preview, 500 cases, Weighted score (`_match_preview_cases`) | 3.25 to 3.34 s | 1.21 to 1.28 s | 2.5 s |

**Every SPEC 11 target is now met on an idle machine**, with the figures the perf track recorded
(`RBS/AS-BUILT.md` sections 41 and 43: 2.23 to 2.37 ms p95 per case, Settings Compare 1.26 to
1.36 s, match preview 1.06 to 1.07 s on its own tree). The script's rows without a target read,
per case at p95: a catalogue decoded again 2.85 to 2.90 ms (Rules alone 0.77 to 0.83 ms), and
every runbook new to the process 10.29 to 10.37 ms (Rules alone 1.03 to 1.08 ms).

The script's event loop row is not a selection target: while the D-20 preview runs in a worker
thread, the largest gap a 10 ms probe sees reads 99.6, 109.1 and 103.6 ms, and the longest full
garbage collection meanwhile 95.4 to 96.1 ms over 371,667 tracked objects. As section 41 of the RBS
note explains, each such gap is a full pass of the cyclic collector over the measuring process's
heap, which holds every thread whatever runs, and it read the same before I13; the CI bound,
`test_preview_does_not_hold_the_event_loop`, runs on a smaller catalogue and heap and passes in
every run above.

### 11.8 Open for REC

**Closed by I11 and I12** (from section 8): NEW-1 (the latched Severity section) is fixed in
`dd18d41d` and `9ceecced`; NP-1's repair on load is ruled out by I12, so its ROADMAP item is
withdrawn, and a source holding both now reads by its severity values rather than Critical.

**Left open by a verifier**

* **VSEV2-1** (minor, test only). `SeveritySection.test.tsx`'s Configuration tab cases look up
  `#severity` and fall back to `document.body`; scope them to `#source-section-severity` (or the
  `Severity` region) with no fallback. A fix or a ruling.
* **VSEV2-2** (minor, Console). The Severity section counts any finite entry as a severity value,
  where the server's I12 reading and refusal count only what `clean_severity_value_map` keeps, so
  for a stored map with no usable entry beside a ladder the two can disagree. Only an earlier build
  or a direct config write stores such a map. A fix or a ruling; the full verdict text is in the
  workflow record.
* **The severity worker's notes** (`SRC/AS-BUILT.md`): between a save and the list reload, the
  source page's "Unsaved changes" line and leave guard read the stale list, and a second save in
  that window sends the old `expected_updated_at` and gets a false 409; both predate I11. A preview
  by source id that also changes a saved pull source's type is read with the saved type and ingest
  mode (API only; the Console never sends it).
* **PERF-V3**: the sign-off ratifies D-52 (`weakref` in the matcher's purity guard) and D-56 (no
  lock), or allows `threading` and the lock the RBS note describes. The red intermediate commit
  `3a4f3f3c` stays in history (section 11.3).

**Known limitations** (`docs/releases/known-limitations.md`, Version 0.2.2)

* **D-20** (I16 asks REC to reword it with the figures I13 leaves): every SPEC 11 target is met on
  an idle machine (section 11.7), so "slower than its design target" no longer holds. What remains
  is the event loop reading, about 100 ms during a 500-case preview in the measuring process, which
  is a full garbage collection over the process heap and read the same before I13; the RBS note's
  hand-off (`gc.freeze()` after start-up, the orchestrator's call for ROADMAP) is the way to take it
  out. The I4 limitation (Rules is the only way a runbook is chosen) stands.
* **A source holding both** (section 8's bullet): replace it with the SRC note's wording: such a
  source reads by its severity values and ignores its ladder maximum wherever a level is read, and
  the events it stored before this build keep the level they were stored at.

**Records**

* Copy the perf track's two verdicts and the severity track's second verdict (VSEV2-2 in full) from
  the workflow record (section 11.2).
* `AGENTS.md`: the `scripts/` line can name `measure_runbook_selection.py`, and the tests line
  `runbook_selection_digest.py` (RBS note section 42).
* The two test flakes and the strict suite's act warning in section 11.5 need their owners before
  release: CI runs the same files and the same zero stderr rule.
* **Backend duration.** CI allows the backend job 85 minutes; the pair read 47 and 48 minutes,
  the first run 70 (section 11.5).
* Not run here: the PostgreSQL lane, the rollback scenarios, the image builds and a browser pass on
  the merged head.

## 12. Browser recheck

These checks ran on 2026-12-24 between 13:12 and 13:58 UTC on the merged round tree at `c586b5f4`
(the section 11 records head, whose code is `0a87e300`'s). They are the browser pass on the merged
head that sections 11.4 and 11.8 list as not run, and they replace those notes. They found no
defect in Round 21 code, so this section changes no code.

* **Machine.** Four CPUs, no other agent running: before the build the load average read 0.10 and
  the only processes besides this session were the ones it started; before each timing it read
  0.13 to 0.49. The machine read slower in this hour than in section 10's: the Console build that
  section 10 timed (`3d125c18`) reads about 1.3 to 1.6 times its section 10 figures here
  (section 12.5), so the timing rows below compare with each other, not with section 10.
* **Build.** `vite build` stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`,
  `c586b5f4e234e8dfb5cef17ce3280c41c7775dfa`, `2026-12-24T13:12:07Z`) into a scratch folder: 3,907
  modules, no warnings, entry chunk **310,261 B** (section 11.6's figure). The Help Center bundle in
  it is the one `npm run build` made on `0a87e300`; `c586b5f4` changes only research records.
* **Demo.** A seeded Demo started from the round worktree (backend on 18771, its own development
  server on 15771, unused), the build served by `vite preview` on 16771 against that backend,
  signed in as the seeded Admin. Sections 12.1 to 12.4 ran on one Demo; 12.3 ends with Demo Mode
  turned off in that backend, so a fresh Demo was started for the timing in 12.5. Every process this
  check started was stopped afterwards, before 12.6. The scripts, readings and screenshots are in
  the round's scratch folder, `p2/browser/`.

### 12.1 Accessibility and reduced motion

The Round 19 `measure-smoothness.mjs` with `--axe --reduced-motion --no-timing`, both themes
(13:13 to 13:17 UTC): **axe 0 violations on 34 pages and 12 overlays in each theme; reduced motion
0 non-identity samples and 0 CSS transform animations on 34 pages and 3 overlays in each theme.**
Section 10.1's reading, unchanged.

### 12.2 Key guides

`KGD/check-guides.mjs` against the stamped build, both themes: **22 of 22 checks pass.** The one
failed load is the Demo Elasticsearch source's `GET /api/sources/demo-elastic/test` (`404`, never
tested), which the check expects. With `--cls`: worst **0.022** against 0.05 (Settings,
Integrations, Enrichment, both themes); the source's Configuration tab, Secret keys and Alerting
and notifications read 0.000. Section 10.3's reading, unchanged.

### 12.3 The Severity section (rulings I1, I11, I12)

* **In the Demo.** The seeded Demo has five receivers (Splunk, QRadar, Wazuh, Syslog and Entra ID),
  but a Demo receiver's Configuration tab is the read-only Demo summary (`DemoSourceSummary`,
  SRC-C6), which draws no Severity section, so no Demo receiver can show the new states. The Demo's
  one pull source, Elasticsearch (ECS logs), draws the Configuration form, and its Severity section
  is the ladder field alone, read only, with no severity values (a pull source refuses them). On it,
  in both themes: axe 0 on the page and in the section; with forced colours (Chromium's emulation,
  the palette matching the theme) axe 0 in the section.
* **The new states, on a real receiver.** So that every new state could be seen, Demo Mode was
  turned off in the same run backend (`POST /api/demo/disable`; the run's store is in memory and was
  discarded when the run stopped) and one webhook source was added from the Suricata alerts (EVE
  JSON over HTTP) preset, which seeds its severity values. A source cannot be saved holding both
  (I1), so the held-both state was drawn by rewriting the sources list read in the browser to add
  a ladder maximum of 10, as an earlier build would have stored it; every save went to the real
  server, and from the accepted save on the list read was no longer rewritten. At 1440 by 900, in
  both themes, the same readings:

| State | The section reads | Field | Axe: page / section / section in forced colours |
|---|---|---|---|
| Severity values, no ladder maximum (I1) | "Severity values already read on the 0 to 100 scale, so this source takes no ladder maximum. Remove them to set one." and Remove beside the values | empty, disabled | 0 / 0 / 0 |
| Held both (I12) | "An earlier version saved this ladder maximum beside the severity values. It is ignored while severity values are set." with Clear | 10 | 0 / 0 / 0 |
| Another value typed (I11) | "A source with severity values takes no ladder maximum, so saving this value is refused. Clear it, or remove the severity values." | 8 | 0 / 0 / 0 |
| That value saved | the server answers `422`; the tab's alert reads "The source could not be saved. Severity values already read on the 0 to 100 scale, so this source cannot also have a severity ladder maximum. Remove the severity values or clear the ladder maximum."; the section keeps the I11 sentence | 8 | 1 (`heading-order`, below) / 0 / 0 |
| 10 typed again, then Clear | "Severity values already read on the 0 to 100 scale, so this field stays empty. Save to clear the ladder maximum saved before.", the status line "Ladder maximum cleared. Save to keep the change.", focus on the field | empty, enabled | 1 (the same alert) / 0 / 0 |
| Saved (accepted) | the I1 sentence again | empty, disabled | 0 / 0 / 0 |
| Remove the severity values | the help line alone, the status line "Severity values removed. Save to keep the change.", focus on the field | empty, enabled | 0 / 0 / 0 |

In forced colours the field's edge (1 px), every sentence, Clear and Remove are drawn in the
palette's system colours in every state, as the screenshots show. Two whole-page readings sit
outside the section, and neither is a Round 21 defect:

* **`heading-order`** after a refused save: the alert's title is `AlertTitle`, which renders `h5`
  below the page's own headings. It is an axe best-practice rule, not a WCAG criterion, and it
  predates Round 21 (`ui/alert.tsx` has rendered `h5` since August; the source page's refusal alert
  is Round 19's). It reads wherever an Alert title follows a higher heading level, so no budgeted
  check sees it (no Alert is open on any page section 12.1 loads). Section 12.7 hands it on.
* **`color-contrast` under emulated forced colours** on a few nodes outside the section (the
  source page's primary buttons in dark; the navigation when the palette and the theme differ):
  Chromium keeps the authored `-webkit-text-fill-color` in the computed style while it paints the
  forced colour, and axe reads that value. A plain page with one coloured `div` reproduces it, and
  the screenshots show the forced colours painted. It is not a product reading.

The console errors in these runs were the expected ones: `404` from the never-tested sources'
last test reads and `422` from the refused save.

Screenshots for REC (deviceScaleFactor 1), in `p2/browser/shots/`: `severity-<state>-<theme>-1440.png`
and `severity-<state>-<theme>-1440-forced.png` for the states `values`, `held-both`,
`refused-typed`, `refused-save`, `cleared`, `after-save`, `values-removed`, `demo-pull`;
`severity-refusal-page-<theme>-1440.png` (the whole page with the refusal alert) and
`severity-demo-receiver-summary-<theme>-1440.png`.

### 12.4 Loading language

`UIL/measure-loading.mjs` on the Sources, source page and Settings routes (`--pages
sources,source_page,settings`), every API response held 1,400 ms and every lazy chunk 700 ms, both
themes at 1440 by 900 and 390 by 844. Each cell is marks / words / page loaders / first-load CLS:

| Page | 1440 light | 1440 dark | 390 light | 390 dark |
|---|---|---|---|---|
| sources | 1 / 2 / sources / 0.004 | 1 / 2 / sources / 0.004 | 1 / 1 / sources / 0.000 | 1 / 1 / sources / 0.000 |
| source_page | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| settings | 1 / 1 / settings / 0.000 | 1 / 1 / settings / 0.000 | 1 / 1 / settings / 0.009 | 1 / 1 / settings / 0.009 |

Every budget passes, with the same cells as section 10.4.

### 12.5 Settings and Runbooks timing

The smoothness script's `--pages` filter takes ids from its own page list, which has Settings,
Settings' detection rules section and Runbooks but not the Settings Runbooks section. A scratch
copy that adds one page (`settings_runbooks`, `#/settings?s=runbooks`, with Settings' ready
selector) and names the repository path timed that section; nothing else in the copy changed.
Five runs, both themes, 1x CPU, on the fresh Demo (medians; each cell light / dark):

| Page | Cold ready | Route header | Route ready | CLS | Longest task | TBT |
|---|---|---|---|---|---|---|
| settings | 205 / 189 | 40 / 42 | 46 / 48 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |
| settings_rules | 187 / 216 | 45 / 45 | 49 / 49 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |
| settings_runbooks (the scratch copy) | 213 / 219 | 55 / 48 | 61 / 60 | 0.000 / 0.000 | 0 / 0 | 0 / 0 |
| runbooks | 333 / 312 | 49 / 58 | 80 / 92 | 0.012 / 0.012 | 0 / 0 | 0 / 0 |
| runbooks, again | 305 / 328 | 53 / 54 | 97 / 87 | 0.012 / 0.007 | 0 / 0 | 0 / 0 |

Every reading is inside its budgets (these pages carry the "every page" budgets: cold ready 600,
route header 150, route ready 350, CLS 0.1, longest task 200, TBT 150). When the Settings Runbooks
section opens it reads the settings, the models, the automatic close health and the shell's own
reads, and nothing for runbook selection (Compare methods loads only when asked), so the I13 work
does not reach this load.

Runbooks' cold ready reads about 100 ms above section 10.5 (205 and 230). Two alternating runs
show that the machine moved, not the code:

* **The two builds against this backend**, alternately, twice each: section 10's build of
  `3d125c18` and this build read Runbooks cold ready 302 to 357 and 293 to 350 ms, and the
  Knowledge route header 100 to 114 and 95 to 112 ms. The Console code of these pages is the same
  in both builds.
* **This build against the two backends**, alternately, twice each: the backend of `08248fa4`
  (before the I11 to I13 merges, from a `git archive` copy run as `run-demo.sh` runs it, seeded, on
  its own ports) and this one read Runbooks cold ready 329 to 362 and 307 to 374 ms, Settings
  Runbooks cold ready 220 to 256 and 208 to 253 ms, and the Knowledge route header 90 to 113 and 91
  to 107 ms.

**One UIX budget reads over: Knowledge, route header, against 100 ms.** A run of Overview,
Knowledge, Runbooks and Settings read 104 (light) and 112 (dark); three repeats of Knowledge, five
runs each, read 110 and 107, 109 and 90, 95 and 103; the alternating runs above read 90 to 114 on
both builds and both backends. Its longest task, 86 to 127 ms against 150, and TBT, 36 to 77 ms
against 100, pass. Section 10.5 read 66 and 72 ms on the build of `3d125c18`, which reads 100 to
114 ms here, so this is the machine's hour, the pattern of I15's Cases reading. The same run's
other pages pass: Overview cold ready 406 and 440 against 500 and route ready 179 and 178 against
250.

### 12.6 Runbook selection timings (RBS D-20)

`scripts/measure_runbook_selection.py --rounds 3`, run from `backend` with the backend interpreter
and the proxy and AWS variables unset, between 13:57:07 and 13:57:58 UTC, after every process this
check started was stopped (load average 0.28 before, 0.69 after): the 212-runbook catalogue, 120
inputs, the caches warmed on 10. CPU and wall time agree within 0.07 ms on every per case row.

| Measure | CPU p50 (ms), three rounds | CPU p95 (ms), three rounds | Target |
|---|---|---|---|
| Every method's code path (`select_all`, the case Compare) | 2.12, 2.13, 2.15 | 2.49, 2.52, 2.55 | 4 ms p95 for B, C and D; 10 ms for the case Compare |
| Rules alone (`select`) | 0.21, 0.21, 0.21 | 0.27, 0.28, 0.27 | well under 1 ms |
| Weighted score alone | 1.77, 1.77, 1.78 | 2.05, 2.05, 2.04 | 4 ms p95 |
| Similar description alone | 1.71, 1.72, 1.72 | 1.98, 2.01, 2.00 | 4 ms p95 |
| AI picks alone (its code path) | 2.15, 2.13, 2.11 | 2.54, 2.53, 2.53 | 4 ms p95 |
| Every method's code path, the catalogue decoded again each case | 3.20, 3.17, 3.21 | 3.71, 3.68, 3.75 | none |
| Rules alone, the catalogue decoded again each case | 0.85, 0.81, 0.81 | 1.01, 1.06, 1.06 | none |
| Every method's code path, every runbook new each case | 9.49, 9.46, 13.83 | 11.40, 11.17, 16.83 | none |
| Rules alone, every runbook new each case | 1.48, 1.33, 1.43 | 1.97, 1.81, 1.95 | none |

| Measure | Three runs | Target |
|---|---|---|
| Settings Compare, 500 cases, four methods (`compare_cases`) | 2.01, 1.53, 1.58 s (CPU); 2.02, 1.54, 1.58 s (wall) | 3 s |
| Match preview, 500 cases, Weighted score (`_match_preview_cases`) | 1.24, 1.24, 1.23 s (CPU); 1.24 s each (wall) | 2.5 s |
| Largest event loop gap during that preview | 194.4, 148.4, 150.9 ms | the script's 100 ms; not a SPEC 11 target |
| Longest full garbage collection meanwhile | 187.8, 138.1, 140.7 ms over 371,667 tracked objects | none |

**Every SPEC 11 target is met on the idle machine**, as section 11.7 found. Against section 11.7
(the same code at 11:58 UTC) the per case figures read about 10 percent higher and the first
Settings Compare round 2.01 s against 1.41 to 1.54 s, in step with the slower hour section 12.5
shows. The event loop row is the one the script marks missed: as section 11.7 explains, each gap is
a full pass of the cyclic collector over the measuring process's heap, and the longest full
collection read 95.4 to 96.1 ms in section 11.7 and 138.1 to 187.8 ms here.

### 12.7 Budgets read over, and what is handed on

| Check | Reading | Budget | Outcome |
|---|---|---|---|
| Knowledge, route header (smoothness, UIX) | 104 and 112 ms; repeats 90 to 110 ms; 90 to 114 ms on both builds and both backends | 100 ms | the machine's hour (section 12.5); the code reads the same as section 10's |
| Event loop gap during a 500-case preview (D-20 script) | 148.4 to 194.4 ms | 100 ms (the script's row, not a SPEC 11 target) | a full garbage collection over the measuring process's heap (section 11.7) |

For the sign-off and REC:

* **Knowledge route header.** It reads over on this hour on section 10's build as on this one, so
  it is not a Round 21 change; section 10.5 read 66 and 72 ms. Whether it stays in this note only,
  as I15 rules for the Cases reading, needs a ruling.
* **`heading-order` on an Alert title** (section 12.3). An axe best-practice rule on a component
  that predates Round 21, seen only with an alert open; like I14, a ROADMAP item (for example an
  `AlertTitle` whose heading level follows its place) unless the sign-off rules otherwise.
* **The forced colours `color-contrast` reading under emulation** is Chromium's computed
  `-webkit-text-fill-color`, not the paint; a forced colours check that runs axe should scope it or
  read the screenshots.
* **D-20.** The second idle reading agrees with section 11.7: every target met. The known
  limitation REC rewords (section 11.8) can cite either reading; the event loop row reads larger
  in a slower hour, which the RBS note's `gc.freeze()` hand-off addresses.
* **Screenshots** of every Severity state, both themes, normal and forced colours, are listed in
  section 12.3 for REC.
* **Not run here**: the tours (`TOUR/measure-tours.mjs`; the only Console files changed since
  section 10 are the source page's Configuration tab and Severity section, where no tour step has
  an anchor) and the image builds (the registries are blocked).

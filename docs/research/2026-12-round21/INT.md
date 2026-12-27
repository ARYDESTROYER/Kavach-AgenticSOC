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

**Second verifier, in its own words, shortened** (on `d4ce9265`): PERF-1, SEAM-2, SEAM-1, TST-1,
TST-2, V-INGEST-1, V-INGEST-2 and V-INGEST-3 **fixed**.

* PERF-1: `_normalise_records` reads the private generator `_iter_normalised`, and the public
  `normalise_ocsf` still returns a list; pointed back at `normalise_ocsf` in a scratch copy, the
  liveness test fails on `peak <= 2`. `model_dump(mode=json)` of 3,000 RawEvents and 300
  `normalise_ocsf` pairs from `f408c29e` and from the head are byte-identical, and at 10,000 records
  a record took 70 to 73 microseconds before and 40 to 49 after (best of 5, run twice).
* SEAM-2: the profile's `future` aggregation is the poll's own read (`future_dated_query` over the
  feed's preferences and query, buckets kept per index, the total summed over distinct indices,
  `at_least` from `sum_other_doc_count`). With `source_test.py` at `f408c29e`, 8 of the 14 C24 and
  C8 tests fail; dropping the ownership filter, the scope filter, the index-once total or
  `at_least` each fails a test; the seeded Demo pin still passes.
* SEAM-1: the `_count_future` docstring matches a fake client that expands a stream pattern to its
  backing indices (the poll counts logs 9 and logs-alerts 3 on the three-feed fixture).
* TST-1 and TST-2: the real poll bound moved 6 h, 30 s or 2 s later fails the first, and
  `COUNT_ON_POLL = False` fails the second, which also asserts the fixture's patched value.
* V-INGEST-1 to V-INGEST-3: each sentence reverted fails its test; with the `0232b78c`
  `evidence.tsx` swapped in, the Console's "never says 0" case fails on "Events held back until
  their time: 0".
* Its tests: the three touched files 154 passed, a 26 file ingest set 501 passed, the sources
  Vitest folder with six copy guards 284 of 284; tsc, eslint, ruff, `check_docs` (103 pages) and
  the dash and spine checks clean; the knowledge corpus stale only from the docs, as I9 expects.
* New, both minor:
  * **V-INGEST-4** (`docs/sources/pull.md`, Polling and cursors): the page says the check counts
    "each index once and the same events as the source page's held-back count", but on a data
    stream with overlapping feeds the totals differ. On the three-feed fixture over
    `.ds-logs-{events,alerts,noisy}-default` backing indices holding 2, 3 and 4 future events, C24
    reads logs 9 and logs-alerts 3 with a total of 9, while the source page's About panel, which
    sums the per-feed counts (`heldBackTotal` in `sources/status.ts`), reads 12. Per feed the two
    agree, and on plain indices the totals are equal. Its fix: say the check counts, for each feed,
    the same events as the held-back count and that its total counts each index once; on a data
    stream a stream two feeds read is counted under both, so the feeds' counts and the source
    page's total can be higher than the check's total.
  * **V-INGEST-5** (`engine/source_test.py`, C8's info sentence): "Future-dated events counts the
    ones polling holds back" uses the check's title as a bare singular subject; its fix is "The
    Future-dated events check counts the ones polling holds back", with the two pins updated.
* **What became of them:** neither reached the merge step, section 8 or a ruling at the time, so
  neither was fixed then. On `848b3b13` both read as the verifier found them
  (`docs/sources/pull.md` line 128, `engine/source_test.py` line 2283), and REC-V3-1 put them on
  ROADMAP section M's unticked line for the copied verifier problems (section 17.10). Ruling I54
  had both fixed in their own files on the docs track, merged at `882ca25b` (section 18):
  `b2ba6fb3` gives `pull.md` the verifier's wording (for each feed the check counts the same
  events as that feed's held-back count, its total counts each index once, and a backing index
  two feeds read is counted under both, so the source page's **Held until their time** can be
  higher than the check's total), and `cde861c9` has C8 read "The Future-dated events check counts
  the ones polling holds back.", with its pins. Both docs verifiers marked them fixed.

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

**Second verifier, in its own words, shortened** (on `52c3b648`): CON-2, CON-3, SEC-1, REC-5,
CON-4, EXP-3, REC-2 and V-DOCS-2 **fixed**; REC-4 and V-DOCS-1 **partly**.

* CON-2 and V-DOCS-2: each claim of the Rule name patterns section holds against
  `runbook_model.py`, `runbook_match.py` and `runbook_select.py` (the lower case prefix, `*` and `?`
  with case ignored, the first 512 characters, the bounds, 20 patterns, a startup log that counts
  only the patterns outside the bounds); the two tests fail with the `884a7a79` pages and pass at
  the head.
* CON-3: the upgrade page's 0.2.2 sections hold against the constants, `es/indices.py`,
  `stores/cases.py`, the abuse.ch dates, `read_support` `not_yet` and the rollback lane's Round 21
  checks; every anchor exists, and the strict MkDocs bundle builds.
* SEC-1 and REC-5: the tours pages say a tour calls no model and sends no query of its own, name
  the **Search logs** tour and the `sources:read` condition on the events read, and say what the
  offer saves without an audit row, matching the code and `routes_prefs._AUDITED_MISC_KEYS`.
* CON-4, EXP-3 and REC-2, the Help Center half: every sentence on the trial-ending save and the
  Demo session starts "Once a method other than the one in use can be chosen", and the pages say
  that while Rules is the only method no save changes it, matching
  `RUNBOOK_SELECTION_AVAILABLE_MODES == ('rules',)`; each field's bracket matches `fieldsFor`.
* REC-4 and V-DOCS-1, partly: every line the findings named now names 0.2.2 and is guarded (with
  the `884a7a79` pages 17 guard tests fail; at the head 121 pass, on a merged tree of the four
  tracks too), but two candidate promotion sentences on `docs/operations/upgrades.md` still name
  0.2.1 and the shape scan cannot catch them: line 92 ("Tag the accepted `main` commit `v0.2.1`")
  and lines 117 to 118 ("Promoting `0.2.1` from Testing to Stable").
* Its tests: the two docs test files 141 passed (20 failed with the `884a7a79` pages), the same on
  a merged tree of the four tracks; 16 docs reading files 494 passed and 21 record and contract
  files 479 passed with 7 skipped; `check_docs` (103 pages), `check_version`, ruff, the strict
  MkDocs bundle and the dash and spine checks clean; the knowledge corpus stale only from this
  track's pages (I9).
* New, all minor:
  * **V2-DOCS-1** (`docs/operations/upgrades.md`): the two sentences above.
  * **V2-DOCS-2** (`docs/reference/compatibility.md`, from before Round 21, Round 19 D37): the page
    the track stamps "application **0.2.2**" says a PostgreSQL deployment can read
    Elasticsearch, OpenSearch and Wazuh and that version 0.2 implements three pull connectors,
    against the track's own upgrade bullet, the support matrix and `read_support="not_yet"` in
    `connectors/opensearch.py` and `connectors/wazuh.py`.
  * **V2-DOCS-3** (outside the track): `INSTALL.md`, `README.md` and `docs/HANDOFF.md` give 0.2.1
    as the version of this source: the release badge example, and in `INSTALL.md` a Compose
    excerpt defaulting to `0.2.1`, where `deploy/docker-compose.tlsoc.yml` defaults to 0.2.2.
* **What became of them:** none reached the merge step, section 8 or a ruling at the time. On
  `848b3b13` the `upgrades.md` and `compatibility.md` lines read as the verifier found them, and so
  do `INSTALL.md` (lines 685, 1216 and 1220) and `README.md` (line 651); the `docs/HANDOFF.md`
  badge line moved to 0.2.2 in the I45 records step, and REC-V3-1 put the three on ROADMAP section
  M's unticked line for the copied verifier problems (section 17.10). Ruling I54 had them fixed in
  their own files on the docs track, merged at `882ca25b` (section 18): `efde87ca` names 0.2.2 in
  the two `upgrades.md` promotion sentences (V2-DOCS-1) and on the `INSTALL.md` and `README.md`
  badge lines, with Path D's Console excerpt defaulting `TLSOC_VERSION` to 0.2.2 as the backend
  block of `deploy/docker-compose.tlsoc.yml` does (V2-DOCS-3), each guarded; and `328cb4ac` has
  `compatibility.md` say that three pull connectors are registered and only Elasticsearch is read,
  OpenSearch and the Wazuh Indexer being registered but not read yet (`read_support` `not_yet`),
  with a test that reads the connector manifests (V2-DOCS-2). Both docs verifiers marked the three
  fixed. Two neighbours stay open for a ruling (section 18.10): the same read claim on `DEPLOY.md`,
  `docs/concepts/architecture.md` and `docs/ENVIRONMENT.md` (the rest of NP-DOCS-V1-2, whose README
  part `93aaa3eb` fixed), and Path D's checkout of `v0.2.1` beside its 0.2.2 excerpt
  (NP-DOCS-V2-1).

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

**Second verifier, in its own words, shortened** (on `74e55f4b`): CON-4, EXP-3, REC-2, EXP-1,
EXP-2, EXP-4, TST-3, W22 and V-CON-1 **fixed**; V-CON-2 **not fixed**.

* Each fix was reverted in place and restored: SelectionCards with method-words (3 fail),
  `fields.tsx` (2), `Sources.tsx` (1), `SourcePage.tsx` (1), `CaseManager.tsx` (1),
  `NotificationBell.tsx` (3), V-CON-1's `chat.ts` and `Composer.tsx` back to `ae8a8aef` (1) and
  TST-3's `chat.ts` and `ThreadToolbar.tsx` back to `f408c29e` (2); all pass again once restored.
* In its own seeded Demo, both themes: the selection card shows the single-method line and no
  Demo notice, axe 0; the source's Configuration tab with both key guides open reads H1, H2
  Display, H2 Connection, H3, H3, H2 Feeds, heading order 0; the open row in forced colours is a
  4 px Highlight bar; the bell's job bars are named and axe reads 0 on three pages; the source page
  wait has 0 blank frames; the chat tour's step 1 shows while the layout is pending at 1440 and
  390, and with Next pressed while pending, step 2 rings the composer from its first frame.
* Its tests: the 9 new and changed files 97 of 97; the strict runner over 97 files, 1,123 passed,
  no stderr; tsc, eslint and ruff clean; a stamped build with the entry chunk at 310,261 B (+41 B,
  inside W22's 96 B), TourHost at 40,801 B, and bundle-first-paint 43 of 43.
* **V-CON-2**, not fixed, from before this work: with both guides open on the Demo Elasticsearch
  source's Configuration tab, axe reports `landmark-unique` on the two `Pictures` regions of
  `KeyGuidePanel.tsx`, in light and dark. The file is outside the track; its fix is a unique name
  for each viewer region (for example labelled by the guide's heading) and an axe test with two
  guides open, or a ROADMAP or known limitations entry.
* New, minor: **V2-CON-1**: the V-CON-1 split grows the lazy TourHost chunk to 40,801 B, 175 B
  over the 40,626 B SIGNOFF W21 accepted, so REC should record 40,801 B.
* **What became of them:** V2-CON-1 is done: the known limitation "Guided tours have bounds" and
  the ROADMAP tours line name 40,801 B. V-CON-2 reached neither the merge step, section 8 nor a
  ruling at the time, and was in neither the known limitations nor the ROADMAP until REC-V3-1 gave
  it a ROADMAP line (section 17.10); on `848b3b13` `KeyGuidePanel.tsx` still named every viewer
  region `Pictures`. The browser rechecks' key guide checks (sections 10.3, 12.2 and 14.2,
  `KGD/check-guides.mjs`) ran axe with the WCAG rule sets only, and `landmark-unique` is a
  best-practice rule, so their 22 of 22 did not cover it. Ruling I54 had it fixed on the polish
  track, merged at `3fe672be` (section 18): `43d895f8` names each viewer region
  `Pictures, <guide title>`, with a `KeyGuidePanel` test that opens both of a source's guides and
  runs axe `landmark-unique`, and `4e8d748a` adds check 4b to `KGD/check-guides.mjs`, which opens
  both guides and runs `landmark-unique` beside the WCAG sets. Both polish verifiers marked it
  fixed: on their own seeded Demo the check read 24 of 24 at the head in light and dark, and 22 of
  24, 4b failing, with the earlier panel.

The step that started this merge received the severity track's fix report and second verdict in
full, and the ingest track's fix report without its second verdict; the docs and console summaries
reached it only as their branches, records and scratch folders, so the first paragraph after each
of those three tracks' tables is taken from those. REC copied the three second verdicts from the
workflow record of the integration fix tracks on 2026-12-26 (I45): the paragraphs headed "Second
verifier, in its own words" are the verifiers' own readings, shortened, with their scratch
locations left out. Of the problems they name, only V2-CON-1 was recorded before REC-V3-1, which
gave the rest unticked ROADMAP lines (section 17.10); V-INGEST-4, V-INGEST-5, V2-DOCS-1 to
V2-DOCS-3 and V-CON-2 reached no ruling until I54, under which all six were fixed in their own
files, verified and merged (section 18), and the I55 records tick their ROADMAP lines.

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
| `build_app_knowledge.py --check` | current, 1,562 chunks, with five breadcrumb warnings (listed below the table) |
| `build_release_notes.py --check` | current, 4 releases, newest update `0.2.2.2026-12` (REC replaces the placeholder) |
| `build_key_guides.py --check` | current, 12 ready guides, 2 held, 30 drawings |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| Dash check on every line added since `dfbcd6bf` (and since `f408c29e`), images left out | 0 em or en dashes |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

**The five breadcrumb warnings** (reconciled by REC under I16: this row first named only the
fifth). Each is a "resolved only to" warning, not an error: the breadcrumb's last part is a group,
tab or control the Console map does not model, so the check links the chunk to the page or
Settings section before it (`scripts/build_app_knowledge.py`, `resolve`, which tries shorter
prefixes of at least two parts). REC ran the check again on `89b8aeba` and on the records head
`bb070af5`, and both print the same five:

| Page and section | Breadcrumb | Resolved only to |
|---|---|---|
| `automation/rules.md#analyst-rule-policies` | Settings → General → SLA, priority & suppression → Declared benign | `settings:case_policy` |
| `intelligence/knowledge-memory.md#precedent-by-detection-rule` | Settings → Integrations → Knowledge & threat context → Analyst-confirmed precedent promotion | `settings:knowledge` |
| `intelligence/mitre-threat-context.md#attck-mappings` | Analytics → Metrics → Posture | `page:metrics` |
| `operations/troubleshooting.md#a-rule-keeps-routing-to-a-human-no-matter-how-many-cases-we-confirm` | Analytics → Agent effectiveness → Agent health → Precedent by rule | `page:effectiveness` |
| `releases/known-limitations.md#a-chat-question-stops-reading-logs-at-its-read-limit` | Settings → General → Chat assistant → Log reads | `settings:chat_agent` |

None comes from a Round 21 page. The base `dfbcd6bf` prints the same five and a sixth, the Log
reads breadcrumb in `releases/0.2.1.md#compatibility-and-api-changes`: the corpus reads only the
installed version's release page (`releases/{version}.md`), so that page left the corpus when the
version moved to 0.2.2 and its warning went with it. Sections 11.4, 13.3, 13.4, 15.3 and 15.4
name the same five.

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

* **Server.** PostgreSQL 16.15 (the distribution's PostgreSQL 16 binaries, Ubuntu
  `16.15-0ubuntu0.24.04.1`): a scratch cluster made with `initdb` in the round's scratch
  folder, started with `pg_ctl` on a loopback port, with the job's role `tlsoc` (superuser, the
  job's password, SCRAM) and database `tlsoc`, and stopped with `pg_ctl stop -m fast` afterwards.
  The sandbox runs as root and PostgreSQL refuses root, so the server ran as a mapped unprivileged
  user (`unshare --user --map-user=1000`); nothing outside the scratch folder changed.
* **pgvector** is absent and cannot be built here: there is no `vector.control` and there are no
  server headers, so `CREATE EXTENSION vector` answers `extension "vector" is not available`.
  CI's `pgvector/pgvector:pg16` service image has it.
* **Redis** 7.0.15 (the distribution's `redis-server`) on another loopback port with no
  persistence, stopped afterwards.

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
| Help Center and docs | with the pinned MkDocs toolchain: `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `build_key_guides.py --check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,562 chunks, with five breadcrumb warnings that `89b8aeba` prints too (section 6 lists all five); 4 releases, newest update `0.2.2.2026-12`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1) on a `git archive` of `HEAD`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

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
inside VSEV2-2. REC copied the missing text from the workflow record of the I11 to I13 tracks on
2026-12-25 (I16): the rest of VSEV2-2 and both perf verdicts below are the verifiers' own
readings, shortened, with their scratch locations left out. Nothing in them changes a ruling or a
merged fix.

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
  outside 0 to 1000. For a stored map with no usable entry beside a ladder, the server applies the
  ladder and accepts a changed ladder, but the Console says the ladder is ignored and that saving
  another value is refused. This can only arise from a direct write of a map that validation would
  refuse, so it is rare." Evidence: a scratch Vitest probe with a webhook holding `{"bad key!":
  50}` and a ladder of 10 renders "It is ignored while severity values are set." with Clear, while
  the passing backend pin `test_receiver_without_a_usable_map_keeps_its_ladder[no-usable-key]`
  shows the server keeping the ladder of 10, and `refuse_severity_map_with_ladder` returns early
  when `clean_severity_value_map` is `None`. Its fix: read the held-both state through a Console
  mirror of the usable-map rule (the server's key pattern after lower-casing, a value from 0 to
  1000, never a boolean), or have the server send a flag, and add the `{"bad key!": 50}` case.
  Confirmed on the merged tree: `severityValueMap` filters on `Number.isFinite` only, and
  `clean_severity_value_map` (`connectors/receivers/formats.py`) also drops keys outside
  `SEVERITY_MAP_KEY_RE` and values `_map_value` refuses. Only an earlier build or a direct config
  write can store such a map. I18 took the mirror and a shared golden table (section 13).
* Its runs: 153 passed over the five severity files, 1,282 over a 52-file batch of every reader
  of the resolver, the ladder field or the map, and 306 docs tests; with `08248fa4`'s
  `priority.py`, 49 of the bands and upsert files fail; its own behaviour-only probe failed 34
  before and passed 45 after; `SeveritySection.test.tsx` 10 passed at the head, 7 failed with
  `08248fa4`'s `OtherSections.tsx` and 2 with the Configuration tab from before `9ceecced`;
  239 passed in `src/soc/sources`.

**Perf, first verifier** (`p2/verify-perf-1/`, on `966a459b`): the three I13 items, outputs
identical, targets met and gate unchanged, all **fixed**.

* Outputs identical: the pinned digest helper on a `git archive` of `08248fa4` prints
  `8623d544...` over 13,246 records, and the head the same, also under `PYTHONHASHSEED` 1 and
  98765; one changed tie-break (`>` to `>=` in the tactic stage of `_technique_factor`) moves it to
  `91d20b7f`, so the digest is not hollow. Its own differential, with its own encoder and inputs the
  worker did not use (other seeds, operator copies replacing built-ins, trial catalogues, odd
  `pattern:` entries, the Demo overlay, empty catalogues, every method under four other settings,
  `ai_structural` on every catalogue id, Compare and the preview over 120 random cases with five
  settings variants), wrote 11,807 records, about 240 MB, byte-identical under `cmp` (two outputs
  of 240,631,476 B). In one process, 14 field reassignments, a new version by shallow copy, ten
  removals with a collection and 400 churned definitions matched the old code at every step; a
  thread stress (6 selector threads and 2 flooders at a switch interval of 1e-6, once with the
  bounds forced to 37 and 41) read 0 errors and 0 mismatches. One gap, which the docstring
  disclosed: an in-place list edit is not watched (PERF-V2).
* Targets: the committed script, 3 rounds, load 0.14 to 0.59 on 4 CPUs. `select_all` p50 6.34 to
  6.37 ms and p95 6.64 to 6.69 ms became 1.85 to 1.89 ms and 2.19 to 2.22 ms; Rules alone p95 2.48
  to 2.51 ms became 0.24 to 0.26 ms; Weighted score p95 5.97 to 6.07 ms became 1.75 to 1.85 ms;
  Similar description 5.97 to 5.98 ms became 1.71 to 1.72 ms; AI picks 6.47 to 6.50 ms became 2.24
  to 2.33 ms; Settings Compare over 500 cases 3.45 to 3.70 s became 1.21 to 1.23 s; the match
  preview over 500 cases 3.24 to 3.30 s became 1.02 to 1.12 s. The event loop gap read 107 to 115
  ms after and 106 to 129 ms before, each a full collection of 95 to 104 ms, "the same before and
  after, not a regression". The caveat: the targets hold with the per-definition cache warm
  (PERF-V1).
* Gate unchanged: its own gate script on tune, holdout and holdout2 in both archives printed an
  empty diff, with the figures of `RBS/AS-BUILT.md` section 33 (`gates-old.txt`, `gates-new.txt`);
  the diff touches no corpus file, holdout, pin or threshold. 1,069 passed in the named selection
  files, and 3,169 passed and 1 skipped in 85 broader files (`broad-tests.txt`).
* New, all minor. **PERF-V1**: with a cold per-definition cache, a fresh deep-copied 212-runbook
  catalogue each call, `select_all` read p50 6.69 to 6.75 ms before and 9.54 to 9.70 ms after,
  about 85 percent of the cold time in `_selection_runbook` and `_compile_criteria`, because the
  new caches are keyed by object where the old document cache was keyed by content; fixed in
  `2da68502`. **PERF-V2**: `DefinitionCache` treats a definition as immutable once in a
  catalogue; with `rule_ids` `['a']`, facts naming rule `b` and then an in-place append of `b`, the
  old code matched and the new did not, though no production code edits a definition in place;
  fixed in `964700a1`. **PERF-V3**: process; D-52 edited a file outside the track's scope,
  `3a4f3f3c` leaves the purity guard red until `ba014fd9`, and the caches take no lock; ruled by
  I23.

**Perf, second verifier** (`p2/verify-perf-2/`, on `9cb7290b`): the three I13 items, PERF-V1 and
PERF-V2 **fixed**; PERF-V3 **partly**, as a process item for the orchestrator.

* Outputs identical: its own differential on new seeds (9001, 60606, 4545, 31 and 7), with
  content twins, one-field variants, trial catalogues, empty inputs, in-place edits after a shared
  compiled form, decodes, versions, address reuse and a flood of 5,200 definitions past both bounds,
  wrote 7,149 records, 185,259,490 B, byte-identical on `08248fa4` and the head, the edits moving
  22 to 99 records a phase; a run holding 4,812 live runbooks, past the 4,096 entry bound, wrote
  34,526,096 B, identical. A thread stress with 8 selector threads, a flooder and an in-place
  editor read 0 mismatches and 0 errors over 2,880 runs, at normal bounds and at bounds forced to 7
  and 5. The new tests fail before their fixes (12 on `966a459b`, 1 on `964700a1`, none at the
  head), and dropping `use_when` from `_selection_snapshot` fails the snapshot guard and the
  shared-form test, which the digest test alone does not catch.
* Targets, its own script with the collector running, load 0.42 to 0.96 on 4 CPUs, warm, p95:
  every method's code path 2.33 to 2.43 ms, Rules alone 0.24 to 0.25 ms, Weighted score 1.87 to
  2.17 ms, Similar description 1.82 to 1.89 ms, AI picks 2.33 to 2.39 ms; Settings Compare 1.49 to
  1.59 s and the match preview 1.27 to 1.61 s. `08248fa4` read 6.72 to 6.83 ms, Rules 2.35 to 2.37
  ms at p50, Compare 3.68 to 3.87 s and the preview 3.32 to 3.36 s. The committed script reads every
  target met on the head and every target missed on `08248fa4`; the event loop gap read 124.7,
  104.7 and 112.6 ms against 200.7, 107.5 and 115.9 ms before, full collections of 101.6 to 110.0
  ms.
* Gate unchanged: its own G1 to G11 script printed an empty diff (`gates2-old.txt`,
  `gates2-new.txt`), the holdout hashes match the pins (`21bd5880`, `a4bc8345`), and the figures
  equal section 33's. 1,084 passed in the named selection files, and 2,674 passed and 1 skipped
  over the 81 files that sort before the cache file, then that file (`order-run.txt`).
* PERF-V1: a catalogue decoded again reads `select_all` p50 3.16 to 3.33 ms and p95 3.89 to 3.93
  ms with the collector on, against 6.94 to 6.95 and 7.67 to 7.85 ms at `08248fa4`. PERF-V2: the
  lists are kept as copies and compared by value; all 11 in-place cases fail on `966a459b` and
  pass at the head. PERF-V3: no lock (it needs `threading` in the purity guard of
  `tests/test_runbook_model.py`, outside the track), D-52 and D-56 await ratification and
  `3a4f3f3c` is not squashed; the lock-free design held under its stress, since every table
  operation is one dictionary call and a weak reference callback pops only its own entry.
* New, both minor and both ruled in section 13. **PERF2-V1**: the reloaded catalogue test asserts
  exact build counts on the shared caches without clearing them, so a scratch test compiling 900
  distinct runbooks before it makes it fail (`(1000, 1236) == (1000, 1112)`); it passes in today's
  order (I21, `47700f03`). **PERF2-V2**: the every runbook new rows changed only the summary, so
  Rules was served from the content layer, and they paused the collector; with Applies when also
  unseen and the collector running, `select_all` read p50 16.24 to 18.62 ms and p95 131.94 to
  161.06 ms with 10 and 15 full collections, against 12.20 to 12.69 and 13.42 to 13.87 ms and none
  at `08248fa4`, and Rules alone 4.45 to 4.47 and 7.36 to 8.06 ms against 2.65 to 2.66 and 3.00 to
  3.05 ms; paused, the two trees read the same. No SPEC 11 target covers that path (I22).
* Not a problem, in its words: above 4,096 live definitions the caches thrash (4,600 runbooks read
  688 ms a case against 373 ms before), which `MAX_OPERATOR_RUNBOOKS` (200) keeps out of reach.

On the merged tree the digest test passes, so the outputs are those of `08248fa4`.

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

## 13. Rulings I17 to I28

SIGNOFF's last table (I17 to I29) sent what the I11 to I13 tracks left open to three tracks: the
source page and the Severity section (I17 to I20), the selection caches under definition churn
(I21 to I23) and three flakes (I24 to I26). I27 (the `heading-order` reading to ROADMAP) and I28
(the Knowledge route header reading stays here, sections 12.5 and 12.7) need no code, and I29 is
REC's. This section records the tracks, their verifiers, the merge on `fcefb16b`, the gates and
lanes on the merged head and what REC still has. It ran from 22:22 UTC on 2026-12-24 to 00:21
UTC on 2026-12-25.

### 13.1 The three tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| perf | I21, I22, I23 | `r21/p3-perf`, `22defeed` | `47700f03` I21 PERF2-V1, the reloaded catalogue test empties the shared caches first; `bbaf0521` I22 (a), the every runbook new rows run with the collector on; `6cf48b5e` I22 (b), six tracked objects per runbook, not 44; `6545f01a` I22 (b), one entry per runbook for selection and shared small values; `123ac203` Rules alone reads an edit made after selection compiled the runbook; `0d45d867` I22 (b), the compiled Applies when shares its rule ids and techniques; `ee9b1c79` its test; `e5e9106d` and `495ae11f` RBS AS-BUILT section 44 (I21 to I23) and section 43's rows corrected; `f00bf8a8` PERF3-V2; `5b9f2173` PERF3-V3 and PERF3-V4; `45db7487` and `beda5357` PERF3-V1; `22defeed` section 44's fourth round |
| flake | I24, I25, I26 | `r21/p3-flake`, `81af6392` | `b8c2f13d` I24, a cached index list fetched in the window end's millisecond is read again; `f5b75e08` I25, the investigator reads reset their rows in the render that shows a run; `b5df8002` I26, a background lookup stranded on a closed loop is never waited for; `00a34559` FIX AS-BUILT section 7; `3139e1fb` V-FLAKE-1, the Event activity axe case waits for the first case to open; `6c55c782`, `9212a518`, `e368d30b` and `332f2137` the I25 sweep's other siblings (the drill-down trend case, B23, the Start runbook axe case, the Hunts Metrics axe cases); `81af6392` the note names the five siblings and the hunt read |
| src | I17, I18, I19, I20 | `r21/p3-src`, `7fbc737f` | `849d6e89` I17 (VSEV2-1), the Severity tests scope to the section's region; `db03e329` I18 (VSEV2-2), the Console reads severity values by the server's usable-map rule; `ac4d21a0` I19, the source page reads the saved source until the list catches up; `d951d4ad` I20, a parse preview by source id reads the draft's type; `894c2211` SRC AS-BUILT; `9dd504ff` VSRC1-2, an unedited draft follows a fresh read; `d45ab8c6` VSRC1-1, the header's saves feed the saved reading; `d3f2cfe1` the saved reading keeps the list's `can_browse`; `7fbc737f` SRC AS-BUILT, second round |

* **perf.** `DefinitionCache` entries are one `weakref.ref` subclass each with tuple snapshots,
  the selection cache takes the compiled Applies when from the criteria cache's content table,
  small values are shared and the compiled forms hold dictionaries of keys the collector leaves
  alone: about four tracked objects per runbook where `fcefb16b` left 44. A full selection
  content table now drops its oldest content (`evict_oldest`, D-64) and the text token table
  keeps only texts of 128 characters or fewer (D-65). The measuring script's every runbook new
  rows change Applies when too, run with the collector on beside a paused reading, and release
  each catalogue with its case (D-63, D-66). No output moved: the pinned digest (`8623d544...`,
  13,246 records), the differentials and G1 to G11 read as before. The record is
  `RBS/AS-BUILT.md` section 44.
* **flake.** The record is `FIX/AS-BUILT.md` section 7; the causes are in section 13.9.
* **src.** `SourcePage` holds the source a save returned (`useSavedSource`), from the
  Configuration tab and from the header's Turn on, Turn off and Make primary, while the list
  still shows a source that save replaced, keeping the list's `can_browse`; an unedited draft
  follows a fresh read (the re-seed effect compares the draft with the previous seed); the
  Configuration tab's `storedNow` work is gone. `severityValueMap` copies
  `clean_severity_value_map`, held together by `sections/severity-values.contract.json` (40
  cases) and two tests, one per side. The parse preview reads a type-changing draft with the
  draft's type and that type's first ingest mode. The record is `SRC/AS-BUILT.md`, "I17 to I20"
  and its second round.

### 13.2 The verifiers' verdicts

The workflow record handed to this step holds the source track's two verdicts, the perf track's
first verdict and the start of its final one; it stops inside the final verdict's I22, and it
holds nothing from the flake track's verifiers. REC copied the missing text from the workflow
record of the I17 to I28 tracks on 2026-12-25 (I16, I40): the perf final verdict from its I22 on
and both flake verdicts below are the verifiers' own readings, shortened, with their scratch
locations left out. The list of tests that fail only under an accelerant, which I38 keeps here, is
at the end of this section.

**Source page, first verifier** (on `894c2211`): I17, I18 and I20 **fixed**, I19 **partly**.

* I17: the Severity tests' helper finds the section by the region named Severity, with no
  fallback, and a new case appends a decoy paragraph with the refused sentence outside the
  section, which a page query finds and a section query does not. With the old helper put back
  that case fails ("expected `<p></p>` to be null", 1 failed and 13 passed); restored, 14 of 14
  pass.
* I18: the Console's rule copies the server's (keys stripped by Python's whitespace set, then
  lower-cased and matched against the key pattern; values numbers from 0 to 1000, never a
  boolean or a numeral in text; a later key that reads alike replaces the earlier value; at
  most 32 usable entries), and the golden table is read by both sides (81 backend, 41 Console).
  With the old Console rule, 25 fail. The verifier's own differential of 256,993 inputs, with
  the expected answers computed by the server function, found no usable or cleaned-map
  mismatch; the one divergence, JavaScript listing integer keys first, changes display order
  only. The `{"bad key!": 50}` case with a ladder of 10 reads as the server reads it.
* I19 partly: saves from the Configuration tab are fixed (three more window cases of its own
  fail on the base page and pass on the track), and live, with the list read held 12 s or
  aborted, the second save carried the first save's revision. The header's Turn on, Turn off and
  Make primary did not feed the saved reading: live, after Turn off with the list read aborted,
  the header still read Listening and a rename sent the revision from before Turn off and got
  `409 source_changed`.
* I20: a preview by source id of a type-changing draft reads the draft's type and its first
  ingest mode; with the base `receiver_test.py` the new test reads `('critical', 3)` against
  `('high', 3)`. 701 tests pass over the track's 27 source, receiver, preset and severity files.
* New: **VSRC1-1** (major), the header's saves bypass the saved reading: fixed in `d45ab8c6`.
  **VSRC1-2** (major, predates Round 21), the re-seed effect compares the draft with the new
  seed, so the header's Turn off is silently undone by the next Configuration save once its
  reload lands, and the conflict alert's Reload leaves the stale fields: fixed in `9dd504ff`,
  and the SRC note's bullet now names that reach (`7fbc737f`). **VSRC1-3** (minor, predates,
  outside the track's files), a severity value that is a JSON integer too large for a float (a
  1 followed by 400 zeros) answers `500` from `_map_value`'s `OverflowError` where `1e400`
  answers `422 source_severity_map_invalid`: open (section 13.10).

**Source page, final verifier** (on `7fbc737f`): I17, I18, I19 and I20 **fixed**.

* I17: the decoy case fails with the old helper in a scratch copy (1 failed, 13 passed).
* I18: with the base rule in a scratch copy 25 fail. Its own differential over 274,494 maps
  (every BMP code point as the key and around it, astral samples, 484 whitespace pairs, value
  edge cases, 20,000 random maps) matched the usable decision in every case; the cleaned map
  differed only through integer-index key order (5 content and 139 order-only differences),
  which the SRC note records. VSRC1-3 still reproduces.
* I19: the nine I19 tests fail on the older builds (9 on `fcefb16b`, 6 on `894c2211`, 3 on
  `9dd504ff`, 1 on `d45ab8c6`) and pass at the head, 475 of 475 over five repeats at load 10.
  Its own route harness (two renames, a header Turn off and a third rename, with reloads landing
  newest first, then the oldest, one failing, then the middle one) stayed on the newest save,
  and a fourth save carried the newest revision with `enabled: false`; an edit typed while
  older reloads land is kept; someone else's save in the window still gets `409`. Against the
  real `POST /api/sources`, the save answer's revision is the one the next save must carry.
* I20: fixed; `ReceiverParseRequest` has no ingest mode, so a mode change within one type
  cannot reach the preview.
* New: **VSRC2-1** (minor), the saved reading lives in a component keyed by source id, so a
  remount inside the window (leaving the source page and coming back before the reload lands,
  or after it failed) reads the source from before the save, and the next save sends the old
  revision and is refused as a conflict; the Sources list shows the old name in the same window:
  open (section 13.10). **VSRC2-2** (minor), the golden table cannot pin the server's entry
  order for numeral keys (the Vitest builds its expected list with `Object.entries`, which
  reorders them as the Console does); it never changes whether a map is usable: open, a ruling
  or a `map_entries` form of the table.

**Selection caches, first verifier** (on `495ae11f`; PERF3 in the RBS note): I21 and I23
**fixed**, I22 **partly**.

* I21: with a 905-runbook prefill before the cache file, the reloaded catalogue test fails on
  `fcefb16b` (`(1350, 1236) == (1350, 1139)`) and passes on `47700f03` (27) and the head (42);
  the head's engine with the old test body still fails, so the fix is the test emptying both
  caches, as its siblings do, with no retry or looser assertion.
* I22 partly: (a) done (the script's copies add `never_<marker>` to Applies when, one marker per
  copy, time with the collector running beside the paused reading and count full collections;
  the new script test fails against `fcefb16b`'s script). (b) done (about 3.9 tracked objects per
  runbook against 43.91 at `bbaf0521`; its own differential of 3,893 lines, 56,720,764 B, was
  byte-identical on `08248fa4`, `fcefb16b` and the head, and not blind: a dropped
  parent-technique check changes 67 records; `diff2.py`, the gates and the thread stress tools
  read 0 mismatches). (c) not met, and less met than section 44 recorded: with each case's
  catalogue released right after the case, full collections landed in every method's calls 4 to
  5 times per 120 cases against 0 to 1 at `08248fa4`, every method's mean read 19.76 against
  14.31 ms and 19.13 against 17.89 ms, and Rules alone's 32 to 34 percent higher; warm, decoded
  again and every SPEC 11 target still held.
* I23: section 44 records D-52 and D-56 as ratified for the CPython the backend ships, the
  `DefinitionCache` argument extended to the new tables, section 43's lock steps as the
  free-threaded hand-off and `3a4f3f3c` red for the purity guard alone.
* New: **PERF3-V1** (major), section 44's reading of the I22 (c) aim held only when the old
  catalogue lives until the next is built: fixed in code by `45db7487` (a full selection content
  table drops its oldest content, so frees keep pace with new compiled forms) and `beda5357`
  (the script releases each catalogue with its case), and the record corrected in `22defeed`.
  **PERF3-V2** (minor), the snapshot test could not see two of the four always-empty lists trade
  places: fixed in `f00bf8a8` (a distinct value per field; it catches all 45 swaps). **PERF3-V3**
  (minor), the text token table was bounded by count, not size (283 MB for 4,096 long texts):
  fixed in `5b9f2173` (texts of 128 characters or fewer only; 17.1 MB at worst). **PERF3-V4**
  (minor), the American spelling of "tokenises" in new text: fixed in `5b9f2173` and section
  44; commit `6545f01a`'s message keeps it, as history is not rewritten.

**Selection caches, final verifier** (on `22defeed`): I21 and I23 **fixed**; I22 **partly**.

* I21: with a 900-runbook prefill before the reloaded catalogue test, it fails on `fcefb16b`
  (`(1236, 1236) == (1112, 1112)`), and on a copy of the head with only the two new `clear()`
  lines removed it still fails (`1114 == 1113` on the criteria build count), so the clears still
  matter now that the selection table evicts its oldest content; on the head 2 pass, and the
  whole cache file after the prefill 46.
* I22 **partly**: "Parts (a) and (b) are done, no output moved, and the warm path and the SPEC 11
  targets hold. The aim of (c) is not met in full, as the worker itself reports, and my own
  readings show more gaps than the record lists."
  * (a): the script's every runbook new copies add `never_<marker>` to `rule_ids` as well as the
    summary marker, are timed with the collector running beside the paused reading and count the
    full collections in the timed calls; the new script test fails against `fcefb16b`'s script.
  * (b): tracked objects per runbook, counted with its own churn shape (one `any_tags` value and
    Use when changed a copy), read 2.24 at `08248fa4`, 42.25 at `fcefb16b` and 4.25 at the head.
    Every new test fails before its fix (the objects test reads 43.91 per runbook on `fcefb16b`;
    the young-count and oldest-content tests fail on `5b9f2173`; the token table test holds 82.0 MB
    on `495ae11f`; the snapshot test fails on a statuses and tags swap that the old test passes).
    Its own differential (new seeds, unicode and no-break-space padding, case-fold collisions,
    unvalidated in-place assignments, field swaps, floods past every bound) wrote 3,319 records,
    67,702,276 B, byte-identical on `08248fa4`, `fcefb16b`, the head and the head with every bound
    tiny, and 760 records differ on the swap mutant; its two gate scripts print the same as on
    `08248fa4`; its thread stress read 0 mismatches over 696 runs (342 with edits) at normal and
    tiny bounds, where a stale-entry mutant gives 24.
  * Warm: equal to or lower than `fcefb16b` on every method; at a load of 1.2 to 1.7 every SPEC 11
    target is met (every method's code path p95 2.21 to 2.44 ms, each method alone at most 3.41 ms,
    Rules alone 0.24 to 0.25 ms, Settings Compare 1.92 to 2.36 s, the match preview 1.60 to 1.97 s).
    The committed script at a load of 4.5 to 5.6 read every method's code path warm at 3.85 and
    4.07 ms p95 (over the 4 ms target in one round, 2.2 to 2.4 ms at the lower load).
  * (c): 48 interleaved processes against `08248fa4` at a load of 1.46 to 2.11, two churn shapes
    (rule id and summary; tags and Use when), catalogues released and kept, six start offsets of
    120 cases, CPU per call. Every method's code path reads lower at p50 in all four patterns and
    lower at p95 and in the mean in three; kept with the rule id shape, its p95 reads 18.28 against
    15.72 ms and the whole case 30.99 against 28.09 ms. Rules alone reads lower at p50 everywhere,
    but in the released patterns full collections land in its calls (2 and 4 in six runs, against
    none), its mean reads 2.87 against 2.80 and 3.83 against 3.45 ms (11 percent higher), and it
    runs 5 to 7 times as many young collections. Each method alone reads higher in some readings:
    Weighted score p95 12 percent (15.64 against 13.97 ms), Similar description p95 15 and 28
    percent and its mean 3 and 14 percent (tags shape), AI picks' mean 3.5 and 7 percent. Over the
    48 runs the collector ran 24.8 s inside the timed calls on the head against 16.8 s, with 131
    full collections in calls against 105. The spread between runs is large (p95 11.9 to 21.1 ms
    within one cell), so most of these gaps track where collections land.
* I23 **fixed**: section 44 records D-52 and D-56 as ratified for the shipped CPython, extends the
  argument to the shared value, priority factor, content, token and ring tables, keeps section
  43's lock steps as the free-threaded hand-off (which should also lock the shared value and
  priority factor tables around their check and insert), and keeps `3a4f3f3c` in history. On an
  archive of `3a4f3f3c`, `test_runbook_model.py`, `test_runbook_match.py` and
  `test_round21_selection_identity.py` read 1 failed and 338 passed, the one failure the purity
  guard for `app.engine.runbook_match`, which `ba014fd9` fixes in `test_runbook_model.py` alone.
* New: **NP-1** (minor, its own numbering, not the severity track's NP-1 of section 3), on
  `RBS/AS-BUILT.md` section 44: "Two statements in section 44's fourth round overreach my
  readings, and REC is told to copy one of them into the known limitations." The "What the aim
  reads now" paragraph says every method's code path is no slower than `08248fa4` at p95 and over
  the whole case; the REC hand-off says only Weighted score and Rules alone read slower, by up to
  10 percent; both rest on one churn shape. Its fix, no code: qualify the first as holding in most
  readings and within the spread between runs, and widen the limitation, for example "each method
  alone, and in some runs every method's code path at the 95th percentile, can read up to about 30
  percent slower than before the selection caches, because garbage collections land in the
  selection calls; Rules alone, which kept nothing before, runs five to seven times as many young
  collections and in some runs a full one", keeping the line that no SPEC 11 target covers churn.
  I39 took it: the known limitation in words that hold for both idle readings (sections 13.8 and
  14.5), and section 44 corrected to claim no more than they show.

**Flakes, first verifier** (on `00a34559`): I24 and I26 **fixed**, I25 **partly**.

* I24: on a `git archive` of `fcefb16b` the named test failed 2 of 30 and then 5 of 40 runs of its
  file, and calling the test 2,000 times in one warm process failed 891 times, since warm calls
  finish inside one millisecond: "That is a real stale read in product code, and the fix is in
  product code." At the head: 0 of 2,000 in process, 0 of 70 file runs alone and 0 of 50 with
  `test_rule_catalog.py` and `test_rule_summary.py`; the two new tests fail 300 of 300 on the base
  code and pass 300 of 300 at the head. The merge step's earlier `fetched <= fresh_after_ms`
  reading fails `test_scopes_read_the_index_list_on_the_log_client`. The nuance it asked the
  records to keep: on the hunt path a list read in the window end's millisecond is read once more.
* I25 partly: under an accelerant that moves the clock 6 ms on every read, the base printed the
  four `SelectItemText` warnings of the merge step's sighting in 2 of 2 runs (1 of 6 under CPU
  load) and the head none in 2 of 2 (0 of 6); the new Profiler case fails on the base component.
  The sweep is incomplete: **V-FLAKE-1** below. It set `overview.trends.test.tsx` aside because
  the skewed clock broke 293 timing tests.
* I26: in a real pytest-asyncio 0.23.6 session on the base, a test leaving one background lookup
  pending makes the next test's `wait_for_background_lookups(5)` take 5.01 s with the task still
  registered; at the head 0.00 s and the task dropped. One stranding test followed by
  `test_runbook_lookup_summaries.py` and `test_runbook_runs.py` took 138 s on the base and 9 s at
  the head. The two new tests fail on the base, the lookups file passes 26 of 26, and 610 of 610
  passed over the changed backend files and their neighbours. Inferred only: which test stranded
  the lookup (likeliest `test_stale_nrt_ledger_total_never_erases_current_run_cost`); unexplained:
  why that test's 1 s time cap fired early.
* New: **V-FLAKE-1** (minor): "The I25 sweep missed a sibling of the InvestigationReads warning",
  the Case Manager "has no axe violations in the Event activity scope" case, whose queue view menu
  is still settling when axe runs; under the accelerant with CPU load it warned in 3 of 6 runs at
  the head and 4 of 6 on `fcefb16b`, never in 8 plain runs under load. Fixed in `3139e1fb`.

**Flakes, final verifier** (on `81af6392`): I24 and I26 **fixed**, I25 **partly**.

* I24: base 7 of 40 runs alone and 3 of 25 with its four neighbours failed, every failure the
  target test; the head 0 of 80 alone (32 passed each) and 0 of 30 with the neighbours (124 passed
  each); both new tests fail against the base product code.
* I25 partly: its own accelerant wraps `scheduler.unstable_now` alone, 5 ms a read, with three busy
  processes. `InvestigationReads` warned in 6 of 30 base runs and 0 of 40 at the head; the five
  sibling files in one run warned in 11 of 12 base runs and 0 of 15 at the head; the whole suite
  under it printed 0 act warnings. Every fix waits inside `waitFor` or `findBy` for a settled page
  ("None is a sleep, retry, skip or loosened assertion"). Why partly: its first `npm run
  test:strict` at the head failed the stderr rule (exit 1, 1,079 files, 12,931 passed, 29
  skipped, 649.8 s) on one "A suspended resource finished loading inside a test" warning in
  `Runbooks.trials.test.tsx`, "the state cell > reads a running trial under its state"; the second
  run read 0 bytes of stderr (720.6 s, the same counts).
* I26: its own probe through `attach_by_person` with a hanging lookup and a test that never shuts
  its state down waited 15.02 s on the base and 0.00 s at the head; the runbook files with
  `test_round4_wave3_llm.py` under `faulthandler_timeout=120` passed 656 in 52 s with no dump.
* New: **V2-FLAKE-1** (major): `npm run test:strict` still failed its zero stderr rule at the head,
  the `Runbooks.trials` case ending while a lazy chunk, most likely the Trials panel, was still
  loading; it did not reproduce alone in 15 plain, 10 accelerated or 3 no-drain runs. Ruled by I35,
  fixed in `ab22493f`. **V2-FLAKE-2** (minor): `FIX/AS-BUILT.md` section 7's no-drain sentences
  held only with each case run alone; with whole files, the Hunts Metrics router update, seven
  other Start runbook cases, both Hunts Leads cases and two `InvestigationReads` cases also warn
  without the drain, at base and head, and never with it. Ruled by I35, corrected in `0896f62e`.

**Tests that fail only under an accelerant** (I38). The flake worker's second round ran the whole
Console suite under its scheduler-only accelerant (React's scheduler clock 6 ms a read, every other
clock and timer left alone): 0 act warnings, and 22 or 23 tests in 19 files failed, assertions
that read what has not been drawn yet, the set shifting between runs: `ExplainTrigger`,
`appshell.search`, `overview.render`, `CustomizationSection.orgclobber`,
`CaseDetail.requested-tab`, `Inbox.render`, `Models.tab`, `Roles.descriptions.round19`,
`Runbooks.management`, `Wizard.onboarding`, `Wizard.one-primary.round20`, `Wizard.round14`,
`Wizard.round15`, `Wizard.sources-rule.round20`, `Wizard.sources.round16`, the release updates
settings file, `RunbookEditor`, `WhySelection` and the sources `TestPanel`. The final verifier's
whole suite under its own accelerant read 26 failed in 24 files: 3 files only because its scratch
copy had no `mkdocs.yml` or docs pages, the rest the worker's list plus `RuleLink`,
`metrics-explain` and `appshell.palette-lazy`. None of them failed in a strict run, and none was
in a file the track touched. I38 keeps them recorded here: the accelerant is not a CI condition.
Section 15.2 records the I35 track's later work on `Models.tab` (NP-FLAKE-V1-2).

### 13.3 The merge

Each track merged with `git merge --no-ff`, in the order the task sets, one merge commit each:

| Step | Track | Branch head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | perf | `22defeed` | `223bd85f` | none |
| 2 | flake | `81af6392` | `368623e1` | none |
| 3 | src | `7fbc737f` | `229e66fd` | none |

The three tracks touch disjoint files: perf the selection engine (`runbook_match.py`,
`runbook_select.py`), `test_round21_selection_cache.py`, the measuring script and
`RBS/AS-BUILT.md`; flake `connectors/elastic.py`, `engine/log_explore.py`, `hunt_targets.py`,
`record_kind.py`, `runbook_runs.py`, six backend test files, six Console test files,
`InvestigationReads.tsx` and `FIX/AS-BUILT.md`; src `engine/receiver_test.py`, the source page,
Configuration tab and Severity section, their tests, the golden table, two backend test files
and `SRC/AS-BUILT.md`. The flake track's edits beside the perf track's area (`runbook_runs.py`'s
background lookups, bounded waits in `test_runbook_model.py`, `test_runbook_stores.py` and
`test_runbook_trial_shadow.py`) touch nothing the selection caches read. The generators ran from
the round worktree after the three merges and changed nothing, so there is no regeneration
commit:

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | no change; current, 1,562 chunks, with the five breadcrumb warnings section 11 records |
| `npm run gen:console-map` | no change |
| `npm run check:types` (`TLSOC_PYTHON` set to the backend interpreter) | no drift, 358 paths |
| `scripts/build_release_notes.py --check` | current, 4 releases, newest update `0.2.2.2026-12` |

No seam needed a code change: the gates found none, and section 13.5 explains the one backend
failure and the one act warning a verifier saw.

### 13.4 Gates on the merged head

Every gate below ran on `229e66fd`, the merged head; this note's commit after it changes no code.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 22:24:46 to 23:18:11 UTC, with the lanes of section 13.6 beside it from 22:27 to 22:38) | 19,039 collected: 18,996 passed, 42 skipped, 1 failed, 0 errors, in 3,188 s; 105 more collected than section 11.4's 18,934, all the tracks' new tests (19 in `test_round21_selection_cache.py`, 2 each in `test_rule_filter_feed_fields.py` and `test_runbook_lookups_exec.py`, 81 in `test_severity_value_map_contract.py`, 1 in `test_source_upsert_presets.py`), with the same 42 skips. The failure is `test_hunt_demo.py::test_the_demo_reads_serve_the_seven_reports`, which depends on the clock and is not a merge seam (section 13.5). No test reached the 900 s faulthandler bound; the slowest was a 118 s setup (`test_investigator_logs_corpus.py`), and the I24 and I26 tests passed |
| Runbook selection gate (`test_runbook_selection_gate.py`, the 12 `test_round21_selection_*` files and `test_runbook_selection_verdict_pressure.py`) | 14 files, 755 passed: section 11.4's 736 and the cache file's 19 new tests |
| The perf track's named set (the above, `test_runbook_match.py`, `test_runbook_match_preview.py` and `test_runbook_model.py`) | 1,103 passed, as `RBS/AS-BUILT.md` section 44 records |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9); clean with the CI pin too (section 13.6) |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `229e66fd1ab71b105cc76f449a1d764307237d21`, `2026-12-24T23:44:47Z`) | clean, 3,907 modules, no warnings |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs (23:46 to 00:18 UTC): each 1,080 files, 13,012 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, nothing on stderr, exit 0, in 661, 620 and 662 s |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check` | current, 1,562 chunks, with the five breadcrumb warnings |
| `build_release_notes.py --check` | current, 4 releases, newest update `0.2.2.2026-12` |
| `build_key_guides.py --check` | current, 12 ready guides, 2 held, 30 drawings |
| `build_hunt_usecases.py --check` | current, 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `fcefb16b`, images left out, and on every commit message since `dfbcd6bf` (365, this note's commit included commits) | 0 em or en dashes |
| Commit identity since `fcefb16b` | every commit authored and committed by Claude with both trailer lines |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 13.5 Failures and readings that are not merge seams

* **`test_hunt_demo.py::test_the_demo_reads_serve_the_seven_reports` depends on the time of
  day.** Its `demo_box` fixture turns the Demo on at the real clock (the pinned `weekly` fixture
  uses 09:00 UTC), and the case takes the first lead of the newest report that has one and
  expects its events: `rows.json()["rows"]` read `[]` with `total` 0. A first-seen lead keeps no
  event references by design (`hunt_primitives.FirstSeen` builds its candidates from
  aggregations; `docs/analyst/daily-event-review.md` says a first-seen pair counted without its
  events opens in Logs instead), so the case fails whenever that first lead is a first-seen
  lead. A scratch probe (`p3/merge/probe/`, not committed) computing the seven reports for
  Demo starts on 2026-12-24 found the picked lead to be a random-review lead with its one event
  at 09:45, 12:45, 18:45, 21:45, 22:00, 22:15, 23:00 and 23:45 UTC, and a first-seen lead with
  none at 22:30, 22:40, 22:45 and 22:50; starts at 22:45 on 2026-12-23 and 2026-12-25 picked a
  random-review lead. The full run reached the case at about 22:44 UTC. Alone it failed at 22:47
  on the head, on a `git archive` copy of `fcefb16b` and on the flake head `81af6392` (so neither
  the merge nor a track caused it), and its file failed 1 of 38; after 23:00 it passed alone on
  the head and on `fcefb16b`, and its file 38 of 38. Every first-seen lead of every probed start
  carries no references (4 to 6 a report), so the product reads as documented and the fault is
  the case's assumption. It is a Round 20 (HUNT) test, outside this step's scope: the fix is for
  its owner (pick a lead that kept events, or turn the Demo on at a fixed instant), section
  13.10. CI would read it red in such a window.
* **I24 and I26 did not recur.** `test_rule_filter_feed_fields.py` (32 tests, the two new I24
  cases among them), the two new I26 cases in `test_runbook_lookups_exec.py` and
  `test_stale_nrt_ledger_total_never_erases_current_run_cost` passed in the full run. The run
  took 53 minutes with the lanes beside it for its first 14 (section 11.4's pair read 47 and 48
  minutes on an otherwise idle machine); its durations table holds no idle stretch (the longest
  call 34 s, the longest setup 118 s, both known heavy cases), and no faulthandler dump was
  printed.
* **The act warning a verifier saw.** The final flake verifier's first strict run (21:37 UTC,
  other agents' work on the machine) failed the stderr rule on one act warning in
  `Runbooks.trials.test.tsx` ("the state cell > reads a running trial under its state": a
  suspended resource finished loading outside act), a sibling the I25 sweep did not reach; its
  second run was clean. It did not show in this step's three strict runs, which had the
  machine to themselves, and the strict output holds no act warning on stdout either. As
  section 11.5 found for `InvestigationReads`, a clean run on a quiet machine proves little for
  a warning that needs a yield under load, so it stays open for its owner (section 13.10).

### 13.6 Lanes

These ran on 2026-12-24 between 22:27 and 22:38 UTC on the merged head `229e66fd`, the way
section 9 records them: the backend interpreter (Python 3.11.18) with the proxy and AWS
variables unset, a fresh scratch PostgreSQL 16.15 cluster on a loopback port (run as the
mapped unprivileged user, as section 9 describes) and Redis 7.0.15 on another with no
persistence, both stopped afterwards. No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (no `vector.control` and no server headers here) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 21 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4). The two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`); they and the two vector tests section 9 says prove less here need CI's `pgvector/pgvector:pg16` image |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped, in 8 s |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane -v` from the root | 64 ran, OK |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 49 s with 74 ok lines, 37 for each scenario; the pinned v0.2.0 (`57eab676`) and self-forward scenarios read as section 9 records (0.2.0's saves drop the Round 19 case fields and the selection facts, which read not recorded; the pattern rule and `runbooks.selection.min_score` survive; self-forward keeps every field). `backend/requirements.txt` is the same at the pin; the lane dropped its scratch databases |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 4 min 7 s beside the backend suite |
| Deploy and updater contracts | the invalid `DEMO_MODE` start; `docker compose config` on the standalone file (quiet, JSON with the `jq` check, the service list); `python -m unittest discover -s updater/tests -v` in a fresh venv with pydantic 2.6.4 and httpx 0.27.0; `py_compile` of the updater, `build_upgrade_plan.py` and `compose_lifecycle_guard.py` | exit 2 with the expected message; the file is valid, the backend does not depend on the updater and the five services match; 109 tests OK, none skipped; compiles clean |
| Workflow and shell contracts | `check_ci_contract.py` and its unit tests with PyYAML 6.0.2; ShellCheck 0.10.0 (checksum `6c881ab0...` verified) under actionlint v1.7.7 from section 9's module cache, built with Go 1.24.7 where the job pins 1.23.6; `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; actionlint reports nothing; 4 scripts, 0 failed |
| Python static correctness | ruff 0.12.5, the job's pin, `--select E9,F63,F7,F82` over the four trees | all checks passed; with `--no-cache` it prints section 9's 12 warnings for the `E704` codes in `noqa` comments of `test_round15_wp4_es_mapping.py` |
| Help Center and docs | with the pinned MkDocs toolchain: `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,562 chunks; 4 releases; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated as the job builds) on a `git archive` of `HEAD`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run here, as in section 9: Bootstrap portability (macOS Bash 3.2; no track touches
`scripts/bootstrap-updater.sh`) and the release image builds (the container registries are
blocked).

### 13.7 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,261 B** on `229e66fd`, the same as
`0a87e300` and `89b8aeba`, 8,725 B inside the 318,986 B budget and under the 400,000 B ceiling.
The perf and flake tracks change no entry code (the flake track's one Console source change,
`InvestigationReads.tsx`, is in the lazy case detail chunk) and the src track's changes are in
the lazy source page chunk. The row is in `ENTRY-LEDGER.md`.

### 13.8 I22: selection under definition churn

**The track's readings** (`RBS/AS-BUILT.md` section 44, fourth round, other agents' work on the
machine, one minute load 3.8 to 8.3 on 4 CPUs, eight runs with the start shifted 0 to 21 cases,
each catalogue released with its case): every method's code path p50 / p95 / mean 13.57 / 20.39
/ 17.07 ms at `08248fa4`, 15.00 / 19.23 / 18.09 on `495ae11f` and 13.86 / 19.08 / 15.97 on the
track head, with 10, 26 and 10 full collections in the calls (young collections in 960 calls
2,038, 3,296 and 1,924); Rules alone 2.75 / 3.82 / 3.02, 2.26 / 3.63 / 2.70 and 2.90 / 4.08 /
2.94, none in the calls on any tree, 162, 817 and 817 young collections. Each method alone,
four runs: lower in the mean in three of four, Weighted score 0.06 ms higher; at p95 Weighted
score 1.85 ms (10 percent) and Rules alone 0.25 ms (6 percent) higher. The track's conclusion:
the I22 (c) aim is met for every method's code path and not in full for each method alone.

**The merge's idle reading.** `scripts/measure_runbook_selection.py --rounds 3` from `backend`
between 23:20 and 23:41 UTC, nothing else running (one minute load 0.61 to 1.07 on 4 CPUs),
on the merged head and on `git archive` copies of `08248fa4` and `fcefb16b` holding the head's
script, in turn: seven head runs, five `08248fa4` runs and two `fcefb16b` runs, 21, 15 and 6
rounds of 120 cases. CPU per call, the median of the rounds and their range (raw output in
`p3/merge/d20/`):

| Every runbook new each case, collector running, released with its case (ms) | `08248fa4` | `fcefb16b` (I13 as merged) | Merged head |
|---|---|---|---|
| Every method's code path, p50 | 13.46 (12.57 to 17.43) | 18.98 (18.27 to 21.69) | 13.94 (11.08 to 19.80) |
| Every method's code path, p95 | 16.49 (14.36 to 20.96) | 156.13 (140.92 to 197.95) | 18.58 (12.61 to 23.19) |
| Full collections in its timed calls, per run of three rounds | 4 or 6 | 42 | 7 in every run |
| Same, collector paused, p50 / p95 | 12.89 / 14.63 | 15.12 / 22.43 | 11.75 / 16.77 |
| Rules alone, p50 | 2.68 (2.57 to 2.74) | 4.74 (4.55 to 5.80) | 2.51 (2.27 to 4.32) |
| Rules alone, p95 | 2.96 (2.72 to 3.53) | 7.49 (6.52 to 8.82) | 3.42 (2.70 to 5.54) |
| Full collections in its timed calls, per run | 0 | 15 | 2 in every run |
| Same, collector paused, p50 / p95 | 2.68 / 2.86 | 3.17 / 4.44 | 2.49 / 3.34 |

So on the idle machine the track takes the churn cost of `fcefb16b` away (p95 156 ms to 19 ms,
42 full collections in the calls to 7), and against `08248fa4` every method's code path reads
about the same at p50 (13.94 against 13.46, 4 percent) and about 13 percent higher at p95 (18.58
against 16.49), with 7 full collections in its calls per run against 4 or 6; Rules alone reads
lower at p50 and about 16 percent (0.46 ms) higher at p95, with 2 full collections per run
against none. The paired runs differ: in the first pair the head read 22.26 to 23.19 ms at p95
against 14.62 to 16.10, and in the last three pairs 13.25 to 22.68 against 14.36 to 20.96. The
script runs one fixed sequence per process, so where the collections fall is the same in every
run (7 and 2); the track's readings shift the start to move them. This reading is narrower than
the track's ("every method's code path is no slower ... at p95"): with the committed script on
an idle machine, the head is no slower at p50 and slower at p95 for every method's code path
too. No output differs (the pinned digest passes in the full run), and no SPEC 11 target covers
churn.

The warm and decoded again rows and the SPEC 11 targets hold at the median on the head: every
method's code path 2.06 ms p50 and 2.88 ms p95 (1.88 to 3.35 and 2.22 to 4.06; one round of 21
read 4.06 ms against the 4 ms target, in a slower stretch where `08248fa4` read 6.89 to 7.01),
Rules alone 0.22 and 0.31 ms, Settings Compare 1.50 s (1.28 to 2.39) and the match preview 1.23
s (1.06 to 1.95); `08248fa4` read 6.60 and 6.90 ms, 2.37 and 2.55 ms, 4.09 s and 4.05 s, and
`fcefb16b` 2.15 and 3.27 ms, 0.26 and 0.33 ms, 1.58 s and 1.41 s, so the warm path reads as it
did before this track. The event loop row (a full collection over the measuring process's heap,
sections 11.7 and 41) read 109.2 to 182.2 ms on the head, 109.0 to 177.3 at `08248fa4` and 114.8
to 174.5 on `fcefb16b`.

### 13.9 The flake causes

* **I24** (`test_rule_filter_feed_fields.py`, FIX wave 1 code). The second search's window
  ended in the millisecond the first search's index list was fetched in, and
  `log_explore.index_list_with_time` kept a cached list unless it was fetched before the
  window's end, so in that millisecond it served a list read before the new index existed: a
  real, narrow stale read. A cached list now answers only when it was fetched in a later
  millisecond than the window's end, and a list the call has just read still answers at once;
  the hunt path reads the list once more when it was read in that millisecond. Two tests hold
  the clock on one millisecond.
* **I25** (`InvestigationReads`). An effect closed every disclosure when a run's reads arrived,
  leaving one render for after the rows were on screen; under load it landed after the test's
  last wait, while axe ran, and the run picker's item text updated outside act. The reset now
  happens in the render that draws the run. The sweep found five siblings that moved on, or
  paused outside act, before a later render had landed (V-FLAKE-1 and four more), which only
  show when React's scheduler yields after each task, as on a loaded machine.
* **I26** (the idle half hour). `runbook_runs`' registry of background lookups is process wide,
  and a lookup left pending when its test's event loop closed (pytest-asyncio closes the loop
  without cancelling tasks) can never finish, so every later `wait_for_background_lookups` sat
  out its whole timeout on it: 70 calls, 1,640 s in the stretch, the run's extra time to within a
  minute. The wait now covers only lookups of the running loop and forgets any whose loop has
  closed, and the tests that awaited an event, a lock or a semaphore without a bound now wait
  at most 10 s (the one subprocess without a timeout has 120 s). The likeliest source of the
  stranded lookup was the first run's one failure, which shut its state down after the
  assertion that failed.

### 13.10 Open for REC

**For a ruling or an owner**

* **The Demo hunt case that depends on the clock** (section 13.5, HUNT, Round 20 test): pick a
  lead that kept events, or turn the Demo on at a fixed instant. Until then the full suite reads
  red when the case runs in such a window.
* **VSRC1-3** (`connectors/receivers/formats.py`, predates Round 21): catch the `OverflowError` in
  `_map_value`, or refuse an integer outside 0 to 1000 before `float()`, and add the case to the
  golden table, which the backend contract test cannot hold until then.
* **VSRC2-1**: the saved reading is lost when the source page remounts inside the window (patch
  the sources list with the saved source in `Sources.tsx`, or keep the reading at route level).
* **VSRC2-2**: the golden table cannot pin numeral-key order; a `map_entries` form, or a ruling
  that the Console's order stands, noted in the table's `$comment`.
* **The edited draft and someone else's change** (Round 19 behaviour, the SRC note): a
  Configuration save sends the revision of the source the page reads at save time, not the one
  the draft was seeded from, so an edited draft saved after someone else's change overwrites it
  with no conflict.
* **The `Runbooks.trials` act warning** (section 13.5): a sibling the I25 sweep did not reach,
  seen once on a loaded machine; for the flake owner, the I25 way (wait inside the async wrapper
  for the settled cell before the case ends).
* **The flake verifiers' verdicts and the accelerant list**: they did not reach this step
  (section 13.2); REC copies them from the workflow record.

**Known limitations** (`docs/releases/known-limitations.md`, Version 0.2.2)

* **I22 (c)**: the track's proposed wording (section 44's fourth-round hand-off) and this
  section's idle reading: under definition churn every method's code path reads about the same as
  before the selection caches at p50 and about 13 percent higher at p95 with the committed
  script, Rules alone about 16 percent higher at p95, and a few more full collections land in the
  calls; warm and decoded again selection and every SPEC 11 target are unaffected.
* **D-20** stands as section 11.8 rewords it (the event loop row is a full collection over the
  process heap), and the I4 limitation stands.

**ROADMAP**: `gc.freeze()` after start-up (I22, the RBS note's hand-off); the `heading-order`
reading on an Alert title (I27); and, from section 44, keeping a compiled form only for content
seen twice.

**Records**

* Copy the missing verdict text (the perf track's final verdict from its I22 on, both flake
  verdicts) from the workflow record into this section's 13.2.
* `AGENTS.md`: the tests line can name `severity-values.contract.json` beside
  `runbook_selection_digest.py`.
* I28 needs nothing more: the Knowledge route header reading is in sections 12.5 and 12.7.
* **Backend duration.** CI allows the backend job 85 minutes; this run read 53 with lanes beside
  it.

## 14. Browser recheck after I17 to I28

These checks ran on 2026-12-25 between 00:23 and 01:02 UTC on the merged round tree at `eb219c52`
(the section 13 records head, whose code is `229e66fd`'s: the two commits after it change only
`INT.md` and `ENTRY-LEDGER.md`). They are the browser pass on the code the I17 to I28 tracks merged.
They found no defect in Round 21 code, so this section changes no code. They saw two things that
predate Round 21 on the source page (section 14.3) and one D-20 reading that differs from section
13.8's (section 14.5).

* **Machine.** Four CPUs, no other agent running: at 00:23 the only processes besides this
  session were the system's own and the one-minute load average read 0.09 (the five and fifteen
  minute averages, 2.04 and 3.28, were still falling from section 13's work). Before each browser
  check it read 0.31 to 1.17, and 0.08 before the D-20 timing (section 14.5).
* **Build.** `vite build` stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`,
  `eb219c5292c6720d8229d91b9aa160066a43e1d0`, `2026-12-25T00:24:49Z`) into a scratch folder: 3,907
  modules, no warnings, entry chunk **310,261 B** (section 13.7's figure). The Help Center bundle
  in it is the worktree's, the same as the one the Demo's own bundling rebuilt from the round tree
  (manifest app 0.2.2, docs 0.2, Testing; the same `0.2/index.html`).
* **Demo.** A seeded Demo started from the round worktree (backend on 18791, its own development
  server on 15791, unused), the build served by `vite preview` on 16791 against that backend,
  signed in as the seeded Admin. Sections 14.1, 14.2 and 14.4 and the Demo half of 14.3 ran on it;
  14.3 then turned Demo Mode off in the same backend. Every process this check started was stopped
  at 00:45:46, before the D-20 timing. A second seeded Demo on the same ports (00:54 to 01:01:56,
  stopped afterwards) reran the I19 window with every frame sampled (section 14.3). The scripts,
  readings and screenshots are in the round's scratch folder, `p3/browser/`.

### 14.1 Accessibility and reduced motion

The Round 19 `measure-smoothness.mjs` with `--axe --reduced-motion --no-timing`, both themes
(00:25:58 to 00:29:28 UTC): **axe 0 violations on 34 pages and 12 overlays in each theme, every
page ready; reduced motion 0 non-identity samples and 0 CSS transform animations on 34 pages and 3
overlays in each theme.** Section 12.1's reading, unchanged.

### 14.2 Key guides

`KGD/check-guides.mjs` against the stamped build, both themes (00:30:03 to 00:31:19): **22 of 22
checks pass.** The one failed load is the Demo Elasticsearch source's never tested `GET
/api/sources/demo-elastic/test` (`404`), which the check expects. With `--cls` (00:31:24 to
00:32:07): worst **0.022** against 0.05 (Settings, Integrations, Enrichment, both themes); the
source's Configuration tab, Secret keys and Alerting and notifications read 0.000. Section 12.2's
reading, unchanged.

### 14.3 The source page: the Severity states, I18 and the I19 save window

The method is section 12.3's. A Demo receiver's Configuration tab is the read-only Demo summary,
which draws no Severity section; the Demo's pull source draws the read-only ladder field. For the
other states Demo Mode was turned off in the same backend (`POST /api/demo/disable`; the store is in
memory and was discarded with the run) and one webhook source was added from the Suricata alerts
(EVE JSON over HTTP) preset, with its severity values (`{"1": 50, "2": 30, "3": 10, "*": 10}`).
Held both and the two I18 maps were drawn by rewriting the sources list read in the browser, as an
earlier build or a direct config write would have stored them; every save went to the real server.
1440 by 900, deviceScaleFactor 1, both themes, forced colours by Chromium's emulation with the
palette matching the theme. Axe on the section is scoped to the section's own element: the region
named Severity, which in every state below is the element `source-section-severity` (I17).

| State | The section reads | Field | Axe: page / section / section in forced colours |
|---|---|---|---|
| Demo receiver (Syslog) | the Demo summary, no Severity section | none | 0 / none / none |
| Demo pull source, Elasticsearch (ECS logs) | the help line alone, read only | empty, disabled | 0 / 0 / 0 |
| Severity values, no ladder maximum (I1) | "Severity values already read on the 0 to 100 scale, so this source takes no ladder maximum. Remove them to set one." and Remove beside the values | empty, disabled | 0 / 0 / 0 |
| Held both (I12) | "An earlier version saved this ladder maximum beside the severity values. It is ignored while severity values are set." with Clear | 10 | 0 / 0 / 0 |
| Another value typed (I11) | "A source with severity values takes no ladder maximum, so saving this value is refused. Clear it, or remove the severity values." | 8 | 0 / 0 / 0 |
| That value saved | the server answers `422`; the tab's alert reads "The source could not be saved. Severity values already read on the 0 to 100 scale, so this source cannot also have a severity ladder maximum. Remove the severity values or clear the ladder maximum."; the section keeps the I11 sentence | 8 | 1 (`heading-order`, I27) / 0 / 0 |
| 10 typed again, then Clear | "Severity values already read on the 0 to 100 scale, so this field stays empty. Save to clear the ladder maximum saved before.", the status line "Ladder maximum cleared. Save to keep the change." | empty, enabled | 1 (the same alert) / 0 / 0 |
| Saved (accepted) | the I1 sentence again, "No unsaved changes" | empty, disabled | 0 / 0 / 0 |
| Remove the severity values | the help line alone, the status line "Severity values removed. Save to keep the change." | empty, enabled | 0 / 0 / 0 |
| I18: a map with no usable key, `{"bad key!": 50}`, beside a ladder maximum of 10 | the help line alone: no values row, no held, refused or cleared sentence; "No unsaved changes" | 10, enabled | 0 / 0 / 0 |
| I18: the same map with one usable key, `{"bad key!": 50, "high": 50}`, beside 10 | the I12 held sentence with Clear, and "Severity values: high reads as 50." with Remove | 10 | 0 / 0 / 0 |

The readings are the same in both themes and match section 12.3's for every state it drew. In forced
colours the field's edge, every sentence, Clear and Remove are drawn in the palette's system colours
in every state, as the screenshots show; the whole-page forced colours axe reading section 12.3
explains (Chromium's computed `-webkit-text-fill-color`) was not taken again.

**I18 as the server reads it.** From the same page, the parse preview by source id with the draft's
map and one Suricata EVE alert of severity 5 (`POST /api/sources/parse-preview`, both themes):
`{"bad key!": 50}` with a ladder maximum of 10 answers `200` and reads **High** (5 of 10, stored at
50); the same map with no ladder maximum reads **Low** (5 on the 0 to 100 scale), so the server
applies the ladder and ignores the map, as the Console's enabled field and missing values row say;
`{"bad key!": 50, "5": 90}` (one usable key) with 10 answers `422 source_severity_map_invalid`: a
map with a usable key beside a ladder maximum holds both, as the Console's second I18 row reads. A
save from the drawn I18 state could not be sent to the real server: no API write
stores a map with no usable key (a changed map is validated on save), so the drawn map differs from
the stored one and the server would refuse its shape. That save is held by the I18 case of
`SeveritySection.test.tsx` against the mock server's shared rule (`SRC/AS-BUILT.md`, "I17 to I20").

**I19: two saves in a row before the list reload lands.** Playwright held every `GET /api/sources`
the page sent from before the first save until after the page was left (the check's own reads
passed); each pass renamed the source and saved twice.

* **Both saves are accepted.** Every first save answered `200`, and every second save answered
  `200` carrying the first save's answer revision as `expected_updated_at` (for example, light:
  the first answer `00:38:45.362225`, the second save sent `00:38:45.362225`), with no conflict
  line. The second save came 0.5 to 61 seconds after the first, over three runs with two passes
  in each theme, always with the reload held (one or two reads waiting); the server stored the
  second save's name every time.
* **No "Unsaved changes" straight after a save.** In the rerun that sampled the save bar's line on
  every animation frame from the click to a second after the answer, every one of the eight saves
  read "Unsaved changes" for 2 to 5 frames, then "No unsaved changes" from the frame the answer
  landed in and on every frame after it (61 frames); the header and the name field read the saved
  name.
* **Leaving asks nothing.** Straight after the second save, with both reloads still held, All
  sources opened the Sources list with no dialog, a route change to Overview did the same, and the
  page's `beforeunload` handler did not ask; no browser dialog opened in any run. The control
  shows the check can see the guard: with one more edit typed, the line read "Unsaved changes",
  `beforeunload` asked, and All sources opened "Leave without saving?" (Keep editing, then Discard
  changes, read "No unsaved changes" again).

Seen in the window, neither a Round 21 defect:

* **VSRC2-1** (open, section 13.10): the Sources list drawn straight after leaving shows the name
  from before the window's saves until the held reload lands (`save-window-left-dark-1440.png`:
  the list reads the light pass's name while the dark pass's is stored).
* **The save toast names the source as it was before the save** (Round 19 code, `92ace0fe`;
  predates Round 21). In `save-window-second-save-dark-1440.png` the header reads "Suricata EVE
  dark two 412" and the two toasts read "'Suricata EVE light four 412' saved" and "'Suricata EVE
  dark one 412' saved", the names before the renames to "dark one 412" and "dark two 412"
  (`ConfigurationTab.tsx`, `const label = source.display_name || source.id`, read from the source
  before the save; I19 did not change it, since before I19 the tab's `source` was the list's
  stored copy, read the same way). Minor copy; for a ruling (the source the save returned names
  it).
* **The toasts overlap the source page's save bar** (Round 19 bar, Round 14 mechanism; predates
  Round 21). The bar is not a `StickySaveBar` and does not register `useToastClearance`, so
  `--soc-toast-clearance` stays unset on this page: the saved toast at rest
  (`[1052, 815, 1408, 868]`) covers the top 15 px of Discard changes, Test changes and Save
  (`853` to `889`), and Round 21's tour offer, when it shows, their top 5 px. The buttons' centres
  stay uncovered (a pointer at Save's centre hit no toast from 0 to 6 seconds after a save), so
  this is a visual overlap, not a blocked control. For a ruling (register the bar, as
  every `StickySaveBar` does).

The console errors in these runs were the expected ones: `404` from the never tested sources' last
test reads and `422` from the refused save and the refused preview.

**Screenshots for REC** (I29), deviceScaleFactor 1, in `p3/browser/shots/`:
`severity-<state>-<theme>-1440.png` and `severity-<state>-<theme>-1440-forced.png` for the states
`values`, `held-both`, `refused-typed`, `refused-save`, `cleared`, `after-save`, `values-removed`,
`unusable-map`, `one-usable-beside` and `demo-pull`; `severity-refusal-page-<theme>-1440.png` (the
alert and the Configuration form, cropped to the page content);
`severity-demo-receiver-summary-<theme>-1440.png`; and `save-window-<step>-<theme>-1440.png` for
`first-save`, `second-save`, `control-leave` and `left` (the viewport, which Playwright captures
without browser chrome). Each one is of page content only and was refused by the check if any
visible text or field value inside it read as an address, a port or a path (a scheme, `127.0.0.1`,
`localhost`, a colon and four or five digits, `/tmp/`, `/home/`, `/root/` or `/api/`): **none of the
52 was refused**, and the ones looked at by eye show none. REC can take them in place of section
12.3's set.

### 14.4 Loading language

`UIL/measure-loading.mjs` on the Sources, source page and Settings routes (`--pages
sources,source_page,settings`), every API response held 1,400 ms and every lazy chunk 700 ms, both
themes at 1440 by 900 and 390 by 844 (00:32:18 to 00:33:41). Each cell is marks / words / page
loaders / first-load CLS:

| Page | 1440 light | 1440 dark | 390 light | 390 dark |
|---|---|---|---|---|
| sources | 1 / 2 / sources / 0.004 | 1 / 2 / sources / 0.004 | 1 / 1 / sources / 0.000 | 1 / 1 / sources / 0.000 |
| source_page | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 | 1 / 1 / none / 0.000 |
| settings | 1 / 1 / settings / 0.000 | 1 / 1 / settings / 0.000 | 1 / 1 / settings / 0.009 | 1 / 1 / settings / 0.009 |

Every budget passes, with the same cells as sections 10.4 and 12.4.

### 14.5 Runbook selection timings (RBS D-20)

`scripts/measure_runbook_selection.py --rounds 3`, the committed script, run from `backend` with the
backend interpreter and the proxy and AWS variables unset, between 00:46:20 and 00:47:22 UTC, with
nothing else running (load average 0.08 before, 0.67 after): the 212-runbook catalogue, 120 inputs,
the caches warmed on 10. CPU per call; wall time agrees within 0.07 ms on every per case row.

| Measure | CPU p50 (ms), three rounds | CPU p95 (ms), three rounds | Target |
|---|---|---|---|
| Every method's code path (`select_all`, the case Compare) | 2.04, 2.51, 2.08 | 2.89, 3.30, 2.94 | 4 ms p95 for B, C and D; 10 ms for the case Compare |
| Rules alone (`select`) | 0.22, 0.24, 0.43 | 0.32, 0.46, 0.58 | well under 1 ms |
| Weighted score alone | 1.75, 1.75, 2.36 | 3.35, 2.52, 2.74 | 4 ms p95 |
| Similar description alone | 2.37, 2.33, 2.34 | 2.76, 2.68, 2.75 | 4 ms p95 |
| AI picks alone (its code path) | 2.89, 2.66, 2.08 | 3.43, 3.35, 2.99 | 4 ms p95 |
| Every method's code path, decoded again each case, collector running | 3.44, 2.69, 2.61 | 4.82, 3.24, 3.04 | none; full collections in the timed calls 3, 3, 3 |
| Rules alone, decoded again each case, collector running | 0.50, 0.51, 0.53 | 0.86, 0.87, 0.88 | none; 1, 0, 0 |
| Every method's code path, decoded again each case, collector paused | 2.44, 2.45, 2.46 | 2.90, 2.83, 2.76 | none |
| Rules alone, decoded again each case, collector paused | 0.44, 0.42, 0.42 | 0.52, 0.49, 0.53 | none |
| Every method's code path, every runbook new each case, collector running | 12.17, 12.72, 12.39 | 14.39, 15.82, 14.83 | none; 3, 3, 1 |
| Rules alone, every runbook new each case, collector running | 2.54, 2.56, 2.56 | 3.25, 3.23, 3.24 | none; 1, 0, 1 |
| Every method's code path, every runbook new each case, collector paused | 11.86, 12.08, 12.02 | 12.51, 12.75, 12.66 | none |
| Rules alone, every runbook new each case, collector paused | 2.50, 2.48, 2.49 | 2.83, 2.78, 2.78 | none |

| Measure | Three rounds | Target |
|---|---|---|
| Settings Compare, 500 cases, four methods (`compare_cases`) | 1.55, 1.60, 1.48 s (CPU and wall) | 3 s |
| Match preview, 500 cases, Weighted score (`_match_preview_cases`) | 1.21, 1.23, 1.24 s (CPU and wall) | 2.5 s |
| Largest event loop gap during that preview | 141.4, 129.0, 136.9 ms | the script's 100 ms; not a SPEC 11 target |
| Longest full garbage collection meanwhile | 129.7, 121.8, 126.7 ms over 362,696 tracked objects | none |

**Every SPEC 11 target is met on the idle machine**, in every round of the three, as sections 11.7,
12.6 and 13.8 found. The decoded again and every runbook new rows carry the collector running and
paused readings beside each other, and the every runbook new rows change Applies when too (I22
(a)).

**Against `08248fa4` in the same hour.** The `git archive` copy of `08248fa4` holding the head's
script (section 13.8's) and the head were run in turn right after, from 00:47:56 to 00:53:13 (base,
head, base, head; load average 0.37 to 1.04, the running script's own process among it): three head
runs (the one above and two more, nine rounds) and two base runs (six rounds). CPU per call, the
median of the rounds and their range:

| Every runbook new each case, released with its case (ms) | `08248fa4` | Merged head |
|---|---|---|
| Every method's code path, collector running, p50 | 13.06 (12.46 to 20.75) | 12.29 (11.19 to 19.29) |
| Every method's code path, collector running, p95 | 15.05 (13.78 to 24.35) | 14.83 (12.71 to 23.91) |
| Full collections in its timed calls, per run of three rounds | 6 in every run | 7 in every run |
| Same, collector paused, p50 / p95 | 12.62 / 14.25 | 11.78 / 12.75 |
| Rules alone, collector running, p50 | 2.56 (2.52 to 3.82) | 2.54 (2.35 to 4.09) |
| Rules alone, collector running, p95 | 2.92 (2.66 to 4.10) | 3.23 (2.83 to 5.15) |
| Full collections in its timed calls, per run | 0 | 2 in every run |
| Same, collector paused, p50 / p95 | 2.58 / 2.77 | 2.48 / 2.77 |

In this hour every method's code path reads no slower than at `08248fa4` under definition churn with
the collector running, at p50 and at p95 (the medians 12.29 against 13.06 and 14.83 against 15.05
ms; one full collection more in its calls per run), and Rules alone reads the same at p50 and about
11 percent (0.31 ms) higher at p95, with 2 full collections in its calls per run against none.
Section 13.8's idle reading (seven head runs against five base runs at 23:20 to 23:41 UTC) read
every method's code path about 13 percent higher at p95 and Rules alone about 16 percent higher; the
two readings overlap in their ranges (one head run here read 20.5 to 23.9 ms at p95, and one base
run 21.0 and 24.4 ms in two of its rounds), so neither hour settles it alone. For the known
limitation REC words (section 13.10), the honest statement covers both: under definition churn every
method's code path reads about the same as before the selection caches at p50 and from about the
same to about 13 percent higher at p95, and Rules alone about 11 to 16 percent higher at p95, with a
few more full collections in the calls; warm and decoded again selection and every SPEC 11 target
are unaffected.

The warm rows on the head read as before (every method's code path 2.04 ms p50 and 2.57 ms p95,
the largest of nine rounds 3.30 ms; Rules alone 0.21 and 0.32 ms; Settings Compare 1.39 to 1.60 s;
the match preview 1.17 to 1.45 s); `08248fa4` read 6.54 and 6.88 ms, 2.34 and 2.42 ms, 3.64 to
4.48 s and 3.29 to 4.63 s, so I13's gains hold. The decoded again rows with the collector running
read 2.61 and 3.06 ms on the head against 7.07 and 8.21 ms at `08248fa4` (Rules alone 0.51 and 0.87
against 2.57 and 3.21).

The event loop row read 104.9 to 194.3 ms on the head (the longest full collection 103.5 to 183.1
ms over 362,696 tracked objects) and 106.2 to 121.3 ms at `08248fa4` (100.8 to 111.8 ms over
367,834); in six of the head's nine rounds it read above the base's highest, where section 13.8
read the two alike (109.2 to 182.2 against 109.0 to 177.3 ms). It is a full pass of the cyclic
collector over the measuring process's heap (sections 11.7 and 41), not a SPEC 11 target; the RBS
note's `gc.freeze()` hand-off (ROADMAP, I22) is the measure for it.

### 14.6 What this leaves

| Check | Reading | Budget | Outcome |
|---|---|---|---|
| Event loop gap during a 500-case preview (D-20 script) | 104.9 to 194.3 ms on the head | 100 ms (the script's row, not a SPEC 11 target) | a full garbage collection over the measuring process's heap, as sections 11.7, 12.6 and 13.8 found |

No browser budget read over. For the sign-off and REC:

* **No defect in Round 21 code**, so no code change: I17 to I20 read in the browser as their
  records say, and axe, reduced motion, the key guides and the loading language read as in section
  12.
* **The save toast naming the source as it was before the save** (section 14.3; Round 19,
  predates Round 21): for a ruling.
* **The toasts over the source page's save bar** (section 14.3; Round 19 bar, Round 14 mechanism,
  predates Round 21; the buttons' centres stay clear): for a ruling.
* **VSRC2-1** reads live as section 13.10 states.
* **I18's save half against the real server** cannot be drawn in a browser, since no API write
  stores a map with no usable key; the Vitest case holds it.
* **I22 (c) known limitation**: cite both idle readings (section 14.5).
* **Screenshots** of every Severity state, both I18 maps and the I19 window, both themes, normal
  and forced colours, checked for any address, port or path (section 14.3), for REC under I29.
* **Not run here**: the tours (`TOUR/measure-tours.mjs`; the Console files changed since section 12
  are `InvestigationReads.tsx`, `SourcePage.tsx`, `ConfigurationTab.tsx`, `OtherSections.tsx` and
  the golden table, none with a tour anchor), the smoothness script's timing half (not asked; those
  changes sit on the source page and in the AI investigation tab's read list, neither of which it
  times), and the image builds (the registries are blocked).

## 15. Rulings I30 to I37 and the Testing merge

SIGNOFF's last table (I30 to I40) sent what the I17 to I28 tracks left open to two tracks: the
source page and the severity table (I30 to I34) and the Console and Demo hunt flakes (I35 to
I37). I38 needs no code (the accelerant failures stay in section 13), and I39 and I40 are REC's;
I40's first step, merging `origin/Testing` into the round branch, ran here after the two tracks.
This section records the tracks, their verifiers, the three merges and their conflicts, the
gates and lanes on the merged head `c6293fdc` and what is still open for the records. It ran on
2026-12-25 from 09:01 to 10:27 UTC.

### 15.1 The two tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| src | I30 to I34 | `r21/p4-src`, `47595b5e` | `28d8bb27` I33 (VSRC1-3), a severity value too large for a float answers 422, never 500; `cff3216f` I32 (VSRC2-2), the golden table does not pin numeral key order on the Console side; `15c15acf` I30, a Configuration save sends the revision its draft started from; `d7f48e6c` I31 (VSRC2-1), a save puts the saved source in the list before its reload; `25485198` I34, the saved toast names the saved name and the save bar takes the toast clearance; `4a743df6` SRC notes; `063073af` VSRC3-1 (I30), Turn on, Turn off and Make primary send the revision the page reads; `47595b5e` SRC notes, second round |
| flake | I35 to I37 | `r21/p4-flake`, `37ff6ca9` | `495a3ca7` I36, the Demo hunt reads case picks a lead that kept its events; `ab22493f` I35, the Runbooks trials cases wait for the lazy Trials panel; `dea20290` I35, first-render lazy chunks load before the Console files that end early; `0c889c13` I37, the slow Hunts Schedule and case structure cases; `0896f62e` FIX notes and the I25 correction (V2-FLAKE-2); `cd15cb9f` NP-FLAKE-V1-1, the Advanced caps and icon target files; `3963fc33` NP-FLAKE-V1-1, the nine lazy children the first sweep missed; `1709d2cc` NP-FLAKE-V1-2, waits for the loaded page, not its first-load frame; `37ff6ca9` FIX notes, second round |

* **src.** `SourcePage` keeps the seed the draft was last reset from and that source's
  `updated_at`, and the Configuration tab sends that revision as `expected_updated_at`. An
  unedited draft follows a fresh read, and so does an edited draft that comes to read as the
  fresh source; any other edited draft keeps its starting revision, so someone else's change is
  refused with the existing alert, and Reload, Discard changes and Leave re-seed it. The header's
  Turn on, Turn off and Make primary send the revision of the source the page reads, carry their
  change into an edited draft and move the draft's revision forward only when they were built on
  it; a `409 source_changed` on one of them saves nothing, says so in a toast and reloads the
  list. `useSourcesData` gains `patchSource`, which puts the saved source into the Sources list
  before the reload (keeping `can_browse`, clearing another source's primary flag) and keeps it
  while a read that started before the save lands. `_map_value` refuses an integer outside 0 to
  1000 before `float()`. The golden table's comment says numeral key order is not pinned on the
  Console side, with a mixed-order case. The saved toast uses the returned name, and the save
  bar registers `useToastClearance`. The record is `SRC/AS-BUILT.md`, "I30 to I34" and its
  second round.
* **flake.** No product code changed. Every Console test file whose first render draws a
  `React.lazy` chunk and ends before the chunk lands now loads the chunk in a `beforeAll`, draws
  it once there, or waits inside the case for what it draws, and the cases a first-load frame
  satisfied wait for what only the loaded page draws (20 cases in five files): 58 Console test
  files and two new test helpers in all. The Demo hunt reads case takes the newest lead that kept
  its events and checks the rows' total against its references. The Hunts Schedule axe case waits
  for the second answer instead of sleeping, and it and "opens every tab" carry an explicit 15 s
  timeout with a comment, since what remains is CPU. The record is `FIX/AS-BUILT.md` section 8
  and its second round.

### 15.2 The verifiers' verdicts

The workflow record handed to this step holds both source verdicts in full and the flake track's
first verdict in full. It stops inside the flake track's final verdict, in the reasoning for I36,
so that verdict's I37 and the text of the new problem it names did not arrive; this step copied
what arrived and named what did not, with what that verifier's scratch folder shows. REC copied
the rest from the workflow record of the I30 to I37 tracks on 2026-12-26 (I45): the end of the I36
reasoning, the I37 verdict and the NP-FLAKE-V2-1 text below, each marked as copied afterwards, are
that verifier's own readings, shortened, with its scratch locations left out.

**Source page, first verifier** (on `4a743df6`): I30, I31, I32, I33 and I34 **fixed**.

* I30: with the base page, tab and route in a scratch copy, (a) someone else's change landing
  while the draft is edited and (d) the page's own Turn off after their change both fail, since
  the save sent their revision and was accepted; at the head both pass. (b) Turn off and (c) Make
  primary pass on the base too, because the base save already sent the page's current revision
  (VSRC1-1), so the brief's "each fails before" is not literally met, as the worker recorded; a
  variant that sends the draft's revision without the header move fails three cases, one that
  always moves it fails (d), and dropping the "reads as the fresh source" branch fails (e). In
  the browser, on the verifier's own seeded Demo with Demo Mode off: their rename and Turn off
  read through Test now, then Save, got `409` with the alert, and their name and state stayed
  stored; Reload showed their name, Turned on off and "No unsaved changes", and the next save was
  accepted with their revision. The same with their change not yet read got `409`, and Reload
  re-seeded the draft once the list landed. An edited draft then the page's own Turn off, then
  Save, was accepted with `enabled` false; Turn off then Turn on saved and stayed on; Make primary
  on a pull source then Save was accepted with `is_primary` true and the edited name; their change
  then the page's own Turn off was still refused.
* I31: both route tests fail with the base `Sources.tsx` (the list has no "Prod ES renamed" link,
  and the reopened field reads the old value) and pass at the head; case 2 fails again without the
  stale-read guard. In the browser, with every `GET /api/sources` held from before the first save,
  All sources opened with no dialog and listed the saved name, the reopened tab read it with "No
  unsaved changes" and More actions still listed Open in Logs, and the second save carried the
  first save's revision and was accepted.
* I32: no product change. The Vitest compares entries without the place of array-index keys and
  keeps every other key in table order; the new case is pinned as `high` then `1` by the backend
  test and `1` then `high` by the Console test. The old Vitest compared JavaScript order with
  JavaScript order, so there is no fail-before for this ruling; the contract test passes 45 of 45.
* I33: with the base `formats.py`, the golden case and the new route test fail with
  `OverflowError: int too large to convert to float`; at the head both pass. Against the real
  Demo server a 400-digit integer and its negative answered `422 source_severity_map_invalid`, and
  the parse preview with that map beside a ladder maximum answered `200`. Outside scope, a
  400-digit `severity_scale_max` answers a validation `422`, not a `500`.
* I34: the toast case fails on the base tab and the clearance case without the hook call. At
  1440 by 900 the toasts named the saved names, sat at 757 to 810 px with the bar from 842 px
  (`--soc-toast-clearance` 58px) and covered no button in 24 samples per theme; at 390 by 844 the
  clearance was 102px. Sampled every frame, a toast reached the buttons only in the first 5 to 9
  frames of the entrance slide, at opacity 0 to 0.41, never at rest.
* New: **VSRC3-1** (minor, Round 19 code): the header saves sent the whole source with no
  `expected_updated_at`, so a change someone else saved that the page had not read was
  overwritten, even while a draft was edited, and the Configuration save after it was accepted.
  In the browser the page's own Turn off stored the page's stale name with `enabled` false, and
  their rename was lost with no alert. **Fixed** in `063073af` (the header saves send the page's
  revision; a `409` saves nothing, says so and reloads the list).

**Source page, final verifier** (on `47595b5e`): I30, I31, I32, I33 and I34 **fixed**.

* I30: with the base page and tab in a scratch copy 7 of the 50 `SourcePage` cases fail (the I30
  refusal case, the Turn off after someone else's change, the two VSRC3-1 cases and the three I34
  cases). A header save that never moves the revision fails 3, one that always moves it fails 1,
  dropping `expected_updated_at` from the header body fails both VSRC3-1 cases, and re-seeding only
  when the draft equals the previous seed fails 1; at the head all 50 pass, and 52 of 52 twice more
  with the save-window file. In the browser, with a second signed-in context as someone else: (a)
  refused with the alert and Reload re-seeded; (b) and (c) accepted with `enabled` false and
  `is_primary` true; and VSRC3-1: an edited draft, someone else's unread rename, then the page's
  Turn off got `409` with the toast ("Hook vv was not turned off. Someone changed this source after
  you opened it, so nothing was saved. Their change is loading now; check it and try again."),
  shown above the save bar; their name stayed stored with the source on, the Configuration save got
  `409` with the alert, and Reload re-seeded the draft.
* I31: with the base `Sources.tsx` both route cases fail; at the head both pass. In the browser,
  with every `GET /api/sources` held after the first save, the list showed the saved name, the
  reopened page read it with "No unsaved changes" and its menu listed Open in Logs, Turn off and
  Remove source, the second save carried the first save's answer revision, and a header save in
  the window behaved the same way.
* I32: the entries are compared sorted by key and the order of the non-index keys separately;
  `indexKey` matches JavaScript's array-index rule, so a wrong value or key set still fails. 45 of
  45 in Vitest, and the backend contract passes.
* I33: with the base `formats.py` the golden case and the route test fail with `OverflowError`;
  at the head 167 pass across the contract, presets, severity map, parse preview and atomic upsert
  files, and 494 across the track's 15 files. Live, both 400-digit integers answered `422` with
  the shape sentence and nothing was stored; the parse preview answered `200`.
* I34: the toasts named the saved names; at 1440 by 900 the clearance was 58px and no toast or
  the stacked second toast covered a button in 25 samples over 5 s or on a scrolled page; at 390
  by 844 the clearance was 102px; the tour offer rested above the bar on both. Only the first frame
  of the slide-in reached the bar, as under every `StickySaveBar`.
* New: **VSRC4-1** (minor): the I31 route test's check that the saved source keeps the list's
  `can_browse` is hollow, since it only asserts that the More actions button exists, which renders
  for any manager. With `patchSource` changed to drop `can_browse` in a scratch copy the four
  source files still pass, 76 of 76; an added assertion that opens More actions and expects the
  Open in Logs item fails with the mutation and passes at the head. The product is right (the
  browser showed Open in Logs). **Open** (section 15.8): a test change for the track's owner, not a
  merge seam.

**Flakes, first verifier** (on `0896f62e`): I35 **partly**, I36 and I37 **fixed**.

* I35: its own scratch Vite plugin added a 400 ms top-level wait to each of the Console's 120
  dynamic import targets and drained the waits after each case with the act environment on.
  `Runbooks.trials` warned in 3 of 3 base runs (3, 3 and 4 warnings) and in none of 3 head runs,
  13 of 13 passing with no stderr. The 45 changed test files: on the base 39 warned and
  `SelectionCards` failed one case on a lookup made before the lazy cards drew; at the head none
  warned, 915 of 915 passing with no stderr. Each fix is at the root (no retry, sleep, skip or
  loosened assertion; the 29 modules the new hooks load are real dynamic import targets; each
  in-case wait is on a real element). The whole head suite under the gate (1,080 files, 12,985
  passed, 29 skipped) printed act warnings in exactly two files, the Advanced caps bounds and icon
  hit target files, both rendering the Advanced section's lazy investigator logs comparison and
  ending synchronously; they warned in 3 of 3 head runs and 2 of 2 base runs, so they predate the
  track. The six unhandled rejections in the `NavSidebar` files are the import cycle artefact the
  worker described. Strict runs 2, 3 and 4 in a row read 0 bytes of stderr (12,985 passed, 29
  skipped, 1,080 files, in 768, 604 and 660 s); run 1 failed on an older `Models.tab` flake while
  the verifier's other runs loaded the machine. The V2-FLAKE-2 correction says what the verifier
  asked.
* I36: with a scratch clock plugin, the old test failed at 22:30 and 22:40 UTC and passed at the
  other 47 half hours (the base file at 22:40 read 1 failed and 37 passed); the new test passed at
  all 48 half hours of 2026-12-24, and the whole head file 38 of 38 at 22:30, 22:40, 23:55 and the
  real time. The product is unchanged; the new assertion is stricter and fails loudly if no lead
  has references.
* I37: under a one-minute load of 6.5 to 7.6, three runs each, base then head, in ms: the Hunts
  Schedule axe case light 2,084, 1,921, 1,726 then 1,352, 1,505, 1,313, dark 1,263, 1,449, 1,367
  then 907, 821, 966; "opens every tab" 976, 936, 892 then 1,246, 1,115, 1,038; "Alt+5 opens
  Activity" 2,290, 2,344, 2,393 then 680, 519, 604. The fixed 500 ms sleep is now a real wait (a
  copy whose preview never answers fails it at 5 s), and the 15 s timeouts stay only where the
  rest is CPU.
* New: **NP-FLAKE-V1-1** (major): the sweep missed the Advanced caps bounds and icon hit target
  files, and FIX section 8 said it covered every such file. **Fixed** in `cd15cb9f` (the
  comparison chunk loads in a `beforeAll` and each case lets it draw in one empty async act); the
  worker's own import tracker then found nine more files of the same shape, **fixed** in
  `3963fc33`, and the FIX note was corrected in `37ff6ca9`. **NP-FLAKE-V1-2** (major): the
  `Models.tab` cost case waited on a tab the first-load frame already draws, then read the budget
  card before the catalogue answer landed. **Fixed** in `1709d2cc`, 20 cases in all in
  `Models.tab`, `Models.custom`, `Reports`, `Tuning.render` and `analytics-consolidation`, found
  with a setup that answers every mock 150 ms late; two cases that wait for the loaded page and
  then rely on mock answers settling in one microtask checkpoint stay as they are, since only the
  delay breaks them.

**Flakes, final verifier** (on `37ff6ca9`): I35, I36 and I37 **fixed** (the I37 verdict copied
afterwards from the workflow record).

* I35: its own gate held every cold lazy chunk 400 ms longer and, after each case, waited outside
  act for every lazy load the case left pending. The whole suite on the base `f61d4439` printed 88
  suspended-resource warnings in 45 files; at the head 2, in two files the track did not touch
  (`KeyGuideTrigger`, `Standup.facts.round21`), both artefacts of the gate (each case releases or
  awaits that chunk inside act and the extra hold pulls it apart; with the hold off, and in four
  plain runs under six busy loops at a load of 6 to 8, they print nothing). Every other base file
  is one the track changed, and none warns at the head. `Runbooks.trials` warned in 3 of 3 base
  runs on "reads a running trial under its state" and in 0 of 3 at the head; the first round's head
  against the head over the eleven files the second round changed read 15 warnings in 11 files
  before and none after, with and without the hold. Its setup that answers every mock 150 ms late
  over the five NP-FLAKE-V1-2 files failed 21 cases on the base and 1 at the head (the Reports
  rename and delete case, which does not depend on load without the delay). Every fix is at the
  root, and every removed line is replaced by an equal or stronger check. Three quiet strict runs
  in a row read exit 0 and 0 bytes of stderr, 12,985 passed and 29 skipped in 1,080 files each, in
  676, 614 and 634 s. The FIX note's I25 paragraph meets V2-FLAKE-2.
* I36: its own clock plugin, run from archive copies of the base and the head on 2026-12-24 at
  all 48 half hours plus 22:40, 22:45 and 22:50: the head passed 51 of 51; the base failed at
  22:30, 22:40, 22:45 and 22:50 with `{"rows":[],"total":0}` at the rows assertion and passed at
  the other 47. The whole head file passed 38 of 38 at 22:40 and at the real time. The product is
  unchanged; only the test changed (copied afterwards): it takes the newest lead that kept its
  event references and also checks that the rows' total equals that lead's reference count, and
  if every lead lost its references the lookup raises, so the test can still fail.
* I37 (copied afterwards): it timed the three cases on the base and the head, three runs each with
  the verbose reporter, while the machine was loaded the whole time (a strict run, its clock sweep
  and other Vitest runs, a one-minute load of 6.3 to 11.5 on four processors), in ms, base then
  head: "Alt+5 opens Activity" 4,125, 5,086 (failed at the 5 s limit) and 4,063, then 1,322, 1,339
  and 1,059; the Hunts Schedule axe case light 3,646, 5,115 and 4,587, then 2,428, 3,465 and 2,513,
  and dark 2,221, 1,926 and 1,829, then 1,785, 2,356 and 1,655; "opens every tab" 2,036, 2,089 and
  2,591, then 1,782, 2,272 and 1,607. The cheap cause was fixed where one existed: Alt+5 loads the
  chat chunk before the file and needs no timeout, and the Schedule case's fixed 500 ms sleep
  inside act is now a real wait for the second read to draw (the preview fixture reads 0 of 60 and
  the schedule fixture 10 of 60, so the wait tells the two answers apart). The two cases whose cost
  is processor-bound rendering (axe over the form, six tabs) carry an explicit 15 s timeout with a
  one line comment saying why, as I37 allows.
* New: **NP-FLAKE-V2-1** (minor, `Settings.health.test.tsx`), named in that verifier's I35
  reasoning; its text, copied afterwards: the case "with the grant, the section renders Health"
  fails under heavy load, because its `findByTestId('health-verdict')` wait, 1 s by default, has
  to cover the first, cold load of the lazy `HealthSection` chunk (`React.lazy` in
  `pages/settings/health.tsx`). The track did not touch the file and the problem predates it; it
  is not the act warning shape I35 names, but it has the same root cause, a cold lazy chunk inside
  a case. Its evidence: its first strict run at the head, with other Vitest runs and a pytest
  sweep beside it (a load of about 11), failed with exit 1 and 15,068 B of stderr ("Unable to find
  an element by: [data-testid="health-verdict"]", 1 failed of 12,985); alone at a load of 8 to 10,
  beside other Vitest work, the case failed 5 of 5 (1,033 to 1,071 ms); beside one other Vitest
  run (a load of 2 to 4.7) it passed 14 of 14, taking 705 to 952 ms of its 1,000 ms; idle it takes
  569 to 597 ms; a scratch copy that only adds a `beforeAll` loading `@/soc/health/HealthSection`
  read 725 to 778 ms under six busy loops, where the unchanged file read 1,095 to 1,490 ms. Its fix:
  load that chunk once in a `beforeAll`, as the I35 files do, and look at other cases whose default
  1 s wait covers a cold lazy chunk (it found only this one). Its text does not name the drill-down
  warning; that came from its scratch folder, which holds the failed run above (07:19 to 07:34 UTC)
  and a second loaded run, stopped part way, whose stderr holds an act warning from
  `spec-independent-drilldown.test.tsx` B34 ("An update to KpiDrilldownPanel inside a test was not
  wrapped in act"), a state update outside act rather than the suspended resource kind I35 swept.
  This step's three strict runs (section 15.4) did not show either. **Done**: ruling I43 took both
  with a sweep, fixed in `37f1838e`, `102f0af0`, `e23415fe` and `d3208e9d` and checked by two
  verifiers (section 17.2).

### 15.3 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/p4-src` | `47595b5e` | `4efb35c6` | none |
| 2 | `r21/p4-flake` | `37ff6ca9` | `4226e0c8` | none |
| 3 | `origin/Testing` | `1d5362b2` | `c6293fdc` | five files, below |

The two tracks touch disjoint files: src eleven (`formats.py`, two backend test files, the source
page, Configuration tab, `Sources.tsx`, their tests, the golden table and its Vitest, and
`SRC/AS-BUILT.md`), flake 62 (58 Console test files, two test helpers, one backend test
file and `FIX/AS-BUILT.md`).

**The Testing merge.** `origin/Testing` holds one commit on this round's base `dfbcd6bf`,
`1d5362b2` (PR #164), which re-dates the 0.2.1 records to 2026-12-23 in 13 files. The merge takes
Testing's 0.2.1 records: the CHANGELOG `[0.2.1]` heading dated 2026-12-23 (its body is the same on
both sides), `docs/releases/0.2.1.md`, `docs/releases/notes/0.2.1.json`, the generated What's new
page and Console notes (which `build_release_notes.py --check` reads as current after the merge),
the Round 20 REL note and release walk, ROADMAP, and its three Journal entries (2026-12-22 19:40Z
and 19:45Z, 2026-12-23 17:05Z). The round had changed none of those files except CHANGELOG, so
they merged without a conflict and now read exactly as on Testing. The five conflicts, each read on
both sides:

| File | This round | Testing | Resolution |
|---|---|---|---|
| `CHANGELOG.md` | the `[0.2.2]` Testing candidate placeholder above `## [0.2.1] - 2026-12-22` | `## [0.2.1] - 2026-12-23` | both: the `[0.2.2]` placeholder, then Testing's heading |
| `AGENTS.md`, section 10 | the Round 21 paragraph, then "The 0.2.1 release preparation is the newest release work (2026-12-21, re-dated 2026-12-22)" | "is the newest work (2026-12-21, re-dated 2026-12-22 and 2026-12-23)" | the Round 21 paragraph kept; the 0.2.1 paragraph keeps "newest release work" with Testing's dates; Testing's other re-date wording in the file merged cleanly |
| `docs/HANDOFF.md` | the date line 2026-12-22, the Round 21 bullet, the 0.2.1 bullet re-dated 2026-12-22 | the date line 2026-12-23 and the 0.2.1 bullet re-dated 2026-12-22 and 2026-12-23 | Testing's date line and 0.2.1 bullet, with the Round 21 bullet kept between them |
| `backend/app/knowledge/app_docs.json` and `manifest.json` | generated from this round's docs | generated from Testing's | regenerated with `build_app_knowledge.py` on the merged docs (1,562 chunks, Testing's 0.2.1 dates), never edited by hand |

After the merge the tree differs from Testing only by this round's work: the 0.2.1 records are
Testing's byte for byte. The generators then ran on the merged head and changed nothing, so there
is no regeneration commit:

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | no change; current, 1,562 chunks, with the five breadcrumb warnings section 11 records |
| `npm run gen:console-map` | no change |
| `npm run check:types` (`TLSOC_PYTHON` set to the backend interpreter) | no drift, 358 paths |
| `scripts/build_release_notes.py`, then `--check` | no change; current, 4 releases, newest update `0.2.2.2026-12` |
| `scripts/build_key_guides.py --check` | current, 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py --check` | current, 18 use cases |

No seam needed a code change: every gate and lane below passed.

### 15.4 Gates on the merged head

Every gate below ran on `c6293fdc`, the merged head; this note's commit after it changes no code.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 09:04:15 to 09:47:50 UTC, with the lanes of section 15.6 beside it from 09:05 to 09:15) | **19,044 collected: 19,002 passed, 42 skipped, 0 failed, 0 errors**, in 2,598 s; 5 more than section 13.4's 19,039, all the src track's (four golden cases in `test_severity_value_map_contract.py`, one route test in `test_source_upsert_presets.py`), with the same 42 skips. The Demo hunt reads case (I36) passed; no test reached the 900 s faulthandler bound, and the slowest were a 71 s setup (`test_investigator_logs_corpus.py`) and a 34 s call (`test_chat_golden_set.py`) |
| Runbook selection gate (`test_runbook_selection_gate.py`, the 12 `test_round21_selection_*` files and `test_runbook_selection_verdict_pressure.py`) | 14 files, 755 passed in 81 s, as section 13.4 |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean (ruff 0.16.9); clean with the CI pin too (section 15.6) |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `c6293fdca3827afa9948b2cd67fc3950cd47d83f`, `2026-12-25T09:15:16Z`) | clean, 3,907 modules, no warnings; entry chunk 310,337 B (section 15.7) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs (09:49 to 10:24 UTC): each 1,081 files, 13,028 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, nothing on stderr and no captured console output, exit 0, in 722, 695 and 668 s; one file and 16 tests more than section 13.4's 1,080 and 13,012, all the src track's (`SourcePage.test.tsx` 40 to 50, the new save window file's 2, the golden table's Vitest 41 to 45) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,562 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `f61d4439`, images left out, and on every commit message since `dfbcd6bf` (390 commits up to and including the records commit `2e1a4b59`, and the time correction after it) | 0 em or en dashes |
| Commit identity since `f61d4439` | every commit authored and committed by Claude with both trailer lines, except Testing's `1d5362b2`, the maintainer's commit through GitHub, which carries the same trailers |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 15.5 Failures and readings that are not merge seams

* **The backend suite read green.** Section 13.5's one failure, the Demo hunt reads case that
  depended on the time of day, is I36's. It passed here, though this run fell outside the 22:30 to
  22:50 UTC window in which the old form failed; the clock sweeps of both flake verifiers (section
  15.2) show the new form passing at every half hour.
* **No flake showed in the three strict runs.** They had the machine to themselves (a one-minute
  load of about 4, from Vitest alone), and none showed the `Settings.health` failure or the
  drill-down act warning NP-FLAKE-V2-1 names, nor the tours first-step Case Manager timeout the src
  track saw under parallel load. As sections 11.5 and 13.5 found, a clean run on a quiet machine
  proves little for a case that fails only under heavy load, so they stay open (section 15.8).
* **The entry chunk grew by 76 B** without an entry code change; section 15.7 traces it to the
  preload map.

### 15.6 Lanes

These ran on 2026-12-25 between 09:05 and 09:15 UTC on the merged head `c6293fdc`, the way section
9 records them: the backend interpreter (Python 3.11.18) with the proxy and AWS variables unset, a
fresh scratch PostgreSQL 16.15 cluster on a loopback port (run as the mapped unprivileged user, as
section 9 describes) and Redis 7.0.15 on another with no persistence, both stopped afterwards.
No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (no `vector.control` and no server headers here; the backend logged its one "RAG uses JSON cosine" warning) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 16 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4). The two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`); they and the two vector tests section 9 says prove less here (`test_a_float_near_tie_never_hides_the_best_chunk_on_any_path`, `test_pgvector_ranking_still_refuses_another_embedding_space`) need CI's `pgvector/pgvector:pg16` image |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped, in 8 s |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane -v` from the root | 64 ran, OK, none skipped |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 46 s with 74 ok lines, 37 for each scenario; the pinned v0.2.0 (`57eab676`) and self-forward scenarios read as section 9 records (0.2.0's saves drop the Round 19 case fields and the selection facts, which read not recorded; the pattern rule, `runbooks.selection.min_score` and the Teams channel's `adaptive_card` format survive; self-forward keeps every field). `backend/requirements.txt` is the same at the pin; the lane dropped its scratch databases |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 3 min 50 s beside the backend suite |
| Deploy and updater contracts | the invalid `DEMO_MODE` start; `docker compose config` on the standalone file (Docker Compose v5.7.1: quiet, JSON with the `jq` check, the service list); `python -m unittest discover -s updater/tests -v` in a fresh venv with pydantic 2.6.4 and httpx 0.27.0; `py_compile` of the updater, `build_upgrade_plan.py` and `compose_lifecycle_guard.py` | exit 2 with the expected message; the file is valid, the backend does not depend on the updater and the five services match; 109 tests OK, none skipped; compiles clean |
| Workflow and shell contracts | `check_ci_contract.py` and its unit tests in a fresh venv with PyYAML 6.0.2; ShellCheck 0.10.0 (checksum `6c881ab0...` verified) under actionlint v1.7.7, built with Go 1.24.7 (the job pins 1.23.6) from section 9's module downloads served as a local module proxy with the checksum database off; `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; actionlint reports nothing; 4 scripts, 0 failed |
| Python static correctness | ruff 0.12.5, the job's pin, `--no-cache --select E9,F63,F7,F82` over the four trees | all checks passed; it prints section 9's 12 warnings for the `E704` codes in `noqa` comments of `test_round15_wp4_es_mapping.py` |
| Help Center and docs | with the pinned MkDocs toolchain: `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,562 chunks; 4 releases; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated as the job builds) on a `git archive` of `HEAD`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run here, as in section 9: Bootstrap portability (macOS Bash 3.2; neither track touches
`scripts/bootstrap-updater.sh`) and the release image builds (the container registries are
blocked).

### 15.7 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,337 B** on `c6293fdc`, 76 B more than
section 13.7's 310,261 B, 8,649 B inside the 318,986 B budget and under the 400,000 B ceiling. The
base `f61d4439` built with the same stamp reads 310,261 B. With the chunk hashes taken out, the two
entry chunks differ only in the preload map (`__vite__mapDeps`): it lists one more file, the new
shared chunk `useToastClearance` (1,308 B), and the indexes after it move up by one. I34's save bar
on the source page registers the toast clearance hook, whose module until now only the Settings
grid and the dashboard grid imported and Rollup kept in the Settings grid chunk; with a third, lazy
importer Rollup gives it a chunk of its own. The entry's own code is unchanged. The flake track
changes no product file, and the Testing merge changes only the 0.2.1 date in the generated Console
notes, which are not in the entry. `bundle-first-paint` reads 43 of 43. The row is in
`ENTRY-LEDGER.md`.

### 15.8 Open for the records

**For a ruling or an owner**

* **VSRC4-1** (section 15.2): the I31 route test's `can_browse` assertion is hollow; the verifier's
  fix is to open More actions after the remount and assert the Open in Logs item, then press
  Escape. A test change only. **Done** under I42 (`3a4eb530`, section 17).
* **NP-FLAKE-V2-1** (section 15.2): the Settings Health case failed once in a strict run at a load
  of about 11, and a second loaded run printed a `KpiDrilldownPanel` act warning in the drill-down
  depth file; the verifier's text did not reach this step (section 15.2 holds it since). **Done**
  under I43 (section 17).
* **The Sources list's row toggles and bulk actions** (Round 19 behaviour, the SRC note): they still
  save without a revision. No draft is open while the list shows, so I30 holds; guarding them,
  with a bulk action's partial refusals, changes the list beyond I30. **Done** under I41: they and
  the setup wizard's Make primary send the revision the list read (section 17).
* **The tours first-step Case Manager case** (seen by the src worker and its first verifier): it
  times out at 5 s under parallel load on the base and the head alike, the I37 kind; it passed in
  the strict runs here. **Done** under I44 (`94972a49`, section 17).

**Records**

* Copy the missing verdict text from the workflow record: the flake track's final verdict from its
  I36 reasoning on, its I37 verdict and NP-FLAKE-V2-1; and, as section 13.10 still asks, the perf
  track's final verdict from its I22 on and both I24 to I26 flake verdicts. **Done**: the flake
  text in section 15.2 (I45), the perf and I24 to I26 text in section 13.2 (I40).
* `docs/sources/index.md`: a sentence that Make primary, Turn on and Turn off are refused the same
  way when the source changed elsewhere (the src track left it to the records step).
* The `CHANGELOG.md` `[0.2.2]` placeholder heading still reads 2026-12-22, above `[0.2.1]` dated
  2026-12-23; the frozen release preparation sets its date (I40). `docs/HANDOFF.md`'s date line
  now reads Testing's 2026-12-23.
* I38 needs nothing more: the accelerant failures stay in section 13.2.
* I39 and I40 are unchanged by this step, beyond I40's Testing merge, done here.

## 16. Closing gates

This step merged the three records parts into the round branch, regenerated what they made stale,
fixed the one seam the merge produced, and ran the closing gates in full on the head that holds
all of it, `daa9a944`. It then brought the figures in `AGENTS.md`, `docs/HANDOFF.md` and the 0.2.2
release page to that head and ran again the lanes and tests that read records or documentation.
It ran on 2026-12-25 from 11:14 to 12:47 UTC.

### 16.1 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/rec-a` | `768c4667` | `66af2732` | none |
| 2 | `r21/rec-b` | `d12f657f` | `5f873caf` | none |
| 3 | `r21/rec-c` | `6e3fe321` | `6dddeb7b` | none |

All three started from `bb070af5` and touch disjoint files: rec-a 27 (`CHANGELOG.md`, `ROADMAP.md`,
the 0.2.2 What's new notes and the three files generated from them, the 0.2.2 and 0.2 release
pages, the known limitations, twelve screenshots, the screenshot pipeline's manifest, steps,
capture and take scripts, its record test and `docs/development/screenshots.md`), rec-b 7 (the
Runbooks, Settings, Connect sources, Help Center home, design system and UI standard pages and
`docs/USAGE.md`) and rec-c 6 (`AGENTS.md`, `Journal.md`, `docs/HANDOFF.md`, this file's sections 6,
11.2 and 13.2, the research README and one line in `UIL/AS-BUILT.md`). The three worktrees were
clean and are removed.

### 16.2 Regeneration and the one seam

| Generator | Result |
|---|---|
| `npm run gen:console-map` | no change |
| `scripts/build_app_knowledge.py`, then `--check` | 1,562 to 1,608 chunks (rec-a's 0.2.2 release page, known limitations and What's new page, rec-b's pages), with the same five breadcrumb warnings section 6 lists; committed in `daa9a944`, after the seam fix below |
| `npm run gen:types`, then `npm run check:types` | no change; no drift (358 paths) |
| `scripts/build_release_notes.py`, then `--check` | current: 4 releases, newest update `0.2.2.2026-12-r21`; rewritten once by the seam fix |
| `scripts/build_key_guides.py`, then `--check` | no change; 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py`, then `--check` | no change; 18 use cases |

**The seam.** On the regenerated corpus, `test_app_knowledge.py` failed three cases, all for "How
do I start a runbook on a case?" asked by a Tier 1 analyst:
`test_start_runbook_answer_names_case_manager_take_action` (the answer opened with **What's new ›
Not yet released** instead of **Case Manager › Work the runbook**),
`test_round14_tasks_link_the_destination_they_reach` and
`test_app_help_tool_links_the_round14_destination` (both gained a second link, Settings ›
Integrations › Runbooks › Runbooks on cases). Neither records part could see it: rec-b ran these
tests on a corpus built from its own pages (1,563 chunks, passing), and rec-a's pages reached the
corpus only here. rec-a's highlight **Runbooks in trial show in Start runbook** scored 7.749 against
Case Manager's 7.659 in the index: it holds "start" three times (Start runbook twice and "starts its
published version") and "case" three times. The fix changes one word of the highlight's second
detail in `docs/releases/notes/0.2.2.json`, "starts its published version" to "uses its published
version", which says the same thing, and regenerates the What's new page and the Console notes from
it (`3220abbd`). Case Manager then scores 7.659 against 7.371. Before the fix the knowledge file
read 3 failed and 225 passed; after it, that file with the What's new, release notes and shipped
content tests reads 285 passed, and `scripts/test_build_release_notes.py` 24. The product's own
sentence ("It can be started on a case once it is published.", in `engine/runbook_runs.py` and the
Start runbook picker) is unchanged.

### 16.3 Gates on the closing head

Every gate below ran on `daa9a944`, the head after the merges, the seam fix and the regeneration.
The commits after it change records and documentation only (section 16.6).

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 11:17:47 to 12:02:49 UTC, with the build and the shorter checks beside it) | **19,056 collected: 19,014 passed, 42 skipped, 0 failed, 0 errors**, in 2,684 s; 12 more than section 15.4's 19,044, all of them `test_round20_rel_screenshots.py`'s cases for rec-a's twelve new screenshot targets (145 to 157 in that file), with the same 42 skips; one warning, the `SecurityWarning` that `test_round4_wave2_poller_manager.py` prints on `c6293fdc` too; no test reached the 900 s faulthandler bound, and the slowest were an 81 s setup (`test_investigator_logs_corpus.py`) and a 43 s call (`test_round12_case_aggregate.py`) |
| Runbook selection gate (`test_runbook_selection_gate.py`, the 12 `test_round21_selection_*` files and `test_runbook_selection_verdict_pressure.py`) | 14 files, 755 passed in 74 s, as section 15.4 |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean with ruff 0.16.9, and with the CI pin 0.12.5 (`--no-cache`), which prints section 9's 12 warnings for the `E704` codes in `noqa` comments |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `daa9a944332682aa7f8b2016812c0ed3d5945fc3`, `2026-12-25T11:18:02Z`) | clean, 3,907 modules, no warnings; entry chunk 310,341 B (section 16.5) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs (12:05 to 12:41 UTC): each 1,081 files, 13,028 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, nothing on stderr and no captured console output, exit 0, in 717, 712 and 726 s, at a one-minute load of 4 to 5 from Vitest alone; the same counts as section 15.4, since the records change no Console test |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,608 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12-r21`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `bb070af5`, images left out, and on every commit message since `dfbcd6bf` | 0 em or en dashes (415 commits up to `daa9a944`, and the records commits after it) |
| Commit identity since `bb070af5` | every commit authored and committed by Claude with both trailer lines, a blank line before them |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 16.4 Lanes

Since `c6293fdc` the tree changes records, documentation, screenshots, the screenshot pipeline, the
release notes and the knowledge corpus generated from them, and one count pin in
`test_round20_rel_screenshots.py`; no backend or Console source, workflow, shell script, deploy
file, updater file or requirements file changed. So the lanes that read records, documentation or
the shipped data ran again on the closing head, and the others stand as section 15.6 records them.

| Lane | What ran | Result |
|---|---|---|
| Help Center and docs | with the pinned MkDocs toolchain: `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,608 chunks; 4 releases, newest update `0.2.2.2026-12-r21`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the strict bundle built at `/docs/0.2/` with no warning and is consistent (app 0.2.2, docs 0.2) |
| Workflow and shell contracts, policy part | `check_ci_contract.py` and its unit tests in a fresh venv from `.ci/requirements.txt` (PyYAML 6.0.2, ruff 0.12.5); `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; 4 scripts, 0 failed |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated) on a `git archive` of `daa9a944`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers and names `0.2.2.2026-12-r21` as its newest update |
| Record and docs tests on the final head | the backend record, docs and release tests: every `tests/test_*` file whose name names records, docs, a release, What's new, the Help Center, shipped content, the knowledge corpus or screenshots, with `test_round16_xfr.py`, `test_runbook_model.py` and `test_runbooks_everywhere.py`, which read the docs too, on the tree this note is committed in | 49 files: 1,900 passed, 7 skipped, in 144 s |

Not run again, with section 15.6's readings standing: the PostgreSQL and Redis acceptance, the
verdict stability gate, the rollback lane and its unit tests, the Hunt evaluation gate, the deploy
and updater contracts, actionlint and ShellCheck, and the backend startup smoke. Not run here, as
in section 9: Bootstrap portability and the release image builds.

### 16.5 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,341 B** on `daa9a944`, 4 B more than
section 15.7's 310,337 B, 8,645 B inside the 318,986 B budget and under the 400,000 B ceiling.
`c6293fdc`, built in a scratch copy with a stamp of the same lengths, reads 310,337 B again. With
the chunk hashes and the build SHA taken out, the two entry chunks differ in one constant, the
newest What's new update id: `0.2.2.2026-12`, the placeholder, became `0.2.2.2026-12-r21` (I40),
the four characters the ledger's allocation kept for the 17-character id. No entry code changed.
`bundle-first-paint` reads 43 of 43. The row is in `ENTRY-LEDGER.md`.

### 16.6 Records brought to the closing head

* One figures commit brings `AGENTS.md` (the section 7 and 8 counts and the Round 21 baseline),
  `docs/HANDOFF.md` (the Round 21 bullet's status and figures, and the quick start counts) and
  `docs/releases/0.2.2.md` (Verification evidence) to the figures above; the edited release page is in the knowledge corpus, so the corpus was regenerated after it in its own commit (`7addc952`, then `8b8b139e`; still 1,608 chunks, and `test_app_knowledge.py` 228 passed).
* Section 9's Help Center row said section 6 names one of the five breadcrumb warnings; it now
  says section 6 lists all five.
* The record writers' Journal entries (REC part B at 10:46Z, REC part C at 10:55Z, REC-A at
  11:13Z) and this step's entry follow the 10:27Z entry, in timestamp order.

### 16.7 Open after the close

**For a ruling or an owner**, unchanged from section 15.8: VSRC4-1 (the hollow `can_browse`
assertion), NP-FLAKE-V2-1 (the Settings Health case and the drill-down act warning, seen only
under heavy load; neither showed in this step's three strict runs, at a load of 4 to 5), the Sources list's row toggles and bulk actions, which still save
without a revision, and the tours first-step Case Manager case under parallel load. **All four
done** since, under rulings I41 to I44 (section 17): VSRC4-1 by I42, NP-FLAKE-V2-1 by I43, the
list's switches and bulk actions by I41 and the tours first-step cases by I44.

**Records**

* Section 15.2 still lacks the flake final verifier's I37 verdict and the text of NP-FLAKE-V2-1,
  and section 3 the three fix tracks' second verdicts: the workflow records that hold them were not
  handed to the records step. **Done** under I45: REC copied both from the workflow records on
  2026-12-26 (sections 3 and 15.2).
* The Journal has no entries for the wave 3 work (REC part C's note).
* `docs/analyst/case-manager.md` has no Why this runbook paragraph: any addition to its Work the
  runbook section fails the knowledge routing cases of section 16.2, so the detail lives on the
  Runbooks page (REC part B).
* The `CHANGELOG.md` `[0.2.2]` placeholder heading, the notes' release date, the update's date and
  `docs/releases/0.2.2.md` are dated by the frozen release preparation (I40).
* Pending, as `docs/releases/0.2.2.md` lists: the round's pull request CI and the `Testing` push
  run, the release image builds, the frozen release preparation, the promotion to `main`, the tag,
  exact-tag CI and the signed-release run.

### 16.8 The records review

A records verifier read the records added since `dfbcd6bf` on `96ee3524` and checked 51 claims (46
held), the open items of sections 8, 11.8, 13.10, 14.6 and 15.8, PLAN 5.11's lists, the What's new
images, the Journal, style and the generators. It found one blocker, one major and seven minors
(REC-V1 to REC-V9). Each is fixed in the records; no code changed.

| Id | Record | Fix |
|---|---|---|
| REC-V1 | `docs/reference/api.md`, How a runbook is chosen | it said Round 21 adds "a choice of method"; it now says the setting has four built methods, Rules is the only one that can be chosen in this release, and the reads show what the others would choose (I40) |
| REC-V2 | `RBS/AS-BUILT.md` section 44 | notes marked "Corrected under I39" at *What the aim reads now* and at the fourth round's REC hand-off: on an idle machine every method's code path read about 13 percent higher at p95 than `08248fa4` in one hour (section 13.8) and no slower in another (section 14.5), and Rules alone 11 to 16 percent higher in both, so the I22 (c) aim is not met for every method's code path in every reading |
| REC-V3 | `AGENTS.md`, the Round 21 bullet | the churn sentence reads from about the same to about 13 percent higher at p95, and Rules alone about 11 to 16 percent higher |
| REC-V4 | known limitations, Loading has a few bounds | the Cyber Defence Center read ready later in one paired run (209 against 148 ms) while the medians of three runs overlap (168 against 180 ms, `UIL/MEASURE.md`) |
| REC-V5 | known limitations, Runbook selection timings | the event loop clause names each idle hour: the code before the caches read about the same in one (109 to 177 ms) and lower in the other (106 to 121 ms, where this release read above it in six of nine rounds) |
| REC-V6 | section 16.2 | before the seam fix the knowledge file read 3 failed and 225 passed (it holds 228 tests), not 261 passed |
| REC-V7 | sections 9 and 13.6 | the loopback addresses and ports, the server binary and header paths and the startup smoke's Redis port are gone, worded as section 15.6 words them |
| REC-V8 | `Journal.md` | a wave 3 retrospective entry from `WAVE3.md` and `W3FIX.md`, dated when it was written; this closes section 16.7's Journal item |
| REC-V9 | `CHANGELOG.md` | the `[0.2.2]` placeholder heading reads 2026-12-25, no longer before 0.2.1's 2026-12-23; the frozen release preparation still sets the tag date (I40) |

The known limitations changes made the knowledge corpus stale; it was regenerated in its own commit
(1,608 chunks, the same five breadcrumb warnings). The Console map, the types, the release notes,
the key guides and the hunt use cases did not change. Section 16.7's other items stand.

A second records verifier checked the nine fixes on `995c54f7` and found each fixed, with three
minor wording problems of its own, fixed in the records by the orchestrator:

| Id | Record | Fix |
|---|---|---|
| REC-V2V-1 | `Journal.md`, the wave 3 retrospective | its Status line said INT sections 9 to 14 ran the image builds later; they ran the PostgreSQL lane, the rollback scenarios and the idle timings, and the image builds are still not run here |
| REC-V2V-2 | `RBS/AS-BUILT.md` section 44 | a third note marked "Corrected under I39" after "Its code path is no slower (the paused readings)": at p95 Rules alone with the collector paused read 3.34 against 2.86 ms in one idle hour (section 13.8) and the same in the other (section 14.5) |
| REC-V2V-3 | `docs/reference/api.md`, How a runbook is chosen | the trials-affected read does not show what another method would choose, so the sentence now names the case selection read and Compare |

## 17. Rulings I41 to I44

SIGNOFF's last table (I41 to I45) sent what the I30 to I37 tracks and the records review left open
to two tracks: the Sources list and the save window test (I41 and I42) and the Console load flakes
(I43 and I44). I45 is REC's. `origin/Testing` holds nothing this round's branch lacks (its one
commit, `1d5362b2`, merged at `c6293fdc`), and `origin/claude/round21` was `8789c1c7`, this step's
base, so neither was merged. This section records the tracks, their verifiers, the two merges and
the regeneration, the gates and lanes on the merged head `848b3b13`, the entry chunk and what is
still open for the records. It ran on 2026-12-26 from 00:27 to 01:53 UTC.

### 17.1 The two tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| list | I41, I42 | `r21/p5-list`, `213093e6` | `3a4eb530` I42 (VSRC4-1), the save window test opens More actions and reads Open in Logs; `11501b25` I41, the Sources list's switches, Make primary and bulk actions send the revision; `2561d7c0` I41, the setup wizard's Make primary sends the revision the list read; `b2cf2dfd` I41 docs, the Sources list's switches and bulk actions are refused the same way; `63af1841` SRC notes; `2d34481e` NP-LIST-V1-2, the list revision test waits for the list's sources; `2c8b6293` NP-LIST-V1-3, the wizard's refused Make primary names the source and reloads; `385d9ba9` NP-LIST-V1-3, the wizard's refusal path keeps fewer entry bytes; `213093e6` SRC notes, second round |
| flake | I43, I44 | `r21/p5-flake`, `1d39be64` | `37f1838e` I43 (NP-FLAKE-V2-1), the Settings Health case loads the Health section and its groups before the file; `102f0af0` I43 (B34), drill-down B19 and B30 get the CPU budget B21 has; `e23415fe` I43 sweep, cases whose one second wait covered a cold lazy child load it first; `d3208e9d` I43 sweep, cases whose one second wait covered a chunk loaded on mount or first use load it first; `94972a49` I44, the tours first-step cases load their pages before the file; `99aef86f` FIX notes; `5cfcb1d5` NP-FLAKE-V1-R2, `login.quiet` loads the code step before the file; `03d809ff` I43 sweep, `appshell.search` presses Escape only once the palette is Radix's top layer; `1d39be64` FIX notes, second round (NP-FLAKE-V1-R1, NP-FLAKE-V1-R2) |

* **list.** The Sources list's shared save helper in `pages/Sources.tsx` (a row's Enabled switch,
  Make primary from the row menu and the phone rows, and the bulk Turn on and Turn off) and the
  setup wizard's Make primary (`pages/Wizard.tsx`) send `expected_updated_at`, the `updated_at` of
  the source as the list read it. A `409 source_changed`, read by `changedElsewhere` in
  `pages/sources-primary.ts`, which the list and the wizard share, saves nothing for that source,
  puts the switch back, names the source in a toast in the source page's VSRC3-1 words with list
  wording (`changedSentence`: "Quiet ES was not turned off. Someone changed this source after the
  list loaded, so nothing was saved. The list is reloading; check it and try again.") and reads
  the list again; a bulk action counts its refusals apart from its port conflicts and failures and
  names one. The other Console writers that rewrite an existing source were checked: the source
  page's header saves (VSRC3-1) and its Configuration tab (I30) already send a revision, the Add
  flow's save sends the revision it opened with, the Settings save leaves `sources` out of its
  patch, and no Console code calls `setSourceSecrets`. The I31 save window test now opens the
  reopened page's More actions and reads its Open in Logs item. `docs/sources/index.md` and
  `docs/USAGE.md` say the list's switches and bulk actions are refused the same way. The record is
  `SRC/AS-BUILT.md`, "I41 and I42" and its second round.
* **flake.** No product code changed: 64 Console test files, two test helpers
  (`__tests__/login-chunks.ts`, new, and `dashboard/__tests__/widget-chunks.ts`) and
  `FIX/AS-BUILT.md`. The Settings Health case loads the Health section and its groups chunk in a
  `beforeAll`. Drill-down B19 and B30 carry an explicit 15 s budget with a one line comment, as
  B21 did, since each is processor work from start to end, so neither runs on into the next case.
  A sweep under three scratch lazy gates found the cases whose default one second wait covered a
  cold chunk loaded lazily, on mount or on first use; each file loads that chunk once in a
  `beforeAll` with a comment naming I43, and the three files that check a chunk loads only when
  needed wait for it inside the case instead. `login.quiet` loads the code step, and
  `appshell.search` waits for the palette's dialog to carry `pointer-events: auto` before each
  Escape. The tours first-step file loads its six pages and the Trials panel in a `beforeAll`
  with a 60 s hook limit, so a case only renders. The record is `FIX/AS-BUILT.md` section 9, with
  its load envelope table.

### 17.2 The verifiers' verdicts

The workflow record handed to this step holds both of the list track's verdicts in full and the
flake track's first verdict in full. It stops inside the flake track's final verdict, in its
reasoning for I43 ("Under load, every"), so that verdict's I44, its new problems, its tests and
its Journal entry did not arrive; the flake worker's second round summary stops inside its Journal
entry's Status line ("Left for a ruling: the RunbookEdit"), and the worker's first round summary
is not in it. What follows copies what arrived and names what did not. REC copied the rest from
the workflow record of the I41 to I44 tracks on 2026-12-26 (I45): the end of the final verifier's
I43 reasoning, its I44 verdict, its new problem and its tests, marked as copied afterwards below,
are that verifier's own readings, shortened, with its scratch locations left out. Its Journal
entry, the flake worker's first round entry and the whole of its second round entry are in
`Journal.md` (17:00Z and 21:59Z on 2026-12-25, 00:28Z on 2026-12-26).

**Sources list, first verifier** (on `63af1841`, base `8789c1c7`): I41 **fixed**, I42 **fixed**.

* **I41.** The Sources list's shared upsert helper now sends `expected_updated_at`, taken from the
  source as the list read it. That covers the row Enabled switch, Make primary from the row menu
  and the bulk Turn on and Turn off. The setup wizard's Make primary sends it too. The verifier
  re-ran the 5 new cases at that head: 5 of 5 pass. Fail before: in a scratch copy with the base
  `Sources.tsx` and `Wizard.tsx`, all 5 fail. Mutations at the head: with `changedElsewhere`
  always false, all 4 list cases fail; with no reload after a row switch refusal, the row switch
  case fails; with no reload after a Make primary refusal, the Make primary case fails; with no
  list re-read after a wizard 409, the wizard case fails. So the tests check the toast and the
  reload, not only the body. Browser check on its own seeded Demo, with Demo Mode turned off and
  real sources (three webhooks, two Elasticsearch pull sources), a second actor renaming sources
  through the API that the list had not read: the list's Turn off of Bravo was refused (it sent the
  old revision, and the toast read "Bravo webhook was not turned off. Someone changed this source
  after the list loaded, so nothing was saved. The list is reloading; check it and try again."),
  their rename was kept, the source stayed on and the list reloaded with their name, and the next
  switch was accepted on their revision; Make primary on the pull source Lake was refused with the
  matching sentence, their rename kept and Prod still primary; a bulk Turn off of Alpha and Charlie,
  with Charlie renamed elsewhere, read "1 turned off, 1 not. Charlie webhook changed after the list
  loaded, so nothing was saved for it.", Alpha turned off and Charlie kept their name and stayed
  on. The source page still behaves as I30 and VSRC3-1 made it: a header Turn off after a rename
  elsewhere is refused with its own sentence and loads their change, and the next header save is
  accepted; a Configuration save after a rename elsewhere shows the conflict alert and keeps their
  name. The sentences in `sources/index.md` and USAGE match the code and what it saw. It also
  confirmed the worker's recorded server behaviour: a list switch on a source someone deleted after
  the list loaded answers 200 and creates the source again. As the ruling is worded the list sends
  the revision exactly as the page does, so the verifier rated it fixed and reported the server-side
  gap separately (NP-LIST-V1-1).
* **I42.** In a scratch copy with `patchSource` in `pages/Sources.tsx` changed to `const next =
  saved;`, the base save window test still passed 2 of 2 (the old check was hollow) and the new one
  failed 1 of 2 ("Unable to find an accessible element with the role menuitem and name Open in
  Logs"); with the real code the new file passes 2 of 2. The new step opens the reopened page's More
  actions with Enter, finds Open in Logs inside the menu and closes it with Escape before the second
  save. It passed in all 5 strict runs beside three busy loops and in the full strict run.
* **New problems.**
  * **NP-LIST-V1-1** (major, `backend/app/api/routes.py`). Someone else's Make primary on another
    source is never refused, by the list or by the source page. The upsert route clears the old
    primary with `model_copy(update={"is_primary": False})`, which keeps that source's
    `updated_at`, so a list or page save built on the reading from before the change carries a
    matching revision; it is accepted with `is_primary` true from the stale reading, the old source
    is made primary again and the other person's choice is silently undone, and a Turn off ends
    with a turned off source as the primary source. Evidence: with Prod search primary and the list
    loaded, a second actor made Lake search primary through the API; Prod's `updated_at` stayed
    exactly the same and its `is_primary` became false; the list's Turn off of Prod search sent
    `{enabled: false, is_primary: true, expected_updated_at: <the unchanged revision>}`, the server
    answered 200 and the toast read "Prod search turned off"; stored afterwards, Prod is primary and
    turned off and Lake is no longer primary; the source page header's Turn off on Prod gave the
    same result, so the gap predates this track (VSRC3-1). The new docs sentences say the list and
    page saves are refused when the source was changed elsewhere, and this case is not. Proposed
    fix: in `upsert_source._apply`, give a fresh `updated_at` to every source whose `is_primary` it
    clears, with a route test that a save with the demoted source's old revision answers `409
    source_changed`; the Console then refuses with its existing sentences, with one short window
    (a save of the old primary on a page opened before the list reload lands is refused once); or
    record a known limitation by ruling. **What became of it:** the route is outside the list
    track's files, so the second round left it for a ruling. The worker ran the proposed fix on a
    scratch copy of the backend: a route test (Prod primary, Lake made primary, then a stale Turn
    off of Prod) answers 200 on the unpatched route and `409 source_changed` with the fix, Lake
    still primary and Prod unchanged; on the patched copy the 14 files that save sources and read
    the primary flag, `test_source_upsert_atomic.py` and that test (270 tests), and the 4 files that
    read source audit rows or the revision refusal with the Demo read-only file (261 tests) pass.
    Still open (section 17.9).
  * **NP-LIST-V1-2** (major, `pages/__tests__/Sources.list-revision.round21.test.tsx`). All four
    new list cases could fail with correct code: `listed()` waited only for the table named
    Sources, which the list draws, header and loading rows, during its first load, and each case
    then looked rows up and called `server.changeElsewhere` before the list had read the original
    sources. Evidence: 1 failure in 5 strict runs of the three new files beside three busy loops
    ("Unable to find an accessible element with the role link and name Quiet ES", the page showing
    only the header row); with `listSources` delayed by 150 ms in a scratch copy all 4 cases fail
    the same way, and with `listed()` also waiting for a row link all 4 pass. **What became of
    it:** fixed in `2d34481e`. `listed()` waits for the Prod ES row link inside the table, and the
    mock list read takes 25 ms so the loading rows draw in every case; with the old wait and the
    delay kept, all 4 cases fail ("Quiet ES", "Actions for Broken ES", and twice "Select row
    es-1"), and with the new one they pass, and passed 5 of 5 strict runs beside three busy loops,
    8 of 8 tests each time.
  * **NP-LIST-V1-3** (minor, `pages/Wizard.tsx`). When the wizard's Make primary was refused, the
    panel "Couldn't update data sources" showed the server's sentence "Someone changed this source
    after you opened it. Reload it to see their changes." The step then read the list again by
    itself, but the panel stayed and still told the person to reload a list that already showed
    their change, and it did not name the source. Proposed fix: on a 409 with `source_changed`,
    a sentence that names the source and says the list has reloaded, in the list's wording, or
    clear the panel once the reload lands and show the sentence as a toast. **What became of
    it:** fixed in `2c8b6293` and `385d9ba9`. On `409 source_changed` the wizard shows the Sources
    list's sentence as a toast ("Lake search was not made the primary source. Someone changed this
    source after the list loaded, so nothing was saved. The list is reloading; check it and try
    again.") and reads the list again; if that read fails, the step shows only "The list didn't
    refresh" with Reload list; any other failure keeps the step's error. The check and the
    sentence moved to `sources-primary.ts`, shared by the list and the wizard, and `385d9ba9`
    shortened the check to one optional chain on the error body with the same behaviour. Both
    wizard cases fail on the first round's `Wizard.tsx` and `sources-primary.ts` (a copy with the
    toast assertions removed also fails both, on the stale heading and on the missing "The list
    didn't refresh"), and pass at the head; a never-matching `changedElsewhere` fails all 6 list
    and wizard cases.
* **Its tests.** New and changed tests 7 of 7 at the head; fail before on the base files 5 of 5;
  the four mutations above; I42 hollow on the base and failing with `can_browse` dropped. Strict
  runs of the three new files beside three busy loops: 4 of 5 green (the fifth is NP-LIST-V1-2);
  the list file alone at a load of about 14: 12 of 12 green. The strict harness on the Sources,
  source page and Wizard files and the grammar, spelling and Demo guards: 41 files, 477 tests, no
  stderr. One full `npm run test:strict` at a load of 9 to 18: 1,082 of 1,083 files and 13,005 tests
  passed with 29 skipped, the one failure a timeout in the drill-down depth spec's B30 (the I43
  area, not this track). `tsc --noEmit` and eslint on the 5 changed files clean; stamped entry
  310,487 B and `bundle-first-paint` 43 of 43; the 12 backend files that read the edited docs, 471
  passed; ruff clean; `check_docs` 103 pages; the knowledge corpus stale only at
  `sources/index#the-sources-page`, as expected from the docs change; dash and spine checks clean.

**Sources list, final verifier** (on `213093e6`): I41 **fixed**, I42 **fixed**.

* **I41.** It reviewed `8789c1c7..213093e6` in full. The list's upsert helper (row Enabled switch,
  Make primary from the row menu and the phone rows, bulk Turn on and Turn off) and the wizard's
  Make primary send `expected_updated_at` from the source as the list read it; a `409
  source_changed` is detected by `changedElsewhere`, shared by the list and the wizard; the refusal
  saves nothing, reverts the switch, shows `changedSentence` and reloads, in the source page's
  VSRC3-1 grammar with list wording; bulk counts refusals apart from port conflicts and failures
  and names one source. Every other upsert caller was checked: the source page's header saves and
  `saveDraft` already send a revision, and the Settings save leaves sources out through
  `NON_EDITABLE_KEYS`. Fail before, in a scratch copy: the base `Sources.tsx`, `Wizard.tsx` and
  `sources-primary.ts` fail all 6 new cases (4 list, 2 wizard); with the revision and toast
  assertions stripped, the 4 list cases still fail on the base (`toast.success` is called and the
  overwrite happens), so the tests catch the overwrite itself, not only the request body;
  `changedElsewhere` forced never to match fails 6 of 6; the first round's `Wizard.tsx` and
  `sources-primary.ts` fail both wizard cases (NP-LIST-V1-3); the old table-only wait in `listed()`
  fails 4 of 4 (NP-LIST-V1-2), and the fix waits for data, with no retry or longer timeout. At the
  head the 3 files pass 8 of 8, and 6 of 6 runs under its own load harness (three busy loops, the
  strict runner, a load of 5 to 10 on four processors). Browser, its own seeded Demo with Demo Mode
  off, 3 real webhook sources and 2 pull sources, each rename from a second signed-in context the
  list had not read: a row Turn off of Webhook Bravo sent the old revision, got `409
  source_changed` and the exact toast, the list reloaded showing "Webhook Bravo renamed elsewhere"
  still on, and the stored source kept their name and `enabled` true, and the next switch was
  accepted; Make primary from the list on the pull source Lake B was refused with "Lake B was not
  made the primary source. ...", Lake A still primary and their rename kept; a bulk Turn off of
  Webhook Alpha and Webhook Charlie (Charlie renamed elsewhere) read "1 turned off, 1 not. Webhook
  Charlie changed after the list loaded, so nothing was saved for it.", Alpha off and Charlie on
  with their name; the wizard's Make primary (rerun from Settings) showed the list's sentence naming
  Lake B, no step error, their name and nothing saved; the source page header Turn on after a
  rename showed the VSRC3-1 toast and then was accepted; the Configuration tab after a rename showed
  the I30 conflict alert, and Reload showed their change; a page save and then straight back to the
  list let the list's switch on that source be accepted (the I31 window); with Demo Mode back on,
  every Demo row's switch is disabled, labelled "Managed by Demo Mode", and no POST is sent. The
  `sources/index.md` and USAGE sentences match the code and the browser. The caveat, not new:
  NP-LIST-V1-1 remains open for a ruling. A source someone else demoted from primary keeps its
  revision; reproduced in the browser (the other context made Lake B primary, then the stale list's
  Turn off of Lake A was accepted with `is_primary` true, so Lake A became primary again and Lake B
  was demoted), and in a scratch route test (200 before, and 409 with the primary unchanged after
  the proposed bump of the demoted source's `updated_at`). Until that ruling, the old and new doc
  sentences overstate for that case and for a source someone else deleted.
* **I42.** The first case of `Sources.save-window.round21.test.tsx`, after the remount, opens the
  reopened page's More actions with Enter, asserts the Open in Logs menu item and closes the menu
  with Escape. In a scratch copy with `patchSource` changed to `const next = saved;` the head test
  fails 1 of 2 ("Unable to find an accessible element with the role menuitem and name Open in
  Logs") and the base test passes 2 of 2, which confirms the old assertion was hollow. At the head
  without the mutation the file passes 2 of 2, and 6 of 6 runs under its load harness beside the
  other two files.
* **New problems.**
  * **NP-LIST-V2-1** (major, `pages/Wizard.tsx`). The track adds 422 B to the entry chunk, against
    ruling W1's allowance of 0 B for every package other than UIG2 and TOUR. The wizard is eager,
    so its revision, refusal check, sentence and refusal path are all entry code; the worker
    disclosed this, but it breaks a binding ruling until the merge step rules on it. Evidence: its
    own `vite build` in scratch copies with CI-length stamps read 310,341 B on the base `8789c1c7`
    and 310,763 B at the head `213093e6`, +422 B, with the same 285 chunks and an identical
    175-entry preload map, so all 422 B are entry code; the first round's revision-only wizard
    change cost 109 B; SIGNOFF W1 reads "UIG2 at most 80 B, TOUR at most 350 B, every other
    package 0 B, reserve at least 150 B"; the total stays inside the 318,986 B budget. Proposed
    fix: either a ruling that accepts the bytes, with an ENTRY-LEDGER row, or the refusal path
    taken out of the entry by loading the check and the sentence through a dynamic import on the
    error path only, which leaves about the 109 B revision line and an import stub in the entry.
    **What became of it:** this step is not a ruling. The merged head reads the same 310,763 B
    (section 17.8), the ledger row records it, and whether the 422 B stand is open for a ruling
    (section 17.9).
  * **NP-LIST-V2-2** (minor, `pages/Sources.tsx`). The list's own saves never put the returned
    source back into the list (no `patchSource`, unlike the page's I31 rule). A second save on the
    same source built before the list reloaded is refused, and the toast says "Someone changed
    this source after the list loaded" when the only change was the viewer's own; nothing is
    overwritten. The Make primary confirm dialog keeps its snapshot (`pendingPrimary`) after the
    reload lands, so the window lasts as long as the dialog is open. Evidence: a scratch test on
    the track's mock revision server, not committed: Broken ES turned off from its switch with the
    list read slowed to 600 ms, then the same row's menu, Make primary, a 900 ms wait so the reload
    had landed, and confirm; the second POST carried the pre-toggle revision with `enabled` false,
    and the result was 409 with "Broken ES was not made the primary source. Someone changed this
    source after the list loaded, so nothing was saved. The list is reloading; check it and try
    again.", with nobody else changing the source. The same applies to a bulk action on a just
    toggled selected row before its reload lands; a failed reload is safe (the table is replaced by
    "Could not load sources" with Retry, checked in the browser). Proposed fix: after a successful
    list save, put the returned source into the list with `patchSource`, as the page's
    `onSourceSaved` does; have `setPrimary` read the row's current version from the list by id
    rather than the dialog's snapshot; add a test that the viewer's own switch, then Make primary
    on the same row, is accepted. **What became of it:** no round followed; open (section 17.9).
* **Its tests.** The 3 new or changed files 8 of 8 at the head; the fail before runs above, each
  passing at the head; its load harness 6 of 6 runs at a load of 5 to 10; the strict harness over
  the sources, Sources, SourcePage and Wizard files, the console grammar, copy spelling, fact
  grammar and UIG2 grammar guards, both Demo guards, the tours and `src/lib/__tests__`: 96 files,
  1,187 tests, exit 0; the other 61 files that mention Wizard or Sources, 40 files (1,020 passed, 29
  dist-only skips) and 21 files (288 passed); `tsc --noEmit` and eslint on the 6 changed Console
  files clean; stamped builds 310,341 B on the base and 310,763 B at the head with the same 285
  chunks and preload map; the 12 backend doc and record readers 471 passed; the scratch route test
  for NP-LIST-V1-1 200 unpatched and 409 with the bump; ruff clean; `check_docs` 103 pages; the
  knowledge corpus stale only at `sources/index#the-sources-page`; dash check over the diff and all
  9 commit messages and the spine diff against `dfbcd6bf` clean; all 9 commits with the house
  identity and both trailers; its own Demo stopped by its process group.

**Load flakes, first verifier** (on `99aef86f`, base `8789c1c7`): I43 **fixed**, I44 **fixed**.

* **I43.** It reviewed `8789c1c7..99aef86f` in full: 66 test files or test helpers and FIX
  AS-BUILT section 9, no product code, an empty spine diff. Every change is a `beforeAll` preload
  of the chunk a default wait covered, or a processor budget under I44's terms; none is a retry,
  sleep, skip, longer `findBy` or `waitFor`, or loosened assertion. It built its own scratch gate:
  every dynamic `import()` of a product module goes through a hold, a module never evaluated in the
  file resolves no sooner than 1.5 s, a later import joins a hold already in flight (as vite-node
  joins a module's pending promise), and mocked and already evaluated modules pass at once; its
  load harness was N copies of a file beside six busy loops. (a) The verdict draws only once both
  the lazy `HealthSection` and the `HealthGroups` chunk are in (`HealthSection.tsx` sets the data
  to null while the groups are undefined), so preloading both is the root fix. At one copy beside
  six loops (load 7.9 to 9.1), the base failed the case in 4 of 4 runs and the head passed 7 of 7
  in 4 of 4; under its gate at idle the base failed it and a sibling case and the head passed 7 of
  7; an instrumented scratch copy at idle shows the verdict 551 ms after render cold and 224 ms
  with the chunks warm. Limit: at two copies a side (load 4.5 to 14.5) the head still failed the
  case in 8 of 8 with no chunk held; the instrumented copy at that load shows the health read
  starting about 3.0 s after render and the verdict at 5.5 to 6.1 s, so what is left is the
  Settings page's own async render chain under processor starvation, not a chunk. (b) The root
  cause was confirmed independently: at idle with B30's limit lowered to 1.2 s, B30 is cut and its
  body runs on into B34, which fails on `pointer-events: none`, and into B48. Under its gate the
  file's durations are unchanged (B30 1.64 s idle), so the cost is processor time and the explicit
  15 s budgets with one line comments meet I44's terms. At one copy beside six loops (load 9.1 to
  11.3) the base's B30 timed out in 3 of 3 runs, with B34 failing in 1, and the head passed 13 of
  13 in 3 of 3 with 0 bytes on stderr. Limit: at the record's own three copies a side, the head
  still fails most cases with run-on failures (NP-FLAKE-V1-R1). (c) Under its gate at idle over the
  64 changed test files, twice, the base failed 74 cases in 56 files and the head 1, with 0 act
  warnings either side; over the whole suite under the gate the head failed 1 of 13,030, the same
  case, with 0 act warnings, and the base 74 cases in 56 files. That case is `login.quiet` R10
  (NP-FLAKE-V1-R2); it is gate only, passing in 20 loaded runs without the gate, 8 of them on the
  head at four copies plus six loops (load up to 11). Real load also reproduces the Wizard case
  "skips the prefetch offline": the base failed it in 3 of 3 runs alone beside six loops (load 9.7
  to 11.5), with warnings, and the head passed 44 of 44 in 3 of 3 with 0 bytes on stderr.
  Hollowness check: each lazy-load file still leaves out the chunk it times, counts or replaces
  (the code step in `code-preload`, the setup card in `mfa-chunk`, the editable grid, the stage
  module the Wizard file counts through `doMock`); the nav rail tooltip still needs the product's
  own loader, because the test's import does not set the loader's state; the grid count assertion
  was already implied by the `rgl-mock` element. Five changed files' preloads
  (`nav-current-title.dom`, `round14-answer-location`, `EnableDialog`, `Sources`,
  `Sources.save-window.round21`) are not confirmed as base failures by its gate; they are harmless
  and assert nothing lazy.
* **I44.** Root cause confirmed: each first-step case did `await import(...)` of its page inside
  the case, the first transform and evaluation of that page's whole module graph. At idle the
  base's Case Manager case took 2,450 ms and the Chat pending-layout case 1,128 ms; loading the six
  pages and the Trials panel in the `beforeAll` (60 s hook limit, with a comment) brings the head
  to 214 ms and 64 ms. Under load the base timed out both cases at 5 s in 7 of 7 runs (three single
  copy runs beside six loops, load 4.3 to 9.5, with 5 of 9 cases failing each time, and four runs
  at two copies a side, load 8.2 to 15.6, with 7 or 8 of 9 failing); the head passed 9 of 9 in all
  7 runs with 0 bytes on stderr, Case Manager taking 946 to 1,355 ms and Chat 398 to 796 ms, well
  under the 5 s limit, so no explicit 15 s timeout was needed, as the record says. The case bodies
  are unchanged: they still import their page, now warm, and render it while its first read is
  pending, so the check is not weakened. The file passes under its gate in the whole suite run.
* **New problems.**
  * **NP-FLAKE-V1-R1** (minor, `FIX/AS-BUILT.md`). Section 9 overstated how much load the head
    withstands: its side by side figures for I43 (a) and (b) did not reproduce, and the head held
    at one run beside six busy loops, not at two or three copies a side. Evidence: (b) at the
    record's own setup, three copies a side plus six loops, one round at load 4.9 to 13.9, the head
    failed 9 to 10 of 13 cases in 3 of 3 runs, B30 timing out at 17.0 to 19.0 s, past its new 15 s
    budget, B18/B19 failing at 11.6 to 15.0 s on another case's run-on, and a run-on failure in
    every head run; an earlier three copies round (load to 14.9) gave the head 8 to 10 timeouts and
    1 to 2 run-on failures in 3 of 3; at two copies a side (load 11 to 13.5) the head failed 5 to
    8 cases in 4 of 4; the record said the head passed 13 of 13 in 6 of 6 at three copies a side.
    (a) At two copies a side over four rounds, the first at load 4.5 to 11.1 (inside the record's
    9.6 to 11.3 band) and the rest at 11 to 14.5, the head failed the Health case in 8 of 8; the
    record said 7 of 7 in 8 of 8. At one copy beside six loops both fixes hold: Health passed 4 of 4
    and the drill-down 3 of 3, while the base failed each time. Proposed fix: state in section 9
    and the REC records what holds, one run beside six busy loops, and that at two or more copies a
    side both files still fail on the head (for the Health case the Settings page's own async chain,
    with chunks warm the read starting about 3 s after render; in the drill-down file, cases of
    about 0.5 s of processor time and B30 passing their budgets and running on), or measure again
    and correct the figures. **What became of it:** fixed in the record, `1d39be64`. The second
    round found both sets of figures hold: the kernel groups processes by session and shares the
    processors between groups first, and the first worker's loops ran in the runs' session while
    the verifier's each had a session of its own, so at the same load figure a run under the
    verifier's loops got a quarter to a third of the processor time. Section 9 now gives each run's
    share (its processor time over its wall time) in a load envelope table: the head holds where a
    run gets about a quarter of a processor or more, the base fails the Health case even at 0.4 and
    the drill-down's B30 at 0.37, and below about a fifth of a processor the head fails too, with no
    chunk left to load; it traces the Health case's remaining cost (its own render with the sample,
    and Testing Library printing the page into each failed poll) and leaves a suite-wide cheaper
    query error for a ruling.
  * **NP-FLAKE-V1-R2** (minor, `webui/src/soc/__tests__/login.quiet.test.tsx`). `login.quiet`'s
    cases reach the code step, but its `beforeAll` loaded only the tiles and Remember me, while the
    section 9 table row said the sign-in files load the code step where a case reaches it.
    Evidence: under its gate, "Login: the code entry submits on its own, once (R10) / is one
    labelled field drawn as two groups of three boxes" failed at the head in 3 of 3 gated runs at
    about 1,050 to 1,090 ms, its `toMfaStep` default one second wait covering the `CodeStep` chunk
    an earlier case had begun loading; `login.fxc`, `login.r17-review` and two other sign-in files
    preload `CodeStep`; without the gate it was not reproduced (0 failures in 20 loaded runs).
    Proposed fix: add `import('@/soc/components/auth/CodeStep')` to `login.quiet`'s `beforeAll`
    beside `loadSignInChunks()`, or narrow the table row. **What became of it:** fixed in
    `5cfcb1d5`. Under the verifier's own gate, copied to scratch, the case failed in 2 of 2 runs
    before and the file passed 29 of 29 in 2 of 2 after, with no gate holds and 0 bytes on stderr;
    at that head under that gate the 64 changed files pass 780 of 780 and the whole suite 13,001
    with 29 skipped, 0 bytes on stderr and no act warnings.
* **Found by the second round's worker.** A strict run failed `appshell.search`'s "restores focus
  to the exact external palette opener after Escape": a Radix dialog learns it is the top layer
  only on a re-render after the effect that adds it to its layer list, and ignores Escape until
  then; the case pressed Escape as soon as the input appeared. Fixed in `03d809ff`: the case waits
  for the palette's dialog to carry `pointer-events: auto` before each Escape. Under a scratch 3 ms
  stall after each zero-delay timer it failed in 2 of 2 runs before and the file passed 14 of 14 in
  3 of 3 after. The same stall finds one more case of the same kind outside the track's files,
  `RunbookEditor`'s "applies a navigation request once, then asks the page to drop it" (it presses
  Escape on the Stop trial dialog as soon as the dialog is found), left for a ruling.
* **Its tests.** Base and head from exact scratch copies of `8789c1c7` and `99aef86f`. Settings
  Health: idle 7 of 7 both sides; one copy plus six loops, 4 runs a side, the base failing the case
  4 of 4 and the head 7 of 7 in 4 of 4; two copies a side, 4 rounds, the base failing 3 and the
  head 1 per run; under the gate the base failing 2 and the head 7 of 7. The drill-down spec: idle
  and gated 13 of 13 both sides; one copy plus six loops, 3 rounds, the base's B30 timing out 3 of
  3 and the head 13 of 13 in 3 of 3; three and two copies a side, heavy failures both sides; B30's
  limit lowered to 1.2 s at idle, B30 and B34 failing on `pointer-events` and B48 failing. The 64
  changed files under the gate twice: the base 74 failed in 56 files, the head 1 failed and 779
  passed. The whole suite under the gate: the head 1 failed, 13,000 passed and 29 skipped, the base
  74 failed in 56 files. `login.quiet`: 20 loaded runs, all passed. The Wizard file set alone beside
  six loops, 3 rounds: the base failing 1 each run, the head 44 of 44. The tours first-step file:
  idle 9 of 9 both sides; 7 loaded runs, the base failing 5 to 8 of 9 each run and the head 9 of 9
  each run. `npm run test:strict` three times in a row at that head: exit 0, 0 bytes on stderr,
  13,001 passed and 29 skipped in 1,081 files each time, in 608, 722 and 669 s. `tsc --noEmit`
  clean; eslint over the 66 changed files clean; ruff and `check_docs` (103 pages) passed; the spine
  diff empty; the dash check over the diff and commit messages empty; the commit identity and both
  trailers on all 6 commits; no local paths or ports in the diff.

**Load flakes, final verifier** (on `1d39be64`, against `8789c1c7`, and for the second round's
fixes against `99aef86f`, from scratch copies made with `git archive`): I43 and I44 **fixed**, one
new minor problem (the I44 verdict and the rest copied afterwards from the workflow record).

* **I43, as far as it arrived.** It built its own lazy gate rather than reuse the worker's: a Vite
  transform that sends every product dynamic import through a hold, held 1.5 s only when that call
  made the real module evaluate for the first time in the file; a test's own import of a module
  still loading joins that load, and a mock is never held. Load came from its own harness of busy
  loops, each in a session of its own, with each run's processor share measured as processor time
  over wall time. (a) The Settings Health case, 6 own-session loops, share 0.38 to 0.40: the base
  failed "with the grant, the section renders Health" in 4 of 4 runs, with 15,208 B of stderr each
  time, and the head passed 7 of 7 in 4 of 4 with 0 B; under its gate the base failed 3 of the
  file's 7 cases and the head passed 7 of 7. (b) Drill-down B30: B30 and B18/B19 are processor work
  and grow as the share falls, about 1.1 to 1.6 s idle and 5 to 9 s at a share of 0.22 to 0.30. At
  10 loops (share 0.29 to 0.30) the base's B30 timed out in 2 of 2 runs and the head passed 13 of 13
  in 2 of 2; at 14 loops (share 0.22) the base's B30 timed out in 2 of 2, with B18/B19 and B33 also
  failing in one run; with the test limit lowered to 1 s on an idle machine, the base's B30 overran
  and the head's did not. The B34 act warning itself did not appear in its 8 base runs, only its
  cause (B30 running past its limit and on into B34), and the head printed no act warning in any
  run. The 15 s budgets each carry a one line comment, and no wait or assertion changed, which
  matches I44's terms for a processor-bound case. At a share of 0.22 the head failed B33 (6.1 s,
  default limit) in 1 of 2 runs: inside the record's stated envelope (the head holds from about a
  quarter of a processor), but the record's 14-loop row says "passed 2 of 2", which did not repeat
  for it. (c) The sweep, under its gate: over the 64 changed test files the base failed 77 cases in
  58 files and the head passed 780 of 780 with 0 B of stderr; over the whole suite at the head
  every failure was an artefact of its gate, each traced (`NavSidebar.nav-count` waits with
  `vi.dynamicImportSettled`, which its hold escapes; four files failed only before it added join
  semantics; seven suites that compare source text broke when its rewrite of test files changed
  their string literals), and no case was missed. The second round's fixes: under its gate
  `99aef86f` failed the first R10 case of `login.quiet` in 3 of 3 runs (15,212 B) and the head
  passed 29 of 29 in 3 of 3 with 0 B; for `appshell.search`'s Escape, under its scheduler model
  (the React scheduler's next slice runs 2 ms late after any slice that commits) `99aef86f` failed
  at line 173 in 3 of 12 runs and the head in 0 of 12, and under 10 real loops (share 0.29)
  `99aef86f` failed once in 4 runs (8,410 B) and the head 0 of 4; from the Radix source, the
  readiness wait is sound, since the dialog's inline `pointer-events: auto` appears only after the
  layer's effect and the re-render it forces. No fix is a retry, sleep, skip or loosened assertion.
  The record handed to this step stopped at "Under load, every"; the sentence ends (copied
  afterwards): every file with a new heavy `beforeAll` did as well as or better than the base, and
  no new hook timed out.
* **I44** (copied afterwards). The tours first-step render file, with each case's duration from
  the JSON reporter: idle, the base's Case Manager case took 2,105 ms and Chat 925 ms, the head's
  202 and 63 ms; beside 6 own-session loops (share 0.36) the base's Case Manager case timed out at
  5.1 s and the head's took 418 ms, Chat 191 ms; at 10 loops (share 0.22) the base failed Case
  Manager, Chat and Hunts (Demo true) and the head passed 9 of 9, its longest case 832 ms; at 8
  loops, twice (share 0.23), the base failed 5 of 9 each time, Case Manager and Chat among them,
  and the head passed 9 of 9 each time (Case Manager 893 to 908 ms, Chat 323 to 365 ms). Over 4
  loaded runs a side the base failed Case Manager in 4 of 4 and Chat in 3 of 4, and the head passed
  9 of 9 in 4 of 4. The cause was the cold import of each page's whole module graph inside the
  case, and it is fixed at that root: the pages load in a `beforeAll` with an explicit 60 s hook
  limit, and the cases keep the default 5 s limit and use well under a second of it.
* **New, copied afterwards: NP-FLAKE-V2R2-1** (minor,
  `runbooks/editor/__tests__/RunbookEditor.test.tsx`). Two `RunbookEditor` cases share the Escape
  race `03d809ff` fixed in `appshell.search`, and the FIX record names only one, "applies a
  navigation request once, then asks the page to drop it"; the second, "returns focus to Trial a
  change when a Move back dialog a library row opened is cancelled", is not in its left-alone list.
  Both press Escape on a dialog that renders outside act as soon as it is found. Evidence: under
  its scheduler model (validated by `appshell.search`, where it fails `99aef86f` in 3 of 12 runs and
  the head in 0 of 12) the two cases run together at the head failed in 3 of 6 runs, twice at line
  2117 (the navigation request case) and once at line 2131 (the Move back case, the dialog still
  open after Escape); in a scratch copy that waits for the dialog's `pointer-events: auto` before
  Escape in both, 0 of 6. Its fix: that wait in both cases, recorded, and a sweep for other cases
  that press Escape on a dialog found outside act; it needs a ruling, since the file is outside the
  flake track. **What became of it:** open for a ruling (section 17.9).
* **Its tests** (copied afterwards). `npm run test:strict` at the head three times in a row, each
  exit 0 with 0 bytes on stderr, 13,001 passed and 29 skipped, 1,081 of 1,081 files, in 598, 667 and
  639 s; `tsc --noEmit`, eslint over the 66 changed files and ruff clean; the spine diff, the dash
  check over the diff and the 9 commit messages, the commit identity and both trailers, and the
  added lines (no local paths, ports, hidden characters, US spellings or the retired word) all
  clean. Its lazy gate: the 64 changed files, base 77 failed of 780 in 58 files, head 780 of 780;
  the whole suite at the head twice, only failures traced to the gate; `login.quiet` and
  `Settings.health` as above. Under load: the Health, drill-down, tours and `appshell.search`
  figures above; six files with new heavy `beforeAll` hooks run together beside 8 loops, 2 runs a
  side, with no new hook timing out and the head's failures a subset of the base's (on both sides
  the I35 sign-in boot gates' 30 s hook timed out and one save window case failed, at about a tenth
  of a processor per file). Not completed: two scheduler model runs (the whole suite, and the 102
  files that press Escape) failed on timeouts unrelated to Escape under parallel load and were
  stopped, so the `RunbookEditor` finding rests on the targeted runs.

### 17.3 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/p5-list` | `213093e6` | `53ab5e02` | none |
| 2 | `r21/p5-flake` | `1d39be64` | `f7414809` | none |

Both tracks started from `8789c1c7`. The list track touches 9 files (`pages/Sources.tsx`,
`pages/Wizard.tsx`, `pages/sources-primary.ts`, the two new revision test files, the save window
test, `docs/sources/index.md`, `docs/USAGE.md` and `SRC/AS-BUILT.md`), the flake track 67 (64
Console test files, the two helpers and `FIX/AS-BUILT.md`). One file is in both,
`pages/__tests__/Sources.save-window.round21.test.tsx`: the list track changed its first case (open
More actions, read Open in Logs, Escape) and the flake track added a `beforeAll` that loads the
source page chunk. The hunks are apart, so git merged them without a conflict, and the merged file
keeps both: its `beforeAll` and its menu item check. On the merged tree the I42 check still bites:
with `patchSource` changed in place to `const next = saved;` the file fails 1 of 2 ("Unable to find
an accessible element with the role menuitem and name Open in Logs"), and restored it passes 2 of
2; with the two revision files, 8 of 8.

### 17.4 Regeneration

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | one chunk changed, `sources/index#the-sources-page:3` (the list track's sentence), still 1,608 chunks with the same five breadcrumb warnings; committed in `848b3b13`; `test_app_knowledge.py` 228 passed on it |
| `npm run gen:console-map` | no change |
| `npm run gen:types`, then `npm run check:types` | no change; no drift (358 paths) |
| `scripts/build_release_notes.py`, then `--check` | no change; current, 4 releases, newest update `0.2.2.2026-12-r21` |
| `scripts/build_key_guides.py --check` | current: 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py --check` | current: 18 use cases |

No merge seam showed: nothing failed that the merges or the regeneration caused (section 17.6).

### 17.5 Gates on the merged head

Every gate below ran on `848b3b13`, the head after the two merges and the regenerated corpus; this
note's commit after it changes records only.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 00:31:42 to 01:14:47 UTC, with the build, the shorter checks and the lanes of section 17.7 beside it) | **19,056 collected: 19,013 passed, 42 skipped, 1 failed, 0 errors**, in 2,571 s; the same 19,056 tests and 42 skips as section 16.3, since neither track changes a backend test. The one failure is `test_round13_polish_fixb.py::test_demo_numbers_keep_each_cases_own_date`, a clock-dependent Round 13 test that fails on the base too (section 17.6). One warning, the `SecurityWarning` that `test_round4_wave2_poller_manager.py` prints on the earlier heads too; no test reached the 900 s faulthandler bound, and the slowest were a 66 s setup (`test_investigator_logs_corpus.py`) and a 34 s call (`test_round12_case_aggregate.py`) |
| Runbook selection gate (`test_runbook_selection_gate.py`, the 12 `test_round21_selection_*` files and `test_runbook_selection_verdict_pressure.py`) | 14 files, 755 passed in 79 s, as section 16.3 |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean with ruff 0.16.9, and with the CI pin 0.12.5 (`--no-cache`), which prints section 9's 12 warnings for the `E704` codes in `noqa` comments |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `848b3b13a8f2bb16114c52e11ef02da3d8c810a6`, `2026-12-26T00:31:51Z`) | clean, 3,907 modules, no warnings, 285 chunks; entry chunk 310,763 B (section 17.8) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs (01:18 to 01:48 UTC): each 1,083 files, 13,034 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, its 5 contract checks passed, nothing on stderr and no captured console output, exit 0, in 599, 560 and 613 s, at a one-minute load of about 4 to 5 from Vitest alone; two files and 6 tests more than section 16.3's 1,081 and 13,028, all the list track's (the list revision file's 4 cases and the wizard revision file's 2; I42 changes a case in place) |
| `npx tsc --noEmit` | clean |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,608 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12-r21`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `8789c1c7`, images left out, and on every commit message since `dfbcd6bf` | 0 em or en dashes (450 commits up to `848b3b13`, and this note's commit) |
| Commit identity since `8789c1c7` | all 21 commits up to `848b3b13` (the tracks' 18, the two merges, the corpus) authored and committed by Claude with both trailer lines, and this note's commit |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 17.6 Failures and readings that are not merge seams

* **The backend suite's one failure is the date, not the merge.**
  `test_round13_polish_fixb.py::test_demo_numbers_keep_each_cases_own_date` (Round 13, `c00deef1`,
  unchanged since) seeds the Demo with 365 days of history in the `{prefix}-{year}-{seq:04d}`
  template and asserts that the case numbers carry two years ("The seeded year reaches back past
  January 1 at any date"). It failed with `AssertionError: {'2026'}`, and fails again alone and in
  its file (45 passed, 1 failed), at 01:17 UTC on 2026-12-26. The seeding does not reach back 365
  days: `generate_historical_cases` caps the history at 60 cases at day offsets of
  `(i * 365) // 60`, so the oldest is 358 days back with up to a day of jitter. A scratch script
  (not committed) that sets the clock `enable_demo` reads to 01:17 UTC on chosen days shows the
  oldest seeded case and the years the numbers carry: 20 December (2025-12-26; 2025 and 2026), 24
  December (2025-12-30; both), 25 December (2025-12-31; both), 26 December (2026-01-01; 2026 only),
  31 December (2026-01-06; 2026 only), 15 January 2027 (2026-01-21; 2026 and 2027) and 30 June 2027
  (2026-07-06; both). So the test fails in the last six days of each December (UTC) and passes on
  every other day; it passed in sections 15.4 and 16.3, which ran on 25 December. Nothing this
  step merged touches the test, the Demo generator or `state.enable_demo`: since `8789c1c7` the
  backend changes only in the regenerated corpus (one chunk), and a `git archive` copy of the base
  `8789c1c7` fails it the same way today. It is
  a test of the I36 kind, and it fails every backend run until 1 January 2027, CI's backend job on
  this branch's pull request among them. It is not fixed here (outside a merge seam); it is open for
  a ruling (section 17.9).
* **No load flake showed in the three strict runs**, which had the machine to themselves (a
  one-minute load of 4 to 5). As sections 15.5 and 16.3 found, a quiet run proves little for a case
  that fails only under heavy load; the flake track's load envelope is in `FIX/AS-BUILT.md`
  section 9.

### 17.7 Lanes

Since `c6293fdc`, where section 15.6 last ran every lane, the backend changes in data and one test
(the knowledge corpus, regenerated since, `backend/app/whats_new_latest.json` and the
count pin in `test_round20_rel_screenshots.py`, all from the records step), and `scripts/screenshots/`
changes (the records step's pipeline, no shell script). No workflow, shell script, deploy file,
updater file or requirements file changed, and the two tracks change no backend file. Because the
wheel and the booted backend ship and read that data, the backend lanes ran again on the merged
head, the way section 9 records them, between 00:33 and 00:43 UTC: the backend interpreter (Python
3.11.18) with the proxy and AWS variables unset, a fresh scratch PostgreSQL 16.15 cluster on a
loopback port (run as the mapped unprivileged user, as section 9 describes) and Redis 7.0.15 on
another with no persistence, both stopped afterwards. No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (the backend logged its "IN-MEMORY store" and "RAG uses JSON cosine" warnings, as on `c6293fdc`) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 16 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4); the two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`) |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped, in 7 s |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane -v` from the root | 64 ran, OK, none skipped |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 42 s with 74 ok lines, 37 for each scenario, the same ok lines as section 15.6's run line for line (the pinned v0.2.0 `57eab676` and self-forward scenarios); `backend/requirements.txt` is the same at the pin; the lane dropped its scratch databases |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 3 min 22 s beside the backend suite |
| Workflow and shell contracts, policy part | `check_ci_contract.py` and its unit tests in a venv holding the pins of `.ci/requirements.txt` (PyYAML 6.0.2, ruff 0.12.5); `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; 4 scripts, 0 failed |
| Help Center and docs | with the pinned MkDocs toolchain: `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,608 chunks, with the five breadcrumb warnings and no other; 4 releases, newest update `0.2.2.2026-12-r21`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated) on a `git archive` of `848b3b13`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers and names `0.2.2.2026-12-r21` as its newest update |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run again, with section 15.6's readings standing, since no deploy, updater, workflow or shell
file changed: the deploy and updater contracts, and actionlint with ShellCheck. Not run here, as in
section 9: Bootstrap portability and the release image builds.

### 17.8 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,763 B** on `848b3b13`, 422 B more than
section 16.5's 310,341 B, 8,223 B inside the 318,986 B budget and under the 400,000 B ceiling, with
285 chunks. It equals the list track's own figure for its head `213093e6` (its worker and its final
verifier, each on scratch builds with stamps of CI's lengths), and the final verifier found the
base and that head with the same 285 chunks and an identical 175-entry preload map, so all 422 B
are entry code: the setup wizard is eager, and its I41 change (the revision it sends, 109 B in the
first round, then the shared `source_changed` check, the list's sentence and the refusal path) is in
the entry. The flake track changes no product file, and the regenerated corpus is not in the entry.
SIGNOFF W1 gives every package but UIG2 and TOUR 0 B, and I41 names no allowance, so whether the
422 B stand, or the refusal path moves behind a dynamic import (leaving about the 109 B revision
line and an import stub), is open for a ruling (NP-LIST-V2-1, section 17.9). `bundle-first-paint`
reads 43 of 43. The row is in `ENTRY-LEDGER.md`.

### 17.9 Open for the records

**For a ruling or an owner**

* **The Round 13 Demo numbering test fails in the last six days of December** (section 17.6):
  `test_demo_numbers_keep_each_cases_own_date` fails every backend run, CI's backend job on this
  branch's pull request among them, until 1 January 2027 UTC, and again each year. A fix in the
  test alone would set the clock `enable_demo` reads to an instant whose 358 day window crosses
  1 January, or seed a window that does; the product is not wrong (each case keeps its own creation
  year in its number). **Settled** by I46: `1798a715` pins the clock around `enable_demo` in the
  test, the docs track's clock sweep fixed five more findings (twelve test cases in six files) that
  assumed where today falls, both docs verifiers proved the test on every day from 20 December to
  20 January, and it passes in the merged head's full run on 26 December (sections 18.2 and 18.7).
* **NP-LIST-V1-1** (major, server, Round 19 and VSRC3-1): a source someone else demoted from primary
  keeps its revision, so a stale list or page save makes it primary again. The fix (a fresh
  `updated_at` on every source the upsert route demotes) and its route test were proven on a scratch
  copy of the backend (200 before, `409 source_changed` after); or a known limitation. Until then
  the sentences in `docs/sources/index.md` and `docs/USAGE.md` overstate for this case.
  **Settled** by I47: the upsert route gives every source it demotes a fresh `updated_at` and
  answers them in an additive `demoted`, and the Console takes the new revisions from the answer;
  the pages cover the case (sections 18.1 and 18.2).
* **NP-LIST-V2-1** (major): 422 B of wizard entry code against W1's 0 B (section 17.8).
  **Settled** by I51: the refusal check, sentences and path moved to the lazy `sources-refusal`
  chunk, and the entry reads 310,493 B, 152 B over 310,341 B, inside the 160 B allowed (section
  18.9).
* **NP-LIST-V2-2** (minor): the list's own save, then Make primary on the same row from a dialog
  opened before the reload, is refused as if someone else changed it; nothing is overwritten. The
  proposed fix is `patchSource` after the list's own saves and `setPrimary` reading the row by id.
  **Settled** by I50, with that fix (section 18.2); a narrower case, a Make primary confirmed while
  the row's own switch save is still in flight, is NP-SRC-V2-1, open (section 18.10).
* **Round 19 server behaviour, seen by the list worker:** a save carrying a revision for a source
  someone else deleted re-creates it (the docs sentences overstate for that case too).
  **Settled** by I48: such a save answers `409 source_changed` with an additive `removed: true`
  and never creates the source again, and every refusal sentence says someone removed it (section
  18.2).
* **The Add flow's Save mappings** (`sources/add/AddSourceSteps.tsx`, Round 19) sends a revision it
  has just read, so a change saved to the new source after the flow's own save is written over.
  **Settled** by I49: Save mappings is built on the flow's own last save, and its refusal alert
  comes into view and takes focus (NP-SRC-V1-1; section 18.2).
* **`RunbookEditor`'s "applies a navigation request once, then asks the page to drop it"** presses
  Escape on the Stop trial dialog as soon as it is found, the race `03d809ff` fixed in
  `appshell.search`; outside the flake track's files. The final flake verifier's text (section
  17.2, NP-FLAKE-V2R2-1) adds a second case of the same kind in that file, "returns focus to Trial
  a change when a Move back dialog a library row opened is cancelled", and asks for the
  `pointer-events: auto` wait in both and a sweep for others.
  **Settled** by I52: both cases and the sweep's cases wait through the shared `layerReady` helper,
  and the second round made the state reads wait too (section 18.2); three Escape cases safe only
  in file order (NP-POLISH-V2-1) and one unwaited read (NP-POLISH-V2-2) are open (section 18.10).
* **The second verifiers' problems copied into section 3 under I45**, which reached no ruling:
  V-INGEST-4 (`docs/sources/pull.md` says the check's total matches the source page's held-back
  count, which differs on a data stream two feeds read), V-INGEST-5 (C8's "Future-dated events
  counts" sentence), V2-DOCS-1 (two candidate promotion sentences on
  `docs/operations/upgrades.md` name 0.2.1), V2-DOCS-2 (`docs/reference/compatibility.md` says
  OpenSearch and Wazuh can be read), V2-DOCS-3 (`INSTALL.md` and `README.md` give 0.2.1 as this
  source's version; the `docs/HANDOFF.md` line is fixed) and V-CON-2 (two key guides open on one
  page give two regions named `Pictures`, axe's best-practice `landmark-unique`). Each is a
  sentence in the documentation or in a check's message, or for V-CON-2 a region name in the
  Console, each outside the records step's files. **Settled** by I54: all six were fixed in their
  own files, verified and merged (sections 3 and 18); the same read claim on three other pages
  (the rest of NP-DOCS-V1-2) and the neighbours NP-DOCS-V2-1 to NP-DOCS-V2-3 are open (section
  18.10).
* **The load envelope** (`FIX/AS-BUILT.md` section 9): below about a fifth of a processor the Health
  case and the drill-down's cases of about 0.6 s still fail on the head, with no chunk left to load;
  a suite-wide cheaper Testing Library query error would cut the Health case's poll cost, at the
  price of the page print in every failed query's message. **Settled** by I53: it stays as
  recorded, with no suite-wide change to the query error, as a test infrastructure item in ROADMAP
  section M (section 18.11).

**Records (I45)**

* Copy into section 15.2 the flake final verifier's I37 verdict and the NP-FLAKE-V2-1 text, and into
  section 3 the second verdicts of the ingest, docs and console tracks, as I45 asks; and into
  section 17.2 the flake final verifier's I44 verdict, its new problems, its tests and its Journal
  entry, and the flake worker's first round summary, which did not reach this step. **Done**
  (I45, 2026-12-26): sections 3, 15.2 and 17.2; the Journal entries are in `Journal.md`.
* Record I41 to I44 in the CHANGELOG, known limitations, ROADMAP and the Journal: the known
  limitation and the ROADMAP line that say the Sources list's switches save without a revision go
  (I41), and so do `docs/HANDOFF.md` line 35 and the lines in sections 15.8 and 16.7 that say so;
  the limitations above that a ruling leaves standing are added. **Done** (I45): the CHANGELOG and
  the 0.2.2 release page say the list's switches, bulk actions and the wizard's Make primary are
  refused the same way; the ROADMAP marks VSRC4-1, NP-FLAKE-V2-1 with the tours first-step cases,
  and the list's switches done; HANDOFF and sections 15.8 and 16.7 point here, and `AGENTS.md`,
  HANDOFF and the 0.2.2 page's evidence read this section's figures. No ruling has decided the
  items above yet, so none is added as a limitation, except as the next bullet says.
* The `docs/sources/index.md` and `docs/USAGE.md` sentences hold except for NP-LIST-V1-1 and the
  deleted source case; the records step words the known limitation to match the ruling on them.
  **Done in part** (I45): with no ruling yet, the known limitation that said the list's switches
  save without a revision is reworded to the two server cases that hold on `848b3b13` (a source
  someone else demoted from primary keeps its revision; a save with a revision for a source someone
  else deleted creates it again). A ruling that fixes NP-LIST-V1-1 narrows it to the deleted case.
  The knowledge corpus was regenerated after these records (1,609 chunks, the same five breadcrumb
  warnings). **Done** (I55): I47 and I48 fixed both server cases, so the known limitation is gone
  rather than narrowed, and `docs/sources/index.md` and `docs/USAGE.md` cover both cases (sections
  18.1 and 18.11).
* Rules stays the only method that can be chosen until the G1 question is answered, and no record
  says otherwise (I45).

### 17.10 The records review

A records verifier read the records added since `8789c1c7` on `a9c26b63` (the I45 records): the
copied verifier text in sections 3, 15.2 and 17.2 against the workflow records that hold it, every
line those copies cite on `848b3b13`, each I41 claim against the Sources list, setup wizard and
shared row rule code, the reworded known limitation against the upsert route, the figures against
the merge step's record, the pull request's CI and the remote refs, the new Journal entries, style
and the generators. Every claim it checked holds, and no record says a method other than Rules can
be chosen. It found three minor gaps (REC-V3-1 to REC-V3-3), each fixed in the records; no code
changed.

| Id | Record | Fix |
|---|---|---|
| REC-V3-1 | `ROADMAP.md` section M | it carried none of section 17.9's open items; it now has unticked lines for the source revisions (NP-LIST-V1-1, the deleted source, Save mappings, NP-LIST-V2-2, NP-LIST-V2-1), the open test items (the December Demo numbering test, NP-FLAKE-V2R2-1, the load envelope), the copied verifier problems (V-INGEST-4, V-INGEST-5, V2-DOCS-1 to V2-DOCS-3) and the key guide regions (V-CON-2) |
| REC-V3-2 | `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I45, the INT row names the I41 to I44 tracks, the FIX row the flake rulings I43 and I44, and the SRC row the Sources list rulings I41 and I42 |
| REC-V3-3 | `AGENTS.md`, the Round 21 bullet | its dates read 2026-12-22 to 26, as HANDOFF's do, since the I41 to I44 tracks merged on 2026-12-26 |

None of these files is in the knowledge corpus, so nothing was regenerated. Section 17.9's items
for a ruling stand.

A second records verifier checked the three fixes (`3bff8655` to `02e2d77e`) and found three minor
problems of its own. They reached SIGNOFF I55, which counts this review and the one above as the
two reviews of the I45 records; no Journal entry from it reached the records. I55 fixed REC-V4-1
and REC-V4-2 and had REC-V4-3 noted in the next Journal entry (section 18.11):

| Id | Record | Fix |
|---|---|---|
| REC-V4-1 | `ROADMAP.md` section M, the key guide regions line | it named the browser rechecks generally as running axe with the WCAG rule sets only; it now names their key guide checks, `KGD/check-guides.mjs`, and says their check 4b runs `landmark-unique` beside the WCAG sets (I55, section 18.11) |
| REC-V4-2 | `INT.md` section 3 | the console track's "What became of them" said V-CON-2 was in neither the known limitations nor the ROADMAP, and the paragraph after it that only V2-CON-1 was recorded since, after REC-V3-1 had given the others ROADMAP lines; both, and the ingest and docs tracks' paragraphs, now say REC-V3-1 gave them ROADMAP lines (I55, section 18.11) |
| REC-V4-3 | `Journal.md`, the 02:34Z records fixer entry | its second run was the two files plus ten of the eleven, 12 files; the published entry is not rewritten, and the 13:30Z records entry notes it (I55, section 18.11) |

These ids are this review's and are distinct from section 16.8's REC-V4 (the known limitation
"Loading has a few bounds").

## 18. Rulings I46 to I54

SIGNOFF's last table (I46 to I55) sent what the I41 to I44 tracks and the records review left
open to three tracks: the source revisions (I47 to I51), the Escape races and the key guide
regions (I52 and the V-CON-2 part of I54), and the clock sweep and the documentation (I46 and the
rest of I54). I55 is REC's. This step's base was the round branch at `090db1f1`, which equalled
`origin/claude/round21`: since `da99f84c` (the I46 to I55 sign-off, where the three tracks
started) the branch had gained 22 commits, the orchestrator's CI timing fixes and `FIX/AS-BUILT.md`
section 10 with 10.1 and 10.2 (merged at `51ae43f4`, `faeace73` and `090db1f1`), so nothing was
merged from `origin/claude/round21`, and `origin/Testing` (`1d5362b2`) holds nothing the branch
lacks, so it was not merged either. This section records the tracks, their verifiers, the three
merges and the regeneration, the gates and lanes on the merged head `1937aec5`, the entry chunk and
what is still open for the records. It ran on 2026-12-26 from 11:48 to 13:20 UTC.

### 18.1 The three tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| src | I47 to I51 | `r21/p6-src`, `3abee7ec` | `c2467673` I47, I48, the source save refuses a revision for a demoted or removed source; `302ae8b3` I48, I51, say when someone removed the source, the wizard's refusal path leaves the entry; `7f2c4006` I47, I50, the viewer's own Make primary never gets their next save refused; `bfb84dac` I49, the Add flow's Save mappings sends the revision its own save returned; `8646e8d2` I47, a new primary source from Add source leaves the list on the demoted revision; `8ef4fceb` I47 to I49 docs, the refused source save sentences cover the demoted and removed cases; `e9733e9a` I48, the Add flow's refused save of a removed source says it was removed; `26a6ac2a` SRC notes, I47 to I51; `2b459602` SRC notes, an applied tuning change keeps the source's revision (seen on the way); `3ea088a5` NP-SRC-V1-1, the Add flow's failure alert comes into view and takes focus; `3abee7ec` SRC notes, I47 to I51, second round |
| polish | I52, V-CON-2 (I54) | `r21/p6-polish`, `e3319c9e` | `43d895f8` each key guide's picture viewer is named after its own guide (V-CON-2); `3f7792f4` `RunbookEditor`'s two dialog cases wait until the dialog is Radix's top layer (I52, NP-FLAKE-V2R2-1); `db3361b7` the I52 sweep, seven more cases wait until their modal layer is on top; `4e8d748a` the key guide check opens both of a source's guides and runs `landmark-unique` (V-CON-2); `bd6669d2` KGD as-built, the V-CON-2 note; `d6b4b560` the I52 sweep, the two non-modal layers open inside act; `db02bcb8` FIX as-built, the I52 note; `a36fb5f8` the Dashboards unknown board and runbook outline cases wait for the state they read (NP-POLISH-V1-2); `937a5e31` three Overview cases wait for the modules the first load draws (NP-POLISH-V1-2); `e3319c9e` FIX as-built, the I52 second round |
| docs | I46, I54 (V-INGEST-4, V-INGEST-5, V2-DOCS-1 to V2-DOCS-3) | `r21/p6-docs`, `088a5180` | `cde861c9` V-INGEST-5, C8 names the Future-dated events check as a check; `b2ba6fb3` V-INGEST-4, `pull.md` says the check's total counts each index once; `efde87ca` V2-DOCS-1, V2-DOCS-3, name 0.2.2 where the pages mean this source; `328cb4ac` V2-DOCS-2, the compatibility page says which pull connectors are read; `8c5a2e82` I46, the hunt leads tests pin the clocks the leads routes read; `ea5a9348` I46, the hunt run tests' purge reads the run's own date; `67d66543` I46, trial tests start their trials now, not on fixed dates; `29c00ec5` I46, the runbook ledger retention test pins the store's clock; `ff831285` FIX AS-BUILT, the I46 clock sweep and the I54 fixes; `1db2f9e5` NP-DOCS-V1-1, FIX AS-BUILT gives the first day the unpinned leads case fails; `93aaa3eb` NP-DOCS-V1-2, the README's first stage says which pull connectors are read; `b76cea01` NP-DOCS-V1-3, the compatibility page counts 38 enrichment providers; `088a5180` FIX AS-BUILT, the verifier's NP-DOCS-V1-1 to NP-DOCS-V1-3 |

* **src.** The upsert route (`api/routes.py`) gives every source a save demotes from primary a
  fresh `updated_at` in the same locked, audited write and answers them in an additive `demoted`
  list (id and new revision); a save that carries `expected_updated_at` for an id that is not
  stored answers `409 source_changed` with an additive `removed: true` and never re-creates the
  source, and the check runs again inside the locked write, so a change or a removal that lands
  while the key check runs is refused too. The Sources list, the source page's header and
  Configuration saves and the list's Add flow take the demoted revisions from the answer; the list
  puts each of its own saves into the list (keeping `can_browse`) and the Make primary confirmation
  reads the row by id; the wizard holds Edit while its own Make primary reads the list; every
  refusal sentence says when someone removed the source; the Add flow's Save mappings is built on
  the flow's own last save, and its failure alert comes into view and takes focus. The refusal check
  and sentences moved from `pages/sources-primary.ts` (in the entry) to a lazy
  `pages/sources-refusal.ts` that the wizard and the list load on the refusal path only (I51).
  `docs/sources/index.md` and `docs/USAGE.md` cover the demoted and removed cases. The record is
  `SRC/AS-BUILT.md`, "I47 to I51" and its second round.
* **polish.** No product code changed except the key guide region name. A shared test helper,
  `webui/src/test/radix-layer.ts` (`layerReady`), waits for a modal layer's inline
  `pointer-events: auto`; `appshell.search`, both `RunbookEditor` dialog cases and the sweep's
  modal cases use it, the two non-modal layers open inside act, and the round 2 state reads
  (`dashboards-routes`, the `RunbookEditor` outline, three `overview.render` cases) wait for the
  state they read. `KeyGuidePanel.tsx` names each picture region `Pictures, <guide title>`, with a
  panel axe test and check 4b in `KGD/check-guides.mjs`. The records are `FIX/AS-BUILT.md` section
  11 and `KGD/AS-BUILT.md` section 17.
* **docs.** The only product change is C8's sentence in `engine/source_test.py` (V-INGEST-5);
  the rest are tests, guards and pages: the clock pins of the I46 sweep in `test_hunt_leads.py`,
  `hunt_run_support.py` with `test_hunt_finalize_resume.py` and `test_hunt_demo.py`,
  `test_runbook_trial_shadow.py`, `test_investigator_mode_trial.py` and `test_runbook_stores.py`;
  `docs/sources/pull.md`, `docs/operations/upgrades.md`, `docs/reference/compatibility.md`,
  `INSTALL.md` and `README.md`, with guards in `test_source_test_checks.py`,
  `test_release_version_guards.py` and `test_round21_help_center_docs.py`. The record is
  `FIX/AS-BUILT.md` section 12.

### 18.2 The verifiers' verdicts

The workflow record handed to this step holds, for each of the three tracks, the first and the
final verifier's verdicts in full (each item's reasoning, the new problems with their evidence and
proposed fix, the tests run and the verifier's Journal entry), and the track summary: each worker's
second round (head, commits, what changed per item, tests, what was left undone, Journal entry) and
first round. The record arrived cut short in one place: inside the docs worker's second round
summary, in its per-item text, after "compatibility.md is one of this track's five pages. The
verifier". The rest of that per-item text, that round's tests, what it left undone and its Journal
entry, and the docs worker's whole first round summary (head `ff831285`, its commits, per-item
text, tests, what it left undone and its Journal entry) did not arrive. The docs track's commits
are read from git (section 18.1), and its first round is otherwise known only from the two docs
verifiers' readings below and from `FIX/AS-BUILT.md` section 12. Everything else is copied below
in plain prose, the verifiers' scratch locations left out; the Journal entries that arrived are in
section 18.3.

**Source revisions, first verifier** (on `2b459602`, base `da99f84c`, 9 commits): I47 **fixed**,
I48 **fixed**, I49 **fixed**, I50 **fixed**, I51 **fixed**; one new minor problem, NP-SRC-V1-1.

* **I47.** Server: `_apply` gives every source it demotes a fresh `updated_at` (`iso_now`,
  microsecond precision) in the same audited write, and the answer carries an additive `demoted`
  list. It is the only path that clears `is_primary` (a grep of `is_primary` across `backend/app`
  found the upsert route, read-only consumers and the Demo overlays; `PUT /api/settings` stores
  what it is sent). Fail before: with the base `routes.py` dropped into a scratch copy of the head
  tree, `test_a_source_someone_else_demoted_refuses_a_save_built_on_the_older_reading` fails at
  `assert 200 == 409`; it passes at head. Reproduced with curl on the verifier's own Demo (Demo
  Mode off, two Elasticsearch pull sources, no key so no network): someone else's Make primary of
  Lake answered 200 with `demoted` naming prod-es and its new revision, and a Turn off of Prod sent
  with Prod's old revision answered `409 source_changed`, `removed` false, with the current
  `updated_at`. Browser, real list and page: (1) the list's switch on Prod after the other person's
  Make primary toasted "Prod ES was not turned off. Someone changed this source after the list
  loaded, so nothing was saved. The list is reloading; check it and try again."; the POST was 409
  and the stored state stayed Lake primary with Prod on. (2) The page header Turn off on Prod, with
  the page opened before the other person's Make primary, toasted the page sentence; it was 409 and
  Lake stayed primary. (3) The viewer's own Make primary of Prod, with list reads held for 5 s: the
  Turn off of the demoted Lake 590 ms after the success toast sent the demoted revision from the
  save's answer and was accepted (200, "Lake ES turned off"); Prod stayed primary and Lake ended
  off. Console: the three I47 route cases fail on the base sources and pass at head; with only the
  `demoted` patch disabled in `patchSource` those three cases fail, so they test the change. The
  wizard Edit hold case fails on the base (Edit enabled). Residual, recorded by the worker: the
  wizard's own Add flow does not take `demoted`; in practice it cannot be reached, because the Add
  flow has no primary control and makes a source primary only when the list is empty.
* **I48.** `_refuse_stale_source_revision` answers `409 source_changed` with `removed` true,
  `updated_at` null and the fixed message when a revision comes for an id that is not stored. It
  runs before the key check and again inside the locked transform. A changed-source refusal now
  carries `removed` false. Fail before: with the base `routes.py`, the removed-source and
  mid-key-check route tests both fail at `assert 200 == 409` (the base re-created the source, and
  wrote over a rename that landed during the key check); both pass at head. curl: the verifier
  created hook-c, deleted it, then saved it with its old revision; the answer was 409 with
  `removed` true and the message "Someone removed this source after you opened it, so nothing was
  saved.", the list does not contain hook-c, and no audit row was written for the refused save. A
  save with `expected_updated_at` null still created the source. Browser: (4a) the list's switch on
  a webhook someone else deleted toasted "Hook B was not turned off. Someone removed this source
  after the list loaded, so nothing was saved. The list is reloading."; it was 409 with `removed`
  true, the source stayed deleted and the row left on reload. (4b) The page header Turn off toasted
  "Hook A was not turned off. Someone removed this source after you opened it, so nothing was
  saved.", then the page read "This source does not exist or was removed." (4c) The Configuration
  save showed "Someone removed this source after you opened it." with "Nothing was saved. Your
  changes are kept below until you reload, which shows that the source is gone."; Reload showed the
  source gone and it stayed deleted. Console: the list switch, bulk, page header and Configuration
  cases, the wizard case and the Add flow case all fail on the base sources and pass at head.
* **I49.** `AddSourceSteps` keeps `savedSource` from its own first save and from each Save
  mappings, and `DeliveryStep` builds Save mappings on it, never on a list read. Fail before: the
  new `AddSourceFlow` case fails on the base sources at its `expected_updated_at` check, because
  the base sent the revision it read just before and someone else's change was accepted; it passes
  at head, and so does the second-save case. Browser, real Add flow (Generic Webhook, through
  Configure, Field mapping, Review, Save source, Check delivery): someone else renamed the new
  source through the API, then Save mappings sent the flow's own revision, which equalled the
  stored one before the rename. The answer was `409 source_changed`, the flow set "The source could
  not be saved." with "Someone changed this source after you opened it. Close this and open it
  again.", no "Mappings saved" toast appeared, and the stored name stayed theirs. The contract
  holds. One new presentation problem is filed separately (NP-SRC-V1-1): the alert renders out of
  view at the top of the scrolled step.
* **I50.** The list's upsert puts each returned source into the list through `patchSource`, which
  keeps `can_browse`, along with the demoted sources, and the Make primary confirm reads the row by
  id from the current list. Fail before: the I50 case fails on the base sources. It also fails in
  each half-revert on its own: with `onConfirm` back on the dialog's snapshot, 1 case fails, and
  with the list's own patch removed, the I50 and the list I47 cases fail, so both halves are
  needed. Browser: the POST of Lake's switch was held while the verifier opened Lake's Make primary
  dialog, then released, with list reads held for 5 s. The switch toasted "Lake ES turned on";
  confirming the dialog sent `expected_updated_at` equal to the switch's stored revision with
  enabled true, was accepted ("Lake ES is now the primary source"), and Lake ended primary and
  enabled.
* **I51.** `changedElsewhere` and `changedSentence` left `sources-primary.ts` (in the entry) for
  `sources-refusal.ts`; the wizard reaches it with a dynamic import on the catch path, and the
  Sources list loads it with `refusalModule`. Measured with `vite build` in scratch copies, stamped
  as CI builds it (`TLSOC_VERSION` 0.2.2, channel testing, a 40-character SHA, an ISO date): base
  `da99f84c` entry 310,763 B, 285 chunks; head `2b459602` entry 310,493 B, 286 chunks. That is
  152 B over 310,341 B, inside the 160 B allowance (target at most 310,501 B, met with 8 B spare),
  and it matches the worker's full-build figure. The stamped head entry contains neither refusal
  sentence; they live in their own `sources-refusal` chunk, and the Sources chunk keeps only the
  property names of the dynamic import. `bundle-first-paint`: 43 of 43 with `REQUIRE_DIST_BUILD=1`
  on that stamped build. The worktree has no `dist`.
* **NP-SRC-V1-1** (minor, `webui/src/soc/sources/add/AddSourceSteps.tsx`): the I49 refusal of
  Save mappings is invisible at the point of action. `DeliveryStep`'s `onRefused` sets the flow's
  failure alert, which renders near the top of the step's scroll area (around line 556, under the
  step heading), while Save mappings sits at the bottom of the Check delivery step. Nothing scrolls
  the alert into view, focus does not move to it, and no toast is shown, so a user who scrolled
  down to Save mappings sees no change; the next visible action, Done, closes the flow and opens
  the source page without the mappings and without a notice. On the base, a refused Save mappings
  at least showed a toast. Evidence: on its own seeded Demo with Demo Mode off, the real Add a
  source flow for a Generic Webhook, someone else renamed the new source through the API, then Save
  mappings: the POST answered `409 source_changed` and the alert text was set, but its bounding box
  measured top -105 px, bottom -44 px against the scroll view's top 81 px and bottom 839 px, with
  `scrollTop` 270, so it was not visible; `document.activeElement` was the body, and no toast was
  recorded. Proposed fix: when `DeliveryStep` reports a refusal (and when Save mappings fails at
  all), scroll the failure alert into view and move focus to it (a ref with `tabIndex` -1 and
  `focus()`), or also toast the conflict sentence, with a test that the alert is focused or in
  view after a refused Save mappings. **Became:** fixed in the second round (`3ea088a5`), and the
  final verifier confirmed it (I49 below).
* **Tests run.** Backend, with the proxy and AWS variables unset: `test_source_upsert_atomic.py`
  18 passed at head; in a scratch copy of the head tree with the base `routes.py`, 3 failed (the
  three new tests, each at `assert 200 == 409`) and 15 passed. The 38 backend test files that post
  to `/api/sources`, with the atomic file: 871 passed (390 s). Ruff `E9,F63,F7,F82` clean. Console:
  the three new or changed test files (`Sources.source-revisions.round21`,
  `Wizard.sources-revision.round21`, `AddSourceFlow`) passed 26 at head; in a scratch copy with the
  base source files and the head tests, 12 failed (every new case) and 14 passed. Partial reverts
  in the scratch copy: `onConfirm` on the dialog snapshot, 1 fails (I50); no list patch, 2 fail (I50
  and list I47); the `demoted` patch disabled, 3 fail (the I47 cases). The Sources, Wizard and
  `sources/**` suites (37 files): run 1 had 434 passed and 1 failed, the existing
  `Sources.save-window` I31 case, on a shared machine at load average about 9; runs 2 and 3 passed
  435, and the save-window file alone passed 3 of 3. Under an artificial 4-way parallel load both
  the save-window file and the new revisions file hit the default 5 s test timeout, and the base
  copy's save-window file times out the same way, so this load sensitivity predates the track and
  falls under the I53 envelope. `npx tsc --noEmit` clean; `eslint --max-warnings 0` on the 15
  changed ts and tsx files clean. Entry, stamped as CI builds it (`vite build`, scratch copies):
  base 310,763 B (285 chunks), head 310,493 B (286 chunks). `bundle-first-paint` 43 of 43 with
  `REQUIRE_DIST_BUILD=1`. `check_docs` passed, 103 pages. `build_app_knowledge --check`: stale for
  two `sources/index` chunks, as expected from the docs change. Browser on its own seeded Demo with
  Demo Mode off, real pull and webhook sources: all five asked scenarios behaved as ruled, plus curl
  checks of the 409 and 200 answers; the only defect found is NP-SRC-V1-1. Dash check over the diff
  and the 9 commit messages printed nothing; spine diff against `dfbcd6bf` empty; commit identity
  and both trailers on all 9 commits; `git status` clean; the Demo process group it started was
  stopped.

**Source revisions, second round** (worker, head `3abee7ec`): `3ea088a5` NP-SRC-V1-1, the Add
flow's failure alert comes into view and takes focus; `3abee7ec` SRC notes, I47 to I51, second
round. The verifier marked I47 to I51 fixed, so they were left untouched. In `AddSourceSteps.tsx`
the flow's failure alert now has a ref and `tabIndex` -1, with a 1rem scroll margin and no focus
ring, as the step heading has; a new `showFailure` helper is used for each failure the flow shows
(a refused Save source, a failed Save source, and a refused Save mappings through `DeliveryStep`'s
`onRefused`); it sets the sentence and bumps a count, and an effect on that count scrolls the
alert into view (block nearest) and moves focus to it, so a second refusal with the same sentence
brings the alert back again. Save mappings failures that are not conflicts still show a toast, as
before. Fail before and pass after (`AddSourceFlow.test.tsx`): a new case, "brings the refused
Save mappings alert into view and moves focus to it, each time it is refused", checks focus and a
`scrollIntoView` call after a refused Save mappings, then again after a second refusal, and one
added check in the I48 case checks that the refused Save source of a removed source focuses the
alert. At `2b459602` both fail (2 failed, 13 passed); after the fix 15 of 15 pass; with the effect
keyed on the sentence instead of the count, the new case fails at the second refusal (1 failed).
Browser on its own seeded Demo with Demo Mode off, the real Add a source flow for a Generic Webhook,
someone else renaming the new source through the API, then Save mappings at the bottom of Check
delivery, each refusal answering `409 source_changed`: with the unfixed file the alert's top was at
-105 px against the scroll view's top at 81 px, not visible, with focus on the page body (the
verifier's measurement); with the fix its top was at 97 px, 16 px inside the view, visible and
focused, and a second refusal, after scrolling back down to the button, gave the same result. The
stored name stayed the other person's, and the test source was deleted afterwards. The entry chunk
is unchanged, since the flow is lazy: 310,493 B stamped with 286 chunks, `bundle-first-paint` 43 of
43 with `REQUIRE_DIST_BUILD=1`. Tests: `npx tsc --noEmit` clean; eslint on the two changed files
clean; `AddSourceFlow.test.tsx` 15 passed; the track's Console suites (`Sources*`, `Wizard*` and
`src/soc/sources/**`, 37 files) 436 passed at a load average of about 8; the 38 backend files that
post to `/api/sources` 853 passed in 252 s; ruff clean; `check_docs` 103 pages; spine diff empty;
dash check clean; identity and trailers on every commit. Left open by both src rounds, outside the
track's files: `docs/reference/api.md` does not name the additive `demoted` and `removed` fields on
`POST /api/sources` (records step); the known limitation on source revisions no longer holds (I55);
the setup wizard's own Add flow does not take `demoted` (practically unreachable, recorded in
`SRC/AS-BUILT.md`); the threshold tuner's applied `severity_floor` change keeps the source's
revision (recorded for a ruling); and `PUT /api/settings` stamps no revision on the sources it
writes (Round 19 behaviour). The worker's first round (head `2b459602`) ran the full
`npm run test:strict` once: exit 0, 1,084 files, 13,020 passed and 29 skipped, no stderr; it ran no
browser check, relying on route-level Console tests against a mock server and the backend route
tests.

**Source revisions, final verifier** (on `3abee7ec`, base `da99f84c`, 11 commits): I47 **fixed**,
I48 **fixed**, I49 **fixed**, I50 **fixed**, I51 **fixed**, with NP-SRC-V1-1 confirmed fixed under
I49; one new minor problem, NP-SRC-V2-1.

* **I47.** The upsert route gives each source it demotes a fresh `updated_at` inside the locked
  write and answers an additive `demoted` list (id and new revision); it is the only path that
  clears `is_primary` (no other writer: `DELETE` promotes nothing, and `PUT /api/settings` stores
  what it is sent). curl against its own seeded Demo (Demo Mode off, real Elasticsearch and webhook
  sources): a Make primary answered 200 with `demoted` naming the old primary and its new revision,
  and a Turn off of the old primary built on the earlier reading (`is_primary` true, old revision)
  answered `409 source_changed` with `removed` false, the other person's primary kept. The route
  test passes at head and fails on a scratch copy of `da99f84c` (the stale save answers 200);
  removing only the inner re-check fails
  `test_a_change_saved_while_the_key_check_runs_is_refused`. Console: the three I47 route cases (the
  list switch after the viewer's own Make primary, the list switch after an Add source that made a
  new primary, and the demoted source's own page header Turn off) and the wizard Edit-hold case all
  fail on base and pass at head; on base each sends the old revision. Browser, someone else's Make
  primary through the API: the list's Turn off of the old primary sent `is_primary` true with the
  old revision and was refused with the toast "Prod ES was not turned off. Someone changed this
  source after the list loaded, so nothing was saved. The list is reloading; check it and try
  again."; after a real page reload, the page header's Turn off also sent the old revision and was
  refused with the page sentence; Lake ES stayed primary and Prod ES stayed on both times. Browser,
  the viewer's own Make primary with every `GET /api/sources` held 6 s: the list switch on the
  demoted Prod ES sent the demoted revision and was accepted ("Prod ES turned off"; Lake primary,
  Prod off), and so was the header Turn off of the demoted source's page opened before the reload.
* **I48.** `_refuse_stale_source_revision` answers `409 source_changed` with `removed` true,
  `updated_at` null and the removed message when a revision is sent for an id that is not stored,
  before the key check and again against the freshest copy. curl: after deleting a source, a save
  with its revision answered exactly that and the source stayed absent; the same save without a
  revision created it (200). The route tests fail on base (200, source re-created) and pass at head;
  only one `source.created` row is written. Console: `sourceRefusal` reads `removed`,
  `sources-refusal.ts` and the page, Configuration and Add flow sentences use the same grammar, and
  all five removed cases (list switch, bulk, page header, Configuration, wizard, Add flow) fail on
  base and pass at head. Browser with the API deleting the source first: the list switch on Hook A
  got "Hook A was not turned off. Someone removed this source after the list loaded, so nothing was
  saved. The list is reloading." and the row left the list; Hook B's page header Turn off got "Hook
  B was not turned off. Someone removed this source after you opened it, so nothing was saved." and
  the page then read "This source does not exist or was removed."; Hook C's Configuration save
  showed "Someone removed this source after you opened it." with "Nothing was saved. Your changes
  are kept below until you reload, which shows that the source is gone.", and Reload showed the
  not-found state. None of the three was re-created.
* **I49.** `DeliveryStep` builds Save mappings on `savedSource`, which the flow's own Save source
  (then each Save mappings) stored, and no longer lists the sources first. The case "refuses Save
  mappings with the conflict alert after someone else saved the new source" fails on base (it sent
  the revision read just before and was accepted) and passes at head. Browser on the real Add a
  source flow for a Generic Webhook: Save source, then the API renamed the new source with its
  current revision, then Save mappings; the request sent the flow's own revision and got 409, and
  the alert "The source could not be saved. Someone changed this source after you opened it. Close
  this and open it again." sat 16 px inside the scroll view with focus on it. A second refusal gave
  the same result, so the NP-SRC-V1-1 count-keyed effect works. The stored name stayed "Theirs".
  Mutations: keying the effect on the sentence fails the second-refusal case, and dropping the
  scroll and focus fails both new focus checks. The flow's Back is disabled on Check delivery, so
  no second Save source without a revision can be reached.
* **I50.** Every list save goes through `upsert`, which patches the returned source with
  `can_browse` kept (plus any demoted sources) before the reload, and the Make primary confirmation
  looks up the row by id. The I50 case fails on base (it sends the dialog's older revision) and
  passes at head; two half mutations in a scratch copy each fail it (the snapshot confirm restored,
  and the patch removed, which also fails the I47 list case). Browser, with the switch save held
  4 s and the reads held 8 s: the dialog was opened during the switch save and confirmed after the
  switch toast; Make primary sent the switch's revision and enabled false and was accepted ("Quiet
  ES is now the primary source"; Quiet primary and off). See NP-SRC-V2-1 for a narrower case outside
  the ruling's letter: confirming while the switch save is still in flight.
* **I51.** The check, the sentences and `primaryFailed` moved to `pages/sources-refusal.ts`, which
  the wizard loads by dynamic import on its error path only (a failed chunk load becomes the step
  error); `sources-primary.ts` lost its `ApiError` import and the two helpers. Built by the verifier
  with `vite build`, stamped as CI does: base entry 310,763 B with 285 chunks, head 310,493 B with
  286 chunks, 152 B over 310,341 B, inside the 160 B allowed. The head entry has none of the moved
  text ("Someone removed this source", "Someone changed this source after the list loaded", "was
  not made the primary source", "source_changed"); it has one `sources-refusal` import reference and
  keeps `expected_updated_at`. The new chunk is 847 B. `bundle-first-paint` passed 43 of 43 with
  `REQUIRE_DIST_BUILD=1` on the stamped head build. The wizard now sends `expected_updated_at:
  source.updated_at` without the guard; JSON drops an undefined value, so the request is unchanged.
* **NP-SRC-V2-1** (minor, `webui/src/soc/pages/Sources.tsx`): the list's Make primary can be
  confirmed while that row's own switch save is still in flight. The confirmation's lookup by id
  then finds the optimistic row, which still carries the old revision; whichever of the viewer's
  two saves reaches the server second is refused, and the toast says someone else changed the
  source when the change was the viewer's own. Only the switch is gated on `busyId` (line 829); the
  row menu's Make primary and the `ConfirmDialog` `onConfirm` (about line 1240) are not. Evidence:
  on its own seeded Demo with Demo Mode off and real Elasticsearch sources, a scratch script held
  the switch POST 4 s in the browser, opened Quiet ES's row menu, chose Make primary and confirmed
  at once; the Make primary POST (with the optimistic row's revision, enabled false, `is_primary`
  true) was accepted, then the switch POST got `409 source_changed` and the list showed "Quiet ES
  was not turned off. Someone changed this source after the list loaded, so nothing was saved. The
  list is reloading; check it and try again." Nothing was written over and the final state (Quiet
  primary and off) matched what the viewer meant; in the natural order (switch first) the Make
  primary would be the refused save, with the same misattribution. It can only happen when the
  confirm lands within the switch's round trip, so mainly on slow networks; the I50 case, a dialog
  opened during the save and confirmed after it landed, passes. Proposed fix: while `busyId`
  equals the row's id, hold or disable the Make primary confirm and the row menu's Make primary, as
  the switch already is, or await the row's in-flight save before building the Make primary body
  from the patched row, with a Console case that confirms while the switch save is held.
  **Became:** open, for a ruling (section 18.10).
* **Tests run.** Backend, proxy and AWS variables unset: `test_source_upsert_atomic.py` 18 passed
  at head; copied onto a scratch copy of `da99f84c` it gave 3 failed and 15 passed, the three I47
  and I48 cases each failing on a 200 where 409 is expected; a head mutation without the inner
  re-check failed only the key-check-window case. All 38 backend files that post to `/api/sources`:
  853 passed in 273 s. Ruff `E9,F63,F7,F82` over `backend/app`, `backend/tests`,
  `updater/agentic_soc_updater` and `scripts`: all checks passed. Console: `npx tsc --noEmit` clean;
  `eslint --max-warnings 0` on the 14 changed ts and tsx files exit 0; the three track files at head
  27 passed (Wizard 4, `AddSourceFlow` 15, Sources revisions 8); the same three files on the base
  copy 13 failed and 14 passed, every new case failing for the intended reason, each checked from
  its assertion diff. Mutations: the snapshot confirm restored fails the I50 case; the list patch
  removed fails the I50 and I47 list cases; the effect keyed on the sentence fails the second-refusal
  case; scroll and focus dropped fails both NP-SRC-V1-1 checks. Wider suites (`Sources*`, `Wizard*`,
  `src/soc/sources/**`): 37 files, 436 passed, no stderr and no act warnings. Entry: a stamped
  `vite build` gave head 310,493 B (286 chunks) and base 310,763 B (285 chunks);
  `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`; `dist` removed. Browser: its own seeded
  Demo, Demo Mode off, three pull and two to three webhook sources, five scenarios plus one extra
  (someone else's Make primary then list and page saves; the viewer's own Make primary with reads
  held then list and page saves; deletes then list, page and Configuration saves; the Add flow's
  Save mappings twice; the viewer's own switch then a confirm after it lands; and the in-flight
  confirm variant for NP-SRC-V2-1), with curl route checks for `demoted`, a stale demoted save and a
  removed source with and without a revision, and no console errors beyond the expected 409s.
  `check_docs` passed, 103 pages; spine diff against `dfbcd6bf` empty; dash check over the diff and
  the commit messages printed nothing; no retired word, local data or model ids in the added lines;
  identity and both trailers on all 11 commits; worktree clean; its Demo process group stopped.

**Escape races and key guide regions, first verifier** (on `db02bcb8`, base `da99f84c`): I52
**fixed**, V-CON-2 **fixed**; two new minor problems, NP-POLISH-V1-1 and NP-POLISH-V1-2.

* **I52.** It read the whole diff from `da99f84c` to `db02bcb8`. The new `layerReady` helper finds
  the enclosing dialog, alertdialog, menu or listbox and waits for its inline `pointer-events:
  auto`. Both `RunbookEditor` cases and seven sweep cases now use it, and `appshell.search`'s wait
  moved into it. `ExplainTrigger` and `inspector-host` open their non-modal layer inside act. No
  retry, sleep or skip was added and no assertion changed. `ExplainTrigger` now focuses the trigger
  in code instead of pressing Tab; Radix `HoverCard` opens on any focus, and two other cases in that
  file still Tab to the trigger, so keyboard reach is still tested. Its own stall model, built in a
  scratch copy, patches React's scheduler and not Radix: every scheduler task outside act runs N ms
  late, and with yield on the scheduler also yields after every task, so a commit and its effects
  land in separate late tasks. Checked first on a bare Console Dialog that opens after a promise:
  Escape pressed right after `findByRole` failed 8 of 10 at a 30 ms lag, and 10 of 10 with yield at
  3, 6 and 15 ms; after `layerReady` it passed 10 of 10 in every setting; an Escape fired at the
  very mutation that sets `pointer-events: auto` was handled 10 of 10, so the inline style is a
  sufficient sign of readiness, with no window between the style and Radix's handler. The real
  cases, base copy against head copy, side by side: `RunbookEditor` "applies a navigation request
  once" failed 14 of 15 runs at base across lag 40, yield 3 and yield 10 (the dialog still open
  after Escape) and passed 15 of 15 at head; the Move back case passed at base and head in all 15,
  because the preview render it waits for batches with the layer's own re-render (base line 2131 is
  that case's `findByRole('dialog')`, so the earlier flake verifier's failure there was a load
  timeout and not an ignored Escape, as `FIX/AS-BUILT.md` says). `RuleLink`, `WhySelection`,
  `ExplainTrigger` and `inspector-host`, with yield at 10 ms: base failed 7 of 7 each (the dialog,
  sheet or hover line still there, or the inspector host never told the sheet closed), head passed
  7 of 7 each. `Tuning.rule-links`, `CaseDetail.runbook-close` and both `round12-message` cases
  passed at base as well under its model (7 of 7), as under the worker's own 40 ms model;
  `HuntsPage` gave model noise only (its 1 s `findBy` timed out at both base and head at 10 ms and
  passed at both at 2 and 4 ms). For these five and the Move back case, the fail-before evidence
  rests on the worker's 300 ms model, which holds a layer unready whatever re-renders it; the added
  wait does no harm there and passes at once when the layer is ready. Sweep completeness: a
  worker-like grep finds the same 115 files; a wider grep finds 137, and the 22 extra files only
  assert on `document.body`. With yield at 10 ms over all 137 files at head: 2,747 passed and 15
  failed, none of them an ignored Escape or outside press (seven failed only because fixture files
  were missing from its scratch copy and pass on rerun, six were `findBy` or text timeouts, four the
  other race shape in NP-POLISH-V1-2). Load harness: six busy loops in its session, three rounds
  with base and head side by side, at load averages up to 14.6; no Escape-race failure at either,
  and the failures at both were cold-load timeouts (`HuntsPage`'s 1 s `findBy`,
  `CaseDetail.runbook-close`'s 5 s case limit, `RunbookEditor`'s `findByRole` dialog at base).
  `npm run test:strict` at head three times in a row: each passed 1,083 files, 13,008 tests and 29
  skipped, with 0 bytes on stderr; tsc and eslint clean.
* **V-CON-2.** `KeyGuidePanel.tsx` now names each viewer region `Pictures, <guide title>`, which
  differs from the trigger's own region, named by the title alone. Unit test: the new
  `KeyGuidePanel` case copied into a base tree fails with the base panel on `landmark-unique` for
  `section aria-label="Pictures"`; at head the file passes 19 of 19 with 0 bytes on stderr. Browser,
  its own Playwright script against its own seeded Demo, both guides open on the Demo Elasticsearch
  source's Configuration tab at 1440 wide: the head panel, light and dark, names the two viewers
  "Pictures, Find your Elastic Cloud endpoint" and "Pictures, Create a read-only Elasticsearch API
  key", axe `landmark-unique` over the whole page reads 0, and a full axe run on main, best
  practices included, also reads 0; the base panel swapped into the same running Console gives
  "Pictures" twice and one `landmark-unique` violation in each theme, the only violation. The
  committed `check-guides.mjs` reads 24 of 24 at head, with 4b passing in both themes, and 22 of 24
  with the base panel, 4b failing in both themes, so the script catches the defect.
  `KeyGuidePanel` is reached only through `KeyGuideTrigger`'s `React.lazy` import, so the change
  adds no entry bytes (W1). The guide index never lists one guide twice on a host that can show
  both at once (the Secret keys page's five guides are all different, and the shared abuse.ch guide
  is on enrichment providers shown one at a time), so the KGD note's claim holds.
* **NP-POLISH-V1-1** (minor, `docs/research/2026-12-round21/FIX/AS-BUILT.md`): two parallel tracks
  append a section with the same number to this file (`r21/p6-polish` adds "## 10. I52" and
  `r21/p6-docs` adds "## 10. I46 and I54"); both branch from `da99f84c` and append after the same
  last line, so merging both conflicts and leaves two section 10s. Proposed fix: at the merge step
  keep both and renumber, adjusting any text that names "section 10". **Became:** done at this
  merge step (section 18.4): since the tracks branched, `claude/round21` had gained its own section
  10 (the CI timing failures), so the polish section is 11 and the docs section 12; neither names
  its own number.
* **NP-POLISH-V1-2** (minor, `webui/src/soc/__tests__/dashboards-routes.test.tsx`): a race that
  predates the track and falls outside I52's sweep, which covers Escape and outside presses only:
  two more Console cases read React state synchronously right after waiting for something else, and
  fail under a scheduler stall. `dashboards-routes` "board=%s that names no board shows the library
  with a toast, address replaced" (three cases) checks `route()` at line 299 right after waiting
  only for the hash; `RunbookEditor` "is a tree, and Alt with an arrow key moves a step and says
  where" (line 476) checks `aria-selected` right after `findByRole('tree')`. Under its model with
  yield at 10 ms the four cases failed 4 of 4 in each of two runs at base and two at head
  ("expected 'dashboards|dash-gone' to be 'dashboards|'" and "expected ['false','false','false'] to
  include 'true'"); `RunbookEditor` also failed at a 3 ms lag; plain runs and all three strict runs
  pass. Proposed fix: wrap both reads in `waitFor`, or rule to leave them. **Became:** fixed in the
  second round (`a36fb5f8`, and `937a5e31` for three Overview cases of the same shape), and the
  final verifier confirmed it (I52 below).
* **Tests run.** All on scratch copies of base `da99f84c` and head `db02bcb8`; the worktree was
  left clean. The stall model figures are above. Lag 30 ms without yield, three runs:
  `inspector-host` failed 1 of 3 at base and everything else passed at both. Over all 137 files at
  head, yield at 10 ms: 2,747 passed and 15 failed, none an ignored Escape or outside press;
  rerunning the seven failed files at 3 ms, 362 passed and 3 failed, again none of that shape.
  V-CON-2: unit test base failed 1 of 1 on `landmark-unique`, head passed 19 of 19; browser figures
  as above, its own Demo run from a scratch copy on its own ports and stopped afterwards.
  `npm run test:strict` three times in a row at head: exit 0, 0 bytes on stderr, 1,083 files,
  13,008 passed and 29 skipped each, in 1,029, 640 and 638 s. `npx tsc --noEmit` clean; eslint over
  the 13 changed ts and tsx files clean; `node --check` on `check-guides.mjs` clean; ruff clean;
  spine diff empty; dash check over the diff and the seven commit messages clean; all seven commits
  by Claude with both trailers; no retired word, local address, port or path in the added lines;
  entry chunk unchanged (the panel is lazy).

**Escape races and key guide regions, second round** (worker, head `e3319c9e`): `a36fb5f8` the
Dashboards unknown board and runbook outline cases wait for the state they read; `937a5e31` three
Overview cases wait for the modules the first load draws; `e3319c9e` FIX as-built, the I52 second
round. I52 and V-CON-2 were left as they were. NP-POLISH-V1-2: the three `dashboards-routes`
"board=... that names no board" cases read `route()` as soon as the address read `#/dashboards`
(`Dashboards.replaceRoute` changes the address at once, the router re-renders later), and the
`RunbookEditor` tree case read `aria-selected` as soon as the tree was drawn (the step is selected
later, by the `openedOn` effect); each read is now inside `waitFor`, no assertion changed and no
retry, sleep or skip added. Its own scheduler model swaps the global `setImmediate` before React
loads so `performWorkUntilDeadline` runs late on a seeded jittered timer: setting A starts each
slice 1 to 6 ms late and ends it after one `workLoop` task, setting B starts each slice 5 to 25 ms
late with no split. Setting A, 8 runs, base then head: outline tree 8 of 8 failed then 8 of 8
passed; dash-gone 8 of 8 failed then 8 of 8 passed; `builtin:no-such-board` 7 of 8 failed then 8
of 8 passed; `u:00000000` 6 of 8 failed then 8 of 8 passed. Setting B, 8 runs:
`builtin:no-such-board` failed 6 of 8 at base and `u:00000000` 4 of 8, dash-gone and the outline
case did not fail, and head passed all. Both whole files, base beside head, twice under setting A:
only these four failed at base. Sweep (`937a5e31`): one run of setting A over the verifier's 137
files at head gave 2,770 passed, 5 failed and no act warning; four were timeouts at load 7 (two
`HuntsPage.states` and two `CaseManager` cases, each passing twice alone under the model), and the
fifth was the same kind of read in `overview.render` "folds the secondary bands" (it waited for
`page-hero`, drawn at once, then read the Human vs AI module, drawn after the first load). A static
scan of every Console test for a read that comes before any other wait after the page-hero wait
found two more in that file ("orders the detect/respond pair" and "reads timing from the SERVER
posture") and none elsewhere, before or after the fix. All three now find the module first, so the
first case's absence checks run after the load; under setting A the base copies failed 5 of 5 each
and the head passed 5 of 5 each. NP-POLISH-V1-1 was left for the merge step: since the tracks
branched, `claude/round21` gained its own section 10 with 10.1 and 10.2, so the two track sections
become 11 and 12 in merge order; neither names its own number. Tests: `npm run test:strict` three
times in a row at the head before the records commit, exit 0 and 0 bytes on stderr each time, each
1,083 files, 13,008 passed and 29 skipped, in 989, 696 and 646 s at load average 5 to 7; the 13
test files the track changed, together, 379 of 379 with nothing on stderr; the three files of this
round 209 passed; tsc clean and eslint over the 15 changed files clean; ruff clean; spine diff 0
bytes; dash check clean; identity and trailers on all three commits. Left undone: the browser key
guide check was not re-run (its files had not changed); the sweep's four load timeouts pass alone
and were not edited; the earlier note that `Settings.demoSelection` is sensitive to load stands for
a ruling (it passed in all three strict runs). The first round (head `db02bcb8`, seven commits)
finished an interrupted attempt's work: the shared `layerReady` helper in
`webui/src/test/radix-layer.ts`, `appshell.search`, both `RunbookEditor` cases and seven sweep
cases on it (`RuleLink` "the rule view could not be loaded", `Tuning.rule-links`, `HuntsPage.states`
"lead= opens that lead's sheet", `CaseDetail.runbook-close` "Start runbook once", `WhySelection`,
and the step inspector and Add to case in `round12-message`, which click inside the layer, since a
not yet ready modal layer inherits `pointer-events: none`), and the two non-modal cases opened
inside act (`ExplainTrigger`'s Escape case with fake timers for `setTimeout` only and the 300 ms open
timer run inside act; `inspector-host` with `await act(() => user.click(Inspect))`). Its two stall
models: A (300 ms, a layer first drawn outside act stays not ready for 300 ms) failed the navigation
case 7 of 7 and the Move back case 7 of 7 at base, each sweep case 3 of 3, and `ExplainTrigger` and
`inspector-host` 5 of 5, all passing at head; B (40 ms, only the registration and forced re-render
delayed) failed the navigation case 6 of 6 at base and `RuleLink` and `WhySelection` 2 of 3, all
passing at head; model A over all 115 sweep files at head passed 2,448 of 2,448 with no act warning.
`KeyGuidePanel.tsx` names each viewer region `Pictures, <guide title>`, a new panel test with two
guides open runs axe `landmark-unique`, and `check-guides.mjs` gained check 4b (both guides open
with `landmark-unique` on beside the WCAG sets), which the interrupted attempt ran on its own seeded
Demo: 24 of 24, 4b at axe 0 in light and dark. `npm run test:strict` passed three times in a row at
`d6b4b560` (13,008 passed, 29 skipped, 1,083 files, no stderr, in 687, 935 and 808 s); the
interrupted attempt's strict runs before the non-modal fix had gone 2 of 4 failed, both on
`Settings.demoSelection`'s first `findByRole('radiogroup', 'How a runbook is chosen')` timing out at
its 1 s default under load average 6 to 10, outside the track.

**Escape races and key guide regions, final verifier** (on `e3319c9e`, base `da99f84c`, 10
commits): I52 **fixed**, V-CON-2 **fixed**, with NP-POLISH-V1-2 confirmed fixed under I52 and
NP-POLISH-V1-1 left to this step; two new minor problems, NP-POLISH-V2-1 and NP-POLISH-V2-2.

* **I52.** It reviewed `da99f84c..e3319c9e` in full. The shared helper
  `webui/src/test/radix-layer.ts` (`layerReady`) waits for the inline `pointer-events: auto` that
  Radix puts on the enclosing dialog, alertdialog, menu or listbox only on the re-render that makes
  it the top layer; both `RunbookEditor` cases, `appshell.search` and six sweep files use it;
  `ExplainTrigger` and `inspector-host` open their non-modal layer inside act; the round 2 state
  reads (three `dashboards-routes` cases, the `RunbookEditor` tree, three `overview.render` cases)
  now wait. No retry, sleep, skip or loosened assertion. It built three harnesses of its own, the
  base copy of each file running beside the head file. (1) Model S: React's scheduler patched in its
  own source as Node compiles it, one task per slice and each slice 2 to 6 ms late on a seeded
  timer. Base failed the `RunbookEditor` navigation request 8 of 8 (dialog still open after Escape),
  the tree 8 of 8, `RuleLink` 5 of 5, `WhySelection` 5 of 5, `ExplainTrigger` 5 of 5,
  `inspector-host` 5 of 5, the dashboards cases 4 of 5, 4 of 5 and 5 of 5, and the overview folds 5
  of 5 and orders 5 of 5; head passed every run. (2) Model L: a Vite transform of the dismissable
  layer, so a layer first drawn outside act is not the top layer for 300 ms whatever re-renders it:
  all 12 I52 Escape and click-inside cases failed at base 5 of 5 and passed at head 5 of 5. Move
  back, `Tuning.rule-links`, the `HuntsPage` lead, `CaseDetail.runbook-close` and the two
  `round12-message` cases did not reproduce at base under S, a late update event model, both
  together, or S at 5 to 25 ms: something else re-renders those layers in time, as the worker's own
  table says, so their waits guard against a race that rarely happens. (3) Load harness: 8 CPU
  burners on 4 CPUs, no model: base failed the navigation request 2 of 10 and the tree 2 of 10, head
  10 of 10. Sweep: its own grep found 119 files that press Escape or press outside; at head under L,
  in file order, 2,507 passed and 0 failed; under S, 2,506 passed and 1 failed, a state read that is
  not an Escape case (NP-POLISH-V2-2). The section numbering conflict with `claude/round21`'s
  `FIX/AS-BUILT.md` section 10 is real (`git merge-tree` shows a conflict) and left to the merge
  step, as the worker reported. `npm run test:strict` passed three times: exit 0, 0 bytes stderr,
  1,083 files, 13,008 passed and 29 skipped each run.
* **V-CON-2.** Each picture viewer is named `Pictures, <guide title>`. The new `KeyGuidePanel` test
  renders both Elasticsearch guides open and runs jest-axe with `landmark-unique` only; against the
  base `KeyGuidePanel.tsx` in a scratch copy it fails with `landmark-unique` on two "Pictures"
  regions, and at head it passes. Browser, its own seeded Demo: the head `check-guides.mjs` read 24
  of 24, with 4b passing in light and dark (the two names as above, axe with `landmark-unique` 0);
  with the base panel swapped in, 22 of 24, 4b failing in light and dark with one `landmark-unique`
  violation. Its own Playwright check (scratch, not the repository script) ran `landmark-unique` on
  the whole document and every default axe rule on main: head 0 and 0 in light and dark; base 1
  `landmark-unique` violation in both themes and nothing else. Settings, Secret keys with all five
  guides open: five distinct names, `landmark-unique` 0. No other code, test, screenshot step or
  generated artefact names the old label. `KeyGuidePanel` is lazy: in unstamped builds the entry
  chunk is 310,717 B with either panel, and the `KeyGuidePanel` chunk grows 12 B.
* **NP-POLISH-V2-1** (minor, `webui/src/soc/chat/message/__tests__/round12-message.test.tsx`):
  three Escape cases of the I52 shape remain, each safe only because an earlier case in its file
  resolved the lazy layer first; run alone (`vitest -t`) or in another order, each presses Escape on
  a layer drawn outside act. In `round12-message.test.tsx`, "retries a failed lookup as origin
  retry_step and returns focus to Inspect on close" (`findByTestId('step-inspector')` then Escape,
  about line 474) and "quotes the clarified question plus the pick for an answer to a clarify pick"
  (the Add to case dialog, about line 993); in `RuleLink.hosts.test.tsx`, "keeps a letter typed in
  the rule sheet from the case shortcuts behind it, and Esc closes only the sheet" (about line 141).
  The track's sweep ran every file in file order, so it could not see them; the same textual cases
  at lines 441 and 859 were fixed. Evidence: run alone under model L, each failed 2 of 2 (dialog
  still open after Escape, or focus not returned); the "retries" case alone failed 3 of 3 under
  model S, passed 3 of 3 alone without a model, and passed 3 of 3 alone under S with `layerReady`
  added in a scratch copy, so the failure is the Escape race; two L sweeps of the 119 files in
  shuffled order failed "quotes" in both seeds and `RuleLink.hosts` in one, each with "dialog still
  open" or `pointer-events: none`; in file order all three pass, including three strict runs.
  Proposed fix: wrap each find in `layerReady`, as at `round12-message` lines 441 and 859, and
  optionally note in `FIX/AS-BUILT.md` that the sweep ran in file order. **Became:** open, for a
  ruling (section 18.10).
* **NP-POLISH-V2-2** (minor, `webui/src/soc/pages/__tests__/CaseDetail.requested-tab.test.tsx`):
  line 627 of "opens the linked case's trace loaded, not loading, after a switch mid-read" reads the
  "Loading the trace" status synchronously, right after waiting for a mock read count, the
  NP-POLISH-V1-2 class that the round 2 scan (scoped to reads after the page header wait) does not
  cover; the case predates the track and is unchanged by it. Evidence: in its model S sweep of the
  119 files at head this was the only failure ("Unable to find an accessible element with the role
  status and name Loading the trace"); alone under S it failed 4 of 4, and alone with no model it
  passed 3 of 3. Proposed fix: `await screen.findByRole('status', { name: 'Loading the trace' })`
  and the empty count slot assertion in `waitFor`, or a ruling, since the case is outside I52's
  Escape scope. **Became:** open, for a ruling (section 18.10).
* **Tests run.** `npm run test:strict` three times in a row in the track worktree at `e3319c9e`:
  each exit 0, 0 bytes stderr, 1,083 files, 13,008 passed, 29 skipped, in 805, 978 and 911 s at
  load average 5 to 9. `npx tsc --noEmit` clean; eslint over the 15 changed ts and tsx files clean;
  `node --check` on `check-guides.mjs` clean; ruff clean; spine diff 0 bytes; dash check over the
  diff and the 10 commit messages clean; identity Claude on all 10 commits with both trailers; no
  local paths, ports, the retired word or US spellings in the added lines. Its harnesses (scratch
  only, base copies of the 13 test files beside the head files): model S, 8 runs for
  `RunbookEditor`, 5 for the nine sweep files and for Overview and Dashboards, and 5 each for the
  six cases that did not reproduce under four other settings; model L, 12 cases, 5 runs each, base
  and head; the load harness, 8 CPU burners, 10 runs of the `RunbookEditor` cases plus 4 runs of
  five more files; sweeps of the 119 files at head (L in file order 2,507 passed, 0 failed; S 2,506
  passed, 1 failed; L in shuffled order with two seeds, followed by single-case runs under L, S and
  no model). V-CON-2 as above. Unstamped `vite build` with the base panel and with the head panel:
  entry chunk 310,717 B both times. No backend, knowledge, Console map or generated types change, so
  the knowledge check does not apply.

**Clock sweep and documentation, first verifier** (on `ff831285`, base `da99f84c`): I46
**fixed**, V-INGEST-4 **fixed**, V-INGEST-5 **fixed**, V2-DOCS-1 **fixed**, V2-DOCS-2 **fixed**,
V2-DOCS-3 **fixed**; three new minor problems, NP-DOCS-V1-1 to NP-DOCS-V1-3.

* **I46.** Its own scratch pytest plugin, with time-machine installed in a scratch directory rather
  than the project environment, moves `datetime.now`, `date.today`, `time.time` and the C time
  functions, so `app.utils.now_utc` moves too, while `time.monotonic` and `perf_counter` stay real;
  the clock is reset before each test. `test_round13_polish_fixb.py`, base copy (`1798a715^`)
  against head, at 01:17 UTC on every day from 20 December 2026 to 20 January 2027, on 30 June and 1
  July 2027, and at the I46 instants (26 and 31 December 23:50, 1 January 00:10, 29 February 2028
  12:00): the base copy fails `test_demo_numbers_keep_each_cases_own_date` at every instant from 26
  to 31 December, 01:17 and 23:50 alike, and passes 46 of 46 everywhere else; the head copy passes
  48 of 48 at all 38 instants. Each of the sweep's other findings, rerun on base and head copies and
  bracketed where it starts failing: `test_hunt_leads.py` passes at 27 December 23:50 and fails 2
  cases at 28 December 00:10 and at 31 December 23:50 on base (the default leads range check: the
  review date is 14 December 2026, today minus 13 days has to reach it, and `_today` in
  `routes_hunts` reads `sched.now_utc`), and head passes 12 of 12 at 28 December, 31 December
  23:50, 1 January 00:10, 30 June 2027, 29 February 2028 and on the wall clock;
  `test_runbook_trial_shadow.py` passes on 29 January 2027 and fails on 30 January on base (the
  90-day `max_days` limit), head 48 of 48 then and at the other dates;
  `test_investigator_mode_trial.py` passes 15 March 2027 and fails 5 cases on 16 March on base, head
  15 of 15 (its `iso_now()` is the format the start route uses); `test_hunt_finalize_resume.py` and
  `test_hunt_demo.py` pass 31 March 2027 and fail 1 April on base (`hunt_run.py` line 2048 purges
  by `datetime.now`'s date), head 18 of 18 and 38 of 38 (no test in either file exercises
  `purge_expired` itself, so overriding its date hides nothing); `test_runbook_stores.py` passes 30
  September 2027 and fails the ledger retention case on 1 October on base, head 76 of 76. Whole
  head suite at 1 January 2027 00:10, reset per module: 19,019 passed, 47 skipped and 1 failed, the
  `test_poller_volume` `perf_counter` bound (14.9 s against 8 s at a load near 9), which passes
  alone at that instant and on the wall clock. The 132 calendar-related files at 28 December 2026
  01:17: 4,107 passed, none failed; at 30 June 2027 4,106 passed and 1 failed, the
  `test_round16_xfdemo` 3 s monotonic bound (4.4 s under load), which passes alone. The product is
  right in every case, and each fix pins the clock the product reads, as `1798a715` did.
* **V-INGEST-4.** It read the code behind the new `pull.md` paragraph: `_c24` in
  `engine/source_test.py` adds each feed's per-index buckets through `counts_index`
  (`_owns_index` on the connector) and keeps `by_index[index] = max(...)`, so `future_total` counts
  each index once; on a `.ds-` backing index name `_feed_for_index` matches no feed pattern, so
  every feed that reads the stream owns it, which is why a backing index two feeds read is counted
  under both; `heldBackTotal` in `sources/status.ts` adds the feeds' `held_back` counts, and the
  Overview's Held until their time (`OverviewTab` line 520) shows that sum while the Feeds tab shows
  each feed's own row under the same label. The new sentence is true. The data stream test pins
  per-feed counts of 9 and 3, equal to the poll's own count, with a total of 9 against a sum of 12.
  The doc guard fails on the base `pull.md`, which still said the check counts "the same events as
  the source page's held-back count". No other page claims the two totals are equal
  (`sources/index.md`, `operations/troubleshooting.md` and `known-limitations.md` checked).
* **V-INGEST-5.** C8's info sentence now reads "Every event in {p} is dated in the future. The
  Future-dated events check counts the ones polling holds back." The three pins in two test
  functions fail with the base `source_test.py` in a scratch copy and pass at head (111 of 111 in
  the file). A grep of `webui/src`, `docs` (research excluded) and `backend/app` finds the old
  sentence only in records and in the generated knowledge corpus, which the merge step regenerates.
* **V2-DOCS-1.** `docs/operations/upgrades.md` line 92 now says "Tag the accepted `main` commit
  `v0.2.2`" and lines 117 to 118 say "Promoting `0.2.2` from Testing to Stable"; `VERSION` is
  0.2.2. The sentences about the 0.2.1 release itself (lines 15 to 23) are unchanged and name that
  release, which is correct. With the base page in a scratch copy, the two new sentence guards fail,
  and the docs shape scan fails naming exactly those two sentences with 0.2.1; all pass at head.
* **V2-DOCS-2.** `docs/reference/compatibility.md` now says that a PostgreSQL deployment reads an
  Elasticsearch source, that three pull connectors are registered, and that only Elasticsearch is
  read. Checked against the code: OpenSearch and the Wazuh Indexer have `read_support` `not_yet`
  (`connectors/opensearch.py` line 57, `connectors/wazuh.py` line 62); `GET /api/connectors` dumps
  the whole manifest, so `read_support` reaches the client (`routes.py` line 925); a
  `not_elasticsearch` identity failure fails C3 (titled Identity) and stops the group
  (`source_test.py` lines 1003 and 1200); `source_insights` marks such a source as an error. The new
  test reads the registry's pull manifests and fails in each of three cases: on the old page, with
  OpenSearch's manifest patched to supported (it then wants "reads two of them"), and with the old
  "can read Elasticsearch/OpenSearch/Wazuh" sentence put back. The same false claim survives on
  other pages the guard does not read (NP-DOCS-V1-2), and the same page's enrichment provider count
  is wrong (NP-DOCS-V1-3).
* **V2-DOCS-3.** `INSTALL.md` line 685 now says "`v0.2.2 · Testing` for a source build", and
  `README.md` line 651 says Testing on any other build, "such as `v0.2.2 · Testing` on a build of
  this source". Path D's `tlsoc-webui` excerpt defaults `TLSOC_VERSION` and the image tag to 0.2.2,
  matching `deploy/docker-compose.tlsoc.yml`, whose backend defaults to 0.2.2 (the agnostic file
  uses "source"); every other value matches the reference `tlsoc-webui` (dockerfile, build args,
  image name, `container_name`, restart, ports), and the plain `depends_on` list is correct because
  the merged layout's `tlsoc-backend` has no healthcheck. With the base pages, the badge sentence
  guards, the root guide shape scan and the Compose excerpt test all fail (the last reads '0.2.1' ==
  '0.2.2'); all pass at head. A grep finds no other `TLSOC_VERSION` default or `v0.2.1 · Testing`
  example outside records; HANDOFF already says 0.2.2.
* **NP-DOCS-V1-1** (minor, `docs/research/2026-12-round21/FIX/AS-BUILT.md`): the section said
  that with the leads clock left unpinned the suppression case "fails again on 20 February 2027";
  it fails from 14 January 2027 06:01 UTC, 30 days after the run's fire time of 15 December 06:01.
  Evidence: with only the monkeypatch of `hl.now_utc` removed in a scratch copy and the schedule
  pin kept, `test_suppressions_bound_expire_and_mark_the_lead` passes at 13 January 2027 12:00 and
  14 January 05:30 and fails at 14 January 06:30, 15 January, 20 January, 1 February, 10 February,
  19 February and 20 February. **Became:** fixed (`1db2f9e5`), and the final verifier confirmed it.
* **NP-DOCS-V1-2** (minor, `README.md`): the false claim V2-DOCS-2 fixed on the compatibility
  page, that OpenSearch and the Wazuh indexer are read, was still on four other pages the new guard
  does not read: `README.md` line 255 ("Three pull connectors read your SIEM or log store with a
  read-only, scoped key"), `DEPLOY.md` line 64 ("One deployment can read from Elasticsearch,
  OpenSearch, Wazuh, a webhook, syslog, Kafka, and more"), `docs/concepts/architecture.md` lines 56
  to 57 ("reads security sources through 3 pull connectors (Elasticsearch, OpenSearch, and the
  Wazuh indexer)") and `docs/ENVIRONMENT.md` line 163 ("Pull sources today: Elasticsearch /
  OpenSearch / Wazuh"), against `read_support` `not_yet` in both connectors and the root
  `COMPATIBILITY.md` lines 69 to 78 ("Not readable yet"); all four predate the track and sit outside
  I54's named page. Proposed fix: say what `compatibility.md` now says, and extend the
  manifest-driven guard to these pages. **Became:** partly fixed (`93aaa3eb`, the README and a
  guard); the other pages stay open (final verdict below, section 18.10).
* **NP-DOCS-V1-3** (minor, `docs/reference/compatibility.md`): the page, stamped application
  0.2.2, said "Agentic SOC registers 19 enrichment provider classes", but the registry holds 38
  (`len(app.enrichment.registry.BUILTIN_PROVIDERS)` prints 38, as AGENTS.md says); the worker had
  found it and recorded it as outside I54. **Became:** fixed (`b76cea01`), and the final verifier
  confirmed it.
* **Tests run.** Its own clock plugin on `git archive` copies of base `da99f84c` and head
  `ff831285`; the worktree was left untouched. The fixb and sweep figures are above. Mutation, the
  leads clock pin removed: passes through 14 January 2027 05:30, fails from 06:30. Guards against
  the base pages and engine with the head tests: 11 failed and 248 passed (3 in
  `source_test_checks`, 7 in the version guards, 1 in the Help Center docs); at head,
  `test_source_test_checks`, every `test_*docs*` file, the `*version*` files and
  `test_round21_help_center_docs`: 371 passed. Compatibility test mutations (the old sentence
  restored; OpenSearch's manifest patched to supported) both fail. Knowledge tests at head 244
  passed; `build_app_knowledge --check` reports the corpus stale only for `operations/upgrades` (2
  chunks) and `sources/pull` (1 chunk), as expected. Ruff clean; `check_docs` 103 pages;
  `check_version` 0.2.2 and docs 0.2; spine diff empty; dash check over the diff and the commit
  messages clean; no local paths, ports, model identifiers or the retired word in the diff or messages;
  identity and trailers on all 9 commits; no Console files changed, so entry bytes are unaffected.

**Clock sweep and documentation, second round** (worker, head `088a5180`; the record of this round
arrived cut short, as said above): `1db2f9e5` NP-DOCS-V1-1, FIX AS-BUILT gives the first day the
unpinned leads case fails; `93aaa3eb` NP-DOCS-V1-2, the README's first stage says which pull
connectors are read; `b76cea01` NP-DOCS-V1-3, the compatibility page counts 38 enrichment
providers; `088a5180` FIX AS-BUILT, the verifier's NP-DOCS-V1-1 to NP-DOCS-V1-3. The verifier
marked all six items fixed, so none needed rework. NP-DOCS-V1-1, checked on a scratch copy of
`ff831285` with only the `hunt_leads.now_utc` pin removed and the first worker's scratch clock
plugin: without the pin the suppression case passes at 13 January 2027 12:00 and at 14 January
05:59 and fails at 14 January 06:03, 20 January and 20 February, so it fails from 14 January 2027
06:01 UTC (the suppression is made at the fire time, 15 December 2026 06:01, on the pinned schedule
clock, and its 30 days run out on the wall clock); with the pin, `test_hunt_leads.py` passes 12 of
12 at 14 January 06:03 and at 20 February; the note gives that date and says the `8c5a2e82` commit
message still says 20 February 2027, since commits are not amended. NP-DOCS-V1-2: README stage 1 now
says three pull connectors are registered, this backend reads Elasticsearch with a read-only, scoped
key, and OpenSearch and the Wazuh indexer can be saved but are not read yet, linking
`COMPATIBILITY.md`. A new guard in `test_round21_help_center_docs.py` reads the README and
`reference/compatibility.md` against the pull connector manifests: it fails a sentence or table row
that names a `not_yet` connector next to a read verb (not "read-only", "read path", "read access" or
"read support") unless the sentence says it is not read, and a sentence that counts more pull
connectors as reading than the manifests mark supported; a second case checks that the guard flags
each shape the pages used and passes the corrected sentences. Fail before in a scratch copy: the
old README fails on the stage 1 sentence and the old compatibility page on "can read
Elasticsearch/OpenSearch/Wazuh"; after, the file passes 23 of 23. Left undone: `DEPLOY.md` line 64,
`docs/concepts/architecture.md` stage 1 and `docs/ENVIRONMENT.md` line 163 still make the claim,
outside the track's files; a scratch run of the guard over them flags `DEPLOY.md` and
`architecture.md` but not `ENVIRONMENT.md`, which has no read verb and needs fixing by hand; over
the other pages checked (INSTALL, root COMPATIBILITY, `pull.md`, the support matrix, INGESTION,
AGNOSTIC_ARCHITECTURE, `architecture/ingestion`) it flags nothing. NP-DOCS-V1-3: the page now says
"registers 38 built-in enrichment provider classes", the length of
`enrichment/providers.BUILTIN_PROVIDERS`; a new test takes the count from `BUILTIN_PROVIDERS` (names
distinct, all in `get_provider_registry().names()`) and requires that number, and only that number,
in the page's Models and enrichment section; the old page fails it, and after the fix the file
passes 24 of 24. The record stops here.

**Clock sweep and documentation, final verifier** (on `088a5180`, base `da99f84c`, 13 commits):
I46 **fixed**, V-INGEST-4 **fixed**, V-INGEST-5 **fixed**, V2-DOCS-1 **fixed**, V2-DOCS-2
**fixed**, V2-DOCS-3 **fixed**, NP-DOCS-V1-1 **fixed**, NP-DOCS-V1-2 **partly**, NP-DOCS-V1-3
**fixed**; three new minor problems, NP-DOCS-V2-1 to NP-DOCS-V2-3.

* **I46.** Its own scratch plugin, time-machine in a scratch directory, moves `datetime.now`,
  `utcnow`, `date.today`, `time.time` and `strftime`, and so `app.utils.now_utc`, while
  `perf_counter` and `monotonic` stay real; the clock ticks from the chosen instant and can be
  moved back per module or per test. The `1798a715^` version of `test_round13_polish_fixb.py`
  beside the head file, at every day from 20 December 2026 to 20 January 2027 at 01:17 UTC plus 26
  December 23:50, 31 December 23:50, 1 January 2027 00:10, 29 February 2028 12:00, 30 June 2027
  (01:17 and 12:00) and 1 July 2027 01:17: the base test fails on exactly 26 to 31 December, at
  01:17 and at 23:50, and passes on every other instant; the head file passes 48 of 48 at all 40
  instants. The five other findings, on a base copy against the head, bracketing the first failing
  day: `test_hunt_leads` passes 12 at 27 December 23:50 and fails 2 at 28 December 00:10 on base,
  head 12 of 12; `test_runbook_trial_shadow` passes 29 January 2027 and fails 1 on 30 January on
  base, head 48 of 48; `test_investigator_mode_trial` passes 15 March and the same 5 cases fail 16
  March on base, head 15 of 15; `finalize_resume` plus `hunt_demo` pass 31 March and 2 fail 1 April
  2027 on base, head 56 of 56; `test_runbook_stores` passes 30 September and the ledger case fails
  1 October 2027 on base, head 76 of 76. The six head files pass 207 of 207 at 31 December 2026
  23:50, 1 January 2027 00:10, 30 June 2027, 31 December 2027 23:50 and 29 February 2028, and at
  23:59:59 on 31 December 2026 and 23:59:58 on 31 March 2027 with the clock moved back per test, so
  a test that crosses midnight still passes. NP-DOCS-V1-1's corrected date holds: with only the
  `hunt_leads` `now_utc` pin removed, the suppression case passes at 14 January 2027 05:59 and fails
  at 06:03. Its own 420-file date-reading set at head, per module, at two instants the worker's runs
  did not cover: at 1 January 2027 00:10, 14,061 passed, 36 skipped, 1 failed (a 2-second latency pin
  under load, NP-DOCS-V2-2, not a date); at 31 December 2027 23:50, 14,062 passed, 36 skipped, none
  failed. The fixes are test-only, and the spine is untouched.
* **V-INGEST-4.** It read the code: `_c24` sums each feed over the indices `_counts_index` gives it,
  and its `future_total` is the sum over indices of the per-index maximum, so each index is counted
  once; the per-feed `held_back` on the source page comes from `future_dated.reading`
  (`source_insights._held_back`); `heldBackTotal` in `sources/status.ts` adds the feeds' counts, and
  that sum feeds the Overview's Held until their time fact (`OverviewTab.tsx` line 520). So the new
  `pull.md` wording is true: per feed C24 counts the same events as the held-back count, its total
  counts each index once, and on a data stream both feeds count a shared backing index, so the page
  total can be higher. The data-stream case pins per feed 9 and 3 against a total of 9, with the
  poll's own count equal per feed. The page guard fails on the old `pull.md` (checked in a head copy
  with only the five pages and the C8 sentence put back).
* **V-INGEST-5.** C8 now reads "The Future-dated events check counts the ones polling holds back.",
  and the C24 title in the catalogue is "Future-dated events". With the old `source_test.py` in a
  scratch copy both pinned cases fail (`test_c8_points_to_c24_for_the_events_polling_holds_back` and
  `test_c8_every_event_in_the_future_is_info`); at head they pass. A grep of `webui/src`,
  `backend/app` (knowledge included) and `docs` finds no other copy of the old sentence; it survives
  only in history records (INT, the FIX AS-BUILT table, the Journal), which stay as written.
* **V2-DOCS-1.** `upgrades.md` lines 92 and 117 to 118 now name 0.2.2, which is `VERSION`; both sit
  in the promotion gate and checklist for this source, and the sentences about the 0.2.1 release
  itself (lines 15 to 23) are unchanged, as the ruling says. The two shapes are now in
  `SOURCE_VERSION_SENTENCES` and `SOURCE_VERSION_SHAPES`; with the old `upgrades.md` both
  parametrised sentence cases fail, and so does the docs-wide shape scan; at head the file passes.
* **V2-DOCS-2.** `compatibility.md` now says a PostgreSQL deployment can read an Elasticsearch
  source, that version 0.2 registers three pull connectors and reads one, and that OpenSearch and
  the Wazuh Indexer are registered but not read yet. This matches the code: the registry gives
  elasticsearch supported and opensearch and wazuh `not_yet`; `GET /api/connectors` dumps
  `read_support`, which `test_round21_kgd_manifests` checks; and the Error and Identity wording
  matches the support matrix. The manifest-reading test fails on the old page, and with the
  registry patched in scratch so OpenSearch reads supported it fails too, so the page and the
  manifests cannot drift silently.
* **V2-DOCS-3.** `INSTALL.md` line 685 and README line 652 now give the source build badge as
  `v0.2.2 · Testing`. Path D's webui excerpt defaults `TLSOC_VERSION` and the image tag to 0.2.2,
  the default of `deploy/docker-compose.tlsoc.yml` (lines 26 and 30); its other build args, image
  name, `container_name`, restart, ports and `depends_on` keys match the agnostic stack's
  `tlsoc-webui`, and the authentication lines are all in the agnostic backend environment. With the
  old INSTALL and README, 5 guard tests fail (two badge sentence cases, the root-guide scan, the
  compose excerpt test, and one more case in the same file; 7 failures in that file in all, with the
  two upgrades cases); at head that file passes 127 of 127. One side effect is NP-DOCS-V2-1: the
  same guide still tells Path D readers to check out v0.2.1.
* **NP-DOCS-V1-1.** `FIX/AS-BUILT.md` (now section 12) gives 14 January 2027 06:01 UTC; its own
  bracket agrees (with the leads pin removed, the case passes at 05:59 and fails at 06:03); the note
  also says the `8c5a2e82` message still carries the later date, which is not rewritten. Fixed.
* **NP-DOCS-V1-2.** README stage 1 now says what the manifests say. The new guard holds the README
  and the compatibility page: it fails on the old README stage sentence and on the old compatibility
  sentence; flipping OpenSearch to supported does not trip this guard but does trip the companion
  compatibility test, so both directions of drift are caught. The same claim is still on pages
  outside the track, which the worker reported for a ruling: `DEPLOY.md` line 64 ("One deployment
  can read from Elasticsearch, OpenSearch, Wazuh"), `docs/concepts/architecture.md` line 56
  ("reads security sources through 3 pull connectors (Elasticsearch, OpenSearch, and the Wazuh
  indexer)") and `docs/ENVIRONMENT.md` lines 163 to 164; and one more the worker did not list,
  `DEPLOY.md` section 3.5, lines 311 to 314 ("Today's pull connectors are Elasticsearch,
  OpenSearch, and Wazuh ... one deployment can poll multiple configured pull clusters"). Partly
  fixed; open (section 18.10).
* **NP-DOCS-V1-3.** `compatibility.md` now says 38 built-in enrichment provider classes;
  `len(BUILTIN_PROVIDERS)` is 38 with 38 distinct names, and the registry holds 38; the new test
  fails on the old page (19) and passes at head. Fixed.
* **NP-DOCS-V2-1** (minor, `INSTALL.md`): Path D now pairs a 0.2.2 Console excerpt with an
  instruction to check out v0.2.1, so a reader who follows it verbatim builds a Console image
  stamped 0.2.2 from 0.2.1 code beside a 0.2.1 backend. Evidence: line 1142 says
  `git -C agentic-kibana checkout v0.2.1`; lines 1216 and 1220 now default `TLSOC_VERSION` and the
  image tag to 0.2.2, and Path D runs plain `docker compose`, which never sets `TLSOC_VERSION`; at the
  v0.2.1 tag `deploy/docker-compose.tlsoc.yml` defaults the backend to 0.2.1; `webui/Dockerfile`
  stamps the Console and the OCI version label from `TLSOC_VERSION`; the `INSTALL.md` files of the
  published 0.2.0 and 0.2.1 releases keep the checkout tag and the excerpt default equal, while in
  this Testing guide they now differ, and the shell treats a known version mismatch as Testing.
  Proposed fix: after the step 6 excerpt, one sentence to keep the excerpt's `TLSOC_VERSION` default
  equal to the `tlsoc-backend` block's default in the checkout's `deploy/docker-compose.tlsoc.yml`
  (0.2.2 on this source, 0.2.1 on the v0.2.1 tag), or the release preparation moves line 1142 to the
  tag of this source in the same change; the guard can stay as it is. **Became:** open, for a ruling
  (section 18.10).
* **NP-DOCS-V2-2** (minor, `backend/tests/test_source_test_route.py`):
  `test_demo_elastic_pinned_statuses_and_receivers` pins C21 (Latency) to pass, but C21 warns
  whenever any call takes more than 2 s of real `perf_counter` time, so the case fails under load;
  it predates the track and is not a date problem. Evidence: in its targeted head run at 1 January
  2027 00:10, with two pytest runs and other agents on 4 CPUs (load about 5), it failed with
  `{'C21': 'warn'} != {'C21': 'pass'}` at line 403 (1 failed and 14,061 passed); alone at the same
  instant and on the wall clock the file passes 19 of 19; `c21_latency` (`engine/source_test.py`
  lines 2957 to 2980) reads `perf_counter` timings, which no clock plugin moves; `DEMO_EXACT` (line
  380) lists C21 as pass; the load envelope in `FIX/AS-BUILT.md` section 9 does not name this case.
  Proposed fix: move C21 from `DEMO_EXACT` to `DEMO_SETS` with pass and warn, keeping the fail-state
  assertions, or give the Demo source deterministic call timings, or record the case in the load
  envelope. **Became:** open, for a ruling (section 18.10); the case is unchanged on the merged head
  (`DEMO_EXACT` still pins `"C21": "pass"`).
* **NP-DOCS-V2-3** (minor, `README.md`): stage 5 says "Event clusters go on at risk 70 or more by
  default", but since Round 19 clusters from feeds declared as Events are routed on a signal by
  default and only undeclared feeds keep the risk 70 gate; it predates the track, and the worker
  found it and left it. Evidence: `backend/app/config.py` line 2166 sets `EventsRoutingConfig`
  `mode: Literal['signal', 'volume'] = 'signal'`; AGENTS.md section 5 item 10 and the Round 19
  summary say so; README lines 271 to 272 still state the volume gate as the default for event
  clusters. Proposed fix: rewrite stage 5 (event clusters from feeds declared as Events go on when
  they show a signal, or at risk 70 or more with `events_routing.mode` volume; undeclared feeds go
  on at risk 70 or more; alert feeds go straight on). **Became:** open, for a ruling (section
  18.10).
* **Tests run.** All on `git archive` copies outside the repository, with the proxy and AWS
  variables unset; the worktree stayed clean at `088a5180`. The clock sweep and bracket figures are
  above (the six head files 207 of 207 at the five instants and 151 of 151 just before midnight with
  the clock moved back per test; the unpinned leads clock passes at 14 January 2027 05:59 and fails
  at 06:03). Targeted head runs over 420 date-reading files, per module: at 1 January 2027 00:10,
  14,061 passed, 36 skipped, 1 failed (the C21 latency pin under load, passing alone at the same
  instant); at 31 December 2027 23:50, 14,062 passed, 36 skipped, 0 failed. Guards on the old
  wording: in a head copy with the five old pages and the old C8 sentence, 13 tests fail across
  `test_release_version_guards`, `test_round21_help_center_docs` and `test_source_test_checks`;
  patching the registry so OpenSearch reads supported fails the compatibility test. Head: the docs,
  version, knowledge and source-test files 599 passed; the 17 README-reading files 740 passed, 7
  skipped; the 25 files that read INSTALL, compatibility, upgrades, pull or `source_test` 1,074
  passed, 7 skipped. `check_docs` passes (103 pages); `check_version` passes (0.2.2, docs 0.2); ruff
  clean. `build_app_knowledge --check` reports the corpus stale for 3 chunks, all from the track's
  pages (the upgrades promotion gate and checklist, `sources/pull` polling and cursors), as
  expected. Spine diff empty; dash check over the diff and all 13 commit messages clean; all 13
  commits by Claude as author and committer with both trailers; no Console files changed; no Demo
  started.

### 18.3 Journal entries in the record

The record carries ten Journal entries: each verifier's, and the src and polish workers' for both
rounds. The docs worker's two entries did not arrive (section 18.2); they reached the records step
with its task and are in `Journal.md` (section 18.11). They are copied here as they
arrived, each heading set as a bold line, for REC to place in `Journal.md` (I55). Where an entry
names `FIX/AS-BUILT.md` section 10 for a track's note, that note is section 11 (polish) or 12
(docs) after the merge (section 18.4).

> **2026-12-26 04:18Z, src track worker (rulings I47 to I51), source revisions for demoted and removed sources, the wizard's refusal path out of the entry**
> - Context: SIGNOFF rulings I47 to I51 on what the I41 to I44 tracks left open (NP-LIST-V1-1, the deleted source case, Save mappings, NP-LIST-V2-2, NP-LIST-V2-1), on r21/p6-src from da99f84c.
> - Did: The upsert route gives every source it demotes from primary a fresh updated_at and answers them as an additive `demoted`. A revision for a source that is not stored is refused (409 source_changed, additive removed: true) and never creates it again. The check also runs inside the locked write. The Sources list, the source page (header and Configuration) and the list's Add flow put the demoted revisions in the list at once. The wizard holds Edit while its own Make primary reads the list. The list patches each of its own saves into the list, and Make primary reads the row by id when confirmed. Every refusal sentence (list, bulk, page, Configuration, wizard, Add flow) says when someone removed the source. The Add flow's Save mappings is built on the flow's own save. The list refusal check and sentences moved to a lazy sources-refusal module loaded on the refusal path only. docs/sources/index.md and docs/USAGE.md were corrected for the demoted and removed cases, and SRC/AS-BUILT.md has the note "I47 to I51". Nine commits, c2467673 to 2b459602.
> - Tests: Backend test_source_upsert_atomic 18 passed (3 new, each failing on the base: 200 before, 409 after); the 38 files that post to the sources route, 853 passed; ruff clean. Console: tsc and eslint clean; Sources, Wizard and source suites 434 passed (12 new cases, each failing on the base); npm run test:strict 13,020 passed, 29 skipped, 1,084 files, no stderr. Entry chunk stamped as CI builds it: 310,493 B against 310,763 B on the base, 152 B over 310,341 B, inside the 160 B allowed; bundle-first-paint 43 of 43. Spine untouched.
> - Status: done. The knowledge corpus is stale for two chunks of sources/index until the merge step regenerates it.
> - Next: The merge step regenerates the corpus and adds the ledger row (310,493 B). The records step drops the known limitation on source revisions (I55) and adds `demoted` and `removed` to the POST /api/sources contract in docs/reference/api.md. A ruling is needed on the threshold tuner's applied change keeping the source's revision, recorded in SRC/AS-BUILT.md.

> **2026-12-26 05:00Z, src track verifier (round 1, rulings I47 to I51), source revisions for demoted and removed sources checked on the real list, page and Add flow**
> - Context: Adversarial verification of the src track (r21/p6-src, base da99f84c, head 2b459602, 9 commits) against SIGNOFF rulings I47 to I51.
> - Did: Read the full diff. Re-ran the three new route tests and the twelve new Console cases at head, and against the base sources in scratch copies (every one fails before). Half-reverted the I47 and I50 changes to show each test needs its change. Reproduced the 409 answers with curl (demoted gives a fresh revision and the demoted list, removed gives removed true and never re-creates the source, a save without a revision still creates one). Drove the real Sources list, source page and Add a source flow in a browser on an own seeded Demo with Demo Mode off and real pull and webhook sources. Five scenarios: someone else's Make primary refuses the list switch and the page header save, and their primary is kept; the viewer's own Make primary followed by an immediate Turn off of the demoted source is accepted; saves of a deleted source say it was removed and leave it deleted; Save mappings is refused after someone else's save; the list's own switch followed by Make primary from a dialog opened before it is accepted. Measured the stamped entry. Verdicts: I47, I48, I49, I50 and I51 fixed. One new minor problem, NP-SRC-V1-1: the refused Save mappings alert renders out of view at the top of the scrolled Check delivery step, with no toast and no focus move.
> - Tests: Backend: the source upsert file 18 passed, and 3 fail on the base route; 871 passed across the files that post to the sources route; ruff clean. Console: the new files 26 passed, and 12 fail on the base sources; the Sources, Wizard and source suites passed 435 on two of three runs, and one run lost the existing save window case under shared load (load sensitivity also seen on the base copy); tsc and eslint clean. Entry stamped as CI builds it: 310,493 B at the head against 310,763 B on the base, 152 B over 310,341 B, inside the 160 B allowed; bundle-first-paint 43 of 43. Docs check passed, 103 pages; the knowledge corpus is stale for two sources chunks (expected). Dash and spine checks clean.
> - Status: done; the track holds, with one minor presentation problem.
> - Next: Fix NP-SRC-V1-1 (scroll and focus the flow's failure alert, or also toast it, when Save mappings is refused). The records step adds demoted and removed to the POST /api/sources contract in the API reference, which still says source_changed means only that someone saved since. It also drops the known limitation on source revisions (I55). The merge step regenerates the corpus and adds the ledger row (310,493 B).

> **2026-12-26 05:20Z, src track worker round 2 (NP-SRC-V1-1), the Add flow's failure alert comes into view and takes focus**
> - Context: The verifier found SIGNOFF rulings I47 to I51 fixed on r21/p6-src at 2b459602. It confirmed one new minor problem, NP-SRC-V1-1: a refused Save mappings set the Add flow's alert out of view at the top of the scrolled Check delivery step, with no focus move and no toast.
> - Did: In AddSourceSteps, each failure the flow shows (a refused or failed Save source, a refused Save mappings) now scrolls the alert into view and moves focus to it. The alert is focusable, has a small scroll margin and no ring, like the step heading. The effect runs on a count, so a second refusal with the same sentence brings the alert back again. Added a test case for two refusals in a row and a focus check on the refused save of a removed source. Checked on an own seeded Demo with Demo Mode off and a real Generic Webhook source: before the fix the alert sat 105 px above the view with focus on the page; after, it sits 16 px inside the view and holds focus. Added a second-round note to the SRC as-built record.
> - Tests: Add flow file 15 passed (2 fail before the fix, 1 fails with the effect keyed on the sentence). Sources, Wizard and source suites 436 passed in 37 files. Backend files that post to the sources route 853 passed. tsc, eslint and ruff clean. Stamped entry 310,493 B, unchanged and inside the 160 B allowed. bundle-first-paint 43 of 43. Docs check passed, 103 pages. Spine and dash checks clean.
> - Status: done; I47 to I51 hold and NP-SRC-V1-1 is fixed.
> - Next: The records step names demoted and removed in the POST /api/sources contract and drops the source revision known limitation (I55). The merge step regenerates the corpus and adds the ledger row (310,493 B).

> **2026-12-26 05:52Z, src track verifier round 2, rulings I47 to I51 and NP-SRC-V1-1 hold on r21/p6-src**
> - Context: An adversarial check of r21/p6-src at 3abee7ec, from da99f84c, against SIGNOFF rulings I47 to I51 and the second round fix for NP-SRC-V1-1.
> - Did: Read the whole diff. Ran the new backend and Console tests at head, and on a scratch base copy where every new case failed for its intended reason. Mutated each fix in half to confirm the tests pin both halves. Drove the real Sources list, source page and Add a source flow on an own seeded Demo with Demo Mode off, using real pull and webhook sources and a second API session as someone else. Someone else's Make primary, then the list and page saves on the old primary: refused, toast shown, their primary kept. Own Make primary with list reads held, then a Turn off of the demoted source from the list and from its page: accepted. Someone else's delete, then list, page and Configuration saves: refused, the sentences say removed, nothing recreated. Save mappings after someone else's save: refused, with the alert in view and focused twice. Own switch, then Make primary from a dialog opened before the reload: accepted. Checked the route answers with curl. Built the entry myself, stamped. Found one minor race, NP-SRC-V2-1: a Make primary confirmed while the row's own switch save is in flight blames someone else for the viewer's own save.
> - Tests: Upsert route file 18 passed; 3 fail on base. The 38 backend files posting to the sources route, 853 passed. Track Console files 27 passed; 13 fail on base. Sources, Wizard and source suites 436 passed in 37 files. tsc, eslint and ruff clean. Stamped entry 310,493 B against 310,763 B on base, 152 B over 310,341 B and inside the 160 B allowed. bundle-first-paint 43 of 43. Docs check passed, 103 pages. Spine and dash checks clean.
> - Status: done. I47, I48, I49, I50 and I51 fixed. One new minor problem for a ruling.
> - Next: Decide NP-SRC-V2-1 (gate the Make primary confirm on the row's in-flight save, or record it). The records step adds demoted and removed to the POST /api/sources contract and drops the source revision known limitation (I55). The merge step regenerates the corpus and adds the ledger row (310,493 B).

> **2026-12-26 08:06Z, polish track (r21/p6-polish), I52 Escape races and V-CON-2 key guide regions**
> - Context: Ruling I52 (NP-FLAKE-V2R2-1): the two RunbookEditor dialog cases, then a sweep of every Console case that presses Escape or presses outside on a Radix layer it found outside act. Plus the V-CON-2 part of I54: two open key guides gave two picture regions with the same name. An earlier attempt was interrupted after five commits; this session checked its work, finished it and closed the track.
> - Did: Added the shared test helper layerReady (webui/src/test/radix-layer.ts), which waits for a modal layer's inline pointer-events auto. Used it in appshell.search, both RunbookEditor cases and seven sweep cases (RuleLink, Tuning.rule-links, HuntsPage.states, CaseDetail.runbook-close, WhySelection, and two in round12-message). The two cases on a non-modal layer, ExplainTrigger and inspector-host, now open their layer inside act (the hover timer under fake timers, the Inspect click inside an async act), because a non-modal layer shows nothing a test could wait for. No wait, retry or sleep was added and no assertion was loosened. Each key guide's picture region is now named `Pictures, <guide title>`. A new panel test with two guides open runs axe landmark-unique. check-guides.mjs gains check 4b, both guides open with landmark-unique on. Wrote FIX AS-BUILT section 10 and KGD AS-BUILT section 17.
> - Tests: Under a scratch model that keeps a layer drawn outside act not ready for 300 ms, every fixed case fails at the base (3 of 3 to 7 of 7) and passes at the head. The same model over all 115 sweep files at the head passed 2,448 of 2,448. The panel axe test fails at the base and passes at the head. The browser key guide check read 24 of 24, with 4b at axe 0 in light and dark. npm run test:strict passed three times in a row with no stderr: 13,008 passed, 29 skipped, 1,083 files. tsc, eslint, ruff, dash and spine checks are clean.
> - Status: done; seven commits on r21/p6-polish, not pushed.
> - Next: Merge the track. Rule on Settings.demoSelection, whose first one second wait timed out in 2 of 4 earlier strict runs under heavy load and is outside this track.

> **2026-12-26 09:33Z, polish track verifier (round 1), I52 Escape races and V-CON-2 key guide regions verified**
> - Context: Adversarial check of the polish track (r21/p6-polish, base da99f84c, head db02bcb8). It covers ruling I52 (NP-FLAKE-V2R2-1: a case presses Escape or presses outside on a Radix layer it found outside act) and the V-CON-2 part of I54 (two open key guides gave two regions named Pictures).
> - Did: Reviewed the whole diff. Built my own stall model in scratch copies of the base and head trees; it patches React's scheduler, not Radix. Every scheduler task outside act runs late, and in one setting the scheduler also yields after every task. On a bare dialog the base pattern fails and layerReady passes, and an Escape sent at the moment the inline pointer-events auto appears is handled. So the wait covers the whole window. Ran each fixed case at base and head. Grepped the sweep myself and ran the model over every Escape and outside press file at head. Ran a busy loop load harness. Ran the new key guide axe test against the base panel. Ran my own Playwright landmark-unique check and the committed check-guides.mjs in light and dark against my own seeded Demo, with the head panel and with the base panel swapped in. Found two minor problems. First, this track and r21/p6-docs both append a section 10 to FIX AS-BUILT, so the merge will conflict. Second, the dashboards-routes and RunbookEditor outline cases read React state right after an unrelated wait; this predates the track and falls outside I52's sweep.
> - Tests: RunbookEditor navigation case failed 14 of 15 at base and passed 15 of 15 at head. RuleLink, WhySelection, ExplainTrigger and inspector-host failed 7 of 7 at base and passed 7 of 7 at head. The Move back, Tuning, CaseDetail, round12-message and HuntsPage cases did not fail at base under my model. Over 137 files at head the model found no remaining Escape or outside press failure. The key guide test fails at base and passes 19 of 19 at head. The browser check shows axe landmark-unique 0 at head and one violation with the base panel, in both themes; check-guides.mjs read 24 of 24 at head, and its 4b check failed in both themes with the base panel. npm run test:strict passed three times in a row with no stderr (1,083 files, 13,008 passed, 29 skipped). tsc, eslint, ruff, dash and spine checks are clean.
> - Status: done. I52 fixed, V-CON-2 fixed, two minor new problems reported. Nothing edited or committed, and the Demo is stopped.
> - Next: Merge the polish track and renumber one of the two FIX AS-BUILT section 10s. Rule on whether the dashboards-routes and RunbookEditor outline reads should wait like the Escape cases.

> **2026-12-26 10:47Z, polish track second round (r21/p6-polish), NP-POLISH-V1-2 state reads and the section numbering**
> - Context: The verifier confirmed I52 and V-CON-2 as fixed and reported two minor new problems. NP-POLISH-V1-2: some Console cases read React state straight after waiting for something else. NP-POLISH-V1-1: more than one track adds a section 10 to FIX AS-BUILT.
> - Did: Four cases now wait for the state they read: the three Dashboards unknown board cases (the router's re-render after the address changes) and the runbook outline case (the effect that selects the first step). A sweep with my own scheduler model over the 137 files found the same read in one overview.render case, and a scan of every Console test found two more in that file. All three now wait for the module the first load draws, and no other file has the pattern. No assertion was loosened and nothing was added as a retry, sleep or skip. I wrote a second round for the I52 section of FIX AS-BUILT. The section numbering is left to the merge step: since the tracks branched, the integration branch has gained its own section 10, so the two track sections become 11 and 12 in merge order.
> - Tests: The scheduler model starts each React slice 1 to 6 ms late and runs one task a slice. Over 8 runs the base failed 8, 8, 7 and 6 of 8 for the four cases, and the head passed all. The three Overview cases failed 5 of 5 at base and passed 5 of 5 at head. The model over 137 files at head left only load timeouts, and those pass when run alone. npm run test:strict passed three times with no stderr: 1,083 files, 13,008 passed, 29 skipped. tsc, eslint, ruff, the dash check and the spine check are clean.
> - Status: done. NP-POLISH-V1-2 is fixed; NP-POLISH-V1-1 is for the merge step. Nothing is pushed.
> - Next: Merge r21/p6-polish and number the two track sections of FIX AS-BUILT after the integration branch's section 10.

> **2026-12-26 11:47Z, adversarial verifier for the polish track round 2 (r21/p6-polish), I52 and V-CON-2**
> - Context: Verify ruling I52 (Escape races on Radix layers and the sweep, with the round 2 state reads) and the V-CON-2 part of I54 (each key guide's picture region named after its own guide). Review da99f84c..e3319c9e, use my own stall model and load harness, run a browser check on my own seeded Demo, and run the strict suite three times.
> - Did: Built three scratch harnesses of my own:
>   - a scheduler model that runs one task per slice and starts each slice 2 to 6 ms late;
>   - a late layer model, a transform of the dismissable layer that holds a layer drawn outside act not ready for 300 ms;
>   - a CPU load harness.
>
>   Results:
>   - Under the scheduler model, base failed the RunbookEditor navigation request and outline cases 8 of 8, and RuleLink, WhySelection, ExplainTrigger, inspector-host and the Overview and Dashboards reads 4 or 5 of 5. Head passed all.
>   - Under the late layer model, all 12 I52 cases failed at base and passed at head.
>   - Under CPU load alone, base failed the navigation request 2 of 10 and head none.
>   - Six sweep cases, the Move back case among them, did not reproduce at base under realistic timing. Their waits guard against a race that rarely happens, as the track's own record says.
>   - The sweep of 119 files at head passed in file order under the late layer model.
>   - V-CON-2: the new axe test fails with the earlier panel and passes now. On my own Demo the key guide check read 24 of 24, and 22 of 24 with the earlier panel. My own axe check read landmark-unique 0 in light and dark, against one violation before. The entry chunk is unchanged at 310,717 B.
>   - Two new minor problems:
>     - NP-POLISH-V2-1: three Escape cases (two in round12-message, one in RuleLink.hosts) are safe only in file order; run alone or reordered they hit the I52 race.
>     - NP-POLISH-V2-2: an older CaseDetail.requested-tab case reads a loading status without waiting.
> - Tests: npm run test:strict passed three times with nothing on stderr: 1,083 files, 13,008 passed, 29 skipped. tsc, eslint on the 15 changed files, ruff, the spine check, the dash check, commit identity and trailers are clean.
> - Status: done. I52 fixed, V-CON-2 fixed, two minor new problems. The worktree was left clean, and my Demo was stopped by its process group.
> - Next: Merge r21/p6-polish, numbering its FIX AS-BUILT section after the integration branch's section 10 (merge-tree shows a content conflict there). Decide whether NP-POLISH-V2-1 (add layerReady to the three cases) and NP-POLISH-V2-2 are fixed now or recorded.

> **2026-12-26 09:12Z, verifier (docs track round 1), I46 clock sweep and I54 documentation fixes verified**
> - Context: This was an adversarial verification of r21/p6-docs (head ff831285, base da99f84c) against ruling I46 (the clock sweep) and the I54 items V-INGEST-4, V-INGEST-5 and V2-DOCS-1 to V2-DOCS-3.
> - Did: I wrote my own scratch clock plugin and ran it on scratch copies of the base and head trees. The Round 13 Demo numbering test, in its version before 1798a715, fails at every instant from 26 to 31 December and passes on all the other days from 20 December to 20 January, on 30 June and 1 July 2027 and on 29 February 2028. The head version passes at all 38 instants. I bracketed each of the sweep's five other findings on the base, where each fails from the day the record gives, and checked that head passes on those days and later. I read C24, heldBackTotal, the source page labels, the connector manifests, the Test connection stop rule and the Compose files against the new sentences. Each new guard fails on the old pages, and the compatibility guard also fails with a manifest patched to supported. Verdicts: I46, V-INGEST-4, V-INGEST-5, V2-DOCS-1, V2-DOCS-2 and V2-DOCS-3 are all fixed.
> - Tests: The whole head suite at 1 January 2027 00:10 gave 19,019 passed, 47 skipped and 1 failed. The failure is the poller volume load bound, which passes alone. 132 calendar files passed at 28 December 2026; at 30 June 2027 one Demo timing bound failed and passes alone. The docs, version and source check tests gave 371 passed at head, with 11 failing on the base pages. check_docs (103 pages), check_version and ruff are clean, the spine is untouched and the dash checks are clean. The knowledge corpus reads stale only for upgrades and pull, which the merge step regenerates.
> - Status: done. Three new minor problems need a decision. NP-DOCS-V1-1: FIX/AS-BUILT.md section 10 dates the unpinned leads clock failure to 20 February 2027, but it fails from 14 January 2027. NP-DOCS-V1-2: README.md, DEPLOY.md, docs/concepts/architecture.md and docs/ENVIRONMENT.md still say OpenSearch and Wazuh are read. NP-DOCS-V1-3: compatibility.md says 19 enrichment provider classes where the registry holds 38.
> - Next: The integrator copies the verdicts and routes the three minor problems to a ruling. The merge step regenerates the knowledge corpus, and the records step ticks ROADMAP section M.

> **2026-12-26 10:26Z, docs track verifier round 2 (r21/p6-docs), I46 and I54 verdicts**
> - Context: Second verification of track docs at 088a5180 against base da99f84c: the I46 clock sweep and its five fixes, the I54 documentation items (V-INGEST-4, V-INGEST-5, V2-DOCS-1 to V2-DOCS-3), and the round 2 fixes NP-DOCS-V1-1 to NP-DOCS-V1-3.
> - Did: Wrote my own scratch clock plugin and ran it on archive copies.
>   - The Round 13 Demo numbering test on the 1798a715 parent fails exactly on 26 to 31 December and passes on every other instant from 20 December to 20 January, at 1 January 00:10, on 29 February 2028 and on 30 June and 1 July 2027. The fixed test passes at all 40 instants.
>   - Each of the other five sweep findings fails on the base on its stated first day and passes at head. The leads clock date in FIX AS-BUILT holds (14 January 2027 06:01 UTC).
>   - Read the code behind each documentation sentence: C24 and heldBackTotal, the C24 title, VERSION and the Compose files, and the connector manifests and BUILTIN_PROVIDERS. Every new sentence is true, and every new guard fails on the old wording.
>   - Verdicts: I46, V-INGEST-4, V-INGEST-5, V2-DOCS-1 to V2-DOCS-3, NP-DOCS-V1-1 and NP-DOCS-V1-3 fixed. NP-DOCS-V1-2 partly: DEPLOY.md (lines 64 and 311 to 314), the architecture concept page and ENVIRONMENT.md still say OpenSearch and the Wazuh indexer are read.
>   - New minor problems:
>     - INSTALL Path D tells readers to check out v0.2.1 while its Console excerpt now defaults to 0.2.2.
>     - A pre-existing load-sensitive C21 latency pin in test_source_test_route.
>     - The pre-existing README stage 5 risk 70 sentence, which signal mode has superseded.
> - Tests: Two targeted runs at head over 420 date-reading files, per module: 14,061 passed and 1 latency failure under load at 1 January 2027 00:10; 14,062 passed and none failed at 31 December 2027 23:50. Docs and version files 599 passed; README files 740 passed; changed-page files 1,074 passed. check_docs (103 pages), check_version and ruff are clean, and the spine and dash checks are empty. The knowledge corpus is stale only from the upgrades and pull pages.
> - Status: Done. The worktree is unchanged and clean.
> - Next: Rule on the three outside pages and the INSTALL Path D checkout line. Decide whether the C21 Demo pin should accept warn. Fix README stage 5. The records step ticks these items in ROADMAP section M.

### 18.4 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/p6-src` | `3abee7ec` | `e9f45d3e` | none |
| 2 | `r21/p6-polish` | `e3319c9e` | `3fe672be` | `FIX/AS-BUILT.md` |
| 3 | `r21/p6-docs` | `088a5180` | `882ca25b` | `FIX/AS-BUILT.md` |

All three tracks started from `da99f84c`. Between them they touch one file twice,
`docs/research/2026-12-round21/FIX/AS-BUILT.md`, and the docs track touches one file the branch
changed after `da99f84c`, `backend/tests/test_source_test_checks.py`.

* **`FIX/AS-BUILT.md` (NP-POLISH-V1-1).** The branch's section 10 (the CI timing failures on 26
  December, with 10.1 and 10.2), the polish track's "## 10. I52" and the docs track's "## 10. I46
  and I54" were each appended after section 9, so each merge conflicted at the end of the file.
  Both sides were kept each time: the branch's section 10 stays, the polish section is numbered 11
  and the docs section 12, in merge order, as the polish worker's second round foresaw. Neither
  track section names its own number. Their commit subjects, the docs verifier's Journal entry and
  the polish worker's first Journal entry say "section 10", which now reads section 11 (polish) or
  12 (docs); commits and published entries are not rewritten.
* **`test_source_test_checks.py`** merged without a conflict: the branch's collector-pause bounds
  (`6a1f7bc7`) and the docs track's C8 pins touch different lines. The merged file passes (section
  18.6).

The first commit of step 2 (`220de556`) carried git's "Conflicts" comment lines after the two
trailer lines, so its message did not end with them. It was never pushed; the branch was set back
to `e9f45d3e` and step 2 was merged again with the same resolution and a clean message (`3fe672be`).

### 18.5 Regeneration

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | five chunks changed, from the src and docs tracks' pages: `sources/index#the-sources-page:2` and `:3`, `sources/pull#polling-and-cursors:1`, `operations/upgrades#promotion-gate:0` and `operations/upgrades#version-and-promotion-checklist:1`; still 1,609 chunks with the same five breadcrumb warnings; committed in `1937aec5` |
| `npm run gen:console-map` | no change |
| `npm run check:types` (with the backend interpreter) | no change; no drift (358 paths); the src track's additive `demoted` and `removed` fields are hand-written in `lib/types.ts`, `lib/api.ts` and `lib/api-sources.ts` beside the code that reads them (the route answers a plain object, so the OpenAPI schema does not change) |
| `scripts/build_release_notes.py`, then `--check` | no change; current, 4 releases, newest update `0.2.2.2026-12-r21` |
| `scripts/build_key_guides.py --check` | current: 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py --check` | current: 18 use cases |

### 18.6 Gates on the merged head

Every gate below ran on `1937aec5`, the head after the three merges and the regenerated corpus;
this note's commit after it changes records only.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 11:52:09 to 12:39:34 UTC, with the build, the shorter checks and the lanes of section 18.8 beside it) | **19,073 collected: 19,031 passed, 42 skipped, 0 failed, 0 errors**, in 2,835 s; 17 tests more than section 17.5's 19,056, from the src track's three route tests and the docs track's guards and checks (eight test functions more, some parametrised), with the same 42 skips; the branch's timing fixes change cases in place. The Round 13 Demo numbering test that failed in section 17.5 passes (I46, `1798a715`), on 26 December. One warning, the `SecurityWarning` that `test_round4_wave2_poller_manager.py` prints on the earlier heads too; no test reached the 900 s faulthandler bound, and the slowest were a 75 s setup (`test_investigator_logs_corpus.py`) and a 38 s call (`test_chat_golden_set.py`) |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean with ruff 0.16.9, and with the CI pin 0.12.5 (`--no-cache`), which prints section 9's 12 warnings for the `E704` codes in `noqa` comments |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `1937aec528968962d5f6b30a85df261d58a7c4f6`, `2026-12-26T11:52:30Z`) | clean, 3,908 modules (one more, `pages/sources-refusal.ts`), no warnings, 286 chunks; entry chunk 310,493 B (section 18.9) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs (12:39 to 13:12 UTC): each 1,084 files, 13,049 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, its 5 contract checks passed, nothing on stderr and no captured console output, exit 0, in 678, 630 and 671 s, at a one-minute load of about 4 to 5 from Vitest alone; one file and 15 tests more than section 17.5's 1,083 and 13,034: the src track's 14 new cases (the new `Sources.source-revisions.round21` file's 8, 4 in `AddSourceFlow` and 2 in `Wizard.sources-revision.round21`) and the polish track's `KeyGuidePanel` case |
| `npx tsc --noEmit` | clean (inside the build) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,609 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12-r21`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `da99f84c`, images left out, and on every commit message since `dfbcd6bf` | 0 em or en dashes (529 commits up to `1937aec5`, and this note's commit) |
| Commit identity since `da99f84c` | all 60 commits up to `1937aec5` (the branch's 22, the tracks' 34, the three merges, the corpus) authored and committed by Claude with both trailer lines as their last two lines, and this note's commit |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 18.7 Failures and readings that are not merge seams

* **No merge seam showed.** Nothing failed that the merges or the regeneration caused: the full
  backend suite passed, `test_source_test_checks.py` (merged from both sides) among it, and the
  Console gates passed. The two `FIX/AS-BUILT.md` conflicts were section numbers only (section
  18.4).
* **The December Demo numbering test passes.** Section 17.6's one backend failure,
  `test_round13_polish_fixb.py::test_demo_numbers_keep_each_cases_own_date`, passes in this run on
  26 December, with the clock pin of `1798a715` that the docs verifiers proved on every day from 20
  December to 20 January and on mid-year days (section 18.2).
* **NP-DOCS-V2-2 did not show.** The C21 latency pin that a docs verifier saw fail once under a
  load of about 5 passed in this run, which had the build and the lanes beside it; it stays open
  (section 18.10).
* **No load flake showed in the three strict runs**, which had the machine to themselves (a one-minute load
  of 4 to 5). The cases the polish verifiers named as safe only in file order (NP-POLISH-V2-1) or as an
  unwaited read (NP-POLISH-V2-2), and `Settings.demoSelection`, passed in all three; as sections 15.5 and
  16.3 found, a quiet run proves little for a case that fails only under load or in another order.

### 18.8 Lanes

Since `848b3b13`, where section 17.7 last ran the backend lanes, the backend has changed in code
(the src track's upsert route in `api/routes.py`, the docs track's C8 sentence in
`engine/source_test.py`, and the branch's `c94476bd`, which counts the cross-source pass among a
poll tick's stages in `engine/poller.py`), in data (the regenerated corpus) and in tests (the
branch's timing fixes and the tracks' tests). No workflow, shell script, deploy file, updater file
or requirements file changed. So the backend lanes ran again on the merged head `1937aec5`, the way
section 9 records them, between 11:55 and 12:04 UTC: the backend interpreter (Python 3.11.18) with
the proxy and AWS variables unset, a fresh scratch PostgreSQL 16.15 cluster on a loopback port (run
as the mapped unprivileged user, as section 9 describes) and Redis 7.0.15 on another with no
persistence, both stopped afterwards. No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (the backend logged its "IN-MEMORY store" and "RAG uses JSON cosine" warnings, as on `848b3b13`) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 16 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4); the two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`) |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped, in 8 s |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane -v` from the root | 64 ran, OK, none skipped |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 44 s with 74 ok lines, 37 for each scenario, the same ok lines as section 17.7's run line for line (the pinned v0.2.0 `57eab676` and self-forward scenarios); the lane dropped its scratch databases |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 3 min 55 s beside the backend suite |
| Workflow and shell contracts, policy part | `check_ci_contract.py` and its unit tests in a fresh venv holding the pins of `.ci/requirements.txt` (PyYAML 6.0.2, ruff 0.12.5); `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; 4 scripts, 0 failed |
| Help Center and docs | with the pinned MkDocs toolchain (MkDocs 1.6.1, Material 9.6.19, mike 2.2.0): `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,609 chunks, with the five breadcrumb warnings and no other; 4 releases, newest update `0.2.2.2026-12-r21`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated) on a `git archive` of `1937aec5`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers and names `0.2.2.2026-12-r21` as its newest update |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run again, with section 15.6's readings standing, since no deploy, updater, workflow or shell
file changed: the deploy and updater contracts, and actionlint with ShellCheck. Not run here, as in
section 9: Bootstrap portability (it needs macOS Bash 3.2) and the release image builds (they need
the container registries).

### 18.9 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,493 B** on `1937aec5`, 270 B less
than section 17.8's 310,763 B and 152 B more than section 16.5's 310,341 B, inside I51's 160 B for
the I41 to I50 work (8 B spare), 8,493 B inside the 318,986 B budget and under the 400,000 B
ceiling, with 286 chunks, one more than section 17.8: the new `sources-refusal` chunk (847 B), which holds the `source_changed` check, the refusal sentences and the refusal
path the wizard and the Sources list load by dynamic import on the error path only (I51). It equals
the src track's own figure for its heads `2b459602` and `3abee7ec` (its worker on full stamped builds,
both verifiers on stamped `vite build`s of scratch copies), and of the 152 B over 310,341 B, 18 B are the wizard's Edit hold while
its own Make primary reads the list (310,475 B without it, the worker's figure); the rest is the
wizard's revision line and its dynamic import of the refusal module, which I51 accepts under W1. The polish track changes no entry code
(`KeyGuidePanel` is reached only through a lazy import; its verifier measured 310,717 B unstamped
with either panel), the docs track changes no Console file, and the regenerated corpus is not in
the entry. `bundle-first-paint` reads 43 of 43. The row is in `ENTRY-LEDGER.md`.

### 18.10 Open for the records

**For a ruling or an owner**

* **NP-SRC-V2-1** (minor, `pages/Sources.tsx`): a Make primary confirmed while that row's own
  switch save is still in flight is built on the optimistic row's old revision, so the second of
  the viewer's two saves is refused and the toast blames someone else; nothing is written over. The
  proposed fix holds the Make primary confirm (and the row menu's Make primary) while `busyId` is
  the row, as the switch is, or awaits the row's save first. **Settled** by I56: the row menu's
  Make primary is disabled while that row saves, and a Make primary confirmed while the row's save
  is in flight waits for it and is built on the source it returned; the second round builds every
  list save on the viewer's own earlier saves and makes a bulk action wait for the list's saves in
  flight (NP-SRC-P7-V1-1). A narrower case, a save of the primary source it demotes still in
  flight, is NP-SRC-P7-V2-1, open (sections 19.2 and 19.10).
* **NP-POLISH-V2-1** (minor): three Escape cases of the I52 shape are safe only in file order,
  two in `chat/message/__tests__/round12-message.test.tsx` ("retries a failed lookup ..." and
  "quotes the clarified question ...") and one in `components/__tests__/RuleLink.hosts.test.tsx`
  ("keeps a letter typed in the rule sheet ..."); the proposed fix wraps each find in
  `layerReady`. **Settled** by I57: the three cases wait with `layerReady`, and a sweep run with
  each case alone and with the files shuffled, under a late layer model and a scheduler model,
  fixed the other cases it found in two rounds (section 19.2, `FIX/AS-BUILT.md` section 14).
* **NP-POLISH-V2-2** (minor): `pages/__tests__/CaseDetail.requested-tab.test.tsx` line 627 reads
  the "Loading the trace" status synchronously after an unrelated wait, the NP-POLISH-V1-2 class,
  outside I52's Escape scope. **Settled** by I57: the read waits for the status it reads (section
  19.2).
* **NP-DOCS-V1-2, the rest** (minor): `DEPLOY.md` line 64 and section 3.5 (lines 311 to 314),
  `docs/concepts/architecture.md` line 56 and `docs/ENVIRONMENT.md` lines 163 to 164 still say
  OpenSearch and the Wazuh indexer are read; the manifest guard reads only the README and the
  compatibility page, and `ENVIRONMENT.md`'s line has no read verb for it to catch. **Settled** by
  I59: those three pages and nine others (20 sentences on 12 pages) and, in the second round,
  `docs/INGESTION.md`, `docs/sources/pull.md`, `SECURITY.md`'s diagram and a 0.2.1 known
  limitations heading say the Elasticsearch connector is read and OpenSearch and the Wazuh indexer
  cannot be read yet, and the read-claim guard reads 99 pages, sentences with no read verb among
  them (section 19.2); the docs final verifier's three further problems, NP-DOCS-V4-1 to V4-3, are
  open (section 19.11).
* **NP-DOCS-V2-1** (minor): `INSTALL.md` Path D checks out `v0.2.1` (line 1142) while its Console
  excerpt now defaults `TLSOC_VERSION` and the image tag to 0.2.2. **Settled** by I60: one sentence
  after the step 6 excerpt says to keep its two `TLSOC_VERSION` defaults equal to the
  `tlsoc-backend` default in the checkout's `docker-compose.tlsoc.yml`, with a guard (section
  19.2).
* **NP-DOCS-V2-2** (minor, test): `test_source_test_route.py`
  `test_demo_elastic_pinned_statuses_and_receivers` pins C21 (Latency) to pass, and C21 warns when
  a call takes more than 2 s of real time, so the case can fail under load; it is not in the load
  envelope of `FIX/AS-BUILT.md` section 9, and it is unchanged on the merged head. It passed in this
  step's full run (section 18.6). **Settled** by I61: `6a1f7bc7`'s autouse fixture sets
  `SLOW_CALL_S` to 30 s for every test not marked `real_source_test_deadlines`, and the docs track
  and both its verifiers proved under load harnesses of their own that the pin reads C21 pass on
  the head while a copy with real deadlines warns; no pin was loosened (section 19.2,
  `FIX/AS-BUILT.md` section 15).
* **NP-DOCS-V2-3** (minor): README stage 5 still says event clusters go on at risk 70 or more by
  default, which the Round 19 signal mode superseded for feeds declared as Events. **Settled** by
  I62: stage 5 says what event routing does by default, with a test that reads the floor, the
  share and the mode from the config and compares the signals with `ROUTING_SIGNALS` (section
  19.2).
* **Seen by the src worker, recorded in `SRC/AS-BUILT.md`:** the threshold tuner's applied
  `severity_floor` change keeps the source's `updated_at`, so a stale list or page save writes the
  old floor back (the NP-LIST-V1-1 shape); `PUT /api/settings` stamps no revision on the sources it
  writes (Round 19 behaviour; it clears no `is_primary` itself); and the setup wizard's own Add
  flow does not take `demoted` (practically unreachable). **Settled** by I63, I64 and I65: the
  tuner's floor writer and its rollback give the source a fresh `updated_at` in the same write;
  `PUT /api/settings` gives a fresh `updated_at` to each stored source whose content it changes
  and keeps the stored one of each source it leaves unchanged; and the wizard's Add flow puts each
  source in `demoted` into its list at the new revision, a defensive change, since the flow makes a
  new source primary only when the list is empty (section 19.2).
* **`Settings.demoSelection`'s first one second wait**, which timed out in 2 of an interrupted
  polish attempt's 4 strict runs under heavy load and is outside the polish track; it passed in
  every later strict run, this step's included. **Settled** by I58: the case renders inside an
  async act and reads the group at once, with no timer between (section 19.2).
* **The CI timing leftovers** (`FIX/AS-BUILT.md` section 10, not in this list but ruled with it):
  **Settled** by I66 to I69: the UDP self check looks once more after its deadline, the realtime
  bus keeps a subscriber's cancellation on Python 3.11, the cases a pause fails at the product's
  short default limits take `earlier_heap_frozen` or a still clock, and the suite freezes the heap
  collection leaves after collection (section 19.2, `FIX/AS-BUILT.md` section 13).

**Records (I55)**

* Record I46 to I54 in the CHANGELOG, known limitations, ROADMAP, AGENTS, HANDOFF and the Journal,
  and fix REC-V4-1 and REC-V4-2 (REC-V4-3 goes in the next Journal entry). The known limitation "A
  revision does not cover a source demoted or deleted elsewhere" goes, since I47 and I48 fix both
  server cases on this head; ROADMAP section M's lines for NP-LIST-V1-1, the deleted source, Save
  mappings, NP-LIST-V2-2, NP-LIST-V2-1, the December Demo numbering test, NP-FLAKE-V2R2-1,
  V-INGEST-4, V-INGEST-5, V2-DOCS-1 to V2-DOCS-3 and V-CON-2 are done, and the items above that a
  ruling leaves standing are added. **Done** (I55, section 18.11).
* `docs/reference/api.md` names the additive `demoted` answer and the `removed` field of a
  `409 source_changed` on `POST /api/sources`; it still says `source_changed` means only that
  someone saved since (lines 1249 and 1374), outside the src track's files. **Done** (I55).
* Place the Journal entries of section 18.3 in `Journal.md`. The docs worker's two entries and its
  first round summary did not reach this step (section 18.2); `FIX/AS-BUILT.md` section 12 holds
  that track's own record. **Done** (I55), with the docs worker's two entries, which reached the
  records step (section 18.11).
* `AGENTS.md`, `HANDOFF.md` and the 0.2.2 page's evidence read this section's figures (sections
  18.6 and 18.9). **Done** (I55).
* Rules stays the only method that can be chosen until the G1 question is answered, and no record
  says otherwise (I55).

### 18.11 The I55 records

The records step (ruling I55) ran on 2026-12-26 from 13:15 UTC on `0748e6ca`, with no code
change. It received the merge step's report and its own copy of the verifier record, which stops
earlier than the merge step's: inside the docs track's first verdict, in NP-DOCS-V1-1's proposed
fix. Against that copy it checked section 18.2: the src track's first and final verdicts, the
polish track's first and final verdicts and the docs track's first verdict up to that point (each
item's reasoning, each new problem with its evidence and proposed fix, and the tests run) are all
there, in plain prose with the scratch locations left out; past that point it had nothing to check
them against. Its task also carried the docs worker's two Journal entries (08:06Z, the first round,
and 09:27Z, the second), which sections 18.2 and 18.3 say did not reach the merge step; they are now
in `Journal.md`. They summarise both docs rounds in Journal form; the rounds' full summaries still
did not arrive, and `FIX/AS-BUILT.md` section 12 stays that track's own record.

| Record | Change |
|---|---|
| `INT.md` section 17.9 | each item a ruling of I46 to I54 decided reads **Settled** with its ruling and a pointer to this section: the December Demo test (I46), NP-LIST-V1-1 (I47), NP-LIST-V2-1 (I51), NP-LIST-V2-2 (I50), the deleted source (I48), Save mappings (I49), the `RunbookEditor` Escape cases (I52), the six copied verifier problems (I54) and the load envelope, which stays as recorded (I53) |
| `INT.md` section 3 | the "What became of them" paragraphs of the ingest, docs and console tracks, and the paragraph after the console track, say what I54 did with V-INGEST-4, V-INGEST-5, V2-DOCS-1 to V2-DOCS-3 and V-CON-2, with their commits and the merge, and that REC-V3-1 had given them ROADMAP lines (REC-V4-2) |
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I47 to I50 and says what they changed: a save built on the reading from before someone else's Make primary, and a save for a removed source, are refused (`demoted`, `removed`); the list keeps its own saves; the Add flow's Save mappings sends its own revision and its alert takes focus. The compatibility list names the `409` for a removed source, and a new Fixed bullet records the I54 documentation and message corrections. The `[0.2.2]` placeholder heading and the other release sections are untouched |
| `docs/releases/known-limitations.md`, Version 0.2.2 | "A revision does not cover a source demoted or deleted elsewhere" is gone: on this head the upsert route gives a demoted source a new revision and refuses a revision for a removed source (`api/routes.py`, `_apply` and `_refuse_stale_source_revision`). Nothing was added: no ruling has decided an item of section 18.10 yet, and as in section 17.9 such an item stays an unticked ROADMAP line rather than a limitation. No other Version 0.2.2 entry was made untrue by I46 to I54 |
| `docs/releases/0.2.2.md` | the source saves line and the Sources API bullet name the demoted and removed cases; the verification evidence reads this section's head `1937aec5` and its figures, with CI on pull request 166 passed on `090db1f1` and the later commits pending |
| `docs/reference/api.md` | `POST /api/sources` names `demoted` and the `removed` field of `409 source_changed`, and the error row says when a save is refused |
| `ROADMAP.md` section M | the source revisions, key guide regions, December Demo test, Escape race and copied verifier lines are ticked as done under their rulings; the load envelope stays unticked as a test infrastructure item (I53); new unticked lines carry section 18.10's items (the source revision cases left, the test items left, the documentation left). The key guide line now says the browser rechecks' key guide checks, `KGD/check-guides.mjs`, ran axe with the WCAG rule sets only, and that check 4b now runs `landmark-unique` (REC-V4-1) |
| `AGENTS.md` | the section 7 and 8 test count lines, the section 10 ruling range (I1 to I54), the Round 21 baseline paragraph (this section's head and figures) and the Round 21 bullet's ruling range and source save sentence; the bullet's dates, 2026-12-22 to 26, still hold |
| `docs/HANDOFF.md` | the Round 21 status (pull request 166 into `Testing`, CI passed on `090db1f1`, the later commits not pushed, the G1 question open, 0.2.1 on `main` awaiting its tag), the open items of section 18.10 and the quick start counts |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I55, the INT row names the I46 to I54 tracks in section 18, the FIX row its sections 10 to 12, the KGD row section 17 and the SRC row the rulings I47 to I51 |
| `Journal.md` | the orchestrator's five entries of 26 December from 02:50Z to 08:58Z, the thirteen entries of this workflow (the ten of section 18.3, the docs worker's two and the merge step's) in timestamp order, and the records step's own entry, which notes REC-V4-3: the 02:34Z entry's second run was the two files plus ten of the eleven, 12 files; that published entry is not rewritten |
| Knowledge corpus | regenerated in its own commit after these records: one chunk removed (the source revision limitation), one added and five changed on the 0.2.2 page, still 1,609 chunks with the five breadcrumb warnings |

The orchestrator's entries file held four more entries after the 02:50Z one the task named
(03:27Z, the chat fuse case; 06:36Z, 07:15Z and 08:58Z, the CI timing tracks behind
`FIX/AS-BUILT.md` section 10); none was in `Journal.md`, so all five were placed in timestamp order.
Each entry is as written; none held a dash, a local path, a port, a credential or an email address.

Checks on the records: `check_docs` (103 pages), `check_version` (with and without the testing
channel), `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`) and
`build_app_knowledge --check` (1,609 chunks) pass; the backend record and docs tests (the files
matching docs, release, whats_new, records, changelog, journal, known_limit and version, with
`test_app_knowledge`, `test_shipped_content_portable` and `test_round21_int_seams`, 33 files) gave
1,016 passed and 7 skipped. The dash check over the records' diff and commit messages and a search
of the diff for local paths, addresses and email addresses print nothing, and the spine diff
against `dfbcd6bf` is empty. Rules stays the only method that can be chosen until the G1 question is
answered, and no record says otherwise.

### 18.12 The records review

A records verifier read the I55 records on `ba5877d3` (the eight records commits after
`0748e6ca`, reviewed over `da99f84c..ba5877d3`): each I47 to I51 claim against the upsert route,
the refusal module and the Sources list, source page, Configuration tab and Add flow; the I54
claims against C8, `docs/sources/pull.md`, `docs/reference/compatibility.md`, INSTALL Path D and
the Compose file; V-CON-2 and REC-V4-1 against the axe options of `KGD/check-guides.mjs` and the
smoothness script; the figures against sections 18.6 and 18.9; the pull request, its CI and the
remote refs; the copied verdicts and the Journal entries against the workflow record; style and
the generators. Every claim it checked holds, REC-V4-1 to REC-V4-3 are fixed or noted, and no
record says a method other than Rules can be chosen. It found seven minor gaps (NP-REC-I55-1 to
NP-REC-I55-7), each fixed in the records; no code changed.

| Id | Record | Fix |
|---|---|---|
| NP-REC-I55-1 | `INT.md` section 17.9 | the third Records (I45) bullet still read **Done in part** and said a ruling that fixes NP-LIST-V1-1 narrows the limitation; it now ends **Done** (I55): I47 and I48 fixed both server cases, so the known limitation is gone rather than narrowed, and the two pages cover both cases |
| NP-REC-I55-2 | `docs/releases/0.2.2.md`, `AGENTS.md` | the release page's source saves line left out I50; it now says the list keeps its own saves, so **Make primary** confirmed on a row after that row's switch has saved is accepted, even from a dialog opened before, which makes the 13:30Z Journal entry's claim true. The AGENTS Round 21 bullet filed I50 under the refusals; it now reads refused too (I47 to I49), and the list's own saves no longer refused as someone else's change (I50) |
| NP-REC-I55-3 | `CHANGELOG.md` `[Unreleased]` | the compatibility list now says that a save that makes a source primary gives the source it replaces a new `updated_at` (answered in an additive `demoted`), so a later save of that source carrying its earlier revision answers `409 source_changed`, where it was accepted before |
| NP-REC-I55-4 | `docs/releases/0.2.2.md`, `INT.md` section 17.9, `ROADMAP.md` section M | "five more tests" counted findings as tests: the sweep had five findings over twelve test cases in six files (`FIX/AS-BUILT.md` section 12; 3, 1, 5, 2 and 1 cases, the third hunt leads case, the metrics read, failing from mid 2027), and the three lines now say so |
| NP-REC-I55-5 | `docs/sources/index.md` | **Reload** after a refusal for a removed source shows that the source is gone, as the Configuration tab says, not someone else's changes |
| NP-REC-I55-6 | `docs/HANDOFF.md` | the open list now names `PUT /api/settings` stamping no revision on the sources it writes and the setup wizard's own Add flow not taking `demoted`, beside the threshold tuner case, as section 18.10 does |
| NP-REC-I55-7 | `INT.md` section 17.10 | the second review of the I45 records, which found REC-V4-1 to REC-V4-3, is recorded with a table that points to their I55 fixes, and a line says these ids are distinct from section 16.8's REC-V4 |

The sources page and the 0.2.2 page are in the knowledge corpus, so it was regenerated in its own
commit (four chunks changed, still 1,609 chunks with the same five breadcrumb warnings); none of
the other edited files is in the corpus. The verifier's Journal entry and the fixer's are in
`Journal.md` in timestamp order. Section 18.10's items for a ruling or an owner stand, and Rules
stays the only method that can be chosen until the G1 question is answered.

## 19. Rulings I56 to I69

SIGNOFF's last table (I56 to I70) sent what section 18.10 left open and the leftovers of the CI
timing work (`FIX/AS-BUILT.md` section 10) to four tracks: the source revisions (I56, I63, I64 and
I65), the Console test order and waits (I57 and I58), the backend timing (I66 to I69) and the
documentation (I59 to I62). I70 is REC's. This step's base was the round branch at `59904823`, the
sign-off of I56 to I70, where all four tracks started. `git fetch origin claude/round21` found no
such remote branch: pull request 166 was merged into `Testing` on 2026-12-27 at 03:58 UTC as the
squash commit `e8adb96e`, and the branch is gone from the remote, so nothing was merged from it.
`origin/Testing` held that one commit the branch lacked; its tree equals this branch's `79852774`,
and it was merged last (section 19.4). This section records the tracks, their verifiers, the five
merges and the regeneration, the gates and lanes on the merged head `48744195`, the entry chunk and
what is still open for the records. It ran on 2026-12-27 from 07:08 UTC. At about 08:15 UTC an
interruption stopped the step while the second of three strict Console runs was in progress (Vitest
was ended by SIGTERM; the first run had passed). The step resumed at 08:16 UTC with no process of
its own left running: it checked every merge commit, its parents and its trailers, compared each
merge with what git merges on its own (section 19.4), ran the generator checks, the shorter checks
and `bundle-first-paint` again on the same head, and ran the three strict runs again from the start
(section 19.6).

### 19.1 The four tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| src | I56, I63, I64, I65 | `r21/p7-src`, `aab0dbee` | `efb15439` I63, a tuner severity floor change and its rollback give the source a fresh revision; `617ce820` I64, `PUT /api/settings` owns each stored source's revision; `06dfd82b` I56, NP-SRC-V2-1, the Sources list's Make primary waits for the row's own save; `772a0fd5` I65, the setup wizard's Add a source flow takes `demoted` from its save's answer; `3c3be845` I56, I63 to I65 docs, the refused source save sentences cover the new cases; `7f52918d` SRC notes, I56 and I63 to I65; `97c11186` SRC notes, the I63 cases fail on the base with the old tuner writers; `303fc8ae` I65, NP-SRC-P7-V1-3 and V1-2, the wizard's Add flow reads the list itself again; `6e1ad800` I56, NP-SRC-P7-V1-1, a bulk action builds each row on the viewer's own saves; `0c643549` NP-SRC-P7-V1-1 and V1-2 docs, the bulk sentence, and no wizard path a person cannot take; `aab0dbee` SRC notes, I56 and I65 round two |
| ctests | I57, I58 | `r21/p7-ctests`, `1bec1fd4` | `6765a165` the four I57 cases wait for what they read; `a462645c` I58, `Settings.demoSelection`'s first read waits for the page to settle, not for a timer; `0f6058ae` sweep, reads wait for the state they read; `4004dadf` sweep, a modified click no longer moves the next case's address; `a6546074` sweep, block placeholders in a file of their own; `0597e4f6` sweep, Escape and presses inside a layer wait until it is on top; `1d0d59f6` sweep, three cases no longer leave state for the next one; `00e83849` sweep, two more presses inside a layer wait until it is on top; `c5d33e67` sweep, the save window case presses Refresh once the first read lands; `04545591` sweep, the whole suite shuffled: the router's hash echo, the count-up case, the Response time read; `c430728c` sweep, a second whole-suite seed: seven more cases that relied on the order; `9863c406` sweep, the chat activity effects start each case with no shell user remembered; `969dc698` sweep, the whole suite under the scheduler model: four reads that did not wait; `9054e771` sweep, the palette's second Ctrl+K and the Approvals Group select; `db3362b5` FIX AS-BUILT section 14, I57 and I58; `32fa0091` NP-CTESTS-V1-1, two more RuleLink Escape cases wait until the lazy sheet is on top; `f262b52e` NP-CTESTS-V1-2, `overview.inventory`'s `openDeeper` waits for the Deeper analytics trigger; `19f6cc2a` NP-CTESTS-V1-3, three reads wait for what they read; `73e563e6` NP-CTESTS-V1-3, sweep round two, the dashboards library limit case waits for the boards; `8d2679a4` NP-CTESTS-V1-1, sweep round two, the drill case that only opens and closes the rule sheet waits for it; `1bec1fd4` FIX AS-BUILT section 14, round two |
| btiming | I66 to I69 | `r21/p7-btiming`, `25c6fe89` | `3e330b77` I66, the UDP self check looks for its datagram once more after its deadline; `e12378eb` I67, the realtime bus never loses a subscriber's cancellation; `47026ddc` I68, the cases a pause fails at the product's own short limits take `earlier_heap_frozen`; `993be398` I69, the seeded runbook step times are compared as instants, not as text; `91051617` I68, the cases a pause fails at the other product limits under 10 s take the fixture; `ce577bfa` I69, the suite freezes the heap collection leaves, and each file lets go of what it kept; `6a65f2ae` FIX AS-BUILT section 13 with the figures; `00b72cda` NP-BTIMING-V1-1, the refreeze waits until a file's last test lets go; `25c6fe89` FIX AS-BUILT 13.4 and 13.5, the second round |
| docs | I59 to I62 | `r21/p7-docs`, `44d063ae` | `0658ecb2` I59, NP-DOCS-V1-2, no page says OpenSearch or the Wazuh indexer is read; `610da7c0` I60, NP-DOCS-V2-1, Path D keeps the Console version equal to the backend one; `7734b327` I62, NP-DOCS-V2-3, README stage 5 says what event routing does by default; `326739dc` FIX AS-BUILT section 15, I59 to I62 and the C21 load proof (I61); `624eccab` I59, NP-DOCS-V3-1, V3-2 and V3-5, the read-claim guard reads more shapes and pages; `1de1e712` NP-DOCS-V3-4, the health pages say what `es_connected` and `store_type` report; `7b0d8346` NP-DOCS-V3-6, `INSTALL.md` says what this backend reads without naming 0.2.1; `44d063ae` FIX AS-BUILT section 15, the second round |

* **src.** The threshold tuner's `apply_severity_floor` and its rollback writer `_apply_rollback`
  give the source a fresh `updated_at` in the same write as the feed's new `severity_floor` (I63),
  so a list or page save built on the earlier reading is refused as `409 source_changed`; every
  path that writes a floor (the automatic pass, the apply route, an approved proposal and the
  compensations) goes through one of the two. `PUT /api/settings` gives a fresh `updated_at` to
  each stored source whose content it changes and keeps the stored one of each source it leaves
  unchanged, whatever the body sends (`_source_revisions_in_settings`, I64); the worker's survey
  found no Console page, script or docs example that sends `sources` on this route. On the Sources
  list (`pages/Sources.tsx`, I56) the row menu's Make primary is disabled while that row saves, a
  Make primary confirmed while a save of the row is in flight waits for it, each save is built on
  the row as the viewer's own earlier saves left it (`latest`, over `ownSaves`, the source each
  save returned and the sources it demoted), and a bulk action waits for the list's saves in
  flight before saving each row. The setup wizard passes its setter to its own Add flow, which
  reads the source list itself when it opens and puts each source in the save's `demoted` into the
  wizard's list at its new revision (`withDemoted`, I65; defensive, since the real flow makes a
  new source primary only when the list is empty). `docs/sources/index.md`, `docs/USAGE.md` and
  `docs/reference/api.md` cover the new cases. The record is `SRC/AS-BUILT.md`, "I56 and I63 to
  I65" and its round two.
* **ctests.** No product code changed. The two `round12-message` cases and the `RuleLink.hosts`
  case wait with `layerReady` before Escape and `CaseDetail.requested-tab`'s trace read waits for
  what it reads (the four named cases), as do the six cases the first verifier found and the two
  its second round's wider sweep found; `Settings.demoSelection` renders inside an async act and
  reads the group at once (I58). A sweep ran every Escape, outside press and state read case it
  picked alone and in shuffled order under a late layer model and a scheduler model, and the whole
  suite shuffled over many seeds, and fixed about forty cases in its first round and eight more in
  its second, across the 49 Console test files it changes or adds: Escape or presses before a lazy
  layer was on top, reads before their data or effect landed, and order dependences (module state,
  leaked timers, hash events, mock call counts, a lazy component resolving once a file, a shared
  poller read, a remembered shell user). Cases moved into four new files (block placeholders, the
  count-up case, the case hover card once loaded, the widget grid keyboard case). No assertion was
  loosened, no timeout raised and nothing skipped. The record is `FIX/AS-BUILT.md` section 14.
* **btiming.** Two product changes: the UDP self check in `engine/receiver_test.py` looks for its
  own datagram once more after its 1 s deadline (I66), and the subscriber's wait in `realtime.py`
  is `asyncio.timeout` around `sub.drain()`, so a cancellation that lands with a frame or the
  timer on one loop pass always ends the subscriber (I67). The tests a pause can fail at a short
  product limit under 10 s take `earlier_heap_frozen` or a still clock (I68), with no product
  limit or test bound changed; `993be398` compares the seeded runbook step times as instants.
  `backend/tests/conftest.py` freezes the heap collection leaves once the run is collected,
  `earlier_heap_frozen` keeps that freeze and marks the file, and a `pytest_runtest_protocol`
  wrapper unfreezes, collects and refreezes once a file's last test has let go of its fixture
  values (I69, NP-BTIMING-V1-1); a module fixture releases what a file kept. The record is
  `FIX/AS-BUILT.md` section 13.
* **docs.** No product code changed. Every root guide and documentation page an operator reads for
  this release says the Elasticsearch connector is read and that OpenSearch and Wazuh indexer
  sources save but are not read yet (I59, with `docs/INGESTION.md`, `docs/sources/pull.md` and
  `SECURITY.md` in the second round); the read-claim guard in `test_round21_help_center_docs.py`
  reads 99 pages with more verbs, list shapes and a paragraph pass. `INSTALL.md` Path D says to
  keep the excerpt's `TLSOC_VERSION` defaults equal to the `tlsoc-backend` default of the
  checkout's Compose file (I60) and no longer names 0.2.1 for what this backend reads
  (NP-DOCS-V3-6). README stage 5 says what event routing does by default and stage 10 that the one
  chat engine serves Workspace Chat and each case's chat (I62). `docs/RUNBOOK.md` and
  `docs/TROUBLESHOOTING.md` say what `es_connected` and `store_type` report (NP-DOCS-V3-4). The
  C21 load proof is recorded with no pin loosened (I61). The record is `FIX/AS-BUILT.md` section
  15.

### 19.2 The verifiers' verdicts

The workflow record handed to this step holds, for each track, the first and the final verifier's
verdicts (each item's reasoning, the new problems with their evidence and proposed fix, the tests
run and the verifier's Journal entry), and then the track summary (each worker's second and first
rounds: head, commits, what changed per item, tests, what was left undone and the Journal entry).
The record arrived cut short in two places. The verifier record stops inside the docs track's first
verdict, in NP-DOCS-V3-4's evidence, after "api/routes.py HealthResponse: es_co": the rest of
NP-DOCS-V3-4, NP-DOCS-V3-5 and NP-DOCS-V3-6, that verifier's tests and Journal entry, and the docs
track's whole final verdict did not arrive. The track summary holds the src worker's two rounds in
full and the ctests worker's second round in full; it stops inside the ctests worker's first round
Journal entry, in its Next line, after "the title prefix composer before its first", so the btiming
and docs workers' summaries did not arrive at all. Their commits are read from git (section 19.1);
the docs track's second round, which names and fixes NP-DOCS-V3-1 to NP-DOCS-V3-6, is in
`FIX/AS-BUILT.md` section 15, and the btiming worker's rounds in section 13. Everything that arrived
is copied below in plain prose, the verifiers' scratch locations and the local port numbers of their
checks left out; the Journal entries that arrived are in section 19.3.

**Source revisions, first verifier** (`r21/p7-src`, base `59904823`, head `97c11186`): I56
**fixed**, I63 **fixed**, I64 **fixed**, I65 **fixed**; three new minor problems, NP-SRC-P7-V1-1 to
NP-SRC-P7-V1-3.

* **I56.** `Sources.tsx` disables the row menu's Make primary while `busyId` is that row, and
  `upsert` keeps each row's save in flight (`inFlight`), which `setPrimary` waits for before
  building its body. The new Console file passed 10 at the head; with the base `Sources.tsx` put
  back in place, the two new I56 cases failed (the item had no `aria-disabled`, and two bodies
  were sent where one was expected), restored afterwards. In the browser, on the verifier's own
  seeded Demo with Demo Mode off and real Elasticsearch and webhook sources, `POST /api/sources`
  was held on the Quiet ES switch: the row menu's Make primary read `aria-disabled=true`, and a
  forced click opened no dialog. After the release it was offered again about 2.2 s later, once
  the save and the reload had landed; choosing it and confirming at once sent a second save with
  `expected_updated_at` equal to the revision in the switch save's answer. Both saves answered
  200, and the only toast was "Quiet ES is now the primary source". The bulk variant works too:
  with Lake ES's bulk Turn off held, Make primary confirmed on Lake ES sent nothing while the bulk
  save was held, was then built on the bulk answer's revision with `enabled` false, both saves
  answered 200, and the toasts were "1 source turned off" and "Lake ES is now the primary source".
  A related case stays open: NP-SRC-P7-V1-1, Make primary on a row a bulk action has not reached
  yet.
* **I63.** `apply_severity_floor` and `_apply_rollback` set `updated_at=iso_now()` in the same
  `model_copy` that writes the new floor; by grep they are the only writers of a feed's
  `severity_floor` in `backend/app`, serving the automatic pass, the apply route, approved
  proposals and the compensations. The new tests pass at the head (4 of 4); with the base tuner in
  place both I63 cases fail, and with only the rollback stamp reverted the rollback case alone
  fails, so each half has its own test. The verifier's own scratch test, with no `updated_at`
  assertions, drove the real `state.threshold_tuner` pass and `POST
  /api/tuning/src1:feedA/rollback`: on the base code the stale save after the tune answered 200
  and the floor went back from 3 to 2, and the stale save after the rollback answered 200 and the
  floor went back from 2 to 3; at the head both answered `409 source_changed`, and the floor
  stayed 3 and 2. Checked and needing no change: `updated_at` is a bookkeeping key in
  `changed_values`, so the settings compare-and-swap does not see the fresh stamp as a race, and
  no tuner code compares whole source dumps.
* **I64.** `_source_revisions_in_settings` runs after `keep_config_secrets_in_settings`: a stored
  source unchanged apart from `updated_at` keeps its stored revision, a changed one gets
  `iso_now()`, and a source the body adds is left alone. The new route tests fail on the base
  route (the wh1 revision did not change; wh2 took "a-revision-the-client-made-up") and pass at
  the head. Live API checks against the verifier's Demo backend, with Python `urllib` and a bearer
  token: a `PUT /api/settings` that renamed wh-1 gave it a new revision and kept every other
  source's, Elasticsearch sources with `index_patterns` included; a page save built on the earlier
  wh-1 reading answered `409 source_changed` and kept the settings name; a PUT carrying a made-up
  revision for the unchanged wh-2 kept the stored one, and a page save of wh-2 on its original
  reading answered 200; a full GET then PUT settings round trip kept every revision, including a
  webhook created with `token` and `shared_secret` in its config. The verifier's scratch test on
  the base code showed the stale wh-1 save answering 200 and writing "Hook one" back. No Console
  page, script or docs example sends `sources` on this route; the worker's survey left out
  `automation.ts`'s `api.put('settings')` calls (the autopilot profile and
  `background_scan_enabled`), but those send no sources either, so its conclusion holds.
* **I65.** As the ruling asks, the wizard passes `setSources` and its visible list to
  `WizardSourceFlow`, and when a save's answer carries `demoted` the flow replaces the list with
  `withDemoted(list, demoted)`. The new test passes at the head; with the base `Wizard.tsx` and
  `WizardSourceFlow.tsx` it fails, because the row still reads Primary, and in a scratch copy
  without that badge check the base Edit went out with `expected_updated_at`
  "...09:00:00.000001+00:00#es-1" and `is_primary` true, and was refused. In the browser with Demo
  Mode off, with the Add flow's save body made to carry `is_primary` true and the following `GET
  /api/sources` held, Prod ES lost its Primary badge before the reload, and its Edit (Test
  connection failed, then Save without a passing test, then Save source) sent
  `expected_updated_at` equal to the revision in `demoted` and answered 200. `is_primary` had to
  be forced because the real Add flow has no Primary source switch (none on the connect step or
  the review step; `AddSourceSteps` never renders `DisplaySection`); the flow marks a new source
  primary only when the wizard's list is empty, so the path is practically unreachable, as section
  18.10 said. See NP-SRC-P7-V1-2 and NP-SRC-P7-V1-3.
* **NP-SRC-P7-V1-1** (minor, `pages/Sources.tsx`). Make primary on a row a running bulk action has
  not reached yet goes out at once, because nothing is in flight for that row yet. The bulk later
  saves that row from its snapshot (`targets = selectedSources`, taken at the start), so that save
  is refused, the warning toast blames someone else for the viewer's own Make primary, and the
  viewer's bulk change is not applied to the row: the class of NP-SRC-V2-1, while the ruling's
  literal case, a save already in flight, is fixed. Evidence: in the browser, Prod ES and Lake ES
  selected and a bulk Turn on with its first save (es-b) held, then Make primary confirmed on Prod
  ES: the saves were es-b on (200), es-a primary (200), es-a on (`409 source_changed`), with the
  toasts "Prod ES is now the primary source" and "1 turned on, 1 not. Prod ES changed after the
  list loaded, so nothing was saved for it."; a scratch Vitest case on the track's harness gave
  the same at the head. The same code is on the base, so the track did not introduce it, but the
  AS-BUILT residuals named only the Enabled switch during a bulk save of that row. Proposed fix:
  have `bulkSetEnabled` build each target's body from the list's current row and wait on
  `inFlight` for that id, or hold Make primary on rows a running bulk action still has queued,
  with a Console case (two rows, the first save held, Make primary on the second, both of the
  viewer's saves accepted).
* **NP-SRC-P7-V1-2** (minor, `SRC/AS-BUILT.md`). Three records described a wizard path a person
  cannot take: the real Add flow offers no primary choice (`AddSourceSteps` sets `isPrimary` only
  from `defaultPrimary`, which the wizard sets as `listed.length === 0`), so a wizard demotion
  happens only when the step's list is empty, and then the list cannot hold the demoted row. The
  AS-BUILT residual about the wizard's notice after an Add flow save "that the person marked
  primary" named a box that does not exist; `USAGE.md` and `sources/index.md` said the step's list
  holds the replaced source with its new revision, when in the only reachable case it is not in
  the list; and `Wizard.add-demoted.round21.test.tsx` mocks `AddSourceSteps` to save `isPrimary:
  true` while a row is listed and pinned "Source saved" for that state. Evidence: grep found
  `isPrimary`, `is_primary` and `DisplaySection` under the Add flow only in `AddSourceSteps.tsx`
  (`defaultPrimary` or `existing.is_primary`), `DisplaySection` imported only by
  `page/ConfigurationTab.tsx`, and the browser showed no Primary source switch on either step.
  Proposed fix: correct the residual and say the I65 patch is defensive, cut or drop the wizard
  sentence on the two pages, and keep the test's mock with a comment that the real flow has no
  primary choice, without pinning the notice.
* **NP-SRC-P7-V1-3** (minor, `pages/Wizard.tsx`). Passing `sources={listed}` meant the wizard's
  Add flow no longer read the source list when it opened, so its syslog port check (SRC-D6, the
  only port check, since the server does not check ports) and draft checks used the wizard's last
  list read, and a syslog source someone else added since was no longer caught. Evidence:
  `WizardSourceFlow`'s effect calls `api.listSources()` only when `sources` is undefined; its doc
  comment still said the flow reads the list itself when the prop is absent. Proposed fix: keep
  the flow's own list read in the wizard, for example by passing the list used for the demoted
  patch under a separate prop or a setter the wizard wraps, or refresh the wizard's list when the
  flow opens.
* **Tests run.** Backend, with the proxy and AWS variables unset:
  `test_source_revision_writers.py` 4 passed at the head (the two I63 cases fail with the base
  tuner, the rollback case alone with only the rollback stamp reverted, the two I64 cases with the
  base `routes.py`); the verifier's own scratch test (copied in and removed) through the real
  tuner pass, the rollback route, `POST /api/sources` and `PUT /api/settings` (stale saves
  answered 200 and wrote the old floor or name back on the base, `409 source_changed` with the
  newer values kept at the head); 42 files that touch the tuner or `PUT /api/settings` with
  sources, 1,687 passed; 17 files that read `sources/index.md`, `USAGE.md` or the API reference,
  540 passed. Ruff fatal set clean; `check_docs` 103 pages; `build_app_knowledge --check` stale
  only for `sources/index#the-sources-page:3` and `:4`, as expected. Console: `tsc` clean, eslint
  clean on the 5 changed files; `Sources.source-revisions.round21` and
  `Wizard.add-demoted.round21` 11 passed at the head (2 I56 cases fail with the base
  `Sources.tsx`; the I65 case with the base wizard files). The track suites (38 files) at a load
  average of 11 to 14 gave 436 passed and 3 failed (two `Sources.save-window` timeouts at 5 s and
  one `TestPanel` `findBy`) and then 438 passed and 1 failed (a save window timeout); both files
  pass alone three times out of three, the save window test's per-test durations alone are the
  same at the head and the base, and the same set with the base sources also timed out in that
  file, so the verifier read it as load sensitivity outside the track. Browser: the I56 switch and
  bulk cases fixed, the not-yet-reached row reproducing NP-SRC-P7-V1-1, I65 passing only with
  `is_primary` injected. Entry chunk, stamped by the verifier: 310,493 B with the base sources and
  310,557 B at the head (+64 B, exactly the allowance), 286 chunks and 4 module preloads both
  times, `bundle-first-paint` 43 of 43. Spine and dash checks empty, the Claude identity and both
  trailers on all seven commits, the verifier's Demo stopped.

**What became of them.** The src worker's second round (`303fc8ae`, `6e1ad800`, `0c643549`,
`aab0dbee`) agreed with all three and fixed each. NP-SRC-P7-V1-1: the list keeps a record of the
viewer's own saves (`ownSaves`, keyed by the revision each save replaced, with the source it
returned and each source it demoted at its new revision, no longer primary); `latest(row)` follows
it and `upsert` builds every save on it; `bulkSetEnabled` waits for the list's saves in flight and
builds each row with `latest(target)`; a change someone else saved is not in that record and is
still refused. Four new cases, which fail with `97c11186`'s `Sources.tsx` (4 failed, 10 passed) and
pass at the head (14 passed); in the browser the verifier's steps gave 200, 200, 200 and "2 sources
turned off" at the head, and 409 with "1 turned off, 1 not. Quiet ES changed after the list loaded,
so nothing was saved for it." with `97c11186`'s files. NP-SRC-P7-V1-3: the wizard passes only its
setter, the flow reads the list when it opens, and the demoted patch is a functional update that
leaves a list holding none of the demoted sources as the same array;
`Wizard.flow-list.round21.test.tsx` fails with `97c11186`'s files and passes at the head and on the
base. NP-SRC-P7-V1-2: the AS-BUILT residual is gone and the I65 bullet says the patch is defensive,
the wizard sentence is dropped from the two pages, and the test's comment says its mocked steps
reach a state the real flow cannot and no longer pins the notice. The entry chunk at the head is
310,547 B, +54 B, 10 B less than `97c11186`.

**Source revisions, final verifier** (base `59904823`, head `aab0dbee`): I56 **fixed**, I63
**fixed**, I64 **fixed**, I65 **fixed**; one new minor problem, NP-SRC-P7-V2-1.

* **I56.** The verifier reproduced NP-SRC-V2-1 in the browser with the base `Sources.tsx` in
  place, on its own seeded Demo with Demo Mode off and three Elasticsearch pull sources plus two
  webhooks: with the Quiet ES switch's POST held, the row menu's Make primary was enabled, the
  dialog opened, the switch save answered 409 and the toast read "Quiet ES was not turned off.
  Someone changed this source after the list loaded, so nothing was saved." At the head the same
  steps go differently: Make primary has `aria-disabled=true` while the switch save is held and a
  forced click opens no dialog; after the release the item is offered again about 1.2 s later,
  once the reload lands, and Make primary is then built on the revision the switch returned
  (`enabled=false`, `is_primary=true`); both saves answered 200 and the only toasts were "Quiet ES
  turned off" and "Quiet ES is now the primary source". The bulk variant also works at the head:
  with a bulk Turn off of Quiet ES held and Make primary confirmed on that row, no second request
  was sent until the held save landed, Make primary was built on its revision, and both answered
  200. NP-SRC-P7-V1-1 is fixed in the browser: with Lake ES and Quiet ES selected and the bulk's
  first save held, Make primary on Quiet ES and then the release gave 200, 200, 200, the third
  save built on the revision from Make primary with `is_primary=true`, and the toast "2 sources
  turned off"; the demoted variant (Lake ES and Prod ES) sent Prod ES's save with
  `is_primary=false` on the demoted revision and got 200; with `97c11186`'s `Sources.tsx` both
  variants answered 409, their notices saying "Quiet ES changed after the list loaded" and "Prod
  ES changed after the list loaded"; a variant with webhook rows (Hook one, Hook two and Quiet ES)
  answered 200 for all four saves. Console: `Sources.source-revisions.round21` passes 14 of 14 at
  the head; with the base `Sources.tsx` the six new cases fail (`aria-disabled` missing, the
  dialog opens, saves go out at once or on the old revision); with `97c11186`'s file the four V1-1
  cases fail. The verifier mutated five parts of the fix one at a time (the disabled item,
  `setPrimary`'s await of the row's save in flight, the bulk's await of the list's saves in
  flight, the demoted record, and `latest()`), and each mutation fails at least one case. The I50
  case was rewritten to open its dialog during a bulk save, which is justified: since I56 the
  dialog cannot be opened while the row's switch is saving.
* **I63.** `test_source_revision_writers.py` passes 4 of 4 at the head; with the base
  `threshold_tuner.py` and `routes.py` put back all 4 fail on the revision assertions and the
  made-up revision survives. A scratch test without the revision assertion, against the real
  `AppState` and routes: the automatic pass (floor 2 to 3), an approved proposal (`POST
  /api/proposals/{id}/approve`, through `materialize_approved_tuning`) and `POST
  /api/tuning/floor_rule/apply`, each followed by a stale source save, answered 409 at the head
  with the floor kept at 3, and 200 on the base with the floor written back to 2; the rollback
  route case passes at the head and fails on the base. Both writers stamp `iso_now()` in the same
  `model_copy` as the new floor, and the compensation path goes through `_apply_rollback`. A live
  tuner apply could not run on the Demo, which has no analyst-confirmed cases, so these checks ran
  in process against the real app.
* **I64.** The verifier repeated the survey of clients that call `PUT /api/settings`: the Settings
  page leaves `sources` out of its patch (`NON_EDITABLE_KEYS` in `settings-dirty.ts`);
  `SessionPolicyEditor`, `rules/api.ts`, `Security.tsx` and the two `automation.ts` writes send
  their own blocks; the wizard only reads settings; no script or docs example sends `sources`. So
  no Console page can write an older source over a newer one through this route. Live API checks
  on the Demo with a bearer token: `PUT /api/settings` without `sources` answered 200 and every
  source kept its revision; a rename of Hook one through settings gave it a fresh revision and the
  other four kept theirs; a stale page save of Hook one answered `409 source_changed` (the body's
  detail code `source_changed`, `removed` false) with the settings name kept and the source still
  enabled; an unchanged Hook two kept its stored revision when the body sent a made-up one and
  again when the body left `updated_at` out, and a page save built on its original reading then
  answered 200. In process, a GET then PUT round trip of an Elasticsearch, a webhook (with a token
  configured) and a syslog source kept every revision, and an unrelated preferences write injected
  into the settings write's compare-and-swap window left the write succeeding on its first
  attempt, because `updated_at` is a bookkeeping key there.
* **I65.** `Wizard.add-demoted.round21` passes at the head; with the base `Wizard.tsx` and
  `WizardSourceFlow.tsx` it fails, and the `WizardSourceFlow` `withDemoted` case fails with
  "withDemoted is not a function"; with `97c11186`'s files, `Wizard.flow-list.round21` fails (no
  alert) and the `withDemoted` identity case fails (`Object.is`). In the browser, in Settings,
  Re-run setup wizard, Data sources, Add source, Elasticsearch, the real flow offers no primary
  choice once a source is listed (no Primary switch); to reach the ruling's state the verifier
  rewrote the save body to `is_primary` true, as the test mocks it, and held the list read that
  follows the save. At the head the save answered 200 with `demoted` naming es-a, the Prod ES row
  lost its Primary badge before the reload, and an Edit of Prod ES built on the demoted revision
  with `is_primary=false` answered 200; with the base wizard files the row still read Primary, the
  Edit was built on the old revision with `is_primary=true`, answered 409, and the flow showed
  "Someone changed this source after you opened it." NP-SRC-P7-V1-3 at the head: a syslog source
  added through the API after the step loaded is caught by the FortiGate preset, which says that
  Edge firewalls already listens on that TCP port and asks for another, with the Port field
  `aria-invalid=true`.
* **NP-SRC-P7-V2-1** (minor, `pages/Sources.tsx`, predates the round). Make primary on one row
  (`setPrimary`) waits only for that row's own save in flight, not for a save of the source it
  will demote. If a bulk or switch save of the current primary is in flight and reaches the
  server's write after the viewer's later Make primary, that save is refused and its notice blames
  a change that was the viewer's own Make primary; nothing is written over, and I56's wording
  covers the row's own save. Evidence: on the verifier's Demo with es-a "Prod ES" the primary pull
  source, a bulk Turn off of Prod ES alone with its POST held in Playwright before it reached the
  server, then Make primary confirmed on Quiet ES (200, `demoted` naming es-a), then the held save
  released: it went out on Prod ES's old revision with `is_primary=true` and answered 409, the
  toast reading "0 turned off, 1 not. Prod ES changed after the list loaded, so nothing was saved
  for it." The result is the same with the base `Sources.tsx`; it needs the earlier request to be
  processed after the later one (delayed in transit, or two audit appends finishing out of order
  before the write lock). Proposed fix: in `setPrimary`, wait for all of the list's saves in
  flight before building the body (as `bulkSetEnabled` now does), with a Console case (the bulk
  save of the primary held, Make primary confirmed on another row, both saves accepted with no
  warning), or record it as a residual beside the Enabled switch during a bulk save in
  `SRC/AS-BUILT.md`.
* **Tests run.** Console, at `aab0dbee`: the four new and changed files
  (`Sources.source-revisions.round21`, `Wizard.add-demoted.round21`, `Wizard.flow-list.round21`,
  `WizardSourceFlow`) 21 of 21 at the head; 8 failed and 13 passed with the three base Console
  files, each failure for its intended reason; 6 failed and 15 passed with `97c11186`'s files (the
  four V1-1 cases, flow-list and the `withDemoted` case); five mutations of `Sources.tsx` each
  fail 1 to 4 cases; the track suites (39 files) 445 of 445 with no act warnings; `tsc` and eslint
  on the 7 changed files clean. A stamped Vite build (the same stamp for both builds) read the
  entry at 310,547 B at the head against 310,493 B with the base's three Console files, +54 B
  inside the 64 B allowed, with 286 chunks and 4 module preloads both times; `bundle-first-paint`
  43 of 43. Backend: `test_source_revision_writers.py` 4 passed at the head and all 4 fail with
  the base tuner and routes; the scratch tests at the head and on the base (automatic pass,
  approved proposal, apply route, settings round trip with a secret, and the settings
  compare-and-swap under a racing unrelated write); 128 files that touch the tuner,
  `/api/settings`, `/api/sources` or `/api/tuning`, or read the Help Center pages, 3,915 passed
  and 10 skipped in 912 s. Ruff fatal set clean; `check_docs` 103 pages; `build_app_knowledge
  --check` stale only for `sources/index#the-sources-page:3` (changed) and `:4` (added), as
  expected. Spine and dash checks over the diff and all 11 commit messages empty; the Claude
  identity and both trailers on all 11 commits; no retired word, local address, path or model id
  in the added lines. Browser, at the head and with the base or `97c11186` files: the I56 switch
  and bulk cases, the V1-1 reach, demoted and webhook variants, the I65 wizard Edit, the V1-3 port
  check and the NP-SRC-P7-V2-1 probe, with API and curl checks for I64. The verifier's Demo was
  stopped and the worktree left clean.

NP-SRC-P7-V2-1 is open for a ruling (section 19.10).

**Console test order and waits, first verifier** (`r21/p7-ctests`, base `59904823`, head
`db3362b5`): I57 **partly**, I58 **fixed**; four new minor problems, NP-CTESTS-V1-1 to
NP-CTESTS-V1-4.

* **The verifier's models.** Two models built in scratch, without reusing the worker's. L is a
  Node load hook on the externalised Radix dismissable layer: a layer whose mount effect runs
  while React's act queue is empty is held 300 ms, and during that time it is not the top layer
  for Escape, ignores an outside press, and a modal one keeps the page's `pointer-events` none. S
  is a require hook that replaces React DOM's scheduler with a queue of its own: one task per
  slice, each slice 2 to 6 ms late, seeded. A setup file fails the file if the model is not in
  force. The base (`59904823`) and the head (`db3362b5`) ran as separate scratch trees.
* **I57.** The four named cases are fixed; each ran alone, 5 runs a side. Retries: under L the
  base passed 0 of 5 and the head 5 of 5, under S the same (at the base focus was not back on
  Inspect). Quotes: under L the base 0 of 5, the head 5 of 5 (at the base the dialog was still
  open after Escape). The `RuleLink.hosts` letter and Escape case: under L the base 0 of 5, the
  head 5 of 5. "Loading the trace": under S the base 0 of 5 ("Unable to find status Loading the
  trace"), the head 5 of 5. The order fixes hold: each file shuffled with the verifier's seeds 61
  to 66 and 71 to 76, no model, failed in 1 to 4 of 6 seeds on the bases (`route-link`,
  `PageHeader`, `primitives`, `nav.behaviour`, `router-same-page`, `effects`,
  `NavSidebar.nav-count`, `openEvent`, `case-hover`, `LoadingNumeral`, `round13-message`,
  `dashboard-widget-grid`, `Wizard.round14`, `CaseChat.starters` and `glyph`) and in 0 of 6 on the
  heads with the new files. The whole suite shuffled at the head: no model with seed 3131, 13,019
  passed and 0 failed (the one file failure came from the scratch tree, which lacked
  `mkdocs.yml`); under S with seed 4141, one failure in `loading-turns`, which did not reproduce
  alone (8 of 8) or in its file shuffled with the same seed, so the verifier took it as load;
  under L with seed 5353, 13,022 passed and 0 failed. The sweep was not complete: it missed cases
  of exactly the ruled shape, two of them in files the track edited. Two Escape cases in
  `RuleLink.test.tsx` fail alone under L 5 of 5 at the head (NP-CTESTS-V1-1); the
  `overview.inventory` fallback case fails at the head with no model, in 2 of 4 runs of its file
  shuffled with seed 72 (NP-CTESTS-V1-2); a seeded sample of 450 of 1,852 statically picked
  read-shape cases, each run alone under S, found 3 more, each failing 4 of 4 at the head
  (NP-CTESTS-V1-3). Section 14 also overstated one point (NP-CTESTS-V1-4).
* **I58.** The head renders each case inside an async act, which drains React's act queue, and
  then reads the radio group at once, so the read no longer depends on a one second timer; the
  lazy rows are preloaded in `beforeAll` and every read is mocked to resolve in microtasks, so
  nothing in the chain waits on wall time. Under the verifier's own load harness (14 busy loops in
  the runs' own session, base and head side by side, two copies a side, three rounds, load 8.7 to
  13.9), the base failed 6 of 6, each with "Unable to find role radiogroup How a runbook is
  chosen" at its first wait (case time 1.27 to 1.40 s), and the head passed 6 of 6 (2.6 to 3.0 s,
  inside the 5 s case limit); with 6 loops (load up to 6.5) both passed. Under S, the case alone
  passed on the base too at 2 to 6, 15 to 30 and 60 to 120 ms slices; at 150 to 300 ms slices the
  base failed 3 of 3 and the head passed 3 of 3, the verifier's scheduler needing a longer delay
  than the worker's to push the first wait past one second. The head shows no act warning (0 bytes
  of stderr in all three strict runs), and the file's second case is unchanged in meaning.
* **NP-CTESTS-V1-1** (minor, `components/__tests__/RuleLink.test.tsx`). Two Escape cases of the
  I52 and I57 shape remained, each pressing Escape on the lazy rule sheet found with
  `findByRole('dialog')` without waiting with `layerReady`: "opens the sheet, marks itself while
  open and gives focus back on close" (about line 125) and "keeps the sheet open when a refresh
  drops the row that opened it, and gives focus to the main region on close" (about line 230),
  which waits only on a fixed 50 ms act sleep; both were safe only because earlier cases in the
  file warm the lazy sheet, and the track had fixed the sibling case between them. Evidence: under
  L each case alone failed 5 of 5 at the head and 5 of 5 at the base ("expected <div role=dialog>
  to be null" after Escape); without a model and under S each passed alone; the whole file in file
  order under L passed 17 of 17; the L sweep of the 224 swept files shuffled with seed 4242 failed
  the refresh case; with the find wrapped in `layerReady` in a scratch copy each passed alone
  under L 5 of 5; the refresh case failed at an L delay of 300 ms and passed at 120 ms, so only
  the 50 ms timer and the case's own run time stood between it and the race. Proposed fix: wrap
  both finds in `layerReady`, as the third case in the file does.
* **NP-CTESTS-V1-2** (minor, `__tests__/overview.inventory.test.tsx`). The case "falls back to
  all-time verdicts captioned \"all time\", without the window-only analyst row" read the Deeper
  analytics button with `getByRole` straight after an unrelated wait (in `openDeeper`, after
  `await screen.findByTestId('page-hero')`), while the button draws in a later render, so it fails
  without any model when it runs early in a shuffled file. Evidence: at the head with no model,
  the file shuffled with seed 72 failed this case in 2 of 4 runs ("Unable to find an accessible
  element with the role button and name /Deeper analytics/i"), and in 1 of 6 of the verifier's own
  seeds; alone under S it failed 3 of 3 at the head and at the base, and passed 2 of 2 alone
  without a model; all 43 cases of the file ran alone under S and only this one failed; with
  `openDeeper` finding the trigger with `findByRole` in a scratch copy, the case alone under S
  passed 3 of 3 and the file with seed 72 and no model 4 of 4. Proposed fix: `const trigger =
  await screen.findByRole('button', { name: /Deeper analytics/i });` in `openDeeper`.
* **NP-CTESTS-V1-3** (minor, `pages/__tests__/Approvals.round14.test.tsx` and others). The sweep
  missed more reads of the ruled shape, made at once after waiting for something else. Three were
  confirmed: `Approvals.round14` "lists proposals as rows of one queue panel, with sentence-case
  labels and no accent bar" reads the article right after the region wait (the track had fixed the
  file's sibling case for the same cause); `AuditPage` "labels Demo Mode rows and says which rows
  are real" reads the grid after the demo note wait; `CaseManager` "J below xl opens the next case
  and focuses its title, not the hidden queue" reads the queue row through `querySelector` after
  the embedded detail wait. The sample rate suggested about a dozen more. Evidence: the verifier's
  static scan picked 1,852 cases where a `getBy` read follows a wait for something else; a seeded
  random sample of 450 of them (198 files), each alone under S at the head, gave 3 failures, each
  failing alone under S 4 of 4 at the base and the head and passing alone without a model 2 of 2;
  with `findBy` in place of the first `getBy` in a scratch copy, the Approvals and AuditPage cases
  passed alone under S 3 of 3; at that rate the other 1,400 or so cases likely held about ten
  more. Proposed fix: wait for what each case reads, then run the remaining read-shape cases alone
  under a scheduler model, as I57 asks, rather than only the 733 the static pass chose.
* **NP-CTESTS-V1-4** (minor, `FIX/AS-BUILT.md`). Section 14 said "No assertion changed", while
  several assertions were restated or added, none loosened: the three modified-click cases
  (`route-link.round14`, `PageHeader`, `primitives.round14`) no longer assert `fireEvent`'s return
  value but an array a window listener records; `glyph` adds `expect(document.title).toBe('Agentic
  SOC')`; and several synchronous expects became `waitFor` or `findBy` (`TestPanel`,
  `release-updates`, `Overview.permissions` and others). The section also said the sweep was
  complete for every case of the shape, which the three findings above contradict. Proposed fix:
  say no assertion was loosened, that the modified-click cases assert the same thing through a
  window listener and that reads that raced now wait, and name NP-CTESTS-V1-1 to V1-3 as cases the
  sweep did not reach, or fix them and update the run table.
* **Tests run.** The two models in scratch outside the repository, with base and head as separate
  scratch trees removed at the end. Named cases alone, 5 runs a side under L and S: every base
  failure above, and the head 5 of 5 everywhere. I58: alone under S at 2 to 6, 15 to 30 and 60 to
  120 ms slices, base and head 5 of 5; at 150 to 300 ms slices, base 0 of 3 and head 3 of 3; alone
  under L and without a model, both 3 of 3; the load harness with 6 loops, both 6 of 6, and with
  14 loops, base 0 of 6 and head 6 of 6. The verifier's static scans: 86 layer lookups followed by
  Escape with no `layerReady`, and 1,852 reads after an unrelated wait. Alone at the head: the 86
  under L, 2 failed (`RuleLink`); the 86 under S, 0 failed; the 43 `overview.inventory` cases
  under S, 1 failed; the 450-case read sample under S, 3 failed. Shuffled: the 224 swept files
  under L with seed 4242 failed 1 (`RuleLink`, plus one scratch artefact), under S with seed 5151
  failed 1 (`overview.inventory`), with no model and seed 6161 failed 0; fifteen order-fix files
  and the moved-case pairs, 6 seeds each without a model, base failed in 1 to 4 of 6 seeds and the
  heads in 0 of 6 except `overview.inventory` (1 of 6, NP-CTESTS-V1-2); the whole suite at the
  head as above. The fixes checked in a scratch copy (`layerReady` on the two `RuleLink` cases 5
  of 5 each under L; `findBy` on the `overview.inventory`, `AuditPage` and Approvals reads 3 of 3
  each under S, and `overview.inventory` with seed 72 and no model 4 of 4). `npm run test:strict`
  three times in a row in the track worktree: exit 0 and 0 bytes of stderr each time, 1,088 files,
  13,022 passed and 29 skipped each run, in 688, 700 and 690 s. `tsc` clean, eslint clean over the
  46 changed or added test files, the ruff fatal set clean, the spine diff empty, no dash in the
  diff or the 15 commit messages, the Claude identity and both trailers on all 15 commits, only
  Console test files and the FIX AS-BUILT changed, no retired word, local path, port or model
  identifier in what the diff adds, and no product code, so the entry chunk is untouched; the
  worktree clean and `webui/dist` absent.

**What became of them.** The ctests worker's second round (`32fa0091`, `f262b52e`, `19f6cc2a`,
`73e563e6`, `8d2679a4`, `1bec1fd4`) disagreed with nothing. NP-CTESTS-V1-1: both `RuleLink` cases
wait with `layerReady` before Escape (alone under L, each failed 3 of 3 at the base and passed 5 of
5 at the head). NP-CTESTS-V1-2: `openDeeper` waits for the trigger (alone under S, 4 of 4 failed at
the base and 5 of 5 passed at the head; the file with seed 72 and no model, 1 of 4 failed and 4 of 4
passed). NP-CTESTS-V1-3: the three named reads wait for what they read (alone under S, each 4 of 4
failed at the base and 5 of 5 passed at the head). A wider static pass with a TypeScript parser over
all 11,323 cases in 1,088 files picked 3,524 cases in 500 files (3,298 reads after a wait and 641
Escape or layer presses without `layerReady`), and each ran alone at the head under both models:
under S one case failed, `dashboards-library` "at 24 dashboards no draft is offered", fixed in
`73e563e6` (alone under S 5 of 5 failed at the base and 5 of 5 passed at the head); under L one case
failed, `round14-drill.render` "remembers nothing when a rule sheet is only opened and closed",
fixed in `8d2679a4` (alone under L 3 of 3 failed at the base and 5 of 5 passed at the head).
NP-CTESTS-V1-4: section 14 now says no assertion was loosened and names the restated ones, says the
first static pass of 733 cases was not complete, and has a "Round two" part. The whole suite
shuffled at `8d2679a4`: with no model and seed 8191, 13,022 of 13,022 passed; under S with seed
9283, 13,022 of 13,022; under L with seed 1357, 13,016 of 13,017 and one file that did not load, the
L artefacts section 14 records (`chart-resize.round14` does not load because react is mocked, and
the `Wizard.round14` discard-draft case fails under L with "Tooltip must be used within
TooltipProvider", passing alone under L 3 of 3).

**Console test order and waits, final verifier** (base `59904823`, head `1bec1fd4`): I57 **fixed**,
I58 **fixed**; one new minor problem, NP-CTESTS-V2-1.

* **I57.** Two models of the verifier's own, built outside the repository: L, a Node ESM load hook
  that rewrites Radix's dismissable layer so that a layer whose first render happens outside
  React's act scope ignores Escape and outside presses for 300 ms, and a modal one keeps
  `pointer-events` none; and S, a CommonJS compile hook on React's scheduler, each slice starting
  2 to 6 ms late on a seeded real timer and running one task. The base (the test files put back in
  a scratch copy) and the head ran side by side. The named cases, each alone, three runs a side:
  both `round12-message` cases and the `RuleLink.hosts` Escape case under L, base 3 of 3 failed
  each and head 3 of 3 passed each; the `CaseDetail.requested-tab` trace read under S, the same;
  the round two cases the same way (the two `RuleLink` Escape cases and the `round14-drill.render`
  opened-and-closed case under L; `overview.inventory` all-time fallback, Approvals rows,
  `AuditPage` Demo rows, `CaseManager` J below xl and `dashboards-library` at 24 dashboards under
  S), base 3 of 3 failed each and head 3 of 3 passed each. The verifier's own sweep: a
  TypeScript-parser scan picked 358 cases that press Escape, press outside or act inside a layer
  they found, each run alone under L, all 358 passing at the head and 15 failing at the base,
  every one a case this track fixed; 292 cases with a DOM read in the second statement after a
  wait (a shape the worker's pass, which looks only at the next statement, cannot select) each ran
  alone under S at the head, all passing; the 49 changed files at the head and their 45 base
  versions ran shuffled with seeds 5151 and 6262 (no model), 7373 and 8484 (S) and 9595 and 1717
  (L), the head passing 996 of 996 in all six runs and the base failing 3, 5, 19, 11, 15 and 10
  cases; the whole suite shuffled at the head under S (seed 3141) and under L (seed 2718), 13,022
  passed, 29 skipped and 0 failed each time. Assertions are the same or stronger (the
  modified-click cases test the same contract through a window listener, and `glyph` adds a
  check); there is no skip, retry, raised bound or sleep; the `router-same-page` `afterEach` adds
  only a zero-delay tick, the delay jsdom uses for its own `hashchange`; the new waits use real
  product hooks (`data-loading-row` in `DataTable`, the Loading the editor status, and
  `loadAnswerBlocks`, which already existed at the base). An early run of the S model was invalid
  because one anchor matched twice; the verifier made it require a unique match and reran every S
  result.
* **I58.** `Settings.demoSelection` renders inside an async act, so the settings read, the
  Runbooks section and the lazy How a runbook is chosen rows settle before the first read, which
  is then a synchronous `getByRole` instead of a `findByRole` with a one second timer. Fail before
  with the verifier's slowed scheduler, each case alone: at 100 to 200 ms per slice the named case
  ("reads the settings again, and a save of another runbook setting sends no selection") failed 3
  of 3 on the base at the first wait with "Unable to find role radiogroup How a runbook is
  chosen", and passed 3 of 3 at the head; at 60 to 120 ms the file's other case, which had the
  same first wait, failed 2 of 2 on the base and passed 2 of 2 at the head. At 2 to 6 ms and at 15
  to 30 ms both sides passed 3 of 3; without a model both passed 2 of 2; under six busy loops both
  passed 2 of 2, so the verifier's load harness did not reproduce the original timeout, while the
  slowed scheduler shows the mechanism: the base waits on a timer and the head does not, because
  work inside act never reaches the scheduler.
* **NP-CTESTS-V2-1** (minor, `FIX/AS-BUILT.md`). Section 14 says the whole runs used "the list of
  1,085 files the sweep began with, which the three files this section adds were not in", while
  the section adds four test files. Evidence: `git log --diff-filter=A 59904823..HEAD -- webui`
  lists four added files (`round13-message.placeholders.test.tsx` in `a6546074`,
  `LoadingNumeral.countup.test.tsx` in `04545591`, and `dashboard-widget-grid.keyboard.test.tsx`
  and `case-hover.loaded.test.tsx` in `c430728c`); the base has 1,084 test files and the head
  1,088, so the 1,085 already held the placeholders file and only the three later files were
  missing from the list. Proposed fix: say "which the three files added after the placeholders
  file (case-hover.loaded, dashboard-widget-grid.keyboard and LoadingNumeral.countup) were not
  in".
* **Tests run.** At `1bec1fd4` unless marked, with the base `59904823` for comparison. `npm run
  test:strict` three times in a row: exit 0 and 0 bytes of stderr each, 1,088 files, 13,022 passed
  and 29 skipped, in 591, 592 and 619 s. `tsc` clean; eslint clean over the 49 changed or added
  Console test files; the ruff fatal set clean; the spine diff 0 bytes; no dash in the added lines
  or the 21 commit messages; all 21 commits by Claude with both trailers; every changed file a
  Console test or `FIX/AS-BUILT.md`, so no entry bytes can have changed; no retired word, local
  path, port, address or model identifier in the added lines. The model runs as above (twelve
  named cases alone, I58 at four slice ranges, with no model and under six busy loops, the 358 and
  292 scan sets, the swept files over six seeds, the whole suite under each model). The worktree
  was left clean at `1bec1fd4`, `webui/dist` absent, the scratch copy and caches removed and no
  process left running.

NP-CTESTS-V2-1 is open for the records (section 19.10).

**Backend timing, first verifier** (`r21/p7-btiming`, 7 commits from `59904823`, head `6a65f2ae`):
I66 **fixed**, I67 **fixed**, I68 **fixed**, I69 **fixed**; two new minor problems, NP-BTIMING-V1-1
and NP-BTIMING-V1-2.

* **I66.** The verifier's own reproduction against the base product and the head product, on the
  backend interpreter (Python 3.11.18): a real UDP `SyslogReceiver` plus an R4 run, with the pause
  injected in two ways the track did not use, (1) the check's clock jumping 1.2 s once the
  deadline is set and (2) the first `asyncio.sleep` blocking the whole process for 1.2 s. On the
  base both cases read R4 `fail`, "The listener did not answer a test from this backend.",
  although the datagram had arrived; at the head both pass, and the unpaused check passes in under
  0.5 s. The head `test_receiver_checks.py` run against the base product fails its two new pause
  cases (2 failed, 8 passed) and passes at the head (10 passed). The 1 s limit is unchanged
  (`deadline = now + 1.0`), and the unanswered case still waits at least 1 s and keeps the same
  summary. In the diff each look now follows a 50 ms sleep and the deadline test comes after the
  look, so a pause that spans the deadline always gets one more look before the report. Every
  receiver test passed in the realtime, SSE and receiver run.
* **I67.** A standalone reproduction loads each tree's `realtime.py` with stub collaborators. On
  3.11.18, base: a frame published and the consumer cancelled on one loop pass leaves the
  subscriber streaming 3.5 s after the cancel (4 chunks after connect, heartbeats included), with
  or without the 1 s heartbeat timer due on the same pass; head: it ends cancelled, with 0
  subscribers. On 3.12.3 and 3.13 both trees end promptly. That matches the cause: on 3.11
  `wait_for` returns `fut.result()` when the inner task is already done and drops the
  cancellation. `Timeout.__aexit__` is the same code in 3.11.18 and 3.12 (`uncancel()` no higher
  than the count at entry), the image runs 3.11.15 and `requires-python` is at least 3.11, so
  `asyncio.timeout` is correct on both. The head SSE test run against the base product gives 2
  failures, "the subscriber went on after its cancellation" with two heartbeats after the frame,
  and passes at the head (29 of 29 in the file). Under the verifier's own collection-pause plugin,
  with `earlier_heap_frozen` removed from
  `test_publish_many_delivers_one_frame_with_one_id_to_a_subscriber_on_all_topics`, the base hung,
  hitting the verifier's 150 s and 40 s timeouts after pauses of 0.85 s and 0.84 s at the test's
  0.5 s and 0.3 s waits; the head passed 4 of 4 runs with pauses of 0.81 to 0.95 s. The committed
  test keeps the fixture. In a frame-and-timer race without a cancel the frame is still delivered
  on both Pythons. All 45 realtime, SSE and receiver test files: 1,375 passed, 1 skipped.
* **I68.** The verifier's own pause plugin holds 6,000,000 lists when the tests start, then pauses
  on the next loop pass after each product wait under 10 s (`wait_for`, `wait` with a timeout,
  `timeout`) for as many full collections as outlast the limit plus 0.3 s, and can also pause
  synchronously at a chosen call for windows that have no wait. In the head tree each base test
  file was put beside the committed one, so only the signature differed; with the same plugin and
  pauses the old signature fails and the new passes for 10 functions: the source insights cases
  part (pauses 2.3 to 2.6 s, then 0.4 to 0.9 s), the TLS self check (2.3 s, then 0.0 s), the
  held-back count in flight (5.5 s, then 0.2 to 0.3 s), a Knowledge case label (1.03 s at the 0.3
  s read, then 0.21 s), the 5 s case page cache (5.5 s before the second read, then 0.0 s), and
  the Demo incident cooldown in `test_demo_api_integration` (5.9 s, then 2.6 s over the test's own
  heap) and in `test_audit_route_outcomes` (5.5 s, then 2.6 s); the `test_demo_native_sources`
  case on its still clock passes even under a 5.5 s pause. For the Health sampler, pauses at the
  probe waits alone did not fail the old test in the verifier's model, because the pause also cut
  the route probe that would have been the third; with a 10.7 s collection pause before tick 2
  (past `ROUTE_PROBE_TTL_S`) the old test fails `assert 3 == 2` and the new one passes with that
  pause at 1.6 s, which confirms the mechanism. As an adversarial check of the classification, 11
  whole files at the head ran under the plugin (the log event, case event and Logs explorer
  routes, runtime health, source insights, receivers, held-back counts, case labels and health
  instrumentation) and all passed under 324 pauses, `test_demo_mode_reads_the_demo_case_store`
  included. Not sweeping the jobs idle wait is right: at expiry the runner only loops again
  (`engine/jobs.py`, `_IDLE_SECONDS`). No product limit or test bound changed. The `993be398`
  runbook time fix is a true text-compare bug: "...:55Z" <= "...:55.008693Z" is false as text and
  true as instants.
* **I69.** The whole suite rerun in CI order, twice at once (`python -m pytest -q` from `backend`
  with the repository's `addopts`), with the verifier's own `gc.callbacks` probe; before is the
  head with `pytest_collection_finish` freezing nothing and the freeze tests taken out, after is
  the head as committed. Before: 19,031 passed, 47 skipped, 0 failed, 4,045 s; collections 1,165
  s, the longest 4.61 s, 684 full collections (1,045 s, median 1.44 s, 174 of 2 s or more), 608 s
  of collections in fixture setup, peak 1,969 MB. After: 19,036 passed, 47 skipped, 0 failed,
  3,597 s; collections 703 s, the longest 2.85 s, 3,288 full collections (586 s, median 0.09 s, 5
  of 2 s or more), 283 s in setup, peak 1,946 MB. Over the slowest third in CI order (the middle
  one, `test_docs_round12_lane_default.py` to `test_round15_wp4_case_images.py`, 6,408 tests) the
  wall time fell from 1,600 s to 1,495 s, and the last third from 1,373 s to 1,122 s. Adoption
  matches the worker's figures: no new failure and a lower longest pause. The five extra skips
  against the worker's run are in both of the verifier's runs, whose copies came from `git
  archive` and have no `.git`. `earlier_heap_frozen` still works with the freeze:
  `test_conftest_heap_freeze.py` passes in the full run, and with the old unconditional unfreeze
  restored `test_the_session_freeze_outlives_earlier_heap_frozen` fails. The release fixture is
  confirmed: after `test_chat_golden_set.py` the base keeps 1,075,126 tracked objects and the head
  493,256, a difference of 581,870 that matches the worker's 596,350 to 14,396. One gap remains:
  NP-BTIMING-V1-1.
* **NP-BTIMING-V1-1** (minor, `backend/tests/conftest.py`). The refreeze at a file's end ran too
  early: in the teardown of `_release_what_the_file_kept`, inside the teardown phase of the file's
  last item. pytest clears `item.funcargs` only after that whole phase, so the fixture values the
  file's last test requested (function and module scoped) were still referenced, were frozen
  again, and once the item let go were frozen garbage that no collection reached until a later
  file that uses `earlier_heap_frozen` refroze, or the run ended. AS-BUILT 13.4 ("collected once,
  at the file's end, and is not kept to the end of the run") and the docstrings of
  `earlier_heap_frozen` and `_release_what_the_file_kept` said otherwise, and no committed test
  covered this wiring (`test_what_the_freeze_kept_is_collected_when_the_file_ends` calls
  `_refreeze_session_heap` directly). Evidence: two scratch files, A with a module fixture that
  builds a two-node cycle and a test that takes it and `earlier_heap_frozen`, B calling
  `gc.collect()` and asserting the cycle's weakref is dead; with the head conftest B fails ("the
  cycle file A froze and dropped is still alive"), and `--setup-show` confirms `TEARDOWN M cycle`
  runs before `TEARDOWN M _release_what_the_file_kept`; with the pending refreeze moved to the
  next file's setup of the same fixture (before its yield) B passes (3 passed). On real files a
  probe file after the target, which unfreezes and collects, found 26,592 frozen unreachable
  objects after `test_source_insights.py` and 26,315 after `test_demo_api_integration.py` at the
  head, and 0 and 0 with the refreeze moved. Proposed fix: run the pending refreeze where the
  previous item has let go of its fixtures (at the start of the next file, or in a
  `pytest_runtest_protocol` hook wrapper after its yield when the next item is in another module
  or there is none), add a committed two-file test of the wiring, and correct the AS-BUILT 13.4
  sentence and the two docstrings.
* **NP-BTIMING-V1-2** (minor, `backend/app/stores/chat_feedback.py` and others, pre-existing
  product leak outside the track's scope, which the worker had already raised for a ruling). The
  per KV store registries `_STORES` in `stores/chat_feedback.py`, `chat_starters.py`, `hunts.py`
  and `source_tests.py` are `WeakKeyDictionary` objects whose values hold their key strongly
  (`ChatFeedbackStore(kv)` keeps `self._kv`), so no entry is ever released and every KV store
  passed to `feedback_store_for`, `starters_store_for`, `hunt_store_for` or
  `source_test_store_for` lives as long as the process: in the product, each Demo stack's KV and
  everything it holds. The suite's new release fixture only hides this between test files.
  Evidence: a scratch script at the head, for each of the four modules, created a KV object,
  called its `*_store_for(kv)`, dropped the only outside reference and called `gc.collect()`; in
  all four the registry still had 1 entry and the weakref to the dropped KV was still alive.
  Proposed fix, for a ruling, in product code: let the value refer to its store weakly
  (`weakref.ref(kv)` or a `weakref.proxy`), or key the registry by id with a `weakref.finalize`
  that removes the entry, as `engine/source_posture.py` already does, with a test that a dropped
  KV leaves the registry after `gc.collect()`.
* **Tests run.** The worktree left clean at `6a65f2ae`; every reproduction ran in scratch copies
  made with `git archive` (the base and the head), removed afterwards; Python 3.11.18, with 3.12.3
  and 3.13.18 for the realtime reproduction. I66: the verifier's UDP test (clock jump and blocking
  first sleep), base 2 failed and 1 passed, head 3 passed; the head `test_receiver_checks.py` on
  the base product 2 failed and 8 passed, on the head 10 passed. I67: the standalone reproduction,
  4 cases per tree and Python (3.11 base 2 of 4 hung, bounded at 3.5 s; 3.11 head 4 of 4 ended;
  3.12 and 3.13 4 of 4 ended on both trees); the head SSE test's new cases on the base product 2
  failed, the file at the head 29 passed; publish-many without the fixture under the verifier's
  plugin, base hung (timed out at 150 s and at 40 s), head 4 of 4 passed; the frame-and-timer race
  with no cancel delivered the frame on both trees on 3.11 and 3.12. I68: the verifier's plugin,
  old signature against new on 10 functions, 10 old fail (the Health one through a 10 s window
  pause) and 10 new pass; the adversarial sweep at the head over 11 files under 324 pauses, 222
  passed and 0 failed. I69: the two concurrent full CI-order runs above. The two-file refreeze
  wiring checks: head 1 failed and 2 passed, the refreeze moved to the next file's setup 3 passed,
  the old unconditional unfreeze 2 failed and 6 passed with `test_conftest_heap_freeze.py`; the
  frozen garbage probe after two real files 26,592 and 26,315 at the head, 0 and 0 with the
  refreeze moved; the golden-set retained objects, base 1,075,126 and head 493,256. The product
  registry leak script: all four registries keep a dropped KV. All 14 changed test files at the
  head, 408 passed; every realtime, SSE and receiver test (45 files at the head), 1,375 passed and
  1 skipped. Ruff fatal set clean; the dash check over the diff and all 7 commit messages empty;
  the spine diff 0 lines; the commit identity and both trailers on all 7 commits; no webui file
  changed, so entry bytes are unaffected; no paths, ports, credentials or retired word in the
  added lines.

**What became of them.** The btiming worker's second round (`00b72cda`, `25c6fe89`; its summary did
not arrive, so this is from `FIX/AS-BUILT.md` section 13.5) fixed NP-BTIMING-V1-1: the refreeze runs
from a `pytest_runtest_protocol` wrapper in `conftest.py`, after the test's protocol, when the next
test is in another file or there is none, and the cache release stays in the module fixture's
teardown. A probe file run after a target read 26,592 and 26,315 frozen unreachable objects with the
`ce577bfa` conftest put back and 0 and 0 with `00b72cda`; the new
`test_a_file_s_frozen_heap_is_collected_once_its_last_test_lets_go` runs the wiring in a pytest run
of its own over three files, failing with the `ce577bfa` conftest and passing (the file's 6) with
`00b72cda`; 13.4 and the docstrings were corrected. NP-BTIMING-V1-2 was confirmed again and left for
a ruling, since it is product code outside the track: no product caller keeps one of these stores
past the call that asked for it, so a value that holds its KV weakly or a registry keyed by id with
a `weakref.finalize` would not leave a caller with a dead store.

**Backend timing, final verifier** (base `59904823`, head `25c6fe89`): I66 **fixed**, I67 **fixed**,
I68 **fixed**, I69 **fixed**; one new minor problem, NP-BTIMING-V2-1.

* **I66.** The verifier's own script drives the real receiver and the R4 check with no test code,
  the pause being two full garbage collections over 8 million tracked lists queued on the next
  loop pass from the close that follows the send. Base: R4 reads `fail` with "The listener did not
  answer a test from this backend." (pause 1.29 s, check 1.30 s); head, the same pause: `pass`
  (1.33 s). With no pause both pass in 0.05 s; with nothing listening both fail after 1.01 s, so
  the 1 s wait is unchanged. The worker's new test against the base product code (the head test
  file copied into a base tree): both pause cases fail (2 failed; the unanswered case and the TLS
  case pass); at the head the file passes 10 of 10. In the code the loop now sleeps 0.05 s, looks,
  then tests the deadline, so the last look always comes after the deadline; the TCP path is
  untouched.
* **I67.** The verifier's own script runs the real `EventBus` from a base copy and from a head
  copy, publishing a frame and cancelling the consumer task on one pass, with a 4 s bound. The
  base never ended in any of three variants (plain; a 1.5 s collection pause that brings the 1 s
  heartbeat due on the same pass; the timer expiring first, then the frame and the cancel): after
  the frame it kept sending heartbeats, and only a second cancel ended it. The head ended at once
  in all three: cancelled, 0 subscribers, no frame yielded. A pure asyncio replica of the loop
  shows why: the `wait_for` form hangs on 3.11.18 (CI pins 3.11) but ends on 3.12.3 and 3.13.18,
  and the `asyncio.timeout` form ends on all three; in the interpreter's 3.11.18 source,
  `wait_for` returns `fut.result()` when the drain is done and so drops the cancellation, and
  `Timeout.__aexit__` raises `TimeoutError` only when `uncancel()` is no higher than the count at
  entry, otherwise the `CancelledError` goes on, so `asyncio.timeout` is right for 3.11 and 3.12.
  Tests: the new test fails on the base bus, 2 of 2 within its 3 s bound; with the verifier's
  pause plugin and `earlier_heap_frozen` taken off in a scratch copy, the publish-many case hung
  on the base bus until the verifier's 100 s bound killed it (pauses of 1.42 s and 0.73 s at its
  0.5 s and 0.3 s waits) and passed on the head bus (pauses of 1.32 s and 0.61 s); the committed
  test keeps the fixture. No frame is lost: with a frame and the heartbeat due on one pass and no
  cancel, base and head both read connected, id 1, id 2, heartbeat. All 71 realtime, SSE, receiver
  and heap-freeze test files at the head: 1,972 passed in 333 s.
* **I68.** The verifier's plugin allocates 8 million lists after collection, so the session freeze
  does not cover them; each product wait under 10 s is preceded by enough full collections to
  outlast its limit by 0.25 s (over a frozen heap the same count is short), and a call mode pauses
  after a chosen call, for clock windows that have no wait. Seven of the 22 functions ran twice
  each, with the base test file in the head tree and then at the head: the TLS self check (2 s
  connect) fails, then passes (pause 2.40 s, then 0.00 s); the held-back count (5 s request) fails
  with the reading `None`, then passes (5.68 s, then 0.28 s); the Knowledge case labels (0.3 s)
  fail with `None == 'CASE-000039'`, then pass; the source page cases part (2 s) fails with
  `KeyError`, then passes; the case page cache (a 5.19 s pause after the first read) fails, then
  passes (0.00 s); the Demo cooldown (a 5.5 s pause after the first trigger) fails, then passes on
  the still clock (the pause stays 5.85 s and it still passes); the Health sampler, with pauses
  just past each probe wait, passed even with the base signature, while one 10.78 s pause after
  the first store probe fails it `3 == 2` and it passes at the head (0.48 s), as NP-BTIMING-V2-1
  says. A head sweep under the plugin over 12 files that reach the named limits (the jobs idle
  wait skipped) gave 216 passed under 382 pauses, 257 of them past their limit, the longest 9.05
  s. The diff changes no product limit and no test bound: it only adds fixtures, one still clock
  and one instant comparison.
* **I69.** Before and after over the last third of the suite in CI order (245 files, 6,305 tests,
  the repository's `addopts`), run at the same time from archive copies with the verifier's
  `gc.callbacks` probe, the session freeze off against the head: 6,298 passed, 7 skipped, 0 failed
  in both; wall time 1,305.8 s against 1,113.4 s; all collections 349.1 s against 161.0 s; the
  longest collection 2.00 s against 1.16 s; full collections during tests 298 (294.4 s, median
  0.95 s) against 1,161 (116.4 s, median 0.07 s); full collections of 1 s or more 136 against 1;
  setup collections 202.0 s against 86.9 s; peak memory 1,094 MB against 1,033 MB; at the head the
  refreezes between tests took 17.0 s. This agrees with the worker's direction and supports
  adoption. The refreeze wiring: `test_conftest_heap_freeze.py` fails with the `ce577bfa` conftest
  put back (the inner run's second file finds the first file's cycle alive) and passes 6 of 6 at
  the head; the verifier's probe file, run after `test_poll_future_dated.py`, unfreezes and counts
  26,249 unreachable objects with the `ce577bfa` conftest and 0 at the head. `earlier_heap_frozen`
  still works under the session freeze: pauses over the ballast it froze were 0.0 to 0.48 s,
  against 1.2 to 10.8 s unfrozen. The heap growth trace (top files, the four store registries and
  `demo_hunts`) and the setup collection cost are recorded in AS-BUILT 13.4; NP-BTIMING-V1-2 stays
  open for a ruling, as recorded.
* **NP-BTIMING-V2-1** (minor, `FIX/AS-BUILT.md`). Section 13.3's table row for the Health sampler
  names the wrong limit: it says the pauses were at "each 1.5 to 2.5 s probe wait" and caused the
  third probe, while the failing assertion comes from the route probe's 10 s window
  (`ROUTE_PROBE_TTL_S`), which the pauses only add up to, and that window is not a product default
  under 10 s. Evidence: when the sampler is not running `collect()` calls `_route_probe`
  (`runtime_health.py`), which probes again once 10 s have passed since the last probe
  (`ROUTE_PROBE_TTL_S = 10.0`); the test calls `tick()` four times with the sampler not running
  and asserts `len(hub.probes) == 2`; under the verifier's plugin with the base signature, six
  pauses just past each wait's limit (1.3 to 3.3 s at the 2 s, 1.5 s, 2.5 s and 0.5 s waits) left
  the test passing, while one 10.78 s pause right after the first `probe_store` call failed it
  with `assert 3 == 2` (the third probe stamped 10.8 s after the first), and the same pause at the
  head took 0.48 s and passed; the worker's 2.5 times model made pauses of 2.4 to 4.3 s at each
  wait, which add up past 10 s over the ticks, so the row's observation is true but points the
  reader at the 1 to 3 s probe limits. Proposed fix, records only: in 13.3, name the cause in that
  row and in item (a), the pauses adding up to the 10 s route probe window between the first
  tick's store probe and a later tick's collect; the fixture is still the right change.
* **Tests run.** The verifier's own pause plugin and collection probe, not the worker's; scratch
  copies made with `git archive`, removed afterwards; the worktree left clean and nothing
  committed. I66: the verifier's script, base and head, three modes each (base fails under the
  pause, head passes, both pass unpaused, both fail unanswered after 1.01 s); the new tests
  against the base product code 2 failed and 2 passed; `test_receiver_checks.py` at the head 10
  passed. I67: the bus script, base and head, three variants (the base never ends within 4 s, the
  head ends at once); the pure asyncio replica on 3.11.18, 3.12.3 and 3.13.18 (`wait_for` hangs on
  3.11 only, `asyncio.timeout` ends on all three); the new SSE test on the base bus 2 failed;
  publish-many without its fixture under the plugin, hung on the base bus until the 100 s bound
  and 1 passed on the head bus; the no-loss frame order the same on base and head. I68: 7 sampled
  functions, base signature against head, each in its own process, all 7 fail before and pass
  after (the Health case needing the 10 s pause); the head sweep over 12 files under the plugin,
  216 passed, 382 pauses, 257 past their limit, the longest 9.05 s. I69: the last third in CI
  order as above; `test_conftest_heap_freeze.py` with the `ce577bfa` conftest fails and at the
  head 6 passed; the frozen-garbage probe 26,249 objects with the `ce577bfa` conftest and 0 at the
  head. Every realtime, SSE and receiver test file plus the heap-freeze file at the head, 71
  files, 1,972 passed in 333 s; the other 11 test files the track changed, 364 passed. Ruff fatal
  set clean; the dash check over the diff and over all commit messages empty; the spine diff 0
  lines; no webui change, so entry bytes are unchanged; no retired word or path in the added
  lines; all 9 commits carry the required identity and the two new ones both trailers; `git
  status` clean.

NP-BTIMING-V2-1 is open for the records and NP-BTIMING-V1-2 for a ruling (section 19.10).

**Documentation, first verifier** (`r21/p7-docs`, base `59904823`, head `326739dc`): I59 **partly**,
I60 **fixed**, I61 **fixed**, I62 **fixed**; new minor problems NP-DOCS-V3-1 onward, of which the
record holds NP-DOCS-V3-1 to V3-3 in full and V3-4 up to its evidence.

* **I59.** The pages the ruling named are fixed, and every new sentence the verifier checked
  matches the code: `opensearch.py` and `wazuh.py` set `read_support` `not_yet`, and the source
  test classifier says "this backend reads Elasticsearch only"; `Config.sources` reads empty as
  the one implicit Elasticsearch source, so "pre-seed one Elasticsearch pull source" is right; the
  point in time fallback in `elastic.py` is open to any endpoint that declines a point in time, so
  the new known limitations and `pull.md` wording holds. That covers `DEPLOY.md` line 64, the
  `TLSOC_ES_URL` bullet and section 3.5, architecture stage 1, the `ENVIRONMENT.md` line (which
  has no read verb) and its diagram. Guard fail before: the head's guard run over a scratch `git
  archive` of `59904823`'s pages scans 97 pages and flags exactly 20 sentences, each one this
  track rewrote, and the page test fails first on `DEPLOY.md`; at the head it flags 0. The ruling
  also asked for every other read or poll claim in the docs to be fixed, and one is left:
  `docs/INGESTION.md` lines 12 to 16 ("We poll a search/query API on a durable cursor ... Built
  (3): Elasticsearch, OpenSearch, Wazuh") and lines 149 to 150 ("Built, all 3 pull connectors"),
  which say nothing about these connectors not being read; the page is not one of those the track
  listed as left alone, and the guard scans it but misses it, because the names and the verb are
  in neighbouring sentences. The known limitations heading "Sources other than Elasticsearch,
  OpenSearch and Wazuh match an entity in their newest events" still implies those three are
  matched in the source itself; it was kept for its anchor, which nothing links to but the
  generated knowledge corpus. The rest of I59 is done.
* **I60.** `INSTALL.md` Path D now has one sentence right after the step 6 excerpt, saying to keep
  the excerpt's two `TLSOC_VERSION` defaults equal to the `tlsoc-backend` default in the
  checkout's `agentic-kibana/deploy/docker-compose.tlsoc.yml`. The sentence is true: at the head
  the backend default is 0.2.2 in both the build argument and the image, at the `v0.2.0` tag the
  same file defaults to 0.2.0, so a checked-out tag names its own version there, and the shell
  reads a known version mismatch as Testing. The new test
  `test_path_d_says_to_keep_the_console_version_equal_to_the_backend_one` fails on the base
  `INSTALL.md` at `assert len(sentences) == 1`, because nothing sat between the closing fence and
  step 7, and passes at the head; the verifier ran the head's test function against a scratch copy
  of the base pages.
* **I61.** The verifier repeated the proof on `326739dc` with two load harnesses of its own, both
  different from the worker's. A scratch plugin wraps `source_test.c21_latency` to log each
  status, the slowest call and the `SLOW_CALL_S` in force; another adds the
  `real_source_test_deadlines` marker at collection, so the copy with real deadlines runs on the
  same tree with no tracked file touched. (1) GIL pauses, a daemon thread running `gc.collect`
  over about 7 million tracked objects and pausing 1.9 to 4.0 s at a time: the head with the
  fixture passed 3 of 3 with C21 pass (slowest calls 1,841, 2,211 and 2,631 ms, `SLOW_CALL_S` 30);
  with the marker it failed 3 of 3 with C21 warn (slowest 3,391, 3,112 and 3,140 ms, `SLOW_CALL_S`
  2). (2) Descheduling, `SIGSTOP` on the pytest process for 3, 8 and 14 s after each second of
  running: the head passed 4 of 4 with C21 pass (slowest 3,401, 3,291, 8,162 and 14,074 ms, the 14
  s case past the worker's 9.3 s); with the marker at 3 s stops it failed 2 of 2, the `-vv` diff
  showing only `{'C21': 'warn'} != {'C21': 'pass'}` with the other 17 pinned items identical.
  Unloaded on the head the slowest call was 497 ms. No pin or code changed; the bound left is the
  fixture's 30 s (`STEADY_SOURCE_TEST_DEADLINE_S`). C21's pass summary is hard-coded as "within 2
  seconds", so under the fixture it prints that text beside a 14 s call; this shows only in tests,
  and the test does not read that summary.
* **I62.** README stage 5 now matches `events_routing.route_decision` and the config defaults: an
  alert cluster goes on in any mode (`cluster.is_alert`); a cluster from a feed declared as Events
  is forwarded on any fired signal among the six `ROUTING_SIGNALS`, and in `volume` mode on an
  allowlisted rule or at the routing score floor of 70
  (`Preferences.auto_investigate_risk_floor`); a cluster from an undeclared feed (`role_declared`
  false) takes the allowlist-or-floor path; an undeclared feed's `index_role` defaults to events
  (the feed role default `IndexRole.EVENTS`, and `_role_for_index`), so it does not slip through
  as an alert; `events_share` is 0.6 and is checked against `daily_usd` first, and `monthly_usd`
  defaults to `None`, so "60% of the daily AI budget" holds by default. Stage 10's new sentence
  holds under non-negotiable 5. Stages 2, 3, 4, 6, 7, 8, 9 and 11, read against the code, hold.
  Both new tests fail on the base README (stage 5 at its `startswith` assertion, stage 10 at its
  phrase assertion) and pass at the head; the stage 5 test reads the floor, the share and the mode
  from the config and compares the signal set with `ROUTING_SIGNALS`, so it is not hollow.
* **NP-DOCS-V3-1** (minor, `docs/INGESTION.md`). The engineering reference for the connector
  framework still presented OpenSearch and Wazuh as built pull connectors that Agentic SOC polls,
  and said nothing about them not being read; the read-claim guard scans the page but misses the
  claim. `docs/sources/pull.md` lines 8 to 9 have the same neighbouring-sentence shape ("for
  operators connecting Elasticsearch, OpenSearch, or a Wazuh indexer. Agentic SOC polls each
  enabled source"), though its table says "Not readable yet" just below. Separately,
  `docs/releases/known-limitations.md` line 659 kept the heading "Sources other than
  Elasticsearch, OpenSearch and Wazuh match an entity in their newest events", which implies the
  three are matched in the source itself. Evidence: `INGESTION.md` lines 12 to 16 and 149 to 150
  as above, with no "not read" or `not_yet` text on the page; `_read_claims` returns nothing for
  both shapes, because `_sentences` puts the names and the verb in different sentences; the
  heading's anchor appears only in `backend/app/knowledge/app_docs.json`, which the merge
  regenerates. Proposed fix: one clause in both places of `INGESTION.md` (for example, OpenSearch
  and the Wazuh indexer are registered and save, but this backend cannot read them yet,
  `read_support` `not_yet`), the known limitations heading retitled "Sources other than
  Elasticsearch match an entity in their newest events", and the corpus regenerated at the merge.
* **NP-DOCS-V3-2** (minor, `backend/tests/test_round21_help_center_docs.py`). The read-claim guard
  was fitted to the exact old sentences: `_READ_VERB` had no search, query or browse verb and no
  "pull sources:" list shape, so ordinary new phrasings of the same false claim passed, while the
  test's docstring said no sentence names a not-yet connector "as read, polled or searched".
  Evidence: `_read_claims` returned nothing for "Agentic SOC searches OpenSearch and the Wazuh
  indexer with a read-only key.", "Agentic SOC queries OpenSearch and the Wazuh indexer with a
  read-only key.", "Supported pull sources: Elasticsearch, OpenSearch and Wazuh.", "The
  investigator browses Elasticsearch, OpenSearch and Wazuh sources." and the two
  neighbouring-sentence shapes of NP-DOCS-V3-1 (a scratch probe). Proposed fix: add the verb forms
  of search, query and browse to `_READ_VERB`, a "pull sources:" list shape to `_LISTED_AS_READ`,
  and a paragraph-level pass that flags a paragraph naming a not-yet connector, holding a read
  verb and no not-read phrase; rerun the 97-page scan so it still reads 0 at the head and 20 on
  the base pages.
* **NP-DOCS-V3-3** (minor, `FIX/AS-BUILT.md`). The records miscounted the pages I59 rewrote:
  section 15, the commit message of `0658ecb2` and the worker's Journal entry said 20 sentences on
  13 pages; the new test's docstring said `DEPLOY`, `ENVIRONMENT`, architecture "and eleven other
  pages", which makes 14; the true count is 12. Evidence: the head's guard over the `59904823`
  pages flags 20 sentences on 12 distinct pages (`DEPLOY`, `ENVIRONMENT`, `TROUBLESHOOTING`,
  `USAGE`, `analyst/chat`, `analyst/logs-search`, `concepts/architecture`,
  `operations/deployment`, `reference/api`, `releases/known-limitations`, `sources/index` and
  `sources/pull`); the commit message itself lists those same 12; the worker's own per-item report
  says "the other ten" and then lists nine. Proposed fix: say 12 pages in AS-BUILT section 15 and
  in the Journal entry the integrator appends, and "nine other pages" in the test docstring; the
  commit message is not amended.
* **NP-DOCS-V3-4** (minor, `docs/TROUBLESHOOTING.md`). This adds to the `RUNBOOK.md`
  `es_connected` item the worker left for a ruling: `TROUBLESHOOTING.md` lines 33 to 35 repeat the
  same false description, that with "no ES/OpenSearch/Wazuh pull source wired", "es_connected
  there reflects only whether that optional pull source is reachable", which predates the track.
  The record's evidence for it stops at "api/routes.py HealthResponse: es_co"; nothing of this
  verifier's record arrived after that point.

**What became of them, from `FIX/AS-BUILT.md` section 15** (the docs worker's second round, whose
summary did not arrive). The worker records that the verifier marked I60, I61 and I62 fixed and I59
partly fixed and found six new minor problems, NP-DOCS-V3-1 to NP-DOCS-V3-6, all fixed on
`r21/p7-docs` from `326739dc`, each with a test that fails on the first round's pages, with no
product code changed. NP-DOCS-V3-1 (`624eccab`): both `INGESTION.md` lists now say this backend
reads Elasticsearch and that OpenSearch and the Wazuh indexer are registered and save but cannot be
read yet; `pull.md` says Agentic SOC polls each enabled Elasticsearch source; the 0.2.1 limitation
heading is now "Sources other than Elasticsearch match an entity in their newest events".
NP-DOCS-V3-2 (`624eccab`): the guard also reads the verbs searches, queries and browses (never the
nouns), "works out of the box", a list that opens "pull sources:", the connectors "built" (not
"built-in"), the sources a limitation is "other than", and the source type ids `opensearch` and
`wazuh`, and a paragraph pass flags two neighbouring sentences when one names a not-yet connector
and the pair has a read verb or a list shape, unless the paragraph says it is not read; the scan
reads 99 pages, flagging 25 sentences on 14 pages on the base, 5 on 4 pages on the first round's
head (the page test failing first on `SECURITY.md`) and none at the head. NP-DOCS-V3-3: section 15
and the test docstring say 12 pages and "nine others"; the first round's commit message and Journal
entry said 13 and are not amended, so the entry in `Journal.md` should say 12. NP-DOCS-V3-4
(`1de1e712`): `docs/RUNBOOK.md`'s health table and `docs/TROUBLESHOOTING.md`'s note say that on `GET
/api/health` `es_connected` is the alias of `state_store_connected`, the selected state backend's
write probe, so `false` is never expected on a healthy stack, that `store_type` names the state
store, and that `GET /api/setup/status` has a field of the same name that pings the deployment's own
Elasticsearch connection, never a saved source; a test fails on each first round page on its own.
NP-DOCS-V3-5 (`624eccab`): `SECURITY.md`'s trust boundary diagram lists Elasticsearch alone under
the read-only log sources, and the guard reads `SECURITY.md` and `CONTRIBUTING.md`; the comment in
`deploy/docker-compose.agnostic.yml` ("Pull sources today: Elasticsearch / OpenSearch / Wazuh")
stays, since that file's bytes are frozen by `deploy/update-base-v1.sha256` until the next updater
base protocol, a known residual. NP-DOCS-V3-6 (`7b0d8346`): `INSTALL.md` no longer says this backend
reads Elasticsearch only "in 0.2.1" (four places), its connector step says the OpenSearch and Wazuh
indexer cards say **Not read by this backend yet** since 0.2.2, and the version guard holds such
phrases to `VERSION`. The worker's second round checks: the track's 40 test files passed 1,340 with
7 skipped, `check_docs` 103 pages, the corpus stale only for this track's pages. The docs track's
final verdict did not arrive, so whether a second verifier confirmed these fixes, and any problem it
found, is not known to this step.

**Documentation, final verifier, from its Journal entry** (added by the I70 records step, section
19.11). The records step's task carried that verifier's Journal entry (2026-12-26 16:29Z, now in
`Journal.md`), though not its verdict record, so only what the entry says is known. It verified
`r21/p7-docs` at `44d063ae` from `59904823` and reports I59, I60, I61 and I62 **fixed**, with three
new minor problems: NP-DOCS-V4-1, `docs/TROUBLESHOOTING.md` and `docs/USAGE.md` still say
`store_type` is the log-surface client, which contradicts the corrected note; NP-DOCS-V4-2, the
`GET /api/setup/status` sentence leaves out that with no Elasticsearch key its `es_connected`
always reads true; and NP-DOCS-V4-3, the read-claim guard misses "pulls", "fetches" and
"supported". Its checks, as the entry gives them: the track's test files 1,341 passed and 7
skipped, the docs and version files 277 passed; the page scan finds 25 sentences on 14 pages at
the base, 5 on 4 at the first round's head and none at the head; every new test fails on the old
pages; C21 passes on the head under a stall model, a one-processor busy loop harness and a
`SIGSTOP` duty cycle, the copy marked `real_source_test_deadlines` warns under each, and a 30.5 s
stall still warns on the head; `check_docs` 103 pages, `check_version` consistent, ruff clean, the
spine and dash checks empty. The records step checked the three problems on `db4c0b56` and each
holds: `docs/TROUBLESHOOTING.md` line 64 calls `store_type` "the unrelated log-surface ES client"
in its PostgreSQL section and `docs/USAGE.md` lines 3308 to 3311 say it never reports the state
backend, while `_state_store_probe` in `api/routes.py` answers `PostgresStateStore` or
`SQLiteStateStore` on SQL and the Elasticsearch client's class otherwise; `GET /api/setup/status`
answers `es_connected` from `state.es.ping()`, and the in-memory client the backend builds when no
Elasticsearch key is set answers `True`; and `_READ_VERB` in
`backend/tests/test_round21_help_center_docs.py` holds no form of pull, fetch or supported. All
three are open for a ruling (section 19.11).

### 19.3 Journal entries in the record

The record carries ten Journal entries: the src worker's and the src verifiers' for both rounds, the
btiming verifiers' for both rounds, the ctests verifiers' for both rounds, the ctests worker's
second round entry in full and its first round entry up to the point where the record stops (section
19.2). The btiming and docs workers' entries and the docs verifiers' entries did not arrive. They
are copied here as they arrived, in timestamp order, each heading set as a bold line, for REC to
place in `Journal.md` (I70).

> **2026-12-26 14:56Z, src track worker (rulings I56, I63, I64, I65), the Sources list's Make primary, the tuner, PUT /api/settings and the wizard's Add flow keep source revisions honest**
> - Context: SIGNOFF rulings I56 (NP-SRC-V2-1), I63, I64 and I65 on branch r21/p7-src from 59904823, following INT.md section 18.10 and the SRC/AS-BUILT notes for I41 to I51.
> - Did:
>   - efb15439 I63: the tuner's severity_floor writer and its rollback give the source a fresh updated_at.
>   - 617ce820 I64: PUT /api/settings gives a changed stored source a fresh updated_at and keeps an unchanged source's stored one. The client survey found no Console page, script or docs example that sends sources on this route.
>   - 06dfd82b I56: the row menu's Make primary is held while the row saves, and a Make primary confirmed while a save of the row is in flight waits for it and is built on what it saved. The I50 case now opens its dialog during a bulk save.
>   - 772a0fd5 I65: the wizard's Add flow puts each source in `demoted` into the step's list at its new revision.
>   - 3c3be845: the docs pages (sources/index, USAGE, api reference).
>   - 7f52918d and 97c11186: the SRC AS-BUILT note "I56 and I63 to I65".
>   - Entry chunk, stamped: 310,493 B to 310,557 B (+64 B, the allowed maximum), with the same 286 chunks and 4 preloads.
> - Tests:
>   - Backend: new route file, 4 passed, failing on the base; tuner and settings files, 1,739 passed and 7 skipped; other settings files, 392 passed and 3 skipped; files that post to /api/sources, 857 passed; docs readers, 1,746 passed.
>   - Ruff clean; check_docs 103 pages.
>   - Console: tsc and eslint clean. The two new I56 cases and the new I65 case fail on the base and pass at the head. The track suites passed 439 of 439 on the rerun. The first run had one 5 s timeout in Sources.save-window at a load average of about 25; that test passed 3 of 3 alone. It is not on this track's path.
>   - bundle-first-paint 43 of 43. Spine diff empty. Dash check clean.
> - Status: done. Knowledge --check is stale for two sources/index chunks, as expected; the merge step regenerates them.
> - Next:
>   - Merge step: regenerate the knowledge corpus and Console map, and add the ENTRY-LEDGER row for +64 B.
>   - The verifier may run the browser check on a seeded Demo: the switch save held while Make primary is attempted, a stale save after a tuning change, and an Edit in the wizard after an Add flow demotion.
>   - Residuals for a ruling or owner are in SRC/AS-BUILT.md: the wizard's in-flight read, the wizard's primary notice wording, the list switch during a bulk save, and the save-window timeout under load.

> **2026-12-26 15:49Z, src track verifier round 1 (rulings I56, I63, I64, I65), Make primary, tuner, settings and wizard revisions checked**
> - Context: Adversarial verification of branch r21/p7-src (base 59904823, head 97c11186) against SIGNOFF rulings I56, I63, I64 and I65.
> - Did:
>   - Read the whole diff.
>   - Ran the new backend and Console tests at head. Put each base file back in place, saw every new case fail, then restored them.
>   - Checked the tuner and settings fixes with a scratch route test on base and head, without updated_at assertions:
>     - On the base, the stale saves answered 200 and wrote the old floor or name back.
>     - At head they answered 409.
>   - Drove the real Sources list and setup wizard on my own seeded Demo, with Demo Mode off and real pull and webhook sources:
>     - Switch save held: Make primary is disabled. Once offered again, it is built on the switch's revision, and both saves answer 200.
>     - Bulk save held: Make primary waits for it and is built on its answer.
>   - Checked PUT /api/settings through the API: a changed source gets a new revision and a stale page save is refused; an unchanged source keeps its revision.
>   - Measured the entry stamped myself: 310,493 B to 310,557 B (+64 B).
> - Tests:
>   - Backend: new file 4 passed; tuner and settings files 1,687 passed; docs readers 540 passed.
>   - Ruff clean; check_docs 103 pages.
>   - Console: tsc and eslint clean; new files 11 passed.
>   - Track suites: 438 of 439 and 436 of 439 under load, from Sources.save-window timeouts that also occur with the base sources, plus one TestPanel wait. Both files pass alone.
>   - bundle-first-paint 43 of 43. Spine and dash checks empty.
> - Status: I56, I63, I64 and I65 fixed. Three new minor problems:
>   - NP-SRC-P7-V1-1: Make primary on a row that a running bulk action has not reached yet leads to the bulk's own save being refused, with a toast that blames someone else.
>   - NP-SRC-P7-V1-2: the wizard's Add flow has no primary choice, so the I65 path is reachable only with an empty list. The AS-BUILT residual, two docs sentences and the new test describe a state a person cannot reach.
>   - NP-SRC-P7-V1-3: the wizard's Add flow no longer reads the source list when it opens, so its syslog port check uses the wizard's last list read.
> - Next:
>   - Rule on the three minor problems.
>   - Merge step: regenerate the knowledge corpus for sources/index, and add the ENTRY-LEDGER row for +64 B, which leaves no headroom.
>   - The Sources.save-window load timeout is the load envelope owner's.

> **2026-12-26 17:04Z, src track worker round two (rulings I56 and I65, NP-SRC-P7-V1-1 to V1-3), bulk Make primary, wizard Add flow list, records**
> - Context: the round one verifier found I56, I63, I64 and I65 fixed and confirmed three new problems: a bulk action refused a Make primary the viewer saved on a row it had not reached yet; the wizard's Add flow port check used the wizard's last list read; and the records described a wizard primary choice that does not exist.
> - Did:
>   - Sources list: each save is built on what the viewer's own saves left (the source returned and the sources demoted, keyed by the revision each replaced). A bulk action waits for the list's saves in flight before saving each row.
>   - Setup wizard: passes only its setter to the Add flow. The flow reads the source list itself again and patches demoted sources in with a functional update that leaves an unchanged list as it is.
>   - Records: the wizard sentence is dropped from USAGE and the Sources page. The I65 test comment says the real flow has no primary choice. The SRC AS-BUILT round two note records all of this, with the I64 survey completed by the automation page's two settings writes.
> - Tests:
>   - New Console cases fail with the previous files and pass at the head.
>   - Track Console suites: 39 files, 445 passed. tsc and eslint clean.
>   - Stamped entry chunk 310,547 B against 310,493 B on the base (+54 B). bundle-first-paint 43 of 43.
>   - Backend: 131 files, 3,991 passed and 10 skipped. Ruff clean. check_docs 103 pages. Knowledge check stale only for two Sources page chunks (the merge step regenerates them).
>   - Browser checks on a seeded Demo at the head and with the previous files.
>   - Spine and dash checks empty.
> - Status: done.
> - Next: the verifier for round two; the merge step regenerates the knowledge corpus and adds the entry ledger row.

> **2026-12-26 17:42Z, src track verifier round two (rulings I56, I63, I64, I65), Make primary, tuner and settings revisions, wizard Add flow**
> - Context: second adversarial verification of track src on r21/p7-src (base 59904823, head aab0dbee), after the round two fixes for NP-SRC-P7-V1-1 to V1-3.
> - Did:
>   - Read the whole diff.
>   - Ran every new Console and backend test at head, with the base files in place, and with 97c11186's files in place. Each new case fails for its intended reason and passes at head.
>   - Mutated five parts of the Sources list fix. Each mutation fails a case.
>   - Exercised the tuner's automatic pass, approved proposal and apply route in process, each followed by a stale source save.
>   - Drove the real Sources list and setup wizard on my own seeded Demo with Demo Mode off, with pull and webhook sources, at head and on the earlier files. Checked the I64 route answers with curl.
>   - Measured the stamped entry myself.
>   - Found one minor problem, NP-SRC-P7-V2-1, which predates this round. Make primary on one row does not wait for an in-flight save of the primary source it demotes. When that save reaches the server after the Make primary, it is refused with a notice that blames another change. Nothing is written over.
> - Tests:
>   - Console: the four new files pass 21 of 21 at head; 8 fail on the base and 6 on round one. Track suites: 39 files, 445 passed. tsc and eslint clean.
>   - Entry chunk 310,547 B against 310,493 B, so +54 B. bundle-first-paint 43 of 43.
>   - Backend: 128 files, 3,915 passed and 10 skipped. Ruff clean. check_docs 103 pages. The knowledge check is stale only for two Sources page chunks, which the merge step regenerates.
>   - Spine and dash checks empty.
> - Status: I56, I63, I64 and I65 fixed; one new minor problem for a ruling.
> - Next: rule on NP-SRC-P7-V2-1: Make primary waits for all of the list's saves in flight, or the case is recorded as a residual. The merge step regenerates the knowledge corpus and adds the entry ledger row (+54 B).

> **2026-12-26 19:43Z, Verifier round 1 for CI timing track (r21/p7-btiming), I66 to I69**
> - Context: adversarial verification of rulings I66 to I69 on r21/p7-btiming (7 commits from 59904823), with reproductions of my own on base and head.
> - Did: I wrote a UDP pause reproduction (a clock jump and a blocking first sleep), a standalone realtime reproduction for Python 3.11, 3.12 and 3.13, a collection-pause plugin of my own (a held heap, pauses at product waits and at chosen calls), a full-run collection probe, a two-file check of the refreeze wiring and a check of the KV store registries. I66: the misreport reproduces on base and not at head. I67: on 3.11 base the subscriber keeps streaming after a cancel that lands with a frame, and head ends it; 3.12 and 3.13 are unaffected; publish-many without the fixture hangs on base under pauses and passes at head. I68: 10 swept functions fail with the old signature and pass with the new; 11 files at head pass under 324 pauses. I69: full CI-order runs, no freeze against freeze: 0 failures in both, longest collection 4.61 s to 2.85 s, collection total 1,165 s to 703 s, run time 4,045 s to 3,597 s, setup collections 608 s to 283 s.
> - Tests: the reproductions above; all 14 changed files 408 passed; 45 realtime, SSE and receiver files 1,375 passed and 1 skipped; both full runs 0 failed; ruff fatal set clean; dash check and spine diff empty.
> - Status: verdicts I66, I67, I68 and I69 are fixed. Two minor new problems: NP-BTIMING-V1-1 (the refreeze at a file's end runs while the last test's fixtures are still held, leaving frozen garbage, and the records and docstrings say otherwise) and NP-BTIMING-V1-2 (the product's KV store registries never release a store; pre-existing, for a ruling).
> - Next: round 2 moves the pending refreeze to the next file's start or after the item, adds a committed two-file wiring test, and corrects FIX AS-BUILT 13.4 and the docstrings; a ruling is needed on the product registry leak.

> **2026-12-26 21:56Z, Adversarial verifier for the CI timing track (r21/p7-btiming), round 2**
> - Context: verify I66 to I69 at 25c6fe89 against base 59904823 with my own pause plugin and collection probe, after the worker's second round (NP-BTIMING-V1-1, the refreeze timing).
> - Did:
>   - Reproduced the UDP self check misreport on the base with a collection pause right after the send; head passes.
>   - Reproduced the realtime cancellation loss on the base in three variants, bounded at 4 s; head ends at once. A replica confirms wait_for drops the cancellation on Python 3.11 only, and asyncio.timeout is correct on 3.11, 3.12 and 3.13.
>   - Ran publish_many without its fixture under my plugin: hangs on the base bus, passes on the head bus.
>   - Sampled 7 of the 22 swept functions: each fails on the base signature and passes at head. Swept 12 files at head under pauses: 216 passed.
>   - Measured the session freeze over the last third of the suite in CI order, off against on: no new failure, longest collection 2.00 s to 1.16 s, collections 349 s to 161 s, wall time 1,306 s to 1,113 s.
>   - Confirmed the refreeze wiring test fails with the first round's conftest, and my own probe found 26,249 frozen dead objects before and 0 after.
> - Tests: all 71 realtime, SSE, receiver and heap-freeze files passed (1,972); the other 11 track-changed files passed (364). Ruff fatal set clean; dash and spine checks empty; no webui change; worktree clean.
> - Status: I66, I67, I68 and I69 fixed. One new minor records problem (NP-BTIMING-V2-1): AS-BUILT 13.3 attributes the Health sampler case to the 1.5 to 2.5 s probe waits, but it fails at the 10 s route probe window (ROUTE_PROBE_TTL_S). NP-BTIMING-V1-2 (the product store registries) is still open for a ruling.
> - Next: correct the Health sampler row in AS-BUILT 13.3, rule on the store registries, then merge the track.

> **2026-12-27 00:12Z, ctests track (r21/p7-ctests), I57 and I58: Console test order and waits**
> - Context: Rulings I57 and I58 of the Round 21 sign-off (NP-POLISH-V2-1 and NP-POLISH-V2-2). Make the four named cases wait for what they read and sweep every Console case that presses Escape, presses outside a layer or reads state after an unrelated wait, alone and in shuffled order under a late layer model and a scheduler model. Settings.demoSelection's first wait waits for state, not a timer. Test files only, no product code.
> - Did: The four named cases wait with layerReady or for the read they check. Settings.demoSelection renders inside an async act. The sweep covered 733 cases alone under each model and the picked files shuffled over nine seeds. The whole suite then ran shuffled over nine seeds: without a model, under the scheduler model, and finally across all 1,088 files. Fixed with fail before and pass after: about forty cases in thirty-odd files. The faults were Escape or presses before a lazy layer was on top, reads before their data or effect landed, and order dependences (module state, leaked timers, hash events, mock call counts, a lazy component resolving once a file, a shared poller read, a remembered shell user). Three cases moved to files of their own. No assertion was loosened, no timeout raised, nothing was skipped. FIX AS-BUILT section 14 records the models, the run table, every fix, the cases left as load or as the model's own, and that the I52 sweep in section 11 ran in file order. 15 commits.
> - Tests: npm run test:strict three times in a row at the last code commit, each 1,088 files, 13,022 passed, 29 skipped, 0 bytes stderr. tsc clean; eslint 0 problems over the 46 changed test files; ruff fatal set clean; spine diff empty; no en or em dash in the diff or the commit messages.
> - Status: done. Some cases remain slow only under the scheduler model or load, as listed in section 14. The last shuffled whole run under the scheduler model still found two cases (fixed), so more seeds may find more.
> - Next: Merge r21/p7-ctests. Decide whether to look at three product edges seen while fixing tests: the title prefix composer before its first write, the double chips read on a cold Case Manager chat draw, and the AppShell Ctrl+K listener closing over paletteOpen. [The record handed to the merge step stopped after "before its first"; the I70 records step completed the line from its own copy, section 19.11.]

> **2026-12-27 02:29Z, ctests verifier (round 1), I57 and I58 verified with own models**
> - Context: Adversarial verification of track r21/p7-ctests, rulings I57 and I58. Reviewed the full diff from the track base, built my own late layer model (a load hook on the dismissable layer) and my own scheduler model (React DOM's scheduler replaced, one late task per slice), and checked base against head.
> - Did: Reproduced the four named cases alone under both models: each failed at the base and passed at the head, 5 of 5. I58 failed at the base and passed at the head under a 14 loop load harness and under the scheduler model with long slices. The order fixes held over 6 own seeds per file without a model. Ran the whole suite shuffled at the head without a model, under the scheduler model and under the late layer model. Scanned statically for missed shapes and ran the candidates alone. Found missed cases: two RuleLink Escape cases (late layer model, alone), the overview.inventory fallback read (fails without a model with seed 72), and three read cases in AuditPage, Approvals.round14 and CaseManager (scheduler model, alone, from a 450-case sample of 1,852). Showed one-line waits fix each in a scratch copy. Section 14 says no assertion changed, where several were restated but none loosened.
> - Tests: npm run test:strict three times at the head, each 1,088 files, 13,022 passed, 29 skipped, 0 bytes stderr. tsc clean; eslint clean on 46 files; ruff fatal set clean; spine diff empty; no dashes in the diff or the commit messages; worktree left clean.
> - Status: I58 fixed. I57 partly: the named cases and the listed order fixes hold, but the sweep missed at least six cases of the ruled shape (NP-CTESTS-V1-1 to V1-3), and the records overstate one point (NP-CTESTS-V1-4).
> - Next: Fix NP-CTESTS-V1-1 to V1-3 in the same way (layerReady, or a find for the state read). Run the remaining read-shape cases alone under a scheduler model. Correct the section 14 wording. Then merge r21/p7-ctests.

> **2026-12-27 05:18Z, ctests track round two (r21/p7-ctests), I57 missed cases and a full alone sweep**
> - Context: The first round's verifier marked I57 partly fixed. It found two RuleLink Escape cases and an overview.inventory read the sweep had missed, plus three reads from its sample of read cases (NP-CTESTS-V1-1 to V1-3). It also found section 14's "No assertion changed" untrue (NP-CTESTS-V1-4). I58 was fixed. This round finished work an interrupted attempt had started.
> - Did: Each of the six missed cases now waits for what it reads, or with layerReady before Escape. A wider static pass picked 3,524 read and Escape shaped cases in 500 files, and every one ran alone under the scheduler model and under the late layer model. That found two more cases, both fixed: dashboards-library at 24 dashboards (a read) and the round14-drill.render case that only opens and closes the rule sheet (an Escape). FIX AS-BUILT section 14 now names the restated assertions (none loosened), says the first pass was incomplete, and has a Round two part with the fail before and pass after evidence. Test files and the AS-BUILT only; no product code changed.
> - Tests: Every fixed case failed at base and passed at head under its model. Whole suite shuffled: no model seed 8191, 13,022 of 13,022 passed; scheduler model seed 9283, 13,022 of 13,022 passed; late layer model seed 1357, one failing case and one file that did not load, both the model's known artefacts. The seven changed files, shuffled over twelve seeds across the three settings, passed every run. npm run test:strict three times: 1,088 files, 13,022 passed, 29 skipped, 0 bytes stderr each. tsc clean, eslint clean on 49 files, ruff fatal set clean, spine diff empty, no dashes.
> - Status: done. NP-CTESTS-V1-1 to V1-4 are addressed; I58 is unchanged.
> - Next: The merge step takes r21/p7-ctests; nothing needs regenerating. A static pass cannot see reads inside helpers in other files, so whole-suite shuffled runs stay the net for those.

> **2026-12-27 07:07Z, ctests verifier round two (r21/p7-ctests), I57 and I58 verdicts with own models**
> - Context: Adversarial verification of round two of the ctests track (rulings I57 and I58, NP-CTESTS-V1-1 to V1-4) at 1bec1fd4 against base 59904823, with late layer and scheduler models of my own built outside the repository.
> - Did: Reviewed the full diff: 49 Console test files and FIX AS-BUILT section 14, with no product change, no loosened assertion and no skip, retry, sleep or raised bound. I built L, a Node load hook that holds a Radix layer drawn outside act for 300 ms, and S, a scheduler hook that runs one task per slice with each slice 2 to 6 ms late. Every named and round-two case ran alone, base against head. A scan of my own selected 358 Escape and layer cases (each run alone under L) and 292 cases with a read in the second statement after a wait (each run alone under S). The swept files ran shuffled, base and head, with six seeds of my own; the whole suite ran shuffled under each model. I58 was checked under a slowed scheduler and under busy loops.
> - Tests: Named cases: base failed 3 of 3 and head passed 3 of 3, for all twelve. I58: base failed 3 of 3 at 100 to 200 ms slices, head passed 3 of 3. Scan sets at head: 358 of 358 and 292 of 292 passed. Swept files shuffled: head 996 of 996 in all six runs, base failed 3 to 19 cases a run. Whole suite shuffled under S and under L: 13,022 passed, 29 skipped, 0 failed each. npm run test:strict three times: 1,088 files, 13,022 passed, 29 skipped, 0 bytes of stderr each. tsc clean, eslint clean on 49 files, ruff fatal set clean, spine diff empty, no dashes.
> - Status: done. I57 fixed, I58 fixed. One minor records wording problem (NP-CTESTS-V2-1): section 14 says "the three files this section adds" where the section adds four.
> - Next: The integrator copies the verdicts and fixes the one AS-BUILT sentence when merging r21/p7-ctests. Nothing needs regenerating.

The I70 records step's task carried seven entries this record lacked: the btiming worker's two
(2026-12-26 18:28Z and 20:48Z), the docs worker's two (15:09Z and 15:52Z), the docs verifiers' two
(15:31Z and 16:29Z, the second of which gives the docs track's final verdict, section 19.2) and the
merge step's own (2026-12-27 08:51Z). With the ten above they are in `Journal.md`, in timestamp
order, and not copied here again (section 19.11).

### 19.4 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each, with the
house identity and the two trailer lines as the message's last lines and no conflict comment lines:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/p7-src` | `aab0dbee` | `8a1379d3` | none |
| 2 | `r21/p7-btiming` | `25c6fe89` | `31e279f5` | none |
| 3 | `r21/p7-ctests` | `1bec1fd4` | `0c937689` | `FIX/AS-BUILT.md` |
| 4 | `r21/p7-docs` | `44d063ae` | `95331ca1` | `FIX/AS-BUILT.md` |
| 5 | `origin/Testing` | `e8adb96e` | `6d9b9f24` | 26 files, listed below |

On resuming, `git merge-tree` repeated each merge: steps 1 and 2 give exactly the committed trees,
steps 3 and 4 conflict only in `FIX/AS-BUILT.md`, step 4's three shared pages are the blobs git
merged on its own, and step 5 lists the same 26 conflicts. In `FIX/AS-BUILT.md` sections 1 to 12 are
the base's lines unchanged, and sections 13, 14 and 15 are each track's section line for line, with
one blank line between them.

All four tracks started from `59904823`. Between them they touch four files twice: `FIX/AS-BUILT.md`
(btiming, ctests and docs) and `docs/USAGE.md`, `docs/reference/api.md` and `docs/sources/index.md`
(src and docs).

* **`FIX/AS-BUILT.md`.** The btiming track's "## 13. I66 to I69", the ctests track's "## 14. I57
  and I58" and the docs track's "## 15. I59 to I62" were each appended after section 12, so steps
  3 and 4 conflicted at the end of the file. Both sides were kept each time, in number order, 13,
  14 and 15, with a blank line between; neither side removed a line, and no line outside the
  appended sections changed. Each track numbered its own section, so no number had to change.
* **`docs/USAGE.md`, `docs/reference/api.md` and `docs/sources/index.md`** merged without a
  conflict: the src track's hunks (the refused source save sentences, the tuning paragraph and the
  `409 source_changed` row) and the docs track's hunks (the read claims) are in different places
  of each file, and the merged files hold both. The docs track's read-claim guard passes over the
  merged pages (section 19.6).
* **`origin/Testing`.** Its one commit since `1d5362b2`, `e8adb96e`, is the squash merge of pull
  request 166, and its tree equals this branch's `79852774`, an ancestor of step 4's head. The 26
  conflicts are the files this branch changed after `79852774` (the I56 to I70 sign-off and the
  four tracks above): `backend/app/api/routes.py`, `backend/tests/conftest.py`,
  `backend/tests/test_poll_future_dated.py`, `backend/tests/test_release_version_guards.py`,
  `backend/tests/test_round21_help_center_docs.py`, `docs/USAGE.md`, `docs/reference/api.md`,
  `docs/research/2026-12-round21/FIX/AS-BUILT.md`, `docs/research/2026-12-round21/SIGNOFF.md`,
  `docs/research/2026-12-round21/SRC/AS-BUILT.md`, `docs/sources/index.md`, and in `webui/src/soc`
  `__tests__/dashboard-widget-grid.test.tsx`, `components/__tests__/LoadingNumeral.test.tsx`,
  `pages/Sources.tsx`, `pages/Wizard.tsx`, `pages/__tests__/CaseDetail.requested-tab.test.tsx`,
  `pages/__tests__/Runbooks.management.test.tsx`,
  `pages/__tests__/Settings.demoSelection.test.tsx`,
  `pages/__tests__/Sources.save-window.round21.test.tsx`,
  `pages/__tests__/Sources.source-revisions.round21.test.tsx`,
  `pages/__tests__/Wizard.round14.test.tsx`, `runbooks/editor/__tests__/RunbookEditor.test.tsx`,
  `runbooks/selection/__tests__/SelectionCards.test.tsx`, `sources/add/WizardSourceFlow.tsx`,
  `sources/add/__tests__/WizardSourceFlow.test.tsx` and
  `sources/test/__tests__/TestPanel.test.tsx`. For each one the Testing side's blob equals the
  file at `79852774` and this side's equals the file before the merge, which is that file plus
  this step's changes, so this side holds both intents and was kept. The merged tree was then
  compared with the tree before the merge and is identical, so no hunk git merged on its own took
  Testing's older text where this branch had since changed it. Testing's "own records" are the
  squash itself; it changed nothing this branch lacks.

### 19.5 Regeneration

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | committed in `48744195`: from the src and docs tracks' pages, thirteen chunks changed (`analyst/chat#investigate-an-ip-user-or-host-in-your-logs:0` and `:3`, `analyst/logs-search#sources-held-in-memory-and-event-logs-that-arrive-by-push:0`, `sources/index#choose-the-physical-path:0`, `sources/index#the-sources-page:3`, `sources/pull#:0`, `sources/pull#agentic-soc-02-boundaries:0`, `operations/deployment#:0`, `concepts/architecture#stage-by-stage:0` to `:2`, and two known limitations chunks), one was added (`sources/index#the-sources-page:4`) and the entity known limitation's chunk moved to its new heading's anchor (`releases/known-limitations#sources-other-than-elasticsearch-match-an-entity-in-their-newest-events:0`); 1,610 chunks, one more than section 18.5's 1,609, with the same five breadcrumb warnings. The commit message says fourteen changed and one added, counting the moved chunk among the changed. No other file of the repository named the old anchor |
| `npm run gen:console-map` | no change |
| `npm run check:types` (with the backend interpreter) | no change; no drift (358 paths). No response field was added: the src track's I64 change keeps the shapes of `PUT /api/settings`, and `SourceRevision` was already typed |
| `scripts/build_release_notes.py`, then `--check` | no change; current, 4 releases, newest update `0.2.2.2026-12-r21` |
| `scripts/build_key_guides.py --check` | current: 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py --check` | current: 18 use cases |

After the resumption each generator ran again on `48744195`: `npm run gen:console-map` left the tree
unchanged, `npm run check:types` read no drift (358 paths), and the four `--check` generators read
current with the same figures.

### 19.6 Gates on the merged head

Every gate below ran on `48744195`, the head after the five merges and the regenerated corpus; this
note's commit after it changes records only.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 07:12:45 to 07:52:14 UTC, with the CI order run, the build, the shorter checks and the lanes of section 19.8 beside it) | **19,093 collected: 19,051 passed, 42 skipped, 0 failed, 0 errors**, in 2,365 s; 20 tests more than section 18.6's 19,031 passed, from the tracks' new tests (the src track's four route tests, the btiming track's receiver, realtime and heap freeze tests, the docs track's guards and checks), with the same 42 skips. One warning, the `SecurityWarning` that `test_round4_wave2_poller_manager.py` prints on the earlier heads too; no test reached the 900 s faulthandler bound, and the slowest were a 67 s setup (`test_investigator_logs_corpus.py`) and a 32 s call (`test_chat_golden_set.py`). The run took 470 s less than section 18.6's 2,835 s although it had the CI order run beside it as well; the btiming track's session heap freeze (I69, measured in `FIX/AS-BUILT.md` section 13.4) is the change in between aimed at run time |
| Backend, the full suite once in CI order (`python -m pytest -q` from `backend`, the repository's `addopts` `-q --strict-markers`, proxy and AWS variables unset), since the btiming track adopted the session heap freeze (I69) | run from a detached scratch worktree of `48744195` (removed afterwards), 07:13:32 to 07:53:49 UTC, at the same time as the run above: **19,051 passed, 42 skipped, 0 failed**, exit 0, in 2,417 s, with the same one warning. With `-q` given twice pytest prints no summary line, so the counts are the progress marks (19,051 passed and 42 skipped, no failure or error mark) |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean with ruff 0.16.9, and with the CI pin 0.12.5 (`--no-cache`), which prints section 9's 12 warnings for the `E704` codes in `noqa` comments |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `48744195127567f44fb9c7492b122a20c5305468`, `2026-12-27T07:13:40Z`) | clean, 3,908 modules, no warnings, 286 chunks; entry chunk 310,547 B (section 19.9) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs after the resumption (08:17 to 08:49 UTC): each 1,090 files, 13,058 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, its 5 contract checks passed, nothing on stderr and no captured console output, exit 0, in 625, 646 and 617 s, at a one-minute load of at most 5.6; six files and nine tests more than section 18.6's 1,084 and 13,049: the src track's nine new cases (six more in `Sources.source-revisions.round21`, one in `WizardSourceFlow`, and the new `Wizard.add-demoted.round21` and `Wizard.flow-list.round21` files with one each), and the ctests track's four new files, which hold cases moved out of `dashboard-widget-grid`, `case-hover`, `round13-message` and `LoadingNumeral`, so their count is unchanged. Before the interruption a first run on the same head (07:55 to 08:05 UTC) passed with the same figures in 602 s and the second was ended by SIGTERM; neither is counted among the three |
| `npx tsc --noEmit` | clean (inside the build) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,610 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12-r21`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `59904823`, images left out, and on every commit message since `dfbcd6bf` | 0 em or en dashes (606 commits up to `48744195`, `e8adb96e` among them, and this note's commit) |
| Commit identity since `59904823` | the 55 commits of this step up to `48744195` (the tracks' 49, the five merges and the corpus) authored and committed by Claude with both trailer lines as their last two lines, and this note's commit; `e8adb96e`, the squash merge GitHub made on `Testing` for pull request 166, which step 5 brought in, carries GitHub's committer identity and not the two trailer lines |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 19.7 Failures and readings that are not merge seams

* **No merge seam showed.** Nothing failed that the merges or the regeneration caused: both full
  backend runs passed (the src track's settings and tuner tests, the btiming track's heap freeze
  wiring test and the docs track's read-claim guard over the pages the src track also changed
  among them), the lanes passed, and the Console gates passed. The two `FIX/AS-BUILT.md` conflicts
  were appended sections only, and the `origin/Testing` merge leaves the tree as it was (section
  19.4). So this step adds no seam fix commit.
* **The session heap freeze held in CI order.** The CI order run, with the repository's `addopts`
  and the btiming track's `pytest_collection_finish` freeze and `pytest_runtest_protocol`
  refreeze, passed beside the other full run with the same counts and the same single warning, as
  the btiming verifiers' runs did on the track.
* **No load reading.** The Sources save window timeout that the src worker and its first verifier
  saw under a load of 11 to 25 (section 19.2) did not show: the three strict runs ran after the
  backend runs and lanes had ended, at a one-minute load of at most 5.6. A quiet run proves little
  for a case that fails only under load, as sections 15.5, 16.3 and 18.7 found.

### 19.8 Lanes

Since `1937aec5`, where section 18.8 last ran the backend lanes, the backend has changed in code
(the src track's `PUT /api/settings` revisions in `api/routes.py` and the tuner writers in
`engine/threshold_tuner.py`, the btiming track's UDP self check in `engine/receiver_test.py` and the
subscriber's wait in `realtime.py`), in data (the regenerated corpus) and in tests (the btiming
track's session heap freeze in `conftest.py` and its swept tests, the src and docs tracks' tests).
No workflow, shell script, deploy file, updater file, Dockerfile or requirements file changed. So
the backend lanes ran again on the merged head `48744195`, the way section 9 records them, between
07:16 and 07:26 UTC beside the two backend runs: the backend interpreter (Python 3.11.18) with the
proxy and AWS variables unset, a fresh scratch PostgreSQL 16.15 cluster on a loopback port (run as
the mapped unprivileged user, as section 9 describes) and Redis 7.0.15 on another with no
persistence, both stopped afterwards. No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (the backend logged its "IN-MEMORY store" and "RAG uses JSON cosine" warnings, as on `1937aec5`) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 18.5 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4); the two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`) |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped, in 7 s |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane -v` from the root | 64 ran, OK, none skipped |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 47 s with 74 ok lines, 37 for each scenario, the same ok lines as section 18.8's run line for line (the pinned v0.2.0 `57eab676` and self-forward scenarios); the lane dropped its scratch databases |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 3 min 19 s beside the backend runs |
| Workflow and shell contracts, policy part | `check_ci_contract.py` and its unit tests in a venv holding the pins of `.ci/requirements.txt` (PyYAML 6.0.2, ruff 0.12.5); `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; 4 scripts, 0 failed |
| Python static correctness | ruff 0.12.5, the job's pin, `--select E9,F63,F7,F82 --no-cache` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts` | all checks passed, with section 9's 12 warnings for the `E704` code in `noqa` comments |
| Help Center and docs | with the pinned MkDocs toolchain (MkDocs 1.6.1, Material 9.6.19, mike 2.2.0): `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,610 chunks, with the five breadcrumb warnings and no other; 4 releases, newest update `0.2.2.2026-12-r21`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated) on a `git archive` of `48744195`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers and names `0.2.2.2026-12-r21` as its newest update |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run again, with section 15.6's readings standing, since no deploy, updater, workflow or shell
file changed: the deploy and updater contracts, and actionlint with ShellCheck. Not run here, as in
section 9: Bootstrap portability (it needs macOS Bash 3.2) and the release image builds (they need
the container registries).

### 19.9 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,547 B** on `48744195`, 54 B more than
section 18.9's 310,493 B, 8,439 B inside the 318,986 B budget and under the 400,000 B ceiling, with
286 chunks and four module preloads, as on `1937aec5`. All 54 B are the src track's I65 wiring in
the setup wizard, which is eager: the wizard passes its setter to the step and to its own Add flow,
with the minifier's renames (`withDemoted` and the demoted patch are in the lazy `WizardSourceFlow`
chunk, and the I56 code in the lazy Sources chunk). It equals the src track's own figure for its
head `aab0dbee`, measured by its worker and its final verifier on stamped builds with the base's
three Console files put back for the comparison (310,493 B), 10 B less than the first round's
310,557 B, since the wizard no longer passes its list. The src track's task allowed it at most 64 B.
W1 gives every package other than UIG2 and TOUR 0 B and keeps a reserve of at least 150 B for INT,
and no ruling of SIGNOFF names an entry allowance for I56 to I65, so the records should say whether
the 54 B come from that reserve (section 19.10). The ctests, btiming and docs tracks change no
product Console file, and the regenerated corpus is not in the entry. `bundle-first-paint` reads 43
of 43 with `REQUIRE_DIST_BUILD=1`. The row is in `ENTRY-LEDGER.md`.

### 19.10 Open for the records

**For a ruling or an owner**

* **NP-SRC-P7-V2-1** (minor, `pages/Sources.tsx`, predates this round): Make primary on one row
  waits only for that row's own save in flight, not for a save of the primary source it demotes,
  so when that earlier save reaches the server after the Make primary it is refused with a notice
  that blames another change; nothing is written over. The proposed fix makes `setPrimary` wait
  for all of the list's saves in flight, as `bulkSetEnabled` now does, with a Console case; or it
  is recorded as a residual beside the Enabled switch case below. No ruling decides it yet; it is
  an unticked line in ROADMAP section M (section 19.11). **Settled** by I72: Make primary waits
  for the row's own save and for every save in flight that leaves a source primary (the primary
  source's switch or bulk save, or another Make primary), not for an unrelated row's save, since a
  literal wait for every save fails three NP-SRC-P7-V1-1 cases and no other save can refuse it or
  be refused by it; in the second round a bulk action waits right before each save and looks again
  (NP-SRC-P8-W2-1, NP-SRC-P8-V1-1). Both verifiers marked I72 fixed; the final one raised
  NP-SRC-P8-V2-1, open (sections 20.2, 20.3 and 20.13).
* **NP-BTIMING-V1-2** (minor, product code in `backend/app/stores/`): the four KV store registries
  (`chat_feedback`, `chat_starters`, `hunts`, `source_tests`) hold every store they are given for
  the life of the process, the Demo stacks' among them, because each `WeakKeyDictionary` value
  holds its key. The proposed fix holds the KV weakly, or keys the registry by id with a
  `weakref.finalize` as `engine/source_posture.py` does, with a test that a dropped KV leaves the
  registry. No ruling decides it yet; it is an unticked line in ROADMAP section M (section 19.11).
  **Settled** by I73: each registry is keyed by the KV's id and holds the KV and its store only
  weakly, the KV holds its store, and a `weakref.finalize` removes only its own entry; the ruling's
  pattern as written, with the store as the registry value, cannot let a KV go, and
  `engine/source_posture.py` has no finalize. Both verifiers marked I73 fixed, and the conftest
  comment that still described the old registries (NP-KV-V1-1) was reworded by the merge step
  (sections 20.2, 20.3 and 20.7).
* **The 54 B in the entry** (section 19.9): the src track's I65 wiring in the eager setup wizard,
  inside the 64 B the track's task allowed; no ruling of SIGNOFF names that allowance, so the
  records should say whether it comes from W1's reserve for INT. The records cannot decide it: no
  ruling yet says whether the 54 B count against that reserve, so the records give the measured
  figure and leave the question open for a ruling (section 19.11). **Settled** by I71: the 54 B
  stand, accepted under W1 as a correctness fix, with their own ENTRY-LEDGER row; no package
  allowance and no reserve is spent (section 20.1).
* **Recorded by the src track, left as they are** (`SRC/AS-BUILT.md`): the Sources list's Enabled
  switch confirmed while a bulk action's save of that row is in flight is built on the list's
  reading and refused, never written over; `ownSaves` lives only while the list is open; in the
  wizard, a list read that started before the Add flow's save and lands after it puts a demoted
  row back at its old revision, so an Edit opened then is refused, never written over, and a save
  that demoted a listed source while the step hides a removed row would show that row again until
  the next read (neither reachable through the real Add flow, which offers no primary choice).
* **Recorded by the docs track, left as they are** (`FIX/AS-BUILT.md` section 15): the comment in
  `deploy/docker-compose.agnostic.yml` ("Pull sources today: Elasticsearch / OpenSearch / Wazuh")
  stays until the next updater base protocol, since `deploy/update-base-v1.sha256` freezes that
  file's bytes; the OpenSearch and Wazuh manifest descriptions in `connectors/opensearch.py` and
  `connectors/wazuh.py` still describe a read, beside the catalogue's "Not read by this backend
  yet" (code, outside the docs track); `SECURITY.md`'s diagram says "Enrich: 19 providers" where
  the registry holds 38 (not a read claim, and no ruling covers it). **Settled** by I77: the
  OpenSearch and Wazuh manifest descriptions, and the OpenSearch index pattern help, say the
  connectors are registered and this backend cannot read them yet, as their `read_support` says;
  `SECURITY.md` counts the 38 registered enrichment providers in the diagram and its egress
  paragraph, held by the I54 registry guard; and the frozen Compose comment stays until the next
  base protocol, a known limitation (sections 20.2, 20.3 and 20.14).
* **The docs track's final verdict did not reach this step** (section 19.2), so whether a second
  docs verifier confirmed the fixes of NP-DOCS-V3-1 to NP-DOCS-V3-6, and any new problem it found,
  is for the records step to take from the workflow record that holds it. **Arrived with the
  records step** as that verifier's Journal entry, not its verdict record: I59 to I62 fixed, with
  three new minor problems, NP-DOCS-V4-1 to NP-DOCS-V4-3, which the records step checked on this
  head and which are open for a ruling (sections 19.2 and 19.11). **Settled** by I74 to I76:
  TROUBLESHOOTING and USAGE say `store_type` names the state store (I74); the RUNBOOK row, the
  TROUBLESHOOTING note and the USAGE setup status comment say `es_connected` reads true from the
  in-memory stand-in with no key, and point to `es_connection_role`, `es_required_for_state` and
  Test connection (I75); and the read-claim guard reads pull, fetch and supported as read claims
  (I76). Both docs verifiers marked I74, I75 and I77 fixed; the final one read I76 as partly done
  (NP-DOCS-V6-2 and NP-DOCS-V6-3) and raised NP-DOCS-V6-1 and NP-DOCS-V6-4, all four open
  (sections 20.3 and 20.13).
* **Seen by the ctests track, outside its scope** (`FIX/AS-BUILT.md` section 14):
  `title-prefix.ts` does not wait for a borrowed title when the prefix changes before the composer
  has written the title (the print export); Case Manager chat forgets a failed chips prefetch on
  the first, cold draw of the lazy chat, so the chips endpoint is read twice; the `AppShell`
  Ctrl+K window listener closes over `paletteOpen` and is replaced in an effect, so a press
  between a close and that effect closes the palette instead of opening it. The track also records
  the limits of its sweep (a static pass cannot see a read inside a helper in another file; more
  seeds could still find order faults) and the cases it left as load or as a model's own (the
  `CaseManager` paging cases, `HuntsPage.states`, `Tuning.render` and others, and the
  `Wizard.round14` and `chart-resize.round14` artefacts of the late layer model).
* **Left by the btiming track** (`FIX/AS-BUILT.md` section 13.3):
  `test_round19_rag_case_labels.py::test_demo_mode_reads_the_demo_case_store` turns the Demo on
  inside the test, after the freeze, so under three forced collections of its own heap its 0.3 s
  read is still cut; the jobs idle wait is not swept, since a pause only makes it look again.

**Records (I70)**

* Record I56 to I69 in the CHANGELOG (the changes a user or an API client can see: I56, I63 to
  I67), known limitations, ROADMAP section M (the CI timing items left open get lines), AGENTS,
  HANDOFF and the Journal, with this section's figures (sections 19.6 and 19.9) in AGENTS, HANDOFF
  and the 0.2.2 page's evidence. Rules stays the only method that can be chosen until the G1
  question is answered. **Done** (I70, section 19.11).
* **NP-CTESTS-V2-1**: `FIX/AS-BUILT.md` section 14 says "the three files this section adds" where
  the section adds four; the ctests final verifier proposed the wording "which the three files
  added after the placeholders file (case-hover.loaded, dashboard-widget-grid.keyboard and
  LoadingNumeral.countup) were not in", and asked the integrator to make it, which this step,
  whose task is the merge, the gates and this section, leaves to the records. **Done** (I70,
  `e9d517af`).
* **NP-BTIMING-V2-1**: `FIX/AS-BUILT.md` section 13.3's Health sampler row, and its item (a),
  should name the cause as the pauses adding up to the 10 s route probe window
  (`ROUTE_PROBE_TTL_S`) between the first tick's store probe and a later tick's collect, not the
  1.5 to 2.5 s probe waits; records only, the fixture stays. **Done** (I70, `e9d517af`).
* Place the Journal entries of section 19.3 in `Journal.md`. The btiming and docs workers' entries
  and the docs verifiers' entries did not reach this step; if the records step receives them, the
  docs worker's first round entry says 13 pages where the true count is 12 (NP-DOCS-V3-3), which
  `FIX/AS-BUILT.md` section 15 notes and which a published entry is not rewritten for. **Done**
  (I70): the ten entries of section 19.3 and the seven that reached the records step, in timestamp
  order; the docs worker's 15:09Z entry keeps its "13 pages" as written, and the records step's own
  entry notes the count is 12 (section 19.11).
* **Pull request 166 is merged.** `Testing` took the branch at `79852774` as the squash `e8adb96e`
  (2026-12-27, 03:58 UTC), and `claude/round21` is gone from the remote, so the commits since
  `79852774` (the I56 to I70 sign-off, the four tracks and this step) are in no pull request; this
  step pushes nothing. The records that say the branch is in pull request 166 into `Testing`
  (`docs/HANDOFF.md`, the 0.2.2 page's evidence, `AGENTS.md`) need to say so, and shipping these
  commits needs a new pull request into `Testing`, which is the orchestrator's or the maintainer's
  to open. **Done** for the records (I70): `docs/HANDOFF.md`, `AGENTS.md` and the 0.2.2 page now
  say pull request 166 was merged and that these commits need a new pull request; opening it stays
  with the orchestrator or the maintainer. Pull request 167 into `Testing`, opened on 27 December
  with `claude/round21` at `e0dcc478`, now holds them (sections 20 and 20.14).

### 19.11 The I70 records

The records step (ruling I70) ran on 2026-12-27 from 08:52 UTC on `db4c0b56`, with no code change.
It received the merge step's report and its own copy of the verifier record, which is shorter than
the merge step's: it holds the src and ctests tracks' first and final verdicts whole and the btiming
track's first verdict up to I69's reasoning, where it stops after "so some of what the file drops
stays fr", and nothing of the docs track's. Against that copy it checked section 19.2: every item's
reasoning, every new problem with its evidence and proposed fix, and the tests run are there, in
plain prose, as far as the copy reaches; past that point section 19.2 holds more than the copy, and
the records step had nothing to check it against. Its task also carried seventeen Journal entries,
the ten of section 19.3 (the ctests worker's first round entry whole) and seven more, among them
the docs track's final verifier's. From them it completed section 19.2 with that verifier's result
and section 19.3 with the ctests worker's whole Next line, and placed all seventeen in `Journal.md`.

| Record | Change |
|---|---|
| `INT.md` section 18.10 | each item a ruling of I56 to I65 decided reads **Settled** with its ruling and a pointer to section 19: NP-SRC-V2-1 (I56, with NP-SRC-P7-V2-1 named as the narrower case left), NP-POLISH-V2-1 and NP-POLISH-V2-2 (I57), the rest of NP-DOCS-V1-2 (I59), NP-DOCS-V2-1 (I60), NP-DOCS-V2-2 (I61), NP-DOCS-V2-3 (I62), the src worker's tuner, settings and wizard cases (I63, I64, I65) and `Settings.demoSelection` (I58); a new bullet records the CI timing leftovers of `FIX/AS-BUILT.md` section 10 settled by I66 to I69 |
| `INT.md` sections 19.2, 19.3 and 19.10 | section 19.2 gains the docs track's final verifier from its Journal entry, I59 to I62 fixed and NP-DOCS-V4-1 to NP-DOCS-V4-3 new, each checked on `db4c0b56`; section 19.3 completes the ctests worker's Next line and names the seven entries that reached only the records step; section 19.10's records items read **Done** and its ruling items say they stay open |
| `FIX/AS-BUILT.md` | NP-CTESTS-V2-1: section 14 names the three files added after the placeholders file and says the section adds four; NP-BTIMING-V2-1: section 13.3's item (a) and Health sampler row name the route probe's 10 s window, `ROUTE_PROBE_TTL_S`, as what the pauses added up past (`e9d517af`, checked against `engine/runtime_health.py` and the four test files `git log --diff-filter=A` lists) |
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I56 and I63 to I65 and says what they changed; a new Fixed bullet records the UDP self check (I66) and the live update stream on Python 3.11 (I67); the compatibility list says that a tuning change, its rollback and a settings change give a changed source a new revision, that `PUT /api/settings` keeps an unchanged source's stored one whatever the request sends, and that a later save carrying the earlier revision answers `409 source_changed`. The `[0.2.2]` placeholder heading and the other release sections are untouched |
| `docs/releases/known-limitations.md` | no change: no Version 0.2.2 entry was made untrue by I56 to I69 (the source revision limitation went with I55), and no ruling made a new one; the items left for a ruling stay unticked ROADMAP lines, as in sections 17.9 and 18.11 |
| `docs/releases/0.2.2.md` | the source saves line names Make primary during a row's save and the tuning and settings revisions, a new line names the self check and the live update stream, the Sources API bullet names the tuner and `PUT /api/settings` revisions, and the verification evidence reads `48744195` with this section's figures; Pending says CI passed on pull request 166's last head `79852774` (2026-12-26 14:56 UTC), that the pull request was merged into `Testing` as `e8adb96e`, whose push run passed the `CI passed` aggregate (2026-12-27 04:32 UTC; both read from the GitHub API, read only), and that the commits after `79852774` need a new pull request |
| `ROADMAP.md` section M | the source revisions left after I47 to I51, the test items left after I52 and the documentation left after I54 are ticked under their rulings; new unticked lines carry the source revisions left after I56 to I65 (NP-SRC-P7-V2-1 and the src track's residuals), three product edges seen while fixing Console tests, what the I57 sweep could not cover, the product leaks the CI timing work found (NP-BTIMING-V1-2, the read limiter holding the last app, the Demo hunt tasks), the CI timing left after I66 to I69 (the Demo case labels read, the jobs idle wait) and the documentation left after I59 to I62 (NP-DOCS-V4-1 to NP-DOCS-V4-3, the manifest descriptions, the `SECURITY.md` provider count and the frozen Compose comment) |
| `AGENTS.md` | the section 7 and 8 test count lines, the section 10 ruling range (I1 to I69), the Round 21 baseline paragraph (`48744195`, this section's figures, pull request 166 merged and the later commits in no pull request) and the Round 21 bullet (27 December, the second `Testing` merge, I56 and I63 to I65 among the source saves, rulings I11 to I69) |
| `docs/HANDOFF.md` | the date, the Round 21 status (pull request 166 merged as `e8adb96e`, the commits since `79852774` waiting for a new pull request, the gates on `48744195`), the open items of sections 19.10 and 19.11 and the quick start counts |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I70, the INT row names section 19, the FIX row sections 13 to 15 and the SRC row the rulings I56 and I63 to I65 |
| `ENTRY-LEDGER.md` | the `48744195` row says whether the 54 B come from W1's reserve is open for a ruling |
| `Journal.md` | the seventeen entries of this workflow in timestamp order (the ten of section 19.3, the btiming and docs workers' four, the docs verifiers' two and the merge step's), then the records step's own entry, which notes that the docs worker's 15:09Z entry says 13 pages where the count is 12 (NP-DOCS-V3-3); that entry is kept as written |
| Knowledge corpus | regenerated in its own commit after these records (`98bb2290`): six chunks of the 0.2.2 page changed, still 1,610 chunks with the five breadcrumb warnings |

The ctests worker's 00:12Z entry says three cases moved to files of their own where four did
(`round13-message.placeholders`, `case-hover.loaded`, `dashboard-widget-grid.keyboard` and
`LoadingNumeral.countup`; NP-CTESTS-V2-1); it is kept as written. The records review found this
note missing (NP-REC-I70-3, section 19.12).

Checks on the records: `check_docs` (103 pages), `check_version` (with and without the testing
channel), `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`) and
`build_app_knowledge --check` (1,610 chunks) pass; the backend record and docs tests (the files
matching docs, release, whats_new, records, changelog, journal, known_limit and version, with
`test_app_knowledge`, `test_shipped_content_portable` and `test_round21_int_seams`, 33 files) gave
1,021 passed and 7 skipped; the ruff fatal set is clean. The dash check over the records' diff from
`db4c0b56` and their commit messages and a search of the diff for local paths, addresses and email
addresses print nothing, and the spine diff against `dfbcd6bf` is empty.

**What the records cannot settle.** No ruling decides NP-SRC-P7-V2-1, NP-BTIMING-V1-2, whether the
54 entry bytes of I65 come from W1's reserve for INT, or NP-DOCS-V4-1 to NP-DOCS-V4-3, so the
records give the facts and leave each for a ruling; the residuals the tracks recorded are unticked
ROADMAP lines. Shipping the commits since `79852774` needs a new pull request into `Testing`, which
is the orchestrator's or the maintainer's to open; the records step pushes nothing.

Rules stays the only method that can be chosen until the G1 question is answered, and no record
says otherwise.

### 19.12 The records review

A records verifier read the I70 records on `85d0f6d3` (the eleven records commits after
`db4c0b56`, with the track records since `59904823`): each I56 to I69 claim against
`pages/Sources.tsx`, the tuner and settings revision writers, the UDP self check's order,
`asyncio.timeout` in `realtime.py` and the backend image; NP-DOCS-V4-1 to NP-DOCS-V4-3 on the head;
the figures against sections 19.6, 19.8 and 19.9; the merge of pull request 166 and both `CI
passed` results through the GitHub API, read only; section 19.2 against its own copy of the
verifier record and the ten entries of section 19.3 against `Journal.md`; style and the
generators. Every claim it checked holds, I70 is done, NP-CTESTS-V2-1 and NP-BTIMING-V2-1 are
fixed, and no record says a method other than Rules can be chosen. It found four minor gaps
(NP-REC-I70-1 to NP-REC-I70-4), each fixed in the records; no code changed.

| Id | Record | Fix |
|---|---|---|
| NP-REC-I70-1 | `CHANGELOG.md` `[Unreleased]`, `AGENTS.md` | the source saves bullet said neither of the viewer's saves is refused as someone else's change, and the AGENTS Round 21 bullet that the list's own saves no longer are, while NP-SRC-P7-V2-1 is open: a bulk or switch save of the primary source still in flight when a Make primary on another row demotes it is refused with a notice that blames another change. The CHANGELOG now says neither the row's own save nor its Make primary is refused as someone else's change; the AGENTS bullet names the cases I50 and I56 cover and says that such a save of the primary source can still be refused (NP-SRC-P7-V2-1, open) |
| NP-REC-I70-2 | `CHANGELOG.md` `[Unreleased]` compatibility list, `docs/releases/0.2.2.md` Sources API bullet | "such a source" read as a source `PUT /api/settings` leaves unchanged, whose earlier revision stays valid (`_source_revisions_in_settings` keeps its stored `updated_at`); the CHANGELOG now names a source one of these writes changed and the 0.2.2 page a source either writer changed |
| NP-REC-I70-3 | `INT.md` section 19.11, `Journal.md` | the ctests worker's 00:12Z entry says three cases moved to files of their own where four did; section 19.11 and the records fixer's Journal entry now say so, and the entry is kept as written |
| NP-REC-I70-4 | `FIX/AS-BUILT.md`, `docs/reference/api.md`, `docs/releases/known-limitations.md`, `docs/sources/pull.md` | section 13.3 item (a)'s 144 character line now breaks after "take the fixture;", so the test id starts its own line at 100 characters; the five lines over 100 characters the src and docs tracks left (two in the API reference, two in the known limitations, one on the pull sources page) are rewrapped at 100 through the end of their paragraph or until the next line fits, with no word changed |

The 0.2.2 page, the known limitations and the pull sources page are in the knowledge corpus, so it
was regenerated in its own commit (`c57475b1`): four chunks changed (the 0.2.2 page's fourth and
last Compatibility and API changes chunk, the two known limitations entries and the pull page's 0.2
boundaries), still 1,610 chunks with the same five breadcrumb warnings; the API reference is not in
the corpus, and the CHANGELOG, AGENTS and the research records are not either. Checks after the
fixes: `check_docs` (103 pages), `check_version` (with and without the testing channel),
`build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`),
`build_app_knowledge --check` (1,610 chunks), `build_key_guides --check` (12 ready guides, 2 held,
30 drawings), `build_hunt_usecases --check` (18 use cases), `check_ci_contract` (3 workflows, 3
shipping Dockerfiles) and `npm run docs:check` pass; the 33 record and docs test files gave 1,021
passed and 7 skipped, and `test_docs_hidden_characters` with `test_app_knowledge` gave 240 passed;
the ruff fatal set is clean. The dash check over the fixer's diff from `85d0f6d3` and its commit
messages prints nothing, and the spine diff against `dfbcd6bf` is empty. The verifier's Journal
entry and the fixer's are in `Journal.md` in timestamp order.

Section 19.10's items for a ruling or an owner stand (NP-SRC-P7-V2-1, NP-BTIMING-V1-2, the 54 entry
bytes and NP-DOCS-V4-1 to NP-DOCS-V4-3), the commits since `79852774` still need a new pull request
into `Testing`, and Rules stays the only method that can be chosen until the G1 question is
answered.

### 19.13 The second records review and what follows

A second records verifier read the records fixer's four commits on `a55a733c` (`e0ba3084`,
`edbebcc8`, `c57475b1` and `a55a733c`) and found all four gaps fixed: the CHANGELOG claims only that
the row's own save and its Make primary are not refused, and AGENTS names NP-SRC-P7-V2-1 as open;
the CHANGELOG and the 0.2.2 page name a source the writes changed; section 19.11 notes the four
moved cases; and the long lines are at most 100 characters with no word changed. Its checks match
the fixer's: `check_version`, `check_docs` (103 pages), the five generators' `--check`,
`check_ci_contract`, `docs:check`, the 33 record and docs test files (1,021 passed, 7 skipped), the
ruff fatal set, the dash check and the spine diff. It found two minor problems in the fixes, both
fixed by the orchestrator:

| Id | Record | Fix |
|---|---|---|
| NP-REC2-I70-1 | `INT.md` section 19.12 | the regenerated chunk `compatibility-and-api-changes:3` is the fourth and last of four (ids count from zero), not the third; section 19.12 now says so, and the commit message of `c57475b1` is kept as written |
| NP-REC2-I70-2 | `AGENTS.md`, the Round 21 bullet | the clause on NP-SRC-P7-V2-1 left out that the open case is a save still in flight, so it read against the CHANGELOG's "the viewer's own next save of the replaced source is accepted"; it now says a save of the primary source still in flight when a Make primary on another row demotes it can still be refused |

The verifier also observed that `FIX/AS-BUILT.md` sections 13 to 15 held prose lines of 101 to 105
characters from the btiming and ctests tracks. The orchestrator carried each forward at 100
characters to the end of its paragraph or until the next line fitted; a whitespace token comparison
of the file before and after is identical, so no word changed. Table rows and the one test id longer
than a line's remainder stay as they are. The research records are not in the knowledge corpus, so
nothing was regenerated.

Pull request 166 was squash merged into `Testing` by the maintainer on 27 December at 03:58 UTC as
`e8adb96e`, whose tree equals `79852774`; the merge step brought it into this branch as `6d9b9f24`
with the tree unchanged. The commits since `79852774` (the I56 to I70 work and these records) go to
`Testing` in a new pull request from `claude/round21`, which the maintainer asked for. `SIGNOFF.md`
gains rulings I71 to I78 on section 19.10's open items: the 54 entry bytes stand under W1 as a
correctness fix (I71), Make primary waits for every save of the list in flight (I72, for
NP-SRC-P7-V2-1), the four KV store registries let a dropped store go (I73, for NP-BTIMING-V1-2),
NP-DOCS-V4-1 to NP-DOCS-V4-3 are fixed in the pages and the guard (I74 to I76), the docs track's
leftovers are corrected (I77), and the records follow (I78). Rules stays the only method that can be
chosen until the G1 question is answered.

## 20. Rulings I71 to I77

SIGNOFF's last table (I71 to I78) rules on what section 19.10 left open. I71 is a ruling on the
entry bytes and needs no code. I72 to I77 went to three tracks: the Sources list (I72,
NP-SRC-P7-V2-1), the KV store registries (I73, NP-BTIMING-V1-2) and the documentation (I74 to I76,
NP-DOCS-V4-1 to NP-DOCS-V4-3, and I77, the docs track's leftovers). I78 is REC's. All three tracks
started from `e0dcc478`, the sign-off of I71 to I78 and section 19.13, which is also the head of
`origin/claude/round21`, the branch of pull request 167 into `Testing`. `git fetch origin Testing
claude/round21` found nothing this branch lacks: `origin/claude/round21` is `e0dcc478` itself, and
`origin/Testing` is `e8adb96e`, the squash of pull request 166 that this branch merged as `6d9b9f24`
(section 19.4), so neither was merged again. This section records I71, the tracks, their verifiers,
the three merges, the comment the kv track left to this step, the regeneration, the gates and lanes
on the merged head `40ec7e2e`, the entry chunk and what is still open for the records. It ran on
2026-12-27 from 11:56 UTC.

### 20.1 I71, the 54 entry bytes

Section 19.9 measured the entry at 310,547 B on `48744195`, 54 B more than section 18.9's 310,493 B,
all of them the src track's I65 wiring in the eager setup wizard (the wizard passes its setter to
the step and to its own Add flow, with the minifier's renames), and section 19.10 left open whether
they come from W1's reserve for INT. I71 settles it: the 54 B stand, accepted under W1 as a
correctness fix, as I51 accepted the wizard's revision line, with their own ENTRY-LEDGER row; no
package allowance and no reserve is spent. The entry stays 8,439 B inside the 318,986 B budget. None
of the three tracks below changes the entry (section 20.12). This step adds, at the end of the
`48744195` ledger row, a note that I71 accepted the 54 B under W1 as a correctness fix, and changes
nothing else in that row.

### 20.2 The three tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| src | I72 | `r21/p8-src`, `cb645884` | `a70f902b` I72 (NP-SRC-P7-V2-1), Make primary waits for a save of the primary source in flight; `61b9a8c8` I72, the Sources page and USAGE say Make primary waits for the primary's save; `148a322b` SRC notes, I72; `3c3b0dea` I72 (NP-SRC-P8-W2-1, NP-SRC-P8-V1-1), a bulk action waits right before each save and looks again; `550d212e` I72, the Sources page and USAGE say when a bulk action waits; `cb645884` SRC notes, I72 second round |
| kv | I73 | `r21/p8-kv`, `bd56ef7f` | `ed812511` I73 (NP-BTIMING-V1-2), the KV store registries let a dropped KV go; `fefab988` FIX AS-BUILT section 16, I73; `bd56ef7f` FIX AS-BUILT section 16, the stale conftest comment named for the merge step (NP-KV-V1-1) |
| docs | I74 to I77 | `r21/p8-docs`, `a967031f` | `556b8580` I76 (NP-DOCS-V4-3), the read-claim guard catches pull, fetch and supported as read claims; `16f8ff59` I74 and I75, the health pages say `store_type` names the state store and setup status reads true without a key; `c8f05e7d` I77, `SECURITY.md` counts the 38 registered enrichment providers, held by the registry guard; `13641967` I77, the OpenSearch and Wazuh manifests say what `read_support` says; `b0b75f89` FIX AS-BUILT section 17, I74 to I77; `89d89a35` NP-DOCS-V5-1, the OpenSearch `docs_url` pin goes back to its own test; `39130a23` NP-DOCS-V5-2, RUNBOOK: an unreachable state store fails its probe and never falls back to memory; `4e92793b` NP-DOCS-V5-3, the read-claim guard reads the other forms of pull, never fetched, and a denial per clause; `a967031f` FIX AS-BUILT section 17, the second round |

* **src.** On the Sources list (`pages/Sources.tsx`) `upsert` keeps a second record beside
  `inFlight`, `primaryInFlight`, the saves in flight whose body leaves their source primary (a save
  of the primary source, or another Make primary). `setPrimary` waits for the row's own save in
  flight (I56) and for every save in that record, each awaited directly, until none is left, and
  builds its body on what they returned, so a demoted source's record chains from the revision the
  primary's save stored. A save it waited for that fails settles on the row's last known source:
  Make primary is still sent, and the failed save keeps its own notice. The wait is narrower than
  the ruling's words, "every save of the list still in flight": a literal wait for every save was
  tried and fails three NP-SRC-P7-V1-1 cases, because Make primary would be held behind a bulk save
  of an unrelated row that is not primary, which changes the list's behaviour the ruling keeps
  ("Nothing else on the list changes"); both verifiers confirmed that no save outside the waited set
  can refuse Make primary or be refused by it, since the server's demotion changes primary sources
  only. In the second round `bulkSetEnabled` waits right before each save, after a syslog source's
  port check, and looks at the list's saves in flight again until none is left (NP-SRC-P8-W2-1,
  which the second worker found, and the one real form of NP-SRC-P8-V1-1, Make primary on the same
  row). The test file's server keeps the route's receiver rule, its `holdNextSave` can fail the save
  it holds, and a syslog port check can be held. `docs/sources/index.md` and `docs/USAGE.md` say
  when Make primary and a bulk action wait. The record is `SRC/AS-BUILT.md`, "I72" and its second
  round.
* **kv.** Each of the four registries in `backend/app/stores/` (`chat_feedback`, `chat_starters`,
  `hunts` and `source_tests`) is a dict keyed by the KV's id holding a weak reference to the KV and
  one to its store. The KV holds its store in an attribute of its own (`_own_chat_feedback_store`
  and the like), so the KV and its store are one cycle the collector frees together; a
  `weakref.finalize` on the KV removes only the entry it registered, and a lookup returns the stored
  store only when the entry still names this KV. A KV with no attributes of its own falls back to
  the registry holding the store, as before I73; no product KV is like that. The ruling's pattern as
  written, with the store as the registry value, cannot let a KV go (the dropped-KV test fails for
  all four registries with it), and `engine/source_posture.py`, which the ruling names, has no
  `weakref.finalize`; the record says both. The new file `backend/tests/test_kv_store_registries.py`
  holds four tests per registry. The conftest fixture that clears the registries stays; its comment,
  which still described the registries before I73 (NP-KV-V1-1), was left to the merge step (section
  20.7). The record is `FIX/AS-BUILT.md` section 16.
* **docs.** No product behaviour changes; the product code changed is manifest text.
  TROUBLESHOOTING's A1, A3 and section C note and USAGE's health note say that `GET /api/health`'s
  `store_type` names the state store (`PostgresStateStore` or `SQLiteStateStore` on the SQL
  backends, else the class of the Elasticsearch state client) (I74). The RUNBOOK row, the
  TROUBLESHOOTING note and the USAGE setup status comment say that `GET /api/setup/status`'s
  `es_connected` answers true with no Elasticsearch key, from the in-memory stand-in, and point to
  `es_connection_role`, `es_required_for_state` and Test connection (I75). The read-claim guard in
  `test_round21_help_center_docs.py` reads pull, fetch and supported as read claims, and the
  verifier's six sentences join its shape test (I76). `SECURITY.md` counts the 38 registered
  enrichment providers and names the six keyless ones on by default, held by the I54 registry guard,
  and the OpenSearch and Wazuh manifest descriptions in `connectors/opensearch.py` and
  `connectors/wazuh.py` say the connectors are registered and not read by this backend yet, as their
  `read_support` says, with `test_round21_kgd_manifests.py` and the Console's
  `ConnectorPicker.keyboard` fixture following (I77). The second round put the OpenSearch `docs_url`
  pin back in its own test (NP-DOCS-V5-1), made the RUNBOOK's State store unreachable row say the
  store fails its probe and nothing falls back (NP-DOCS-V5-2), widened the guard with more forms of
  pull, "never fetched" and a denial read per clause (NP-DOCS-V5-3) and rewrapped one AS-BUILT line
  (NP-DOCS-V5-4). The record is `FIX/AS-BUILT.md` section 17.

### 20.3 The verifiers' verdicts

The workflow record handed to this step holds, for each track, the first and the final verifier's
verdicts (each item's reasoning, the new problems with their evidence and proposed fix, the tests
run and the verifier's Journal entry), and then the track summary (each worker's second and first
rounds: head, commits, what changed per item, tests, what was left undone and the Journal entry).
The verifier record arrived whole, for all three tracks. The track summary holds the src and kv
workers' two rounds in full; it stops inside the docs worker's second round, in its tests, after
"Backend tests use the shared venv with the proxy and AWS variables unset." and the first characters
of the next line, "Docs, v". So the rest of that round's tests, what it left undone and its Journal
entry, and the docs worker's whole first round, did not arrive; the docs track's commits are read
from git (section 20.2), and both of its rounds are in `FIX/AS-BUILT.md` section 17. Everything that
arrived is copied below in plain prose, with the verifiers' and workers' scratch locations, worktree
paths and local port numbers left out; the Journal entries are in section 20.5.

**Sources list, first verifier** (`r21/p8-src`, base `e0dcc478`, head `148a322b`, commits
`a70f902b`, `61b9a8c8` and `148a322b`): I72 **fixed**; one new minor problem, NP-SRC-P8-V1-1.

* **I72.** Make primary now waits for every save in flight whose body keeps a source primary, as
  well as the row's own save. In the browser, against the verifier's own seeded Demo with Demo Mode
  off (three pull sources and one webhook source), the bulk Turn off of Prod ES was held. With the
  base `Sources.tsx`, Make primary was sent at once and the held save went out on Prod ES's old
  revision with `is_primary` true; it got 409, the notice blamed someone else, and Prod ES stayed
  on. At the head only one save left while the first was held. Make primary followed on Quiet ES's
  own revision, both answered 200, the toasts read "1 source turned off" and "Quiet ES is now the
  primary source", and the list showed Quiet ES primary and Prod ES off and not primary. The switch
  case behaved the same way. When the held save failed (500), Make primary still went out, and the
  failure kept its own toast. A real change made elsewhere got the true refusal. A second Make
  primary waited its turn. The webhook bulk was not held up. Tests: 4 of the new cases fail on the
  base file and pass at the head; 3 also fail on outcome. Two mutations are caught: an unsettled
  failure and `Promise.all`. The work is narrower than the ruling's words: a literal wait for every
  save fails 3 NP-SRC-P7-V1-1 cases. The verifier confirmed that no other save can refuse Make
  primary or be refused by it, since the server only demotes primaries, and asked the integrator to
  record this as built.
* **NP-SRC-P8-V1-1** (minor, `SRC/AS-BUILT.md`). The I72 note's second "Left as they are" item was
  not a real residual. It described a window of a bulk Turn on, the syslog port check, in which a
  Make primary on another row is not held; no save can be refused in that window. Evidence: the
  window exists only for syslog rows (`portConflict` returns early for other types). A syslog row
  can never be primary: the server stores `is_primary` only for pull sources that are not receivers
  (`backend/app/api/routes.py` line 1259), and the list offers Make primary only where
  `canBePrimary` allows (`Sources.tsx` line 801). A Make primary on another row R changes only R's
  revision and the primary's; neither is the syslog row whose body was built before the window, and
  `bulkSetEnabled` waits for every save in flight before each later row, so it waits for R's Make
  primary. If REC copied the item into ROADMAP section M as an unticked line, it would record a
  backlog item that cannot happen. Proposed fix: drop that sentence from the note's "Left as they
  are" bullet, or reword it to say the window cannot refuse a save (a syslog source is never
  primary), so REC does not carry it into ROADMAP section M.
* **Tests run.** In the worktree at `148a322b`, each in-place revert restored with `git checkout`,
  `git status` clean at the end. Console: `Sources.source-revisions.round21` 19 of 19 at the head,
  run four times; the same file with the base `Sources.tsx`, 4 failed and 15 passed, all four on
  "expected length 1 but got 2"; a scratch copy of the five I72 cases without the ordering
  assertion, with the base file, failed cases 1 to 3 on outcome ("1 source turned off", "Prod ES
  turned off" and "2 sources turned off" never shown) and passed cases 4 and 5, and with the head
  all 5 passed (the copy was removed); the literal wait-for-every-save variant, 3 failed (the
  NP-SRC-P7-V1-1 cases) and 16 passed; the `Promise.all` mutation, 2 failed (the V1-1 "next row"
  case and the new bulk-next-row case); the mutation where a failed waited-for save never settles, 1
  failed (case 4); the track suites (`Sources*`, `Wizard*`, `src/soc/sources/**`, 39 files), 450
  passed with no act warnings or stderr; `tsc --noEmit` clean and eslint `--max-warnings 0` on the 2
  changed files clean. Entry bytes, stamped (`TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`,
  a 40-character SHA, an ISO date, the same stamp both times): 310,547 B at base and at the head,
  286 chunks and 4 module preloads both times; the Sources chunk 32,054 B at base and 32,215 B at
  the head; `bundle-first-paint` with `REQUIRE_DIST_BUILD=1`, 43 of 43; `webui/dist` removed.
  Browser, on the verifier's own seeded Demo with Demo Mode turned off, sources created through the
  API (Prod ES, the primary pull source, Lake ES, Quiet ES and an Edge webhook), Playwright holding
  the first `POST /api/sources`. At the head: the bulk, 1 save while held, then 200 and 200, no
  warning; the switch, the same; the switch with the held save failing, Make primary still sent and
  "Could not update the source" shown; the bulk with the held save failing, Make primary still sent
  and "0 updated, 1 failed" shown; a bulk of Prod ES and Quiet ES, 3 saves, all 200, the third built
  on Make primary's revision; the webhook bulk, Make primary not held, as before; the row's own bulk
  save failing, Make primary built on the listed revision, 200; two Make primaries, queued in order,
  Lake ES primary at the end; the held save refused for a real change elsewhere, the true refusal
  shown and Make primary still 200. With the base file the bulk and switch cases each sent 2 saves
  while held; the held save got 409 with the blaming notices, and Prod ES stayed on. Backend (no
  backend change; proxy and AWS variables unset): the 12 test files that read `sources/index.md` or
  `USAGE.md`, 486 passed; `test_app_knowledge*` (3 files), 228 passed; ruff `E9,F63,F7,F82` clean.
  Docs and hygiene: `check_docs` 103 pages; `build_app_knowledge --check` stale only for
  `sources/index#the-sources-page:4` (changed), as expected and not regenerated; the dash check over
  the diff and the 3 commit messages empty; the spine diff against `dfbcd6bf` empty; no added
  Markdown line over 100 characters; the Claude identity and both trailers on all 3 commits; no
  retired word, local address, path or model identifier in the added lines. The Demo was stopped by
  its process group, and the venv symlink, `.docs-venv`, `webui/public/docs`, the ruff caches and
  `__pycache__` were removed; the worktree was left clean.

**Sources list, final verifier** (head `cb645884`, the round-two commits `3c3b0dea`, `550d212e` and
`cb645884`): I72 **fixed**; one new minor problem, NP-SRC-P8-V2-1.

* **I72.** The verifier reviewed `e0dcc478..cb645884` in full. `setPrimary` now waits for the row's
  own save and for every save that leaves a source primary, then sends on what they returned;
  `bulkSetEnabled`'s wait now sits after the syslog port check and loops until no save of the list
  is in flight. In the browser, on its own seeded Demo with Demo Mode off, three Elasticsearch pull
  sources and a webhook receiver, the first `POST /api/sources` held. With the base file the bulk
  and switch cases each sent 2 saves while held; the held Prod ES save got 409 ("0 turned off, 1
  not. Prod ES changed..." and "Prod ES was not turned off. Someone changed..."), and Prod ES stayed
  on. At the head: one save while held, then Prod ES (`is_primary` true, old revision) 200 and Quiet
  ES 200 with Prod ES demoted; success toasts only; at the end Quiet ES primary, and Prod ES off and
  not primary. With the held save failing (switch, bulk), Make primary still went out (200) and the
  failure kept its own notice ("Could not update the source", "0 updated, 1 failed"). NP-SRC-P8-W2-1
  on the round-one file: 200, 200, then a 409 (in the row case on the old revision; in the demoted
  case with `is_primary` true); 200 at the head. The same-row syslog case: Make primary 409 on round
  one, 200 at the head. The Lake ES then Prod ES bulk was unchanged. The round21 file: 23 passed at
  the head (three shuffles, once under CPU load); with the base 7 failed, with `148a322b` 3 failed.
  Mutations: one `Promise.all` after the port check fails the 2 W2-1 cases; the loop before the
  check fails the same-row case; a wait for the row's own save only fails 6. Entry 310,547 B at base
  and at the head.
* **NP-SRC-P8-V2-1** (minor, `webui/src/soc/pages/Sources.tsx`). The list keeps one `busyId` for
  every row, so a finishing row action clears the busy flag another row set. In the I72 switch case,
  Make primary is now always sent just as the primary's switch save lands. The switch's `finally`
  then sets `busyId` to null after its reload, which turns the switch and the Make primary item of
  the row being made primary back on while that row's Make primary is still saving. Turning that
  switch sends a save built on the old revision; if the Make primary lands second, it is refused
  with the notice that blames someone else, and the old primary stays primary but off. Evidence: a
  scratch Vitest case, a copy of the round21 file plus one case, deleted afterwards. Prod ES's
  switch save held, Make primary on Quiet ES confirmed with its save also held, the switch save
  released and the list reloads landed. At the head the Quiet ES switch read `disabled=false` while
  its Make primary was held; clicking it sent es-3 `enabled:false`, `is_primary:false` on the list's
  revision; releasing the Make primary gave the error "Quiet ES was not made the primary source.
  Someone changed this source after the list loaded, so nothing was saved...", and the store kept
  Prod ES `primary:true`, `enabled:false`. With `e0dcc478`'s `Sources.tsx` the same steps give the
  same outcome, because there too the Make primary save was the slower one, so the cause, one shared
  `busyId`, predates I72. What I72 changes is that, in the switch case, the Make primary save now
  always outlives the switch's reload, so this window opens every time and no longer depends on
  timing. In the same way, Prod ES's switch is turned back on while its own save is held, because
  Make primary set `busyId` to Quiet ES. Proposed fix: keep the busy rows in a Set, or clear only
  the id each action set (`setBusyId(cur => cur === id ? null : cur)`), so one action's `finally`
  cannot turn back on another row that is still saving, with a case: the primary's switch save held,
  Make primary confirmed on another row, the switch save lands, and that row's switch stays disabled
  until its Make primary settles.
* **Tests run.** Console, in the worktree at `cb645884`: `Sources.source-revisions.round21` 23
  passed at the head, plus 23 passed with shuffle seeds 11, 222 and 3333, and 23 passed under three
  CPU busy loops; with `e0dcc478`'s `Sources.tsx` 7 failed and 16 passed; with `148a322b`'s 3 failed
  and 20 passed (the two W2-1 cases and the same-row syslog case); the mutation with one
  `Promise.all` after the port check, 2 failed (the W2-1 cases); the loop moved before the port
  check, 1 failed (the same-row syslog case); `setPrimary` waiting only for its own row, 6 failed;
  the track suites (pages `Sources*`, `Wizard*` and `src/soc/sources`), 39 files, 454 passed with no
  act warnings; `tsc --noEmit` clean and eslint `--max-warnings 0` on both changed files clean.
  Entry, stamped as CI builds it (0.2.2, `testing`, a 40-character SHA, an ISO date, the same stamp
  both times): 310,547 B with the `e0dcc478` `Sources.tsx` and at the head, 286 chunks and 4
  preloads each time; the Sources chunk from 32,054 B to 32,286 B; `bundle-first-paint` 43 of 43
  with `REQUIRE_DIST_BUILD=1`; `dist` removed. Browser, on its own seeded Demo with Demo Mode off
  and four sources created through the API, each scenario with the `e0dcc478` file, the `148a322b`
  file (the W2-1, same-row and bulk cases) and the head: the bulk, the switch, the bulk with the
  webhook, Lake ES then Prod ES; the switch plus a bulk on the row, the switch plus a bulk on the
  demoted source, the switch plus a bulk on the webhook; the switch failing, the bulk failing; the
  same-row syslog case, by holding the draft module's load and the Make primary save. A scratch
  Vitest case for the busy flag at the head and on the base. Backend, proxy and AWS variables unset:
  the 12 files that read `USAGE.md` or the sources pages, 486 passed; ruff `E9,F63,F7,F82` clean.
  Docs and hygiene: `check_docs` 103 pages; `build_app_knowledge --check` stale only for
  `sources/index#the-sources-page:4`, expected from the page edit and left to the merge step; the
  spine diff against `dfbcd6bf` empty; the dash check over the diff and the commit messages empty;
  no added Markdown line over 100 characters; no local address or the retired word; identity and
  trailers correct on all six commits. The worktree was left clean and the Demo stopped by its
  process group.

**KV store registries, first verifier** (`r21/p8-kv`, base `e0dcc478`, head `fefab988`, commits
`ed812511` and `fefab988`): I73 **fixed**; one new minor problem, NP-KV-V1-1.

* **I73.** The verifier read the full diff `e0dcc478..fefab988`. Each of the four registries is now
  keyed by `id(kv)`; each entry holds a weak reference to the KV and a weak reference to its store,
  a `weakref.finalize` on the KV removes only the entry it registered, and a lookup checks that the
  entry names this KV. The KV keeps its store in an attribute of its own (KV and store form one
  cycle), which is what lets the KV go. The ruling's pattern as written cannot: in a scratch copy
  with the store as the registry value, the dropped-KV test failed 4 of 4. The new file: 16 passed
  at the head; on the base 12 failed and 4 passed (the 4 same-store tests): 4 failed because the KV
  was still alive, and 8 raised `TypeError` on the id lookups. Every mutation made in scratch copies
  was caught, 4 failed each: the lookup guard removed, the `_forget` guard removed, the store
  attribute removed, the finalize removed. The verifier's own probe against the real stores: a
  dropped `EsKVStore` and `SqlKVStore` were collected at the head with all four registries empty,
  and on the base all stayed alive and the registries grew; three whole AppStates, each with Demo on
  then off, were collected at the head with their KVs and DemoStacks, while on the base their KVs
  stayed, six entries per registry; Demo on, off and reset, the Demo KVs went at the head and on the
  base stayed, held by all four; id reuse, 153 to 199 of 200 reuses per registry, 0 wrong stores. A
  real AppState is also held by the global source read limiter until a newer state is set up; that
  is outside I73 and bounded to one. Thread and async behaviour reads as before: still synchronous,
  no await, the same last-writer race. 114 related files: 4,051 passed, 9 skipped.
* **NP-KV-V1-1** (minor, `backend/tests/conftest.py`). The comment above `_KV_STORE_REGISTRIES`
  (lines 262 to 264) now says something false: it still says each registry maps a store weakly to a
  value that holds that store, so an entry never goes and every app's KV lives for the rest of the
  run, which describes the code before I73. Evidence: after `fefab988` each registry is a dict keyed
  by `id(kv)` holding only weak references, with a finalize that removes the entry; the verifier's
  probe shows dropped KVs leave all four registries at the head (sizes 0 after `gc.collect()`). The
  track brief kept `conftest.py` out of scope, and the worker flagged the stale comment. Proposed
  fix: in the merge or records step, reword only the comment (the registries now let a dropped KV
  go, I73, and the per-file clear only resets them between files), leaving the fixture's code
  unchanged.
* **Tests run.** All backend, with the shared interpreter and the proxy and AWS variables unset. The
  new file `tests/test_kv_store_registries.py`: at the head 16 passed, also with the repository's
  own addopts, each test function alone (4 passed each) and in reverse function order; on the base
  (a scratch copy of `e0dcc478` with the new file) 12 failed and 4 passed, 4 assertion failures that
  the KV is gone and 8 `TypeError` ("cannot create weak reference to 'int' object"). Mutations in
  scratch copies of the head, 4 failed each: the lookup guard removed (the new-KV-on-a-dead-id test
  fails); the `_forget` guard removed (the finalizer test fails); the store attribute removed (the
  same-live-KV test fails); the store kept as the registry value, the ruling as written (the
  dropped-KV test fails); the finalize removed (the dropped-KV test fails). Its own probes on base
  and head copies: a plain KV drop, `EsKVStore` and `SqlKVStore` over SQLite, collected at the head
  and alive on the base; a whole AppState with Demo on and off, three times, the state, KV,
  DemoStack and Demo KV collected at the head and the KVs alive on the base; Demo on and off, and
  with a reset, the Demo KVs collected at the head and alive on the base, held by all four
  registries; id reuse, 153 to 199 of 200 reuses per registry, 0 wrong stores; the Demo KV collected
  right after Demo off, 0 of 4 still alive at the head. Wider runs and checks: 114 test files at the
  head, 4,051 passed, 9 skipped, 0 failed (every file that imports or calls the four stores or their
  accessors, uses `hunt_run_support`, or turns Demo off or resets it, plus `test_source_key_posture`
  and `test_conftest_heap_freeze`); the ruff fatal set over `backend/app`, `backend/tests`, the
  updater and scripts clean; a full ruff run on the changed files, 22 findings, all on lines that
  predate the change, and the new test file clean; the spine diff against `dfbcd6bf` empty; the dash
  check on the diff and the commit messages clean; AS-BUILT prose lines within 100 characters; no
  Console change, so the entry bytes are unchanged; `git status` clean and the scratch copies
  removed.

**KV store registries, final verifier** (head `bd56ef7f`, the round-two commit `bd56ef7f`): I73
**fixed**; no new problem.

* **I73.** The diff `e0dcc478..bd56ef7f` holds only the four `_STORES` registries and `*_store_for`,
  the new test file and FIX AS-BUILT section 16. Each registry is now `{id(kv): (a weak reference to
  the KV, a weak reference to its store)}`. A `weakref.finalize` on the KV removes only the entry it
  registered, and a lookup checks the entry still names this KV. The KV keeps its store in an
  attribute, so KV and store form one cycle the collector frees. This differs from the ruling's
  literal pattern (the store as a strong value), but that pattern cannot work: with it in place the
  dropped-KV test fails 4 of 4, because the KV stays alive. The ruling's claim that
  `source_posture.py` uses a finalize is wrong; the record says so. The new tests: 16 passed in 3 of
  3 runs at the head, also with the repository's addopts; on the base 12 failed and 4 passed (4 KV
  still alive, 8 `TypeError`). Each mechanism is pinned by its own 4 failures when removed alone:
  the lookup guard, the finalize guard, the finalize call, the KV attribute, the strong value; the
  tests are not hollow. Its own probes on real stores: a SQLite and an ES KV go at the head and stay
  on the base; a whole AppState goes at the head once a second AppState takes the process-wide read
  limiter, while on the base its KV stays, held by the registries; Demo off three times and reset
  three times, all Demo KVs collected within 0.8 s at the head with the registries empty, while the
  base kept 3 of 3, with entries 3, 3, 3, 3 and 3, 3, 4, 4; natural id reuse, 250 to 294 of 300 per
  registry, never crossed; with finalizers detached to force stale entries, 43 reuses, and the guard
  held every time; a thread race, an existing race that gives a few extra stores in 300 trials at 8
  threads, on base and head alike; no await between lookup and insert, so async safety is unchanged.
  The callers: 151 files, 5,951 passed.
* **Tests run.** All with the shared interpreter and the proxy and AWS variables unset.
  `tests/test_kv_store_registries.py` at the head: 16 passed, 3 runs out of 3 (`-o addopts=""`), and
  with the repository addopts 16 passed, exit 0. The base `e0dcc478` (a scratch archive with the new
  test file added): 12 failed, 4 passed (4 `AssertionError` on the KV still alive, 8 `TypeError`).
  Mutations in a scratch copy of the head, each restored afterwards: the lookup guard removed, 4
  failed; the finalize guard removed, 4 failed; the finalize call removed, 4 failed; the KV
  attribute removed, 4 failed; the registry holding the store strongly (the literal ruling), 4
  failed. Its own probes against real stores and AppState, head against base: a SQLite KV and an ES
  KV dropped; a whole AppState dropped; the seeded Demo off three times and reset three times, with
  holder chains; natural id reuse, 300 per registry; forced stale entries with finalizers detached,
  60 per registry; 8-thread contention, 300 trials per registry. Every test file that uses these
  stores (151 files: a grep for the four modules, the `*_store_for` functions, the store classes and
  the state accessors, plus the Demo on, off and reset files, `test_demo*`, `test_hunt*`,
  `test_source_test*`, `test_source_insights*`, `test_chat_starter*`, `test_chat_feedback*`, the
  `hunt_run_support` users, `test_source_key_posture` and `test_conftest_heap_freeze`), in two
  shards: 2,478 passed and 2 skipped, and 3,473 passed and 8 skipped, so 5,951 passed, 10 skipped, 0
  failed. The ruff fatal set over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and
  `scripts`: all checks passed. The spine diff against `dfbcd6bf` empty; the dash check over the
  diff and the three commit messages 0; no file outside scope, no webui change (entry bytes
  unchanged), and commit identity and trailers correct. `git status` clean at `bd56ef7f` and the
  scratch tree copies removed.

**Documentation, first verifier** (`r21/p8-docs`, base `e0dcc478`, head `b0b75f89`, commits
`556b8580`, `16f8ff59`, `c8f05e7d`, `13641967` and `b0b75f89`): I74 **fixed**, I75 **fixed**, I76
**fixed**, I77 **fixed**; four new minor problems, NP-DOCS-V5-1 to NP-DOCS-V5-4.

* **I74.** The verifier read the code: `_state_store_probe` answers `PostgresStateStore` or
  `SQLiteStateStore` on the SQL backends (the name is fixed even when the probe fails), otherwise
  `type(state.es).__name__`. `_build_es_client` builds `RealESClient` only with `es_store_enabled`
  and a key, else `InMemoryESClient`. `Secrets.state_backend` defaults to `elasticsearch`. Nothing
  swaps `state.es` when a cluster cannot be reached: `_bootstrap_state_backend` only logs. So every
  new sentence holds: A1, A3, the section C note, the USAGE note, and the TROUBLESHOOTING note and
  RUNBOOK row with "the default when STATE_BACKEND is not set". Section C's How to confirm
  (`store_type:RealESClient`) matches. On its own backend (a copy of the head, seeded Demo, no
  `STATE_BACKEND`, no key) `/api/health` read `store_type` `InMemoryESClient`, `es_connected` true
  and `state_backend` `elasticsearch`, as the pages now say. Fail before: in a scratch copy it put
  back each old hunk on its own; TROUBLESHOOTING A1, A3 and the section C note, and the USAGE health
  note, each fail `test_every_health_page_says_store_type_names_the_state_store`, and all pass when
  restored. A grep of every `.md` outside the research folder finds no remaining "log-surface" or
  "never names STATE_BACKEND" wording; `DEPLOY.md` and the install pages already agree. Left:
  `docs/RUNBOOK.md` section 6 still says an unreachable state store is "degraded to in-memory"
  (NP-DOCS-V5-2).
* **I75.** `setup_status` reads `es_connected` from `state.es.ping()`, and `InMemoryESClient.ping`
  returns True. The same response carries `es_required_for_state` (`state_backend == elasticsearch`)
  and `es_connection_role` (`owned_state_and_log_source` or `log_source_only`). The field names and
  values in the RUNBOOK row, the TROUBLESHOOTING note and the USAGE comment are correct, no API
  field changed, and the clause is true. On its seeded Demo with no key, `/api/setup/status`
  answered `es_connected` true, `es_connection_role` `owned_state_and_log_source` and
  `es_required_for_state` true. Fail before: with each of the three old texts restored on its own,
  `test_the_health_pages_say_setup_status_reads_true_without_a_key` fails, and it passes when
  restored. The test also builds a keyless SQLite AppState and checks the stand-in and the three
  fields, so it is not only a text pin.
* **I76.** The new `_READ_VERB` catches pulls, pulled and pulling, pull after we, it, they, can or
  will, pull from, fetch in its forms outside backticks and not after a or the, and supported
  outside backticks and not after not, not yet, never or longer. Fail before: the old guard passes
  all ten new shape claims, the verifier's six included, both in the verifier's probe and when it
  swapped the old `_READ_VERB` and `_NOT_READ` back into the head test; the shape test then fails at
  "Agentic SOC pulls alerts from OpenSearch and the Wazuh indexer." The verifier's two true
  sentences pass. The scan covers 99 pages and flags 0, which the verifier confirmed by importing
  the guard itself, so nothing was excluded. Its own sentences: 23 of 30 false claims flagged. It
  misses "Connect OpenSearch to pull its alerts.", "Connect OpenSearch and pull its alerts.", "You
  pull alerts from OpenSearch." and "Analysts pull OpenSearch alerts into cases.". It also passes
  "OpenSearch is supported, unlike Splunk which is not supported.", because the denial check reads
  the whole sentence. Two true sentences are flagged: "OpenSearch sources are never fetched." and
  "Only Elasticsearch is supported; OpenSearch and the Wazuh indexer are registered.". These are
  heuristic edges beyond what the ruling named (NP-DOCS-V5-3); the ruling's verbs and sentences are
  all covered.
* **I77.** The verifier's registry count: `BUILTIN_PROVIDERS` holds 38 classes with 38 unique names
  in 36 provider files; 10 are keyless, 6 on by default (`shodan_internetdb`, `ipinfo`, `rdap`,
  `circl_hashlookup`, `dshield`, `onionoo`) and 4 off (`spamhaus`, `cymru_mhr`, `robtex`, `crt_sh`).
  `SECURITY.md` now says 38 in the diagram and in the egress paragraph and names the six. The
  diagram's content rows 61 to 64 all measure 89 characters; the 88-character border rows were
  already short (they predate the track). With either SECURITY hunk restored, the extended I54 guard
  fails. Manifests: each restored OpenSearch hunk (description, index pattern help, time field help)
  and the Wazuh description fail
  `test_unreadable_connector_descriptions_say_what_read_support_says`. `read_support`, the
  capabilities and the fields are unchanged. No backend test, generated type or knowledge input pins
  the old text. A grep finds the old phrases only in `elastic.py` and `base.py`, which are true for
  Elasticsearch. The Console test fixture follows the new wording; Vitest passes 2,094 of 2,094 in
  198 files. In the browser, on its own seeded Demo, Browse connectors: the OpenSearch and Wazuh
  cards show the new first sentence in full, with no clamp cut (`scrollHeight` equals
  `clientHeight`), beside "Not read by this backend yet". The detail views show the full new text,
  repeating the first sentence (a recorded residual). `deploy/` is untouched. Only test file
  structure and record width issues remain (NP-DOCS-V5-1, NP-DOCS-V5-4).
* **NP-DOCS-V5-1** (minor, `backend/tests/test_round21_kgd_manifests.py`). The new test was inserted
  inside the body of `test_unreadable_connectors_say_so`, so that test's last assertion, the
  OpenSearch `docs_url` pin, now runs at the end of
  `test_unreadable_connector_descriptions_say_what_read_support_says`. Evidence: at base `e0dcc478`
  the `docs_url` assertion is the last line of `test_unreadable_connectors_say_so`; at the head the
  new `OLD_READ_CLAIMS` constant and the new test's `def` sit between the `wazuh_url` assertion and
  the `docs_url` assertion, and the diff hunk shows the `docs_url` lines as context after the new
  test. The assertion still runs, but under a test whose name and docstring are about descriptions.
  Proposed fix: move the `docs_url` assertion back to the end of
  `test_unreadable_connectors_say_so`, so each test asserts what its name says.
* **NP-DOCS-V5-2** (minor, `docs/RUNBOOK.md`). The section 6 row "State store unreachable" still
  says "Data is not durable while degraded to in-memory", the same false fallback this track removed
  from TROUBLESHOOTING section C, and the row points readers to that section. Evidence:
  `docs/RUNBOOK.md` line 339. In the code, `_build_es_client` uses `InMemoryESClient` only with no
  key, `es_store_enabled` off or a client that cannot be built; `_bootstrap_state_backend` and the
  SQL probe never swap to in-memory when a store cannot be reached. TROUBLESHOOTING section C now
  says "A configured cluster that cannot be reached does not fall back". The worker's residuals name
  `COMPATIBILITY.md` and the `config.py` comment, but not this row in a page the track edited.
  Proposed fix: say that an unreachable store fails its readiness probe (`status` degraded,
  `state_store_connected` false) and does not fall back, keep the pointer to TROUBLESHOOTING
  sections A and C, and extend the I74 health docs test to read this row.
* **NP-DOCS-V5-3** (minor, `backend/tests/test_round21_help_center_docs.py`). The widened read-claim
  guard still misses some verb forms of pull, and its sentence-wide denial lets a false "supported"
  pass; it also flags two true sentences. Evidence: the verifier's probe of `_read_claims` at the
  head. These pass unflagged: "Connect OpenSearch to pull its alerts.", "Connect OpenSearch and pull
  its alerts.", "You pull alerts from OpenSearch.", "Analysts pull OpenSearch alerts into cases.",
  and "OpenSearch is supported, unlike Splunk which is not supported."; the last passes because
  `_NOT_READ` matches "not supported" anywhere in the sentence. These two true sentences are
  flagged: "OpenSearch sources are never fetched." and "Only Elasticsearch is supported; OpenSearch
  and the Wazuh indexer are registered.". No scanned page uses any of these forms today: the scan
  flags 0 of 99 pages. Proposed fix: add "to pull" when not followed by sources, connectors or
  group, and pull after you, and or then; add "never (pulled|fetched)" to `_NOT_READ`; consider
  applying the denial per clause rather than per sentence; add these sentences to the shape test
  both ways, or record the residual.
* **NP-DOCS-V5-4** (minor, `docs/research/2026-12-round21/FIX/AS-BUILT.md`). One prose line added in
  section 17 is 108 characters, over the file's 100-character width, while the worker's report says
  no added AS-BUILT line is over 100. Evidence: in the "Seen and left" paragraph of section 17, the
  line beginning "house rules keep out of new lines. `docs/USAGE.md` section 32 still counts "39
  auto-discovered `routes_*.py`" is 108 characters, measured over the added lines of `git diff
  e0dcc478 HEAD`, with table rows excluded. Proposed fix: rewrap the paragraph to 100 characters.
* **Tests run.** In the worktree at `b0b75f89` (base `e0dcc478`), clean before and after. Backend,
  with the shared interpreter and the proxy and AWS variables unset:
  `test_round21_help_center_docs.py` and `test_round21_kgd_manifests.py`, 46 passed; 18 docs,
  version, connector and knowledge files, `test_app_knowledge` included, 577 passed; the 66 test
  files that name a changed page or connector, 3,148 passed. Fail before, in a scratch copy of the
  head with each old hunk put back on its own: TROUBLESHOOTING, 4 of 4 hunks fail the I74 or I75
  test; USAGE, 2 of 2 fail; RUNBOOK, 1 of 1 fails; SECURITY, 2 of 2 fail the I54 and I77 guard;
  `opensearch.py`, 3 of 3 text hunks fail the KGD test; `wazuh.py`, 1 of 1 fails the KGD test; the
  old `_READ_VERB` and `_NOT_READ` swapped into the head shape test fail at the first verifier
  sentence. A guard probe of 30 false and 16 true sentences of its own, old guard against new; the
  scan covers 99 pages and flags 0. Console: Vitest over `src/soc/components/__tests__` and
  `src/soc/sources/browse`, 198 files, 2,094 passed; `tsc --noEmit` clean and eslint clean on the
  changed test file. Checks: `check_docs.py` passed (103 pages); `check_version.py` consistent;
  `build_app_knowledge.py --check` current, 1,610 chunks; the ruff fatal selection clean; the spine
  diff against `dfbcd6bf` 0 lines; the dash check over the diff and the commit messages 0; commit
  identity and trailers correct. Browser and API, on its own backend run from a copy of the head
  with the seeded Demo, and the Vite dev server: `/api/health` `store_type` `InMemoryESClient` and
  `es_connected` true; `/api/setup/status` `es_connected` true and role
  `owned_state_and_log_source`; Browse connectors shows the new OpenSearch and Wazuh card sentences
  unclamped, and the detail views show the full text. Clean-up: both process groups stopped, the
  scratch copies removed, and the `.docs-venv` the knowledge check created removed.

**Documentation, final verifier** (head `a967031f`, the round-two commits `89d89a35`, `39130a23`,
`4e92793b` and `a967031f`): I74 **fixed**, I75 **fixed**, I76 **partly**, I77 **fixed**; four new
minor problems, NP-DOCS-V6-1 to NP-DOCS-V6-4.

* **I74.** The verifier read `_state_store_probe` and `health` in `routes.py` and `_build_es_client`
  in `state.py`. The SQL backends answer `PostgresStateStore` or `SQLiteStateStore` whatever the
  probe says. Otherwise the answer is `type(state.es).__name__`: `RealESClient` when
  `es_store_enabled` is on and a key is set, `InMemoryESClient` when there is no key, the switch is
  off or the client cannot be built. `STATE_BACKEND` defaults to `elasticsearch`. The stand-in's
  `ping_state` and `write_state_probe` succeed, so it reads ok and true; a keyed cluster that cannot
  be reached keeps `RealESClient` and reads false. Every new sentence in TROUBLESHOOTING A1, A3, the
  section C note and the USAGE health note says this. Section C's How to confirm also holds:
  `store_type` `RealESClient`, and the five indices are the three contract indices plus config and
  cursor. In a scratch copy it put each old hunk back on its own: TROUBLESHOOTING hunks 1 to 3, the
  USAGE hunk and RUNBOOK hunk 1 each fail
  `test_every_health_page_says_store_type_names_the_state_store`, and all pass at the head. A grep
  of the docs finds no remaining claim that `store_type` is the log-surface client. One leftover:
  the RUNBOOK State store unreachable row (NP-DOCS-V5-2) says flatly that nothing falls back, which
  is untrue for a client that cannot be built, which the row itself tells the reader to check
  (NP-DOCS-V6-1).
* **I75.** `setup_status` sets `es_connected` from `state.es.ping()`, and `InMemoryESClient.ping`
  returns True. The same response carries `es_required_for_state` (`state_backend == elasticsearch`)
  and `es_connection_role` (`owned_state_and_log_source` or `log_source_only`), matching the names
  the pages use. The RUNBOOK row, the TROUBLESHOOTING note and the USAGE setup status comment add
  the keyless-true clause and describe the two fields accurately: the fields say what the connection
  is for, and Test connection is the real check. That is more exact than the ruling's wording, and
  no API field changed. `test_the_health_pages_say_setup_status_reads_true_without_a_key` starts an
  AppState on SQLite with no key and gets `es_connected` true, role `log_source_only` and required
  false. Putting back the old RUNBOOK hunk 0, the old TROUBLESHOOTING hunk 0 or the old USAGE hunk
  each fails the test. Only those three pages mention setup status `es_connected`.
* **I76.** The verifier loaded the guard from the base, from `b0b75f89` and from the head and ran
  sentences against each. The ruling's six sentences: the base misses all six, the head catches all
  six; its two true sentences pass on both. The round-two set of 18 sentences: the round-one guard
  gets 13 wrong, the head none, matching the worker. The scan reads 99 pages and flags none; no
  exclusion was added and no assertion removed. Testing both ways found two gaps. First, V5-3's
  broad denials ("never read", "only Elasticsearch is X", "Elasticsearch is the only") count when
  the clause names no source, so an unrelated denial clause now clears a real claim: "The Wazuh
  indexer is polled on a durable cursor, and its secrets are never read back." is caught at the base
  and in round one, and missed at the head, and two more shapes regressed the same way
  (NP-DOCS-V6-2). Second, common denials of the very verbs added are flagged: "This backend does not
  pull from OpenSearch yet.", "does not fetch", "isn't read", "is not polled yet", "No data is
  pulled from" (NP-DOCS-V6-3). No scanned page uses either shape today, and a monkeypatch shows no
  page is cleared only by the new denials.
* **I77.** The verifier's own count: `BUILTIN_PROVIDERS` and the registry manifests are both 38, in
  36 provider files, with `abusech` holding 3 classes; six keyless providers are on by default
  (`shodan_internetdb`, `ipinfo`, `rdap`, `circl_hashlookup`, `dshield`, `onionoo`) and four keyless
  ones are off, so `SECURITY.md`'s paragraph is right. The diagram rows around the count are 89
  characters before and after, and the width check reads them. Putting back either SECURITY hunk
  fails the registry guard. Putting back any `opensearch.py` or `wazuh.py` hunk fails
  `test_unreadable_connector_descriptions_say_what_read_support_says`, and changing `docs_url` fails
  `test_unreadable_connectors_say_so` again (V5-1 confirmed). No other test, generated type or
  corpus input pins the old text, and the Console does not show capabilities. On its own seeded
  Demo, in Browse connectors, the OpenSearch card reads "The OpenSearch connector is registered and
  a source can be saved, but this backend cannot read OpenSearch yet." beside "Not read by this
  backend yet"; the Wazuh card drops its parenthetical correctly and the detail shows the full text.
  The frozen Compose comment is untouched. Stale counts remain elsewhere (NP-DOCS-V6-4).
* **NP-DOCS-V6-1** (minor, `docs/RUNBOOK.md`). The section 6 State store unreachable row says "The
  backend does not fall back to an in-memory store". On the Elasticsearch backend, a client that
  cannot be built does fall back, health reads ok, and the row's own first step is to check the
  certificate. Evidence: `_build_es_client` catches a `RealESClient` constructor failure and returns
  `InMemoryESClient`. With an Elasticsearch URL, both keys and `es_ca_cert` set to a path that does
  not exist, it logs "Could not build real ES client (ca_certs parameter is not a path); using
  in-memory store". `_state_store_probe` then answers `(True, 'InMemoryESClient')`, so `GET
  /api/health` reads `status` ok, not degraded. TROUBLESHOOTING section C names this case; the
  RUNBOOK row denies it. Proposed fix: say that a store that cannot be reached does not fall back,
  but that a missing key, `es_store_enabled` off, or a client that cannot be built (for example a CA
  certificate path that does not exist) runs on the in-memory store, with `status` ok and
  `store_type` `InMemoryESClient`, and have the health docs test read that clause.
* **NP-DOCS-V6-2** (minor, `backend/tests/test_round21_help_center_docs.py`). V5-3's broader
  `_NOT_READ` ("never read", "only Elasticsearch is read or supported", "Elasticsearch is the only")
  plus the clause rule let a denial about something that is not a source clear a real read claim in
  the same sentence, so claims the base guard caught are now missed. Evidence, `_read_claims` at
  base `e0dcc478`, round one `b0b75f89` and head `a967031f`: "The Wazuh indexer is polled on a
  durable cursor, and its secrets are never read back." caught, caught, missed; "OpenSearch is
  supported, and only Elasticsearch is read by the router." caught, caught, missed; "OpenSearch
  alerts are pulled each minute, and Elasticsearch is the only source with a template." (the base
  had no pull verb), caught, missed. No scanned page is affected today. Proposed fix: count a broad
  denial only when its clause names a not-yet connector or refers back to one (it, them, neither,
  the source), or contrasts Elasticsearch with one, and add the three sentences to the shape test's
  claims.
* **NP-DOCS-V6-3** (minor, `backend/tests/test_round21_help_center_docs.py`). The denial set does
  not cover the natural denials of the verbs the guard reads, so true sentences are flagged.
  Evidence: at the head each of these returns a claim: "This backend does not pull from OpenSearch
  yet.", "This backend does not fetch events from OpenSearch yet.", "OpenSearch isn't read yet.",
  "The Wazuh indexer is not polled yet.", "No data is pulled from OpenSearch or the Wazuh indexer
  yet.", "Wazuh indexer sources can be saved, but nothing is pulled from them yet.", "OpenSearch and
  the Wazuh indexer are registered, and neither is read by this backend yet.", "Only Elasticsearch
  is read today; an OpenSearch source reads no data." (the manifest's own phrase). `_NOT_READ` has
  "never polled" but not "not polled", and "not pulled" but not "does not pull". These fail loudly,
  but ruling I76 asked that true sentences not be flagged. Proposed fix: add "not (yet )?polled",
  "does not (pull|fetch|poll|read)", "n't (read|pulled|fetched|polled)", "(nothing|no data|no
  events?) (is|are) (pulled|fetched|read|polled)", "neither is read" and "reads no data" as denials,
  and add these sentences to the shape test's passes.
* **NP-DOCS-V6-4** (minor, `docs/TROUBLESHOOTING.md`). Stale enrichment provider counts remain after
  I77, and the registry guard reads only `compatibility.md` and `SECURITY.md`. Evidence: in this
  track's page, `docs/TROUBLESHOOTING.md` line 478 says "Enrichment (19 registered providers ..."
  with the keyless list given as three, and line 498 says "the full 19-provider list". Outside
  scope: `COMPATIBILITY.md` line 156 says "19 registered providers across 17 files", and the Help
  Center page `docs/intelligence/enrichment.md` line 22 says "v0.1 registers 19 provider adapters".
  The registry holds 38. All of these predate this track. Proposed fix: correct TROUBLESHOOTING to
  38 (and the six keyless providers on by default) and extend the I54 and I77 registry guard to read
  it, and rule on `COMPATIBILITY.md` and `docs/intelligence/enrichment.md`, which are outside this
  track's files.
* **Tests run.** All runs with the shared interpreter and the proxy and AWS variables unset. Backend
  at the head: `test_round21_help_center_docs.py` and `test_round21_kgd_manifests.py`, 46 passed;
  the docs, version and connector set plus `test_app_knowledge` (18 files), 577 passed; every
  backend test file naming RUNBOOK, TROUBLESHOOTING, USAGE, SECURITY, opensearch, wazuh or
  `BUILTIN_PROVIDERS` (69 files), 3,211 passed. Fail before, in a scratch copy of the head,
  reverting one diff hunk at a time: every doc hunk fails its guard (TROUBLESHOOTING 4, USAGE 1,
  RUNBOOK 2, SECURITY 2); every manifest hunk fails its guard (`opensearch.py` 3, `wazuh.py` 1); a
  changed `docs_url` fails `test_unreadable_connectors_say_so`. Guard comparisons, loading the guard
  from base `e0dcc478`, round one `b0b75f89` and the head: ruling I76's six claims, 0 of 6 caught at
  the base and 6 of 6 at the head, its two true sentences ok on both; round two's 18 sentences, 13
  wrong in round one and 0 at the head; the scan, 99 pages and 0 flagged, and with the new denials
  removed still 0 flagged; its own sentences, 24 claims (19 caught, 5 missed with verbs outside the
  ruling) and 21 true sentences (12 ok, 9 flagged), plus 6 regression probes. Console: Vitest over
  the `ConnectorPicker` files, `sources/browse` and `keyguides`, 6 files, 50 passed; eslint on the
  changed test clean; `tsc --noEmit` clean. Browser: its own seeded Demo started from the scratch
  copy, Browse connectors checked for OpenSearch and Wazuh (card and detail), then stopped by its
  process group. Checks: `check_docs` 103 pages; `check_version` consistent (0.2.2, docs 0.2); the
  ruff fatal selection clean; the spine diff against `dfbcd6bf` 0 lines; dashes, 0 in the diff from
  `e0dcc478` and 0 in the commit messages; AS-BUILT section 17, no prose line over 100; commit
  identity and both trailers correct on all 9 commits. The worktree was left clean: the caches it
  created removed, the scratch copies deleted, and `git status` empty.

### 20.4 The workers' rounds

The track summary's account of each worker's rounds, as it arrived, in plain prose; the commits are
in section 20.2.

**Sources list, second round** (head `cb645884`, on the round-one head `148a322b`). The verifier had
marked I72 fixed, so the round-one Make primary wait was left as it was.

* **NP-SRC-P8-V1-1.** The worker agrees with the verifier for a Make primary on another row: it
  refuses no save in that window, because a syslog source is never primary (the route stores
  `is_primary` only for a pull source that is not a receiver). A new guard case, "sends Make primary
  on another row at once while a bulk Turn on checks a syslog port, and refuses neither save",
  passes on `e0dcc478`, on `148a322b` and at the head; there was no behaviour to change, so it has
  no fail-before, and in the browser with both files Make primary on Lake ES during the held port
  check had every save answer 200. The window was real for the same row: `canBePrimary` reads the
  row's own `ingest_mode` and the route accepts any ingest mode on a save, so a receiver that a
  client outside the Console stored with ingest mode pull is offered Make primary; if that Make
  primary was confirmed during the port check and was still saving when the check ended, the bulk's
  save went out on the old revision and the Make primary was refused with "Edge syslog was not made
  the primary source. Someone changed this source after the list loaded, so nothing was saved...".
  The fix in `bulkSetEnabled` puts the bulk's wait after the port check, right before the save, so
  nothing can start between the wait and the save; the residual is closed in code rather than
  reworded, and the AS-BUILT residual sentence is replaced by a pointer to the second-round note.
  The new case "waits for a Make primary of the same syslog row still saving after its port check"
  fails on `148a322b` ("expected length 1 but got 2"; in a scratch copy and in the browser its Make
  primary answered 409 with the notice that blames someone else) and passes at the head (both saves
  200, and the only warning the true "Only a pull source can be the primary source."). The test
  server now applies the route's receiver rule, and a syslog port check can be held through a
  wrapped `enableConflict` on the draft module, which is the real function by default.
* **NP-SRC-P8-W2-1** (found by the worker while checking the above; a regression from I72's wait).
  With the primary's switch save in flight, a bulk action reaches a row and waits on `Promise.all`
  for that save, and Make primary on that row is confirmed and waits for the same save. When the
  save lands, Make primary is sent first, because a direct await settles one step before
  `Promise.all`; the bulk then resumed without looking again and built the row on the old revision.
  With Prod ES's switch save held, a bulk Turn off of Quiet ES and Make primary on Quiet ES: on
  `148a322b` the bulk's save got 409 with "0 turned off, 1 not. Quiet ES changed after the list
  loaded, so nothing was saved for it."; with the bulk on Prod ES instead, its save went out with
  `is_primary` true on the switch's revision and also got 409. The fix: after each wait, the bulk
  looks at the list's saves in flight again until none is left. Two new cases (the bulk on the row
  made primary, and on the source that row demotes) both fail on `148a322b`, both fail with a single
  `Promise.all` after the port check and no second look (2 failed, 21 passed), and both pass at the
  head.
* **The file and the browser.** `Sources.source-revisions.round21.test.tsx`: `e0dcc478`, 7 failed
  (the 4 I72 cases and the 3 new ones) and 16 passed; `148a322b`, 3 failed and 20 passed; the head,
  23 passed. Browser, on the worker's own seeded Demo with Demo Mode off, three pull sources and an
  Edge syslog receiver created through the API, Playwright holding the first save, or the draft
  chunk's first load and the Make primary save: with the `148a322b` file the switch case answered
  200, 200 and 409, the demoted variant 409 with `is_primary` true, and the same-row case Make
  primary 409; at the head everything 200 with no warning except the receiver's true one; the
  round-one cases (the bulk, the switch, two rows, and Lake ES with Quiet ES, where Make primary is
  still not held behind Lake ES's save) behave as before.
* **Pages and records.** `docs/sources/index.md` and `docs/USAGE.md` say a bulk action waits for the
  saves in flight right before each save, and for any that start while it waits, so a Make primary
  on a row it is about to save is not refused. In `SRC/AS-BUILT.md` the I72 residual is fixed and a
  new "I72, second round" note is added.
* **Entry bytes**, stamped as CI builds (`TLSOC_VERSION` 0.2.2, channel `testing`, a 40-character
  SHA, an ISO date, the same stamp both times): 310,547 B with the `148a322b` `Sources.tsx` and at
  the head, 286 chunks and 4 preloads both times; the Sources chunk grows from 32,215 B to 32,286 B;
  `webui/dist` removed.
* **Tests.** Console: `npx tsc --noEmit` clean, run twice; eslint `--max-warnings 0` on
  `Sources.tsx` and the test file clean; `Sources.source-revisions.round21` 23 passed at the head
  (with `e0dcc478`'s `Sources.tsx` 7 failed and 16 passed, with `148a322b`'s 3 failed and 20 passed,
  with a single wait after the port check and no second look 2 failed and 21 passed); the track
  suites (`pages/__tests__/Sources*`, `Wizard*` and `src/soc/sources/**`, 39 files), 454 passed with
  no act warnings and no stderr; `bundle-first-paint` with `REQUIRE_DIST_BUILD=1`, 43 of 43 on the
  stamped head build. Backend (no backend change; proxy and AWS variables unset): the 14 test files
  that read `USAGE.md` or the sources pages, `test_app_knowledge` among them, 643 passed; ruff
  `E9,F63,F7,F82` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts`
  clean. Docs: `check_docs` 103 pages; `build_app_knowledge --check` stale only for
  `sources/index#the-sources-page:4` (changed), expected from the page edit and not regenerated or
  committed. Hygiene: the spine diff against `dfbcd6bf` empty; the dash check over the diff from
  `e0dcc478` and over all commit messages empty; no added Markdown line over 100 characters; no
  local addresses, paths or the retired word in the added lines; the Claude identity and both
  trailers on all three commits; the Demo stopped by its process group, and the venv symlink, probe
  copies, `.docs-venv`, `webui/public/docs`, ruff caches and `__pycache__` removed; the worktree
  clean.
* **Left undone.** Nothing in scope. NP-SRC-P8-W2-1 is a problem the worker found itself, which no
  verifier had confirmed when it reported; the fix is one loop in `bulkSetEnabled`, inside I72's
  scope as a regression of I72's own wait (the final verifier then confirmed it, section 20.3). The
  worker went further than the verifier asked on NP-SRC-P8-V1-1, which suggested only a records fix,
  because the same-row form refused a real save; the other-row reading holds and is guarded by a
  test that passes on every version, so it has no fail-before. Kept as before: the primary source's
  Enabled switch turned while a Make primary on another row is in flight is still built on the
  list's reading and is refused (never written over) if it lands after; the switch does not wait.
  Also kept: `canBePrimary` offers Make primary on a receiver stored with ingest mode pull, and the
  server answers 200 without making it primary (`is_primary` false), so the Console warns "Only a
  pull source can be the primary source."; narrowing `canBePrimary` to the server's receiver rule
  would mean editing `sources-primary.ts`, outside the track's scope. The knowledge corpus is stale
  for one `sources/index` chunk, which the merge step regenerates. The CHANGELOG, ROADMAP and INT
  records are REC's (I78).

**Sources list, first round** (head `148a322b`, base `e0dcc478`).

* **The change** (`webui/src/soc/pages/Sources.tsx`). A new ref, `primaryInFlight`, sits beside
  `inFlight`; `upsert` adds a save's settled promise to it when the save's body has `is_primary`
  true, and removes it in its `finally`. `setPrimary` loops until nothing is left to wait for: it
  waits for the row's own save in flight (as I56 already did) and for every save in
  `primaryInFlight`, each promise awaited directly. The body is built on the source the row's own
  save returned, then on `latest()`, so when the demoted source's record is chained it starts from
  the revision the primary's save stored. A save it waited for that fails settles on the row's last
  known source; Make primary is still sent, and the failed save keeps its own notice.
* **The deviation from the ruling's wording.** The ruling says to wait for every save of the list;
  the worker did not, because that breaks three existing tests. A wait for every save in flight was
  tried first, and three NP-SRC-P7-V1-1 cases then failed ("builds the bulk save of a row on the
  Make primary the viewer saved before the bulk reached it", "... demoted on the demoted revision"
  and "waits for a Make primary still saving before the bulk saves that row"): Make primary would be
  held behind a bulk save of an unrelated row that is not primary, which changes list behaviour that
  "Nothing else on the list changes" forbids and breaks the instruction to keep every existing test
  passing. A save of a row that is neither the target row nor primary can neither refuse Make
  primary nor be refused by it, because the server only demotes primary sources, so the wait covers
  every save that can interact: the row's own save, the current primary's switch or bulk save (the
  case the ruling names), and another Make primary still in flight. Mutation: replacing the direct
  awaits with `Promise.all` fails two cases (one existing V1-1 case and the new bulk-next-row case),
  because `Promise.all` settles one microtask after the bulk's own continuation, so the bulk's next
  save and Make primary go out together.
* **Tests.** Five new cases in `Sources.source-revisions.round21.test.tsx`, and the test server's
  `holdNextSave` can now fail the save it holds: (1) the verifier's bulk steps, a bulk Turn off of
  Prod ES held and Make primary on Quiet ES; (2) Prod ES's Enabled switch save held and Make primary
  on Quiet ES; (3) a bulk of Prod ES and Quiet ES with Make primary on Quiet ES while Prod ES's save
  is held; (4) the primary's held switch save failing; (5) the row's own held bulk save failing.
  With `e0dcc478`'s `Sources.tsx`, 4 failed and 15 passed: cases 1 to 4 fail on "expected length 1
  but got 2", Make primary being sent at once; a scratch copy without that assertion showed the
  verifier's outcome, the bulk notice "0 turned off, 1 not. Prod ES changed after the list loaded,
  so nothing was saved for it." with Prod ES still on, and the list's refusal sentence for the
  switch case. Case 5 also passes on the base (I56 already settles a failed save on the list's
  reading) and is kept as a guard. At the head, 19 of 19.
* **Browser.** The worker's own seeded Demo, Demo Mode off, three Elasticsearch pull sources created
  through the API, Playwright holding the first `POST`. At the head: the bulk case, one save while
  held, then 200 and 200, the toasts "1 source turned off" and "Quiet ES is now the primary source",
  and at the end Quiet ES primary and Prod ES off and not primary; the switch case the same, with
  "Prod ES turned off"; a Prod ES plus Quiet ES bulk, 3 saves, all 200, "2 sources turned off"; a
  Lake ES plus Quiet ES bulk, Make primary not held behind Lake ES's save, as before. With the base
  file the bulk and switch cases sent both saves while the first was held, the held save got 409
  with the blaming notices, and Prod ES stayed on.
* **Docs and records.** `docs/sources/index.md` and `docs/USAGE.md` say that a Make primary
  confirmed while the primary source it replaces is saving waits for that save, and that a failed
  save keeps its own notice while the row is still made primary. A note "I72 (2026-12-27)" is
  appended to `SRC/AS-BUILT.md`.
* **Entry chunk**, stamped as CI builds it, the same stamp both times: 310,547 B at base and at the
  head, 286 chunks, 4 preloads; the Sources chunk from 32,054 B to 32,215 B; `bundle-first-paint` 43
  of 43 with `REQUIRE_DIST_BUILD=1`; `webui/dist` removed.
* **Tests run.** Console: `npx tsc --noEmit` clean; eslint on the 2 changed files clean;
  `Sources.source-revisions.round21` 19 passed at the head, and 4 failed and 15 passed with the base
  `Sources.tsx`; the wait-for-every-save variant 3 failed and 16 passed; the `Promise.all` mutation
  2 failed and 17 passed; the track suites (`Sources*`, `Wizard*`, `src/soc/sources/**`, 39 files)
  450 passed with no act warnings or stderr; `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` 43
  of 43. Backend (proxy and AWS variables unset; no backend change): the 40 test files that read the
  docs, 1,415 passed and 7 skipped; ruff `E9,F63,F7,F82` over `backend/app`, `backend/tests`,
  `updater/agentic_soc_updater` and `scripts` clean. Docs and knowledge: `check_docs` 103 pages;
  `build_app_knowledge --check` stale only for `sources/index#the-sources-page:4` (changed),
  expected from the docs edit and not regenerated or committed. Hygiene: the spine diff against
  `dfbcd6bf` empty; the dash check over the diff and all 3 commit messages empty; the Claude
  identity and both trailers on all 3 commits; a browser probe at the head and with the base file on
  its own seeded Demo, stopped by its process group, and the temporary venv symlink, the docs build,
  `.docs-venv` and caches removed, the worktree clean.
* **Left undone.** Nothing in scope. The deliberate narrowing of the ruling: Make primary waits for
  the row's own save and for every save that leaves a source primary, not for saves of unrelated
  rows that are not primary, because a literal wait for every save fails three NP-SRC-P7-V1-1 cases
  and changes their behaviour; taking the literal reading anyway would need those cases and their
  behaviour to change, and so a ruling. Residuals recorded in the AS-BUILT note and left as they are
  ("Nothing else on the list changes"): the primary source's Enabled switch turned while a Make
  primary on another row is in flight is built on the list's reading and, if it reaches the server
  after the Make primary, is refused, never written over (the bulk action waits for that Make
  primary; the switch does not); and a bulk Turn on checks a syslog source's port between its wait
  and its save, so a Make primary on another row confirmed in that window is not held by the bulk's
  save of that row, which has not started yet (the second round closed this, section 20.3). The
  knowledge corpus is stale for one `sources/index` chunk, which the merge step regenerates. The
  records step (I78) records I72 in the CHANGELOG and elsewhere.

**KV store registries, second round** (head `bd56ef7f`).

* **I73**, which the verifier said was fixed: no change this round. The worker agreed and left the
  code alone, and checked again in a scratch copy of base `e0dcc478` with the new test file added:
  on the base 12 failed and 4 passed (4 assertion failures on the KV still being alive, and 8
  `TypeError` on the id lookups); at the head 16 passed, 3 times in a row, also with the
  repository's own addopts.
* **NP-KV-V1-1** (minor): not fixed in the track, because it is outside the track's scope. The
  finding is right: the comment above `_KV_STORE_REGISTRIES` in `backend/tests/conftest.py` (lines
  262 to 264) still describes the registries as they were before I73. The worker did not edit
  `conftest.py`: it is not in the brief's file list, the brief says to keep that fixture as it is,
  and the rule for files outside scope is to stop and report. The verifier's own fix points the same
  way (the merge or records step rewords only the comment), and a comment changes no behaviour, so
  there is no test that could fail before and pass after. Within scope, `bd56ef7f` adds one sentence
  to `FIX/AS-BUILT.md` section 16 that names the stale comment as NP-KV-V1-1 and says the merge step
  rewords only that comment and leaves the fixture's code as it is; the changed lines are 92, 96 and
  80 characters.
* **Tests.** All backend runs with the shared interpreter, the proxy and AWS variables unset and `-o
  addopts=""`. The new file `tests/test_kv_store_registries.py`: at the head 16 passed, 3 runs out
  of 3, and with the repository's addopts 16 passed; on base `e0dcc478` (a scratch copy, since
  removed) 12 failed and 4 passed, the 4 being the same-store tests, whose behaviour I73 keeps. The
  full track run at the head: 122 test files, 4,348 passed, 9 skipped, 0 failed, in 17 min 38 s; the
  files are every test file that imports the four stores or calls their `*_store_for`, or uses
  `hunt_run_support`; every test file that turns the Demo off or resets it (a grep for the
  `/demo/disable` and `/demo/reset` routes and `disable_demo` and `reset_demo`); all `test_demo*.py`
  and `test_hunt_demo*.py`; and `test_round3_wave5_isolation.py`, `test_source_key_posture.py` and
  `test_conftest_heap_freeze.py`. Other checks: the ruff fatal set (`E9`, `F63`, `F7`, `F82`) over
  `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts`, all checks passed;
  the spine diff against `dfbcd6bf` over `case_manager.py`, `risk.py` and `signatures.py` empty; the
  dash check over the diff from `e0dcc478` and over all three commit messages, nothing found; `git
  status` clean and no `webui/dist`; no Console file changed, so `tsc`, eslint and Vitest were not
  needed and the entry bytes are unchanged; no regenerated file changed.
* **Left undone.** NP-KV-V1-1 is open for the merge step: the comment above `_KV_STORE_REGISTRIES`
  should be reworded so it no longer claims the entries never go (the registries now let a dropped
  KV go, I73, and the per-file clear only resets them between files), changing only the comment and
  not the fixture's code; FIX AS-BUILT section 16 now names it. Two notes from the first round still
  stand: `engine/source_posture.py` has no `weakref.finalize`, so the finalize in this change is its
  own pattern, which section 16 says; and a Demo task still in flight can hold the Demo KV for a
  moment after Demo Mode is turned off, a holder outside the four registries.

**KV store registries, first round** (head `fefab988`, base `e0dcc478`).

* **What changed.** Only the `_STORES` registry and the `*_store_for` function in each of
  `backend/app/stores/chat_feedback.py`, `chat_starters.py`, `hunts.py` and `source_tests.py`. Each
  `_STORES` was a `WeakKeyDictionary` mapping a KV to its store; the store holds the KV
  (`self._kv`), so each value kept its own key alive and no entry ever went. Each is now a dict
  keyed by `id(kv)` whose value is a weak reference to the KV and a weak reference to its store. A
  `weakref.finalize` on the KV (atexit off) calls `_forget(stack, kv_ref)`, which removes only the
  entry it registered, checked with `entry[0] is kv_ref`. A lookup returns the stored store only
  when `entry[0]() is kv`, so a new KV that takes a dead KV's id gets a new store. The KV holds its
  store in an attribute of its own (`_own_chat_feedback_store`, `_own_chat_starters_store`,
  `_own_hunt_store` and `_own_source_test_store`), so the KV and its store form one cycle the
  collector frees together. A KV with no `__dict__` falls back to the registry holding the store, as
  before I73; no product KV is like that, `EsKVStore` and `SqlKVStore` both having one.
* **Live callers keep their behaviour.** The same live KV gets the same store object, even with no
  caller holding the store between calls; the store is the same class, built over the KV itself, so
  `store._kv is kv` still holds; a caller that still holds a store keeps its KV alive, as before;
  `*_store_for` is still synchronous, with no await between the lookup and the insert; a KV that
  cannot be weakly referenced still raises `TypeError`; the conftest fixture still works with
  `_STORES.clear()`, and was not touched, though its comment still describes the registries as they
  were before I73.
* **Why the ruling's pattern as written was not enough.** Keyed by id with a finalize but with the
  store as the value, the registry still holds the store and the store holds the KV, so the finalize
  never fires. That variant, put in all four modules in place and then restored, failed the new
  dropped-KV test for all four (4 failed, 12 passed), with the KV still alive after `gc.collect()`.
  Also, `engine/source_posture.py` itself has no `weakref.finalize`: it keys by id, keeps a weak
  reference with an id check, and prunes dead entries past 64. The nearest safe variant keeps the
  ruling's id key, finalize and id guard, and moves the one strong reference onto the KV. The worker
  did not make the store hold its KV weakly (a proxy, or a subclass with a weak `_kv`), because
  `test_chat_round12_fixes.py:1141` checks `store._kv is kv` for the feedback store, and a request
  still in flight when Demo Mode is turned off would find a dead KV.
* **Fail before and pass after.** The new file `backend/tests/test_kv_store_registries.py`, four
  tests for each registry, 16 in all. (1) `test_a_dropped_kv_leaves_the_registry_and_is_collected`:
  a KV passed to `*_store_for` and then dropped is collected with its store after `gc.collect()`,
  and its entry goes, while a caller that holds the store keeps the KV and its entry; on the base 4
  failed, each on `assert kv_gone() is None` (the KV was still alive), and after, 4 passed. (2)
  `test_the_same_live_kv_gets_the_same_store`: the same store comes back, also after a collection
  with no caller holding it, and `_kv is kv`, and after a registry clear (as the conftest fixture
  does) the next call builds a fresh store; this keeps existing behaviour, so it passes before and
  after. (3) `test_a_new_kv_on_a_dead_kv_s_id_gets_a_new_store`: an entry left by a dead KV, or by
  another live KV, under the new KV's id never hands over that store. (4)
  `test_a_kv_s_finalizer_removes_only_the_entry_it_registered`. Tests 3 and 4 cannot run on the
  base, whose registry has no ids (8 failed with `TypeError: cannot create weak reference to 'int'
  object`); with the two id checks taken out in place and then restored, both failed for all four
  registries (8 failed, 8 passed). The full head result: 16 passed.
* **Demo check.** A scratch test, not committed, turned the seeded Demo on, asked each registry for
  the Demo KV's store, turned the Demo off, waited 3 s and collected. On the base the Demo KV stayed
  alive in 3 of 3 starts in one process, held by each module's weak dictionary, and the registries
  grew by one entry per start (1, 2, 3); at the head it was collected in 6 of 6 and the registries
  were empty. Collected at once, without the wait, it was still alive in 5 of 6: a Demo task still
  in flight held it (one walk found a task in the task set of `engine/runbook_runs`), and the four
  registries were not among its holders.
* **Record.** Section "16. I73" added to `FIX/AS-BUILT.md`, prose lines within 100 characters.
* **Tests.** Backend, with the shared interpreter, the proxy and AWS variables unset and `-o
  addopts=""`: `tests/test_kv_store_registries.py` 16 passed (on the base 12 failed and 4 passed,
  the 4 being the same-store tests, whose behaviour is kept); the new file alone, and with
  `test_hunt_store_sizes.py` and `test_source_tests_store.py`, repeated 5 times, 52 passed each
  time, and also with the repository's own addopts; 49 test files in one run, 1,499 passed and 7
  skipped (every file that imports these four stores or calls their `*_store_for`, the
  `hunt_run_support` importers, the 16 files that turn the Demo off or reset it,
  `test_demo_mode.py`, `test_demo_api_integration.py`, `test_demo_chat_isolation.py`,
  `test_round3_wave5_isolation.py`, `test_hunt_demo*.py`, `test_demo_prefs_race.py`,
  `test_source_key_posture.py`, `test_conftest_heap_freeze.py` and the new file). Ruff `--select
  E9,F63,F7,F82` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts`:
  all checks passed; a full ruff run on the changed files finds only findings that were already
  there (23 on the base, 22 at the head), none on the new lines. The spine diff against `dfbcd6bf`
  over `case_manager.py`, `risk.py` and `signatures.py` empty; the dash check over the diff from
  `e0dcc478` and the commit messages, nothing found; no Console file changed, so `tsc`, eslint and
  Vitest were not needed; no regenerated file changed, so no knowledge or corpus regeneration is
  pending from this track.
* **Left undone.** Nothing in I73's scope. Three notes: the comment above `_KV_STORE_REGISTRIES` in
  `backend/tests/conftest.py` still says each registry maps a store weakly to a value that holds it,
  so an entry never goes, which describes the code before I73, and the fixture and its comment were
  left as instructed (the records track, or a later ruling, may reword it); the ruling says the
  pattern is "as `engine/source_posture.py` does", but that file has no `weakref.finalize` (it keys
  by id with a weak reference and an id check, and prunes past 64 entries), so the finalize here is
  this change's own, as section 16 says; right after Demo Mode is turned off, a Demo background task
  still in flight (for example in the `engine/runbook_runs` task set) can hold the Demo KV for a
  moment, gone within 3 s in every try, a holder outside the four registries that was not changed.

**Documentation, second round** (head `a967031f`, from `b0b75f89`, base `e0dcc478`). The verifier
had marked I74 to I77 fixed, so they were left unchanged, and its four confirmed new problems were
fixed; the worker's evidence files are in its scratch folder.

* **NP-DOCS-V5-1** (`89d89a35`). The OpenSearch `docs_url` pin in
  `backend/tests/test_round21_kgd_manifests.py` goes back to the end of
  `test_unreadable_connectors_say_so`; `git diff e0dcc478` now shows no `docs_url` lines, so it sits
  where the base had it. Fail before: in a scratch copy of `b0b75f89` with `opensearch.py`'s
  `docs_url` changed, `test_unreadable_connector_descriptions_say_what_read_support_says` failed and
  `test_unreadable_connectors_say_so` passed (1 failed, 16 passed). Pass after: with the fixed test
  and the same change, `test_unreadable_connectors_say_so` fails, and with `docs_url` restored all
  17 pass.
* **NP-DOCS-V5-2** (`39130a23`). The worker checked the code first: `_build_es_client` uses
  `InMemoryESClient` only when no key is set, `es_store_enabled` is off, or the client cannot be
  built; `_bootstrap_state_backend` only logs on failure; the SQL probe keeps its store name and
  returns false; nothing swaps a store that cannot be reached for the in-memory one. The fix: the
  `docs/RUNBOOK.md` section 6 row "State store unreachable" now says the backend does not fall back
  to an in-memory store, that `GET /api/health` reads `status` degraded with `state_store_connected`
  false, and that `GET /api/health/ready` answers 503 `not_ready`, until the store passes its write
  probe again; the pointer to TROUBLESHOOTING sections A and C stays. The test:
  `test_every_health_page_says_store_type_names_the_state_store` now reads that row,
  `_STORE_TYPE_OLD` gains "degraded to in-memory", and it calls `health()` and `health_ready()` on
  two stores, a keyed `RealESClient` whose state ping fails and a PostgreSQL state with no engine,
  asserting degraded and false, and 503 and `not_ready`. Fail before: the new test with the old row
  fails on the "degraded to in-memory" match. Pass after: it passes with the new row.
* **NP-DOCS-V5-3** (`4e92793b`), in `backend/tests/test_round21_help_center_docs.py`. `_READ_VERB`
  now catches "pull" after you, and, then or to, never when a noun follows (sources, connectors,
  group, requests, mode, side, ingestion, windows, receivers, feeds, cursors), and "pull" before
  what it takes ("pull its alerts", "pull OpenSearch alerts"), not after "a" or "the" and not in
  "pull log source". `_NOT_READ` adds "never (be) read, pulled, fetched or polled"; "only
  Elasticsearch (sources) is, are or can be read, supported, polled, searched, pulled or fetched",
  not after a hyphen or "not", so "read-only Elasticsearch" stays out; and "Elasticsearch is the
  only". Denials are now read per clause: clauses split at commas, semicolons, colons and but,
  unlike, whereas, while and except, and a denial counts unless its clause names another source and
  no not-yet connector; other sources are every `SourceType` id other than the pull ones, plus each
  name in a registered receiver's display name; a clause opened by which, that or who is read with
  the clause before it; the paragraph-level skip uses the same rule. The shape test gains 8 claims,
  the verifier's five sentences among them, and 10 true sentences, its two false flags among them.
  Fail before: the `b0b75f89` guard gets 13 of these 18 wrong (8 missed, 5 flagged), and the new
  shape test run against the old `_read_claims` fails at "Connect OpenSearch to pull its alerts.".
  Pass after: 0 of 18 wrong. The wider scan still reads 99 pages and flags 0 sentences, so no page
  needed a change and nothing was excluded or allow-listed.
* **NP-DOCS-V5-4** (`a967031f`). The "Seen and left" paragraph in `FIX/AS-BUILT.md` section 17 is
  rewrapped at 100 characters with no word changed (checked by comparing word sequences): before,
  one prose line in section 17 was over 100 (108); after, none. Section 17 also gains the
  second-round notes (V5-1 to V5-4, residuals and checks), and the first round's "to pull is left
  out" is corrected by the note that it is read unless a noun follows.
* The worker disagreed with the verifier on nothing.
* **Tests.** The record arrived cut short here. It holds only the first line, "Backend tests use the
  shared venv with the proxy and AWS variables unset.", and the first characters of the next line,
  "Docs, v"; the rest of the round's tests, what it left undone and its Journal entry did not
  arrive. `FIX/AS-BUILT.md` section 17 records the round's checks ("Checks, second round").
* **Arrived with the records step** (section 20.14) as the worker's Journal entry for this round
  (2026-12-27 11:06Z, now in `Journal.md`), not its report, so only what the entry says is known.
  Its tests: backend, 349 passed on the docs, version and connector set, 420 on the 19 files that
  name a changed page or connector and 1,499 on the wider 47 files with `test_app_knowledge`;
  Console, the catalogue's Vitest files 50 passed; `check_docs` passed with 103 pages,
  `check_version` consistent, the knowledge corpus current with 1,610 chunks, ruff clean, and the
  spine and dash checks empty. Its status: done, the worktree clean. Its next steps:
  `COMPATIBILITY.md`'s state backend table and the comment on `es_store_enabled` in `config.py`
  still claim the in-memory fallback, outside the track's files and needing a ruling or a track
  that owns them; and the guard's per-clause edge ("but like syslog it cannot be read yet" is
  flagged) is recorded in `FIX/AS-BUILT.md` section 17.

**Documentation, first round.** Not in the record (see above); its commits are `556b8580`,
`16f8ff59`, `c8f05e7d`, `13641967` and `b0b75f89` (section 20.2), and its account is
`FIX/AS-BUILT.md` section 17 up to "Second round".

* **Arrived with the records step** (section 20.14) as the worker's Journal entry for this round
  (2026-12-27 10:26Z, now in `Journal.md`), not its report. What it says it did matches section
  20.2's account of I74 to I77; it adds that the read-claim guard left out the noun pull, "pull
  in" and "to pull" (the second round reads "to pull" unless a noun follows), and that the
  OpenSearch and Wazuh wording was checked in Browse connectors on a seeded Demo. Its tests:
  backend, `test_round21_help_center_docs` 29 passed, the docs, version and connector manifest
  files 349 passed and the 19 files that read a changed page or connector 420 passed; Console, the
  catalogue tests 50 passed, with `tsc` and eslint clean; `check_docs` passed with 103 pages, the
  knowledge corpus current, `check_version` consistent, ruff clean, and the spine and dash checks
  empty; each new test fails with any one old sentence or manifest put back. Left for a ruling, in
  its words: `COMPATIBILITY.md` and the `config.py` comment still claim an in-memory fallback when
  Elasticsearch is unreachable; `SECURITY.md`'s diagram has a one-character offset, older than the
  track, that only rewriting a row holding dashes would fix; and `docs/USAGE.md` section 32's
  router count is stale.

### 20.5 Journal entries in the record

The record carries ten Journal entries: the src and kv workers' entries for both rounds, and the
src, kv and docs verifiers' entries for both rounds. The docs worker's entries did not arrive
(section 20.3). They are copied here as they arrived, in timestamp order, each heading set as a bold
line, for REC to place in `Journal.md` (I78). **Arrived with the records step** (section 20.14):
the docs worker's two entries, 2026-12-27 10:26Z (first round) and 11:06Z (second round), which
section 20.4 summarises; they are in `Journal.md` with these ten and the merge step's, in timestamp
order, and are not copied here.

> **2026-12-27 10:14Z, src track (I72), Make primary waits for a save of the primary source in
> flight**
> - Context: Ruling I72 on NP-SRC-P7-V2-1. On the Sources list, a bulk or switch save of the primary
>   source that was still in flight when the viewer confirmed Make primary on another row could
>   reach the server after it. It was then refused with a notice that blamed another change.
> - Did: the list now keeps the saves in flight that leave a source primary. Make primary waits for
>   the row's own save and for every such save, each awaited directly so it is sent before a bulk
>   action saves its next row. It is built on what those saves returned. A save it waited for that
>   fails keeps its own notice, and Make primary is still sent. A wait for every save of the list
>   was tried first; it fails three NP-SRC-P7-V1-1 cases (Make primary would be held behind an
>   unrelated row's save), so unrelated saves are not waited for. Five Console cases added; the
>   Sources page and USAGE sentences updated; SRC AS-BUILT note I72 written. Commits a70f902b,
>   61b9a8c8, 148a322b.
> - Tests: Sources.source-revisions.round21 19 passed (4 failed with the base file). Track suites 39
>   files, 450 passed. tsc and eslint clean. Backend docs readers 1,415 passed, 7 skipped. Ruff
>   clean. check_docs 103 pages. Knowledge check stale only for sources/index#the-sources-page:4.
>   Entry 310,547 B at base and head, stamped as CI builds it. bundle-first-paint 43 of 43. Browser
>   probe on a seeded Demo with Demo Mode off: at the head both saves answered 200 with no blaming
>   notice; with the base file the held save answered 409. Spine and dash checks empty.
> - Status: done.
> - Next: the merge step regenerates the knowledge corpus. REC records I72 (CHANGELOG, ROADMAP
>   section M, INT section 20) and the two residuals in the note: the primary's Enabled switch while
>   a Make primary is in flight, and the syslog port check window of a bulk Turn on.

> **2026-12-27 10:20Z, kv track (ruling I73), KV store registries let a dropped KV go**
> - Context: Ruling I73 (NP-BTIMING-V1-2). The chat_feedback, chat_starters, hunts and source_tests
>   registries in backend/app/stores mapped a KV weakly to a store that holds it, so no entry ever
>   went and every KV they saw, the Demo's after Demo Mode was turned off or reset, lived until the
>   process ended.
> - Did: Each registry is now a dict keyed by the KV's id. It holds a weak reference to the KV and a
>   weak reference to its store, with a weakref.finalize on the KV that removes the entry it
>   registered and no other. A lookup checks the entry still names this KV, so a new KV on a dead
>   KV's id gets a new store. The KV holds its store in an attribute of its own, so the KV and store
>   are one cycle freed together; this is the nearest safe variant. The ruling's pattern as written,
>   with the store as the registry value, still kept the KV alive (the new test failed for all
>   four), and a store holding its KV weakly would break store._kv is kv and strand requests in
>   flight. The same live KV gets the same store as before, and the conftest fixture is unchanged.
>   New test file test_kv_store_registries.py, four tests per registry. FIX AS-BUILT section 16.
>   Commits ed812511 and fefab988.
> - Tests: New file 16 passed; on the base the dropped-KV test failed for all four registries, and
>   the id tests could not run. 49 test files (the stores' importers and callers, the Demo off and
>   reset files, the Demo isolation files, source key posture, the heap freeze test) 1,499 passed, 7
>   skipped. Ruff fatal set clean, spine diff empty, dash check clean. In a scratch Demo check, the
>   Demo KV stayed alive on the base (one more registry entry per Demo start) and was collected with
>   I73.
> - Status: done.
> - Next: The merge step takes r21/p8-kv. The conftest comment above the registry list still
>   describes the registries before I73 and was left as instructed; the records track may reword it.

> **2026-12-27 10:39Z, src verifier (I72, round 1), Make primary waits for the primary's save**
> - Context: adversarial verification of ruling I72 (NP-SRC-P7-V2-1) on r21/p8-src, commits
>   a70f902b, 61b9a8c8 and 148a322b on base e0dcc478.
> - Did: reviewed the full diff. Ran the new Console cases at HEAD and against the base Sources.tsx,
>   once as written and once in an outcome-only scratch copy. Ran the literal wait-for-every-save
>   variant, the Promise.all variant and an unsettled-failure mutation. Drove the real Sources list
>   on my own seeded Demo with Demo Mode off (three pull sources and a webhook source, first save
>   held) at HEAD and with the base file: the bulk, switch, failing, two-row, webhook, double Make
>   primary and changed-elsewhere cases. Measured the stamped entry at base and HEAD. Ran the docs
>   and knowledge checks.
> - Tests: new file 19 of 19 at HEAD; 4 fail with the base file. Track suites 39 files, 450 passed.
>   tsc and eslint clean. Entry 310,547 B at base and HEAD. bundle-first-paint 43 of 43. Backend doc
>   readers 486 passed and knowledge tests 228 passed. Ruff clean. check_docs 103 pages; knowledge
>   check stale only for sources/index#the-sources-page:4. Spine and dash checks empty.
> - Status: I72 fixed. The work is narrower than the ruling's words (a literal wait for every save
>   fails three NP-SRC-P7-V1-1 cases); I confirmed no save outside the waited set can interact with
>   Make primary. One new minor records problem, NP-SRC-P8-V1-1: the AS-BUILT note's syslog port
>   window residual cannot refuse a save, because a syslog source is never primary.
> - Next: the integrator records I72 as built (narrowed, with the reason) and drops or rewords the
>   syslog window residual before REC copies it into ROADMAP section M. The merge step regenerates
>   the knowledge corpus.

> **2026-12-27 10:47Z, docs track verifier round 1 (r21/p8-docs), rulings I74 to I77**
> - Context: Adversarial check of the docs track at b0b75f89 against e0dcc478, for SIGNOFF rulings
>   I74 to I77. These cover NP-DOCS-V4-1 to V4-3 and the docs leftovers; the work ships in pull
>   request 167 into Testing.
> - Did: I read _state_store_probe, health, setup_status, _build_es_client and the ES client pings,
>   and checked every new health sentence against them. A seeded Demo backend with no STATE_BACKEND
>   and no key read store_type InMemoryESClient and es_connected true on both endpoints. In a
>   scratch copy I restored each old hunk of TROUBLESHOOTING, USAGE, RUNBOOK, SECURITY and the two
>   manifests on its own; each failed its new test. I swapped the old read-claim regexes into the
>   shape test and it failed at the first verifier sentence. I probed the guard with 46 sentences of
>   my own. I counted the enrichment registry: 38 classes in 36 files, 6 keyless on and 4 off. I
>   checked the OpenSearch and Wazuh cards and detail in Browse connectors on my own seeded Demo.
>   Verdicts: I74, I75, I76 and I77 are fixed. Four minor new problems: NP-DOCS-V5-1, the KGD test
>   insertion moved the docs_url pin into the new test; NP-DOCS-V5-2, a RUNBOOK section 6 row still
>   says an unreachable state store degrades to in-memory; NP-DOCS-V5-3, the guard misses 'to pull',
>   'and pull', 'you pull' and a supported sentence with a denial elsewhere, and flags 'never
>   fetched'; NP-DOCS-V5-4, one 108-character AS-BUILT line.
> - Tests: Backend: 46 passed on the two changed files, 577 on the docs, version, connector and
>   knowledge files, and 3148 on the 66 files that name a changed page or connector. Console: Vitest
>   2094 passed in 198 files; tsc and eslint clean. check_docs passed with 103 pages, check_version
>   is consistent, the knowledge corpus is current with 1610 chunks, ruff is clean, and the spine
>   and dash checks are empty.
> - Status: done. The worktree was left clean, my processes are stopped and the scratch copies are
>   removed.
> - Next: Fix NP-DOCS-V5-1 to V5-4 in a second round, or rule them residual. COMPATIBILITY.md and
>   the comment on es_store_enabled in config.py still claim the in-memory fallback, as the worker
>   recorded.

> **2026-12-27 10:57Z, kv verifier round 1 (ruling I73), KV store registries let a dropped KV go**
> - Context: Adversarial verification of track kv (r21/p8-kv, head fefab988 on e0dcc478) for ruling
>   I73, NP-BTIMING-V1-2: the chat_feedback, chat_starters, hunts and source_tests registries kept
>   every KV they saw alive.
> - Did: Reviewed the full diff and the FIX AS-BUILT section 16 claims against the code. Ran the new
>   registry tests on base and head copies, and five mutations of the change in scratch copies.
>   Wrote probes against the real stores:
>   - plain KV drops, Elasticsearch and SQLite KVs;
>   - whole AppStates with Demo Mode on and off;
>   - Demo on, off and reset;
>   - forced id reuse;
>   - holder chains.
>   At head every dropped KV, Demo KV and AppState KV goes with the registries empty. On base they
>   stay, held by all four registries. Id reuse gave 0 wrong stores. A real AppState is also held by
>   the global source read limiter until a newer state is set up; that is outside I73 and bounded to
>   one. Verdict: fixed. One minor leftover: the conftest comment above the registry list still
>   describes the registries before I73.
> - Tests: New file 16 passed at head; on base 12 failed and 4 passed. Each mutation was caught (4
>   failed each). 114 related test files: 4,051 passed, 9 skipped. Ruff fatal set clean, spine diff
>   empty, dash check clean, no Console change.
> - Status: done; I73 fixed.
> - Next: The merge step takes r21/p8-kv and rewords the conftest comment above
>   _KV_STORE_REGISTRIES, leaving the fixture's code as is.

> **2026-12-27 11:02Z, src track round 2 (I72), a bulk action waits right before each save**
> - Context: second round of ruling I72 on r21/p8-src. The verifier marked I72 fixed and raised
>   NP-SRC-P8-V1-1: the I72 note called the syslog port check window a residual, and the verifier
>   said it was not one. While checking that, the worker found NP-SRC-P8-W2-1. A bulk action that
>   was waiting for the same primary save as a Make primary resumed after the Make primary had been
>   sent. It then built its row on the old revision, so the viewer's own save was refused with a
>   notice that blamed someone else.
> - Did: in the Sources list, the bulk action's wait now sits right before each save, after a syslog
>   source's port check. It looks again until no save of the list is in flight. This closes W2-1. It
>   also closes the one real form of the port check window: Make primary on that same row, a
>   receiver that a client outside the Console stored with ingest mode pull. For Make primary on
>   another row, the verifier's reading holds and a guard case keeps it. Four Console cases were
>   added, and the test server now keeps the route's receiver rule. The Sources page and USAGE
>   sentences were updated, and the SRC AS-BUILT I72 note gained a second-round section. Commits
>   3c3b0dea, 550d212e, cb645884.
> - Tests: the source revisions file reads 23 passed. With the round one head it reads 3 failed,
>   with e0dcc478 7 failed, and with a single wait and no second look 2 failed. Track suites: 39
>   files, 454 passed. tsc and eslint clean. A browser check on own seeded Demo with Demo Mode off
>   reproduced the refusals with the round one file, and every save was accepted at the head. Entry
>   310,547 B before and after, stamped as CI builds it. bundle-first-paint 43 of 43. Backend docs
>   readers: 643 passed. Ruff clean. check_docs 103 pages; the knowledge check is stale only for one
>   sources page chunk. Spine and dash checks empty.
> - Status: done. W2-1 was found by this worker and awaits a verifier.
> - Next: a verifier checks W2-1 and the moved wait. The merge step regenerates the knowledge
>   corpus. REC records I72 with both items.

> **2026-12-27 11:18Z, kv track round 2 (ruling I73), stale conftest comment named for the merge
> step**
> - Context: Second round of track kv (r21/p8-kv) after verifier round 1 marked I73 fixed and raised
>   one minor new problem, NP-KV-V1-1: the comment above _KV_STORE_REGISTRIES in
>   backend/tests/conftest.py still describes the KV store registries as they were before I73.
> - Did: Agreed with the verifier, so no code changed. conftest.py is outside this track's scope and
>   the brief keeps its fixture as it is, so it was not edited. FIX AS-BUILT section 16 now names
>   the stale comment as NP-KV-V1-1 and leaves its rewording, and only that, to the merge step.
>   Commit bd56ef7f.
> - Tests: New registry file 16 passed at head, three runs out of three; on the base the same file
>   read 12 failed and 4 passed. The track's 122 related test files passed 4,348 with 9 skipped and
>   none failed. Ruff fatal set clean, spine diff empty, dash check clean over the diff and commit
>   messages, no Console change.
> - Status: done; I73 fixed; NP-KV-V1-1 left to the merge step.
> - Next: The merge step takes r21/p8-kv and rewords only the comment above _KV_STORE_REGISTRIES in
>   backend/tests/conftest.py, leaving the fixture's code as is.

> **2026-12-27 11:25Z, src verifier round 2 (I72), Make primary and bulk waits confirmed**
> - Context: adversarial check of track src round 2 on r21/p8-src (e0dcc478 to cb645884). Ruling I72
>   covers Make primary waiting for the saves that leave a source primary. Round 2 added the bulk
>   action's moved and repeated wait (NP-SRC-P8-W2-1 and NP-SRC-P8-V1-1).
> - Did: reviewed the diff in full. Reran the round21 source revisions file at HEAD, on e0dcc478, on
>   148a322b and with three mutations, one per fix. Drove the real Sources list on my own seeded
>   Demo with Demo Mode off, with pull sources and a webhook receiver created through the API and
>   the first save held. That covered the bulk case, the switch case, the two W2-1 forms, both held
>   saves failing and the same-row syslog case, on the base and round-one files and at HEAD,
>   checking requests, revisions, is_primary, toasts and the final list. Measured the entry stamped.
>   Raised NP-SRC-P8-V2-1 (minor): the list's single busy flag lets the switch's finally turn the
>   switch of the row being made primary back on while its Make primary is saving. It predates I72,
>   but in the switch case I72 now opens that window every time.
> - Tests: the round21 file reads 23 passed at HEAD, shuffled and under load. Base 7 failed, round
>   one 3 failed. Mutations fail 2, 1 and 6 cases, so each test isolates its fix. Track suites 454
>   passed, tsc and eslint clean. Entry 310,547 B before and after, bundle-first-paint 43 of 43.
>   Backend docs readers 486 passed, ruff clean, check_docs 103 pages. The knowledge check is stale
>   only for one sources page chunk, which is expected. Spine and dash checks empty.
> - Status: done. I72 fixed; one new minor problem raised.
> - Next: the integrator records I72 as fixed and decides on NP-SRC-P8-V2-1, a busy flag per row.
>   The merge step regenerates the knowledge corpus.

> **2026-12-27 11:30Z, docs track round 2 verifier (r21/p8-docs at a967031f), rulings I74 to I77**
> - Context: Adversarial verification of the docs track's second round (NP-DOCS-V5-1 to V5-4) under
>   rulings I74 to I77, for pull request 167 into Testing.
> - Did:
>   - Read routes.py and state.py and checked every new health and setup status sentence against
>     them.
>   - Reverted each doc and manifest hunk in a scratch copy: every one fails its guard.
>   - Loaded the read-claim guard from base, round 1 and head and ran the ruling's sentences, round
>     2's 18 and my own.
>   - Counted the enrichment registry myself (38 classes; six keyless providers on by default, four
>     off).
>   - Checked the OpenSearch and Wazuh wording in Browse connectors on my own seeded Demo.
> - Verdicts: I74 fixed, I75 fixed, I76 partly, I77 fixed.
> - New problems, all minor:
>   - V6-1: RUNBOOK's State store unreachable row denies the fallback that a client which cannot be
>     built does take, for example a CA path that does not exist, with health ok.
>   - V6-2: the guard's broad new denials let a denial about something other than a source clear a
>     claim, missing three sentences base or round 1 caught.
>   - V6-3: natural denials of the added verbs are flagged as claims.
>   - V6-4: stale counts of 19 enrichment providers remain in TROUBLESHOOTING (in scope),
>     COMPATIBILITY.md and the Help Center enrichment page.
> - Tests: backend 46, 577 and 3211 passed; Console 50 passed, with tsc and eslint clean; check_docs
>   103 pages, check_version consistent, ruff clean, spine and dash checks empty.
> - Status: done; worktree clean.
> - Next: fix V6-1 to V6-3 in the track's files. V6-4 needs a ruling for COMPATIBILITY.md and
>   docs/intelligence/enrichment.md, which are outside this track's files.

> **2026-12-27 11:54Z, kv track verifier round 2 (ruling I73), KV store registries let a dropped KV
> go**
> - Context: Adversarial check of track kv (r21/p8-kv, head bd56ef7f, base e0dcc478) after its
>   second round. Under ruling I73 the four KV store registries (chat_feedback, chat_starters,
>   hunts, source_tests) must stop keeping a KV and its app state alive.
> - Did: Reviewed the full diff. Each registry is keyed by id with a weak reference to the KV and to
>   its store; the KV holds its store in an attribute, a finalize removes only its own entry, and a
>   lookup checks the entry is this KV's. With the store held strongly, as the ruling's literal
>   pattern has it, no KV is ever freed, so the variant is needed. Five scratch mutations showed
>   each guard is pinned by the tests. My own probes ran against real stores and app state: a
>   dropped SQLite or ES KV, a whole app state, the seeded Demo turned off and reset three times
>   each, natural id reuse, forced stale entries with detached finalizers, and 8 thread contention,
>   all head against base. No tracked file was edited.
> - Tests: The new file passed 16 at head (three runs, and with the repo addopts); on the base it
>   read 12 failed and 4 passed. Each mutation failed 4. At head every Demo KV was collected within
>   a second and the registries were empty; the base kept 3 of 3, held by the registries. Id reuse
>   at head: 250 to 294 of 300 per registry, never crossed, and the guard held on all 43 forced
>   stale entries that were reused. The 151 test files that use these stores or toggle the Demo
>   passed 5,951 with 10 skipped and none failed. Ruff fatal set clean, spine diff empty, dash check
>   clean, no Console change.
> - Status: done; I73 fixed; no new problems. NP-KV-V1-1, the stale comment above the conftest
>   registry list, stays with the merge step as FIX AS-BUILT section 16 records.
> - Next: The merge step takes r21/p8-kv and rewords only that conftest comment. A whole app state
>   is still held by the process-wide source read limiter until another app state configures it;
>   that holder is outside I73 and limited to one app state.

### 20.6 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each, with the
house identity and the two trailer lines as the message's last lines and no conflict comment lines:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/p8-src` | `cb645884` | `e9e8482e` | none |
| 2 | `r21/p8-kv` | `bd56ef7f` | `f91a3153` | none |
| 3 | `r21/p8-docs` | `a967031f` | `1d74504b` | `FIX/AS-BUILT.md` |

`origin/claude/round21` and `origin/Testing` held no commit this branch lacks (the opening of this
section), so neither was merged. All three tracks started from `e0dcc478`. Between them they touch
two files twice: `FIX/AS-BUILT.md` (kv and docs) and `docs/USAGE.md` (src and docs).

* **`FIX/AS-BUILT.md`.** The kv track's "## 16. I73" and the docs track's "## 17. I74 to I77" were
  each appended after section 15, so step 3 conflicted at the end of the file. Both sides were kept,
  in number order, 16 then 17, with one blank line between; sections 1 to 15 are the base's lines
  unchanged, and each appended section is its track's line for line, which a line comparison of the
  merged file with each branch's file confirmed. Each track numbered its own section, so no number
  had to change. This is the conflict the task foresaw.
* **`docs/USAGE.md`** merged without a conflict: the src track's hunks (the Make primary and bulk
  action sentences) and the docs track's (the health and setup status notes) are in different places
  of the file, and the merged file holds both; the diff from the docs side to the merge is exactly
  the src track's 20 changed lines. The docs track's read-claim guard passes over the merged pages
  (section 20.9).

### 20.7 The conftest comment (NP-KV-V1-1)

`5e03dd44` rewords the comment above `_KV_STORE_REGISTRIES` in `backend/tests/conftest.py`, which
still said each registry maps a store weakly to a value that holds it, so an entry never goes and
every app's KV lives for the rest of the run. It now says that since I73 each registry holds a KV
and its store only weakly, so a dropped KV leaves its registry and is collected with what the store
holds, and that clearing them when a file ends (I69) only resets them between files. The kv
verifiers asked for exactly this and `FIX/AS-BUILT.md` section 16 gives it to the merge step; the
fixture's code is unchanged. A comment changes no behaviour, so no test can fail before it;
`test_kv_store_registries.py` and `test_conftest_heap_freeze.py` pass after it (22 passed), and the
full runs of section 20.9 include it. No merge caused a seam, so this step adds no other fix commit
(section 20.10).

### 20.8 Regeneration

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | committed in `40ec7e2e`: one chunk changed, `sources/index#the-sources-page:4`, from the src track's sentence on when Make primary and a bulk action wait; none added or removed; still 1,610 chunks, with the same five breadcrumb warnings. The docs track's pages (`TROUBLESHOOTING.md`, `RUNBOOK.md`, `USAGE.md`, `SECURITY.md`) are not in the corpus |
| `npm run gen:console-map` | no change |
| `npm run check:types` (with the backend interpreter) | no change; no drift (358 paths). No response field was added: the tracks change no API shape |
| `scripts/build_release_notes.py`, then `--check` | no change; current, 4 releases, newest update `0.2.2.2026-12-r21` |
| `scripts/build_key_guides.py --check` | current: 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py --check` | current: 18 use cases |

### 20.9 Gates on the merged head

Every gate below ran on `40ec7e2e`, the head after the three merges, the conftest comment and the
regenerated corpus; this note's commit after it changes records only.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 11:58:57 to 12:47:20 UTC, with the CI order run, the lanes of section 20.11 and the first two strict Console runs beside it) | **19,112 collected: 19,070 passed, 42 skipped, 0 failed, 0 errors**, in 2,901 s; 19 tests more than section 19.6's 19,051 passed, from the tracks' new tests (the kv track's 16 registry tests and the docs track's three new guard tests), with the same 42 skips. One warning, the `SecurityWarning` that `test_round4_wave2_poller_manager.py` prints on the earlier heads too; no test reached the 900 s faulthandler bound, and the slowest were an 88 s setup (`test_investigator_logs_corpus.py`) and a 42.5 s call (`test_chat_golden_set.py`). The run took 536 s more than section 19.6's 2,365 s, with the first two strict Console runs beside it this time (section 20.10) |
| Backend, the full suite once in CI order (`python -m pytest -q` from `backend`, the repository's `addopts` `-q --strict-markers`, proxy and AWS variables unset) | run from a detached scratch worktree of `40ec7e2e` (removed afterwards), 11:59:10 to 12:47:58 UTC, at the same time as the run above: **19,070 passed, 42 skipped, 0 failed**, exit 0, in 2,928 s, with the same one warning. With `-q` given twice pytest prints no summary line, so the counts are the progress marks (19,070 passed and 42 skipped, no failure or error mark) |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean with ruff 0.16.9, and with the CI pin 0.12.5 (`--no-cache`), which prints section 9's 12 warnings for the `E704` codes in `noqa` comments |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `40ec7e2e11bacf531ab1878e3e8a19b912aa18a7`, `2026-12-27T11:59:27Z`) | clean, 3,908 modules, no warnings, 286 chunks; entry chunk 310,547 B (section 20.12) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs, 12:21 to 13:08 UTC: each 1,090 files, 13,067 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, its 5 contract checks passed, nothing on stderr and no captured console output, exit 0, in 1,105, 929 and 766 s, the first two beside the backend runs (section 20.10); nine tests more than section 19.6's 13,058, the src track's nine new cases in `Sources.source-revisions.round21` (five in its first round and four in its second), in the same 1,090 files; the docs track's Console change is the `ConnectorPicker.keyboard` fixture and the card sentence it expects, so its count is unchanged |
| `npx tsc --noEmit` | clean (inside the build) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,610 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12-r21`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `e0dcc478`, images left out, and on every commit message since `dfbcd6bf` | 0 em or en dashes (649 commits up to `40ec7e2e`, and this note's commit) |
| Commit identity since `e0dcc478` | the 23 commits of this step up to `40ec7e2e` (the tracks' 18, the three merges, the conftest comment and the corpus) authored and committed by Claude with both trailer lines as their last two lines, and this note's commit |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 20.10 Failures and readings that are not merge seams

* **No merge seam showed.** Nothing failed that the merges or the regeneration caused: both full
  backend runs passed (the kv track's registry tests, the docs track's read-claim guard over the
  pages the src track also changed, the KGD manifest tests and the health docs test among them), the
  lanes passed, and the Console gates passed. The one conflict was two appended sections of
  `FIX/AS-BUILT.md` (section 20.6). The only commit besides the merges and the corpus is the
  conftest comment the records gave to this step (section 20.7), which changes no behaviour, so this
  step adds no seam fix commit.
* **The strict runs ran under load.** The first strict run started at 12:21 UTC, while both full
  backend runs were still going, and ran at a one-minute load of up to about 7.7 (7.33 when it
  ended); the second started at 12:39 and ended at 5.36; the third ran after the backend runs had
  ended and ended at 4.50 (section 20.9). All three passed with nothing on stderr, so the Sources
  save window case that failed under a load of 11 to 25 in section 19.2 did not show at these loads;
  as sections 15.5, 16.3, 18.7 and 19.7 found, a pass at a lower load proves little for a case that
  fails only under a higher one.
* **The backend runs took longer.** Each full run took about 2,900 s, against section 19.6's 2,365 s
  and 2,417 s, with the first two strict Console runs and the lanes beside them this time; no test
  reached the faulthandler bound, and the counts and the one warning are the same in both runs.

### 20.11 Lanes

Since `48744195`, where section 19.8 last ran the backend lanes, the backend has changed in code
(the four KV store registries in `backend/app/stores/` and the OpenSearch and Wazuh manifest text in
`connectors/`), in data (the regenerated corpus) and in tests (the kv track's new registry file, the
docs track's guards and checks, the conftest comment). No workflow, shell script, deploy file,
updater file, Dockerfile or requirements file changed (`git diff --stat 48744195 40ec7e2e` over
`deploy`, `updater`, `.github`, `scripts`, the shell scripts, the Dockerfiles and the requirements
files is empty). So the backend lanes ran again on the merged head `40ec7e2e`, the way section 9
records them, between 12:01 and 12:16 UTC beside the two backend runs: the backend interpreter
(Python 3.11.18) with the proxy and AWS variables unset, a fresh scratch PostgreSQL 16.15 cluster on
a loopback port (made with `initdb` and run as the mapped unprivileged user, as section 9 describes,
with the job's role, password and database) and Redis 7.0.15 on another with no persistence, both
stopped afterwards. No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (the backend logged its "IN-MEMORY store" and "RAG uses JSON cosine" warnings, as on `48744195`) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 20.1 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4); the two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`) |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped, in 8.5 s |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane` from the root | 64 ran, OK, none skipped |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 57 s with 74 ok lines, 37 for each scenario (the pinned v0.2.0 `57eab676` and self-forward scenarios), as in sections 18.8 and 19.8; the lane dropped its scratch databases (only `postgres`, `tlsoc` and the templates were left) |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 3 min 58 s beside the backend runs |
| Workflow and shell contracts, policy part | `check_ci_contract.py` and its unit tests in a venv holding the pins of `.ci/requirements.txt` (PyYAML 6.0.2, ruff 0.12.5); `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; 4 scripts, 0 failed |
| Python static correctness | ruff 0.12.5, the job's pin, `--select E9,F63,F7,F82 --no-cache` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts` | all checks passed, with section 9's 12 warnings for the `E704` code in `noqa` comments |
| Help Center and docs | with the pinned MkDocs toolchain (MkDocs 1.6.1, Material 9.6.19, mike 2.2.0): `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,610 chunks, with the five breadcrumb warnings and no other; 4 releases, newest update `0.2.2.2026-12-r21`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated) on a `git archive` of `40ec7e2e`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers and names `0.2.2.2026-12-r21` as its newest update |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run again, with section 15.6's readings standing, since no deploy, updater, workflow or shell
file changed: the deploy and updater contracts, and actionlint with ShellCheck. Not run here, as in
section 9: Bootstrap portability (it needs macOS Bash 3.2) and the release image builds (they need
the container registries).

### 20.12 Entry chunk

Stamped as CI builds it, with the full `npm run build`: **310,547 B** on `40ec7e2e`, 0 B from
section 19.9's 310,547 B on `48744195`, 8,439 B inside the 318,986 B budget and under the 400,000 B
ceiling, with 286 chunks and four module preloads, as on `48744195`. The src track's I72 code is in
the lazy Sources chunk, which grows from 32,054 B to 32,286 B (the src verifiers measured the same,
310,547 B at base and head); the kv track changes no Console file, the docs track changes one
Console test fixture, and the regenerated corpus is not in the entry. `bundle-first-paint` reads 43
of 43 with `REQUIRE_DIST_BUILD=1`. The 54 B of `48744195` stand under I71 (section 20.1). The row is
in `ENTRY-LEDGER.md`.

### 20.13 Open for the records

**I71 to I77 as built**

* **I71** is settled: the 54 B stand under W1 as a correctness fix, no allowance or reserve spent
  (section 20.1), and the `48744195` ledger row says so.
* **I72** is fixed by both verifiers, built narrower than its words (Make primary waits for the
  row's own save and for every save that leaves a source primary, not for an unrelated row's save,
  since a literal wait fails three NP-SRC-P7-V1-1 cases and no other save can refuse it or be
  refused by it), with the second round's moved and repeated bulk wait for NP-SRC-P8-W2-1 and
  NP-SRC-P8-V1-1, which the final verifier confirmed.
* **I73** is fixed by both verifiers, with the variant that lets a KV go (the store held by the KV,
  not by the registry) and the record that `engine/source_posture.py` has no finalize; NP-KV-V1-1 is
  done here (section 20.7).
* **I74, I75 and I77** are fixed by both verifiers. **I76** is fixed by the first verifier and
  **partly** by the final one (NP-DOCS-V6-2 and NP-DOCS-V6-3 below).

**For a ruling or an owner** (each found by a final verifier after its track's last round, so no
track fixed it)

* **NP-SRC-P8-V2-1** (minor, `pages/Sources.tsx`, predates I72): the list keeps one `busyId` for
  every row, so a row action's `finally` turns back on the switch and Make primary item of another
  row still saving; in the I72 switch case that window now opens every time, and a switch turned in
  it sends a save on the old revision, so whichever of the viewer's two saves lands second is
  refused with the notice that blames someone else (the Make primary, in the verifier's case;
  corrected by the I78 records, section 20.14). The proposed fix keeps a busy flag per row (a Set,
  or clearing only the id an action set) with a Console case. **Settled** by I79: the list holds the
  rows each action saves, one entry for each action and row, and each action releases only its own;
  Make primary also holds the primary source it demotes, and one a Make primary it waited for left
  primary, until its own save settles, a release point left for a ruling (sections 21.2, 21.3 and
  21.12).
* **NP-DOCS-V6-1** (minor, `docs/RUNBOOK.md`): the State store unreachable row now says flatly that
  the backend does not fall back to an in-memory store, but a client that cannot be built (for
  example a CA certificate path that does not exist) does, with `status` ok and `store_type`
  `InMemoryESClient`, as TROUBLESHOOTING section C says. The proposed fix names that case in the row
  and has the health docs test read it. **Settled** by I81: the row names the cases that run on the
  in-memory store, the `COMPATIBILITY.md` elasticsearch row and the comment on
  `Secrets.es_store_enabled` say the same, and the health docs test reads all three (sections 21.2
  and 21.3).
* **NP-DOCS-V6-2 and NP-DOCS-V6-3** (minor, `test_round21_help_center_docs.py`, why I76 reads
  partly): the second round's broad denials clear real claims in a sentence whose denial is about
  something other than a source (three sentences the base or round one caught are missed), and the
  natural denials of the verbs the guard reads ("does not pull", "isn't read", "is not polled yet",
  "nothing is pulled", "neither is read", "reads no data") are flagged as claims. No scanned page is
  affected today (99 pages, 0 flagged). The proposed fixes narrow the broad denials to clauses that
  name or refer back to a not-yet connector, add the natural denials, and add both sets of sentences
  to the shape test. **Settled** by I82: a broad denial counts only when its clause names, refers
  back to or contrasts Elasticsearch with a connector this backend cannot read, the natural denials
  count as denials, and the guard's limits are written in `FIX/AS-BUILT.md` section 18 and held by a
  test; the final verifier found two shapes those limits leave out (NP-DOCS-V8-1, sections 21.3 and
  21.12).
* **NP-DOCS-V6-4** (minor): stale enrichment provider counts of 19 remain in
  `docs/TROUBLESHOOTING.md` (lines 478 and 498, in the docs track's files), `COMPATIBILITY.md`
  (line 156) and the Help Center page `docs/intelligence/enrichment.md` (line 22), while the
  registry holds 38 and the I54 and I77 guard reads only `compatibility.md` and `SECURITY.md`. The
  proposed fix corrects TROUBLESHOOTING and extends the guard to it; `COMPATIBILITY.md` and the Help
  Center page need a ruling, being outside that track's files. **Settled** by I83, which rules on
  all three pages: TROUBLESHOOTING, the `COMPATIBILITY.md` Enrichment row and the Help Center page
  count the 38 providers and name the keyless ones on and off by default, and the registry guard
  reads all three; `DEPLOY.md` section 3.1 still says 17 (NP-DOCS-V7-2, section 21.12).

**Recorded by the tracks, left as they are**

* **src** (`SRC/AS-BUILT.md`, I72 and its second round): the primary source's Enabled switch turned
  while a Make primary on another row is in flight is built on the list's reading and refused, never
  written over, if it lands after (the switch does not wait); `canBePrimary` offers Make primary on
  a receiver a client outside the Console stored with ingest mode pull, which the server does not
  make primary (it answers 200 with `is_primary` false, and the Console warns "Only a pull source
  can be the primary source."), and narrowing it would mean editing `sources-primary.ts`.
  **Settled** by I79 and I80: the primary source's switch is held while a Make primary on another
  row saves, until that save settles, and a receiver whose manifest lists its ingest modes is no
  longer offered Make primary; a plugin receiver whose manifest lists none still is (sections 21.2
  and 21.12).
* **kv** (`FIX/AS-BUILT.md` section 16 and the verifiers): a Demo task still in flight can hold the
  Demo KV for a moment after Demo Mode is turned off (gone within 3 s in every try); a whole app
  state is held by the process-wide source read limiter until another app state configures it,
  outside I73 and bounded to one; an existing thread race can build a few extra stores under
  contention, on the base and the head alike, with `*_store_for` still synchronous. **Accepted** for
  0.2.2 by I85 as recorded, a watch item in ROADMAP section M (section 21.1).
* **docs** (`FIX/AS-BUILT.md` section 17): `COMPATIBILITY.md`'s state backend table and the comment
  on `Secrets.es_store_enabled` in `config.py` still claim the in-memory fallback when a cluster
  cannot be reached; the guard is a reading of sentences, not a parser ("OpenSearch saves, but like
  syslog it cannot be read yet" and "Neither Splunk nor OpenSearch is read" are flagged, and the
  final verifier found five claims with verbs outside the ruling still missed); `SECURITY.md`'s
  diagram keeps the third box's border rows, the row below them and the frame's bottom line one
  character shorter than the rows around them, since aligning them rewrites a row that holds dashes
  the house rules keep out of new lines; `docs/USAGE.md` section 32 still counts "39 auto-discovered
  `routes_*.py` feature routers" (the installed wheel discovers 57); the OpenSearch and Wazuh detail
  views repeat the card's first sentence; and the frozen Compose comment ("Pull sources today:
  Elasticsearch / OpenSearch / Wazuh") stays until the next updater base protocol, a known
  limitation under I77. **Settled** by I81 (the state backend table and the comment), I82 (the
  guard's limits written down in `FIX/AS-BUILT.md` section 18) and I84 (the diagram on fixed columns
  and the router count, 57); the repeated detail sentence and the frozen Compose comment stay, as
  I84 rules (section 21).

**Records (I78)**

* REC records I71 to I77 in the CHANGELOG (the visible changes: I72's Make primary and bulk waits,
  I73's registries letting a dropped KV go, and I77's manifest wording), the known limitations (the
  frozen Compose comment), ROADMAP section M (I72 to I77 ticked under their rulings, and unticked
  lines for the items above for a ruling or an owner and the recorded residuals), `INT.md` section
  20 (this section), AGENTS, HANDOFF and the Journal, with this section's figures (sections 20.9 and
  20.12), and names pull request 167 into `Testing`. Rules stays the only method that can be chosen
  until the G1 question is answered. **Done** (I78, section 20.14).
* Place the ten Journal entries of section 20.5 in `Journal.md`, in timestamp order. The docs
  worker's two entries did not reach this step; if REC receives them, they belong between the
  entries around them by their times. **Done** (I78): the ten, the docs worker's two, which reached
  the records step, and the merge step's entry, in timestamp order (section 20.14).
* The NP-SRC-P8-V1-1 residual is closed in code and in `SRC/AS-BUILT.md`, so REC carries no syslog
  port window line into ROADMAP section M, as the first src verifier asked. **Done** (I78): no such
  line is in section M.
* This step pushes nothing; pull request 167 holds `claude/round21`, and the commits of this step
  reach it when the orchestrator or the maintainer pushes the branch. **Done**: the branch was
  pushed to pull request 167 at `c38ef85e` (section 21.13).

### 20.14 The I78 records

The records step (ruling I78) ran on 2026-12-27 from 13:11 UTC on `5f176661`, with no code change.
It received the merge step's report, the same verifier record the merge step had and thirteen
Journal entries: the ten of section 20.5, the docs worker's two (10:26Z for its first round and
11:06Z for its second), which had not reached the merge step, and the merge step's own (13:11Z).
Against its copy of the verifier record it checked section 20.3 item by item: each track's first
and final verdict, every item's reasoning, every new problem with its evidence and proposed fix,
and the tests run are there in full, so nothing had to be added. A word comparison of the ten
entries of section 20.5 with the copies in its task found them identical. From the docs worker's
two entries it completed section 20.4 (that worker's two rounds, as far as the entries go) and
section 20.5's note, and it placed all thirteen in `Journal.md` with its own entry after them.

| Record | Change |
|---|---|
| `INT.md` section 19.10 | each item a ruling of I71 to I77 decided reads **Settled** with its ruling and a pointer to section 20: NP-SRC-P7-V2-1 (I72, narrower than its words, with NP-SRC-P8-V2-1 named as the case left), NP-BTIMING-V1-2 (I73, with the variant that lets a KV go), the 54 entry bytes (I71), the docs track's leftovers (I77, the frozen Compose comment a known limitation) and NP-DOCS-V4-1 to NP-DOCS-V4-3 (I74 to I76, I76 read as partly done by the final verifier); the pull request 166 item says pull request 167 now holds the later commits |
| `INT.md` sections 20.4, 20.5 and 20.13 | section 20.4 gains the docs worker's two rounds from their Journal entries; section 20.5 names the two entries; section 20.13's clause on NP-SRC-P8-V2-1 said a switch turned in the window is refused, where the final verifier's evidence shows that whichever of the viewer's two saves lands second is refused (the Make primary, in its case), and now says so; section 20.13's records items read **Done** |
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I72 and says what it does: Make primary also waits for a save in flight of the primary source it replaces and for another Make primary still saving, and a bulk action waits for the list's saves in flight right before each save and for any that start meanwhile; a new Fixed bullet records I73 (turning Demo Mode off or resetting it lets the Demo's key-value store go, where each Demo start left one more in the four registries, a Demo task still running holding it for a moment); the connector setup text bullet names I77, the OpenSearch and Wazuh descriptions and the OpenSearch index pattern help. The source saves bullet was rewrapped in its own commit with no word changed. The `[0.2.2]` placeholder heading and the other release sections are untouched; no compatibility line changes, since no API shape changed |
| `docs/releases/known-limitations.md` | a new Version 0.2.2 entry, "The frozen Compose file still names OpenSearch and Wazuh as pull sources" (I77); no other 0.2.2 entry was made untrue by I72 to I77 |
| `docs/releases/0.2.2.md` | the source saves line says Make primary also waits for a save of the primary source it replaces and a bulk action waits before each source it saves; the verification evidence reads `40ec7e2e` with section 20.9's figures and the 54 B accepted under W1 by I71; Pending says the commits after `79852774` ship in pull request 167, whose head `e0dcc478` passed the `CI passed` aggregate, and that the commits after `e0dcc478` wait for the push |
| `ROADMAP.md` section M | three lines ticked under their rulings (the source revisions left after I56 to I65 for NP-SRC-P7-V2-1, I72; the product leaks for NP-BTIMING-V1-2, I73; the documentation left after I59 to I62, I74 to I77), each naming the items it leaves open; three new unticked lines: the source saves left after I72 (NP-SRC-P8-V2-1, the primary's Enabled switch during a Make primary, `canBePrimary` on a receiver stored as pull, and the three residuals carried from the ticked line), the holders left after I73 (the read limiter, `demo_hunts`, a Demo task in flight, the thread race) and the documentation left after I74 to I77 (NP-DOCS-V6-1 to V6-4, the in-memory fallback claims, the diagram's border rows, the router count, the repeated detail sentence and the frozen Compose comment); no syslog port window line |
| `AGENTS.md` | the section 7 and 8 test count lines (19,112 collected, 19,070 passed; 13,067 passed), the section 10 ruling range (I1 to I77), the Round 21 baseline paragraph (`40ec7e2e`, section 20's figures, pull request 167, the items of section 20.13) and the Round 21 bullet (the cases I50, I56 and I72 cover in place of NP-SRC-P7-V2-1 as open, NP-SRC-P8-V2-1 as the case left, rulings I11 to I77, pull request 167) |
| `docs/HANDOFF.md` | the Round 21 status (pull request 166 merged as `e8adb96e`, pull request 167 open with the later commits, the gates on `40ec7e2e`), the open items of section 20.13 and the quick start counts |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I78, the INT row names section 20, the FIX row sections 16 and 17 and the SRC row the ruling I72 |
| `Journal.md` | the thirteen entries of this workflow in timestamp order, as written, then the records step's own entry |
| Knowledge corpus | regenerated in its own commit after these records (`f7dc9e99`): one chunk added (the new known limitation) and five of the 0.2.2 page changed, so 1,611 chunks, with the same five breadcrumb warnings |

**Read from the GitHub API, read only.** Pull request 167 is open, from `claude/round21` into
`Testing`, created on 2026-12-27 at 09:53 UTC, with `e0dcc478` as its head; that commit's `CI
passed` check run completed with success at 10:22 UTC.

**Said as built, not as ruled.** The records say what I72 does, which is narrower than its words:
Make primary waits for the row's own save and for every save in flight that leaves a source
primary, not for an unrelated row's save, as both src verifiers confirmed (section 20.2). Its task
summed I72 up as Make primary waiting for every save of the list in flight; no record says it was
built that way; section 19.13 gives the ruling's own words, and sections 19.10 and 20.13 say how it
was built.

Checks on the records: `check_docs` (103 pages), `check_version` (with and without the testing
channel), `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`),
`build_app_knowledge --check` (1,611 chunks), `build_key_guides --check` (12 ready guides, 2 held,
30 drawings) and `build_hunt_usecases --check` (18 use cases) pass; the backend record and docs
tests (the files matching docs, release, whats_new, records, changelog, journal, known_limit and
version, with `test_app_knowledge`, `test_shipped_content_portable`, `test_docs_hidden_characters`,
`test_round21_help_center_docs` and `test_round21_int_seams`, 33 files) gave 1,023 passed and 7
skipped; the ruff fatal set is clean; the read-claim guard flags nothing in the new known
limitation. The dash check over the records' diff from `5f176661` and their commit messages and a
search of the diff for local paths, addresses and email addresses print nothing, every prose line
the records add or rewrap is at most 100 characters where the file keeps that width, and the spine
diff against `dfbcd6bf` is empty.

**What the records cannot settle.** No ruling decides NP-SRC-P8-V2-1 or NP-DOCS-V6-1 to
NP-DOCS-V6-4, and `COMPATIBILITY.md` and `docs/intelligence/enrichment.md` need a ruling for
NP-DOCS-V6-4, so the records give the facts and leave each for a ruling; the residuals the tracks
recorded are unticked ROADMAP lines. The commits after `e0dcc478` reach pull request 167 when the
orchestrator or the maintainer pushes the branch; the records step pushes nothing. **Settled**
since: I79, I81, I82 and I83 decide those items and I85 accepts the kv track's holders (section 21),
and the branch was pushed to pull request 167 at `c38ef85e`.

Rules stays the only method that can be chosen until the G1 question is answered, and no record
says otherwise.

### 20.15 The I78 records review

A records verifier read the I78 records on `9623c891` (the ten records commits `a919a130` to
`9623c891` on top of the merge step's `5f176661`), read only: each I72, I73 and I77 claim against
the `Sources.tsx`, KV store and manifest diffs; the figures against sections 20.9 to 20.12; pull
requests 166 and 167 and the `CI passed` result for `e0dcc478` through the GitHub API, read only;
the ten entries of section 20.5 against `Journal.md` word by word; its own counts of the Journal
entries (14 new, ascending, no duplicate headings), the corpus chunks (1,610 to 1,611, one added
and five changed), the enrichment providers (38), the hunt use cases (18), the feature routers (57)
and the record test files; section 19.10's completeness; style and the generators. It marked I78
partly done: the records are accurate overall, every item of section 19.10 is settled or carried to
ROADMAP section M, and no record says a method other than Rules can be chosen. Its checks: the 33
record and docs test files gave 1,023 passed and 7 skipped; the ruff fatal set is clean;
`check_version` (with and without the testing channel), `check_docs` (103 pages),
`build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`),
`build_app_knowledge --check` (1,611 chunks, five breadcrumb warnings), `build_key_guides --check`
(12 ready, 2 held, 30 drawings), `build_hunt_usecases --check` (18) and `npm run docs:check` pass;
the spine diff and the dash check over the diff from `e0dcc478` and the commit messages are empty;
the added lines hold no retired word, model identifier, local path, address or email address;
every records commit carries the Claude identity and both trailer lines; and the CHANGELOG rewrap
commit changes no words. It found three minor accuracy slips (NP-REC-I78-1 to NP-REC-I78-3), each
fixed in the records; no code changed.

| Id | Record | Fix |
|---|---|---|
| NP-REC-I78-1 | `INT.md` section 20.14 | the paragraph "Said as built, not as ruled" said of I72's literal wording (Make primary waiting for every save of the list in flight) that no record says it, while section 19.13 gives that wording as its summary of the ruling, which is SIGNOFF's own ("every save of the list still in flight"); it now says no record says it was built that way, that section 19.13 gives the ruling's own words and that sections 19.10 and 20.13 say how it was built |
| NP-REC-I78-2 | `ROADMAP.md` section M ("Source saves left after I72"), `INT.md` section 20.13 ("Recorded by the tracks"); found while checking, the same claim in `INT.md` section 20.4 (the src worker's second round, "Left undone") and `SRC/AS-BUILT.md` (NP-SRC-P8-V1-1) | each said the server refuses Make primary on a receiver stored with ingest mode pull, or answers "Only a pull source can be the primary source.", where `upsert_source` keeps `is_primary` only for a pull source that is not a receiver and answers 200 either way, and the sentence is the Console's `PRIMARY_PULL_ONLY` warning, shown when the returned list does not confirm the source as primary (`sources-primary.ts` B46, `Sources.tsx` `setPrimary`); each now says the server does not make it primary, answering 200 with `is_primary` false, and the Console (the list, in the SRC note) warns |
| NP-REC-I78-3 | `AGENTS.md` Round 21 baseline; found while checking, the same slip in `docs/HANDOFF.md` (the Round 21 status) and `docs/releases/0.2.2.md` (Pending) | the baseline said the gates on `40ec7e2e` ran after the merges of rulings I71 to I77, HANDOFF named the I71 to I77 tracks and the 0.2.2 page the rulings I71 to I77 merges, while I71 is a ruling on the entry bytes with no track and no merge (section 20); the baseline now reads after ruling I71 on the entry bytes and the merges of I72 to I77 (the verifier's wording without the second "rulings", so the change stays inside the paragraph's six lines), HANDOFF names the I72 to I77 tracks and the 0.2.2 page the rulings I72 to I77 merges; the 0.2.2 page's "after rulings I71 to I77" stays, being true |

Each fixed passage is rewrapped at 100 characters to the end of its paragraph or bullet, with no
other word changed (a word diff of each commit shows only the fix). The fixes are `c5513754`
(NP-REC-I78-1), `b24cab5c` (NP-REC-I78-2) and `d830fdb3` (NP-REC-I78-3). The 0.2.2 page is in the
knowledge corpus, so it was regenerated in its own commit (`f54aeef4`): one chunk changed
(`releases/0.2.2#verification-evidence:2`), still 1,611 chunks with the same five breadcrumb
warnings; AGENTS, HANDOFF, ROADMAP and the research records are not in the corpus. Checks after the
fixes: `check_docs` (103 pages), `check_version` (with and without the testing channel),
`build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`),
`build_app_knowledge --check` (1,611 chunks), `build_key_guides --check` (12 ready guides, 2 held,
30 drawings), `build_hunt_usecases --check` (18 use cases), `check_ci_contract` (3 workflows, 3
shipping Dockerfiles) and `npm run docs:check` (app 0.2.2, docs 0.2) pass; the 33 record and docs
test files gave 1,023 passed and 7 skipped; the ruff fatal set is clean. The dash check over the
fixer's diff from `9623c891` and its commit messages prints nothing, and the spine diff against
`dfbcd6bf` is empty. The verifier's Journal entry and the fixer's are in `Journal.md` in timestamp
order.

Section 20.13's items for a ruling or an owner stand (NP-SRC-P8-V2-1, NP-DOCS-V6-1 to NP-DOCS-V6-4
and the residuals the tracks recorded), the commits after `e0dcc478` reach pull request 167 when
the orchestrator or the maintainer pushes the branch, which this step does not do, and Rules stays
the only method that can be chosen until the G1 question is answered. **Settled** since: rulings I79
to I85 decide those items (section 21), and the branch was pushed to pull request 167 at `c38ef85e`.

## 21. Rulings I79 to I85

SIGNOFF's last table (I79 to I86) rules on what sections 20.13 to 20.15 left open. I79 and I80 went
to the src track: the Sources list's busy rows (NP-SRC-P8-V2-1) and `canBePrimary` on a receiver
stored with ingest mode pull. I81 to I84 went to the docs track: NP-DOCS-V6-1 to NP-DOCS-V6-4 and
the leftovers that `FIX/AS-BUILT.md` section 17 recorded. I85 accepts the holders I73 left and needs
no track. I86 is REC's. Both tracks started from `c4dd6f57`, the sign-off of I79 to I86. `git fetch
origin Testing claude/round21` found nothing this branch lacks: `origin/claude/round21` is
`c38ef85e`, the head pull request 167 was pushed at, which `c4dd6f57` holds, and `origin/Testing` is
`e8adb96e`, the squash of pull request 166 that this branch merged as `6d9b9f24` (section 19.4), so
neither was merged again. This section records I85, the tracks, their verifiers, the two merges, the
regeneration, the gates and lanes on the merged head `028a6dd2`, the entry chunk and what is still
open for the records. It ran on 2026-12-27 from 15:27 UTC.

### 21.1 I85, the holders I73 left

The kv track recorded four holders that I73 did not remove (section 20.13, "Recorded by the
tracks"): the process-wide source read limiter keeps the last app state that configured it,
`demo_hunts` keeps the Demo it computed its reports on, a Demo task still running when Demo Mode is
turned off holds the Demo KV for a moment, and the existing thread race in `*_store_for` can build a
second store for one KV. I85 accepts them for 0.2.2 as recorded: each holds at most one state or
lasts a moment, and the race builds a second store for one KV only under threads. No track was given
them and no code changed; their ROADMAP section M line stays as a watch item, which is REC's (I86).

### 21.2 The two tracks

| Track | Rulings | Branch, head | Commits, in order |
|---|---|---|---|
| src | I79, I80 | `r21/p9-src`, `017f7b50` | `64b35f2c` I80, a backend test holds the manifest rule canBePrimary reads; `c442dbe8` I79 (NP-SRC-P8-V2-1), the Sources list holds the rows each action saves; `7fdccdb9` I80, Make primary is offered only where the server keeps it; `9721fb03` I79 and I80, the Sources page and USAGE say which rows are held and where Make primary is offered; `51865554` SRC notes, I79 and I80; `082e11b9` NP-SRC-P9-V1-1 (I80), the pages name the manifest that lists no ingest modes; `017f7b50` SRC notes, I79 and I80, the second round (NP-SRC-P9-V1-1) |
| docs | I81 to I84 | `r21/p9-docs`, `4fa943a7` | `7aa0d49a` I81 (NP-DOCS-V6-1), the pages name the cases that run on the in-memory store; `8b67bd7d` I82 (NP-DOCS-V6-2, NP-DOCS-V6-3), the read-claim guard narrows its broad denials; `dfa2f42c` I83 (NP-DOCS-V6-4), three more pages count the 38 enrichment providers; `15c37b0d` I84, the usage guide counts 57 feature routers and the SECURITY diagram lines up; `8a43c0ab` FIX AS-BUILT section 18, I81 to I84; `8feceaff` I81 (NP-DOCS-V7-3), the es_store_enabled comment scopes its in-memory sentences to the elasticsearch backend; `490ae94e` I82 (NP-DOCS-V7-1), section 18 records the three shapes I82 let through and rewords its first limit; `4fa943a7` FIX AS-BUILT section 18, the second round (NP-DOCS-V7-1 to NP-DOCS-V7-3) |

* **src.** On the Sources list (`pages/Sources.tsx`) `busyId`, one id for every row, is replaced by
  `busy`, a multiset of the row ids the row actions hold: `hold(ids)` adds one entry for each action
  and row and returns a release that removes only those, once, so an action that settles turns back
  on only what it held. The Enabled switch, Make primary and Remove hold their row until they
  settle; the switch's `disabled` and the row menu's Make primary read the list. Make primary also
  holds the primary source it demotes (the row the list reads as primary when it is confirmed, when
  that is another row and not a Demo row) and, beyond the ruling's words, any source a Make primary
  it waited for left primary; it lets those go when its own save settles rather than when the whole
  action ends, because holding them to the end fails the existing I47 case (section 21.3).
  `canBePrimary` (`pages/sources-primary.ts`) now also requires that a manifest which lists ingest
  modes lists pull; a manifest that lists none falls back to the row's own mode. The new
  `backend/tests/test_round21_primary_manifest_rule.py` holds that every registered connector (19: 3
  pull, 16 receivers) lists pull exactly when `upsert_source` would keep it primary and, since the
  second round, that the pages name the manifest that lists no ingest modes. Two Console fixtures
  that relied on the old offer were adapted; `Wizard.tsx` changed only in a comment.
  `docs/sources/index.md` and `docs/USAGE.md` say which rows are held and where Make primary is
  offered. The record is `SRC/AS-BUILT.md`, "I79 and I80" and its second round.
* **docs.** No product behaviour changes; the product code changed is the comment on
  `Secrets.es_store_enabled` in `backend/app/config.py`. The `docs/RUNBOOK.md` State store
  unreachable row, the `COMPATIBILITY.md` elasticsearch row and that comment say a store that cannot
  be reached fails its probe and does not fall back, while a missing key, `es_store_enabled` off or
  a client that cannot be built runs on the in-memory store with `status` ok and `store_type`
  `InMemoryESClient`; since the second round the comment scopes those sentences to the elasticsearch
  state backend and says the sqlite and postgres backends keep their state in SQL (I81). In the
  read-claim guard of `test_round21_help_center_docs.py` a broad denial counts only when its clause
  names, refers back to or contrasts Elasticsearch with a connector this backend cannot read, the
  natural denials of the guard's verbs count as denials and a sentence end ends a clause; one true
  USAGE line that the wider guard flagged now reads "C3 says" for "C3 reads"; `FIX/AS-BUILT.md`
  Table 18.1 holds the whole shape test before and after, and section 18 writes down the guard's
  limits, which a new test holds to the guard and to the record (I82). `docs/TROUBLESHOOTING.md`,
  the `COMPATIBILITY.md` Enrichment row and the Help Center page `docs/intelligence/enrichment.md`
  count the 38 registered providers and name the keyless ones on and off by default, held by the
  registry guard (I83). `docs/USAGE.md` section 32 counts 57 feature routers, held by a test that
  counts them, and the `SECURITY.md` diagram is redrawn on fixed columns without its two em dashes,
  held by the diagram width check (I84). The record is `FIX/AS-BUILT.md` section 18.

### 21.3 The verifiers' verdicts

The workflow record handed to this step holds, for each track, the first and the final verifier's
verdicts (each item's reasoning, the new problems with their evidence and proposed fix, the tests
run and the verifier's Journal entry), and then the track summary (each worker's second and first
rounds: head, commits, what changed per item, tests, what was left undone and the Journal entry).
Both arrived whole, for both tracks: nothing in them stops short. They are copied below in plain
prose, with the verifiers' and workers' scratch locations left out; the Journal entries are in
section 21.5.

**Sources list, first verifier** (`r21/p9-src`, base `c4dd6f57`, head `51865554`, the five commits
`64b35f2c` to `51865554`): I79 **fixed**, I80 **fixed**; one new minor problem, NP-SRC-P9-V1-1.

* **I79.** `busyId` is replaced by a multiset of held row ids. Each action adds its own entries and
  its release removes only those, once. The switch's `disabled` and the row menu's Make primary item
  read it. Make primary also holds the primary the list reads when it is confirmed, plus any source
  a waited-for Make primary left primary. The 4 new cases all fail with the base `Sources.tsx` in
  place and pass at `51865554` (28 of 28, three repeat runs). Without the chain hold only the chain
  case fails, and a plain set (a release that removes every copy) is caught by the chain case. In
  the browser, on the verifier's own seeded Demo with Demo Mode off, three Elasticsearch pull
  sources and a webhook created through the API and the saves held, the verifier's case: at the
  head, after the switch save and its reload, Quiet ES's switch and Make primary are disabled, a
  click sends nothing, both saves answer 200 and the list reads Quiet ES primary and Prod ES off; on
  the base both controls are enabled and the click sends a third save on the same revision, so one
  save is refused 409 with the notice that someone changed the source (in the verifier's run, the
  Make primary lost). The demoted case: at the head Prod ES's switch is disabled while the Make
  primary saves and a click sends nothing; on the base the click sends Prod ES `is_primary` true on
  the old revision. One deviation: the demoted row is released when the Make primary's save settles,
  not when the action ends. Holding it to the end fails the existing I47 case and two new ones,
  which the verifier reproduced. Once the save lands the list already holds the demoted revision, so
  this meets the ruling's purpose; the integrator should confirm it.
* **I80.** `canBePrimary` now also requires that a manifest which lists ingest modes includes pull.
  A manifest that lists none falls back to the row's own mode, a reasoned choice the brief asked
  for. The default registry holds 19 connectors: `elasticsearch`, `opensearch` and `wazuh` list only
  pull and are not receivers, and all 16 receivers list modes without pull, so the rule matches
  `upsert_source` (mode pull and not a receiver). The new backend file passes (2); mutating the
  webhook manifest to add pull fails it (webhook and hec flagged), and so does Wazuh listing only
  `push_http`; both were restored. The list case and the wizard case fail with the base
  `sources-primary.ts` and pass at the head; `Wizard.round14` (18) and `Wizard.sources.round16` (8)
  pass. The API accepts a webhook stored with ingest mode pull (200). In the browser on the base,
  Edge hook offered Make primary on the list and in the wizard, and a click got 200, `is_primary`
  false and the warning toast; at the head it is offered neither, while Lake ES still is, on the
  list, in the wizard and on the source page menu. The entry chunk, built with Vite stamped as CI
  does (the same stamp both times): 310,547 B with the base Console files and at the head, +0 B; the
  Sources chunk 32,286 B to 32,668 B. `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
* **NP-SRC-P9-V1-1** (minor, `docs/USAGE.md`). The two new public sentences say outright that a push
  receiver stored with ingest mode pull is never offered Make primary, but `canBePrimary` still
  offers it when the receiver's manifest lists no ingest modes. Evidence: `sources-primary.ts`
  returns `!source.demo && mode === 'pull' && (!modes.length || modes.includes(mode))`, and
  `ConnectorManifest.ingest_modes` defaults to an empty list (`backend/app/connectors/base.py`,
  `Field(default_factory=list)`), so a `tlsoc.connectors` plugin receiver that declares no modes and
  is stored as pull is still offered Make primary; the server then answers 200 with `is_primary`
  false. The SRC AS-BUILT note records this as a residual. USAGE.md says Make primary is offered
  only for a pull source whose connector can pull, "never for a push receiver another client stored
  with ingest mode pull", and `sources/index.md` says such a receiver "is not offered it". The 19
  built-in connectors all list modes, so only plugins are affected. Proposed fix: qualify both
  sentences (for example "never for a push receiver whose connector lists its ingest modes (every
  built-in connector does)"), or name the plugin exception; or rule that the Console treats a known
  manifest with no modes as not pull.
* **Tests run.** Console at `51865554`: `Sources.source-revisions.round21` 28 passed (four runs);
  with the base `Sources.tsx` in place, 4 failed and 24 passed (the four I79 cases); with the base
  `sources-primary.ts` in place, the I80 list case and the `Wizard.sources.round16` I80 case fail (2
  failed and 52 passed across the three files). Variants: the demoted row held to the end gives 3
  failures (the I47 case and two I79 cases); no chain hold fails 1; set semantics fail 1. The track
  suites (pages `Sources*`, `Wizard*` and `src/soc/sources`): 39 files, 460 passed, no act warnings
  or stderr. `tsc --noEmit` clean; eslint `--max-warnings 0` on the 6 changed files clean. Entry,
  Vite build stamped (`TLSOC_VERSION=0.2.2`, testing, a 40-character SHA, an ISO date, the same
  stamp): 310,547 B at base and head; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`;
  `dist` removed. Backend (proxy and AWS variables unset): the new manifest file 2 passed and fails
  under two manifest mutations (restored); with the 12 docs-reading files, 490 passed. Ruff
  `E9,F63,F7,F82` clean. `check_docs` 103 pages. `build_app_knowledge --check` stale only for
  `sources/index#source-lifecycle:0` and `:1` and `#the-sources-page:4` (expected, docs changed, not
  regenerated). Browser: the verifier's own seeded Demo with Demo Mode off, Playwright holding
  POSTs, on the base files and at the head: the verifier's case, the demoted case, and the webhook
  stored as pull on the list, in the wizard and on the source page. The Demo was stopped by its
  process group, and the venvs, docs bundle and caches it created were removed. Spine diff against
  `dfbcd6bf` empty. No dashes in the diff or the 5 commit messages; commit identity and trailers
  correct. Worktree left clean (only the ignored `node_modules`).

**Sources list, final verifier** (head `017f7b50`, the round-two commits `082e11b9` and `017f7b50`;
the verifier read `c4dd6f57..017f7b50` in full): I79 **fixed**, I80 **fixed**; one new minor
problem, NP-SRC-P9-V2-1.

* **I79.** `busyId` is replaced by a multiset, `busy`, with hold and release. The switch and the
  menu's Make primary read `busy.includes`. Make primary holds its own row until the action settles.
  It also holds the primary the list reads (another row, not a Demo row) and any primary a save it
  waited for left, and lets those go when its save settles. Tests: with the base `Sources.tsx` all 4
  new cases fail at the disabled assertions; at the head they pass, under three shuffle seeds and
  under CPU load. Mutations: dropping the waited-for hold fails only the queued case; plain set
  removal fails the queued case; holding the demoted row to the end fails the I47 case and 2 demoted
  cases, which confirms the worker's reason for the early release. Browser (the verifier's own Demo,
  Demo Mode off, three Elasticsearch pull sources and a webhook stored as pull, all through the API;
  Playwright holding POSTs). The busy row case on the base: after the switch save and its reload,
  Quiet ES's switch and Make primary were on; a click sent a third save; Make primary got 409,
  "Quiet ES was not made the primary source. Someone changed...", and Prod ES ended primary but off.
  The same case at the head: both controls off and the click sent nothing; two saves, both 200;
  toasts "Prod ES turned off" and "Quiet ES is now the primary source"; Quiet ES ends primary and
  Prod ES off. The demoted case on the base: Prod ES's click sent a save on the old revision and got
  409. At the head Prod ES was off while Make primary saved; once the save landed, with the reload
  held, its switch came back and a save there got 200 on the demotion's revision. The integrator
  must still confirm the early release by ruling.
* **I80.** Registry read: 19 connectors. `elasticsearch`, `opensearch` and `wazuh` list `['pull']`;
  the 16 receivers all list modes, and none lists pull. The new backend file passes 3 of 3. Changing
  manifests in memory makes the registry test fail: webhook listing pull (hec inherits it), Wazuh
  listing only `push_http`, and syslog listing none. The page test fails on the pages at `c4dd6f57`
  and at `51865554`, and passes at the head. The new list and wizard Console cases fail with the
  base `sources-primary.ts` and pass at the head. The API accepts a webhook stored with
  `ingest_mode` pull (200, `is_primary` false). Browser: on the base, Edge hook offered Make primary
  in the list menu (enabled) and in the wizard; at the head it is offered in neither, and Lake ES is
  still offered in both. Entry, stamped as CI builds it, the same stamp both times: 310,547 B at
  base and at head (+0 B, no ENTRY-LEDGER row); the new `canBePrimary` is in the entry; the Sources
  chunk grows from 32,286 B to 32,668 B. `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`.
  The pages now say what the code does: Make primary is offered when the manifest lists pull or
  lists no modes; no built-in receiver lists pull; a plugin receiver with no modes is offered it and
  warned. Whether a known manifest with no modes should read as not pull needs a ruling.
* **NP-SRC-P9-V2-1** (minor, `webui/src/soc/pages/Wizard.tsx`). The setup wizard's Data sources step
  still keeps one `busyId`, set only by `setPrimary`. Starting Make primary on a second row moves
  the flag: the first row's Make primary button is then enabled again while its save is in flight,
  and its Remove guard (`aria-disabled` when `busyId` is that row) is lifted. This is the
  NP-SRC-P8-V2-1 defect class, which I79 fixed only on the Sources list, and it predates this track:
  the wizard changed only in a comment. Evidence: a scratch Vitest case (deleted afterwards) built
  on the `Wizard.sources.round16` harness, with two Elasticsearch pull sources, Lake search (r2) and
  Quiet search (r3), and every upsert held. Make primary on Lake search: its button reads disabled.
  Then Make primary on Quiet search: Lake's button reads `disabled=false` and its Remove has no
  `aria-disabled`. A click on Lake's button sends a third upsert, so the calls are `[es-2,r2]`,
  `[es-3,r3]`, `[es-2,r2]`. When the first Lake save lands, the second is sent on a revision that is
  now stale, so it is refused with the notice that blames someone else. The code comment says the
  Remove guard prevents a removal racing the Make primary. Proposed fix: use the list's per-row hold
  in the wizard (a multiset of held ids, each action releasing only its own), or, smaller, disable
  every row's Make primary and Remove while any Make primary runs, as the Edit button already does
  with `busyId !== null`, with a Console case that fails before.
* **Tests run.** Console: at the head the 3 changed test files, 54 passed; the same files with the
  base `Sources.tsx` and `sources-primary.ts` in a scratch copy, 6 failed and 48 passed (the 4 I79
  cases, the I80 list case and the I80 wizard case); the track suites (pages `Sources*` and
  `Wizard*`, `src/soc/sources`), 39 files, 460 passed, no act warnings or stderr; the round21 file
  28 passed under each of three shuffle seeds; the I79 and I80 cases 5 passed under CPU load;
  mutations on the round21 file: no waited-for hold, 1 failed (the queued case); plain set removal,
  1 failed (the queued case); the demoted row held to the end, 3 failed (the I47 case and two
  demoted cases); `npx tsc --noEmit` clean; eslint `--max-warnings 0` on the 6 changed Console files
  clean. Backend (proxy and AWS variables unset): `test_round21_primary_manifest_rule.py` 3 passed;
  the page test fails on the pages at `c4dd6f57` and at `51865554` and passes at the head; the
  registry test fails for each of 3 manifest changes made in memory; ruff `E9,F63,F7,F82` clean;
  `check_docs` 103 pages; `build_app_knowledge --check` stale only for
  `sources/index#source-lifecycle:0` and `:1` and `#the-sources-page:4`, expected from the doc
  changes and not regenerated. Browser, the verifier's own seeded Demo with Demo Mode off and
  sources created through the API, base and head: the busy row case, the demoted primary case
  (including the reload window), and the webhook stored as pull on the list and in the wizard.
  Build: the entry stamped (0.2.2, testing, a 40-character SHA, an ISO date) 310,547 B at base and
  at head; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`. Other checks: spine diff
  against `dfbcd6bf` empty; no dashes in the diff from `c4dd6f57` or in the 7 commit messages;
  identity and trailers correct on all 7; no added Markdown line over 100 characters; no local
  addresses or paths. Cleanup: the worktree left clean (`dist`, the docs bundle, `.docs-venv`, the
  venv link and `__pycache__` removed; HEAD still `017f7b50`); the Demo stopped by its process
  group.

**Documentation, first verifier** (`r21/p9-docs`, base `c4dd6f57`, head `8a43c0ab`, the five commits
`7aa0d49a` to `8a43c0ab`): I81, I82, I83 and I84 **fixed**; three new minor problems, NP-DOCS-V7-1
to NP-DOCS-V7-3.

* **I81.** The verifier read `state._build_es_client` and the routes `_state_store_probe` and
  health, then built `AppState.create` itself. Keyed, with `es_ca_cert` pointing at a path that does
  not exist, the driver refuses it ("ca_certs parameter is not a path"), and the result is
  `InMemoryESClient`, the probe `(True, InMemoryESClient)`, health ok and ready 200. No key gives
  the same, and so does `es_store_enabled` off. A keyed client whose cluster cannot be reached stays
  `RealESClient`: probe False, health degraded, `state_store_connected` false, ready 503. The
  RUNBOOK row, the COMPATIBILITY elasticsearch row and the config comment (a comment-only change)
  say this, and the row keeps its TROUBLESHOOTING A and C pointer. Fail before, on a scratch head
  tree with one old text put back at a time: the base RUNBOOK fails both health tests, and the base
  COMPATIBILITY elasticsearch row alone fails the new test, as does the base `config.py` comment
  (both match `_STORE_TYPE_OLD`). All 31 pass after. A grep found no other unreachable-to-in-memory
  claim: the remaining ones are Redis cache fallbacks and the HANDOFF record, and
  `configuration.md`'s "cannot initialize ... can degrade" is true. One small scope gap in the
  comment is filed as NP-DOCS-V7-3.
* **I82.** The verifier pulled the shape test's sentences out of both trees with AST and ran the
  base and head guards on them. The 100 earlier sentences (49 claims, 51 true) give identical
  results, all right. Of the 11 new sentences, the base guard gets 0 right and the head 11. Table
  18.1 matches its run on all 111 rows. The head scans 99 pages and flags none. Run over the base
  pages, the head guard flags only the USAGE "C3 reads" line, which now reads "C3 says", true to
  `engine/source_test.py`, and nothing is excluded. Every probe recorded in section 18 reproduces.
  The verifier also wrote 50 sentences of its own (22 claims, 28 true): the base gets 24 wrong and
  the head 12. The head fixes 15, for example "isn't polled", "Nothing is read from OpenSearch yet",
  "only Elasticsearch is supported by the template loader" and "reads Elasticsearch only for its own
  state". Both get 9 wrong: "never polls", "Neither OpenSearch nor the Wazuh indexer is read yet",
  "cannot be polled", "won't be read", "not searched", "none of them is read" and claims with no
  comma. Three claims the base flagged now pass. These follow from the refers-back rule and the
  natural denials the ruling asked for, and fall under the recorded limit classes, but the record
  does not list them (NP-DOCS-V7-1).
* **I83.** The verifier's own count: `BUILTIN_PROVIDERS` holds 38 classes in 36 modules
  (`abusech.py` holds 3). Six are keyless and on by default: Shodan InternetDB, IPinfo Lite, RDAP,
  CIRCL, DShield and Onionoo. Four are keyless and off: Spamhaus, Cymru MHR, Robtex and crt.sh. Five
  keyed ones are on by default: AbuseIPDB, VirusTotal and the abuse.ch trio. TROUBLESHOOTING (bullet
  and pointer), the COMPATIBILITY row (its em dash gone, 1 to 0) and `enrichment.md` now give 38,
  name every provider and list the keyless ones correctly. ENVIRONMENT 2.7 names all 38: Round 3's
  19, with AbuseIPDB and VirusTotal in prose, the keyed ones by their environment variable and
  IPinfo listed twice, plus Round 11's 19, so the pointer is accurate. Fail before, with one page
  put back at a time: the base TROUBLESHOOTING fails (`['19','19']`), and so do the base
  COMPATIBILITY row alone (`['19']`) and the base `enrichment.md` (`['19']`). The guard ties the
  `_PROVIDER_WORDS` keys to the registry, so a new provider fails it. Earlier rounds' records are
  untouched. One stale current-guide count is left outside the three pages: DEPLOY.md section 3.1
  (NP-DOCS-V7-2).
* **I84.** `discover_feature_routers()` returns 57, and there are 57 `routes_*.py` files. USAGE
  section 32 says 57, with a colon in place of the dash. The new test calls the function and reads
  the page; the base USAGE fails it (`['39']` against `['57']`). Other counts in AGENTS, HANDOFF and
  `0.2.2.md` already say 57. The verifier measured the SECURITY diagram by character count and East
  Asian width. It has no wide characters, and every box character is ambiguous width, so it counts
  as 1. Rows 0 to 4 are 93 wide. Rows 5 to 8 are 82: free text that ends at the line down in column
  81, which lines up with the backend box's down tick on row 4. Frame rows 9 to 20 are all 89,
  against 87 to 89 before. With box characters and dashes stripped, the diagram's 84 words are
  identical before and after. `SECURITY.md`'s em dashes go from 67 to 65.
  `_security_diagram_misaligned` reports 16 problems on the old diagram and 0 on the new one, and
  three edits of the verifier's own each trip it: a top box row one short, the line down moved, and
  an inner box row one short. The card sentence and the frozen Compose comment are untouched.
* **NP-DOCS-V7-1** (minor, `docs/research/2026-12-round21/FIX/AS-BUILT.md`). Section 18 lists only
  what I82 fixed. It does not record that the new denials let three claim shapes through that the
  base guard flagged, and limit bullet 1 misdescribes its own probe. Evidence, base and head guards
  on the verifier's own sentences (the base flags, the head passes): "OpenSearch is queried, and
  neither is read by the router." (the neither refer-back); "OpenSearch is polled, and the Console
  reads no data from it." ("reads no data" with "it"); "OpenSearch is browsed in Logs, and it isn't
  read twice." (the new narrow "isn't read", the V5-3 rule). Bullet 1 says the hole is a refer-back
  word that "means something else", but in its probe ("... and it is never read twice.") "it" does
  mean OpenSearch and the denial is about something else. ROADMAP section M copies these limits.
  Proposed fix: reword bullet 1 to say the denial concerns something else (reading twice, another
  reader) though its word refers back, and add one line saying these three shapes pass the guard
  only since I82, with the three probes, so ROADMAP section M carries the trade-off.
* **NP-DOCS-V7-2** (minor, `DEPLOY.md`). Section 3.1 (Configure .env), the "More enrichment
  providers (Round 3, optional)" bullet, still says 17 providers. It names only three keyless
  default-on providers and lists only Round 3's keys, so it reads as current guidance with a count
  below the registry's 38. This predates I83 and sits outside the three pages the ruling named.
  Evidence: DEPLOY.md lines 170 to 178, "17 providers behind an EnrichmentProvider SPI. Keyless ones
  (Shodan InternetDB, IPinfo Lite, RDAP/DoH) are default-on"; the registry holds 38 classes, six
  keyless on and four keyless off; the verifier's grep over the current guides found no other stale
  provider count outside the earlier rounds' records the ruling keeps. Proposed fix: have the bullet
  give the registry's 38, or say Round 3 added 17 of the 38; name the six keyless providers on by
  default; point to ENVIRONMENT 2.7 for the Round 11 keys and the enrichment keys overlay;
  optionally add DEPLOY.md to the I83 registry guard.
* **NP-DOCS-V7-3** (minor, `backend/app/config.py`). The rewritten `es_store_enabled` comment scopes
  only its first sentence to the elasticsearch state backend. Its second sentence says that with no
  key, the switch off or an unbuildable client "the backend runs on an in-memory store ... and that
  data is not durable". On the PostgreSQL or SQLite state backend that is untrue: own state stays in
  SQL, and only `state.es` becomes `InMemoryESClient`. Evidence: `state._bootstrap_state_backend`
  and `_state_store_probe` use the SQL engine whenever `state_backend` is sqlite or postgres; the
  default agnostic Compose stack runs PostgreSQL with no Elasticsearch key, so `state.es` is
  `InMemoryESClient` while the state is durable. The RUNBOOK row says "On the Elasticsearch backend"
  and the COMPATIBILITY row is the elasticsearch row, so both are scoped; the comment is not.
  Proposed fix: begin the second sentence with "On the elasticsearch state backend" (a comment-only
  change), and let the I81 test assert that qualifier.
* **Tests run.** Backend, using the shared interpreter with the proxy and AWS variables unset:
  `test_round21_help_center_docs.py` 31 passed at the head and 29 on a scratch base tree; the head
  test file run against the base docs fails the scan, health, state store, enrichment and router
  tests, as expected; per-file fail before on a scratch head tree, one old text put back at a time:
  RUNBOOK (2 tests fail), the COMPATIBILITY elasticsearch row alone, `config.py`, the COMPATIBILITY
  enrichment row alone, TROUBLESHOOTING, `enrichment.md`, USAGE and SECURITY (16 problems) each
  fail; the docs, version, knowledge and enrichment set (21 files) 678 passed; the records, health
  and state backend set (15 files) 218 passed. The guard harness (the verifier's own, using both
  trees' `_read_claims`): the shape table's 111 sentences, the 100 earlier ones unchanged and all
  right, base 0 and head 11 right of the 11 new ones, Table 18.1 matching on all 111 rows; the scan
  of 99 pages, 0 flagged at the head; its 50 sentences, base 24 wrong and head 12 (15 fixed, 9 wrong
  in both, 3 newly wrong); all 12 section 18 probes reproduce as recorded. The I81 reproduction:
  `AppState.create` with a missing CA path, with no key, with the switch off and keyed but
  unreachable, reading the probe, health and ready. Counts: the enrichment registry 38, 36, 6 and 4;
  `discover_feature_routers` 57. The SECURITY diagram measured by character count and display width,
  its words identical and three edits of the verifier's own each caught by the check. Checks:
  `check_docs` passed, 103 pages; `check_version` consistent (0.2.2, docs 0.2); `build_app_knowledge
  --check` stale for one chunk only, `intelligence/enrichment#built-in-providers:0`, which is
  expected and left for the merge step; the ruff fatal selection clean; the spine diff against
  `dfbcd6bf` empty; the dash check over the diff and the commit messages 0; commit identity and both
  trailers 5 of 5; no model identifiers or local addresses in the diff. No Console file changed, so
  no entry bytes impact. The worktree's git status is clean and the scratch copies are removed.

**Documentation, final verifier** (head `4fa943a7`, eight commits, the round-two commits `8feceaff`,
`490ae94e` and `4fa943a7`): I81, I82, I83 and I84 **fixed**; one new minor problem, NP-DOCS-V8-1;
NP-DOCS-V7-2 still open, outside the track.

* **I81.** The verifier read `_build_es_client` and `_state_store_probe` and health itself, then
  built a full `AppState` for each case and read health, ready and the probe. No key,
  `es_store_enabled` off and an `es_ca_cert` path that does not exist all give `InMemoryESClient`
  (the last logs "Could not build real ES client (ca_certs parameter is not a path)"), with the
  probe `(True, InMemoryESClient)`, health ok and ready 200. A keyed client whose cluster refuses
  the connection keeps `RealESClient` and reads degraded, with `state_store_connected` false and
  ready 503 `not_ready`. SQLite with no key keeps `InMemoryESClient` as `es`, but the probe answers
  `SQLiteStateStore`. So every new sentence is true: the RUNBOOK row (it keeps its TROUBLESHOOTING A
  and C pointer and matches section C), the COMPATIBILITY elasticsearch row, and the `config.py`
  comment, which changes only comment lines and scopes its in-memory and degraded sentences to the
  elasticsearch backend. In a scratch copy each old text on its own fails the tests: the base
  RUNBOOK fails both health tests, and the base COMPATIBILITY row, the base comment and the
  round-one comment (`8a43c0ab`) each fail
  `test_the_state_store_pages_name_the_cases_that_run_in_memory`; the head passes. A grep of the
  operator docs finds no remaining claim that an unreachable cluster falls back; the remaining
  in-memory fallback lines are about the Redis cache.
* **I82.** The verifier loaded the guard from `c4dd6f57` and from the head. The base shape test
  passes under the head guard, so all 100 earlier sentences keep their results. The head shape test
  fails under the base guard at the first new claim. The base gets all 11 of the ruling's sentences
  wrong and the head none. All 11 limit probes behave as section 18 records on both guards. The page
  scan (99 pages): the base guard flags 0; the head guard flagged only the USAGE "C3 reads" sentence
  on the base pages and flags 0 on the head pages. "C3 says" is true, since the message comes from
  `engine/source_test.py`. Turning off the refers-back rule or the natural denials adds no page
  flag, so no page relies on the new rules. Of 43 sentences of its own, the head fixes 13 true
  sentences the base flagged and 1 claim it missed. Its new misses all fall in the recorded classes:
  "neither" or "it" referring back, and the narrow natural denials under the V5-3 rule. Examples are
  "OpenSearch is polled each minute, and the poller does not fetch secrets." and "its keys are not
  polled"; bullet 2 and the third shape cover these in substance. Two shapes are not recorded
  (NP-DOCS-V8-1). The limits test fails on the round-one record and with refers-back turned off.
* **I83.** The verifier's own count: `BUILTIN_PROVIDERS` and the registry manifests hold 38 classes
  with 38 names, in 36 provider modules (37 files less `_common.py`; `abusech` holds URLhaus,
  ThreatFox and MalwareBazaar). Six keyless providers are on by default (`shodan_internetdb`,
  `ipinfo`, `rdap`, `circl_hashlookup`, `dshield`, `onionoo`) and four are off (`spamhaus`,
  `cymru_mhr`, `robtex`, `crt_sh`). The keyed providers on by default are AbuseIPDB, VirusTotal and
  the abuse.ch trio, which matches the pages. TROUBLESHOOTING, the COMPATIBILITY row (now without
  its em dash) and the Help Center page give 38 and name the keyless providers correctly.
  ENVIRONMENT 2.7 does name all 38 (19 from Round 3 and 19 from Round 11), so the pointer is right.
  In a scratch copy the registry guard fails on each old page, on the old pointer alone and on the
  em dash alone, and passes at the head. One soft spot: a keyless provider dropped from a full list
  still passes, because its name stays in the keyless sentence. Still stale outside this track:
  DEPLOY.md section 3.1 "17 providers" (NP-DOCS-V7-2, already reported). The ENVIRONMENT Round 3 row
  and the SECURITY Round 3 summary are history.
* **I84.** `discover_feature_routers` mounts 57; there are 57 `routes_*.py` modules, each with its
  router. USAGE section 32 says 57 and opens with a colon. In a scratch copy
  `test_the_usage_guide_counts_the_feature_routers` fails on the base page, fails on the em dash
  alone, and fails when a 58th `routes_zz` module is added; it passes when restored. The verifier
  measured the SECURITY diagram by display width (East Asian width; the box characters are 1 wide).
  The three top boxes are 93 wide on every row, the connector rows 82, and the TRUST BOUNDARY 3
  frame 89 on every one of its 12 rows. Every box keeps its corner and side columns on each row, and
  the line down from the backend stays in column 81 down to its arrow. On the base the frame's sides
  were at columns 8 and 86 to 88. The diagram's words are unchanged (86 against 86); only the two em
  dashes and the broken left border's stray arrow are gone. The width check reports problems on the
  base diagram and none on the head. No other public page gives a stale router count; the ROADMAP
  line is the open records item.
* **NP-DOCS-V8-1** (minor, `docs/research/2026-12-round21/FIX/AS-BUILT.md`). Section 18's limits
  list, which ruling I82 says must write down what the guard still cannot read, leaves out two
  shapes. One is new since I82: the sentence-end clause break also splits at an abbreviation, so a
  true sentence with e.g., i.e. or etc. is flagged. The other predates I82: a denial about something
  else in a clause that itself names the connector clears a claim beside it. Evidence,
  `_read_claims` at `c4dd6f57` and at the head `4fa943a7`: "OpenSearch (e.g. version 2) is never
  read.", "OpenSearch, Wazuh indexer etc. are never read." and "OpenSearch, i.e. the not-yet
  connector, is never read." pass at the base and are flagged at the head; the `(?<=[.!?])\s` break
  leaves the broad denial in a clause with no name, no refers-back word and no contrast. "OpenSearch
  is polled, and OpenSearch keys are never read back.", its "are not read back" form, and "The Wazuh
  indexer is searched natively, and Wazuh indexer secrets are never read back." are missed on both,
  because `named(clause)` counts any denial. Bullets 1 and 2 cover only the refers-back and
  no-source versions. No scanned page has either shape today (0 flags over 99 pages). Proposed fix:
  add both shapes to the limits list in section 18 with these probes (the abbreviation one as
  "flags", new since I82; the named-clause one as "miss"), and add them to `_GUARD_LIMITS` so the
  limits test holds them, for ROADMAP section M under I86; optionally, keep e.g., i.e. and etc. from
  ending a clause in `_CLAUSE_BREAK`.
* **Tests run.** All runs used the shared interpreter with the proxy and AWS variables unset. At the
  worktree head (`4fa943a7`): `test_round21_help_center_docs.py` 32 passed; a wide set of 56 files
  passed 1,444, skipped 7, failed 0 (every docs, version, hidden-character, records, enrichment, KGD
  manifest, health, `routes_health`, `runtime_health`, `state_backend_e2e`, round 5 coupling and
  w0f, `int_seams` and knowledge test). Scratch copies of `c4dd6f57` and the head, fail before: each
  old text put back on its own fails its test (RUNBOOK, COMPATIBILITY, the config comment both base
  and round one, TROUBLESHOOTING, the old pointer alone, the COMPATIBILITY em dash alone, the Help
  Center page, SECURITY, USAGE, the USAGE dash alone, a 58th router module, the round-one AS-BUILT,
  and refers-back turned off), and each passes when restored. Guard cross-runs: the base shape test
  passes under the head guard; the head shape test fails under the base guard; base 11 of 11 wrong,
  head 0; all 11 limit probes behave as recorded; 43 sentences of its own plus 8 more probes; page
  scan, base pages and the base guard 0 flags, base pages and the head guard 1 (the USAGE C3 line),
  head pages 0 under both, and 0 new flags with refers-back or the natural denials turned off. I81:
  a live `AppState` probe of five cases (health, ready, probe). The registry count: 38 classes in 36
  modules, 6 keyless on and 4 keyless off. `discover_feature_routers`: 57. The SECURITY diagram:
  widths and columns per row, and word content compared. Checks: `check_docs` passed (103 public
  pages); `check_version` consistent (app 0.2.2, docs 0.2); `build_app_knowledge --check` reports
  one stale chunk, `intelligence/enrichment#built-in-providers:0`, expected since the docs changed
  and left for the merge step; ruff fatal clean; the spine diff against `dfbcd6bf` 0 lines; the dash
  check 0 in the diff and 0 in the commit messages; all 8 commits with the right identity and both
  trailers; added prose lines 100 characters or fewer; no Console file changed, so tsc, eslint and
  Vitest were not run and the entry bytes are unaffected. The worktree's git status is clean and the
  scratch copies were removed.

### 21.4 The workers' rounds

The track summary's account of each worker's rounds, as it arrived, in plain prose, first rounds
first; the commits are in section 21.2.

**Sources list, first round** (head `51865554`, the commits `64b35f2c`, `c442dbe8`, `7fdccdb9`,
`9721fb03` and `51865554`).

* **I79** (`Sources.tsx`). `busyId` is replaced by `busy`, a list of held row ids with one entry per
  action and row. `hold(ids)` returns a release that runs once and removes only its own entries. The
  Enabled switch, Make primary and Remove hold their row until they settle, after their reload as
  before. The switch's `disabled` and the row menu's Make primary item read the list. Make primary
  also holds the primary source the list reads as primary when it is confirmed (another row, not a
  Demo row). Two deliberate readings. First, the demoted source is released when the Make primary's
  save settles, not when the whole action settles: holding it to the end breaks the existing I47
  case "accepts the list's next save of the demoted source before the reload lands" (shown: that
  variant fails I47 and the two demoted cases); once the save lands the list already holds the
  demoted revision (`patchSource` with `demoted`). Second, beyond the ruling's words, it also holds
  a source that a save it waited for left primary: the chained case, Make primary on Lake ES still
  saving when Make primary on Quiet ES is confirmed, so Quiet ES's demotes Lake ES. Tests, 4 new
  cases (the verifier's case, the demoted primary, two rows' switches, the chain): with the base
  `Sources.tsx` all 4 fail (case three first at Lake ES's switch; a scratch copy without that line
  fails at "Quiet ES stays disabled after Lake settles"); without the chain line only the chain case
  fails; at the head 28 of 28. The bulk action is unchanged.
* **I80.** The backend test comes first: `backend/tests/test_round21_primary_manifest_rule.py`. All
  19 registered connectors (3 pull, 16 receivers) list their ingest modes and list pull exactly when
  they are not receivers; the route keeps `is_primary` exactly when the manifest lists pull; no
  connector breaks the rule. Mutations caught by both tests: webhook also listing pull, and Wazuh
  listing only `push_http`. `canBePrimary` now takes `{ ingest_modes: modes = [] } = {}`, with `mode
  = ingest_mode || modes[0]`, and returns `!demo && mode === 'pull' && (!modes.length ||
  modes.includes(mode))`. A manifest with no ingest modes falls back to the row's own mode, chosen
  because the server defaults such a connector to pull and decides by `is_receiver`, which the
  Console cannot see; refusing would hide Make primary for a plugin pull connector that declares no
  modes. New tests: the list case (a webhook stored as pull has no Make primary, Lake ES has it) and
  the wizard case, both failing with the base `canBePrimary` and passing at the head. Two fixtures
  relied on the bug and were adapted: the NP-SRC-P8-V1-1 same-row syslog case now uses a syslog
  manifest that lists no modes, and `Wizard.round14` "does not offer Remove while Make primary runs"
  now uses an Elasticsearch pull row; both pass on base and head. `Wizard.tsx`: comment only.
* **Browser check** (the worker's own seeded Demo, Demo Mode off, sources created through the API,
  Playwright holding saves). At the head: Edge hook offers no Make primary; in the verifier's case
  Quiet ES's switch and Make primary stay disabled after the switch reload, a click sends nothing,
  and both saves answer 200. On the base: Edge hook is offered Make primary, and the click sends a
  third save that gets 409 with the notice that blames someone else.
* **Entry.** 310,547 B on base and at the head (+0 B). The first form with optional chaining was +42
  B and was replaced. The Sources chunk went from 32,286 B to 32,668 B. `bundle-first-paint` 43 of
  43 with `REQUIRE_DIST_BUILD=1`. Docs: `sources/index.md` and `USAGE.md`; the note is
  `SRC/AS-BUILT.md` "I79 and I80".
* **Tests.** Console: `tsc --noEmit` clean; eslint `--max-warnings 0` on 6 changed files clean;
  `Sources.source-revisions.round21` 28 passed (the base files 5 failed, 23 passed);
  `Wizard.sources.round16` 8 passed (1 failed with the base `canBePrimary`); `Wizard.round14` 18
  passed; the track suites (pages `Sources*` and `Wizard*`, `src/soc/sources`) 39 files, 460 passed,
  no act warnings or stderr; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1` on a stamped
  build. Backend (proxy and AWS variables unset): the new file 2 passed; with the 12 files that read
  `sources/index.md` or `USAGE.md`, 490 passed; `test_app_knowledge*` 228 passed. Ruff
  `E9,F63,F7,F82` clean. `check_docs` 103 pages. `build_app_knowledge --check` stale only for
  `sources/index#the-sources-page:4`, `#source-lifecycle:0` and `:1` (expected, docs changed; not
  regenerated). The spine diff against `dfbcd6bf` empty; the dash check over the diff and the 5
  commit messages empty. The Demo stopped by its process group; `dist`, the docs bundle, the docs
  venv, the venv link and the caches removed; the worktree clean.
* **Left undone.** No ENTRY-LEDGER row: I80 adds 0 entry bytes. Not regenerated, as instructed: the
  knowledge corpus and manifest (3 `sources/index` chunks stale), the Console map and generated
  types. Residuals recorded in the note: a plugin receiver whose manifest lists no ingest modes and
  is stored as pull is still offered Make primary (the server answers 200 with `is_primary` false
  and the list warns); a row's switch turned during a bulk save of that row is still built on the
  list's reading (bulk does not hold rows, as ruled). The demoted-source hold ends at the Make
  primary's save rather than at the end of the action, narrower than the ruling's "until it
  settles", and needs to be confirmed or overruled; the reason is that holding it to the end fails
  the existing I47 case.

**Sources list, second round** (head `017f7b50`, the commits `082e11b9` and `017f7b50`).

* **I79.** The verifier marked it fixed and the worker changed nothing. Its deviation still needs
  the integrator to confirm it by ruling: the demoted primary is released when the Make primary's
  save settles, not when the whole action ends, because holding it to the end fails the existing I47
  case.
* **I80.** The verifier marked it fixed; `canBePrimary` is unchanged. The verifier called the
  fallback for a manifest with no ingest modes a reasoned choice; treating a known manifest with no
  modes as not pull would need a ruling.
* **NP-SRC-P9-V1-1** (minor, docs), fixed. Both pages now say Make primary is offered for a source
  stored with ingest mode pull whose connector's manifest lists pull or lists no ingest modes; that
  every built-in connector lists its modes and no built-in push receiver lists pull, so a built-in
  receiver another client stored as pull is never (USAGE) or not (`sources/index`) offered it; and
  that a plugin receiver whose manifest lists none is offered it, and choosing it leaves it not
  primary with the pull-only notice. Pages: `docs/USAGE.md` (the Sources page paragraph) and
  `docs/sources/index.md` (Source lifecycle). Checked against the code:
  `ConnectorManifest.ingest_modes` defaults to `[]`; a missing manifest reads as one with no modes;
  both lists warn with `PRIMARY_PULL_ONLY`. A third case in
  `backend/tests/test_round21_primary_manifest_rule.py`,
  `test_the_pages_name_the_manifest_that_lists_no_ingest_modes`, checks that a `ConnectorManifest`
  built without modes lists none, that each page's paragraph about Make primary and ingest mode pull
  contains "lists no ingest modes", and that each clause (split on `.`, `;` and `,`) that says a
  receiver stored with ingest mode pull is never or not offered it names a "built-in receiver". Fail
  before and pass after: the pages as `51865554` left them fail at the USAGE paragraph; the old
  pages with "A manifest that lists no ingest modes." appended still fail, at the clause "never for
  a push receiver another client stored with ingest mode pull"; USAGE's new clause without
  "built-in" fails at that clause, and the same for `sources/index`; at the head 3 of 3 pass. A
  first, sentence-level form of the check passed while the clause was unqualified, because another
  clause of the sentence said "built-in"; it was tightened to clause level before committing. The
  SRC AS-BUILT note "I79 and I80" records the second round.
* **Tests.** Backend (proxy and AWS variables unset): the manifest rule file 3 passed; it and the 12
  docs-reading files 491 passed (the first round's 490 and the new case); `test_app_knowledge*` 228
  passed. Checks: ruff `E9,F63,F7,F82` clean; `check_docs` 103 pages; `build_app_knowledge --check`
  stale only for `sources/index#source-lifecycle:0` and `:1` and `#the-sources-page:4`, expected
  because the docs changed, not regenerated. Console (no Console file changed this round): `npx tsc
  --noEmit` clean; eslint `--max-warnings 0` on the track's 6 Console files clean; the track suites
  (pages `Sources*`, `Wizard*`, `src/soc/sources`) 39 files, 460 passed, no act warnings or stderr;
  the entry chunk, Vite build stamped as CI builds it (0.2.2, testing, a 40-character SHA, an ISO
  date), 310,547 B, the same as base and `51865554`, so +0 B, with the Sources chunk 32,668 B;
  `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`. Other checks: the spine diff against
  `dfbcd6bf` empty; no dashes in the diff from `c4dd6f57` or in the commit messages; commit identity
  and trailers correct. `dist`, `.docs-venv`, the ruff caches and the `__pycache__` folders the
  worker created were removed; the worktree clean apart from `node_modules`.
* **Left undone.** Not regenerated, as instructed: the knowledge corpus and manifest (3
  `sources/index` chunks), the Console map and the generated types. Rulings needed: confirm or
  overrule I79's release of the demoted row at the Make primary's save; decide whether the Console
  should treat a known manifest with no ingest modes as not pull (today it falls back to the row's
  own mode, and the pages now say so). Residuals unchanged: a plugin receiver with no modes stored
  as pull is offered Make primary (the server answers 200 with `is_primary` false and the list
  warns); a switch turned during a bulk save of that row is still built on the list's reading.

**Documentation, first round** (head `8a43c0ab`, the commits `7aa0d49a`, `8b67bd7d`, `dfa2f42c`,
`15c37b0d` and `8a43c0ab`).

* **I81.** The worker confirmed the behaviour on this tree before editing. With `es_ca_cert` set to
  a missing path, `_build_es_client` returns `InMemoryESClient`, the probe answers `(True,
  InMemoryESClient)` and health reads ok. A keyed client whose cluster cannot be reached stays
  `RealESClient` and reads degraded. The RUNBOOK State store unreachable row now says that a store
  that cannot be reached does not fall back. It also names the three cases that do run in memory,
  with `status` ok and `store_type` `InMemoryESClient`, and keeps its pointer to sections A and C.
  The COMPATIBILITY elasticsearch row and the `es_store_enabled` comment in `config.py` (a comment
  only) say the same. A new neighbour test,
  `test_the_state_store_pages_name_the_cases_that_run_in_memory`, builds the three cases and reads
  all three texts; `_STORE_TYPE_OLD` gains the two old phrases. Fail before: the old RUNBOOK row
  fails both health tests, and the old COMPATIBILITY row and the old comment each fail the new test.
  All pass after.
* **I82.** The narrow denials keep the V5-3 rule and gain the natural denials: does not or doesn't
  pull, fetch, poll or read; is not polled; isn't read, pulled, fetched or polled. The broad denials
  are never read, only Elasticsearch is read or supported, Elasticsearch is the only, reads
  Elasticsearch only, nothing or no data is pulled, neither is read, and reads no data. A broad
  denial now counts only when its clause names a not-yet connector, refers back to one (it, them,
  neither, the source) or contrasts Elasticsearch with one; contrast means no other clause names a
  not-yet connector beside a read verb. A sentence end now also ends a clause. The 3 claims and 8
  true sentences joined the shape test. FIX AS-BUILT Table 18.1 holds the whole table before and
  after: all 100 earlier sentences keep their results (49 claims flagged, 51 true sentences pass);
  on the 11 new sentences the base guard is wrong on all 11 and the new guard on none. With the base
  `_NOT_READ` and `denied()` put back in place, the shape test fails on the first new claim. The
  scan covers 99 pages: the base guard flags 0, and the new guard flagged one true USAGE line ("C3
  reads ..."), reworded to "C3 says", so 0 are flagged now, with nothing excluded. The guard's
  limits are written in AS-BUILT section 18, each with a probe sentence.
* **I83.** The worker's own count: 38 classes in 36 files (`abusech` holds 3), six keyless providers
  on by default and four keyless off. TROUBLESHOOTING (the bullet and its pointer), the
  COMPATIBILITY row (its em dash removed) and `enrichment.md` now give 38. The pages that list
  providers name all 38, plus the keyless ones on and off by default. ENVIRONMENT 2.7 does name all
  38, so the pointer stays and that page is unchanged. The registry guard now reads all three pages
  (`_PROVIDER_WORDS` must match the registry's names). Fail before: each old page fails, and so does
  the old pointer on its own; pass after. Earlier rounds' records are untouched.
* **I84.** `discover_feature_routers` returns 57. USAGE section 32 now says 57 and its opening uses
  a colon instead of the dash; the new test `test_the_usage_guide_counts_the_feature_routers` fails
  on the old page (39 against 57). The SECURITY diagram is redrawn on fixed columns with its content
  kept: the browser box is wider so it holds (React/Tailwind), the backend box and the line down
  from it keep their columns, the frame has its sides on every row, all 89 characters wide, the
  third box's borders line up, and both em dashes are gone. The new `_security_diagram_misaligned`
  check reads every frame row, every box's sides and the line down from the backend box: 16 problems
  on the old diagram, 0 now. The card sentence (SRC2 X7) and the Compose comment are untouched.
* **Tests.** Backend, run with the shared interpreter and the proxy and AWS variables unset:
  `test_round21_help_center_docs.py` 31 passed (29 at base); 34 files in one run, 819 passed and 3
  skipped (the docs, version, hidden-character and connector manifest tests, the enrichment
  registry, provider and key tests, `test_app_knowledge`, `test_round5_coupling_routes`, and every
  test that reads a changed page); rerun after the record, `test_docs_hidden_characters`,
  `test_round21_help_center_docs` and `test_docs_round16_integration`, 45 passed. Checks:
  `check_docs.py` passed (103 public pages); `check_version.py` consistent (0.2.2, docs 0.2); the
  ruff fatal selection clean; the spine diff against `dfbcd6bf` 0 lines; the dash check 0 in the
  diff from `c4dd6f57` and 0 in the commit messages; prose lines in AS-BUILT section 18 all 100
  characters or fewer; identity and both trailers correct on all 5 commits. `build_app_knowledge.py
  --check` reports the corpus stale for one chunk, `intelligence/enrichment#built-in-providers:0`,
  expected because I83 changed that Help Center page; the merge step regenerates it and nothing was
  committed. No Console file changed, so tsc, eslint and Vitest were not run; no Demo was started.
* **Left undone.** Nothing in scope. Notes for the merge step: the knowledge corpus and manifest
  need regenerating for `docs/intelligence/enrichment.md`; I82 changed one USAGE line outside the
  named I82 files ("C3 reads" became "C3 says") because the wider guard flagged it, the rule being
  that a flagged page is corrected and never excluded; I82 also made "reads Elasticsearch only" a
  broad denial, the like of "only Elasticsearch is read", since without it "OpenSearch is polled
  each minute, and the router reads Elasticsearch only." would pass; the guard's remaining limits
  are in FIX AS-BUILT section 18 as the residuals for ROADMAP, each shown by a probe sentence; the
  `.docs-venv` the knowledge check created and the scratch copies were removed, and the worktree is
  clean.

**Documentation, second round** (head `4fa943a7`, the commits `8feceaff`, `490ae94e` and
`4fa943a7`). The verifier found I81 to I84 fixed, and the worker left them as they were. It fixed
the two new problems inside the track's scope; the third is outside it.

* **NP-DOCS-V7-3** (`8feceaff`), the comment on `Secrets.es_store_enabled` in
  `backend/app/config.py` (a comment-only change). The sentences about the in-memory store and the
  degraded probe now open with "On the elasticsearch state backend" and "On that backend". A new
  last sentence says the sqlite and postgres backends keep their own state in SQL either way, and
  the health probe reads the SQL store, which matches `_state_store_probe`. The I81 test now builds
  the in-memory client and checks that the probe still answers `SQLiteStateStore` or
  `PostgresStateStore` on those backends; it also checks that every comment sentence naming the
  in-memory store or "reads degraded" opens with the elasticsearch scope, and that the SQL sentence
  is there. Fail before: with the old comment put back, the test fails; run alone, the scope check
  finds 2 unscoped sentences and no SQL sentence. Restored, 3 of 3 health and state store tests
  pass.
* **NP-DOCS-V7-1** (`490ae94e`), FIX/AS-BUILT section 18. Limit bullet 1 now says the word refers
  back to the connector but the denial is about something else, such as reading twice or another
  reader. A new paragraph names the three shapes the `c4dd6f57` guard flagged and I82 lets through,
  each with its probe ("neither is read by the router", "reads no data from it", "it isn't read
  twice"), for ROADMAP section M (ruling I86); the worker reproduced all three (the base guard flags
  them and the head guard clears them). The new
  `test_the_guard_limits_recorded_in_section_18_still_hold` checks each of the 11 recorded probes in
  two ways: it behaves as recorded under the guard (8 claims cleared, 3 true sentences flagged), and
  the record quotes it; it also requires the new bullet 1 wording. Fail before: on the old record it
  fails at the first of the three new probes, and with only the old bullet 1 put back it fails on
  that wording. It passes now.
* **NP-DOCS-V7-2**, DEPLOY.md section 3.1, not changed: DEPLOY.md is outside the track's named
  pages, so the worker reported it instead of editing it. It confirmed the registry: 38 classes in
  36 modules; six keyless providers on by default (`shodan_internetdb`, `ipinfo`, `rdap`,
  `circl_hashlookup`, `dshield`, `onionoo`) and four off (`spamhaus`, `cymru_mhr`, `robtex`,
  `crt_sh`). The bullet says "17 providers" and names only three keyless providers as on by default.
  The second-round note at the end of section 18 (`4fa943a7`) records all three.
* **Tests.** Backend, the shared interpreter with the proxy and AWS variables unset: 34 files, 885
  passed, 0 skipped, 0 failed (the docs, version and hidden-character tests and
  `test_app_knowledge`; the enrichment registry, provider, key, settings and copy tests and the KGD
  manifests; `test_round21_help_center_docs.py`, 32 passed, the first round's 31 and the new limits
  test; every records test that reads a changed page, the round 12, 15, 16, 17 and 18 records,
  `int_seams` and `start_runbook_trials`; `test_round5_coupling_routes` and
  `test_round5_w0f_config_endpoints`; and the health and state backend tests, `routes_health`,
  `state_backend_e2e`, `runtime_health` and `health_instrumentation`). Checks: `check_docs.py`
  passed (103 public pages); `check_version.py` consistent (app 0.2.2, docs 0.2); the ruff fatal
  selection clean; the spine diff against `dfbcd6bf` 0 lines; the dash check 0 in the diff from
  `c4dd6f57` and 0 in the commit messages; all 8 commits with the right identity and both trailers;
  prose lines added to AS-BUILT 100 characters or fewer; the worktree clean, scratch files and
  `dist` removed. Not run: the knowledge check again (this round changed no Help Center page, so the
  one stale chunk of the first round, `intelligence/enrichment#built-in-providers:0`, is unchanged
  and left for the merge step), and tsc, eslint and Vitest (no Console file changed).
* **Left undone.** One item for the integrator: NP-DOCS-V7-2, DEPLOY.md section 3.1, outside the
  track's named scope. Suggested fix: the bullet gives the registry's 38 (or says Round 3 added 17
  of the 38); it names the six keyless providers on by default (Shodan InternetDB, IPinfo Lite,
  RDAP, CIRCL, DShield, Onionoo) and the four off (Spamhaus, Team Cymru MHR, Robtex, crt.sh); it
  keeps the abuse.ch key sentence and points to `docs/ENVIRONMENT.md` section 2.7 for the Round 11
  keys; optionally, the I83 registry guard also reads DEPLOY.md, whose stale-count pattern catches
  "17 providers". Notes for the merge step: the knowledge corpus still needs regenerating for
  `docs/intelligence/enrichment.md`; the new limits test reads FIX AS-BUILT section 18, so a later
  edit to those probes must keep the record and the test in step.

### 21.5 Journal entries in the record

The record carries eight Journal entries: the src and docs workers' entries for both rounds and the
src and docs verifiers' entries for both rounds. They are copied here as they arrived, in timestamp
order, each heading set as a bold line, for REC to place in `Journal.md` (I86) with this step's own
entry.

> **2026-12-27 14:28Z, docs track worker (I81 to I84), docs leftovers: fallback cases, guard
> denials, provider and router counts, SECURITY diagram**
> - Context: Rulings I81 to I84 on track r21/p9-docs from c4dd6f57, covering the docs final
>   verifier's NP-DOCS-V6-1 to NP-DOCS-V6-4 and the leftovers that FIX AS-BUILT section 17 recorded.
> - Did: I81: the RUNBOOK State store unreachable row, the COMPATIBILITY state backend row and the
>   es_store_enabled comment in config.py (a comment only) say that a store that cannot be reached
>   does not fall back. They also say that a missing key, es_store_enabled off or a client that
>   cannot be built runs in memory, with status ok and store_type InMemoryESClient. A new health
>   docs test holds all three. I82: in the read-claim guard a broad denial counts only when its
>   clause names, refers back to, or contrasts Elasticsearch with a connector this backend cannot
>   read. The natural denials of the guard's verbs now count, and a sentence end ends a clause. The
>   verifier's 3 claims and 8 true sentences joined the shape test, and all 100 earlier sentences
>   keep their results. One true USAGE line, 'C3 reads', now says 'C3 says'. The guard's limits are
>   recorded. I83: TROUBLESHOOTING, COMPATIBILITY and the Help Center enrichment page count the 38
>   providers in 36 files and name the keyless providers on and off by default. ENVIRONMENT 2.7
>   already names all 38, so the pointer stays. The registry guard reads all three pages. I84: USAGE
>   section 32 counts 57 feature routers, held by a test, and its opening dash is gone. The SECURITY
>   diagram is redrawn on fixed columns without its em dashes, and the width check reads every frame
>   row and every box. FIX AS-BUILT section 18 records all of this and Table 18.1, the whole shape
>   test before and after.
> - Tests: test_round21_help_center_docs.py 31 passed. The 34-file docs, version, enrichment and
>   page-reading set: 819 passed, 3 skipped. check_docs passed (103 pages), check_version
>   consistent, ruff fatal clean, spine diff empty, no dashes in the diff or the commit messages.
>   Every change fails on its old text and passes now. The knowledge check reports one stale chunk,
>   the enrichment page, which is left for the merge step.
> - Status: done, 5 commits, head 8a43c0ab, not pushed.
> - Next: Merge r21/p9-docs and regenerate the knowledge corpus. The guard's limits in FIX AS-BUILT
>   section 18 are the ROADMAP section M residuals for REC (ruling I86).

> **2026-12-27 14:38Z, src track worker (I79, I80), Sources row holds and Make primary only where
> the server keeps it**
> - Context: rulings I79 (NP-SRC-P8-V2-1, one busyId for every Sources row) and I80 (canBePrimary
>   offered Make primary on a receiver stored with ingest mode pull), on r21/p9-src from c4dd6f57.
> - Did: Sources.tsx holds the rows each action saves, one entry per action and row, and each action
>   releases only its own. Make primary also holds the primary it demotes, as listed when confirmed
>   or as a waited-for Make primary left it, until its save lands (the I47 case needs it released
>   then). A new backend test holds the manifest rule for all 19 registered connectors and the
>   upsert route. canBePrimary requires that a manifest which lists ingest modes lists pull. Two
>   fixtures adapted. The Sources page, USAGE and the SRC AS-BUILT note "I79 and I80" record it.
> - Tests: revisions file 28 passed (5 fail on base); wizard case fails on base; track suites 460
>   passed in 39 files; backend 490 passed plus knowledge 228; ruff, check_docs, tsc and eslint
>   clean; entry 310,547 B before and after; bundle-first-paint 43/43; browser check on own seeded
>   Demo, base and head.
> - Status: done, five commits, not pushed.
> - Next: the merge step regenerates the knowledge corpus (three sources/index chunks). A ruling is
>   needed on releasing the demoted row at the Make primary's save rather than at the end of the
>   action. The verifier rechecks I79 and I80.

> **2026-12-27 14:43Z, docs track verifier round 1 (I81 to I84), docs leftovers checked against
> code, guards and pages**
> - Context: Adversarial verification of track r21/p9-docs (base c4dd6f57, head 8a43c0ab, 5 commits)
>   for rulings I81 to I84.
> - Did:
>   - I81: built app states myself with a missing CA path, with no key, with es_store_enabled off,
>     and keyed but unreachable. The first three run in memory with health ok; the last stays
>     degraded with ready 503. The RUNBOOK and COMPATIBILITY rows and the config comment say so.
>   - Fail-before for every new assertion: put back each old text one at a time in scratch trees,
>     and each one fails.
>   - I82: extracted the shape test from both trees. The 100 earlier results are unchanged, the 11
>     new ones go from 0 right to 11, and Table 18.1 matches on all 111 rows. The scan of 99 pages
>     flags nothing.
>   - Ran 50 sentences of my own: base 24 wrong, head 12. Three claims that the base flagged now
>     pass, which the record does not list.
>   - I83: counted the registry myself (38 providers in 36 files, 6 keyless on, 4 keyless off). The
>     three pages match, and ENVIRONMENT 2.7 names all 38.
>   - I84: counted 57 routers. Measured the SECURITY diagram by display width (frame rows all 89,
>     the words kept); the check catches my own misalignments.
>   - New minor problems: NP-DOCS-V7-1 (section 18 limits leave out the three trade-offs and misword
>     bullet 1), NP-DOCS-V7-2 (DEPLOY.md section 3.1 still says 17 providers), NP-DOCS-V7-3 (the
>     config comment's in-memory sentence lacks the elasticsearch backend scope).
> - Tests: help center docs 31 passed (29 at base); docs, version and enrichment set 678 passed;
>   records and health set 218 passed. check_docs passed (103 pages), check_version consistent, ruff
>   clean, spine empty, no dashes, identity and trailers correct. The knowledge corpus is stale only
>   for the enrichment chunk, as expected.
> - Status: done. I81, I82, I83 and I84 are fixed; three minor new problems are filed for the
>   integrator.
> - Next: Merge r21/p9-docs and regenerate the knowledge corpus. Rule on NP-DOCS-V7-1 to V7-3: a
>   record edit, a DEPLOY.md count line and a one-line comment scope.

> **2026-12-27 14:51Z, docs track worker round 2 (I81 to I84), verifier problems NP-DOCS-V7-1 and
> NP-DOCS-V7-3 fixed, V7-2 reported**
> - Context: The track verifier found I81 to I84 fixed and filed three minor problems on track
>   r21/p9-docs, from head 8a43c0ab.
> - Did: NP-DOCS-V7-3: the comment on es_store_enabled in config.py (a comment only) now scopes its
>   in-memory and degraded-probe sentences to the elasticsearch state backend. It also says the
>   sqlite and postgres backends keep their state in SQL and the probe reads the SQL store. The I81
>   test reads that scope and shows the SQL probe answers the SQL store while the in-memory client
>   is in place. NP-DOCS-V7-1: limit bullet 1 in FIX AS-BUILT section 18 now says the word refers
>   back to the connector but the denial is about something else. A new paragraph names the three
>   shapes the base guard flagged that ruling I82 lets through, each with its probe, for ROADMAP
>   section M. A new test holds all eleven recorded probes both to the guard and to the record.
>   Section 18 gained a second-round note. NP-DOCS-V7-2 (DEPLOY.md section 3.1 still says 17
>   providers) is outside the track's named pages, so it is reported with a suggested text, not
>   edited.
> - Tests: 34 files with the docs, version, enrichment, records and health tests: 885 passed.
>   test_round21_help_center_docs: 32 passed. Each change fails on its old text and passes now.
>   check_docs passed (103 pages), check_version consistent, ruff fatal clean, spine diff empty, no
>   dashes in the diff or commit messages, identity and trailers correct.
> - Status: done; 3 commits, head 4fa943a7, not pushed.
> - Next: Merge r21/p9-docs and regenerate the knowledge corpus for the enrichment page. Rule on
>   NP-DOCS-V7-2: one DEPLOY.md bullet, and optionally add DEPLOY.md to the I83 registry guard.

> **2026-12-27 14:56Z, src track verifier round 1 (I79, I80), Sources row holds and Make primary on
> receivers rechecked**
> - Context: adversarial verification of r21/p9-src (c4dd6f57 to 51865554, five commits) against
>   rulings I79 (NP-SRC-P8-V2-1) and I80.
> - Did: reviewed the full diff. Reran the four I79 cases and the two I80 cases with the base files
>   restored in place (all fail) and at the head (all pass), plus three variants: demoted row held
>   to the end, no chain hold, set semantics. Mutated two connector manifests to confirm the backend
>   test catches them, read the registry (3 pull, 16 receivers) and the upsert rule. Drove the real
>   Sources list, the wizard and the source page on an own seeded Demo with Demo Mode off, on the
>   base and the head. Measured the stamped entry on both.
> - Tests: revisions file 28 passed (4 or 2 failures on the base files); track suites 460 passed in
>   39 files; backend 490 passed; tsc, eslint and ruff clean; check_docs 103 pages; entry 310,547 B
>   before and after; bundle-first-paint 43 of 43; knowledge check stale only for three
>   sources/index chunks (expected).
> - Status: I79 fixed (the demoted row is released when its save settles, not at the end of the
>   action, which the existing I47 contract needs; to be confirmed by ruling). I80 fixed. One minor
>   new problem: the public pages say outright that a receiver stored as pull is never offered Make
>   primary, but a plugin receiver whose manifest lists no ingest modes still is.
> - Next: the integrator records the demoted-row release ruling and decides on the docs
>   qualification; the merge step regenerates the knowledge corpus.

> **2026-12-27 15:06Z, src track worker round 2 (I79, I80), the pages name the manifest that lists
> no ingest modes**
> - Context: second round on r21/p9-src after the verifier marked I79 and I80 fixed and confirmed
>   one minor new problem, NP-SRC-P9-V1-1. The USAGE and sources pages said a push receiver stored
>   with ingest mode pull is never offered Make primary, but a plugin receiver whose manifest lists
>   no ingest modes still is.
> - Did: qualified both pages. Make primary is offered for a source stored with ingest mode pull
>   whose connector's manifest lists pull or lists no ingest modes, no built-in receiver is offered
>   it that way, and a plugin receiver whose manifest lists none is, with the pull-only notice when
>   chosen. A third case in the manifest rule test holds the pages to the code, clause by clause.
>   The SRC AS-BUILT note records the second round. canBePrimary and the I79 release point are
>   unchanged and wait for rulings.
> - Tests: new case fails on the pages as they were, on the old wording with the phrase appended,
>   and on either new clause without built-in; passes at the head. Backend 491 passed plus knowledge
>   228; ruff and check_docs clean; Console track suites 460 passed in 39 files; tsc and eslint
>   clean; entry 310,547 B unchanged; bundle-first-paint 43 of 43; knowledge check stale only for
>   three sources/index chunks (expected).
> - Status: done, two commits, not pushed.
> - Next: the merge step regenerates the knowledge corpus. The integrator rules on the I79 release
>   point and on the fallback for a manifest with no ingest modes.

> **2026-12-27 15:08Z, docs track verifier round 2 (I81 to I84), four rulings fixed, one minor
> record gap**
> - Context: Adversarial check of track r21/p9-docs from c4dd6f57 to head 4fa943a7 (eight commits)
>   against rulings I81 to I84.
> - Did:
>   - I81: read _build_es_client, _state_store_probe and health, and probed a live AppState. No key,
>     the switch off and a missing CA certificate run in memory, read ok and are ready. A keyed
>     cluster that cannot be reached keeps the real client and reads degraded, with ready not_ready.
>     SQLite reads its own store. Every new RUNBOOK, COMPATIBILITY and config comment sentence is
>     true.
>   - I82: loaded the guard from base and head. Every earlier shape sentence keeps its result, base
>     gets the 11 ruling sentences wrong and head none, the limit probes hold, and the page scan is
>     clean. Tried 51 sentences of my own.
>   - I83: counted the registry myself (38 classes in 36 modules, six keyless on, four off).
>     ENVIRONMENT 2.7 lists all 38.
>   - I84: counted 57 feature routers, and measured the SECURITY diagram by display width (every
>     frame row 89, boxes on fixed columns, words unchanged).
>   - Fail before: each guard failed on each old text in scratch copies.
> - Tests: 56 backend files passed 1444 with 7 skipped; test_round21_help_center_docs passed 32.
>   check_docs passed (103 pages) and check_version is consistent. The knowledge check is stale for
>   the enrichment page only, as expected. Ruff fatal is clean, the spine diff is empty, and no
>   dashes are in the diff or the commit messages.
> - Status: I81, I82, I83 and I84 fixed. One minor new problem, NP-DOCS-V8-1: section 18's limits
>   leave out the abbreviation split (new since I82, flags true sentences) and a denial about
>   something else in a clause that names the connector (misses a claim, base and head alike).
>   NP-DOCS-V7-2 (DEPLOY.md section 3.1 still says 17 providers) is still open outside the track.
> - Next: The integrator merges r21/p9-docs, regenerates the knowledge corpus for the enrichment
>   page, rules on NP-DOCS-V7-2, and records NP-DOCS-V8-1 in section 18 or ROADMAP section M under
>   I86.

> **2026-12-27 15:25Z, src track verifier round 2 (I79, I80), the Sources list's held rows and Make
> primary on a receiver**
> - Context: adversarial check of r21/p9-src at 017f7b50 against base c4dd6f57 for rulings I79 and
>   I80, after the worker's second round (NP-SRC-P9-V1-1).
> - Did:
>   - Reviewed the whole diff.
>   - Ran the new tests at head, and against the base files in a scratch copy.
>   - Mutation runs on the hold rules.
>   - Broke manifests in memory to check the registry guard, and ran the page test on the old pages.
>   - Drove the Sources list and the setup wizard in a browser on an own seeded Demo with Demo Mode
>     off and sources created through the API: the busy row case, the demoted primary case and a
>     webhook stored as pull, at base and at head.
>   - Measured the stamped entry at base and at head.
> - Tests:
>   - Console: 6 cases fail on the base files and pass at head; the track suites pass 460 in 39
>     files; tsc and eslint clean.
>   - Backend: manifest file 3 passed, and its guards fail when broken; ruff and check_docs clean.
>   - Entry 310,547 B at base and at head; bundle-first-paint 43 of 43.
>   - Knowledge check stale only for three sources/index chunks (expected).
> - Status: I79 fixed (the demoted row is released when the save settles, not when the action ends;
>   I47 requires that, and it needs the integrator's confirmation). I80 fixed (the fallback for a
>   manifest with no ingest modes needs a ruling). One new minor problem: NP-SRC-P9-V2-1, the
>   wizard's single busy flag, which predates this track.
> - Next: the integrator rules on the I79 release point, on the fallback for a manifest with no
>   ingest modes, and on NP-SRC-P9-V2-1. The merge step regenerates the knowledge corpus.

### 21.6 The merges

Each merge used `git merge --no-ff`, in the order the task sets, one merge commit each, with the
house identity and the two trailer lines as the message's last lines and no conflict comment lines:

| Step | Branch | Head | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `r21/p9-src` | `017f7b50` | `592d3089` | none |
| 2 | `r21/p9-docs` | `4fa943a7` | `a5f3237a` | none |

`origin/claude/round21` and `origin/Testing` held no commit this branch lacks (the opening of this
section), so neither was merged. Both tracks started from `c4dd6f57`, and they touch one file in
common, `docs/USAGE.md`.

* **`docs/USAGE.md`** merged without a conflict: the src track's hunks are in the Sources page
  paragraph (the held rows and where Make primary is offered) and the docs track's are the "C3 says"
  line and section 32's router count, in other places of the file. The merged file holds both: the
  diff from the docs side to the merge is exactly the src track's changes (the same ten files and
  556 added and 37 removed lines), and the diff from the src side to the merge in `docs/USAGE.md` is
  exactly the docs track's three changed lines.
* **The seam the merge could open.** The docs track's read-claim guard reads every public page, the
  src track's new Make primary sentences in `docs/USAGE.md` and `docs/sources/index.md` among them,
  and the src track's new page test reads those two pages clause by clause. Both were run on the
  merged tree before anything else: `test_round21_help_center_docs.py` and
  `test_round21_primary_manifest_rule.py`, 35 passed (32 and 3). No merge caused a seam, so this
  step adds no fix commit (section 21.9).

### 21.7 Regeneration

| Generator | Result |
|---|---|
| `scripts/build_app_knowledge.py`, then `--check` | committed in `028a6dd2`: one chunk added, `sources/index#source-lifecycle:1`, and three changed, `sources/index#source-lifecycle:0` and `sources/index#the-sources-page:4` (the src track's Make primary sentences) and `intelligence/enrichment#built-in-providers:0` (the docs track's provider count); 1,611 to 1,612 chunks, with the same five breadcrumb warnings. The docs track's other pages (`TROUBLESHOOTING.md`, `RUNBOOK.md`, `USAGE.md`, `SECURITY.md`, `COMPATIBILITY.md`) are not in the corpus |
| `npm run gen:console-map` | no change |
| `npm run check:types` (with the backend interpreter) | no change; no drift (358 paths). No response field was added: the tracks change no API shape |
| `scripts/build_release_notes.py`, then `--check` | no change; current, 4 releases, newest update `0.2.2.2026-12-r21` |
| `scripts/build_key_guides.py --check` | current: 12 ready guides, 2 held, 30 drawings |
| `scripts/build_hunt_usecases.py --check` | current: 18 use cases |

### 21.8 Gates on the merged head

Every gate below ran on `028a6dd2`, the head after the two merges and the regenerated corpus; this
note's commit after it changes records only.

| Gate | Result |
|---|---|
| Backend, the full suite with the proxy and AWS variables unset (`-o addopts="" -q -p no:cacheprovider -o faulthandler_timeout=900 --durations=40`, in the background, 15:29:40 to 16:15:30 UTC, with the CI order run, the lanes of section 21.10 and the first two strict Console runs beside it) | **19,118 collected: 19,076 passed, 42 skipped, 0 failed, 0 errors**, in 2,745.71 s; 6 tests more than section 20.9's 19,070 passed, all from the tracks' new tests (the docs track's three in `test_round21_help_center_docs.py`, for the state store cases, the router count and the guard's limits, and the src track's three in `test_round21_primary_manifest_rule.py`), with the same 42 skips. One warning, the `SecurityWarning` that `test_round4_wave2_poller_manager.py` prints on the earlier heads too; no test reached the 900 s faulthandler bound, and the slowest were a 76.3 s setup (`test_investigator_logs_corpus.py`) and a 41.1 s call (`test_chat_golden_set.py`) |
| Backend, the full suite once in CI order (`python -m pytest -q` from `backend`, the repository's `addopts` `-q --strict-markers`, proxy and AWS variables unset) | run from a detached scratch worktree of `028a6dd2` (removed afterwards), 15:29:40 to 16:15:56 UTC, at the same time as the run above: **19,076 passed, 42 skipped, 0 failed**, exit 0, in 2,776 s, with the same one warning. With `-q` given twice pytest prints no summary line, so the counts are the progress marks (19,076 passed and 42 skipped, no failure or error mark) |
| Ruff fatal set (`E9,F63,F7,F82`) over `backend/app`, `backend/tests`, `updater/agentic_soc_updater`, `scripts` | clean with ruff 0.16.9, and with the CI pin 0.12.5 (`--no-cache`), which prints section 9's 12 warnings for the `E704` codes in `noqa` comments |
| `npm run build`, stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, `028a6dd24ed2d94acf7e79e6c889f593e47e9c37`, `2026-12-27T15:30:30Z`) | clean, 3,908 modules, no warnings, 286 chunks; entry chunk 310,547 B (section 21.11) |
| `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` | 43 of 43 |
| `npm run test:strict` three times in a row (stamped build in place) | three runs, 15:32 to 16:24 UTC: each 1,090 files, 13,073 passed, 1 skipped (the built `dist/` lets the first-paint cases run), 0 failed, its 5 contract checks passed, nothing on stderr and no captured console output, exit 0, in 1,287, 1,045 and 770 s, the first two beside the backend runs (section 21.9); six tests more than section 20.9's 13,067, the src track's new cases (four I79 cases and the I80 list case in `Sources.source-revisions.round21` and the I80 wizard case in `Wizard.sources.round16`), in the same 1,090 files |
| `npx tsc --noEmit` | clean (inside the build) |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run gates` | all passed: 37 tokens, contrast on 430 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable for 3 dichromacies, 365 login accent composites |
| `npm run check:types` | no drift (358 paths) |
| `npm run docs:check` | consistent, app 0.2.2, docs 0.2 |
| `scripts/check_version.py` | consistent, app 0.2.2, docs 0.2 (with and without `TLSOC_RELEASE_CHANNEL=testing`) |
| `scripts/check_docs.py` | passed, 103 public pages |
| `scripts/check_ci_contract.py` | passed, 3 workflows, 3 shipping Dockerfiles |
| `build_app_knowledge.py --check`, `build_release_notes.py --check`, `build_key_guides.py --check`, `build_hunt_usecases.py --check` | current: 1,612 chunks with the five breadcrumb warnings; 4 releases, newest update `0.2.2.2026-12-r21`; 12 ready guides, 2 held, 30 drawings; 18 use cases |
| Dash check on every line added since `dfbcd6bf` and since `c4dd6f57`, images left out, and on every commit message since `dfbcd6bf` | 0 em or en dashes (685 commits up to `028a6dd2`, and this note's commit) |
| Commit identity since `c4dd6f57` | the 18 commits of this step up to `028a6dd2` (the tracks' 15, the two merges and the corpus) authored and committed by Claude with both trailer lines as their last two lines, and this note's commit |
| Spine check against `dfbcd6bf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`) | no change |

### 21.9 Failures and readings that are not merge seams

* **No merge seam showed.** Nothing failed that the merges or the regeneration caused: both full
  backend runs passed (the docs track's read-claim guard over the pages the src track changed, the
  src track's page test and manifest rule, the health docs tests and the knowledge tests among
  them), the lanes passed, and the Console gates passed. Neither merge conflicted (section 21.6),
  and the only commit besides the merges is the corpus, so this step adds no seam fix commit.
* **The strict runs ran under load.** The first strict run started at 15:32 UTC, while both full
  backend runs and the lanes were going, and ended at a one-minute load of 7.14; the second ran from
  15:54 to 16:11, still beside the backend runs, and ended at 7.34; the third started at 16:11 and
  ran on after the backend runs ended at 16:16, ending at 5.11 (section 21.8). All three passed with
  nothing on stderr. As sections 15.5, 16.3, 18.7, 19.7 and 20.10 found, a pass at these loads
  proves little for a case that fails only under a higher one.
* **The backend runs took less time.** The full run took 2,746 s and the CI order run 2,776 s,
  against section 20.9's 2,901 s and 2,928 s, with the lanes and the first two strict runs beside
  them; no test reached the faulthandler bound, and the counts and the one warning are the same in
  both runs.

### 21.10 Lanes

Since `40ec7e2e`, where section 20.11 last ran the backend lanes, the backend has changed in one
comment (`Secrets.es_store_enabled` in `backend/app/config.py`), in data (the regenerated corpus)
and in tests (the docs track's guards and checks and the src track's manifest rule file). No
workflow, shell script, deploy file, updater file, Dockerfile or requirements file changed (`git
diff --stat 40ec7e2e 028a6dd2` over `deploy`, `updater`, `.github`, `scripts`, the shell scripts,
the Dockerfiles and the requirements files is empty). The backend lanes ran again on the merged head
`028a6dd2` all the same, the way section 9 records them, between 15:33 and 15:44 UTC beside the two
backend runs and the first strict Console run: the backend interpreter (Python 3.11.18) with the
proxy and AWS variables unset, a fresh scratch PostgreSQL 16.15 cluster on a loopback port (made
with `initdb` and run as the mapped unprivileged user, as section 9 describes, with the job's role,
password and database) and Redis 7.0.15 on another with no persistence, both stopped afterwards and
the cluster's data removed. No lane exposed a defect.

| Lane | What ran | Result |
|---|---|---|
| PostgreSQL and Redis acceptance: boot and verify | `STATE_BACKEND=postgres`, `REDIS_URL` set, auth off, Elasticsearch store off | `/api/health/ready` answered exactly the job's document (`ready`, version 0.2.2, `PostgresStateStore`, `state_store` true); the readiness sentinel count is 1 and Redis answers `PING`; the pgvector extension count reads 0, the one assertion that fails, as in section 9 (the backend logged its "IN-MEMORY store" and "RAG uses JSON cosine" warnings, as on `40ec7e2e`) |
| PostgreSQL and Redis acceptance: the five modules with `POSTGRES_TEST_DB_URL`, `-rs` and `--junit-xml` | the job's modules | 31 tests: 29 passed, 2 failed, 0 skipped, in 25.1 s (`test_postgres_state_acceptance` 7 of 9, `test_postgres_json_nul` 14, `test_postgres_rollback_compat` 3, `test_postgres_runbook_fallback` 1, `test_postgres_case_json_casts` 4); the two failures are the ones section 9 names, both asserting the extension is installed (`test_pgvector_ranking_matches_the_matrix_and_python_paths`, `test_without_numpy_postgresql_ranks_in_the_database`) |
| The job's report check | on that report, and on a rerun with the two deselected | fails on the two failures; with them deselected, 29 passed, 0 skipped, and the check passes |
| Verdict stability gate | `tests/test_verdict_stability_gate.py`, `-rs` | 7 passed, 0 skipped |
| Rollback lane: unit tests | `python -m unittest scripts.test_rollback_lane` from the root | 64 ran, OK, none skipped |
| Rollback lane: both scenarios | `scripts/rollback_lane.py --database-url ... --work-dir ...` against the cluster | passed in 60 s with 74 ok lines, 37 for each scenario (the pinned v0.2.0 `57eab676` and self-forward scenarios), as in sections 18.8, 19.8 and 20.11; the lane dropped its scratch databases (only `postgres`, `tlsoc` and the templates were left) |
| Hunt evaluation gate | `HUNT_CANARY_SEEDS=50`, `HUNT_REQUIRE_LOGS_LANE=1`, the four hunt modules and `test_investigator_logs_corpus.py` | 159 passed, 0 skipped (tool gate 28, planner gate 49, canaries 57, scenario contract 9, investigator logs corpus 16), in 4 min 5 s beside the backend runs |
| Workflow and shell contracts, policy part | `check_ci_contract.py` and its unit tests in a venv holding the pins of `.ci/requirements.txt` (PyYAML 6.0.2, ruff 0.12.5); `bash -n` on every tracked `*.sh` | policy passed for 3 workflows and 3 shipping Dockerfiles, 84 tests OK; 4 scripts, 0 failed |
| Python static correctness | ruff 0.12.5, the job's pin, `--select E9,F63,F7,F82 --no-cache` over `backend/app`, `backend/tests`, `updater/agentic_soc_updater` and `scripts` | all checks passed, with section 9's 12 warnings for the `E704` code in `noqa` comments |
| Help Center and docs | with the pinned MkDocs toolchain (MkDocs 1.6.1, Material 9.6.19, mike 2.2.0): `check_docs.py`; `test_build_docs_bundle.py` and `test_docs_theme.py`; `build_app_knowledge.py --check`; `test_build_release_notes.py` and `--check`; `build_hunt_usecases.py --check`; `test_build_key_guides.py` and `--check`; `run_docs_bundle.py` and its `--check-only`, Testing channel | 103 public pages; 17, 5, 24 and 46 tests OK; corpus current, 1,612 chunks, with the five breadcrumb warnings and no other; 4 releases, newest update `0.2.2.2026-12-r21`; 18 use cases; 12 ready guides, 2 held, 30 drawings; the bundle built at `/docs/0.2/` and is consistent (app 0.2.2, docs 0.2) |
| Backend package integrity | `python -m build --sdist --wheel` (build 1.2.2.post1, isolated) on a `git archive` of `028a6dd2`; the job's content check; `pip install --no-deps --target`; the job's import check | the 0.2.2 wheel and sdist; 494 files with the eight runtime data files and the 12 built-in runbooks and nothing retired; the installed wheel imports as 0.2.2 with 57 feature routers and names `0.2.2.2026-12-r21` as its newest update |
| Backend startup smoke | `compileall`; a boot on SQLite with Redis unreachable, as in the job | ready (`SQLiteStateStore`) and live answer the job's documents, version 0.2.2 |

Not run again, with section 15.6's readings standing, since no deploy, updater, workflow or shell
file changed: the deploy and updater contracts, and actionlint with ShellCheck. Not run here, as in
section 9: Bootstrap portability (it needs macOS Bash 3.2) and the release image builds (they need
the container registries).

### 21.11 Entry chunk

Stamped as CI builds it, with the full `npm run build` (`TLSOC_VERSION=0.2.2`, `testing`,
`028a6dd24ed2d94acf7e79e6c889f593e47e9c37`, `2026-12-27T15:30:30Z`): **310,547 B** on `028a6dd2`, 0
B from the 310,547 B of section 20.12 on `40ec7e2e`, which is the figure this step was given to
compare with, 8,439 B inside the 318,986 B budget and under the 400,000 B ceiling, with 286 chunks
and four module preloads, as on `40ec7e2e`. I80's `canBePrimary` change is in the entry
(`sources-primary.ts`) and adds no bytes: the worker replaced a first form with optional chaining,
which measured 310,589 B (+42 B), by a destructured parameter, so the W1 acceptance I80 allows (a
correctness fix of up to 64 B, with its own row) is not drawn on. I79's code is in the lazy Sources
chunk, which grows from 32,286 B to 32,668 B (both src verifiers measured the same, 310,547 B at the
track's base and head); the docs track changes no Console file, and the regenerated corpus is not in
the entry. `bundle-first-paint` reads 43 of 43 with `REQUIRE_DIST_BUILD=1`. The row for `028a6dd2`
is in `ENTRY-LEDGER.md`.

### 21.12 Open for the records

**I79 to I85 as built**

* **I79** is fixed by both verifiers, built with two readings of its words that the verifiers
  confirmed and asked to have ruled on. The demoted primary is released when the Make primary's save
  settles, not when the whole action settles: held to the end, the existing I47 case "accepts the
  list's next save of the demoted source before the reload lands" fails with two of the new cases,
  as the worker and both verifiers reproduced, and once the save lands the list already holds the
  demoted revision, so a switch there is no longer sent on the list's earlier reading (the final
  verifier's browser run: a save there got 200 on the demotion's revision). And beyond the ruling's
  words, Make primary also holds a source that a Make primary it waited for left primary (the chain
  case). Whether the release point stands as built is for a ruling.
  **Settled** by I87: the release point stands as built (section 22).
* **I80** is fixed by both verifiers, with the fallback the worker chose: a manifest that lists no
  ingest modes says nothing either way, so the row's own mode decides, which the first verifier read
  as the reasoned choice the brief asked for. NP-SRC-P9-V1-1, the pages saying more than the code,
  was fixed in the second round, and the final verifier confirmed that the pages now say what the
  code does. Whether the Console should treat a known manifest with no modes as not pull is for a
  ruling. The entry chunk did not grow (section 21.11), so the W1 acceptance of up to 64 B is not
  drawn on and no ENTRY-LEDGER row is needed for I80; this step adds the row for the merged head.
  **Settled** by I88: the fallback stands, and a plugin receiver that declares no modes and is
  stored as pull stays a recorded residual (section 22).
* **I81 to I84** are fixed by both verifiers; NP-DOCS-V7-1 and NP-DOCS-V7-3 were fixed in the docs
  track's second round and the final verifier confirmed both.
* **I85** is accepted as recorded, with no track and no code (section 21.1).

**For a ruling or an owner** (each found by a verifier and outside what its track could change, so
no track fixed it)

* **The I79 release point and the I80 fallback** (above).
  **Settled** by I87 and I88 (section 22).
* **NP-SRC-P9-V2-1** (minor, `webui/src/soc/pages/Wizard.tsx`, predates the track): the setup
  wizard's Data sources step keeps one `busyId`, set only by `setPrimary`, so starting Make primary
  on a second row turns the first row's Make primary and Remove guard back on while its save is in
  flight, and a second click on the first row is sent on a stale revision and refused with the
  notice that blames someone else (the NP-SRC-P8-V2-1 class that I79 fixed on the Sources list
  only). The proposed fix uses the list's per-row hold in the wizard, or disables every row's Make
  primary and Remove while any Make primary runs, as the Edit button already does, with a Console
  case that fails before. **Ruled** by I89, built as every row's Make primary disabled while one
  runs; the verifier read I89 as **partly** done, since a viewer who leaves the Data sources step
  and comes back while the save is in flight finds the controls on again (NP-SRC-P10-V1-1). That
  path is **settled** by I94, which has the wizard hold the Make primary in flight (section 22.9),
  and the I94 verifier read I94 as **partly** done too: closing or finishing the wizard while a save
  runs still drops it (NP-SRC-P11-V1-1). That path is **settled** by I97, which has the wizard's
  Close, Apply changes and Launch Agentic SOC wait while a Make primary saves (section 22.11), and
  both I97 verifiers read I97 as **partly** done too: after one failed completion, the notice's Try
  again still finishes the wizard during a save (NP-SRC-P12-V1-1, open in section 22.11), so
  NP-SRC-P9-V2-1 is **ruled** by I89, I94 and I97 and still partly done.
* **NP-DOCS-V7-2** (minor, `DEPLOY.md` section 3.1, outside the docs track's named pages): the "More
  enrichment providers (Round 3, optional)" bullet still says 17 providers and names three keyless
  providers as on by default, where the registry holds 38, six keyless on and four keyless off. The
  proposed text gives the 38 (or says Round 3 added 17 of them), names the six and the four, keeps
  the abuse.ch key sentence and points to `docs/ENVIRONMENT.md` section 2.7, and optionally the I83
  registry guard reads DEPLOY.md too. **Settled** by I90: the bullet gives the 38 registered
  providers and names the six keyless ones on by default and the four off, held by the registry
  guard (section 22); the same stale count in `docs/ENVIRONMENT.md` section 2.3 is NP-DOCS-V9-4,
  **settled** by I95 (section 22.9).
* **NP-DOCS-V8-1** (minor, `FIX/AS-BUILT.md` section 18): the guard's limits leave out two shapes,
  the clause break at an abbreviation (e.g., i.e., etc.), new since I82, which flags a true
  sentence, and a denial about something else in a clause that names the connector, which misses a
  claim on the base and the head alike; no scanned page has either today. The proposed fix adds both
  to section 18 with the verifier's probes and to `_GUARD_LIMITS`, for ROADMAP section M under I86,
  and optionally keeps e.g., i.e. and etc. from ending a clause.
  **Settled** by I91: both shapes are in section 18 with their probes and in `_GUARD_LIMITS`, and
  the guard does not change (section 22).

**Recorded by the tracks, left as they are**

* **src** (`SRC/AS-BUILT.md`, "I79 and I80" and its second round): a plugin receiver whose manifest
  lists no ingest modes, stored with ingest mode pull, is still offered Make primary (the route
  answers 200 with `is_primary` false and the list warns "Only a pull source can be the primary
  source."), which the pages now say; a row's switch turned while a bulk action is saving that row
  is still built on the list's reading and refused if it lands second, since the bulk action does
  not hold rows, as ruled.
  The plugin receiver stays a recorded residual under I88 (section 22).
* **docs** (`FIX/AS-BUILT.md` section 18 and the verifiers): the guard is a reading of sentences,
  and its limits, with the three shapes I82 let through since the second round, are written down
  there and held by the limits test, which reads section 18, so a later edit to those probes keeps
  the record and the test in step; a keyless provider dropped from a full list still passes the
  registry guard, because its name stays in the keyless sentence; no other public page gives a stale
  router count, and the ROADMAP section M line for the router count is REC's to tick. The repeated
  card sentence in the connector detail (SRC2 X7) and the frozen Compose comment stay, as I84 rules.

**Records (I86)**

* REC records I79 to I85 in the CHANGELOG (I79 and I80 are visible on the Sources list and in the
  wizard; I83's page is in the Help Center), known limitations where one stops being true, ROADMAP
  section M, `INT.md` section 21 (this section), AGENTS, HANDOFF, the 0.2.2 page and the Journal,
  naming pull request 167, with this section's figures (sections 21.8 and 21.11). Rules stays the
  only method that can be chosen until the G1 question is answered.
  **Done** (I86, sections 21.13 and 21.14).
* Place the eight Journal entries of section 21.5 and this step's own entry in `Journal.md`, in
  timestamp order.
  **Done** (I86, section 21.13).
* The holders I85 accepts keep their ROADMAP section M line as a watch item; the items above for a
  ruling or an owner and the recorded residuals are unticked lines there until a ruling settles
  them.
  **Done** (I86); since I92 the lines for the items above are ticked under I87 to I91, and what
  stays open has new lines (section 22).
* This step pushes nothing; pull request 167 holds `claude/round21`, and the commits of this step
  reach it when the orchestrator or the maintainer pushes the branch.
  **Done**: the branch was pushed to pull request 167 at `75c290fe` (section 22).

### 21.13 The I86 records

The records step (ruling I86) ran on 2026-12-27 from 16:30 UTC on `df6c715b`, with no code change.
It received the merge step's report, the same verifier record the merge step had and nine Journal
entries: the eight of section 21.5 and the merge step's own (16:29Z). Against its copy of the
verifier record it checked sections 21.3 and 21.4 item by item: each track's first and final
verdict, every item's reasoning, every new problem with its evidence and proposed fix, and the
tests run are there in full, so nothing had to be added. A word comparison of the eight entries of
section 21.5 with the copies in its task found them identical. It placed all nine in `Journal.md`
in timestamp order, with its own entry after them.

| Record | Change |
|---|---|
| `INT.md` sections 20.13 to 20.15 | each item a ruling of I79 to I85 decided reads **Settled** with its ruling and a pointer to section 21: NP-SRC-P8-V2-1 (I79, with the release point left for a ruling), NP-DOCS-V6-1 (I81), NP-DOCS-V6-2 and NP-DOCS-V6-3 (I82, with NP-DOCS-V8-1 named), NP-DOCS-V6-4 (I83, with NP-DOCS-V7-2 named), the src track's residuals (I79 and I80, with the plugin receiver whose manifest lists no modes named) and the docs track's leftovers (I81, I82 and I84, the repeated detail sentence and the frozen Compose comment staying); the kv track's holders read **Accepted** under I85; the push items of sections 20.13 to 20.15 read **Done** or **Settled**, the branch having been pushed to pull request 167 at `c38ef85e` |
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I79 and I80: a row's Enabled switch and Make primary stay off while any action of that row is saving, and on the primary source a Make primary replaces until its save lands; Make primary is no longer offered on the Sources list, a source's page or the setup wizard for a push receiver stored with ingest mode pull whose connector lists its ingest modes, while a plugin receiver whose manifest lists none still is and gets the pull-only notice. The documentation bullet names I83, the Help Center's enrichment page with the registry's 38 providers. Both bullets are rewrapped with no other word changed; the `[0.2.2]` placeholder heading and the other release sections are untouched; no compatibility line changes, since no API shape changed (`b6139b87`) |
| `docs/releases/known-limitations.md` | unchanged: no Version 0.2.2 entry names the Sources list's busy rows, Make primary on a receiver, the state store fallback, the read-claim guard, the provider counts or the router count, so I79 to I85 made none untrue |
| `docs/releases/0.2.2.md` | the source saves line says a row's switch and Make primary stay off while that row is being saved or removed and on the primary source a Make primary replaces until its save lands, and that Make primary is no longer offered for a push receiver stored with ingest mode pull whose connector lists its ingest modes; the verification evidence reads `028a6dd2` with section 21.8's figures and the lanes on it; Pending says pull request 167's head was `e0dcc478` and then `c38ef85e`, the aggregate passing on each, and that the commits after `c38ef85e` wait for the push (`daad7c9a`) |
| `ROADMAP.md` section M | the line for the source saves left after I72 is ticked (NP-SRC-P8-V2-1 and the primary source's switch under I79, `canBePrimary` under I80), with a new unticked line for what stays open (the I79 release point and the I80 fallback for a ruling, NP-SRC-P9-V2-1 and the three residuals carried from before); the line for the documentation left after I74 to I77 is ticked under I81 to I84 (the router count among them), with a new unticked line for NP-DOCS-V7-2, NP-DOCS-V8-1, the guard's recorded limits, the registry guard's soft spot, the repeated detail sentence and the frozen Compose comment; the holders left after I73 stay unticked as a watch item accepted under I85 (`54c77f53`) |
| `AGENTS.md` | the section 7 and 8 test count lines (19,118 collected, 19,076 passed; 13,073 passed), the section 10 ruling range (I1 to I84), the Round 21 baseline paragraph (`028a6dd2`, section 21's figures, pull request 167 pushed at `e0dcc478` and then `c38ef85e`, the items of section 21.12) and the Round 21 bullet (the held rows and Make primary offered only where the server keeps it in place of NP-SRC-P8-V2-1 as open, rulings I11 to I84) (`508431f1`) |
| `docs/HANDOFF.md` | the Round 21 status (the rulings up to I85 and the records through I86, pull request 167 pushed at `e0dcc478` and then `c38ef85e`, the gates on `028a6dd2`), the open items of section 21.12 with the I73 holders a watch item, and the quick start counts (`fb4ec706`) |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I86, the INT row names section 21, the FIX row section 18 and the SRC row the rulings I79 and I80 (`d533eb2a`) |
| `Journal.md` | the nine entries of this workflow in timestamp order, as written, then the records step's own entry |
| Knowledge corpus | regenerated in its own commit after the 0.2.2 page changed (`20c3b384`): one chunk added (`releases/0.2.2#also-in-this-release:2`) and four changed (`#also-in-this-release:1` and `#verification-evidence:0` to `:2`), so 1,613 chunks, with the same five breadcrumb warnings; the other records are not in the corpus |

**Read from the GitHub API, read only.** Pull request 167 is open and not merged, from
`claude/round21` into `Testing`, created on 2026-12-27 at 09:53 UTC, with `c38ef85e` as its head.
That commit's `CI passed` check run completed with success at 14:38 UTC, as `e0dcc478`'s did at
10:22 UTC; of the 25 check runs on `c38ef85e`, 23 succeeded and 2 were skipped (Assemble Stable
documentation and Deploy Stable documentation). `c38ef85e` is the last of the I78 records commits,
and this branch holds it.

**Said as built, not as ruled.** The records say what I79 and I80 do. I79's demoted primary is
released when the Make primary's save settles, not when the whole action settles, and Make primary
also holds a source that a Make primary it waited for left primary; I80 lets a manifest that lists
no ingest modes fall back to the row's own mode. No record says either reading was ruled: both are
for a ruling (section 21.12). I80's ruling names the Sources list and the wizard; `canBePrimary` is
also what a source's page reads (its header menu and its Configuration tab), so the changelog names
the source page too, which the first src verifier's browser run covered (section 21.3).

Checks on the records: `check_docs` (103 pages), `check_version` (with and without the testing
channel), `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`),
`build_app_knowledge --check` (1,613 chunks), `build_key_guides --check` (12 ready guides, 2 held,
30 drawings), `build_hunt_usecases --check` (18 use cases) and `check_ci_contract` (3 workflows, 3
shipping Dockerfiles) pass; the backend record and docs tests (the files matching docs, release,
whats_new, records, changelog, journal, known_limit and version, with `test_app_knowledge`,
`test_shipped_content_portable`, `test_docs_hidden_characters`, `test_round21_help_center_docs` and
`test_round21_int_seams`, 33 files) gave 1,026 passed and 7 skipped; the ruff fatal set is clean.
The dash check over the records' diff from `df6c715b` and their commit messages and a search of the
diff for local paths, addresses and email addresses print nothing, every prose line the records add
or rewrap is at most 100 characters where the file keeps that width, and the spine diff against
`dfbcd6bf` is empty.

**What the records cannot settle.** No ruling decides the I79 release point, the I80 fallback,
NP-SRC-P9-V2-1, NP-DOCS-V7-2 or NP-DOCS-V8-1, so the records give the facts and leave each for a
ruling or an owner; the residuals the tracks recorded are unticked ROADMAP lines, and the holders
I85 accepts stay a watch item. The commits after `c38ef85e` reach pull request 167 when the
orchestrator or the maintainer pushes the branch; the records step pushes nothing.

Rules stays the only method that can be chosen until the G1 question is answered, and no record
says otherwise.

### 21.14 The I86 records review

A records verifier read the I86 records on `2d836279` (the nine records commits `b6139b87` to
`2d836279` on top of the merge step's `df6c715b`, with the merge step's section 21 and ENTRY-LEDGER
row), read only: each I79 and I80 claim against `Sources.tsx`, `sources-primary.ts` and the source
page and wizard call sites; the figures against sections 21.8 to 21.11, with its own count of the
new test cases (six Console and six backend) and of the enrichment page's 38 providers; pull request
167 and the `CI passed` results for `e0dcc478` and `c38ef85e` through the GitHub API, read only; the
eight entries of section 21.5 and the verifier record's four entries against `Journal.md` word by
word; sections 20.13 to 20.15 for completeness; a Help Center bundle it built into scratch, with the
rendered 0.2.2 page; style and the generators. It marked I86 partly done: every I79 and I80 claim in
the CHANGELOG, the 0.2.2 page, ROADMAP section M, sections 20.13 to 20.15, 21.12 and 21.13 and the
SRC note matches the code, the counts and the GitHub results match, every item of sections 20.13 to
20.15 reads Settled, Accepted or Done, no record says Weighted score, Similar description or AI
picks can be chosen, and the ten new Journal entries are in ascending order with the heading shape
and no duplicates. Its checks: the 33 record and docs test files gave 1,026 passed and 7 skipped;
the ruff fatal set is clean; `check_version` (with and without the testing channel), `check_docs`
(103 pages), `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`),
`build_app_knowledge --check` (1,613 chunks, the five breadcrumb warnings),
`build_key_guides --check` (12 ready, 2 held, 30 drawings), `build_hunt_usecases --check` (18),
`check_ci_contract` (3 workflows, 3 Dockerfiles) and the docs bundle check on its scratch bundle
pass; the dash check over the diff from `c4dd6f57` and the commit messages and the spine diff
against `dfbcd6bf` are empty; the added lines hold no retired word, model identifier, local path,
address or email address; every commit since `c4dd6f57` carries the Claude identity and both trailer
lines. It found one major problem and one minor (NP-REC-I86-1, NP-REC-I86-2), each fixed in the
records; no code changed.

| Id | Record | Fix |
|---|---|---|
| NP-REC-I86-1 | `docs/releases/0.2.2.md` ("Also in this release") | the rewrap of the source saves bullet in `daad7c9a` folded the next two list items into it, so "Receiver self check and live updates" and "Pushed records without a readable time" were no longer list items: the rendered page drew both inside the source saves item after ". - ", and the knowledge corpus regenerated in `20c3b384` carried the folded text; the bullet now ends at its link to the Sources page, and the two items read exactly as on `df6c715b` |
| NP-REC-I86-2 | `AGENTS.md` (the Round 21 baseline and the Round 21 bullet), `docs/research/2026-12-round21/README.md` (the SRC row) | each said Make primary is offered only where the server keeps it, the ruling's wording, while a plugin receiver whose manifest lists no ingest modes is still offered it and the server answers 200 with `is_primary` false (`canBePrimary` lets such a manifest fall back to the row's own mode; section 21.13, "Said as built, not as ruled"); the baseline now reads no longer offering Make primary on a receiver whose connector lists its ingest modes, and the bullet and the README row Make primary no longer offered on a receiver whose connector lists its ingest modes |

**Before and after.** NP-REC-I86-1: in a Help Center bundle built into scratch from `2d836279`,
neither item of `releases/0.2.2/index.html` starts its own list item and both follow ". - " inside
the source saves item, so a scratch check of the rendered page fails; built again after the fix,
each starts its own list item and neither is folded, and the check passes.
`build_app_knowledge --check` after the page fix and before the regeneration reported the corpus
stale with one changed chunk, `releases/0.2.2#also-in-this-release:1`; regenerated in its own
commit, that chunk alone changed, still 1,613 chunks with the same five breadcrumb warnings, and the
check reads current. The chunk `releases/0.2.2#also-in-this-release:2` that section 21.13 records as
added stays, the source saves bullet having grown. A search of the Help Center pages, the CHANGELOG,
AGENTS and ROADMAP for a bold item folded after a full stop finds none after the fix, and in the
records' diff from `df6c715b` it found only these two. NP-REC-I86-2: a search of `AGENTS.md` and the
round README for "where the server keeps it" found three lines before the fix and none after. The
words remain in SIGNOFF's I80 ruling (the ruling's own), in section 21.2 as the subject of commit
`7fdccdb9`, in the Journal copy in section 21.5 and in section 21.13's AGENTS row, which records
what `508431f1` wrote; each is a record of its time and stays.

The baseline paragraph is rewrapped at 100 characters until its line breaks meet the old ones (ten
lines), the Round 21 bullet's short line keeps its break, and the README row is a table row; a word
diff of each commit shows only the fix. The fixes are `9d52d27f` (NP-REC-I86-1), its corpus
regeneration `533ae1a7` and `c20ccea7` (NP-REC-I86-2); AGENTS, the README and the research records
are not in the corpus. Checks after the fixes: `check_docs` (103 pages), `check_version` (with and
without the testing channel), `build_release_notes --check` (4 releases, newest update
`0.2.2.2026-12-r21`), `build_app_knowledge --check` (1,613 chunks), `build_key_guides --check` (12
ready guides, 2 held, 30 drawings), `build_hunt_usecases --check` (18 use cases),
`check_ci_contract` (3 workflows, 3 shipping Dockerfiles) and the docs bundle check on a bundle
built into scratch (app 0.2.2, docs 0.2) pass; the 33 record and docs test files gave 1,026 passed
and 7 skipped; the ruff fatal set is clean. The dash check over the fixer's diff from `2d836279` and
its commit messages prints nothing, and the spine diff against `dfbcd6bf` is empty. The verifier's
Journal entry and the fixer's are in `Journal.md` in timestamp order.

Section 21.12's items for a ruling or an owner stand (the I79 release point, the I80 fallback,
NP-SRC-P9-V2-1, NP-DOCS-V7-2, NP-DOCS-V8-1 and the residuals the tracks recorded), the commits after
`c38ef85e` reach pull request 167 when the orchestrator or the maintainer pushes the branch, which
this step does not do, and Rules stays the only method that can be chosen until the G1 question is
answered.

## 22. Rulings I87 to I93

SIGNOFF's last table, "Rulings on what the I79 to I86 work left open (2026-12-27)", rules on what
section 21.12 left open. The orchestrator first checked the head of the I79 to I86 records,
`75c290fe` (the dash, spine, identity and trailer checks on the 34 commits after `c38ef85e`, the
added lines for model identifiers and local paths, the 34 record and docs test files, `check_docs`,
the knowledge and release notes checks, `check_version` and ruff), and pushed `claude/round21` to
pull request 167 at `75c290fe`. It then wrote rulings I87 to I93 and built I89 to I91 itself on the
round branch, with no track and no merge, and two adversarial verifiers, one for the source side
(I87 to I89) and one for the documentation side (I90 and I91), checked the head `8f1f994d` read
only. I93 makes this the last batch of follow-up rulings for Round 21. This section records the
rulings, the commits, the verifiers' verdicts and checks, the entry chunk, what this batch did not
run locally, the I92 records, what is left and the review of those records (section 22.8). It ran on
2026-12-27 from 17:22 UTC. Section 22.9 records rulings I94 to I96, on what those checks found, and
the I96 records, section 22.10 the review of those records, section 22.11 rulings I97 to I99, on
what the I94 to I96 checks found, and the I99 records, and section 22.12 the review of those
records.

### 22.1 What I87 to I93 decided

| Id | Decision |
|---|---|
| I87 | The I79 release point stands as built: Make primary lets go of the primary it demotes when its save settles, since by then the list holds the demoted revision the save returned, and holding the row to the end fails the I47 case. No code changes. |
| I88 | The I80 fallback stands: a manifest that lists no ingest modes falls back to the row's own mode, since refusing would hide Make primary from a plugin pull connector that declares no modes. A plugin receiver that declares no modes and is stored as pull stays a recorded residual (the server answers 200 with `is_primary` false and the list warns). No code changes. |
| I89 | NP-SRC-P9-V2-1: the setup wizard's Data sources step runs one Make primary at a time. While one runs, every row's Make primary is disabled, as every row's Edit already is, so the busy flag never moves to another row and the saving row's Remove keeps waiting; another row's Remove stays available, as the Round 14 case pins. A Console test fails before, and the entry chunk may not grow. |
| I90 | NP-DOCS-V7-2: the enrichment bullet of `DEPLOY.md` section 3.1 gives the registry's count (38), names the keyless providers on and off by default, keeps its abuse.ch sentence and key list, points to `docs/ENVIRONMENT.md` section 2.7, and the registry guard reads it. |
| I91 | NP-DOCS-V8-1: `FIX/AS-BUILT.md` section 18 adds the two guard limits the verifier found, each with its probe, held by the limits test; the guard does not change. |
| I92 | REC records I87 to I91 (this section and the records of section 22.6), naming pull request 167. Rules stays the only method that can be chosen until the G1 question is answered. |
| I93 | The last batch of follow-up rulings for Round 21: a problem the I89 to I92 verifiers find is fixed in this batch only when a built-in behaviour is wrong, a public page says something untrue, or it touches security; anything else gets a ROADMAP section M line and is not fixed in this round. |

### 22.2 The commits

| Commit | What it does |
|---|---|
| `ea4618aa` | SIGNOFF: rulings I87 to I93 on section 21.12's open items |
| `6ba6dab5` | SIGNOFF: I89 keeps another row's Remove available, as the Round 14 case pins (the first build made every row's Remove wait, and that case failed) |
| `1dfbac32` | I89 (NP-SRC-P9-V2-1): each row's Make primary in `webui/src/soc/pages/Wizard.tsx` is disabled while any Make primary runs (`busyId !== null` in place of `busyId === source.id`); the new `Wizard.one-make-primary.round21.test.tsx` with three cases; `docs/USAGE.md`, `docs/sources/index.md` and `docs/getting-started/first-run.md` say the wizard runs one Make primary at a time; `SRC/AS-BUILT.md` "I87 to I89" |
| `f9adf822` | I90 and I91 (NP-DOCS-V7-2, NP-DOCS-V8-1): the `DEPLOY.md` enrichment bullet counts the 38 providers and names the keyless ones on and off by default, the registry guard reads `DEPLOY.md`, section 18 lists the two limits and `_GUARD_LIMITS` holds them, with the third round note in `FIX/AS-BUILT.md` section 18 |
| `4cf88afe` | the knowledge corpus regenerated after the I89 wizard sentences: two chunks changed, 1,613 chunks |
| `8f1f994d` | Journal: the orchestrator's entry for the I79 to I86 workflow, the push, the rulings and the I89 to I91 builds |

### 22.3 The verifiers' verdicts

Both verifiers' results came to this step whole: each verdict with its reasoning, each new problem
with its evidence, proposed fix and I93 class, the tests run and the Journal entry. The reasoning is
quoted below as given; the Journal entries are in `Journal.md`.

**Source side** (rulings I87 to I89, at `8f1f994d`): I87 **confirmed**, I88 **confirmed**, I89
**partly**; two new problems, NP-SRC-P10-V1-1 (low, classed fix) and NP-SRC-P10-V1-2 (nit, classed
roadmap).

* **I87, confirmed.**

> Sources.tsx setPrimary holds the demoted primary with hold() and releases it in upsert(s,
> {is_primary:true}).finally(releaseDemoted), so the hold ends when the save settles, not when the
> action (including load()) ends. upsert() calls patchSource(updated, saved.demoted) and records the
> demoted revision in ownSaves before it resolves, so by the release the list holds the demoted
> revision the save returned and a save of that row is built on it. No code changed for I87 (the
> only Console file changed in 75c290fe..8f1f994d is Wizard.tsx). The I47 case and the rest of the
> Sources suites pass (40 files, 463 of 463). USAGE.md and sources/index.md say the demoted row is
> held from the moment Make primary is confirmed until its save lands, which matches the code; the
> SRC AS-BUILT I87 to I89 note says the same and that no code changes.

* **I88, confirmed.**

> sources-primary.ts canBePrimary: mode = source.ingest_mode || modes[0]; returns !demo && mode ===
> 'pull' && (!modes.length || modes.includes(mode)), so a manifest with no ingest modes falls back
> to the row's own mode. The server (api/routes.py upsert_source) keeps is_primary only when the
> mode is pull and the type is not a receiver, deriving the mode from the body, else the manifest's
> first mode, else pull, and answers 200 either way. A plugin receiver with no modes stored as pull
> is offered Make primary, and the Console reads the returned list and shows the PRIMARY_PULL_ONLY
> warning, as USAGE.md and sources/index.md say. No code changed.

* **I89, partly.**

> Within one visit to the Data sources step every word of the ruling holds. Wizard.tsx now disables
> each row's Make primary on busyId !== null. The loading glyph stays on the saving row, the saving
> row's Remove stays aria-disabled and its click is guarded, and another row's Remove has no
> aria-disabled and opens its confirmation. A failed save, a refused save and a list read that fails
> all reach finally setBusyId(null). A Demo row has no Make primary and setPrimary returns first.
> The list is hidden while the Add flow is open, and the remove confirmation is modal. A disabled
> native button takes no focus and no click. The three new cases fail with the 75c290fe Wizard.tsx
> (the same file as at ea4618aa) and pass at 8f1f994d. The wizard, Sources and source page suites
> pass 40 files, 463 of 463, and tsc and eslint --max-warnings 0 are clean on both files. In the
> browser on my own stamped build, with the save held by page.route: row 2's Make primary was
> disabled, a real mouse click plus focus, Enter and Space sent no second POST, row 1's Remove was
> aria-disabled, row 2's Remove was not and opened its dialog, and after release row 2's Make
> primary was accepted (200, toast, no 409). The old build showed the defect: the second POST went
> out, the first row's Make primary came back and a second save on the same revision was refused
> with 409 and the 'Someone changed this source' toast. The entry chunk is 310,547 B, unchanged, and
> bundle-first-paint passes 43 of 43 with REQUIRE_DIST_BUILD=1. Not met: 'runs one Make primary at a
> time' fails when the viewer leaves the step and comes back while a save is in flight. busyId is
> SourcesStep's own state, and the step unmounts when step !== 1. Back, Continue and the step list
> are not disabled while a Make primary runs. On return every row's Make primary is on again and the
> saving row's Remove is no longer aria-disabled. A second click sends a second save on the revision
> being replaced, which is refused with the notice that blames someone else. I reproduced this in a
> temporary Vitest probe and in the browser on the stamped head build. It was already in 75c290fe.
> See NP-SRC-P10-V1-1.

* **NP-SRC-P10-V1-1** (low, `webui/src/soc/pages/Wizard.tsx`; classed **fix** under I93; **settled**
  by I94, section 22.9, which leaves NP-SRC-P11-V1-1 open, itself **settled** by I97, section 22.11,
  which leaves NP-SRC-P12-V1-1 open). The setup wizard keeps its Make primary busy flag (`busyId`)
  in `SourcesStep`'s own state, the step is rendered only while it is the current step, and Back,
  Continue and the step list are disabled only while the wizard loads or moves between steps. A
  viewer who leaves the Data sources step and comes back while a Make primary save is in flight
  finds every row's Make primary on again and the saving row's Remove no longer `aria-disabled`; a
  second Make primary on that row sends a second save on the revision the first is replacing,
  refused with the notice that blames someone else, the NP-SRC-P9-V2-1 symptom by another path. The
  three public pages changed for I89 say the wizard runs one Make primary at a time, untrue on this
  path. Evidence: a temporary Vitest probe at `8f1f994d` (removed afterwards) on the new test's held
  server, Make primary on Lake held, then Back, then Data sources, gave every Make primary enabled
  and the saving row's Remove without `aria-disabled`, and the second click sent both saves on
  `es-2`, the second refused with the toast "Lake search was not made the primary source. Someone
  changed this source after the list loaded, so nothing was saved..."; Playwright on the verifier's
  own stamped head build (two Elasticsearch pull sources, Demo off, the source save held) read the
  same, with two saves on the same revision answered 200 and 409; `75c290fe` has the same code, so
  the path predates the I89 fix. Proposed fix: keep the Make primary in flight in `Wizard`, the
  parent that stays mounted (lift `busyId` and its setter), or disable Back, Continue and the step
  list while a Make primary runs, as the wizard's step move already does; a Console case that fails
  before (hold the save, leave the step, come back, then check that every row's Make primary is
  disabled, a click sends nothing and the saving row's Remove is `aria-disabled`); report the entry
  growth (a few bytes) before the merge, as I89 requires. If the code is not changed, the three
  sentences need "while you stay on the step". The verifier's I93 reason: built-in setup wizard
  behaviour is wrong (a refusal that blames someone else for the viewer's own second save), and it
  makes the new sentence on three public pages untrue on this path; it is not plugin only.
* **NP-SRC-P10-V1-2** (nit, `docs/USAGE.md`; classed **roadmap** under I93). The I89 sentence says
  every row's Make primary is off while one saves, then that the Edit buttons are off until that
  Make primary has read the list again, which suggests that Make primary and the saving row's Remove
  come back when the save lands; in code all three use one flag, cleared in `finally` after the list
  read, so they come back together, and the sentence's added line is longer than the paragraph's
  wrap. Proposed fix: a ROADMAP section M line, and if the page is touched for NP-SRC-P10-V1-1, say
  that every row's Make primary and Edit, and the saving row's Remove, stay off until that Make
  primary has read the list again. The verifier's I93 reason: record wording only; each part of the
  sentence is true, so it is not an untrue statement on a public page, and no behaviour is wrong.

**Documentation side** (rulings I90 and I91, on the diff `75c290fe..8f1f994d`): I90 **fixed**, I91
**fixed**; five new problems, NP-DOCS-V9-4 (minor, classed fix), NP-DOCS-V9-5 (minor, classed fix
and in I92's scope), and NP-DOCS-V9-1 to NP-DOCS-V9-3 (nits, classed roadmap).

* **I90, fixed.**

> I counted the registry myself. BUILTIN_PROVIDERS holds 38 classes. Six are keyless and on by
> default: shodan_internetdb, ipinfo, rdap, circl_hashlookup, dshield and onionoo. Four are keyless
> and off: spamhaus, cymru_mhr, robtex and crt_sh.
>
> What the DEPLOY.md section 3.1 bullet says, checked:
>
> - It says "38 registered providers".
> - It names the six (Shodan InternetDB, IPinfo Lite, RDAP, CIRCL hashlookup, SANS ISC DShield,
>   Onionoo) and the four (Spamhaus, Team Cymru MHR, Robtex, crt.sh) by the names the other pages
>   use. IPinfo Lite is the old bullet's word, and the guard's whole-word match accepts it.
> - The abuse.ch sentence is unchanged, word for word.
> - The key list is unchanged apart from ", among them". Every name in it is a real Secrets
>   environment key: I set all 15 variables, the Censys and X-Force halves included, and each landed
>   in its own field. Each is forwarded by deploy/docker-compose.agnostic.yml (lines 102 to 116), so
>   the closing parenthesis, "forwards every key named here", is true. The twelve Round 11 keys are
>   not named and ride the overlay, which section 2.7 states.
> - "See docs/ENVIRONMENT.md section 2.7 for every key" holds for the providers this bullet covers.
>   Section 2.7 names ABUSECH_AUTH_KEY, the twelve Round 3 variables and the twelve Round 11 ones.
>   It does not name ABUSEIPDB_API_KEY or VIRUSTOTAL_API_KEY; those are on the bullet before and in
>   section 2.3.
>
> Rewrap: a word count of old against new shows the only words lost are "Round 3" and "17" (the
> stale framing the ruling removes), "Keyless" (now lower case) and "DoH". "DoH" is still true of
> the rdap provider, so its loss is recorded as NP-DOCS-V9-1.
>
> Markdown: Python-Markdown renders the bullet with all 19 code spans intact and the Censys pair on
> one line. Backticks and bold markers balance.
>
> Tests: test_round21_help_center_docs.py gives 32 passed at the head. With git show
> 75c290fe:DEPLOY.md in place, test_the_compatibility_page_counts_the_built_in_enrichment_providers
> fails ({'17'} against {'38'}). I restored the file and the tree is clean.
>
> Grep of the current guides for other stale counts:
>
> - docs/ENVIRONMENT.md section 2.3, Round 3 row: "the 17-provider enrichment SPI". This is the same
>   claim I90 corrected (NP-DOCS-V9-4).
> - docs/HANDOFF.md line 50 still says DEPLOY "still says 17" (NP-DOCS-V9-5, already in I92's
>   scope).
> - Left as true or historical: SECURITY.md line 30 (19 providers at Round 3), .env.example ("Round
>   3 added 17", "Round 11 added 19 more"), docs/ROADMAP_RESEARCH.md (a dated snapshot that tells
>   readers to re-verify), the ROADMAP history at line 1729, HANDOFF's commit table and the
>   CHANGELOG and research records.

* **I91, fixed.**

> Section 18's list of the guard's limits now has eight items. The two new ones sit before the last,
> each with its probe and ruling tag, and _GUARD_LIMITS holds both: the abbreviation probe as
> "flags", the named-clause probe as "miss".
>
> The guard did not change. git diff -U0 75c290fe..8f1f994d of the test module has two hunks, both
> pure additions (the two rows and the I90 block) and no removed line, so _read_claims, _NOT_READ,
> _BROAD_NOT_READ, _CLAUSE_BREAK and denied are byte for byte the same.
>
> Guard runs:
>
> - "OpenSearch (e.g. version 2) is never read." is flagged. The (i.e. the fork) and "Wazuh indexer
>   etc. are never read" variants are flagged too.
> - "OpenSearch is polled, and OpenSearch keys are never read back." passes, and so do the "not read
>   back", ", but" and ", while" variants.
> - I loaded the c4dd6f57 copy of the guard, which is before I82. It passes the abbreviation probe;
>   75c290fe and the head flag it, so "new since I82" is true. The named-clause probe passes on all
>   three, so "as the guard before ruling I82 did too" is true.
> - The record's mechanism is right: since I82 a sentence end is a clause break, and the full stop
>   of the abbreviation is read as one.
>
> The limits test fails on the old section 18 (git show 75c290fe:.../FIX/AS-BUILT.md): "OpenSearch
> (e.g. version 2) is never read." is not in the section. I restored the file.
>
> The bullets render as list items, and "2) is never read." does not start an ordered list.
>
> The ruling's requirements are met. My own variants show both bullets are worded wider than the
> behaviour:
>
> - The abbreviation flag applies only to the broad denials. "OpenSearch (e.g. version 2) is not
>   read.", "isn't read", "is not polled" and "(e.g. 2.x) is not read yet" pass.
> - The named-clause miss applies only within one sentence piece. With a semicolon or a full stop
>   between the claim and the denial, the claim is flagged.
>
> That is record wording, recorded as NP-DOCS-V9-2 (roadmap under I93).

* **NP-DOCS-V9-4** (minor, `docs/ENVIRONMENT.md`; classed **fix** under I93; **settled** by I95,
  section 22.9). The section 2.3 table's Round 3 enrichment row says "**Round 3**: the 17-provider
  enrichment SPI (section 2.7)", but the enrichment SPI never held 17 providers: it held 19 at Round
  3 (section 2.7 says "Round 11 grew the registry from 19 to 38") and holds 38 now. This is the
  claim I90 corrected in `DEPLOY.md`, and no registry guard reads this page. Evidence: the row
  ("**Round 3**: the 17-provider enrichment SPI (§2.7); all optional + default-off; ..."), section
  2.7's "**Round 11** grew the registry from 19 to **38 providers**", `.env.example`'s correct
  "Round 3 added 17 providers behind an EnrichmentProvider SPI", and `BUILTIN_PROVIDERS` with 38
  entries. Proposed fix: reword the cell to say what Round 3 added, as `.env.example` does, for
  example "**Round 3**: 17 of the enrichment SPI's providers (§2.7; the registry holds 38)"; no
  guard is needed, though the I90 registry guard could read the row. The verifier's I93 reason:
  `docs/ENVIRONMENT.md` is under `docs/` outside `docs/research`, so it is a public page, the phrase
  is untrue at Round 3 and now, I90 already ruled the same phrase in `DEPLOY.md` needed correcting,
  and the fix is a one-cell rewording.
* **NP-DOCS-V9-5** (minor, `docs/HANDOFF.md`; classed **fix** under I93, in I92's scope). HANDOFF's
  "Open for a ruling or an owner (INT.md section 21.12)" sentence still lists NP-DOCS-V7-2 as
  "`DEPLOY.md` section 3.1 still says 17 enrichment providers where the registry holds 38" and
  NP-DOCS-V8-1 as open, while at `8f1f994d` DEPLOY says 38 and section 18 records both shapes;
  ROADMAP section M's open line says the same. Proposed fix: REC under I92 marks NP-DOCS-V7-2 and
  NP-DOCS-V8-1 settled by I90 and I91 in HANDOFF and ROADMAP and records the other rulings. The
  verifier's I93 reason: the page is public and the sentence untrue at this head, and I92 already
  gives these pages to REC. **Settled** by these records (section 22.6).
* **NP-DOCS-V9-1** (nit, `DEPLOY.md`; classed **roadmap** under I93). Four imprecisions in the
  reworded enrichment bullet, from the old text or the rewrap, none leading an operator to a wrong
  action: `TLSOC_IPINFO_TOKEN` is listed under "Keyed + default-off" while the same bullet names
  IPinfo Lite among the keyless providers on by default (the token is optional and raises the rate
  limit; section 2.7 groups it the same way); the rewrap dropped "DoH" from "RDAP/DoH", though the
  rdap provider still does DNS-over-HTTPS; "See `docs/ENVIRONMENT.md` section 2.7 for every key"
  holds for this bullet's providers, but section 2.7 does not name `ABUSEIPDB_API_KEY` or
  `VIRUSTOTAL_API_KEY`; and "Toggle each in Settings → Enrichment" is the short form of Settings →
  Integrations → Enrichment. Proposed fix: a ROADMAP section M line for the next DEPLOY pass. The
  verifier's I93 reason: record-level wording, I90 keeps the key list as it was, and each statement
  still points the operator to a real, forwarded key and the right Settings section.
* **NP-DOCS-V9-2** (nit, `FIX/AS-BUILT.md`; classed **roadmap** under I93). Section 18's two new
  limit bullets hold for their probes but are worded wider than the guard behaves: the abbreviation
  flag applies only to a broad denial, and a narrow denial after an abbreviation still clears; the
  named-clause miss holds only when the claim and the denial share one sentence piece, and across a
  semicolon or a full stop the claim is flagged. Proposed fix: a ROADMAP section M line to qualify
  both bullets. The verifier's I93 reason: record wording about a test guard's limits inside
  `docs/research`; no public page is affected, and the wording only overstates a limit, never
  letting a claim pass.
* **NP-DOCS-V9-3** (nit, `backend/tests/test_round21_help_center_docs.py`; classed **roadmap** under
  I93). The comment above `_GUARD_LIMITS` says "The last three are the shapes the guard of c4dd6f57
  flagged and ruling I82's refers-back rule and natural denials let through", but the two I91 rows
  now follow those three, so "the last three" points at the wrong rows. Proposed fix: a ROADMAP
  section M line to reword the comment or move the I91 rows above the three. The verifier's I93
  reason: a comment in a test guard, which changes nothing the test checks.

### 22.4 The checks the verifiers ran

* **Source side**, at `8f1f994d` in a detached verifier worktree, clean at the end: the new
  `Wizard.one-make-primary.round21.test.tsx` passes 3 of 3, and with the `75c290fe` `Wizard.tsx` in
  place all three fail (twice "Received element is not disabled", once the `aria-disabled` attribute
  missing), the file then restored; the wizard, Sources and source page suites
  (`src/soc/pages/__tests__/Wizard`, `src/soc/pages/__tests__/Sources`, `src/soc/sources`) 40 files,
  463 of 463; `npx tsc --noEmit` exit 0 and `npx eslint --max-warnings 0` exit 0 on `Wizard.tsx` and
  the new test; a build stamped as CI builds it (`TLSOC_VERSION` 0.2.2, channel testing, the full
  head SHA, a UTC date) with the entry chunk at 310,547 B, unchanged, and `bundle-first-paint` 43 of
  43 with `REQUIRE_DIST_BUILD=1`; its own backend (in-memory store, auth off) with the Demo seeded
  and turned off and two Elasticsearch pull sources made through `POST /api/sources`, the built
  Console served by `vite preview`, and Playwright with `POST /api/sources` held on the head build
  (the other row's Make primary disabled, a mouse click and focus with Enter and Space sending no
  second save, the saving row's Remove `aria-disabled`, the other row's Remove not and opening its
  confirmation, and after release the second Make primary accepted with 200, a toast and no 409), on
  a build of the old `Wizard.tsx` (the second save sent while the first was held, the first row's
  Make primary back, and a second save of it refused: statuses 200, 200 and 409 with the "Someone
  changed this source" toast) and on the remount path of the head build (Back, then Data sources
  while a save is held: Make primary enabled, the saving row's Remove not `aria-disabled`, 200 then
  409), confirmed by a temporary Vitest probe that was removed; fatal ruff on `backend/app`,
  `backend/tests`, the updater and `scripts` clean; no en or em dash in the added lines of the
  scoped diff; the trailers and identity on `1dfbac32`, `4cf88afe` and `8f1f994d` correct. It
  stopped every process it started and removed its build folders and caches.
* **Documentation side**, from `backend/` with the proxy variables unset, in a detached worktree at
  `8f1f994d`: `test_round21_help_center_docs.py` 32 passed; with `75c290fe`'s `DEPLOY.md` in place
  the registry guard's `test_the_compatibility_page_counts_the_built_in_enrichment_providers` fails
  (`{'17'}` against `{'38'}`), and with `75c290fe`'s `FIX/AS-BUILT.md` in place the limits test
  fails, each file restored; the guard probes with `_read_claims` at the head, at `75c290fe` and
  with the copy from `c4dd6f57` (before I82), on the two ruling probes and 25 variants of its own;
  the registry counted from the `BUILTIN_PROVIDERS` manifests (38, six keyless on, four keyless
  off); the `Secrets` environment check for the 15 named keys and their forwarding in
  `deploy/docker-compose.agnostic.yml`; a Python-Markdown render of the `DEPLOY.md` bullet and of
  the section 18 limits list; the docs, version, enrichment and records set (38 files matching the
  pattern, with `test_app_knowledge`, `test_shipped_content_portable`, `test_round21_int_seams` and
  `test_round21_primary_manifest_rule`), 1,212 passed and 7 skipped; `check_docs` 103 public pages;
  `build_app_knowledge --check` current, 1,613 chunks; `check_version` consistent (app 0.2.2, docs
  0.2); ruff `E9,F63,F7,F82` clean; the dash check on the added lines of `75c290fe..8f1f994d` and in
  the six commit messages empty; the spine diff `dfbcd6bf..8f1f994d` on `case_manager.py`, `risk.py`
  and `signatures.py` empty; all six commits by Claude with a blank line and exactly the two trailer
  lines; no model identifiers, local paths, ports or email addresses in the added lines. It removed
  its caches and scratch files, and its worktree was clean.

### 22.5 Entry chunk, and what ran here

Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the full head SHA, a UTC date): **310,547
B** on `8f1f994d`, 0 B from the 310,547 B of `028a6dd2` (section 21.11), 8,439 B inside the 318,986
B budget and under the 400,000 B ceiling. The orchestrator measured it after `1dfbac32`, the source
verifier on its own build, and this step on its own full `npm run build` of `8f1f994d` (3,908
modules, 286 chunks, no warnings): the same figure each time, since I89 replaces one comparison in
`Wizard.tsx`, which is in the entry, and adds no byte. `bundle-first-paint` reads 43 of 43 with
`REQUIRE_DIST_BUILD=1` on each build. No `ENTRY-LEDGER.md` row is added: the ledger keeps one row
for each merge that measured it, and this batch has no merge.

**What ran here and what did not.** The full backend suite did not run after `028a6dd2` (section
21.8). The commits since change no backend application code: `f9adf822` extends
`test_round21_help_center_docs.py`, whose registry guard now reads `DEPLOY.md` too and whose
`_GUARD_LIMITS` has two more rows, with no new test function, so the count stays 19,076 passed; the
34 record and docs test files pass on this step's head (below), and CI runs the full suite on the
pushed head. `npm run test:strict` ran once on `8f1f994d`, by this step, with the stamped build in
place, from 17:48 to 18:00 UTC: 1,091 files, **13,076 passed and 1 skipped**, 0 failed, its 5
contract checks passed, 0 bytes on stderr and no captured console output, exit 0, in 705 s; the
three cases more than section 21.8's 13,073 are I89's, in the one file more. The orchestrator and
the source verifier ran the wizard, Sources and source page suites (40 files, 463 of 463), and
neither ran the whole Console suite; CI runs it on the pushed head too. The lanes of section 21.10
did not run again: no backend application code and no deploy, updater, workflow, shell, Dockerfile
or requirements file changed since `028a6dd2`.

### 22.6 The I92 records

| Record | Change |
|---|---|
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I89: the setup wizard's Data sources step runs one Make primary at a time while the viewer stays on the step, every row's Make primary off while one saves and the saving row's Remove waiting, so a second click no longer sends a save on the revision the first is replacing; the documentation bullet names I90, the deployment guide's enrichment bullet giving the registry's count and naming the keyless providers; both bullets rewrapped with no other word changed, checked by a word diff, and the neighbouring list items untouched (`a16b7731`) |
| `docs/releases/0.2.2.md` | the source saves line gains I89 with the same qualifier; the verification evidence says the commits after `028a6dd2` include I89's wizard change, checked on `8f1f994d`, gives this step's strict run and the unchanged entry chunk, and says the backend commits since change no application code; Pending says the branch was pushed again at `75c290fe`, whose aggregate passed (23 of 25 check runs succeeded, 2 skipped), and that the commits after it wait for the push; the page's other list items are byte for byte as they were, its 31 list items counted before and after (`6b5e45dd`) |
| Knowledge corpus | regenerated in its own commit after the 0.2.2 page changed (`5cfe968c`): one chunk added (`releases/0.2.2#verification-evidence:3`) and four changed (`#also-in-this-release:1` and `#verification-evidence:0` to `:2`), so 1,614 chunks, with the same five breadcrumb warnings; the other records are not in the corpus |
| `ROADMAP.md` section M | the line for the source saves left after I79 and I80 is ticked (the release point under I87, the fallback under I88 with the plugin receiver a recorded residual, and NP-SRC-P9-V2-1 in part under I89), with a new unticked line for what stays open (NP-SRC-P10-V1-1 for the orchestrator, the plugin receiver residual and the three residuals carried from before); the line for the documentation left after I81 to I84 is ticked (NP-DOCS-V7-2 under I90, NP-DOCS-V8-1 under I91), with a new unticked line for NP-DOCS-V9-4, the guard's recorded limits, the registry guard's soft spot, the repeated detail sentence and the frozen Compose comment; one unticked line each for NP-SRC-P10-V1-2, NP-DOCS-V9-1, NP-DOCS-V9-2 and NP-DOCS-V9-3; the I85 watch item unchanged (`5707238c`) |
| `INT.md` section 21.12 and this section | each item a ruling of I87 to I91 decided reads **Settled** with its ruling and a pointer here (the I79 release point under I87, the I80 fallback under I88, NP-DOCS-V7-2 under I90, NP-DOCS-V8-1 under I91, the plugin receiver residual under I88); NP-SRC-P9-V2-1 reads **Ruled** by I89 and **partly** done, with NP-SRC-P10-V1-1 open; the records items read **Done**, the push item naming `75c290fe` |
| `AGENTS.md` | the section 7 and 8 Console count lines (13,076 passed, 1 skipped / 1,091 files, the backend count unchanged at 19,076 passed), the section 10 ruling range (I1 to I93), the Round 21 baseline paragraph (I89's change checked on `8f1f994d`, this step's strict run, pull request 167 pushed at `75c290fe`, the rulings and what stays open) and the Round 21 bullet (the wizard's Make primary off on every row while one saves, as long as the viewer stays on the step, and rulings I11 to I93) (`66df2659`) |
| `docs/HANDOFF.md` | the Round 21 status (the rulings up to I93 and the records through I92, pull request 167 pushed at `75c290fe`, this step's strict run on `8f1f994d`), the items I87 to I91 settled and NP-SRC-P10-V1-1 and NP-DOCS-V9-4 open for the orchestrator (NP-DOCS-V9-5), what is next (the G1 answer, the orchestrator's decision, whether 0.2.1 is re-dated, the push) and the quick start count (`2de16939`) |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I93, the INT row names section 22, the FIX row I90 and I91 and the SRC row I87 to I89 (`9dbd55be`) |
| `docs/releases/known-limitations.md` | unchanged: no Version 0.2.2 entry names the wizard's Make primary, the deployment guide's provider count or the read-claim guard's limits |
| `Journal.md` | the two verifiers' entries (17:44Z, source side then documentation side) as given, then this step's own entry, after the orchestrator's 17:31Z entry |

**Read from the GitHub API, read only.** Pull request 167 is open and not merged, from
`claude/round21` into `Testing`, with `75c290fe` as its head. That commit's `CI passed` check run
completed with success at 17:49 UTC on 2026-12-27; of its 25 check runs, 23 succeeded and 2 were
skipped (Assemble Stable documentation and Deploy Stable documentation), the Web UI tests finishing
at 17:38 UTC and the backend tests at 17:49 UTC. No `v0.2.1` tag exists yet; `v0.2.0` is the newest
`v0.2` tag. The commits after `75c290fe` (the sign-off of I87 to I93, the I89 to I91 commits, the
corpus, the orchestrator's Journal entry and these records) reach the pull request when the
orchestrator or the maintainer pushes the branch; this step pushes nothing.

**Said as built, not as ruled.** The records say what I89 does: every row's Make primary is off
while one saves, for as long as the viewer stays on the Data sources step. The CHANGELOG and the
0.2.2 page say "while the viewer stays on the step" and "while you stay on the Data sources step",
so neither claims more than the code does. The three Help Center sentences `1dfbac32` wrote (in
`docs/USAGE.md`, `docs/sources/index.md` and `docs/getting-started/first-run.md`) say the wizard
runs one Make primary at a time without that qualifier; changing them, or the code, is the
orchestrator's decision under NP-SRC-P10-V1-1, and this step leaves them as they are.

Checks on the records, run on this step's tree: the 34 record and docs test files (those matching
docs, release, whats_new, records, changelog, journal, known_limit and version, with
`test_app_knowledge`, `test_shipped_content_portable`, `test_round21_int_seams`,
`test_round21_help_center_docs` and `test_round21_primary_manifest_rule`) gave 1,029 passed and 7
skipped; `check_docs` (103 pages), `build_app_knowledge --check` (current, 1,614 chunks),
`check_version` (with and without the testing channel; app 0.2.2, docs 0.2) and `build_release_notes
--check` (4 releases, newest update `0.2.2.2026-12-r21`) pass; the ruff fatal set is clean. The dash
check over the diff from `8f1f994d` and over this step's commit messages prints nothing, every prose
line the records add or rewrap is at most 100 characters where the file keeps that width, a search
of the diff for local paths, addresses, email addresses and model identifiers finds none, every
commit of this step carries the Claude identity and both trailer lines, and the spine diff against
`dfbcd6bf` is empty.

### 22.7 What is left

* **For the orchestrator** (classed fix under I93, so the verifiers did not mark them done):
  NP-SRC-P10-V1-1, the wizard's Make primary state lost when the viewer leaves the Data sources step
  and comes back while a save is in flight, with the three Help Center sentences that say one at a
  time; and NP-DOCS-V9-4, the "17-provider enrichment SPI" in the Round 3 row of
  `docs/ENVIRONMENT.md` section 2.3. Each has an unticked ROADMAP section M line until it is
  decided. **Settled** since: NP-SRC-P10-V1-1 by I94 and NP-DOCS-V9-4 by I95, the first leaving
  NP-SRC-P11-V1-1 open (section 22.9), and that by I97, leaving NP-SRC-P12-V1-1 open (section
  22.11).
* **ROADMAP section M lines** (unticked): the source saves left after I87 to I89 (NP-SRC-P10-V1-1,
  the plugin receiver residual under I88, the Enabled switch during a bulk save of its row, the
  record of the viewer's own saves living only while the list is open, and the wizard's list read
  that lands after the Add flow's save); the documentation left after I90 and I91 (NP-DOCS-V9-4, the
  guard as a reading of sentences, the registry guard's soft spot for a keyless provider dropped
  from a full list, the repeated detail sentence under I84 and the frozen Compose comment under
  I77); one line each for NP-SRC-P10-V1-2, NP-DOCS-V9-1, NP-DOCS-V9-2 and NP-DOCS-V9-3 under I93;
  the holders I85 accepts, a watch item; and the CI timing items left after I66 to I69.
* **The two open questions.** The G1 question for the user: whether gate G1 should leave out a
  must-not pick that Rules makes too (SIGNOFF W19); until it is answered, Rules stays the only
  method that can be chosen. And whether the 0.2.1 records are re-dated again: they name 2026-12-23
  as the tag date, and no `v0.2.1` tag has been pushed (the tag is the maintainer's step, REL-D25
  and REL-D26).
* **The push.** The commits after `75c290fe` reach pull request 167 when the orchestrator or the
  maintainer pushes the branch, then CI on the new head and, after the merge, the `Testing` push
  run.

Rules stays the only method that can be chosen until the G1 question is answered, and no record says
otherwise.

### 22.8 The I92 records review

A records verifier read the I92 records on `9b77cfdd` (the nine records commits `a16b7731` to
`9b77cfdd` on top of `8f1f994d`), read only: every changed passage; the CHANGELOG and 0.2.2 list
items before and after, with the 0.2.2 page read in a Help Center bundle it built into scratch (no
item is folded into another); the quotes of section 22.3 and the two verifier entries in
`Journal.md` against the verifiers' text (both match exactly); pull request 167, the check runs of
its three pushed heads and the `v0.2` tags through the GitHub API, read only; the wizard code, the
new test's three cases, the corpus chunk diffs and the enrichment registry. It rebuilt the Console
stamped as CI builds it (3,908 modules, entry chunk 310,547 B, first-paint 43 of 43) and ran `npm
run test:strict` once (1,091 files, 13,076 passed and 1 skipped, nothing on stderr). Its checks: the
34 record and docs test files gave 1,029 passed and 7 skipped; `check_docs` (103 pages), the
knowledge check (1,614 chunks), `check_version`, the release notes check and the ruff fatal set
pass; the dash, trailer, identity and spine checks are clean; on `75c290fe`, 23 of 25 check runs
succeeded, 2 were skipped and `CI passed` succeeded. It marked I92 partly done: the figures, the
Journal, the quotes, the ROADMAP lines and every CHANGELOG and 0.2.2 statement hold. It reported
three new problems, each classed under I93, and this step checked each claim against its source
before changing anything.

| Id | I93 class | Record | Outcome |
|---|---|---|---|
| NP-REC-I92-1 | fix | `docs/research/2026-12-round21/README.md` (the SRC row), and `docs/HANDOFF.md` (the Settled list) | **Fixed.** The claim holds: `Wizard.tsx` keeps `busyId` in the state of `SourcesStep`, which renders only while the Data sources step is shown, so Back and then Data sources mount it again with no Make primary in flight; and no commit after `8f1f994d` changes `Wizard.tsx`, so NP-SRC-P10-V1-1 is not fixed in code. The row said "the setup wizard's Make primary disabled on every row while one runs" with no qualifier; it now reads "while one runs, as long as the viewer stays on the step (I87 to I89; leaving the step and coming back while a save runs is NP-SRC-P10-V1-1)", which stays true if the code is fixed later. HANDOFF's Settled list now reads "I89, in part, turns every row's Make primary off", the paragraph rewrapped to its end in the same 27 lines (`bbcd40ed`) |
| NP-REC-I92-2 | fix, as claimed | `docs/ENVIRONMENT.md` section 2.3, the Round 3 row | **The claim is wrong, and nothing was changed for it** (below) |
| NP-REC-I92-3 | roadmap | `docs/releases/0.2.2.md` (Pending) | **Not fixed; a ROADMAP section M line.** The bullet names the commits after `75c290fe` as the sign-off of I87 to I93, ruling I89's wizard change, the I90 and I91 records and these records, so the deployment guide change and its registry guard in `f9adf822`, the corpus regeneration `4cf88afe` and the orchestrator's Journal entry `8f1f994d` have no name of their own. Every commit it names is real and it says truly that the commits after `75c290fe` wait for the push, so it is record wording, not an untrue sentence; the page is unchanged and the line asks the next pass to name them as section 22.2 does (`b80cef89`) |

**NP-REC-I92-2 checked.** Counted again here from `BUILTIN_PROVIDERS`: 38 providers; keyless and on
by default, Shodan InternetDB, IPinfo Lite, RDAP, CIRCL hashlookup, DShield and Onionoo; keyless and
off, Spamhaus, Team Cymru MHR, Robtex and crt.sh. The verifier's figures hold, but its reading of
the cell does not. The table in section 2.3 is laid out by round, and the clause sits in the Round 3
row, so the three providers it names are the keyless ones Round 3 added, each of them on by default
today. The next row, Round 11, says "The 7 new keyless providers need no env var at all: CIRCL
hashlookup / DShield / Onionoo are default-on; Spamhaus / Cymru MHR (need the host's own resolver)
and Robtex / crt.sh (slow) are default-off toggles", so the two rows name all ten keyless providers,
six on and four off, as the registry holds, and section 2.7 groups them the same way (Round 3's
three, then Round 11's three on and four off). The `DEPLOY.md` bullet I90 corrected was a different
shape: it stood alone as current guidance, named only Round 3's three keyless providers and had no
Round 11 counterpart. The I83 verifier read this row as history (section 21.3). So the clause is
true and the cell is not half stale: NP-DOCS-V9-4, the "17-provider enrichment SPI" phrase in the
same cell, stays open for the orchestrator as section 22.7 says, and its ROADMAP line needs no added
clause. When that cell is reworded, keeping the keyless clause to Round 3's providers (for example
"the three keyless ones Round 3 added") keeps it true; a rewording that gives the registry's 38
beside it would make the three read as the whole list.

**Regeneration and checks.** None of the files this step changed is in the Help Center: `mkdocs.yml`
leaves `HANDOFF.md`, `ENVIRONMENT.md` and `research/` out with `exclude_docs`, and ROADMAP and the
Journal sit outside `docs/`, so the corpus was not regenerated and the knowledge check reads
current. Checks after the fixes, on this step's tree: the 34 record and docs test files gave 1,029
passed and 7 skipped; `check_docs` (103 pages), `build_app_knowledge --check` (current, 1,614
chunks, the five breadcrumb warnings), `check_version` (with and without the testing channel; app
0.2.2, docs 0.2) and `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`)
pass; the ruff fatal set is clean. The dash check over the diff from `9b77cfdd` and over this step's
commit messages prints nothing, a search of the diff for local paths, addresses, email addresses and
model identifiers finds none, every commit of this step carries the Claude identity and both trailer
lines, and the spine diff against `dfbcd6bf` is empty. The records verifier's Journal entry (18:30Z)
is in `Journal.md` as given, followed by this step's own entry.

Section 22.7's items stand (NP-SRC-P10-V1-1 and NP-DOCS-V9-4 since settled by I94 and I95, section
22.9): NP-SRC-P10-V1-1 and NP-DOCS-V9-4 for the orchestrator, the ROADMAP section M lines (now with
one for NP-REC-I92-3), the two open questions and the push, which this step does not do. Rules stays
the only method that can be chosen until the G1 question is answered.

### 22.9 Rulings I94 to I96

SIGNOFF's last table, "Rulings on what the I87 to I92 checks found (2026-12-27)", rules on the two
problems ruling I93 sent back to this batch, NP-SRC-P10-V1-1 (a built-in behaviour that is wrong)
and NP-DOCS-V9-4 (a public page that says something untrue), and on NP-REC-I92-2, the record claim
the records fixer showed to be wrong (section 22.8). The orchestrator built I94 and I95 itself on
the round branch, with no track and no merge, and two adversarial verifiers checked the head
`e9eb55aa` read only, one for the source side (I94) and one for the documentation side (I95,
NP-REC-I92-2 and the public pages I89 to I94 touch). This subsection records the rulings, the
commits, the verifiers' verdicts, new problems and checks, the entry chunk, what ran here, the I96
records and what is left. It ran on 2026-12-27 from 18:47 UTC. Section 22.10 records their review,
and section 22.11 rulings I97 to I99, on what these checks found, and the I99 records.

**What I94 to I96 decided.**

| Id | Decision |
|---|---|
| I94 | NP-SRC-P10-V1-1: the setup wizard, not its Data sources step, holds the Make primary in flight, so a step left and opened again while a save runs still has every row's Make primary disabled and the saving row's Remove waiting, and the second save that was refused with the notice that blames someone else is never sent. A Console case fails before (the save held, Back, then Data sources). The 60 B it adds to the entry chunk are accepted under W1 as a correctness fix with their own ENTRY-LEDGER row, as I71 did, with no package allowance or reserve spent. The ruling says that with it the three pages' "one at a time" is true without a qualifier, and that the records drop the "while the viewer stays on the step" qualifier and mark I89 done. |
| I95 | NP-DOCS-V9-4: the Round 3 enrichment cell of `docs/ENVIRONMENT.md` section 2.3 says Round 3 added 17 of the enrichment SPI's providers and that the registry holds 38, in place of "the 17-provider enrichment SPI", and calls its three keyless providers the ones Round 3 added. NP-REC-I92-2 is settled by the records fixer's reading (section 22.8). |
| I96 | REC records I94 and I95 in the CHANGELOG, the 0.2.2 page, ROADMAP section M, this section, the ENTRY-LEDGER, AGENTS, HANDOFF, the round README and the Journal. I93 still holds: a later minor finding gets a ROADMAP line. Rules stays the only method that can be chosen until the G1 question is answered. |

**The commits.**

| Commit | What it does |
|---|---|
| `4ba7db02` | Journal: the I92 records verifier's entry (18:30Z) and the I93 records fixer's entry (18:40Z) |
| `0dd52ea3` | SIGNOFF: rulings I94 to I96 on what the I87 to I92 checks found |
| `295922bb` | I94 (NP-SRC-P10-V1-1): `Wizard` in `webui/src/soc/pages/Wizard.tsx` holds the Make primary in flight (`primaryBusyId`) and passes it and its setter to `SourcesStep` (`busyId`, `setBusyId`), which no longer keeps its own; a fourth case in `Wizard.one-make-primary.round21.test.tsx` holds the save, clicks Back, then Data sources, and checks that every row's Make primary is disabled, a click sends nothing, the saving row's Remove waits and everything comes back once the save lands; the `SRC/AS-BUILT.md` note "I94, NP-SRC-P10-V1-1" |
| `aa4efed5` | I95 (NP-DOCS-V9-4): the Round 3 enrichment cell of `docs/ENVIRONMENT.md` section 2.3 reads "17 of the enrichment SPI's providers (§2.7; the registry holds 38)" and "the three keyless ones Round 3 added (Shodan InternetDB / IPinfo Lite / RDAP-DoH)" |
| `e9eb55aa` | Journal: the orchestrator's entry for the I87 to I92 checks, the rulings I94 to I96 and the I94 and I95 builds |
| `0f93340e` | the I96 records: the CHANGELOG (below) |
| `9a6cad8e` | the I96 records: the ENTRY-LEDGER row for I94 |
| `e4a2f0a0` | the I96 records: ROADMAP section M |
| `d0ca42dd` | the I96 records: the 0.2.2 page |
| `ea2bce06` | the knowledge corpus regenerated after the 0.2.2 page changed |
| `3f147f3a` | the I96 records: AGENTS |
| `3232daa5` | the I96 records: HANDOFF |
| `bc006d36` | the I96 records: the round README |

**The verifiers' verdicts.** Both verifiers' results came to this step whole: each verdict with its
reasoning, each new problem with its evidence, proposed fix and I93 class, the tests run and the
Journal entry. The reasoning is quoted below as given; the Journal entries are in `Journal.md`.

**Source side** (ruling I94, at `e9eb55aa`): I94 **partly**; two new problems, NP-SRC-P11-V1-1 (low,
classed fix) and NP-SRC-P11-V1-2 (nit, classed roadmap).

* **I94, partly.**

> The path the ruling names is fixed. The wizard holds primaryBusyId and passes busyId and setBusyId
> to SourcesStep. setPrimary sets the flag before the save and clears it in its finally, through the
> wizard's setter, which is stable. On the success, 409, other failure and failed list read paths
> the flag still clears. Toasts are global, so they still show after the step unmounts. A Demo row
> returns before the flag is set. The Retry catalog remount keeps the flag, and a keyboard step
> change goes through the same buttons. A hung save cannot hold the flag for good: the bundled
> proxy's read timeout ends it, and holding it until then is right because the server may still
> apply the save. The fourth case fails with the I89 Wizard.tsx (4ba7db02) at its first
> toBeDisabled, with the other three passing, and all four pass at e9eb55aa. Browser scenario A:
> save held, Back, Data sources. Both rows' Make primary and Edit were disabled, and mouse, Enter
> and Space sent nothing. The saving row's Remove was aria-disabled and opened no dialog, while the
> other row's Remove was not and opened its confirmation. After release there was one 200 and no
> 409, and every control came back. Scenario B, released while the step was not shown: on return the
> controls were enabled, the list showed the new Primary, and there was one 200. The entry chunk
> grows by exactly 60 B under the same stamp (310,547 to 310,607 B). The ruling's further claim
> fails: it says that with this fix the three pages' 'one at a time' is true without a qualifier,
> and that the second save refused with the notice that blames someone else is never sent. Both hold
> only while the same Wizard instance stays mounted. Close on a re-run and Launch on the first run
> both stay enabled during a save. Either one unmounts the Wizard, and with it primaryBusyId. A
> wizard re-run from Settings then starts with every Make primary on and the saving row's Remove not
> waiting. A second save goes out on the stale revision and is refused with that notice. Even with
> no click, the first save's list read goes to the closed wizard, so the re-run wizard keeps the
> pre-save list, and its next Make primary is refused the same way (NP-SRC-P11-V1-1). So the I96
> records cannot yet drop the qualifier truthfully, and USAGE, sources/index and first-run are
> untrue on this path today.

* **NP-SRC-P11-V1-1** (low, `webui/src/soc/pages/Wizard.tsx`; classed **fix** under I93; **settled**
  by I97, section 22.11, which leaves NP-SRC-P12-V1-1 open). The wizard unmounts when it is closed
  or launched while a Make primary runs, and the flag goes with it: Close on a re-run (`onExit`) and
  Launch on the first run (`onComplete`) are both enabled during the save
  (`disabled={loading || transitionBusy}`), and `App.tsx` renders the wizard only while
  `!setupComplete || forceWizard`. A wizard run again from Settings is a new instance with
  `primaryBusyId` null, so while the first save is still in flight every row's Make primary and Edit
  are on and the saving row's Remove no longer waits; a second Make primary on that row goes out on
  the revision the first save is replacing, and one of the two is refused with "Someone changed this
  source after the list loaded". With no click at all, the first save's list read refreshes the
  closed wizard (its `refreshStatus`), so the wizard run again shows the source as not primary just
  after the toast said it is, and its next Make primary is refused the same way. `docs/USAGE.md`,
  `docs/sources/index.md` and `docs/getting-started/first-run.md` say the wizard runs one Make
  primary at a time and every row's Make primary is off while one saves, untrue on this path.
  Evidence: the built Console against the verifier's own in-memory backend (auth off, the Demo
  seeded then turned off, two Elasticsearch pull sources, neither primary), each save held with
  `page.route`. Scenario C (Settings, Re-run setup wizard, Data sources, Make primary on row 1 held,
  Close, Re-run setup wizard, Data sources): both rows' Make primary and Edit enabled, row 1's
  Remove without `aria-disabled`, one click sending a second save with the same
  `expected_updated_at`, the statuses 200 then 409 and the toast "Verifier search 1 was not made the
  primary source. Someone changed this source after the list loaded, so nothing was saved. The list
  is reloading; check it and try again." Scenario C2, the same with no click while held: the success
  toast, then the list still without Primary on row 1 and its Make primary on, and the next click
  answered 409 with the same notice. Scenario L (the first-run wizard, the save held, Continue
  twice, Launch, then Settings and Re-run): the same state, a second save sent, 409 and 200 with the
  same notice. Proposed fix: keep the wizard mounted while a Make primary runs, by disabling Close
  and Launch while `primaryBusyId` is set or holding them the way an unsaved source draft does, with
  `requestNavigation`'s exit and finish guarded the same way and a Console case (hold the save on a
  wizard run again, then check that Close is disabled, or that after Close and a rerun every Make
  primary stays off and no second save is sent); or keep the in-flight id outside the component and
  read the list again when the save settles; `Wizard.tsx` is in the entry chunk, so its bytes are
  reported before the merge. If it is ruled roadmap instead, the three Help Center pages and these
  records say "while the wizard stays open". The verifier's I93 reason: a built-in behaviour is
  wrong, the same one I94 fixes, reached through Close or Launch instead of Back (a second save sent
  and refused with a notice that blames someone else, and a list that contradicts the toast), and
  three public pages state without a qualifier a rule this path breaks, an overstatement, not an
  understatement.
* **NP-SRC-P11-V1-2** (nit, `webui/src/soc/pages/Wizard.tsx`; classed **roadmap** under I93). Two of
  the Data sources step's failure notices are lost when they arrive while the viewer is on another
  step: the step's own state holds them (`error`, `changedListError`, `changedListTitle`) and goes
  with the step. If the list read after a successful Make primary fails while the step is not shown,
  "The list didn't refresh" is lost, and the step opened again shows the list from before the save,
  the source the toast just called primary unmarked and its Make primary on, and its next Make
  primary is refused with the notice that blames someone else; if the save itself fails with another
  error while the step is not shown, "Couldn't update data sources" is lost too, though the list
  shown is right. Evidence: scenario D (the save released while on the Workspace step, the list read
  after it answering 503: the success toast, then the step without Primary on row 1, Make primary on
  and no error panel, and the next Make primary answered 409 with the someone-changed toast) and
  scenario E (the save answering 500 while away: no toast and no notice on return, the list
  unchanged, which is right, and the next Make primary answered 200); the same code is at
  `4ba7db02` and `75c290fe`, so it predates I94. Proposed fix: the wizard applies the list the save
  returns to its own sources, as the Sources list keeps the revision its save returned under I87,
  and keeps the two notices next to `primaryBusyId`, or the step reads the list again when it
  mounts. The verifier's I93 reason: it predates I94, needs the save or the list read after it to
  fail while the viewer is on another step, the server's revision check stops the stale save so
  nothing is overwritten, no public page describes these notices, and with the step shown the same
  stale list and refusal are reachable after the notice; a notice lost on a failure path, a nit, not
  a wrong outcome of the built-in flow. A ROADMAP section M line.

**Documentation side** (ruling I95, NP-REC-I92-2 and the public pages, at `e9eb55aa`): I95
**fixed**, NP-REC-I92-2 **fixed**; five new problems, NP-DOCS-V10-1 (minor, classed fix),
NP-SRC-V10-1 (low, classed roadmap; the same path as NP-SRC-P11-V1-1) and NP-DOCS-V10-2,
NP-CODE-V10-1 and NP-REC-V10-1 (nits, classed roadmap).

* **I95, fixed.**

> aa4efed5 changes only the Round 3 enrichment cell of docs/ENVIRONMENT.md section 2.3, and it says
> what the ruling asks: "17 of the enrichment SPI's providers (§2.7; the registry holds 38)" in
> place of "the 17-provider enrichment SPI", and "the three keyless ones Round 3 added (Shodan
> InternetDB / IPinfo Lite / RDAP-DoH)". Checked against the registry: BUILTIN_PROVIDERS holds 38
> classes. shodan_internetdb, ipinfo and rdap have keyless=True and default_enabled=True, and
> EnrichmentConfig sets use_shodan_internetdb, use_ipinfo and use_rdap to True. The abuse.ch trio
> has keyless=False and default_enabled=True (the Round 21 Auth-Key). The 17 Round 3 classes are
> GreyNoise, Shodan, Shodan InternetDB, Censys, BinaryEdge, IPinfo, OTX, Pulsedive, Spur, X-Force,
> URLhaus, ThreatFox, MalwareBazaar, RDAP, urlscan, HIBP and Project Honeypot. Of these, 11 keyed
> are off, 3 keyless are on and the trio is on, so the cell's specific clauses are all true. Checked
> against the history: CHANGELOG Round 3 Wave 2 says "17 new providers behind the SPI (19 registered
> classes)" and Wave 2.5 registers ProjectHoneypotProvider. AGENTS section 4 says "+17 in Round 3".
> .env.example says "Round 3 added 17 providers" and names the same three keyless providers. So the
> claim "Round 3 added 17 of 38" holds. Beside the Round 11 row ("12 more keyed ... registry now 38
> total" plus the 7 keyless), the two rows name all ten keyless providers (six on, four off) and
> agree on 38. The cell keeps the records fixer's caution: the 38 stands beside the three, but the
> three are scoped to what Round 3 added. Rendering: every row of the table has 4 unescaped pipes
> outside code spans, the edited row has 32 backticks (balanced), and python-markdown with the
> tables extension renders the row as 3 cells with its code spans intact. Not part of I95: the
> ROADMAP section M line and HANDOFF line 55 still call NP-DOCS-V9-4 open; ticking them is I96,
> which comes after e9eb55aa.

* **NP-REC-I92-2, fixed.**

> The records fixer's reading in INT.md section 22.8 holds. The table in section 2.3 labels its
> enrichment rows by round. The old clause sat in the Round 3 row, and its parenthesis named exactly
> Round 3's three keyless providers, each on by default today (manifest and EnrichmentConfig agree).
> The Round 11 row names the other seven keyless providers, three on and four off, so the two rows
> give all ten as the registry holds them, and section 2.7 groups them the same way. The verifier's
> figures (six on, four off) are right, but the clause did not claim to be the whole list. Only the
> "17-provider SPI" subject made it look like the whole list, and I95 replaced that subject. After
> aa4efed5 the cell says "the three keyless ones Round 3 added", so no reading of it can be untrue.

* **NP-DOCS-V10-1** (minor, `DEPLOY.md`; classed **fix** under I93; **settled** by I98, section
  22.11). The section 3.1 enrichment bullet ends "and the Help Center's **Where to find other keys**
  for where to create each key", but that page holds guides for only two of the 13 keys the bullet
  names (GreyNoise and abuse.ch) and nothing for Shodan, Censys, BinaryEdge, IPinfo, OTX, Pulsedive,
  Spur, X-Force, urlscan, HIBP or Project Honeypot. Evidence: `docs/administration/keys.md` has
  sections only for VirusTotal, AbuseIPDB, abuse.ch, GreyNoise, OpenAI, Anthropic and Teams, with no
  match for the other eleven providers; `docs/intelligence/enrichment.md` and `docs/ENVIRONMENT.md`
  section 2.7 state the page's scope correctly; the `DEPLOY.md` phrase came from `8aac9145` (KGD
  part 1) and I90 (`f9adf822`) kept it word for word, and NP-DOCS-V9-1 ("for every key", pointing to
  section 2.7) is a different phrase. This step read the bullet and the page's headings at its head
  and found the same. Proposed fix: "and the Help Center's **Where to find other keys** for where to
  create the GreyNoise and abuse.ch keys; each provider's card in Settings → Integrations →
  Enrichment lists its own setup steps" (all 38 manifests carry `setup_steps`, which the enrichment
  editor renders), then check that the registry guard of I54, I77 and I83 still reads the bullet.
  The verifier's I93 reason: a public page says something untrue; the phrase overstates what the
  linked page covers, so it is not an understatement, and an operator who follows it for a Shodan or
  Censys key finds nothing.
* **NP-SRC-V10-1** (low, `webui/src/soc/pages/Wizard.tsx`; classed **roadmap** under I93 by this
  verifier; **settled** with NP-SRC-P11-V1-1 by I97, section 22.11). The same path as
  NP-SRC-P11-V1-1, found independently: I94 holds for a Data sources step left and opened again, but
  leaving the wizard itself while a Make primary runs (Close on a wizard run from Settings, or the
  last step's **Apply changes** or **Launch**) drops the flag, and the wizard opened again from
  Settings offers Make primary on the saving row, whose second save is sent on the revision the
  first is replacing and refused with the notice that blames someone else. Evidence: a temporary
  Vitest probe (removed afterwards) on the existing held server, with a host that unmounts the
  wizard on `onExit` and mounts a new one on Rerun: Lake search's save held, Close, Rerun, Data
  sources, Lake search's Make primary `disabled=false`, a click sending a second `es-2` body with
  the same `expected_updated_at`, and after both releases the server refusing it. Proposed fix, if
  promoted: disable Close and the last step's button while `primaryBusyId` is set, or keep the flag
  above the wizard, with a Console case (hold the save, Close, Rerun, Data sources); otherwise the
  three pages say "while the setup wizard stays open". The verifier's I93 reason: it needs the
  viewer to leave the wizard itself and run it again from Settings while one save is in flight, the
  wizard's counterpart of the record of the viewer's own saves living only while the Sources list is
  open, already a ROADMAP line under I93; the server's revision check refuses the second save, so
  nothing is written over, and I94's ruled scope holds; if "one at a time" is read as covering a
  wizard closed and opened again, it becomes fix-class. **The two verifiers classed one path
  differently**, the source verifier as fix (NP-SRC-P11-V1-1) and this verifier as roadmap. These
  records carry it as open for the orchestrator under NP-SRC-P11-V1-1, in one unticked ROADMAP
  section M line that names both ids, and say nothing that would be untrue under either ruling
  (below).
* **NP-DOCS-V10-2** (nit, `docs/ENVIRONMENT.md`; classed **roadmap** under I93). The cell I95
  rewrote keeps "all optional + default-off" right after "17 of the enrichment SPI's providers",
  then calls six of those 17 on by default (the three keyless providers and the abuse.ch trio), and
  its key list includes `TLSOC_IPINFO_TOKEN`, the optional rate-limit token of IPinfo Lite, which is
  keyless and on by default; section 2.7's bullet "Keyed, optional + default-off ... the env key
  only enables it" lists `IPINFO_TOKEN` too. Evidence: the IPinfo manifest is keyless with no secret
  fields and on by default, its setup steps say the token raises the rate limit, `EnrichmentConfig`
  sets `use_ipinfo` to true, and the cell had the same general-then-exception shape before
  `aa4efed5`. Proposed fix, on the next pass of that page: "the others optional + default-off", and
  the token described as IPinfo Lite's optional rate-limit token in both places. The verifier's I93
  reason: each provider's default is stated correctly by its own clause in the same cell, the shape
  predates I95, and I93 already sent the same `TLSOC_IPINFO_TOKEN` listing on `DEPLOY.md` to a
  ROADMAP line (NP-DOCS-V9-1); wording, not a new untrue fact. A ROADMAP section M line.
* **NP-CODE-V10-1** (nit, `backend/app/enrichment/providers/__init__.py`; classed **roadmap** under
  I93). The module docstring still lists urlhaus, threatfox and malwarebazaar among the quota-safe
  keyless providers on by default, where since Round 21 their manifests are `keyless=False`
  (abuse.ch requires an Auth-Key); the `EnrichmentConfig` comment in `config.py` was updated, this
  docstring was not, and no commit in `dfbcd6bf..e9eb55aa` touches the file. This step read the
  docstring and the three manifests at its head and found the same. Proposed fix: move the abuse.ch
  trio out of the docstring's keyless list (on by default, runs once `Secrets.abusech_auth_key` is
  set). The verifier's I93 reason: a code comment, not a public page or a record, and no behaviour
  depends on it. A ROADMAP section M line.
* **NP-REC-V10-1** (nit, `AGENTS.md`; classed **roadmap** under I93). Section 4's enrichment list
  reads "+17 in Round 3: abuseipdb · virustotal · greynoise · ... · abusech
  [urlhaus/threatfox/malwarebazaar = 3 classes] · rdap", which names 19 classes, the two Wave 1
  providers Round 3 refactored behind the SPI rather than added among them. Evidence: CHANGELOG
  Round 3 Wave 2, "17 new providers behind the SPI (19 registered classes)", and the providers
  package's note that Wave 1 refactored AbuseIPDB and VirusTotal; the count 17 and the 38 total are
  right. Proposed fix, on the next pass: "19 after Round 3 (AbuseIPDB and VirusTotal refactored, +17
  new: greynoise · ...)". The verifier's I93 reason: record wording; the figures it gives are true,
  and the 17 entries are right if abuse.ch counts as one entry, so the reading is ambiguous rather
  than false. A ROADMAP section M line; these records leave the list as it is.

**The checks the verifiers ran.**

* **Source side**, at `e9eb55aa` in a read-only verifier worktree, nothing committed and the tree
  left clean: `Wizard.one-make-primary.round21.test.tsx` 4 of 4, and with the I89 `Wizard.tsx`
  (`4ba7db02`) in place 1 failed and 3 passed, the fourth case failing at
  `expect(makePrimary('Lake search')).toBeDisabled()`, the file then restored; the wizard, Sources
  and source page suites (`src/soc/pages/__tests__/Wizard`, `src/soc/pages/__tests__/Sources`,
  `src/soc/sources`) 40 files, 464 passed; `npx tsc --noEmit` exit 0; `npx eslint --max-warnings 0`
  on `Wizard.tsx` and the test file exit 0; a stamped `vite build` (`TLSOC_VERSION` 0.2.2, channel
  testing, the SHA `e9eb55aa`, an ISO UTC date) with the entry chunk at 310,607 B, and 310,547 B
  with the I89 `Wizard.tsx` under the same stamp, so +60 B; `bundle-first-paint` 43 of 43 with
  `REQUIRE_DIST_BUILD=1`; Playwright on its own in-memory backend (auth off, the Demo seeded then
  turned off, two Elasticsearch pull sources through `POST /api/sources`) with the built Console
  under `vite preview` and the saves held with `page.route`: scenario A (held, Back, Data sources:
  every Make primary and Edit disabled, clicks, Enter and Space sending nothing, the saving row's
  Remove `aria-disabled` with no dialog and the other row's Remove available, and on release one
  200, no 409 and every control back), scenario B (released while away: controls enabled, the new
  Primary shown, one 200), scenarios C, C2 and L (NP-SRC-P11-V1-1) and scenarios D and E
  (NP-SRC-P11-V1-2). It stopped every process it started (its backend twice and `vite preview`) and
  removed `webui/dist`, its scratch builds, screenshots and the bytecode caches its backend wrote.
* **Documentation side**, from `backend/` with the proxy variables unset, on a detached worktree at
  `e9eb55aa`, nothing committed: the record and docs set (the 38 files matching docs, release,
  whats_new, records, changelog, journal, known_limit, version and enrich, with
  `test_app_knowledge`, `test_shipped_content_portable`, `test_round21_int_seams` and
  `test_round21_primary_manifest_rule`, 42 files) 1,212 passed and 7 skipped; `check_docs` 103
  public pages; `build_app_knowledge --check` current, 1,614 chunks, with the breadcrumb warnings;
  `check_version` consistent (app 0.2.2, docs 0.2); `build_release_notes --check` current (4
  releases, newest update `0.2.2.2026-12-r21`); ruff `E9,F63,F7,F82` clean over `backend/app`,
  `backend/tests`, the updater and `scripts`; the dash check over the diff `75c290fe..e9eb55aa`
  (without WebP and PNG) and over the 23 commit messages printed nothing; the spine diff against
  `dfbcd6bf` on `case_manager.py`, `risk.py` and `signatures.py` empty; all 23 commits by Claude,
  each with a blank line and exactly the two trailer lines, and none a merge; a scan of the added
  lines for local paths, addresses, email addresses and model identifiers found only false matches
  on the update id; Python-Markdown with tables renders the edited section 2.3 row as three cells,
  every row of the table has four pipes outside code spans and the edited row 32 backticks; the
  wizard's `Wizard.one-make-primary.round21.test.tsx` 4 of 4; one temporary probe of the Close and
  Rerun path (NP-SRC-V10-1), removed afterwards. It removed every cache and virtual environment it
  created, and its worktree was clean apart from the existing `webui/node_modules` link.

**Entry chunk, and what ran here.** Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the
full head SHA, a UTC date): **310,607 B** on `e9eb55aa`, 60 B more than the 310,547 B of `028a6dd2`
and `8f1f994d` (section 22.5), 8,379 B inside the 318,986 B budget and under the 400,000 B ceiling.
The orchestrator measured it after `295922bb`, the source verifier with `vite build` on `e9eb55aa`
(and 310,547 B with the I89 `Wizard.tsx` under the same stamp), and this step with its own full `npm
run build` of `e9eb55aa` (3,908 modules, 286 chunks, four preloads, no warnings): the same figure
each time, so the verifier's figure is the one recorded. All 60 B are the Make primary in flight
held in the eager setup wizard (its `primaryBusyId` state) and the two props it passes to the Data
sources step; ruling I94 accepts them under W1 as a correctness fix, as I71 did, with no package
allowance or reserve spent, and the ENTRY-LEDGER has its row (`9a6cad8e`), the one row of this
round's ledger that records no merge. `bundle-first-paint` reads 43 of 43 with
`REQUIRE_DIST_BUILD=1` on each build.

**What ran here and what did not.** This step ran `npm run test:strict` once on `e9eb55aa`, with its
own stamped build in place, from 19:07 to 19:19 UTC: 1,091 files, **13,077 passed and 1 skipped**, 0
failed, its 5 contract checks passed, 0 bytes on stderr and no captured console output, exit 0, in
705 s; the one case more than section 22.5's 13,076 is I94's fourth case, in the same file. The
orchestrator and the source verifier ran the wizard, Sources and source page suites (40 files, 464
of 464) and the documentation verifier the wizard's one-make-primary file (4 of 4); neither verifier
ran the whole Console suite, and CI runs it on the pushed head. The full backend suite did not run
after `028a6dd2` (section 21.8): no commit since changes backend application code (I94 is a Console
change, I95 a documentation change, and the corpus regenerations change only the data the knowledge
tests read), so the count stays 19,076 passed; the 34 record and docs test files pass on this step's
head (below), and CI runs the full suite on the pushed head. The lanes of section 21.10 did not run
again: no backend application code and no deploy, updater, workflow, shell, Dockerfile or
requirements file changed since `028a6dd2`.

**Said as built, not as ruled.** I94 asks the records to drop the "while the viewer stays on the
step" qualifier and to mark I89 done, on the ground that with I94 the three pages' "one at a time"
is true without a qualifier. The source verifier read I94 as partly done and showed that it is not:
closing or finishing the wizard while a save runs still drops the flag (NP-SRC-P11-V1-1). So these
records do not drop the qualifier and do not mark I89 or NP-SRC-P9-V2-1 done. The CHANGELOG and the
0.2.2 page replace it with the one that is true at this head, "while the wizard stays open", and add
that this holds when the viewer leaves the Data sources step and comes back, which I94 made true;
neither claims more than the code does, and both stay true whichever way NP-SRC-P11-V1-1 is ruled.
The three Help Center sentences `1dfbac32` wrote (`docs/USAGE.md`, `docs/sources/index.md` and
`docs/getting-started/first-run.md`) still say the wizard runs one Make primary at a time without a
qualifier, untrue on the Close and Launch path; changing them, or the code, is the orchestrator's
decision under NP-SRC-P11-V1-1, and this step, which commits records only, leaves them as they are.
NP-SRC-P10-V1-1 itself, the path I94 names, is **settled**, and section 21.12 and this section's
earlier subsections now say so. NP-DOCS-V9-4 is **settled** by I95, and NP-REC-I92-2 by the records
fixer's reading, as both verdicts say.

**Read from the GitHub API, read only.** Pull request 167 is open and not merged, from
`claude/round21` into `Testing`, with `75c290fe` as its head. That commit's `CI passed` check run
completed with success at 17:49 UTC on 2026-12-27; of its 25 check runs, 23 succeeded and 2 were
skipped (Assemble Stable documentation and Deploy Stable documentation), the Web UI tests finishing
at 17:38 UTC and the backend tests at 17:49 UTC. No `v0.2.1` tag exists yet; `v0.2.0` is the newest
`v0.2` tag. The commits after `75c290fe` reach the pull request when the orchestrator or the
maintainer pushes the branch; this step pushes nothing.

**The I96 records.**

| Record | Change |
|---|---|
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I94 and says the setup wizard's Data sources step runs one Make primary at a time while the wizard stays open, also when the viewer leaves the step and comes back, in place of "while the viewer stays on the step"; the documentation bullet names I95, the environment guide's Round 3 enrichment row saying that round added 17 of the 38 and naming the three keyless ones it added; both bullets rewrapped with no other word changed, checked by a word diff, and the file's 842 list items counted before and after (`0f93340e`) |
| `docs/releases/0.2.2.md` | the source saves line says one Make primary runs at a time while the wizard stays open, even if you leave the Data sources step and come back, in place of "while you stay on the Data sources step"; the verification evidence names I94's wizard change (`295922bb`, checked on `e9eb55aa`), gives this step's strict run and the entry chunk at 310,607 B; Pending says the commits after `75c290fe`, up to `e9eb55aa` and these records, wait for the push; the page's 44 list items counted before and after, and no other line of it changed (`d0ca42dd`) |
| Knowledge corpus | regenerated in its own commit after the 0.2.2 page changed (`ea2bce06`): no chunk added or removed and four changed (`releases/0.2.2#also-in-this-release:1` and `#verification-evidence:0`, `:2` and `:3`), so 1,614 chunks, with the same five breadcrumb warnings; the other records are not in the corpus |
| `ROADMAP.md` section M | the line for the source saves left after I87 to I89 is ticked (NP-SRC-P10-V1-1 under I94, with I94 read as partly done), with a new unticked line for what stays open (NP-SRC-P11-V1-1 and NP-SRC-V10-1 for the orchestrator, the plugin receiver residual and the three residuals carried from before); the line for the documentation left after I90 and I91 is ticked (NP-DOCS-V9-4 under I95), with a new unticked line for NP-DOCS-V10-1 and the four items carried from before; one unticked line each for NP-SRC-P11-V1-2, NP-DOCS-V10-2, NP-CODE-V10-1 and NP-REC-V10-1 under I93; the NP-REC-I92-3 line's quote of the Pending bullet brought up to the bullet's new wording; the file's 263 list items become 269 (`e4a2f0a0`) |
| `docs/research/2026-12-round21/ENTRY-LEDGER.md` | the I94 row: 310,607 B, +60 B, 8,379 B to the budget, who measured it and how, what the bytes are, accepted by I94 under W1 as a correctness fix, no merge, first-paint 43 of 43 (`9a6cad8e`) |
| `INT.md` section 21.12 and section 22 | NP-SRC-P10-V1-1 reads **settled** by I94 in section 21.12 and section 22.3, with NP-SRC-P11-V1-1 open; NP-DOCS-V9-4 reads **settled** by I95 in both; NP-SRC-P9-V2-1 reads **ruled** by I89 and I94 and still partly done; the opening paragraph of section 22, section 22.7 and section 22.8 point here; and this subsection |
| `AGENTS.md` | the section 7 and 8 Console count lines (13,077 passed, 1 skipped / 1,091 files, the backend count unchanged at 19,076 passed), the section 10 ruling range (I1 to I96), the Round 21 baseline paragraph (I94's change checked on `e9eb55aa`, this step's strict run, the entry chunk 310,607 B with the I94 clause, rulings I87 to I96 with I89 and I94 still partly done and NP-SRC-P11-V1-1 and NP-DOCS-V10-1 open) and the Round 21 bullet (rulings I11 to I96, the wizard's Make primary held by the wizard under I94 and still partly done, and the environment guide's provider count) (`3f147f3a`) |
| `docs/HANDOFF.md` | the Round 21 status (the rulings up to I96 and the records through I96, this step's strict run on `e9eb55aa` and the entry chunk), I94 and I95 in the settled list with I94 in part, NP-SRC-P11-V1-1 and NP-DOCS-V10-1 open for the orchestrator, what is next and the quick start count (`3232daa5`) |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I96, the INT row names I94 and I95 in section 22, and the SRC row says the wizard holds the Make primary in flight under I94, which settles NP-SRC-P10-V1-1, with NP-SRC-P11-V1-1, a wizard closed or finished while a save runs, open; the FIX row is unchanged, since I95 has no note in `FIX/AS-BUILT.md` (`bc006d36`) |
| `docs/releases/known-limitations.md` | unchanged: no Version 0.2.2 entry names the wizard's Make primary or the enrichment rows, and the open items are for a ruling, not limitations recorded as accepted |
| `Journal.md` | the two verifiers' entries (19:00Z, documentation side, then 19:03Z, source side) as given, then this step's own entry, after the orchestrator's 18:47Z entry |

**Checks on the records**, run on this step's tree with the I96 records in place: the 34 record and
docs test files (those matching docs, release, whats_new, records, changelog, journal, known_limit
and version, with `test_app_knowledge`, `test_shipped_content_portable`, `test_round21_int_seams`,
`test_round21_help_center_docs` and `test_round21_primary_manifest_rule`) gave 1,029 passed and 7
skipped; `check_docs` (103 pages), `build_app_knowledge --check` (current, 1,614 chunks, the five
breadcrumb warnings), `check_version` (with and without the testing channel; app 0.2.2, docs 0.2)
and `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`) pass; the ruff
fatal set is clean. The dash check over the diff from `e9eb55aa` and over this step's commit
messages prints nothing. Every prose line the records add or rewrap is at most 100 characters where
the file keeps that width (the `AGENTS.md` command and Tests lines and the `docs/HANDOFF.md` quick
start line were longer already, and only their count changed; table rows stay one line). The list
items of each changed file were counted before and after (842 in the CHANGELOG, 44 on the 0.2.2
page, 87 in AGENTS, 77 in HANDOFF and 578 in this file before this subsection, and the ROADMAP's 263
become 269 by its six new lines), and a word diff of every rewrap shows no word changed but the
intended ones. A search of the diff for local paths, addresses, email addresses and model
identifiers finds none, every commit of this step carries the Claude identity and both trailer lines
after a blank line, and the spine diff against `dfbcd6bf` is empty.

**What is left.**

* **For the orchestrator** (classed fix under I93, so the verifiers did not mark them done):
  NP-SRC-P11-V1-1, the wizard's Make primary flag lost when the wizard is closed or finished while a
  save runs and then run again from Settings, with the three Help Center sentences that say one at a
  time (the documentation verifier's NP-SRC-V10-1 is the same path, classed roadmap); and
  NP-DOCS-V10-1, the `DEPLOY.md` enrichment bullet's pointer to the key guides "for where to create
  each key". Each has an unticked ROADMAP section M line until it is decided. **Settled** since:
  NP-SRC-P11-V1-1, with NP-SRC-V10-1, by I97 and NP-DOCS-V10-1 by I98, the first leaving
  NP-SRC-P12-V1-1 open (section 22.11).
* **ROADMAP section M lines** (unticked): the source saves left after I94 (NP-SRC-P11-V1-1 and
  NP-SRC-V10-1, the plugin receiver residual under I88, the Enabled switch during a bulk save of its
  row, the record of the viewer's own saves living only while the list is open, and the wizard's
  list read that lands after the Add flow's save); the documentation left after I95 (NP-DOCS-V10-1,
  the guard as a reading of sentences, the registry guard's soft spot for a keyless provider dropped
  from a full list, the repeated detail sentence under I84 and the frozen Compose comment under
  I77); one line each for NP-SRC-P10-V1-2, NP-SRC-P11-V1-2, NP-DOCS-V9-1, NP-DOCS-V9-2,
  NP-DOCS-V9-3, NP-DOCS-V10-2, NP-CODE-V10-1, NP-REC-V10-1 and NP-REC-I92-3 under I93; the holders
  I85 accepts, a watch item; and the CI timing items left after I66 to I69.
* **The two open questions.** The G1 question for the user: whether gate G1 should leave out a
  must-not pick that Rules makes too (SIGNOFF W19); until it is answered, Rules stays the only
  method that can be chosen. And whether the 0.2.1 records are re-dated again: they name 2026-12-23
  as the tag date, and no `v0.2.1` tag has been pushed (the tag is the maintainer's step, REL-D25
  and REL-D26).
* **The push.** The commits after `75c290fe` reach pull request 167 when the orchestrator or the
  maintainer pushes the branch, then CI on the new head and, after the merge, the `Testing` push
  run.

Rules stays the only method that can be chosen until the G1 question is answered, and no record says
otherwise.

### 22.10 The I96 records review

A records verifier read the I96 records on `71106441` (the ten records commits `0f93340e` to
`71106441` on top of `e9eb55aa`), read only: `Wizard.tsx` and `App.tsx` at the head, where the
wizard holds the Make primary in flight and Close and the last step's button stay on during a save,
so the qualifier the records kept, "while the wizard stays open", is true and nothing stronger is
claimed; that no current-status record keeps "stays on the step" or "partly done:
NP-SRC-P10-V1-1", and that no record says Weighted score, Similar description or AI picks can be
chosen; the quotes of section 22.9 and the two verifier entries in `Journal.md` against the given
text (both match byte for byte); the list items of the CHANGELOG, the 0.2.2 page (44 rendered in a
Help Center it built), AGENTS and HANDOFF before and after (unchanged), and the ROADMAP's six new
lines; and pull request 167, its check runs and the tags through the GitHub API, read only. It built
`e9eb55aa` stamped as CI builds it (3,908 modules, no warnings, entry chunk 310,607 B, +60 B and
8,379 B to the budget, first-paint 43 of 43) and ran `npm run test:strict` once (1,091 files,
13,077 passed and 1 skipped, nothing on stderr). Its checks: the 34 record and docs test files gave
1,029 passed and 7 skipped; `check_docs` (103 pages), the knowledge check (1,614 chunks, four
changed), `check_version` with and without the testing channel, the release notes check and the
ruff fatal set pass; the dash, spine, identity and trailer checks are clean; on `75c290fe`, 23 of 25
check runs succeeded, 2 were skipped and `CI passed` succeeded, and no `v0.2.1` tag exists. Its
verdict: the I96 records are true, and I96 is partly met only because its premise, I94 complete,
failed, which waits on the orchestrator's decision on NP-SRC-P11-V1-1 (it reads that item as fix
class, as the source verifier did). It found nothing to fix under I93 and reported three new record
nits, all classed roadmap; this step checked each claim against its source before changing
anything, and changed no record but ROADMAP section M, this subsection and the Journal.

| Id | I93 class | Record | Outcome |
|---|---|---|---|
| NP-REC-I96-1 | roadmap | `INT.md` section 22.9, the entry chunk paragraph | **Not fixed; a ROADMAP section M line.** The claim holds: the paragraph calls the I94 row (`9a6cad8e`) "the one row of this round's ledger that records no merge", but `a20b149a` and `3d125c18` (the INT browser fix row), `ae8a8aef` (the INT console track row) and `2164c040` (the UIG2 follow-ups row) each have one parent, and the wave 1 package rows FIX to UIL name no merge. The evidence's list of rows is wider than the ledger bears: the SRC part 2 and RBS gate step rows name a merge commit, and the KGD part 2, UIG1, UIG2, RBS parts 2 to 4, TOUR part 1, W3FIX and TOUR part 2 rows were measured on commits with two parents; the claim stands without them. It is a statement about the round's ledger, a record, with no built-in behaviour, public page or security matter involved, so the line asks the next pass of section 22.9 to say "records no merge, as the INT browser fix row does", or to drop the clause (`00f46feb`) |
| NP-REC-I96-2 | roadmap | `INT.md` section 22.9, the checks on the records | **Not fixed; a ROADMAP section M line.** The claim holds. Counted again here: the pattern that gives section 22.9's AGENTS and HANDOFF figures (a `-`, `*` or numbered marker after any indent, then a space) gives 87 in AGENTS, 77 in HANDOFF and 44 on the 0.2.2 page, and 580 in `INT.md` before section 22.9 at `e9eb55aa` and at `71106441`, where `^\s*[-*] ` gives 577, so 578 is not reproduced; the CHANGELOG's 842 are its top-level `- ` lines (the same pattern gives 1,043, and 1,049 with any white space after the marker, the verifier's figure); the ROADMAP's 263 and 269 are its checkbox lines. Every count is the same before and after under each method, so no item was folded, as the verifier found. A self-check figure in a research record, so the line asks the next pass to name the method once and give `INT.md` the figure it yields, or to say only that the counts were equal before and after (`00f46feb`) |
| NP-REC-I96-3 | roadmap | `docs/releases/0.2.2.md` (Pending) | **Not fixed; folded into the NP-REC-I92-3 line.** The claim holds: at `4ba7db02` the parenthetical ended "the I90 and I91 records and these records", in a page the I92 records last changed (`6b5e45dd`), and `d0ca42dd` made it "the I90, I91 and I95 records, up to `e9eb55aa`, and these records", now the I96 records, so the I92 records (`a16b7731` to `9b77cfdd`) lost the name they had, the I93 records fixer's commits (`bbcd40ed`, `b80cef89`, `13381d64` and `4ba7db02`) have none, and the NP-REC-I92-3 line named only `f9adf822`, `4cf88afe`, `8f1f994d` and `e9eb55aa`. One nuance: the fixer's commits had a name under the old wording only if its "these records" is read as every records commit waiting for the push, so the ROADMAP line says that. The commits of this review have no name there either. Every commit the bullet names is real and "up to `e9eb55aa`" bounds the range, so it understates and is record wording; the page is unchanged, and the NP-REC-I92-3 line now names both ids and these commits and asks the next pass to name them all as sections 22.2, 22.9 and this subsection do (`00f46feb`, `98e05299`) |

**Regeneration and checks.** None of the files this step changed is in the Help Center: `ROADMAP.md`
and `Journal.md` sit outside `docs/`, and `mkdocs.yml` leaves `research/` out with `exclude_docs`,
so the knowledge corpus was not regenerated and the knowledge check reads current. Checks on this
step's tree: the 34 record and docs test files gave 1,029 passed and 7 skipped; `check_docs` (103
pages), `build_app_knowledge --check` (current, 1,614 chunks, the five breadcrumb warnings),
`check_version` (with and without the testing channel; app 0.2.2, docs 0.2) and
`build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`) pass; the ruff fatal
set is clean. The dash check over the diff from `71106441` and over this step's commit messages
prints nothing, a search of the diff for local paths, addresses, email addresses and model
identifiers finds none, every commit of this step carries the Claude identity and both trailer
lines after a blank line, and the spine diff against `dfbcd6bf` is empty. The ROADMAP's checkbox
lines go from 269 to 271, and this subsection adds no list item to `INT.md`. The records verifier's
Journal entry (19:54Z) is in `Journal.md` as given, followed by this step's own entry.

**What is left.** Section 22.9's items stand: NP-SRC-P11-V1-1 and NP-DOCS-V10-1 for the orchestrator
(since settled by I97 and I98, section 22.11), with the three Help Center sentences on the wizard's
Make primary unchanged; the ROADMAP section M lines, now with one each for NP-REC-I96-1 and
NP-REC-I96-2 and with NP-REC-I96-3 in the NP-REC-I92-3 line; the two open questions; and the push,
which this step does not do. Rules stays the only method that can be chosen until the G1 question is
answered.

### 22.11 Rulings I97 to I99

SIGNOFF's last table, "Rulings on what the I94 to I96 checks found (2026-12-27)", rules on the two
problems ruling I93 sent back to this batch from sections 22.9 and 22.10: NP-SRC-P11-V1-1, with
NP-SRC-V10-1, the same path (a built-in behaviour that is still wrong, with three public pages that
overstate it), and NP-DOCS-V10-1 (a public page that says something untrue). The orchestrator built
I97 and I98 itself on the round branch, with no track and no merge, and two adversarial verifiers
checked the head `954feac6` read only, one for the source side (I97) and one for the documentation
side (I98 and the public pages of I97). I99 sends the records here and closes the batch under I93.
This subsection records the rulings, the commits, the verifiers' verdicts, new problems and checks,
the entry chunk, what ran here, the I99 records and what is left. It ran on 2026-12-27 from 20:14
UTC. Section 22.12 records their review.

**What I97 to I99 decided.**

| Id | Decision |
|---|---|
| I97 | NP-SRC-P11-V1-1, with NP-SRC-V10-1, the same path (its verifier classed it roadmap; the source verifier and the records review class it fix, and I93 agrees, since the three pages state the rule without a qualifier): closing or finishing the setup wizard unmounts it and its Make primary flag with it, so the wizard's **Close** (on a re-run) and the last step's **Apply changes** or **Launch Agentic SOC** are disabled while a Make primary saves, as the step buttons already wait for a transition; Back and the step list stay available (I94 covers them). Two Console cases fail before. The 9 B the fix adds to the entry chunk (310,616 B) are accepted under W1 as a correctness fix with their own ENTRY-LEDGER row, as I71 and I94 did. `docs/USAGE.md`, `docs/sources/index.md` and `docs/getting-started/first-run.md` say that Close, Apply changes and Launch wait until it settles. A page reload or a session that ends while the save runs drops the Console's state with the wizard, and the server's revision check refuses a second save built on the old reading, so nothing is written over: a recorded residual, and "one at a time" is about the open wizard. |
| I98 | NP-DOCS-V10-1: the enrichment bullet of `DEPLOY.md` section 3.1 points to the Help Center's **Where to find other keys** for the two keys it guides (abuse.ch and GreyNoise), in place of "for where to create each key", says each provider's sheet in **Settings → Integrations → Enrichment** lists the steps to get its key (every one of the 38 built-in manifests carries `setup_steps`, and the sheet shows them, or the key's guide where one exists) and names the Settings path in full; the registry guard reads the new sentence and checks that each provider it names has a section on that page. |
| I99 | REC records I97 and I98 in the CHANGELOG and the 0.2.2 page, where the wizard sentence says Close, Apply changes and Launch wait, ROADMAP section M (NP-SRC-P11-V1-1, NP-SRC-V10-1 and NP-DOCS-V10-1 ticked, the roadmap-class findings keeping their lines), this section, the ENTRY-LEDGER, AGENTS, HANDOFF, the round README and the Journal. I93 still holds and this closes the batch: a finding of the I97 to I99 checks is fixed only under I93's three classes, and a page reload or a session that ends is the residual I97 records. Rules stays the only method that can be chosen until the G1 question is answered. |

**The commits.**

| Commit | What it does |
|---|---|
| `dd605cf0` | Journal: the I96 records verifier's entry and the records fixer's entry for the I96 records review (section 22.10) |
| `3f244ded` | SIGNOFF: rulings I97 to I99 on what the I94 to I96 checks found |
| `5e6f97e5` | I97 (NP-SRC-P11-V1-1): `leaveBusy` in `webui/src/soc/pages/Wizard.tsx` (`loading || transitionBusy || primaryBusyId !== null`) disables the wizard's Close and the last step's finish button (Apply changes on a re-run, Launch Agentic SOC on the first run); two cases in `Wizard.one-make-primary.round21.test.tsx`, a re-run wizard with the save held whose Close and Apply changes stay disabled and call neither `onExit` nor `onComplete`, and a first-run wizard whose Launch stays disabled until the save settles, then launches; `docs/USAGE.md`, `docs/sources/index.md` and `docs/getting-started/first-run.md` say Close, Apply changes and Launch Agentic SOC wait until it settles |
| `06b10677` | I98 (NP-DOCS-V10-1): the `DEPLOY.md` section 3.1 enrichment bullet says "Toggle each in Settings → Integrations → Enrichment, where each provider's sheet lists the steps to get its key" and points to **Where to find other keys** "for guides to the abuse.ch and GreyNoise keys"; `test_the_compatibility_page_counts_the_built_in_enrichment_providers` in `test_round21_help_center_docs.py` gains assertions (the old phrase gone, the sheet sentence, `setup_steps` on every built-in manifest, a section on the keys page for each guided provider), with no new test |
| `cc1657c9` | the knowledge corpus regenerated after the I97 wizard sentences: two chunks changed (the first-run and Sources pages), 1,614 chunks |
| `954feac6` | Journal: the orchestrator's entry for the I94 to I96 checks, the rulings I97 to I99 and the I97 and I98 builds |
| `b74e5d06` | the I99 records: the CHANGELOG (below) |
| `7be0f5bb` | the I99 records: the ENTRY-LEDGER row for I97 |
| `d90ffbbc` | the I99 records: ROADMAP section M |
| `87b9d3ad` | the I99 records: the round README |
| `2cbaef7e` | the I99 records: AGENTS |
| `ef6e1c30` | the I99 records: HANDOFF |
| `e6080956` | the I99 records: the 0.2.2 page |
| `ccd3de89` | the knowledge corpus regenerated after the 0.2.2 page changed |

**The verifiers' verdicts.** Both verifiers' results came to this step whole: each verdict with its
reasoning, each new problem with its evidence, proposed fix and I93 class, the tests run and the
Journal entry. The reasoning is quoted below as given; the Journal entries are in `Journal.md`.

**Source side** (ruling I97, at `954feac6`): I97 **partly**; two new problems, NP-SRC-P12-V1-1 (low,
classed fix) and NP-SRC-P12-V1-2 (nit, classed roadmap).

* **I97, partly.**

> What I97 names holds. At 954feac6,
> `leaveBusy = loading || transitionBusy || primaryBusyId !== null` disables Close (re-run) and the
> last step's Apply changes and Launch Agentic SOC while a Make primary saves. The two new cases
> fail with the I94 Wizard.tsx (dd605cf0) and all six pass at head. I drove the stamped build
> against my own in-memory backend (seeded, Demo Mode off, two Elasticsearch pull sources) with POST
> /api/sources held. In scenario L (first run), Launch was disabled and a click, Enter or Space did
> nothing (no completion call). In scenario C (re-run), Close was disabled on Data sources and on
> Review, and Apply changes was disabled; hammering each did nothing. In both, after release the
> buttons came back with one 200 and no 409, and Launch or Close then left the wizard. In scenario
> C2 the re-run wizard's list showed the new primary after release and its next Make primary was
> accepted (200). I94's scenario A held: Back and the step list worked while the save was held. The
> Demo step also kept the wizard open: Synthetic demo switched on during a held save, and Close
> stayed disabled and came back after release. Scratch Vitest probes showed Close and Apply changes
> come back after a refused save, a failed save and a failed list read, each settled while on
> Review, and that Close then calls onExit. primaryBusyId is cleared in setPrimary's finally on
> every path, and a hung request is bounded by the shipped proxy timeouts. App.tsx unmounts the
> wizard otherwise only on a 401 or failed /auth/me (the session-end residual), and the
> chunk-failure Reload buttons are the page-reload residual. Not met on one path: the finish error's
> Try again (Wizard.tsx:689, `onRetry={finish}`) is rendered on every step and is never disabled.
> After one failed Launch it finishes the wizard while a Make primary saves. In the browser
> (scenario T) it completed setup with the save still held. Run again from Settings, the wizard
> showed every Make primary on, and a second Make primary went out on the old revision: statuses
> [200, 409], with the notice that blames someone else. That is NP-SRC-P11-V1-1's outcome on a
> fourth control, and it makes USAGE.md's 'so the wizard stays open while it saves' untrue there.
> Recorded as NP-SRC-P12-V1-1.

* **NP-SRC-P12-V1-1** (low, `webui/src/soc/pages/Wizard.tsx`; classed **fix** under I93, **open**).
  The setup wizard's "Couldn't complete setup" notice keeps its **Try again** on while a Make
  primary saves. It calls the same `finish()` as Launch Agentic SOC and Apply changes (`Wizard.tsx`
  line 689, `onRetry={finish}`), the notice renders on every step, Data sources included, and
  `LoadError`'s retry button has no disabled state, so after one failed completion the wizard can
  still be finished during a save, and unmounted with its Make primary flag; I97 disables only
  Close, Apply changes and Launch. `docs/USAGE.md` (lines 416 to 417) says the wizard "stays open
  while it saves", untrue on this path. Evidence: a scratch Vitest probe (a first-run wizard whose
  completion is rejected once: Launch, then Data sources, then a held Make primary) found Try again
  enabled, and a click called the completion a second time and `onComplete` once while the save was
  held; in the browser (scenario T: the stamped build of `954feac6` against the verifier's own
  in-memory backend, `POST /api/setup/complete` answered 503 once) Try again completed setup and the
  wizard closed with the save held, and a wizard run again from Settings while that save was in
  flight had every Make primary enabled and sent a second one on the same row with the same
  `expected_updated_at`, statuses 200 then 409 and the toast "Verifier search 1 was not made the
  primary source. Someone changed this source after the list loaded..."; no page reload and no ended
  session are involved. Proposed fix: have `finish()` return while a Make primary is in flight
  (reading `primaryBusyId` through a ref, as `transitionLockRef` is read) and show the notice's
  retry disabled while `leaveBusy`, by a retry-disabled prop on `LoadError` or by not passing
  `onRetry` while busy, with a Console case (the completion fails once, a Make primary is held, and
  Try again calls neither the completion nor `onComplete` until the save settles, then finishes); a
  few entry bytes, with their own ENTRY-LEDGER row under W1. The verifier's I93 reason: a built-in
  behaviour is wrong, the wizard finishing while a Make primary saves, which I97 rules out, with the
  same refused second save, and a public page says something untrue on this path; it is not I97's
  recorded residual, and no ROADMAP line records it.
* **NP-SRC-P12-V1-2** (nit, `webui/src/soc/pages/Wizard.tsx`; classed **roadmap** under I93). When a
  held Make primary settles, its success toast covers the top of the footer button I97 makes the
  viewer wait on (Launch Agentic SOC or Apply changes), and while the pointer rests on that button,
  as it does after a click on it while disabled, the toast stays on top until the pointer moves
  away. Evidence: in a 1440 by 900 window the button's box ran from y 844 to 884 and the toast's
  from y 814.5 to 868, covering the top 24 px of the 40 px button; with the pointer left there the
  toast had not gone after more than 45 s and a click on the button's centre was intercepted; once
  the pointer moved, the toast went in about 2.3 to 4.3 s and the click worked. Proposed fix, on the
  next pass of the wizard: place the setup workspace's toasts clear of the footer's primary button,
  or announce the Make primary result in the step. The verifier's I93 reason: a cosmetic nit that
  blocks nothing (the button's lower edge stays clickable and moving the pointer clears the toast),
  it predates I97, no public page states otherwise and it does not touch security. A ROADMAP section
  M line.

**Documentation side** (ruling I98 and the public pages of I97, at `954feac6`): I98 **fixed**; three
new problems, NP-DOCS-V11-1 (minor, classed fix; the same path as NP-SRC-P12-V1-1) and NP-DOCS-V11-2
and NP-DOCS-V11-3 (nits, classed roadmap).

* **I98, fixed.**

> Every sentence of the DEPLOY.md section 3.1 enrichment bullet holds at 954feac6. 38 classes are in
> BUILTIN_PROVIDERS. The six keyless providers on by default and the four off match the manifests
> (keyless, default_enabled). The abuse.ch trio is on by default and shows Needs key. Settings ->
> Integrations -> Enrichment is the real path (settings-sections-meta.ts: section 'enrichment' in
> group 'integrations', label 'Integrations'), and each row has its Enable switch. Every one of the
> 38 manifests has non-empty setup_steps. ProviderSheet in EnrichmentProvidersEditor.tsx shows them
> as 'How to set up'. For a provider whose key has a guide (VirusTotal, AbuseIPDB, the abuse.ch
> trio, GreyNoise), it shows the guide's numbered steps under the key field's 'Where do I find
> this?' instead, also without manage rights; guides.gen.json has 4 steps for greynoise-key and 5
> for abusech-auth-key. The setup steps of all 13 keyed providers the bullet lists say where to get
> the key. IPinfo's say the token is optional. docs/administration/keys.md has sections for both
> abuse.ch and GreyNoise. ENVIRONMENT section 2.7 names all 15 env keys of the bullet. The agnostic
> Compose file forwards all 15 enrichment keys and the 9 cloud provider keys. The IPinfo token
> listed under 'Keyed + default-off' and the missing ABUSEIPDB/VIRUSTOTAL in section 2.7 are already
> the NP-DOCS-V9-1 ROADMAP line. Guard check: I ran
> test_the_compatibility_page_counts_the_built_in_enrichment_providers with ROOT pointed at copies.
> It fails on dd605cf0:DEPLOY.md at the new I98 assert ('for where to create each key' not in
> deploy) and passes on the new bullet. A bullet that names a provider with no section on the keys
> page (Shodan added) fails, and so does one without the sheet sentence. A bullet that says only
> 'Settings -> Enrichment' still passes (NP-DOCS-V11-2).

* **NP-DOCS-V11-1** (minor, `webui/src/soc/pages/Wizard.tsx`; classed **fix** under I93, **open**;
  the same path as NP-SRC-P12-V1-1). After a failed completion, the notice's **Try again** calls
  `finish()` with no `leaveBusy` guard; the notice is drawn outside the step blocks, so it shows on
  every step, Data sources included, and Try again completes setup and calls `onComplete`, which
  unmounts the wizard and its Make primary flag, the path I97 closed for Close, Apply changes and
  Launch. `docs/USAGE.md` says those three buttons wait "so the wizard stays open while it saves",
  untrue on this path. Evidence: `Wizard.tsx` lines 683 to 690 render `LoadError` with
  `onRetry={finish}` whenever `finishError` is set, whatever the step; `finish` (line 429) goes
  through `runTransition`, which checks only `transitionLockRef`, not `primaryBusyId`;
  `LoadError.tsx` renders a plain button with no disabled prop; a temporary probe on the I97 harness
  at `954feac6` (removed) found Try again visible and enabled on Data sources with Lake search's
  save held, and one click called `onComplete` while the save was held. Proposed fix: pass
  `onRetry={leaveBusy ? undefined : finish}`, or give `LoadError` a disabled prop and pass
  `leaveBusy`, with a Console case that fails before, and optionally return early in `finish()`
  while `primaryBusyId` is set; measure the entry chunk. The verifier's I93 reason: a built-in
  behaviour is wrong, through a built-in button, on the path I97 set out to close, and a public page
  is untrue on it; it is neither of I97's residuals.
* **NP-DOCS-V11-2** (nit, `backend/tests/test_round21_help_center_docs.py`; classed **roadmap**
  under I93). I98 has the bullet name the Settings path in full, but the registry guard does not
  hold it: the bullet with "Settings → Enrichment" in place of "Settings → Integrations →
  Enrichment" still passes, and the guard reads only the manifests' `setup_steps`, not whether the
  sheet shows them. Evidence: that probe passes
  `test_the_compatibility_page_counts_the_built_in_enrichment_providers`; the assertions `06b10677`
  added check the old phrase, the sheet sentence, `setup_steps` on every manifest and the guided
  names against the keys page's headings only. Proposed fix, optionally, on the next pass of the
  guard: assert "Settings → Integrations → Enrichment" in the flattened bullet. The verifier's I93
  reason: a limit of a test guard, with the page true today. A ROADMAP section M line.
* **NP-DOCS-V11-3** (nit, `docs/ENVIRONMENT.md`; classed **roadmap** under I93). The page still
  gives the short "Settings → Enrichment" where the full path is Settings → Integrations →
  Enrichment, which I98 now gives on `DEPLOY.md`. Evidence: lines 247, 370, 371, 390, 403 and 416,
  and the section is Enrichment in the Integrations group (`settings-sections-meta.ts`); the claim
  says the Round 11 row of section 2.3 and four times in section 2.7, while the six lines it lists
  are one in section 2.3 and five in section 2.7, which this step counted again at its head.
  Proposed fix: write the full path on the next pass of that page, sharing the NP-DOCS-V10-2 line.
  The verifier's I93 reason: not untrue, since Enrichment is the section's real name and is found
  under Settings, so a shortened path is wording. Folded into the NP-DOCS-V10-2 line of ROADMAP
  section M.

**One path found twice.** NP-SRC-P12-V1-1 and NP-DOCS-V11-1 are the same problem, the completion
notice's Try again, found independently; both verifiers class it fix under I93, as a wrong built-in
behaviour and an untrue sentence on `docs/USAGE.md`. It is not the residual I97 records (a page
reload or a session that ends), and no ROADMAP line held it before this step. So I97 is **partly**
met: what it names holds (Close, Apply changes and Launch Agentic SOC wait, as both verdicts say),
and the fourth control it does not name stays open for the orchestrator in one unticked ROADMAP
section M line that names both ids. The documentation verifier read the three I97 sentences as true
for the three buttons they name.

**The checks the verifiers ran.**

* **Source side**, at `954feac6` in a read-only verifier worktree, nothing committed:
  `Wizard.one-make-primary.round21.test.tsx` 6 of 6 at the head, and with the I94 `Wizard.tsx`
  (`dd605cf0`) in place 2 failed (the two NP-SRC-P11-V1-1 cases) and 4 passed, the file then
  restored; the wizard, Sources, source page and App suites (`src/soc/pages/__tests__/Wizard`,
  `src/soc/pages/__tests__/Sources`, `src/soc/sources`, `src/soc/__tests__/App`) 53 files, 551
  passed; `npx tsc --noEmit` exit 0; `npx eslint --max-warnings 0` on `Wizard.tsx` and the test file
  exit 0; a stamped build (`TLSOC_VERSION` 0.2.2, channel testing, the SHA `954feac6`, a fixed ISO
  UTC date) with the entry chunk at 310,616 B, and 310,607 B with the I94 `Wizard.tsx` under the
  same stamp, so +9 B; `bundle-first-paint` 43 of 43 with `REQUIRE_DIST_BUILD=1`; scratch Vitest
  probes outside the tree (Try again after one failed completion with a held Make primary, the
  defect; Close and Apply changes back after a refused save, a failed save and a failed list read,
  and Close then calling `onExit`, 3 of 3); Playwright on the stamped build under `vite preview`
  against its own in-memory backend (auth off, seeded then Demo off, two Elasticsearch pull sources)
  with `POST /api/sources` held: scenario L (Launch disabled, click, Enter and Space doing nothing,
  Back and the step list working, then one 200 and Launch), scenario C (Close disabled on Data
  sources and Review, Apply changes disabled, then one 200 and Close leaving), scenario C2 (the new
  primary shown after release and the next Make primary answered 200), the Demo step (the wizard
  open with Close disabled while Synthetic demo was switched on, Close back after release) and
  scenario T (NP-SRC-P12-V1-1); the dash check on `dd605cf0..954feac6` and the trailers of
  `5e6f97e5` and `954feac6` clean. It stopped its backend and `vite preview` and removed
  `webui/dist` and the bytecode caches its backend wrote.
* **Documentation side**, from `backend/` with the proxy variables unset, read only: the 38 files
  matching docs, release, whats_new, records, changelog, journal, known_limit, version and enrich,
  with `test_app_knowledge`, `test_shipped_content_portable`, `test_round21_int_seams` and
  `test_round21_primary_manifest_rule`, 1,212 passed and 7 skipped; the I98 guard with its root
  pointed at scratch copies, failing on the `dd605cf0` bullet at the new assertion and passing on
  the new one, failing when the guided list names Shodan or the sheet sentence is gone, and passing
  with the short Settings path (NP-DOCS-V11-2); `check_docs` 103 public pages;
  `build_app_knowledge --check` current, 1,614 chunks, with two breadcrumb warnings on pages this
  range does not touch; `check_version` consistent (app 0.2.2, docs 0.2); ruff `E9,F63,F7,F82` clean
  over `backend/app`, `backend/tests`, the updater and `scripts`; the dash check over the diff and
  the messages of `75c290fe..954feac6` empty; the spine diff against `dfbcd6bf` empty; all 42
  commits in `75c290fe..954feac6` by Claude with the two trailer lines after a blank line, none a
  merge; no local paths, ports, addresses, email addresses or model identifiers in the range's diff;
  the wizard file 6 of 6, one temporary probe of Try again (removed); the three I97 paragraphs
  rendered with Python-Markdown 3.11.4, each one paragraph with no stray emphasis. Its worktree was
  left clean at `954feac6`.

**Entry chunk.** Stamped as CI builds it (`TLSOC_VERSION=0.2.2`, `testing`, the full SHA of
`954feac6`, a UTC date): **310,616 B** on `954feac6`, 9 B more than the 310,607 B of `e9eb55aa`
(section 22.9), 8,370 B inside the 318,986 B budget and under the 400,000 B ceiling. The
orchestrator measured it after `5e6f97e5`, the source verifier with a stamped build of `954feac6`
(and 310,607 B with the I94 `Wizard.tsx` under the same stamp), and this step with its own full
`npm run build` of `954feac6` (3,908 modules, 286 chunks, four preloads, no warnings): the same
figure each time, so the verifier's figure is the one recorded. All 9 B are the `leaveBusy`
condition in the eager setup wizard, which adds the Make primary in flight to what disables Close
and the last step's finish button; ruling I97 accepts them under W1 as a correctness fix, as I71 and
I94 did, with no package allowance or reserve spent, and the ENTRY-LEDGER has its row (`7be0f5bb`),
which records no merge. `bundle-first-paint` reads 43 of 43 with `REQUIRE_DIST_BUILD=1` on this
step's build. The documentation verifier's proposed fix guessed that the wizard is lazy and its
change likely 0 B; the wizard is eager, as I94's and I97's rows show, so a fix of NP-SRC-P12-V1-1
needs its own measurement.

**What ran here and what did not.** This step ran `npm run test:strict` once on `954feac6`, with its
own stamped build in place, from 20:49 to 21:01 UTC: 1,091 files, **13,079 passed and 1 skipped**, 0
failed, its 5 contract checks passed, 0 bytes on stderr and no captured console output, exit 0, in
712 s; the two cases more than section 22.9's 13,077 are I97's, in the same file. The source
verifier ran the wizard, Sources, source page and App suites (53 files, 551 of 551) and the
documentation verifier the wizard's one-make-primary file (6 of 6); neither ran the whole Console
suite, and CI runs it on the pushed head. The full backend suite did not run after `028a6dd2`
(section 21.8): no commit since changes backend application code (I97 is a Console change, I98 a
documentation change with new assertions in an existing test, and the corpus regenerations change
only the data the knowledge tests read), so the count stays 19,076 passed; the 34 record and docs
test files, `test_round21_help_center_docs.py` among them, pass on this step's head (below), and CI
runs the full suite on the pushed head. The lanes of section 21.10 did not run again: no backend
application code and no deploy, updater, workflow, shell, Dockerfile or requirements file changed
since `028a6dd2`.

**Said as built, not as ruled.** I99 asks the CHANGELOG and the 0.2.2 page to say that Close, Apply
changes and Launch wait, and ROADMAP section M to tick NP-SRC-P11-V1-1, NP-SRC-V10-1 and
NP-DOCS-V10-1. The records do all of that: the path the first two name (Close on a re-run, Apply
changes and Launch) is settled, as both verdicts say, and NP-DOCS-V10-1 is settled by I98, which the
documentation verifier read as fixed. They do not mark I97, I89 or NP-SRC-P9-V2-1 done, since both
verifiers read I97 as partly done (NP-SRC-P12-V1-1, open). This step's brief also asked the two
pages to drop "while the wizard stays open", on the ground that I97 makes it hold by construction;
the Try again path shows it does not, and a wizard finished that way and run again from Settings
sends a second Make primary while the first is in flight, so the records keep the qualifier, which
I97's own "one at a time is about the open wizard" bears out, and add that Close, Apply changes and
Launch Agentic SOC wait until the save settles; both pages stay true whichever way NP-SRC-P12-V1-1
is decided. `docs/USAGE.md`'s "so the wizard stays open while it saves" (`5e6f97e5`) is untrue on
the Try again path; changing it, or the code, is the orchestrator's decision under NP-SRC-P12-V1-1,
and this step, which commits records only, leaves the Help Center pages as they are.
`docs/sources/index.md` and `docs/getting-started/first-run.md` say only that the three buttons
wait, which is true.

**Read from the GitHub API, read only.** Pull request 167 is open and not merged, from
`claude/round21` into `Testing`, with `75c290fe` as its head. That commit's `CI passed` check run
completed with success at 17:49 UTC on 2026-12-27; of its 25 check runs, 23 succeeded and 2 were
skipped (Assemble Stable documentation and Deploy Stable documentation). No `v0.2.1` tag exists yet;
`v0.2.0` is the newest `v0.2` tag. The commits after `75c290fe` reach the pull request when the
orchestrator or the maintainer pushes the branch; this step pushes nothing.

**The I99 records.**

| Record | Change |
|---|---|
| `CHANGELOG.md` `[Unreleased]` | the source saves bullet names I97 and adds that the wizard's **Close**, **Apply changes** and **Launch Agentic SOC** wait until a Make primary settles, keeping "while the wizard stays open" (above); the documentation bullet names I98, the deployment guide's enrichment bullet pointing to the Help Center's key guides only for the two keys they cover (abuse.ch and GreyNoise) and to each provider's sheet in Settings → Integrations → Enrichment for the steps to get its key; both bullets rewrapped with no other word changed, checked by a word diff, and the file's 842 top-level list items counted before and after (`b74e5d06`) |
| `docs/releases/0.2.2.md` | the source saves line adds that the wizard's Close, Apply changes and Launch Agentic SOC wait, keeping "while the wizard stays open"; the verification evidence names I97's wizard change (`5e6f97e5`, checked on `954feac6`) as the last fix and gives this step's strict run and the entry chunk at 310,616 B; Pending names the commits after `75c290fe` by range, `ea4618aa` to `954feac6` in seven ranges and the I99 records after it, so none loses its name (NP-REC-I96-3), with CI on `75c290fe` passed; the page's 44 list items counted before and after, and no other line of it changed (`e6080956`) |
| Knowledge corpus | regenerated in its own commit after the 0.2.2 page changed (`ccd3de89`): one chunk added (`releases/0.2.2#verification-evidence:4`) and four changed (`#also-in-this-release:1` and `#verification-evidence:0`, `:2` and `:3`), so 1,615 chunks, with the same five breadcrumb warnings; the other records are not in the corpus |
| `ROADMAP.md` section M | the line for the source saves left after I94 is ticked (NP-SRC-P11-V1-1 and NP-SRC-V10-1 under I97, with I97 read as partly done), with a new unticked line for what stays open (NP-SRC-P12-V1-1 with NP-DOCS-V11-1 for the orchestrator, I97's residual of a page reload or a session that ends, the plugin receiver residual under I88 and the three residuals carried from before); the line for the documentation left after I95 is ticked (NP-DOCS-V10-1 under I98), with a new unticked line for the four items carried from before; the NP-DOCS-V9-1 line marks its Settings path done under I98; one unticked line each for NP-SRC-P12-V1-2 and NP-DOCS-V11-2, and NP-DOCS-V11-3 folded into the NP-DOCS-V10-2 line, under I93; the file's 271 checkbox lines become 275 (`d90ffbbc`) |
| `docs/research/2026-12-round21/ENTRY-LEDGER.md` | the I97 row: 310,616 B, +9 B, 8,370 B to the budget, who measured it and how, what the bytes are, accepted by I97 under W1 as a correctness fix, no merge, first-paint 43 of 43 (`7be0f5bb`) |
| `INT.md` section 21.12 and section 22 | NP-SRC-P11-V1-1 reads **settled** by I97 in sections 21.12, 22.3, 22.7 and 22.9, with NP-SRC-P12-V1-1 open; NP-SRC-V10-1 reads **settled** with it, and NP-DOCS-V10-1 **settled** by I98, in section 22.9; NP-SRC-P9-V2-1 reads **ruled** by I89, I94 and I97 and still partly done; the opening paragraph of section 22, section 22.9 and section 22.10 point here; and this subsection |
| `AGENTS.md` | the section 7 and 8 Console count lines (13,079 passed, 1 skipped / 1,091 files, the backend count unchanged at 19,076 passed), the section 10 ruling range (I1 to I99), the Round 21 baseline paragraph (I97's change checked on `954feac6`, this step's strict run, the entry chunk 310,616 B with the I97 clause, rulings I87 to I99 with I89, I94 and I97 still partly done and NP-SRC-P12-V1-1 open) and the Round 21 bullet (rulings I11 to I99, the wizard's Close and finish button waiting under I97 and still partly done, and the deployment guide's pointer to the key guides) (`2cbaef7e`) |
| `docs/HANDOFF.md` | the Round 21 status (the rulings up to I99 and the records through I99, this step's strict run on `954feac6` and the entry chunk), I97 and I98 in the settled list with I97 in part, NP-SRC-P12-V1-1 open for the orchestrator, what is next and the quick start count (`ef6e1c30`) |
| `docs/research/2026-12-round21/README.md` | the SIGNOFF row reads I1 to I99, the INT row names I97 and I98 in section 22, and the SRC row says NP-SRC-P11-V1-1 is settled by I97 in this subsection, with the completion notice's Try again open as NP-SRC-P12-V1-1; the FIX row is unchanged, since I98 has no note in `FIX/AS-BUILT.md`, and no row named NP-DOCS-V10-1 (`87b9d3ad`) |
| `docs/releases/known-limitations.md` | unchanged: no Version 0.2.2 entry names the wizard's Make primary or the enrichment bullet, and the open item is for the orchestrator, not a limitation recorded as accepted |
| `Journal.md` | the two verifiers' entries (20:24Z, documentation side, then 20:31Z, source side) as given, then this step's own entry, after the orchestrator's 20:14Z entry |

**Checks on the records**, run on this step's tree with the I99 records in place: the 34 record and
docs test files (those matching docs, release, whats_new, records, changelog, journal, known_limit
and version, with `test_app_knowledge`, `test_shipped_content_portable`, `test_round21_int_seams`,
`test_round21_help_center_docs` and `test_round21_primary_manifest_rule`, each file named once,
since `test_round21_help_center_docs` also matches docs and a path named twice runs twice) gave
1,029 passed and 7 skipped, as on section 22.9's head, since I98 added assertions to an existing
test and no test; `check_docs` (103 pages), `build_app_knowledge --check` (current, 1,615 chunks,
the five breadcrumb warnings), `check_version` (with and without the testing channel; app 0.2.2,
docs 0.2) and `build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`) pass;
the ruff fatal set is clean. The dash check over the diff from `954feac6` and over this step's
commit messages prints nothing. Every prose line the records add or rewrap is at most 100 characters
where the file keeps that width (the `AGENTS.md` command and Tests lines and the `docs/HANDOFF.md`
quick start line were longer already, and only their count changed; table rows stay one line). The
list items of each changed file were counted before and after, as lines with a `-`, `*` or numbered
marker after any indent and then a space, except the CHANGELOG, counted by its top-level `- ` lines,
and the ROADMAP, by its checkbox lines: 842 in the CHANGELOG, 44 on the 0.2.2 page, 87 in AGENTS and
77 in HANDOFF, each unchanged; the ROADMAP's 271 become 275 by its four new lines, and this file's
596 become 609 by the 13 of this subsection. A word diff of every rewrap shows no word changed but
the intended ones. A search of the diff for local paths, addresses, email addresses and model
identifiers finds none, every commit of this step carries the Claude identity and both trailer lines
after a blank line, and the spine diff against `dfbcd6bf` is empty.

**What is left.**

* **For the orchestrator** (classed fix under I93 by both verifiers, so neither marked I97 done):
  NP-SRC-P12-V1-1, found by the documentation verifier as NP-DOCS-V11-1, the completion notice's Try
  again finishing the wizard while a Make primary saves, with `docs/USAGE.md`'s "so the wizard stays
  open while it saves" untrue on that path. It has an unticked ROADMAP section M line until it is
  decided.
* **ROADMAP section M lines** (unticked): the source saves left after I97 (NP-SRC-P12-V1-1 with
  NP-DOCS-V11-1, I97's residual of a page reload or a session that ends, the plugin receiver
  residual under I88, the Enabled switch during a bulk save of its row, the record of the viewer's
  own saves living only while the list is open, and the wizard's list read that lands after the Add
  flow's save); the documentation left after I98 (the guard as a reading of sentences, the registry
  guard's soft spot for a keyless provider dropped from a full list, the repeated detail sentence
  under I84 and the frozen Compose comment under I77); one line each for NP-SRC-P12-V1-2 and
  NP-DOCS-V11-2, and NP-DOCS-V11-3 in the NP-DOCS-V10-2 line, under I93; the lines of section 22.9's
  list (NP-SRC-P10-V1-2, NP-SRC-P11-V1-2, NP-DOCS-V9-1, whose Settings path I98 settles,
  NP-DOCS-V9-2, NP-DOCS-V9-3, NP-DOCS-V10-2, NP-CODE-V10-1, NP-REC-V10-1 and NP-REC-I92-3) and of
  section 22.10 (NP-REC-I96-1 and NP-REC-I96-2); the holders I85 accepts, a watch item; and the CI
  timing items left after I66 to I69.
* **The two open questions.** The G1 question for the user: whether gate G1 should leave out a
  must-not pick that Rules makes too (SIGNOFF W19); until it is answered, Rules stays the only
  method that can be chosen. And whether the 0.2.1 records are re-dated again: they name 2026-12-23
  as the tag date, and no `v0.2.1` tag has been pushed (the tag is the maintainer's step, REL-D25
  and REL-D26).
* **The push.** The commits after `75c290fe` reach pull request 167 when the orchestrator or the
  maintainer pushes the branch, then CI on the new head and, after the merge, the `Testing` push
  run.

Rules stays the only method that can be chosen until the G1 question is answered, and no record says
otherwise.

### 22.12 The I99 records review

A records verifier read the I99 records on `238bac11` (the ten records commits `b74e5d06` to
`238bac11` on top of `954feac6`, each with one parent), read only, to show that they state something
false, fold a list item, quote a verifier unfaithfully, overstate I97 or miss a ROADMAP line: the
CHANGELOG, the 0.2.2 page, the ENTRY-LEDGER I97 row, ROADMAP section M, section 22.11 and its
settled marks, AGENTS, HANDOFF, the round README and the three Journal entries, against
`Wizard.tsx`, the Help Center pages, the test runs and the GitHub API. Every figure it checked
holds: 310,616 B, +9 B and 8,370 B to the budget; 13,079 passed and 1 skipped over 1,091 files;
1,029 passed and 7 skipped; 1,615 chunks; 23 of 25 check runs and `CI passed` on `75c290fe`; no
`v0.2.1` tag. The commit ranges, the list counts, the verifier quotes and the Journal entries are
exact, the settled marks for NP-SRC-P11-V1-1, NP-SRC-V10-1 and NP-DOCS-V10-1 are in place, and no
record says another selection method can be chosen or that a page reload or an ended session keeps
the flag. On the head it built the Console stamped (entry chunk 310,616 B, first-paint 43 of 43) and
ran `npm run test:strict` once (1,091 files, 13,079 passed and 1 skipped, nothing on stderr, exit
0); the 34 record and docs test files gave 1,029 passed and 7 skipped; `check_docs` (103 pages), the
knowledge check (1,615 chunks), `check_version`, the release notes check and ruff pass; the dash,
spine, identity and trailer checks are clean. Its verdict: the I99 records hold, and I97 stays
partly done with NP-SRC-P12-V1-1 open for the orchestrator. It found nothing to fix under I93 and
reported four record nits, all classed roadmap; this step checked each claim against its source
before changing anything, agrees with each class (none states something false about the product,
none is on a public page that says something untrue, none touches security, and NP-REC-I99-4 is
the path of an item already open), and changed no record but ROADMAP section M, this subsection,
the pointers to it in the opening paragraphs of section 22 and section 22.11, and the Journal.

| Id | I93 class | Record | Outcome |
|---|---|---|---|
| NP-REC-I99-1 | roadmap | `ROADMAP.md` section M, the ticked line for the source saves left after I94 | **Not fixed; a ROADMAP section M line.** The claim holds: the line's DONE text for NP-SRC-P11-V1-1 and NP-SRC-V10-1 says Close and the last step's Apply changes or Launch Agentic SOC are disabled while a Make primary saves, "so neither closing nor finishing the wizard drops the flag", which is untrue on its own, since `Wizard.tsx` renders the "Couldn't complete setup" notice with `onRetry={finish}` and no disabled state; two sentences later the same line says both verifiers read I97 as partly done because that notice's Try again still finishes the wizard during a save, and names NP-SRC-P12-V1-1, which the next line holds open as fix class. Read whole, the line misleads no reader about the product, and ROADMAP is not a public page, so it is record wording; the new line asks the next pass of section M to scope the clause to the controls it names (`99776c0d`) |
| NP-REC-I99-2 | roadmap | section 22.11, the documentation verifier's checks | **Not fixed; a ROADMAP section M line.** The claim holds: run here, `build_app_knowledge --check` reads current at 1,615 chunks and prints five breadcrumb warnings, on `automation/rules.md`, `intelligence/knowledge-memory.md`, `intelligence/mitre-threat-context.md`, `operations/troubleshooting.md` and `releases/known-limitations.md`; none of those pages changed in `954feac6..238bac11`, so `954feac6` printed the same five. Section 22.11 gives the verifier's checks "two breadcrumb warnings" and its own checks "the five breadcrumb warnings"; the verifier's Journal entry (20:24Z) gives only the chunk count, so the "two" came from its report. A self-check figure attributed to a verifier, saying nothing about the product or a public page, so the new line asks the next pass to say the check prints five or to quote the two as the verifier's own count (`99776c0d`) |
| NP-REC-I99-3 | roadmap | `docs/HANDOFF.md`, the Round 21 status bullet | **Not fixed; a ROADMAP section M line.** The claim holds: `954feac6` read "(NP-DOCS-V8-1) and I95 has" and `238bac11` reads "(NP-DOCS-V8-1) I95 has", and six continuation lines of the bullet start at column 0. Rendered here with Python-Markdown from the Help Center's documentation environment, both versions give 44 list items and 38 paragraphs, and the code span `python scripts/build_key_guides.py --check` is whole in each (the verifier's 46 and 29, from its own rendering, are equal before and after too). `mkdocs.yml` leaves `HANDOFF.md` out with `exclude_docs`, and nothing the bullet says about the product is false, so it is wording and layout; the new line asks the next pass to write "(NP-DOCS-V8-1), I95 has" and indent the six lines by two spaces (`99776c0d`) |
| NP-REC-I99-4 | roadmap | section 22.11 ("Said as built") and the ROADMAP line for NP-SRC-P12-V1-1 | **Not fixed; folded into the NP-SRC-P12-V1-1 line.** The claim holds: `docs/getting-started/first-run.md` (lines 276 to 278) and `docs/sources/index.md` (lines 127 to 130) say the wizard's Make primary runs one at a time with no "while the wizard stays open", section 22.11 says the two pages "say only that the three buttons wait", and the NP-SRC-P12-V1-1 line named only `docs/USAGE.md`; the source verifier's scenario T (a wizard finished by Try again during a save and run again from Settings, statuses 200 then 409) bears on the two pages' wording as it does on `docs/USAGE.md`'s sentence. It is that open item's path, not a new defect: its proposed code fix makes all three pages true, and SIGNOFF I97 reads one at a time as about the open wizard, so the clause of section 22.11 is wording about the pages. The NP-SRC-P12-V1-1 line now names both pages and asks for the same look at their one at a time if the pages are reworded instead of the code changed (`99776c0d`) |

**Found by this step.** One more problem, classed roadmap under I93: the NP-REC-I92-3 line of
ROADMAP section M, unticked, still described the 0.2.2 page's Pending bullet as it read before the
I99 records ("it names the commits after `75c290fe` loosely ..."), while since `e6080956` the
bullet names every commit from `ea4618aa` to `954feac6` in seven ranges, which this step checked
against the 42 commits of `75c290fe..954feac6` (contiguous, none left out), and calls the later ones
"the I99 records after `954feac6`"; section 22.11's records table says so, and the line did not
take it up. The commits of this review come under that name only if it is read as every records
commit after `954feac6`, the shape NP-REC-I96-3 found for "these records". It is record wording
about a record, with nothing false about the product or on a public page and nothing on security,
so the page is unchanged and the line keeps its place with a sentence that says what `e6080956`
settled and that the commits of this review keep it open (`99776c0d`).

**Read from the GitHub API, read only.** Pull request 167 is open and not merged, from
`claude/round21` into `Testing`, with `75c290fe` as its head; of that commit's 25 check runs, 23
succeeded and 2 were skipped, and `CI passed` succeeded. `v0.2.0` is the only `v0.2` tag, so no
`v0.2.1` tag exists. This step pushes nothing.

**Regeneration and checks.** None of the files this step changed is in the Help Center:
`ROADMAP.md` and `Journal.md` sit outside `docs/`, and `mkdocs.yml` leaves `research/` out with
`exclude_docs`, so the knowledge corpus was not regenerated and the knowledge check reads current.
Checks on this step's tree: the 34 record and docs test files gave 1,029 passed and 7 skipped;
`check_docs` (103 pages), `build_app_knowledge --check` (current, 1,615 chunks, the five breadcrumb
warnings), `check_version` (with and without the testing channel; app 0.2.2, docs 0.2) and
`build_release_notes --check` (4 releases, newest update `0.2.2.2026-12-r21`) pass; the ruff fatal
set is clean. The dash check over the diff from `238bac11` and over this step's commit messages
prints nothing, a search of the diff for local paths, addresses, email addresses and model
identifiers finds none, every commit of this step carries the Claude identity and both trailer
lines after a blank line, and the spine diff against `dfbcd6bf` is empty. The ROADMAP's checkbox
lines (`- ☐` or `- ☑` at the start of a line) go from 275 to 278 by the three new lines, and this
subsection adds no list item to `INT.md` (609 by the pattern of section 22.11). The records
verifier's Journal entry (21:30Z) is in `Journal.md` as given, followed by this step's own entry.

**What is left.** Section 22.11's items stand: NP-SRC-P12-V1-1, found as NP-DOCS-V11-1 too, for the
orchestrator, its line now also naming the two pages of NP-REC-I99-4; the ROADMAP section M lines,
now with one each for NP-REC-I99-1, NP-REC-I99-2 and NP-REC-I99-3 and with the NP-REC-I92-3 line
brought up to the page's ranges; the two open questions; and the push, which this step does not do.
Rules stays the only method that can be chosen until the G1 question is answered.

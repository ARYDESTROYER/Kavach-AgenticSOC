# R21-UIG1 as built: one grammar for facts and states, and the Case Manager queue signal

Package UIG1 of Round 21, parts 1, 2 and 3 of `UIG1/SPEC.md` with SIGNOFF S12 (part 2a, the Demo
seed change, is not built), S13 (a running job keeps the info tone) and the wave 1 rulings, built
on the round base `e5109aaf` on branch `r21/uig1`. Console only: the one backend change is the
regenerated Help Center knowledge corpus (`backend/app/knowledge/app_docs.json` and
`manifest.json`). No route, model, config key, audit action, realtime frame, KV namespace,
mapping or dependency changes, and `engine/case_manager.py`, `engine/risk.py` and
`engine/signatures.py` are untouched.

The build was stopped once by a usage limit after part 3, the docs and the first measurements.
The session that finished it found a clean tree, kept every commit, and added the entry fix
(section 3.4), two test fixes, the capture script's missing pictures, the after captures on the
final build, the measurements and this note. Two review lenses then read the branch; the fixer's
verdicts, fixes and the idle smoothness rerun are in section 7, and sections 2 to 6 are brought
up to date with them.

## 1. What shipped

### Part 1: the vocabulary (no page changes)

* `soc/components/fact-words.tsx`: `OutcomeWord` with `OutcomeGlyph` and `outcomeTone` (the actor
  glyph in every form: `UserCheck` for a person, an analyst policy and a review, `Bot` for an
  automatic close, `HelpCircle` for an outcome not recorded), `DispositionWord`, `AiVerdictWord`
  (a `previous` state for a verdict an AI run will replace), `RiskFigure` ("Risk 21 Low", through
  `displayScore` and `displayBand`), `ConfidenceFigure` and `UrgencyWord`. Each is a forwardRef
  component that spreads its props, so a Radix `asChild` trigger takes it directly.
* `soc/components/system-states.ts`: the Health page's worker words and tones,
  `schedulerWorkerKey` (the backend's `map_worker` order; its last branch always reads Stopped,
  UIG1-D12), `jobState` (Running keeps the info tone, SIGNOFF S13), `batchState` (words from
  `BATCH_STATE_META`), `proposalState` and `tuningRuleState`.
* `queueRail` (UIG1-D9), `SeverityWord`'s `suffix`, the `caseUrgency` and `verdictIconKey` exports
  and `@deprecated` on the nine retired chips, which stay exported for one release (UIG1-D8).
* Gates: `FACT_WORD_AXES` and `QUEUE_RAIL_AXES` in `gate-contrast.mjs`, `RAIL_SETS` with a floor of
  10 and a per-group floor in `gate-cvd.mjs` (and their `.d.mts`), the `resolved` count in
  `design-gates.test.ts`, the fact grammar guard (`fact-grammar.guard.test.ts`, its part 1
  allowance equal to SPEC 4.7's table, which the rebased tree matched exactly), the bundle case,
  six catalogue entries and the part 1 tests of SPEC 11.1, with the Demo open queue fixture.

### Part 2: the case surfaces, one commit each (UIG1-D14)

4.4.1 Cases, 4.4.2 the case hover card, 4.4.3 Standup, 4.4.4 the header meta strip, 4.4.5 the
queue row's outcome, 4.4.6 the queue rail, 4.4.7 the facts inspector's severity, 4.4.8 the Why
panel, 4.4.9 the rule sheet, 4.4.10 the Overview's Latest cases and 4.4.11 the two dashboard
widgets. Each commit carries its guard allowance change, its new test file and its rewrites, so
reverting one restores that surface's chip, allowance and tests together. After part 2 the guard
allows only the two chat renderers (CHATUI's block grammar) and `pages/Investigate.tsx` (UIG2's
file, section 6.1).

### Part 3: system rows and records

4.6.1 Jobs (with `Batch.api.ts`, whose `variant` is gone, and `batch-api.test.ts`), 4.6.2
Auto-tuning, 4.6.3 Approvals and 4.6.4 Inbox, with `system-rows.round21.test.tsx`; the docs of SPEC
section 12 that live in the repository (`ui-standard.md`, `design-system.md`, the Help Center pages
`analyst/case-manager.md`, `analyst/cases.md`, `analyst/explainable-numbers.md`, `USAGE.md`,
`concepts/deterministic-decisions.md` and `operations/background-jobs.md`); the knowledge corpus
regenerated (the console map is unchanged: no navigation, label or page help key changed shape).

## 2. The review (SPEC section 10)

### 2.1 Captures

`UIG1/capture-facts.mjs` on the builder's own seeded Demo, both themes, every page and width of
SPEC 10.1. **Before** is the round base `e5109aaf`; **after** is this branch's final build
(stamped, served by `vite preview` against the same kind of seeded Demo). Both runs took SPEC
10.3's "Otherwise" branch (SIGNOFF S12): before the captures the script acknowledges the five open
On hold cases a seeded analyst owns (CASE-000004, 000015, 000020, 000030, 000039, chosen by that
rule), so both pictures hold the same five rows with a person's response. The pictures are kept
outside the repository with the round's screenshots (`UIG1/before`, `UIG1/after`); the reviewers
read them from there.

DOM audit, per row (both themes read the same unless noted):

| Page | Rows | Bordered or filled boxes per row | Row heights (px) | Rail |
|---|---|---|---|---|
| Cases 1440 and 1280 | 50 | 1.13 to 0.13 (the boxes left are the owner monograms) | 37, 38.5, 39, unchanged | |
| Cases 390 (phone list) | 50 | 0 to 0 | 82, 83, unchanged | |
| Cases, optional columns shown | 50 | 1.13 to 0.13 | unchanged | |
| Standup 1440 | 19 | 0.95 to 0 | 30, 34, 40, 82, 83 to 30, 40, 82, 83 (the 34px workload rows are 30px) | |
| Standup 390 | 19 | 0.95 to 0 | 112, 113, 137 to 109, 130, 131 (shorter) | |
| Case Manager queue 1440 | 15 | 0.73 to 0.73 (the owner monograms) | 68, unchanged | 15 of 15 to 10 of 15 |
| Case Manager queue, forced colours | 15 | unchanged | 68 | 15 to 10, drawn in the system text colour |
| Overview, SOC operations board | 39, 75 | 0 to 0 | unchanged | |
| Recent cases widget | 12 | 0.75 to 0 | 40.5, 41, unchanged | |
| Jobs 1440 and 390 | 5 | 0 to 0 | unchanged | |
| Approvals 1440 | 2 | 4 to 3 (kind, category and "Requested" stay labels) | unchanged | |
| Approvals 390 | 2 | 4 to 3 | 417.9 to 413.9 | |
| Inbox 1440 and 390 | 3 | 1.67 to 1.67 (unchanged: the seeded items show no severity or job state, only their labels) | unchanged | |
| Auto-tuning 1440 (first page, 10 of 17 rules) | 10 | 2 to 0 (the rule state and "Threshold change would not help" chips are dots) | 100.5, 119 to 96.5, 115 | |
| Auto-tuning 390 | 10 | 2 to 0 | 307, 308 to 303, 304 | |
| Hover card, CASE-000042 (closed by an analyst) | 1 | 9 to 4 | 303.3 to 291.3 (311.3 before the review's X2 fix, section 7) | |
| Hover card, CASE-000048 (automatic close) | 1 | 8 to 3 | 265.4 to 251.4 | |

No fact word is cut that was whole before: every element the audit lists as cut is the same on
both builds (screen reader text, the owner's name in the Assignee column, entity titles), and the
header strip's cut lists are its designed give-way (section 3.2). The Auto-tuning rows were
first missed: the audit looked for table rows and the rule list is not a table, so it read none.
The fixer added a `tuning` audit kind (each row is the parent of its inspect button) and measured
both builds on the same seeded Demo (section 7); the cut list there (long rule names, a time's
zone) is the same on both.

### 2.2 The builder's answers to SPEC 10.2 (the lens reviews decide)

1. **Finding the targets.** On Cases every True positive reads as a red word with the person
   glyph (CASE-000042) or, while open, the red value word with its dot; every automatic close
   reads "Auto-closed" with the AI glyph. In the header of CASE-000042 and on its hover card the
   severity reads "Critical" with the octagon and the outcome "True positive" with the person
   glyph: same colour, different glyph and word. The fixture's closed High case classified
   Suspicious reads "High severity" with the triangle beside "Suspicious" with the person glyph.
2. **Cut or hover-only facts.** None found (section 2.1).
3. **Rows that grew.** No table, list or queue row grew. The hover card of an analyst's close
   grew 8px: with words in place of chips its facts wrap to a third line at the card's width
   ("51% confidence" on its own line). An automatic close's card is 14px shorter. (Resolved by the
   review's X2: the confidence now rides with the verdict, and the card is 12px shorter than at
   the base.)
4. **Audit counts and gates.** Boxes per row drop or hold on every page (section 2.1); the gates
   pass (section 4).
5. **The band word beside a severity.** On the Standup attention row and the hover card the
   risk reads "Risk 26 Medium" (amber) beside "Critical" (red). The builder reads the band as the
   risk's, because it follows the label and the figure; it is the reviewers' call, and
   `bandWord={false}` on those two surfaces is the agreed fallback (UIG1-D5). (The experience lens
   kept the band word: the muted "Risk" label always comes first, and it is the only band cue the
   tinted chip gave.)
6. **The queue at rest.** Ten rows (nine Critical and the High CASE-000045) carry the bar and the
   five acknowledged rows do not; the bar is the only visible mark, and the reason is in the
   severity word's hover title ("Nobody has responded to this case yet."), the row's accessible
   name ("awaiting a first response") and the page help. (After the review's X3 the queue footer
   also counts the railed rows beside a swatch of the bar, "10 awaiting response".)
7. **System rows.** Jobs and Auto-tuning name their workers in the Health page's words and tones
   (pinned against a rendered Health row in `system-states.test.ts`); job, LLM Batch, proposal and
   rule states are dots with their words.

No surface was reverted by the builder.

## 3. Deviations from the SPEC

### 3.1 The Demo seed (SIGNOFF S12)

Part 2a is not built. The captures take the "Otherwise" branch of SPEC 10.3. The Console offers
**Resume**, not **Acknowledge**, on an On hold case, so the capture script sends the request the
Console's Acknowledge action sends (`POST /api/cases/{id}/action` with `acknowledge`) from the
signed-in page, on the builder's own Demo only. The fixture
`casedetail/__tests__/fixtures/demo-open-queue.json` pins 15 rails of 18 open cases (the seed as
it is) and rode in the part 1 commit, not the queue rail commit, because part 1's tests read it.

### 3.2 The header strip took the UIG1-D13 fallback

Measured on the header fixture (CASE-000046 rewritten in the browser to risk 100, Critical,
"Open · awaiting analyst", "Needs human review"), "Risk 100 Critical" cut the status words at a
30rem pane (132.8px of their 151.9px) and squeezed the verdict to 81.7px at 40rem, where the chip
it replaced left them whole. The header passes `bandClassName="hidden @[44rem]/case:inline"`: the
band word shows from a 44rem pane, the figure and its explanation stay, no threshold moves. Item
widths after the fallback (px; before, then after):

| Pane | Severity | Status | Risk | AI verdict |
|---|---|---|---|---|
| 30rem | 70.6, 58.6 | 151.7, 151.9 (whole) | 64.5, 50.9 ("Risk 100") | hidden |
| 36rem | 119.8, 107.8 | 151.9, 151.9 | 64.5, 50.9 | hidden |
| 40rem | 119.8, 107.8 | 151.9, 151.9 | 64.5, 50.9 | 100.6, 126.3 |
| 44rem | 119.8, 107.8 | 151.9, 151.9 | 64.5, 95.5 ("Risk 100 Critical") | 164.6, 145.7 |
| 48rem | 119.8, 107.8 | 151.9, 151.9 | 64.5, 95.5 | 220.6, 201.7 |
| 52rem | 119.8, 107.8 | 151.9, 151.9 | 64.5, 95.5 | 135.3, 116.4 (the SLA shows) |
| 64rem | 119.8, 107.8 | 151.9, 151.9 | 64.5, 95.5 | 243.7, 225.7 |

The closed High Suspicious variant reads the same way (the outcome 170.7 to 152.7px, its Analyst
tag a label). On the Demo case at 1440px the strip is about 16px narrower than before (severity
-12, risk +14, verdict -18), against the SPEC's estimate of 22px.

### 3.3 The queue rail has its own module

`queueRail` is in `casedetail/queue-rail.ts`, not `queue.ts` (SPEC 4.3): `queue.ts` is shared by
Cases and Case Manager, and the rail reads `caseFacts.firstHumanResponse`, so keeping it there made
the Cases list load the case facts module. Only Case Manager draws the rail.

### 3.4 Chunk homes, so the entry adds nothing (`webui/vite.config.ts`)

SPEC section 9 expected the two new modules to cost the entry nothing because they are lazy. They
are, but each chunk a lazy page newly loads adds its index (and a new chunk its name) to the
entry's preload map. As built:

* The fact words ride in the `badges` chunk: `badges.tsx` re-exports them, and since
  `fact-words.tsx` imports `badges` (and has top-level calls Rollup keeps), the two share a chunk.
* The system states ride in the `ProvenanceTag` chunk, which `ProvenanceTag.tsx` re-exports them
  into; every page that shows a system state loads it.
* The severity word rides in the `badges` chunk too, re-exported by `badges.tsx`. It reads
  `severityBand` from `badges`, so every page that draws it loads that chunk already.
* Rollup drops a re-export edge to a module it can prove side-effect free, so a small build plugin,
  `lazyHomeEdgesPlugin` in `vite.config.ts` (a file the SPEC does not list), marks
  `system-states.ts` and `SeverityWord.tsx` as not tree-shaken. Their code is unchanged and all of
  it used.
* `bundle-first-paint.test.ts`'s UIG1 case also checks that no chunk named `fact-words`,
  `system-states` or `SeverityWord` is emitted.

Before the severity word was folded in, the stamped entry read **310,126 B, 35 B over the base**:
Approvals (+4 chunks: ProvenanceTag, badges, rounding, status-dot), Inbox (+6: also SeverityWord
and semantic-labels), Home (Standup's status dots), Cases (`rounding`, for `RiskFigure`'s one
rounding rule) and the Logs, Hunts and Campaigns pages (`rounding`, now a static import of the
`badges` chunk) each named more chunks. Folding the severity word into `badges` removes the
`SeverityWord` chunk's name and its index from every list that held both. The entry now reads
**310,070 B, 21 B below the base** (section 4.1). The cost is that a page which loads `badges`
without the severity word (Approvals, the chat answer chunks) now downloads its 916 B as well.

### 3.5 Smaller ones

* The capture script lives in `UIG1/` (the SPEC writes `uig1/`). It builds the personal board for
  the Recent cases widget through `POST /api/dashboards`, captures it and deletes it, and takes the
  automatic close for the hover card from the first row whose outcome is an automatic close
  (CASE-000048 in this seed) rather than a fixed number the first page may not show.
* No separate `HANDOFF-part<N>.md` files: this note carries the hand-offs (section 6).
* Two test fixes found under load: `Cases.facts.round21.test.tsx` waits for the optional columns,
  which arrive with the preferences, not only for the row; `Standup.facts.round21.test.tsx` lets
  KpiTile's lazily loaded numeral resolve inside `act`.
* From the review (section 7): the hover card passes the confidence to `AiVerdictWord` and draws
  `ConfidenceFigure` only when there is no verdict (SPEC 4.4.2 item 5 drew it after the risk); the
  queue reads each visible row's rail once per change of the rows and passes it to `QueueRow`
  (SPEC 4.4.6 computed it in the row), so the new footer count and the bars come from one read;
  the capture script stops before any write unless `GET /api/demo/status` reports a seeded Demo
  that is on, and audits Auto-tuning's rule rows.

## 4. Measurements and gates

### 4.1 Entry chunk (stamped as CI builds it: `TLSOC_VERSION=0.2.2`, `testing`, a 40-character commit id, an ISO date)

| Tree | Entry |
|---|---|
| Round base `e5109aaf` | 310,091 B |
| UIG1 before the entry fix (`2e3de5f5`) | 310,126 B (+35 B) |
| UIG1 as built | **310,070 B (-21 B)** |

The ledger allows UIG1 0 B; this is 21 B under it. The full `npm run build` is clean (3,834
modules, no warnings); `bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1` passes 37 of 37.
After the review fixes (section 7) the stamped entry still reads **310,070 B**: every fix is in a
lazy chunk.

### 4.2 Lazy chunks (bytes, base then as built)

| Chunk | Base | As built | Change |
|---|---|---|---|
| Cases | 47,769 | 47,850 | +81 |
| CaseManager | 68,675 | 68,987 | +312 |
| Home (Overview and Standup) | 211,835 | 212,056 | +221 |
| CaseDetail | 486,165 | 485,556 | -609 |
| CaseHoverCard | 3,593 | 3,625 | +32 |
| badges (with the fact words and the severity word) | 15,290 | 17,778 | +2,488 |
| SeverityWord | 916 | folded into badges | -916 |
| ProvenanceTag (with the system states and the batch words) | 1,435 | 3,553 | +2,118 |
| BatchJobs | 14,015 | 13,346 | -669 |
| Tuning | 50,015 | 49,538 | -477 |
| Approvals | 20,815 | 20,980 | +165 |
| Inbox | 23,488 | 23,419 | -69 |
| tables (dashboard widgets) | 5,195 | 5,322 | +127 |

All JavaScript together grows 2,435 B. The Cases, Case Manager and Standup chunks stay well
under the SPEC's 3 KB. After the review fixes: Cases 47,878, CaseManager 69,635 (+960 on the base,
the footer count among it), Home 212,332, CaseHoverCard 3,671, badges 17,881, Approvals 21,168;
the others are unchanged.

### 4.3 Accessibility and motion (`measure-smoothness.mjs` of Round 19, the final build)

axe reads 0 violations on Overview, Dashboards, Standup, Cases, Case Manager with a case open,
Approvals, Jobs, Inbox and Auto-tuning and on the twelve overlays, in both themes (read again on
the fixer's final build: 21 surfaces in each theme, all 0). The
reduced-motion context reads 0 non-identity samples and no transform animation on the same pages
and the three overlays, in both themes.

### 4.4 Case Manager smoothness (SPEC section 9)

The scale column (2,000 generated cases), Case Manager, both themes, five runs each, run in
alternation (before, after, before, after) against the base build and this branch's build on the
same Demo, on a machine other agents were loading (load average about 13 on four CPUs):

| Run | Theme | Cold ready | Route header | Route ready | Longest task | TBT | INP |
|---|---|---|---|---|---|---|---|
| Before, first | light | 1,281 | 96 | 158 | 111 | 73 | not measured |
| After, first | light | 1,318 | 85 | 125 | 122 | 72 | not measured |
| Before, second | light | 1,409 | 101 | 162 | 121 | 73 | not measured |
| After, second | light | 1,589 | 156 | 225 | 131 | 81 | not measured |
| Before, first | dark | 1,171 | 100 | 147 | 101 | 51 | not measured |
| After, first | dark | 1,231 | 87 | 484 | 162 | 368 | 360 |
| Before, second | dark | 1,804 | 148 | 217 | 153 | 153 | not measured |
| After, second | dark | 1,621 | 116 | 236 | 118 | 97 | not measured |

Two runs of the same build differ by up to 52ms in longest task and 102ms in total blocking time
here, so the SPEC's 5ms bound cannot be judged on this machine: in light the longest task reads
10 to 11ms longer after, in dark one pair reads 61ms longer and the other 35ms shorter, and the
dark after run with an INP is the one outlier. The script records INP only when an interaction
lands in the window, which the scale column rarely gives. The earlier session's runs, on a
quieter machine, read the base at 62ms (light) and 54ms (dark) longest task. `queueRail` itself
walks a case's history once (pinned over 2,000 generated cases in `queue-rail.test.ts`). The
fixer repeated the measurement on a quiet machine (section 7.3): the bound holds.

### 4.5 Tests and gates

* `tsc --noEmit` clean; eslint on every file UIG1 changed: 0 errors, 0 warnings.
* `npm run gates`: 37 tokens, contrast on 430 axes (290 at the base; the fact words on every
  ground they sit on, the queue's open, selected and hovered rows included, and the rail), no new
  arbitrary text size or raw hex, chart ramps and the Critical and High rails separable (the rail
  at its own floor of ΔE*ab 10), 365 login composites.
* Vitest, under the strict runner: the 130 files that UIG1 changed or that import the changed
  modules, 1,757 passed, 1 skipped (the dist-only case), with one Overview drill-down test timing
  out at 5 s and two act warnings while the machine ran other agents' suites (load average about
  13 on four cores). Rerun alone, the five files concerned pass 178 of 178 with nothing on stderr;
  the one warning from a UIG1 test is fixed (section 3.5).
* `check:types` (no drift), `docs:check`, `check_docs` (102 pages), the knowledge corpus (1,530
  chunks, current), `check_version`, the release notes and the CI contract (3 workflows, 3
  Dockerfiles) pass. The console map regenerates unchanged.
* Backend: `test_app_knowledge.py` and `test_chat_tools_knowledge.py`, 239 passed (the corpus is
  the only backend change).
* Dash check on every line added since `e5109aaf`: 0 em or en dashes. Spine check against
  `e5109aaf` (`engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py`): no change.

## 5. The non-negotiables

Presentation only (#3): `queueRail`, `outcomeTone` and the words read the stored case; nothing
calls or imitates `decide()` or changes a status, verdict or disposition. No log read, audit action,
model call, enrichment change or default changes (#1, #2, #6 to #8, #10). Every case-derived value
is a plain text node and the components render controlled copy only (#9). No storage, index,
table, namespace or dependency (#12). The capture script writes only to the builder's own Demo
(five acknowledgements and a board it deletes), never the shared one.

## 6. Hand-off

### 6.1 To the merge and other packages

* **ENTRY-LEDGER row:** "UIG1 | 310,070 B | 21 B smaller | as built; the fact words, the severity
  word and the system states ride in chunks their pages already load (AS-BUILT 3.4)". Re-measure
  after UIG2's follow-up below; the 21 B are not an allowance for anyone (SIGNOFF W1).
* **UIG2's follow-up** (UIG2 AS-BUILT, Deviations): apply
  `merge-followup-investigate-facts.patch` after UIG1 merges; it converts Entity investigation and
  deletes the `soc/pages/Investigate.tsx` row from `fact-grammar.guard.test.ts`'s `ALLOWANCE`, which
  then holds only the two chat renderers. The API it uses (`AiVerdictWord labelled={false}`,
  `RiskFigure`, `ConfidenceFigure`) is unchanged, and its three `Investigate.tsx` hunks and its new
  test apply. Its guard hunk does not: it was cut when the guard still listed the dashboard widget
  rows, which commit `d2cb1181` deleted. Apply it without that hunk and apply UIG1's re-cut instead:

  ```
  git apply --exclude=webui/src/soc/__tests__/fact-grammar.guard.test.ts <UIG2>/merge-followup-investigate-facts.patch
  git apply docs/research/2026-12-round21/UIG1/merge-followup-guard.patch
  ```

  The re-cut only deletes the Investigate row and rewrites the comment above `ALLOWANCE`. The
  fixer applied both on this branch's head and ran `fact-grammar.guard.test.ts`: 5 of 5 pass
  (UIG2's own `Investigate.facts.round21.test.tsx` also needs UIG2's other Investigate changes,
  so it is run on the merged tree). Swap `RUNNING_TONE` in `HuntsPage.tsx` for
  `jobState('running').tone` (Hunts already loads the `ProvenanceTag` and `status-dot` chunks, so
  the swap costs the entry nothing).
* **`webui/vite.config.ts`** is shared: `lazyHomeEdgesPlugin` keeps the two re-export edges. A
  later package that moves `SeverityWord.tsx` or `system-states.ts`, or re-exports another module
  for the same reason, adds it there; the first paint test fails if either gets a chunk of its own.
* **TOUR part 2** adds its `data-tour` anchors to `CaseManager.tsx` and `CaseHeaderMeta.tsx` after
  UIG1; UIG1's hunks there are the queue row (outcome node, rail, accessible name, severity title),
  `CASE_MANAGER_HELP` and the four strip items.
* **Plan 5.3 table** (SPEC 15.4): `webui/scripts/gate-contrast.mjs`, `gate-cvd.mjs` with their
  `.d.mts` and `soc/__tests__/design-gates.test.ts` are UIG1's; `design-system/catalog.ts` after UIL
  and SRC part 2; `bundle-first-paint.test.ts` after KGD part 2 and before TOUR part 2; and now
  `webui/vite.config.ts` (this note, 3.4).
* **Smoothness** (section 7.3): measured on a quiet machine by the fixer; the bound holds. The
  merge reruns it only if the merged tree changes `CaseManager.tsx` again.
* **For the orchestrator, outside UIG1** (pre-existing on the base, found by the experience lens):
  with real job rows axe reports `aria-progressbar-name` on every Jobs and Inbox job progress bar
  and `scrollable-region-focusable` on the Jobs table at 390px (the Demo has no jobs, so no axe run
  renders them); the Cases search placeholder says "Search by ID" but its client-side haystack in
  `Cases.tsx` holds `case_id` and not `case_number`, so "CASE-000022" finds nothing until the server
  query answers. A backend follow-up for L1-5 (section 7) belongs with FIX or ROADMAP.
* **The review lenses** decide SPEC 10.2 from the pictures (section 2). The two open calls are
  question 5 (drop the band word on the Standup row and the hover card) and question 3 (the
  analyst-close hover card's third line).

### 6.2 To REC

* **CHANGELOG** `[Unreleased]`: "Case facts read as words: the outcome, the risk with its band and
  the AI verdict are a glyph and words on Cases, Standup, Case Manager, the Overview's latest
  cases, the dashboards and the case hover card, with no chips; chips are kept for labels and
  tags." "In the Case Manager queue the coloured bar at a row's edge now marks only a Critical or
  High case that nobody has responded to yet, and the queue footer counts those cases." "Jobs, Auto-tuning, Approvals and Inbox show states
  as a dot and words, and scheduler workers use the Health page's words." No Demo seed line
  (SIGNOFF S12).
* **What's new** (0.2.2): title "Calmer case facts"; text "Outcome, risk and the AI verdict now
  read as a glyph and words on Cases, Standup and Case Manager, and the bar at a Case Manager row's
  edge marks only a Critical or High case that nobody has responded to yet." Figures: the after
  pictures of Cases and Case Manager at 1440px, light and dark (`after-cases-*-1440.png`,
  `after-case-manager-*-1440.png` in the builder's scratch area); the Case Manager alt text says
  "Five open cases were acknowledged first; their rows show no bar."
* **Known limitations** (0.2.2): "The seeded Demo records no human response on its open cases, so
  every open Critical and High row in the Case Manager queue shows the bar until someone
  acknowledges it." "The chat answer tables still show a case's verdict as a chip." (and, if UIG2's
  follow-up is not applied, "Entity investigation still shows case facts as chips.") "A process
  started without background work shows Not started on Health and Stopped on Jobs and Auto-tuning
  for the same worker." "Below a 44rem case pane the header's risk shows its figure without the
  band word." "A worker error recorded outside a pass reads Running on Health, Jobs and
  Auto-tuning, with the error text beside it." (review L1-5)
* **ROADMAP**: chat answer blocks onto the fact grammar (with the BLOCKS amendments); whether an
  open case's AI-mapped disposition should read muted (critique item 4); the Cases table's 8px of
  sideways scroll at 1440px with the navigation docked and bulk actions; a Demo seed that records
  the seeded analysts' holds (SPEC 10.3, SIGNOFF S12); the Demo's three system-made Investigating
  moves; removing the deprecated chips after one release; `_scheduler_failure` in
  `backend/app/state.py` stamping `last_attempt_at`, so a recorded worker error always reads
  Failing (review L1-5); a focus ring with room around the shared text explain trigger (review X8).
* **AGENTS.md** layout lines under the webui SOC components: `soc/components/fact-words.tsx` (the
  case fact words and figures), `soc/components/system-states.ts` (one vocabulary for system rows),
  `soc/pages/casedetail/queue-rail.ts` (the queue rail rule) and `lazyHomeEdgesPlugin` in
  `vite.config.ts`; the Round 21 summary names the fact grammar and the rail rule.
* **Help Center**: done in part 3 (section 1); regenerate the console map and the corpus last, as
  usual.

## 7. The review

Two lenses read the branch at `c00646e3`: contract, correctness and the non-negotiables (L1-1 to
L1-9), and experience, copy, accessibility and grammar (X1 to X9). The fixer checked each finding
against the code before acting; a fix that a test can hold has a test that failed before it and
passes after it. No uncommitted work was found when the fixer started.

### 7.1 Verdicts

| Finding | Verdict | What was done |
|---|---|---|
| L1-1 smoothness gate open | Confirmed (open gate) | Measured on a quiet machine (7.3): the bound holds. The queue also reads each row's rail once per change of the rows and passes it to `QueueRow`, so a parent render no longer walks every row's history. |
| L1-2 UIG2's patch no longer applies | Confirmed (`git apply --check` fails at the guard) | Re-cut the guard hunk as `UIG1/merge-followup-guard.patch`; section 6.1 says how to apply both; trial-applied on this head, guard 5 of 5. |
| L1-3 plugin name with the compatibility prefix | Confirmed | `lazy-home-edges`; output unchanged (entry 310,070 B). |
| L1-4 guard bypassed by an aliased import | Confirmed (a new test returned `{}`) | `countRetired` counts a retired name imported or re-exported under another name as one use; test "an aliased import or re-export of a retired chip counts as a use". |
| L1-5 Auto-tuning error words | Confirmed (`_tuner_cadence_elapsed` and the startup reconciliation record an error without an attempt) | Console kept as built (UIG1-D12, it matches Health); backend follow-up and known-limitations line handed to REC (6.2). |
| L1-6 catalogue purpose contradicts S13 | Confirmed | Purpose names the running job's info tone. |
| L1-7 detached JSDoc in `gate-contrast.mjs` | Confirmed | Comment moved back onto `PANEL_MUTED_SEPARATION`. |
| L1-8 capture script writes without checking the target | Confirmed | A run that writes stops unless `GET /api/demo/status` reports a seeded Demo that is on; exercised on the fixer's Demo (five acknowledgements went through after the check). |
| L1-9 cut Cases verdict has no words in its title | Confirmed (test failed on the policy sentence) | The cell's title is the verdict words, as the Recent cases widget does. |
| X1 Standup workload total reads as a breakdown count | Confirmed | "2 escalated · 3 open": a muted separator and the "open" noun inside the explain trigger; rows stay 30px; test "the open total carries its noun, set apart from the breakdown". |
| X2 hover card confidence on its own line | Confirmed | The confidence rides with the verdict ("AI verdict True positive 51%"), as in the header; `ConfidenceFigure` only without a verdict. The analyst-close card is 291.3px (303.3 at the base, 311.3 as built). |
| X3 the bar's meaning hard to find | Confirmed (help tip hidden in the compact band) | The queue footer counts the railed rows beside a 3px swatch of the bar, "10 awaiting response", whole at the 1440px docked width, with the whole sentence as its title; test pins count, swatch, title and the live update. Docs name it. |
| X4 AS-BUILT says Auto-tuning has no rows | Confirmed (17 rules in the Demo) | The capture script gained a `tuning` audit kind; both builds measured (section 2.1). |
| X5 two Help Center sentences say chip | Confirmed | `analyst/analytics.md` says risk figure, `USAGE.md` the case's severity; corpus regenerated. |
| X6 Approvals tooltips unreachable by keyboard | Confirmed (pre-existing gap; SPEC 11.1 focus case missing) | Both triggers are tab stops with a focus ring; test "the tooltip of the confidence/expiry opens on keyboard focus too". |
| X7 empty urgency reads a bare dash | Confirmed | The dash is hidden and "Not urgent" is read; test added; the parity test with `UrgencyPill` compares the drawn text. |
| X8 focus ring touches the words | Confirmed, not changed | It is the shared text explain trigger's treatment everywhere in the Console; a header-only offset would split the grammar. Handed to ROADMAP (6.2) for the shared trigger. |
| X9 Why panel Decision row has no live surface | Confirmed | Record only: the only live caller (`InvestigationPanel`) passes `hideDecision`, so 4.4.8 is held by `WhyPanel.test.tsx` alone. |

Open calls of SPEC 10.2: question 3 is resolved by X2; question 5 keeps the band word, as the
experience lens advised.

### 7.2 The fixer's captures

On the fixer's own seeded Demo, both themes, the base build (`e5109aaf`) and the final build served
by `vite preview`, kept with the round's screenshots (`UIG1/fixer`): Auto-tuning before and after;
Case Manager, Standup, Approvals and the two hover cards after. Case Manager after acknowledging the
five held cases reads 10 rails of 15 and the footer "6 of 15 active · 15 loaded · 10 awaiting
response", whole. Standup's workload rows read "2 escalated · 3 open" at 30px. axe on the final
build: 0 on all 21 surfaces (9 pages, 12 overlays) in both themes; reduced motion 0 non-identity
samples.

### 7.3 Smoothness on a quiet machine (SPEC section 9)

`measure-smoothness.mjs --pages case_manager --scale --runs 5`, both themes, five pairs alternating
base and fixed build (fix first in two pairs), load average 1.0 to 3.6 on four CPUs. Longest task
and INP in ms (medians of five runs; "nm" is not measured, no interaction landed):

| Pair | Base light | Fixed light | Base dark | Fixed dark |
|---|---|---|---|---|
| 1 | 0, nm | 65, INP 72 | 0, nm | 0, nm |
| 2 | 0, nm | 0, nm | 0, nm | 0, nm |
| 3 | 50, INP 72 | 52, INP 56 | 0, nm | 0, nm |
| 4 | 0, nm | 0, nm | 58, INP 88 | 0, nm |
| 5 | 0, nm | 0, nm | 62, nm | 0, nm |

Most runs record no task over 50ms on either build. The runs that do appear on both builds in the
same way (the script's interaction lands in the window): longest task 50, 58 and 62 on the base
against 65 and 52 on the fixed build, INP 72 and 88 against 72 and 56. Over all ten theme runs the
median longest task is 0 on both and the mean is 17.0 on the base against 11.7; the worst INP is
88 on the base against 72. The 5ms bound holds at this resolution, and INP is no worse. Cold ready
reads 277 to 593ms on both builds.

### 7.4 Gates after the fixes

* `tsc --noEmit` clean; eslint on every TS and TSX file UIG1 changed (53): 0 errors, 0 warnings.
* `npm run gates`: 37 tokens, contrast on 430 axes, no new arbitrary size or hex, CVD, 365 login
  composites. `check:types`: no drift.
* Vitest under the strict runner: the 131 files that UIG1 changed or that import the changed
  modules, 1,773 passed, 1 skipped, nothing on stderr; the changed suites again after the last
  wording change.
* Stamped full `npm run build` (3,834 modules, no warnings): entry **310,070 B**;
  `bundle-first-paint` with `REQUIRE_DIST_BUILD=1` 37 of 37.
* `build_app_knowledge --check` current (1,530 chunks); backend `test_app_knowledge.py` and
  `test_chat_tools_knowledge.py` 239 passed.
* Dash check on every line added since `e5109aaf`: 0. Spine (`case_manager.py`, `risk.py`,
  `signatures.py`) against `92ace0fe`: no change.

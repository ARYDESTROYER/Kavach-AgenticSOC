# R21-UIG1 critique

Critic: independent review of `SPEC.md` (R21-UIG1) against the tree at `dfbcd6bf`, the round plan,
the UIX research note and AGENTS.md. Read only; one sign-in to the shared seeded Demo to read
`GET /api/cases` (no writes).

## Summary

The specification is careful and mostly right about the code. Every line reference it gives was
found at or near the stated place, its four corrections to the research note hold (the Standup and
header facts are tinted chips; the header's risk is its own span; the medium rail was dashed;
`DataTable.rowAccent` has no production caller), the contrast figures reproduce exactly (lowest light
`--panel-warning-text` on `--panel-accent` 4.60; rail lowest light `--high` on the open row 3.13), the
rail predicate's response rule matches the backend (`_NONHUMAN_ACTORS` in `engine/metrics.py` 483 and
`NON_HUMAN_ACTORS` in `casedetail/caseFacts.ts` 217 are the same set), `badges.tsx` is not on the
first-paint graph, and no non-negotiable is touched. The reading of "unacknowledged" as
`firstHumanResponse` (open question 3) is sound and should stand.

Four problems are major. The rail change, which is half of what D11 asks for, is invisible in the
seeded Demo where D11 says it must be shown and reviewed, and the records would ship a What's new
screenshot that contradicts its own sentence. Once the chips go, the outcome's full-form glyph and
colour collide with the severity word beside it, which undoes the distinctness D3 relies on. Several
fixed-width surfaces were not measured and one will cut "Needs human review". And D4 changes what open
cases emphasise (muting AI-mapped dispositions) without saying so where reviewers will look. The
minor items are gaps a builder would otherwise guess at, one gate test that will break, and records.

## Items

### 1. Major: the rail change cannot be seen or reviewed in the seeded Demo, and the spec leaves it undecided

Evidence. A read of the shared seeded Demo (`GET /api/cases`) gives 18 open cases: 3 Event activity
(Info) and 15 others, 14 Critical and 1 High (CASE-000045). Every one has `acknowledged_at` and
`first_response_at` null and only `system` status moves, including the five On hold and five Escalated
cases that name a seeded analyst as owner (CASE-000004, 000015, 000020, 000030, 000039 On hold). So
after UIG1 all 15 Active rows keep a red or orange rail, exactly the "red wall" of UIX V6. The
`backend/app/engine/demo_generator.py` 920 to 995 path records acknowledgements only for cases an
analyst closed. The spec's own prototype (`proto/shots/case_manager-*-after.png`) shows the queue
unchanged. D11 says the change is "shown before and after in the Demo ... kept if the reviewers find no
regression"; section 10 reviews the queue at rest on data where nothing changes, plus one row after
Acknowledge. Section 12 then asks REC for a What's new screenshot ("the after pair of Cases and Case
Manager") under the sentence "the bar ... marks only a Critical or High case that nobody has responded
to yet", which the Demo screenshot would visibly contradict (lens 7, records truthfulness). UIG1-D10 and
section 15.1 hand the question to the orchestrator without writing the spec so it stands either way.

Fix. Make section 15.1 a decision needed before part 2's capture, and write both branches:
* "If the orchestrator approves a Demo seed change": name the owner and merge position (no package in
  plan 5.3 owns `demo_generator.py`; it is backend, so it cannot ride in this Console-only package
  without saying so), the exact cases (for example the On hold and Escalated cases with a seeded owner,
  their status moves re-attributed to that owner with an `acknowledged_at` a deterministic few minutes
  after creation, as `_with_seeded_decision` already does for closed cases), and the figures and pins
  that move (MTTA, SLA breached and response clocks, Standup "Awaiting analyst" and SLA pressure, Team
  activity's acknowledge median, the Demo Inbox, backend Demo pins), so the orchestrator decides on
  numbers.
* "Otherwise": the capture script acknowledges the same set on the builder's own Demo before the
  "after" queue shot (the spec already allows one Acknowledge), so reviewers and the What's new image see
  a queue with rails on some rows only; the known limitation text stays; the What's new screenshot is
  taken from that state and its alt text says so.
Either way, add the at-rest queue with a mix of responded and unresponded rows to the review's pairs.

### 2. Major: without the chip, the outcome's full-form glyph and colour collide with the severity word beside it

Evidence. Section 4.1.1 gives the full form (used in the case header's `META_OUTCOME.phoneRead` slot,
`CaseHeaderMeta.tsx` 582 to 585, and the hover card) the disposition glyph from `SEMANTIC_ICON` in the
outcome's axis colour. `palette.ts` 183 to 205 and 167 to 175: `suspicious` is `AlertTriangle` in the
`high` token, the same glyph and colour as the High severity word (`SeverityWord.tsx` uses
`SEMANTIC_ICON[band]` and `text-high-text`); `true_positive` is red like Critical; `false_positive` and
`benign` are `Circle`, the Low severity glyph; `true_positive` is `CircleDot`, the Investigating status
glyph that sits in the same strip slot while the case is open; `undetermined` is `HelpCircle`, the On
hold status glyph and the Needs human verdict glyph. The header always shows severity and, for an ended
case, the outcome next to it, so a closed Suspicious High case reads "High severity" and "Suspicious"
side by side, each with the same orange triangle. Today the filled chip keeps them apart; UIG1-D3 claims the axes "stay distinct without
chips" but only compares status, outcome and verdict, never outcome against severity.

Fix. Use the actor glyph in every form (`UserCheck` for a person's classification, declared benign and a
review, `Bot` for an automatic close, `HelpCircle` for not recorded), as the compact form and the header's
phone word (`CaseHeaderMeta.tsx` 579) already do. Change the 4.1.1 glyph table and UIG1-D3, add a
`fact-words.test.tsx` case "the outcome never shares the severity glyph set", and add to the review's
question 1 "read the severity and the outcome of a closed High case in the header and the hover card".

### 3. Major: fixed-width surfaces were not measured; one will cut "Needs human review"

Evidence.
* `soc/dashboard/widgets/tables.tsx` 164 to 169: the Recent cases widget's Verdict column is `9rem`;
  `panel-table.tsx` 112 to 124 pads an inner cell `px-2`, leaving 128px. `AiVerdictWord labelled={false}`
  needs 12px glyph, 4px gap and 120px of "Needs human review" (the spec's own measurement, section 9):
  136px. `AiVerdictWord` has no truncation unless `wordsClassName` is passed, so the words overflow into
  the Age column or are clipped.
* `Cases.tsx` Verdict column: the spec sets `10.5rem` (168 minus 32px padding is 136px), exactly 136px
  needed: zero slack, and the text widths were measured in one engine only. Outcome at `9.5rem` leaves
  3px.
* `Overview.tsx` 1308 to 1322: the Latest cases status moves from a short chip ("Escalated") to
  `CaseStatus`, which for `needs_human` reads "Open · awaiting analyst" (146px with glyph) in a
  `shrink-0` column capped at `11rem`, taking room from the title on the landing page. Not in the capture.
* Header strip (section 9, UIG1-D13): the "about 19px narrower" claim is measured on the Demo, whose open
  risks are all 13 to 29 (Low or Medium). "Risk 100 Critical" adds about 34px over the old chip, so with
  Critical risk the strip is roughly as wide as today, not narrower, and that case is never measured.

Fix. Set the Recent cases Verdict column to at least `10rem` or give the cell form
`wordsClassName="block min-w-0 truncate"` with the whole words as its `title`; give the Cases Verdict
column `11rem` and Outcome at least 8px of slack, shrinking another default column or the Title minimum
by the same amount and restating the 1440px check. Decide the Overview cell (`size="sm"` with the queue's
short waiting word, or a stated new title floor) and add Overview Latest cases and both dashboard widgets
to the capture list in 10.1. Measure the header strip with a fixture case of risk 74 or more, the longest
severity, the longest status and "Needs human review" at the 30, 36, 40, 44, 48 and 64rem panes, not only
on the Demo.

### 4. Major: D4 mutes most open cases' outcome colour, beyond the ask, and section 6 understates it

Evidence. In the seeded Demo the 15 open alert cases carry recorded dispositions: 8 Suspicious, 5
Undetermined, 1 True positive, 1 Benign. Today each shows as a coloured chip (`Cases.tsx` 1466 to 1476,
`DispositionBadge`). UIG1-D4 draws all of them muted, so the open True positive and the eight Suspicious
cases lose their red and orange. Section 6 mentions only "the three open event cases read a muted
Undetermined", and section 8 says "Every other word on screen is unchanged; the change is the shape
around it". D11 asks for chips to become glyph and words, not for a change in emphasis; the review's
question 1 ("find every True positive ... on Cases") will count the muted open True positive as missed
and so flag the surface as a regression for a reason no reviewer was told about. `pendingDispositionNote`
(`outcome.ts` 473 to 488) also has a branch where the value is a person's classification kept after a
later AI run ("Classified by an analyst before a later AI investigation set the status"); muting that one
contradicts D4's own reason ("no person has made it").

Fix. Either keep the axis colour on the pending words (words, no chip: the D11 change alone) and record
muting as a ROADMAP decision, or keep D4 but: state the Demo effect in section 6 with the counts, add it
to section 8 and the What's new text, add a review question that names it ("open cases' AI-mapped
outcomes are deliberately muted; is any open case harder to find?"), and draw the "classified before a
later AI investigation" branch in its axis colour (expose a predicate beside `pendingDispositionNote`).

### 5. Minor: the worker states are not the Health page's rule, and the tones are not shared

Evidence. `runtime_health.map_worker` (`backend/app/engine/runtime_health.py` 1816 to 1841) chooses
Stopped or Not started by `bg`, which is `background_started()` (line 1955; `PROCESS.background_started`,
set by `start_sampler`), not `scheduler_runtime_running` (`state.py` 3263, `_scheduler_running`). The two
differ once the schedulers stop or fail to start while the process keeps its background mark, and then
Health says "Stopped" (warning) while Jobs and Auto-tuning would say "Not started" (neutral) for the same
worker, against UIG1-D12's "derived by the same rule". The tones live in a private const
(`soc/health/groups/BackgroundGroup.tsx` 20 to 27, `WORKER_TONES`), so the planned test pins words only.
On Jobs, `jobState('running')` is `info` while a worker's Running is `neutral`: the same word in two
tones on one page. Section 4.6.1 says `BATCH_STATE_META` "stays for its other readers"; `BatchJobs.tsx`
85 is its only reader.

Fix. Say plainly that Jobs and Auto-tuning approximate `bg` with `scheduler_runtime_running` and accept
the one divergent case (or always say "Stopped" in that branch, which is the more cautious word), and
record it in the as-built note. Pin tones too: copy `WORKER_TONES` into `system-states.ts` and add a test
that renders a Health worker row and a Jobs worker row for each state and compares the `data-status-tone`
(no edit to `soc/health/**`, which UIG2 touches). Pick one tone for Running across jobs and workers.
Derive `batchState` words from `BATCH_STATE_META.label` or delete the map, and fix the sentence.

### 6. Minor: hover card changes words and adds facts that section 8 does not list

Evidence. `CaseHoverCard.tsx` 166 to 182: an automatic close shows `AutoClosedBadge`, "Auto-closed by
AI"; 4.4.2 replaces it with `OutcomeWord` full, so it reads "Auto-closed as false positive" or, for a
reviewed one, "Review disagreed: true positive". The AI verdict gains its "AI verdict" label on automatic
closes (`labelled={outcome.source !== 'pending'}` against today's `labelled={humanOutcome}`). The risk and
confidence today render only when numeric (174, 175); 4.4.2 lists `RiskFigure` and `ConfidenceFigure`
with no condition, so a case without them would show "Risk -" and "-".

Fix. Add the hover card's new words to section 8, and state the conditions (render `RiskFigure` and
`ConfidenceFigure` only when the value is a number, as today).

### 7. Minor: Overview Latest cases loses the outcome line of an ended case whose outcome is pending

Evidence. `Overview.tsx` 1255 to 1256 shows `outcome.shortLabel` for any terminal case, including
`source === 'pending'` (an ended case whose `decision_by` is empty or `system`, as older records can be).
4.4.9 replaces it with `OutcomeWord compact`, which renders nothing for `pending` (4.1.1).

Fix. Keep a muted plain-text `shortLabel` for a terminal pending outcome, or state that it is dropped
and why, with a test.

### 8. Minor: "revert one surface by its commit" does not work with an exact ratchet lowered once

Evidence. UIG1-D14 and section 10.2 revert a surface found worse "by its part 2 commit". Section 14
lowers the guard "to the section 4.7 values" as a step of part 2, and 11.2 rewrites tests; 4.7 makes the
ratchet exact (a count below the allowance fails, a zero entry must be deleted). Reverting one surface's
commit then fails the guard and that surface's rewritten tests.

Fix. Make each surface commit carry its own guard decrement and its own test rewrites, so `git revert`
of that commit restores the chip, the allowance and the old tests together; say so in section 14 and in
the review procedure.

### 9. Minor: the colour-vision gate test will break, and the floor needs a home

Evidence. `soc/__tests__/design-gates.test.ts` 92 to 104 pins `resolved` to
`(CHART_TOKENS + SEMANTIC_AXES + CATEGORICAL_SETS tokens) * 2`. A `RAIL_SETS` loop that resolves tokens
through `checkGroup` raises `resolved` and fails it. `checkGroup` (`scripts/gate-cvd.mjs` 160 to 185)
compares against one global `JND`, and `main` prints `JND` in its failure line.

Fix. Add `design-gates.test.ts` to 11.2 with the count including `RAIL_SETS`, give `checkGroup` a
per-group floor argument, print the group's floor on failure, and update `gate-cvd.d.mts`.

### 10. Minor: the new guard reads less than the code it protects

Evidence. 4.7 reads only `src/soc` and strips comments with a line rule. The existing guard
(`soc/__tests__/console-grammar.guard.test.ts` 104 to 145) walks all of `src` with a small lexer that
keeps strings and blanks comments. A retired chip used from `src/components/**` or `src/design-system/**`
would pass. A component passed as a value (`cell: VerdictBadge`, `React.createElement(RiskBadge, ...)`)
is not counted.

Fix. Walk all of `src` (product files only), blank comments with the same approach as the existing
guard (copy the lexer; do not edit UIL's file), and also count bare identifier references to the retired
names outside `badges.tsx` imports.

### 11. Minor: two component contracts would trip Radix triggers or drift from the one rounding rule

Evidence. Approvals' confidence sits in `TooltipTrigger asChild` (`Approvals.tsx` 382 to 388); a
function component without `forwardRef` as the direct child produces React's "Function components
cannot be given refs" error, which fails `test:strict` (zero stderr) and loses the tooltip anchor. 4.6.3
says "inside the same tooltip trigger (a `<span>`)", which a builder can read either way. 4.1.4 says
`n = clamp(round(score))`; the Console's one rounding authority is `displayScore` and `displayBand`
(`lib/explain/rounding.ts` 16 to 29), which the header, the queue (`riskValue`) and the risk explainer's
"Shown as N ... Band X" already use.

Fix. State that the asChild child is a plain `<span>` wrapping `ConfidenceFigure` (and the expiry line),
or make `RiskFigure`, `ConfidenceFigure` and `AiVerdictWord` `forwardRef` components. Specify
`displayScore` and `displayBand` in `RiskFigure` and test that its figure and band equal the explainer's
for 21.5, 47.5 and 73.5.

### 12. Minor: `DispositionWord` depends on a private helper

Evidence. 4.1.2 keys the glyph "as `verdictIconKey`"; that function is private in `badges.tsx` 309 to 311
and 4.1 imports only `caseUrgency` from it.

Fix. Export `verdictIconKey` from `badges.tsx` alongside `caseUrgency` (still lazy-only), or move both
into `fact-words.tsx` and have `badges.tsx` import them; say which.

### 13. Minor: Help Center and operations docs that describe the old shapes are missed

Evidence. `docs/analyst/cases.md` 176 ("Point at the AI verdict chip") is outside the 41 to 61 range
section 12 lists. `docs/operations/background-jobs.md` 312 to 318 describes System workers as reporting
"ready/running", the words this package replaces with Health's. AGENTS.md lists `background-jobs.md` as an
authoritative companion doc.

Fix. Add both to section 12 with the new wording ("the AI verdict", and the six Health words for
workers).

### 14. Minor: file overlaps with other wave 2 packages are not named

Evidence. Plan 5.2 gives UIG2 "header action slot rules" (UIX V7 names Inbox's "Preferences" primary
slot) and "one Demo indicator per page" (Cases carries a Demo line under its panel title), so UIG2 is
likely to edit `Inbox.tsx` and possibly `Cases.tsx`, which UIG1 also edits. `design-system/catalog.ts` is
edited by UIL (WP-U1 files), SRC part 2 (WP-S3, the marks) and probably KGD part 2 (the key-guide
component) before UIG1. Section 13.3 names only `Investigate.tsx`.

Fix. List these shared files in 13.3 with the merge order (UIG1 before UIG2; SRC part 2 and KGD part 2
before UIG1 on `catalog.ts`), state that UIG1's hunks are the fact cells only, and ask the orchestrator to
add `catalog.ts`, `gate-contrast.mjs` and `gate-cvd.mjs` to the 5.3 table.

### 15. Minor: gates measure grounds the rows do not use, and forced colours is checked by class only

Evidence. The queue's open row is `bg-primary/[0.09]` (light) and `dark:bg-primary/[0.12]`
(`CaseManager.tsx` 685 to 690), not `--panel-accent`; 4.8 measures fact words on `--panel-hover` and
`--panel-accent` only. The words pass on the open row today (lowest about 4.9:1, dark
`--panel-critical-text`), but nothing holds it. The forced-colours rail is tested by its class name;
`bg-[CanvasText]` relies on Tailwind inferring a colour for an unknown keyword.

Fix. Add the open-row composite (which 4.8 already computes for the rail) as a ground for every fact
word. Write the class as `forced-colors:bg-[color:CanvasText]` and assert the built CSS contains
`background-color:CanvasText` under `(forced-colors: active)` in the build lane, or capture one
forced-colours shot of the queue in 10.1 (`forcedColors: 'active'`).

### 16. Minor: tests the predicate and the Demo need

Evidence. 11.1's `queue-rail.test.ts` covers acknowledgement, first response, a person's move and a
system move. Section 4.5 also promises "Reopened after a person had responded: none", and
`NON_HUMAN_ACTORS` includes `agent` and `analyst_policy`, which no test names. A case held by the
events share or the per-poll cap (`queueEventState` `budget_room` or `free_slot`, `queue.ts` 161 to 170)
is not Event activity and so keeps the rail; nothing pins that. Plan 5.6 item 9 asks for Demo determinism.

Fix. Add "reopened after a response keeps no rail", "agent and analyst policy moves are not a response",
"a held case (budget room, free slot) keeps its rail", and a Demo test that runs `queueRail` over the
seeded Demo cases (the backend seed's fixture or a captured sample) and pins the count, so a later seed
change shows up.

### 17. Minor: two colour choices sit against UIG1-D2

Evidence. 4.4.3 colours the Standup workload counts ("6 escalated" in `text-high-text`, "4 awaiting" in
`text-warning-text`). UIG1-D2 says a number is a tabular figure and colour belongs to a band word or an
exception state. The Standup attention row will read "Critical ... Escalated Risk 26 Medium" (see
`proto/shots/standup-*-after.png`): two severity-vocabulary words in two colours on one row.

Fix. Draw the workload counts as foreground tabular figures with muted words (or `StatusDot` warning for
the awaiting count, a state), and add a review question: "does anyone read the risk band word as the
case's severity?" If reviewers do, drop the band word on rows that already show severity (Standup) and
keep it in the header and the hover card.

### 18. Minor: the rail becomes the only visible mark of a fact, and some sentences need work

Evidence. Section 7 moves "nobody has responded" into the row's accessible name and the page help, but
a sighted reader has only a 3px bar with no text anywhere on the row; the existing standard says a rail
only reinforces a word (`docs/development/ui-standard.md` 716 to 717). The screen reader text "No
confidence" (4.1.5) reads as distrust. Section 9's CPU check cites "the Round 19 smoothness script" for a
queue render time it does not measure.

Fix. Add the fact to the row's hover title (the button already has `aria-label`; a `title` on the rail's
row or a muted "Awaiting response" word in the meta line from a 30rem queue), and rewrite the ui-standard
sentence accordingly in section 12. Use "Confidence not recorded". Name the measurement (React Profiler
in a Vitest render of 200 rows, or a Playwright trace on the builder's Demo) and its before figure.

## Journal entry for the orchestrator

### 2026-12-22 20:30Z: critic, R21-UIG1 specification critique
- Context: independent critique of the R21-UIG1 SPEC (one grammar for facts and states, Case Manager
  queue signal) against `dfbcd6bf`, the round plan, the UIX note and AGENTS.md.
- Did: checked every code claim and line reference; reproduced the contrast figures; read the shared
  seeded Demo's cases once (read only); wrote CRITIQUE.md with 18 items (4 major, 14 minor). Majors: the
  rail change is invisible in the seeded Demo and the records would contradict it; the outcome's
  full-form glyph and colour collide with severity once chips go; fixed-width surfaces not measured (the
  Recent cases widget will cut "Needs human review"); D4 mutes open cases' outcomes beyond the ask.
- Tests: none run (critique only).
- Status: done.
- Next: the spec writer revises; the orchestrator decides the Demo seed branch (item 1) before part 2's
  capture and adds `catalog.ts`, `gate-contrast.mjs` and `gate-cvd.mjs` to the ownership table.

# R21-UIG1: one grammar for facts and states, and the Case Manager queue signal

Package: R21-UIG1 (Round 21, wave 2). Size: M. Owner: Console only, plus one backend Demo seed
commit only if the orchestrator approves it (section 10.3). Status: specification revised after
the independent critique (`CRITIQUE.md` beside this file); every item is resolved in section 16.

Sources: UIX research note sections 2 (V2, V6, V15) and 5 (WP-U2, WP-U6); the round plan, decision
D11, the package line R21-UIG1, sections 5.3 (ownership), 5.4 (order), 5.5 (entry ledger), 5.6
(contents) and 5.10 (gates); the critique. Every code claim below was checked in the tree at
`dfbcd6bf` (`origin/Testing`, 0.2.1 re-dated). Line numbers are from that tree; UIL merges before
this package and moves some of them, so the builder finds each site by the symbol named beside the
line. Demo facts were read from the shared seeded Demo of that tree (one sign-in, `GET /api/cases`,
no writes). Text widths were measured in the Console's own font (Inter Variable, self-hosted) in
Chromium.

---

## 1. Scope and non-scope

### 1.1 The ask this serves

The user asked for "UI UX standardization and more aesthetic, clean and appealing to the eye", among
item 4 of the round. UIX found (V2) that one row draws one kind of fact three ways: a coloured word
(severity), a neutral word (status) and a bordered or tinted chip (outcome, risk, AI verdict). It
found (V6) that the Case Manager queue says severity three times on every Critical row (rail, glyph,
word), and (V15) that system rows on Jobs, Auto-tuning and Approvals use chips and words for the
same kinds of state with no shared vocabulary.

### 1.2 Decisions above this package

* **D11** (round plan): state facts become glyph and words; before and after screenshots of Cases,
  Standup and Case Manager in both themes are reviewed before merging and the change is kept only if
  reviewers find no regression in scanning speed or contrast; the Case Manager severity rail shows
  only for unacknowledged Critical and High, checked for colour-vision separation.
* **D10**: the loading language (UIL) ships first; every component here follows UIL's rules L1 to
  L12 (this package adds no loader).
* **D20**: version 0.2.2 Testing candidate. Nothing here changes a version.
* **Entry ledger 5.5**: this package's allowance is **0 B** of the entry chunk.

The four open user questions (plan section 4: starting a trial version by hand, vendor logos and
screenshots, more log sources, the fork's autorun) do not touch this package; no part of it depends
on their answers. One decision is the orchestrator's, before part 2's capture: whether the seeded
Demo records a person's response on some open cases (section 10.3). The specification is written
for both answers.

### 1.3 In scope

1. Six new fact components and one helper module (sections 4.1 and 4.2): `OutcomeWord` (with
   `OutcomeGlyph`), `DispositionWord`, `AiVerdictWord`, `RiskFigure`, `ConfidenceFigure`,
   `UrgencyWord`; `SeverityWord` gains a `suffix`; `badges.tsx` exports `caseUrgency` and
   `verdictIconKey`.
2. The case fact surfaces switch to them (section 4.4): the Cases table, the case hover card,
   Standup, the Case Manager case header meta strip, the Case Manager queue row's outcome, the case
   facts inspector's severity, the case's Why panel, the rule sheet's case list, the Overview's
   Latest cases, and the two dashboard widgets that show a risk or a verdict.
3. The Case Manager queue rail (section 4.5): shown only on an open Critical or High case that no
   person has responded to yet; medium's dashed rail is removed.
4. One vocabulary for system rows (section 4.6): `StatusDot` with shared words and tones on Jobs,
   Auto-tuning, Approvals and Inbox, and the Standup panel states.
5. A ratchet guard against new uses of the retired fact chips (section 4.7), contrast and
   colour-vision gate additions (section 4.8), the before and after review (section 10), and the
   UI standard, design-system catalogue and Help Center text (section 12).
6. Only if the orchestrator approves it (section 10.3): one backend commit to the Demo seed so five
   On hold cases record the move their owner made.

### 1.4 Not in scope

| Surface | Why it stays as it is | Where it goes |
|---|---|---|
| Chat answer blocks (`soc/chat/blocks/renderers/TableView.tsx`, `EntityView.tsx`, `SeverityBreakdownView.tsx`) | Chat has its own block grammar (the chat-revamp BLOCKS amendments; `ui-standard.md` "Table cells: `risk` as the score and a bar") owned by CHATUI | ROADMAP line; the guard's allowance names the two that render a retired chip |
| Entity investigation (`pages/Investigate.tsx`) | UIG2 owns the file this round (its explainer moves to the help tip) | cross-package request to UIG2 (section 15); otherwise the allowance keeps it |
| Campaigns' severity rollup (`pages/Campaigns.tsx` 592) | A summary badge on a campaign heading, which the standard keeps filled | unchanged |
| Sources status words ("Ready") | SRC part 2 owns `soc/sources/**` | SRC |
| Health page states | Already `StatusDot` with the vocabulary this package copies | unchanged |
| The AI run chip, the review chip ("Review waiting"), the Response tab count, the Demo chip | They are buttons or live controls, not facts at rest | unchanged |
| Provenance tags (`ProvenanceTag`: AI, Code, Analyst, Source) and every label chip (case tags, Inbox category, Approvals kind and category, the Cases Category column, "Requested ...") | Labels and tags keep the chip shape by rule (UIG1-D2) | unchanged |
| The case Summary modules, the Decision record, the trial inspector | Their own instruments (meters, bars) already read as figures | unchanged |
| Muting an open case's AI-mapped disposition (the first draft's D4) | A change of emphasis beyond D11 (critique item 4) | ROADMAP question |
| The Cases table's 8px of sideways scroll at 1440px with the navigation docked (section 2) | It predates this package; this package keeps the column sum unchanged | ROADMAP line |
| Any backend file, model, route, config key, audit action, realtime frame, KV namespace or mapping | None is needed, except the Demo seed commit of section 10.3 if approved | none |

---

## 2. What the research note says, checked against the code

| Claim (UIX) | Checked in | Result |
|---|---|---|
| V2: Cases shows severity as a coloured word, status as a neutral word, outcome as a bordered chip | `pages/Cases.tsx` columns 1414 to 1480: `SeverityWord`, `CaseStatus`, `OutcomeBadge compact` (a `Badge` of variant outline, info or the disposition's wash) and, while pending, `DispositionBadge` | Holds |
| V2: Standup and the Case Manager header add an **outline** "Risk 26" chip; the header shows "Critical severity" as an **outline** chip | Standup's chip is `RiskBadge` (`Standup.tsx` 768), a **tinted wash** chip of the band (`Badge` variant `medium`, `low` ...: 10% fill, 20% border) with the band glyph. The header's Risk is a separate bordered span (`CaseHeaderMeta.tsx` 610 to 624, `RISK_TONE` 95), and its severity is `SeverityBadge` with `labelSuffix="severity"`, also a tinted wash chip | **Corrected**: tinted chips, not outline chips; the header's Risk is its own span, not `RiskBadge` |
| V6: every queue row carries a 3px severity rail | `CaseManager.tsx` `SEVERITY_RAIL` 281: solid for critical and high, a dashed gradient for medium, none for low and info; drawn at 693 | **Corrected**: only critical and high are solid; every Demo row shows one because all 15 Demo Active cases are Critical or High |
| WP-U6 files include `soc/components/DataTable.tsx` (`--row-accent`) | `DataTable.tsx` `rowAccent` (291, 977) has no production caller; only `DataTable.round14.test.tsx` uses it | **Corrected**: DataTable is not touched; the rail is the queue's own span |
| WP-U2 files include "`pages/casedetail/*` header" | The meta strip is `pages/casedetail/CaseHeaderMeta.tsx` (781 lines) with give-way contracts XFUI2, XFUI3 and WP16 pinned by `CaseHeaderMeta.priority.test.tsx`, `.giveway.test.tsx`, `CaseDetail.structure.test.tsx`, `CaseDetail.ai-run.test.tsx` | Holds; section 4.4.4 keeps every contract |
| V15: Jobs "Gated", Health "OK", Sources "Ready", Auto-tuning "Collecting" chip, Approvals "Expires in 1mo" chip | Jobs "Gated" is already a `StatusDot` (worker rows, `BatchJobs.tsx` 552 to 556); the job status column (`JobStatusBadge` 69) and the LLM Batch state (`StateBadge` 84) are tinted chips. Health "OK" is a `StatusDot`. "Collecting" is `RuleStateBadge` (`Tuning.tsx` 283). The expiry is an outline `Badge` (`Approvals.tsx` about 494) | Holds in substance; the real split is that the same scheduler workers read "Running, Gated, Idle, Disabled" on Jobs, "Error, Running, Disabled, Waiting, Ready" on Auto-tuning and "Running, Paused, Off, Failing, Stopped, Not started" on Health |
| D11 premise: "unacknowledged" Critical and High rows are fewer than all of them | Shared seeded Demo, `GET /api/cases`: 80 cases, 18 open. 3 are Event activity (Info). The other 15 are Active: 14 Critical and 1 High (CASE-000045); their recorded dispositions are 8 Suspicious, 5 Undetermined, 1 True positive (CASE-000044) and 1 Benign (CASE-000045). All 18 have `acknowledged_at` and `first_response_at` null and only `system` status moves, including the five On hold cases (CASE-000004, 000015, 000020, 000030, 000039) and four Escalated cases (000005, 000014, 000023, 000028) that name a seeded analyst as owner. `demo_generator.py` 920 to 995 records a person's moves only for cases an analyst closed | **Finding**: without a seed change every Active row keeps its rail (section 10.3). Also: the live product never moves a case to On hold by itself (`decide()` sets only Needs human, Escalated or Closed; only a person's **Hold** action sets On hold), so the seed's system-made On hold moves are not something a real queue holds |
| (new) The Demo's risk range | Same read: the highest risk of any Demo case is 49.58 and every open risk is 13 to 29 | No Demo case shows a Critical-band risk; the header is measured with a fixture (section 10.1) |
| (new) Cases "every default column fits at 1440px beside a 280px title" (`Cases.tsx` 1439 comment) | Measured on the shared Demo as the seeded administrator, navigation docked (240px), light theme: the table's box is 1,152px and its minimum is 1,160px (the 48px selection column, 120 + 104 + 188 + 148 + 120 + 88 + 64px of fixed columns and the 280px title floor), so it scrolls 8px sideways. Without bulk selection and Close (a reader) the minimum is 1,048px and fits; with the navigation collapsed (64px) the box is 1,328px and fits | **Corrected**; the 8px predates this package, which keeps the column sum unchanged (UIG1-D16) |
| (new, critique item 2) the outcome's full form draws the disposition glyph | `badges.tsx` 800 to 880: a person's outcome is a `DispositionBadge` with `SEMANTIC_ICON[disposition]`; `palette.ts` 183 to 205: Suspicious is `AlertTriangle` (High's severity glyph), True positive is `CircleDot` (Investigating's status glyph), False positive and Benign are `Circle` (Low's severity glyph) | Without the chip the full form would share glyph and colour with the severity word beside it; UIG1-D3 uses the actor glyph in every form |

---

## 3. Decisions

**UIG1-D1. Reach.** The fact grammar applies to a case fact or a system state at rest in a table
cell, a list row, a hover card or a record header's meta strip. The surfaces converted are listed in
sections 4.4 and 4.6; the surfaces left alone, and why, are in 1.4.

**UIG1-D2. The grammar.**
* A **state** (severity, status, outcome, AI verdict, urgency, a job's or worker's or proposal's or
  rule's state) is a glyph and words, with no border, no fill and no padding.
* A **number** (risk, confidence) is a tabular figure; where the product defines bands for it
  (risk), the band word follows in the band's text colour. A **count** beside a noun ("6 escalated")
  is a foreground tabular figure with the noun muted; it takes no colour.
* A **chip** (a `Badge` with a border or fill) is only for a label or a tag: a case tag, a
  category or kind, a provenance tag, a count on a tab, and a live control (a button that looks like
  a chip). A state is never a chip.
* A **system state** is a `StatusDot`: neutral for the healthy default, including a state in
  progress (queued, polling, retrieving, applying), coloured only for an exception, words
  always. Amended by SIGNOFF S13: a running background job keeps the info tone the Jobs table
  already gave it (the existing token); a scheduler worker's Running stays neutral, as Health
  draws it.

**UIG1-D3. The case axes stay distinct without chips.** Each axis differs from the others in glyph
set and colour channel:

| Axis | Glyph | Words |
|---|---|---|
| Severity (`SeverityWord`, unchanged) | the band glyph (`AlertOctagon`, `AlertTriangle`, `Square`, `Circle`, `CircleDashed`) in the band colour | band colour, medium weight |
| Status (`CaseStatus`, unchanged) | the status glyph, muted | foreground |
| Outcome of record (`OutcomeWord`) | the **actor** glyph in every form (cell, row, hover card, header): `UserCheck` for a person's classification, an analyst policy's declared benign and a review; `Bot` for an automatic close; `HelpCircle` for an outcome not recorded; in the outcome's colour | the outcome's axis colour, medium weight |
| Pending disposition (`DispositionWord`, the Cases Outcome column only) | the disposition's own glyph, as the chip drew it | the disposition's axis colour, medium weight |
| AI verdict (`AiVerdictWord`) | the AI glyph (`Bot`) in primary | an "AI verdict" label (muted) where room allows, the verdict words in foreground, the confidence muted |

The outcome's glyph set {`UserCheck`, `Bot`, `HelpCircle`} shares no glyph with the severity set, so
a closed High case classified Suspicious reads "High severity" with the orange triangle beside
"Suspicious" with the orange person glyph, and a closed Critical True positive reads the red
octagon beside the red person glyph; the words always differ. `HelpCircle` is also On hold's status
glyph, but an outcome shows only on an ended case, where the status beside it (the hover card) is
Closed or Resolved, and the header and the queue show one or the other, never both. The pending
disposition keeps its value glyph so that, in the one column where both appear, a value glyph still
means "no person has classified this yet" and an actor glyph means the outcome of record, exactly as
the two chips did; that column is two columns away from Severity, and its note
(`pendingDispositionNote`) says where the value came from. A person's classification keeps its
`Analyst` provenance tag (a tag, so a chip by UIG1-D2).

**UIG1-D4. A pending disposition keeps its axis colour.** On Cases, an open case's disposition (the
value triage mapped from the AI verdict, a value recorded on the case, an analyst's classification a
later AI run kept, or "Undetermined") is drawn with its own glyph and words in the axis colour the
chip used: red True positive, orange Suspicious, blue-grey False positive and Benign, muted
Duplicate and Undetermined. The change is the chip's border, fill and padding only, which is what
D11 asks for. The tooltip and the screen reader note (`pendingDispositionNote`) are unchanged.
Whether an open case's AI-mapped value should read muted is a separate question for a later round
(ROADMAP).

**UIG1-D5. Risk reads "Risk 21 Low".** The label "Risk" muted, the number tabular in foreground,
the band word (Low, Medium, High, Critical) in the band's text colour, no glyph. The number and the
band come from `displayScore` and `displayBand` (`lib/explain/rounding.ts`, the one rounding rule
the header, the queue and the risk explainer already use), so "Risk 74 Critical" can never sit
beside an explainer that says otherwise. Where a column header already says Risk, the label is left
out ("21 Low"). The Case Manager queue keeps its neutral "Risk N" with no band word (Round 16 rule:
a row shows one colour token for severity; the explainer's row hover card stays). On the two
surfaces that also show the severity word on the same line (the Standup attention row and the case
hover card), the band word stays unless the review finds it read as the case's severity (section
10.2, question 5); then those two pass `bandWord={false}` and the header, Cases and the widgets keep
it.

**UIG1-D6. Confidence is a plain figure.** "55%" in foreground tabular figures, no colour: the
product defines no confidence bands (the auto-close bar differs per verdict), so the old colour by
75 and 50 per cent said nothing true. Approvals reads "82% confidence". A missing value reads a
muted dash, and "Confidence not recorded" to assistive technology.

**UIG1-D7. Urgency reads like severity.** `UrgencyWord`: the band glyph and the word ("Urgent",
"High", "Medium", "Low") in the band's text colour; a closed case reads the dash. Same derivation as
`UrgencyPill` (shared helper, section 4.1.6).

**UIG1-D8. New components beside the old ones.** `OutcomeBadge`, `AiVerdictChip`, `RiskBadge`,
`VerdictBadge`, `DispositionBadge`, `ConfidenceBadge`, `UrgencyPill`, `AutoClosedBadge` and
`StatusBadge` stay exported from `badges.tsx` for one release, marked `@deprecated`, so the part 2
switch can be reverted surface by surface (UIG1-D14). A separate guard file (section 4.7) stops new
uses; it does not edit UIL's `console-grammar.guard.test.ts` or its allow files (plan 5.3).

**UIG1-D9. The rail means "nobody has responded yet".** The rail shows when, and only when, the
row's queue severity is Critical or High, the case is not closed or resolved, the case is not Event
activity, and `firstHumanResponse(c)` is null: no `first_response_at`, no `acknowledged_at`, and no
status move by a person into Investigating, Escalated, On hold, Resolved or Closed. That is the
product's own definition of a response, used by the SLA response clock (`metrics.first_human_response`
in the backend, `caseFacts.firstHumanResponse` in the Console, whose `NON_HUMAN_ACTORS` equals the
backend's `_NONHUMAN_ACTORS`: `system`, `agent`, `analyst_policy`) and by MTTA. A status-only reading
("New" or "awaiting analyst") was rejected: it would drop the rail from a Critical case the system
escalated that no person has touched, the case that most needs one. An Active case held by the
events share or the per-poll cap ("Waiting for budget room", "Waiting for a free slot") is not Event
activity and keeps the rail when Critical or High, because nobody has responded to it. A case a
person responded to keeps no rail after it is reopened, as the SLA reading counts it. Both bands
draw a solid 3px rail in their own colour; medium's dashed rail is removed.

Because the rail now carries a fact the row's visible words do not, the fact is said in three other
places: the row's accessible name ("awaiting a first response"), the severity word's hover title
("Nobody has responded to this case yet."), and the page help. A visible word on the meta line was
considered and rejected: the meta line is a fixed 20px line already holding severity, risk, status
and number, and the standard keeps a secondary fact in the row's accessible name (Round 18). The
standard's sentence "a left rail only reinforces it" is rewritten to say this (section 12).

**UIG1-D10. The Demo seed is the orchestrator's decision, written both ways.** In the seeded Demo at
`dfbcd6bf` no open case has a human response, so without a seed change all 15 Active rows keep the
rail at rest and the change cannot be seen there without acting on cases. Section 10.3 states both
branches: the seed change (five On hold cases record their owner's move) and its consequences, or
no seed change with five cases acknowledged on the builder's own Demo before both captures. Either
way the review sees a queue at rest with rows that have the rail and rows that do not.

**UIG1-D11. Gates for the new colours.** The contrast gate measures every word colour this package
draws on every ground it sits on, the queue's open, selected and hovered rows included (section
4.8), and the colour-vision gate gains a rail group with its own floor of ΔE*ab 10 between Critical
and High under each simulation, above the 2.3 noticeable floor because a 3px bar needs more than a
swatch does.

**UIG1-D12. One worker vocabulary.** The scheduler worker rows on Jobs and Auto-tuning take the
Health page's words and tones (`soc/health/copy.ts` `WORKER_STATE_WORDS` and the private
`WORKER_TONES` of `health/groups/BackgroundGroup.tsx`, copied into `system-states.ts` and pinned
against a rendered Health row by a test), derived by `runtime_health.map_worker`'s rule except its
last branch. That branch chooses between Stopped and Not started by `background_started()`, which
the jobs payload does not carry; in that branch the payload's `scheduler_runtime_running` is always
false (a worker's `running` is that flag and enabled and not gated, `state.py` 3255 to 3263), so the
Console cannot tell the two apart and always says **Stopped**, the more cautious word. A serving
process starts its schedulers and the Health sampler together (`state.py` 3958 to 3971), so Health
says Stopped there too; only a process started without background work reads "Not started" on
Health and "Stopped" on Jobs and Auto-tuning (recorded in the as-built note). A worker's
**Running**, a batch poll and an applying proposal are neutral; a running background job keeps the
info tone the Jobs table already gave it (SIGNOFF S13 amends UIG1-D2 and this decision). Job, LLM Batch, proposal and tuning rule states keep their words and move to
`StatusDot` with the tones in section 4.2.

**UIG1-D13. The header strip keeps its contracts.** Every container-query threshold, shrink weight,
`data-meta-item`, `data-testid` and give-way order in `CaseHeaderMeta.tsx` stays; only the
severity, risk, outcome and verdict items change from chips to words. Measured at 1440px on
CASE-000046 the three items that change are about 22px narrower than the chips they replace at the
Demo's risks; with a Critical-band risk ("Risk 100 Critical" is about 28px wider than the "Risk 100"
chip) they are about 6px narrower, so about the same (section 9). Part 2 measures the strip with a
fixture case at risk 100 (section 10.1). If any item then reaches its floor at a threshold width
where it did not before, the header passes `bandClassName="hidden @[44rem]/case:inline"` to
`RiskFigure` (the band word hides below a 44rem pane; the figure and its explainer stay) and no
threshold moves; the measurement and the choice are recorded in the as-built note.

**UIG1-D14. The review gate, revertible by surface.** Part 2 switches surfaces in one commit per
surface. Each commit carries its own guard allowance change (section 4.7) and its own test changes,
so reverting that one commit restores the chip, the allowance and the old tests together and the
suite stays green. Before part 2 merges, the before and after review (section 10) runs; a surface
the reviewers find worse is reverted by its commit, and the rest stay.

**UIG1-D15. No contract change.** No backend file, generated type, route, model, config key, audit
action, realtime frame, KV namespace or mapping changes (the one exception is the Demo seed commit
of section 10.3, if approved, which changes seeded data only). Entry chunk: 0 B.

**UIG1-D16. Fixed widths are measured, with room to spare.** Every fixed-width cell that now holds
words is sized from the measured width of its longest value plus its glyph and gap, with the slack
stated (section 9); every fact word also truncates with its whole words in its title and read text,
so a font that renders wider cuts the end of a word and never overflows. On Cases the default
columns' sum is unchanged (Outcome +0.5rem, Status -0.25rem, Severity -0.25rem), so the 1440px
picture of section 2 is unchanged.

**UIG1-D17. The Overview's latest cases.** The status becomes `CaseStatus` and the outcome line the
compact `OutcomeWord`, in a right-hand column capped at 7.75rem: every status word but the
Needs human status's "Open · awaiting analyst" fits whole (that one truncates with its words in the
title), every outcome label fits ("Review disagreed" with its glyph, 116.1px), and the title keeps at
least 141px of a 293px row at 1280px and 195px of a 347px row at 1440px (measured rows on the Demo,
less the row's 16px of padding and its 12px gap; today's widest pair, "Closed" over a plain "Review
disagreed", leaves it 166px and 220px). An ended case whose outcome is still pending keeps its plain
muted short label, as today.

---

## 4. Contracts (Console)

### 4.1 `webui/src/soc/components/fact-words.tsx` (new)

A plain component module, lazy only (imported by page chunks, never by a first-paint module). It
imports from `./outcome`, `./palette`, `./semantic-labels`, `./ProvenanceTag`, `./badges` (for
`caseUrgency` and `verdictIconKey`, both newly exported), `@/lib/format` (`displayScore`,
`displayBand`, `DASH`, `humanizeToken`), `@/lib/cn`, `lucide-react`. Every string it renders is
controlled copy or a plain text node (#9).

Every component here is a `React.forwardRef<HTMLSpanElement>` component that spreads the rest of its
props on its root, as the `Badge` it replaces is, so a Radix `asChild` trigger can take any of them
as its direct child without a ref error.

Shared private maps:

```ts
/** The text colour of a palette token name (the one authority, palette.ts). */
const TOKEN_TEXT: Readonly<Record<string, string>> = {
  critical: 'text-critical-text',
  high: 'text-high-text',
  medium: 'text-medium-text',
  low: 'text-low-text',
  info: 'text-info-text',
  warning: 'text-warning-text',
  success: 'text-success-text',
  muted: 'text-muted-foreground',
  primary: 'text-primary',
};
/** Words and glyph sizes, as CaseStatus: sm for a cell or row, md for a record header. */
const WORDS = { sm: 'text-xs', md: 'text-sm' } as const;
const GLYPH = { sm: 'size-3', md: 'size-3.5' } as const;
```

Inside `.surface-panel` the `-text` tokens are re-pointed to `--panel-*-text` by the theme (Round 19),
so no component picks a panel token itself.

#### 4.1.1 `OutcomeWord` and `OutcomeGlyph`

```ts
export interface OutcomeWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  outcome: CaseOutcome;
  /** The cell or row form: the short label, the whole outcome in title and screen reader text. */
  compact?: boolean;            // default false
  /** Render the Analyst provenance tag after a person's outcome (full form only). */
  showProvenance?: boolean;     // default true
  size?: 'sm' | 'md';           // default 'sm'
}
export const OutcomeWord: React.ForwardRefExoticComponent<...>;  // null while pending
/** The actor glyph of an outcome (UIG1-D3); null while pending. Shared with the header's phone word. */
export function OutcomeGlyph(props: { outcome: CaseOutcome; className?: string }): JSX.Element | null;
/** The text colour class of an outcome (shared with the header's phone word). */
export function outcomeTone(outcome: CaseOutcome): string;
```

* `outcome.source === 'pending'` renders `null` (as `OutcomeBadge`).
* Root: `<span data-testid="case-outcome" data-outcome-source={source}>` with classes
  `inline-flex min-w-0 max-w-full items-center gap-1 font-medium` + `WORDS[size]` + `outcomeTone` +
  `className`. In the compact form the root also carries `data-provenance="analyst"` for
  `analyst` and `analyst_policy` (as `CompactOutcomeBadge` does today) and `title={text.full}`. The
  full form puts no `data-provenance` on the root (the tag carries it), exactly as today.
* Glyph: `OutcomeGlyph` (`aria-hidden`, `shrink-0`, `GLYPH[size]`, same colour as the words), the
  same in the compact and the full form:

  | Source | Glyph |
  |---|---|
  | `analyst` | `UserCheck` |
  | `analyst_policy` | `UserCheck` |
  | `review` | `UserCheck` |
  | `agent_auto` | `Bot` |
  | `analyst_unrecorded` | `HelpCircle` |

* Words: a `<span className="block min-w-0 truncate">` (the header's XFUI2 test reads `block`,
  `min-w-0`, `truncate` on the element that holds the words; every element between it and the
  header item carries `min-w-0`). Compact: `outcomeCellText(outcome).label`, then
  `<span className="sr-only">{`, ${text.full.toLowerCase()}`}</span>` (unchanged). Full: `analyst`
  `dispositionWords(disposition)`; `analyst_policy` "Declared benign"; `analyst_unrecorded` "Outcome
  not recorded"; `agent_auto` "Auto-closed as false positive", "Auto-closed as true positive" or
  "Auto-closed" by `aiVerdict`; `review` `outcome.headline`.
* Full form with `showProvenance` and a human source (`analyst`, `analyst_policy`): wrap root and
  `<ProvenanceTag kind="analyst" />` in `<span className="inline-flex min-w-0 items-center gap-1">`;
  the wrapper takes `className`.
* `outcomeTone(outcome)`:

  | Source | Class |
  |---|---|
  | `analyst` with a disposition | `TOKEN_TEXT[VERDICT_COLOR[disposition] ?? 'muted']` |
  | `analyst` without one, `analyst_unrecorded`, `pending` | `text-muted-foreground` |
  | `analyst_policy`, `agent_auto` | `text-info-text` |
  | `review` | `text-warning-text` when `agreement === 'overrides'`, else `text-info-text` |

  So true positive reads red, suspicious orange, false positive, benign and every automatic close
  blue-grey, duplicate and undetermined muted: the same axis colours the filled chips used.

#### 4.1.2 `DispositionWord`

```ts
export interface DispositionWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  disposition: string | null | undefined;
  size?: 'sm' | 'md';           // default 'sm'
}
```

Empty or `none`: `HelpCircle` and "Undetermined", muted. Otherwise `SEMANTIC_ICON[key] ?? HelpCircle`
and `humanizeToken(disposition)`, with `key = verdictIconKey(disposition)` (exported from
`badges.tsx`, unchanged body). Colour: `TOKEN_TEXT[VERDICT_COLOR[key] ?? 'muted']`, the chip's own
axis colour (UIG1-D4). Root `<span data-disposition={key or ''}>`, classes as `OutcomeWord`'s root.
It is used only for the pending value in the Cases Outcome column.

#### 4.1.3 `AiVerdictWord`

```ts
export interface AiVerdictWordProps extends React.HTMLAttributes<HTMLSpanElement> {
  verdict: string | null | undefined;
  confidence?: number | null;
  labelled?: boolean;           // default true: the "AI verdict" label before the words
  labelClassName?: string;      // as AiVerdictChip (a narrow header hides the label visually)
  wordsClassName?: string;      // as AiVerdictChip (a narrow header lets the words truncate)
  /** The verdict an AI run under way will replace: glyph and words muted. */
  previous?: boolean;           // default false
  size?: 'sm' | 'md';           // default 'sm'
}
```

* Root: `<span data-testid="case-ai-verdict" data-verdict-state={previous ? 'previous' : 'current'}
  title=...>` with `inline-flex min-w-0 items-center gap-1 font-normal` + `WORDS[size]` + `className`.
  `title` is "The AI verdict is a recommendation; a person or the deterministic policy decides."
  when there is a verdict (unchanged); a caller may pass its own `title` (the dashboard widget passes
  the whole words, section 4.4.10).
* `Bot` glyph, `GLYPH[size] shrink-0`, `text-primary` (`text-muted-foreground` when `previous`).
* Label: identical markup and aria rules to `AiVerdictChip` (a visible muted "AI verdict", or an
  `aria-hidden` one plus an `sr-only` "AI verdict" when `labelClassName` is given).
* Words: `verdictWords(verdict)` in `font-medium text-foreground` (`text-muted-foreground` when
  `previous`) + `wordsClassName`. No verdict: "Not yet assessed", and the glyph and words muted.
* Confidence: when there is a verdict and `confidencePercent(confidence)` is not null,
  `<span className="tabular-nums text-muted-foreground">{pct}%</span>`.
* No border, fill or horizontal padding.

#### 4.1.4 `RiskFigure`

```ts
export interface RiskFigureProps extends React.HTMLAttributes<HTMLSpanElement> {
  score: number | null | undefined;
  /** The label before the number; null leaves it out (a column already headed Risk). */
  label?: string | null;        // default 'Risk'
  /** The band word after the number. */
  bandWord?: boolean;           // default true
  /** Extra classes for the band word (the header may hide it in a narrow pane, UIG1-D13). */
  bandClassName?: string;
  size?: 'sm' | 'md';           // default 'sm'
}
```

* `n = displayScore(score)`. Null (not a finite number): `<span data-risk-band="" className="whitespace-nowrap text-muted-foreground">`
  with `{label ? `${label} ` : ''}` then `<span aria-hidden>{DASH}</span><span className="sr-only">not
  scored</span>`.
* Otherwise `band = displayBand(score)`, root `<span data-risk-band={band} className="inline-flex
  items-baseline gap-1 whitespace-nowrap tabular-nums ...">` with `...rest` spread (so the header
  passes `data-testid="case-detail-risk"`): label `text-muted-foreground`, number `font-medium
  text-foreground`, band word `font-medium ${TOKEN_TEXT[band]} ${bandClassName}` reading
  `SEVERITY_LABEL[band]`.
* The visible text is the accessible text: "Risk 21 Low".

#### 4.1.5 `ConfidenceFigure`

```ts
export interface ConfidenceFigureProps extends React.HTMLAttributes<HTMLSpanElement> {
  confidence: number | null | undefined;
  /** Words after the figure, muted (" confidence" on Approvals and the hover card). */
  suffix?: string;
}
```

`confidencePercent(confidence)` null: muted `aria-hidden` dash and `sr-only` "Confidence not
recorded". Otherwise `<span className="tabular-nums text-foreground">{pct}%</span>` and the suffix in
`text-muted-foreground`, on a root `<span>` that takes the rest props.

#### 4.1.6 `UrgencyWord` and `caseUrgency`

`badges.tsx` exports `caseUrgency(input: { createdAt?: string | null; riskScore?: number | null;
status?: string | null; band?: string | null }): { band: UrgencyBand; label: string } | null`, the
body `UrgencyPill` runs today (closed guard, advisory band first, else `computeUrgency`). `UrgencyPill`
calls it, so its output does not change. `UrgencyWord` takes the same four props plus `size` and
`className`, renders `SEMANTIC_ICON[band]` and the label in `TOKEN_TEXT[band]` with `font-medium`, or
a muted dash when `caseUrgency` returns null.

`badges.tsx` also exports `verdictIconKey` (today private, 309 to 311), body unchanged; both exports
stay lazy-only because `badges.tsx` is not on the first-paint graph.

#### 4.1.7 `SeverityWord` gains `suffix`

`SeverityWord` (`soc/components/SeverityWord.tsx`) gains `suffix?: string`, rendered inside the same
truncating span after a space, in the same colour, and in its `title`: "Critical severity". Its file
comment's sentence "Headers and summaries keep the filled `SeverityBadge`" becomes "Summary badges
(a campaign's rollup) keep the filled `SeverityBadge`; a record header's meta strip uses this word".

### 4.2 `webui/src/soc/components/system-states.ts` (new)

Pure, no React. Imports `StatusTone` from `@/design-system/status-dot`, the job and worker types
from `@/lib/types`, `humanizeToken` from `@/lib/format`, `BATCH_STATE_META` from `@/soc/Batch.api`.

```ts
export interface SystemState { words: string; tone: StatusTone }

export type WorkerStateKey = 'running' | 'paused' | 'off' | 'failing' | 'stopped' | 'not_started';
export const SYSTEM_WORKER_WORDS: Readonly<Record<WorkerStateKey, string>>;
export const SYSTEM_WORKER_TONES: Readonly<Record<WorkerStateKey, StatusTone>>;
export function schedulerWorkerKey(
  worker: Pick<SchedulerWorkerHealth, 'enabled' | 'gated' | 'running' | 'last_error' | 'last_attempt_at' | 'last_success_at'>,
): WorkerStateKey;
export function schedulerWorkerState(worker: ...): SystemState;

export function jobState(status: string | null | undefined): SystemState;
export function batchState(state: string | null | undefined): SystemState;
export function proposalState(status: string | null | undefined, opts?: { acknowledgement?: boolean }): SystemState;
export type TuningRuleState = 'attention' | 'collecting' | 'within';
export function tuningRuleState(state: TuningRuleState): SystemState;
```

`SystemWorkerHealth` (types.ts 1597) has the same six fields and is accepted too.

Tables (words are the shipped words except the worker words, which become Health's; tones follow
UIG1-D2: neutral for the healthy default and for a state in progress, colour only for an
exception):

| Function | Input | Words | Tone |
|---|---|---|---|
| worker (copied from Health) | `running` | Running | neutral |
| | `paused` | Paused | neutral |
| | `off` | Off | neutral |
| | `failing` | Failing | critical |
| | `stopped` | Stopped | warning |
| | `not_started` | Not started | neutral (never derived here, UIG1-D12; kept so the map equals Health's) |
| `jobState` | `queued` | Queued | neutral |
| | `running` | Running | info (SIGNOFF S13: the existing token) |
| | `succeeded` | Succeeded | neutral |
| | `partial` | Partial | warning |
| | `failed` | Failed | critical |
| | `cancelled` | Cancelled | neutral |
| | other | `humanizeToken(value)` | neutral |
| `batchState` | `submitted`, `polling`, `retrieving`, `retrieved`, `errored`, `expired` | `BATCH_STATE_META[state].label` (Submitted, Polling, Retrieving, Retrieved, Errored, Expired); other `humanizeToken(value)` | neutral, neutral, neutral, neutral, critical, warning; other neutral |
| `proposalState` | `applying` | Applying | neutral |
| | `approved` | Approved, or Acknowledged with `acknowledgement` | neutral |
| | `rejected` | Rejected | neutral |
| | `expired` | Expired | warning |
| | other | `humanizeToken(value)` | neutral |
| `tuningRuleState` | `attention`, `collecting`, `within` | Needs attention, Collecting, Within target | warning, neutral, neutral |

`BATCH_STATE_META` in `soc/Batch.api.ts` keeps its labels as the one source of the batch words and
loses its `variant` field, whose only reader was `StateBadge` (`BatchJobs.tsx` 85); its test
(`batch-api.test.ts` 42 to 43) asserts the tones through `batchState` instead.

`schedulerWorkerKey` mirrors `backend/app/engine/runtime_health.py` `map_worker` (lines 1816 to
1841) in this order: `failing` when `last_error` is non-empty and the parsed `last_attempt_at` is
later than the parsed `last_success_at` (or there is no success; an unparsable attempt is not
failing, as `_newer`); else `off` when not `enabled`; else `paused` when `gated`; else `running`
when `running`; else `stopped` (UIG1-D12: Health's `not_started` branch cannot be told apart from
the jobs payload, and the two differ only in a process started without background work).

### 4.3 `webui/src/soc/pages/casedetail/queue.ts` gains `queueRail`

```ts
export type QueueRail = 'critical' | 'high';
/**
 * The queue row's left rail (UIG1-D9): a Critical or High case, still open, not Event activity,
 * that no person has responded to yet (the SLA response rule, caseFacts.firstHumanResponse).
 * Null draws no rail. Presentation only (#3).
 */
export function queueRail(c: Case): QueueRail | null;
```

`queueSeverity(c)` must be `critical` or `high`; `TERMINAL_STATUSES` must not hold the lower-cased
status; `isEventActivity(c)` must be false; `firstHumanResponse(c)` (imported from `./caseFacts`)
must be null. Returns the band. It walks `status_history` once.

### 4.4 The case fact surfaces

Each subsection is one part 2 commit (UIG1-D14) carrying its own guard allowance change and tests.

#### 4.4.1 Cases (`soc/pages/Cases.tsx`)

| Column (id) | Before | After |
|---|---|---|
| `severity` | `SeverityWord` in 6.5rem | unchanged words; width `6.25rem` (the widest word, "Medium", is 45.8px plus a 12px glyph and a 4px gap: 61.8px of 68px of content) |
| `status` | `CaseStatus` in 11.75rem | unchanged words; width `11.5rem` (the longest label, "Open · awaiting analyst", the Needs human status `decide()` still sets, is 129.8px plus glyph and gap: 145.8px of 152px) |
| `disposition` (header "Outcome") settled | `OutcomeBadge compact` (11px chip) in 9.25rem | `OutcomeWord compact` (12px words, as the Severity and Status columns); width `9.75rem` (the widest label, "Review disagreed", is 100.1px plus glyph and gap: 116.1px of 124px) |
| `disposition` pending | `DispositionBadge` chip with `pendingDispositionNote` title and sr text | `DispositionWord` (axis colour, UIG1-D4) inside the same span with the same `title` and `sr-only` text; the widest, "Undetermined", is 96.8px of 124px |
| `confidence` (hidden by default) | `ConfidenceBadge` in 7rem | `ConfidenceFigure`; width unchanged |
| `verdict` (hidden by default) | `VerdictBadge` ("Needs human") in 8.5rem | `AiVerdictWord labelled={false}` without confidence (the Confidence column holds it), "Needs human review" (one vocabulary with the header); width `11rem` (119.1px plus glyph and gap: 135.1px of 144px) |
| `risk` (hidden by default) | `RiskBadge` in 6rem | `RiskFigure label={null}` ("21 Low"); width `7rem` ("100 Critical", 66.2px, of 80px) |
| `urgency` (hidden by default) | `UrgencyPill` in 6.5rem | `UrgencyWord`; width unchanged ("Medium" with glyph and gap, 61.8px, of 72px) |
| `category` | `CategoryBadge` (a label) | unchanged |
| phone list (`CasePhoneList`) | `SeverityWord`, `CaseStatus` | unchanged |

The default columns' sum does not change (Outcome +0.5rem, Status -0.25rem, Severity -0.25rem), so
the table's minimum stays 1,160px with selection and Close and 1,048px without (section 2). The
comment at `Cases.tsx` 1439 to 1441 is corrected to say so: the defaults fit at 1440px beside a
280px title with the navigation collapsed, or for a person without bulk actions; with the navigation
docked and both, the table scrolls 8px sideways with its edge fade (ROADMAP). The widths count the
cell's 16px padding on each side (`ui/table.tsx` `TableCell` `px-4`).

#### 4.4.2 Case hover card (`soc/components/CaseHoverCard.tsx` 160 to 183)

The facts row becomes, in order:
1. `SeverityWord` (today a `SeverityBadge`) with its `ProvenanceTag variant="icon"`, when there is a
   band.
2. `OutcomeWord outcome={outcome}` whenever `outcome.source !== 'pending'`. This replaces both the
   `humanOutcome`-only `OutcomeBadge` and `AutoClosedBadge`: an automatic close reads "Auto-closed as
   false positive" (or "as true positive", or "Auto-closed") in place of "Auto-closed by AI", a
   reviewed automatic close reads its review headline ("Review disagreed: true positive"), and a
   person's close without a classification now reads "Outcome not recorded" (today nothing).
3. `AiVerdictWord labelled={outcome.source !== 'pending'}` when there is a verdict, so the "AI
   verdict" label now also shows beside an automatic close's outcome (today only beside a person's).
4. `RiskFigure` only when `typeof c.risk_score === 'number'`, as today.
5. `ConfidenceFigure suffix=" confidence"` only when `typeof c.confidence === 'number'`, as today.

The row keeps `flex-wrap` with `gap-x-3 gap-y-1` (words need more air than chips: 12px between
facts). The `case-hover-outcome` headline line above it is unchanged.

#### 4.4.3 Standup (`soc/pages/Standup.tsx`)

| Site | Before | After |
|---|---|---|
| Attention row (768) | `RiskBadge` inside `RiskExplain` | `RiskFigure` inside the same `RiskExplain` ("Risk 26 Medium"); `bandWord={false}` only if the review decides so (UIG1-D5) |
| Attention panel aside (673) | `Badge variant="warning"` "Limited data" | `StatusDot tone="warning"` "Limited data" |
| SLA pressure row (855) | `Badge variant="critical"` "Breached" | `StatusDot tone="critical"` "Breached" |
| Workload row (912, 913) | chips "6 escalated", "4 awaiting" | counts as foreground `text-sm tabular-nums` figures with the nouns muted ("6 escalated · 4 awaiting", the separator muted and `aria-hidden`), no colour (UIG1-D2); the open total and its explainer unchanged |
| Action item read-only status (1050) | `Badge` success or outline | `StatusDot tone="neutral"` with the `AI_STATUS` label ("Open", "In progress", "Done") |

#### 4.4.4 Case Manager header meta strip (`soc/pages/casedetail/CaseHeaderMeta.tsx`)

* **Severity** (546 to 568): the two `SeverityBadge`s become `SeverityWord` with
  `suffix="severity"` (from 36rem) and without it (below 36rem, with its `sr-only` " severity"),
  keeping the wrapper spans, `data-meta-item="severity"`, the `FactExplain` and the classes
  `hidden h-5 shrink-0 @[36rem]/case:inline-flex` and `@[36rem]/case:hidden`. Strip items use 12px
  words and the 14px glyph of the status item: pass `className="[&_svg]:size-3.5"`.
* **Outcome** (570 to 608): `OutcomeBadge showProvenance={false} className={outcomeFit}` becomes
  `OutcomeWord showProvenance={false} className={META_OUTCOME.word}`. `META_OUTCOME.badge` and
  `META_OUTCOME.wrapped` are replaced by one entry, `word: 'h-5 min-w-0 max-w-full'`, because the
  word's own words span is the truncating block (4.1.1). The phone word (`META_OUTCOME.phoneWord`)
  drops its border and padding: `'inline-flex h-5 shrink-0 items-center gap-1 font-medium
  @[30rem]/case:hidden'` plus `outcomeTone(outcome)`; its glyph becomes `OutcomeGlyph` (so "Not
  recorded" draws the question glyph, as the Cases cell does, where today it draws the person
  glyph); `outcomePhoneWord` is unchanged. `META_OUTCOME.item`, `.tag`, `.tagWord` and `.phoneRead`
  are unchanged.
* **Risk** (610 to 624): the bordered span becomes `<RiskFigure data-testid="case-detail-risk"
  score={risk} />` inside the same `RiskExplain`, inside the same `META_HIDE.risk` item, with
  `bandClassName` only under the rule of UIG1-D13. `RISK_TONE` is deleted.
* **AI verdict** (626 to 646): `AiVerdictChip` becomes `AiVerdictWord` with the same `verdict`,
  `confidence`, `labelClassName` and `wordsClassName`, `previous={aiRunning}` in place of the
  `border-dashed text-muted-foreground [&>svg]:text-muted-foreground` classes, and `className=
  {cn('h-5', META_SHRINK.verdictChip)}`. `META_SHRINK.verdictChip` keeps its value; its doc comment
  says "the verdict" for "the verdict chip". The item, its `data-previous-verdict`, the
  `DecisionExplain` and the `sr-only` "Previous verdict: " stay.
* Unchanged: the case number, status, AI run chip, owner, SLA, review chip, `META_HIDE`,
  `META_SHRINK` weights, `META_RUN_ROOM`, `META_CASE_NUMBER`, `META_RUN_GAP`, `runChipFit`,
  `useNameGivesWay`, every `data-meta-item` and `data-testid`.
* The file's top comment replaces "the Risk chip", "the AI verdict chip" and "the review chip"
  wording with "the risk", "the AI verdict" and "the review chip" (the review chip stays a chip: it
  is a button).

#### 4.4.5 Case Manager queue row, outcome (`soc/pages/CaseManager.tsx` `QueueRow`)

Outcome node (656 to 667): `OutcomeBadge compact className=...` becomes `OutcomeWord compact
className={cn('max-w-[10rem]', run && RUN_MARK_OUTCOME)}`. Unchanged: the leading slot glyph
(`SEVERITY_GLYPH`), the severity word (`SEVERITY_WORD`), the neutral "Risk N" (`RISK_TEXT`), the
open rail on the right, row states, densities, keys.

#### 4.4.6 Case Manager queue rail (`soc/pages/CaseManager.tsx` `QueueRow`, a separate commit)

* Rail (693 to 697): `SEVERITY_RAIL` becomes

  ```ts
  const QUEUE_RAIL_CLASS: Readonly<Record<QueueRail, string>> = {
    critical: 'bg-critical forced-colors:bg-[CanvasText]',
    high: 'bg-high forced-colors:bg-[CanvasText]',
  };
  ```

  (`forced-colors:bg-[CanvasText]` compiles to `background-color: CanvasText` with the pinned
  Tailwind 3.4.19, checked for this revision, and is already used eight times in the Console.) The
  span renders only when `queueRail(item)` is not null (computed once per row render from the
  item), keeps `data-testid="case-queue-severity-rail"`, gains `data-rail={rail}`, and keeps
  `pointer-events-none absolute inset-y-0 left-0 w-[3px]` and `aria-hidden`.
* Accessible name: after the severity segment insert `'awaiting a first response'` when the rail
  shows, so a row reads "... Critical severity, awaiting a first response, risk 21, ...".
* The severity word's title (`case-queue-severity`, today "Severity reported by the source" or
  "Severity derived from the risk score") gains a second sentence when the rail shows: "Severity
  derived from the risk score. Nobody has responded to this case yet."
* `CASE_MANAGER_HELP` (948) gains a second sentence (section 8).
* The file's top comment and the `SEVERITY_RAIL` comment are rewritten to the new meaning.

#### 4.4.7 Case facts inspector (`soc/pages/casedetail/FactsRail.tsx` 524)

`SeverityBadge` becomes `SeverityWord size="md"`, beside the same `ProvenanceTag`.

#### 4.4.8 Why panel (`soc/pages/casedetail/WhyPanel.tsx` 193 to 197)

`VerdictBadge` becomes `AiVerdictWord labelled={false}` ("Needs human review" in place of "Needs
human") and `ConfidenceBadge` becomes `ConfidenceFigure suffix=" confidence"`. "Decided by ..." and
"Persona selected ..." are provenance statements and keep their chips.

#### 4.4.9 Rule sheet (`soc/components/RuleSheet.tsx` 904)

`AiVerdictChip` becomes `AiVerdictWord` with `className="shrink-0 text-2xs"` and the same
`labelClassName="max-sm:hidden"`; the comment above says "AI verdict words with the Bot glyph".

#### 4.4.10 Overview Latest cases (`soc/pages/Overview.tsx` 1250 to 1322)

* The right-hand column (`flex shrink-0 flex-col items-end gap-0.5`) gains `max-w-[7.75rem]`
  (UIG1-D17).
* The status `Badge` built from `latestCaseStatus` becomes `CaseStatus status={k.status}
  className="max-w-full"` (it truncates with its own title), which also fixes the old mapping that
  showed "Escalated" for a case awaiting an analyst and "Open" in red for a new one.
* The outcome line: when `outcome.terminal && outcome.source !== 'pending'`, `OutcomeWord
  outcome={outcome} compact className="max-w-full"` inside a span keeping
  `data-testid="latest-case-outcome"`; when `outcome.terminal` and the source is `pending` (an ended
  case whose `decision_by` is empty or `system`, as older records can be), the same span with
  today's plain `whitespace-nowrap text-xs text-muted-foreground` `outcome.shortLabel`, so no line
  that shows today disappears.
* `latestCaseStatus` and its `LatestCaseBadgeVariant` type are deleted (no other importer, product
  or test).

#### 4.4.11 Dashboard widgets (`soc/dashboard/widgets/shift.tsx` 243, 288; `tables.tsx` 164 to 181)

* Needs attention now (`shift.tsx`): `RiskBadge score label="" className=...` becomes `RiskFigure
  score label={null} className="text-2xs"` in its 5.5rem column ("100 Critical" at 11px, 60.6px,
  of 72px after the cell's `px-2`); the phone list's trailing node the same.
* Recent cases (`tables.tsx`): `RECENT_CASE_COLUMNS`' Verdict column widens from `9rem` to `10rem`
  (the Entity column is flexible and gives the 16px); `VerdictBadge` becomes `AiVerdictWord
  labelled={false} className="max-w-full" wordsClassName="min-w-0 truncate"
  title={verdictWords(c.verdict)}` ("Needs human review" with glyph and gap, 135.1px, of 144px);
  "No verdict yet" stays for a case without one.

### 4.5 The rail in full

| Case | Rail |
|---|---|
| Critical, status New, nobody responded | red, solid |
| High, Open · awaiting analyst, nobody responded | orange, solid |
| Critical, Escalated by the system, nobody responded | red, solid |
| Critical, held by the events share or the per-poll cap ("Waiting for budget room", "Waiting for a free slot"), nobody responded | red, solid |
| Critical, moved by `system`, `agent` or `analyst_policy` only | red, solid (none of them is a person) |
| Critical, a person acknowledged it (`acknowledged_at` set) | none |
| Critical, a person moved it to On hold | none |
| Critical, `first_response_at` set | none |
| Medium, Low or Info, any state | none (medium's dashed rail is gone) |
| Closed or Resolved | none |
| Event activity (any band) | none |
| Reopened after a person had responded | none (the response stands, as in the SLA) |

The open-case rail on the right (`case-queue-open-rail`) is unchanged.

### 4.6 System rows

#### 4.6.1 Jobs (`soc/pages/BatchJobs.tsx`)

* `JobStatusBadge` (69) becomes `StatusDot` from `jobState(status)`.
* `StateBadge` (84) becomes `StatusDot` from `batchState(state)` (words from `BATCH_STATE_META`).
* `DiscountPill` (90) becomes plain muted `tabular-nums` text "50% off" (a figure, UIG1-D2).
* The worker rows (552 to 556) take `schedulerWorkerState(worker)`.

#### 4.6.2 Auto-tuning (`soc/pages/Tuning.tsx`)

* `RuleStateBadge` (283) becomes `StatusDot` from `tuningRuleState(state)`; its glyphs go (the dot is
  the mark).
* The ledger states (874 to 876, 1873 to 1875): `StatusDot tone="neutral"` "Active" or "Rolled back".
* The recommendation states (1511 to 1518, 1739 to 1746): `StatusDot` "Approval required" (warning),
  "Safety check eligible" and "Can apply after safety check" (neutral).
* "Threshold change would not help" (1520) and the inert label (1719): `StatusDot tone="neutral"`.
* The affected-case count (1946): plain `text-xs text-muted-foreground tabular-nums` "N affected
  cases".
* The worker rows (`SchedulerHealth`, 2026 to 2054): `schedulerWorkerState(worker)`. The panel's
  own aside ("Scheduler running" or "Scheduler unavailable", 2011) is unchanged.

#### 4.6.3 Approvals (`soc/pages/Approvals.tsx`)

* `ConfidencePill` (376) becomes `ConfidenceFigure suffix=" confidence"` as the direct child of the
  same `TooltipTrigger asChild` (a forwardRef component, 4.1), its gauge glyph dropped.
* The decided status (482 to 486) becomes `StatusDot` from `proposalState(proposal.status,
  { acknowledgement: band === 'automation_ack' })`.
* The expiry (about 494): `<span className="inline-flex items-center gap-1 text-sm
  text-muted-foreground"><Clock className="size-3.5" aria-hidden />Expires {humanizeUntil(...)}</span>`
  as the direct child of the same `TooltipTrigger asChild` (a plain DOM span).
* `KindBadge`, the memory category, the tuning target and "Requested ..." are labels and keep their
  chips.

#### 4.6.4 Inbox (`soc/pages/Inbox.tsx` 192 to 203)

* The category `Badge` is a label and stays.
* The severity: `SeverityWord` when `severityBand(item.severity)` resolves; otherwise the
  humanised value as plain `text-xs text-muted-foreground` (an unknown value is never dropped).
* The job status: `StatusDot` from `jobState(item.job_status)`. `severityVariant` and
  `jobStatusVariant` are deleted; `categoryVariant` stays.

### 4.7 The fact grammar guard (`webui/src/soc/__tests__/fact-grammar.guard.test.ts`, new)

Reads every product `.ts` or `.tsx` file under `webui/src` (not tests: `__tests__/`, `*.test.*`,
`*.spec.*`, `test/`; not `*.gen.ts`; not `*.d.ts`), the same file set as UIL's
`console-grammar.guard.test.ts`. Its own copy of that file's small lexer (not an import and not an
edit of UIL's file) blanks comments, and the copy also blanks string and template literal bodies, so
a name inside a comment or a string is never counted and a `//` inside a URL is never read as a
comment. Import declarations are then blanked. On what is left it counts, per file, every reference
to a retired fact chip name as a whole identifier (`<Name` JSX openings and bare references such as
`cell: VerdictBadge` or `React.createElement(RiskBadge, ...)` alike): `OutcomeBadge`,
`AiVerdictChip`, `RiskBadge`, `VerdictBadge`, `DispositionBadge`, `ConfidenceBadge`, `UrgencyPill`,
`StatusBadge`, `AutoClosedBadge`. `soc/components/badges.tsx` itself is exempt. The allowed counts
live in the test as an exact ratchet (a count above fails as a new use, a count below fails until
the entry is lowered, a 0 entry must be deleted).

Part 1 sets the allowance to the counts of the rebased tree; at `dfbcd6bf` they are:

| File (under `webui/src`) | Allowance at part 1 | Lowered by |
|---|---|---|
| `soc/pages/Cases.tsx` | OutcomeBadge 1, DispositionBadge 1, ConfidenceBadge 1, VerdictBadge 1, RiskBadge 1, UrgencyPill 1 | 4.4.1 commit (entry deleted) |
| `soc/components/CaseHoverCard.tsx` | OutcomeBadge 1, AiVerdictChip 1, RiskBadge 1, ConfidenceBadge 1, AutoClosedBadge 1 | 4.4.2 commit (deleted) |
| `soc/pages/Standup.tsx` | RiskBadge 1 | 4.4.3 commit (deleted) |
| `soc/pages/casedetail/CaseHeaderMeta.tsx` | OutcomeBadge 1, AiVerdictChip 1 | 4.4.4 commit (deleted) |
| `soc/pages/CaseManager.tsx` | OutcomeBadge 1 | 4.4.5 commit (deleted) |
| `soc/pages/casedetail/WhyPanel.tsx` | VerdictBadge 1, ConfidenceBadge 1 | 4.4.8 commit (deleted) |
| `soc/components/RuleSheet.tsx` | AiVerdictChip 1 | 4.4.9 commit (deleted) |
| `soc/dashboard/widgets/shift.tsx` | RiskBadge 2 | 4.4.11 commit (deleted) |
| `soc/dashboard/widgets/tables.tsx` | VerdictBadge 1 | 4.4.11 commit (deleted) |
| `soc/chat/blocks/renderers/TableView.tsx` | VerdictBadge 1 | stays (1.4) |
| `soc/chat/blocks/renderers/EntityView.tsx` | VerdictBadge 1 | stays (1.4) |
| `soc/pages/Investigate.tsx` | VerdictBadge 2, RiskBadge 2, ConfidenceBadge 1 | stays unless UIG2 converts it (section 15) |

After part 2 the allowance is the last three rows. The builder recounts on the rebased tree before
part 1 (UIL may have moved a use) and records any difference in the hand-off.

Test names: "no product file references a retired fact chip outside its allowance", "every
allowance is still needed (the ratchet only goes down)", "a retired name in a comment or a string
is not counted", "badges.tsx keeps the retired chips exported and marked deprecated".

### 4.8 Gates

* `webui/scripts/gate-contrast.mjs`: export `FACT_WORD_AXES = ['critical', 'high', 'medium', 'low',
  'info', 'warning']`. For each axis, both themes, kind `fact-word`, bar 4.5:
  * `--panel-{axis}-text` on `--panel`, `--panel-hover`, `--panel-accent`, and on the queue's row
    grounds over `--panel`: hovered (`--panel-muted` at 70%, the queue's `hover:bg-muted/70` inside
    a panel), open (`--primary` at 9% light, 12% dark), selected (`--primary` at 4% light, 6% dark)
    and selected while hovered (`--primary` at 6%);
  * `--{axis}-text` on `--background`, `--card` and `--popover` (the hover card).

  Measured on `dfbcd6bf`: the lowest is light `--panel-warning-text` on `--panel-accent` 4.60; on
  the queue's open row the lowest is dark `--panel-critical-text` 4.88; on the canvas grounds light
  `--warning-text` 5.11. All pass.
* `webui/scripts/gate-contrast.mjs`: export `QUEUE_RAIL_AXES = ['critical', 'high']`: each `--{axis}`
  fill against `--panel` and the four queue row grounds above, kind `queue-rail`, bar 3.0. Measured
  lowest: light `--high` on the open row 3.13 (selected while hovered 3.26, hovered and selected
  3.36, panel 3.55).
* `webui/scripts/gate-cvd.mjs`: export `RAIL_SETS = { 'queue-rail': { tokens: ['--critical',
  '--high'], floor: 10 } }`, checked like `CATEGORICAL_SETS` under normal, protan, deutan and tritan
  in both themes. `checkGroup` gains a `floor` argument (default `JND`); each problem record carries
  its group's `floor`; `main` prints that floor in the failure line in place of `JND`. Measured
  lowest: light deutan ΔE*ab 15.6. `gate-cvd.d.mts` gains `RAIL_SETS` and `CvdProblem.floor`.
* `webui/src/soc/__tests__/design-gates.test.ts` 92 to 104: the pinned `resolved` count adds the
  `RAIL_SETS` tokens, `(CHART_TOKENS + SEMANTIC_AXES + CATEGORICAL_SETS + RAIL_SETS tokens) * 2`, and
  its import list gains `RAIL_SETS`.

No other package edits these three files this round (section 13.3); the edits are additive exports
and loops, merged after UIL.

---

## 5. The 12 non-negotiables

| # | How this package holds it | Test |
|---|---|---|
| 1 | No log read, no key, no client change | none needed (no backend file changes; the backend suite runs unchanged) |
| 2 | No action is added; nothing to audit. With the seed commit (10.3), the Demo's Team activity rows for the five held cases are written by the existing seed function from the moves, as for every other seeded move | the backend audit tests run unchanged; with the seed commit, `test_round15_wp3_team_activity.py` re-pinned with its reason |
| 3 | Presentation only: `queueRail`, `outcomeTone` and the words read the stored case; nothing calls or imitates `decide()`, nothing changes status, verdict or disposition. The seed commit (10.3) changes seeded history only and calls `decide()` only through `seeded_decision`, as today | `queue-rail.test.ts` "is presentation only: never mutates the case"; `decide()` untouched (backend `verdict-stability` lane green) |
| 4 | No cursor or case identity touched | backend suite unchanged |
| 5 | No chat change | none |
| 6 | No model call | none |
| 7 | No model sees anything new | none |
| 8 | No enrichment change | none |
| 9 | Every case-derived value (titles, owners, an Inbox severity) is a plain text node; the components render controlled copy only | `fact-words.test.tsx` "renders an unknown disposition as plain text" and "never renders markup from a value" |
| 10 | No default changes | none |
| 11 | The new grammar is tested before any page moves (part 1), then each surface (part 2 and 3) | sections 11 and 14 |
| 12 | No storage, index, table, KV namespace or dependency | `npm ls` unchanged; no new import outside `src` |

---

## 6. Demo behaviour at $0

Nothing new is fetched; the Demo reads its own cases. What the user sees in the seeded Demo:

* **Cases.** CASE-000042 and the other 16 cases an analyst closed read a red "True positive" with
  the person glyph in the Outcome column; of the 45 automatic closes, 42 read a blue-grey
  "Auto-closed" with the AI glyph and the three a person reviewed read their review word
  ("Reviewed", or an amber "Review disagreed") with the person glyph. The 15 open alert cases
  keep their colours without the chip: 8 orange "Suspicious" with the triangle, 5 muted
  "Undetermined" with the question glyph, CASE-000044's red "True positive" with the dot, and
  CASE-000045's blue-grey "Benign" with the circle; the three open event cases read a muted
  "Undetermined". No chip remains in a row.
* **Standup.** "Risk 26 Medium" (amber word) and "Risk 19 Low" (blue word) replace the two tinted
  chips; "Breached" on SLA pressure reads as a red dot and the word; the workload counts read as
  plain figures.
* **Case Manager.** The header of CASE-000046 reads "Critical severity", "Investigating", "Risk 21
  Low", "AI verdict Needs human review 55%" without a border. The queue at rest depends on the
  orchestrator's decision (10.3):
  * *If the seed change is approved:* the five On hold cases owned by a seeded analyst
    (CASE-000004, 000015, 000020, 000030, 000039) record their owner's move and show no rail; the
    other ten Active rows (nine Critical and the High CASE-000045) keep it.
  * *Otherwise:* all 15 Active rows keep the rail at rest, because the seeded Demo records no human
    response on any open case; **Acknowledge** on a Demo case removes its rail live and the row's
    name loses "awaiting a first response".
* **Overview.** Latest cases show the status as a glyph and words and, for an ended case, its
  outcome with the actor glyph.
* **Jobs, Auto-tuning, Approvals, Inbox.** Job and worker states read as a dot and words; a
  pending Demo approval with an expiry shows "Expires in ..." as a muted line with a clock.

Without the seed change the Demo writes nothing new; acknowledging a Demo case was already possible
and is audited as before.

---

## 7. Accessibility

* **Meaning in words.** Every state keeps its words; glyphs stay `aria-hidden`. The rail, the one
  mark that carries a fact the row's visible words do not, is mirrored in the row's accessible name
  ("awaiting a first response"), the severity word's hover title and the page help (UIG1-D9).
* **Keyboard.** No focus stop is added or removed. The risk keeps its `RiskExplain` trigger, the
  verdict its `DecisionExplain`, the severity its `FactExplain`; the queue row stays one tab stop.
* **Screen readers.** `RiskFigure` reads "Risk 21 Low"; a missing risk reads "Risk not scored".
  `ConfidenceFigure` without a value reads "Confidence not recorded". `AiVerdictWord` reads "AI
  verdict Needs human review 55%". `OutcomeWord compact` keeps its sentence ("Auto-closed,
  auto-closed as false positive"). The pending disposition keeps its note.
* **Forced colours.** Words and glyphs take the system text colour; the rail draws in `CanvasText`
  (`forced-colors:bg-[CanvasText]`), so it stays visible where backgrounds are dropped; one
  forced-colours capture of the queue confirms it (10.1).
* **Contrast.** Section 4.8: every word colour at 4.5:1 on every ground it sits on, the queue's
  open, selected and hovered rows included; the rail at 3:1 on every row state.
* **Colour vision.** Each word carries its meaning without colour; the Critical and High rails keep
  ΔE*ab at least 10 under each simulation; the outcome's actor glyphs never repeat a severity glyph.
* **Reduced motion.** Nothing animates.
* **Zoom and phone.** At 200% zoom the header strip gives way by container query as today; at 390px
  the Standup facts wrap to their own line (unchanged), the Cases phone list is unchanged, and the
  header shows the outcome's short word without a border.
* **axe.** 0 violations on Cases, Standup, Case Manager with a case open, Overview, Dashboards (the
  SOC operations board), Jobs, Auto-tuning, Approvals and Inbox, light and dark, 1440 and 390.

---

## 8. Copy

Every new or changed sentence and every word that changes. British spelling, sentence case, plain
words, no dashes, no retired word.

| Where | Text |
|---|---|
| Case Manager page help (`CASE_MANAGER_HELP`), appended | "A coloured bar at a row's left edge marks a Critical or High case that nobody has responded to yet." |
| Queue row accessible name segment | "awaiting a first response" |
| Queue severity word title, on a row with the bar | the existing sentence, then "Nobody has responded to this case yet." |
| `RiskFigure` screen reader text for a missing score | "not scored" (after the visible "Risk") |
| `ConfidenceFigure` screen reader text for a missing value | "Confidence not recorded" |
| Worker words (Jobs, Auto-tuning) | "Running", "Paused", "Off", "Failing", "Stopped" (Health's words; "Not started" is never derived there, UIG1-D12) in place of "Gated", "Idle", "Disabled" (Jobs) and "Error", "Waiting", "Ready", "Disabled" (Auto-tuning) |
| Cases Verdict column, Why panel, Recent cases widget | "Needs human review" in place of "Needs human"; "Not yet assessed" in place of "Unverdicted" (Cases) |
| Case hover card, an automatic close | "Auto-closed as false positive", "Auto-closed as true positive" or "Auto-closed" in place of "Auto-closed by AI" |
| Case hover card, a reviewed automatic close | its review headline ("Review disagreed: true positive", "Reviewed: false positive") |
| Case hover card, a person's close without a classification | "Outcome not recorded" (new; today nothing shows) |
| Case hover card, the AI verdict beside an automatic close | "AI verdict" label shown (today only beside a person's outcome) |
| Overview Latest cases, the status | the `CaseStatus` words ("New", "Open", "Investigating", "Escalated", "On hold", "Open · awaiting analyst", "Resolved", "Closed") in place of the old map ("Escalated" for a case awaiting an analyst, "Open" for a new one) |

Every other word on screen is unchanged; the change is the shape around it.

---

## 9. Performance

* **Entry chunk: 0 B.** `fact-words.tsx` and `system-states.ts` are imported only by page chunks.
  `bundle-first-paint.test.ts` gains one additive case (after KGD part 2's, plan 5.3): "the fact
  words and the system states stay off the first-paint graph (Round 21 UIG1)", listing both files as
  lazy-only. The stamped entry is measured and recorded in the as-built note; any byte over the
  ledger's 0 B fails review.
* **Lazy chunks.** Expected under 3 KB minified added to the Cases, Case Manager and Standup chunks,
  recorded per chunk in the as-built note.
* **Widths** (measured in the Console's Inter Variable at 12px unless said; weight 500 for coloured
  fact words, 400 for status words):

  | Text | Width |
  |---|---|
  | "Review disagreed" (the widest compact outcome) | 100.1px |
  | "Undetermined" (the widest pending disposition) | 80.8px |
  | "Needs human review" | 119.1px |
  | "Open · awaiting analyst" (400) | 129.8px |
  | "Medium" (the widest severity word) | 45.8px |
  | "Critical severity" | 88.5px |
  | "Risk 21 Low", "Risk 100 Critical" | 68.8px, 92.9px |
  | "100 Critical", at 12px and at 11px | 66.2px, 60.6px |

  Every fixed cell's slack is stated where it is set (4.4.1, 4.4.10, 4.4.11); the smallest is 6.2px
  (Severity and Status on Cases).
* **The header strip.** Measured at 1440px on CASE-000046 today: severity 120px, status 92px, risk
  57px, verdict 244px. After, estimated from the widths above: severity about 107px (-13), risk
  about 69px (+12), verdict about 223px (-21): about 22px narrower. With a risk of 100, "Risk 100
  Critical" (93px) replaces a chip of about 65px, so the three are about 6px narrower than today:
  about the same. Part 2 measures the strip at 30, 36, 40, 44, 48, 52 and 64rem panes on the Demo case and on
  the fixture of 10.1 (risk 100, Critical, "Open · awaiting analyst", "Needs human review"), and
  applies UIG1-D13's fallback if an item reaches its floor at a threshold where it did not before.
* **Layout shift.** Row heights unchanged within 1px: the Cases row, the queue's fixed 20px meta
  line, the header's 24px strip and the Standup row (measured by the capture script, section 10).
  First-load CLS on the three pages stays within UIL's 0.05 budget.
* **CPU.** `queueRail` walks `status_history` once per row render. The measurement is the Round 19
  smoothness script's Case Manager figures at the 2,000-case scale
  (`docs/research/2026-12-round19/ui/measure-smoothness.mjs --pages case_manager --scale`, both
  themes): the longest task, total blocking time and INP of the listed queue interactions. The last
  recorded figures (Round 20 as-built, scale column) are a longest task of 71ms (light) and 84ms
  (dark), total blocking time 23 and 38ms, INP 88 and 96ms. The builder runs it on the round branch
  before part 2 and on the UIG1 branch on the same machine in one session; the after figures must
  be within 5ms of the before figures for longest task and INP. A Vitest case also pins that
  `queueRail` over 2,000 generated cases reads each case's history once.

---

## 10. The before and after review (D11)

### 10.1 Capture

`docs/research/2026-12-round21/uig1/capture-facts.mjs` (new, Playwright, never shipped). It reads
the Console address, the Demo user and password and an output folder from environment variables
(`BASE`, `DEMO_USER`, `DEMO_PASSWORD`, `OUT`), never from the file, and writes outside the
repository. It presents light or dark to the Console by rewriting the `GET /api/prefs/effective`
response in the browser, closes What's new, and captures:

| Page | Address (hash route) or state | Widths | Themes |
|---|---|---|---|
| Cases, default columns | `#/cases` | 1440x900, 1280x800, 390x844 | light, dark |
| Cases, with Verdict, Risk, Confidence and Urgency shown | the same, columns shown through the Columns menu and restored after | 1440x900 | light, dark |
| Standup | `#/standup` | 1440x900, 390x844 | light, dark |
| Case Manager, CASE-000046 open, queue at rest | `#/case_manager?caseId=<id of CASE-000046>`, in the state of 10.3 | 1440x900, 1024x768, 390x844 | light, dark |
| Case Manager queue in forced colours | as above, `forcedColors: 'active'` | 1440x900 | light |
| Case Manager header fixture | CASE-000046 with the case rewritten in the browser only to risk 100, severity critical, status `needs_human`, verdict `NEEDS_HUMAN`; then a second rewrite as a closed High case classified Suspicious by an analyst | panes of 30, 36, 40, 44, 48, 52 and 64rem (the queue folded with `[`, the viewport sized for each pane) | light |
| Overview, Latest cases | `#/overview` | 1440x900, 1280x800 | light, dark |
| Dashboards, SOC operations board (Needs attention now) | the built-in board from the Dashboards library | 1440x900 | light, dark |
| Dashboards, Recent cases widget | a personal board holding that widget, created on the builder's own Demo for the capture and deleted after | 1440x900 | light, dark |
| Case hover card | hovering CASE-000042 and an automatically closed case on Cases | 1440x900 | light, dark |
| Jobs, Auto-tuning, Approvals, Inbox (part 3) | `#/jobs`, `#/tuning`, `#/approvals`, `#/inbox` | 1440x900, 390x844 | light, dark |

For each it records a DOM audit per row and per header: bordered or filled boxes inside fact
cells, distinct text colours with chroma, row height, any fact element with `scrollWidth >
clientWidth` (a cut word), the header strip's visible items and their widths, and the count of
queue rows with and without the rail. With `--fixture` it also writes
`webui/src/soc/pages/casedetail/__tests__/fixtures/demo-open-queue.json` (section 11.1).

Run it twice on the builder's own seeded Demo: on the round branch before UIG1 part 2 ("before")
and on the UIG1 branch ("after"), each on a freshly seeded Demo in the state of 10.3. The shared
Demo is never restarted or written for it.

### 10.2 The review

The two reviewers (lens 4 experience and accessibility, and lens 1 contract) compare each pair side
by side and answer, per page and theme:

1. Find every True positive (open and closed) and every Auto-closed row on Cases; every case with
   risk Medium or above on Standup; the AI verdict, the risk band and the severity in the Case
   Manager header. In the header and the hover card of a closed Critical True positive
   (CASE-000042), and in the header of the fixture's closed High case classified Suspicious, read
   the severity and the outcome apart. A target found in "before" and missed or misread in "after"
   is a regression.
2. Is any fact now cut, or readable only on hover, that was whole before?
3. Did a row grow?
4. Do the audit counts drop (bordered boxes per row) or hold, and do the gates in 4.8 pass?
5. On the Standup attention row and the hover card, is the risk band word ("Medium") read as the
   case's severity? If yes, those two drop the band word (UIG1-D5) and the pair is captured again.
6. In the Case Manager queue at rest, which rows has nobody responded to? Can it be told without
   the page help, and is the reason findable (the severity word's hover title, the page help)?
7. Do the system rows (Jobs, Auto-tuning, Approvals, Inbox) and the worker rows read in the same
   words and tones as Health's?

A surface with a regression is reverted by its part 2 commit (UIG1-D14) and recorded in the as-built
note and the known limitations; the others stay. The prototype pair captured for this specification
(the live Demo restyled in the page, `proto/shots/` beside this file: Cases, Standup and Case
Manager, light and dark, before and after) is the critic's preview, not the gate; its queue shows
the unchanged at-rest state of the "Otherwise" branch before any acknowledgement.

### 10.3 The Demo seed: a decision before part 2's capture

The orchestrator decides before part 2's capture and records the decision in the Journal.
Recommendation: approve, because it is one deterministic rule in one function, it makes the seeded
Demo show what the What's new highlight says, and it makes the Demo's On hold cases read as the live
product makes them (only a person's **Hold** action sets On hold; the live product never moves a case
into On hold by itself, as the seed does today).

**If the orchestrator approves the seed change.**

* Owner and position: UIG1 part 2a, one backend-only commit to
  `backend/app/engine/demo_generator.py` and its tests. No other package edits that file this round
  (RBS reads `NATIVE_RULE_TO_STORY` only). It merges with UIG1 in wave 2, before part 2's capture,
  and is reviewed by lens 2 (non-negotiables) and lens 6 (test quality, Demo determinism) besides
  UIG1's two lenses. The orchestrator adds the file to the plan's 5.3 table for this round.
* The cases: every open seeded case that is On hold and owned by a member of `DEMO_SOC_ANALYSTS`,
  chosen by that rule, not by number. In the seed at `dfbcd6bf` they are CASE-000004
  (farhan.qureshi), CASE-000015 (asha.iyer), CASE-000020 (meera.pillai), CASE-000030 (asha.iyer)
  and CASE-000039 (meera.pillai). Escalated cases with an owner stay as they are (assigned, not yet
  picked up), and so do the three Investigating cases the system moved (CASE-000043, 000046, 000047;
  a seed simplification recorded for ROADMAP).
* The change: each one's `status_history` reads as the live **Hold** action records it: the
  decider's routing move at creation (new into the status `seeded_decision` gives, as
  `_with_seeded_decision` routes a case an analyst later closed), then the move into On hold `by` its
  owner at a deterministic 2 to 12 minutes after creation (`random.Random(f"demo-hold:{case_id}")`,
  `_SEED_ACK_MINUTES`, never after now). `acknowledged_at` stays empty, as the live Hold leaves it.
  Nothing else on those cases changes (verdict, disposition, risk, decision entry, owner), no other
  case changes, and `decide()` is called only through `seeded_decision`, as today (#3).
* What moves, so the decision is taken on it: five more human acknowledgement and response samples
  (MTTA and dwell on the Overview, Metrics Posture, the Executive summary board and `GET
  /api/metrics/explain`); those five cases' SLA response clocks stop, so the breached, at-risk and
  attainment figures (Overview, Standup SLA pressure, Metrics) move by at most five cases; Team
  activity gains five `case.held` rows credited to their owners through
  `demo_team_activity_audit_rows`, which already writes a row for every seeded team move (the
  acknowledge median reads `case.acknowledged` rows and does not move); the Demo chat planner's
  answers and the starters' catch-up line that quote these figures; the Demo Inbox if it lists
  holds. The backend tests likely to be re-pinned, each with the seed change named in its message:
  `test_round15_wp3_team_activity.py`, `test_round16_wp15d_demo.py`,
  `test_round16_wp12_metrics_explain.py`, `test_kpi_strip_bindings.py`, `test_demo_chat_planner.py`,
  `test_demo_chat_e2e.py`, `test_chat_starters_engine.py`; the builder runs the whole suite and lists
  every pin that moved in the hand-off. New backend tests: the five moves are by their owners, 2 to
  12 minutes after creation, the same on every seed run; no other case's history changes; the
  Team activity rows for them exist.
* The Console's queue then shows ten rows with the rail and five without at rest; the review and the
  What's new picture use that state.

**Otherwise (no seed change).**

* Before each capture (both "before" and "after"), the capture script acknowledges the same five
  cases (open, On hold, owned by a seeded analyst) on the builder's own freshly seeded Demo through
  the Console's **Acknowledge** action, so both pictures hold the same five Investigating rows with
  an acknowledgement and the review compares like with like. The shared Demo is never written.
* The What's new picture is taken from that state, and its alt text says so ("Five open cases were
  acknowledged first; their rows show no bar.").
* The known limitation stays (section 12).

Either way the review's question 6 is asked of a queue at rest that holds rows with and without the
rail.

---

## 11. Tests

All Vitest unless said; no backend test changes except under 10.3's approved branch. Run under
`npm run test:strict` with zero stderr.

### 11.1 New files

`webui/src/soc/components/__tests__/fact-words.test.tsx`

* "OutcomeWord renders nothing while the outcome is pending"
* "OutcomeWord compact: the short label, the whole outcome in its title and read text, the actor
  glyph" (one case per source: analyst, analyst_policy, analyst_unrecorded, agent_auto, review)
* "OutcomeWord full uses the same actor glyph as the compact form"
* "the outcome never draws a severity glyph" (every source, both forms: the glyph is one of
  `UserCheck`, `Bot`, `HelpCircle`, never one of `SEMANTIC_ICON`'s severity glyphs)
* "OutcomeWord colours the words by the outcome axis and never draws a border or a fill"
* "OutcomeWord full: a person's outcome carries the Analyst tag, an automatic close names its verdict"
* "OutcomeWord's words element is a truncating block (the header's give-way contract)"
* "DispositionWord keeps the axis colour and its own glyph; none reads Undetermined, muted"
* "AiVerdictWord: label, words, confidence, no border; previous dims glyph and words"
* "AiVerdictWord with no verdict reads Not yet assessed, muted"
* "RiskFigure: band words at the ladder's edges (21, 22, 47, 48, 73, 74), clamped to 0 and 100"
* "RiskFigure rounds as the explainer does" (21.5 reads 22 Medium, 47.5 reads 48 High, 73.5 reads 74
  Critical, equal to `displayScore` and `displayBand`)
* "RiskFigure without a label, without the band word, with a band class, and with no score"
* "ConfidenceFigure reads 0 to 1 and 0 to 100 alike, takes a suffix, and says Confidence not
  recorded when there is none"
* "UrgencyWord agrees with UrgencyPill for every input in the table" (a table of created-at ages,
  risks, statuses and advisory bands)
* "each fact component forwards its ref and its props" (a Radix `TooltipTrigger asChild` around
  `ConfidenceFigure` renders with no console error)
* "renders an unknown disposition as plain text" and "never renders markup from a value"
* "the catalogue lists the six new entries and each module export resolves"

`webui/src/soc/components/__tests__/system-states.test.ts`

* "worker states follow the backend's order: failing, off, paused, running, stopped"
* "a worker that is enabled, not gated and not running is Stopped, never Not started"
* "a failing worker needs an attempt newer than its last success"
* "the worker words are the Health page's words" (`SYSTEM_WORKER_WORDS` equals `WORKER_STATE_WORDS`
  in `soc/health/copy.ts`)
* "the worker tones are the Health page's tones" (renders the exported Health `BackgroundGroup` with
  a fixture of six workers, one per state, and compares each row's `data-status-tone` with
  `SYSTEM_WORKER_TONES`; no edit to `soc/health/**`)
* "job, LLM Batch, proposal and tuning rule states keep their shipped words" (tables of section 4.2;
  the batch words equal `BATCH_STATE_META` labels)
* "only exceptions are coloured; Running is neutral in every vocabulary"

`webui/src/soc/pages/casedetail/__tests__/queue-rail.test.ts`

* "draws the rail for an open Critical or High case nobody has responded to"
* "no rail once a person acknowledged, responded or moved the case" (three records)
* "system, agent and analyst policy moves are not a response"
* "a case reopened after a person responded keeps no rail"
* "a held case (budget room, free slot) keeps its rail"
* "no rail for Medium, Low, Info, a closed or resolved case, or Event activity"
* "is presentation only: never mutates the case"
* "reads each case's history once" (2,000 generated cases, a counting proxy on `status_history`)
* "the seeded Demo's open queue draws the rail on the pinned rows" (reads
  `fixtures/demo-open-queue.json`, the seeded Demo's open cases reduced to the fields `queueRail` and
  its helpers read: `case_id`, `case_number`, `status`, `severity_band`, `risk_score`,
  `origin_role`, `verdict`, `decision_by`, `assignee`, `awaiting_reason`, `routing`,
  `acknowledged_at`, `first_response_at` and `status_history` with `to_status`, `by` and `at` only;
  no titles or entity values; written by `capture-facts.mjs --fixture` from a freshly seeded Demo
  and regenerated when the seed changes). It pins 15 rails of 18 open cases without the seed change,
  10 of 18 with it, and the case numbers of the rows without a rail

`webui/src/soc/pages/__tests__/CaseManager.rail.round21.test.tsx`

* "the rail shows on the unanswered Critical row; its name says awaiting a first response and its
  severity title says nobody has responded"
* "acknowledging the open case removes its rail when the row updates" (the queue's live update path
  with a mocked `case.changed` read)
* "the rail draws in CanvasText in forced colours" (the class; the capture confirms the rendering)
* "the page help explains the rail"

`webui/src/soc/pages/__tests__/Cases.facts.round21.test.tsx`

* "the Outcome column draws words, not chips, at the Status column's size"
* "a pending disposition keeps its axis colour and its note"
* "the optional Verdict, Risk, Confidence and Urgency columns draw words and figures"
* "the default columns keep the table's sum" (Outcome 9.75rem, Status 11.5rem, Severity 6.25rem;
  sum of default widths unchanged)

`webui/src/soc/pages/casedetail/__tests__/CaseHeaderMeta.facts.round21.test.tsx`

* "severity, risk and the AI verdict are words on the strip"
* "the risk reads Risk N and its band and still opens its explanation"
* "the previous verdict is muted while an AI run is under way"
* "the phone word has no border, takes the outcome's colour and the actor glyph"

`webui/src/soc/__tests__/Standup.facts.round21.test.tsx`

* "the attention row's risk reads as a figure with its band"
* "Limited data, Breached and the action item status are status dots"
* "the workload counts are foreground figures with muted nouns and no colour"

`webui/src/soc/pages/__tests__/Overview.latest-facts.round21.test.tsx`

* "the latest cases status reads CaseStatus words in a capped column"
* "an ended case shows its outcome with the actor glyph; an ended case whose outcome is pending keeps
  its muted short label"

`webui/src/soc/dashboard/__tests__/widgets.facts.round21.test.tsx`

* "Needs attention now reads the risk as a figure with its band"
* "Recent cases gives the verdict a 10rem column and truncating words with their title"

`webui/src/soc/components/__tests__/CaseHoverCard.facts.round21.test.tsx`

* "an automatic close reads its outcome words and labels the AI verdict"
* "a person's close without a classification reads Outcome not recorded"
* "risk and confidence show only when they are numbers"

`webui/src/soc/pages/__tests__/system-rows.round21.test.tsx`

* "Jobs: job status and LLM Batch state are status dots; the discount is text"
* "Jobs and Auto-tuning name a worker's state in Health's words and tones"
* "Auto-tuning: rule, change and recommendation states are status dots"
* "Approvals: confidence is a figure, the expiry a line, the decided status a dot; the tooltips open
  on hover and focus with no console error"
* "Inbox: severity is a word; an unknown severity stays as text; job status is a dot"

`webui/src/soc/__tests__/fact-grammar.guard.test.ts` (section 4.7)

`webui/src/soc/__tests__/gate-contrast.fact-words.round21.test.ts`

* "measures every fact word on the panel, the hovered and selected washes, the queue's hovered, open,
  selected and selected hovered rows, the canvas, the card and a popover, both themes"
* "measures the queue rail on the panel and the four queue row grounds, both themes"

`webui/src/soc/__tests__/gate-cvd.queue-rail.round21.test.ts`

* "the Critical and High rails stay at least 10 apart under every simulation, both themes"
* "a problem names its group's own floor"

Backend, only under 10.3's approved branch: `backend/tests/test_round21_demo_holds.py` ("the five
held cases record their owner's move, 2 to 12 minutes after creation, the same every seed", "no
other case's history changes", "Team activity holds a case.held row for each").

### 11.2 Changed files (assertions rewritten, never deleted)

Each rewrite rides in the commit of the surface it pins (UIG1-D14).

| File | Change | Commit |
|---|---|---|
| `soc/components/__tests__/SeverityWord.test.tsx` | add "a suffix joins the word, its colour and its title" | part 1 |
| `soc/__tests__/design-gates.test.ts` 92 to 104 | the `resolved` count includes `RAIL_SETS` | part 1 |
| `soc/__tests__/batch-api.test.ts` 42 to 43 | tones through `batchState` in place of `BATCH_STATE_META.variant` | part 3 (Jobs) |
| `soc/pages/__tests__/CaseManager.test.tsx` 590, 637, 651 | the rail is pinned by `queueRail`: the Critical fixture (Investigating, no recorded response) keeps it; the Medium fixture has no rail element; the Resolved fixture none | 4.4.6 |
| `soc/pages/casedetail/__tests__/CaseHeaderMeta.priority.test.tsx` | `META_OUTCOME.word` replaces `.badge` and `.wrapped`; the outcome tests keep their contract (words holder is `block min-w-0 truncate`, tag drops first, phone word) | 4.4.4 |
| `soc/pages/casedetail/__tests__/CaseHeaderMeta.giveway.test.tsx` | unchanged unless a class string it reads changed | 4.4.4 |
| `soc/pages/__tests__/CaseDetail.ai-run.test.tsx` 169 to 189 | `data-verdict-state="previous"` in place of `border-dashed` | 4.4.4 |
| `soc/pages/__tests__/CaseDetail.structure.test.tsx` 222 | unchanged item class; the risk text now ends in its band | 4.4.4 |
| `soc/pages/casedetail/__tests__/CaseTagsEditor.test.tsx` 158 | `/^Risk \d+ (Low\|Medium\|High\|Critical)$/` | 4.4.4 |
| `soc/pages/__tests__/CaseDetail.tabs.test.tsx` 258 | the header source reads `<OutcomeWord` | 4.4.4 |
| `soc/__tests__/Cases.polish.test.tsx` 178 to 270 | same test ids; no `Badge` classes on the outcome (`px-1.5 text-2xs` assertions become the words' `text-xs`) | 4.4.1 |
| `soc/components/__tests__/CaseHoverCard.provenance.test.tsx` 117 to 119 | same test ids; an automatic close now shows the outcome words | 4.4.2 |
| `soc/__tests__/overview.inventory.test.tsx` 507, 988 | the outcome wrapper keeps `latest-case-outcome`; the status reads `CaseStatus` words | 4.4.10 |
| `soc/components/__tests__/RuleSheet.test.tsx` 940 | text content unchanged ("AI verdictTrue positive") | 4.4.9 |
| `soc/__tests__/standup-report.test.tsx`, `pages/__tests__/BatchJobs.render.test.tsx`, `Inbox.render.test.tsx`, `Approvals.*.test.tsx`, Tuning tests, dashboard widget tests | any assertion on the old chip classes or worker words is rewritten to the new shape and words | the surface's commit |
| `soc/__tests__/bundle-first-paint.test.ts` | the additive case in section 9 | part 1 |
| `design-system/__tests__/design-system.test.tsx` | unchanged: it checks catalogue ids with `arrayContaining`, so additive entries pass | none |

### 11.3 Older server, older client

No wire change, so an older server serves this Console unchanged and this server serves an older
Console unchanged. A case without `acknowledged_at`, `first_response_at` or `status_history` (an older
record) reads as no response, as the SLA reading already does.

---

## 12. Docs and records handed to REC

* **`docs/development/ui-standard.md`**: a new subsection "Fact grammar (Round 21)" under "Tables,
  filters and lists" stating UIG1-D2 and UIG1-D3 (the actor glyph rule included); rewrite "Case
  status" (542 to 548: the outcome and AI verdict are glyph and words, not a filled badge and an
  outline chip), "Severity in rows" (551: record header meta strips use `SeverityWord` too), "Status
  and actions" (566: the worker, job, proposal and rule vocabularies, Running neutral), the queue rows
  paragraph (716 to 717: "The word carries severity. A left rail marks a Critical or High case
  nobody has responded to yet, by the SLA response rule; that fact is also in the row's accessible
  name, the severity word's title and the page help, so the rail is never the only place it is
  said"),
  "Case outcome" (796 to 797) and "Case header" (820 to 832: "the risk", "the AI verdict").
* **`docs/development/design-system.md`**: under SOC components, `OutcomeWord` (with `OutcomeGlyph`),
  `DispositionWord`, `AiVerdictWord`, `RiskFigure`, `ConfidenceFigure`, `UrgencyWord` and
  `system-states.ts`; the retired chips listed as deprecated for one release.
* **`webui/src/design-system/catalog.ts`**: entries `feedback.outcome-word`,
  `feedback.disposition-word`, `feedback.ai-verdict-word`, `feedback.risk-figure`,
  `feedback.confidence-figure`, `feedback.urgency-word` (module, export name, purpose, variants,
  accessibility in the existing style).
* **Help Center**:
  * `docs/analyst/case-manager.md`: the queue rows paragraph at 167 to 169 gains one sentence on the
    bar ("A coloured bar at a row's left edge marks a Critical or High case nobody has responded to
    yet; point at the severity word to read it."); 265: "the AI verdict is dimmed" for "the AI
    verdict chip is dimmed"; 464: "The header keeps the case's current values" without "as chips".
  * `docs/analyst/cases.md`: 41 to 61 "in the cell" for "in the badge"; 176 "Point at the **AI
    verdict**" for "Point at the **AI verdict** chip".
  * `docs/analyst/explainable-numbers.md`: 22 "the **Risk** in the case header" for "the **Risk**
    chip"; 24 and 211 "the **AI verdict**" for "the **AI verdict** chip".
  * `docs/USAGE.md` 601 (no change of words); 720 "The header keeps the current values" without "as
    chips".
  * `docs/concepts/deterministic-decisions.md` 58 and 167: "AI verdict" for "AI verdict chip".
  * `docs/operations/background-jobs.md` 312 to 318 (System workers): the Jobs page names each
    worker's state in the Health page's words (Running, Paused, Off, Failing, Stopped), and
    `baseline_producer` reads Running when learning is enabled outside Demo, in place of "reports
    ready/running".
* **Generated**: console map (`npm run gen:console-map`) and knowledge corpus
  (`scripts/build_app_knowledge.py`), regenerated after the copy changes; REC regenerates last.
* **CHANGELOG** `[Unreleased]`: "Case facts read as words: the outcome, the risk with its band and
  the AI verdict are a glyph and words on Cases, Standup, Case Manager, the Overview's latest cases,
  the dashboards and the case hover card, with no chips; chips are kept for labels and tags." "In the
  Case Manager queue the coloured bar at a row's edge now marks only a Critical or High case that
  nobody has responded to yet." "Jobs, Auto-tuning, Approvals and Inbox show states as a dot and
  words, and scheduler workers use the Health page's words." With the seed change, also: "In the
  Demo, the five open cases on hold record the analyst who put them on hold."
* **What's new highlight** (0.2.2): title "Calmer case facts"; text "Outcome, risk and the AI verdict
  now read as a glyph and words on Cases, Standup and Case Manager, and the bar at a Case Manager
  row's edge marks only a Critical or High case that nobody has responded to yet." Screenshots: the
  after pictures of Cases and Case Manager, both themes, from the state of 10.3; in the "Otherwise"
  branch the alt text says five open cases were acknowledged first.
* **Known limitations** (0.2.2):
  * With the seed change: "In the seeded Demo, ten open Critical and High cases show the bar in the
    Case Manager queue until someone acknowledges them; the five on hold show none."
  * Otherwise: "The seeded Demo records no human response on its open cases, so every open Critical
    and High row in the Case Manager queue shows the bar until someone acknowledges it."
  * If UIG2 does not convert it: "Entity investigation and the chat answer tables still show case
    facts as chips."
  * "A process started without background work shows Not started on Health and Stopped on Jobs and
    Auto-tuning for the same worker."
* **ROADMAP**: chat answer blocks onto the fact grammar (with the BLOCKS amendments); Entity
  investigation if left; whether an open case's AI-mapped disposition should read muted (critique
  item 4); the Cases table's 8px sideways scroll at 1440px with the navigation docked; without the
  seed change, a Demo seed that records the seeded analysts' holds (10.3); the Demo's three
  system-made Investigating moves; removing the deprecated chips after one release.
* **AGENTS.md** layout lines: `soc/components/fact-words.tsx` (the case fact words and figures) and
  `soc/components/system-states.ts` (one vocabulary for system rows) under the webui SOC components;
  the Round 21 summary bullet names the fact grammar and the rail rule (and, if approved, the Demo
  seed's five holds).
* **Journal entry** at the end of each part (format in AGENTS.md).

---

## 13. Files

### 13.1 Owned (created or edited)

New: `webui/src/soc/components/fact-words.tsx`, `webui/src/soc/components/system-states.ts`, the
test files in 11.1 and their fixture `webui/src/soc/pages/casedetail/__tests__/fixtures/demo-open-queue.json`,
`docs/research/2026-12-round21/uig1/capture-facts.mjs`.

Edited: `soc/components/badges.tsx` (export `caseUrgency` and `verdictIconKey`, `@deprecated` on the
retired chips), `soc/components/SeverityWord.tsx`, `soc/components/CaseHoverCard.tsx`,
`soc/components/RuleSheet.tsx` (904 only), `soc/pages/Cases.tsx` (fact columns, their widths and the
1439 comment), `soc/pages/Standup.tsx`, `soc/pages/CaseManager.tsx` (QueueRow, rail, help,
comments), `soc/pages/casedetail/queue.ts`, `soc/pages/casedetail/CaseHeaderMeta.tsx`,
`soc/pages/casedetail/FactsRail.tsx` (524 only), `soc/pages/casedetail/WhyPanel.tsx` (193 to 197
only), `soc/pages/Overview.tsx` (Latest cases only), `soc/dashboard/widgets/shift.tsx`,
`soc/dashboard/widgets/tables.tsx`, `soc/pages/BatchJobs.tsx`, `soc/Batch.api.ts`
(`BATCH_STATE_META.variant` removed), `soc/pages/Tuning.tsx`, `soc/pages/Approvals.tsx`,
`soc/pages/Inbox.tsx` (192 to 203 only), `webui/scripts/gate-contrast.mjs`,
`webui/scripts/gate-cvd.mjs` (and their `.d.mts`), `webui/src/design-system/catalog.ts` (additive),
`soc/__tests__/bundle-first-paint.test.ts` (one additive case), `soc/__tests__/design-gates.test.ts`,
the tests in 11.2, the docs in 12. Only under 10.3's approved branch:
`backend/app/engine/demo_generator.py` (the On hold rule) and the backend tests it names.

### 13.2 Read only

`soc/components/outcome.ts`, `palette.ts`, `semantic-labels.ts`, `ProvenanceTag.tsx`,
`design-system/status-dot.tsx`, `soc/pages/casedetail/caseFacts.ts`, `lib/case-members.ts`,
`lib/explain/rounding.ts`, `soc/health/copy.ts`, `soc/health/groups/BackgroundGroup.tsx`,
`lib/types.ts`, every backend file (except 10.3's).

### 13.3 Merge position, neighbours and shared files

Wave 2, after UIL (plan 5.4: "SRC part 2, KGD part 2, UIG1, UIG2, RBS parts 2 to 4, TOUR part 1").
UIG1 rebases on the merged tree and finds each site by symbol. Its hunks in a shared file are the
fact cells, the rail and the lines named in 13.1 only.

| File | Others, in merge order | UIG1's hunks |
|---|---|---|
| `soc/pages/CaseManager.tsx` | UIL before (loaders); TOUR part 2 after (`data-tour` anchors, the help tip footer beside `CASE_MANAGER_HELP`) | QueueRow outcome node, rail, accessible name, severity title, the help sentence, two comments |
| `soc/pages/casedetail/CaseHeaderMeta.tsx` | UIL before if it touches it; TOUR part 2 after (`cm.meta` anchor on the root) | the severity, outcome, risk and verdict items, `META_OUTCOME`, `RISK_TONE`, the top comment |
| `soc/pages/Cases.tsx` | UIL before (loaders) | the fact columns, their widths and the 1439 comment |
| `soc/pages/Standup.tsx` | UIL before | the five sites of 4.4.3 |
| `soc/pages/Overview.tsx` | UIL before; UIG2 after (phone strip strings and `PHONE_KPI_COUNT`) | Latest cases' right-hand column and `latestCaseStatus` |
| `soc/pages/Inbox.tsx` | UIL before; UIG2 after (header action slot) | the fact cells at 192 to 203 |
| `soc/components/RuleSheet.tsx` | UIG2 after (one `phoneCollapse={false}` prop) | line 904 |
| `soc/pages/Tuning.tsx`, `soc/pages/BatchJobs.tsx` | UIL before | the state cells of 4.6 |
| `webui/src/design-system/catalog.ts` | UIL (wave 1) and SRC part 2 (before UIG1 in wave 2) | six additive entries |
| `soc/__tests__/bundle-first-paint.test.ts` | UIL and KGD part 2 before; TOUR part 2 after | one additive case |
| `webui/scripts/gate-contrast.mjs`, `gate-cvd.mjs` (and `.d.mts`), `soc/__tests__/design-gates.test.ts` | no other package this round | additive |
| `soc/pages/Investigate.tsx` | UIG2 owns it | not edited (section 15) |
| `webui/src/design-system/status-dot.tsx` | read only by UIG1 and UIG2 | not edited |
| `backend/app/engine/demo_generator.py` | no other editor this round (RBS reads one map) | only under 10.3's approved branch |

---

## 14. Build parts

Each part ends with the full gates of plan 5.10 that apply, a hand-off note
(`HANDOFF-part<N>.md` beside this spec) and a Journal entry. Backend gates run and are expected
unchanged (no backend file changes, except part 2a if approved): `pytest -q` with the count, ruff
fatal clean, the `verdict-stability` lane. Console gates: `npm run build` (stamped entry recorded),
`npm run test:strict` (zero stderr), `npm run lint` (0 and 0), `npm run gates` (the design gates
with the additions in 4.8), `npm run check:types`, `npm run docs:check`, `scripts/check_docs.py`,
`scripts/build_app_knowledge.py --check`, `scripts/check_version.py`, `scripts/build_release_notes.py
--check`, the CI contract check, axe and the reduced-motion check on the touched pages in both
themes, and the smoothness measurement of section 9 for Case Manager.

**Part 1: the vocabulary (no page changes).** `fact-words.tsx`, `system-states.ts`, `queueRail`,
`SeverityWord.suffix`, `caseUrgency` and `verdictIconKey` exports, the deprecation marks, the gate
additions with `design-gates.test.ts`, the guard (its allowance equal to the rebased tree's counts,
so it passes before part 2), the bundle case, the catalogue entries, and the tests in 11.1 that do
not render pages. Gate: everything green; the stamped entry equal to the base tree's.

**Part 2a (only if the orchestrator approves the seed change, 10.3).** One backend commit: the On
hold rule in `demo_generator.py`, `test_round21_demo_holds.py`, the re-pinned backend tests with
their reasons. Gate: the backend gates and the Demo determinism tests; the hand-off lists every pin
that moved.

**Part 2: the case surfaces.** One commit per subsection: 4.4.1 Cases, 4.4.2 hover card, 4.4.3
Standup, 4.4.4 header strip, 4.4.5 queue outcome, 4.4.6 queue rail, 4.4.7 inspector, 4.4.8 Why
panel, 4.4.9 rule sheet, 4.4.10 Overview, 4.4.11 dashboard widgets. Each commit carries its own
guard allowance change (the table of 4.7), its own new test file of 11.1 and its own rewrites of
11.2, so `git revert` of one commit restores that surface's chip, allowance and tests together and
the suite stays green. Then the demo fixture (`capture-facts.mjs --fixture`, in the queue rail
commit), the capture (10.1) in the state of 10.3, and the review (10.2); any reverted surface is
recorded. Gate: as part 1, plus the header strip measurement (section 9) and axe on Cases, Standup,
Case Manager, Overview and Dashboards.

**Part 3: system rows and records.** Jobs (with `Batch.api.ts` and `batch-api.test.ts`),
Auto-tuning, Approvals, Inbox (4.6), one commit each, with `system-rows.round21.test.tsx`; the docs
in section 12; the console map and knowledge corpus regenerated; the as-built note with the measured
entry, chunk sizes, widths, the header strip measurement, the smoothness figures, the capture's audit
counts and the review's outcome. Gate: the full list, axe on Jobs, Auto-tuning, Approvals and Inbox.

---

## 15. Open items for the orchestrator

1. **Demo seed (10.3).** Decide before part 2's capture: approve (UIG1 part 2a, the five On hold
   cases record their owner's move; recommended) or not (five cases acknowledged on the builder's own
   Demo before both captures). Record the decision in the Journal; if approved, add
   `backend/app/engine/demo_generator.py` to the plan's 5.3 table for this round.
2. **UIG2 and Entity investigation.** UIG2 owns `pages/Investigate.tsx`; converting its
   `VerdictBadge` (2), `RiskBadge` (2) and `ConfidenceBadge` (1) to `AiVerdictWord labelled={false}`,
   `RiskFigure` and `ConfidenceFigure` and deleting the guard entry is a one-line request to UIG2's
   spec, available once this package merges.
3. **UIG2's ownership note.** UIG2's SPEC 4.2 says UIG1 owns `design-system/status-dot.tsx`; UIG1
   reads it and does not edit it.
4. **Plan 5.3 table.** Add `webui/scripts/gate-contrast.mjs`, `gate-cvd.mjs` (with `.d.mts`) and
   `soc/__tests__/design-gates.test.ts` (UIG1 only), `design-system/catalog.ts` (UIL, SRC part 2,
   UIG1, in that order), and UIG1 to the `bundle-first-paint.test.ts` row (after KGD part 2, before
   TOUR part 2).

---

## 16. Critique resolutions

1. Accepted. The seed is now a decision before part 2's capture with both branches written in 10.3
   (approved: owner UIG1 part 2a, the five owned On hold cases by rule, the exact change, every figure
   and pin that moves, new backend tests; otherwise: the same five acknowledged on the builder's own
   Demo before both captures, the What's new alt text says so, the limitation stays), section 6, 12,
   14 and 15 follow both branches, and the review asks question 6 of a mixed queue at rest.
2. Accepted. `OutcomeWord` uses the actor glyph (`UserCheck`, `Bot`, `HelpCircle`) in every form
   through one `OutcomeGlyph`, shared with the header's phone word; UIG1-D3 compares all five axes,
   a test asserts the outcome never draws a severity glyph, and review question 1 reads a closed
   Critical True positive and a fixture closed High Suspicious case.
3. Accepted. Widths re-measured in the Console font (UIG1-D16, 4.4.1, 4.4.10, 4.4.11): Recent cases
   Verdict 10rem with truncating words and a title; Cases Verdict 11rem and Risk 7rem; Outcome
   9.75rem with 7.9px of slack (a full 8px would cut a Demo owner's name, "Medium" or the Needs human
   status in another default column), paid for by Status 11.5rem and Severity 6.25rem so the default
   sum and the measured 1440px picture (an 8px sideways scroll that predates this package, section
   2) are unchanged; every fact word truncates with its title rather than overflow; the Overview
   column capped at 7.75rem with stated title floors (UIG1-D17); the header measured at 1440px with
   a Critical-band fixture and a fallback rule (UIG1-D13); Overview and both widgets in the capture.
4. Accepted, first option. UIG1-D4 now keeps the axis colour on the pending words (the chip's border
   and fill go, nothing else), so nothing is muted beyond D11; section 6 states the Demo counts;
   muting AI-mapped values is a ROADMAP question.
5. Accepted. The Console always says Stopped in `map_worker`'s last branch (the payload cannot carry
   `background_started()`, and `scheduler_runtime_running` is always false there), stated in
   UIG1-D12 with the one divergent case recorded; tones copied and pinned against a rendered Health
   row; Running is neutral in every vocabulary; batch words come from `BATCH_STATE_META`, whose
   unused `variant` is removed with its test rewritten.
6. Accepted. The hover card's new words are in section 8, and `RiskFigure` and `ConfidenceFigure`
   render only when the value is a number (4.4.2), with a test.
7. Accepted. An ended case whose outcome is pending keeps its plain muted short label on the
   Overview (4.4.10), with a test.
8. Accepted. Each part 2 surface commit carries its own guard allowance change and test rewrites
   (4.7 table, 11.2 commit column, UIG1-D14, section 14).
9. Accepted. `design-gates.test.ts` counts `RAIL_SETS`, `checkGroup` takes a per-group floor that
   each problem carries and the failure line prints, and `gate-cvd.d.mts` is updated (4.8).
10. Accepted. The guard walks all of `webui/src` (product files), blanks comments and strings with
    its own copy of UIL's lexer (UIL's file untouched), blanks imports, and counts bare references
    as well as JSX openings (4.7).
11. Accepted, second option. Every fact component is a forwardRef component spreading its props
    (4.1), so the Approvals trigger takes `ConfidenceFigure` directly; `RiskFigure` uses
    `displayScore` and `displayBand`, tested at 21.5, 47.5 and 73.5.
12. Accepted. `badges.tsx` exports `verdictIconKey` beside `caseUrgency` (4.1.6).
13. Accepted. `cases.md` 176 and `background-jobs.md` 312 to 318 are in section 12, together with
    `explainable-numbers.md` 22, 24 and 211 and `USAGE.md` 720, found while checking.
14. Accepted. Section 13.3 lists every shared file with the other packages and the merge order
    (Cases.tsx is not shared with UIG2, whose file list does not name it; RuleSheet.tsx is, for one
    prop), limits UIG1's hunks, and section 15 asks for the 5.3 table additions and corrects UIG2's
    status-dot note.
15. Accepted in part. The gate now measures every fact word on the queue's hovered, open, selected
    and selected hovered grounds (lowest 4.88) and the rail on the same grounds (4.8). The class is
    kept as `forced-colors:bg-[CanvasText]`: Tailwind 3.4.19 as pinned compiles it to
    `background-color: CanvasText` (checked for this revision) and the Console already uses it eight
    times; one forced-colours capture of the queue is added to 10.1 in place of a built-CSS
    assertion.
16. Accepted. `queue-rail.test.ts` adds a case reopened after a response, agent and analyst policy
    moves, held cases keeping the rail, a single history walk, and a Demo determinism case over a
    captured fixture of the seeded Demo's open queue that pins the rail count for either branch.
17. Accepted. The Standup workload counts are foreground figures with muted nouns and no colour
    (UIG1-D2, 4.4.3), and review question 5 asks whether the band word is read as severity, with
    the agreed fallback of dropping it on Standup rows and the hover card (UIG1-D5).
18. Accepted in part. "Confidence not recorded" replaces "No confidence"; section 9 names the Round 19
    smoothness script's Case Manager scale measures with the last recorded figures and a 5ms bound;
    the rail's fact is added to the severity word's hover title and the standard's sentence is
    rewritten. A visible word on the meta line is rejected: that line is a fixed 20px line already
    full, and the standard keeps a secondary fact in the row's accessible name (UIG1-D9).

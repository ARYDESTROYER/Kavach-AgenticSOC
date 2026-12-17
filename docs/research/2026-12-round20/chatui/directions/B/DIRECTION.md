# Direction B: Analyst workbench

The conversation stays centred on the 48rem column that direction A defines, and a slim,
collapsible **context rail** on the right shows what the selected answer stands on: the time
window, the sources read and their record kinds, the entities named, the events shown or cases
cited, and the cost and tokens. Answers read as **findings**: a basis line (what the agent did),
a lead (the first paragraph, set larger), then an **Evidence** section whose blocks carry
**provenance marks** (Measured, Computed, Stated by the model, with the lookup that produced
them). Trust and scanning speed first, still calm: no new colour, no new token, no new
dependency, nothing the backend does not already send.

Mockup: `chat-mockup.html` (standalone, started from `../../mockup/chat-mockup.html`; views
`?view=start|answer|running|logs|brief&theme=light|dark&device=desktop|phone`, plus `&ctx=closed`
for the rail closed and `&sheet=context` for the phone's context Sheet). Render with
`PLAYWRIGHT_MODULE=/opt/node-tools node render-mockup.mjs <out-dir> [name-filter]`.

| File | What it shows |
|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | Hero start after New chat: one left text edge on the centred column, greeting, catch-up line, composer with Read-only and Scope chips (focus frame), trust line, "Suggested questions" with four cards that name their family, category pills; history rail docked with Pinned and day groups |
| `03-answer-desktop-light.webp`, `04-answer-desktop-dark.webp` | A finished answer with the rail open: basis line, lead, body, Evidence (1 chart) with its "Computed, step 1" mark, the action row, follow-ups; rail: window in the operator time zone, the lookup and its basis, cost and tokens; history folded to its strip |
| `05-running-desktop-light.webp`, `06-running-desktop-dark.webp` | A running turn: the live run log with the progress of the second read and Stop; the rail "Updating": window, sources read per lookup (6 of 6 answered, 3 of 6 read with "Records: Alerts"), the entity searched, cost so far |
| `07-logs-desktop-light.webp`, `08-logs-desktop-dark.webp` | The entity log answer, scrolled to its evidence: lead with the counts by kind, the entity block and the "Matching events" table with the Kind cell and an All, Alerts, Events filter over the rows shown; rail: the window with the span the IP was seen, sources read (records read: All kinds, exact), record kinds in the rows shown, entities, events shown, cost |
| `09-brief-desktop-light.webp`, `10-brief-desktop-dark.webp` | A long shift brief: lead, prose headings, the Brief as a document marked "Written by the model" while its Summary and Open work sections are marked "Computed, step 1"; rail: window, two lookups, entities, cited cases |
| `11-start-phone-light.webp` | Docked start at 390 x 844: left-aligned head, three cards, pills under the right-edge fade, composer and trust line at the thumb |
| `12-answer-phone-dark.webp` | The answer on a phone: lead, Evidence, the provenance mark as an icon (the ProvenanceTag icon variant), Context in the action row |
| `13-logs-phone-light.webp` | The record table on a phone: kind filter, Time, Kind, Destination IP, Context in the action row |
| `14-answer-closed-desktop-light.webp` | The rail closed: history docked, toolbar "Context ]", the action row's context summary ("1 lookup · $0.03 · simulated") that opens the rail |
| `15-logs-context-phone-light.webp`, `16-logs-context-phone-dark.webp` | The context on a phone: a right Sheet, the mirror of the History Sheet |

---

## 1. Principles

1. **Say where every figure comes from, beside the figure.** A block's provenance is today the
   first line of its ⋯ menu (`PROVENANCE_LINE` in `blocks/BlockCard.tsx`); B puts it on the
   block's title row as a data token with the lookup that made it ("Measured · step 2"), in the
   Round 7 `ProvenanceTag` hues (a lookup's measurement on the info tint, code on the neutral wash,
   the model on the primary tint). A model-written block cannot pass for a measured one.
2. **The answer first, the evidence second, the basis always one glance away.** The first
   paragraph is the lead (the chat prompt already says "Lead with the direct answer, then the
   evidence", `backend/app/agents/prompts.py:983`); the blocks sit under a quiet "Evidence" label;
   the rail answers "on what?" without opening a menu.
3. **One rail per side, one job per rail.** Left: where you have been (history). Right: what this
   answer stands on (context). They share the width honestly: when both cannot keep a 720 px
   conversation, the history folds to its 48 px strip, the precedent the report panel already
   set ("History collapsed to make room for the report", `useChatGeometry.ts`).
4. **Derive, never invent.** Every rail item is a field the Console already receives
   (section 4). Anything computed in the browser says so in its own label ("in the 5 rows
   shown"). Counts the Console does not receive are not drawn.
5. **Alerts and event logs are told apart everywhere a record appears**: the Kind cell (LOGS's
   word with its glyph), a filter over the rows shown, the read's kind ("Records: Alerts") on the
   lookup and in the rail, and the counts by kind in the lead, which LOGS gives the model.
6. **Calm by subtraction.** No new colour, no borders on tokens, one hairline between rail
   sections, the same 16 px text edge and 8 px rhythm as the conversation. Empty sections are
   not drawn (a case count has no entities, so the rail shows none).
7. **Same family.** Console tokens, Inter and JetBrains Mono, the Panel surface, the shell, the
   nav rail and the top bar are untouched; the rail reads like Case Manager's case facts
   inspector (`]`), which the operator already uses.

## 2. What changes

### 2.1 Versus today (`../../before/`)

| Today | Direction B |
|---|---|
| A left reading column and a question bubble 870 px away (before/03) | One centred 48rem column, the question's edge on the column (A's D2, kept) |
| The run log above the answer while running, then folded into the meta row below it | The basis line opens every answer and keeps its place (A's D5, kept) |
| Provenance hidden in each block's ⋯ menu | A provenance mark on every evidence block's title row, with its lookup |
| Sources and cost in a small meta row; tokens in a popover; window only in captions | A context rail: window (with the span an entity was seen), sources read with the read's record kind, record kinds in the rows shown, entities, events shown or cases cited, cost, tokens and model |
| Answer prose one size throughout | A lead paragraph at 18/28, then 16/26 body (A's sizes for body, kept) |
| Bordered block cards, a 13 px hang | Panel blocks on the column, under an "Evidence" label naming what they are ("1 entity, 1 table") |
| Kind not shown (LOGS adds it this round) | Kind cell as a data token with its glyph, plus an All, Alerts, Events filter over the rows shown |
| Start: a bottom-anchored stack under two thirds of empty canvas | A hero on one left text edge; cards name their family ("New cases", "Needs a person") above the question |
| Wrapping follow-up chips | One follow-up list (A's D9, kept) |

### 2.2 Versus direction A (`../../mockup/`, SPEC D1 to D29)

B builds on A's foundation and keeps its decisions: the 48rem column with the 16 px text inset
(D2), the reading sizes and `CHAT_FIELD_TEXT` (D4), the process line as the answer's first line
(D5), Panel blocks (D6), no first-load layout shift (D8), the one follow-up list (D9), the composer
and its measured focus frame (D10), the quiet toolbar (D11), the calmer history rail (D12), the
assistant mark (D13), one step inspector host (D14), the notice look (D15), the trust line (D16),
CSS-only motion (D17), the record-kind slot on LOGS's contract (D18), the hunt slots (D19), the
Case Manager embed at its own measure (D20) and the three token styles (D29). What B changes:

| Area | Direction A | Direction B |
|---|---|---|
| Context | Sources behind "Sources n", cost in the action row, tokens in a popover | The context rail (desktop, docked from a 1280 px window when 720 px of conversation remain), the same content as a right Sheet on a phone or narrow window; the action row's context summary opens it |
| Answer anatomy | Process line, prose, blocks | Basis line, **lead**, body, **Evidence** label, blocks with **provenance marks** |
| Provenance | ⋯ menu only (as today) | On the title row: "Measured · step 2", "Computed · step 1", "Stated by the model"; a Brief is "Written by the model" while each code-built section keeps its own mark |
| Log tables | Kind cell token | Kind cell token **and** an All, Alerts, Events segmented filter over the rows shown, plus "Open in Logs" on the tools row (the block's existing `open_in`) |
| Action row | Lead: Sources n · cost; actions right | Actions first on the text edge (Copy, rating, ⋯, In report); the context summary last, only while the rail is closed |
| Wide blocks | Break out to the data lane whenever it is wider than the column | Break out only when the lane is at least 8rem wider than the column, so two stacked blocks never sit 8 px apart (at 1440 px with the rail open the lane is 784 px and blocks take the column) |
| Start | Centred hero, cards with icon and question | The same hero on one **left** text edge (mark and greeting on one line), a visible "Suggested questions" label with the starters' "Updated 09:41", cards that show the family label (`ChatStarter.label`) above the question |
| Phone | Narrow action row rule | The same rule; the provenance mark becomes the icon variant; Context is the action row's last button and opens a right Sheet |

## 3. Anatomy and behaviour

### 3.1 Zones and geometry (desktop)

```
nav | history 264 (or strip 48) | conversation (centred 48rem column) | context 320
```

- **Rail**: 320 px plus a 1 px hairline, `bg-surface` (the history rail's surface), a 48 px
  header aligned with the toolbar ("Context" `text-base font-semibold`, then "Newest answer" or
  "Answer 2 of 4 · 09:41" `text-xs` muted, the close button `PanelRightClose`), a scrolling body
  of sections, and a pinned footer for cost and tokens. Sections: `px-4 py-4`, one hairline
  between them, a 16 px label row (`text-xs font-medium` muted, the qualifier right-aligned and
  regular), content 8 px under it.
- **Docking rule**: the rail docks when the conversation keeps at least 720 px with history as
  its strip; history stays docked as well when 720 px remain with both (1440 px window with the
  nav collapsed: 790 px; 1920 px: both docked at any nav width). With the nav expanded at 1440 px
  the history folds to its strip (830 px conversation, the screenshots). The rail never docks
  below a 1280 px window, nor when 720 px cannot remain (with the nav expanded it docks from
  1330 px); there `]` opens it as a right Sheet (`SideSheet` kind `inspector`). The fold is announced in the report panel's words: "History
  collapsed to make room for the context"; closing the rail restores history unless the analyst
  collapsed it.
- **Default and memory**: the rail opens with the first answer of a conversation when the
  viewer's stored preference is open (default open), and the choice is remembered per viewer as a
  layout preference beside `soc.chat.lane` (layout only, like the start hint of A's D8). The start
  screen never shows it. The arrangement is read before first paint, so a restored conversation
  paints with the rail already in place.
- **The report panel** shares the right side: opening Report closes the rail (and restores it
  when the report closes); `]` while the report is open swaps them. The step inspector (A's
  `InspectorHost`) overlays the rail unchanged.
- **Which answer**: the rail follows the newest answer. Activating an answer's basis line or any
  of its provenance marks pins the rail to that answer; its header then reads "Answer 2 of 4 ·
  09:41" with "Back to newest". A running answer shows "Updating" with the small loading glyph.

### 3.2 The rail's sections (each drawn only when the answer has data for it)

| Section | Content | Source of every value (no new field) |
|---|---|---|
| Window | Qualifier "last 7 days"; the absolute range ("9 Dec 07:26" to "16 Dec 07:26 UTC"); for an entity, a 6 px track with the span it was seen and the sentence "The IP was seen 15 Dec 02:23 to 05:25 UTC"; for calendar buckets, "Days are counted in UTC, the operator time zone." | `ChatStep.params` Window, block `as_of` and caption, `EntityBlock.first_seen/last_seen`, `ChatContextInfo.timezone` |
| Sources read (log answers) | Qualifier "6 of 6 answered"; per source with records: name, count, the read's kind ("Records: All kinds" or "Records: Alerts"), basis ("exact"); the rest folded as "5 more answered with no match" | `ChatStep.sources`, `coverage`, `basis`, `params` (record kind once LOGS lists it in `display_keys`, A's request 1), `QueryBlock.source_name/hits` |
| Lookups (case and product answers) | Each lookup: label, duration, its parameters and basis as data tokens | `ChatStep.label`, `duration_ms`, `params`, `basis` |
| Record kinds | Alert, Event, Undeclared with a neutral bar and a count, qualifier "in the 5 rows shown" | Counted in the browser over the Kind cells (`TableBlock` column `record_kind`, LOGS's words) |
| Entities | The entity value (mono), its kind word, how it matched ("Destination 6 · Source 5 · Client 2 · Related only 1"); "Also in the rows shown" as mono tokens with row counts; for a brief, the users, hosts and addresses in its entity columns with their kind word | `EntityBlock.entity`, `facts`; `TableBlock` columns of type `entity` and `case` |
| Events shown | The newest three rows that carry an event reference: time, Kind token, rule or event name; "Show all 5 in the table" moves focus to the table; a row opens the one EventSheet (View event) | `TableBlock.event_refs`, its cells |
| Cited cases (and Help Center, ATT&CK, knowledge) | Case number as a link, its status and risk; the other citation kinds as `SourcesDisclosure` lists them today; an answer's `[C1]` marker scrolls to its entry here when the rail is open | `ChatCitation` (`case_number`, `title`, `kind`, `doc`, `technique`) |
| Cost and tokens (footer) | "$0.004 · 4.7k tokens (4.1k in, 612 out)", "2 lookups, answered in 1.4 s · gpt-5.6-luna", qualifier "simulated, nothing billed" in Demo, "so far" while running; money only with `cost:view` as today | `TurnUsage` (`cost`, `input_tokens`, `output_tokens`, `latency_ms`, `model`, `simulated`, `estimated`) |

Not drawn, because the Console does not receive it: exact counts by kind per source. LOGS
computes them for the model (`record_kinds` per source entry, `logs/SPEC.md:1068-1072`); request
**R-B1** to LOGS: add `record_kinds` and `record_kinds_basis` to the step's display data (code-built
integers and an enum, no untrusted text). With it the Sources rows gain "2 alerts · 10 event logs,
exact"; without it the rail shows the row tally only, labelled as such.

### 3.3 The answer

```
[mark] Investigated an entity, searched logs   2 lookups · 1.4 s  v      basis line (A's D5)
12 records hold 198.51.100.77 in the last 7 days: 3 alerts ...           lead, text-xl leading-7 font-medium
It appears mostly as a destination, from appsrv02 on port 443.          body, text-lg leading-relaxed
Evidence  1 entity, 1 table                                             text-xs label, the text edge
+-- panel: 198.51.100.77 [IP address]          [Measured · step 1] ... -+
+-- panel: Matching events                     [Measured · step 2] ... -+
|   [All 5 | Alerts 2 | Events 3]                       Open in Logs ->  |
|   Time (UTC)  Kind [Alert] ...                                         |
[copy] [up] [down] [...]                       [context summary, rail closed]
Follow-ups ...
```

- **Lead**: the first Markdown paragraph of the answer, when it is a paragraph of at most 280
  characters, renders at `text-xl` with a 28 px line (18/28, weight 500, bold runs 650); otherwise
  the answer starts with body prose. Deterministic, in the renderer; no prompt change.
- **Evidence label**: `text-xs font-medium` muted, "Evidence", then what the blocks are, from
  their types ("1 chart", "1 entity, 1 table", "1 brief"), 20 px above the first block and 8 px
  under it. Not drawn for an answer without blocks.
- **Provenance mark**: the data token (A's D29) with a 12 px glyph: `Database` "Measured"
  (source), `Binary` "Computed" (code), `Bot` "Stated by the model" (ai); then muted "· step n"
  from `block.from_step` when present. Its accessible name and tooltip are the existing full
  sentence ("Measured by a lookup"); activating it expands the run log at that step. On the title
  row's end before ⋯. Below a 30rem block it becomes the icon variant (`role="img"`, the same
  name). A `report` block (always `ai`, `AI_AUTHORED_TYPES`) is marked "Written by the model" and
  each of its sections keeps the mark of its own leaf.
- **Kind filter**: a `SegmentedControl` `size="sm"` (`h-8`, `rounded-md`, the Console's own),
  "All 5", "Alerts 2", "Events 3" (and "Undeclared n" when present), shown only when the table has
  a `record_kind` column holding at least two kinds. It hides rows on screen only; exports, Add to
  report and copy keep every row. Counts are over the rows shown; the caption already says "Newest
  5 of 12".
- **Action row**: Copy, rating pair, ⋯ and "In report" on the text edge; while the rail is closed
  (or on a phone), the last item is the context summary (`PanelRight` 14 px: "6 sources · $0.004 ·
  simulated", on a phone "Context"), which opens the rail or the Sheet. The rule that older answers
  reveal their row on hover or focus is kept.

### 3.4 Start, running, phone

- **Start (hero)**: the head on the column's text edge: the 36 px mark and the greeting (24/30) on
  one line, the catch-up line under it with two lines reserved (A's D8 (b)); the composer 12 px
  under the reserved slot; the trust line 8 px under the composer on the text edge; "Suggested
  questions" with the starters' as-of time ("Updated 09:41") 32 px under; four 112 px cards (family
  icon and `label` at 12 px, the question at 14 px medium clamped to two lines, the reason with its
  urgency dot at the foot); pills on the text edge. The docked start (phones, short screens,
  arrivals) is A's D22 with the same left edge.
- **Running**: the basis line in its running form with the live run log under it (A's 5.3); the
  rail header says "Updating"; Sources read shows each read lookup with "6 of 6 answered" or "3 of 6
  read" and its progress bar (`ChatStep.progress`); the footer says "so far". No skeleton prose.
- **Phone**: no rail; the context is a right Sheet (the mirror of the History Sheet, `bg-card`,
  the shared `modalOverlay` scrim) opened from the action row's Context; the provenance mark is the
  icon variant; the Kind filter keeps its three segments; every field stays at 16 px.

### 3.5 Keyboard, screen readers, motion

- `]` toggles the rail when focus is not in a text field (Case Manager's inspector key), listed in
  the shortcut sheet; the toolbar's "Context" button and the rail's close button carry
  `aria-keyshortcuts="]"`. Closing returns focus to the opener; opening moves focus to the rail
  heading only when opened by key.
- The rail is a `complementary` landmark named "Answer context"; each section is an `h3` drawn at
  the label size; lists are lists; the record-kind bars are `aria-hidden` beside their text
  counts. Updates while running are silent: the shell announcer stays chat's only live region (A's
  D15).
- Focus order: toolbar, transcript, dock, then the rail; the kind filter is one tab stop with arrow
  keys (Radix RadioGroup).
- Motion: the rail's open and close is a 200 ms width transition on `--motion-ui` only when the
  analyst presses `]` or the button; nothing under reduced motion. The first-answer fold of
  history happens in answer to Send (like A's glide), so it is not layout shift.

## 4. Component list and the files each would restyle

| Component | Files (under `webui/src/soc/chat/` unless noted) | Change |
|---|---|---|
| Workspace zones and docking | `workspace/ChatWorkspace.tsx`, `workspace/useChatGeometry.ts` | A third zone; the 720 px docking rule; the fold and restore; the report panel swap |
| Context rail (new) | `workspace/ContextRail.tsx`, `workspace/context-model.ts` (pure: `ChatResponse` to sections, every derivation tested), the phone host through `ui/side-sheet.tsx` / `ui/sheet.tsx` as they are | New, in the chat route chunk |
| Toolbar | `workspace/ThreadToolbar.tsx` | "Context" button with the `]` hint while the rail is closed |
| History strip | `workspace/HistoryRail.tsx` (`HistoryStrip`) | Unchanged look; used more often |
| Basis line, lead, Evidence label | `message/Message.tsx`, `message/RunLog.tsx` (`RunLogHeader`), `ChatMarkdown.tsx` (lead rule) | Order and type only |
| Provenance mark (new) | `blocks/ProvenanceMark.tsx`, used by `blocks/BlockCard.tsx` (title row; `PROVENANCE_LINE` stays the word source), `blocks/renderers/ReportView.tsx` (per section) | New small component |
| Kind cell and filter | `blocks/renderers/TableView.tsx` (+ `blocks/renderers/KindFilter.tsx`, new, wrapping `soc/components/SegmentedControl.tsx`) | The filter over rows shown; cell per A's D18 |
| Entity, KPI, chart, report frames | `blocks/renderers/EntityView.tsx`, `KpiGroupView.tsx`, `charts/ChartShell.tsx`, `ReportView.tsx` | A's Panel restyle plus the mark |
| Action row | `message/MetaRow.tsx`, `message/UsageCard.tsx` (details move into the rail footer; the popover stays where the rail cannot show) | Reordered; context summary |
| Sources and citations | `message/SourcesDisclosure.tsx` | Its entries render inside the rail's Cited section; kept as the disclosure in the Case Manager embed |
| Start | `starters/StartScreen.tsx`, `starters/StarterCard.tsx`, `starters/CatchUpLine.tsx`, `starters/CategoryPills.tsx` | Left text edge, family label, visible list label |
| Composer | `composer/Composer.tsx`, `composer/chip.ts` | A's D10, unchanged by B |
| Follow-ups, notices, question | `message/FollowUps.tsx`, `message/ZeroResultChips.tsx`, `message/NoticeCallout.tsx`, `message/UserTurn.tsx`, `message/lane.ts` | A's D9, D15, D2; `lane.ts` gains the 8rem break-out rule |
| Shortcuts | `shortcuts/shortcut-list.ts`, `shortcuts/useChatShortcuts.ts` | `]` |
| Case Manager embed | `soc/pages/casedetail/CaseChat.tsx` (not edited) | Inherits the lead (at its compact size) and the marks; no rail |

## 5. Feasibility within the constraints

- **Tokens and contrast**: no new token. Text pairs are the Console's own (`foreground`,
  `muted-foreground`, `primary` for links) on surfaces the Console already uses (`--surface`,
  `--background`, `--panel`, `--muted`). New combinations for the gate, computed from
  `theme.css` values (light / dark): muted text on the info tint over the panel 4.64 / 5.28,
  muted text on the primary tint over the panel 4.64 / 5.52, foreground on either tint at least
  11.38, muted text on `--surface` 5.83 / 7.23, the record-kind bar (`muted-foreground` on
  `--muted`) 5.44 / 6.38 against the 3:1 graphic bound. All pass AA; the 4.64 pairs go into
  `gate-contrast.mjs` with A's additions.
- **Dependencies**: none. Icons are lucide (`Database`, `Binary`, `Bot` already ship with
  `BlockCard`; `PanelRight`, `PanelRightClose`, `PanelLeftOpen` are lucide). No `motion`.
- **Chunks**: the rail, its model and the marks live in the lazy chat route chunk; nothing reaches
  the entry. Estimate 4 to 6 kB gzip (about 600 lines including the pure model), inside the route
  budget A already measures.
- **Blocks keep their data**: every renderer draws the same data; B adds a title-row mark and an
  on-screen filter. Exports, reports, copy and Add to case are untouched.
- **No invented data**: section 3.2 maps every value to a field the Console already receives; the
  browser-side tallies say "in the rows shown"; per-source counts by kind wait for R-B1.
- **Keyboard and screen readers**: section 3.5; axe on the rail open and closed, the Sheet, the
  filter and the marks in both themes joins A's M7 list.
- **Reduced motion and phone**: section 3.4 and 3.5; the 390 px layout has no rail and no
  horizontal scroll (the table keeps its own scroll and fade).
- **Size of work**: A's two parts plus roughly a third: the rail and its model (largest), the
  geometry rule, the mark, the filter, the lead rule. It can land as a part 3 after A's part 2,
  because A's anatomy is B's base.

## 6. Risks and open questions

1. **Width at the most common size.** At 1440 px with the nav expanded, the rail folds history to
   its strip. Analysts who live in history may dislike it. Mitigation: remembered choice, `]`,
   the announced fold, and history kept docked whenever 720 px remain. Open question: default open
   or default closed? Recommended: open (trust first), measured in the first week.
2. **Repetition.** The rail repeats facts a block also shows (the window, how an entity matched).
   It is an index, not a second answer: each item links to its block, and the action row's figures
   move into it rather than doubling.
3. **A heavy lead.** A long first paragraph would set too much text large; the 280-character rule
   falls back to body prose. A prompt tweak for a one-sentence lead is a backend change and out of
   scope.
4. **Kind counts are partial until R-B1.** The row tally is honest but smaller than the answer's
   own counts ("12 records ... 3 alerts and 9 event logs" against "Alert 2, Event 3 in the 5 rows
   shown"). The qualifier must stay visible; with R-B1 the rail shows exact counts per source.
5. **"Events" in LOGS's titles.** The entity count "Events 12" and the table "Matching events" also
   count alerts (A's Q9 to LOGS). B renders LOGS's titles; the lead and the Kind cells carry the
   distinction meanwhile.
6. **Two right-hand panels.** Report and context share the side; the swap rule must be obvious.
   The toolbar always shows Report and shows Context while the rail is closed; the open rail
   carries its own close button, as the docked history rail does.
7. **Running rail churn.** Steps arrive often; the model is derived with memoisation and painted at
   most once per animation frame, never announced.
8. **Copy.** New strings: "Context", "Newest answer", "Updating", "Evidence", "Measured",
   "Computed", "Written by the model", "Sources read", "Record kinds", "in the 5 rows shown", "Events
   shown", "Cited cases", "Also in the rows shown", "5 more answered with no match", "Days are
   counted in UTC, the operator time zone.", "simulated, nothing billed", "History collapsed to make
   room for the context". They go through the copy contract test and the British spelling guard.
9. **Step inspector and the rail.** With the rail docked at 1440 px the inspector is modal (less
   than 640 px would stay uncovered). An option for a later round: show a step's record inside the
   rail.

## 7. Requests to other packages

- **LOGS, R-B1**: `record_kinds` and `record_kinds_basis` per source on the step's display data
  (section 3.2). Also A's request 1 (`record_kind` in the three log tools' `display_keys`), which
  B's "Records: Alerts" tokens need too.
- **None to HUNT, HEALTH or REL** beyond A's.

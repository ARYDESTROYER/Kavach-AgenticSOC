# Direction C: Premium assistant

Package CHATUI, Round 20. One of the design directions for the rebuilt Workspace chat page
(`#/chat`). Direction A is the current SPEC and its mockup (`../../SPEC.md`, `../../mockup/`), a
careful evolution of today's page (`../../before/`). Direction C takes the same machine, the same
data and the same Console family, and gives the page the polish of the best consumer and
developer AI products in a SOC voice: an airy reading column, a refined type scale, one floating
composer, an assistant identity drawn as a small mark on a hairline rail that ties each answer
together, run steps as a quiet timeline on that rail, data on soft surfaces, and the brand colour
kept for what is interactive or live.

- Mockup: `chat-mockup.html` (standalone; fonts, lucide icons and tokens embedded; the Console
  shell drawn as the original mockup draws it). Views: `?view=start|answer|running|logs|brief`,
  `&theme=light|dark`, `&device=desktop|phone`; `&tall=1` and `&at=end` are render aids.
- Renders: `render-mockup.mjs` (copied from `../../mockup/`, with tall and end-of-answer jobs).
  `PLAYWRIGHT_MODULE=/opt/node-tools node render-mockup.mjs <dir>/png`, then WebP at quality 82.
- The shell (nav, top bar), the tokens (`webui/src/styles/theme.css`), Inter and JetBrains Mono
  are unchanged. Every colour on the page is an existing token; every icon is lucide.

## Screenshots

| File | What it shows |
|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | The hero start at 1440 x 900 on a cold load (no focus frame): the mark, the 30/36 greeting, the catch-up line, the floating composer with its inset toolbar, the trust line, four suggestion tiles, the outlined category pills |
| `03-answer-desktop-light.webp`, `04-answer-desktop-dark.webp` | A settled answer as it lands: the question, the mark and the process line on the rail, 16/28 prose, the chart block; the table below it under the composer's fade |
| `17-answer-tall-desktop-light.webp`, `18-answer-tall-desktop-dark.webp` | The whole answer in one picture: chart, the Breakdown table with severity words, the action row (Sources, cost, simulated, Copy, rating, more), the follow-up list, the rail ending with the answer |
| `05-running-desktop-light.webp`, `06-running-desktop-dark.webp` | A running turn: the live mark, "Working · 2 lookups" with tokens and cost on the right, the steps as nodes on the rail (done, running, Thinking), data tokens including "Records Alerts", Stop |
| `07-logs-desktop-light.webp`, `08-logs-desktop-dark.webp` | The entity log answer: prose with counts by kind, the entity profile (facts left, counts right), "Matching events" with the kind view control and the Kind column |
| `19-logs-tall-desktop-light.webp`, `20-logs-tall-desktop-dark.webp` | The whole entity answer: every row's Kind (Alert, Event, Undeclared), the table's right-edge fade where cells continue, the action row and follow-ups |
| `09-brief-desktop-light.webp`, `10-brief-desktop-dark.webp`, `21-brief-tall-desktop-light.webp`, `22-brief-tall-desktop-dark.webp` | A long shift brief: prose headings above the body size, bullets, then the Brief as a document (20/26 title, Contents, Summary strip, Open work table, Next steps), "In report" on the action row, Report 2 in the toolbar |
| `11-start-phone-light.webp`, `12-start-phone-dark.webp` | The docked start at 390 x 844: the stack at the thumb, three tiles, pills under a right-edge fade, the composer and the trust line |
| `13-answer-phone-dark.webp`, `14-answer-end-phone-dark.webp` | The answer on a phone: the mark leads the process line (no rail); its end with the narrow action row and the follow-ups |
| `15-logs-phone-light.webp` | The event table as a list on a phone: the kind token and the time on line one, the rule or event on line two, addresses and port on line three; the kind control above |
| `16-running-phone-light.webp` | A running turn on a phone: the steps draw their own short line under the inline mark |

## 1. Principles

1. **One column, one box edge.** The composer, the prose, every block, the start tiles and the
   question bubble share the column's edges (`--chat-col` 48rem). Prose keeps a 40rem measure
   from that edge. Text inside a box is padded 16 px (composer, tiles) or 20 px (blocks), so the
   composer's text and the tiles' questions sit on one inner edge on the start screen.
2. **Every answer has a spine.** A 24 px mark and a 1 px hairline rail hang in a 40 px gutter to
   the left of the column, outside it. The mark is where an answer begins; the rail runs down the
   whole answer to its last follow-up and says "this is one answer". The rail is also the run
   log's timeline: while a turn runs, its steps are nodes on the rail; when it settles they fold
   into the one process line beside the mark. No second vertical line, no bubble, no avatar for
   the analyst.
3. **One thing floats.** The composer is the only elevated card on the page (`shadow-elev2` over a
   40 px fade into the background). Blocks, start tiles, the bubble and the kind control's track
   are soft tinted surfaces (the Console's `.surface-panel` recipe, no border, no shadow). The
   eye reads "here is where I type" without a coloured frame.
4. **Colour means interactive or live.** Brand blue appears on Send, the focus frame, links, "In
   report", the unread dot and everything that is live: the running mark, the running step's
   node, the top of a running answer's rail, the spinner on a running conversation in the rail.
   At rest the mark is neutral (a foreground tile). Severity colours appear only inside data.
5. **Type carries the hierarchy.** A display greeting (30/36, 650), prose at 16/28 with pretty
   wrapping, prose headings at 18/24 and 16/24 above the body size, 14/20 block titles, 12/16
   captions, 11/14 data tokens. Three weights in text (400, 500, 600); 650 only for the greeting
   and the big numerals.
6. **An 8 px rhythm.** Vertical gaps come from one ladder: 8, 16, 24, 32, 48 (section 4.2).
7. **Three radii.** 14 px for surfaces (composer, blocks, tiles, bubble, hero mark), 8 px for
   controls (chips, buttons, rows, the answer mark, the kind control), 6 px for data tokens; fully
   round for pills, Send and step nodes.
8. **Alerts and event logs are told apart by word and glyph, never by colour.** Every record row
   names its kind (Alert with `Siren`, Event with `Activity`, Undeclared with no glyph and quieter
   text), a table that holds a Kind column can be narrowed by kind, and the prose states the
   counts by kind in LOGS's words.
9. **Motion confirms, never decorates.** The composer glides once, after the analyst's own Send;
   steps fade in as they start; the timeline folds into the process line; nothing moves under a
   reader, and reduced motion turns all of it off.

## 2. What changes versus today (`../../before/`)

| Element | Today | Direction C |
|---|---|---|
| Start, desktop | Bottom-anchored stack under two thirds of empty canvas; the composer full-width at the foot with a 2 px blue frame | A centred hero: mark, display greeting, catch-up line, the floating composer, the trust line, four tiles, pills; the composer's centre at about 40% of the conversation |
| Conversation geometry | Prose in a left 42rem column; the question bubble on the lane's far right (870 px apart at 1440) | One centred 48rem column; the bubble's right edge, the composer, the prose and every block on its edges |
| Where an answer starts | No mark; the run log above while running, then folded into the meta row under the answer | A mark on a rail in the left gutter and the process line beside it, in one fixed place from the first event to the end |
| Run log | Bordered chips on `bg-surface`; its own layout above the answer | Steps as nodes on the answer's rail; parameters as borderless data tokens; folds into the process line when the answer starts |
| Blocks | `rounded-lg border border-border/70` cards with a 13 px hang | Soft tinted surfaces (`.surface-panel`, 14 px radius, 20 px padding), no border, no hang |
| Prose | 15/24, headings smaller than the body | 16/28 with `text-pretty`; headings 18/24 and 16/24 |
| Composer | Full lane width, square pale Send, focus frame on every visit | The column's width, one elevation, filled control chips inside an inset toolbar, a round Send; the measured focus frame only on focus |
| Follow-ups | Ragged wrapping chips | One list under a "Follow-ups" label, 44 px rows divided by hairlines, the zero-result rows in the same list |
| Tables | Bordered | Hairline rows, no outer frame, numbers right-aligned; a Kind column drawn as data tokens; a right-edge fade where cells continue |
| Entity block | Stacked facts, then two framed tiles | A profile: value chip and kind token, first and last seen, facts on the left, the two counts on the right |
| History rail | A 40% wash empty state, quiet grouping | Same structure and thresholds; a lifted New chat button with its shortcut, a full-strength search edge, groups (Pinned with its glyph, Today, Yesterday, Previous 7 days), a live spinner and unread dot on rows |
| Phone | Zoom-prone fields, chips wrapping | 16 px fields, the docked start at the thumb, the mark inline, the event table as a list |

## 3. What changes versus direction A (`../../SPEC.md`, `../../mockup/`)

Direction C keeps A's machine-level decisions: D1 (rebuild the experience, keep the machine), D3
(the Width preference governs data only), D4 (16 px reading size, `CHAT_FIELD_TEXT`), D5 (an
answer begins with its process line, the same words), D6 (blocks on the panel surface), D7 and D8
(the hero where it fits, no first-load layout shift, the same pre-selection frame and reveal
gates), D9 (one list at the end), D10 (`COMPOSER_FOCUS_FRAME` byte for byte), D11, D12, D14 (one
inspector beside the conversation), D15 (notice look, not roles), D16 (the trust line), D17 (CSS
motion only), D18 (the record-kind slot on LOGS's contract), D19 to D25 and D28. It changes the
look and the geometry:

| Topic | Direction A | Direction C | Why |
|---|---|---|---|
| Text edge | Boxes on the column; text rows inset 16 px so prose aligns with text inside boxes | Prose on the column edge, the same edge as every box; text inside boxes padded | The edge the eye follows down an answer is the one every surface shares; it keeps the prose a full 40rem and frees the inset for the gutter |
| Assistant identity | A 24 px primary-tinted tile at the start of the process line | The same 24 px tile hung in a 40 px gutter outside the column, neutral at rest (`bg-foreground text-background`), primary only while live; a 1 px rail from the mark to the answer's end | A mark repeated in brand blue on every answer spends the accent on decoration; a neutral mark with a rail finds answer starts in a long transcript and groups each answer |
| Run log | Its own 1 px line at the mark's centre, steps indented 32 px | The steps sit on the answer's rail (the same line), nodes 18 px; the top of a live rail tinted primary | One vertical line per answer instead of two in sequence |
| Composer | `border-input` edge, `shadow-elev1`, bordered control chips, docked in flow | `border-input` edge, `shadow-elev2` over a 40 px fade, filled control chips (`bg-muted`, no border) in an inset toolbar, a taller hero field (two lines of room) | The composer is the one elevated object; filled chips read as part of the composer rather than as separate buttons |
| Start tiles | `bg-card` with a hairline, icon in the left margin, 84 px | `.surface-panel` tiles, 96 px, the question across the full width (two lines hold about 100 characters), the family glyph and urgency dot on the meta line | A's narrower question width truncated the shift brief starter; soft tiles match the blocks |
| Category pills | Ghost text pills | Outlined pills (1 px `border` hairline, fully round) | They read as choices at a glance under the tiles; the outline is decorative, their text carries the name |
| Greeting | 24/30 | 30/36 (`text-4xl`, 650), `text-balance` | A display weight for the one moment the page greets |
| Prose | 16/26 | 16/28 (`text-lg leading-7`), `text-pretty`; paragraphs 16 px apart; headings 32 and 24 px above | Air between lines at a 40rem measure; no orphaned word on a last line |
| Follow-ups | Rows without hairlines | 44 px rows divided by hairlines, the glyph on the first line of a wrapped row | A list of choices separated like a list; larger targets |
| Kind in tables | The data token for the Kind cell | The same token, Undeclared in muted text; plus a kind view control above any table with a `record_kind` column ("All kinds 6 · Alerts 2 · Events 3 · Undeclared 1", counting the rows the block holds) and, on a phone, the event table as a list with the kind first | The operator asked that chat tell alerts from event logs; the control lets an analyst see only the alerts in one tap without a new question |
| Entity block | Stacked facts, then strip tiles | A profile row: facts left, counts right, hairline between (stacked on a phone) | About 80 px shorter, so the event rows reach the first screen |
| Strip rules | Strip tiles hang by their padding; the top rule edge to edge | Top rule inset to the block's text edge, the same as table rules | One rule length inside a block |
| Process line separators | A drawn gap between the "what" and the figures; "·" inside | A drawn 3 px dot between every group (what, lookups, time; Sources, cost, simulated) | One separator grammar on the two meta lines |
| Wide blocks | Break out symmetrically to the data lane | Same rule (D3); where a wide block is wider than the column it covers the rail, which resumes below it; the mark is never covered | Keeps the operator's Full width ask; the rail is decorative and may pass behind data |

## 4. Anatomy and measurements

### 4.1 Geometry

| Element | Value |
|---|---|
| Column (`--chat-col`) | `min(48rem, 100% - 6rem)` of the conversation section while it is at least 46rem wide (3rem a side holds the lane's gutter and the hanging mark, and the column stays centred); the lane's width below that |
| Gutter and rail | The mark at the column's left minus 40 px (24 px tile, 16 px to the text); the rail at minus 28 px (the mark's centre), from 8 px under the mark to the centre of the answer's last row |
| Prose measure | 40rem from the column edge |
| Question bubble | Right edge on the column edge, at most 80% wide, `rounded-xl bg-secondary px-4 py-2.5 text-md` |
| Blocks | The column's width (Comfortable) or the data lane (Wide, Full width, wide kinds only); `rounded-xl`, `px-5 pt-4 pb-5`, a Brief `px-6 pt-5 pb-6` |
| Composer | The column's width; docked 20 px above the foot (phone `max(0.75rem, safe area)`), over a 40 px fade |
| Inline mode | Below a 46rem conversation (phones, a narrow split beside the report panel): the mark leads the process line, no rail; a running turn's steps draw their own 1 px line at the mark's centre with steps indented 32 px |

Reference widths (rail docked, report closed):

| Window, navigation | Conversation | Column | Gutter room | Mode |
|---|---|---|---|---|
| 1280, nav 240 | 775 | 679 | 48 | Rail |
| 1440, nav 240 | 936 | 768 | 84 | Rail |
| 1440, nav 64 | 1,111 | 768 | 171 | Rail |
| 1920, nav 64, history as strip | 1,807 | 768 | 519 | Rail; wide blocks may break out (Full width) |
| 390 x 844 phone | 390 | 358 | 0 | Inline |

### 4.2 Vertical rhythm (8 px ladder)

| Gap | Value |
|---|---|
| Between exchanges | 48 |
| Question to answer (mark top) | 32 |
| Process line to prose; prose paragraphs | 16 |
| Prose to first block | 24 |
| Block to block | 16 |
| Last block to action row | 16 |
| Action row to follow-ups | 24 |
| Run steps | 16 between steps; tokens 8 under the label; summary 8 under the tokens |
| Hero | mark, 20, greeting, 8, catch-up (two lines reserved, 48), 24, composer, 12, trust line, 32, tiles (gap 12), 20, pills |

### 4.3 Type

| Use | Class | Size / line, weight |
|---|---|---|
| Hero greeting | `text-4xl text-balance` | 30/36, 650 |
| Docked greeting (phone, short screens) | `text-3xl` | 24/30, 650 |
| Catch-up line | `text-md leading-6 text-pretty` (hero), `text-base` (docked) | 15/24, 14/20; clauses foreground 500 underlined at 4 px |
| Question bubble | `text-md` | 15/22 |
| Process line | `text-sm` | 13/18; "what" 500 foreground, figures muted tabular |
| Prose | `text-lg leading-7 text-pretty` | 16/28; bold 600; inline code `font-mono text-base` on `bg-muted`, `rounded-sm` |
| Prose headings | level 1 `text-xl`, level 2 `text-lg font-semibold` | 18/24 600 (32 above, 8 below); 16/24 600 (24 above) |
| Block title, caption | `text-base font-semibold`, `text-xs` | 14/20 600; 12/16 muted |
| Brief title | `text-2xl` | 20/26 600 |
| Brief section heading; section text | `text-lg font-semibold`; `text-lg leading-7` | 16/24 600; 16/28 |
| Table header; cells | `text-xs font-medium`; `text-sm` | 12/16 muted; 13/18, numbers right and tabular, addresses `font-mono` 12 |
| KPI numerals | `text-3xl tabular-nums` | 24/30, 650 |
| Data tokens, kind cells | `text-2xs` | 11/14; value 500, name 400 muted, value in mono where it is an address or a hash |
| Action row, follow-ups label | `text-xs` | 12/16 |
| Follow-up rows | `text-base` | 14/20 |
| Start tile question; meta | `text-base font-medium text-pretty`; `text-xs` | 14/20 two lines; 12/16 muted one line |
| Composer field | `text-lg` | 16/24 |
| Rail rows; times and group labels | `text-sm`; `text-2xs` | 13/18 (active 500); 11/14 |

No arbitrary text size; `text-4xl`, `leading-7`, `text-pretty` and `text-balance` are in the
Console's Tailwind config today (Tailwind 3.4; `StarterCard.tsx` already uses `text-balance` and
`CommandNote.tsx` `text-pretty`).

### 4.4 Surfaces, colour, borders, shadows

- Conversation `bg-background`; history rail `bg-surface`; blocks, start tiles and the kind
  control's track on the panel recipe (`.surface-panel`, which remaps `--muted`, `--hover`,
  `--accent`, `--input` and the semantic text steps); the bubble `bg-secondary`; the composer
  `bg-card`.
- Borders: `border-input` at full strength for the composer and the history search (3.27:1 light,
  4.22:1 dark, the measured control edge); `border-border` hairlines for the rail, table rows,
  strip dividers, follow-up dividers and the pills' outline (decorative; the pill's text names
  it).
- Shadows: `shadow-elev2` on the composer only; `shadow-elev1` on the lifted New chat button and
  the kind control's selected segment (the Console's segmented controls do the same).
- Brand colour: Send, focus, links, "In report", unread dots and live states only.
- Every text pair was computed from the theme's HSL values (WCAG 2): 27 pairs, all AA in both
  themes, the lowest 4.70:1 (a muted time on the active history row, light). Pairs to add to
  `webui/scripts/gate-contrast.mjs` if not already measured: muted text on `--accent` (the active
  history row's time), muted and foreground text on `--panel-muted` outside a block (the kind
  control, already measured inside a panel), the process line's muted figures on `--background`.

### 4.5 States of a turn (words unchanged, SPEC 5.3 and 6.12)

| State | Mark | Process line | Rail and steps |
|---|---|---|---|
| Before the first lookup, lookups running | `bg-primary/10` tile with the `LoadingGlyph` arc | "Working", "Working · N lookups"; tokens and cost on the right | Expanded; the running node a primary ring with the arc; top of the rail tinted primary, fading to the hairline |
| Text streaming | as above | adds "≈ N output tokens" on the right | Folds (grid rows 0fr) as the first prose arrives; the analyst's own toggle wins |
| Waiting for a slot | `Hourglass` on `bg-muted` | "Waiting for another answer to finish" | Neutral |
| Recovering, stopping | the arc on `bg-muted` | "Connection lost. Checking whether the answer was saved", "Stopping after the current step" | Neutral |
| Settled | `bg-foreground text-background` with `Sparkles` | "{what} · N lookups · T s ⌄" (a disclosure) | The hairline rail; the steps mounted but hidden |
| Stopped, failed | `Square` muted on `bg-muted`; `TriangleAlert` in `text-critical-text` on `bg-critical/10` | Outcome word first, as `metaLead` does today | Neutral |
| Rejoined | as running, without entrance motion | as running | Done steps drawn at once (D24) |

A step node is an 18 px circle on `bg-background` with a 1 px hairline ring and a 4 px background
halo (so the rail breaks around it): done `Check` 11 px muted with sr-only "Done"; running the arc
in primary; Thinking and Writing the answer a 6 px muted dot with muted words; Failed, Timed out,
Denied, Skipped and Stopped their icon in the status colour with the word written. A step's
progress (`step.progress`, sent today only by exact case aggregate scans) keeps its words
("Counted 42,000 of 118,402 cases…") and may add a 2 px primary bar under them, at most 240 px
wide; log searches send no progress, so none is drawn for them.

### 4.6 The start

- Hero: as section 4.2. The composer field reserves two lines at rest (68 px), so the hero's
  composer is 112 px; it returns to its 88 px conversation height when it docks. The tiles are a
  2 x 2 grid of fixed 96 px; the question takes the full tile width (`line-clamp-2`, the whole
  question in the accessible name and tooltip); the meta line holds the family glyph (14 px
  muted), the urgency dot when there is one, and the reason. Hide for a day: unchanged.
- The hero's fit threshold grows with it: the head is 152 px (A 144) and the tiles 96 px (A 84),
  so the measured fit of SPEC 5.2 becomes about 650 px of conversation height; the constants in
  5.2 are recomputed, the hysteresis and every other rule of 5.1 and 5.2 stand.
- Docked (phones, short screens, arrivals): SPEC D22 unchanged, drawn in C's look: the mark 32 px,
  the greeting 24/30 on the start edge, one column of three tiles, the pills scrolling under the
  existing right-edge fade, the composer and the trust line at the thumb.

### 4.7 Keyboard, screen readers, motion

- The mark, the rail and the step nodes are decorative (`aria-hidden`); the hidden `h3`
  "Assistant" still names the turn; the process line stays the disclosure button
  (`aria-expanded`, `aria-controls` the run log); step status words stay as text.
- The kind view control is the Console's `SegmentedControl` (`webui/src/soc/components/
  SegmentedControl.tsx`, Radix RadioGroup: `role="radiogroup"`, arrow-key roving focus), named
  "Show rows by kind"; each option's name includes its count ("Alerts, 2 rows"). Changing it
  filters the rows in place and updates the table's caption for assistive technology through the
  shell announcer ("Showing 2 of 6 rows: alerts"); exports always write every row.
- Focus order and shortcuts: SPEC 6.13 unchanged. Focus rings: the shared `focusRing`; tiles,
  rows and the kind control keep 4 px of room.
- Motion (CSS halves of the spring vocabulary, `--motion-ui`, `--motion-pane`,
  `--motion-ease-spring`): the composer glide after the first Send (350 ms, the dock's outer box,
  SPEC 5.1); a new step fades and rises 4 px over 150 ms; the timeline folds with the `grid-rows`
  transition; the block placeholder cross-fades; tiles and rows change colour over
  `duration-ui`. Under reduced motion: none of these, a static arc, no typewriter.
- Increased contrast: the composer, tiles and pills take `border-border-strong`; `.surface-panel`
  has its own rule. Forced colours: the mark, tiles, pills, tokens, nodes, the composer and blocks
  draw `CanvasText` edges; the rail draws in `GrayText`.

## 5. Components and the files they restyle

All paths under `webui/src/soc/chat/` unless stated. No hook, stream, runner or API file changes
(SPEC 1.3 and 7.3 stand).

| Direction C component | Files restyled | What changes |
|---|---|---|
| Page frame, column and gutter | `workspace/ChatWorkspace.tsx`, `workspace/useChatGeometry.ts`, `message/lane.ts`, `message/Transcript.tsx` | The column variable `min(48rem, 100% - 5rem)` from a 44rem conversation, the inline mode below it; the transcript's bottom mask grows to 40 px so content fades under the floating composer while the dock stays in the DOM place SPEC 5.1 gives it |
| History rail | `workspace/HistoryRail.tsx` | Lifted New chat (`bg-card`, hairline ring, `shadow-elev1`, shortcut text), the search's full-strength edge, group labels with the Pinned glyph, live spinner and unread dot |
| Toolbar | `workspace/ThreadToolbar.tsx` | SPEC D11 unchanged |
| Hero and docked start | `starters/StartScreen.tsx`, `starters/CatchUpLine.tsx`, `empty/EmptyState.tsx` | The hero head (40 px mark, `text-4xl` greeting, the reserved catch-up slot), the spacing ladder, the taller hero field |
| Start tiles | `starters/StarterCard.tsx`, `starters/starter-icons.ts` | Panel tiles, 96 px, question across the width, glyph and dot on the meta line; `daily_review` gets `Binoculars` (SPEC D19) |
| Category pills | `starters/CategoryPills.tsx` | Outlined round pills; the phone fade unchanged |
| Composer | `composer/Composer.tsx`, `composer/chip.ts`, `composer/ScopeControls.tsx`, `composer/ComposerMenu.tsx` | `shadow-elev2`, the inset toolbar, filled control chips, round Send and Stop; `COMPOSER_FOCUS_FRAME` unchanged |
| Question bubble | `message/UserTurn.tsx` | `rounded-xl` on all corners, `text-md` |
| Answer spine (mark, rail) | `message/Message.tsx`, one new small file `message/AnswerSpine.tsx` | The mark in the gutter (or inline), the rail as a `before:` pseudo-element on the answer, its live tint |
| Process line and timeline | `message/RunLog.tsx`, `message/format.ts` | `RunLogHeader` becomes the process line beside the mark; steps become rail nodes; parameters become data tokens; the "Group by" value `record_kind` reads "record kind"; "Records: …" tokens (SPEC D18 (b)) |
| Prose | `ChatMarkdown.tsx` | `text-lg leading-7 text-pretty`, heading sizes and spacing, inline code size |
| Notices, clarify | `message/NoticeCallout.tsx`, `message/ClarifyCard.tsx`, `composer/BudgetAlert.tsx` | SPEC D15 look; the clarify card on the panel surface |
| Block frame | `blocks/BlockCard.tsx` | `.surface-panel`, `rounded-xl`, 20 px padding, the title row with Expand and ⋯ |
| Charts | `blocks/charts/ChartShell.tsx`, `blocks/charts/CartesianChart.tsx`, `blocks/charts/Legend.tsx` | Dashed grid, 11 px ticks, 4 px top radius on the last segment, 8 px legend swatches; data and rebinning unchanged |
| Tables | `blocks/renderers/TableView.tsx` | Hairline rows, inset rules, right-edge fade where cells continue, the Kind cell token, the kind view control when a `record_kind` column is present, the phone list for LOGS's event tables (a small local list in the same grammar as `components/logs/EventPhoneList.tsx`, not an import of it, so no logs code enters the blocks chunk) |
| Entity | `blocks/renderers/EntityView.tsx` | The profile row (facts left, counts right; stacked on a phone), the value chip, the kind word as a data token |
| KPI strips, Brief | `blocks/renderers/KpiGroupView.tsx`, `blocks/renderers/ReportView.tsx` | Strip tiles with inset rules; the Brief as a document (20/26 title, 16/24 sections, 16/28 text, 24 px padding) |
| Other renderers | `blocks/renderers/CaseListView.tsx`, `SeverityBreakdownView.tsx`, `SimpleViews.tsx`, `TimelineView.tsx`, `MitreView.tsx`, `HeatmapView.tsx`, `ComparisonView.tsx`, `InfographicView.tsx` | Restyle only: hairlines instead of borders, sentence-case labels (SPEC D28), the panel's text steps |
| Action row | `message/MetaRow.tsx`, `message/SourcesDisclosure.tsx`, `message/UsageCard.tsx`, `message/AnswerFeedback.tsx` | One provenance group with drawn dots (Sources n, cost, simulated), icon actions on the right, the narrow rule unchanged |
| Follow-ups | `message/FollowUps.tsx`, `message/ZeroResultChips.tsx` | SPEC D9's one list, with hairline dividers and 44 px rows |
| Step inspector | `message/StepInspector.tsx` | Content unchanged; the host of SPEC D14 |
| Report panel | `report/ReportPanel.tsx` | Look only, SPEC 6.11 |
| Case Manager embed | inherits through the shared components; host `pages/casedetail/CaseChat.tsx` not edited | Inline mode always (no gutter), `text-sm` prose, its own 42rem column (SPEC D20) |

## 6. Feasibility within the constraints

- **Tokens and themes.** Every colour above is a token the Console already uses for that role;
  nothing in `theme.css` changes. The 27 text pairs pass AA in both themes (section 4.4).
- **No new dependency.** Icons are lucide-react 0.456 exports already in the bundle or the
  package: `Sparkles`, `Check`, `Siren`, `Activity`, `Pin`, `Layers`, `CornerDownRight`,
  `ArrowRight`, `ZoomOut`, `Maximize2`, `OctagonAlert`, `TriangleAlert`, `Square`, `Circle`,
  `CircleDashed`, `SquarePen`, `PanelLeftClose`, `Lock`, `Database`, `ChevronDown`, `Ellipsis`,
  `ArrowUp`, `ScanSearch`, `FileText`, `History`, `Inbox`, `Hourglass`, `Sunrise`, `Crosshair`,
  `Gauge`, `BookOpen`, `Library`, `Copy`, `ThumbsUp`, `ThumbsDown`, `Binoculars`. Motion is CSS;
  the lazy `motion` package stays out of the chat chunks.
- **Lazy, no entry growth.** Everything lives in the chat route chunk and the blocks chunk. The new
  pieces are small: `AnswerSpine` (a few dozen lines), the kind view control (the existing
  `SegmentedControl`, already imported by `blocks/renderers/SimpleViews.tsx`,
  `blocks/charts/RebinControl.tsx` and `composer/ScopeControls.tsx`, so it adds no module to
  either chunk), and the phone event list inside `TableView`.
- **Buildable in Tailwind.** The rail is `before:absolute before:left-[-1.75rem] before:w-px
  before:bg-border` on the answer; nodes use the same offset; the column uses
  `max-w-[min(48rem,calc(100cqi-6rem))]` on the section's container units (an arbitrary width,
  not a text size, so the console grammar guard is satisfied); `shadow-elev2`, `rounded-xl`, `text-4xl`, `leading-7`,
  `text-pretty` and `text-balance` are configured today.
- **Renderers keep their data.** Charts, tables, KPI strips, entities and Briefs draw the same
  fields; the only behaviour added is the kind view control (a client-side filter of rows the
  block already holds) and the phone list (the same rows laid out as items).
- **Accessibility.** Keyboard and screen reader parity as section 4.7; reduced motion honoured;
  390 px phone without horizontal page scroll (tables scroll inside their block, the event table
  becomes a list).
- **Copy.** No new strings beyond SPEC A's list, except the kind control's name "Show rows by
  kind" and its option words, which are LOGS's read list filter words ("All kinds", "Alerts",
  "Events", "Undeclared"), so they come from `@/lib/record-kind` once LOGS exports them (SPEC 4.3
  request 2).

## 7. Risks

1. **The gutter costs width.** The rail needs room beside the column, so at 1280 with the
   navigation open the column is 679 px instead of A's 736 (the prose keeps its 40rem; boxes are
   57 px narrower). Below a 46rem conversation the rail is not drawn and the mark goes inline, so
   the signature element is absent in a narrow split beside the report panel and on phones.
   Recorded as a design choice; a review of 1280 x 800 with the report open is needed.
2. **Wide blocks cover the rail.** At Full width on a wide screen a chart or table wider than the
   column passes over the rail, which resumes below it. Not rendered in this mockup (1440 has no
   room for a breakout); the build's after screenshots must include 1920 x 1080 with the history
   strip.
3. **A dark mark at rest may read heavy** in a long transcript of many answers. The fallback is one
   class (`bg-muted text-foreground`); decide it on a ten-answer transcript in both themes.
4. **The kind control's counts are of the rows the block holds**, not of the search ("Alerts 2"
   beside prose saying "3 alerts" when the table shows the newest 6 of 12). The caption above it
   ("Newest 6 of 12") and the option names ("Alerts, 2 rows") carry the scope; if reviews still
   misread it, prefix the control with "Rows:" rather than drop it.
5. **LOGS's titles.** The entity block's count "Events 12" and the table "Matching events" also
   count alerts once a feed is declared as alerts (SPEC 4.3, Q9). C draws what LOGS sends; the
   mismatch with the prose ("12 records: 3 alerts…") is LOGS's to settle.
6. **The 7-column event table overflows a 48rem column** at 1440 with the history rail docked; its
   last column scrolls under a fade. Full width gives it room where there is room; a phone gets the
   list.
7. **Hero fit threshold moves.** The taller head and tiles raise the measured fit to about 650 px
   of conversation height (A 608); short laptop screens (1366 x 657 inner) fall back to the docked
   start more often. The constants of SPEC 5.2 must be recomputed and M6's sizes re-run.
8. **`text-pretty` is progressive.** Chromium and Firefox apply it; elsewhere text wraps as today.
   No layout depends on it.
9. **Elevation in dark.** `--elev-2` is subtle on the navy canvas; the composer is identified by
   its `border-input` edge (4.22:1), not by the shadow, so nothing depends on the shadow being seen.
10. **More visual change than A** means more test updates (classes asserted in chat tests, the
    `CaseChat.width` contract stays because the embed keeps its column) and more After screenshots
    to review; the machine and the copy are unchanged, which bounds the risk to presentation.

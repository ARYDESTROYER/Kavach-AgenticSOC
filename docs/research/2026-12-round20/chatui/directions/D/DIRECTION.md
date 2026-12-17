# Direction D: Focused command

A chat page for people who live in the Console all shift: one crisp line per fact, a terminal's
grammar (a prompt, then its output), values in a monospace data voice, colour only as small precise
marks, and the keyboard always one keystroke away. The shell, the nav rail, the top bar, the tokens,
Inter and JetBrains Mono are unchanged; everything below the top bar on `#/chat` is redrawn.

Mockup: `chat-mockup.html` (started from `../../mockup/chat-mockup.html`, direction A; the shell and
the token block are A's, the chat page is D's). Views: `?view=start|answer|running|logs|brief`
`&theme=light|dark` `&device=desktop|phone`, plus `&draft=1` on `answer` for the growing command
line. Render: `PLAYWRIGHT_MODULE=/opt/node-tools node render-mockup.mjs <png-dir>`, then WebP at
quality 82.

| File | View |
|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | Start after New chat (the command line shows the measured focus frame): greeting, catch-up line, the command line with the Read-only and scope chips, the trust line and key hints, four numbered suggestions, category pills |
| `03-answer-desktop-light.webp`, `04-answer-desktop-dark.webp` | A second exchange under the hairline that ends the first: the question as a command echo, the process line with the run's figures, prose, the chart block, actions, numbered follow-ups (the first one hovered) |
| `05-running-desktop-light.webp`, `06-running-desktop-dark.webp` | A running turn: Working, the run log on one hairline, step parameters as data tokens, the progress meter, Thinking, Stop with its Esc hint |
| `07-logs-desktop-light.webp`, `08-logs-desktop-dark.webp` | Entity log answer: prose with the counts by kind, the entity block beside "Records by kind", then "Matching events" with a Kind mark on every row |
| `09-brief-desktop-light.webp`, `10-brief-desktop-dark.webp` | A long shift brief: prose headings, the Brief document with strip tiles and an Open work table |
| `11-start-phone-light.webp`, `14-start-phone-dark.webp` | Docked start at 390 x 844 |
| `12-answer-phone-dark.webp`, `15-answer-phone-light.webp` | The answer on a phone: the two-line header with the scope line, the narrow action row |
| `13-logs-phone-light.webp` | The kind split and the table on a phone (Time and Kind held, the rest scrolls under a fade) |
| `16-answer-draft-desktop-light.webp` | The command line grown to two lines: the prompt stays on the first line, the controls on the last, the hint turns to Shift+Enter |

---

## 1. Principles

1. **A prompt, then its output.** Every exchange reads like a command and its result. The question is
   a single line led by the prompt glyph (`ChevronRight`), never a bubble; the answer is the output
   under it. Exchanges are divided by one hairline across the column, not boxed.
2. **Two edges, nothing else.** Inside the 48rem column, every glyph (the question's prompt, the
   assistant mark, a step's status, a follow-up's number, a suggestion's number, the command line's
   prompt) sits on the text edge E (the column edge plus 16 px). Every label beside a glyph (the
   question, the process line's "what", a step's label, a follow-up, a suggestion's question, the
   typed command, the greeting and the catch-up line) starts at E + 30 px. Bodies (prose, block text,
   labels such as "Follow-ups") start at E, like a terminal's output under its prompt. Boxes
   (composer, panels, cards, follow-up rows) sit on the column edge and pad their text by 16 px, so
   their text lands on E as well. A screenshot can be checked with a ruler: 604 px and 634 px in
   every desktop render.
3. **Values speak in the data voice.** IPs, hosts, users, case ids, times, durations, counts in
   tables, run figures and token and cost totals are JetBrains Mono with tabular numerals. Prose and
   labels stay in Inter; counts inside prose stay Inter with tabular numerals (mono inside running
   text jitters).
4. **Colour is a mark, never a fill.** Severity is the Console's own glyph in its `-text` token
   (the Logs explorer's grammar: Critical `CircleAlert`, High `TriangleAlert`, Medium `Square`, Low
   `Circle`, Info `CircleDashed`), followed by the word and a mono count. Record kind is a glyph
   whose shape carries the meaning and whose hue confirms it (section 4). No tinted chips, no
   coloured rows.
5. **The keyboard is visible, quietly.** Keycaps use the Console's existing recipe (the Audit
   inspector's `rounded-sm border border-border px-1 text-2xs text-muted-foreground`), only where a
   key does something right there: the New chat shortcut, the command line's `/` and `@`, Shift+Enter
   while typing, Esc while running, the numbers on suggestions and follow-ups.
6. **The header carries the conversation, the command line carries the command.** Once a
   conversation exists, its title and its scope (Read-only, source, time range, @-scopes) are chips in
   the header and stay in sight however far the transcript scrolls; the command line is just the
   prompt, the text and Send. On the start screen there is no conversation yet, so the scope chips sit
   in the command line.
7. **Dense, not cramped.** 8 px rhythm (exchange gap 24 + hairline + 22; question to process line
   12; process line to prose 10; prose to block 14; block to actions 8; actions to follow-ups 14),
   32 px table rows, 30 px rail rows, 15/24 prose, and generous margins kept where the eye rests (the
   hero, the follow-up list).
8. **Nothing the backend does not send.** Every figure in the mockup maps to a field the page
   already receives (section 6, "Data provenance").

## 2. Anatomy

### 2.1 Header (48 px, `ThreadToolbar`)

`Title` · hairline · `[lock Read-only] [database All sources v] [clock Auto v]` (and any @-scope
chips) · flexible space · totals (mono 11 px, shown only when the conversation is at least 1,100 px
wide: the answer count from `usage_turns` and the line `ThreadToolbar`'s `conversationTotal()`
already builds for the thread menu, "Usage not recorded" for a legacy thread) · `Report n` · `...`. The title truncates last:
chips and buttons never shrink. The chips are the existing control chip (`composer/chip.ts`) and
open the existing popovers (`AccessPopover` for Read-only, `ScopeControls`' editor for source and
time range). The hairline under the header shows only while the transcript is scrolled (SPEC D11).
On a phone the header is two lines: the title (15 px) and a scope line (`Read-only · All sources ·
Auto v`, 11 px muted) that opens the same editor.

### 2.2 The question (`UserTurn`)

`[ChevronRight 16, muted] Question text (15/22, 500)` and, at the row's end, the time (`09:41`, mono
11 px muted) with the existing hover actions (Edit, Copy) appearing beside it. Long questions wrap
on their own edge (E + 30). The row is the exchange's heading for screen readers (the hidden h3 "You"
stays).

### 2.3 The process line and the run log (`RunLog`, `Message`)

`[mark 20] What the agent did · 1 lookup · 143 ms v` and, at the right, `1.2k tokens · $0.03
simulated` (mono 11 px). The mark is a 20 px tile (`bg-primary/10`, `Sparkles` 12 px); while running
it holds the spinner, and its waiting, recovering and stopping forms follow SPEC 5.3. The cost on
the right is the usage card's trigger (it moves here from the action row, so the action row holds
actions only). Expanded, the run log hangs from the mark on one 1 px hairline: each step is a 20 px
status circle on the line, the label at E + 30, the duration in mono, Inspect at the row's end,
parameters as data tokens (name in Inter muted, value in mono), the summary in 12 px muted, and a
six-cell meter when the step's `progress` carries a total ("Read 3 of 6 sources…").

### 2.4 Prose (`ChatMarkdown`)

15/24 Inter, measure 40rem from E. Headings above the body size (level 1 16/24 600, level 2 15/22
600). Inline code (values the model fenced: IPs, case ids, hosts, users) in mono 13 px on
`bg-muted`, radius 4. Bold counts keep tabular numerals.

### 2.5 Blocks (`BlockCard` and the renderers)

The Console panel (`.surface-panel`, 14 px corners, tinted, no border). Header: title 14/20 600,
caption 12/16 muted under it, and at the end the basis word today's caption already carries
(`exact`, `sample`, `at least`) as a data token, then `...`. Charts: 30 px bars, dashed grid, mono
ticks, the outlier's total labelled in mono, and a legend of severity glyph, word and mono count
(the series totals, summed from the block's own data). Tables: 32 px rows, hairlines only, mono for
time, IP, code, port and number columns, numbers right-aligned, the first column on the panel's text
edge; a `case` column renders its id in mono primary (it already links); a `status` column keeps the
Round 19 `CaseStatus` grammar (muted glyph and words); a `risk` column becomes a mono score with a
36 px bar. Entities: the value in a mono chip, its kind word as a data token, the facts as a
two-column list (Window, First seen, Last seen, Matched as), the counts as strip tiles. A `report`
block (a Brief) is a document: title 18/24, caption, Contents, sections with 14/20 headings divided
by hairlines.

**Pairs.** Two adjacent compact blocks (entity, KPI group, or a categories block of at most four
rows) sit side by side in the data lane (1.45 : 1) when it is at least 56rem wide, else they stack.
DOM and reading order are unchanged.

### 2.6 Actions (`MetaRow`)

`[Layers] Sources 6` · `[FilePlus2] Add to report` on the left; Copy, the rating pair and `...` on
the right. Latest turn always shown; older turns on hover or focus (unchanged rule). The phone keeps
the narrow rule (rating and `...` only).

### 2.7 Follow-ups (`FollowUps`, `ZeroResultChips`)

A labelled group ("Follow-ups", accessible name "Suggested follow-ups") of up to three 32 px rows,
each led by its number in a keycap on E and the question at E + 30, an arrow on hover and focus. The
label's end carries the hint `Alt+1 to Alt+3 from the composer`. Zero-result suggestions join the
same list after the follow-ups with the `ZoomOut` glyph in the number slot and the muted prefix
"Widen the search:" (no number: only follow-ups are numbered).

### 2.8 The command line (`Composer`)

One 48 px line: `[ChevronRight, primary] text (16/24) ... [hints] [...] [Send]`. It grows upward
with the text (to today's maximum); the prompt glyph stays on the first line and the controls on the
last. Hints: empty `/ commands`, `@ scope`; typing `Shift+Enter new line`; running `Esc stop`. Send
is a 32 px square with 8 px corners (`bg-primary`); disabled `bg-muted text-muted-foreground`; Stop
`bg-foreground text-background`. Focus keeps `COMPOSER_FOCUS_FRAME` byte for byte. 10 px corners
(the `lg` step), `border-input`, `shadow-elev1`. On the start screen the line also holds the Read-only
and scope chips (merged to a lock and `Scope v` on a phone).

### 2.9 Start (`StartScreen`, `StarterCard`, `CatchUpLine`, `CategoryPills`)

Left-aligned on the two edges, inside the centred column: the 24 px mark on E with the greeting
(24/30) at E + 30, the catch-up line (14/22) under the greeting at E + 30 with its clause buttons
underlined, the command line, then one row under it holding the trust line ("Answers can be wrong.
Check the evidence.") on E and the key hints at the end. "Suggested for you" (12 px, with `Alt+1 to
Alt+4 to ask` at its end), the 2 x 2 cards (84 px, a keycap number on E, the question at E + 30 in
two lines, the reason with a 6 px urgency mark, the family icon at the top right), then the ghost
pills starting on E. The head keeps a fixed height with the catch-up slot reserved (SPEC D8 (b)), so
the command line never moves when the line arrives. On a phone the stack docks above the command
line (SPEC D22), the cards show their family icon instead of a number, and the pills scroll under
the right-edge fade.

### 2.10 History rail (`HistoryRail`)

New chat (36 px) with its shortcut as one keycap in the platform's words; search (32 px,
`border-input`, `CHAT_FIELD_TEXT`); groups Pinned (with `Pin`), Today, Yesterday, Previous 7 days,
each label 11 px with its row count in mono at the end; 30 px rows with 13 px titles and mono 11 px
times; the active row on `bg-accent` with a 2 px primary bar at its start; a running row shows the
spinner in place of its time, an unread one the primary dot.

## 3. Keyboard and screen readers

| Key | Where | Does |
|---|---|---|
| 1, 2, 3 | Focus anywhere on the page outside a text field | Ask follow-up 1, 2 or 3 of the latest answer |
| Alt+1 to Alt+3 (Option on macOS) | In an empty composer | The same, without leaving the composer |
| Alt+1 to Alt+4 | In an empty start composer | Ask suggestion 1 to 4 |
| Esc | Composer, while running | Stop (unchanged) |
| Shift+Enter, `/`, `@`, the rest | Unchanged | `shortcuts/shortcut-list.ts` |

- The digit keys follow the Case Manager's single-key rule: they never act from a text field
  (`isTextEntry`), with Ctrl, Meta or Shift held, or while a menu, dialog or sheet is open. The Alt
  forms read `event.code` (`Digit1` to `Digit4`), act only when the composer is empty and Ctrl, Meta
  and Shift are up (so AltGr, which is Ctrl+Alt, never triggers them), and are added to the one
  shortcut list so the shortcut sheet documents them and `aria-keyshortcuts` comes from it.
- Picking a follow-up does what a click does today: it sends the question and hands focus to the
  composer; the announcer says what it says today.
- Keycaps are `aria-hidden`; each row's accessible name stays its question, and each row carries
  `aria-keyshortcuts="1 Alt+1"`. The follow-ups stay a `role="group"` of buttons (not a list of
  links), with one tab stop each, as today.
- The header chips are buttons named by their value ("Source: All sources") and open the same
  popovers; the scope line on a phone is one button.
- Reduced motion: no glide, no fades, a static arc in the mark; the hover arrow appears without a
  transition. Forced colours: marks, keycaps, chips and the command line draw `CanvasText` borders;
  the kind marks keep their shapes, which carry the meaning without hue.

## 4. Colour and contrast

Text uses only pairs the Console already uses for text: `foreground`, `muted-foreground`,
`secondary-foreground` (chips and the basis token), `primary` (case ids, the prompt glyph, links),
`primary-foreground` (Send) and the semantic `-text` steps (severity glyphs), with the panel's own
remaps inside blocks.

Record kind is a mark, not text: **Alert** `BellRing` in `--chart-4` (the chart ramp's reddish
purple in light, violet in dark: a hue no severity, status or verdict uses), **Event** `Activity` in
`muted-foreground`, **Undeclared** `CircleDashed` in `muted-foreground`; the word beside it is
`foreground`. The same marks colour the "Records by kind" split bar. Shape alone separates the three
(bell, pulse line, dashed ring), so hue is redundant for colour-vision differences and forced colours.

Measured from the token values (WCAG relative luminance):

| Pair | Light | Dark | Need |
|---|---|---|---|
| Alert mark (`--chart-4`) on the panel | 4.25:1 | 7.46:1 | 3:1 (non-text) |
| Keycap and mono figures (`muted-foreground`) on `background` | 5.98:1 | 7.23:1 | 4.5:1 |
| Basis token (`secondary-foreground`) on `panel-muted` | 4.94:1 | 9.09:1 | 4.5:1 |
| Data token name (`muted-foreground`) on `panel-muted` | 4.94:1 | 5.82:1 | 4.5:1 |
| Case id (`primary`) on the panel | 5.24:1 | 6.28:1 | 4.5:1 |

These are added to `webui/scripts/gate-contrast.mjs` in both themes beside A's pairs (SPEC 6.3).

## 5. What changes

### 5.1 Versus today (`../../before/`)

- The question is no longer a right-hand bubble 870 px from its answer: it is a command echo on the
  same edge as the answer, and exchanges are separated by hairlines.
- The answer opens with a process line that says what the agent did and what it cost; today the run
  log jumps from above the answer to below it and the cost sits in the meta row.
- The start screen is a composed head, command line and numbered suggestions instead of a stack
  pinned under two thirds of empty canvas (before/01).
- The composer is one 48 px command line instead of a two-row card with a pale Send.
- Scope is visible for the whole conversation in the header instead of only in the composer.
- Follow-ups are a numbered list picked with 1 to 3 instead of wrapping chips (before/03).
- Values are in the mono data voice; severity legends gain glyphs and counts; tables get 32 px rows.
- Alerts and event logs are told apart on every row by a mark, and a "Records by kind" block (when
  the agent counted by kind) shows the split at a glance; today nothing distinguishes them.
- The rail gains group counts, mono times and an active-row bar; its washed empty state is gone.

### 5.2 Versus direction A (`../../mockup/`)

| Topic | A | D |
|---|---|---|
| The question | Bubble on the column's right edge | Command echo on the left edge, no box |
| Exchange separation | Spacing | Hairline across the column |
| Edges | One text edge (E) | Two: glyphs and bodies on E, labels at E + 30 |
| Start head | Centred mark, greeting and line | Left-aligned on the two edges |
| Composer | Two-row card, 14 px corners, round Send | One-line command line that grows, 10 px corners, square Send, inline hints |
| Scope | Chips in the composer on every view | In the composer on the start screen, in the header in a conversation |
| Run figures | Process line: lookups and time; cost in the action row | Process line: lookups, time, tokens and cost; action row is actions only |
| Follow-ups | Unnumbered rows with the corner glyph | Numbered rows, 1 to 3 from the keyboard |
| Suggestions | Family icon cards | Numbered cards (Alt+1 to 4), family icon at the corner |
| Data voice | Mono for IPs in tables | Mono for every value, time, duration, count in tables and figure |
| Severity legend | Coloured squares and words | Console severity glyphs, words and mono totals |
| Record kind | Neutral data token with Siren or Activity | Shape-coded mark (BellRing, Activity, CircleDashed) with the alert hue, plus the split block |
| Block header | Title and caption | Title, caption, the basis as a token |
| Compact blocks | Always stacked | Paired side by side in a wide lane |
| Prose | 16/26 | 15/24 |
| Keyboard hints | "/ commands · @ scope" text | Keycaps wherever a key acts |
| Rail | Rows and times | Group counts, mono times, active bar, pinned glyph |
| Phone header | One line | Title and a scope line |

What D keeps from A unchanged: the centred 48rem column, the 16 px inset, the 40rem prose measure,
the data lane and the Width preference (SPEC D2, D3), the Panel surface (D6), the hero fit rule and
the glide (D7, D8, D17), the measured focus frame (D10), the trust line copy (D16), the inspector host
(D14), the notice look (D15), the offline line (D23), the copy (D25) and every state in SPEC 6.12.

## 6. Feasibility within the constraints

- **Tokens and themes.** No new token. Every colour above is an existing custom property; the alert
  hue is `--chart-4`, already a data-mark colour. Both themes pass AA by the table in section 4.
- **No new dependency.** Icons are lucide-react 0.456 glyphs the package ships (`ChevronRight`,
  `ChevronUp`, `Sparkles`, `BellRing`, `Activity`, `CircleDashed`, `Pin`, `Clock3`, `Lock`,
  `Database`, `ArrowUp`, `ArrowRight`, `ScanSearch`, `Layers`, `FilePlus2`, `Copy`, `ThumbsUp`,
  `ThumbsDown`, `Ellipsis`, `CircleAlert`, `TriangleAlert`, `Square`, `Circle`, `CircleHelp`,
  `Inbox`, `Siren`, `Hourglass`, `Sunrise`, `Crosshair`, `Gauge`, `BookOpen`, `Library`). JetBrains
  Mono is already self-hosted (`font-mono`). Motion is CSS only (SPEC D17).
- **Lazy, no entry growth.** Every change is inside `webui/src/soc/chat/**`, which loads with the
  chat route; the shell, the nav and `chat-activity/**` are untouched. The keycap and the kind mark
  are two small chat-local components.
- **Blocks keep their data.** Each renderer receives the same block; D changes frames, legends, row
  height, fonts and marks. The only layout addition is the pair rule in `AnswerBlocks`.
- **Buildable classes.** Sizes come from the type scale (`text-2xs` to `text-3xl`; 15/24 prose is
  `text-md leading-6`), radii from the scale (`rounded-sm`, `rounded-md`, `rounded-lg`,
  `rounded-xl`), spacing from the 4 px grid. The only arbitrary values are the two edges, written as
  CSS variables on the lane (`--chat-inset`, and `--chat-label: 30px` for E + 30), like A's.
- **Phone at 390 px.** Header two lines (52 px), column 358 px, no text inset, tables hold Time and
  Kind and scroll the rest under a fade, the command line merges its chips, every field 16 px.
- **Keyboard and screen readers.** Section 3; the new keys go through the one shortcut list, so the
  shortcut sheet and `aria-keyshortcuts` cannot drift.

### Data provenance (nothing invented)

| On screen | Comes from |
|---|---|
| Header scope chips | The engine's scope state (`sourceId`, `timeRange`, `scopes`, `ScopeTarget`), which the conversation summary also stores (`source_id`, `time_range`) |
| Header totals | `ChatConversationSummary.usage_turns`, `total_tokens`, `total_cost`, through the existing `conversationTotal()` |
| Rail group counts, pinned, running, unread | The list already loaded (`pinned`, `status`, `unread`) |
| The question's time | `ChatConversationMessage.created_at` |
| Process line tokens and cost | The turn's usage (today's meta row cost and usage card) |
| Step meter | `ChatStepProgress.done` and `total` (drawn only when `total` is present) |
| Basis token | The basis word today's block caption already shows |
| Legend totals | The sum of each series in the block's own data |
| Kind marks | LOGS's cell words (`@/lib/record-kind`), unchanged vocabulary |
| Records by kind | The `categories` block `log_stats` returns for `group_by: record_kind` (LOGS adds its title to `GROUP_TITLES`; the mockup uses "Records by kind"), labels in LOGS's words; when the agent did not count by kind, nothing is drawn and the prose carries the counts |
| Entity facts and counts | `log_entity.py`'s entity artifact (Window, First seen, Last seen, Matched as; Events, Sources answered) |
| Status and risk cells | Column types `status` and `risk` the table block already declares |

### Files each component restyles

| Component | Files |
|---|---|
| Frame, column, exchange hairline, the two edges | `workspace/ChatWorkspace.tsx`, `message/Transcript.tsx`, `message/lane.ts` |
| Header with scope chips and totals | `workspace/ThreadToolbar.tsx`; reuses `composer/ScopeControls.tsx`, `composer/AccessPopover.tsx`, `composer/chip.ts` |
| History rail | `workspace/HistoryRail.tsx` |
| Question row | `message/UserTurn.tsx` |
| Process line, run log, tokens | `message/RunLog.tsx`, `message/Message.tsx`, `message/format.ts`, `message/UsageCard.tsx` |
| Prose | `ChatMarkdown.tsx` |
| Block frame, basis token, pairs | `blocks/BlockCard.tsx`, `blocks/AnswerBlocks.tsx` |
| Charts and legend | `blocks/charts/CartesianChart.tsx`, `blocks/charts/Legend.tsx`, `blocks/charts/ChartShell.tsx`, `blocks/charts/HBarChart.tsx` (the share layout for at most four categories and the kind marks when the dimension is the record kind) |
| Tables and the Kind mark | `blocks/renderers/TableView.tsx` (new chat-local `RecordKindMark`) |
| Entity, KPI strip, Brief | `blocks/renderers/EntityView.tsx`, `blocks/renderers/KpiGroupView.tsx`, `blocks/renderers/ReportView.tsx` |
| Action row | `message/MetaRow.tsx`, `message/SourcesDisclosure.tsx` |
| Numbered follow-ups and widening rows | `message/FollowUps.tsx`, `message/ZeroResultChips.tsx` |
| Command line | `composer/Composer.tsx`, `composer/ComposerMenu.tsx`, `composer/ComposerOptions.tsx` |
| Start | `starters/StartScreen.tsx`, `starters/StarterCard.tsx`, `starters/CatchUpLine.tsx`, `starters/CategoryPills.tsx` |
| Keys | `shortcuts/shortcut-list.ts` (adds the digit and Alt+digit entries and the `Alt` and digit key tokens), `shortcuts/ShortcutSheet.tsx`; a new chat-local `Kbd` on the Audit inspector's recipe |
| Notices, clarify card, inspector, report panel | As SPEC A (`message/NoticeCallout.tsx`, `message/ClarifyCard.tsx`, `message/StepInspector.tsx`, `report/ReportPanel.tsx`) with D's type and keycaps |

## 7. Risks

1. **Alt+digit and keyboard layouts.** Option+1 to 4 types characters on macOS layouts, and Firefox
   on Linux uses Alt+1 to 9 to switch tabs. Mitigated by acting only in an empty composer, reading
   `event.code`, excluding Ctrl (so AltGr never fires) and keeping the plain digits outside fields as
   the primary path; if review finds a layout where it bites, the Alt forms can be dropped with no
   other change.
2. **Scope moves between the command line and the header.** A first-time user sees the chips in the
   command line on the start screen and in the header afterwards. Same chips, same popovers, and the
   move happens with the first answer, when the header gains its title; still a learnability cost.
3. **Two edges must stay exact.** The design depends on 604 px and 634 px holding everywhere; a stray
   padding breaks the look. Needs the M6 style measurement extended to E + 30.
4. **The alert hue is a new semantic use** of `--chart-4`, and LOGS's SPEC says the Kind cell is
   neutral with the `Siren` glyph, while the Logs explorer already marks alerts with `BellRing`. D
   picks `BellRing` so an alert looks the same in chat, the explorer and the event sheet; LOGS and the
   orchestrator must agree on one glyph and on the hue (the neutral fallback still works, since shape
   carries the meaning).
5. **"Records by kind" depends on LOGS** adding `record_kind` to `GROUP_TITLES` and sending the
   dimension; without it the categories renderer shows a plain bar list.
6. **15/24 prose** departs from SPEC D4's 16/26. It suits short answers; a long Brief read top to
   bottom may feel small to some. Reversible by one class.
7. **Older turns hide their actions**, so the gap above a hairline reads larger at rest than under
   the pointer (64 px). Accepted: it is the existing rule.
8. **Header totals hide below 1,100 px** of conversation; there they stay where they are today, the
   thread menu's first line ("This chat: 12.4k tokens · $0.03").
9. **Pairs** add one layout rule to `AnswerBlocks`; unequal heights are absorbed by stretching, but a
   pair of very different blocks could look unbalanced, hence the four-row limit.

## 8. Open questions for the orchestrator

1. One glyph for alerts across the Console: `BellRing` (the Logs explorer today) or `Siren` (LOGS's
   SPEC)? D recommends `BellRing`.
2. May record kind carry the `--chart-4` hue as a mark, or must it stay neutral?
3. LOGS's title for the record-kind categories block ("Records by kind" in the mockup).
4. Keep the Alt+digit forms, or digits outside fields only?

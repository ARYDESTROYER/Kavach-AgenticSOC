# CHATUI part 1 hand-off to part 2

Round 20, package CHATUI. Part 1 (SPEC 8.1: the frame, the start, the composer and the
inspector host) is built on `r20/chatui` from `d69119f8`. This note says what exists, where part 1
departed from the SPEC and why, what the measurement gate read, and what part 2 must do. The SPEC
(with its 12 and 12.1 resolutions) and `DECISIONS.md` stay binding; nothing here overrides them.

## 1. What exists

### The column (D2, D3)

`message/lane.ts` is the one geometry. `ChatWorkspace` sets, through `laneVars(width,
conversationWidth)`, `--chat-col` (48rem), `--chat-align` (center), `--chat-prose` (40rem),
`--chat-block-ms` (half the space the column leaves), `--chat-lane-max` (48rem, 72rem or 100% for
Comfortable, Wide and Full) and `--chat-wide-max` and `--chat-wide-ms`, which let a wide block leave
the column only where the lane is at least the column plus 8rem (`wideBreaksOut`, decided from the
measured conversation width). Every column element takes `CHAT_COL`
(`max-w-[var(--chat-col,42rem)]`, `[justify-self:var(--chat-align,start)]`); blocks take
`BLOCKS_COL` (`BLOCK_PLACEMENT`); the answer's prose takes `PROSE_COL` on the prose box itself.
Without the variables (the Case Manager embed) the column falls back to 42rem on the start edge and
blocks to the whole lane; `CONTENT_COL` is byte-identical. The hang (`BLOCK_HANG`, `cardHangPx`,
`META_COL`) is gone and a scan test keeps `--chat-inset` and the hang names out of `soc/chat/**`.
The meta row already sits in the column (`CHAT_COL`, no `META_FOLLOWS_WIDE`).

### The frame (5.1, 5.2, D7, D8, D22)

- The conversation section is a size container (`[container-type:size]`) whose four children are
  always the toolbar, the region above (`data-region="above"`), the dock (`data-chat-dock`) and the
  region below (`data-region="below"`); `data-layout` names the layout.
- `workspace/useStartLayout.ts` decides `pending`, `hero`, `docked` or `conversation` in the 5.1
  order, the hero from a 560px conversation with 652px of section height (676px below 45rem), 48px
  more from docked, once per start screen (`startKey` = the transcript epoch), again on a width
  change only while the composer is neither focused nor holding a draft. `pending` lays the
  regions out invisibly for at most 1,000ms, then follows `soc.chat.start-hint` (written whenever
  the list resolves).
- `workspace/useDockGlide.ts` glides the dock's outer box between the hero and the foot (FLIP, 350ms
  on the spring ease), never under reduced motion.
- The restore reveal: a restored thread waits under `RestoringLoader` (`Transcript`'s `revealing`
  prop, testid `restore-reveal`) until the blocks chunk settles, at most 1,000ms; a failed restore
  shows at once. The blocks chunk (`loadAnswerBlocks`, exported by `Message.tsx`) is preloaded at
  idle when the list holds a conversation or a thread restores.
- The hero: `HERO_SPACER` (`clamp(1rem, 40cqh - 16.75rem, 12rem)`, 18.25rem below 45rem) and
  `StartHead variant="hero"` above the dock; `TrustLine` and `StartBody variant="hero"` below it,
  in a region that scrolls when the hero no longer fits. The docked start keeps `StartScreen`
  (head and body together) in the lane and `TrustLine` under the dock.

### The start stack (D7, D10, D16, D37)

`starters/useStartStack.ts` holds the start screen's state (slots, hides and Undo, the hold, the
skeleton floor, Retry, the shown keys); `workspace/StartLayout.tsx` draws `StartHead`,
`StartBody`, `TrustLine` and `DockedStart`; `starters/StartScreen.tsx` is a thin wrapper that keeps
its old API and re-exports the helpers. Ctrl+Z is bound to the head and the body nodes only.
Tiles (`StarterCard`) carry the eyebrow (glyph and `ChatStarter.label`, `aria-hidden`), a fixed
104px height from two columns with a two-line question and a tooltip holding the whole question and
reason; the grid is 2 x 2 in the hero and from 560px. `CategoryPills` are outlined and centre in the
hero; `CatchUpLine` centres there with underlined clauses. `starter-icons.ts` maps `daily_review`
to `Binoculars`; `composer/prompt-library.ts` carries the marker where HUNT adds its promptbooks.

### The composer (D10, D11, D23, D27, D29)

One rounded panel with `shadow-elev1` and 86px at rest in every layout; a 16px question field; a
control row of filled chips (`composer/chip.ts`); Send a 32px circle, neutral while it cannot send;
Stop a dark circle. `COMPOSER_FOCUS_FRAME` is unchanged. `composer/OfflineLine.tsx` and
`composer/useOnline.ts` give the offline line and add its sentence to the field's description.
`field-text.ts` `CHAT_FIELD_TEXT` is on every chat text field (a scan test holds it).

### The toolbar, the rail and the scope line (D11, D12, D35)

`ThreadToolbar` is 48px with its hairline only while the lane is scrolled (`scrolled`, from a
capture listener on the section) and reads "Chat" while the list loads; on a phone (history in its
Sheet) it is 52px with the title over `workspace/ScopeLine.tsx`, one button in the composer's own
scope words that opens the composer's scope editor (`openScopeEditor`) and gets focus back. The
rail lifts New chat (`rail-new-chat`, `shadow-elev1`, the shortcut as `aria-hidden` text) and marks
the Pinned group; the search field keeps `border-input`.

### The inspector host (D14, 5.7)

`workspace/InspectorHost.tsx` holds one record; `Message` opens it through `useInspectorHost()`
and keeps its own per-turn modal sheet only without a host (the embed). The sheet is a SideSheet
inspector at the `record` width, beside the conversation (`beside`, the new additive SideSheet prop)
when `frameWidth - 560 - railZone >= 640`, else modal; it closes on a conversation change and hands
focus back to the Inspect button used. `StepInspector` now loads as its own chunk on the first
Inspect (`LazyStepInspector`).

### Other

`message/AssistantMark.tsx` (24, 32 and 40px, the state forms; used by the start head now, by the
process line in part 2). The user bubble ends on the column's end edge (88%, 80% from 30rem, 14px
corners); Jump to latest is a 32px pill on the column.

## 2. Deviations from the SPEC, with reasons

1. **`message/__tests__/round13-pure.test.ts`** is listed as kept, but its lane block pinned the
   Round 13 hang and 42rem reading measure that D2 and D3 replace; that block was rewritten for the
   column (the rest of the file is unchanged).
2. **`message/__tests__/round14-meta-follows-wide.test.tsx`** is deleted in part 1, not part 2:
   the meta row moved into the column with the column model. A15 in `answer-anatomy.test.tsx`
   (part 2) is its replacement.
3. **`useScrollEdge` is not used for the toolbar hairline**: the toolbar is a sibling of the
   scrolling lane, so `ChatWorkspace` listens for `scroll` in the capture phase on the section and
   reads the lane's `scrollTop`.
4. **`data-chat-start-host`** (the hide toast's anchor) is on the hero's region above, not on the
   section; in the docked start the toast anchors to the lane as before.
5. **The send intent is latched** per transcript epoch: the page consumes an Ask AI, "Ask about
   this" or Ask again intent before its question is sent, so `ChatWorkspace` keeps it for
   `INTENT_WAIT_MS` (4 s). If no turn lands by then (a failed intent), the docked start appears.
   The dock then moves up about 20px (its bottom padding gives way to the trust line), which A41
   asks to avoid; showing the trust line during the wait would instead move the dock when the
   question lands, which every arrival would pay. Left as is and noted for the review.
6. **The phone toolbar title truncates** to one line (D35's two-line toolbar) instead of PW3-2's
   wrap; `HistoryRail.titles.test.tsx` says so.
7. **The rail's New chat has no tooltip**: the shortcut is now visible text beside the label
   (`aria-hidden`, `aria-keyshortcuts` kept), so the tooltip only repeated it.
8. **`message/answer-recency.ts`** is a new file (not in 7.1): the answer recency helpers left
   `StepInspector.tsx` so the transcript no longer pulls the inspector into the route chunk; the
   inspector re-exports them, so its tests read them as before.
9. **The step inspector is lazy** (`LazyStepInspector` in `InspectorHost.tsx`): part 1 grew the
   Chat route (the `Chat` chunk plus the shared `useChatContext` chunk) from 316,606 B to 335,759 B,
   over the 330,000 B budget; with the inspector in its own chunk it reads 325,920 B. The first
   Inspect waits for a small chunk (no visible state; the sheet opens when it arrives).
10. **A failed restore** used to stay on "Restoring conversation" (the conversations hook counts a
    thread as restoring after a failed read); `replace` now checks the failure first. The composer's
    reason names the failure too.
11. **M9's "Chat route"** in `measure-chat.mjs` counts the `Chat` chunk plus the shared chat chunk,
    as the SPEC's "today" column does (316,606 B on `d69119f8`); the whole static closure minus the
    entry's chunks is reported beside it (495,984 B on `d69119f8`), since "the closure" in the M9
    row would not give the today figure. No Vite manifest is built; the script reads the chunks'
    own imports.

## 3. Measurement (part 1)

`measure-chat.mjs` ran M1, M2, M3, M6, M7 and M9 against a production build (stamped as CI builds
it) under `vite preview` and a seeded Demo backend, both themes, on the shared four-CPU machine
(load average 1.7 to 5.2 while it ran: other packages' test runs). Two findings of the first run
were fixed in part 1 (a restored thread flashed the hero and the dock glided back, M1 (b) and (c);
the answer prose began 64px inside the column, M6). The figures are in section 5.

Run it (the sign-in by option or environment variable, never in the file):

    CHAT_MEASURE_USER=<name> CHAT_MEASURE_PASSWORD=<password> \
      node docs/research/2026-12-round20/chatui/measure-chat.mjs --url <console> --label "part 2"

`--only M9` needs no browser and reads `webui/dist`.

## 4. What part 2 must do

In the SPEC 8.2 order; items 1 to 5 are never cut.

1. `ProcessLine` (with `AssistantMark` as its first child), `process-text.ts`, the new order in
   `Message.tsx` (D5), the running states, the run log timeline, `ActionRow` with the phone rule;
   `MetaRow` deleted. The meta row is already on `CHAT_COL`.
2. The one list (D9).
3. `BlockFrame` on `.surface-panel` in the route chunk, the placeholders (`placeholder-geometry.ts`),
   the prose at 16/28 with the lead (`lead.ts`), headings, inline code, the legend, the table cells.
   The prose measure is on the prose box (`PROSE_COL` passed to `ChatMarkdown`); keep it there.
4. Notices' look and roles (D15).
5. The record-kind rendering on LOGS's contract (D18, D32, D33, D34) and the golden test.
6. to 8. (cuttable) the report panel restyle, the sentence-case sweep, the contrast pairs.
9. The Case Manager embed at its widths, its three test files unchanged.
10. Part 2 tests (9.2) including `answer-anatomy.test.tsx` (A15 replaces the deleted
    meta-follows-wide test), `chat-copy.contract.test.ts` (A28) and
    `chat-page.structure.test.tsx` (A31), which part 1 did not write; extend `measure-chat.mjs`
    with M4, M5, M8 and M10 and rerun everything; the after screenshots of 9.5.
11. Docs, amendments, knowledge corpus, console map and `AS-BUILT.md` with the measurement JSON.

Budget notes for part 2: the Chat route has 4,080 B left under 330,000 B, and HUNT's promptbooks
(about 3,000 B of plain data) land in it too. `BlockFrame` moves into the route chunk (D6), so part
2 should look for room first: `StartLayout` and `useStartStack` are about 14 KB minified together,
and `ChatWorkspace` about 15 KB. The entry chunk is unchanged at 316,622 B.

Part 2 also owns: the dock shift on a failed intent (deviation 5) if the review wants it gone; the
`AssistantMark` in the process line and on a phone (A51's second half); the measured one-edge checks
for the mark, the blocks, the action row and the follow-ups label in M6 (part 1 checks the composer,
the start stack, the question bubble and the prose).

## 5. Figures

| Measure | Budget | Part 1 | Notes |
|---|---|---|---|
| M1 CLS, worst of (a), (b), (b) without the hint, (c), (d), warm and throttled cold, both themes | 0.02 | 0.0048 | (d) throttled, light; (b) and (c) read 0.0001 to 0.0006 after the restore fix (were 0.026 to 0.032) |
| M1 composer moves before input, every variant | 0 | 0 | 21 to 23 before the restore fix |
| M2 route header, `#/whats_new` to `#/chat` | 100 ms | 64 to 113 ms | the medians of three measurement runs (3 or 5 timed runs each), both themes |
| M2 route ready | 200 ms | 184 to 247 ms | ready includes the list's resolution (the D8 (a) pre-selection frame), which Round 19's "today" figure did not |
| M3 cold ready | 450 ms | 402 to 568 ms | the same runs; single runs ranged 238 to 677 ms |
| M6 geometry | exact | 97 of 97 checks, both themes | composer 86 px at rest in every layout and size, offline too |
| M7 axe with colour contrast, six states | 0 | 0, both themes | start hero, start docked phone, offline line, settled answer, step inspector, history Sheet |
| M9 Chat route (`Chat` plus `useChatContext`) | 330,000 B | 325,942 B | 316,606 B on `d69119f8`; whole closure 505,178 B (495,984 B) |
| M9 blocks (`AnswerBlocks`, `BlockCard`) | 131,000 B | 125,262 B | unchanged |
| M9 entry | 318,986 B | 316,622 B | unchanged from 316,622 B (CHATUI's 400 B allowance unused) |

M1, M6, M7 and M9 pass. M2 and M3 sit at their budgets and move by more than their margins
between runs on the shared machine (a quiet run read 64/184/402 ms light and 84/205/428 ms dark);
per SPEC 9.4 they are reported here and the orchestrator re-measures them on an idle machine.
Route ready waits for the conversation list (the pre-selection frame keeps the page invisible
until the selection resolves, at most 1,000 ms), so a slower list read moves it directly; the
list is read by `useChatConversations.ts`, which CHATUI does not touch.

The after screenshots of the start screen are `after/01-start-desktop-light.webp`,
`after/02-start-desktop-dark.webp`, `after/05-start-phone-light.webp` and
`after/06-start-phone-dark.webp`, beside `mockup/01`, `02`, `05` and `06`. Against the mockup:
the same composer position (top 350 px at 1440 x 900), column, tiles, eyebrows, pills and trust
line; the phone tiles show their Hide button on a touch screen (no hover), which the mockup
leaves out; the merged phone Scope chip keeps its Round 13 form without the source glyph.

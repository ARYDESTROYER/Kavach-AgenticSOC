# CHATUI critique: the Workspace chat page rebuilt from the ground up

- Reviewed: `docs/research/2026-12-round20/chatui/SPEC.md` (1,486 lines, CHATUI-D1 to D28), the 11
  `before/` captures, the 13 `mockup/` captures and `mockup/chat-mockup.html`, against the code on
  `92ace0fe`, `docs/development/ui-standard.md`, `docs/development/design-system.md`, the 12
  non-negotiables and the LOGS, HUNT, HEALTH and REL specs in this folder.
- Severity: **blocker** (change the SPEC before part 1 starts), **major** (change the SPEC before
  the part that builds it), **minor** (fix in the SPEC or record in AS-BUILT).
- Totals: 2 blockers, 17 majors, 14 minors.

## Verdict

The direction is right and the mockups show a genuinely better page, not a rearranged one. One
centred axis with figures breaking out, a process line that says what the agent did before the
words, data on the Console's Panel surface, a lighter composer and a quieter rail answer the
operator's "sleek, professional, clean" directly, and the SPEC keeps the machine (D1), so #5, #6
and #9 are not at risk: no backend change, no new request, no new dependency, every string still
React text. The code facts are mostly accurate (spot-checked: `ChatMarkdown.tsx:923`,
`ThreadToolbar.tsx:312`, `BlockCard.tsx:956`, `FollowUps.tsx:19-23`, `StartScreen.tsx:172`,
`StepInspector.tsx:449-451`, `lane.ts:171-205`, the seven backlog entries).

Two things must change before any code: the hero's composer position conflicts with the page's
existing first-load selection state (point 1), and the composer focus treatment reverses a
measured, test-enforced accessibility contract (point 2). Beyond those, the main gaps are a
record-kind contract that does not match what LOGS sends, a hero that does not fit at its own
threshold, a Case Manager embed that silently loses its measure, a "beside the transcript"
inspector that is not beside anything at 1280 px, several states without copy, and a design that
still carries too many chip and suggestion grammars to read as calm.

---

## Blockers

### 1. Blocker: on a cold load the composer is drawn docked, then jumps to the hero

**Evidence.** The conversation selection is a tri-state: `activeId` is `undefined` until the
conversation list has loaded, and `restoring` is true for that whole time
(`webui/src/soc/chat/useChatConversations.ts:1184-1188`). While restoring, `ChatWorkspace` renders
the `LoadingState` "Restoring conversation" as the transcript's `replace`
(`webui/src/soc/chat/workspace/ChatWorkspace.tsx:452-454`) and the dock with the composer at the
foot (`ChatWorkspace.tsx:657-691`); `homeActive` needs `activeId === null`
(`ChatWorkspace.tsx:145`). SPEC 5.1 item 1 chooses `hero` only "when the transcript has no turns, no
`replace` and no restore in progress". So for every viewer without history (the first-run
experience) the first frames show the composer at the foot, then, when the list returns empty, the
composer moves about 450 px up into the hero. That move follows no input, so it counts in full
against the 0.02 budget, and it is the same "drawn top-anchored, then moved" pattern Round 19
measured (`docs/research/2026-12-round19/ui/MEASURE.md:231-234`). D8 never mentions the list-load
phase; its item (a) targets the frame width, which is already read before paint (point 20).

**Required change.** Design the pre-selection frame explicitly in 5.1 and D8:

- While `activeId === undefined` and no deep link or send intent is pending, render the
  conversation section with the toolbar only (title "Chat") and the dock and transcript area
  `visibility: hidden`, released when the selection resolves or after 300 ms, the same ceiling as
  D8 (d). Whatever layout the selection picks (hero, docked start, restored thread) is then the
  first one painted.
- Optionally keep a per-viewer layout hint in browser storage (the Round 19 precedent is
  `soc.demo.active-hint`, layout only, guarded reads), so a returning viewer with history gets the
  docked frame at once. If used, list the key in 4.2.
- Add M1 variants: no history, history present, deep link to a message, and an `Ask AI` arrival;
  add A8b: the first committed tree during list load paints no composer position that is later
  changed by anything but input.

### 2. Blocker: the composer focus halo reverses a measured accessibility rule and needs a weakened test

**Evidence.** D10 and 6.10 specify `has-[textarea:focus-visible]:border-ring` plus a 3 px
`ring-ring/15` halo. Round 13 measured exactly this treatment and rejected it: "`ring-2
ring-ring/15` measured 1.23:1 and the border change alone 1.49:1 (light), under its own 3:1 rule"
(`webui/src/soc/chat/composer/Composer.tsx:42-46`, `COMPOSER_FOCUS_FRAME` at `:169`). The test
"draws a focus frame whose changed pixels keep 3:1 against what they were, in both themes
(measured)" asserts that the frame has no alpha (`composer/__tests__/Composer.test.tsx:120-135`,
`expect(COMPOSER_FOCUS_FRAME).not.toMatch(/\/\d+/)` at `:134`). 6.10 says the contrast is
"measured by the existing composer focus test, updated": updating it means softening a gate,
which `AGENTS.md` section 8 forbids. Separately, D10's reason ("today the composer is focused at
rest") is not solved by D10: the composer still takes focus on New chat
(`ChatWorkspace.tsx:270-275`), a focused text field always matches `:focus-visible`, and the
mockup's own hero (`mockup/01`, `mockup/02`) shows the blue edge at rest.

**Required change.** Keep a focus indicator whose changed pixels clear 3:1 in both themes, drawn
once, not doubled: for example a single 2 px `--ring` outline replacing the 1 px border
(`outline-2 outline-ring -outline-offset-1`, no alpha), measured against `--card` and
`--background`. Keep `Composer.test.tsx:120-135` unchanged and passing. Then decide the "quiet at
rest" question separately and say which: either the New chat focus stays (and the hero screenshot
shows the indicator, which is correct), or New chat by pointer does not move focus while
keyboard and shortcut paths still do. Update the mockup to match.

---

## Majors

### 3. Major: the record-kind slot does not match what LOGS sends, and half of it has no data

**Evidence.** D18 (a) renders a Kind chip when a `kind` column's cells are the stored values
`alert`, `event` or `undeclared`. LOGS sends the words: "The cell text is the word (`Alert`,
`Event`, `Undeclared`), code-built, trusted" (`logs/SPEC.md:662-666`). The kind tag on a block's
title row is "shown only when LOGS sets the block's kinds" (6.9), but LOGS defines no block-level
kinds field, and the mockup's entity facts "Record kinds: Alert 3, Event 9" and the KPI tiles
"Alerts" and "Event logs" (`mockup/11`, `mockup/13`) are not in LOGS's entity artifact either (LOGS
adds `record_kinds` to observations, `logs/SPEC.md:684-690`, not to blocks). The vocabulary also
drifts: "Event" (cell), "Event logs" (CHATUI chips and the tag), "Events" (LOGS's filter words,
`logs/SPEC.md:1223`), "Alerts and event logs" (LOGS's "Opened from", `:697`). A19 with hand-written
lowercase fixtures would pass while real answers show no chip. This is the visible half of the
operator's "distinguish between alerts and event logs".

**Required change.** Agree one contract with LOGS before CHATUI part 2 and write it in 4.3: the
cell carries the value or the word (pick one; if the word, D18 matches the three words and JSON
export keeps them), and either LOGS adds a block-level `record_kinds` field and the entity facts
and KPI counts the mockup shows, or the kind tag and those mockup panels are removed. One
vocabulary table (cell word, chip word, tag word, run log chip, export word) shared with LOGS
section 6.3. A19 and A20 read a golden fixture produced by LOGS's backend tests, not a fixture
CHATUI writes.

### 4. Major: the hero does not fit at its own threshold, and the docked fallback is the wrong shape

**Evidence.** At a 600 px conversation the section is 648 px tall; 5.2 puts the composer top at
48 + max(24, 0.28 x 648 - 96 = 85) + 144 = 277 px, so it ends at 365 px; the cards start at 377 px;
with the mockup's own fourth card (a three-line question, `mockup/01`) and `auto-rows-fr` two rows
are about 220 px, so the cards end near 597 px, the pills near 641 px, and the trust line, 16 px
from the foot, sits at 616 to 632 px: they collide or the section scrolls. 5.1 item 3 makes the
whole section `overflow-y: auto`, which scrolls the toolbar and the composer away. D22 and 3.2 D3
make the docked start one column of three cards whenever the height is under 600 px, even at
775 px wide: a 1280 x 720 laptop (about 1280 x 590 of viewport) gets a taller stack in a shorter
screen than today's two columns. A 1366 x 768 laptop sits within a few pixels of the threshold, so
browser chrome decides the layout. On a tablet with Android's resizing keyboard the conversation
height can cross 600 px while the analyst types, flipping hero to docked under the caret.

**Required change.** Choose hero by measured fit: head (9rem) + composer at rest + the reserved
body height + the trust line + margins at most the conversation height, else docked. Add
hysteresis and never re-decide while the composer has focus or a draft; re-decide only on width
change, New chat or a thread change. The docked start keeps today's columns by width (two columns
and four cards from 560 px). If the hero scrolls at all, the scroller is a body wrapper; the
composer never scrolls out of view. Add 1366 x 657, 1280 x 600 and a 1024 x 768 portrait tablet
with the keyboard open to M6.

### 5. Major: splitting `StartScreen` around the composer is underspecified and creates a keyboard conflict

**Evidence.** 5.1 item 7 says `StartHead` and `StartBody` "share its state through the existing
`useChatStarters` controller the host already owns". They cannot: the stack's state is local to
`StartScreen` (geometry `:367-384`, skeleton timer `:429-437`, roving focus `:452-457`, the hide
and Undo map `:506`, the Ctrl+Z listener `:578-587`, pointer and focus hold `:626-627`, the grid
floor `:682-731`, Retry `:751-753`, all in `webui/src/soc/chat/starters/StartScreen.tsx`). The
catch-up line hides a clause with its card (`StartScreen.tsx:46-50`, `visibleCatchUp` at `:348`), so the head
depends on the body's hides. Ctrl+Z is bound on the stack node "anywhere in the stack"; in the
hero the composer sits between head and body, and if the listener lands on any ancestor of the
dock, Ctrl+Z in the textarea undoes a hidden card instead of the analyst's typing. The card grid
is labelled by the greeting heading today; split, its accessible name needs a new source.

**Required change.** Specify a lifted controller (for example `useStartStack`, owned by
`ChatWorkspace`) and list every piece of state it holds; bind Ctrl+Z to the head and body nodes
only, never the dock; name the card list explicitly ("Suggested questions"); keep the hide toast
rule. Add tests: Ctrl+Z in the composer undoes text and never a hide; hiding a card removes its
clause from the head; Undo restores both.

### 6. Major: the "Conversation not found" notice and the retention note disappear in the hero

**Evidence.** Both render through the transcript's `header`
(`ChatWorkspace.tsx:426-447`, drawn at `webui/src/soc/chat/message/Transcript.tsx:829`). A deep
link to a deleted conversation leaves the page with no turns and no restore, which 5.1 turns into
the hero, where "the transcript lane is not rendered" (5.1 item 3). 6.12 still lists "Missing
thread" under "Transcript header".

**Required change.** Give the header a place in the hero (a reserved slot above the mark that
pushes nothing measured, or the docked layout whenever a header exists) and test it (deep link to
a missing conversation shows "Conversation not found" with Dismiss in both layouts).

### 7. Major: the Case Manager chat silently loses its 42rem measure

**Evidence.** `CaseChat.tsx` imports `CONTENT_COL` and `LANE_GRID`
(`webui/src/soc/pages/casedetail/CaseChat.tsx:39`, used for the chip row and the composer at
`:154` and `:175`). 6.1 turns the column class into `max-w-[var(--chat-col,100%)]
justify-self-center` and says "the compact embed sets no variable, so its column is its whole
width"; compact prose has no prose cap (`Message.tsx:735-738`). So in a wide case tab the embed's
prose, chips and composer become full width and centred, with lines far past the 92-character
bound. `CaseChat.width.test.tsx:118-121` pins `max-w-[42rem]`; 9.2 lists it as "assertion updates
only", which would accept the regression. `CaseChat.tsx` is on the "nobody this round" list (7.3),
so the embed cannot set the variable itself.

**Required change.** Keep the embed's measure through the shared class: `var(--chat-col,42rem)`
with the embed's start alignment, or a separate compact class. State the embed's geometry in D20
and keep `CaseChat.width.test.tsx` unchanged.

### 8. Major: the non-modal step inspector is not beside the transcript, and there can be two

**Evidence.** D14 opens `SideSheet` `inspector` at `wide` (46rem, `webui/src/ui/sheet.tsx:71`),
non-modal from a 1280 px viewport (`INSPECTOR_MODELESS_QUERY`, `webui/src/ui/side-sheet.tsx:40`).
At 1280 with the navigation at 240 the conversation zone is 775 px (SPEC 6.1), so a 736 px sheet
covers the transcript, the Inspect buttons and the composer: "Inspect on another step swaps the
record" cannot be clicked. The inspector is rendered inside each `Message`
(`Message.tsx:865-877`, its `inspected` state is per turn), so Inspect on a step of another answer
opens a second sheet. Its relation to an open report split is not stated.

**Required change.** Lift the inspector to one host in `ChatWorkspace` (one record at a time,
swapped by any Inspect); use the `record` width (35rem); make it non-modal only when the chat
frame keeps at least 640 px of conversation beside it (measured from `useChatGeometry`, not the
viewport), else modal; say whether it replaces an open report split or overlays it. Extend A22 to
two answers.

### 9. Major: wide blocks and compact blocks disagree on their text edge at the most common width

**Evidence.** D6 hangs a compact framed block by its 16 px padding so its text starts on the prose
edge, and gives a wide block no hang "because it is centred on the axis". At 1280 with the
navigation at 240 the data lane equals the column (both 736 px, SPEC 6.1 reference widths), so in
one answer a compact KPI panel is 768 px wide with its text on the prose edge and a wide chart
panel is 736 px with its text 16 px inside it. Under Comfortable this is true at every width.

**Required change.** Hang every framed block whose width equals the column (wide blocks when the
data lane is less than the column plus 2rem), or define the data lane as at least the column plus
2rem when there is room. M6 asserts that a framed block's title starts on the prose edge whenever
the block is no wider than the column.

### 10. Major: the restore budget relies on the blocks chunk arriving within 300 ms

**Evidence.** D8 (d) releases the reveal gate at 300 ms "whatever the chunk does"; the 0.178 of the
measured 0.26 (3.4) came from blocks resolving to heights other than their placeholders, and the
transcript follows the bottom while content grows (`Transcript.tsx:667-676`), so a late chunk moves
everything visible. 5.2 asserts "a resolved block lands on its placeholder's box", but today's
placeholders reserve the content height only (chart 280 px, KPI 112 px, 32 px a row,
`Message.tsx:340-390`) while the panel adds a title, a caption that may wrap, a legend and the
padding; nothing verifies the equality. M1 runs on a local production build, where the chunk is
always fast.

**Required change.** Derive each placeholder's height from the block's type and data (row count,
legend presence, caption lines at the measured width, panel padding) and check it in a geometry
test of the renderers that have fixed geometry; keep the gate until the chunk settles with a
1,000 ms ceiling (the toolbar, rail and composer stay usable throughout); run M1 (b) also on a cold
cache with network throttling and keep the 0.02 budget there.

### 11. Major: running states the process line must carry are missing from 5.3 and 6.12

**Evidence.** Today's live header has four states, not one: "Working", "Connection lost. Checking
whether the answer was saved", "Stopping after the current step" and "Waiting for another answer to
finish", plus "≈ N output tokens" while text streams (`webui/src/soc/chat/message/RunLog.tsx:520-535`).
5.3 lists only "Reading your question…", "Choosing lookups…" and "Working · N lookups"; 6.12 files
the waiting sentence as a "Run log note", which it is not. A28 tests only the 6.12 strings, so
these four would not be checked.

**Required change.** List each state in 5.3 and 6.12 with its words (unchanged), where it shows on
the process line, and the mark's form for each (recovering, stopping, waiting); add them to
`chat-copy.contract.test.ts`.

### 12. Major: the offline line promises what the page does not do, and its block can be wrong

**Evidence.** The copy "You're offline. Questions send when the connection is back." says the
question will send itself; D23 says "nothing is sent automatically". `navigator.onLine` is false
whenever the machine has no network connection, including a seeded Demo on the same machine with
the network off, where the backend is reachable; D23 would then block every Send. The block reason
also becomes the field's placeholder (`Composer.tsx:692`), and a sentence that long wraps a
narrow composer past the 88 px rest height, which is why the short placeholder exists
(`Composer.tsx:142-146`), while repeating the line above it.

**Required change.** Copy that matches the behaviour, for example "You're offline. Send again
when the connection is back." Show the line, but let Send try (the existing failure path explains
a real failure), or block with a visible "Send anyway"; keep the normal placeholder while offline
(the line and the field description carry the reason). Test both the placeholder and the 88 px
rest height while offline.

### 13. Major: "drawn as the Callout draws" would add live regions the chat forbids

**Evidence.** The design-system `Callout` gives `error` `role=alert` and `warning` `role=status`
and has only `warning`, `error` and `intro` (`webui/src/design-system/callout.tsx:59-80`); `intro` is
a dismissible first-run note (`:7-8`). D15 wants a "neutral" look for stopped and unsupported,
which is no Callout intent, and a builder who reuses `Callout` would turn every failed answer in a
restored thread into an alert, breaking 9.3 "the announcer as the only live region". Today's
notice is `role=note` (`NoticeCallout.tsx:74`). A17 checks only the look.

**Required change.** State that `NoticeCallout` copies Callout's classes only and keeps
`role=note` with no `aria-live`; define the neutral wash with existing tokens; A17 asserts the role
and the absence of live attributes in a restored thread with a failed turn.

### 14. Major: phones still zoom on the history search, and the search field loses its edge

**Evidence.** D4 raises only the composer to 16 px. The history search field is `text-sm` (13 px)
and takes focus as soon as the phone's History sheet opens
(`webui/src/soc/chat/workspace/HistoryRail.tsx:35`, `:560-570`), so iOS zooms the page on every
History tap; the inline rename, Clarify "Something else…", the feedback comment and the prompt
library search are the same. 6.11 also draws the search field with `border-input/55`, below the
3:1 control edge that 6.3 itself requires for that field (today it is the full `border-input`).

**Required change.** Every text field in chat at `text-lg` on coarse pointers or below the `sm`
breakpoint; keep `border-input` at full strength on the search field; a test for both.

### 15. Major (design): too many chip and suggestion grammars for a calm page

**Evidence.** One answer screen now carries six chip styles: composer chips (`h-7` bordered,
6.10), run log chips (`h-5`, filled, no border, 6.7), the Kind chip (`h-5`, bordered on
`bg-background/60`, 6.9), the kind tag (`h-5`, filled, 6.9), category pills (`rounded-full` ghost,
6.4) and zero-result chips (`SUGGESTION_CHIP`, `FollowUps.tsx:19-23`). Suggested questions appear
in five forms: cards, pills, catch-up clauses, follow-up rows and zero-result chips. In the
mockup the 2 x 2 cards are ragged (`mockup/01`: the third card carries empty space because the
fourth wraps to three lines), the same fault D9 cites against chips. This is the main thing
standing between "rearranged" and "calm".

**Required change.** Three token styles at most: a control chip (composer, the Read-only and Scope
chips), one data token for every read-only value (run log parameters, the Kind chip and the kind
tag become one style, the icon optional), and the ghost pill for categories. Zero-result
suggestions join the follow-up list as rows with their own glyph and the "Widen the search:"
prefix, so the answer ends in one list. Keep the "Follow-ups" label or the hairlines, not both.
Re-render mockup 01 with one-line card reasons and a fixed two-line question clamp only if the full
question stays in the card's accessible name and tooltip; otherwise try rows for the start
suggestions too and choose by side-by-side screenshots.

### 16. Major (design): prose headings are smaller than the prose

**Evidence.** 6.2 sets level-1 headings at 16/24 and level-2 at 15/22 under 16/26 body text, so a
section heading in a Brief or report answer is the size of, or smaller than, the paragraph under
it (today's inversion, `ChatMarkdown.tsx:768-770`, carried forward rather than fixed). Inline code
stays 13 px mono inside 16 px prose (`ChatMarkdown.tsx:671`, `:708` at `text-xs`, 6.2 says
`text-sm`).

**Required change.** Level 1 `text-xl` (18/24, 600), level 2 `text-lg font-semibold` (16/24),
level 3 `text-lg font-medium`; inline code at `text-base` (14 px). Add a long Brief answer to the
mockup and the after screenshots so the hierarchy is reviewed.

### 17. Major: the docs and the REL hand-off are incomplete

**Evidence.** 10.1 omits sections of `docs/analyst/chat.md` that describe changed UI: "Suggested
questions" (86), "Catching up in an open conversation" (160), "Ask a question" (186), "Live steps
and Type out answers" (349), "Leave and come back" (405), "When nothing matched" (517), "Sources,
citations, and console links" (882), "Tokens and cost" (946; "the meta row" at 975), "Add to a
report" (1106; "meta row" at 1112), "The report panel" (1125) and "Conversation history" (1230).
REL asked for the steps to reach each capture state and confirmation that `investigate-logs` and
`workspace-chat` stay reachable (`rel/SPEC.md:1160-1172`); 10.7 gives neither. REL's What's new
plan already names the highlight `chat-page`, "The chat page, rebuilt", with a finished answer
with a table (`rel/SPEC.md:1222-1225`); 10.6 proposes "A calmer, sharper chat" with the hero and a
chart. Every chat round since 12 records its changes as chat-revamp SPEC and BLOCKS amendments
(A69 to A74, BLOCKS 36 to 40); D5, D6, D9 and D18 change block and turn chrome with no amendment
planned. `ui-standard.md:333` keeps `chrome="framed"` KPI tiles "for the chat answer blocks",
which 6.9 changes.

**Required change.** Add the missing sections to 10.1; give REL the capture steps (questions, the
slowed stream, the inspector state) in 10.7; adopt REL's highlight id and title and supply only
details and alt texts; plan chat-revamp amendment A75 and BLOCKS amendment 41 in part 2; update
`ui-standard.md:333`.

### 18. Major: part 2 is too large for one part and has no cut rule

**Evidence.** Part 2 is about 40 source files, 30 test files, 250 lines of docs, the knowledge
regeneration, the measurement rerun and the screenshots, and it waits on LOGS part 1 (8.2). It also
carries two pieces of new state plumbing this critique adds (one inspector host, point 8; the
placeholder geometry, point 10). HUNT has cut rules (`hunt/SPEC.md:2180`); CHATUI has none.

**Required change.** Order part 2 by value and name the cut line: D5, D6, D9, D15 and D18 never cut;
the report panel restyle (6.11), the D28 sentence-case sweep and the inspector move (D14) go to a
follow-up commit before integration if part 2 overruns. Consider moving the inspector host to part
1, which already touches `ChatWorkspace` state.

### 19. Major: the tests cannot catch the promises the SPEC makes

**Evidence.** A7, A8 and A9 rely on jsdom geometry stubs, which have no layout, so they assert
classes, not the absence of movement; A31's jsdom axe cannot compute colour contrast, so "both
themes by class" proves structure only; M1, M6 and M7 are run by hand. The tests the points above
need are absent (pre-selection frame, Ctrl+Z in the composer, missing-thread notice in the hero,
embed measure, two-answer inspector, notice roles, coarse-pointer field sizes).

**Required change.** Make `measure-chat.mjs` a gate of both parts: it exits non-zero over any
budget and writes its JSON into AS-BUILT; rename A31 to a structure check and make M7 the theme
check; add the tests named in points 1, 5, 6, 7, 8, 13 and 14 to 9.2.

---

## Minors

### 20. Minor: D8 (a) names the wrong cause

`useChatGeometry` already reads the frame in a layout effect before paint
(`webui/src/soc/chat/workspace/useChatGeometry.ts:158-176`), and `StartScreen` measures its own
width and lane height the same way (`StartScreen.tsx:367-384`). The measured first-load shift comes
from the list-load phase (point 1), the bottom-anchored stack growing as cards land, and block
placeholders (point 10). Correct 3.1 and D8 so the builder fixes the causes, not a read that is
already synchronous.

### 21. Minor: smaller code-fact and coordination errors

- Appendix B: `render-mockup.mjs` renders 16 combinations (4 views, 2 devices, 2 themes), not 32.
- 6.12 files "Waiting for another answer to finish" as a run log note; it is a header state
  (point 11).
- D19 and 7.4 name `HUNT_PROMPTS` and a marker at the end of `STARTER_PROMPTS`; HUNT imports
  `HUNT_PROMPTBOOKS` and spreads them after the Hunt starters, `prompt-library.ts:196-199`
  (`hunt/SPEC.md:1774`). Put the marker where HUNT will spread and use HUNT's name.
- D28 says chat leaves the guard backlog; `guard-allow/UIX.json` still holds a chat entry
  (`soc/chat/blocks/charts/rebin.ts`, `direct-date-format`). Say so or clear it.
- 6.2 calls the Kind chip "the only 11 px content" while the rail's group labels and times and the
  run log chips are `text-2xs` too.

### 22. Minor: the mockup and the text disagree in places the builder will copy

The toolbar title sits on the conversation's left edge in every desktop mockup, D11 puts it on the
column's start edge, and 6.11 gives `pl-5`; pick the column edge and redraw. The phone answer
(`mockup/08`) shows "Sources 1" in the action row, which the narrow rule moves into ⋯. The running
mockup (`mockup/09`, `mockup/10`) draws three skeleton prose bars that no text defines; they would
themselves jump when prose starts, so remove them or specify them with a budget. The entity facts
in `mockup/11` and `mockup/13` depend on point 3.

### 23. Minor: the trust line repeats the Read-only chip and floats away from the composer

In the hero it sits at the page foot, about 350 px below the composer it qualifies, and its first
word repeats the composer's Read-only chip. Place it 8 px under the composer in both layouts and
shorten it to "Answers can be wrong. Check the evidence."

### 24. Minor: hero placement and the catch-up line

The hero composer's centre lands at about 46 to 50% of the conversation height in `mockup/01`, so
the stack reads low; tune the clamp so it sits near 40%. A catch-up line longer than the two
reserved lines grows upward and moves the mark and greeting; clamp it to two lines with the full
text available on the clauses.

### 25. Minor: the process line's "what" needs rules for model steps, failures and counts

Build it from tool steps only (never "Thinking", "Writing the answer", "Continued the answer (part
2)" or the quiet notes, `RunLog.tsx:89-105`); say whether a failed step's label counts; "and N more"
counts distinct labels while the figures count lookups, so write one example with both to show the
reader is not misled ("Counted cases, searched logs and 2 more · 6 lookups").

### 26. Minor: the width preference changes meaning for stored choices

A stored Comfortable now caps charts at 46rem instead of 64rem, and at an 888 px lane Wide and Full
width give the same result while both are offered. Tell viewers in the What's new details and
known limitations, and show the View group only where the three choices differ, or say why two
identical choices are acceptable.

### 27. Minor: the assistant mark is a generic sparkle

Sparkles is the industry's stock "AI" glyph; the Console already has its own mark in the shell's
brand tile. Q4's recommendation is defensible for 0.2.1, but name the branded mark as the target
in known limitations and keep the tile `aria-hidden`.

### 28. Minor: phone details

The category pills scroll sideways with no edge fade, so `mockup/05` reads as a clipped "Report"
pill; use the existing scroll-edge fade. The docked start still leaves an empty band above the
stack (about 140 px in `mockup/05`), the defect 3.4 cites for `before/10`; hide the mark below a
600 px lane height as the greeting already hides below 480. The New chat shortcut text must follow
the platform (Ctrl+Shift+O off Apple systems); `mockup/01` shows ⇧⌘O on a Linux render.

### 29. Minor: chunk budgets need the other packages' share

HUNT's promptbooks spread lands in the Chat route closure M9 measures against 330,000 B; the
blocks budget leaves about 2.7 KB for the panel frame, the record-kind renderer and the sentence
case work; the idle preload fetches about 125 KB on every Chat mount, including new chats on a
phone. Record HUNT's share in the budget, and preload only when the conversation list shows at
least one conversation or a thread is restoring. M3's 400 ms budget sits under today's measured
437 ms worst with no stated change that would bring it down.

### 30. Minor: arrivals with a send intent should skip the hero

Ask AI entity chips, the palette's Ask AI and "Ask about this" open Chat with a question about to
send; with the hero they show the start stack for a moment, then glide. Open them directly in the
conversation layout.

### 31. Minor: new colour pairs are not in the contrast gate

The kind tag's `text-muted-foreground` on `bg-background/70` over `.surface-panel`, the Kind chip's
edge, the process line's muted figures and the disabled Send are new pairs; add them to
`gate-contrast.mjs` in both themes.

### 32. Minor: the known-limitations list mixes behaviour and limits

"The message box moves to the foot when the first question is sent" is the design, not a
limitation. Add the real ones: offline detection follows the browser's own signal, stored widths
changed meaning (point 26), and the branded mark is not used (point 27).

### 33. Minor: the glide must move the dock box, not the composer inside it

The dock is an `overflow-hidden` box kept for the scrollbar gutter
(`ChatWorkspace.tsx:657`); a transform on the composer inside it is clipped for the whole 350 ms.
Say that `useDockGlide` transforms that outer box.

---

## On the open questions

- Q1: agree with a hero on desktop and a docked start on phones, but by measured fit with
  hysteresis (point 4), not by the 560 x 600 thresholds alone.
- Q2: agree; keep Full width as the default.
- Q3: keep the trust line, under the composer, without "Read-only" (point 23).
- Q4: acceptable for 0.2.1; record the branded mark as the target (point 27).
- Q5: agree, with the sections of point 17 added.
- Q6: agree; one list for follow-ups and zero-result suggestions (point 15).
- Q7: for LOGS, agreed.
- Q8: agree; no hunt renderer this round.

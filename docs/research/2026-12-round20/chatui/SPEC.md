# CHATUI: the Workspace chat page, rebuilt from the ground up (Round 20)

- Package: **CHATUI**, one of five Round 20 packages (LOGS, HUNT, CHATUI, HEALTH, REL).
- Branch: `claude/round20`, from `92ace0fe` (Round 19's merge into `Testing`). Product: the untagged
  0.2.1 Testing candidate, released to `main` after this round (R20-D1). Everything here must be
  release-ready.
- Folder: `docs/research/2026-12-round20/chatui/`: this SPEC, `CRITIQUE.md` (the independent
  critique), `before/` (11 screenshots of today's page and the script that took them), `mockup/`
  (the static mockup `chat-mockup.html`, its 16 screenshots and the script that renders them).
- Revised after the critique: every blocker and major is resolved in this text and, where the
  critique asked for design changes, in the mockup and its screenshots; section 12 lists every
  point with its resolution.
- Binding orchestrator decisions: R20-D1 (folds into 0.2.1, KV-only storage, additive mappings, no new
  runtime dependency without a justified decision) and R20-D5 (the 12 non-negotiables hold). The
  entry chunk budget (318,986 B, `webui/src/soc/__tests__/bundle-first-paint.test.ts`) holds
  (CHATUI's allocation is 400 B and it expects to use none); new work is lazy; axe 0 in both
  themes; British spelling under the copy guard; the console grammar guards pass.

---

## 1. Scope and non-goals

### 1.1 The operator's words and what this package does with them

| The operator said | What CHATUI does | Decisions |
|---|---|---|
| "rework the chat page ground up" | Rebuilds the EXPERIENCE of `#/chat`: the page frame and the conversation geometry, the history rail, the toolbar, the start screen, the message anatomy (question, process line and run log, answer, blocks, actions, follow-ups), the blocks' frame, the composer, the report panel's look, the step inspector, and every state (list loading, empty, restoring, streaming, error, stopped, rejoined, offline) at desktop and phone sizes. | D1 to D29 |
| "make it sleek, professional, clean and appealing to the eye" | One centred conversation axis instead of a left reading column and a bubble 1,000 px away; a hero start screen instead of a two-thirds empty canvas; answers that begin with one quiet line saying what the agent did; data on the Console's own Panel surface; a lighter composer; a quieter rail; one text edge for every line; three token styles instead of six; fewer competing edges and colours. | D2, D5, D6, D7, D9 to D13, D29 |
| "Thats important." | The mockup (section 6.15, `mockup/`) is the bar the build is reviewed against, screenshot by screenshot, in both themes at desktop and phone sizes. | D26 |
| "the new UI UX looks excellent" | Chat adopts the Round 14 to 19 grammar the operator liked (Panel modules, hairlines, the type scale, the side sheet kinds) rather than inventing a chat-only look. | D6, D14 |
| "hopefully the chat agent can distinguish between alerts and event logs" | LOGS makes the agent and its data tell them apart; CHATUI gives that distinction a visible place: the Kind column of log tables drawn as a data token with its glyph, and the kind filter of a lookup named in the run log, in one vocabulary shared with LOGS (4.3). | D18 |
| "The 6am one and stuff" (HUNT) | CHATUI keeps the slots HUNT's promptbooks and the `daily_review` starter arrive in (the Hunt pill, the library, the starter card), with nothing new to build on HUNT's side. | D19 |
| "share screenshots occasionally" | `before/` and `mockup/` now; the after screenshots at the end of each part (section 9.5). | D26 |
| "ensure all updated docs and things are in place" | Section 10: the Help Center chat page and the UI standard's Conversation workspaces section updated in part 2, the chat-revamp SPEC and BLOCKS amendments, and the inputs REL needs for the CHANGELOG, known limitations, the What's new entry and its capture steps. | D27 |

### 1.2 In scope

- `webui/src/soc/pages/Chat.tsx` (read; expected unchanged) and everything under
  `webui/src/soc/chat/**` that draws something: `workspace/`, `message/`, `starters/`, `composer/`
  (look and layout only), `blocks/` (the frame, the header, the record-kind rendering), `report/`
  (the panel's look only; exports already write the Kind cell's word, 4.3), `empty/`, `shortcuts/`
  (unchanged list).
- The Case Manager chat embed inherits the new message anatomy through the shared components, at its
  compact sizes and its own 42rem start-aligned column (D20). Its host,
  `webui/src/soc/pages/casedetail/CaseChat.tsx`, is not edited.
- One additive prop on the shared side sheet, `webui/src/ui/side-sheet.tsx` (`beside`, D14), so the
  chat decides the step inspector's modality from its own geometry.
- One backend TEST file and the golden fixture it writes (`backend/tests/test_chat_record_kind_golden.py`,
  `webui/src/soc/chat/blocks/__fixtures__/record-kind.golden.json`, 4.3), so the record-kind
  rendering is tested against what LOGS's code produces. No backend product code changes.
- The documents that describe this UI one to one: `docs/analyst/chat.md` (the sections named in
  10.1), `docs/development/ui-standard.md` "Conversation workspaces" and its KPI chrome sentence
  (`:333`), and the chat-revamp SPEC and BLOCKS amendments (A75, BLOCKS 41) (D27).

### 1.3 Non-goals

- No change to the stream protocol, the turn runner, the engine hooks or the data client:
  `stream-events.ts`, `chat-stream-events.contract.json`, `ndjson.ts`, `turn-runner.ts`,
  `chat-api.ts`, `useChatEngine.ts`, `useChatConversations.ts`, `useChatContext.ts`,
  `useEarlierMessages.ts` are read only for CHATUI (section 7.3).
- No backend product change (the one test file above only reads LOGS's code). No new route, model,
  config key, audit action, SSE topic, KV namespace, index, table or mapping. No new runtime
  dependency (backend or webui). No change to `theme.css` tokens.
- No new answer block type and no schema change of CHATUI's own. The record-kind values arrive from
  LOGS (section 4.3); CHATUI only renders them.
- The working indicator (`webui/src/soc/chat-activity/**`), the navigation, the command palette, the
  Reports library route and the shell are untouched.
- Behaviours are kept. The only deliberate removals are listed in 3.3, each with its reason.
- `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `CHANGELOG.md`, `docs/releases/**`, `Journal.md`: REL
  and the orchestrator (section 7.3).

---

## 2. Decisions

Each decision states what and why. "Supersedes" names an earlier contract this one replaces; the
UI standard is amended in part 2 (D27).

**CHATUI-D1. Rebuild the experience, keep the machine.** Every hook, the turn runner, the NDJSON
reader, the stream events and every API stay as they are; the components that draw them are
rebuilt. Reason: the operator asked for a page that looks and feels new; the machine underneath has
eleven rounds of hardening (rejoin, idempotency, untrusted-data fencing #9, one engine #5) that a
rewrite would put at risk for no visible gain.

**CHATUI-D2. One centred conversation column, one box edge and one text edge.** Every element of a
conversation sits in one column, `--chat-col` = 48rem (768 px), centred in the lane. Boxes (the
composer, start cards, notices, compact framed blocks, the clarify card, follow-up rows, the
question bubble's right edge) sit on the column's edges. Text that is not inside a box (the process
line, the run log, answer prose, the quiet lines, the action row, the follow-ups label, the start
head) is inset by `--chat-inset` = 1rem from a 40rem conversation (0 below it, on a phone), so it
starts where the text inside a box starts: every box pads its text by 16 px. The result is one text
edge for prose, panel titles, table cells, card questions and the composer's text, with no negative
margins and nothing hanging into the gutter. Answer prose keeps its own measure from the text edge,
`--chat-prose` = 40rem (640 px, about 86 to 89 characters a line at 16 px Inter). Wide blocks
(charts over time, wide tables, timelines, heatmaps, Briefs) break out to the data lane, centred on
the same axis and never narrower than the column (D3), so a wide block as wide as the column has its
text on the text edge too. Supersedes the Round 13 left-anchored 42rem reading column with the user
bubble on the lane's right edge (`webui/src/soc/chat/message/lane.ts:1-32`, `:78`) and its 13 px
block hang (`lane.ts:98`). Reason: at 1440 x 900 today the prose starts at x = 538 and the question
ends at x = 1406 (before/03), so the eye zigzags across 870 px between a question and its answer, and
two thirds of the lane beside the prose is empty while a chart below it fills the lane. Every
assistant studied centres one column (Appendix A); a centred axis with wide figures breaking out
reads as a document, which is what an analyst's answer is. Putting the inset on text rather than a
hang on boxes keeps compact and wide blocks on the same text edge at every width (critique point 9).

**CHATUI-D3. The Width preference now governs only how far data may break out.** The stored values
and their names stay (`comfortable`, `wide`, `full`, `UserPrefs.misc.chat_lane_width`,
`soc.chat.lane`); their caps become 48rem (the column), 72rem and the whole lane (`lane.ts:171-175`
today 64rem, 88rem, 100%). Full width stays the default (Round 12 D18, the operator's ask "Chat does
not use the full width when the side menus are collapsed"): with the menus collapsed, charts and
tables still fill the screen. The hints change to words about data: Comfortable "Charts and tables
stay in the column", Wide "Charts and tables wider, centred", Full width "Charts and tables fill the
space (default)". `laneWidthChoiceMatters` (`lane.ts:195-205`) answers true when the lane is wider
than 48rem (768 px), where Comfortable starts to differ. Between 48rem and 72rem of lane, Wide and
Full width give the same result and both stay offered: the preference is stored per viewer and
follows them to every screen they use (`UserPrefs.misc`), so a choice made on a laptop takes effect
on their wide monitor, and hiding Wide on the laptop would hide a setting that matters elsewhere;
the hints say what each does. A stored Comfortable now caps data at 48rem instead of 64rem; What's
new and the known limitations say so (10.5, 10.6). A block's own Full width toggle stays
(`blocks/renderers/full-bleed.ts`), offered under Comfortable and Wide. Reason: text never followed
the lane (prose kept 38rem since Round 13); the preference only ever changed how wide data could be,
so it now says so.

**CHATUI-D4. A larger reading size, and no field that makes a phone zoom.** Answer prose 16/26
(`text-lg leading-relaxed`), up from 15/24 (`ChatMarkdown.tsx:923`); prose headings above the body
size (level 1 18/24, level 2 16/24 semibold, level 3 16/24 medium, 6.2) and inline code at 14 px;
the question bubble 15/22 (`text-md`); the composer's text 16/24. Every other text field in chat
(the history search, the inline rename in the rail and the toolbar, Clarify's "Something else…",
the feedback comment, the prompt library search, the promptbook value fields, the report title and
notes) takes the shared class `CHAT_FIELD_TEXT` (`text-lg sm:text-sm
[@media(pointer:coarse)]:text-lg`): 16 px on a touch screen or below the `sm` breakpoint, its
desktop size otherwise. The Case Manager embed keeps `text-sm` prose (its host's size). Reason:
16 px is the body size of every assistant studied, it is the size below which iOS Safari zooms a
focused field (the history search takes focus as the phone's History sheet opens,
`HistoryRail.tsx:474`), and at the 40rem prose measure it keeps the line length inside the UI
standard's bound.

**CHATUI-D5. An answer begins with its process line.** Each assistant turn opens with one 24 px line:
a 24 px assistant mark, what the agent did in the run log's own words ("Counted cases",
"Investigated an entity, searched logs"), and the figures ("1 lookup · 143 ms"). While the turn runs
the same line carries today's live header unchanged (`RunLogHeader`, `message/RunLog.tsx:516-578`):
its state ("Working", "Connection lost. Checking whether the answer was saved", "Stopping after the
current step", "Waiting for another answer to finish"), the lookup count, and on the right the
running tokens and cost and, while text streams, "≈ N output tokens"; the mark takes a form for each
state (5.3). The run log is expanded under it; when the answer starts it collapses in place and the
line stays the first line of the answer. Supersedes the Round 13 rule
that the run log folds into the meta row under the answer (`MetaRow.tsx:5-25`; ui-standard
"Turns"). Reason: one fixed place for "what did the agent do" (Microsoft Security Copilot shows its
process log under the prompt, CrowdStrike Charlotte AI its "Show Response Details"); today the log
sits above the answer while it runs and jumps below it when the answer lands, a move the reader
sees, and the provenance of every figure is easier to trust when it is read before the figures.

**CHATUI-D6. Blocks sit on the Console's Panel surface.** A framed answer block is a
`.surface-panel` (14 px corners, tinted, no border, `theme.css:1722-1747`, the same recipe as
`Panel`), padded 16 px at the sides, its title row a 14 px semibold title, a 12 px caption and the ⋯
menu. A `report` block (a Brief) is a document: its title is 18/24 (`text-xl`) and its sections
carry 16/24 semibold headings with no inner frames (6.9). A `kpi_group` draws the Overview's strip
tiles divided by hairlines (`KpiTile chrome="strip"`), not the framed tile with an icon chip.
Supersedes `rounded-lg border border-border/70 px-3 pb-3 pt-2` (`blocks/BlockCard.tsx:956`), the
13 px hang (`lane.ts:98`) and `chrome="framed"` in chat (`KpiGroupView.tsx:247`). No block hangs:
a compact block is the column's width and a wide block the data lane's, and the 16 px padding puts
their text on the text edge whenever the block is no wider than the column (D2). Reason: the
operator praised the Round 14 to 19 grammar, whose every module is a Panel; an answer's chart now
looks like the same chart on a dashboard, and the panel's remapped tokens (`--muted`, `--hover`, the
semantic text steps) are already contrast-measured on it.

**CHATUI-D7. A hero start screen where it fits.** A new chat whose conversation is at least 560 px
wide and tall enough to hold the whole hero (the measured fit of 5.2, 608 px of conversation section
at the hero's minimum) shows, centred on the axis: the assistant mark (44 px), the greeting (24/30),
the catch-up or capability line, the composer, the trust line 8 px under it, the suggestion cards
(2 x 2, each the same fixed height) and the category pills. When the first question is sent, the
head and the suggestions unmount and the dock (the composer's outer box, the same DOM node in the
same DOM place, 5.1) glides to the foot: a CSS FLIP of 350 ms on the spring curve, nothing under
reduced motion. Where the hero does not fit, or the transcript has a header to show (a deep link to
a missing conversation), the start keeps today's bottom-anchored form above the docked composer
(D22); when a send is already on its way (an Ask AI chip, "Ask about this", Ask again) the page opens
straight in the conversation layout with the composer at the foot. The layout is decided once per
start screen and never re-decided while the composer has focus or holds a draft (5.1).
Supersedes Round 13 D6 "nothing moves when the first question is sent" for the hero. Reason: today
two thirds of a 1440 x 900 conversation are empty above the stack (before/01, before/02); the hero
puts the composer, the one control that matters on an empty chat, where the eye lands. The move
happens only in answer to the analyst's own Send, so it is expected, it is excluded from layout
shift (it follows input) and it never moves under a reader.

**CHATUI-D8. No first-load layout shift, by design.** The frame width is already read before the
first paint (`useChatGeometry.ts:158-176`); the shifts measured in 3.4 come from three other places,
and each gets a rule. (a) **The list-load phase.** While the conversation list is loading
(`activeId === undefined`, `useChatConversations.ts:1184-1188`), whatever arrives with the page (a
deep link, a send intent), the conversation section paints its toolbar only (title "Chat"); the
transcript region and the dock are `visibility: hidden` until the selection resolves, at most
1,000 ms, so the first composer position painted is the one the selection picks (hero, docked
start, conversation or restored thread).
A per-viewer layout hint in browser storage (`soc.chat.start-hint`, layout only, 4.2) picks the
layout shown if the ceiling passes first. (b) **The hero's composer** depends only on the
conversation's height: the head above it has a fixed height with its content top-aligned and its
line slot reserved (two lines, three below a 45rem conversation), and everything below the composer
grows downward. (c) **The suggestions** have a fixed height: in two columns every card is the same
height (a two-line question and a one-line reason), so the grid reserves its exact box from the
first frame (skeletons shown after the existing 600 ms, `StartScreen.tsx:172`). (d) **A restored
conversation** keeps the "Restoring conversation" loader over its transcript until the transcript is
scrolled to its end and the blocks chunk has settled, at most 1,000 ms. (e) **Block placeholders**
are the real panel frame with the block's real title and caption and a body box whose height comes
from the block's type and data (5.2), so a resolved block lands on its placeholder's box. (f) The
blocks chunk is preloaded at idle when the conversation list shows at least one conversation or a
thread is restoring (a new chat on a phone fetches nothing it does not need). Budget: CLS at most
0.02 (the UIX budget, not the 0.1 every-page budget) for `#/chat` without history (the start) and
with it (the newest conversation restores), for a deep link to a message and for an Ask AI arrival,
both themes, desktop and phone, on a warm cache and on a cold cache with network throttling (9.4
M1). Reason: Chat
read 0.102 in Round 19 (`docs/research/2026-12-round19/ui/MEASURE.md:150-151`, `:231-234`: the start
stack is drawn top-anchored, then moves to the bottom, then grows upward), and a restored thread
measured 0.26 in this package's own run (3.4).

**CHATUI-D9. An answer ends in one list.** Up to three follow-up rows under a "Follow-ups" label in
the column, each a full-width 36 px button with the ↳ glyph and the question, an arrow shown on
hover and focus, and no hairlines (the label and the glyphs make the list; a hover wash shows the
target). The zero-result suggestions join the same list as rows after the follow-ups, each with the
`ZoomOut` glyph and the muted prefix "Widen the search:" before its text; they still render when the
viewer turned follow-ups off, and they still only append (they arrive after the answer,
`ZeroResultChips.tsx:12-16`). Supersedes the wrapping chip row (`message/FollowUps.tsx:19-23`, `:58`)
and the zero-result chips. Reason: three chips of uneven length wrap into ragged lines (before/03,
before/08); a list reads as choices, is a larger target and matches Perplexity's "Related" pattern
the operator's peers know; one list instead of two grammars is calmer (critique point 15).

**CHATUI-D10. A lighter composer, with today's measured focus frame.** One card: `bg-card`, a 1 px
`border-input` edge at full strength (3.27:1, the measured control edge), 14 px corners
(`rounded-xl`, the radius of a contained editor), `shadow-elev1` as the one resting shadow in the
chat (it floats over the transcript's fade), a 16 px textarea, one control row with the circular
32 px Send. Focus keeps `COMPOSER_FOCUS_FRAME` byte for byte (`Composer.tsx:169-170`): the 1 px
border turns ring colour and a solid 1 px ring draws outside it, which reads as one 2 px edge and
whose changed pixels clear 3:1 in both themes; the measured test (`Composer.test.tsx:112-135`) stays
unchanged. The translucent halo this SPEC first proposed is withdrawn: Round 13 measured
`ring-ring/15` at 1.23:1 (`Composer.tsx:42-46`). New chat keeps moving focus to the composer by
pointer, keyboard and shortcut (`ChatWorkspace.tsx:270-275`), because the next thing the analyst
does is type; the hero therefore shows the focus frame after New chat, which is correct, and a cold
load (which moves no focus) shows the quiet 1 px edge. Height at rest stays at most 88 px. Reason:
the composer's weight came from its pale square Send and a frame drawn on every visit; the circular
Send, the card's one shadow and the unchanged, measured focus frame keep it light without weakening
a contrast gate.

**CHATUI-D11. A quiet toolbar.** 48 px (from 44, `ThreadToolbar.tsx:312`), the title 14 px semibold
on the conversation's start edge (`pl-5`), like every Console page header, with its actions at the
conversation's end edge; its hairline shows only while the transcript is scrolled under it
(`useScrollEdge` from `@/design-system/material`). While the conversation list loads, the title
reads "Chat" (D8). Actions unchanged. Reason: a hairline that is always there divides an empty page;
the scroll-edge rule is the Console's own (UI standard, Materials). The title stays on the
conversation's edge rather than the column's because the toolbar is chrome, not content: on the
column it would move sideways whenever the rail docks, collapses or yields to the report panel.

**CHATUI-D12. A calmer history rail.** Same widths and thresholds (264 px, the 48 px strip, the
Sheet; `useChatGeometry.ts:32-49`); `bg-surface`, a 36 px New chat button on `bg-card` with its
shortcut shown as text in the platform's words (`keyLabel` from `@/lib/platform-keys`: Ctrl+Shift+O
off Apple systems, ⇧⌘O on them), a 32 px search field with its full-strength `border-input` edge
(the 3:1 control edge, unchanged) and `CHAT_FIELD_TEXT` (D4), 32 px rows of 13 px titles with 11 px
tabular times, the active row on `bg-accent` at 500 weight, groups as 11 px labels. Reason: today
the rail's empty state and rows sit on a 40% wash that reads as unfinished (before/01), and the rail
competes with the conversation in weight.

**CHATUI-D13. An assistant mark.** A 24 px tile (`rounded-md`, `bg-primary/10`, `text-primary`)
holding lucide `Sparkles` (14 px) starts every answer's process line, and a 44 px version heads the
hero. While a turn runs, the tile takes the form of its state (5.3): the `LoadingGlyph` while it
works (a static arc under reduced motion), an hourglass while it waits for another answer, the glyph
on a neutral tile while it recovers or stops. Supersedes "an assistant turn is unboxed with no
avatar" (ui-standard, Turns). Reason: in a long transcript the eye needs to find where each answer
begins; the tile doubles as the turn's status, so it adds no new element. It is decorative
(`aria-hidden`); the hidden `h3` "Assistant" still names the turn. Sparkles is the industry's stock
"AI" glyph; the Console's own brand mark is the target for a later round and is recorded as a known
limitation (10.5).

**CHATUI-D14. The step inspector is one inspector beside the conversation.** `StepInspector` moves
from a modal `Sheet` rendered inside each `Message` (`message/StepInspector.tsx:449-451`,
`Message.tsx:865-877`) to ONE host in `ChatWorkspace` (`InspectorHost`, part 1): a `SideSheet` kind
`inspector` at the `record` width (35rem, 560 px), holding one record at a time; Inspect on any step
of any answer swaps the record and never opens a second sheet. It is non-modal (no scrim, the
transcript, its Inspect buttons and the composer stay usable) only when the part of the conversation
zone it leaves uncovered is at least 640 px, measured from `useChatGeometry` (frame width minus
560 px minus the rail or strip zone), else modal. The side sheet gains one additive prop for this,
`beside` (5.7). It overlays an open report split (the report stays open underneath and is there when
the inspector closes); it never closes the report. Focus returns to the Inspect button that opened
it, or to the last one used while it was open. The Case Manager embed has no host and keeps today's
per-turn modal sheet. Reason: Round 19's sheet kinds; it reads a record; a sheet that covers the
Inspect buttons cannot be non-modal in any useful sense (critique point 8). Its content and copy
are unchanged.

**CHATUI-D15. Notices share the Callout look, not its roles.** `NoticeCallout` keeps its kinds,
titles, copy, actions and its `role="note"` with no `aria-live` (`NoticeCallout.tsx:74`); it copies
the design-system `Callout`'s classes only (`design-system/callout.tsx:59-80`), never the component,
whose error and warning intents carry `role="alert"` and `role="status"`: `rounded-lg border px-4
py-3`, a 16 px icon, no left accent bar (`NoticeCallout.tsx:76`). Error look (`border-critical/40
bg-critical/10`, icon `text-critical-text`) for failures; warning look (`border-warning/40
bg-warning/10`, icon `text-warning-text`) for partial, denied, limited, budget and
stopped-repeating; neutral look (the Callout intro's `border-border bg-muted/60`, icon
`text-muted-foreground`) for stopped and unsupported. Reason: one notice look across the Console,
while the shell announcer stays the chat's only live region (9.3): a restored thread with a failed
turn must not announce itself as an alert.

**CHATUI-D16. A trust line under the start composer.** "Answers can be wrong. Check the evidence."
(12 px, muted, centred) 8 px under the composer on the start screen, hero and docked alike. Not shown
once a conversation has turns, nor in case-scoped chat. It drops "Read-only", which the composer's
Read-only chip already says. Reason: security assistants state it (Microsoft Security Copilot's
"AI-generated content may be incorrect"), and the Help Center already says it
(`docs/analyst/chat.md:14-17`); next to the composer it qualifies the thing it is about, and on every
turn it would be noise.

**CHATUI-D17. No motion library in chat; CSS only.** The glide, the first exchange's fade-in after
the glide, the run log disclosure (a `grid-rows` 0fr to 1fr transition), the block placeholder
cross-fade and hovers use the CSS halves of the spring vocabulary (`--motion-ui`, `--motion-pane`,
`--motion-ease-spring`, `theme.css:190-201`). The lazy `motion` package stays out of the chat
chunks. Reason: `motion`'s `domAnimation` has no layout animation, the effects are simple, and the
chat route chunk keeps its size (9.4).

**CHATUI-D18. The record-kind slot (with LOGS), on the contract LOGS ships.** CHATUI renders what
LOGS's code produces, and nothing LOGS does not send (the contract and its vocabulary are 4.3):
(a) in a chat table, a column whose key is `record_kind` (LOGS adds `column("record_kind", "Kind")`
after Time, `logs/SPEC.md:1044-1048`) and whose cell is one of LOGS's three words, "Alert", "Event"
or "Undeclared", renders that word as the data token of D29 with a 12 px glyph (`Siren`, `Activity`,
none), neutral, never a severity colour; any other cell renders as text; (b) the run log names a
lookup's kind filter as the data token "Records: Alerts", "Records: Events" or "Records:
Undeclared", in LOGS's own filter words (`logs/SPEC.md:1740`), when the step's display parameters
carry `record_kind` (this needs `record_kind` in the three log tools' `display_keys`, which LOGS's
SPEC does not yet list: a request recorded in 4.3; without it no token shows); (c) exports already
write the cell's text, so every export, JSON included, writes LOGS's word and needs no change;
(d) nothing else: LOGS adds no block-level kind field and no record-kind entity facts or counts to
the chat artifacts (`agents/chat_tools/log_entity.py:538-549`), so the kind tag on a block's title
row and the "Record kinds", "Alerts" and "Event logs" panels this SPEC first drew are withdrawn; the
answer's prose carries the counts by kind, which LOGS gives the model in every observation
(`logs/SPEC.md:1068-1072`). Reason: the operator asked that chat tell alerts from event logs; LOGS
owns the data and the words, CHATUI owns where they show, and drawing panels no backend fills would
pass a hand-written test while real answers showed nothing (critique point 3).

**CHATUI-D19. The hunt slots (with HUNT).** CHATUI keeps the Hunt category pill
(`starters/CategoryPills.tsx`), the prompt library's promptbook rows ("3 steps", the step list, the
"Step 2 of 3" runner), and the `hunt` starter family's icon (`starters/starter-icons.ts:59`,
`Crosshair`), and adds `daily_review` to `STARTER_ICONS` (lucide `Binoculars`), the id HUNT's new
starter family uses (`hunt/SPEC.md:1474-1480`). HUNT joins its promptbooks with one import of
`HUNT_PROMPTS` from `@/lib/hunt-prompts` and one spread, mapping each entry through
`book(slug, 'hunt', title, steps, tools)`, in `composer/prompt-library.ts` after CHATUI part 1
merges (HUNT-D13, `hunt/SPEC.md:300-305`, `:1457-1460`, `:2523`); CHATUI leaves the marked insertion
point at the end of `STARTER_PROMPTS`, before its closing bracket (`prompt-library.ts:238`), as a
comment and no import. The library groups by category, so the six books list under Hunt wherever
the array holds them. HUNT's hunt outcome renders through existing blocks (HUNT-D12); the structured
`ChatResponse.hunt` gets no renderer in this round. Reason: no new renderer means no conflict and no
dependency in either direction.

**CHATUI-D20. The Case Manager embed follows, at its own measure.** The compact variant gains the
process line at the top, Panel-framed blocks, the one-list follow-ups (where it shows follow-ups)
and the new notice look; it keeps `text-sm`, no hero, no trust line, its case chips, quick actions,
compact composer and its modal step inspector. Its geometry is today's: the column is 42rem on the
lane's start edge with no text inset, set by the shared column class's fallbacks
(`max-w-[var(--chat-col,42rem)] [justify-self:var(--chat-align,start)]`, `px-[var(--chat-inset,0px)]`
for text rows), because the embed sets none of the three variables; `CONTENT_COL`, which
`CaseChat.tsx:39` imports for its chip row and composer, keeps its string byte for byte
(`max-w-[42rem] justify-self-start`), so `CaseChat.width.test.tsx:118-121` stays unchanged and
passing. Prose in the embed fills its 42rem column, as today. Reason: one engine, one anatomy (#5);
a second look for the same answer would be a regression, and a wide case tab must not stretch the
embed's prose past the line-length bound (critique point 7).

**CHATUI-D21. The working indicator is untouched.** Nav glyph, logo ring, tab title prefix and the
"Answer ready" toast (`webui/src/soc/chat-activity/**`). Reason: out of scope and stable.

**CHATUI-D22. The docked start (phones, short screens, arrivals).** Wherever the hero is not chosen
(5.1): the docked start, the stack bottom-anchored above the composer as today (`Transcript.tsx:785`,
`:826`, `:894`), with the mark at 36 px (visually hidden below a 600 px lane height, as the greeting
already is below 480 px) and the greeting at 20/26; today's columns by the stack's measured width
(one column of three cards below 560 px, two columns of four cards from 560 px,
`StartScreen.tsx:12-14`; the four-column row is removed, 3.3); on a phone the pills scroll sideways
under the existing right-edge fade (`CategoryPills.tsx:80`); the trust line 8 px under the composer;
the composer's bottom padding includes `env(safe-area-inset-bottom)`. The phone toolbar is 48 px:
History, title, Report, New chat, ⋯. The empty band above a phone's stack is the docked start's
place for the answers to come, not a defect: the stack sits at the thumb, next to the composer.
Reason: on a phone the keyboard rises from the bottom, so the composer belongs at the thumb; a
short desktop keeps today's two columns instead of a taller single column (critique point 4).

**CHATUI-D23. The offline line informs; it never blocks.** While `navigator.onLine` is false (the
`offline` event), one quiet line with a 14 px `WifiOff` glyph sits above the composer: "You seem to
be offline. Sending may fail until the connection is back." The field's description includes the
same sentence; the placeholder stays the normal one (a long placeholder would wrap a narrow composer
past its 88 px rest height, `Composer.tsx:142-146`). Send is NOT blocked: the browser's signal is a
hint (a seeded Demo on the same machine answers with the network off), so Send tries, and a request
that fails takes the existing failure path ("Connection lost" or "The assistant could not answer",
with Retry). The `online` event removes the line; nothing is ever sent automatically. A turn already
running follows today's path ("Connection lost. Checking whether the answer was saved", re-attach).
Reason: today an offline Send fails only after the request does and the state was never designed;
a line that promised automatic sending, or a block that a false signal could trigger, would each be
wrong (critique point 12).

**CHATUI-D24. Rejoined turns look like running turns.** When a turn is re-attached (navigation, reload,
another tab), its process line and run log appear with the steps already done, without animation,
and continue live. No extra copy. Reason: the analyst asked to see the work, not the plumbing; a
"Rejoined" badge would be noise on every return.

**CHATUI-D25. Copy is kept.** Every string in the inventory (3.2) keeps its words unless this SPEC
lists the change (6.12 "Changed or new copy"). Reason: the Help Center, the knowledge corpus and many
tests quote them.

**CHATUI-D26. The mockup is the visual contract.** `mockup/chat-mockup.html` uses the real tokens
(copied from `theme.css`) and the lucide icons the webui ships; its screenshots 01 to 15 are the
reference for the after screenshots (16 records the rejected alternative of 6.4). Where the mockup
and this text differ, the text wins (the mockup approximates the Console shell, which CHATUI does
not own, and draws LOGS's artifacts as LOGS's SPEC defines them).

**CHATUI-D27. CHATUI edits the documents that describe its UI.** Part 2 edits `docs/analyst/chat.md`
(the sections in 10.1), `docs/development/ui-standard.md` "Conversation workspaces" and its KPI
chrome sentence (`:333`), the side sheet sentence in the UI standard and `design-system.md` (the
`beside` prop), and records the block and turn chrome changes as chat-revamp SPEC amendment A75 and
BLOCKS amendment 41 (10.2); it regenerates the knowledge corpus. REL owns every release document and
may edit the same pages after CHATUI (merge order 7.4). Reason: the Help Center is version matched
and the knowledge corpus is generated from it; leaving it stale until REL would fail CHATUI's own
gates (`build_app_knowledge --check`), and every chat round since 12 records its chrome changes as
amendments.

**CHATUI-D28. Chat leaves the grammar guard's backlog.** The seven `uppercase-tracking` allowances
for chat files in `webui/src/soc/__tests__/guard-allow/backlog.json` (EntityView 2, KpiGroupView 1,
MitreView 2, SeverityBreakdownView 1, SimpleViews 1, TimelineView 1, AccessPopover 1) go to zero:
those labels become sentence case at their type step, and the entries are deleted. CHATUI adds no
allowance. One chat entry remains elsewhere and is not CHATUI's to clear:
`soc/chat/blocks/charts/rebin.ts` in `guard-allow/UIX.json` (`direct-date-format`, at its floor of
1), because chart re-binning computes in an IANA zone that `@/lib/time` does not offer
(`UIX.json:3`). Reason: a rebuilt page should meet the grammar the rest of the Console already meets.

**CHATUI-D29. Three token styles.** The page uses three small-token styles and no others: (1) the
CONTROL chip, for something the analyst presses that sets or opens a choice (the composer's
Read-only and Scope chips, the `@` scope chips): `h-7 rounded-md border border-border px-2 text-xs
font-medium`; (2) the DATA token, for every read-only value (run log parameters, the Kind cell, the
entity kind word): `inline-flex h-5 items-center gap-1 rounded-sm bg-muted px-1.5 text-2xs`, the
name muted and the value foreground, an optional 12 px glyph, no border; (3) the GHOST pill, for the
start screen's categories: `rounded-full h-7 px-2.5 text-xs font-medium text-muted-foreground`.
Suggested questions take two forms only: the start cards and the one list at the end of an answer
(D9); catch-up clauses stay inline text buttons in a sentence. The Case Manager embed keeps its case
chips (Q6). Reason: the first draft carried six chip styles and five suggestion forms on one answer
screen, the main thing standing between "rearranged" and "calm" (critique point 15).

---

## 3. Verified current state

### 3.1 The places this package changes (file:line on `92ace0fe`)

| What | Where today | What changes |
|---|---|---|
| The page and its hooks | `webui/src/soc/pages/Chat.tsx:79-218` | Nothing (read only) |
| The frame: inset bleed, exact height, `overflow-clip` | `chat/workspace/ChatWorkspace.tsx:539-547` | Kept |
| The docked rail and strip zones | `ChatWorkspace.tsx:550-572` | Restyled (D12) |
| The history Sheet (strip and phone) | `ChatWorkspace.tsx:574-595` | Kept |
| The conversation section, an inline-size container | `ChatWorkspace.tsx:597-602` | Becomes a size container; its children are always toolbar, the region above the dock, the dock, the region below it (5.1); hosts the start layout, the pre-selection frame and the inspector host (D7, D8, D14) |
| The toolbar | `ChatWorkspace.tsx:603-622`; `workspace/ThreadToolbar.tsx:312` (44 px band), `:347` (h2) | 48 px, scroll-edge hairline (D11) |
| The dock: budget alert, thread catch-up, composer | `ChatWorkspace.tsx:657-691` (the outer box at `:657` is `overflow-hidden` for the scrollbar gutter) | Column width; never changes DOM place; the glide transforms this outer box (D7); offline line (D23) |
| The report split and overlay | `ChatWorkspace.tsx:694-715`; `workspace/ReportPanelHost.tsx:20`, `:147` | Restyled (6.11) |
| Zone geometry from the measured frame | `workspace/useChatGeometry.ts:32-49`, `:91`, `:147`; the frame is already read before paint (`:158-176`) | Same thresholds; the same read gains the height; the inspector's modality (D8, D14) |
| Lane tracks, reading and prose columns, block hang, meta column, widths | `chat/message/lane.ts:35`, `:55`, `:69`, `:78`, `:98`, `:113-119`, `:131`, `:134`, `:159-205` | The column model (D2, D3, D6) |
| The transcript: empty start anchoring, `role=log`, exchanges, anchor height | `message/Transcript.tsx:785`, `:796`, `:803-827`, `:838-846`, `:855-858`, `:894` | The hero lives in the host; the docked start and the transcript header stay here; the restore reveal (D7, D8, 5.1) |
| Jump to latest pill and mask | `Transcript.tsx:71-110`, `:134`, `:902-925` | Restyled, centred on the axis |
| The user bubble | `message/UserTurn.tsx:52`, `:58`, `:69-72` | Its right edge on the column's edge, 15/22, 14 px corners with a 6 px corner (6.5) |
| The assistant turn, in order | `message/Message.tsx:666-671` (Product help), `:673-686` (failure), `:688-700` (notice), `:702-711` (compacted), `:713-718` (live run log), `:720-728` (contents), `:730` (command note), `:732-748` (prose), `:750-758` (clarify), `:760-783` (blocks), `:787-835` (meta row and lines), `:838-856` (suggestions), `:858-871` (inspector), `:873-883` (add to case) | Reordered (D5); see 6.6 |
| Block placeholders | `Message.tsx:341-390` (content heights only: KPI 112, chart 280, 32 px a row) | The real panel frame with the block's title and caption and a body height derived from the block (5.2, D8) |
| The run log, its copy and header | `message/RunLog.tsx:346-420` (row), `:204-215` (parameter chip), `:436-458` ("Reading your question…", "Choosing lookups…" in the list), `:461` (list), `:516-578` (header: four states, the count, the usage and "≈ N output tokens") | The process line carries the header unchanged; the list becomes a timeline; chips become data tokens (5.3, 6.7, D29) |
| The meta row and its lead | `message/MetaRow.tsx:5-25`, `:57-70` (lead), `:102`, `:156` | The lead moves to the process line; the rest is the action row (6.8) |
| Follow-ups and zero-result chips | `message/FollowUps.tsx:19-23`, `:54-64`; `message/ZeroResultChips.tsx:12-16` | One list (D9) |
| Notices | `message/NoticeCallout.tsx:74` (`role="note"`), `:76-82` | Callout's classes, its own role (D15) |
| Prose, headings, inline code | `chat/ChatMarkdown.tsx:23`, `:671`, `:708` (inline code `text-xs`), `:767-771` (headings 14 and 13 px), `:923` | 16/26; headings 18, 16 and 16; code 14 px (D4, 6.2) |
| Block frame and header | `blocks/BlockCard.tsx:443` (provenance line), `:600-640` (bare blocks), `:956` (frame) | Panel surface (D6) |
| Block width classes | `blocks/layout.ts` | Same classification, new meaning (D2) |
| Table cells | `blocks/renderers/TableView.tsx` | The Kind cell as a data token (D18, D29) |
| The start stack | `starters/StartScreen.tsx:1-60`, `:93` (capability line), `:172` (skeleton delay), `:348` (visible catch-up), `:367-384` (geometry), `:429-437` (skeleton timer), `:452-457` (roving focus), `:506` (hides), `:578-587` (Ctrl+Z on the stack node), `:626-627` (hold), `:682-731` (floor), `:751-753` (Retry), `:802` (section labelled by the greeting), `:817` (greeting h3), `:871` ("Suggested questions") | State lifted into `useStartStack`; views `StartHead` and `StartBody`; hero (D7, 5.1) |
| Start cards | `starters/StarterCard.tsx:51` (frame), `:77-140` | Hairline card on `bg-card`, one fixed height from two columns (6.4) |
| Category pills | `starters/CategoryPills.tsx:67-117` | Centred in the hero |
| Starter icons | `starters/starter-icons.ts:56-85` | `daily_review` added (D19) |
| The composer | `composer/Composer.tsx:4-60` (contract), `:142-146` (the short placeholder), `:143-160` (copy), `:169-170` (focus frame, kept byte for byte), `:176` (max 240 px), `:692` (a block reason becomes the placeholder), `:797-850` (frames) | D10, D23 |
| Composer chips | `composer/chip.ts` | The control chip (D29) |
| The prompt library data | `composer/prompt-library.ts:180-238` | A marked insertion point before the closing bracket at `:238` (D19) |
| The history rail | `workspace/HistoryRail.tsx:35` (search `text-sm`), `:474` (search focused on mount in the Sheet), `:526-574` (header), `:574-606` (list, empty, groups), `:645-659` (row) | D4, D12 |
| The step inspector | `message/StepInspector.tsx:40`, `:449-451` (a modal `Sheet` at `lg`); rendered per turn in `Message.tsx:865-877` | One `InspectorHost` in `ChatWorkspace`, a SideSheet inspector at `record` (D14) |
| The side sheet | `webui/src/ui/side-sheet.tsx:40` (`INSPECTOR_MODELESS_QUERY`), `:84-94` (`SideSheet` decides modality from the viewport) | One additive prop, `beside` (D14, 5.7) |
| KPI tiles in chat | `blocks/renderers/KpiGroupView.tsx:247` (`chrome="framed"`) | `chrome="strip"` (D6) |
| The empty state host | `empty/EmptyState.tsx:1-60` | The Workspace variant delegates to the host's start layout (hero or docked); the case variant is unchanged |

### 3.2 Inventory: every feature and where it lives in the new design

Sources: the code above and the Help Center's `docs/analyst/chat.md` (1,542 lines) and
`docs/development/ui-standard.md:1233-1766`. "Kept" means the behaviour and copy are unchanged;
"restyled" means only its look changes; "moved" means it is drawn somewhere else.

**A. Page frame and zones**

| # | Feature | Today | New design |
|---|---|---|---|
| A1 | Three zones from the MEASURED frame width (rail 264 px, strip 48 px, Sheet below a 640 px frame; conversation keeps 640 px) | `useChatGeometry.ts:1-49` | Kept, same constants; the existing before-paint read (`:158-176`) gains the conversation height (D8) |
| A2 | Frame bleeds the shell inset, exactly `100dvh - 3.5rem`, `overflow-clip`; the document never scrolls | `ChatWorkspace.tsx:539-547` | Kept |
| A3 | Headings: sr-only h1 Chat, toolbar h2 title, hidden h3 per turn | `ChatWorkspace.tsx:548`, `ThreadToolbar.tsx:347`, `UserTurn.tsx:53`, `Message.tsx:662` | Kept |
| A4 | Exactly one New chat visible at every width | rail header, strip, toolbar | Kept |
| A5 | Docked rail collapse persisted (`soc.chat.rail`) | `useChatGeometry.ts` | Kept |
| A6 | Report panel: split (320 to 480 px, 9 px separator, keyboard, double-click reset, persisted `soc.chat.report`) or overlay Sheet; "History collapsed to make room for the report" | `ReportPanelHost.tsx`, `useChatGeometry.ts:54` | Kept, restyled (6.11) |
| A7 | (new) The pre-selection frame while the conversation list loads | none (the dock is drawn at the foot, then may move) | D8 (a), 5.1 |

**B. Toolbar**

| # | Feature | Today | New design |
|---|---|---|---|
| B1 | Title h2: click to rename, full text in a tooltip, client title then the model's title | `ThreadToolbar.tsx:335-380` | Kept; "Chat" while the list loads; the rename field takes `CHAT_FIELD_TEXT` (D4, D11) |
| B2 | Report toggle with a count only when items exist; its name "items you added from this chat" | `ThreadToolbar.tsx:388-410` | Kept, ghost 32 px button |
| B3 | ⋯ menu: usage line "This chat: 12.4k tokens · $0.03" / "Usage not recorded", Rename, Pin, Export ▸, Save conversation as report, Delete, View widths | `ThreadToolbar.tsx:430-540` | Kept; View hints reworded (D3) |
| B4 | History and New chat in Sheet mode; tooltips with shortcuts; `aria-keyshortcuts` | `ThreadToolbar.tsx:312-334`, `:389` | Kept |
| B5 | Focus handed back quietly after rename, swap or close (no tooltip) | `quiet-focus.ts`, `useOpenerFocus.ts` | Kept |

**C. History rail**

| # | Feature | Today | New design |
|---|---|---|---|
| C1 | Header: New chat and server-side search with snippets, match in medium weight, opening scrolls to and highlights the message | `HistoryRail.tsx:526-574`, `plain-snippet.ts` | Kept; New chat shows its shortcut as text in the platform's words; the search keeps its full `border-input` edge and takes `CHAT_FIELD_TEXT` (D4, D12) |
| C2 | Groups Pinned, Today, Yesterday, Previous 7 days, Previous 30 days, months; labels label `role=group` lists | `HistoryRail.tsx:602-606` | Kept |
| C3 | Rows: one line, relative time, tooltip with full title and exact UTC date; name "title, state, exact date · N messages"; roving tab stop | `HistoryRail.tsx:630-705` | Kept |
| C4 | Row states: answering, needs your input, answer failed, new answer (glyphs) | `HistoryRail.tsx:672-690` | Kept |
| C5 | Row menu: Rename (inline, IME safe), Pin/Unpin, Open report, Export, Delete with confirmation and the report sentence | `HistoryRail.tsx:340-420`, `Chat.tsx:86-96` | Kept; the inline rename takes `CHAT_FIELD_TEXT` (D4) |
| C6 | Temporary row while a New chat's first answer is written | `HistoryRail.tsx:249` | Kept |
| C7 | Fail-closed list error with Retry; "No previous conversations"; retention footer | `HistoryRail.tsx:580-596`, `:728` | Kept |
| C8 | Icon strip: New chat, Search, Show history | `HistoryRail.tsx` `HistoryStrip` | Kept, 32 px buttons |
| C9 | Phone Sheet with the search field focused on open | `ChatWorkspace.tsx:575-595`, `HistoryRail.tsx:474` | Kept; the field is 16 px on a phone, so focusing it never zooms the page (D4) |

**D. Start screen**

| # | Feature | Today | New design |
|---|---|---|---|
| D1 | Greeting by local time and name; hidden (still naming the section) below a 480 px lane height | `greeting.ts`, `StartScreen.tsx:817` | Kept; 24/30 in the hero, 20/26 docked |
| D2 | Catch-up line with clause buttons (the server keeps it within 160 characters, `CatchUpLine.tsx:4-6`), else "Ask about cases, logs, metrics or this console." | `CatchUpLine.tsx`, `StartScreen.tsx:93` | Kept; centred in the hero in a slot reserved for two lines (three below a 45rem conversation), so it never moves the mark or the greeting (5.2) |
| D3 | 3 or 4 cards; 1, 2 or 4 columns by measured width | `StartScreen.tsx:1-30` | Hero: 2 x 2 (4 cards); docked: today's columns by width, 1 x 3 below 560 px and 2 x 2 from 560 px (D7, D22). The 4-column row is removed (3.3). From two columns every card has one fixed height (6.4) |
| D4 | Card: family icon, question, reason with an urgency dot; Hide for a day (24 px X, Delete/Backspace), Undo toast 10 s, Ctrl+Z | `StarterCard.tsx`, `StartScreen.tsx:30-60` | Kept; restyled (6.4); Ctrl+Z bound to the head and body nodes only, never the dock (5.1) |
| D5 | Slot replacement, a fresh result held under pointer or focus, never shorter within one result | `StartScreen.tsx:40-60` | Kept |
| D6 | Skeletons after 600 ms at the measured height; "Couldn't load suggestions." with Retry | `StartScreen.tsx:172`, `:428-435` | Kept; from two columns the skeletons and the cards share one fixed height, so the grid's box is reserved exactly from the first frame (D8 (c)) |
| D7 | Suggestions off: greeting, capability line, pills, no request | `ChatWorkspace.tsx:140-160` | Kept |
| D8 | Category pills open the prompt library filtered; hidden when nothing allowed | `CategoryPills.tsx` | Kept; centred in the hero |
| D9 | Card actions: send (`origin: starter`), Continue (select), saved prompt (Use) | `ChatWorkspace.tsx` `activateStarter` | Kept |
| D10 | Thread catch-up line above the composer after 30 minutes; Hide this summary | `ThreadCatchUp.tsx` | Kept, above the docked composer |
| D11 | Hide toast placed 20 px under the toolbar, centred on the lane | `StartScreen.tsx` `hideToastStyle` | Kept, centred on the axis; in the hero it reads its anchor from the conversation section (`data-chat-start-host`) instead of the scroll lane, which the hero does not render (`StartScreen.tsx:139`) |
| D12 | (new) Trust line | none | D16 |

**E. Composer**

| # | Feature | Today | New design |
|---|---|---|---|
| E1 | Auto-growing textarea to 240 px | `Composer.tsx:176`, `useAutoGrow.ts` | Kept |
| E2 | Placeholders "Ask about cases, logs, metrics or this console", "Ask a question" (narrow), "Ask about this case" | `Composer.tsx:143-160` | Kept, also while offline (D23) |
| E3 | Enter sends, Shift+Enter newline, IME safe; ↑ edits the last question; Esc closes the top layer then stops; Shift+Esc focuses | `Composer.tsx`, `useChatShortcuts.ts` | Kept |
| E4 | Read-only chip (access popover), Scope chip (source · range, popover with presets, How ranges work), `@` scope chips | `AccessPopover.tsx`, `ScopeControls.tsx` | Kept; control chips (D29) |
| E5 | Token meter and context ring, hidden at rest; meter card | `TokenMeter.tsx`, `BudgetRing.tsx` | Kept |
| E6 | Options ⋯: Model, Type out answers, the two suggestion switches, Prompts, Keyboard shortcuts | `ComposerOptions.tsx` | Kept |
| E7 | Send becomes Stop | `Composer.tsx` | Kept; circular 32 px (D10) |
| E8 | Hint "/ commands · @ scope" while focused and empty | `Composer.tsx:151`, `:255` | Kept |
| E9 | `/` and `@` menus | `ComposerMenu.tsx`, `commands.ts` | Kept |
| E10 | Prompt library, saved prompts, placeholders, promptbooks with "Step 2 of 3" and Stop | `PromptLibrary.tsx`, `SavedPrompts.tsx`, `PromptRunner.tsx` | Kept; their text fields take `CHAT_FIELD_TEXT` (D4) |
| E11 | Narrow composer merges chips, lock icon only, model chip icon only | `Composer.tsx:8-14` | Kept |
| E12 | Budget alert above the composer | `BudgetAlert.tsx` | Kept |
| E13 | A blocked Enter announces its reason | `Composer.tsx` | Kept; offline never blocks (D23) |

**F. Transcript and scrolling**

| # | Feature | Today | New design |
|---|---|---|---|
| F1 | `role=log`, `aria-live=off`, `aria-busy` while running; announcements through the shell announcer | `Transcript.tsx:838-846`, `useTurnAnnouncer.ts` | Kept |
| F2 | Send anchors the user turn at the top with a 48 px peek; follows while within 72 px of the bottom | `Transcript.tsx:73`, `:796` | Kept |
| F3 | Jump to latest pill, mask band, guard band, bottom padding equal to the pill zone | `Transcript.tsx:71-110`, `:899-925` | Kept; restyled (6.5) |
| F4 | Show earlier messages (newest 100, then 50), Start of the conversation, errors with Retry | `Transcript.tsx:260-340`, `useEarlierMessages.ts` | Kept |
| F5 | Deep link select, scroll and highlight 2 s; "Conversation not found" with "This conversation is no longer available…" and Dismiss | `ChatWorkspace.tsx:76-77`, `:426-447` (the transcript header), `Chat.tsx:64-77` | Kept; a header forces the docked start, so the notice always shows (5.1) |
| F6 | `content-visibility: auto` for older exchanges | `Transcript.tsx:858` | Kept |
| F7 | Focus never jumps; a replaced control hands focus to the composer | `Transcript.tsx`, `Message.tsx` | Kept |
| F8 | Restoring loader, restore failure with Retry and Start new chat; retention note | `ChatWorkspace.tsx:436-468` | Kept; the loader stays until the restored transcript is revealed (D8 (d)) |

**G. The question (user turn)**

| # | Feature | Today | New design |
|---|---|---|---|
| G1 | Right-aligned muted bubble, at most 36rem, display form of the prompt | `UserTurn.tsx:69-72` | Its right edge on the column's edge (a box, D2), at most 80% of the column (6.5) |
| G2 | Hover actions (Save prompt for the analyst's own words) | `UserTurn.tsx:58-66` | Kept |
| G3 | Highlight ring for a deep link | `UserTurn.tsx:72` | Kept |

**H. The answer (assistant turn)**

| # | Feature | Today | New design |
|---|---|---|---|
| H1 | "Product help" label | `Message.tsx:666-671` | Moved into the process line as its "what" (6.6) |
| H2 | Failure notice "Connection lost" / "The assistant could not answer", Retry same request / Ask again | `Message.tsx:673-686` | Kept; Callout's error look, `role="note"` (D15) |
| H3 | Notice callout (partial, denied, timeout, provider, breaker, cancelled, unsupported, limited, stopped-repeating, budget) with Retry when retryable; "Stopped. The saved version appears after refresh." | `Message.tsx:688-700`, `notice-copy.ts` | Kept; Callout look |
| H4 | "Earlier messages were summarised" note | `Message.tsx:702-711` | Kept, quiet line under the process line |
| H5 | Live run log header: "Working", "Connection lost. Checking whether the answer was saved", "Stopping after the current step", "Waiting for another answer to finish", the lookup count, tokens and cost, "≈ N output tokens"; the list's "Reading your question…", "Choosing lookups…" | `RunLog.tsx:436-458`, `:516-578` | Becomes the process line, words unchanged (D5, 5.3) |
| H6 | Run log rows: status icon (word for Failed, Timed out, Denied, Skipped, Stopped), label, duration, product-word chips ("3 sources" disclosure), summary, rows, basis, coverage, progress, query disclosure, Inspect, notes (continued, summarised, reused, wrapped up) | `RunLog.tsx:89-420` | Kept; timeline look, chips as data tokens (6.7, D29) |
| H7 | Block placeholders (KPI 112 px, chart 280 px, 32 px per table row) | `Message.tsx:341-390` | The real frame with a derived body height (5.2) |
| H8 | Contents row and Jump to end for long answers | `AnswerContents.tsx` | Kept |
| H9 | `/compact` command note ("No model call · $0") | `CommandNote.tsx` | Kept; no process line, no actions |
| H10 | Prose: fixed AST, defanged URLs, citation markers, untrusted text as text | `ChatMarkdown.tsx` | Kept; 16/26 |
| H11 | Clarify card: up to four options, Something else…, "Needs input", then "Asked: …" | `ClarifyCard.tsx` | Kept; on the panel surface; "Something else…" takes `CHAT_FIELD_TEXT` (D4) |
| H12 | Answer blocks | `Message.tsx:760-783` | Kept; panel frame (D6) |
| H13 | Meta row: lead "4 lookups · 6.2 s" / "Answered in 1.1 s"; cost opening the usage card; Sources n; In report chip; Copy; rating; ⋯ (Add answer to report, Add to case…, Ask again); latest always visible, older on hover or focus by opacity; under 30rem the ⋯ also holds Copy, Usage, Sources | `MetaRow.tsx`, `Message.tsx:787-806` | The lead moves to the process line; the rest is the action row, unchanged (6.8) |
| H14 | Feedback panel: Wrong, Incomplete, Slow, Other, comment, "never used to train a model"; Add details | `AnswerFeedback.tsx` | Kept; the comment takes `CHAT_FIELD_TEXT` (D4) |
| H15 | Sources disclosure: Help Center citations, case citations, ATT&CK, knowledge excerpts, console links | `SourcesDisclosure.tsx` | Kept |
| H16 | "Saved to Reports: {title} · Open · Export"; Save as report on a failed save | `SavedReportLine.tsx` | Kept |
| H17 | "Trimmed to fit storage" | `Message.tsx:830-836` | Kept |
| H18 | Memory echo or proposal; Not saved with Run again to save | `MemoryLine.tsx` | Kept |
| H19 | Follow-ups: at most 3, latest answer only, back-off after five ignored (`soc.chat.followups.ignored`), the viewer's switch | `FollowUps.tsx`, `follow-up-backoff.ts` | One list (D9) |
| H20 | Zero-result chips after "Widen the search:" | `ZeroResultChips.tsx` | Rows at the end of the same list, each with its "Widen the search:" prefix (D9) |
| H21 | Step inspector: Step N title, status line, What was sent, Lookup (label and tool id), results, What the model saw, escapes, Explain this step, Retry step | `StepInspector.tsx` | Kept; one inspector host, SideSheet inspector at `record` (D14) |
| H22 | Add to case dialog: preview, case picker, Post comment | `AddToCaseDialog.tsx` | Kept |
| H23 | Ctrl/⌘+Shift+C copies the latest answer | `useCopyLastAnswer.ts` | Kept |
| H24 | "Usage not recorded"; Demo "simulated" | `MetaRow.tsx`, `UsageCard.tsx` | Kept |

**I. Blocks**

| # | Feature | Today | New design |
|---|---|---|---|
| I1 | Every block type and renderer (kpi_group with the Active Risk Index tile, bar, grouped, horizontal, stacked, line, area, donut, sparkline, funnel, heatmap, table, case_list, timeline, entity, mitre, query, guide, markdown, callout, citations, comparison, Brief, infographic Brief, severity breakdown) | `blocks/renderers/**`, `blocks/charts/**` | Kept; inside the panel frame |
| I2 | Block ⋯ menu: provenance line, Add to report, Expand, Full width, Show as, Series, Show table or chart, Copy data (defang toggle), downloads, Copy query, Open in | `BlockCard.tsx` | Kept |
| I3 | "Values stated by the model, not measured" caption | `BlockCard.tsx` | Kept |
| I4 | One shared scope line for repeated caption parts | `blocks/layout.ts` | Kept; aligned to the first covered block's text edge |
| I5 | Compact or wide by type and size | `blocks/layout.ts` | Kept; compact = column, wide = data lane (D2) |
| I6 | Tables: 10 rows inline, View all, horizontal scroll with fading edges | `TableView.tsx`, `scroll-edges.ts` | Kept |
| I7 | Chart Group by, zoom row, legend toggles, end labels, PNG and SVG | `blocks/charts/**` | Kept |
| I8 | Rule names open the rule sheet; event rows open `EventSheet`; Open in Logs or Cases | `rule-drill.tsx`, `TableView.tsx` | Kept |
| I9 | Brief Contents, advisory label | `ReportView.tsx` | Kept |
| I10 | (new) Record-kind rendering: the Kind cell as a data token, the kind filter in the run log | none | D18 |

**J. Reports**

| # | Feature | Today | New design |
|---|---|---|---|
| J1 | Report panel: title, template, "1 of 60 items", Download PDF, Export, Saved from this chat, AI summary with estimate, items with notes and the Move menu, "This report changed elsewhere" with Reload | `report/ReportPanel.tsx` | Kept; restyled (6.11) |
| J2 | Exports (PDF, Word, Excel, Markdown, HTML, CSV, JSON), defang, progress, Retry | `report/export/**`, `ExportMenu.tsx` | Kept; the Kind cell's word exports as written (D18) |
| J3 | Reports library page | `report/ReportsLibrary.tsx`, `pages/Reports.tsx` | Unchanged |

**K. Elsewhere**

| # | Feature | Today | New design |
|---|---|---|---|
| K1 | Working indicator, tab title prefix, Answer ready toast | `chat-activity/**` | Unchanged (D21) |
| K2 | Shortcut sheet (Ctrl/⌘+/) | `shortcuts/**` | Unchanged |
| K3 | Ask about this, Ask AI chips, palette Ask AI (prefill), Ask again for an unsaved new chat, hash clearing | `pages/Chat.tsx:152-215` | Unchanged; an arrival with a pending send opens in the docked start, never the hero (5.1) |
| K4 | Case Manager chat: compact transcript, case chips, quick actions, compact composer, case thread posting | `pages/casedetail/CaseChat.tsx`, `starters/CaseStarterChips.tsx` | Follows the shared components at its 42rem start-aligned column (D20) |
| K5 | Demo answers at $0, deterministic, "simulated" | backend `engine/demo_chat.py` | Unchanged |

### 3.3 Deliberate removals and supersessions

| Removed or replaced | Reason |
|---|---|
| The left-anchored 42rem reading column and the bubble on the lane's right edge (`lane.ts:78`, `UserTurn.tsx:52`) | D2: one centred axis |
| The 4-column card row from a 1,040 px stack (`StartScreen.tsx:12-14`) | The column is 48rem; four cards read as a 2 x 2 grid at that width (D7) |
| The meta row's lead "N lookups · time" (`MetaRow.tsx:57-70`) | Moved to the process line (D5); the words are unchanged |
| "The meta row follows the widest block of its answer" (`lane.ts:124-131`, `Message.tsx:404`) | The action row belongs to the answer and sits in the column; a block has its own ⋯ (D2) |
| The run log folding into the meta row when the answer starts | It collapses in place at the top (D5) |
| BlockCard's border frame and the 13 px hang | The panel frame; no hang at all: boxes on the column edge, text on the text edge (D2, D6) |
| The chat KPI tiles' `chrome="framed"` (`KpiGroupView.tsx:247`) | The Overview's strip tiles on the panel (D6) |
| Zero-result chips as a second row of chips | Rows at the end of the one list (D9) |
| Round 13 D6 "nothing moves when the first question is sent" (desktop) | The hero and its glide (D7) |
| "An assistant turn is unboxed with no avatar" | The assistant mark, which doubles as status (D13) |
| The step inspector as a modal Sheet inside each turn | One SideSheet `inspector` host for the page (D14) |

### 3.4 Measured before state

Taken from the seeded Demo on `92ace0fe` (`before/`, WebP, quality 80), with `before/capture-before.mjs`:

| File | What it shows | What is wrong with it |
|---|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | New chat (the capture clicked New chat, which focuses the composer), 1440 x 900 | Rows 100 to 480 of the conversation are empty; the composer's 2 px focus frame and its pale square Send are the heaviest objects on an empty page; the rail's empty state and its 40% wash read as unfinished |
| `03-answer-chart-desktop-light.webp`, `04-answer-chart-desktop-dark.webp` | "Show cases by severity per day for the last 7 days" | The question ends at x 1406, the prose starts at x 538; the chart card's border hangs outside the prose edge; the meta row's actions sit 880 px from its lead; follow-up chips wrap into two ragged lines |
| `05-streaming-run-log-desktop-light.webp`, `06-streaming-run-log-desktop-dark.webp` | A running entity investigation (stream slowed in the browser) | The run log is a small block at the top left under a lane-wide question; its totals float 670 px to the right; the rest of the page is empty |
| `07-answer-entity-desktop-light.webp` | The entity answer | Four paragraphs of prose at 15 px with inline code, then a bordered card; nothing tells alerts from event logs |
| `08-report-panel-desktop-light.webp` | The report panel open (split, the rail collapsed to the strip) | Usable; the panel header and item cards use their own spacing, unlike the conversation |
| `09-brief-history-strip-desktop-light.webp` | A shift brief (Brief block) with the strip | Nested bordered cards inside a bordered card |
| `10-start-phone-light.webp`, `11-answer-phone-light.webp` | 390 x 844 at 2x | A 300 px void above the start stack; a 14 px composer (iOS zooms a field under 16 px); the chart card cut by the composer |

Layout shift, measured in this package with a `PerformanceObserver` on the Vite dev server (an
indicator; the budget run uses a production build, 9.4): opening `#/chat` when a conversation exists
restores the newest one and read **0.26**: the `role=log` element painted at y 124 (256 px tall),
moved to y 684 (0.075), then back to y 124 at 580 px tall when its blocks resolved (0.178), plus
0.006 from the suggestions row moving 62 px. Round 19's production run recorded 0.102 for the new-chat
start screen (`docs/research/2026-12-round19/ui/MEASURE.md:231-234`).

Where the shift comes from (corrected after the critique, point 20): not the frame width, which
`useChatGeometry` already reads in a layout effect before the first paint
(`useChatGeometry.ts:158-176`), as `StartScreen` reads its own width and lane height
(`StartScreen.tsx:367-384`). The causes are (1) the list-load phase: while `activeId` is
`undefined` the page draws the restoring loader and the dock at the foot
(`ChatWorkspace.tsx:452-454`, `:657-691`), and then whatever the selection picks; (2) the
bottom-anchored stack growing upward as its cards land; (3) block placeholders that reserve the
content height only (`Message.tsx:340-390`) while the resolved card adds a title, a caption, a legend
and its padding. D8 gives each cause its own rule.

A Demo planner observation for LOGS (not CHATUI's to fix): "Which detection rules created the most
cases in the last 7 days?" was answered with "3,216 events … by rule" (before/08), an events count for
a cases question, the confusion R20's alerts-versus-events work is meant to remove.

---

## 4. Contracts

### 4.1 Configuration

None. No config key is added, changed or read anew. The existing `chat_agent.*` keys keep their
meaning; `chat_agent.animated_brand` still drives only the nav ring.

### 4.2 Viewer preferences and browser storage

| Key | Values | Change |
|---|---|---|
| `UserPrefs.misc.chat_lane_width` and `localStorage soc.chat.lane` | `comfortable`, `wide`, `full` (absent = `full`) | Same values, new caps: 48rem, 72rem, the lane (D3). An unknown value is read as the default (`lane.ts:204-205`). |
| `UserPrefs.misc.chat_suggest_start`, `chat_suggest_follow_ups` | booleans, absent = on | Unchanged |
| `soc.chat.rail`, `soc.chat.report`, `soc.chat.stream`, `soc.chat.followups.ignored` | as today | Unchanged |
| `localStorage soc.chat.start-hint` (new) | `history` or `empty` | Written whenever the conversation list resolves (whether this viewer has at least one conversation); read only when the pre-selection frame reaches its 1,000 ms ceiling, to choose the layout shown then (D8 (a), 5.1). Layout only, never data; the Round 19 precedent is `soc.demo.active-hint`. A missing or unreadable value means `empty`. |

Every storage access stays guarded (try/catch); the page renders correctly without any of them.

### 4.3 Models, types and the record-kind contract with LOGS

CHATUI adds no field to `backend/app/models.py` or `webui/src/lib/types.ts`. It consumes LOGS's and
HUNT's additions once merged, and renders nothing for any of them that is absent.

**What LOGS ships, and what CHATUI does with it** (LOGS SPEC 4.8 and 6.3):

| LOGS ships | Where | CHATUI |
|---|---|---|
| A Kind column in chat event tables: key `record_kind`, label "Kind", after Time; the cell text is the word "Alert", "Event" or "Undeclared", code-built and trusted | `logs/SPEC.md:1044-1048` (`event_columns`, `agents/chat_tools/logs.py:1344-1367`) | The cell as the data token with its glyph (D18 (a), D29) |
| A `record_kind` input on `search_logs`, `log_stats` and `investigate_entity` (`alert`, `event`, `undeclared`; `any` normalised away) | `logs/SPEC.md:1049-1055` | The run log token "Records: …" when the step's display parameters carry it (D18 (b); request 1 below) |
| `group_by` value `record_kind` (alias `kind`) | `logs/SPEC.md:1052-1053` | The run log's "Group by" token reads "record kind" (`message/format.ts` maps the value; the generic reading would show `record_kind`) |
| Counts by kind in every observation (`record_kinds`, `record_kinds_sentence`) | `logs/SPEC.md:1068-1072` | Nothing to draw: the model sees them and its prose states them ("3 alerts … and 9 event logs") |
| `record_kind` on a query artifact filtered by kind, and the `_index` clause in its query text | `logs/SPEC.md:1076-1077` | The query text already shows the clause. The field itself does not reach the Console today (the query block passthrough keeps six fields, `backend/app/agents/blocks.py:3582`); CHATUI draws no query-block kind unless LOGS carries it through the passthrough and the contract file, which LOGS owns |
| `webui/src/lib/record-kind.ts`: `recordKindWord(kind)`, `recordKindLine(row)` | `logs/SPEC.md:1799-1800` | Every word CHATUI shows comes from this module, never from chat code |

LOGS adds no block-level kind field and no record-kind facts or counts to the chat entity artifact
(`agents/chat_tools/log_entity.py:538-549`: the facts are Window, First seen and Matched as; the
counts Events and Sources answered). CHATUI therefore draws no kind tag on a block's title row and no
"Record kinds", "Alerts" or "Event logs" panel (the first draft's mockup did; it is redrawn).

**One vocabulary** (shared with LOGS 6.2 and 6.3; CHATUI writes no word of its own):

| Stored value | Table cell and every export (CSV, Markdown, HTML, Word, Excel, print, JSON) | Data token in a chat table | Run log filter token | LOGS's read list filter (6.2) | EventSheet line (LOGS 6.3) |
|---|---|---|---|---|---|
| `alert` | Alert | Alert, `Siren` glyph | Records: Alerts | Alerts | "Alert, {feed} feed" |
| `event` | Event | Event, `Activity` glyph | Records: Events | Events | "Event, {feed} feed" |
| `undeclared` | Undeclared | Undeclared, no glyph | Records: Undeclared | Undeclared | "Record, {feed} feed (the feed declares no role)" |
| `any` or absent | none | none | none | All kinds | today's words |

Prose words are the model's: it says "alerts" and "event logs" (LOGS's prompt section "Alerts and
event logs", `logs/SPEC.md:1144-1153`). A cell's "Event" is one event log record; the Help Center
says so beside the Kind column (10.1). Because the cell holds the word, exports write it as they
write any cell, JSON included; no export code changes.

**Requests to LOGS**, recorded for the orchestrator (CHATUI cannot edit LOGS's files):

1. Add `record_kind` to the `display_keys` of `search_logs`, `log_stats` and `investigate_entity`
   (`agents/chat_tools/logs.py:1446`, `:2147`; `agents/chat_tools/log_entity.py:240-241`). Without
   it the run log cannot name the filter: D18 (b) shows nothing and A20 is recorded as not
   applicable in AS-BUILT.
2. Export the read list's plural filter words from `record-kind.ts` (for example
   `recordKindFilterWord(kind)`: "Alerts", "Events", "Undeclared"), so chat and the AI investigation
   tab share one place for them. Until then CHATUI defines no word and asks the orchestrator.
3. Open question Q9: the entity block's count "Events" and the table title "Matching events"
   (`log_entity.py:545-547`, `:592`) also count alerts once a source declares an alert feed;
   "Records" and "Matching records" would follow LOGS's own rule never to call alerts events. LOGS's
   call; CHATUI renders whatever title LOGS sends, and its mockup draws today's titles.

**The golden fixture.** CHATUI part 2 adds one backend test, `backend/tests/test_chat_record_kind_golden.py`
(a test only, no product code). It builds a fan-out entity table and a single-source `search_logs`
table through LOGS's merged `event_columns` and `event_row`, materialises them to answer blocks
through `agents/blocks.py`, builds one step's display parameters through the tool's
`display_params` with `record_kind="alert"`, and compares all three with
`webui/src/soc/chat/blocks/__fixtures__/record-kind.golden.json` (`UPDATE_GOLDEN=1` rewrites it; any
drift fails). The Vitest acceptance tests A19 to A21 read that fixture, never one CHATUI writes by
hand, so a word LOGS changes fails CHATUI's tests instead of silently showing no token.

**HUNT**: the `daily_review` starter (a `ChatStarter` like any other, label "Daily event review",
`hunt/SPEC.md:1474-1480`) and the promptbooks module `webui/src/lib/hunt-prompts.ts` exporting
`HUNT_PROMPTS` (`hunt/SPEC.md:1457-1460`). An unknown starter id gets the neutral glyph
(`starter-icons.ts:1-8`).

### 4.4 Routes, audit, storage, SSE

No new or changed route; the page calls exactly the routes it calls today (`chat-api.ts`). No audit
action. No KV namespace, index, table or mapping. No SSE topic or frame; the page keeps one
multiplexed EventSource (Round 16) and the `chat.turn` / `chat.read` frames.

### 4.5 Demo behaviour

Unchanged: the Demo answers every starter, chip and question at $0 with "simulated" money figures.
The after screenshots are taken from the seeded Demo with the questions of 10.7. The hero greets the
Demo user like any other.

### 4.6 When a dependency is unavailable

| Dependency | Today | New design |
|---|---|---|
| `/api/chat/context` fails with nothing cached | Empty state and access popover say so with Retry | Same; the start shows every category pill (the library gates its own prompts) |
| `/api/chat/starters` fails | "Couldn't load suggestions." with Retry | Same, in the card area; the composer above it is unaffected and nothing above it moves |
| Conversation list slow | The restoring loader and the dock at the foot | The pre-selection frame for at most 1,000 ms, then the layout the hint predicts (5.1) |
| Conversation list fails | Fail-closed error with Retry in the rail | Same; at the 1,000 ms ceiling the conversation shows the start the hint predicts (a new chat works without the list) |
| Thread restore fails | Callout with Retry and Start new chat | Same, shown at once; the reveal gate applies to a transcript only |
| The blocks chunk is slow or fails | The per-block boundary (`BlockBoundary.tsx`) | Same; the restored transcript is revealed at 1,000 ms whatever the chunk does, and its placeholders already hold the blocks' boxes (5.2) |
| The network goes away | A running turn ends "Connection lost" and re-attaches | Same, plus the offline line; Send still tries (D23) |
| LOGS's or HUNT's additions not merged | n/a | Nothing renders for them (4.3) |

---

## 5. Behaviour in detail

### 5.1 The start layout

1. **Structure.** The conversation section's children are always, in DOM order: the toolbar, the
   region above the dock, the dock, the region below the dock (the inspector host portals out). The
   dock is the outer `overflow-hidden` box kept for the scrollbar gutter (`ChatWorkspace.tsx:657`),
   holding the budget alert, the offline line, the thread catch-up and the composer. It never
   changes its DOM place or its parent in any layout: moving a node in the DOM would blur the
   focused textarea. A layout only changes what the two regions hold and which one grows.

   | Layout | Region above the dock | Region below the dock | Grows |
   |---|---|---|---|
   | `pending` (the list is loading, D8 (a)) | the transcript region, `visibility: hidden` | empty | above |
   | `hero` | the spacer and `StartHead`, fixed heights | the trust line and `StartBody`, in a scroll wrapper (`min-h-0 overflow-y-auto`) | below |
   | `docked` | the transcript lane: the transcript header when there is one, then the docked start stack bottom-anchored (`Transcript.tsx:826`, `:894`) | the trust line | above |
   | `conversation` | the transcript lane | empty, no height | above |

2. **Decision** (`useStartLayout`, in this order):
   - Case-scoped chat: `docked` start or `conversation`, never `hero` or `pending`.
   - The conversation list has not resolved (`activeId === undefined`,
     `useChatConversations.ts:1184-1188`): `pending`, until it resolves or for at most 1,000 ms; at the
     ceiling, `conversation` with the restoring loader when the hint says `history`, else the start
     layout below.
   - The transcript has turns, a `replace` (restoring, or a restore failure) or a restore in progress:
     `conversation`.
   - A send intent is pending (`conv.topic`, `conv.entity`, `conv.resend`; `Chat.tsx:150-208`):
     `conversation` with an empty lane, so the question appears at the top of the lane with the dock
     already at the foot. If the intent fails (its toast), the docked start fills the lane; the dock
     does not move.
   - The transcript has a header (`hasHeader`: "Conversation not found" or a retention note,
     `ChatWorkspace.tsx:426-447`): `docked`, with the header at the top of the lane above the
     bottom-anchored stack, so the notice and its Dismiss always show.
   - Otherwise (a new chat): `hero` when the conversation is at least 560 px wide and the hero fits
     its height (5.2), else `docked`.
3. **When it is decided.** At the first resolved frame of each start screen, on New chat, on a thread
   change, and on a change of the conversation's WIDTH (the rail docked or collapsed, the report
   split opened or closed, the window resized sideways) while the composer neither has focus nor
   holds a draft. A change of height alone (a window resized vertically, a tablet's resizing
   keyboard) never re-decides: a hero that no longer fits scrolls its region below (the
   suggestions), never the toolbar, the head or the composer. Hysteresis: `docked` becomes `hero`
   only when the hero fits with 48 px to spare; `hero` becomes `docked` as soon as it does not fit.
4. Visual order equals DOM order in every layout (WCAG 1.3.2, 2.4.3).
5. **The glide** (`useDockGlide`). When the first question is sent from the hero, the layout becomes
   `conversation`: the head, the trust line and the suggestions unmount, the transcript lane mounts
   in the region above, and that region becomes the one that grows, so the dock moves to the foot.
   `useDockGlide` records the dock box's top at the send and again in a layout effect after the
   change, sets `transform: translateY(previous - next)` on the dock's OUTER box (never on the
   composer inside it, which the box's `overflow-hidden` would clip for the whole glide) with no
   transition, forces a style read, then transitions `transform` to `none` over `var(--motion-pane)`
   (350 ms) on `var(--motion-ease-spring)`. The first exchange then fades in over 150 ms. Under
   `prefers-reduced-motion: reduce` nothing animates. Focus stays in the textarea throughout, and
   the textarea accepts typing during the glide. New chat from a conversation, when the hero is
   chosen, glides the other way.
6. **The start stack's state is lifted** into `useStartStack` (new, `starters/useStartStack.ts`), owned
   by `ChatWorkspace`, and drawn by two views: `StartHead` (mark, greeting `h3`, catch-up or
   capability line) and `StartBody` (card grid, retry row, pills). In the docked layout both render
   inside today's `section`, labelled by the greeting; in the hero they are siblings of the dock.
   The controller holds every piece of state `StartScreen` holds today
   (`webui/src/soc/chat/starters/StartScreen.tsx`): the applied result and its slots
   (`starterSlots`), the card count and columns from the body's measured width (`:367-384`), the
   skeleton timer (`:429-437`), the roving focus index (`:452-457`), the hides with their Undo history
   and toast ids (`:506`), the dismissals waiting to post, the hold while the pointer or focus is in
   the grid (`:626-627`), the never-shorter floor within one result (`:682-731`), Retry's busy state
   and focus hand-back (`:751-753`), the visible catch-up with the clauses of hidden cards removed
   (`:46-50`, `:348`), and the `viewed` keys reported to the host. The hide toast rule is kept.
7. **Keyboard.** Ctrl+Z (⌘Z) undoes the last hide when bound on the head node and the body node only,
   never on the dock or any ancestor of it, so Ctrl+Z in the composer undoes text and never a hide.
   The card list keeps its own name, "Suggested questions" (`StartScreen.tsx:871`), in both layouts.
   In the hero the hide toast reads its anchor from the conversation section
   (`data-chat-start-host`), because the hero renders no scroll lane (`StartScreen.tsx:139`).
   Leaving the start screen ends Undo as today: waiting dismissals post and the toasts close.

### 5.2 Layout stability (D8)

- **Hero arithmetic** (CSS px; the conversation section is a size container, and `cqh` is its height
  H, which includes the 48 px toolbar):
  - the spacer T = `clamp(1.5rem, calc(40cqh - 16.25rem), 12rem)`, so the composer's centre
    (48 + T + 144 + 24 + 44) sits at 40% of H whenever T is inside its range;
  - the head, 9rem (144 px), content top-aligned: the mark 44, 16, the greeting 30, 6, the line slot
    reserved for two lines of 22 px (three lines below a 45rem conversation, where the server's
    160-character catch-up, `CatchUpLine.tsx:4-6`, can wrap to three); one line leaves the slot's
    second line empty, so nothing above the composer ever moves;
  - 24 px, then the composer at rest (at most 88 px);
  - the region below: the trust line (8 + 16), 16 px, the card grid (two rows of 84 px cards with an
    8 px gap, 176 px), 12 px, the pills (28 px), 24 px.
- **Fit.** The hero needs 48 + 24 + 144 + 24 + 88 + 24 + 16 + 176 + 12 + 28 + 24 = 608 px of
  section height; from `docked` it needs 656 px (hysteresis). Worked cases: a 1440 x 900 viewport
  gives H = 844, hero, T = 78, the composer's centre at 338 px (40%); 1366 x 768 with browser chrome
  (a 657 px viewport) gives H = 601, docked; a 1280 x 600 viewport gives 544, docked; 1920 x 1080
  gives 1,024, hero, T = 150; a 768 x 1024 portrait tablet is a hero, and with the keyboard open
  (about 600 px of viewport) it is not re-decided while the composer has focus: the region below
  scrolls and the composer stays fully in view.
- **Nothing that loads later moves the composer**: the head is fixed with its line slot reserved, the
  cards have one fixed height, and the trust line is static text.
- **The suggestions** reserve the grid's exact box from the first frame; the skeletons show after
  600 ms if the read has not landed; a card swap is the existing opacity cross-fade.
- **The pre-selection frame** (D8 (a)): the toolbar reads "Chat"; both regions and the dock are
  `visibility: hidden` (laid out, so nothing reflows when they show); released when the selection
  resolves or at 1,000 ms. The rail shows its own list-loading state throughout.
- **Restore reveal** (D8 (d)): when a conversation's saved transcript is applied (`conv.restoring`
  turns false with items for `activeId`), `Transcript` keeps the "Restoring conversation"
  `LoadingState` over its content (the content `visibility: hidden` beneath it), scrolls to the end
  (or to the deep-linked message), and removes the loader when the AnswerBlocks chunk promise has
  settled, or at 1,000 ms, whichever is first: one class change, no transition. The rail, toolbar
  and composer stay visible and usable throughout. Screen readers hear nothing new (the log is
  `aria-live=off`).
- **Placeholders** (D8 (e)): a block's placeholder is `BlockFrame` (new, in the chat route chunk; the
  same frame `BlockCard` draws) with the block's own title and caption, so their wrapping is real,
  and a body box of `placeholderBodyHeight(block, width)` (new `blocks/placeholder-geometry.ts`,
  route chunk, pure): a chart is the plot height plus its legend rows from the series count and the
  width; a table or case list is the header plus min(rows, 10) rows plus the View all row above 10;
  a KPI group is the tile rows from `kpiGridColumns(count, width)` times the tile height; a timeline
  is its rows; a heatmap its fixed height. The renderers import the same constants, so the two can
  only change together. Renderers whose height depends on text (entity, Brief, markdown, MITRE,
  comparison, guide) reserve a typical height and are outside the equality claim; for them the
  reveal gate (restored threads) and the existing follow-the-bottom rule (live turns,
  `Transcript.tsx:667-676`) apply. M10 measures the equality in a real browser.
- **Preload** (D8 (f)): `import('../blocks/AnswerBlocks')` through `requestIdleCallback` (fallback
  `setTimeout(…, 200)`) once the conversation list holds at least one conversation or a thread is
  restoring.

### 5.3 The running turn

The process line renders from the first stream event in the place the settled line will take. Its
words are today's live header, unchanged (`RunLog.tsx:520-535`); only where they sit changes.

| State | Process line (words unchanged) | Mark (24 px tile) | Right side |
|---|---|---|---|
| Before the first lookup | "Working" (the expanded log beneath reads "Reading your question…", then "Choosing lookups…", `RunLog.tsx:436-458`) | `LoadingGlyph` on the primary tile | the running tokens and cost once known |
| Lookups running | "Working · N lookups" | the same | "1.2k tokens · $0.002" (with "simulated" in the Demo) |
| Answer text streaming | "Working · N lookups" | the same | adds "≈ N output tokens" |
| Waiting for a turn slot (`live.waiting`) | "Waiting for another answer to finish" | `Hourglass` 14 px on a neutral tile (`bg-muted text-muted-foreground`), static | as above |
| Recovering (`live.connection === 'recovering'`) | "Connection lost. Checking whether the answer was saved" | `LoadingGlyph` on a neutral tile | as above |
| Stopping (`live.stopping`) | "Stopping after the current step" | `LoadingGlyph` on a neutral tile | as above |

- Each figure group stays whole and the line wraps only between groups; on a narrow column the right
  side drops under the label (today's rule, `RunLog.tsx:536-545`). The state sentence wraps between
  its words like prose.
- The run log is expanded under the process line while the turn runs, as today; the turn's prose,
  when it starts, appears under the log, and the log collapses (the `grid-rows` transition; none
  under reduced motion). The analyst's own toggle wins for the rest of the turn.
- Rejoin (D24): a re-attached turn renders its done steps at once and continues.
- Stop: today's paths and copy; once settled the mark is a muted `Square` on a neutral tile and the
  label reads "Stopped" with the time.

### 5.4 The settled turn

- **The "what"** is built in code (`process-text.ts`) from the turn's TOOL steps only
  (`kind === 'tool'`), never from model steps ("Thinking", "Writing the answer", "Continued the
  answer (part N)") or the quiet notes (`RunLog.tsx:89-105`), and only from steps that ended `ok`: a
  failed, timed out, denied, skipped or stopped step is named in the run log, not in the summary. It
  takes the first two distinct labels in run order, lowercases the second at its first letter unless
  its first word is an acronym (its second letter is a capital, as in "IP reputation"), joins them
  with ", ", and adds " and more" when there are further distinct labels. The figures are `metaLead`'s
  words unchanged ("6 lookups · 4.1 s"), where lookups count every tool call. Worked example: a turn
  that counted cases twice, searched logs three times and looked up one indicator reads "Counted
  cases, searched logs and more · 6 lookups · 4.1 s": the words name kinds of work and the one number
  counts lookups, so the line never puts two numbers side by side to be compared. "and more" carries
  no number for that reason; the expanded log lists every step.
- No lookup: no "what" ("Answered in 1.1 s" alone). A product-help turn reads "Product help". A
  failed, stopped or partial turn shows its outcome word first, as `metaLead` does today
  (`MetaRow.tsx:57-70`); a turn whose tool steps all failed has no "what". The "what" may truncate
  with an ellipsis, its full text in the button's accessible name; the figures never truncate.
- The process line is a disclosure (`button`, `aria-expanded`, `aria-controls` the run log) when the
  turn has steps; otherwise plain text.
- The run log, collapsed, is kept mounted (`hidden`) as today so Inspect and its ids are stable.

### 5.5 Performance and caching

- No new request. The starters' 60 s cache and two-minute refresh, the context cache, the
  conversation list refresh and every SSE path are unchanged.
- Rendering: `Message` stays memoised (`Message.tsx:896`); the process line and the action row take
  only primitive props; follow-ups render only on the latest turn; the inspector host re-renders
  only its sheet.
- The blocks chunk is preloaded only when it will be needed (5.2). The chat route chunks and the
  blocks chunk have size budgets (9.4); the entry chunk is unchanged.

### 5.6 Failure modes and restart

- Every failure keeps today's notice and recovery. Neither the pre-selection frame nor the reveal
  gate can strand a blank page (1,000 ms ceilings) or hide an error. The glide never blocks input.
- A reload restores the newest conversation (or the deep link) through the existing paths; a running
  turn re-attaches (D24). The only new stored value is the layout hint; a wrong hint (cleared
  storage, another device) can change the layout once after the ceiling, which the cold-cache
  variant of M1 measures.

### 5.7 The step inspector host

- `InspectorHost` (new `workspace/InspectorHost.tsx`, part 1) holds one record, `{conversationId,
  messageId, step}`, or none, and renders one `SideSheet` kind `inspector` at `record` width with
  today's `StepInspector` content. `Message` reads an `InspectorContext`: with a host, Inspect calls
  `host.open(record, opener)`; without one (the Case Manager embed), `Message` keeps today's per-turn
  modal sheet.
- Inspect on another step of any answer swaps the record in place (the title changes; the sheet
  scrolls to its top); there is never a second sheet. The host closes the sheet when the
  conversation changes (New chat, another thread) and keeps it across re-renders of the same thread.
- Modality: non-modal when `frameWidth - 560 - railZone >= 640` (`railZone` 265 with the rail docked,
  49 with the strip, 0 with the Sheet), from `useChatGeometry`; modal otherwise. Reference widths:
  1920 with the navigation at 64 and the strip, 1,247 px uncovered, non-modal; 1920 with the
  navigation at 240 and the rail docked, 855 px, non-modal; 1440 and 1280 in every arrangement,
  modal.
- `SideSheet` gains `beside?: boolean` (`webui/src/ui/side-sheet.tsx:84-94`): given, it replaces the
  viewport rule for an inspector; omitted, today's rule holds; a `task` sheet ignores it. Every other
  caller is unchanged.
- With the report split open, the inspector lies over it (the sheet is fixed to the window's right
  edge, wider than the panel); the report stays open and is there when the inspector closes.
- Focus follows SideSheet's rule: back to the Inspect button that opened it, or to the last one used
  outside the sheet while it was open.

### 5.8 Offline

- `useOnline` (new, `composer/useOnline.ts`): `navigator.onLine` at mount, then the window's `online`
  and `offline` events. While offline, `OfflineLine` renders above the composer in the dock, and the
  composer's field description includes the same sentence; the placeholder, Send and every send path
  are unchanged (D23). Coming back online removes the line; nothing is queued or sent.

---

## 6. Console design

The mockup (`mockup/chat-mockup.html`, screenshots `mockup/01` to `mockup/15`) shows every element
below in both themes. Sizes are CSS pixels at 100% zoom; classes are the Tailwind classes the
Console's config defines (`webui/tailwind.config.js:127-139` for the type scale).

### 6.1 Geometry

| Element | Value |
|---|---|
| Frame | Unchanged: bleeds the shell inset, `h-[calc(100dvh-3.5rem)]`, `overflow-clip` |
| History rail | 264 px + 1 px hairline; strip 48 px + 1 px; Sheet `max-w-[20rem]` (unchanged thresholds) |
| Conversation section | `@container [container-type:size]` (unnamed, so today's `@[40rem]:` and `@[30rem]/meta` queries keep resolving; `cqh` units become available), flex column; children always toolbar, region above, dock, region below (5.1) |
| Toolbar | `h-12` (48 px), `pl-5 pr-3`, the title on the conversation's start edge (D11) |
| Lane | Three tracks (unchanged list, `lane.ts:35`): gutter `clamp(1rem, 2.5cqi, 2.5rem)`, the data lane `minmax(0, var(--chat-lane-max))`, gutter |
| `--chat-lane-max` | Comfortable 48rem, Wide 72rem, Full width 100% (D3) |
| `--chat-col` | 48rem (768 px), the edge of every box. The column class: `col-start-2 col-end-3 w-full min-w-0 max-w-[var(--chat-col,42rem)] [justify-self:var(--chat-align,start)]`; the Workspace sets `--chat-col: 48rem` and `--chat-align: center`, the Case Manager embed sets nothing and keeps 42rem on the start edge (D20) |
| `--chat-inset` | 1rem from a 40rem conversation (`@[40rem]:[--chat-inset:1rem]` on the lane), 0 below it and in the embed. Text rows outside boxes use `px-[var(--chat-inset,0px)]` |
| `--chat-prose` | 40rem (640 px), from the text edge: the prose element inside its inset row has `max-w-[var(--chat-prose,100%)]` |
| Boxes | The composer, start cards, notices, the clarify card, compact framed blocks and follow-up rows span the column; each pads its text by 16 px (`px-4`), so their text and the inset rows' text share one edge |
| Wide block | `col-start-2 col-end-3 w-full min-w-0` (the whole data lane, never narrower than the column because the lane's floor is the column's width under every preference) |
| Exchange rhythm | 40 px between exchanges; question to answer 24 px; process line to prose 12 px; prose to first block 16 px; block to block 12 px; last block to action row 12 px; action row to follow-ups 20 px |
| Dock | `pt-1 pb-4` (phone `pb-[max(0.75rem,env(safe-area-inset-bottom))]`), the composer in the column; in the hero `pt-6 pb-0` (5.2) |
| Hero | the spacer `clamp(1.5rem, calc(40cqh - 16.25rem), 12rem)` above a 9rem head (5.2) |

Reference widths (the conversation zone, rail docked, report closed; `laneWidthChoiceMatters` is
true when the lane exceeds 48rem):

| Window, navigation | Conversation | Lane | Column (boxes) | Text edge to column edge | Prose | Data lane: Full, Wide, Comfortable | View group |
|---|---|---|---|---|---|---|---|
| 1280, nav 240 | 775 | 736 | 736 | 16 | 640 | 736, 736, 736 | hidden |
| 1440, nav 240 | 935 | 888 | 768 | 16 | 640 | 888, 888, 768 | shown |
| 1440, nav 64 | 1,111 | 1,055 | 768 | 16 | 640 | 1,055, 1,055, 768 | shown |
| 1920, nav 64, rail as strip | 1,807 | 1,727 | 768 | 16 | 640 | 1,727, 1,152, 768 | shown |
| 390 x 844 phone | 390 | 358 | 358 | 0 | 358 | 358 | hidden |

In every row but the phone, a framed block no wider than the column has its title on the text edge
(M6 asserts it within 1 px).

### 6.2 Type

| Use | Class | Size / line, weight |
|---|---|---|
| Hero greeting | `text-3xl` | 24/30, 650 |
| Docked greeting | `text-2xl` | 20/26, 600 |
| Catch-up and capability line | `text-md` (hero), `text-base` (docked) | 15/22, 14/20, 400, muted; clauses `text-foreground font-medium` with a 1 px underline at 60% of `--border-strong`, offset 3 px |
| Toolbar title | `text-base font-semibold` | 14/20 |
| Rail New chat | `text-base font-medium` | 14/20 |
| Rail rows | `text-sm` | 13/18; active 500 |
| Rail group labels, times | `text-2xs` | 11/14, 500 for labels, tabular for times |
| Question bubble | `text-md` | 15/22 |
| Process line | `text-sm` | 13/18; "what" 500 foreground; figures muted, tabular |
| Answer prose | `text-lg leading-relaxed` | 16/26 |
| Prose headings | level 1 `text-xl`; level 2 `text-lg font-semibold`; level 3 `text-lg font-medium` | 18/24 600; 16/24 600; 16/24 500 (`ChatMarkdown.tsx:767-771` today 14 and 13 px) |
| Inline code in prose | `font-mono text-base` on `bg-muted` | 14 px (today `text-xs`, `ChatMarkdown.tsx:671`, `:708`) |
| Block title | `text-base font-semibold` | 14/20 |
| Brief (`report` block) title; its section headings | `text-xl`; `text-lg font-semibold` | 18/24 600; 16/24 600; section text at the prose size |
| Block caption, scope line | `text-xs` | 12/16, muted |
| Table header / cells | `text-xs font-medium` / `text-sm` | 12/16 muted / 13/18; numbers tabular |
| Action row | `text-xs` | 12/16, muted |
| Follow-ups label / rows | `text-xs font-medium` / `text-base` | 12/16 muted / 14/20; the "Widen the search:" prefix muted |
| Composer text | `text-lg` | 16/24 |
| Every other chat text field | `CHAT_FIELD_TEXT` (`text-lg sm:text-sm [@media(pointer:coarse)]:text-lg`) | 16/24 on touch screens and phones, 13/18 otherwise (D4) |
| Control chips, composer hint | `text-xs font-medium` / `text-xs` | 12/16 |
| Start card question / reason | `text-base font-medium` / `text-xs` | 14/20, two lines at most from two columns / 12/16 muted, one line |
| Data tokens (run log parameters, the Kind cell, the entity kind word) | `text-2xs` | 11/14, like the rail's group labels and times and the axis ticks |
| Trust line, offline line | `text-xs` | 12/16, muted |

No arbitrary text size (the console grammar guard counts them, ui-standard:113-117). Prose keeps
`proportional-nums`; numbers in tables, meters, times and run log figures are `tabular-nums`.

### 6.3 Colour, surfaces, borders, icons

- Surfaces: conversation `bg-background`; rail and strip `bg-surface`; answer blocks, the clarify card
  and report items `.surface-panel` (which remaps `--card`, `--muted`, `--hover`, `--accent`,
  `--border-strong`, `--input` and the semantic text steps, `theme.css:1722-1747`); the question
  bubble `bg-secondary`; the composer and start cards `bg-card`; menus, popovers and sheets as their
  primitives.
- Colour is for meaning only: `primary` for the assistant mark, Send, links, focus, the unread dot
  and the "In report" chip; semantic colours only inside data (severity, verdict, status), urgency
  dots, failure icons and notices. Data tokens, the Kind cell included, are neutral (D18).
- Borders: `border-border` hairlines for the rail divider, start cards, table rows and control chips;
  `border-input` at full strength (3.27:1 light, 4.22:1 dark) for the composer and the rail's search
  field, where the edge identifies the control. Data tokens and follow-up rows have no border.
- Shadows: `shadow-elev1` on the composer only (D10); the Jump to latest pill `shadow-menu`
  (detached); overlays as their primitives. No other resting shadow.
- Radii: start cards and control chips `rounded-md` (8 px); data tokens `rounded-sm` (6 px); the
  composer, blocks and report items `rounded-xl` (14 px); the bubble `rounded-xl` with its
  bottom-right corner `rounded-br-sm`; the mark tile `rounded-md` (24 px tile) and `rounded-xl`
  (44 px hero tile).
- Icons: lucide only, `strokeWidth` default; 16 px in controls (`size-4`), 14 px in the process line,
  the action row and the follow-up rows (`size-3.5`), 12 px in data tokens (`size-3`), 20 px in the
  hero mark (`size-5`). Decorative icons are `aria-hidden`. New uses: `Sparkles` (mark), `Hourglass`
  (waiting), `SquarePen` (New chat), `Binoculars` (`daily_review`), `Siren` and `Activity` (Kind
  cells), `ArrowUp` (Send), `CornerDownRight`, `ZoomOut` and `ArrowRight` (the one list), `Layers`
  (Sources), `WifiOff` (offline line).
- Contrast gate (`webui/scripts/gate-contrast.mjs`, both themes): CHATUI adds whichever of these pairs
  the gate does not already measure: data-token text (`--foreground` and `--muted-foreground`) on
  `--muted` over `--background` (on `--panel-muted` it is measured today, 4.94:1 for muted text,
  `theme.css:92-95`); the process line's muted figures on `--background`; the neutral notice's text
  on `--muted` at 60% over `--background`; the offline line's muted text on `--background`. A
  disabled Send is exempt (WCAG 1.4.11) and is not added.

### 6.4 The start screen

**Hero** (mockup 01, 02):

```
                 [mark 44]
            Good morning, Priya                                   text-3xl
  Since 09:12: 40 new cases (6 critical) and 1 new campaign.       text-md, clauses as buttons; two lines reserved
  +-- composer (48rem) ----------------------------------------------+
  | Ask about cases, logs, metrics or this console                   |
  | [lock Read-only] [db All sources . Auto v]  / commands . @ scope  ... (Send) |
  +-------------------------------------------------------------------+
          Answers can be wrong. Check the evidence.                 trust line, 8 px under
  +-- card (84 px) ------------------+ +-- card (84 px) ------------------+
  | [icon] Which of the 40 cases ... | | [icon] Why does CASE-000043 ...  |
  |        * 6 critical              | |        * Waiting for review ...  |
  +----------------------------------+ +----------------------------------+
  +-- card --+ +-- card --+            (2 x 2, gap 8 px)
    Investigate  Hunt  Posture  Report  Learn the app  All prompts   (centred)
```

- Mark: 44 px `rounded-xl bg-primary/10 text-primary`, `Sparkles` 20 px; greeting `mt-4`; line
  `mt-1.5` in its reserved slot; composer 24 px under the head; trust line `mt-2`; cards `mt-4`;
  pills `mt-3`.
- Card: a `button`, `rounded-md border border-border bg-card px-4 py-3`, from two columns a fixed
  `h-[5.25rem]` (84 px): family icon 16 px muted at the top left, the question `text-base
  font-medium` clamped to two lines (`line-clamp-2`), the reason `text-xs` muted on one line
  (`truncate`) after a 6 px urgency dot (`bg-critical` or `bg-warning`, `aria-hidden`). The button's
  text content is the whole question (the clamp is visual only), so its accessible name is complete,
  and its tooltip shows the whole question and reason. One column (a phone) keeps each card's own
  height with no clamp, as today. Hover `bg-hover`, pressed `bg-accent`, the shared `focusRing`;
  under `prefers-contrast: more` `border-border-strong`; forced colours `CanvasText`. Hide for a day:
  unchanged (24 px X, opacity on hover and focus, always on touch screens).
- Suggestions as rows were rendered for comparison (`mockup/16`, the same four questions as a list
  under the composer) and declined: the rows read as a table of results under the composer, they
  take 48 px more height than the 2 x 2 grid, and long questions run the full width of the column;
  the fixed-height cards are no longer ragged, which was the fault the critique found.
- Pills: unchanged component, `rounded-full` 28 px ghost pills (`h-7 px-2.5 text-xs font-medium
  text-muted-foreground hover:bg-hover hover:text-foreground`), centred as one wrapping row.
- The head, the composer and the grid share the column (48rem).

**Docked** (phones, short screens, arrivals; mockup 05, 06): today's bottom-anchored stack with the
mark 36 px (visually hidden below a 600 px lane height), the greeting `text-2xl`, the line
`text-base`, today's columns by width (one column of three cards below 560 px, two by two from
560 px), the pill row scrolling sideways under its existing right-edge fade below 560 px, the
composer docked, the trust line 8 px under it.

### 6.5 The question and the transcript chrome

- Bubble: its right edge on the column's edge (`justify-self-end` inside the column), at most 80% of
  the column, `rounded-xl rounded-br-sm bg-secondary px-4 py-2.5 text-md`; hover actions unchanged,
  left of the bubble.
- Jump to latest: a 32 px pill, `rounded-full bg-card border border-border shadow-menu px-3 text-xs
  font-medium`, `ArrowDown` 14 px, centred on the column, 12 px above the dock; the mask band and the
  guard band as today.
- Show earlier messages / Start of the conversation: unchanged copy, `text-xs` muted, centred on the
  column.
- The scroll lane's bottom fades over 28 px into `--background` above the dock whenever content is
  hidden below (the existing mask, `Transcript.tsx:102-110`).

### 6.6 The answer anatomy

```
[mark] Investigated an entity, searched logs   2 lookups . 1.4 s  (chevron)   process line (24 px), text edge
  | run log (collapsed; expanded while running)
[notice: a box on the column edge, its text on the text edge]
[quiet lines: summarised note]
Prose, 16/26, at most 40rem from the text edge ...
[compact block: the column's width]   or   [wide block: the data lane]
[Sources 3 . $0.004 . simulated]          [In report] [Copy] [up] [down] [...]   action row (28 px)
[feedback panel / sources list / saved report line / memory line, when open or present]
Follow-ups
  (corner) Which of today's 40 cases are still open, and who has them?      (arrow on hover)
  (corner) Compare this with the previous 7 days
  (zoom out) Widen the search: Without the source IP filter
```

Order in the DOM and on screen: process line, run log, failure or notice callout, compacted note,
contents row, command note, prose, clarify card, blocks, end marker, action row and its lines, the
one list (follow-ups, then the widening rows), then the dialog portals (the inspector is the page's
host, 5.7). The hidden h3 "Assistant" stays first.

- The mark tile: 24 px, `rounded-md bg-primary/10 text-primary`, `Sparkles` 14 px; its running,
  waiting, recovering and stopping forms are in 5.3; stopped: `Square` muted on `bg-muted`; failed:
  `TriangleAlert` in `text-critical-text` on `bg-critical/10`.
- Process line: `flex min-h-6 items-center gap-2.5 px-[var(--chat-inset,0px)] text-sm
  text-muted-foreground`; the "what" in `text-foreground font-medium truncate`; the figures
  `tabular-nums whitespace-nowrap`; the chevron `ChevronDown` 14 px rotating 180 degrees when open
  (`motion-safe` transition); the running totals `ms-auto`.
- The one list (D9): a `role="group"` named "Suggested follow-ups" with the visible label
  "Follow-ups" (`text-xs font-medium` muted, on the text edge); rows `min-h-9 rounded-md px-4 py-2
  text-base` spanning the column (glyph on the text edge), `hover:bg-hover`, the shared `focusRing`
  with 4 px of room so it is never clipped; no hairlines; a widening row is the same button with the
  `ZoomOut` glyph and its muted "Widen the search:" prefix. On a phone the rows pad 8 px.

### 6.7 The run log

A timeline under the process line: a 1 px `border-border` line at the mark's centre (the text edge
plus 12 px), each step a row indented 32 px with its 22 px status circle on the line
(`bg-background`, the icon 14 px): done a muted `Check` with sr-only "Done"; running the small
`LoadingGlyph`; Failed, Timed out, Denied, Skipped, Stopped their icon in the status colour and the
word written. Row content as today (`RunLog.tsx:346-420`): the label `text-sm font-medium`, the
duration `text-xs` muted tabular, Inspect at the row's end (`text-xs`, `ScanSearch` 13 px, ghost),
the parameters below as data tokens (D29; today a bordered chip on `bg-surface`,
`RunLog.tsx:204-215`), the summary `text-xs` muted, the progress line, the query disclosure
(`text-2xs`, untrusted code block on `bg-surface-sunken`). Model waits ("Thinking", "Writing the
answer") are rows in muted text. Notes (continued, summarised, wrapped up, stopped repeating) keep
their quiet rows. Vertical rhythm 14 px between rows.

### 6.8 The action row

Unchanged content and rules (`MetaRow.tsx`) without the lead: left, `Layers` 14 px "Sources n" (a
disclosure), a 3 px dot, the cost (the usage card trigger, "$0.004 · simulated" in Demo); right, the
"In report" chip (`text-primary font-medium`, `Check` 14 px), Copy, the rating pair, ⋯. Buttons 28 px
ghost, icons 15 px muted, `hover:bg-hover`. The row sits on the text edge and its first ghost button
hangs by its own 8 px padding (`-ms-2`), so the `Layers` icon starts on the text edge. Latest turn:
always visible; older: revealed on hover or focus-within by opacity. Below a 30rem row: the existing
narrow rule (Sources, the cost and Copy move into ⋯; mockup 07, 08).

### 6.9 Blocks

- Frame: `.surface-panel` (`rounded-xl`, tinted), `px-4 pt-3.5 pb-4`; header row: the title, the hover
  Add to report (28 px) and ⋯ (28 px) at the end; the caption under the title. Bare blocks
  (`markdown`, `callout`) and the shared scope line have no frame (unchanged); the scope line sits on
  the text edge. No kind tag (D18).
- Inside: tables use hairline rows and no outer border, the first column on the panel's text edge;
  charts use dashed `--border` grid lines and 11 px axis text; a `kpi_group` draws the Overview's
  strip tiles (`KpiTile chrome="strip"`) divided by hairlines and hanging by the tiles' padding
  (`KPI_HANG`, unchanged) so their labels sit on the panel's text edge; an entity shows its value in
  a `font-mono` chip on `bg-background/70` with its kind word as a data token, its facts as a
  two-column list and its counts as strip tiles; a query shows its code on `bg-surface-sunken`.
- A `report` block (a Brief) is a document: its title `text-xl` (18/24), its caption, the Contents
  disclosure, then sections with `text-lg font-semibold` headings (16/24), section text at the prose
  size and nested blocks with no inner frames (mockup 14, 15).
- The Kind cell (D18): the data token (D29) with its 12 px glyph, `Siren` for Alert, `Activity` for
  Event, none for Undeclared.
- Expand opens the block in a `SideSheet` `task` at `wide` (unchanged behaviour).

### 6.10 The composer

```
+----------------------------------------------------------------+  rounded-xl, border-input, bg-card, shadow-elev1
| Ask about cases, logs, metrics or this console                 |  textarea text-lg, pt-3 px-4 pb-1, min-h 40
| [lock Read-only] [db All sources . Auto v]  / commands . @ scope  ...  (Send) |  control row pt-1 pb-2 px-2, h 44
+----------------------------------------------------------------+
```

- Focus: `COMPOSER_FOCUS_FRAME` unchanged (`has-[textarea:focus-visible]:border-ring
  has-[textarea:focus-visible]:ring-1 has-[textarea:focus-visible]:ring-ring`, `Composer.tsx:169-170`),
  a single 2 px ring-coloured edge with no alpha; `Composer.test.tsx:112-135` unchanged (D10).
- Chips: the control chip (D29), `h-7 rounded-md border border-border px-2 text-xs font-medium
  text-secondary-foreground`, icon 13 px muted (`composer/chip.ts`).
- Send: `size-8 rounded-full bg-primary text-primary-foreground`, `ArrowUp` 16 px; disabled (empty
  draft or a block reason) `bg-muted text-muted-foreground` (the neutral disabled primary); Stop
  `bg-foreground text-background` with a 10 px square.
- The offline line (D23) sits above the composer inside the dock: `flex items-center gap-1.5
  text-xs text-muted-foreground`, `WifiOff` 14 px, on the text edge.
- At rest at most 88 px tall (Workspace), offline or not, measured (9.4).

### 6.11 The history rail, the toolbar and the report panel

- Rail header `px-3 pt-3 pb-2 space-y-2`: New chat `h-9` (36 px) `rounded-md border border-border
  bg-card px-2.5 text-base font-medium`, `SquarePen` 16 px, the shortcut text at the end in the
  platform's words (`text-2xs text-muted-foreground`, `aria-hidden`; the name stays "New chat" and
  `aria-keyshortcuts` stays); the collapse button `size-9` ghost. Search: `h-8 rounded-md border
  border-input bg-background pl-8` with `CHAT_FIELD_TEXT` (the edge at full strength, as today).
- Rows `min-h-8 rounded-sm px-2 text-sm`, the active row `bg-accent font-medium`, hover `bg-hover`;
  times `text-2xs tabular-nums text-muted-foreground`; groups `px-2 pt-3 pb-1.5 text-2xs font-medium
  text-muted-foreground`.
- Toolbar: `h-12 pl-5 pr-3`, the title `text-base font-semibold truncate` on the conversation's start
  edge; Report `h-8 px-2.5 text-sm font-medium text-muted-foreground` ghost with `FileText` 16 px and
  the count pill (`h-5 min-w-5 rounded-full bg-muted px-1.5 text-2xs tabular-nums`); ⋯ `size-8`. The
  bottom hairline only while the transcript is scrolled (`useScrollEdge`).
- Report panel: `bg-surface`, a 48 px header aligned with the toolbar (the title `text-base
  font-semibold`, the template select, "1 of 60 items" `text-xs` muted, Download PDF and Export as
  ghost icon buttons with tooltips, Close), sections with `text-xs font-medium` muted labels, items as
  `.surface-panel` cards (`rounded-xl px-3 py-3`) with their note fields (`CHAT_FIELD_TEXT`) and ⋯
  menus. Behaviour, copy and the split handle unchanged.

### 6.12 States and copy

| State | Where | Exact copy (new copy marked NEW) |
|---|---|---|
| Conversation list loading | Toolbar; the rest hidden for at most 1,000 ms | NEW toolbar title "Chat" |
| New chat, suggestions loading | Hero or docked | Greeting; capability line "Ask about cases, logs, metrics or this console."; skeletons after 600 ms |
| New chat, loaded | Hero or docked | Greeting; catch-up line or capability line; cards; pills |
| Suggestions failed | Card area | "Couldn't load suggestions." **Retry** |
| Suggestions off | Hero or docked | Greeting, capability line, pills |
| Trust line | Start only, under the composer | NEW "Answers can be wrong. Check the evidence." |
| Restoring | Transcript | LoadingState "Restoring conversation", "Loading the saved answers and their evidence." (kept until the reveal, D8 (d)) |
| Restore failed | Transcript | "Could not restore this conversation" with the message; **Retry**, **Start new chat** |
| Missing thread | Transcript header, docked start | "Conversation not found": "This conversation is no longer available (deleted or removed by the 50-conversation limit)." **Dismiss** |
| Before the first lookup | Process line; run log | "Working"; in the log "Reading your question…", then "Choosing lookups…" |
| Running | Process line | "Working · 3 lookups"; right "1.2k tokens · $0.002" |
| Text streaming | Process line, right | adds "≈ 310 output tokens" |
| Waiting for a slot | Process line | "Waiting for another answer to finish" |
| Recovering | Process line | "Connection lost. Checking whether the answer was saved" |
| Stopping | Process line | "Stopping after the current step" |
| Waiting on the model | Run log row | "Thinking", "Writing the answer" |
| Streaming text | Prose | (Type out answers) the text as it is written |
| Settled | Process line | "{what}" and "4 lookups · 6.2 s", or "Answered in 1.1 s"; "Product help" for a product answer |
| Stopped (by the analyst) | Notice and process line | "Stopped"; a local stop "Stopped. The saved version appears after refresh." |
| Failed | Callout | "The assistant could not answer" / "Connection lost", the message, **Retry same request** or **Ask again** |
| Partial and other notices | Callout | `notice-copy.ts` titles and bodies, unchanged |
| Rejoined | Process line and run log | Same as Running (D24) |
| Follow-ups | End of the answer | NEW visible label "Follow-ups" (the group's accessible name "Suggested follow-ups" is kept) |
| Nothing matched | End of the answer, the same list | "Widen the search:" before each suggestion (kept words, now a row prefix) |
| Offline | Above the composer; the field's description | NEW "You seem to be offline. Sending may fail until the connection is back." |
| Budget | Above the composer | `BudgetAlert` copy, unchanged |
| Chat history empty | Rail | "No previous conversations", "A conversation appears here after its first answer." |
| Chat history failed | Rail | Today's error line with **Retry** |
| No search match | Rail | "No matching conversations", "Search looks at titles, questions, answers and chart titles." |

**Changed or new copy (D25):** the toolbar title "Chat" while the list loads (new); the trust line
(new); the offline line (new); the View hints (D3: "Charts and tables stay in the column", "Charts and
tables wider, centred", "Charts and tables fill the space (default)"); the follow-ups' visible label
"Follow-ups" (new); the run log's "Group by" value "record kind"; the kind words come from LOGS
(4.3). Every string of this table is checked exactly by `chat-copy.contract.test.ts` (A28). Nothing
else changes.

### 6.13 Keyboard and focus

- Shortcuts unchanged (`shortcuts/shortcut-list.ts`): Enter, Shift+Enter, ↑, Esc, `/`, `@`, Shift+Esc,
  Ctrl/⌘+Shift+O, Ctrl/⌘+Shift+S, Ctrl/⌘+Shift+C, Ctrl/⌘+/, Delete or Backspace on a card, Ctrl/⌘+Z
  (bound to the start head and body only, 5.1).
- New chat, by pointer, keyboard or shortcut, moves focus to the composer as today (D10). A cold load
  moves no focus.
- Focus order (hero): skip link, shell, rail (New chat, collapse, search, the rows' one stop),
  toolbar, catch-up clauses, composer textarea, composer controls, the card grid (one stop), pills.
  Conversation: rail, toolbar, Show earlier messages, then per turn the bubble's actions, the process
  line, Inspect buttons when expanded, prose links and citations, block controls, the action row,
  the one list; then Jump to latest; then the dock.
- The glide never moves focus; a follow-up, starter, Retry or Ask again hands focus to the composer
  as today. The inspector returns focus to its Inspect button (SideSheet's rule, 5.7).
- Focus rings: the shared `focusRing` (2 px `ring-ring`, offset 2 px), following each element's
  radius; rings are never clipped (the list rows and cards keep 4 px of room).

### 6.14 Phone, themes, motion, accessibility

- Phone (390 x 844, mockup 05 to 08, 13): toolbar `h-12` with History, title (wrapping to three lines
  on touch screens as today), Report, New chat, ⋯; the column is the lane (16 px gutters, no text
  inset); blocks span it with their 16 px padding; tables scroll inside with their fade; the action
  row keeps the narrow rule (the rating pair and ⋯); every text field is 16 px (D4), so focusing the
  composer, the history search or any other field never zooms the page; the Scope chip merged, Send
  32 px; the start docked (D22).
- Both themes: every colour is a token; the dark panel is lighter than the canvas and the light
  panel darker (the grouped style), so blocks read as modules in both. Screenshots in both themes at
  every review.
- Motion (D17): hover and press colours `duration-ui`; the run log disclosure `grid-rows-[0fr]` to
  `grid-rows-[1fr]` over `--motion-ui`; the placeholder to block swap an opacity cross-fade of 150 ms;
  the glide over `--motion-pane` and the first exchange's 150 ms fade; the mark's loading arc. Under
  reduced motion: no glide, no fade, no disclosure transition, no cross-fade, a static arc, no
  typewriter (existing).
- Increased contrast: start cards and the composer get `border-border-strong`; `.surface-panel` gets
  its own rule (`theme.css:1747-1760`). Forced colours: the mark tile, cards, chips, data tokens, the
  composer and blocks draw `CanvasText` borders.
- axe 0 in both themes (M7, the real build) for: hero start, docked start, the pre-selection frame, a
  settled answer with a chart and a table, an entity answer with Kind cells, a running turn, the
  report panel (split and overlay), the history Sheet, the step inspector (modal and beside), the
  prompt library and the offline line.

### 6.15 The mockup

`mockup/chat-mockup.html` is standalone (fonts and icons embedded, no request); its index links every
view (`?view=start|answer|running|logs|brief&theme=light|dark&device=desktop|phone`, and
`&starts=rows` for the declined alternative). Rendered with `mockup/render-mockup.mjs`:

| File | View |
|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | Hero start, 1440 x 900, after New chat (the composer shows its measured focus frame): the fixed head, the trust line under the composer, the 2 x 2 cards of one fixed height |
| `03-answer-desktop-light.webp`, `04-answer-desktop-dark.webp` | The same question as before/03: process line, prose, a wide chart on the panel, the action row, the one list of follow-ups |
| `05-start-phone-light.webp`, `06-start-phone-dark.webp` | Docked start, 390 x 844: the pills under their right-edge fade, the trust line under the composer |
| `07-answer-phone-light.webp`, `08-answer-phone-dark.webp` | The answer on a phone: the action row's narrow rule (Sources, the cost and Copy in ⋯) |
| `09-running-desktop-light.webp`, `10-running-desktop-dark.webp` | A running turn: the process line, the timeline with data tokens (a "Records: Alerts" filter token on the second step), Thinking, Stop; nothing drawn below the log before prose starts |
| `11-logs-desktop-light.webp`, `12-logs-desktop-dark.webp`, `13-logs-phone-light.webp` | The LOGS slot as LOGS ships it: the prose with the counts by kind, the entity block (Window, Matched as; Events and Sources answered), the "Matching events" table with Kind cells as data tokens |
| `14-brief-desktop-light.webp`, `15-brief-desktop-dark.webp` | A long Brief answer: prose headings above the body size, the Brief's document title, section headings and strip tiles |
| `16-start-rows-desktop-light.webp` | The declined alternative: start suggestions as rows (6.4) |

The mockup draws an approximation of the Console shell (nav, top bar) for context; CHATUI does not
change the shell. Its New chat shortcut reads "Ctrl+Shift+O" because it is rendered on Linux.

---

## 7. File ownership

### 7.1 Files CHATUI creates

| File | Part | What |
|---|---|---|
| `webui/src/soc/chat/workspace/StartLayout.tsx` | 1 | `StartHead`, `StartBody`, `TrustLine`; the hero regions and the fixed head (5.1) |
| `webui/src/soc/chat/starters/useStartStack.ts` | 1 | The start stack's lifted controller: every piece of state listed in 5.1 item 6 |
| `webui/src/soc/chat/workspace/useStartLayout.ts` | 1 | `pending`, `hero`, `docked` or `conversation` from the selection, the intents, the header and the measured fit, with the hysteresis and the re-decision rules (5.1, 5.2) |
| `webui/src/soc/chat/workspace/useDockGlide.ts` | 1 | The FLIP glide of the dock's outer box (D7), reduced-motion aware |
| `webui/src/soc/chat/workspace/InspectorHost.tsx` | 1 | The one step inspector host and `InspectorContext` (D14, 5.7) |
| `webui/src/soc/chat/composer/OfflineLine.tsx`, `composer/useOnline.ts` | 1 | The offline line and the browser's online signal (D23, 5.8) |
| `webui/src/soc/chat/field-text.ts` | 1 | `CHAT_FIELD_TEXT`, the one class every chat text field takes (D4) |
| `webui/src/soc/chat/message/AssistantMark.tsx` | 1 | The 24 px and 44 px mark tile and its state forms (D13, 5.3) |
| `webui/src/soc/chat/message/ProcessLine.tsx` | 2 | The process line: the mark, the "what", the figures, the running states, the disclosure (D5) |
| `webui/src/soc/chat/message/process-text.ts` | 2 | Pure: the "what" from step labels (5.4) and `metaLead()`, moved from `MetaRow.tsx:58` with its words unchanged |
| `webui/src/soc/chat/message/ActionRow.tsx` | 2 | The meta row without its lead (6.8). `MetaRow.tsx` (imported only by `Message.tsx:70`) is deleted |
| `webui/src/soc/chat/message/AnswerList.tsx` | 2 | The one list: follow-up rows and widening rows (D9) |
| `webui/src/soc/chat/blocks/BlockFrame.tsx` | 2 | The panel frame and header shared by `BlockCard` and the placeholders, in the chat route chunk (D6, 5.2) |
| `webui/src/soc/chat/blocks/placeholder-geometry.ts` | 2 | Pure: `placeholderBodyHeight(block, width)` and the constants the renderers share (5.2) |
| `webui/src/soc/chat/blocks/renderers/RecordKind.tsx` | 2 | The Kind cell as a data token, with LOGS's words (D18) |
| `webui/src/soc/chat/blocks/__fixtures__/record-kind.golden.json` | 2 | Written by the backend test below, never by hand (4.3) |
| `backend/tests/test_chat_record_kind_golden.py` | 2 | Test only: pins the golden fixture to LOGS's merged code (4.3) |
| Tests listed in 9.2 | 1, 2 | |
| `docs/research/2026-12-round20/chatui/measure-chat.mjs` | 1, extended in 2 | The measurement gate (9.4) |
| `docs/research/2026-12-round20/chatui/after/` | 1, 2 | After screenshots (9.5) |
| `docs/research/2026-12-round20/chatui/AS-BUILT.md` | 2 | What shipped, the measurement JSON, deviations from this SPEC |

### 7.2 Files CHATUI edits

- `webui/src/soc/chat/workspace/`: `ChatWorkspace.tsx` (the size container, the four layouts and the
  stable dock, the pre-selection frame, the layout hint, the blocks preload, the trust and offline
  lines, the inspector host, the column variables), `HistoryRail.tsx` (D12, `CHAT_FIELD_TEXT`),
  `ThreadToolbar.tsx` (D11, "Chat" while loading, View hints, the rename field), `ReportPanelHost.tsx`
  (6.11), `useChatGeometry.ts` (the height added to the existing before-paint read; constants
  unchanged), `useChatLaneWidth.ts` (none beyond the constants it imports).
- `webui/src/soc/chat/message/`: `lane.ts` (the column model, the variables and their fallbacks, the
  new caps and hints, `laneWidthChoiceMatters`; the hang constants removed; `CONTENT_COL` kept byte
  for byte), `Transcript.tsx` (the docked start and header, the reveal gate, the pill), `Message.tsx`
  (the order, the process line, the action row, the one list, `InspectorContext`, the placeholders),
  `UserTurn.tsx`, `RunLog.tsx` (the timeline and data tokens; the header logic moves into
  `ProcessLine.tsx`), `FollowUps.tsx` and `ZeroResultChips.tsx` (their data feeds the one list; the
  chip components go), `NoticeCallout.tsx` (D15), `StepInspector.tsx` (content unchanged; rendered by
  the host or, in the embed, per turn), `ClarifyCard.tsx`, `MemoryLine.tsx`, `SavedReportLine.tsx`,
  `SourcesDisclosure.tsx`, `AnswerContents.tsx`, `CommandNote.tsx`, `UsageCard.tsx` (look only),
  `AnswerFeedback.tsx` (`CHAT_FIELD_TEXT`), `format.ts` (the `record_kind` key label "Records" and the
  value words read from LOGS's module; the `group_by` value "record kind").
- `webui/src/soc/chat/starters/`: `StartScreen.tsx` (becomes the docked composition of `StartHead` and
  `StartBody` over `useStartStack`), `StarterCard.tsx` (fixed height from two columns, the clamp, the
  tooltip), `CategoryPills.tsx` (centred variant), `CatchUpLine.tsx` (centred variant, the reserved
  slot), `ThreadCatchUp.tsx` (column), `starter-icons.ts` (`daily_review`).
- `webui/src/soc/chat/composer/`: `Composer.tsx` (frame, Send, the offline description; the focus
  frame constant unchanged), `chip.ts` (the control chip), `AccessPopover.tsx` (sentence case, D28),
  `prompt-library.ts` (the marked insertion point only, D19), `PromptLibrary.tsx`, `PromptRunner.tsx`
  and `SavedPrompts.tsx` (`CHAT_FIELD_TEXT` only). No behaviour change in `commands.ts`,
  `ScopeControls.tsx`, `TokenMeter.tsx`, `ComposerOptions.tsx`.
- `webui/src/soc/chat/blocks/`: `BlockCard.tsx` (the panel frame through `BlockFrame`), `layout.ts`
  (classes only; the classification unchanged), `renderers/TableView.tsx` (the Kind cell),
  `renderers/ReportView.tsx` (the Brief's title and section headings), `renderers/KpiGroupView.tsx`
  (`chrome="strip"`, sentence case), `renderers/EntityView.tsx`, `MitreView.tsx`,
  `SeverityBreakdownView.tsx`, `SimpleViews.tsx`, `TimelineView.tsx` (sentence case, D28), the chart
  and table renderers (the shared geometry constants only). `schema.ts` and
  `answer-blocks.contract.json` are untouched (the Kind cell is an ordinary string cell).
- `webui/src/soc/chat/report/ReportPanel.tsx` (look; its note fields take `CHAT_FIELD_TEXT`). No
  export code changes (4.3).
- `webui/src/soc/chat/empty/EmptyState.tsx` (the Workspace variant hands off to the host's start
  layout).
- `webui/src/soc/chat/ChatMarkdown.tsx` (16/26, the heading steps and inline code size, D4).
- `webui/src/ui/side-sheet.tsx`: the additive `beside` prop (D14, 5.7) and its tests.
- `webui/scripts/gate-contrast.mjs`: the missing pairs of 6.3, both themes.
- `webui/src/soc/__tests__/guard-allow/backlog.json`: deletes the seven `soc/chat/**` entries only
  (D28).
- Tests: the files in 9.2.
- Docs (part 2): `docs/analyst/chat.md` (the sections in 10.1), `docs/development/ui-standard.md`
  ("Conversation workspaces", the KPI chrome sentence at `:333`, one sentence on the side sheet's
  `beside` prop), `docs/development/design-system.md` (the same sentence), the chat-revamp SPEC and
  BLOCKS amendments (10.2), and the generated knowledge corpus (`backend/app/knowledge/*.json` via
  `scripts/build_app_knowledge.py`, and `npm run gen:console-map` if a console label changed).

### 7.3 Files CHATUI must NOT touch

| Owner | Files |
|---|---|
| CHATUI itself (read only, D1) | `chat/stream-events.ts`, `chat/chat-stream-events.contract.json`, `chat/ndjson.ts`, `chat/turn-runner.ts`, `chat/chat-api.ts`, `chat/useChatEngine.ts`, `chat/useChatConversations.ts`, `chat/useChatContext.ts`, `chat/useEarlierMessages.ts`, `chat/display.ts`, `chat/topic.ts`, `chat/entity-ask.ts`, `chat/ask.ts`, `chat/demo-identity.ts`, `chat/quiet-focus.ts` |
| LOGS | `backend/**` product code (the log tools, prompts and `agents/blocks.py`), `webui/src/soc/chat/blocks/answer-blocks.contract.json`, `webui/src/lib/record-kind.ts`, `webui/src/lib/types-logs.ts`, the LOGS block of `webui/src/lib/types.ts`, `webui/src/soc/components/logs/**`, the AI investigation tab's read list in `webui/src/soc/pages/casedetail/**` |
| HUNT | the Hunts page, `webui/src/lib/hunt-prompts.ts`, the one import and spread line in `composer/prompt-library.ts` (after CHATUI part 1), the hunt backend and its starter, `webui/src/soc/registry.tsx` (its Hunts entry) |
| HEALTH | its route, engine module and Settings section; `settings-sections-meta.ts` |
| REL | `CHANGELOG.md`, `docs/releases/**`, `docs/assets/releases/**`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `docs/releases/known-limitations.md`, the What's new notes |
| Nobody this round | `webui/src/soc/chat-activity/**`, `webui/src/styles/theme.css`, `webui/src/soc/pages/casedetail/CaseChat.tsx`, `webui/src/soc/pages/Chat.tsx` (expected unchanged; a change needs a reason in AS-BUILT), `webui/src/soc/__tests__/guard-allow/UIX.json`, `backend/app/engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py` |

### 7.4 Shared files and merge order

| File | CHATUI edits | Others edit |
|---|---|---|
| `webui/src/soc/chat/composer/prompt-library.ts` | A comment marking the insertion point at the end of `STARTER_PROMPTS`, before its closing bracket (part 1) | HUNT: one import of `HUNT_PROMPTS` from `@/lib/hunt-prompts` and one spread at the marker (after CHATUI part 1, `hunt/SPEC.md:2523`) |
| `webui/src/soc/chat/starters/starter-icons.ts` | `daily_review: Binoculars` (part 1) | Nobody |
| `webui/src/ui/side-sheet.tsx` | The additive `beside` prop (part 1) | Nobody this round |
| `webui/scripts/gate-contrast.mjs` | The missing chat pairs (part 2) | Others add only their own pairs |
| `webui/src/soc/chat/blocks/renderers/TableView.tsx` | The Kind cell (part 2) | Nobody |
| `webui/src/lib/types.ts` | Nothing | LOGS, HUNT, HEALTH: their blocks |
| `webui/src/soc/__tests__/guard-allow/backlog.json` | Deletes its seven `soc/chat/**` entries | Others delete only their own |
| `docs/analyst/chat.md` | The sections in 10.1 (part 2) | LOGS: "Alerts, event logs and undeclared records" (LOGS SPEC section 10); HUNT: its promptbook and review sentences; REL: release cross-links. Each edits only its sections |
| `docs/development/ui-standard.md`, `docs/development/design-system.md` | "Conversation workspaces", `:333`, the `beside` sentence (part 2) | REL: none expected |
| `backend/app/knowledge/*.json` | Regenerated after CHATUI's doc edits | Regenerated again at integration (deterministic) |

Merge order follows the round's decisions file: the Console's shared files go **CHATUI part 1, then
HUNT part 3**; the backend order is LOGS part 1, HUNT part 1, LOGS part 2, HUNT part 2, HEALTH,
CHATUI, REL. CHATUI part 1 touches no backend file and no file another package edits before it, so it
can merge as soon as it passes its gates. CHATUI part 2's D18 work (the Kind cell, the run log token,
the golden test) needs LOGS part 1 and `record-kind.ts` merged; if they are late, part 2 lands
everything else and D18 lands as a follow-up commit before integration (8.2). REL comes last.

---

## 8. Build split

Both parts are coherent, testable and committable on their own; after part 1 the page already looks
new from the start screen to the composer, with today's message anatomy inside the new column, and
the inspector is already one host. Part 1 carries the new state plumbing (the layouts, the lifted
start stack, the pre-selection frame, the inspector host) because it already owns `ChatWorkspace`;
part 2 is mostly drawing, ordered by value with a cut line.

### 8.1 Part 1: the frame, the start, the composer and the inspector host (about 50%)

1. The column model in `lane.ts` (D2, D3): `--chat-col`, `--chat-inset`, `--chat-prose` and their
   fallbacks, the new caps and hints, `laneWidthChoiceMatters`; the hang removed; `CONTENT_COL`
   unchanged; `ChatWorkspace` sets the variables.
2. The conversation section as a size container with its four children (5.1); the height added to
   `useChatGeometry`'s existing before-paint read.
3. `useStartLayout` (the four layouts, the decision order, the re-decision rules, the hysteresis),
   the pre-selection frame and the layout hint (D8 (a)), the send-intent and header rules.
4. `useStartStack`, `StartLayout.tsx` (head, body, trust line), `StartScreen` as the docked
   composition, the fixed-height cards, the reserved head, Ctrl+Z on the head and body only, the
   toast anchor (D7, D8 (b), D8 (c), D16).
5. `useDockGlide` on the dock's outer box (D7).
6. The restore reveal with its 1,000 ms ceiling and the conditional blocks preload (D8 (d), D8 (f)).
7. The composer restyle, the control chips, Send; the focus frame unchanged (D10); the offline line
   (D23); `CHAT_FIELD_TEXT` on every chat text field (D4).
8. The toolbar (D11) and the history rail (D12); the assistant mark component (D13).
9. `InspectorHost` and `InspectorContext`, the side sheet's `beside` prop, `StepInspector` rendered by
   the host at `record` width (D14).
10. The user bubble and the Jump to latest pill on the axis (6.5).
11. `starter-icons.ts` (`daily_review`), the prompt library marker (D19).
12. Tests for all of the above (9.2, part 1); `measure-chat.mjs` with M1, M2, M3, M6, M7 and M9 as a
    passing gate; the after screenshots of the start screen in both themes at desktop and phone
    sizes.

Size: about 30 source files edited or created, +2,400 / -1,400 lines; about 24 test files, +2,000
lines.

### 8.2 Part 2: the answer, the blocks, the panels and the docs (about 50%)

In this order. Items 1 to 5 are never cut; if part 2 overruns, items 6 to 8 go to one follow-up
commit on the package branch before integration, and AS-BUILT says so.

1. `ProcessLine`, `process-text.ts`, the new order in `Message.tsx` (D5), the running states (5.3),
   the run log timeline with data tokens (6.7, D29), `ActionRow` (6.8), `MetaRow` removed.
2. The one list: follow-ups and widening rows (D9).
3. The block frame on `.surface-panel` through `BlockFrame`, its header, the scope line, the Brief's
   title and section headings, the KPI strip tiles (D6); the placeholders with derived body heights
   (5.2); the prose headings and inline code (D4).
4. The notices' look and roles (D15); the clarify card, memory, saved report and command lines on the
   column.
5. The record-kind rendering on LOGS's contract (D18): the Kind cell, the run log token, the golden
   test and fixture (4.3).
6. (cuttable) The report panel restyle (6.11).
7. (cuttable) The D28 sentence-case sweep and the backlog entries deleted.
8. (cuttable) The contrast gate's new pairs (6.3), if the gate already passes on the existing pairs.
9. The Case Manager embed checked at its widths (D20) with its existing tests unchanged.
10. Tests (9.2, part 2); `measure-chat.mjs` M4, M5, M8, M10 and the full rerun as a passing gate;
    axe; the after screenshots of every state in 9.5.
11. Docs (section 10), the amendments, the knowledge corpus and the console map, `AS-BUILT.md` with
    the measurement JSON.

Size: about 38 source files, +2,200 / -1,700 lines; about 28 test files, +2,000 lines; docs about
300 lines changed.

### 8.3 Gates for each part

`npm run build` (docs and app), `npm run test:strict` (zero stderr), `npm run lint` (0 errors, 0
warnings), `npm run gates` (design gates: tokens, contrast, colour-vision, grep ratchets),
`npm run check:types`, `npm run docs:check`; `python -m pytest -q backend/tests/test_app_knowledge*`
and `scripts/build_app_knowledge.py --check` after doc edits, and
`backend/tests/test_chat_record_kind_golden.py` in part 2; `bundle-first-paint` with
`REQUIRE_DIST_BUILD=1` on a stamped build; and `measure-chat.mjs` against a seeded Demo on a
production build, which exits non-zero over any budget of 9.4 and writes its JSON into AS-BUILT.

---

## 9. Tests

### 9.1 Acceptance list (each testable offline unless marked "measured")

jsdom has no layout, so the Vitest tests below assert classes, variables, DOM structure, node
identity, timers and copy; every claim about pixels, movement, contrast or timing is measured in a
real browser by `measure-chat.mjs` (9.4), which is a gate of both parts.

| # | Acceptance |
|---|---|
| A1 | At a 935 px conversation the column is 768 px and centred (equal space either side within 1 px); text rows start 16 px inside it; prose is at most 640 px from the text edge; a wide block spans the data lane; at a 775 px conversation a compact and a wide framed block both put their titles on the text edge (class and variable contract in Vitest; measured in M6) |
| A2 | Comfortable, Wide and Full width cap the data lane at 48rem, 72rem and 100%; a stored value is kept; an unknown value reads as Full width; the View group shows only when the lane is wider than 48rem |
| A3 | The user bubble's right edge is on the column's edge; it is at most 80% of the column |
| A4 | Layout decision: `hero` from a 560 px conversation when the hero fits (608 px of section height), `docked` otherwise; from `docked`, `hero` needs 656 px (hysteresis); never `hero` in case-scoped chat, with turns, a `replace`, a restore, a pending send intent or a transcript header |
| A5 | In every layout the conversation section's children are toolbar, region above, dock, region below; hero: above holds the spacer and the head, below holds the trust line and the body; docked: above holds the lane (the header, then the stack), below holds the trust line; conversation: below is empty |
| A6 | The dock is the same DOM node, with the same parent and the same index among its siblings, before and after the first send and across every layout change (identity check); focus stays in the textarea; the glide sets and clears a transform on the dock's outer box, never on the composer; under reduced motion no transform is ever set |
| A7 | The hero composer's top does not move when the starters land, when the catch-up line (one or two lines) replaces the capability line, when a card is hidden, or when cards land after skeletons (reserved-height and class contract in Vitest; measured in M1 and M6) |
| A8 | While the list loads (`activeId` undefined) the first committed tree shows the toolbar title "Chat" with the regions and the dock `visibility: hidden`; they show when the selection resolves or at 1,000 ms (fake timers); at the ceiling the layout follows `soc.chat.start-hint` |
| A8b | (measured, M1) From first paint to ready plus one second, the composer's box changes position only after input, in each M1 variant |
| A9 | A restored transcript stays under the "Restoring conversation" loader until it is scrolled to its end and the blocks promise settles, never longer than 1,000 ms (fake timers); a restore failure shows at once |
| A10 | The blocks chunk import is requested at idle when the list holds a conversation or a thread restores, and not on a new chat with no history |
| A11 | Process line: running shows "Working", then "Working · N lookups", the usage and "≈ N output tokens"; "Waiting for another answer to finish", "Connection lost. Checking whether the answer was saved" and "Stopping after the current step" each with their mark form; settled shows the "what" and "N lookups · time" or "Answered in …"; product help shows "Product help"; outcome words come first for stopped, failed and partial |
| A12 | The process line is the first visible element of an assistant turn in every state, and the same DOM node from running to settled (identity check) |
| A13 | `process-text.ts`: tool steps only; only steps that ended `ok`; two distinct labels in run order; the second lowercased unless it starts with an acronym; " and more" for further labels; no labels gives no "what" (pure tests) |
| A14 | The run log is expanded while running and collapses when prose starts; the analyst's toggle wins for the rest of the turn; collapsed it stays mounted (`hidden`) |
| A15 | Action row: no lead; Sources, cost, In report, Copy, rating and ⋯ as today; older turns reveal on hover or focus by opacity; below 30rem the narrow rule; the first button hangs by its padding (class contract) |
| A16 | The one list: a group named "Suggested follow-ups" with the visible label "Follow-ups"; at most 3 follow-up rows, latest turn only; the back-off and the viewer's switch unchanged; widening rows after them, each with "Widen the search:", even with follow-ups off; widening rows only append (nothing before them moves) |
| A17 | Notices: each kind keeps its title, body and actions; failure kinds take the error look, partial and similar the warning look, stopped and unsupported the neutral look; every notice is `role="note"` with no `aria-live`, and no `role="alert"` or `role="status"` exists in a restored thread with a failed turn |
| A18 | Framed blocks carry `surface-panel`; `markdown`, `callout` and the scope line do not; a placeholder is `BlockFrame` with the block's own title and caption; `placeholderBodyHeight` uses the renderers' own constants (pure tests); measured equality in M10 |
| A19 | Kind cell: the golden fixture's three words render as data tokens with `Siren`, `Activity` and no glyph; any other cell text renders as text; a table without the column renders nothing new |
| A20 | Run log: the golden fixture's step with `record_kind` renders the token "Records: Alerts" (and the other words through `record-kind.ts`); absent renders no token. Recorded as not applicable in AS-BUILT if LOGS's display keys omit `record_kind` (4.3, request 1) |
| A21 | Exports of the golden table write the cell's word in every format, JSON included (the existing export path, pinned) |
| A22 | Inspector: one host; Inspect on a step of one answer, then on a step of another answer, swaps the record in one sheet (never two); `record` width; non-modal when frame width minus 560 minus the rail zone is at least 640, modal otherwise; over an open report split it leaves the report open; focus returns to the Inspect button; the Case Manager embed keeps its per-turn modal sheet |
| A23 | Composer: Send is a 32 px circle named "Send"; Stop named "Stop"; disabled Send is neutral; `COMPOSER_FOCUS_FRAME` is unchanged and `Composer.test.tsx:112-135` passes unchanged; at rest the Workspace composer is at most 88 px (measured in M6) |
| A24 | Offline: the `offline` event shows the line and adds its sentence to the field's description; the placeholder stays the normal one; Send still sends (a request is made); `online` removes the line; nothing is sent automatically; at rest the composer stays at most 88 px while offline (M6) |
| A25 | Trust line: 8 px under the composer in the hero and the docked start, absent once a turn exists and in case-scoped chat |
| A26 | Toolbar 48 px; the title on the conversation's start edge; its hairline only while the transcript is scrolled under it; "Chat" while the list loads |
| A27 | History rail: New chat's accessible name is "New chat" with its `aria-keyshortcuts`; the shortcut text is `aria-hidden` and in the platform's words; the search field keeps `border-input` at full strength; rows, groups, states, menus and the roving stop unchanged |
| A28 | Every string in 6.12 is rendered exactly (`chat-copy.contract.test.ts`, the running states included); the copy-spelling guard passes |
| A29 | `starter-icons.ts` maps `daily_review` to `Binoculars`; an unknown id gets the neutral glyph |
| A30 | The Case Manager embed: the process line first, panel-framed blocks, `text-sm` prose, no hero, no trust line, its chips and quick actions unchanged; its message column 42rem on the start edge with no text inset; `CONTENT_COL` byte-identical; `CaseChat.width.test.tsx` unchanged and passing |
| A31 | Structure check (renamed from the axe claim): jsdom axe finds no structural violation (names, roles, landmarks, duplicate ids) on the start (hero and docked), a settled answer with a chart and a table, a running turn, the report panel, the history Sheet, the step inspector and the offline line. jsdom cannot compute colour, so contrast and both themes are M7's |
| A32 | The console grammar guard passes with the seven chat backlog entries deleted and no new allowance |
| A33 | Reduced motion: no transform animation on the dock, the run log disclosure or the block swap (measured in M8) |
| A34 | The entry chunk stays within 318,986 B and contains no chat module (`bundle-first-paint`, `chat-blocks-bundle`) |
| A35 | The chat chunks stay within their budgets (measured in M9) |
| A36 | Every behaviour contract test listed in 9.2 "kept" passes unchanged |
| A37 | Start stack: Ctrl+Z in the composer undoes text and never a hide; hiding a card removes its clause from the catch-up line and Undo restores both; the card list is named "Suggested questions" in both layouts |
| A38 | A deep link to a missing conversation shows "Conversation not found" with Dismiss above the docked start, at desktop and phone sizes, never the hero |
| A39 | Every text field in `soc/chat/**` (a static scan for `<input`, `<textarea` and the `Input` primitive) takes `CHAT_FIELD_TEXT` or, for the composer, `text-lg`; the history search keeps `border-input` |
| A40 | A height-only change never changes the layout; a width change re-decides only while the composer has neither focus nor a draft; New chat and a thread change re-decide |
| A41 | An Ask AI entity question, "Ask about this" and Ask again open with an empty lane and the dock at the foot, never the hero; if the intent fails, the docked start appears and the dock does not move |

### 9.2 Test files

**Kept unchanged as behaviour contracts** (they assert behaviour, not look): `chat/__tests__/`
`chat-api.test.ts`, `chat-bounds-defaults.test.ts`, `chat-stream-events.contract.test.ts`,
`deep-links.test.ts`, `demo-identity.flap.test.tsx`, `display.test.ts`, `ndjson.test.ts`,
`quiet-focus.test.tsx`, `round12-answer-api.test.ts`, `stream-events.test.ts`,
`turn-runner.test.tsx`, `useChatConversations.test.tsx`, `useChatEngine.test.tsx`,
`useChatEngine.demo-case.test.tsx`, `earlier-messages.test.tsx`; `composer/__tests__/` `commands`,
`format`, `prompt-library`, `library-events`, `catalog`, `chat-api-additions`, `useAutoGrow`,
`useChatContext*`, `useMoreBelow`, `ComposerEnterRepeat`, `ComposerLibraryEvents`, `ComposerMenu`,
`PromptLibrary*`, `PromptRunner`, `TokenMeter`, `BudgetAlert`, `access-copy.round14`,
`layer-edges`, and in `Composer.test.tsx` the focus frame tests at `:112-135`; `blocks/__tests__/`
`schema`, `format-export`, `geometry`, `labels`, `views`, `rebin-parity`, `series-styles`,
`round12-pure`, `round14-drill`, `round14-axis`, `adversarial`, `answer-blocks.contract`, `charts`,
`case-hover`, `case-list-table`, `open-in-logs`, `report-headings`, `round18-logq`;
`message/__tests__/` `format`, `round12-pure`, `round13-pure`, `no-continue-chip`,
`round14-answer-location`; `starters/__tests__/` `greeting`, `soft-breaks`, `useChatStarters*`,
`chat-api-starters`; `report/__tests__/` every export, model, sync and windows test;
`shortcuts/__tests__/*`; `workspace/__tests__/` `useChatGeometry.announce`, `useConversationExport`,
`useConversationReport`, `useOpenerFocus`; `chat-activity/__tests__/*`;
`pages/__tests__/Chat.entity.test.tsx`; `pages/casedetail/__tests__/CaseChat.width.test.tsx`;
`ui/__tests__/side-sheet.round19.test.tsx` (the viewport rule without `beside`);
`soc/__tests__/chat-blocks-bundle.test.ts`, `bundle-first-paint.test.ts`,
`command-palette-chat.test.tsx`.

**Rewritten or updated for the new look** (each failure is classified: an intended change named by a
decision here is updated with the decision's id in the test name; anything else is a regression and
the code is fixed):

| File | Why |
|---|---|
| `message/__tests__/lane-cascade.test.ts` | The column model (D2, D3) |
| `message/__tests__/round14-meta-follows-wide.test.tsx` | Deleted: the action row is always in the column (3.3); replaced by A15 in `answer-anatomy.test.tsx` |
| `message/__tests__/Message.test.tsx`, `round12-message.test.tsx`, `round13-message.test.tsx`, `command-note.test.tsx` | The order and the process line (D5) |
| `message/__tests__/RunLog.test.tsx` | The header moves to `ProcessLine`; the timeline and data tokens |
| `message/__tests__/UserTurn.test.tsx` | The bubble classes |
| `message/__tests__/Transcript.test.tsx`, `Transcript.earlier.test.tsx` | The docked start and header; the reveal gate (D8) |
| `message/__tests__/step-inspector-compact.test.tsx` | The content tests keep; the sheet is rendered by the host (D14) |
| `starters/__tests__/StartScreen.test.tsx`, `StartScreen.toast-place.test.tsx`, `ThreadCatchUp.test.tsx` | Head and body over `useStartStack`, the 2 x 2 grid, the fixed card height, the toast anchor |
| `composer/__tests__/Composer.test.tsx` (outside `:112-135`), `ComposerOptions.test.tsx`, `AccessPopover.test.tsx` | Frame, Send, control chips, sentence case |
| `workspace/__tests__/ThreadToolbar.test.tsx`, `HistoryRail.test.tsx`, `HistoryRail.titles.test.tsx`, `ReportPanelHost.test.tsx`, `useChatGeometry.test.ts`, `useChatLaneWidth.test.tsx`, `useChatLaneWidth.provider.test.tsx` | Toolbar, rail, panel look; geometry heights; the new caps and hints |
| `blocks/__tests__/card.test.tsx`, `KpiGroupView.test.tsx`, `renderers.test.tsx`, `round12.test.tsx`, `round13.test.tsx`, `round14-drill.render.test.tsx`, `round14-entity-rules.test.tsx`, `gallery.a11y.test.tsx` | The panel frame, the strip tiles, sentence case, the Kind cell |
| `report/__tests__/ReportPanel.test.tsx`, `report.a11y.test.tsx`, `static-blocks.test.tsx`, `print.test.tsx`, `infographic-library.test.tsx` | The panel look and the Brief's headings |
| `chat/__tests__/ChatMarkdown.test.tsx`, `reading-numerals.test.tsx`, `round13-close-tables.test.tsx`, `round13-polish-pw4.test.tsx`, `round13-polish-review.test.tsx`, `round16-wp15g.test.tsx`, `entry-boundary.test.ts` | Prose size, headings, geometry and polish assertions that encode the Round 13 look |
| `pages/__tests__/Chat.test.tsx`, `Chat.starters.test.tsx`, `Chat.earlier.test.tsx`, `ChatComposerDefaults.test.tsx` | The layouts and the column |
| `pages/casedetail/__tests__/CaseChat.starters.test.tsx`, `CaseChatPanel.test.tsx` | The embed's anatomy (D20); behaviour unchanged |
| `soc/__tests__/console-grammar.guard.test.ts` (via `guard-allow/backlog.json`) | D28 |

**New:**

| File | Covers |
|---|---|
| `workspace/__tests__/start-layout.test.tsx` | A4, A5, A7, A8, A25, A38, A40, A41 |
| `starters/__tests__/useStartStack.test.tsx` | A37 and the lifted state (slots, hides, hold, floor, Retry) |
| `workspace/__tests__/useDockGlide.test.tsx` | A6, A33 (unit) |
| `workspace/__tests__/restore-reveal.test.tsx` | A9, A10 |
| `workspace/__tests__/inspector-host.test.tsx` | A22, with two answers |
| `ui/__tests__/side-sheet.beside.test.tsx` | The `beside` prop: given true, non-modal at any width; given false, modal; omitted, the viewport rule; a task sheet ignores it |
| `message/__tests__/answer-anatomy.test.tsx` | A11, A12, A14, A15 |
| `message/__tests__/process-text.test.ts` | A13 |
| `message/__tests__/answer-list.test.tsx` | A16 |
| `message/__tests__/notice-look.test.tsx` | A17, roles included |
| `message/__tests__/column.test.ts` | A1 to A3 (class and variable contract), the embed's fallbacks (A30) |
| `blocks/__tests__/panel-frame.test.tsx`, `blocks/__tests__/placeholder-geometry.test.ts` | A18 |
| `blocks/__tests__/record-kind.test.tsx` | A19, A20, reading the golden fixture |
| `report/__tests__/export-record-kind.test.ts` | A21, reading the golden fixture |
| `composer/__tests__/composer-look.test.tsx` | A23 (look only; the focus frame stays in `Composer.test.tsx`) |
| `composer/__tests__/offline.test.tsx` | A24, the placeholder and the description included |
| `chat/__tests__/field-text.scan.test.ts` | A39 |
| `chat/__tests__/chat-page.structure.test.tsx` | A31 (jsdom axe, structure only) |
| `chat/__tests__/chat-copy.contract.test.ts` | A28: every 6.12 string, exact |
| `backend/tests/test_chat_record_kind_golden.py` | The golden fixture against LOGS's merged code (4.3) |

Expected count: about 48 files touched, about 1,913 chat test cases today, a net gain of about 160
cases.

### 9.3 Behaviour contracts that must hold (regression list)

The 12 non-negotiables are not touched (no backend product change). Inside the Console: #5 (one
engine, two entry points; Case turns never enter Workspace history), #9 (every server and log string
is rendered as React text only; `ChatMarkdown`'s fixed AST and defanging unchanged; no
`dangerouslySetInnerHTML`, enforced by `chat-blocks-bundle.test.ts`; the Kind cell is LOGS's
code-built word, never a log value), idempotency keys, re-attach, Stop, the starters' event rules,
and the announcer as the only live region (notices are `role="note"`, A17).

### 9.4 Measurement and budgets

`docs/research/2026-12-round20/chatui/measure-chat.mjs` (written in part 1, modelled on
`docs/research/2026-12-round19/ui/measure-smoothness.mjs`, same Playwright loading and sign-in by
options, never a credential in the file), run against a production build (`npm run build:app`,
`vite preview`) and a seeded Demo backend. It is a GATE of both parts: it exits non-zero when any
budget below is exceeded and writes its JSON (every figure, the machine's load and the run's
options) into AS-BUILT. Timing budgets are checked on an idle machine; on a shared one the script
reports them and the orchestrator re-measures.

| Id | Measure | Budget (both themes; desktop 1440 x 900 and phone 390 x 844 unless noted) | Today |
|---|---|---|---|
| M1 | CLS from navigation to ready plus one second, in four variants: (a) `#/chat` for a viewer with no history (the start), (b) `#/chat` for a viewer with history (the newest conversation restores), (c) a deep link to a message, (d) an Ask AI arrival. Each on a warm cache and on a cold cache with network throttling (Chrome DevTools Protocol, 1.6 Mbps down, 150 ms latency), and (b) also with the layout hint cleared; records the composer box at every frame (A8b) | at most 0.02 each, throttled too; the composer moves only after input | 0.102 (a, Round 19); 0.26 (b, dev server indicator) |
| M2 | Route header and route ready from a settled `#/whats_new` to `#/chat` | at most 100 ms and 200 ms | 48 and 52 ms |
| M3 | Cold ready | at most 450 ms (no worse than Round 19's measured worst, 437 ms, with noise); 400 ms is the target recorded in AS-BUILT | 193 to 437 ms |
| M4 | INP: Send (Enter), open the run log, toggle Report, open a history row, open a follow-up, open the inspector | at most 120 ms each | not measured |
| M5 | During a Demo answer slowed to one event per 700 ms: the longest task and total blocking time | at most 150 ms and 100 ms | not measured |
| M6 | Geometry at 1280 x 560, 1280 x 600, 1366 x 657, 1440 x 900, 1920 x 1080, 390 x 844, and a 768 x 1024 portrait tablet then resized to 768 x 600 with the composer focused (the keyboard open): the document never scrolls; the layout chosen matches 5.2; the column, text edge, prose and data lane widths of A1 and 6.1; a framed block no wider than the column has its title on the text edge within 1 px; the Workspace composer at most 88 px at rest, offline too; the hero composer's top identical before and after the starters land; the composer fully in view on the tablet | exact | n/a |
| M7 | axe-core with colour contrast on the states of 6.14, both themes, on the real build | 0 violations | 0 (Round 19, today's page) |
| M8 | Reduced motion: transforms sampled each frame for 400 ms after Send, after opening the run log and after a block resolves | never non-identity | n/a |
| M9 | Chunk sizes from the Vite manifest (`build.manifest`): the closure of `src/soc/pages/Chat.tsx` minus the entry's own chunks; the blocks chunks (`AnswerBlocks` plus `BlockCard`); the entry | Chat route at most 330,000 B raw, HUNT's promptbooks included (plain data, about 3,000 B, reported on its own line); blocks at most 128,000 B (`RecordKind` about 1,000 B; `BlockFrame` lives in the route chunk); entry at most 318,986 B (CHATUI's allocation 400 B, expected 0) | 316,606 B (Chat 71,662 plus the shared chat chunk 244,944); 125,262 B (3,631 plus 121,631); 316,576 B unstamped |
| M10 | Placeholder equality: in a restored conversation with a chart, a table of 4 and of 14 rows, a KPI group and a case list, each fixed-geometry block's box when resolved equals its placeholder's box | within 1 px | n/a |

The Chat page joins the UIX budgets in the Round 19 script's page table (route header 100, route
ready 200, CLS 0.02, longest task 150, TBT 100, INP 120) once part 2 lands; REL reruns the Round 19
script for the release figures.

### 9.5 Screenshots

After each part, from the seeded Demo on a production build, saved as WebP (quality 80, at most
1,440 px wide, each under 400 KB) in `docs/research/2026-12-round20/chatui/after/`, named like the
mockup's: start (hero) desktop light and dark; start (docked) phone light and dark; a settled chart
answer desktop light and dark and phone light; a running turn desktop light and dark; an entity
answer with Kind cells desktop light (part 2); a Brief desktop light (part 2); the report panel open
(split) light; the step inspector beside the transcript at 1920 x 1080 dark and modal at 1440 light
(part 2); the offline line light. The pairs before/NN, mockup/NN and after/NN are reviewed side by
side.

---

## 10. Docs

### 10.1 Help Center (`docs/analyst/chat.md`, part 2)

Every section that describes the changed UI (line numbers on `92ace0fe`):

- "The page" (19): the centred column, the quiet toolbar, the rail's look.
- "Conversation width" (40; the reading column at 44, the small-result rule at 62): the three widths
  now say how wide charts and tables may grow, Comfortable at the column's width (D3); the reading
  column becomes the centred column.
- "Start a chat" (67): the hero on screens with room, the composer in the middle and the suggestions
  under it, the docked form on phones and short screens, the trust line, the 2 x 2 grid.
- "Suggested questions" (86): the cards' fixed height and the full question in the tooltip; the one
  list at the end of an answer instead of chips (172 says "the chips under an answer").
- "Catching up in an open conversation" (160): unchanged behaviour; the line sits in the column.
- "Ask a question" (186): the composer's look; the control chips (206 "the scope chips merge"
  stays true).
- "Live steps and Type out answers" (349): the process line carries the live state.
- "Follow an answer as it runs" (363): the process line at the top of the answer, the timeline, and
  where it stays when the answer lands (402 to 403 say the run log "folds into the answer's meta
  row": it now collapses in place at the top); the waiting, recovering and stopping states.
- "Leave and come back" (405): the rejoined turn shows its steps under the same process line.
- "Read an answer" (436): the new order (process line, notice, answer, blocks, the action row, the
  one list); "the meta row" (446) becomes "the action row", with the lookups and time now on the
  process line.
- "Follow-ups" (489) and "When nothing matched" (517): one list under "Follow-ups", the widening
  rows with "Widen the search:" at its end.
- "Charts, tables, and other blocks" (530): blocks on panels; a Brief's headings; the Kind column of
  log tables in LOGS's words, with one sentence that "Event" means an event log record.
- "Sources, citations, and console links" (882): Sources on the action row.
- "Inspect a lookup" (899): one inspector; beside the conversation on wide screens, over it
  otherwise.
- "Tokens and cost" (946; "the meta row" at 975): the action row; the running figures on the process
  line.
- "Stop, retry, and ask again" (1002): the offline line, and that Send still tries.
- "Add to a report" (1106; "meta row" at 1112) and "The report panel" (1125): the action row's In
  report chip; the panel's look.
- "Conversation history" (1230): the rail's look, the New chat shortcut shown on the button.
- "Case-scoped chat" (1385): the same answer anatomy at the case's 42rem column.
- "Keyboard shortcuts" (1482) and "Limits" (1505): checked; the shortcuts are unchanged, and
  "Waiting for another answer to finish" (1517) is now named as the answer's first line.

Checked and unchanged (REL's list, `rel/SPEC.md:1179-1184`): `docs/getting-started/demo.md:80-83`
("the start screen says what changed … watch each lookup run") and `docs/analyst/case-manager.md`
(the Chat tab, 407) stay true word for word.

### 10.2 Developer docs and amendments

- `docs/development/ui-standard.md` "Conversation workspaces" (1233 to 1766): rewrite the "Lane",
  "Suggestions", "Block chrome", "Turns", "Composer" and "Scrolling and announcements" paragraphs to
  this SPEC (geometry 6.1, the layouts 5.1 and 6.4, the anatomy 6.6 to 6.9, the composer 6.10, the
  rail and toolbar 6.11, motion 6.14, the three token styles D29), keeping every rule this SPEC
  keeps. The "History rail", "Add to report", "Answer features", "Notices" (the roles of D15), "Truth
  and persistence", "Case Manager chat" (D20's geometry), "Context failures", "Chart interactions"
  and "The working indicator" paragraphs change only where a decision here names them.
- `docs/development/ui-standard.md:333`: "`chrome="framed"` … is kept for the chat answer blocks and
  `StatCard`" becomes "… is kept for `StatCard`; chat answer blocks draw the strip chrome on their
  panel since Round 20".
- `docs/development/ui-standard.md` "Side sheets (Round 19)" (209) and
  `docs/development/design-system.md`: one sentence each on `SideSheet`'s `beside` prop (a host may
  decide an inspector's modality from its own geometry, as the chat's step inspector does). No new
  shared primitive; the data token is chat-local.
- Chat-revamp SPEC amendment **A75** (`docs/research/2026-10-chat-revamp/SPEC.md`, after A74): the
  centred column with its box and text edges, the process line in place of the meta row's lead and
  the run log's fold, the action row, the one list, the hero and docked starts, the trust line, the
  single inspector host, the offline line, `CHAT_FIELD_TEXT`.
- BLOCKS amendment **41** (`docs/research/2026-10-chat-revamp/BLOCKS.md`, after 40): blocks on the
  panel surface without a hang (amends 32 and 33), the Brief's title and section headings, strip KPI
  tiles (amends 28), the Kind cell as a data token, placeholders from `BlockFrame` with derived body
  heights.

### 10.3 API reference

`docs/reference/api.md`: no change (no route).

### 10.4 CHANGELOG lines (for REL, under 0.2.1, Changed)

- "Workspace chat is rebuilt: one centred column, a start screen with the message box in the middle
  of the page where there is room, answers that open with one line saying what the assistant did,
  charts and tables on the same panels as the dashboards, follow-ups as a short list, and a lighter
  message box. The conversation width setting now controls how wide charts and tables may grow;
  Full width stays the default."
- "Chat tables of log records show a Kind column that tells alerts, event logs and records from
  feeds that declare no role apart, in the same words as the Logs page and every export." (with LOGS)
- "Chat says when the browser reports you are offline; a question sent then may fail and offers
  Retry."
- "The lookup inspector is one panel for the whole conversation, beside it on wide screens."

### 10.5 Known limitations (for REL, Version 0.2.1)

- Offline detection follows the browser's own signal, which can be wrong both ways (a local Demo
  with the network off still answers; a captive network reads as online).
- A stored "Comfortable" conversation width now caps charts and tables at 48rem (it was 64rem); text
  never followed the width.
- The assistant mark is a generic sparkle; the Console's own brand mark is the target for a later
  round, and an organisation's logo is not used in answers.
- The step inspector sits beside the conversation only when 640 px of conversation stay uncovered
  (in practice from about 1,850 px of window with the history rail docked); otherwise it is modal.
- The structured hunt outcome (`ChatResponse.hunt`) has no dedicated look yet; hunts answer through
  notes, text and tables (HUNT-D12).
- The Kind column shows only in tables LOGS's tools build; answers saved before 0.2.1 show none.

### 10.6 What's new highlight (for REL)

REL's plan names the highlight and its title (`rel/SPEC.md:548`, `:1239-1242`): id `chat-page`,
"The chat page, rebuilt", with REL's summary. CHATUI supplies:

- Details (at most 280 characters): "Answers open with one line saying what the assistant did, and
  charts and tables sit on the same panels as your dashboards. A new chat puts the message box in
  the middle of the page. The width setting now sets how wide charts may grow; Comfortable is
  narrower than before." (271)
- Alt texts. Light: "Workspace Chat with a finished answer: the question on the right, a line
  reading what the assistant did, a short answer and a table of rules on a tinted panel, then a short
  list of follow-up questions above the message box." Dark: the same in the dark theme.

### 10.7 Screenshots for the release, and how to reach each state

CHATUI changes no route, no question routing and no Demo answer, and keeps every hook the capture
scripts use: the composer is `main textarea`; turns carry `data-turn-status`; the transcript lane
carries `data-chat-scroll-lane`; the New chat button is named "New chat"; the answer's ⋯ menu offers
"Add answer to report". So REL's `workspace-chat` and `investigate-logs` captures stay reachable
with the same questions (`rel/SPEC.md:711`, `:722`). From the seeded Demo, signed in, the What's new
dialog dismissed, at 1440 x 900:

| Target | Steps |
|---|---|
| `chat-page-{light,dark}` (a finished answer with a table) | `#/chat`, New chat, ask "Which detection rules created the most cases in the last 7 days?", wait until no `[data-turn-status="running"]` remains and two seconds more; the send anchors the question at the top of the lane, so the table and the follow-ups are in view. Once LOGS's Demo planner answers this with a cases table (Q7); until then use "List the open cases that need human review, oldest first." The builder records the question used in AS-BUILT |
| `workspace-chat` | As REL describes (`rel/SPEC.md:711`), with the same steps |
| `investigate-logs-{light,dark}` | New chat, ask "Investigate all logs from 198.51.100.77", wait for the end of the answer, scroll the lane to its end |
| The start screen (hero) | `#/chat`, New chat (the composer then shows its focus frame, which is correct); wait 2 s for the suggestions |
| A running answer | Add the before script's stream-slowing init script (`before/capture-before.mjs`, `SLOW`: one NDJSON line per 700 ms), New chat, ask "Investigate all logs from 198.51.100.77", capture 3 to 4 s after Enter, while `[data-turn-status="running"]` exists |
| The step inspector | A finished entity answer; select its process line to expand the run log; select **Inspect** on the first step; at 1920 x 1080 with the navigation collapsed it is beside the conversation, at 1440 it is modal |
| The phone start | 390 x 844 at 2x, `#/chat`, New chat |

For the release REL takes, from the merged tree into `docs/assets/releases/0.2.1/`: `chat-page`
light and dark, `investigate-logs` light and dark, and `workspace-chat`; a phone capture is not
needed for the highlight, because 6.14 keeps the phone's structure.

---

## 11. Risks and open questions

### 11.1 Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | The glide reintroduces the movement Round 13 D6 removed | It happens only after the analyst's own Send, takes 350 ms on the spring curve, never moves under a reader, never moves focus, and is off under reduced motion; M1 and M8 measure it |
| R2 | The centred column reads as "not using the full width", the Round 12 complaint | Text never used the full width (prose was 38rem); charts and tables still do by default (D3); the 1920 screenshots with the menus collapsed show it |
| R3 | Test churn hides a behaviour regression | The kept-contract list (9.2) runs unchanged; every changed assertion names its decision; A36 |
| R4 | Charts on the tinted panel lose contrast (light series on the light panel) | The dashboards already draw the same chart kit on panels; the contrast gate (`npm run gates`) measures the panel pairs; any series below 3:1 on the panel is a fix in the chart kit's token use, not a new token |
| R5 | The non-modal inspector changes focus behaviour tests rely on | The Audit inspector is the reference (UI standard, Side sheets); `beside` only replaces the width rule; A22 and the side sheet's own tests |
| R6 | LOGS or HUNT land late, or LOGS keeps `record_kind` out of the display keys | Their slots render nothing; D18 lands as a follow-up commit before integration (7.4, 8.2); A20 is recorded as not applicable rather than faked (4.3) |
| R7 | The size container on the conversation section changes how its children size | Its size comes from the frame (definite); M6 checks seven sizes; the inline-size queries it already serves keep working (a size container is also an inline-size container) |
| R8 | The reveal gate delays a large restored thread's first paint by up to 1,000 ms | The loader shows instead of a blank lane; the rail, toolbar and composer stay usable; the conditional preload usually settles the chunk first; M1 (c) measures it on a cold, throttled cache too |
| R9 | The chat chunks grow | M9 budgets with HUNT's share named; no new dependency; CSS-only motion (D17) |
| R10 | Lifting the start stack's state regresses one of its many rules (slots, hides, Undo, hold, floor, Retry) | The kept starter tests run unchanged; `useStartStack.test.tsx` covers the lifted state and A37 the keyboard; the docked layout renders the same composition as today |
| R11 | Keeping the dock's DOM place while layouts change is harder than moving it | It is the only way to keep the textarea's focus through the send; A6 checks node, parent and index identity |
| R12 | LOGS changes a word after CHATUI builds | The golden fixture is written from LOGS's code; any drift fails CHATUI's tests (4.3) |

### 11.2 Open questions, with the recommended answer

| # | Question | Recommendation |
|---|---|---|
| Q1 | Hero on desktop and docked on phones, or one layout everywhere? | Hero where it fits by measurement (608 px of section height and 560 px of width, with hysteresis), docked elsewhere (D7, D22, 5.2): the keyboard and the thumb argue for the bottom on a phone, and a short laptop keeps today's two columns |
| Q2 | Should the default width move from Full width to Wide now that text is centred? | No. Keep Full width (Round 12's operator ask); the centred column already gives the calm reading line |
| Q3 | Keep the trust line, and where? | Keep it, 8 px under the start composer, without "Read-only" (D16) |
| Q4 | Sparkles as the assistant mark, or the organisation's logo? | Sparkles for 0.2.1: it signals "AI-written" in every product studied and stays legible at 14 px; the Console's own brand mark is the target and a known limitation (10.5) |
| Q5 | Who edits `docs/analyst/chat.md` and the UI standard section? | CHATUI, in part 2, only the sections in 10.1 and 10.2, plus the amendments; REL keeps the release documents (D27) |
| Q6 | Should follow-ups stay chips on the Case Manager embed? | The embed's follow-ups take the one list like the Workspace; its case chips before the first message stay chips (D20, D29) |
| Q7 | The Demo answered a cases question with an events count (3.4) | For LOGS (alerts versus events in the Demo planner); 10.7's capture step depends on it and names a fallback question |
| Q8 | Should the structured hunt outcome get a renderer this round? | No (HUNT-D12); a later round can add a block after both packages settle |
| Q9 | The entity block's "Events" count and the "Matching events" title also count alerts | For LOGS: "Records" and "Matching records" when a source's feeds include alerts would follow LOGS's own rule; CHATUI renders whatever LOGS sends (4.3) |
| Q10 | Will LOGS add `record_kind` to the three log tools' display keys? | Recommended, a one-line change per tool; without it the run log cannot name the kind filter (4.3, request 1) |
| Q11 | Will LOGS export the read list's plural filter words from `record-kind.ts`? | Recommended, so chat and the AI investigation tab share one place for every kind word (4.3, request 2) |

---

## Appendix A. What the best assistants do (research for D2 to D16)

Sources read for this SPEC (web search, December 2026) and the repository's own design standard:

- Microsoft Security Copilot: a session is a list of prompt and response pairs; each response shows a
  **process log** under the prompt with the steps, the sources and the time taken; per-response
  actions (pin, rerun, copy, feedback); a **pin board** in a side panel that summarises the session
  and exports it. Sources: Microsoft Learn, "Describe the features available in a session of the
  standalone experience" (learn.microsoft.com/training/modules/security-copilot-describe-core-features)
  and "Navigate Security Copilot" (learn.microsoft.com/security-copilot/navigating-security-copilot).
- CrowdStrike Charlotte AI: multi-turn follow-ups that keep context; "Show Response Details" lists the
  sources and API calls behind each answer; answers grounded in platform data. Sources:
  crowdstrike.com Charlotte AI data sheet and the responsible generative AI blog.
- Google Security Operations Gemini: a chat pane opened from any page, suggested prompts that follow
  the page, results with suggested next actions; an investigation agent that lists next steps.
  Source: docs.cloud.google.com/chronicle/docs/secops/gemini-docs.
- Elastic AI Assistant for Security: prompt tiles on a new chat, context-dependent quick prompts, a
  flyout opened from an alert; now moving to Agent Builder with "Add to chat" from the alert flyout.
  Source: elastic.co/docs/solutions/security/ai/ai-assistant.
- Perplexity: answer, then sources, then related questions, each layer optional; a sources count
  beside the answer's actions; related questions as a list, with the warning that long chip lists
  push the input down. Sources: third-party design teardowns (925studios.co, aiuxplayground.com).
- ChatGPT: one conversation column capped at 48rem with the composer at the same width, centred at
  any window width; community requests for a wider option. Source: community.openai.com threads and a
  2026 guide (third-party, unverified layout details).
- Claude: a centred greeting with the composer as the centre of an empty chat, suggestions under it,
  the composer docking at the foot once a conversation starts; tool use shown as a collapsible
  summary above the answer text (observed product behaviour).
- The Console's own standard: `docs/development/ui-standard.md` (Foundations, Page anatomy, Side
  sheets, Motion, Conversation workspaces) and `docs/development/design-system.md` (Panel, Callout,
  the side sheet kinds, loading feedback).

**Principles taken.**

1. One centred reading axis; wide figures break out symmetrically (ChatGPT, Claude, Perplexity). D2.
2. The empty chat is the composer's stage; suggestions sit under it (Claude, ChatGPT, Elastic's
   prompt tiles). D7.
3. Show the work before the words, in one collapsible line that stays put (Security Copilot's process
   log, Charlotte's response details, Claude's tool summary). D5.
4. Evidence and provenance next to every answer (Security Copilot sources, Charlotte's API calls,
   Perplexity's sources row): kept from today (Sources, the provenance line, Inspect).
5. Next steps as a short list, not a chip cloud (Perplexity, Gemini's next steps). D9.
6. Say plainly that answers can be wrong, once (Security Copilot). D16.
7. Data in the product's own modules, not chat-only cards (the Console standard's Panel). D6.
8. Restraint: colour for meaning, one resting shadow, hairlines, no decoration (the Console standard's
   Visual character). 6.3.

**Rejected.**

- A pin board or a separate summary tab (Security Copilot): the report panel already collects items,
  exports them and writes an AI summary; a second collection place would split the analyst's work.
- Avatars for both sides and chat bubbles for the answer (Elastic's flyout, consumer chat): an answer
  is a document with tables and charts, not a speech bubble; only the question keeps a bubble.
- A side-panel-only chat (Gemini's pane, Elastic's flyout): the Workspace page is the analyst's main
  investigation surface; the Case Manager tab already plays the in-context role.
- Sources above the answer (one Perplexity variant): in a SOC answer the figures are the evidence and
  each block carries its own caption and provenance; a sources row above would repeat them.
- Decorative gradients, glows and animated text effects: the Console standard forbids them and they
  compete with case state.
- A user-resizable conversation column: the Width preference already covers the need in three
  described steps.

## Appendix B. Reproducing the screenshots

- Before: `before/capture-before.mjs` (Playwright, environment variables for the console address,
  the user and the password, never stored in the file), steps `start`, `answer`, `stream` (slows the
  NDJSON stream in the browser to one line per 700 ms to catch the run log), `report`, `phone`;
  converted to WebP at quality 80.
- Mockup: open `mockup/chat-mockup.html` in any browser (no network); `node mockup/render-mockup.mjs
  <out>` renders 22 PNGs (5 views x 2 devices x 2 themes, plus the start suggestions as rows in both
  themes); the 16 in `mockup/` were converted to WebP at quality 82 with ImageMagick
  (`convert in.png -quality 82 out.webp`). The first draft's mockup rendered 16 (4 views x 2 x 2).

---

## 12. Critique resolution

Every point of `CRITIQUE.md` (2 blockers, 17 majors, 14 minors) was checked against the code on
`92ace0fe` and against the LOGS, HUNT and REL SPECs as revised; each was confirmed. All 19 blockers
and majors are resolved in this text, and where the critique asked for design changes, in the mockup
and its screenshots (`mockup/01` to `16`, re-rendered; review copies of the PNGs are kept with the
package's scratch screenshots). Twelve minors are resolved; two are resolved with one part declined,
for the reasons given.

| # | Severity | Point | Status | How |
|---|---|---|---|---|
| 1 | Blocker | On a cold load the composer is drawn docked, then jumps to the hero | Resolved | Verified (`useChatConversations.ts:1184-1188`, `ChatWorkspace.tsx:145`, `:452-454`, `:657-691`). D8 (a) and 5.1: a `pending` layout while the list loads (toolbar "Chat", the regions and the dock `visibility: hidden`), released on resolution or at 1,000 ms (the same ceiling as point 10, long enough for a slow list on a cold cache); a per-viewer layout hint `soc.chat.start-hint` (4.2) picks the layout at the ceiling. M1 now has four variants (no history, history present, a deep link to a message, an Ask AI arrival), warm and throttled; A8 and A8b |
| 2 | Blocker | The composer focus halo reverses a measured accessibility rule | Resolved | Verified (`Composer.tsx:42-46`, `:169-170`; `Composer.test.tsx:112-135`). D10 keeps `COMPOSER_FOCUS_FRAME` byte for byte (a solid 2 px ring-coloured edge, no alpha), so the measured test stays unchanged and passing (9.2 kept list, A23); the halo is withdrawn. New chat keeps moving focus to the composer by every path, so the hero correctly shows the frame after New chat (redrawn in `mockup/01`, `02`); 3.4 now says the before capture had clicked New chat. Today's frame is kept rather than the critique's example outline because it already clears 3:1 and needs no test change |
| 3 | Major | The record-kind slot does not match what LOGS sends | Resolved | Verified (`logs/SPEC.md:1044-1048`, `:1068-1072`; `log_entity.py:538-549`; the query passthrough `agents/blocks.py:3582`). 4.3 is rewritten on LOGS's shipped contract: the column key `record_kind`, the cell words; one vocabulary table across cell, token, run log, read list, EventSheet and exports; the kind tag and the record-kind facts and KPI panels withdrawn (D18), `mockup/11` to `13` redrawn as LOGS ships its artifacts; exports unchanged because the cell is the word; a golden fixture written by a backend test over LOGS's code feeds A19 to A21. Two requests to LOGS (`record_kind` in the display keys, the plural filter words) and Q9 to Q11 are recorded for the orchestrator, since CHATUI cannot edit LOGS's files |
| 4 | Major | The hero does not fit at its threshold; the docked fallback is the wrong shape | Resolved | Verified (the arithmetic holds). 5.2: the hero is chosen by measured fit (608 px of section height) with 48 px of hysteresis, is never re-decided on a height change or while the composer has focus or a draft, and only on New chat, a thread change or a width change; if a hero stops fitting, only its region below (the suggestions) scrolls. The docked start keeps today's columns by width (D22). M6 adds 1280 x 600, 1366 x 657 and a portrait tablet with the keyboard open |
| 5 | Major | Splitting `StartScreen` around the composer is underspecified; Ctrl+Z conflict | Resolved | Verified (`StartScreen.tsx:367-384`, `:429-437`, `:452-457`, `:506`, `:578-587`, `:626-627`, `:682-731`, `:751-753`, `:46-50`, `:348`). 5.1 items 6 and 7: `useStartStack` owned by `ChatWorkspace` holds every listed piece of state; Ctrl+Z is bound to the head and body nodes only; the card list keeps its name "Suggested questions" (`:871`); the toast rule is kept with an anchor that works in the hero. A37 tests Ctrl+Z in the composer, a hidden card's clause and Undo |
| 6 | Major | "Conversation not found" and the retention note disappear in the hero | Resolved | Verified (`ChatWorkspace.tsx:426-447`). 5.1 item 2: a transcript header forces the docked layout, with the header above the stack; A38 tests the missing-conversation deep link at desktop and phone sizes |
| 7 | Major | The Case Manager chat loses its 42rem measure | Resolved | Verified (`CaseChat.tsx:39`, `:154`, `:175`; `CaseChat.width.test.tsx:118-121`). The shared column class falls back to 42rem on the start edge (`max-w-[var(--chat-col,42rem)] [justify-self:var(--chat-align,start)]`, no inset); `CONTENT_COL` stays byte for byte; D20 states the embed's geometry; `CaseChat.width.test.tsx` moves to the kept list; A30 |
| 8 | Major | The non-modal inspector is not beside the transcript, and there can be two | Resolved | Verified (`side-sheet.tsx:40`, `:84-94`; `Message.tsx:865-877`). D14 and 5.7: one `InspectorHost` in `ChatWorkspace`, one record at a time, `record` width; non-modal only when 640 px of conversation stay uncovered, measured from `useChatGeometry` through an additive `beside` prop on `SideSheet`, else modal; it overlays an open report split without closing it; the embed keeps its own sheet. Moved to part 1 (point 18). A22 covers two answers |
| 9 | Major | Wide and compact blocks disagree on their text edge | Resolved (alternative) | Verified (6.1's widths). Neither option was taken as written: D2 removes every hang and moves the inset to text instead (boxes on the 48rem column edge, text rows inset 1rem, every box padding its text 16 px), so compact and wide blocks no wider than the column put their text on the text edge at every width, with no gutter overflow; Comfortable's cap equals the column. 6.1's reference table and M6 assert it within 1 px |
| 10 | Major | The restore budget relies on the blocks chunk arriving within 300 ms | Resolved | Verified (`Message.tsx:340-390`, `Transcript.tsx:667-676`). 5.2: placeholders are the real `BlockFrame` with the block's own title and caption and a body height from shared constants (`placeholder-geometry.ts`), with pure tests and M10's measured equality; the restoring loader stays until the chunk settles, at most 1,000 ms; M1 runs on a cold, throttled cache too |
| 11 | Major | Running states the process line must carry are missing | Resolved | Verified (`RunLog.tsx:520-535`). 5.3's table lists every state with its unchanged words, where it shows and its mark form (recovering, stopping, waiting, streaming with "≈ N output tokens"); 6.12 lists them on the process line (waiting is no longer filed as a note); A11 and A28 check them |
| 12 | Major | The offline line promises what the page does not do | Resolved | Verified (`Composer.tsx:142-146`, `:692`). D23: "You seem to be offline. Sending may fail until the connection is back."; Send is not blocked (the existing failure path explains a real failure); the placeholder stays normal and the sentence goes to the field's description; A24 tests the placeholder, the description and the 88 px rest height |
| 13 | Major | "Drawn as the Callout draws" would add live regions | Resolved | Verified (`callout.tsx:59-80`, `NoticeCallout.tsx:74`). D15: classes only, `role="note"` and no `aria-live` kept; the neutral look is the Callout intro's `border-border bg-muted/60`; A17 asserts the roles in a restored thread with a failed turn |
| 14 | Major | Phones zoom on the history search; the search field loses its edge | Resolved | Verified (`HistoryRail.tsx:35`, `:474`). D4: `CHAT_FIELD_TEXT` on every chat text field (listed), 16 px on touch screens and phones; the search keeps `border-input` at full strength (D12, 6.11); A39 is a static scan of every chat field, A27 checks the edge |
| 15 | Major (design) | Too many chip and suggestion grammars for a calm page | Resolved | Verified (six styles, five forms). D29: three token styles (control chip, data token, ghost pill); the kind tag withdrawn; run log parameters and the Kind cell one data token; zero-result suggestions join the follow-up list as rows with their own glyph and prefix (D9), the label kept and the hairlines dropped. Start cards have one fixed height with a two-line question and a one-line reason, the whole question in the accessible name and tooltip (6.4); rows were rendered (`mockup/16`) and declined side by side, for the reasons in 6.4 |
| 16 | Major (design) | Prose headings are smaller than the prose | Resolved | Verified (`ChatMarkdown.tsx:671`, `:708`, `:767-771`). 6.2: level 1 `text-xl`, level 2 `text-lg font-semibold`, level 3 `text-lg font-medium`, inline code `text-base`; a Brief's title `text-xl` and its section headings `text-lg font-semibold`. A long Brief answer is in the mockup (`14`, `15`) and the after screenshots (9.5) |
| 17 | Major | The docs and the REL hand-off are incomplete | Resolved | Verified (the chat.md headings and REL's lines). 10.1 lists every section, the missing ones included, and records demo.md and case-manager.md as checked; 10.7 gives REL the capture steps, the stable hooks and the confirmation that `investigate-logs` and `workspace-chat` stay reachable; 10.6 adopts `chat-page`, "The chat page, rebuilt", supplying details (271 characters) and alt texts; 10.2 plans A75 and BLOCKS amendment 41 and the `ui-standard.md:333` change |
| 18 | Major | Part 2 is too large and has no cut rule | Resolved | 8.2 orders part 2 by value: items 1 to 5 (D5, D9, D6 with the placeholders, D15, D18) never cut; the report panel restyle, the D28 sweep and the contrast pairs go to one follow-up commit before integration if it overruns. The inspector host, the lifted start stack and the pre-selection frame moved to part 1, which already owns `ChatWorkspace` |
| 19 | Major | The tests cannot catch the promises the SPEC makes | Resolved | `measure-chat.mjs` is a gate of both parts: it exits non-zero over any budget and writes its JSON into AS-BUILT (8.3, 9.4). A31 is renamed a structure check and M7 is the theme and contrast check on the real build. 9.2 adds the tests for points 1, 5, 6, 7, 8, 13 and 14 (`start-layout`, `useStartStack`, `inspector-host`, `side-sheet.beside`, `notice-look`, `offline`, `field-text.scan`; `CaseChat.width` kept) |
| 20 | Minor | D8 (a) names the wrong cause | Resolved | Verified (`useChatGeometry.ts:158-176`, `StartScreen.tsx:367-384`). D8 now names the three real causes and gives each a rule; 3.4 says so |
| 21 | Minor | Smaller code-fact and coordination errors | Resolved | Appendix B: the first draft rendered 16 combinations; the revised script renders 22. "Waiting for another answer to finish" is a process line state (5.3, 6.12). HUNT's names: checked against HUNT's revised SPEC, which now imports `HUNT_PROMPTS` and spreads it at CHATUI's marker at the end of `STARTER_PROMPTS` (`hunt/SPEC.md:300-305`, `:1457-1460`, `:2523`), so D19 keeps both and cites them. D28 records the `UIX.json` entry for `rebin.ts` that stays and why. 6.2 no longer calls a token the only 11 px content |
| 22 | Minor | The mockup and the text disagree | Resolved | The toolbar title: the text now matches the mockup (the conversation's start edge, D11, with the reason that the toolbar is chrome and a column-edge title would move with the rail). The phone answer is redrawn with the narrow rule (no Sources or Copy on the row, `mockup/07`, `08`). The running mockup's skeleton prose bars are removed (`mockup/09`, `10`). The entity panels follow point 3 |
| 23 | Minor | The trust line repeats the Read-only chip and floats away | Resolved | D16: 8 px under the composer in both layouts, "Answers can be wrong. Check the evidence." |
| 24 | Minor | Hero placement and the catch-up line | Resolved, one part declined | The spacer `clamp(1.5rem, calc(40cqh - 16.25rem), 12rem)` puts the composer's centre at 40% of the section. Declined: clamping the catch-up line to two lines, because a clipped clause button would still take focus while unseen. Instead the head is top-aligned with the line slot reserved for two lines (three below a 45rem conversation), which the server's 160-character bound (`CatchUpLine.tsx:4-6`) always fits, so nothing moves the mark or the greeting |
| 25 | Minor | The process line's "what" needs rules | Resolved | 5.4: tool steps only, never model steps or notes; only steps that ended `ok`; acronyms keep their capital; a worked example with both figures. "and N more" became "and more", so the line never puts two numbers side by side; the expanded log lists every step. A13 |
| 26 | Minor | The width preference changes meaning for stored choices | Resolved | What's new details and the known limitations say Comfortable now caps data at 48rem (10.5, 10.6). The critique's second option is taken: D3 says why Wide and Full width may both be offered where they match (the preference follows the viewer to every screen) |
| 27 | Minor | The assistant mark is a generic sparkle | Resolved | D13 and 10.5: Sparkles for 0.2.1, the Console's brand mark named as the target in the known limitations; the tile stays `aria-hidden` |
| 28 | Minor | Phone details | Resolved, one part declined | The pills' right-edge fade exists (`CategoryPills.tsx:80`) and is now drawn in the mockup; the mark is hidden below a 600 px lane height (D22); the New chat shortcut follows the platform through `keyLabel` (the Linux render shows Ctrl+Shift+O). Declined: treating the band above the docked stack at 390 x 844 as a defect; D22 explains it is the place for the answers to come, next to the thumb |
| 29 | Minor | Chunk budgets need the other packages' share | Resolved | M9 counts HUNT's promptbooks inside the 330,000 B route budget and reports them on their own line; `BlockFrame` lives in the route chunk, leaving the blocks chunk room for `RecordKind`; the preload runs only with history or a restore (D8 (f)); M3's budget is 450 ms, no worse than Round 19's measured worst, with 400 ms the recorded target |
| 30 | Minor | Arrivals with a send intent should skip the hero | Resolved | 5.1 item 2: a pending send intent opens the conversation layout with an empty lane; a failed intent shows the docked start without moving the dock; A41 |
| 31 | Minor | New colour pairs are not in the contrast gate | Resolved | 6.3 lists the pairs CHATUI adds to `gate-contrast.mjs` in both themes (the data token, the process line's figures, the neutral notice, the offline line); the kind tag's pair is moot (withdrawn); a disabled Send is exempt |
| 32 | Minor | The known-limitations list mixes behaviour and limits | Resolved | 10.5 drops the glide and adds the offline signal, the stored widths, the brand mark and the inspector's width threshold |
| 33 | Minor | The glide must move the dock box | Resolved | 5.1 items 1 and 5: `useDockGlide` transforms the dock's outer `overflow-hidden` box (`ChatWorkspace.tsx:657`), never the composer; A6 checks it |

On the critique's notes on the open questions: Q1 is answered by measured fit with hysteresis
(point 4); Q2, Q5, Q7 and Q8 stand as agreed; Q3 places the trust line under the composer without
"Read-only" (point 23); Q4 keeps Sparkles with the brand mark recorded as the target (point 27); Q6
puts follow-ups and zero-result suggestions in one list (point 15). Q9 to Q11 are new, for LOGS.

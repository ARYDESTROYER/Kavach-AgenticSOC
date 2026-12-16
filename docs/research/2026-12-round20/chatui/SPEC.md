# CHATUI: the Workspace chat page, rebuilt from the ground up (Round 20)

- Package: **CHATUI**, one of five Round 20 packages (LOGS, HUNT, CHATUI, HEALTH, REL).
- Branch: `claude/round20`, from `92ace0fe` (Round 19's merge into `Testing`). Product: the untagged
  0.2.1 Testing candidate, released to `main` after this round (R20-D1). Everything here must be
  release-ready.
- Folder: `docs/research/2026-12-round20/chatui/`: this SPEC, `before/` (11 screenshots of today's
  page and the script that took them), `mockup/` (the static mockup `chat-mockup.html`, its 13
  screenshots and the script that renders them).
- Binding orchestrator decisions: R20-D1 (folds into 0.2.1, KV-only storage, additive mappings, no new
  runtime dependency without a justified decision) and R20-D5 (the 12 non-negotiables hold). The
  entry chunk budget (318,986 B, `webui/src/soc/__tests__/bundle-first-paint.test.ts`) holds; new
  work is lazy; axe 0 in both themes; British spelling under the copy guard; the console grammar
  guards pass.

---

## 1. Scope and non-goals

### 1.1 The operator's words and what this package does with them

| The operator said | What CHATUI does | Decisions |
|---|---|---|
| "rework the chat page ground up" | Rebuilds the EXPERIENCE of `#/chat`: the page frame and the conversation geometry, the history rail, the toolbar, the start screen, the message anatomy (question, process line and run log, answer, blocks, actions, follow-ups), the blocks' frame, the composer, the report panel's look, the step inspector, and every state (empty, loading, streaming, error, stopped, rejoined, offline) at desktop and phone sizes. | D1 to D28 |
| "make it sleek, professional, clean and appealing to the eye" | One centred conversation axis instead of a left reading column and a bubble 1,000 px away; a hero start screen instead of a two-thirds empty canvas; answers that begin with one quiet line saying what the agent did; data on the Console's own Panel surface; a lighter composer; a quieter rail; fewer competing edges and colours. | D2, D5, D6, D7, D9 to D13 |
| "Thats important." | The mockup (section 6.15, `mockup/`) is the bar the build is reviewed against, screenshot by screenshot, in both themes at desktop and phone sizes. | D26 |
| "the new UI UX looks excellent" | Chat adopts the Round 14 to 19 grammar the operator liked (Panel modules, hairlines, the type scale, the side sheet kinds) rather than inventing a chat-only look. | D6, D14 |
| "hopefully the chat agent can distinguish between alerts and event logs" | LOGS makes the agent and its data tell them apart; CHATUI gives that distinction a visible place: a Kind chip in log tables, a kind tag on a block's title row, the words in run log chips and exports. | D18 |
| "The 6am one and stuff" (HUNT) | CHATUI keeps the slots HUNT's promptbooks and the `daily_review` starter arrive in (the Hunt pill, the library, the starter card), with nothing new to build on HUNT's side. | D19 |
| "share screenshots occasionally" | `before/` and `mockup/` now; the after screenshots at the end of each part (section 9.5). | D26 |
| "ensure all updated docs and things are in place" | Section 10: the Help Center chat page and the UI standard's Conversation workspaces section updated in part 2, the inputs REL needs for the CHANGELOG, known limitations and the What's new entry. | D27 |

### 1.2 In scope

- `webui/src/soc/pages/Chat.tsx` (read; expected unchanged) and everything under
  `webui/src/soc/chat/**` that draws something: `workspace/`, `message/`, `starters/`, `composer/`
  (look and layout only), `blocks/` (the frame, the header, the record-kind rendering), `report/`
  (the panel's look and the export words for record kinds), `empty/`, `shortcuts/` (unchanged list).
- The Case Manager chat embed inherits the new message anatomy through the shared components, at its
  compact sizes (D20). Its host, `webui/src/soc/pages/casedetail/CaseChat.tsx`, is not edited.
- The two documents that describe this UI one to one: `docs/analyst/chat.md` (the sections named in
  10.1) and `docs/development/ui-standard.md` "Conversation workspaces" (D27).

### 1.3 Non-goals

- No change to the stream protocol, the turn runner, the engine hooks or the data client:
  `stream-events.ts`, `chat-stream-events.contract.json`, `ndjson.ts`, `turn-runner.ts`,
  `chat-api.ts`, `useChatEngine.ts`, `useChatConversations.ts`, `useChatContext.ts`,
  `useEarlierMessages.ts` are read only for CHATUI (section 7.3).
- No backend change. No new route, model, config key, audit action, SSE topic, KV namespace, index,
  table or mapping. No new runtime dependency (backend or webui). No change to `theme.css` tokens.
- No new answer block type and no schema change of CHATUI's own. The record-kind fields arrive from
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

**CHATUI-D2. One centred conversation column.** Every text element of a conversation (the question,
the process line, the run log, the prose, notices, compact blocks, the action row, follow-ups, the
composer, the start stack) sits in one column, `--chat-col` = 46rem (736 px), centred in the lane.
Answer prose keeps its own measure inside it, `--chat-prose` = 40rem (640 px, about 86 to 89
characters a line at 16 px Inter). Wide blocks (charts over time, wide tables, timelines, heatmaps,
Briefs) break out of the column to the data lane, centred on the same axis. Supersedes the Round 13
left-anchored 42rem reading column with the user bubble on the lane's right edge
(`webui/src/soc/chat/message/lane.ts:1-32`, `:78`). Reason: at 1440 x 900 today the prose starts at
x = 538 and the question ends at x = 1406 (before/03), so the eye zigzags across 870 px between a
question and its answer, and two thirds of the lane beside the prose is empty while a chart below it
fills the lane. Every assistant studied centres one column (Appendix A); a centred axis with wide
figures breaking out reads as a document, which is what an analyst's answer is.

**CHATUI-D3. The Width preference now governs only how far data may break out.** The stored values
and their names stay (`comfortable`, `wide`, `full`, `UserPrefs.misc.chat_lane_width`,
`soc.chat.lane`); their caps become 46rem, 72rem and the whole lane (`lane.ts:171-175` today 64rem,
88rem, 100%). Full width stays the default (Round 12 D18, the operator's ask "Chat does not use the
full width when the side menus are collapsed"): with the menus collapsed, charts and tables still
fill the screen. The hints change to words about data: Comfortable "Charts and tables stay in the
column", Wide "Charts and tables wider, centred", Full width "Charts and tables fill the space
(default)". `laneWidthChoiceMatters` (`lane.ts:195-205`) answers true when the lane is wider than
46rem. A block's own Full width toggle stays (`blocks/renderers/full-bleed.ts`), offered under
Comfortable and Wide. Reason: text never followed the lane (prose kept 38rem since Round 13); the
preference only ever changed how wide data could be, so it now says so.

**CHATUI-D4. A larger reading size.** Answer prose 16/26 (`text-lg leading-relaxed`), up from 15/24
(`ChatMarkdown.tsx:923`); the question bubble 15/22 (`text-md`); the composer's text 16/24. The Case
Manager embed keeps `text-sm` (its host's size). Reason: 16 px is the body size of every assistant
studied, it is the size below which iOS Safari zooms a focused field, and at the 40rem prose measure
it keeps the line length inside the UI standard's bound.

**CHATUI-D5. An answer begins with its process line.** Each assistant turn opens with one 24 px line:
a 24 px assistant mark, what the agent did in the run log's own words ("Counted cases",
"Investigated an entity, searched logs"), and the figures ("1 lookup · 143 ms"). While the turn runs
the same line reads "Working · 2 lookups" with the tokens and cost on the right (today's
`RunLogHeader`, `message/RunLog.tsx:516-578`), and the run log is expanded under it; when the answer
starts it collapses in place and stays the first line of the answer. Supersedes the Round 13 rule
that the run log folds into the meta row under the answer (`MetaRow.tsx:5-25`; ui-standard
"Turns"). Reason: one fixed place for "what did the agent do" (Microsoft Security Copilot shows its
process log under the prompt, CrowdStrike Charlotte AI its "Show Response Details"); today the log
sits above the answer while it runs and jumps below it when the answer lands, a move the reader
sees, and the provenance of every figure is easier to trust when it is read before the figures.

**CHATUI-D6. Blocks sit on the Console's Panel surface.** A framed answer block is a
`.surface-panel` (14 px corners, tinted, no border, `theme.css:1722-1747`, the same recipe as
`Panel`), padded 16 px, its title row a 14 px semibold title, a 12 px caption and the ⋯ menu.
Supersedes `rounded-lg border border-border/70 px-3 pb-3 pt-2` (`blocks/BlockCard.tsx:956`) and the
13 px hang (`lane.ts:98`). A compact block in the column hangs into the column's sides by its 16 px
padding from a 40rem conversation so its text starts on the prose edge; a wide block needs no hang
(it is centred on the axis). Reason: the operator praised the Round 14 to 19 grammar, whose every
module is a Panel; an answer's chart now looks like the same chart on a dashboard, and the panel's
remapped tokens (`--muted`, `--hover`, the semantic text steps) are already contrast-measured on it.

**CHATUI-D7. A hero start screen on desktop.** A new chat at a conversation of at least 560 px wide
and 600 px tall shows, centred on the axis: the assistant mark (44 px), the greeting (24/30), the
catch-up or capability line, the composer, the suggestion cards (2 x 2) and the category pills, with
one trust line at the foot of the conversation. When the first question is sent, the start stack
fades and the composer glides to its docked place at the foot (a CSS FLIP of 350 ms on the spring
curve; nothing under reduced motion). Narrower or shorter, the start stack keeps today's
bottom-anchored form above the docked composer (D22). Supersedes Round 13 D6 "nothing moves when the
first question is sent" for desktop. Reason: today two thirds of a 1440 x 900 conversation are empty
above the stack (before/01, before/02); the hero puts the composer, the one control that matters on
an empty chat, where the eye lands. The move happens only in answer to the analyst's own Send, so
it is expected, it is excluded from layout shift (it follows input) and it never moves under a
reader.

**CHATUI-D8. No first-load layout shift, by design.** (a) The start layout (hero or docked) is chosen
from geometry read synchronously before the first paint (`useLayoutEffect` with
`getBoundingClientRect`, then the existing ResizeObserver), never from a later measurement. (b) The
hero's composer top depends only on the conversation's height: the head above it has a fixed height
with its content bottom-aligned, and the cards and pills below it grow downward. (c) The card grid
reserves its slots from the first frame (invisible skeletons of the measured height, shown after
the existing 600 ms, `StartScreen.tsx:172`). (d) A restored conversation is painted only once it is
scrolled to its end and its blocks chunk has resolved, or after 300 ms, whichever is first; until
then the transcript is `visibility: hidden` under the toolbar, which already shows the title. (e)
The blocks chunk is preloaded when the Chat page mounts (idle). Budget: CLS at most 0.02 (the UIX
budget, not the 0.1 every-page budget) for a new chat and for opening the newest conversation, both
themes, desktop and phone. Reason: Chat read 0.102 in Round 19 (`docs/research/2026-12-round19/ui/
MEASURE.md:150-151`, `:231-234`: the start stack is drawn top-anchored, then moves to the bottom,
then grows upward), and a restored thread measured 0.26 in this package's own run (3.4).

**CHATUI-D9. Follow-ups are a short list, not chips.** Up to three rows under a "Follow-ups" label in
the column, each a full-width 40 px button with the ↳ glyph and the question, divided by hairlines,
an arrow shown on hover and focus. Zero-result chips stay chips, after "Widen the search:" under the
list. Supersedes the wrapping chip row (`message/FollowUps.tsx:19-23`, `:58`). Reason: three chips
of uneven length wrap into ragged lines (before/03, before/08); a list reads as three choices, is a
larger target and matches Perplexity's "Related" pattern the operator's peers know.

**CHATUI-D10. A lighter composer.** One card: `bg-card`, a 1px `border-input` edge (3.27:1, the
measured control edge), 14 px corners (`rounded-xl`, the radius of a contained editor), `shadow-elev1`
as the one resting shadow in the chat (it floats over the transcript's fade), a 16 px textarea, one
control row with the circular 32 px Send. Focus: `border-ring` plus a 3 px `ring-ring/15` halo,
replacing the double `ring-1` frame (`Composer.tsx:169-170`). Height at rest stays at most 88 px.
Reason: today the composer is focused at rest (blue double frame, before/01) and its Send is a pale
square, so the heaviest object on the page is an empty field.

**CHATUI-D11. A quiet toolbar.** 48 px (from 44, `ThreadToolbar.tsx:312`), the title 14 px semibold
on the column's start edge at rest, its hairline shown only while the transcript is scrolled under
it (`useScrollEdge` from `@/design-system/material`). Actions unchanged. Reason: a hairline that is
always there divides an empty page; the scroll-edge rule is the Console's own (UI standard,
Materials).

**CHATUI-D12. A calmer history rail.** Same widths and thresholds (264 px, the 48 px strip, the
Sheet; `useChatGeometry.ts:32-49`); `bg-surface`, a 36 px New chat button on `bg-card` with its
shortcut shown as text, a 32 px search field, 32 px rows of 13 px titles with 11 px tabular times,
the active row on `bg-accent` at 500 weight, groups as 11 px labels. Reason: today the rail's empty
state and rows sit on a 40% wash that reads as unfinished (before/01), and the rail competes with
the conversation in weight.

**CHATUI-D13. An assistant mark.** A 24 px tile (`rounded-md`, `bg-primary/10`, `text-primary`)
holding lucide `Sparkles` (14 px) starts every answer's process line, and a 44 px version heads the
hero. While a turn runs, the tile holds the `LoadingGlyph` instead (a static arc under reduced
motion). Supersedes "an assistant turn is unboxed with no avatar" (ui-standard, Turns). Reason: in a
long transcript the eye needs to find where each answer begins; the tile doubles as the turn's
status, so it adds no new element. It is decorative (`aria-hidden`); the hidden `h3` "Assistant"
still names the turn.

**CHATUI-D14. The step inspector is an inspector.** `StepInspector` moves from a modal `Sheet`
(`message/StepInspector.tsx:449-451`) to `SideSheet` kind `inspector`, width `wide` (736 px): beside
the transcript from 1280 px (non-modal, no scrim; Inspect on another step swaps the record), modal
below. Reason: Round 19's sheet kinds; it reads a record. Its content and copy are unchanged.

**CHATUI-D15. Notices share the Callout grammar.** `NoticeCallout` keeps its kinds, titles, copy and
actions, drawn as the design-system `Callout` draws: a 16 px icon, a tinted wash, 10 px corners, no
left accent bar (`message/NoticeCallout.tsx:76`). Error (critical) for failures, warning for partial,
denied, limited, budget and stopped-repeating, neutral (muted) for stopped and unsupported. Reason:
one notice look across the Console.

**CHATUI-D16. A trust line on the start screen only.** "Read-only. Answers can be wrong: check the
evidence." (12 px, muted, centred) at the foot of the start screen (hero) or under the docked
composer (phone start). Not shown once a conversation has turns. Reason: security assistants state
it (Microsoft Security Copilot's "AI-generated content may be incorrect"), and the Help Center
already says it (`docs/analyst/chat.md:14-17`); on every turn it would be noise.

**CHATUI-D17. No motion library in chat; CSS only.** The glide, the run log disclosure (a `grid-rows`
0fr to 1fr transition), the block placeholder cross-fade and hovers use the CSS halves of the spring
vocabulary (`--motion-ui`, `--motion-pane`, `--motion-ease-spring`, `theme.css:190-201`). The lazy
`motion` package stays out of the chat chunks. Reason: `motion`'s `domAnimation` has no layout
animation, the effects are simple, and the chat route chunk keeps its size (9.4).

**CHATUI-D18. The record-kind slot (with LOGS).** CHATUI renders LOGS's record kind wherever chat
shows log data: (a) a table column whose key is `kind` and whose cell values are `alert`, `event` or
`undeclared` renders a Kind chip ("Alert" with `Siren`, "Event" with `Activity`, "Undeclared" with no
glyph; 11 px, neutral, never a severity colour), words from LOGS's `recordKindWord`
(`webui/src/lib/record-kind.ts`, LOGS section 6.3); (b) the run log's parameter chips name the
`record_kind` input ("Records: Alerts", "Records: Event logs", "Records: Undeclared"; "any" is not
shown); (c) every static export (CSV, Markdown, HTML, Word, Excel, print) writes the words, JSON
keeps the stored value; (d) entity facts and KPI counts LOGS adds ("Record kinds", "Alerts", "Event
logs") render through the existing generic entity fact and KPI renderers with no special case.
Reason: the operator asked that chat tell alerts from event logs; LOGS owns the data and the words,
CHATUI owns where they show (LOGS SPEC lines 28, 36, 663-664, 1258-1264). A field that is absent
renders nothing.

**CHATUI-D19. The hunt slots (with HUNT).** CHATUI keeps the Hunt category pill
(`starters/CategoryPills.tsx`), the prompt library's promptbook rows ("3 steps", the step list, the
"Step 2 of 3" runner), and the `hunt` starter family's icon (`starters/starter-icons.ts:59`,
`Crosshair`), and adds `daily_review` to `STARTER_ICONS` (lucide `Binoculars`) in case HUNT names the
card by that id. HUNT joins its promptbooks with one import and one spread in
`composer/prompt-library.ts` after CHATUI merges (HUNT SPEC HUNT-D13); CHATUI leaves a marked
insertion point at the end of `STARTER_PROMPTS` (a comment, no import). HUNT's hunt outcome renders
through existing blocks (HUNT-D12); the structured `ChatResponse.hunt` gets no renderer in this
round. Reason: no new renderer means no conflict and no dependency in either direction.

**CHATUI-D20. The Case Manager embed follows.** The compact variant gains the process line at the top,
Panel-framed blocks at its own width, the list follow-ups (where it shows follow-ups) and the new
notice look; it keeps `text-sm`, no hero, no trust line, its case chips, quick actions and compact
composer. Reason: one engine, one anatomy (#5); a second look for the same answer would be a
regression.

**CHATUI-D21. The working indicator is untouched.** Nav glyph, logo ring, tab title prefix and the
"Answer ready" toast (`webui/src/soc/chat-activity/**`). Reason: out of scope and stable.

**CHATUI-D22. Phone.** Below a 560 px conversation, or below a 600 px conversation height: the docked
start (the stack bottom-anchored above the composer, as today, `Transcript.tsx:785`, `:826`, `:894`)
with the mark at 36 px and the greeting at 20/26; 1 column of 3 cards; the pills scroll sideways
(`CategoryPills.tsx:80`); the trust line under the composer; the composer's bottom padding includes
`env(safe-area-inset-bottom)`. The toolbar is 48 px: History, title, Report, New chat, ⋯. Reason: on
a phone the keyboard rises from the bottom, so the composer belongs at the thumb; a phone already
fills its height with three cards.

**CHATUI-D23. The offline line.** While `navigator.onLine` is false (the `offline` event), one quiet
line sits above the composer, "You're offline. Questions send when the connection is back.", and
Send is blocked with that reason (the existing `blockReason` path, announced and added to the
field's description). The `online` event removes it; nothing is sent automatically. A turn already
running follows today's path ("Connection lost", re-attach). Reason: today an offline Send fails only
after the request does; the state was never designed.

**CHATUI-D24. Rejoined turns look like running turns.** When a turn is re-attached (navigation, reload,
another tab), its process line and run log appear with the steps already done, without animation,
and continue live. No extra copy. Reason: the analyst asked to see the work, not the plumbing; a
"Rejoined" badge would be noise on every return.

**CHATUI-D25. Copy is kept.** Every string in the inventory (3.2) keeps its words unless this SPEC
lists the change (6.12 "Changed or new copy"). Reason: the Help Center, the knowledge corpus and many
tests quote them.

**CHATUI-D26. The mockup is the visual contract.** `mockup/chat-mockup.html` uses the real tokens
(copied from `theme.css`) and the lucide icons the webui ships; its 13 screenshots are the reference
for the after screenshots. Where the mockup and this text differ, the text wins (the mockup
approximates the Console shell, which CHATUI does not own).

**CHATUI-D27. CHATUI edits the two documents that describe its UI.** Part 2 edits
`docs/analyst/chat.md` (the sections in 10.1) and `docs/development/ui-standard.md` "Conversation
workspaces", and regenerates the knowledge corpus; REL owns every release document and may edit
the same pages after CHATUI (merge order 7.4). Reason: the Help Center is version matched and the
knowledge corpus is generated from it; leaving it stale until REL would fail CHATUI's own gates
(`build_app_knowledge --check`).

**CHATUI-D28. Chat leaves the grammar guard's backlog.** The seven `uppercase-tracking` allowances
for chat files in `webui/src/soc/__tests__/guard-allow/backlog.json` (EntityView 2, KpiGroupView 1,
MitreView 2, SeverityBreakdownView 1, SimpleViews 1, TimelineView 1, AccessPopover 1) go to zero:
those labels become sentence case at their type step, and the entries are deleted. CHATUI adds no
allowance. Reason: a rebuilt page should meet the grammar the rest of the Console already meets.

---

## 3. Verified current state

### 3.1 The places this package changes (file:line on `92ace0fe`)

| What | Where today | What changes |
|---|---|---|
| The page and its hooks | `webui/src/soc/pages/Chat.tsx:79-218` | Nothing (read only) |
| The frame: inset bleed, exact height, `overflow-clip` | `chat/workspace/ChatWorkspace.tsx:539-547` | Kept |
| The docked rail and strip zones | `ChatWorkspace.tsx:550-572` | Restyled (D12) |
| The history Sheet (strip and phone) | `ChatWorkspace.tsx:574-595` | Kept |
| The conversation section, an inline-size container | `ChatWorkspace.tsx:597-602` | Becomes a size container; hosts the start layout (D7, D8) |
| The toolbar | `ChatWorkspace.tsx:603-622`; `workspace/ThreadToolbar.tsx:312` (44 px band), `:347` (h2) | 48 px, scroll-edge hairline (D11) |
| The dock: budget alert, thread catch-up, composer | `ChatWorkspace.tsx:657-691` | Column width; hero position; offline line (D7, D23) |
| The report split and overlay | `ChatWorkspace.tsx:694-715`; `workspace/ReportPanelHost.tsx:20`, `:147` | Restyled (6.11) |
| Zone geometry from the measured frame | `workspace/useChatGeometry.ts:32-49`, `:91`, `:147` | Same thresholds; synchronous first read; height (D8) |
| Lane tracks, reading and prose columns, block hang, meta column, widths | `chat/message/lane.ts:35`, `:55`, `:69`, `:78`, `:98`, `:113-119`, `:131`, `:134`, `:159-205` | The column model (D2, D3, D6) |
| The transcript: empty start anchoring, `role=log`, exchanges, anchor height | `message/Transcript.tsx:785`, `:796`, `:803-827`, `:838-846`, `:855-858`, `:894` | Start moves to the host on desktop; restore reveal (D7, D8) |
| Jump to latest pill and mask | `Transcript.tsx:71-110`, `:134`, `:902-925` | Restyled, centred on the axis |
| The user bubble | `message/UserTurn.tsx:52`, `:58`, `:69-72` | Column right edge, 15/22, 14 px corners with a 6 px corner (6.5) |
| The assistant turn, in order | `message/Message.tsx:666-671` (Product help), `:673-686` (failure), `:688-700` (notice), `:702-711` (compacted), `:713-718` (live run log), `:720-728` (contents), `:730` (command note), `:732-748` (prose), `:750-758` (clarify), `:760-783` (blocks), `:787-835` (meta row and lines), `:838-856` (suggestions), `:858-871` (inspector), `:873-883` (add to case) | Reordered (D5); see 6.6 |
| Block placeholders | `Message.tsx:341-390` | Kept heights; panel look |
| The run log, its copy and header | `message/RunLog.tsx:346-420` (row), `:438-439` ("Reading your question…", "Choosing lookups…"), `:461` (list), `:516-578` (header) | The process line and a timeline (6.7) |
| The meta row and its lead | `message/MetaRow.tsx:5-25`, `:57-70` (lead), `:102`, `:156` | The lead moves to the process line; the rest is the action row (6.8) |
| Follow-ups | `message/FollowUps.tsx:19-23`, `:54-64` | A list (D9) |
| Notices | `message/NoticeCallout.tsx:76-82` | Callout grammar (D15) |
| Prose | `chat/ChatMarkdown.tsx:23`, `:923` | 16/26 (D4) |
| Block frame and header | `blocks/BlockCard.tsx:443` (provenance line), `:600-640` (bare blocks), `:956` (frame) | Panel surface (D6) |
| Block width classes | `blocks/layout.ts` | Same classification, new meaning (D2) |
| Table cells | `blocks/renderers/TableView.tsx` | Kind chip (D18) |
| The start stack | `starters/StartScreen.tsx:1-60`, `:93` (capability line), `:172` (skeleton delay), `:817` (greeting h3) | Split into head and body; hero (D7) |
| Start cards | `starters/StarterCard.tsx:51` (frame), `:77-140` | Hairline card on `bg-card` (6.4) |
| Category pills | `starters/CategoryPills.tsx:67-117` | Centred in the hero |
| Starter icons | `starters/starter-icons.ts:56-85` | `daily_review` added (D19) |
| The composer | `composer/Composer.tsx:4-60` (contract), `:143-160` (copy), `:169-170` (focus frame), `:176` (max 240 px), `:797-850` (frames) | D10 |
| Composer chips | `composer/chip.ts` | 28 px hairline chips |
| The prompt library data | `composer/prompt-library.ts:180-238` | A marked insertion point before the closing bracket at `:238` (D19) |
| The history rail | `workspace/HistoryRail.tsx:526-574` (header), `:574-606` (list, empty, groups), `:645-659` (row) | D12 |
| The step inspector | `message/StepInspector.tsx:40`, `:449-451` | SideSheet inspector (D14) |
| The empty state host | `empty/EmptyState.tsx:1-60` | Workspace variant delegates to the host's start layout on desktop |

### 3.2 Inventory: every feature and where it lives in the new design

Sources: the code above and the Help Center's `docs/analyst/chat.md` (1,542 lines) and
`docs/development/ui-standard.md:1233-1766`. "Kept" means the behaviour and copy are unchanged;
"restyled" means only its look changes; "moved" means it is drawn somewhere else.

**A. Page frame and zones**

| # | Feature | Today | New design |
|---|---|---|---|
| A1 | Three zones from the MEASURED frame width (rail 264 px, strip 48 px, Sheet below a 640 px frame; conversation keeps 640 px) | `useChatGeometry.ts:1-49` | Kept, same constants; adds a synchronous first read and the conversation height (D8) |
| A2 | Frame bleeds the shell inset, exactly `100dvh - 3.5rem`, `overflow-clip`; the document never scrolls | `ChatWorkspace.tsx:539-547` | Kept |
| A3 | Headings: sr-only h1 Chat, toolbar h2 title, hidden h3 per turn | `ChatWorkspace.tsx:548`, `ThreadToolbar.tsx:347`, `UserTurn.tsx:53`, `Message.tsx:662` | Kept |
| A4 | Exactly one New chat visible at every width | rail header, strip, toolbar | Kept |
| A5 | Docked rail collapse persisted (`soc.chat.rail`) | `useChatGeometry.ts` | Kept |
| A6 | Report panel: split (320 to 480 px, 9 px separator, keyboard, double-click reset, persisted `soc.chat.report`) or overlay Sheet; "History collapsed to make room for the report" | `ReportPanelHost.tsx`, `useChatGeometry.ts:54` | Kept, restyled (6.11) |

**B. Toolbar**

| # | Feature | Today | New design |
|---|---|---|---|
| B1 | Title h2: click to rename, full text in a tooltip, client title then the model's title | `ThreadToolbar.tsx:335-380` | Kept |
| B2 | Report toggle with a count only when items exist; its name "items you added from this chat" | `ThreadToolbar.tsx:388-410` | Kept, ghost 32 px button |
| B3 | ⋯ menu: usage line "This chat: 12.4k tokens · $0.03" / "Usage not recorded", Rename, Pin, Export ▸, Save conversation as report, Delete, View widths | `ThreadToolbar.tsx:430-540` | Kept; View hints reworded (D3) |
| B4 | History and New chat in Sheet mode; tooltips with shortcuts; `aria-keyshortcuts` | `ThreadToolbar.tsx:312-334`, `:389` | Kept |
| B5 | Focus handed back quietly after rename, swap or close (no tooltip) | `quiet-focus.ts`, `useOpenerFocus.ts` | Kept |

**C. History rail**

| # | Feature | Today | New design |
|---|---|---|---|
| C1 | Header: New chat and server-side search with snippets, match in medium weight, opening scrolls to and highlights the message | `HistoryRail.tsx:526-574`, `plain-snippet.ts` | Kept; New chat shows its shortcut as text (D12) |
| C2 | Groups Pinned, Today, Yesterday, Previous 7 days, Previous 30 days, months; labels label `role=group` lists | `HistoryRail.tsx:602-606` | Kept |
| C3 | Rows: one line, relative time, tooltip with full title and exact UTC date; name "title, state, exact date · N messages"; roving tab stop | `HistoryRail.tsx:630-705` | Kept |
| C4 | Row states: answering, needs your input, answer failed, new answer (glyphs) | `HistoryRail.tsx:672-690` | Kept |
| C5 | Row menu: Rename (inline, IME safe), Pin/Unpin, Open report, Export, Delete with confirmation and the report sentence | `HistoryRail.tsx:340-420`, `Chat.tsx:86-96` | Kept |
| C6 | Temporary row while a New chat's first answer is written | `HistoryRail.tsx:249` | Kept |
| C7 | Fail-closed list error with Retry; "No previous conversations"; retention footer | `HistoryRail.tsx:580-596`, `:728` | Kept |
| C8 | Icon strip: New chat, Search, Show history | `HistoryRail.tsx` `HistoryStrip` | Kept, 32 px buttons |
| C9 | Phone Sheet with the search field focused on open | `ChatWorkspace.tsx:575-595` | Kept |

**D. Start screen**

| # | Feature | Today | New design |
|---|---|---|---|
| D1 | Greeting by local time and name; hidden (still naming the section) below a 480 px lane height | `greeting.ts`, `StartScreen.tsx:817` | Kept; 24/30 in the hero, 20/26 docked |
| D2 | Catch-up line with clause buttons, else "Ask about cases, logs, metrics or this console." | `CatchUpLine.tsx`, `StartScreen.tsx:93` | Kept; centred in the hero |
| D3 | 3 or 4 cards; 1, 2 or 4 columns by measured width | `StartScreen.tsx:1-30` | Hero: 2 x 2 (4 cards) from 560 px; docked: 1 x 3 (D7, D22). The 4-column row is removed (3.3) |
| D4 | Card: family icon, question, reason with an urgency dot; Hide for a day (24 px X, Delete/Backspace), Undo toast 10 s, Ctrl+Z | `StarterCard.tsx`, `StartScreen.tsx:30-60` | Kept; restyled (6.4) |
| D5 | Slot replacement, a fresh result held under pointer or focus, never shorter within one result | `StartScreen.tsx:40-60` | Kept |
| D6 | Skeletons after 600 ms at the measured height; "Couldn't load suggestions." with Retry | `StartScreen.tsx:172`, `:428-435` | Kept; slots reserved from the first frame (D8) |
| D7 | Suggestions off: greeting, capability line, pills, no request | `ChatWorkspace.tsx:140-160` | Kept |
| D8 | Category pills open the prompt library filtered; hidden when nothing allowed | `CategoryPills.tsx` | Kept; centred in the hero |
| D9 | Card actions: send (`origin: starter`), Continue (select), saved prompt (Use) | `ChatWorkspace.tsx` `activateStarter` | Kept |
| D10 | Thread catch-up line above the composer after 30 minutes; Hide this summary | `ThreadCatchUp.tsx` | Kept, above the docked composer |
| D11 | Hide toast placed 20 px under the toolbar, centred on the lane | `StartScreen.tsx` `hideToastStyle` | Kept, centred on the axis |
| D12 | (new) Trust line | none | D16 |

**E. Composer**

| # | Feature | Today | New design |
|---|---|---|---|
| E1 | Auto-growing textarea to 240 px | `Composer.tsx:176`, `useAutoGrow.ts` | Kept |
| E2 | Placeholders "Ask about cases, logs, metrics or this console", "Ask a question" (narrow), "Ask about this case" | `Composer.tsx:143-160` | Kept |
| E3 | Enter sends, Shift+Enter newline, IME safe; ↑ edits the last question; Esc closes the top layer then stops; Shift+Esc focuses | `Composer.tsx`, `useChatShortcuts.ts` | Kept |
| E4 | Read-only chip (access popover), Scope chip (source · range, popover with presets, How ranges work), `@` scope chips | `AccessPopover.tsx`, `ScopeControls.tsx` | Kept; hairline chips |
| E5 | Token meter and context ring, hidden at rest; meter card | `TokenMeter.tsx`, `BudgetRing.tsx` | Kept |
| E6 | Options ⋯: Model, Type out answers, the two suggestion switches, Prompts, Keyboard shortcuts | `ComposerOptions.tsx` | Kept |
| E7 | Send becomes Stop | `Composer.tsx` | Kept; circular 32 px (D10) |
| E8 | Hint "/ commands · @ scope" while focused and empty | `Composer.tsx:151`, `:255` | Kept |
| E9 | `/` and `@` menus | `ComposerMenu.tsx`, `commands.ts` | Kept |
| E10 | Prompt library, saved prompts, placeholders, promptbooks with "Step 2 of 3" and Stop | `PromptLibrary.tsx`, `SavedPrompts.tsx`, `PromptRunner.tsx` | Kept |
| E11 | Narrow composer merges chips, lock icon only, model chip icon only | `Composer.tsx:8-14` | Kept |
| E12 | Budget alert above the composer | `BudgetAlert.tsx` | Kept |
| E13 | A blocked Enter announces its reason | `Composer.tsx` | Kept; also the offline reason (D23) |

**F. Transcript and scrolling**

| # | Feature | Today | New design |
|---|---|---|---|
| F1 | `role=log`, `aria-live=off`, `aria-busy` while running; announcements through the shell announcer | `Transcript.tsx:838-846`, `useTurnAnnouncer.ts` | Kept |
| F2 | Send anchors the user turn at the top with a 48 px peek; follows while within 72 px of the bottom | `Transcript.tsx:73`, `:796` | Kept |
| F3 | Jump to latest pill, mask band, guard band, bottom padding equal to the pill zone | `Transcript.tsx:71-110`, `:899-925` | Kept; restyled (6.5) |
| F4 | Show earlier messages (newest 100, then 50), Start of the conversation, errors with Retry | `Transcript.tsx:260-340`, `useEarlierMessages.ts` | Kept |
| F5 | Deep link select, scroll and highlight 2 s; "This conversation is no longer available…" | `ChatWorkspace.tsx:76-77`, `Chat.tsx:64-77` | Kept |
| F6 | `content-visibility: auto` for older exchanges | `Transcript.tsx:858` | Kept |
| F7 | Focus never jumps; a replaced control hands focus to the composer | `Transcript.tsx`, `Message.tsx` | Kept |
| F8 | Restoring loader, restore failure with Retry and Start new chat; retention note | `ChatWorkspace.tsx:436-468` | Kept; restore reveal (D8) |

**G. The question (user turn)**

| # | Feature | Today | New design |
|---|---|---|---|
| G1 | Right-aligned muted bubble, at most 36rem, display form of the prompt | `UserTurn.tsx:69-72` | On the column's right edge, at most 80% of it (6.5) |
| G2 | Hover actions (Save prompt for the analyst's own words) | `UserTurn.tsx:58-66` | Kept |
| G3 | Highlight ring for a deep link | `UserTurn.tsx:72` | Kept |

**H. The answer (assistant turn)**

| # | Feature | Today | New design |
|---|---|---|---|
| H1 | "Product help" label | `Message.tsx:666-671` | Moved into the process line as its "what" (6.6) |
| H2 | Failure notice "Connection lost" / "The assistant could not answer", Retry same request / Ask again | `Message.tsx:673-686` | Kept; Callout look (D15) |
| H3 | Notice callout (partial, denied, timeout, provider, breaker, cancelled, unsupported, limited, stopped-repeating, budget) with Retry when retryable; "Stopped. The saved version appears after refresh." | `Message.tsx:688-700`, `notice-copy.ts` | Kept; Callout look |
| H4 | "Earlier messages were summarised" note | `Message.tsx:702-711` | Kept, quiet line under the process line |
| H5 | Live run log header "Working · 3 lookups", tokens and cost; "Reading your question…", "Choosing lookups…" | `RunLog.tsx:438-439`, `:516-578` | Becomes the process line (D5) |
| H6 | Run log rows: status icon (word for Failed, Timed out, Denied, Skipped, Stopped), label, duration, product-word chips ("3 sources" disclosure), summary, rows, basis, coverage, progress, query disclosure, Inspect, notes (continued, summarised, reused, wrapped up, waiting) | `RunLog.tsx:89-420` | Kept; timeline look (6.7) |
| H7 | Block placeholders (KPI 112 px, chart 280 px, 32 px per table row) | `Message.tsx:341-390` | Kept heights; panel look |
| H8 | Contents row and Jump to end for long answers | `AnswerContents.tsx` | Kept |
| H9 | `/compact` command note ("No model call · $0") | `CommandNote.tsx` | Kept; no process line, no actions |
| H10 | Prose: fixed AST, defanged URLs, citation markers, untrusted text as text | `ChatMarkdown.tsx` | Kept; 16/26 |
| H11 | Clarify card: up to four options, Something else…, "Needs input", then "Asked: …" | `ClarifyCard.tsx` | Kept; on the panel surface |
| H12 | Answer blocks | `Message.tsx:760-783` | Kept; panel frame (D6) |
| H13 | Meta row: lead "4 lookups · 6.2 s" / "Answered in 1.1 s"; cost opening the usage card; Sources n; In report chip; Copy; rating; ⋯ (Add answer to report, Add to case…, Ask again); latest always visible, older on hover or focus by opacity; under 30rem the ⋯ also holds Copy, Usage, Sources | `MetaRow.tsx`, `Message.tsx:787-806` | The lead moves to the process line; the rest is the action row, unchanged (6.8) |
| H14 | Feedback panel: Wrong, Incomplete, Slow, Other, comment, "never used to train a model"; Add details | `AnswerFeedback.tsx` | Kept |
| H15 | Sources disclosure: Help Center citations, case citations, ATT&CK, knowledge excerpts, console links | `SourcesDisclosure.tsx` | Kept |
| H16 | "Saved to Reports: {title} · Open · Export"; Save as report on a failed save | `SavedReportLine.tsx` | Kept |
| H17 | "Trimmed to fit storage" | `Message.tsx:830-836` | Kept |
| H18 | Memory echo or proposal; Not saved with Run again to save | `MemoryLine.tsx` | Kept |
| H19 | Follow-ups: at most 3, latest answer only, back-off after five ignored (`soc.chat.followups.ignored`), the viewer's switch | `FollowUps.tsx`, `follow-up-backoff.ts` | A list (D9) |
| H20 | Zero-result chips after "Widen the search:" | `ZeroResultChips.tsx` | Kept; under the list |
| H21 | Step inspector: Step N title, status line, What was sent, Lookup (label and tool id), results, What the model saw, escapes, Explain this step, Retry step | `StepInspector.tsx` | Kept; SideSheet inspector (D14) |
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
| I10 | (new) Record-kind rendering | none | D18 |

**J. Reports**

| # | Feature | Today | New design |
|---|---|---|---|
| J1 | Report panel: title, template, "1 of 60 items", Download PDF, Export, Saved from this chat, AI summary with estimate, items with notes and the Move menu, "This report changed elsewhere" with Reload | `report/ReportPanel.tsx` | Kept; restyled (6.11) |
| J2 | Exports (PDF, Word, Excel, Markdown, HTML, CSV, JSON), defang, progress, Retry | `report/export/**`, `ExportMenu.tsx` | Kept; record-kind words (D18) |
| J3 | Reports library page | `report/ReportsLibrary.tsx`, `pages/Reports.tsx` | Unchanged |

**K. Elsewhere**

| # | Feature | Today | New design |
|---|---|---|---|
| K1 | Working indicator, tab title prefix, Answer ready toast | `chat-activity/**` | Unchanged (D21) |
| K2 | Shortcut sheet (Ctrl/⌘+/) | `shortcuts/**` | Unchanged |
| K3 | Ask about this, Ask AI chips, palette Ask AI (prefill), Ask again for an unsaved new chat, hash clearing | `pages/Chat.tsx:152-215` | Unchanged |
| K4 | Case Manager chat: compact transcript, case chips, quick actions, compact composer, case thread posting | `pages/casedetail/CaseChat.tsx`, `starters/CaseStarterChips.tsx` | Follows the shared components (D20) |
| K5 | Demo answers at $0, deterministic, "simulated" | backend `engine/demo_chat.py` | Unchanged |

### 3.3 Deliberate removals and supersessions

| Removed or replaced | Reason |
|---|---|
| The left-anchored 42rem reading column and the bubble on the lane's right edge (`lane.ts:78`, `UserTurn.tsx:52`) | D2: one centred axis |
| The 4-column card row from a 1,040 px stack (`StartScreen.tsx:12-14`) | The column is 46rem; four cards read as a 2 x 2 grid at that width (D7) |
| The meta row's lead "N lookups · time" (`MetaRow.tsx:57-70`) | Moved to the process line (D5); the words are unchanged |
| "The meta row follows the widest block of its answer" (`lane.ts:124-131`, `Message.tsx:404`) | The action row belongs to the answer and sits in the column; a block has its own ⋯ (D2) |
| The run log folding into the meta row when the answer starts | It collapses in place at the top (D5) |
| BlockCard's border frame and the 13 px hang | The panel frame and a 16 px hang for compact blocks (D6) |
| Round 13 D6 "nothing moves when the first question is sent" (desktop) | The hero and its glide (D7) |
| The composer's double focus frame | A single border and a soft halo (D10) |
| "An assistant turn is unboxed with no avatar" | The assistant mark, which doubles as status (D13) |
| The step inspector as a modal Sheet | SideSheet `inspector` (D14) |

### 3.4 Measured before state

Taken from the seeded Demo on `92ace0fe` (`before/`, WebP, quality 80), with `before/capture-before.mjs`:

| File | What it shows | What is wrong with it |
|---|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | New chat, 1440 x 900 | Rows 100 to 480 of the conversation are empty; the composer is focused at rest with a double blue frame; the rail's empty state and its 40% wash read as unfinished |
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
| `UserPrefs.misc.chat_lane_width` and `localStorage soc.chat.lane` | `comfortable`, `wide`, `full` (absent = `full`) | Same values, new caps: 46rem, 72rem, the lane (D3). An unknown value is read as the default (`lane.ts:204-205`). |
| `UserPrefs.misc.chat_suggest_start`, `chat_suggest_follow_ups` | booleans, absent = on | Unchanged |
| `soc.chat.rail`, `soc.chat.report`, `soc.chat.stream`, `soc.chat.followups.ignored` | as today | Unchanged |

Every storage access stays guarded (try/catch); nothing new is stored.

### 4.3 Models and `webui/src/lib` types

CHATUI adds no field to `backend/app/models.py` or `webui/src/lib/types.ts`. It consumes, once
merged:

- LOGS: `record_kind` on log rows (`types-logs.ts`), a `kind` column (key `"kind"`, values `alert`,
  `event`, `undeclared`) in chat log tables, a `record_kind` input on `search_logs` and `log_stats`
  (shown as a run log chip), and `recordKindWord(kind)` in `webui/src/lib/record-kind.ts` (LOGS SPEC
  4.8, 6.3).
- HUNT: the `daily_review` starter (a `ChatStarter` like any other) and the promptbooks module
  `webui/src/lib/hunt-prompts.ts` (HUNT SPEC 4.10.4).

Both render nothing when absent (a column without known kind values renders as text, an unknown
starter id gets the neutral glyph, `starter-icons.ts:1-8`).

### 4.4 Routes, audit, storage, SSE

No new or changed route; the page calls exactly the routes it calls today (`chat-api.ts`). No audit
action. No KV namespace, index, table or mapping. No SSE topic or frame; the page keeps one
multiplexed EventSource (Round 16) and the `chat.turn` / `chat.read` frames.

### 4.5 Demo behaviour

Unchanged: the Demo answers every starter, chip and question at $0 with "simulated" money figures.
The after screenshots are taken from the seeded Demo. The hero greets the Demo user like any other.

### 4.6 When a dependency is unavailable

| Dependency | Today | New design |
|---|---|---|
| `/api/chat/context` fails with nothing cached | Empty state and access popover say so with Retry | Same; the hero shows every category pill (the library gates its own prompts) |
| `/api/chat/starters` fails | "Couldn't load suggestions." with Retry | Same, in the hero's card area; the composer above it is unaffected |
| Conversation list fails | Fail-closed error with Retry in the rail | Same |
| Thread restore fails | Callout with Retry and Start new chat | Same; the reveal gate never hides an error (it applies to a transcript only) |
| The blocks chunk fails to load | The per-block boundary (`BlockBoundary.tsx`) | Same; the reveal gate releases after 300 ms whatever the chunk does |
| The network goes away | A running turn ends "Connection lost" and re-attaches | Same, plus the offline line and a blocked Send (D23) |
| LOGS's or HUNT's fields not merged | n/a | Slots render nothing (4.3) |

---

## 5. Behaviour in detail

### 5.1 The start layout

1. `ChatWorkspace` decides `startLayout` whenever the transcript has no turns, no `replace` and no
   restore in progress: `hero` when the conversation zone is at least 560 px wide and its height
   (the frame height minus the toolbar) is at least 600 px, else `docked`. Case-scoped chat is never
   `hero`.
2. Geometry is read synchronously in a `useLayoutEffect` of `useChatGeometry` (the frame's
   `getBoundingClientRect()`) before the first paint, then by the existing ResizeObserver
   (`useChatGeometry.ts:147-199`). The hook gains `frameHeight` and `conversationHeight`.
3. `hero`: the conversation section renders, in DOM order, `toolbar`, `StartHead` (mark, greeting,
   catch-up or capability line), the dock (budget alert, offline line, composer), `StartBody` (card
   grid, pills, retry row) and the trust line. The transcript lane is not rendered. The section
   scrolls (`overflow-y: auto`) only if its content is taller than it, which the 600 px threshold
   makes rare.
4. `docked`: as today: the transcript lane renders the start stack bottom-anchored
   (`Transcript.tsx:826`, `:894`), the dock below it, and the trust line under the composer.
5. Visual order equals DOM order in both layouts (WCAG 1.3.2, 2.4.3).
6. When the first question is sent (the engine gains its first item), the layout becomes the
   conversation layout: `StartHead`, `StartBody` and the trust line unmount, the transcript lane
   mounts, and the dock, the SAME element under the SAME parent, moves to the foot. `useDockGlide`
   records the dock's top in a layout effect before the change and after it, sets
   `transform: translateY(previous - next)` with no transition, forces a style read, then transitions
   `transform` to `none` over `var(--motion-pane)` on `var(--motion-ease-spring)`. Under
   `prefers-reduced-motion: reduce` it does nothing. Focus stays in the textarea throughout (the
   node never remounts). New chat from a conversation runs the glide in the other direction.
7. The start stack's own rules (slots, Hide for a day, Undo, held results, skeletons, roving focus,
   pills) are unchanged; `StartScreen` is split into `StartHead` and `StartBody` that share its state
   through the existing `useChatStarters` controller the host already owns
   (`ChatWorkspace.tsx:134-160`).

### 5.2 Layout stability (D8)

- Hero composer top = toolbar + `clamp(1.5rem, calc(28cqh - 6rem), 14rem)` + the head's fixed height
  (desktop 9rem: mark 44 px, 16 px, greeting 30 px, 6 px, line reserved for two lines of 22 px;
  content bottom-aligned). Nothing that loads later changes it.
- `StartBody` reserves the card grid at its measured height from the first frame (the skeletons are
  laid out invisible, as today, and shown after 600 ms if the read has not landed).
- Restore reveal: when a conversation's saved transcript is applied (`conv.restoring` turns false
  with items for `activeId`), `Transcript` sets `data-revealing` on its content (`visibility: hidden`),
  scrolls to the end (or to the deep-linked message), and clears the flag when the AnswerBlocks chunk
  promise has settled, or after 300 ms, whichever is first; the clearing is one class change, no
  transition. The rail, toolbar and composer stay visible and interactive throughout. Screen readers
  hear nothing new (the log is `aria-live=off`).
- `ChatWorkspace` preloads `import('../blocks/AnswerBlocks')` on mount through
  `requestIdleCallback` (fallback `setTimeout(…, 200)`), so the gate usually opens at once.
- Block placeholders keep today's heights (`Message.tsx:341-374`); the panel frame adds the same
  padding to the placeholder and the block, so a resolved block lands on its placeholder's box.

### 5.3 The running turn

- The process line renders from the first stream event at the place the settled line will take. Its
  label follows today's live header words: "Reading your question…", then "Choosing lookups…", then
  "Working · N lookups" (`RunLog.tsx:438-439`, `:516-578`); the right side shows the running tokens
  and cost ("1.2k tokens · $0.002", muted, tabular), dropping under the label on a narrow column
  (today's wrapping rule).
- The run log is expanded under the process line while the turn runs, as today; the turn's prose,
  when it starts, appears under the log, and the log collapses (the `grid-rows` transition; none under
  reduced motion). The analyst's own toggle wins for the rest of the turn.
- Rejoin (D24): a re-attached turn renders its done steps at once and continues.
- Stop: today's paths and copy; the process line's mark becomes a muted `Square` glyph and its label
  "Stopped" with the time.

### 5.4 The settled turn

- The process line's "what" is built in code from the turn's step labels: the first two distinct
  labels in run order, the second lowercased at its first letter, joined by ", ", then " and N more"
  ("Investigated an entity, searched logs", "Counted cases, searched logs and 2 more"). A turn with no
  lookup has no "what" ("Answered in 1.1 s" alone). A product-help turn reads "Product help". A
  failed, stopped or partial turn shows its outcome word first, as the meta lead does today
  (`MetaRow.tsx:57-70`). The "what" may truncate with an ellipsis and its full text in the button's
  accessible name; the figures never truncate.
- The process line is a disclosure (`button`, `aria-expanded`, `aria-controls` the run log) when the
  turn has steps; otherwise plain text.
- The run log, collapsed, is kept mounted (`hidden`) as today so Inspect and its ids are stable.

### 5.5 Performance and caching

- No new request. The starters' 60 s cache and two-minute refresh, the context cache, the
  conversation list refresh and every SSE path are unchanged.
- Rendering: `Message` stays memoised (`Message.tsx:896`); the process line and the action row take
  only primitive props; follow-ups render only on the latest turn.
- The chat route chunks and the blocks chunk have size budgets (9.4); the entry chunk is unchanged.

### 5.6 Failure modes and restart

- Every failure keeps today's notice and recovery. The reveal gate cannot strand a blank transcript
  (300 ms ceiling). The glide never blocks input (the textarea accepts typing during it).
- A reload restores the newest conversation (or the deep link) through the existing paths; a running
  turn re-attaches (D24). Nothing CHATUI adds is persisted.

---

## 6. Console design

The mockup (`mockup/chat-mockup.html`, screenshots `mockup/01` to `mockup/13`) shows every element
below in both themes. Sizes are CSS pixels at 100% zoom; classes are the Tailwind classes the
Console's config defines (`webui/tailwind.config.js:127-139` for the type scale).

### 6.1 Geometry

| Element | Value |
|---|---|
| Frame | Unchanged: bleeds the shell inset, `h-[calc(100dvh-3.5rem)]`, `overflow-clip` |
| History rail | 264 px + 1 px hairline; strip 48 px + 1 px; Sheet `max-w-[20rem]` (unchanged thresholds) |
| Conversation section | `@container [container-type:size]` (unnamed, so today's `@[40rem]:` and `@[30rem]/meta` queries keep resolving; `cqh` units become available), flex column |
| Toolbar | `h-12` (48 px), `pl-5 pr-3` |
| Lane | Three tracks (unchanged list, `lane.ts:35`): gutter `clamp(1rem, 2.5cqi, 2.5rem)`, the data lane `minmax(0, var(--chat-lane-max))`, gutter |
| `--chat-lane-max` | Comfortable 46rem, Wide 72rem, Full width 100% (D3) |
| `--chat-col` | 46rem (736 px). The column class: `col-start-2 col-end-3 w-full min-w-0 max-w-[var(--chat-col,100%)] justify-self-center` (the compact embed sets no variable, so its column is its whole width) |
| `--chat-prose` | 40rem (640 px). Prose: `max-w-[var(--chat-prose,100%)]` |
| Wide block | `col-start-2 col-end-3 w-full min-w-0` (the whole data lane) |
| Compact framed block | In the column; from a 40rem conversation `-mx-4` (hangs by its 16 px padding) |
| Exchange rhythm | 40 px between exchanges; question to answer 24 px; process line to prose 12 px; prose to first block 16 px; block to block 12 px; last block to action row 12 px; action row to follow-ups 20 px |
| Dock | `pt-1 pb-4` (phone `pb-[max(0.75rem,env(safe-area-inset-bottom))]`), the composer in the column |
| Hero top | `clamp(1.5rem, calc(28cqh - 6rem), 14rem)` above a 9rem head (D8) |

Reference widths (the conversation zone, rail docked, report closed): 1280 with nav 240 is 775 px
(column 736, data lane 736); 1440 with nav 240 is 935 px (column 736, data lane 888); 1440 with nav 64
is 1111 px (column 736, data lane 1055); 1920 with nav 64 and the rail as a strip is 1807 px (column
736, data lane 1727 at Full width, 1152 at Wide); 390 x 844 is 390 px (column 358).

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
| Answer prose | `text-lg leading-relaxed` | 16/26; prose headings 16/24 600 (level 1) and 15/22 600 (level 2); inline code `font-mono text-sm` on `bg-muted` |
| Block title | `text-base font-semibold` | 14/20 |
| Block caption, scope line | `text-xs` | 12/16, muted |
| Table header / cells | `text-xs font-medium` / `text-sm` | 12/16 muted / 13/18; numbers tabular |
| Action row | `text-xs` | 12/16, muted |
| Follow-ups label / rows | `text-xs font-medium` / `text-base` | 12/16 muted / 14/20 |
| Composer text | `text-lg` | 16/24 |
| Composer chips, hint | `text-xs font-medium` / `text-xs` | 12/16 |
| Start card question / reason | `text-base font-medium` / `text-xs` | 14/20, `text-balance` / 12/16 muted |
| Kind chip, kind tag | `text-2xs font-medium` | 11/14 (a badge, the only 11 px content) |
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
  dots, failure icons and notices. Kind chips are neutral (D18).
- Borders: `border-border` hairlines for the rail divider, start cards, follow-up separators, table
  rows and chips; `border-input` (3.27:1 light, 4.22:1 dark) for the composer and the rail's search
  field, where the edge identifies the control.
- Shadows: `shadow-elev1` on the composer only (D10); the Jump to latest pill `shadow-menu`
  (detached); overlays as their primitives. No other resting shadow.
- Radii: start cards and chips `rounded-md` (8 px) and `rounded-sm` (6 px); the composer, blocks and
  report items `rounded-xl` (14 px); the bubble `rounded-xl` with its bottom-right corner
  `rounded-br-sm`; the mark tile `rounded-md` (24 px tile) and `rounded-xl` (44 px hero tile).
- Icons: lucide only, `strokeWidth` default; 16 px in controls (`size-4`), 14 px in chips, the
  process line and the action row (`size-3.5`), 12 px in kind chips (`size-3`), 20 px in the hero
  mark (`size-5`). Decorative icons are `aria-hidden`. New uses: `Sparkles` (mark), `SquarePen` (New
  chat), `Binoculars` (`daily_review`), `Siren` and `Activity` (kind chips), `ArrowUp` (Send),
  `CornerDownRight` and `ArrowRight` (follow-ups), `Layers` (Sources).

### 6.4 The start screen

**Hero** (mockup 01, 02):

```
                 [mark 44]
            Good morning, Priya                                   text-3xl
  Since 09:12: 40 new cases (6 critical) and 1 new campaign.       text-md, clauses as buttons
  +-- composer (46rem) ----------------------------------------------+
  | Ask about cases, logs, metrics or this console                   |
  | [lock Read-only] [db All sources . Auto v]  / commands . @ scope  ... (Send) |
  +-------------------------------------------------------------------+
  +-- card --------------------------+ +-- card --------------------------+
  | [icon] Which of the 40 cases ... | | [icon] Why does CASE-000043 ...  |
  |        * 6 critical              | |        * Waiting for review ...  |
  +----------------------------------+ +----------------------------------+
  +-- card --+ +-- card --+            (2 x 2, gap 8 px)
    Investigate  Hunt  Posture  Report  Learn the app  All prompts   (centred)

          Read-only. Answers can be wrong: check the evidence.      (foot, 16 px from bottom)
```

- Mark: 44 px `rounded-xl bg-primary/10 text-primary`, `Sparkles` 20 px; greeting `mt-4`; line `mt-1.5`;
  composer `mt-7`; cards `mt-3`; pills `mt-4`.
- Card: a `button`, `rounded-md border border-border bg-card px-3.5 py-3 min-h-20`, family icon 16 px
  muted at the top left, question `text-base font-medium text-balance`, reason `text-xs` muted after
  a 6 px urgency dot (`bg-critical` or `bg-warning`, `aria-hidden`); hover `bg-hover`, pressed
  `bg-accent`, the shared `focusRing`; under `prefers-contrast: more` `border-border-strong`; forced
  colours `CanvasText`. Hide for a day: unchanged (24 px X, opacity on hover and focus, always on touch
  screens).
- Pills: unchanged component, `rounded-full` 28 px ghost pills (`h-7 px-2.5 text-xs font-medium
  text-muted-foreground hover:bg-hover hover:text-foreground`), centred as one wrapping row.
- The head, the composer and the grid share the column (46rem).

**Docked** (phone, short screens; mockup 05, 06): today's bottom-anchored stack with the mark 36 px,
the greeting `text-2xl`, the line `text-base`, one column of three cards, the pill row scrolling
sideways, the composer docked, the trust line 10 px under it.

### 6.5 The question and the transcript chrome

- Bubble: on the column's right edge (`justify-self-end` inside the column), at most 80% of the
  column, `rounded-xl rounded-br-sm bg-secondary px-4 py-2.5 text-md`; hover actions unchanged, left
  of the bubble.
- Jump to latest: a 32 px pill, `rounded-full bg-card border border-border shadow-menu px-3 text-xs
  font-medium`, `ArrowDown` 14 px, centred on the column, 12 px above the dock; the mask band and the
  guard band as today.
- Show earlier messages / Start of the conversation: unchanged copy, `text-xs` muted, centred on the
  column.
- The scroll lane's bottom fades over 28 px into `--background` above the dock whenever content is
  hidden below (the existing mask, `Transcript.tsx:102-110`).

### 6.6 The answer anatomy

```
[mark] Investigated an entity, searched logs   2 lookups . 1.4 s  (chevron)   process line (24 px)
  | run log (collapsed; expanded while running)
[notice callout, when there is one]
[quiet lines: summarised note]
Prose, 16/26, at most 40rem ...
[compact block, in the column, hanging 16 px]   or   [wide block, the data lane]
[Sources 3 . $0.004 . simulated]          [In report] [Copy] [up] [down] [...]   action row (28 px)
[feedback panel / sources list / saved report line / memory line, when open or present]
Follow-ups
  (corner) Which of today's 40 cases are still open, and who has them?      (arrow on hover)
  (corner) Compare this with the previous 7 days
  (corner) Break this down by rule instead
Widen the search:  [Without the source IP filter] [All sources]
```

Order in the DOM and on screen: process line, run log, failure or notice callout, compacted note,
contents row, command note, prose, clarify card, blocks, end marker, action row and its lines,
follow-ups and zero-result chips, then the inspector and dialog portals. The hidden h3 "Assistant"
stays first.

- The mark tile: 24 px, `rounded-md bg-primary/10 text-primary`, `Sparkles` 14 px; running: the
  `LoadingGlyph` (small) in the tile; stopped: `Square` muted; failed: `TriangleAlert` in
  `text-critical-text` on `bg-critical/10`.
- Process line: `flex min-h-6 items-center gap-2.5 text-sm text-muted-foreground`; the "what" in
  `text-foreground font-medium truncate`; the figures `tabular-nums whitespace-nowrap`; the chevron
  `ChevronDown` 14 px rotating 180 degrees when open (`motion-safe` transition); the running totals
  `ms-auto`.

### 6.7 The run log

A timeline under the process line: a 1 px `border-border` line at the mark's centre (x = 12 px),
each step a row indented 32 px with its 22 px status circle on the line (`bg-background`, the icon 14
px): done a muted `Check` with sr-only "Done"; running the small `LoadingGlyph`; Failed, Timed out,
Denied, Skipped, Stopped their icon in the status colour and the word written. Row content as today
(`RunLog.tsx:346-420`): the label `text-sm font-medium`, the duration `text-xs` muted tabular,
Inspect at the row's end (`text-xs`, `ScanSearch` 13 px, ghost), chips below (`h-5 rounded-sm bg-muted
px-1.5 text-2xs`, the name muted and the value foreground; no border), the summary `text-xs` muted,
the progress line, the query disclosure (`text-2xs`, untrusted code block on `bg-surface-sunken`).
Model waits ("Thinking", "Writing the answer") are rows in muted text. Notes (continued, summarised,
reused, wrapped up, waiting) keep their quiet rows. Vertical rhythm 14 px between rows.

### 6.8 The action row

Unchanged content and rules (`MetaRow.tsx`) without the lead: left, `Layers` 14 px "Sources n" (a
disclosure), a 3 px dot, the cost (the usage card trigger, "$0.004 · simulated" in Demo); right, the
"In report" chip (`text-primary font-medium`, `Check` 14 px), Copy, the rating pair, ⋯. Buttons 28 px
ghost, icons 15 px muted, `hover:bg-hover`. Latest turn: always visible; older: revealed on hover or
focus-within by opacity. Below a 30rem row: the existing narrow rule.

### 6.9 Blocks

- Frame: `.surface-panel` (`rounded-xl`, tinted), `px-4 pt-3.5 pb-4`; header row: title, the kind tag
  (D18, after the title), the hover Add to report (28 px) and ⋯ (28 px) at the end; caption under the
  title. Bare blocks (`markdown`, `callout`) and the shared scope line have no frame (unchanged).
- Inside: tables use hairline rows and no outer border; charts use dashed `--border` grid lines and
  11 px axis text; a `kpi_group` draws tiles divided by hairlines (no inner frame, as today inside a
  framed host); an entity shows its value in a `font-mono` chip on `bg-background/70`, its kind tag,
  its facts as a two-column list, its counts as a KPI row; a query shows its code on
  `bg-surface-sunken`; a Brief nests its sections with no inner frames and `text-md font-semibold`
  section headings.
- Kind chip (D18): `inline-flex h-5 items-center gap-1 rounded-sm border border-border
  bg-background/60 px-1.5 text-2xs font-medium`, icon 12 px muted.
- Kind tag on a title row: `h-5 rounded-sm bg-background/70 px-1.5 text-2xs font-medium
  text-muted-foreground`, words "Alerts", "Event logs", "Alerts and event logs" or "Undeclared
  records", shown only when LOGS sets the block's kinds; otherwise absent.
- Expand opens the block in a `SideSheet` `task` at `wide` (unchanged behaviour).

### 6.10 The composer

```
+----------------------------------------------------------------+  rounded-xl, border-input, bg-card, shadow-elev1
| Ask about cases, logs, metrics or this console                 |  textarea text-lg, pt-3 px-4 pb-1, min-h 40
| [lock Read-only] [db All sources . Auto v]  / commands . @ scope  ...  (Send) |  control row pt-1 pb-2 px-2, h 44
+----------------------------------------------------------------+
```

- Focus: `has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-[3px]
  has-[textarea:focus-visible]:ring-ring/15`. Contrast: the `border-ring` edge against `bg-card` is at
  least 3:1 in both themes (measured by the existing composer focus test, updated).
- Chips: `h-7 rounded-md border border-border px-2 text-xs font-medium text-secondary-foreground`,
  icon 13 px muted (`composer/chip.ts`).
- Send: `size-8 rounded-full bg-primary text-primary-foreground`, `ArrowUp` 16 px; disabled (empty
  draft or a block reason) `bg-muted text-muted-foreground` (the neutral disabled primary); Stop
  `bg-foreground text-background` with a 10 px square.
- At rest at most 88 px tall (Workspace), measured (9.4).

### 6.11 The history rail, the toolbar and the report panel

- Rail header `px-3 pt-3 pb-2 space-y-2`: New chat `h-9` (36 px)
  `rounded-md border border-border bg-card px-2.5 text-base font-medium`, `SquarePen` 16 px, the
  shortcut text at the end (`text-2xs text-muted-foreground`, `aria-hidden`; the name stays "New chat"
  and `aria-keyshortcuts` stays); the collapse button `size-9` ghost. Search: `h-8 rounded-md border
  border-input/55 bg-background pl-8 text-sm`.
- Rows `min-h-8 rounded-sm px-2 text-sm`, the active row `bg-accent font-medium`, hover `bg-hover`;
  times `text-2xs tabular-nums text-muted-foreground`; groups `px-2 pt-3 pb-1.5 text-2xs font-medium
  text-muted-foreground`.
- Toolbar: `h-12 pl-5 pr-3`, title `text-base font-semibold truncate`; Report `h-8 px-2.5 text-sm
  font-medium text-muted-foreground` ghost with `FileText` 16 px and the count pill (`h-5 min-w-5
  rounded-full bg-muted px-1.5 text-2xs tabular-nums`); ⋯ `size-8`.
  The bottom hairline only while the transcript is scrolled (`useScrollEdge`).
- Report panel: `bg-surface`, a 48 px header aligned with the toolbar (the title `text-base
  font-semibold`, the template select, "1 of 60 items" `text-xs` muted, Download PDF and Export as
  ghost icon buttons with tooltips, Close), sections with `text-xs font-medium` muted labels, items as
  `.surface-panel` cards (`rounded-xl px-3 py-3`) with their note fields and ⋯ menus. Behaviour, copy
  and the split handle unchanged.

### 6.12 States and copy

| State | Where | Exact copy (new copy marked NEW) |
|---|---|---|
| New chat, suggestions loading | Hero or docked | Greeting; capability line "Ask about cases, logs, metrics or this console."; skeletons after 600 ms |
| New chat, loaded | Hero or docked | Greeting; catch-up line or capability line; cards; pills |
| Suggestions failed | Card area | "Couldn't load suggestions." **Retry** |
| Suggestions off | Hero or docked | Greeting, capability line, pills |
| Trust line | Start only | NEW "Read-only. Answers can be wrong: check the evidence." |
| Restoring | Transcript | LoadingState "Restoring conversation", "Loading the saved answers and their evidence." |
| Restore failed | Transcript | "Could not restore this conversation" with the message; **Retry**, **Start new chat** |
| Missing thread | Transcript header | "This conversation is no longer available (deleted or removed by the 50-conversation limit)." |
| Before the first lookup | Process line | "Reading your question…", then "Choosing lookups…" |
| Running | Process line | "Working · 3 lookups"; right "1.2k tokens · $0.002" |
| Waiting on the model | Run log row | "Thinking", "Writing the answer" |
| Waiting for a slot | Run log note | "Waiting for another answer to finish" |
| Streaming text | Prose | (Type out answers) the text as it is written |
| Settled | Process line | "{what}" and "4 lookups · 6.2 s", or "Answered in 1.1 s"; "Product help" for a product answer |
| Stopped (by the analyst) | Notice and process line | "Stopped"; a local stop "Stopped. The saved version appears after refresh." |
| Failed | Callout | "The assistant could not answer" / "Connection lost", the message, **Retry same request** or **Ask again** |
| Partial and other notices | Callout | `notice-copy.ts` titles and bodies, unchanged |
| Rejoined | Process line and run log | Same as Running (D24) |
| Offline | Above the composer | NEW "You're offline. Questions send when the connection is back." (Send blocked with the same sentence) |
| Budget | Above the composer | `BudgetAlert` copy, unchanged |
| Chat history empty | Rail | "No previous conversations", "A conversation appears here after its first answer." |
| Chat history failed | Rail | Today's error line with **Retry** |
| No search match | Rail | "No matching conversations", "Search looks at titles, questions, answers and chart titles." |

**Changed or new copy (D25):** the trust line (new); the offline line (new); the View hints (D3:
"Charts and tables stay in the column", "Charts and tables wider, centred", "Charts and tables fill
the space (default)"); the follow-ups' visible label "Follow-ups" (new; the group's accessible name
"Suggested follow-ups" is kept); the kind words come from LOGS. Nothing else changes.

### 6.13 Keyboard and focus

- Shortcuts unchanged (`shortcuts/shortcut-list.ts`): Enter, Shift+Enter, ↑, Esc, `/`, `@`, Shift+Esc,
  Ctrl/⌘+Shift+O, Ctrl/⌘+Shift+S, Ctrl/⌘+Shift+C, Ctrl/⌘+/, Delete or Backspace on a card, Ctrl/⌘+Z.
- Focus order (hero): skip link, shell, rail (New chat, collapse, search, the rows' one stop),
  toolbar, catch-up clauses, composer textarea, composer controls, the card grid (one stop), pills.
  Conversation: rail, toolbar, Show earlier messages, then per turn the bubble's actions, the process
  line, Inspect buttons when expanded, prose links and citations, block controls, the action row,
  follow-ups; then Jump to latest; then the dock.
- The glide never moves focus; a follow-up, starter, Retry or Ask again hands focus to the composer
  as today. The inspector returns focus to its Inspect button (SideSheet's rule).
- Focus rings: the shared `focusRing` (2 px `ring-ring`, offset 2 px), following each element's
  radius; rings are never clipped (the follow-up list and cards keep 4 px of room).

### 6.14 Phone, themes, motion, accessibility

- Phone (390 x 844, mockup 05 to 08, 13): toolbar `h-12` with History, title (wrapping to three lines
  on touch screens as today), Report, New chat, ⋯; the column is the lane (16 px gutters); blocks span
  it with `px-4` padding; tables scroll inside with their fade; the action row keeps the lead-less
  narrow rule (thumbs, ⋯); the composer 16 px text, the Scope chip merged, Send 32 px; the start
  docked (D22).
- Both themes: every colour is a token; the dark panel is lighter than the canvas and the light
  panel darker (the grouped style), so blocks read as modules in both. Screenshots in both themes at
  every review.
- Motion (D17): hover and press colours `duration-ui`; the run log disclosure `grid-rows-[0fr]` to
  `grid-rows-[1fr]` over `--motion-ui`; the placeholder to block swap an opacity cross-fade of 150 ms;
  the glide over `--motion-pane`; the mark's loading arc. Under reduced motion: no glide, no
  disclosure transition, no cross-fade, a static arc, no typewriter (existing).
- Increased contrast: start cards and the composer get `border-border-strong`; `.surface-panel` gets
  its own rule (`theme.css:1747-1760`). Forced colours: the mark tile, cards, chips, the composer and
  blocks draw `CanvasText` borders.
- axe 0 in both themes for: hero start, docked start, a settled answer with a chart and a table, a
  running turn, the report panel (split and overlay), the history Sheet, the step inspector, the
  prompt library and the offline line.

### 6.15 The mockup

`mockup/chat-mockup.html` is standalone (fonts and icons embedded, no request); its index links every
view (`?view=start|answer|running|logs&theme=light|dark&device=desktop|phone`). Rendered with
`mockup/render-mockup.mjs`:

| File | View |
|---|---|
| `01-start-desktop-light.webp`, `02-start-desktop-dark.webp` | Hero start, 1440 x 900 |
| `03-answer-desktop-light.webp`, `04-answer-desktop-dark.webp` | The same question as before/03: process line, prose, a wide chart on the panel, the action row, follow-ups |
| `05-start-phone-light.webp`, `06-start-phone-dark.webp` | Docked start, 390 x 844 |
| `07-answer-phone-light.webp`, `08-answer-phone-dark.webp` | The answer on a phone |
| `09-running-desktop-light.webp`, `10-running-desktop-dark.webp` | A running turn: the process line, the timeline, a running step, Thinking, the prose placeholder, Stop |
| `11-logs-desktop-light.webp`, `12-logs-desktop-dark.webp`, `13-logs-phone-light.webp` | The LOGS slot: an entity answer with record kinds, Alerts and Event logs counts and a Kind column |

The mockup draws an approximation of the Console shell (nav, top bar) for context; CHATUI does not
change the shell.

---

## 7. File ownership

### 7.1 Files CHATUI creates

| File | Part | What |
|---|---|---|
| `webui/src/soc/chat/workspace/StartLayout.tsx` | 1 | `StartHead`, `StartBody`, `TrustLine`; the hero composition and its fixed head |
| `webui/src/soc/chat/workspace/useDockGlide.ts` | 1 | The FLIP glide of the dock (D7), reduced-motion aware |
| `webui/src/soc/chat/workspace/useStartLayout.ts` | 1 | `hero` or `docked` from the geometry (5.1) |
| `webui/src/soc/chat/composer/OfflineLine.tsx` | 1 | The offline line and its blocked reason (D23) |
| `webui/src/soc/chat/message/ProcessLine.tsx` | 2 | The process line: the mark, the "what", the figures, the disclosure (D5) |
| `webui/src/soc/chat/message/AssistantMark.tsx` | 1 | The 24 px and 44 px mark tile, its running, stopped and failed forms (D13) |
| `webui/src/soc/chat/message/process-text.ts` | 2 | Pure: the "what" from step labels (5.4) |
| `webui/src/soc/chat/message/ActionRow.tsx` | 2 | The meta row without its lead (6.8). `MetaRow.tsx` (imported only by `Message.tsx:70`) is deleted; `metaLead()` (`MetaRow.tsx:58`) moves to `process-text.ts` with its words unchanged |
| `webui/src/soc/chat/blocks/renderers/RecordKind.tsx` | 2 | The Kind chip and the kind tag (D18), using LOGS's `recordKindWord` |
| Tests listed in 9.2 | 1, 2 | |
| `docs/research/2026-12-round20/chatui/measure-chat.mjs` | 1, extended in 2 | The measurement script (9.4) |
| `docs/research/2026-12-round20/chatui/after/` | 1, 2 | After screenshots (9.5) |
| `docs/research/2026-12-round20/chatui/AS-BUILT.md` | 2 | What shipped, measured figures, deviations from this SPEC |

### 7.2 Files CHATUI edits

- `webui/src/soc/chat/workspace/`: `ChatWorkspace.tsx` (the start layout, the size container, the
  blocks preload, the trust and offline lines, column classes), `HistoryRail.tsx` (D12),
  `ThreadToolbar.tsx` (D11, View hints), `ReportPanelHost.tsx` (6.11), `useChatGeometry.ts` (the
  synchronous first read, heights; constants unchanged), `useChatLaneWidth.ts` (none beyond the
  constants it imports).
- `webui/src/soc/chat/message/`: `lane.ts` (the column model, the new caps and hints, the hang),
  `Transcript.tsx` (the docked start only, the reveal gate, the pill), `Message.tsx` (the order, the
  process line, the action row), `UserTurn.tsx`, `RunLog.tsx` (the timeline; the header logic moves
  into `ProcessLine.tsx`), `FollowUps.tsx` (D9), `ZeroResultChips.tsx` (placement),
  `NoticeCallout.tsx` (D15), `StepInspector.tsx` (D14), `ClarifyCard.tsx`, `MemoryLine.tsx`,
  `SavedReportLine.tsx`, `SourcesDisclosure.tsx`, `AnswerContents.tsx`, `CommandNote.tsx`,
  `UsageCard.tsx` (look only).
- `webui/src/soc/chat/starters/`: `StartScreen.tsx` (split into head and body, slots reserved from
  the first frame), `StarterCard.tsx`, `CategoryPills.tsx` (centred variant), `CatchUpLine.tsx`
  (centred variant), `ThreadCatchUp.tsx` (column), `starter-icons.ts` (`daily_review`).
- `webui/src/soc/chat/composer/`: `Composer.tsx` (frame, focus, Send, the offline reason), `chip.ts`,
  `AccessPopover.tsx` (sentence case, D28), `prompt-library.ts` (the marked insertion point only,
  D19). No behaviour change in `commands.ts`, `ScopeControls.tsx`, `TokenMeter.tsx`,
  `ComposerOptions.tsx`, `PromptLibrary.tsx`, `PromptRunner.tsx`, `SavedPrompts.tsx`.
- `webui/src/soc/chat/blocks/`: `BlockCard.tsx` (the panel frame, the kind tag slot), `layout.ts`
  (classes only; the classification unchanged), `renderers/TableView.tsx` (the Kind chip),
  `renderers/EntityView.tsx`, `KpiGroupView.tsx`, `MitreView.tsx`, `SeverityBreakdownView.tsx`,
  `SimpleViews.tsx`, `TimelineView.tsx` (sentence case, D28), `labels.ts` (the `record_kind` chip
  words for the run log), `schema.ts` (only if LOGS's `kind` column needs a typed cell; otherwise
  untouched).
- `webui/src/soc/chat/report/`: `ReportPanel.tsx` (look), `export/walker.ts` and the export
  formatters that write words (record kinds, D18).
- `webui/src/soc/chat/empty/EmptyState.tsx` (the Workspace variant hands off to the host on desktop).
- `webui/src/soc/chat/ChatMarkdown.tsx` (16/26, D4).
- `webui/src/soc/__tests__/guard-allow/backlog.json`: deletes the seven `soc/chat/**` entries only
  (D28).
- Tests: the files in 9.2.
- Docs (part 2): `docs/analyst/chat.md` (the sections in 10.1), `docs/development/ui-standard.md`
  "Conversation workspaces", and the generated knowledge corpus (`backend/app/knowledge/*.json` via
  `scripts/build_app_knowledge.py`, and `npm run gen:console-map` if a console label changed).

### 7.3 Files CHATUI must NOT touch

| Owner | Files |
|---|---|
| CHATUI itself (read only, D1) | `chat/stream-events.ts`, `chat/chat-stream-events.contract.json`, `chat/ndjson.ts`, `chat/turn-runner.ts`, `chat/chat-api.ts`, `chat/useChatEngine.ts`, `chat/useChatConversations.ts`, `chat/useChatContext.ts`, `chat/useEarlierMessages.ts`, `chat/display.ts`, `chat/topic.ts`, `chat/entity-ask.ts`, `chat/ask.ts`, `chat/demo-identity.ts`, `chat/quiet-focus.ts` |
| LOGS | `backend/**` log tools and prompts, `backend/app/agents/blocks.py`, `webui/src/soc/chat/blocks/answer-blocks.contract.json` (LOGS adds the `kind` column if its contract needs it), `webui/src/lib/record-kind.ts`, `webui/src/lib/types-logs.ts`, the LOGS block of `webui/src/lib/types.ts`, `webui/src/soc/components/logs/**`, the AI investigation tab's read list in `webui/src/soc/pages/casedetail/**` |
| HUNT | the Hunts page, `webui/src/lib/hunt-prompts.ts`, the one import and spread line in `composer/prompt-library.ts` (after CHATUI), the hunt backend and its starter, `webui/src/soc/registry.tsx` (its Hunts entry) |
| HEALTH | its route, engine module and Settings section; `settings-sections-meta.ts` |
| REL | `CHANGELOG.md`, `docs/releases/**`, `docs/assets/releases/**`, `AGENTS.md`, `docs/HANDOFF.md`, `ROADMAP.md`, `docs/releases/known-limitations.md`, the What's new notes |
| Nobody this round | `webui/src/soc/chat-activity/**`, `webui/src/styles/theme.css`, `webui/src/soc/pages/casedetail/CaseChat.tsx`, `webui/src/soc/pages/Chat.tsx` (expected unchanged; a change needs a reason in AS-BUILT), `backend/app/engine/case_manager.py`, `engine/risk.py`, `engine/signatures.py` |

### 7.4 Shared files and merge order

| File | CHATUI edits | Others edit |
|---|---|---|
| `webui/src/soc/chat/composer/prompt-library.ts` | A comment marking the insertion point at the end of `STARTER_PROMPTS` (part 1) | HUNT: one import of `HUNT_PROMPTS` from `@/lib/hunt-prompts` and one spread at the marker (after CHATUI part 1) |
| `webui/src/soc/chat/starters/starter-icons.ts` | `daily_review: Binoculars` (part 1) | Nobody |
| `webui/src/soc/chat/blocks/answer-blocks.contract.json`, `blocks/schema.ts` | `schema.ts` only if a typed `kind` cell is needed (part 2) | LOGS: the contract entry (its part 1) |
| `webui/src/soc/chat/blocks/renderers/TableView.tsx`, `report/export/**` | The Kind chip and the export words (part 2) | Nobody |
| `webui/src/lib/types.ts` | Nothing | LOGS, HUNT, HEALTH: their blocks |
| `webui/src/soc/__tests__/guard-allow/backlog.json` | Deletes its seven `soc/chat/**` entries | Others delete only their own |
| `docs/analyst/chat.md` | The sections in 10.1 (part 2) | LOGS: its "alerts and event logs" sentences (LOGS SPEC section 10); HUNT: its promptbook and review sentences; REL: release cross-links. Each edits only its sections |
| `docs/development/ui-standard.md` | "Conversation workspaces" (part 2) | REL: none expected |
| `backend/app/knowledge/*.json` | Regenerated after CHATUI's doc edits | Regenerated again at integration (deterministic) |

Merge order: **CHATUI part 1** (independent of the others) can merge at any time after the Round 20
base. **LOGS part 1** (backend and the contract) and LOGS's Console helper `record-kind.ts` merge
before **CHATUI part 2** starts its D18 work; if they are late, CHATUI part 2 lands everything else
and D18 lands as a small follow-up commit before integration. **HUNT** adds its spread after CHATUI
part 1. **REL** last (docs, screenshots, release notes). This matches LOGS SPEC 7.3 ("LOGS part 1,
then HUNT, then HEALTH, then CHATUI and REL") and HUNT SPEC 7.3.

---

## 8. Build split

Both parts are coherent, testable and committable on their own; after part 1 the page already looks
new from the start screen to the composer, with today's message anatomy inside the new column.

### 8.1 Part 1: the frame, the start and the composer (about 45%)

1. The column model in `lane.ts` (D2, D3): `--chat-col`, `--chat-prose`, the new caps and hints,
   `laneWidthChoiceMatters`, the compact hang; `ChatWorkspace` sets the variables.
2. The conversation section as a size container; `useChatGeometry`'s synchronous first read and
   heights (D8a).
3. `useStartLayout`, `StartLayout.tsx` (head, body, trust line), `StartScreen` split, slots reserved
   from the first frame, `useDockGlide` (D7, D8b, D8c, D16).
4. The restore reveal gate and the blocks preload (D8d, D8e).
5. The composer restyle, chips, Send, focus halo (D10); the offline line (D23).
6. The toolbar (D11) and the history rail (D12); the assistant mark component (D13, used by the
   hero).
7. The user bubble and the Jump to latest pill on the axis (6.5).
8. `starter-icons.ts` (`daily_review`), the prompt library marker (D19).
9. Tests for all of the above (9.2, part 1), `measure-chat.mjs` with M1, M2, M3, M6, M7 and M9, the
   after screenshots of the start screen in both themes at desktop and phone sizes.

Size: about 25 source files edited or created, +2,000 / -1,300 lines; about 20 test files, +1,700
lines.

### 8.2 Part 2: the answer, the blocks, the panels and the docs (about 55%)

1. `ProcessLine`, `process-text.ts`, the new order in `Message.tsx` (D5), the run log timeline (6.7),
   `ActionRow` (6.8), `MetaRow` removed.
2. Follow-ups as a list (D9); zero-result chips under it; notices (D15); clarify card, memory, saved
   report and command lines on the column.
3. The block frame on `.surface-panel` (D6), its header, the scope line alignment, the renderers'
   sentence case (D28) and the backlog entries deleted.
4. The record-kind rendering (D18) after LOGS: the Kind chip, the kind tag, the run log chip words,
   the export words.
5. The step inspector as a SideSheet inspector (D14); the report panel restyle (6.11).
6. The Case Manager embed checked at its widths (D20) with its existing tests.
7. Tests (9.2, part 2), `measure-chat.mjs` M4, M5, M8 and the full rerun, axe, the after screenshots
   of every state in 9.5.
8. Docs (section 10), the knowledge corpus and the console map, `AS-BUILT.md`.

Size: about 40 source files, +2,400 / -1,800 lines; about 30 test files, +2,200 lines; docs about
250 lines changed.

### 8.3 Gates for each part

`npm run build` (docs and app), `npm run test:strict` (zero stderr), `npm run lint` (0 errors, 0
warnings), `npm run gates` (design gates: tokens, contrast, colour-vision, grep ratchets),
`npm run check:types`, `npm run docs:check`; `python -m pytest -q backend/tests/test_app_knowledge*`
and `scripts/build_app_knowledge.py --check` after doc edits; `bundle-first-paint` with
`REQUIRE_DIST_BUILD=1` on a stamped build; `measure-chat.mjs` against a seeded Demo on a production
build.

---

## 9. Tests

### 9.1 Acceptance list (each testable offline unless marked "measured")

| # | Acceptance |
|---|---|
| A1 | At a 935 px conversation the column is 736 px and centred (equal left and right space within 1 px); prose is at most 640 px; a wide block spans the data lane; a compact block's text starts on the prose edge (class contract in Vitest; measured in M6) |
| A2 | Comfortable, Wide and Full width cap the data lane at 46rem, 72rem and 100%; a stored value is kept; an unknown value reads as Full width; the View group shows only when the lane is wider than 46rem |
| A3 | The user bubble ends on the column's right edge; at most 80% of the column |
| A4 | Hero at a conversation of 560 x 600 px or more; docked below either threshold; never hero in a case-scoped chat or when the transcript has turns, `replace` or a restore |
| A5 | Hero DOM order: toolbar, head, dock, body, trust line; docked DOM order: toolbar, lane (stack), dock, trust line |
| A6 | The dock is the same DOM node before and after the first send (identity check); focus stays in the textarea; the glide sets and clears a transform; under reduced motion no transform is ever set |
| A7 | The hero composer's top does not move when the starters land, when the catch-up line replaces the capability line, or when the cards are taller than their skeletons (jsdom geometry stubs; measured in M1) |
| A8 | The first render already has the right layout: with a mocked `getBoundingClientRect` the first committed tree is hero (no docked frame painted first) |
| A9 | A restored transcript is `visibility: hidden` until scrolled to its end and the blocks promise settles, and never longer than 300 ms (fake timers) |
| A10 | The blocks chunk import is requested on mount through idle scheduling |
| A11 | Process line: running shows "Reading your question…", "Choosing lookups…", "Working · N lookups" and the totals; settled shows the "what" and "N lookups · time" or "Answered in …"; product help shows "Product help"; outcome words come first for stopped, failed and partial |
| A12 | The process line is the first visible element of an assistant turn in every state, and the same DOM node from running to settled (identity check) |
| A13 | `process-text.ts`: two distinct labels, the second lowercased at its first letter, "and N more", no labels gives no "what" (pure tests) |
| A14 | The run log is expanded while running and collapses when prose starts; the analyst's toggle wins for the rest of the turn; collapsed it stays mounted (`hidden`) |
| A15 | Action row: no lead; Sources, cost, In report, Copy, rating and ⋯ as today; older turns reveal on hover or focus by opacity; below 30rem the narrow rule |
| A16 | Follow-ups: a group named "Suggested follow-ups" with the visible label "Follow-ups"; at most 3 buttons; latest turn only; the back-off and the viewer's switch unchanged; zero-result chips render after the list behind "Widen the search:" even with follow-ups off |
| A17 | Notices: each kind keeps its title, body and actions; failure kinds use the error look, partial and similar the warning look, stopped and unsupported the neutral look |
| A18 | Framed blocks carry `surface-panel`; `markdown`, `callout` and the scope line do not; placeholders and blocks share the frame padding |
| A19 | Kind chip: `alert`, `event`, `undeclared` render "Alert", "Event", "Undeclared" with the right icon (none for undeclared); another value renders as text; the column absent renders nothing new |
| A20 | Run log chips: `record_kind` renders "Records: Alerts", "Records: Event logs", "Records: Undeclared"; `any` renders no chip |
| A21 | Exports: CSV, Markdown, HTML, Word, Excel and print write the kind words; JSON keeps the stored values |
| A22 | Step inspector: a `SideSheet` inspector at `wide`; non-modal from 1280 px (no scrim, the transcript interactive, Inspect on another step swaps the record), modal below; focus returns to the Inspect button |
| A23 | Composer: Send is a 32 px circle named "Send"; Stop named "Stop"; disabled Send is neutral; the focus halo class contract; at rest the Workspace composer is at most 88 px (measured in M6) |
| A24 | Offline: the `offline` event shows the line and blocks Send with its sentence in the field's description; `online` removes it; nothing is sent automatically |
| A25 | Trust line: present in hero and docked start, absent once a turn exists and in case-scoped chat |
| A26 | Toolbar 48 px; its hairline only while the transcript is scrolled under it |
| A27 | History rail: New chat's accessible name is "New chat" with its `aria-keyshortcuts`; the shortcut text is `aria-hidden`; rows, groups, states, menus and the roving stop unchanged |
| A28 | Every string in 6.12 is rendered exactly; the copy-spelling guard passes |
| A29 | `starter-icons.ts` maps `daily_review` to `Binoculars`; an unknown id gets the neutral glyph |
| A30 | The Case Manager embed: the process line first, panel-framed blocks at its width, `text-sm` prose, no hero, no trust line, its chips and quick actions unchanged |
| A31 | axe 0 (jsdom axe on start hero and docked, a settled answer with a chart and a table, a running turn, the report panel, the history Sheet, the step inspector, the offline line) in light and dark (measured in M7 on the real build too) |
| A32 | The console grammar guard passes with the seven chat backlog entries deleted and no new allowance |
| A33 | Reduced motion: no transform animation on the dock, the run log disclosure or the block swap (measured in M8) |
| A34 | The entry chunk stays within 318,986 B and contains no chat module (`bundle-first-paint`, `chat-blocks-bundle`) |
| A35 | The chat chunks stay within their budgets (measured in M9) |
| A36 | Every behaviour contract test listed in 9.2 "kept" passes unchanged |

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
`layer-edges`; `blocks/__tests__/` `schema`, `format-export`, `geometry`, `labels`, `views`,
`rebin-parity`, `series-styles`, `round12-pure`, `round14-drill`, `round14-axis`, `adversarial`,
`answer-blocks.contract`, `charts`, `case-hover`, `case-list-table`, `open-in-logs`,
`report-headings`, `round18-logq`; `message/__tests__/` `format`, `round12-pure`, `round13-pure`,
`no-continue-chip`, `round14-answer-location`; `starters/__tests__/` `greeting`, `soft-breaks`,
`useChatStarters*`, `chat-api-starters`; `report/__tests__/` every export, model, sync and windows
test; `shortcuts/__tests__/*`; `workspace/__tests__/` `useChatGeometry.announce`,
`useConversationExport`, `useConversationReport`, `useOpenerFocus`; `chat-activity/__tests__/*`;
`pages/__tests__/Chat.entity.test.tsx`; `soc/__tests__/chat-blocks-bundle.test.ts`,
`bundle-first-paint.test.ts`, `command-palette-chat.test.tsx`.

**Rewritten or updated for the new look** (each failure is classified: an intended change named by a
decision here is updated with the decision's id in the test name; anything else is a regression and
the code is fixed):

| File | Why |
|---|---|
| `message/__tests__/lane-cascade.test.ts` | The column model (D2, D3) |
| `message/__tests__/round14-meta-follows-wide.test.tsx` | Deleted: the action row is always in the column (3.3); replaced by A15 in `answer-anatomy.test.tsx` |
| `message/__tests__/Message.test.tsx`, `round12-message.test.tsx`, `round13-message.test.tsx`, `command-note.test.tsx` | The order and the process line (D5) |
| `message/__tests__/RunLog.test.tsx` | The header moves to `ProcessLine`; the timeline look |
| `message/__tests__/UserTurn.test.tsx` | The bubble classes |
| `message/__tests__/Transcript.test.tsx`, `Transcript.earlier.test.tsx` | The docked start only; the reveal gate (D8) |
| `message/__tests__/step-inspector-compact.test.tsx` | SideSheet inspector (D14) |
| `starters/__tests__/StartScreen.test.tsx`, `StartScreen.toast-place.test.tsx`, `ThreadCatchUp.test.tsx` | Head and body, the 2 x 2 grid, the centred toast |
| `composer/__tests__/Composer.test.tsx`, `ComposerOptions.test.tsx`, `AccessPopover.test.tsx` | Frame, focus halo, Send, chips, sentence case |
| `workspace/__tests__/ThreadToolbar.test.tsx`, `HistoryRail.test.tsx`, `HistoryRail.titles.test.tsx`, `ReportPanelHost.test.tsx`, `useChatGeometry.test.ts`, `useChatLaneWidth.test.tsx`, `useChatLaneWidth.provider.test.tsx` | Toolbar, rail, panel look; geometry heights; the new caps and hints |
| `blocks/__tests__/card.test.tsx`, `KpiGroupView.test.tsx`, `renderers.test.tsx`, `round12.test.tsx`, `round13.test.tsx`, `round14-drill.render.test.tsx`, `round14-entity-rules.test.tsx`, `gallery.a11y.test.tsx` | The panel frame, sentence case, the Kind chip |
| `report/__tests__/ReportPanel.test.tsx`, `report.a11y.test.tsx`, `static-blocks.test.tsx`, `print.test.tsx`, `infographic-library.test.tsx`, `export-labels.test.tsx` | The panel look; the kind words in exports |
| `chat/__tests__/ChatMarkdown.test.tsx`, `reading-numerals.test.tsx`, `round13-close-tables.test.tsx`, `round13-polish-pw4.test.tsx`, `round13-polish-review.test.tsx`, `round16-wp15g.test.tsx`, `entry-boundary.test.ts` | Prose size, geometry and polish assertions that encode the Round 13 look |
| `pages/__tests__/Chat.test.tsx`, `Chat.starters.test.tsx`, `Chat.earlier.test.tsx`, `ChatComposerDefaults.test.tsx` | The start layout and the column |
| `pages/casedetail/__tests__/CaseChat.starters.test.tsx`, `CaseChat.width.test.tsx`, `CaseChatPanel.test.tsx` | The embed's anatomy (D20); behaviour unchanged |
| `soc/__tests__/console-grammar.guard.test.ts` (via `guard-allow/backlog.json`) | D28 |

**New:**

| File | Covers |
|---|---|
| `workspace/__tests__/start-layout.test.tsx` | A4 to A8, A25 |
| `workspace/__tests__/useDockGlide.test.tsx` | A6, A33 (unit) |
| `workspace/__tests__/restore-reveal.test.tsx` | A9, A10 |
| `message/__tests__/answer-anatomy.test.tsx` | A11, A12, A14, A15 |
| `message/__tests__/process-text.test.ts` | A13 |
| `message/__tests__/follow-up-list.test.tsx` | A16 |
| `message/__tests__/notice-look.test.tsx` | A17 |
| `message/__tests__/column.test.ts` | A1 to A3 (class and variable contract) |
| `blocks/__tests__/panel-frame.test.tsx` | A18 |
| `blocks/__tests__/record-kind.test.tsx` | A19, A20 |
| `report/__tests__/export-record-kind.test.ts` | A21 |
| `message/__tests__/step-inspector-sheet.test.tsx` | A22 |
| `composer/__tests__/composer-look.test.tsx` | A23 |
| `composer/__tests__/offline.test.tsx` | A24 |
| `chat/__tests__/chat-page.a11y.test.tsx` | A31 (jsdom axe, both themes by class) |
| `chat/__tests__/chat-copy.contract.test.ts` | A28: every 6.12 string, exact |

Expected count: about 45 files touched, about 1,913 chat test cases today, a net gain of about 120
cases.

### 9.3 Behaviour contracts that must hold (regression list)

The 12 non-negotiables are not touched (no backend change). Inside the Console: #5 (one engine, two
entry points; Case turns never enter Workspace history), #9 (every server and log string is rendered
as React text only; `ChatMarkdown`'s fixed AST and defanging unchanged; no `dangerouslySetInnerHTML`,
enforced by `chat-blocks-bundle.test.ts`), idempotency keys, re-attach, Stop, the starters' event
rules, and the announcer as the only live region.

### 9.4 Measurement and budgets

`docs/research/2026-12-round20/chatui/measure-chat.mjs` (written in part 1, modelled on
`docs/research/2026-12-round19/ui/measure-smoothness.mjs`, same Playwright loading and sign-in by
options, never a credential in the file), run against a production build (`npm run build:app`,
`vite preview`) and a seeded Demo backend:

| Id | Measure | Budget (both themes; desktop 1440 x 900 and phone 390 x 844 unless noted) | Today |
|---|---|---|---|
| M1 | CLS from navigation to ready plus one second: (a) a new chat (no history), (b) `#/chat` opening the newest conversation | at most 0.02 each | 0.102 (a, Round 19); 0.26 (b, dev server indicator) |
| M2 | Route header and route ready from a settled `#/whats_new` to `#/chat` | at most 100 ms and 200 ms | 48 and 52 ms |
| M3 | Cold ready | at most 400 ms | 193 to 437 ms |
| M4 | INP: Send (Enter), open the run log, toggle Report, open a history row, open a follow-up | at most 120 ms each | not measured |
| M5 | During a Demo answer slowed to one event per 700 ms: the longest task and total blocking time | at most 150 ms and 100 ms | not measured |
| M6 | Geometry at 1280 x 560, 1440 x 900, 1920 x 1080, 390 x 844: the document never scrolls; the column, prose and data lane widths of A1; the Workspace composer at most 88 px at rest; the hero composer's top identical before and after the starters land | exact | n/a |
| M7 | axe-core on the states of 6.14, both themes | 0 violations | 0 (Round 19, today's page) |
| M8 | Reduced motion: transforms sampled each frame for 300 ms after Send, after opening the run log and after a block resolves | never non-identity | n/a |
| M9 | Chunk sizes from the Vite manifest (`build.manifest`): the closure of `src/soc/pages/Chat.tsx` minus the entry's own chunks; the blocks chunks (`AnswerBlocks` plus `BlockCard`); the entry | Chat route at most 330,000 B raw; blocks at most 128,000 B; entry at most 318,986 B | 316,606 B (Chat 71,662 plus the shared chat chunk 244,944); 125,262 B (3,631 plus 121,631); 316,576 B unstamped |

The Chat page joins the UIX budgets in the Round 19 script's page table (route header 100, route
ready 200, CLS 0.02, longest task 150, TBT 100, INP 120) once part 2 lands; REL reruns the Round 19
script for the release figures.

### 9.5 Screenshots

After each part, from the seeded Demo on a production build, saved as WebP (quality 80, at most
1,440 px wide, each under 400 KB) in `docs/research/2026-12-round20/chatui/after/`, named like the
mockup's: start (hero) desktop light and dark; start (docked) phone light and dark; a settled chart
answer desktop light and dark and phone light; a running turn desktop light and dark; an entity
answer with record kinds desktop light (part 2); the report panel open (split) light; the step
inspector beside the transcript dark (part 2); the offline line light. The pairs before/NN and
after/NN are reviewed side by side.

---

## 10. Docs

### 10.1 Help Center (`docs/analyst/chat.md`, part 2)

- "The page" (lines 19 to 39): the centred column, the toolbar, the rail look.
- "Conversation width" (40 to 65): the three widths now say how wide charts and tables may grow
  (D3); the table's descriptions.
- "Start a chat" (67 to 85): the hero on wider screens with the composer in the middle and the
  suggestions under it, the phone form, the trust line; the 2 x 2 grid.
- "Follow an answer as it runs" (363 to 435): the process line at the top of the answer, the
  timeline, where it stays when the answer lands.
- "Read an answer" (436 to 479): the new order (process line, notice, answer, blocks, the action row,
  follow-ups); "the meta row" becomes "the action row" with the lookups and time now on the process
  line.
- "Follow-ups" (489 to 515): a list under "Follow-ups".
- "Charts, tables, and other blocks" (530 to 641): blocks on panels; the Kind column and the kind tag
  (with LOGS's words).
- "Inspect a lookup" (899 to 921): the panel opens beside the conversation on wide screens.
- "Stop, retry, and ask again" (1002 to 1027): the offline line.
- "Case-scoped chat" (1385 to 1427): the same answer anatomy at the case's width.

### 10.2 Developer docs

- `docs/development/ui-standard.md` "Conversation workspaces" (1233 to 1766): rewrite the "Lane",
  "Suggestions", "Block chrome", "Turns", "Composer" and "Scrolling and announcements" paragraphs to
  this SPEC (geometry 6.1, the start 5.1 and 6.4, the anatomy 6.6 to 6.9, the composer 6.10, the
  rail and toolbar 6.11, motion 6.14), keeping every rule this SPEC keeps. The "History rail",
  "Add to report", "Answer features", "Notices", "Truth and persistence", "Case Manager chat",
  "Context failures", "Chart interactions" and "The working indicator" paragraphs change only where
  a decision here names them.
- `docs/development/design-system.md`: no change (no new shared primitive; the record-kind chip is
  chat-local; if LOGS promotes it to a shared component, LOGS records its `DESIGN_SYSTEM_CATALOG` entry).

### 10.3 API reference

`docs/reference/api.md`: no change (no route).

### 10.4 CHANGELOG lines (for REL, under 0.2.1, Changed)

- "Workspace chat is rebuilt: one centred column, a start screen with the message box in the middle
  of the page on wider screens, answers that open with one line saying what the assistant did, charts
  and tables on the same panels as the dashboards, follow-ups as a short list, and a lighter message
  box. The conversation width setting now controls how wide charts and tables may grow; Full width
  stays the default."
- "Chat shows whether log records are alerts or event logs: a Kind column in log tables, the kind on
  a block's title and the words in every export." (with LOGS)
- "Chat says when you are offline and waits for the connection before sending."
- "The lookup inspector opens beside the conversation on wide screens."

### 10.5 Known limitations (for REL, Version 0.2.1)

- The start screen's message box moves to the foot of the page when the first question is sent
  (instantly with reduced motion).
- The assistant mark is the same for every deployment; an organisation's logo is not used in answers.
- The structured hunt outcome (`ChatResponse.hunt`) has no dedicated look yet; hunts answer through
  notes, text and tables (HUNT-D12).
- The Kind chip shows only where LOGS supplies a `kind` column; answers saved before 0.2.1 show none.

### 10.6 What's new highlight (for REL)

"A calmer, sharper chat": two screenshots (the hero start and a settled answer with a chart), one in
each theme, alt texts describing the column, the process line and the panel. Body: "Chat has a new
look: one centred column, a start screen that puts the message box first, answers that open with
what the assistant did, and charts on the same panels as your dashboards. Everything you could do
before is where you expect it."

### 10.7 Screenshots for the release

From 9.5: the hero start (light), a settled answer (dark), an entity answer with record kinds
(light), the phone start (light). Taken by REL from the merged tree into
`docs/assets/releases/0.2.1/`.

---

## 11. Risks and open questions

### 11.1 Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | The glide reintroduces the movement Round 13 D6 removed | It happens only after the analyst's own Send, takes 350 ms on the spring curve, never moves under a reader, never moves focus, and is off under reduced motion; M1 and M8 measure it |
| R2 | The centred column reads as "not using the full width", the Round 12 complaint | Text never used the full width (prose was 38rem); charts and tables still do by default (D3); the 1920 screenshots with the menus collapsed show it |
| R3 | Test churn hides a behaviour regression | The kept-contract list (9.2) runs unchanged; every changed assertion names its decision; A36 |
| R4 | Charts on the tinted panel lose contrast (light series on the light panel) | The dashboards already draw the same chart kit on panels; the contrast gate (`npm run gates`) measures the panel pairs; any series below 3:1 on the panel is a fix in the chart kit's token use, not a new token |
| R5 | The non-modal inspector changes focus behaviour tests rely on | The Audit inspector is the reference (UI standard, Side sheets); A22 |
| R6 | LOGS or HUNT land late | Slots render nothing; D18 can land as a follow-up commit before integration (7.4) |
| R7 | The size container on the conversation section changes how its children size | Its size comes from the frame (definite); M6 checks the four reference sizes; the inline-size queries it already serves keep working (a size container is also an inline-size container) |
| R8 | The 300 ms reveal gate delays a large restored thread's first paint | The toolbar title, rail and composer paint at once; the gate opens as soon as the blocks chunk is ready, which the mount preload makes usual |
| R9 | The chat chunks grow | M9 budgets; no new dependency; CSS-only motion (D17) |

### 11.2 Open questions, with the recommended answer

| # | Question | Recommendation |
|---|---|---|
| Q1 | Hero on desktop and docked on phones, or one layout everywhere? | Hero from 560 x 600 px, docked below (D7, D22): the keyboard and the thumb argue for the bottom on a phone |
| Q2 | Should the default width move from Full width to Wide now that text is centred? | No. Keep Full width (Round 12's operator ask); the centred text column already gives the calm reading line |
| Q3 | Keep the trust line, and where? | Keep it, on the start screen only (D16) |
| Q4 | Sparkles as the assistant mark, or the organisation's logo? | Sparkles: it signals "AI-written" in every product studied and stays legible at 14 px; a logo mark needs a small-size asset per brand (a later branding item) |
| Q5 | Who edits `docs/analyst/chat.md` and the UI standard section? | CHATUI, in part 2, only the sections in 10.1 and 10.2; REL keeps the release documents (D27) |
| Q6 | Should follow-ups stay chips on the Case Manager embed? | The embed shows case chips before the first message and follow-ups after; both become the list form only where follow-ups render; case chips stay chips |
| Q7 | The Demo answered a cases question with an events count (3.4) | For LOGS (alerts versus events in the Demo planner); recorded here so it is not lost |
| Q8 | Should the structured hunt outcome get a renderer this round? | No (HUNT-D12); a later round can add a block after both packages settle |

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
  <out>` renders all 32 combinations as PNG; the 13 in `mockup/` were converted to WebP at quality 82.

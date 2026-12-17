# CHATUI as built (Round 20)

The chat page rebuilt in two parts on `r20/chatui`, from this folder's SPEC (with its 6.0 design
direction, 12 and 12.1), CRITIQUE and the round's binding decisions. Part 1 built the column, the
frame, the start stack, the composer, the toolbar, the rail and the inspector host; its hand-off is
`HANDOFF-part2.md`, whose deviations 1 to 11 stand and are not repeated here. Part 2 built the
answer, the blocks, the record kinds, the tests, the measurement and the docs. This file says what
shipped, where it differs from the SPEC and why, and what the measurement read.

## 1. What shipped in part 2

In the SPEC 8.2 order. Items 1 to 5 shipped whole, and so did the cuttable items 6 to 8 (item 6
with the review fix, section 8).

1. **The process line** (`message/ProcessLine.tsx`, `message/process-text.ts`). Every answer opens
   with one node that stays the same element from running to settled (5.3): the assistant mark first,
   then what the assistant did, named from the kinds of tool step that ended well ("Counted cases,
   searched logs and more"), then the figures ("6 lookups", "4.1 s") between drawn separators. The answer's order is the process line, the lead and prose, the blocks, the
   action row, the follow-ups (D5). The run log is a timeline under the mark with data tokens
   ("Records: Alerts") and draws progress only where a step reports it (6.7, D29, D39). The
   log's open state is derived while rendering (open while a fresh turn runs without answer
   text, else closed, unless the analyst toggled it, which wins for the rest of the turn), so
   the frame that first draws the answer is the frame the log closes in; set from an effect,
   the answer painted once under the open log and jumped (M1 (d) read 0.09 to 0.13). **The action row** (`message/ActionRow.tsx`)
   keeps Sources, the cost, Copy, the rating pair and the more-actions menu and swaps its two
   groups below 30rem of its own width (D40), in the DOM as well as on screen (deviation 2). `MetaRow.tsx` and `FollowUps.tsx` are
   gone.
2. **The one list** (`message/AnswerList.tsx`): follow-ups and the zero-result widening rows are one
   list of 44 px rows with hairlines (D9).
3. **Blocks on panels** (`blocks/BlockFrame.tsx`, in the route chunk): every block sits on
   `.surface-panel` with 20 px padding (16 px below 28rem of the blocks container) and one control at
   rest; one scope line on the column edge says what every block shares; the Brief has its 20/26
   title, 24 px padding and section headings, and its KPI leaves hang the Overview's strip tiles on
   the panel (D6). **Placeholders** draw the real frame, the shared scope line and the caption the
   card will show, with body heights derived from the block (`blocks/placeholder-geometry.ts`):
   chart plot, controls only where the chart offers them, legend rows measured with a canvas at the
   legend's font; the bar list or the drawn horizontal bar chart (the renderer reads the same rule
   and row constants); table header, rows (taller with a severity or verdict badge), "View all" and
   the kind view; case list rows; KPI rows from the strip's own column steps; Records by kind; and a
   cut block's "Showing top" note. A Brief reserves its sections and each leaf's own body
   (deviation 27). An entity card reserves its parts (the value chip and the seen line in the
   frame's header, then the profile row: one line a fact and the Investigate link beside the
   gauge and the count tiles, stacked below 34rem of the card, then its sections), still outside
   the equality claim because a fact can wrap. **Prose**
   reads at 16/28 on a 40rem measure; a first paragraph of 280 characters or fewer is the lead at
   18/28, latched once it is drawn (`lead.ts`, D31); headings and inline code follow D4. **Legends**
   carry severity glyphs and series totals (D36). **Table cells** draw the risk bar, entities in
   mono, and the slack column that wraps before the table scrolls (D38).
4. **Notices** take the Callout look by tone and keep their roles (D15,
   `message/NoticeCallout.tsx`); the clarify card, memory, saved report and command lines sit on the
   column.
5. **Record kind** on LOGS's contract (D18, D32 to D34), through the CHATUI adapter
   `webui/src/soc/chat/record-kind-words.ts` (section 4): the Kind cell with its glyph and word
   (`blocks/renderers/RecordKind.tsx`), the run log token, the kind view control on a table that
   holds two or more kinds (`blocks/renderers/KindView.tsx`), the phone event list below 30rem
   (`blocks/renderers/EventList.tsx`), Records by kind (`blocks/charts/KindShare.tsx`), "Rows shown",
   and the report exports. The golden fixture `blocks/__fixtures__/record-kind.golden.json` is
   written from LOGS's code by `backend/tests/test_chat_record_kind_golden.py` and read by the
   Vitest tests, so a word LOGS changes fails a test instead of drifting.
6. (cuttable) The report panel restyle (6.11), landed with the review fix (C7, X14): the header is
   one 48 px row on the toolbar's centre line (the title at 16 px, Download PDF, Export, the
   more-actions menu and Close) with the template and the item count under it, the panel sits on
   the surface with its section headings in the quiet 12 px label, the summary and each item are
   panels with a hairline between an item's head and its body, the note field no longer resizes,
   and the "Added to report" notice goes as soon as the panel opens.
7. (cuttable) The D28 sentence-case sweep across the chat blocks, with the seven `soc/chat/**`
   entries deleted from `guard-allow/backlog.json`.
8. (cuttable) The chat contrast pairs of 6.3 in `webui/scripts/gate-contrast.mjs`, both themes (the
   gate reads 290 axes).
9. **The Case Manager embed** follows at its own 42rem start-aligned measure (D20):
   `pages/casedetail/**` is unchanged, and its three test files (`CaseChat.width`,
   `CaseChat.starters`, `CaseChatPanel`) pass unchanged.
10. **Tests** of 9.2 part 2 (section 6); `measure-chat.mjs` gains M4, M5, M8 and M10, the one-edge
    checks of M6 for the mark, the blocks, the action row and the follow-ups label, the phone
    conversation in M6, and the 12-column fan-out check (R15).
11. **Docs**: the Help Center page `docs/analyst/chat.md`; `docs/development/ui-standard.md` (the
    column, the start layouts, the answer anatomy, block chrome, notices, the composer);
    `docs/development/design-system.md` (the `beside` side sheet); chat-revamp SPEC amendment A75 and
    BLOCKS amendment 41; the knowledge corpus (1,319 chunks) and the console map (no change).

## 2. Deviations from the SPEC, with reasons

1. **One more-actions trigger.** 6.8 keeps the hooks `answer-more-actions` (wide) and
   `answer-more-actions-narrow`. With one DOM order (D40) there is one trigger, so only
   `answer-more-actions` remains; the embed's tests read `meta-row`, `usage-trigger` and
   `answer-more-actions`, all kept.
2. **The narrow order is a DOM order, by measured width** (review C1, which replaces the reversed
   row of part 2). The action row measures its own width (`getBoundingClientRect` and a
   `ResizeObserver` in `ActionRow.tsx`, not the shared `useElementWidth`, which a test's mocked
   observer without entries breaks); below 480 px it renders the actions group first, then the
   cost, then the provenance group, so the keyboard meets them in the order they are seen (WCAG
   2.4.3, C27), and `data-row-order` says which. Before the first measurement the row keeps the
   `@container/meta` reversed row so the first frame is already right. The kind view keeps its
   container query (`@container/kindview`), where the order does not change.
3. **No `grid-rows` transition on the run log.** The timeline opens and closes with `hidden`, so a
   closed timeline is out of the tab order and the accessibility tree at once, with no timed
   visibility switch to keep in step with a height animation; the steps keep their node identity and
   the chevron still turns (not under reduced motion).
4. **The frame's padding steps at 28rem of the blocks container**, not at a 30rem conversation: the
   blocks container is what the panel sits in, and in the Case Manager embed and the report split
   the two widths differ.
5. **The adapter accepts LOGS part 1's raw labels.** `recordKindOf` reads a stored value ("alert")
   or a cell word ("Alert"), and `isRecordKindDimension` accepts the `record_kind` dimension LOGS
   part 1 still sends without a `_GROUP_DIMENSIONS` entry. Both go when `record-kind.ts` lands
   (section 4).
6. **`message/__tests__/round13-pure.test.ts`**: its placeholder block pinned the Round 13 fixed
   heights, which 5.2 replaces with derived ones; that block was rewritten (the rest is unchanged).
7. **`RunLogHeader` stays** as a thin wrapper over the process line's disclosure, so the Round 12
   and 13 run log tests keep reading it.
8. **Two lazy chunks.** The Add to case dialog loads on its first use, which keeps the Chat route
   inside 330,000 B with room for HUNT's promptbooks; the chart image drawing
   (`blocks/charts/export-image.ts` with `export-svg.ts`) loads on the first Download PNG or SVG,
   which brings the blocks chunks from 132,670 B (over 131,000 B) to 118,188 B. A failed load reads
   "Could not create the image", as a failed drawing did.
9. **The Brief's Contents start closed** and open on request, and the Brief's KPI leaves draw the
   strip tiles hung on the panel on screen; print, the static report and an expanded leaf keep the
   framed tiles. Framed tiles inside a framed panel read as boxes in boxes.
10. **`webui/src/soc/components/__tests__/KpiStrip.test.tsx`** (outside the chat package) is edited:
    it pinned `chrome="framed"` for the chat's KPI group, which D6 changes to `chrome="strip"`. The
    comparison and infographic views keep `framed`, as the test still says.
11. **M8 counts animations, not switches.** 9.4 reads "never non-identity"; the script counts an
    element as moving when its transform changes more than once in the window (an animation
    passes through in-between values) and lists a single change, such as a chevron drawn turned
    when the log opens, as "switched". Reduced motion asks for no movement, not for no state.
12. **M6's fan-out table is filled to 12 columns.** The golden entity table leaves three columns
    blank in every row, and the table hides an all-blank column (as it always has), so the
    measured copy fills them; R15 asks for a 12-column table.
13. **The latest two exchanges lay their cards out at once.** Round 13 gave every card
    `content-visibility: auto` with a 320 px intrinsic size; a newly mounted card in view then
    painted one frame at 320 px before its real box, which moved the action row and the
    follow-ups (M1 (b) read 0.035 warm and 0.09 throttled). `Transcript` marks the latest two
    exchanges (`data-exchange-recent`, the two it already never defers) and `BlockCard` keeps
    `content-visibility: visible` inside them; older exchanges keep the deferral. A deep link to
    an older message widens that range to the requested exchange, the one before it and every
    later one, kept by exchange key for the rest of the thread: deferred turns rendering at
    their real height as the scroll passed them re-aligned the message several times (M1 (c)
    read 0.48 on a slow load), and deferring them again when the highlight ended dropped them to
    the 320 px estimate (a turn laid out without the deferral has no remembered size).
14. **M7 lays out deferred exchanges before the audit.** axe reads the boxes of a subtree that
    `content-visibility: auto` skips as they are not drawn (targets overlapping, chips a few
    pixels apart), which flagged `target-size` on an entity link and ATT&CK chips in an older
    answer; with the subtree laid out, as a reader scrolling up meets it, they pass.
15. **M10 on a phone skips the case list.** A case list's rows wrap with their titles on a phone, so
    its height follows the text, which a placeholder cannot know; the phone run checks every other
    block's height (not its top, which moves with the list). On a desktop every block, the case list
    included, is checked for height and top.

Added by the review fix (section 8):

16. **`report/ReportsLibrary.tsx` is edited** (review C8): its two inputs, the library search and
    the rename field, take `CHAT_FIELD_TEXT` (16 px on a phone, so iOS does not zoom on focus).
    SPEC 1.3 and row J3 leave the library route untouched and 7.2 does not list the file, but the
    A39 copy scan covers `soc/chat/**`, which holds it; the change is the field text size only.
17. **The slack column no longer takes `w-full`** (review X2). D38 names `min-w-[8.5rem]` and
    `w-full`; with `w-full` the table layout gave the slack column every spare pixel first and
    squeezed every other column to its longest unbreakable word, so Rule and Action wrapped even
    with room to spare and the table scrolled sooner. The slack column keeps `min-w-[8.5rem]`,
    wraps (`whitespace-normal`, two lines), and the table fits before it scrolls: compact times
    ("15 Dec 05:25:41", the year only when a cell is outside the current year) with "(UTC)" in
    the header and the full time in the cell's title, and a break opportunity after each
    underscore of an untrusted mono name. The pinned Raw event column draws a 1 px hairline and a
    fade before it while the table scrolls, and the scroll mask stays off its end.
18. **M7 audits 13 states, not every one 6.14 lists** (review C4). It adds an entity answer (the
    kind view and Kind cells, desktop), the same answer on a phone (the event list), the inspector
    beside the conversation at 1920, the report split (1440, the rail collapsed) and overlay
    (1280 x 800), the prompt library and a running turn. Records by kind is audited by the Vitest
    structure check, as the Demo has no such panel until LOGS's requests 4 and 5. The pre-selection
    frame is not audited: it lasts until the conversation list resolves, which on the seeded Demo
    is shorter than axe's run, so a capture there reads the selected page.
19. **The entity card's head sits in the frame header** (review X3). The value chip, Copy, the kind
    token and the verdict replace the frame's caption heading, which stays for screen readers
    (`sr-only`); the "First seen ... last seen" line is the caption under it. The body is one
    profile row: the facts and Investigate on the left, the gauge and the count tiles on the right
    from 34rem of the card (stacked under a rule below it). Static and nested entity blocks keep
    the framed head.
20. **A column chart whose plot caps at 1,064 px or less does not break out** (review X12,
    `layout.ts` `columnPlotCap` and `BREAKOUT_PLOT_MIN_PX`). The kit caps a bar at `BAR_MAX` and a
    slot at its fill ratio, so a seven-bucket chart drew its plot narrower than the wide lane and
    centred it, with an empty band between the title and the axis; such a chart stays at the
    column's width. Nine buckets and more still break out.
21. **The chat's KPI tiles hang from the top of their row and keep no empty foot** (review X7):
    `KPI_NUMERAL_UNDER_LABEL` puts each numeral right under its label (selected by what the row
    holds, so the shared `KpiTile` is untouched), `KPI_NO_EMPTY_FOOT` hides an empty context line,
    and the Brief's change chips become the change's words in the muted secondary line, so five
    tiles fit one row from 44rem and six from 52rem and every numeral shares one line.
22. **The phone toolbar's title and scope line are each 24 px tall** (M7 target size on a phone, WCAG
    2.5.8); on a desktop the title keeps its text's box.
23. **An arrival with a send intent keeps the conversation's foot, and its docked start has no
    trust line** (review C6, A41). The dock's foot is one of three (`dockFoot` in
    `ChatWorkspace.tsx`: the hero, the docked start, the conversation). An Ask AI question, Ask
    about this or Ask again keeps the conversation's foot for its whole epoch: while it waits,
    when its question lands (M1 (d): the composer never moves before input) and when it fails and
    the docked start appears (A41: the dock does not move). The trust line's 8 + 16 px and the
    start's 16 px of padding are 20 px more than the conversation's, so that docked start draws
    no trust line; a new chat brings it back. (A first try held the trust line's box during the
    wait; the measurement then read the composer moving once when the question landed.)
24. **Late blocks re-run the transcript's follow rule in the same commit**
    (`message/late-content.ts`). Reopening a conversation whose latest answer is a Brief (its
    placeholder is a typical height, outside the equality claim) on a slow network read 0.08 CLS
    in M1 (b) and (c), on this branch and on part 2 alike: the lazy blocks replaced their
    placeholders and the lane's `ResizeObserver` pinned the bottom only after the frame that
    counted the action row and the follow-ups moving. `AnswerBlocks` now calls the transcript
    from a layout effect when it lands, so the lane follows before the frame is drawn (0.0001).

25. **The new thread's temporary rail row is held until the saved thread is adopted**
    (`useChatConversations.ts`, `PENDING_HOLD_MS`). An Ask AI arrival read up to 0.023 CLS in
    M1 (d) (part 2 read 0.0198 on the same path): the run's activity entry ends a moment before
    the engine adopts the saved thread, so the temporary row left the rail and came back as the
    saved row, moving every row under it down, up and down again. The row is now held for that
    gap (only a run the server named a conversation, and at most 1.5 s, so a thread that is
    never adopted still loses it), and the toolbar holds the menu's 32 px slot from an
    arrival's intent until the thread is saved (X9), so Report no longer moves when the first
    question lands. M1 (d) reads about 0.003.

26. **Legend totals are a chat answer's, not a board's** (`charts/export-context.ts`
    `ChartLegendTotalsContext`). Dashboards boards draw their charts with this kit, so part 2's
    D36 totals reached the board legends too ("Critical30" in
    `soc/dashboard/__tests__/board-chart-axis.test.tsx`, which the whole Console suite runs and
    the part 2 gates, run over the chat folders only, did not). `AnswerBlocks` turns the totals
    on for every chat answer (the Workspace, the Case Manager embed, the report panel); a board
    keeps its legend of names, as its own test pins.

27. **A Brief's placeholder is estimated from its sections and leaves** (`placeholder-geometry.ts`,
    `REPORT_SECTION_HEAD_H`, `REPORT_LEAF_CHROME_H`). Part 2 reserved one fixed text height for
    a whole Brief, some 2,000 px short of a case brief, so a deep link to a Brief answer on a slow
    network moved the answer's foot off the lane when it landed (M1 (c) 0.0225 in the light
    theme). The Brief stays outside the equality claim (its prose wraps), but its placeholder now
    reserves each section's heading and each leaf's own placeholder body with a nested leaf's
    caption; the same deep link reads 0.0001.

## 3. Not done

Nothing in 8.2 is cut: items 1 to 5 shipped whole and the cuttable items 6 to 8 shipped. Known
limitations, in the words for REL:

- On a phone, a case list's loading placeholder can be shorter than the list it becomes, because
  case titles wrap to a height the placeholder cannot know; the answer below it moves down once
  when the list arrives (desktop is exact).
- The chat's accessibility check does not cover the brief frame drawn before the conversation list
  loads.
- (Resolved at the integration, section 4.) An entity answer in the Demo showed the Kind column,
  "Rows shown" and the phone event list but not the Records by kind panel until LOGS requests 4
  and 5 landed; it now shows the panel (Alert 9, Event 3).

## 4. Record kind and LOGS

`webui/src/lib/record-kind.ts` does not exist yet (LOGS part 2 adds it, DECISIONS request 6), so the
chat reads every record-kind word through `webui/src/soc/chat/record-kind-words.ts`, an adapter
over LOGS's contract pinned by the golden fixture. When LOGS lands:

1. Switch the adapter to re-export `RecordKind`, `RECORD_KINDS`, `recordKindWord`,
   `recordKindFilterWord`, `ALL_KINDS_WORD` and `RECORD_KIND_DIMENSION` from `@/lib/record-kind`
   (or point its importers there) and drop the `record_kind` dimension fallback and the raw-label
   acceptance (deviation 5). `recordKindOfCell` (the exact cell word only) stays a thin helper
   over LOGS's words, and the placeholder's kind count (`placeholder-geometry.ts` `tableKinds`)
   already reads it and `RECORD_KIND_COLUMN` from the adapter (review C2), so it follows.
2. Render the Kind cell through LOGS's `@/soc/components/logs/RecordKindGlyph` (DECISIONS
   request 7, one glyph per kind across the Console) and delete `RECORD_KIND_GLYPH` from
   `blocks/renderers/RecordKind.tsx`; `RecordKindCell` is the one place the chat draws a kind
   (the table cell, the phone event list and Records by kind), so only it changes.
   The kind type already comes from `@/lib/types` (review C2), so no second copy remains once the
   glyph map goes.
3. Regenerate the golden fixture (`UPDATE_GOLDEN=1` on `test_chat_record_kind_golden.py`) once
   Q9 ("Records", "Matching records"; the fixture already reads that way) and requests 4 and 5
   (`log_stats` by `record_kind` titled "Records by kind", and the same categories artifact from
   `investigate_entity`) are in, then rerun the record-kind Vitest tests.
4. Request 7 (one glyph per kind across the Console: Alert `BellRing`, Event `Activity`, Undeclared
   `CircleDashed`) is LOGS's in the explorer; the chat already draws those three.
5. LOGS marks the `record_kind` column untrusted, so Markdown and HTML report exports write the
   word as a code span; that stays correct when the column becomes trusted.

Until requests 4 and 5 land the Demo's entity answer shows "Rows shown", the Kind column and the
phone event list but not the Records by kind panel; the panel renders from a categories block, which
the tests and M10 inject.

**Done at the integration (`r20/int-chat`).** Steps 1 to 3 are in: `record-kind-words.ts` keeps
only `RECORD_KIND_COLUMN`, `recordKindOfCell` and `isRecordKindDimension` (the dimension fallback
and the raw-label acceptance are gone, and the run log reads only stored filter values, `any` as
"All kinds"); every importer reads the words, the type and the dimension from `@/lib/record-kind`;
`RecordKindCell` draws `RecordKindGlyph` and the chat's own glyph map is deleted. The golden
fixture now carries "Records", "Matching records", each step's summary and the Records by kind
block from both `log_stats` and `investigate_entity` (its clock-dependent `trend` left out). The
seeded Demo's "Investigate all logs from 198.51.100.77" shows Records by kind (Alert 9, Event 3).
Review X6 (LOGS's words) is done there too: a count over more than one kind reads "records" in
the step summaries, the series and the Demo prose ("12 records matched the IP", "Records over
time by role", "leads with 7 records"), and "alerts" or "events" only when every record counted
is of that kind. The review of the integration (F1, F4) carried the rule to the titles and words
the first pass left: the period comparison ("Records compared", "Matching records"), the
severity breakdown (`group_title`: "Records by severity", its count column and sample caption,
with the severity subjects `alerts` and `records` added to the blocks contract beside `events`
and `cases`), "Records by outcome" and "Records by category", the `log_stats` step ("Counted log
records"), the Demo's severity and suspicious-activity titles and the Demo hunt report's advice
("Review the matching alerts").

**The hunt promptbooks run to their end in the Demo** (review of the integration, F2; HUNT
SPEC item 29 asked for the first step only). The Demo planner (`engine/demo_chat.py`) reads an
earlier answer only through its digest, so a later step about "what it found" re-runs the hunt
earlier in the conversation from its digest arguments and follows its top candidate with
`investigate_entity` (the account in the most new sign-in pairs, the scanning source when the
finding matched nothing, the first host that ran a rare process name, found with a count by host
on the source the analysis read), and says so when the hunt found nothing; the report step
re-runs the same hunt and wraps it in the sections the step lists (a heading such as "Scope and
data" now stays whole: "and" separates only the last two headings), with an Outcome, Scope and
Data gaps paragraph in engine words, instead of a report anchored on the highest-risk open case.
`tests/test_chat_hunt_promptbooks.py` runs all six promptbooks to their end in the seeded Demo.

**For REL (known limitations wording).** Only `search_logs`, `investigate_entity` and a
`log_stats` count filtered by kind or grouped by kind learn the kinds they counted, so only
they can say "alerts" or "events". An unfiltered, ungrouped `log_stats` count (log volume, top
hosts, severity, a comparison of periods) does not read the kinds and always says "records",
even on a source whose feeds hold one kind; asking for alerts or event logs by name, or for a
count by kind, names them. That is safe under R20-D4 (an alert is never called an event), not a
claim that the kinds were seen to mix. A comparison of periods without a kind filter always
says "records", since an earlier period's kinds are never read.

## 5. Measurement

### The closing run on an idle machine (2026-12-17)

The Round 20 closing gates ran `measure-chat.mjs` again, M1 to M10, on the release tree after the
integration review fixes and the release records (the integration fixes changed when the first
exchange fades in, so M1 and M8 were read again), against the same recipe: a production build
stamped as CI builds it, under `vite preview`, a fresh seeded Demo backend, both themes, three
timed runs a timing measure. The four-CPU machine ran nothing else (load average 0.45 at the
start, 0.96 at the end). Review C9's check, M2 and M3 on an idle machine (SPEC 9.4), was then
repeated with five runs each, with M5 (label "repeat of M2, M3 and M5"; load average 0.68 at the
start, 2.07 at the end). `measure-chat-results.json` beside this file holds the closing run, with
the repeat under `repeat`; its summary is at the end of this section. **Every budget passes, M2
and M5 on the repeat.** The first run read two failures, neither a fixed cost: the light M2
route header, 110.9 ms against 100 (its three runs 117.7, 110.9 and 93.3 ms), which the repeat
reads at 89 ms (single runs 79.4 to 96.8 ms); and the dark M5, which stopped with "Target page, context or browser has been closed"
before its reading, and which the repeat reads at 0 ms in both themes.

| Id | Budget | Closing run | Notes |
|---|---|---|---|
| M1 CLS, worst of (a) to (d), warm and throttled cold, both themes | 0.02 | 0.002 | dark d cold throttled; (a) 0.0005, (b) and (c) 0.0001, (d) 0.0007 to 0.002; the composer never moved before input |
| M2 route header / route ready | 100 / 200 ms | 110.9 / 191.2 ms light, 98.7 / 155.7 ms dark | medians of three; the repeat (medians of five) reads 89 / 158.3 ms light and 91.8 / 165.2 ms dark |
| M3 cold ready | 450 ms (400 the target) | 366.3 ms light, 394.1 ms dark | the repeat reads 411.5 ms light and 429.5 ms dark (single runs 364.6 to 624.4 ms): inside the budget, over the target |
| M4 INP, six interactions | 120 ms each | 16 to 88 ms | every interaction measured; "open a follow-up" is the slowest (80 ms light, 88 ms dark) |
| M5 longest task / TBT, slowed answer in a new chat | 150 / 100 ms | 50 / 0 light; dark not read | the repeat reads 0 / 0 in both themes |
| M6 geometry, one edge, fan-out table, report split, inspector beside | exact | 125 of 125 checks light, 151 of 151 dark | composer 86 px at rest in every layout and size |
| M7 axe with colour contrast, 13 states | 0 | 0, both themes | |
| M8 reduced motion, three moments | 0 moving | 0, both themes | after Send one chevron switches once in the light run (a state drawn at once, not motion) |
| M9 Chat route (`Chat` + `useChatContext`) | 330,000 B | 326,139 B | 81,310 B and 244,829 B; the whole static closure 522,995 B |
| M9 blocks (`AnswerBlocks` + `BlockCard`) | 131,000 B | 123,159 B | |
| M9 entry | 318,986 B | 318,063 B | |
| M10 placeholder against resolved block, eight blocks | 1 px | +0 / +0 every block at 1440 x 900, both themes | at 390 x 844 every block's height +0; the case list +272 px (outside the claim, deviation 15) and the blocks after it move down by it, as before |

### After the review fix (2026-12-16, shared machine)

`measure-chat.mjs` ran every measure, M1 to M10, on the final tree after the review fix, against a
production build stamped as CI builds it, under `vite preview`, and a fresh seeded Demo backend,
both themes, three timed runs a timing measure, on the shared four-CPU machine (load average 1.75
at the start, 2.16 at the end, other packages' agents running). Its full JSON was
`measure-chat-results.json` beside this file until the closing run above replaced it (commit
`bc699e2c` holds it). **Every budget passed but one
timing reading: M2 route ready in the light theme, 206.9 ms against 200** (its three runs read
124, 232 and 207 ms). Route ready includes the conversation list read, which the pre-selection
frame waits for (review C9). An earlier full run of the fix that day, at a load average of 1.06,
read 199.1 ms light and 181.9 ms dark and passed every budget; review C9 asks the orchestrator to
re-measure M2 and M3 on an idle machine (SPEC 9.4), which stays the check. The full runs of the
fix also turned up the M1 causes section 8 lists, each fixed before this run.

| Id | Budget | After the review fix | Notes |
|---|---|---|---|
| M1 CLS, worst of (a) to (d), warm and throttled cold, both themes | 0.02 | 0.002 | dark d cold throttled; (b) and (c) 0.0001 to 0.0006; the composer never moved before input |
| M2 route header / route ready | 100 / 200 ms | 71.3 / 206.9 ms light, 68.4 / 193.2 ms dark | medians of three; light route ready over, see above |
| M3 cold ready | 450 ms | 442.2 ms light, 325 ms dark | |
| M4 INP, six interactions | 120 ms each | 16 to 104 ms | every interaction measured, "open a follow-up" included |
| M5 longest task / TBT, slowed answer in a new chat | 150 / 100 ms | 0 / 0, both themes | |
| M6 geometry, one edge, fan-out table, report split, inspector beside | exact | every check passes, both themes | the 1280 x 800 split opens with the rail collapsed (C3); the inspector covers no part of the column (X1); composer 86 px at rest in every layout and size |
| M7 axe with colour contrast, 13 states | 0 | 0, both themes | deviation 18 |
| M8 reduced motion, three moments | 0 moving | 0, both themes | |
| M9 Chat route (`Chat` + `useChatContext`) | 330,000 B | 324,108 B | |
| M9 blocks (`AnswerBlocks` + `BlockCard`) | 131,000 B | 123,130 B | |
| M9 entry | 318,986 B | 316,622 B | unchanged |
| M10 placeholder against resolved block, eight blocks | 1 px | +0 / +0 every block at 1440 x 900, both themes | at 390 x 844 every block's height +0; the case list +272 px (outside the claim, deviation 15) and the blocks after it move down by it |

Run it (the sign-in by option or environment variable, never in the file):

    CHAT_MEASURE_USER=<name> CHAT_MEASURE_PASSWORD=<password> \
      node docs/research/2026-12-round20/chatui/measure-chat.mjs --url <console> --label "<label>"

Findings the runs of the day turned up and part 2 fixed: the run log closing one frame after the
answer drew (M1 (d) 0.09 to 0.13), the bar chart's and the entity card's placeholders and the cut
note (M1 (b) throttled up to 0.13), a card's first frame at its 320 px estimate in the latest
exchange (M1 (b) 0.035), a deep link to an older message re-aligning as deferred turns rendered
(M1 (c) up to 0.48), and the blocks chunks over their budget (132,670 B). The script itself was
fixed to keep the reading when one measure fails (it writes the JSON after every step), to close
M5's page only after its reading, to fill the fan-out table to 12 columns, to count animations
rather than switches in M8, and to lay out deferred exchanges before the axe audit.

The summary of the closing run (from `measure-chat-results.json`; the review fix run's summary is in
commit `bc699e2c`):

```json
{
  "label": "Round 20 closing, idle machine",
  "at": "2026-12-17T08:56:23.799Z",
  "url": "a production build stamped as CI builds it, under vite preview, a fresh seeded Demo backend",
  "runs": 3,
  "throttle": {
    "offline": false,
    "latency": 150,
    "downloadThroughput": 209715.2,
    "uploadThroughput": 96000
  },
  "machine": {
    "cpus": 4,
    "loadavg": [
      0.45,
      1.05,
      1.22
    ],
    "loadavgAfter": [
      0.96,
      1.45,
      1.37
    ]
  },
  "M1": {
    "worst": {
      "variant": "dark d cold throttled",
      "cls": 0.002
    },
    "all": {
      "light a warm": {
        "cls": 0.0005,
        "composerMoves": 0
      },
      "light a cold throttled": {
        "cls": 0.0005,
        "composerMoves": 0
      },
      "light b warm": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "light b cold throttled": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "light b-no-hint warm": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "light b-no-hint cold throttled": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "light c warm": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "light c cold throttled": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "light d warm": {
        "cls": 0.0007,
        "composerMoves": 0
      },
      "light d cold throttled": {
        "cls": 0.0012,
        "composerMoves": 0
      },
      "dark a warm": {
        "cls": 0.0005,
        "composerMoves": 0
      },
      "dark a cold throttled": {
        "cls": 0.0005,
        "composerMoves": 0
      },
      "dark b warm": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "dark b cold throttled": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "dark b-no-hint warm": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "dark b-no-hint cold throttled": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "dark c warm": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "dark c cold throttled": {
        "cls": 0.0001,
        "composerMoves": 0
      },
      "dark d warm": {
        "cls": 0.0014,
        "composerMoves": 0
      },
      "dark d cold throttled": {
        "cls": 0.002,
        "composerMoves": 0
      }
    }
  },
  "M2": {
    "light": {
      "routeHeader": 110.9,
      "routeReady": 191.2,
      "runs": {
        "header": [
          117.7,
          110.9,
          93.3
        ],
        "ready": [
          272.9,
          191.2,
          150.5
        ]
      }
    },
    "dark": {
      "routeHeader": 98.7,
      "routeReady": 155.7,
      "runs": {
        "header": [
          98.7,
          103.1,
          78.1
        ],
        "ready": [
          146.3,
          174.6,
          155.7
        ]
      }
    }
  },
  "M3": {
    "light": {
      "coldReady": 366.3,
      "runs": [
        482.8,
        366.3,
        354.7
      ]
    },
    "dark": {
      "coldReady": 394.1,
      "runs": [
        369.8,
        437.8,
        394.1
      ]
    }
  },
  "M4": {
    "light": {
      "open the run log": 32,
      "open the inspector": 24,
      "toggle Report": 48,
      "Send (Enter)": 56,
      "open a follow-up": 80,
      "open a history row": 64
    },
    "dark": {
      "open the run log": 32,
      "open the inspector": 16,
      "toggle Report": 64,
      "Send (Enter)": 64,
      "open a follow-up": 88,
      "open a history row": 56
    }
  },
  "M5": {
    "light": {
      "measured": true,
      "longestTask": 50,
      "tbt": 0,
      "tasks": 1,
      "windowMs": 8867
    }
  },
  "M7": {
    "light": {
      "start hero": 0,
      "start docked phone": 0,
      "offline line": 0,
      "settled answer": 0,
      "step inspector": 0,
      "entity answer": 0,
      "entity answer phone (event list)": 0,
      "inspector beside": 0,
      "report split": 0,
      "report overlay": 0,
      "prompt library": 0,
      "running turn": 0,
      "history sheet phone": 0
    },
    "dark": {
      "start hero": 0,
      "start docked phone": 0,
      "offline line": 0,
      "settled answer": 0,
      "step inspector": 0,
      "entity answer": 0,
      "entity answer phone (event list)": 0,
      "inspector beside": 0,
      "report split": 0,
      "report overlay": 0,
      "prompt library": 0,
      "running turn": 0,
      "history sheet phone": 0
    }
  },
  "M8": {
    "light": {
      "after opening the run log": 0,
      "after Send": 0,
      "after a block resolves": 0
    },
    "dark": {
      "after opening the run log": 0,
      "after Send": 0,
      "after a block resolves": 0
    }
  },
  "M9": {
    "chatRoute": 326139,
    "blocks": 123159,
    "entry": 318063
  },
  "M10": {
    "light": {
      "desktop": {
        "chart": [
          0,
          0
        ],
        "table of 4": [
          0,
          0
        ],
        "table of 14": [
          0,
          0
        ],
        "KPI group": [
          0,
          0
        ],
        "case list": [
          0,
          0
        ],
        "Records by kind": [
          0,
          0
        ],
        "bar list (cut)": [
          0,
          0
        ],
        "bar chart of 12": [
          0,
          0
        ]
      },
      "phone": {
        "chart": [
          0,
          0
        ],
        "table of 4": [
          0,
          0
        ],
        "table of 14": [
          0,
          0
        ],
        "KPI group": [
          0,
          0
        ],
        "case list": [
          272,
          0
        ],
        "Records by kind": [
          0,
          272
        ],
        "bar list (cut)": [
          0,
          272
        ],
        "bar chart of 12": [
          0,
          272
        ]
      }
    },
    "dark": {
      "desktop": {
        "chart": [
          0,
          0
        ],
        "table of 4": [
          0,
          0
        ],
        "table of 14": [
          0,
          0
        ],
        "KPI group": [
          0,
          0
        ],
        "case list": [
          0,
          0
        ],
        "Records by kind": [
          0,
          0
        ],
        "bar list (cut)": [
          0,
          0
        ],
        "bar chart of 12": [
          0,
          0
        ]
      },
      "phone": {
        "chart": [
          0,
          0
        ],
        "table of 4": [
          0,
          0
        ],
        "table of 14": [
          0,
          0
        ],
        "KPI group": [
          0,
          0
        ],
        "case list": [
          272,
          0
        ],
        "Records by kind": [
          0,
          272
        ],
        "bar list (cut)": [
          0,
          272
        ],
        "bar chart of 12": [
          0,
          272
        ]
      }
    }
  },
  "errors": [
    {
      "measure": "M5",
      "theme": "dark",
      "error": "page.waitForFunction: Target page, context or browser has been closed"
    }
  ],
  "failures": [
    {
      "measure": "M2",
      "where": "light route header",
      "value": 110.9,
      "budget": 100
    },
    {
      "measure": "M5",
      "where": "dark error",
      "value": "page.waitForFunction: Target page, context or browser has been closed",
      "budget": "measured"
    }
  ],
  "repeat": {
    "label": "Round 20 closing, idle machine, repeat of M2, M3 and M5",
    "at": "2026-12-17T09:06:43.533Z",
    "runs": 5,
    "machine": {
      "cpus": 4,
      "loadavg": [
        0.68,
        1.35,
        1.34
      ],
      "loadavgAfter": [
        2.07,
        1.65,
        1.45
      ]
    },
    "M2": {
      "light": {
        "routeHeader": 89,
        "routeReady": 158.3,
        "runs": {
          "header": [
            89,
            89.2,
            96.8,
            81.6,
            79.4
          ],
          "ready": [
            253.3,
            158.3,
            298.5,
            158.1,
            141.7
          ]
        }
      },
      "dark": {
        "routeHeader": 91.8,
        "routeReady": 165.2,
        "runs": {
          "header": [
            90.6,
            117.8,
            91.8,
            89.5,
            104.2
          ],
          "ready": [
            156.6,
            189.6,
            301.2,
            163.2,
            165.2
          ]
        }
      }
    },
    "M3": {
      "light": {
        "coldReady": 411.5,
        "runs": [
          364.6,
          411.5,
          519.8,
          383.1,
          624.4
        ]
      },
      "dark": {
        "coldReady": 429.5,
        "runs": [
          392.1,
          429.5,
          399.9,
          483.2,
          513.8
        ]
      }
    },
    "M5": {
      "light": {
        "measured": true,
        "longestTask": 0,
        "tbt": 0,
        "tasks": 0,
        "windowMs": 8871
      },
      "dark": {
        "measured": true,
        "longestTask": 0,
        "tbt": 0,
        "tasks": 0,
        "windowMs": 8853
      }
    },
    "errors": [],
    "failures": []
  }
}
```

## 6. Tests

Added in part 2 (Vitest, jsdom; each file passes):

| File | What it pins |
|---|---|
| `message/__tests__/process-text.test.ts` | the process line's "what" and figures (A13) |
| `message/__tests__/answer-anatomy.test.tsx` | the order, the process line from running to settled, the action row's one DOM order and phone swap, the analyst's log toggle (A11, A12, A14, A15) |
| `message/__tests__/answer-list.test.tsx` | the one list of follow-ups and widening rows (A16) |
| `message/__tests__/notice-look.test.tsx` | the notices' Callout look and roles (A17) |
| `message/__tests__/run-log-progress.test.tsx` | progress only where a step reports it (A50) |
| `blocks/__tests__/panel-frame.test.tsx` | the panel frame, the Brief frame, the scope line (A18) |
| `blocks/__tests__/placeholder-geometry.test.ts` | the derived body heights: chart, legend rows, the bar list and drawn bar chart, the cut note, tables, case list, KPI rows, the entity card (A18, 5.2) |
| `blocks/__tests__/record-kind.test.tsx`, `kind-view.test.tsx`, `kind-share.test.tsx`, `event-list.test.tsx` | the Kind cell, the run log token, the kind view, Records by kind and the phone event list on the golden fixture (A19 to A21, A43 to A45) |
| `blocks/__tests__/legend-totals.test.tsx`, `table-cells.test.tsx` | legend glyphs and totals, the typed table cells and slack column (A47, A48) |
| `report/__tests__/export-record-kind.test.ts` | the Kind column in every report export |
| `__tests__/lead.test.ts` | the lead and its latch (A42) |
| `__tests__/chat-copy.contract.test.ts` | the copy contract (A28) |
| `__tests__/chat-page.structure.test.tsx` | the structure check with jsdom axe (A31) |
| `backend/tests/test_chat_record_kind_golden.py` | the golden fixture written from LOGS's code |

Changed to the new anatomy: `Message.test.tsx`, `RunLog.test.tsx`, `Transcript.test.tsx` (the
latest two exchanges' marker), `round12-message.test.tsx`, `round13-message.test.tsx`,
`round13-pure.test.ts`, `KpiGroupView.test.tsx`, `renderers.test.tsx`, `report-headings.test.tsx`,
`round12.test.tsx` (the image download waits for its chunk), `card.test.tsx`, `charts.test.tsx`,
`inspector-host.test.tsx`, `reading-numerals.test.tsx`, `round13-polish-pw4.test.tsx`,
`components/__tests__/KpiStrip.test.tsx` and `pages/__tests__/Chat.test.tsx`. The Case Manager
embed's `CaseChat.width`, `CaseChat.starters` and `CaseChatPanel` tests are unchanged.

Added or changed by the review fix (section 8): `workspace/__tests__/HistoryRail.focus-follow.test.tsx`
(new: Pin and Delete keep focus, the touch rail's shortcut), `HistoryRail.test.tsx` (search hit
times), `ThreadToolbar.test.tsx` (the held menu slot), `inspector-host.test.tsx` (the inset),
`start-layout.test.tsx` (`dockFoot`), `answer-anatomy.test.tsx` (the DOM order by width),
`run-log-progress.test.tsx` (no track without a total), `table-cells.test.tsx` (the fan-out
table fits, compact times, underscore breaks, the open control's name), `renderers.test.tsx`
(the entity head, the case list grammar, the Brief caption line), `KpiGroupView.test.tsx`,
`placeholder-geometry.test.ts`, `layout.test.ts`, `legend-totals.test.tsx`,
`kind-share.test.tsx`, `round18-logq.test.tsx`, `round13-polish-pw4.test.tsx`,
`report/__tests__/ReportPanel.test.tsx` (the 6.11 grammar), `pages/__tests__/Chat.test.tsx`
(the add notice dismissed when the panel opens), `message/__tests__/late-content.test.tsx`
(new: the blocks call the transcript when they land, deviation 24) and
`__tests__/useChatConversations.test.tsx` (the held temporary row, deviation 25).

Gates on the part 2 tree (8.3), before the review fix (the chat folders only):

- Vitest over `src/soc/chat`, the Case Manager embed's three chat test files, `src/soc/pages/__tests__/Chat*` and `src/soc/components`: 380 files, 4,911 tests passed, no stderr.
- `npx tsc --noEmit -p .`: clean. `npm run lint`: 0 errors, 0 warnings.
- `npm run gates`: 37 tokens, contrast on 290 axes in both themes, no new arbitrary text size or raw hex, chart ramps separable, 365 login accent composites.
- `npm run check:types`: no drift. `npm run docs:check`: app 0.2.1, docs 0.2.
- Stamped `npm run build:app`, then `REQUIRE_DIST_BUILD=1` `bundle-first-paint`: 33 of 33.
- `backend/tests/test_app_knowledge*` and `test_chat_record_kind_golden.py` (proxy and AWS variables unset): 224 passed.
- `scripts/build_app_knowledge.py --check`: current (1,319 chunks). `scripts/check_docs.py`: 91 public pages. `npm run gen:console-map`: no change.
- `measure-chat.mjs`: section 5.

Gates after the review fix (8.3, the whole Console suite this time):

- `npm run test:strict`: 936 files, 11,440 tests passed, 1 skipped. The strict gate's stderr check
  flags one React `act()` warning from `soc/pages/__tests__/runbookExamples.test.tsx` (Runbooks,
  not this package): a lazy chunk resolving after the Export all test; it appears in 4 of 4 runs of
  that file on the part 2 tree as well, and in 2 of 3 on this one, so it predates this branch.
  The first whole-suite run found two failures this branch had caused and fixed: the board legend
  (deviation 26) and the Round 13 T14 case rows (X4's one-line rule now only for numbered rows).
- `npx tsc --noEmit -p .`: clean. `npm run lint`: 0 errors, 0 warnings.
- `npm run gates`: 37 tokens, contrast on 290 axes in both themes, no new arbitrary text size or
  raw hex, chart ramps separable, 365 login accent composites.
- `npm run check:types`: no drift. `npm run docs:check`: app 0.2.1, docs 0.2.
- Stamped `npm run build:app` (entry 316,622 B), then `REQUIRE_DIST_BUILD=1` `bundle-first-paint`:
  33 of 33.
- `scripts/check_docs.py`: 91 public pages. `scripts/build_app_knowledge.py --check`: current
  (1,320 chunks). `backend/tests/test_app_knowledge*` and `test_chat_record_kind_golden.py` (proxy
  variables unset): 224 passed.
- `measure-chat.mjs`: section 5.

## 7. Screenshots

From the seeded Demo, saved as WebP (quality 80, 70 for `27`, at most 1,440 px wide, each under
100 KB) in `after/`, named like the mockup's views; `after/capture-after.mjs` takes them (the
sign-in by environment variable, never in the file) and deletes the conversations it made. They
were taken again after the review fix (section 8) on a fresh seeded Demo.

| After | Beside | Notes |
|---|---|---|
| `01`, `02` start desktop light, dark | `mockup/01`, `02` | as part 1 |
| `03`, `04` answer desktop light, dark | `mockup/03`, `04` | "Show cases by severity per day for the last 7 days" |
| `05`, `06` start phone light, dark | `mockup/05`, `06` | as part 1 |
| `07` answer phone light (top), `08` answer phone dark (end, the phone action row) | `mockup/07`, `08` | |
| `09`, `10` running desktop light, dark; `16` running phone light | `mockup/09`, `10`, `16` | the stream slowed to one event per 700 ms |
| `11`, `12` logs desktop light, dark; `13` logs phone light | `mockup/11` to `13` | "Investigate all logs from 198.51.100.77": "Rows shown", the Kind column with compact UTC times, the pinned open control with its hairline and fade (X2), the phone event list; no Records by kind panel until LOGS's requests 4 and 5 (section 4) |
| `14`, `15` Brief desktop light, dark | `mockup/14`, `15` | "Write my shift brief for the last 24 hours": one muted caption line (X8), the KPI row aligned (X7), the case list on the panel (X4) |
| `17` to `21` the chart, entity and Brief answers at a tall desktop size | `mockup/17` to `21` | |
| `22` report panel open (split) light | | the 6.11 restyle: the 48 px header row, the template and count under it, items on panels (C7) |
| `23` step inspector beside at 1920 dark, `24` modal at 1440 light | | 5.7's reference widths; beside, the conversation gives the sheet its width and nothing is covered (X1) |
| `25` a wide block broken out at 1920 light | | |
| `26` offline line desktop light | | |
| `27` Case Manager embed desktop light, `28` phone light | | D20: the 42rem start-aligned column, the process line, panel-framed blocks |

Against the mockup: the answer, running, logs and phone views match its anatomy; untrusted table
columns render in mono, as LOGS marks them; a 12-column table scrolls inside its panel; the Brief's
Contents start closed (deviation 9).

## 8. Review fixes

The contract review (C1 to C10) and the experience review (X1 to X15) of part 2 raised 25 findings.
Each was checked against the tree and the seeded Demo: 23 are fixed, each with a test that fails
without the fix where a test can show it; X6 is LOGS's and C9 is a timing reading for the
orchestrator.

| Id | What the review found | What changed | Pinned by |
|---|---|---|---|
| X1 (major) | The inspector beside the conversation covered the column's right side, the question bubble and Send | The conversation gives up the sheet's 560 px less what a report split already takes (`InspectorHost.tsx` `inspectorInsetPx`, `onShownChange`), so the column re-centres in the width that is left | `inspector-host.test.tsx`; M6 "inspector beside covers no part of the column" |
| X2 (major) | The fan-out table's Message column sat off the panel at 1440 and under the pinned column at 1920, cut hard | Compact times with "(UTC)" in the header, breaks after underscores in mono names, no `w-full` on the slack column (deviation 17), a hairline and a fade before the pinned Raw event column | `table-cells.test.tsx` "the fan-out table fits before it scrolls"; M6 fan-out checks |
| X3 (major) | The entity card kept the Round 13 layout, about 360 px tall | The value chip, Copy, the kind token and the verdict head the frame; the facts and Investigate sit beside the gauge and the count tiles (deviation 19); placeholder geometry follows | `renderers.test.tsx`, `placeholder-geometry.test.ts`, `KpiGroupView.test.tsx`, `round13-polish-pw4.test.tsx`; M10 |
| X4 (major) | The case list drew a bordered box with two bordered chips a row | Rows sit on the panel between hairlines: `SeverityWord`, `CaseStatus`, the case link in the primary colour, the verdict as muted words, the risk bar and the time; from 34rem of the list a row with a case number is one line (the title cut at the end, whole in the hover card and the accessible name), so it keeps its placeholder's height; a row without a number still wraps, as its short id after the title is what tells two rows with one title apart (Round 13 T14) | `renderers.test.tsx` (the case list grammar, the one-line numbered row) |
| X5 (major) | Pin and Delete in a history row dropped focus to the page | Focus follows the pinned row into its new group; after Delete it goes to the next row, else the previous row, else New chat, and "Conversation deleted" is announced | `HistoryRail.focus-follow.test.tsx` |
| X6 (major) | The entity answer says "events" for a count of alerts and events | Rejected for CHATUI: the words are written by `backend/app/agents/chat_tools/log_entity.py` (the step summary and the chart title) and `backend/app/engine/demo_chat.py` (the Demo prose), LOGS's files; passed to the integrator | none here |
| X7 | Brief numerals sat on different lines, with empty cells and tall feet | One row of five or six tiles, each numeral under its label, the change as muted words, no empty foot (deviation 21) | `KpiGroupView.test.tsx`; M10 KPI heights |
| X8 | The Brief header stacked a subtitle line and a bordered template chip | One muted caption line (`report-provenance`): the subtitle, the template and the AI note joined by a middle dot | `renderers.test.tsx` |
| X9 | The toolbar title rose 2.5 px and Report moved 38 px when a conversation first saved | The menu's 32 px slot is held from the first turn (or an arrival's intent) until the thread is saved (`thread-menu-slot`), and the title row centres its items | `ThreadToolbar.test.tsx`; M1 (d) |
| X10 | A row's open control said "View event" with a raw ISO time | "Open alert", "Open event" or "Open record", with the time the row shows and "UTC" | `round18-logq.test.tsx`, `table-cells.test.tsx` |
| X11 | History search hits had no time | Each hit shows its age, and its accessible name ends with the full time | `HistoryRail.test.tsx` |
| X12 | A seven-bucket chart broke out at 1920 and drew its plot narrower, centred | A column chart whose plot caps at 1,064 px or less stays in the column (deviation 20) | `layout.test.ts` |
| X13 | The phone history sheet showed Ctrl+Shift+O | The shortcut text is hidden on a coarse pointer | `HistoryRail.focus-follow.test.tsx` |
| X14 | The report panel kept its Round 14 look; the add notice's Open sat over the open panel | The 6.11 restyle (section 1, item 6); the notice is dismissed when the panel opens | `ReportPanel.test.tsx`, `pages/__tests__/Chat.test.tsx` |
| X15 | American spellings in the chat Help Center page | "summarise", "organisation's", "recognises" | none (copy; the knowledge corpus is regenerated) |
| C1 | Below 30rem the action row was reversed in CSS only | The DOM order follows the measured width (deviation 2) | `answer-anatomy.test.tsx` (the DOM order at 360 px) |
| C2 | Kind words, the type and the glyph map lived in more than one place | The type comes from `@/lib/types`; the placeholder's kind count reads the adapter; the glyph map goes at integration (section 4, step 2) | no behaviour change; the record-kind and placeholder tests pass unchanged |
| C3 | M6's "1280x800 report split" never opened a split | The run collapses the rail first, checks the split opened and that the conversation narrowed | the measurement (section 5) |
| C4 | M7 audited six states | Thirteen states (deviation 18) | the measurement (section 5) |
| C5 | A count without a total drew an empty track | No track without a total; the words stay | `run-log-progress.test.tsx` |
| C6 | A failed send intent moved the dock | An arrival with an intent keeps the conversation's foot throughout, so neither its landing nor its failure moves the dock (deviation 23) | `start-layout.test.tsx` (`dockFoot`); M1 (d) |
| C7 | Cuttable item 6 was not done | Done (section 1, item 6) | `ReportPanel.test.tsx` |
| C8 | The Reports library edit had no record | Recorded (deviation 16) | none |
| C9 | M2 and M3 read over budget on a busy machine | Re-measured in section 5; the orchestrator re-measures on an idle machine (SPEC 9.4) | the measurement |
| C10 | Legend totals and Records by kind shares had no Explain | Each carries an Explain hover line and panel (`blocks/explain-figures.ts`: "Sum of this series over the chart", "Share of the block's total") | `legend-totals.test.tsx`, `kind-share.test.tsx` |

Found while measuring the fix, and fixed: reopening a conversation whose latest answer is a Brief
on a slow network moved the action row and the follow-ups for one frame (M1 (b) and (c) 0.08 on
this branch and on the part 2 build alike), fixed by deviation 24; and a long case title wrapped a
case list row on a desktop, taller than its placeholder, fixed by the one-line row (X4 above); and
an Ask AI arrival moved the rail's rows three times as the new thread's temporary row left and came
back (M1 (d) up to 0.023), fixed by deviation 25. The whole Console suite also showed that part 2's
legend totals had reached the Dashboards boards (deviation 26), and a later run that a deep link to
a Brief answer moved its foot (M1 (c) 0.0225), fixed by deviation 27.

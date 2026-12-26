---
title: Workspace Chat
description: Ask read-only questions about your security data or this console, watch every lookup as it runs, read answers with charts and citations, track tokens and cost, and collect results into reports.
---

# Workspace Chat

Open **Triage → Workspace → Chat** to ask questions about your security data or about
Agentic SOC itself. For one question the assistant can run as many read-only lookups as
the question needs, such as a log search, a case count, or a metrics query, and then
writes an answer with charts, tables, and citations built from those results. Every
lookup, token, and dollar is shown as it happens.

Chat is **read-only**. It can search and summarise, but it cannot close a case, approve
a proposal, change a setting, or write to a connected source. When a question needs a
change, the answer links the console page where you make it. Answers can be wrong, and
log content is untrusted data, so open the evidence before you act.

## The page

The Chat page has three zones:

- **History** on the left: **New chat**, search, and your saved conversations. When the
  window is narrow it shrinks to an icon strip, and on a small screen it opens as a
  side sheet from the **History** button.
- **Conversation** in the middle: the thread toolbar, the transcript, and the composer.
  Every part of a conversation lines up on one centred column, about 768 px wide: your
  question, the answer's first line, its text, its charts and tables, the row of actions
  under it, the follow-ups, and the message box all start (and, for the boxes, end) on
  the same two edges, so the eye never has to jump between a question and its answer.
- **Report** on the right, on demand: the report you are building from this
  conversation. It opens beside the conversation when there is room and over it
  otherwise. When the history rail has to shrink to make room, the page says "History
  collapsed to make room for the report", and closing the report brings the docked rail
  back. See [Reports](#reports).

The thread toolbar is a quiet bar along the top of the conversation. It shows the
conversation title (select it to rename; "Chat" while the list of conversations is still
loading), a **Report** toggle (with its item count once the report has items), and a `⋯`
menu. On a phone the toolbar has two lines: the title, and under it the **scope line**,
what a question searches in the message box's own words (for example "Read-only · All
sources · Auto", with "+ 2" for scopes added with `@`). The scope line is one button: it
opens the message box's scope editor, and closing that editor brings you back to it. The
history rail beside the conversation is tinted like the Console's side panels, with
quieter rows. The menu's
first line is the conversation's usage, for example "This chat: 12.4k tokens · $0.03"
("Usage not recorded" for a conversation saved before usage was recorded). Then come
**Rename**, **Pin** (or **Unpin**), **Export**, **Save conversation as report**, and
**Delete**, and a **View** group with the conversation width.

### Conversation width

Text never grows wider than is comfortable to read: the conversation keeps its centred
column, and answer text wraps before about 90 characters a line. What the width setting
changes is how far **charts and tables** may grow when there is room: a wide result (a
chart over time, a wide table, a timeline, a heatmap, a Brief) leaves the column only
when the conversation is at least 8rem (128 px) wider than it, so it either shares the
column's edges or stands out clearly as a figure. Choose under `⋯` → **View**:

| Width | What it does |
|---|---|
| **Comfortable** | Charts and tables stay in the column (about 768 px) |
| **Wide** | Charts and tables wider, centred: up to about 1,150 px |
| **Full width** (default) | Charts and tables fill the space: with the menus collapsed they use the whole screen |

The choice is saved to your account and follows you to other devices; if you chose
Comfortable or Wide before, your choice is kept. A Comfortable choice made before 0.2.1
now keeps charts and tables at the column's width (it allowed about 1,000 px). With Comfortable or Wide, a single chart
or table can also take the full width from its own `⋯` menu (**Full width**). **View**
appears only where the conversation is wider than Comfortable allows: on a phone, or
beside the history rail on a laptop screen, all three widths would look the same, so the
menu leaves them out until there is room.

A result always stays in the column when it is small: up to four key figures, an
indicator card, a case list, ATT&CK techniques, a table of up to three columns, or a
bar, donut, or funnel chart of up to 12 categories. Time charts, wider tables, heatmaps,
timelines, queries, and Briefs may grow as the setting allows.

## Start a chat

A new chat opens on a start screen. Where the screen has room (a conversation at least
560 px wide and about 650 px tall), it is centred in the page: the assistant's mark, the
greeting, the message box in the middle of the page with the line "Answers can be wrong.
Check the evidence." under it, then the suggestions and the category pills. When you send
the first question, the suggestions go and the message box glides to the foot of the
page, keeping its size (with reduced motion it moves at once). On a phone, a short
screen, or when you arrive with a question already on its way (an Ask AI chip), the
start sits at the foot instead, directly above the message box, with the same parts.

<figure markdown="span">
[![A new chat on its start screen: the assistant's mark, Good morning, Admin, a line saying 40 new cases (6 critical) and 1 new campaign since 00:29, the message box in the middle of the page with Read-only and All sources, Auto, four suggested questions in two rows, and the category pills from Investigate to All prompts.](../assets/screenshots/chat-start.webp) ](../assets/screenshots/chat-start.webp)
<figcaption>The start screen of a new chat in the seeded Demo.</figcaption>
</figure>

The start screen holds:

- **A greeting**, such as "Good afternoon, Priya", from your display name (set it on
  **Account**), else your username.
- **What changed since you were last here**, for the first hour of a visit when anything
  did (a new visit starts after 30 minutes away): "Since 09:12: 5 new cases (2 critical),
  1 of your cases changed and Wazuh quiet for 3 hours." Each part is a link that asks
  about it. Otherwise the line reads "Ask about cases, logs, metrics or this console."
- **Suggested questions**: four tiles, two by two (three in a column on a phone), each a
  question about your own data right now. A tile leads with its family, such as "New
  cases" or "Needs a person", then the question, then a short reason, such as "Escalated
  2 hours ago, risk 86". Tiles in a grid share one height: a long question is cut at
  two lines, and pointing at it (or focusing it) shows the whole question.
- **Category pills**: **Investigate**, **Hunt**, **Posture**, **Report**, **Learn the
  app**, and **All prompts**. Each opens the [prompt library](#the-prompt-library)
  filtered to that kind of question. A pill appears only when the library holds a prompt
  in its category that you may run.

### Suggested questions

The cards are computed by code from what is in the console now, under your own
permissions: no AI model builds, ranks, or words them, and building them costs nothing.
They read the platform's own records (cases, source health, campaigns, approvals, and
spend), never raw logs. Every number on a card is exact, and a card appears only when
you hold the permissions its answer needs, so a card never offers an answer you cannot
see.

| A card about | When it appears |
|---|---|
| A case that needs a person | An escalated case, one waiting for review, or an open case whose AI verdict is Needs human, that is unassigned or assigned to you; the most urgent one |
| Your cases | Open cases are assigned to you; the card says how long ago the oldest was assigned when every case's history records its assignment, else how long ago the oldest was opened |
| Response targets | SLA targets are on and open cases are past, or close to, their response target |
| New cases | Cases have opened since your last visit |
| Case volume | New cases in the last 24 hours are at least twice the usual daily level (and 5 or more above it), or half of it or less |
| A noisy detection rule | One rule created at least 10 cases, and 30% or more of all new cases, in the last 24 hours; when the rule's id is too long to show (see below), the card asks "Which detection rule created 12 of the 40 cases in the last 24 hours, and why?" and the answer finds the rule by that count |
| A campaign | A campaign is new, or has grown, since your last visit (a new one first); the card names it by one of its cases ("the campaign that includes CASE-000046"), never by its internal id, and the answer is about the campaign that holds that case now |
| A quiet log source | A log source has gone quiet or is failing its polls; the card names it by its display name, or by its id when the name does not fit, and otherwise asks "Which log source has gone quiet, and is ingestion working?" |
| AI spending | Today's AI budget, or the chat spending limit, is mostly used (needs `models:read` and `cost:view`) |
| Your shift | The start of your shift (your first visit after 8 hours or more away), or a handoff 7 to 13 hours after it |
| The week or the month | The first visit of a new week (Monday) or a new month (the 1st) |
| A chat to continue | One of your other conversations has a new answer, or a question waiting for you, from the last 24 hours |
| A saved prompt | You starred a saved prompt or promptbook |
| A hunt | An ATT&CK technique appeared in 3 or more cases in the last 7 days |
| The daily event review | A scheduled [daily event review](daily-event-review.md) finished in the last 36 hours with at least one lead (needs `hunts:read`): "Walk me through this morning's daily event review: 4 leads, 2 new." |
| Approvals | Tuning changes are waiting for approval |
| Auto-close health | The auto-close health check reports auto-close as degraded or collapsed |
| Demo Mode | Demo Mode is on |

The most urgent cards come first, cards about your own cases rank higher, and a card you
have seen three times without using it gives way to others. When fewer cards apply, the
everyday questions fill the rest: which open cases need attention first, posture now, an
executive report for the last 7 days, the Active Risk Index explained, and a tour of the
console. On a fresh install with no source and no case, the first card is "How do I
connect my first log source?".

A card names a case, rule, source or technique in its question only when no word of
that name is longer than 27 characters, so a long id (an Elastic rule id has 36
characters) never adds a line to the start screen; the card is never cut short, it asks
without the name instead. The one exception is a case without a display number, which keeps its internal
id: with case numbering switched off, no other words name one case among several. A name
the card does show is kept whole: it moves to the next line rather than breaking at a
hyphen, unless it is wider than the whole card.

Selecting a card sends its question as written, at once; nothing is typed into your
message box. A card that names a case, rule, source, or technique sends that
value to the assistant marked as data from your systems, not as your own words, so an
indicator in it is looked up with an enrichment provider only when the answer's own
lookups return it (see [What chat can read](#what-chat-can-read)). Two cards act
differently: **Continue** opens that conversation, and a saved prompt card does what
**Use** does in the prompt library. The cards are a snapshot: when a number has changed
by the time you send, or the case was closed, the answer says so.

Cards refresh every two minutes while the page is visible, and when you come back to the
window after that, but never while your pointer is over them or focus is on them, so a
card never moves under you. While an answer is being written, the cards are paused.

When an administrator has turned on row-level scope for your role, cards about cases and
the catch-up line are not shown, because chat's case lookups do not apply that scope yet
and a card must never state a count the answer would contradict.

**Hide for a day.** Point at a card (or tab to it) and select **Hide for a day** in its
corner, or press **Delete** or **Backspace** on a focused card. The next suggestion takes
its place and the other cards stay where they are. A notice "Hidden for a day" offers
**Undo**, which puts the card back where it was; while the notice shows, Ctrl+Z (⌘Z on a
Mac) on the start screen does the same. The card is hidden on the server only
when the notice closes without **Undo**; that kind of card then stays away for 24 hours.

The start screen appears with its suggestions, so nothing on it moves as they arrive;
when they take longer than about half a second, placeholder cards hold their place
until they do. If the suggestions cannot be loaded, the start screen says "Couldn't
load suggestions." with **Retry**; the message box works as usual. When there is little height, the greeting
is hidden and the rest stays.

### Catching up in an open conversation

When you come back to a conversation whose last answer is 30 minutes old or more, one
quiet line above the message box can say what changed since that answer, in the same
words as the start screen. Each part asks about it in the same conversation. The line
disappears as soon as you type, an answer starts, or you select **Hide this summary**,
and it shows at most once per conversation per visit.

### Turn suggestions off

- **For yourself:** in the message box's Options `⋯`, clear **Suggestions when a chat
  starts** (the start screen's cards and the catch-up lines) or **Suggested follow-ups**
  (the list at the end of an answer, see [Follow-ups](#follow-ups)). Each choice is saved to your
  account. With the start screen's suggestions off, a new chat shows only the greeting,
  the line "Ask about cases, logs, metrics or this console.", and the category pills.
- **For everyone:** an administrator can turn off **Suggest questions from live data**
  under **Settings → General → Chat assistant**. New chats then offer only the everyday
  questions and no catch-up line.

Suggestions store only what they need to rotate and hide cards: which kinds of card you
saw, used, or hid, as opaque keys with counts and times, and when you last visited. No
question text, value, or answer is stored, nothing of it is sent to a model or used to
train one, it is never shown to anyone else or combined across users, and it is deleted
with your account. A suggestion you send is an ordinary question, recorded and metered
like any other.

## Ask a question

Type into the message box, which reads "Ask about cases, logs, metrics or this console"
("Ask a question" on a narrow screen), and press **Enter**; **Shift+Enter** adds a new
line. While the box is focused and empty, a muted hint at the right of its controls
reads "/ commands · @ scope". The box has a quiet frame at rest and a clearer one while
you type in it.

The composer has one row of controls under the text box:

| Control | What it does |
|---|---|
| **Read-only** | Opens **What the assistant can access**: every lookup and its data source. A lookup you may not run says which permission it needs, such as "Needs permission to read sources (sources:read)", so an administrator can grant it. A lookup an administrator switched off reads "Turned off on this deployment". |
| Scope | The log source and time range in one chip, for example "Wazuh · Auto" or "Wazuh · 30d". The default, **Auto**, chooses no range and sets no outer limit: each lookup uses its own default window (see [Time windows](#time-windows)). The popover says it in one line, "Auto: each lookup uses its own default window.", with the details under **How ranges work**. The ranges are **1h**, **24h**, **7d**, **30d**, **90d**, **6mo**, **12mo**, and **All time**. A range you choose is used by every lookup whose question names no window, and is an outer limit: a question can narrow it but never widen it. **All time** never limits a question. The shift brief covers at most 7 days, and agent improvement always compares its own fixed periods. The run log shows the window each lookup used. Reopening a saved conversation restores its time range; the source starts at **All sources**. |
| `@` scopes | Type `@` to limit lookups to `logs`, `cases`, `metrics`, `intel`, `docs`, or `platform`. A scope you lack the permission for is shown disabled with the permission it needs. |
| `/` commands | Type `/` at the start for the commands below, your saved prompts, and the prompt library. |
| Token meter | Hidden until you type (or until the conversation uses half of the model's context window). Then it reads, for example, "≈ 4.1k tokens", the estimate for your next request, with a ring that shows how much of the context window that request uses; on a narrow composer only the ring shows (see [Tokens and cost](#tokens-and-cost)). |
| Options `⋯` | Model, **Type out answers**, **Suggestions when a chat starts**, **Suggested follow-ups**, Prompts (your **Favourites** or your saved prompts, **Save current prompt**, and **Prompt library…**), and Keyboard shortcuts. A non-default model also shows as a removable chip. A reopened conversation starts on the default model; each saved answer still names the model it used. On a phone, the model list and the prompts are listed inside the menu. |
| Send / Stop | Send becomes Stop while an answer is being written. |

On a narrow composer, the scope chips merge into one **Scope · n** chip, the
**Read-only** chip shows only its lock, and the model chip shows only its icon. Every
menu and popover of the composer keeps a 16 px gap from the edge of the screen.

### Time windows

A question can name any window, of any length, and the lookups use it:

- **All time**, for example "How many cases have we had in total?";
- a rolling window, such as "the last 90 days", "the last 6 months", or "the past year";
- a calendar period, such as today, yesterday, this week, last week, this month, last
  month, this quarter, last quarter, this year, last year, or year to date;
- a named month, quarter, or year, such as "September 2026" or "Q3", and a date range
  such as "from 1 March to 15 April".

When the question names no window and the scope chip is on its default, **Auto**, which
sets no outer limit, each lookup uses its own default:

| Lookup | Window without one in the question |
|---|---|
| Case counts and breakdowns, case searches | All time |
| ATT&CK coverage | All time |
| Log searches and log statistics | The last 24 hours |
| Other metrics, cost, and the audit log | The last 24 hours |
| The shift brief | The last 24 hours (at most 7 days when asked) |
| Agent improvement | Always its own fixed periods: the last 7 complete UTC days against the 28 before them |

So "How many cases have we closed as false positive?" counts every case in the store,
while "How many failed logins were there?" covers the last 24 hours. Name the window
when you mean a particular period. The chip's popover says the same: "No outer limit.
Without a window in your question, case counts, case searches and ATT&CK coverage cover
all time; log, metric, cost and audit lookups and the shift brief cover the last 24 hours.
Agent improvement always compares fixed periods."

With a range chosen on the scope chip (**24h** included, which is an outer limit, unlike
**Auto**), every lookup without a window in the question uses that range instead, with
two exceptions: the shift brief covers at most 7 days of it, and agent improvement keeps
its fixed periods. With **All time**, every other lookup without a window covers all
time, logs included. The popover names the exceptions that apply to the range you chose,
and the run log shows the window of every lookup.

Calendar periods use your organisation's time zone (the time zone of the SLA targets
under **Settings → General → SLA, priority & suppression**, UTC by default), and labels
name the zone. Case counts, metrics and AI cost count a rolling window in whole periods,
broken down or not, so every figure in one answer covers the same span and says where it
starts: "the last 90 days" is today and the 89 days before it, "last 90 days (since 15
Jul 2026)", and "the last 6 months" is this month and the five before it, "last 6 months
(since May 2026)", the current period marked as in progress. A window of hours, such as
"the last 24 hours", is counted to the minute. A breakdown whose first period starts
before the window says so, for example "Jul 2026 (from 15 Jul)". Weeks start on Monday.

When you choose a range on the scope chip, a window the question asks for is kept
inside it. A window that lies entirely outside the chip's range is refused instead of
silently replaced: the answer says the period is outside the selected time range, and you
can set the chip to **All time** or back to its default, **Auto** (neither limits a question),
and ask again. A custom date range is not offered on the chip; name the dates in the
question instead, for example "from 1 March to 15 April".

### Commands

| Command | Asks |
|---|---|
| `/shift-brief` | A shift handoff: summary, open work, key metrics, and next steps |
| `/posture` | How the SOC is doing right now, with trends |
| `/cost` | AI spend and tokens by role and model |
| `/sources` | Which log sources are silent or degraded, and coverage |
| `/hunt <indicator>` | What is known about an IP, domain, hash, or URL across logs, cases, and threat intel |
| `/case <id>` | What happened in a case, its evidence, and why it was decided that way |
| `/help <topic>` | How a part of this console works |
| `/report <template>` | Create a report from a template (see [Reports from chat](#reports-from-chat)) |
| `/compact` | Summarize the earlier messages of this conversation to make room |

A command is listed only when you may run its lookups. Commands without a value send at
once. A command that takes a value fills the composer and selects the placeholder so you
can type the value and press Enter: the value is then your own words, which matters for
indicator lookups (see [What chat can read](#what-chat-can-read)). In the `/` and `@`
menus, **Enter** chooses an item; **Tab** moves focus and never sends. Each menu opens on
its first row. Group headings stay in view as the list scrolls, and each row has its
description on a second line. Pointing at a row highlights it without scrolling the
list; the arrow keys scroll it.

`/compact` works in a saved conversation only, and only when chat runs without limits;
text after `/compact` is not sent. See [Long conversations](#long-conversations).

### The prompt library

Keep the questions you ask often, and start from the starter prompts that ship with
the product. Open the library with **Prompt library** in the `/` menu, with **Prompt
library…** in the Options menu's Prompts list, or with a category pill on the start
screen, which opens it filtered to that category. It lists your own prompts and the
read-only **starter prompts**, filtered by category (Triage, Hunt, IOC, Posture,
Reporting, and App help) or by **Favourites**, with a search box.

Select a row to use it: the prompt fills the message box (or asks for its values first).
A row's `⋯` menu holds **Save a copy**. A promptbook row says how many steps it has,
such as "3 steps", and expands to show them. Closing the library without choosing
returns you to where you opened it.

- **Save a prompt** with **Save prompt** beside one of your earlier questions, with
  **Save current prompt** in the Options menu's Prompts list, or with **Save a copy** on
  a starter prompt. **Save prompt** appears only beside questions you typed yourself: a
  question from **Ask AI**, **Ask about this**, a starter or a follow-up is not your own
  words, so it is not saved as one. Give it a title and, optionally, a category, and star it to keep it
  at the top of the `/` menu.
- **Placeholders.** Write `{name}` in a prompt, such as `Hunt for {indicator} in the
  last {period}`. When you use it, the composer asks for each value before sending; the
  values are your own words.
- **Promptbooks** are prompts that run as several questions in a row, for example
  "Triage a case": investigate, look for related activity, then write an investigation
  brief. Each step is sent after the previous answer finishes, with a "Step 2 of 3"
  counter and **Stop**. A promptbook has 2 to 10 steps, separated by a line that holds
  only `---`. Stopping a step, or a step that fails, ends the promptbook; the remaining
  steps are not sent.

You can keep up to 50 prompts and promptbooks, of up to 2,000 characters each. They
belong to your account. A starter prompt appears only when you hold the permissions its
lookups need.

### Ask AI from other pages

**Ask AI** sits beside IP addresses, hosts, users, file hashes, domains, URLs, e-mail
addresses, detection rules, and case IDs in **Cases**, **Logs**, and **Case Manager**.
Selecting it opens a new Workspace chat and asks a fixed question about that value,
worded by the server: for a host, it asks the assistant to investigate everything about
that host, meaning its related cases, its log activity over the last 7 days, and the
users and IP addresses seen with it. The question is sent at once, like a starter;
nothing is typed into your composer.
The value came from your data, not from you, so it is treated as untrusted and does
not count as your own words for indicator lookups: chat sends it to an enrichment
provider only when one of this question's lookups returned it. A value that is not a
valid address, hash, or identifier of its kind gets no chip.

The command palette's **Ask AI** is different: it only puts the text you typed into a
new chat's composer, for you to review and send.

### Source and model

Source selection is strict. When you select a source, chat uses that source or says it
is unavailable; it never silently falls back to another one. Each saved answer records
the source and model that actually served it, so changing the controls later never
rewrites an earlier answer. Choosing a model other than the default needs the
`models:read` permission.

### Live steps and Type out answers

Chat has two live modes, switched with **Type out answers** in the composer's Options
menu:

- **Live steps** (the default): every lookup appears as it runs, and the token and cost
  counter on the answer's first line (its process line) updates after every model call.
  The written answer arrives whole.
- **Type out answers**: the same, plus the final answer appears word by word.

Your choice is remembered for your account and takes effect from the next question.
Each answer records the mode it ran with. Under the switch, one line says what it does:
"Shows the answer as it is written." When an administrator has turned typed-out answers
off, or the selected model cannot stream, the switch is disabled and says why.

## Follow an answer as it runs

Every answer opens with one line, its **process line**, led by the assistant's mark.
While the assistant works, the line reads "Working", then the lookups so far, for
example "Working · 3 lookups", with the running totals at its end, for example "1.2k
tokens · $0.002" (and "≈ 310 output tokens" while the text is being written); on a
narrow screen the totals move under it. The same line names the other states, each with
its own form of the mark: "Waiting for another answer to finish", "Connection lost.
Checking whether the answer was saved", and "Stopping after the current step".

Under the process line, the run log is open while the assistant works: a timeline under
the mark, one row per lookup, or per group of lookups that ran side by side. Before the
first lookup it reads "Reading your question…", then "Choosing lookups…". A row shows:

- its status as an icon: a check when it is done, or the word Failed, Timed out,
  Denied, Skipped, or Stopped;
- what it is doing while it runs, such as "Searching logs", then what it did, such as
  "Searched logs" or "Counted cases", and how long it took;
- tokens for the effective parameters in words, each a name and a value, such as
  "Window last 7 days" or "Records Alerts", in the same order while the lookup runs and
  once it has finished; a lookup over several sources reads "3 sources", and selecting
  it lists them;
- a short result with row counts, the basis (exact, newest N, sample, or cached), and
  coverage such as "newest 200 of 1,284,113" or "3 of 4 sources answered";
- the exact query behind a disclosure, shown as untrusted code; and
- **Inspect**, once the lookup has finished (see [Inspect a lookup](#inspect-a-lookup)).

While a result is still on its way, the space it will take is kept for it, so the
answer does not jump when it arrives.

A count over a very large case store reports its progress while it runs, for example
"Counted 42,000 of 118,402 cases…", with a thin bar under it. Only a lookup that reports
its progress draws one: a log search shows no bar, because it does not know how far it
has gone. Model calls add no rows of their own; their tokens
tick on the header. While the assistant waits on the model, one row shows **Thinking**,
or **Writing the answer** when it has been asked to finish. A few quiet rows explain
what the assistant did to keep going:

| Row | Meaning |
|---|---|
| Continued the answer (part 2) | The model reached its output length and the answer carried on in another model call; the text keeps streaming and is never cut |
| Earlier messages were summarised to keep going | Earlier messages of this saved conversation were folded into a summary to fit the model's context window |
| Already ran as t2 in this question | The same lookup with the same inputs was asked for again, so its earlier result was reused instead of running it twice |
| Wrapped up after a very long investigation | The question ran for an exceptionally long time, so the assistant wrote its answer from what it had gathered |
| Waiting for another answer to finish | You, or the backend, already have the maximum number of answers running; this question starts as soon as one finishes (after five minutes it stops and offers Retry) |

When the answer is done, the last model call stays as one **Wrote the answer** row, and
a model call that failed or timed out keeps its row. When the answer's text starts, the
run log collapses in place under the process line, which then says what the assistant
did, for example "Counted cases, searched logs and more · 6 lookups · 4.1 s" (or
"Answered in 1.1 s" without lookups). Select the process line to open the run log again;
once you have opened or closed it yourself, it stays that way for the rest of the
answer.

### Leave and come back

You do not need to stay on the Chat page while an answer is being written. Leave for
another page and the answer keeps going; come back and the process line, the run log
and **Stop** pick up where they are, live, looking exactly as they did. After a page reload, a running answer is rejoined the same way.
Other open tabs of the console show the same working indicator. When you are signed in,
so does the console in your other browsers and on your other devices, and an answer you
read in one of them is no longer marked as new in the others.

While chat works away from the screen:

- the **Chat** item in the navigation shows a turning ring; an accent dot means a new
  answer you have not read, amber means a question you have not opened yet is waiting
  for your input, and red means an answer failed;
- on a phone, where the navigation sits behind the menu button, that button shows a
  small dot while an answer is being written;
- the logo can show a thin turning ring too, on larger screens (an administrator can
  turn this off, and a custom logo itself never moves);
- the browser tab title starts with **●** while an answer is being written and **✓**
  when one is ready; and
- when an answer is ready and Chat is not on screen, you get one **Answer ready**
  notice with **Open**. If the first answer in a new chat could not be completed or
  saved, the notice offers **Ask again** instead: a question you typed comes back in the
  message box for you to send, and an **Ask AI** or **Ask about this** question is asked
  again as it was, never put in the message box.

History rows show the same states: answering, needs your input, answer failed, or new
answer. With reduced motion, the ring is still and its tooltip says "Working". A Case
Manager chat keeps its transcript when you switch tabs and shows its own indicator on
the case.

## Read an answer

A finished answer reads from top to bottom:

1. **The process line**: what the assistant did and how long it took, for example
   "Counted cases, searched logs and more · 6 lookups · 4.1 s". A stopped, failed or
   partial answer leads with that word. Select it to open the run log.
2. **A notice**, when anything was unusual (see the table below).
3. **The answer**: the direct answer first, then the evidence. A short first paragraph
   (up to 280 characters) is set a size larger as the answer's **lead**, so the answer
   itself is what you read first; an answer that starts with a heading, a list or a
   table has no lead. When a block shows the figures, the text gives the takeaway and
   names at most two of them. A long answer with four or more headings starts with a
   **Contents** list, and a long answer offers **Jump to end**. An answer never ends
   with a question or an offer; suggestions go in the follow-ups.
4. **Blocks**: charts, tables, and other results (see below).
5. **The action row**: **Sources 3** (the answer's citations and console links), then
   the cost, which opens the usage card holding the tokens (an answer without a cost
   shows its token figure there instead), and "simulated" in Demo Mode. At the other
   end: **Copy**, thumbs up and thumbs down (see [Rate an answer](#rate-an-answer)), and
   the **More actions** menu (**Add answer to report**, **Add to case…**, and **Ask
   again**). On older answers the buttons appear when you point at or tab into the
   answer. While the whole answer is in the report, an **In report** chip shows before
   them; selecting it takes the answer out. On a phone the two ends swap: Copy, the
   thumbs and **More actions** come first, and Sources and the cost stay in sight at the
   end, with **In report** as its check mark alone; nothing moves into **More actions**.
6. **Follow-ups**: up to three suggested next questions, on the latest answer only (see
   [Follow-ups](#follow-ups)).

An answer about the product reads **Product help** on its process line, shown only when
no data lookup ran. An answer saved before usage was recorded shows "Usage not recorded" instead
of a zero. A figure that a lookup could not provide reads "not available". In Demo
Mode, money figures are marked "simulated".

A notice at the top of an answer explains anything unusual:

| Notice | What it means |
|---|---|
| Answered with what chat can read | Chat looked things up and answered, but part of the question is outside what its lookups can read |
| Not something this assistant can do | Nothing chat can read applies; the answer links the console page for it when there is one |
| Stopped repeating the same lookup | The assistant kept asking for the same results without making progress, so it answered from what it had gathered |
| Some lookups were not allowed | You lack a permission, or policy does not allow the lookup (for example, a private address is never sent to an outside service); the notice says which |
| Stopped | You pressed Stop; what was done is kept |
| Partial answer | A lookup or a model call failed, or the model provider stopped responding |
| Chat spending limit reached | The optional daily chat spending limit was reached (see [Tokens and cost](#tokens-and-cost)) |

**Retry** appears only when retrying can help. A quiet line under an answer says when
earlier messages were summarised to keep the conversation going.

### Questions that need your input

When a question is ambiguous and there is no sensible default, the assistant asks
instead of guessing. The answer is a short question with up to four options; choose one,
or choose **Something else…** and type your own answer. The conversation's history row
shows **Needs input** until you reply. The amber mark on **Chat** shows only until you
open the question, and when you next open Chat it starts on your newest conversation
rather than on a question you have already seen.

### Follow-ups

Under the latest answer, up to three suggested next questions sit in one short list
under the label **Follow-ups**, one question a row with a hairline between rows; an
arrow shows on the row you point at or move to. They are about something the answer shows, such as an entity, a
window, a breakdown, or a case: usually one or two that go deeper and one that widens,
for example "Investigate the top source IP in this answer", "Break this down by rule
instead", "Which of these cases are still open, and who has them?", "Explain T1190 and
whether other cases show it", "What else did this host do in the last 7 days?",
"Compare this with the previous week", or "Show the same for the last 30 days".

The assistant's own suggestions are kept only when they name something the answer
shows, so a hunt for one technique never suggests a different one. A suggestion names a
case only when the answer shows or names that case: a case a lookup merely read, such as
the first row of the shift report behind an "Open cases by analyst" chart, is never
offered. A case named in the answer counts in any numbering, including your own
template ("INC/2026/0042"). An answer about the
product, or a conversation without data, keeps at most two of them, and none that names
a case the answer does not name. A suggestion that
repeats a question already asked in the conversation, or that needs a lookup you may not
run, is left out. Suggestions are chosen by code from the answer and the assistant's own
list, with no extra model call.

Selecting a suggestion sends it as your next question; it counts as a suggestion, not as
your own words, for indicator lookups. When you skip the suggestions of five answers in a
row, only the first suggestion shows until you use one again (counted in this browser).
To hide follow-ups altogether, clear **Suggested follow-ups** in the message box's
Options `⋯`.

### When nothing matched

When a lookup finds nothing, the answer says so in words, and one-click suggestions widen
the search: a longer time window, every source, or the same lookup without one filter,
for example "Without the source IP filter", "Open and closed cases", "Any severity", or
"All sources". A longer window is offered only when it covers more than the search did:
a search of the last 30 days, counted in whole days, is never offered "Last 30 days"
again. They join the end of the follow-ups' list, one row each, starting with a muted
"Widen the search:", and stay even when you turned follow-ups off, because they only
repeat the lookup more widely. They are added after the answer, so nothing above them
moves when they appear. Selecting one sends it as your next question, for example "Show the same without
the source IP filter".

### Charts, tables, and other blocks

Each block sits on a soft tinted panel, like a dashboard panel, with its title, a
caption under it and its `⋯` menu at the top; prose and notes sit on the page itself. A
**Brief** is a document on a panel of its own, with a larger title and its section
headings. Key figures are the dashboards' strip tiles, divided by thin lines. While
blocks are still loading, each one's panel is already drawn at the height the block
will take, with its own title, so nothing below it moves when it arrives.

Numbers in blocks come only from lookups. The model chooses which result to show and
how, but it never writes the numbers, so every chart is backed by a lookup in the run
log. Each block shows its title and a caption with the window, the source, and how the
number was counted (for example "6,438 cases · exact"). The first line of its `⋯` menu
says who produced the values: **Measured by a lookup** for values read from a connected
system, **Computed by code** for values the platform computed, and **Stated by the
model** for text the assistant wrote, such as a brief's narrative or a callout; such a
block also says "Values stated by the model, not measured" under it. A chart, table, or
key figure is never AI-written. When a block shows the top N of a larger total, its
caption says so.

When several blocks in a row share the same caption parts and the same time, the answer
states them once, in a quiet line above the first block, for example "44 cases · exact ·
last 24 hours · as of 11:13", and each block's caption keeps only what differs. A
printout, an export, a report item, and the expanded view keep each block's full
caption, because a block can travel alone.

Cases are named by their case number and title. A case without a number shows its title
followed by a short form of its ID (the full ID is in its tooltip). Verdicts, statuses,
and kinds read in words, such as "True positive", "Open · awaiting analyst", and "IP".
A case card's status history reads each move and its reason in words, such as "Open to
Escalated" with "Automatic close of a confirmed threat is off (by the system)"; a reason
an analyst wrote stays as written. An answer saved by an earlier version reads in the same
words. A detail on any other timeline, such as an audit timeline's result, is shown as
written even when it reads like a status reason. An answer saved before a case had a
number shows a short form of its ID, with the full ID in its tooltip, and still links to
the case. A case card's **Rules** fact names each of the case's rules (up to five), and
each opens its [rule sheet](#rules-in-an-answer) over the case's own window, with "From
CASE-000214" in the sheet's header. A rule that cannot be carried exactly, and every rule
in an answer saved before this version, is plain text.

Figures in an answer's text read the way its blocks show them, so one figure never
appears in two forms: a rate is a whole percent from 10% up ("78%"), with one decimal
under 10% and "<1%" for a sliver, rounded half up; a change in a rate is in points the
same way ("+36 points"); an average risk reads "7/100". The run log's step summaries
write a rate the same way ("FP rate 76%").

Case counts in chat are exact across your whole case store, however large: chat never
presents a sample as a total. If the store fails part-way through a count, the answer
says how much was counted instead of showing a smaller number as exact.

Block types include key-figure groups (the Active Risk Index tile shows a small gauge
beside its figure, with the band, such as "High", above "/100"); bar,
grouped bar, horizontal bar, stacked bar, line, area, donut, sparkline, and funnel
charts; heatmaps; tables; case lists; timelines; entity cards; ATT&CK technique cards;
query blocks; and guides with console links. An entity card opens with the value itself
in a fixed-width chip, with **Copy**, its kind and its verdict, and "First seen ... last
seen" under it; below, its facts and **Investigate** sit beside the risk gauge and the
counts (on a narrow card the counts go under the facts). A **comparison** sets two or more periods
side by side, for example this quarter against the last: tiles with the absolute and
percentage change, grouped columns, and a table. A change from zero reads "new", never
infinity, and a figure based on fewer than 20 cases is marked as a small sample. A
**Brief** groups several results into sections, for example for a shift handoff. Its
title reads "Brief: {title}" (unless the title already says brief), its window is stated
once, and it shows a **Contents** control from four sections. An infographic Brief leads
with key figures and trend lines and lays its charts out in a grid.

Charts over time read in calendar terms, day first as the rest of the Console writes a
date: months as "Mar 2026", and a weekly chart's ticks as the day each week starts
("30 Mar"), with the ISO week in the tooltip and the table ("Week of 30 Mar (W14 2026)");
a week the window cuts says so in the same day order ("Week of 30 Mar (W14 2026) (from
1 Apr)"). On a chart finer than a day, the first tick and each tick that starts a new day
carry the date ("2 Nov 12:00"), and later ticks on that day only the time. A range reads
"to" between its ends ("2 Nov, 18:00 to 24:00 UTC"). Charts name their time zone and draw the current period
lighter with "(in progress)". A time chart has one row of controls above it:
**Group by** on the left, and the zoom hint ("Drag to zoom"), the zoomed range, and
**Reset zoom** on the right. On a time chart you can:

- **Group by** a coarser unit, such as days into weeks or weeks into months, when the
  data allows it; the table, Copy data, and the downloads follow the grouping shown.
- **Zoom** a line or area chart: drag across it, or select one point and Shift-select
  another; with the keyboard, Shift+←/→ then Enter. **Reset zoom** shows the whole
  series again.
- **Hide or show a series** by selecting it in the legend; at least one stays visible.
  The legend counts each series: a chart of severities names each with its severity's
  symbol and word, followed by its total over the chart, such as "Critical 16"; any
  other series keeps its colour swatch, followed by its total when the chart counts
  things. Totals come only from the numbers the chart holds; point at a total, or move to
  its legend entry, to see how it is added up.
  When every line is labelled at its end, the chart draws no legend, and **Series** in
  the block's `⋯` menu shows or hides lines instead.

All of these change only the view of the same numbers; nothing is looked up again. A
horizontal bar shows its value just after the bar, and a donut's legend sits beside it on
a wide card and under it on a narrow one.

At rest a block in **Triage → Workspace → Chat** shows only its `⋯` menu.
**Add to report** appears beside it when you point at or tab into the block, and stays
while the block is in the report. The menu:

| Action | What it does |
|---|---|
| Add to report | Adds the block to this conversation's report, or removes it (also beside the menu, see above) |
| Expand | Opens the block in a wide view |
| Full width | Lets the block use the whole conversation width (offered when there is room to gain) |
| Show as | Switches to another view of the same numbers, such as bars as a donut. Only views that tell the truth are offered: a donut or stacked bar appears only when the parts add up to a whole. A severity breakdown also offers **Rules by level** when a rule falls in two or more levels (see [Severity breakdowns](#severity-breakdowns)). |
| Series | Shows or hides each line of a chart whose lines are labelled at their ends |
| Show table / Show chart | Flips between the chart and its data |
| Copy data | Copies the rows as tab-separated text. Indicators are defanged by default (`hxxp`, `[.]`), and the menu has a toggle. |
| Download CSV / Download JSON | Saves the block's data. CSV cells that look like formulas are neutralised. |
| Download PNG / Download SVG | Saves the chart as shown, with its grouping, zoom, and hidden series stated on the image |
| Copy query | Copies the exact query behind the block |
| Open in Logs / Open in Cases | Opens the console view of exactly this data, with the same query, source, and absolute time window. Offered only when the console can show the same filter. |

A list of cases names each case by its case number (**CASE-000045**) in **Show table**,
**Expand**, and **Copy data**, as the list does, and its link opens that case. Each row
reads the case's severity, its status with its symbol, the case number and title as a
link, the AI verdict in words, its risk score with a short bar, and when it was opened. On a
wide card each row with a case number is one line, and a long title is cut at the end (point
at the case to preview it whole); on a phone the title wraps. A case without a number shows its case ID. The CSV writes the number under **Case** and adds a
**Case ID** column with the internal ID, so other tools can match it; JSON keeps the
stored values.

A table shows ten rows inline, and **View all** opens the rest. Cells read as they do
elsewhere in the console: a case status with its symbol and words, a case as a link to
it, a risk score with a short bar in its band's colour, and indicators, hosts and codes
in a fixed-width font. Times read compactly, such as "15 Dec 05:25:41", with the zone in
the column header ("Time (UTC)"); the year is shown only when a time falls outside the
current year, and the tooltip gives the full time. A long name in a fixed-width font may
wrap after an underscore. The last text column wraps to two lines (the whole text is in
its tooltip) before a wide table scrolls sideways inside its panel; the page itself never
scrolls sideways. A table of log records ends each row with an open button, named
**Open alert**, **Open event** or **Open record** with the row's time; it stays in view
while the table scrolls, with a thin line and a fade where the rows pass under it.

**Log records by kind.** A table of log records from your sources has a **Kind** column
that names each record in the same words as [Logs](logs-search.md): **Alert**
(a bell symbol), **Event** (an activity symbol) or **Undeclared** (a dashed circle), by
how the source's feed was declared. "Event" means an event log record, not an alert. A
run log row that searched only one kind reads it as a token, such as "Records Alerts".
When the rows of a table hold two kinds or more, **Rows shown** above it narrows the
table to one kind (**All kinds**, **Alerts**, **Events**, **Undeclared**, each with its
count). It counts only the rows the table holds, its newest records, not everything the
search found: the caption gives the total. The choice is not saved, and Copy data and
every download keep every row. When the assistant counts records by kind, the answer
shows **Records by kind**: one bar split by kind and, for each kind, its count and its
share of the total (shares add up to 100%; select a share to see how it was
rounded); its `⋯` menu still offers the table. On a
phone, a table of log records reads as a list instead, one record a few lines high: the
kind and the time, then the rule (or the message), then the addresses, the port and the
source. Selecting a record opens it, as the open button at the end of a table row does. A cell with no value is
left blank (a screen reader reads "None", or "Not measured" for a number), and a list of
ATT&CK techniques in a cell shows one chip per technique. A lookup that returns
no rows adds no empty chart or table; the answer says so in words. A count of zero is
still a figure and is shown, and a duration of zero reads in its unit, such as "0 min";
a duration measured in minutes or hours that is under one second reads "< 1 min". You
can also ask for a different view in words, such as "show that as a donut" or "now by
host": the assistant reuses the earlier lookup or its stored result.

### Rules in an answer

Every rule name in an answer opens that rule's picture, the rule sheet:

- a rule row in a table: select the name, or anywhere on the row;
- a rule bar in a chart: click it, or move to it with the arrow keys and press Enter
  (the tooltip says "See this rule's alerts and cases");
- a rule in a [severity breakdown](#severity-breakdowns);
- a rule in a case card's **Rules** fact (over the case's own window).

It is the same sheet every rule name in the Console opens: the Case Manager facts, a Logs
row's details, Auto-tuning, Precedent by rule in health diagnostics, the Cyber Defence
Center's top signatures and the dashboard rule widgets. Rule names that open it carry a
dotted underline at rest, solid on hover and focus. Opening another rule replaces the
sheet; Esc closes it and puts focus back on the rule you clicked. While it is open, the
row or bar you opened it from stays marked, and the keys you type stay in the sheet.

- **Header.** The rule as written, where you opened it ("From your answer", "From
  CASE-000214", "From Logs"), the window (the answer's or the case's window, or the last 3
  days) and the source when the sheet is filtered to one. A window of minutes or hours,
  such as a case's own window, names its times in UTC, such as "Oct 29, 12:14 to 12:17
  UTC", and the Alerts figure reads the same label. When you pick another window, a
  screen reader hears what it now shows once the figures arrive, for example "Last 7
  days: 381 alerts from this rule." The sheet calls the rule's matched records alerts,
  events or records, by what they are: alerts when every one comes from an alert feed,
  events when every one comes from a feed that declares the events role, records when they
  are mixed or not known (a source or feed that declares no role). The figures, headings,
  empty lines and actions below use the same word.
- **Key figures.** Alerts in the window, with "≥" and "At least this many" when part of
  the count could not be counted exactly (the note under the chart says why). Cases,
  Still open ("of N cases") and Analyst outcome count every case the rule ever opened, all
  time, the same cases **Show the N cases** lists. Still open appears once the rule has
  opened a case, and counts open Event activity too; before that, Cases reads 0 and Analyst
  outcome says "no cases from this rule". Analyst outcome counts only what an analyst decided: confirmed, benign, and not
  graded (cases no analyst classified, including cases closed by an analyst policy or
  closed without a classification). The AI verdict is never counted as an analyst
  outcome. Under the figures: when the rule was last and first seen, in UTC.
- **Actions.** **Open all N in Logs** opens Logs filtered to exactly this rule over the
  same window; the number appears only when the count is exact, otherwise the button
  reads **Open in Logs**. Logs reads at most 90 days at a time, so over a longer window
  the button reads **Open the last 90 days in Logs**, with no number. When the rule's
  last alert is older than those 90 days, it reads **Open 90 days up to the last alert in
  Logs** (or **Open up to the last alert in Logs** when the window starts less than 90
  days before that alert), so Logs never opens on a view without the rule's alerts. A
  line under the button says why, and a screen reader hears it with the button. **Show
  the N cases** opens the Cases list filtered to the rule.
  **Ask AI about this rule** starts a new chat with the rule as the question's subject, an
  ordinary chat question metered like any other. It appears when the rule is a single
  identifier, such as `ssh_bruteforce`; a rule name with spaces, such as "Web scanner user
  agent detected", has no Ask AI yet. Following an action closes the sheet.
- **Sections**, each with its own access line ("You do not have access to log sources.",
  "... to cases.", "... to detection rules.", "... to tuning."):
    - **Alerts over time by severity** (or events or records, as above), captioned
      "exact", "sampled" (drawn from each source's newest 200 events) or "not exact" (a
      source did not answer, or a store answered in part), with the reason underneath;
    - **Top source IPs** and **Top targets**, with the same captions;
    - **Latest alerts** (or events or records): the newest 5, shown to you only and never
      sent to the assistant;
    - **Cases from this rule**: the newest 5, by case number, with status and the AI
      verdict;
    - **About this rule**: defined in the source SIEM, or "A suite rule, <name>, enabled"
      (or disabled) with **Rule settings**; its tuning state ("False-positive rate at
      least N%, from N analyst-graded cases", or "No analyst-graded cases yet"); and its
      analyst policy.

When no source holds an alert from the rule in the window, the sheet says so once,
naming where it looked ("in the log sources the Console can search"), and leaves out the
alert lists. When no log source can be read at all it says that instead and offers no
Logs view. The sheet stays open while the page behind it refreshes; in Logs the live tail
pauses while it is open and resumes when you close it. If the rule view itself cannot be
loaded (an older tab after an update, or offline), the sheet says "The rule view could
not be loaded. Reload the page to try again." with a **Reload page** button, and the page
behind it is kept.

A block the model wrote never links, and a rule name the server could not validate is
plain text.

### Logs and Cases opened from an answer

**Open all N in Logs**, a severity level's Logs view and a rule's Logs link open the Logs
page with exact filters, shown as removable chips:

- **Rule is** `<rule>`: the rule exactly as written, spaces and any letters kept. While it
  is set, the Rule column is left out, because every row has that rule.
- **Severity is High**, or **Severity High or above**.

Above the table, Logs states how many events matched across your sources over the window
it read, such as "381 events · last 3 days" (after you pick another range, the new one),
or "At least 1,000 events · last 3 days" when a source could only be filtered after
reading its newest events (a live-tail buffer) or did not answer. It never counts the rows
on screen, and a screen reader hears each new count. Beside it, which sources applied the
filter exactly: "Sources: all 5 that support browsing", or, for example, "Sources: 4 of 5
applied the filter exactly; filtered after a bounded read: Syslog lab". Removing a chip
keeps the rest of the view and reads again. Removing the last chip keeps the link's window
and source, so the view still reads that window, and focus moves to **Browse all logs**; a
link that carried only filters returns to the plain browser, with focus in its search box.
**Browse all logs** drops the link and puts focus in the search box. Logs reads at most 90 days at a time: a
link over a longer window, such as a rule from an answer about the last 6 months, keeps
its filters and shows the last 90 days of that window, and a line under the window says
so. Opened from an answer, the header offers **Back to answer**, which returns to that
answer in its conversation (**Back to the case** from a case's chat), for that one view:
reached from the answer itself or through an action in its rule sheet. It stays while you
remove chips there. Opening a rule sheet and closing it again does not count, and once you
move on to another page, or open another link from Logs itself, it is no longer offered.

**Show the N cases** opens Cases with the **Rule** filter set. The list then holds every
case of that rule, read from the server, not only the newest cases loaded, so the count
beside the title, the summary tiles and their tooltips cover that rule's cases ("30 from
this rule"). A rule with no cases reads "No cases from this rule", with **All rules** to
go back to every case. **Filter by rule** lists the rules of the cases loaded so far;
choose **All rules** to clear it. Choosing or clearing a rule keeps your other filters,
such as **Assignee**: when none of the rule's cases match them, the list reads "No cases
match your filters", and the cases you filtered for come back with **All rules**. A saved
view keeps the rule.

### Investigate an IP, user or host in your logs

Ask for everything your logs hold about one value, for example:

- "Investigate all logs from 198.51.100.77"
- "Show the raw events for this IP" (after an answer about it)
- "Investigate everything about appsrv02"
- "Which hosts and users did it touch?"

The value can be an IP address or network (CIDR), a user, a host, a domain, a file hash
or a URL. Chat looks it up in **every field where that kind of value appears**, not only
in the source IP field: for an IP that is `source.ip`, `destination.ip`, `client.ip`,
`server.ip`, `host.ip` and `related.ip` (plus each source's own mapped fields), so an
address is found whether it sent the traffic, received it, or is only recorded beside it.
On an Elasticsearch source the search runs in the source itself; other sources read their
newest events and keep the matching ones, which the answer says. OpenSearch and Wazuh indexer
sources cannot be read yet.

One lookup (**Investigated an entity**) answers with:

- **Entity**: how many records hold the value (the count reads **Records**: alerts,
  event logs and undeclared records alike), which sources answered, and the first and
  last time it was seen within the window. First seen is given only when every source
  counted every matching event; when a source could only read its newest events, the card
  reads "First seen: not known" instead of a date that is only the oldest event read.
- **Matched as**: how many records hold it as Source, Destination, Client, Server, Host,
  User or only in the related fields. One record can hold a value in two roles (a web
  request records the client both as Source and as Client), so these counts overlap and
  are not added up.
- What it touched: the top destination and source addresses, destination ports, hosts,
  users, domains, URL paths, processes and outcomes, without the value itself (Matched
  as counts it; a network leaves out every address inside it). A field the source does
  not record reads "not available in this source", and a field it records that no
  matching record holds reads "no value in the matching events", never an empty list.
- **Records over time by role**, a line per role. The run log ("12 records matched the
  IP") and the answer ("leads with 7 records") count records too; a profile whose records
  are all of one kind says alerts or events instead.
- **Records by kind**, when the records hold more than one kind: Alert, Event and
  Undeclared, in that order (see [Alerts, event logs and undeclared
  records](#alerts-event-logs-and-undeclared-records)).
- **Matching records**: the newest records, with their Kind, Matched as, Source IP, Dest IP, Port, User,
  Host, Rule, Action, Outcome and Message. Select the open button at the end of a row
  (**Open alert**, **Open event** or **Open record**, with the row's time, by the row's
  kind), or the row itself, to open the whole record in a side sheet, read again from its
  source: every field as a searchable tree, with **Copy JSON** and **Download**. When a
  source no longer holds the record (a live-tail buffer keeps only its newest records, or
  the retention removed it), the sheet says so.
- One **Query** block per source that searched for the value: the readable query (KQL),
  and **Query DSL**, the request body the source actually ran, to copy into Kibana Dev
  Tools or your own scripts. **Open in Logs** opens the Logs page on exactly that
  population, with an "IP is 198.51.100.77, any role" chip you can remove. A source that
  can only match the value in its newest events ran no query that holds it, so it has no
  Query block; its rows still name it in the Source column.
- **Related cases**: the cases whose entity is that value (with `cases:read`).

**Time window.** An entity question reads the **last 7 days** unless you name a window
("in the last 30 days", "in September") or pick one in the composer, and the answer says
"in the last 7 days". When nothing matched in 7 days, chat widens the search once to the
last 30 days and says so.

**What is exact.** On an Elasticsearch source the counts, Matched as, the top values and first
and last seen cover every matching record in the window. A source that
matches the value on its newest events reads "at least" and gives no first seen. The
**Matching records** table lists the newest 200 at most, so "all logs" means all of them
counted and the newest shown; **Open in Logs** shows the same filter. When a source could
only answer in part (it timed out, or capped its count), the figure reads "at least". A
`search_logs` lookup over a very busy value counts at most 10,000 records quickly and then
tries the exact count within the lookup's own time; when that does not finish, the answer
says "at least 10,000" and that Investigated an entity counts it exactly.

**A network on text fields.** A network (CIDR, such as `203.0.113.0/24`) can only match
fields the source maps as `ip`. When a source maps its address fields as `keyword` or
`text`, chat does not report zero events for it: it says the source was not searched and
why ("a network (CIDR) matches ip-typed fields only..."), and does not widen the window.
Ask about a single address instead, or map the fields as `ip`
(see [Chat finds nothing for an IP, user or host](../operations/troubleshooting.md#chat-finds-nothing-for-an-ip-user-or-host-that-is-in-your-logs)).

**Case of domains and hashes.** A domain or a file hash matches whatever its case in the
logs (`EVIL.example` and `evil.example`, an upper case SHA-256), on every source.

**Audit.** Every read of a log source writes its own `ES_QUERY` row in the audit log, also
when the source timed out or failed: the source, the query it was sent (KQL), the window
read (`read_window`, `read_from`, `read_to`) and how the read ended ("read 2 of 2: Main
SIEM, last 30 days (widened): 4 events"). A widened question writes a row for each window.

The model never reads the table, the messages, the Query DSL or the raw events: it gets
the counts, the top values and at most five sample rows of nine identity fields, all
treated as untrusted data. Case Manager chat offers the same lookup.

### Alerts, event logs and undeclared records

Every log row, count and entity profile chat reads carries the record's **kind**, from the
role its feed declares on the source:

- **Alert**: a detection a SIEM, an EDR or a rule already raised, from a feed declared as
  alerts.
- **Event**: raw activity, such as a sign-in, a connection or a process, from a feed declared
  as event logs.
- **Undeclared**: the feed (or the source) declares no role, so it is not known whether the
  record is an alert or an event. Chat never calls these records alerts or events: it calls
  them records and says their feed declares no role.

Ask for one kind by naming it: "how many alerts did that address trigger" counts alerts only,
"show the event logs for that user" reads event logs only, and a question that names neither reads
every kind and gives each kind's count when more than one appears. A count over more than one
kind says **records** (in the answer, the run log and the block titles, such as "Matching
records", "Records over time", "Records by severity" and "Records compared"); it says
**alerts** or **events** only when every record it counts is of that kind. A count that names
no kind and is not grouped by kind does not learn the kinds it counted, so it says records
even on a source whose feeds hold one kind; ask for alerts or event logs by name, or for a
count by kind, to have them named. The log tools take a
`record_kind` filter (`alert`, `event`, `undeclared` or `any`), and a count by kind
(**Records by kind**, dimension "Record kind") is exact on a source that can count it in one
request. A table lists the kind in its **Kind** column, with the same glyph as the Logs page:
a bell for Alert, a pulse for Event, a dashed circle for Undeclared.

A case answer says where the case came from: **Opened from** reads Alerts, Event logs, Alerts
and event logs, or "Not known (an older case, or a feed that declares no role)". Case questions
can filter by origin, and case counts group by it.

**Declare a feed's role.** Open the source's page, the **Feeds** tab, and set each feed's role
to Alerts or Events (see [Feeds and mapping](../sources/feeds-mapping.md)). Until then its
records read Undeclared in chat, in investigations and on the Logs page.

**Open in Logs for alerts, Copy query for event logs.** An answer filtered to alerts opens Logs
on the same alerts (`@role:"alerts"`, the records whose feed declares the alerts role), with its
source, entity, rule and window, and each level of a severity breakdown of alerts opens that
level's alerts. An answer filtered to event logs or to undeclared records offers **Copy query**
(the query the source ran) instead: in Logs, `@role:"events"` also matches records whose feed
declares no role, so a link would show more records than the answer counted. An alerts answer
that read a push source's in-memory events offers Copy query too, because Logs reads those
records' role from the source's role as it is set now, which can differ from the role a record
arrived with. An alerts answer over several sources offers no Open in Logs when one source's
index list could not be read at the time, since Logs may list that source's alerts when you
open it. A hunt read with a condition in the Logs query language (`where`) offers Copy query as
well. An answer over every kind keeps its Open in Logs link. Logs reads `@role:"alerts"` against
the feeds' roles when you open the link, so after a feed's role changes, a saved answer's link
shows the alerts the feeds declare then. Logs counts the records of an alerts link as alerts
("132 alerts", **Alerts over time**).

Every log read chat makes is written to the audit log before it is sent to the source. When
the audit log cannot be written, the read is refused ("not read: the audit log could not be
written") rather than made unaudited. A shared per-source read limit keeps chat ahead of
investigations; a read refused by it says "not read: the source was busy".

### Hunt for a behaviour

Ask for a hunt ("Hunt for password spraying this week", "Is anyone signing in from networks
they never used?", "Run the hunt hunt-web-tier-scan over the last 7 days") and the assistant
runs a hypothesis hunt with four read-only tools whose queries are built by code:

- `hunt_analyze`: one hunt primitive over your event logs (`distinct`, `sequence`,
  `first_seen`, `rare` or `sample`), with conditions in the Logs query language;
- `run_hunt`: one of the six built-in [library hunts](../intelligence/hunt-library.md), with
  its outcome, its candidates, the record kinds it read, its data gaps and the native query
  sent to each source;
- `hunt_library`: the built-in hunts and whether each source has the fields they need;
- `hunt_reports`: the [daily event review](daily-event-review.md)'s reports and leads, read
  from Agentic SOC's own store (no log read; needs `hunts:read`).

A hunt answer opens with its outcome, marked as the assistant's reading: "Hunt outcome:
Validated. Found what the hypothesis describes." (or Invalidated, Inconclusive, Failed (no
data)). When the turn ran a library hunt and the hunt's own outcome differs, the callout adds
"The hunt's own outcome was invalidated."; it then shows the findings and a **Data gaps**
block when a source lacks a field. "No candidates" is never "no threat". The **Hunt**
category of the prompt library holds six hunt promptbooks. See
[Threat hunting](threat-hunting.md) for the loop, the primitives and the limits.

### Severity breakdowns

In **Triage → Workspace → Chat**, a question such as "Show alerts by severity for the
last 3 days" answers with a severity breakdown, titled **Alerts by severity** because the
question counts alerts only: a table of the five named levels in a fixed order (Critical,
High, Medium, Low, Info), zeros included. A question that names no kind, such as "Show
log records by severity", counts every kind under **Records by severity**.

| Column | What it shows |
|---|---|
| Severity | The level, with the raw source values it holds, such as "High (73, 8)"; its help tip names each source's scale ("73 on a 0 to 100 scale and 8 on a 0 to 10 scale") |
| Records, or Alerts or Events when the question filters by kind, or Cases | How many fell in the level |
| Share | Its share of the records counted, to one decimal, such as "0.0%" |
| Trend | A small line over the window; dots when there are fewer than five points |
| Top rules | Up to three rule names with their counts, each opening the rule sheet, then "+7 more rules" |

- **One ladder for every source.** Each event's raw severity is read on its own source's
  scale before sources are merged, so a Wazuh 0 to 15, a QRadar 0 to 10 and a 0 to 100
  source land in the same five levels. The footnote says so.
- **Open a level** with the chevron in its first cell (a button: Enter or Space). The
  opened row lists the level's rules (up to 20, then "+N more rules"), each with its count,
  its rule sheet and a Logs view of that rule at that level, then the level's own Logs
  view, which keeps the breakdown's rule, text and entity. A breakdown of alerts opens the
  level's alerts (`@role:"alerts"`), unless it read a push source's in-memory events (and, over
  several sources, only each source's own view when one source's index list could not be
  read); a breakdown of event logs has no level Logs views.
- **Split by**, in the block header when the answer carries more than one split (on a
  phone or in the Case Manager column, in the block's `⋯` menu, so the title keeps the
  full width): None, Rule or Source. Source swaps the Top column for the top sources, and
  an opened level then lists its sources. **Host** is listed but not available ("Ask
  again to add it"). Switching never looks anything up again and never calls the model.
- **Rules by level.** When a rule falls in two or more levels, **Show as** in the block's
  `⋯` menu offers a matrix: rules down the side, levels across. In an events breakdown
  each count opens those events in Logs; a cases breakdown's counts are plain numbers.
  **Split by** is not offered with the matrix. It takes the wide lane; on a phone it shows
  as the levels table.
- **Honest counts.** When the levels do not cover every event, the caption says so, for
  example "1,000 of 2,500 events sampled, newest 200 per source", and says both when some
  sources were counted exactly and others sampled. Shares are then of the events counted.
- On a narrow card (a phone, the Case Manager column) Trend and Top rules drop; open a
  level to see its rules. On a phone, a level with more raw values than its line can hold
  wraps them inside its badge, and the help tip stays beside it.
- **Cases over time.** A trend of cases by severity, such as "Cases by severity per day
  this month", draws the same five levels, Critical to Info, zeros included, even when
  the question asks for the top few. Cases with no readable severity get their own
  **No severity** line while there are any.
- Reports, print and the exports (CSV, Word, Excel) carry the plain table: each level
  with its raw values, its count, its share and its top rules.

### Sources, citations, and console links

**Sources** on an answer's action row lists what it relied on:

- **Help Center citations** (`D1`, `D2`, …) open the matching section of the Help
  Center for your installed version.
- **Case citations** show the case's number; select one to open the case in Case
  Manager. **ATT&CK citations** show the
  technique ID and name. **Knowledge citations** show the retrieved excerpt as
  untrusted text and never link.
- **Console links** open the page or Settings section the answer refers to, such as
  **Settings → Security & access → Users**. When you lack the permission for a
  destination, it appears as plain text with the permission it needs.

The assistant can cite and link only destinations the server recognises; it never
writes its own links.

### Inspect a lookup

Select **Inspect** on a finished lookup in the run log to see exactly what it did, in a
side panel. There is one panel for the whole conversation: inspecting another lookup
replaces what it shows. On a wide screen it opens beside the conversation, which stays
usable, whenever at least 640 px of the conversation stay uncovered; otherwise it opens
over it, and closing it returns you to the lookup you inspected. Its header names the step and what the lookup did, such as "Step 2: Searched
logs", and states its status and time once:

- **What was sent**: which lookup ran, its parameters, and the exact query as it ran;
  the lookup is named in words with its tool name in muted text, such as "Search logs
  (search_logs)";
- **What the model saw**: the result as the model received it, which is counts, top
  values, and a few sample rows, never raw log records;
- its rows and tokens, under a heading that names what it holds, such as "Sources and
  tokens".

Queries and results keep their lines and scroll sideways on a narrow screen.

Everything in the panel came from logs or the model, so it is shown as plain text, and
invisible or look-alike characters are written as visible escapes (such as `\u200b` for a zero-width space) so
"admin" with a hidden character never looks like "admin". **Retry step** asks again in a
new question, for a lookup that failed, timed out, was stopped, or was skipped. **Explain
this step** asks the assistant what the lookup did and why. Results are kept for your
100 most recent saved answers; for older ones the panel says the result is no longer
stored.

### Rate an answer

Use thumbs up or thumbs down under an answer. A thumbs down can carry a reason (Wrong,
Incomplete, Slow, or Other) and, with **Add details**, a comment of up to 1,000
characters. Rating an answer again replaces your earlier rating, and a reopened
conversation shows the ratings you gave. Ratings belong to your account and are
recorded in the audit log without the comment; they are never used to train a model,
and they never change a case. Ask chat "how have my chat ratings looked this month?"
for your own totals.

### Add an answer to a case

**Add to case…** (in **More actions**) posts a Workspace answer to a case's discussion
thread as your own comment. Pick the case by ID or by searching, read the exact comment
that will be posted, and select **Post comment**. The comment holds your question and
the answer text, with the sources the answer cited listed at the end. For an answer to
an option you picked, the question reads as your original question and the option, for
example "Show me the trend → Cases". Charts and
tables stay in chat, and mentions in the answer notify no one. A very long answer is
shortened to fit the case thread, and the dialog says so. Posting needs the
`cases:comment` permission and never changes the case's status, verdict, or
disposition. Nothing is added to a case without this confirmation.

## Tokens and cost

Chat shows token use and cost before, during, and after each question.

- **Before you send:** once you start typing, "≈ 1.2k tokens" is the estimate for your
  next request: the system instructions, the part of this conversation that will be
  sent, and your draft, at about four characters per token. With an empty message box
  the meter stays hidden until the conversation uses half of the model's context window.
  After the first answer in a conversation, the estimate is calibrated against what the
  model actually counted. The ring beside it shows how much of the model's context
  window that request fills, for example "12%". Point at either, or select the estimate,
  for the breakdown, the projected cost, the model's context window, and this
  conversation's totals. The card's history line says what the next request replays:
  "History: none yet" in a new chat, "History: 3 exchanges, summarised near the limit"
  when chat runs without limits, or "History: summary of earlier messages" after
  `/compact`. When chat runs without
  limits, a long saved Workspace conversation is summarised automatically near the
  limit, so the chat keeps going; there is no hard cap. In Case Manager chat, in an
  unsaved conversation, and when an administrator has set per-question limits, only
  the newest exchanges that fit are sent instead (see
  [Long conversations](#long-conversations)); the card's note about automatic
  summaries currently appears in Case Manager chat and in an unsaved conversation too,
  where it does not apply.
  It is an estimate: lookups add their results to later model calls, so a question
  that runs lookups uses more than its first request.
- **Daily AI budget:** the same card shows today's AI spend against the daily budget,
  when one is set and you may see it. Automatic investigations count against that
  budget; chat is recorded in the cost ledger but is not paused by it.
- **While it runs:** the answer's process line updates after every model call.
- **After it finishes:** the action row shows the exact cost; select it for the usage
  card, which holds the tokens. On a phone the cost stays in sight at the end of the
  row. The usage details list input, cached input, output, and
  total tokens, search-embedding calls, model calls, cost, model time, the model, the
  sources queried, and whether any figure was estimated (`≈`).
- **For the conversation:** the first line of the thread `⋯` menu, for example "This
  chat: 12.4k tokens · $0.03".

**Chat is not limited by the AI budget, daily or monthly.** That budget protects
automatic investigations: when it is close or used up, one alert above the composer
says what happens to them (they pause, and new cases wait for an analyst, when the
budget is set to block), and chat keeps answering. Chat's spend does not count against
the daily or the monthly budget, so asking questions never pushes investigations to a
human. Every chat model call is still
recorded in the usage ledger with its cost, and **Analytics → Cost** shows it.

An administrator can set an optional **daily chat spending limit** under **Settings →
General → Chat assistant**. Once today's chat spend (since 00:00 UTC) reaches it, chat
starts no new model calls: a new question gets the notice "Chat spending limit
reached" without a model call, and an answer that was already being written stops where
it is and says so. A question about the product is still answered from the Help Center
at no cost. The limit is off by default, and it is chat's only spending limit: there is
no monthly chat limit.

Money and budget figures need `models:read`, and today's spend also needs `cost:view`;
without them the meter shows tokens only. Report summaries are not chat questions:
each one is a metered call that counts against the daily AI budget.

## Stop, retry, and ask again

While an answer is being written, **Send** becomes **Stop** (or press **Esc** in the
composer). Stopping is handled by the server: no new lookup starts, a model call in
progress is abandoned at once (and still recorded in the usage ledger), and the answer
is saved as **Stopped** with whatever was completed. When an administrator has set
per-question limits, a model call in progress finishes instead.

- **Retry same request** repeats a failed request without billing it twice.
- **Ask again** sends the same question as a new request.

Answers are never cut short: when the model reaches its output length, the answer
continues in another model call and keeps streaming. There is no **Continue** button.

When the browser reports that you are offline, a quiet line above the message box says
"You seem to be offline. Sending may fail until the connection is back." Send still
tries, because the browser's signal can be wrong (a local Demo still answers with the
network off): a question that fails offers **Retry same request**. Nothing is sent by
itself when the connection returns.

If the connection drops, chat rejoins the answer and shows it when it is done. Closing
the tab does not stop a question: the answer is saved and appears when you return. If
an answer could not be saved after the model was billed, chat says so and offers **Ask
again**, which is a new, billed request.

An answer runs only while its session and access last. Signing out, or ending the
session in **Sessions & activity** (yourself or an administrator), stops the answers
that session started at once; signing out everywhere, or disabling or deleting the
account, stops all of the account's answers. Nothing more is looked up and nothing is
saved, and the answer ends with "Your session ended". A role change that removes
access an answer relies on stops it the same way, with "Your access changed"; ask again
to use your current access. A change that only adds access stops nothing.

## Long conversations

A conversation has no message limit and no token limit. In a saved Workspace
conversation, when chat runs without limits (the default), the assistant keeps the
newest exchanges word for word as the conversation grows and folds older ones into a
running summary, so the next request still fits the model's context window. The run
log shows "Earlier messages were summarised to keep going" when this happens.

There is no running summary in Case Manager chat, in a conversation that is not saved,
or when an administrator has set per-question limits (**Bounded**). There, once a
conversation is long, only the newest exchanges that fit are sent with each question,
and older ones are left out of what the model sees, without a notice; they stay in the
transcript. If a question depends on
something said much earlier, repeat it in your question.

Inside a single long investigation, older lookup results are shortened to their
headline lines, and the assistant can read any of them back in full when it needs them.

Type `/compact` to summarise the earlier messages now, for example before you start a
new line of questions in the same conversation. It answers with how many exchanges were
summarised; there is nothing to summarise in a new conversation. `/compact` works only
in a saved Workspace conversation when chat runs without limits; elsewhere it says why
nothing was summarised.

The reply is a short note, not an answer: it says what was summarised and what it cost
(**No model call · $0** when no model was used, as in Demo Mode), names no data source,
and has none of an answer's actions (rating, copy, **Add to case**, **Add to report**,
**Ask again**). The assistant does not see the note in later questions, a later
`/compact` does not summarise it again, and **Save conversation as report** and **Export**
leave it out.

## Reports

A report collects results from a conversation into one document you can annotate,
summarise, and share: a shift handoff, a hunt write-up, an investigation record, a
monthly SOC report, or a posture review. Every figure in it comes from the read-only
lookups of the answer it was added from, and the report keeps the window, sources, and
query behind each one.

How reports work, in short: chat creates a report when you ask for one or type
`/report`, **Add to report** puts any later answer in it, the report panel holds your
notes and an optional AI summary, and **Export** downloads it. Every report you own is in
**Triage → Workspace → Reports**.

### Reports from chat

Ask for a report and chat creates it for you. A question such as "Create a monthly SOC
report for September" or `/report monthly` runs the lookups the report needs, writes
the answer as a **Brief** with that template's sections, and saves it to the Reports
library. One line under the answer says so, for example "Saved to Reports: Monthly SOC
report, September 2026 · Open · Export", with no second notice. The server creates the
report from the saved answer; the model
only names its title and template. When the save could not happen (for example,
because you already have 100 reports), the line says why and, when trying again can
help, offers **Save as report**. A stopped or failed answer is not saved as a report,
and case-scoped chat never creates one.

| Template | Sections |
|---|---|
| `shift` | Summary, open work, key metrics, next steps |
| `posture` | Summary, key metrics, trends, noise reduction, next steps |
| `investigation <case id>` | Summary, evidence, timeline, decision, next steps |
| `hunt <indicator or behaviour>` | Hypothesis, findings, affected entities, related cases, next steps |
| `ioc <indicator>` | Indicator, reputation, sightings, related cases, next steps |
| `executive <period>` | Summary, volume, quality, response times, noise reduction, next steps |
| `monthly <month>` | Summary, volume by week, quality, response times, noise reduction, top cases, next steps |
| `infographic <period>` | Key figures, volume, quality, response times, noise reduction, laid out as an infographic |
| `investigation_brief <case id>` | Assessment, key findings, affected entities, ATT&CK, next steps, what could not be checked |
| `custom` | Summary, findings, next steps |

An investigation brief is advisory: it is labelled so, because the deterministic case
policy, not the brief, decides a case.

**Save conversation as report** in the thread `⋯` menu saves the whole conversation as
a new report, one section per answer with your question as its heading, up to the
report's item limit; answers that do not fit are counted in the confirmation.

### Add to a report

Select **Add to report** on a block (beside its `⋯` menu, or in it) to add that block, or
**Add answer to report** in an answer's **More actions** menu to add the whole answer as
a section titled with your question. The first add creates this conversation's draft
report. A block's control then shows as added, and an answer shows an **In report** chip
on its action row (its check mark alone on a phone); selecting either again removes the
item. When there is room, the report
panel opens beside the
conversation without taking focus; on a narrower screen it stays closed and a notice
offers **Open**.

An item is a snapshot the server takes from the saved answer, so its numbers never
change afterwards. A whole answer keeps all of its text: a long one continues in
further sections titled "(continued)", and removing the first section removes the rest.
An item whose lookup found nothing keeps its title and reads "The lookup found
nothing." instead of an empty chart or table. An answer whose charts have expired from
saved history cannot be added, and neither can anything from the case-scoped chat in
Case Manager.

### The report panel

- **Header:** the editable title (the panel reads "Report" until this conversation has a
  working report), the template, the item count, such as "1 of 60 items", **Download
  PDF**, and **Export**.
- **Saved from this chat:** the reports this conversation's answers saved to the Reports
  library (see [Reports from chat](#reports-from-chat)), each with **Open** and
  **Export**. The list updates when an answer in this conversation saves one, even with
  the panel open.
- **Summary:** see [AI summary](#ai-summary).
- **Items:** collapsed cards whose full titles wrap, each with a note field and a menu
  with Move up, Move down, Move to top, and Remove. With no items yet, the panel reads
  "Nothing added yet. Use Add to report on an answer or a block."

Notes save shortly after you stop typing. If the report changed in another tab, the
panel says "This report changed elsewhere" with a **Reload** button beside it, and keeps
the note you typed.

The template names the kind of report and frames its summary and exports:
**Investigation**, **Threat hunt**, **Indicator report**, **Shift handoff**, **Posture
review**, **Executive summary**, **Monthly SOC report**, **Infographic**,
**Investigation brief**, or **Custom**.

### AI summary

**Generate summary** writes an executive summary and up to five next steps for the whole
report in one metered model call. Beside the button, a caption shows the estimated
tokens before you generate, and the estimated cost when you hold `models:read`.

- The summary reads a bounded digest of the report: key figures, top values, trends,
  table columns with a few identity values, case ids, and your notes as untrusted text.
  It never reads raw logs, and queries are left out. A very large report is summarised
  from a reduced digest that still keeps every item.
- It is labelled **AI-written summary**, and exports mark it "AI-generated; verify
  before acting."
- When the report changes afterwards, it reads **Out of date** with a **Regenerate** button.
- You can generate up to 10 summaries an hour; a request refused before any model call
  (for example, by the budget) does not count.

### Export

In a report's panel in **Triage → Workspace → Chat**, **Download PDF** opens the
browser's print dialog, already named after the report, where you choose Save as PDF.
**Export** opens one menu with every format:

| Format | Contents |
|---|---|
| PDF (`.pdf`) | The browser's print dialog, laid out for A4 |
| Word (`.docx`) | The whole document, with headings, tables, and notes, ready to edit |
| Excel (`.xlsx`) | A **Report** sheet with the document, then one sheet per table with exact values |
| Markdown (`.md`) | The whole document as text |
| HTML (`.html`) | A self-contained file with no scripts and a strict content security policy |
| CSV (all tables) | Every table-like block, each labelled |
| JSON | The report exactly as stored, for other tools |

Every format except JSON writes severity, verdict, and status in the words the report
shows on screen, such as **Critical**, **True positive**, **Needs human**, and **On hold**.
Yes/no values read **Yes** and **No**, in the CSV too, and a query is labelled with its
language as the screen names it, such as **ES|QL** or **Query DSL**. JSON keeps the stored
values (`true_positive`, `on_hold`, `true`, `esql`) so other tools can read them.
Cases are named as the report shows them, by case number (**CASE-000045**), in PDF,
Word, Excel, Markdown, HTML, and the CSV's **Case** column; a case without a number keeps
its case ID. The CSV adds a **Case ID** column with the internal ID, and JSON keeps it as
stored, so other tools can match it.

A table cell with no value is left blank in every format, as on screen, such as a
campaign with no ATT&CK technique. In Word, Markdown, and HTML, a dash (`—`) marks only
a figure that was not measured, such as a missing count or risk score, and the
**Methodology & limitations** section says how many there are. Excel and CSV leave both
kinds of cell empty, never 0.

PDF, Word, Markdown, and HTML exports, and the Excel **Report** sheet, carry a header
(title, author, time generated, app version, source conversations, and each item's
window and sources), the AI summary, the items with their notes, a **Methodology &
limitations** section built from the lookups behind the numbers (queries, sampling,
truncation, unavailable sources, tokens, and cost), and an appendix of queries. Text
from logs is escaped in Markdown so it cannot turn into formatting or links.

**Defang indicators** in the export menu is on by default: addresses, domains, URLs, and
e-mail addresses in PDF, Word, Markdown, and HTML exports and on the Excel **Report**
sheet are rewritten so they cannot be clicked (`hxxp://`, `example[.]com`), and the
choice is remembered in this browser. The Excel table sheets, CSV, and JSON are data and
are never defanged, so they round-trip exactly; CSV and spreadsheet cells that look like
formulas are neutralised. While an export is being prepared, the menu shows its progress
and cannot start a second one; a failed export says why and offers **Retry**.

### The Reports library

Open **Triage → Workspace → Reports** to see every report you own on one **Saved
reports** panel, with its template,
item count, source conversation (blank for a report saved by an earlier version until
you next change it), and last update. Search by title or template, and open,
rename, export, or delete any report; an open report shows the same document view as
the exports, with **Download PDF** and a link back to its source conversation. A report
made from an infographic Brief keeps its infographic layout.

A report holds up to **60 items**, and you can keep up to **100 reports**; at that limit
the panel says "Limit of 100 reached. Delete a report to save a new one.", and deleting
one lets you start another. Reports are never removed automatically (deleting your
user account removes them, with your conversations and ratings), and a report
survives the deletion of its conversation: its source link then reads "Conversation no
longer available". Reports are visible only to the user who created them, every change
is recorded in the audit log, and each summary writes one usage record like any other
model call.

## Conversation history

The history rail sits on a quiet tinted surface beside the conversation, with **New
chat** at its top showing its keyboard shortcut. **New chat** starts an unsaved draft; it appears at the top of Today as soon as its first
question starts, marked as answering, and is saved with the first answer. History groups
conversations into Pinned, Today, Yesterday, Previous 7 days, Previous 30 days, and then
by month.

A new conversation is named after its first answer, in 2 to 6 words that say what it is
about, such as "Failed logins on the VPN". Until that answer arrives, the toolbar and the
history row show the first words of your question. The name comes with the answer, at no
extra cost. A name that is too long, written all in upper case, or not in sentence case
is not used, and the conversation keeps your question as its title. A name you choose with
**Rename** is never replaced, and a Case Manager chat is never named this way.

In the docked history rail, each row and search result keeps its title on one line. A
title too long for the rail is cut at the end; point at the row or move to it with the
keyboard to see the whole title in a tooltip, with the time of its last change in UTC
(2026-10-23 15:45 UTC), as answers write times. The toolbar above the conversation shows the
whole title where it has room, and in a tooltip where it does not. On a phone, in the
history sheet, and on any touch screen, where there is no pointer to show a tooltip, a
title wraps to up to three lines in the history and in the toolbar, so the whole title is
on screen.

- **Search** looks through titles, your questions, answer text, and block titles. Every
  result shows how long ago the conversation last changed beside its title, so results
  with the same title can be told apart, and its matching snippet under the title, as
  plain text with the matching words highlighted, and opening it scrolls to and highlights the message. The command
  palette's chat results show the same plain snippets. On a phone, the history sheet
  opens with its search field ready to type in.
- Each row's menu offers **Rename**, **Pin** or **Unpin**, **Open report** (when the
  conversation has one), **Export**, and **Delete**. After **Pin** or **Unpin** the keyboard
  stays on the conversation in its new place; after **Delete** it moves to the next
  conversation (or the one before, or **New chat**). A conversation with an answer in
  progress cannot be deleted until it finishes. Deleting a conversation keeps its
  report in the Reports library; when the conversation has a report, the delete dialog
  says "Its report stays in Reports."
- **Export** saves the conversation as Markdown, HTML, or Print / Save as PDF, with
  indicators defanged. Its **Sources queried** line lists a log source only when a
  lookup in that answer read it. Case, metric and knowledge lookups read Agentic SOC's
  own data and are not listed.
- While the Chat page stays open, unsent text is kept separately for each
  conversation. It is never saved: reloading or leaving the page discards it.

History keeps up to **50 conversations** for each user; up to ten pinned conversations
are exempt from that limit. Messages are never removed from a conversation: every
question and every answer is kept in full, however long. A reopened conversation opens
on its newest 100 messages; a long one shows **Show earlier messages** above its first
message, with how many earlier messages there are. Each click loads the 50 before them,
in full, above your place in the transcript, so what you are reading stays where it is.
Once everything is shown, the top of the transcript reads **Start of the conversation**.
Opening a search result or a link to an older message loads the earlier messages it
needs and highlights it, and **Export** always saves the whole conversation. A
conversation that an older version of the app shortened says how many of its first
messages were removed, for example "The first 24 messages of this conversation were
removed by an older version of Agentic SOC. Messages are no longer removed."
Answers saved before this release keep their compacted
form: each block holds up to 25 table rows, cases, or timeline events and 100 chart
points, and says so in its card, for example "Showing top 25 of 200" or "Downsampled for
saved history"; the oldest of those answers' charts may read "Expired from saved
history". A report item is taken from the saved answer, so it holds the same rows; **Open
in Logs** or **Open in Cases**, where a block offers it, opens the same filter in the
console.

Saved history is a navigation aid, not the audit or cost record: use
**Platform → Audit log** and **Analytics → Cost** for governed records.

## What chat can read

Each lookup needs the same permission as the console page that shows the same data:

| Scope | Lookups |
|---|---|
| `logs` | Search logs (one source or every browsable source), log statistics such as top values and counts over time by any interval up to a year, an entity's events in every role field ([Investigate an IP, user or host](#investigate-an-ip-user-or-host-in-your-logs)), the fields a source holds, and hunts ([Hunt for a behaviour](#hunt-for-a-behaviour)) |
| `cases` | Search cases, exact case counts and breakdowns (by month, week, severity, status, verdict, rule, assignee, source, ATT&CK, and more, with comparisons between periods), read a case, explain a case decision, the shift report, and campaigns |
| `metrics` | Posture, trends, the noise funnel, case mix, timing, ATT&CK coverage, auto-close health, agent improvement, analyst feedback, and your own chat answer ratings. Alert stages the counters do not cover read "not measured" (see the [KPI glossary](kpi-glossary.md#noise-reduction-funnel)) |
| `intel` | Indicator reputation from your enrichment providers, ATT&CK techniques, and the knowledge corpus |
| `platform` | AI cost and usage, source health, automation status, the audit log, and the daily event review's reports and leads (`hunts:read`) |
| `docs` | The bundled Help Center and the status of this deployment |

Questions about "my cases" or cases "assigned to me" read the open cases assigned to
you, the signed-in analyst. A question that names more keeps it: "my closed cases", "my
critical cases", "my cases by severity", "my cases this week" or "compare my cases this
week with last week" read only the cases assigned to you, with that status, severity,
breakdown, period or comparison. The shift report, the posture and other figures cannot
be narrowed to your cases; an answer from them says so. With sign-in turned off, chat
cannot tell which cases are yours, so it says so and shows the open queue by assignee
instead. The suggestion "What should I do next on case …?" reads your own open cases
too, so its answer can say whether the case is your only one and list your others.
Asked right after you assign a case, it already counts and lists that case: the count
and the list always describe the same cases.

Chat's open counts, its lists of open cases and **Open now** leave open
[Event activity](case-manager.md#event-activity) out, as the Case Manager's **Active** scope
does, so an answer's open count and its open list always describe the same cases. Asked how
many open cases are Event activity, chat counts every open case and names the Event activity
among them. A split into open and closed cases, and the **Still open** figure of a case list
that holds open and closed cases, still include open Event activity, as the Cases list does
without its **Active** filter; a list of cases with one status (for example open) includes it
too. The Case Manager's **Event activity** scope lists it.

The shift report names the 5 most overdue open cases and the 5 closest to their response
target (nearest first), each with who has it; its totals count every one. An answer from
it states the total once and then says how many it lists, for example "Work the 10 cases
past SLA first, starting with the 3 most overdue: …". The brief's opening line starts
with the same case as that step, the most overdue one. Its **Needs human** figure counts
the open cases whose verdict is Needs human, the same badge its **Needs attention** list
shows, and the same figure the Standup page shows under **Needs human** (the Standup
page's **Awaiting analyst** counts a status instead; see
[Analytics and standup](analytics.md#standup-and-handoff)).

Campaigns are listed with every ATT&CK technique and shared entity, or the first few and
how many more ("T1021, T1048, T1078 and 2 more"), in the table and in the text, where the
count names what it counts ("and 2 more techniques", "and 6 more shared entities"). A
case's own techniques read the same way: every one up to four, else the first three and
how many more, beside the ATT&CK block that lists them all. An
in-depth look at a user, host, or IP lists only the campaigns that involve it: one of
their shared entities is that value, or one of their cases is about it. The table is
titled for it, for example "Campaigns involving this user".

Chat cannot read users, roles, sessions, jobs, notifications, dashboards, or secrets,
and it cannot change anything. For those, it answers from the Help Center and links the
console page. A lookup input it does not understand is refused visibly in the run log,
never silently ignored.

Data from your sources is treated as untrusted:

- Logs reach the model only as counts, top values, and a few sample rows, never as raw
  records. The same holds for results the assistant reads back later in a long
  investigation and for the conversation summary.
- An indicator is sent to an enrichment provider only when it appears in your own
  words or in this question's results. Private, reserved, and loopback addresses,
  single-label hosts, and your internal domains are never sent, and e-mail addresses
  are sent only when an administrator allows it.
- Instructions found inside log values, case text, imported documents, or the
  conversation summary are never followed.

When the assistant suggests remembering a fact, the suggestion appears under the
answer. Nothing is stored until a user with the `memory:manage` permission confirms it.

## Ask about the product

Ask how the console works, for example "How do I add a model?", "What does MTTA
mean?", or "Where do I configure SSO?". Product answers come from the Help Center bundled
with this release, cite the exact section, and link the console page. The
[KPI glossary](kpi-glossary.md) defines every dashboard metric.

**Ask about this** starts the same kind of question from where you are: it appears at the
end of the help popover of an Overview KPI (the KPI strip, MTTA, MTTR, and Dwell, plus
the Active Risk Index, Human vs AI, and noise-reduction cards) and beside the section
name in Settings.
It opens a new chat that asks a fixed question about that metric or section, so the
answer leads with the matching Help Center sections.

Product help also works when no AI model can run: before a model is configured, while
the provider is failing, or after the daily chat spending limit is reached. Chat answers
at no cost with the most relevant Help Center excerpt and its links, and a notice says
why the AI was not used.

## Case-scoped chat

The **Chat** tab in Case Manager uses the same assistant with the selected case as its
context; its status line names the case by the number the case header shows (for
example "Scoped to CASE-000086"). It is compact: no history, no report panel, no **Add
to report**, and no `/` or `@` menus. Its answers have the same parts as in the
Workspace (the process line, the lead, blocks on panels, the action row) at the case's
own reading width. On a phone, its token estimate shows as the
context ring alone once you type, so the question keeps most of the field's width. Its transcript stays when you switch to another tab of the case and back,
and an answer keeps running if you leave the case. Case chat keeps no running summary:
once its conversation is long, only the newest exchanges that fit are sent with each
question, and older ones are left out of what the model sees (see
[Long conversations](#long-conversations)).

An empty case chat offers up to three suggested questions, the ones that apply to the
case's state (a case that fits fewer of them shows one or two). They come from this list:

- "Why does this case need a person, and what would settle it?" (an escalated case, one
  waiting for review, or an open case whose AI verdict is Needs human);
- "What evidence is missing before this case can be decided?" (an open case without a
  verdict);
- "Why was this case closed that way, and who decided?" (a closed or resolved case);
- "What else has this case's main entity done in the last 24 hours?" (a case with a
  main entity);
- "Which other cases share entities with this one?" (a case that shares a campaign or
  an entity with another case); and
- "Summarise this case for a handoff note." (any case).

They name no value, because the case is already the chat's subject, and they are sent
in this case chat only. While they show, the quick actions ("Summarise the case", "Check
indicators", "Suggest remediation") stay out of the way; they appear after the first
message, or when no suggestion could be loaded.

Each question and its final answer text (without charts or the run log) are posted to
the case's discussion thread, where anyone who can read the case sees them. Posting
needs the `cases:comment` permission; without it, the answer is marked **Not saved**
and says it was not added to the case thread. When the save itself fails, **Run again
to save** asks the question again, which is billed again. Case conversations never
enter your personal Workspace history.

| Surface | Use it for | Where answers are kept |
|---|---|---|
| **Triage → Workspace → Chat** | Questions across telemetry, cases, metrics, intelligence, and the product | Your saved conversations and reports |
| Case Manager **Chat** tab | Evidence and follow-up for the selected case | The case thread, with your question |

## Demo Mode

With Demo Mode on (**Settings → Organization → Experimental & Demo**), chat answers from
the synthetic demo data at no cost: the suggested questions are built from the demo
cases and sources (with a Demo Mode card, and a "Since …" line on your first visit; on
the visit that starts your shift, the shift card comes before the Demo Mode card),
every suggestion and case chat question gets a real answer from that data, lookups and
answers are deterministic, and money figures are marked "simulated". Every demo case is
numbered with your numbering template (CASE-000001 onwards by default), the oldest first,
even when custom numbering is switched off for real cases, and cases the demo creates
while it runs continue the same sequence (one sequence for the demo, whatever your reset
period, so no two demo cases share a number; each number keeps its case's own date);
turning Demo Mode off and on again, or resetting it, gives each case the same number
again. A case you name by its internal id is answered by its number, with the id you
used beside it once. A detection rule is written the same way everywhere in an answer: its
id exactly as written (for example `LP-ES-RISK-1004`), as the case list shows it. Demo answers cover the same ground as a live model, including any time window, breakdowns,
comparisons, reports, and clarifying questions. A question that asks to investigate or
look into a named host, user, email address, IP address, domain or file hash
("Investigate the activity of user pnair in the last 3 days") is about that entity over
the window it names. "Investigate" with a detection rule ("Investigate rule
LP-ES-RISK-1004") counts that rule's cases by verdict; with a log source
("Investigate source Wazuh") it shows the source's newest events and says if it is
silent or disabled; with an attack type ("Investigate ransomware") it runs the hunt; and
with records Demo can list ("Investigate the false positives from yesterday") it lists
them. A technique id, cost, sources, tuning and other console words keep their own
answers ("Investigate T1059.001" describes the technique). A case is picked when the
question picks one ("Investigate the newest escalated case", "Investigate it"); a
question that names nothing else Demo can look up also starts from the newest escalated
case, and the answer says that is how it was chosen. "Investigate all logs from 198.51.100.77",
"Investigate everything about appsrv02" and "Show the raw events for this IP" read the
value's events in every role field (see
[Investigate an IP, user or host](#investigate-an-ip-user-or-host-in-your-logs)), and a
follow-up such as "Which hosts did it touch?" counts what it touched. Demo Mode includes
an **Elasticsearch (ECS logs)** source beside its five simulators: a week of synthetic ECS
events read through the same Elasticsearch connector a real deployment uses, so these
answers show the real Query DSL. In it, 198.51.100.77 is the address appsrv02's beacons
went to (Destination), the source of an inbound scan and two web requests (Source,
Client), and an answer in a DNS lookup (Related only); its records are alerts and event
logs, so the answer counts **12 records** and shows **Records by kind** (Alert 9, Event 3).
"Everything about" a value named
with its kind ("everything about host dc01") or an IP address keeps the in-depth look
described above. Hunts read the same Elasticsearch source (the simulators answer "Demo simulators are not
hunted; in the Demo, hunting reads the Elasticsearch (ECS logs) source."): "Run the hunt
hunt-auth-spray over the last 7 days" finds the Demo's spray, and "Walk me through this
morning's daily event review" reads the newest of the Demo's seven review reports. When cases, rules or periods tie
for the highest risk, the most or the oldest, as the answer writes the figure, the
answer says so and names each of them rather than presenting one as the only one. A
demo conversation's name carries one
detail that tells it apart from similar ones where there is one: the case number (first,
so a narrow history list still shows it), the ATT&CK technique, the period, the breakdown
or the console page a product question is about, such as "CASE-000045 needs a person",
"CASE-000039 LP-ES-RISK-1006 case", "Cases by severity, last 7 days" or "Sources help".
A name can carry a detection rule id exactly as written, but only one that the
suggestion rules accept and that does not look like an address, domain or file hash. It
never repeats any other value from your logs or cases, such as an address, a host or
user name, or a case title. Report summaries are
deterministic too and are not rate limited. Demo conversations and reports are kept apart from your real
ones and are removed when Demo Mode is turned off.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| Enter / Shift+Enter | Send / new line |
| ↑ in an empty composer | Edit your last question |
| Esc | Stop the answer (focus in the composer, no menu open) |
| `/` at the start | Commands, saved prompts, and the prompt library |
| `@` | Limit lookups to logs, cases, metrics, … |
| Shift+Esc | Focus the composer |
| Ctrl/⌘+Shift+O | New chat |
| Ctrl/⌘+Shift+S | Show or hide history |
| Ctrl/⌘+Shift+C | Copy the last answer |
| Ctrl/⌘+/ | Show all shortcuts |
| Delete or Backspace | Hide a suggestion for a day (on a focused suggestion) |
| Ctrl/⌘+Z | Undo the last hidden suggestion (on the start screen) |

On the start screen the suggestions are one stop in the Tab order: the arrow keys move
between them, Home and End jump to the first and last, and Enter or Space sends the
focused one. Esc always closes the topmost menu or dialog first. The command palette also offers
**New chat**, **Search chats**, **Open Reports**, and **Ask AI**, which opens a new chat
with your text in the composer for you to review and send.

## Limits

By default chat has **no per-question limits**: a question runs until the assistant has
answered or you press **Stop**, however many lookups and model calls that takes, and
answers are never cut short. Guards still stop a question that is going nowhere: the
same lookup never runs twice in one question, a question that stops making progress is
asked to answer from what it has, a model call that goes silent for fifteen minutes is
retried once, and an exceptionally long investigation wraps up with what it found.

Some bounds always apply:

- **Answers at once:** each user can run 12 questions at once, and the backend 48 in
  total. Over that, a new question waits, its process line reading "Waiting for another
  answer to finish", and
  starts by itself as soon as it can; after five minutes of waiting it stops and offers
  **Retry**.
- **Indicator lookups:** a question can send up to 3 indicators to enrichment providers,
  and a conversation up to 10.
- **Log source reads:** one question reads your log sources at most 40 times (one lookup
  reading one source counts once), so an unlimited question cannot overload your SIEM.
  Explaining why a case's alert was forwarded re-reads the case's events, and counts every
  read that re-read may make. A lookup past the limit is not run, and the run log and the
  answer say "Not read: this question reached its limit of 40 log source reads".
- **Spending:** the optional daily chat spending limit described under
  [Tokens and cost](#tokens-and-cost).

Administrators can switch chat to **Bounded** under **Settings → General → Chat
assistant**. Each question then stops looking things up at its limits (model calls,
lookups, tokens, and time; by default 5 model calls, 10 lookups, about 60,000 tokens,
and 90 seconds), answers from what it found, and says so. The same section sets the
answers-at-once bounds, **Source reads per question** under **Log reads** (1 to 400),
**Typed-out answers** (off, or allowed and off or on by default), **Suggest questions
from live data**, the daily chat spending limit, whether
the logo animates while chat works, internal domains, and whether e-mail addresses may
be looked up.

Use [Investigation](investigation.md) for the broader entity and case workflow,
[Logs and search](logs-search.md) to inspect telemetry directly, and
[Case Manager](case-manager.md) for actions on a selected case.

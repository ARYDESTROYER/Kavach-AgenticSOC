---
title: Case Manager
description: Work the case queue, see when the AI is working on a case, read a case's outcome, facts and records, work its runbook, close with a disposition, and run permission-gated bulk actions in Agentic SOC 0.2.
---

# Case Manager

**Triage → Case Manager** keeps queue triage and case investigation in one screen.
The established **Cases** table remains available, no saved view is migrated
automatically, and opening Case Manager does not change a case. The two surfaces read
and mutate the same backend case records and audit trail. Opening a row or case deep
link from Cases shows a short announced **Taking you to Case Manager…** handoff, then
opens that exact case here. The `caseId` remains in the Case Manager URL so refresh,
browser history, and bookmarks preserve the selected record.

The page has no header of its own: the top bar already names it. **Live** (while the
queue is receiving live updates), **Refresh case queue** and **About Case Manager** sit in
the first row of the queue's controls. The queue and the open case sit side by side on
one panel.

## The outcome of a case

Every case answers three different questions, and Case Manager never mixes them:

- **Status** says where the work is: Open, Investigating, Escalated, On hold, Resolved,
  or Closed.
- **The analyst's classification** says what the case was: true positive, false
  positive, benign, suspicious, duplicate, or undetermined.
- **The AI verdict** says what the assistant thought, with its confidence.

Once a person classifies a case, that classification is the headline everywhere the
case appears, for example **Closed as false positive**, with the AI's view kept as a
labelled second line, such as "AI verdict: Needs human review (75%)", and a note on
whether the analyst agrees with the AI, overrides it, or resolves the AI's hand-off. A
case counts as classified by a person only when its history records that person's
classification (setting a disposition, confirming a false positive, or closing or
resolving with a chosen disposition), not merely because it carries a disposition
value: the system derives a provisional disposition from the AI verdict at triage, and
that value is never shown as an analyst's call.

Until a person classifies it, the headline is the AI's assessment, attributed to the AI.
A case closed by the automatic close policy reads as auto-closed; a case closed under
an operator's "declared benign" rule policy reads **Declared benign**; and a case a
person closed without recording a classification reads **Outcome not recorded**. The
same rule drives the case header, the queue rows, hover cards, and grading. The
**Cases** list follows it too once a case is settled this way; before that, its Outcome
column shows the case's disposition, marked as not yet classified by an analyst (see
[Cases](cases.md)). The headline is display only: the deterministic case policy still
makes every automatic close or escalate decision.

## Queue scope and ordering

Choose **Active** for non-terminal work, **Mine** for active cases assigned to you,
**Event activity** for open clusters of event records that no signal sent to an
investigation (see [Event activity](#event-activity) below),
**Review** for the cases the AI agent closed that were picked for an
[auto-close review](../automation/auto-close-review.md), and **All** to include resolved
and closed records. **Review** shows how many reviews are waiting and is offered while the
review is on or while reviews are still waiting; it lists the waiting reviews, and **Show
completed reviews** at the foot of the list switches to the recorded ones. A link can open it on one queue:
`#/case_manager?review=pending`, `completed`, `disagreed` or `expired`. Scope, status, severity, search, and
sort are answered by the server over every matching case, not by filtering a loaded
page in the browser, so an old open case is never missing from Active. The scope line at
the foot of the list always states how many cases are loaded out of the exact total, for
example "1 of 68 active · 50 loaded", and **Load more** beside it pages through the rest,
50 at a time.

### Event activity

A feed declared as **Events** sends raw logs. Its records are correlated into clusters and
scored like any other, but a cluster goes to a paid investigation only when a routing
signal fires (an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical
event, a known bad address in the reputation cache, a baseline anomaly, or a critical asset
that is busy and shows a sign beyond volume), never on volume alone. Every other cluster is
still a case: it waits in **Event activity** until someone picks it up. The routing is set
in **Settings → Advanced → Event routing**; see
[Event routing](../automation/index.md#event-routing).

- **Offered when there is something there.** The scope appears beside Active and Mine
  while it holds cases, with their count (up to 99, then "99+"). At the default queue
  widths it shows a dashed circle and the count; a queue widened to 640 px or more shows
  the words **Event activity** and the count in a badge. Its name always reads "Event
  activity, 12 not investigated". **Open Event activity** on the Overview's noise flow and
  on the Metrics Event routing panel, and **Open in Case Manager** in Settings, open it; a
  reload opens Active.
- **What counts.** An open case built only from event records, with no AI verdict, no
  decision, no owner and a hold reason that is not a budget or slot wait. Event activity is
  not in Active, the SLA, aging or the backlog figures. The scope line, for example "312
  event clusters · 50 loaded", explains its count when you point at it. A cluster a signal
  sent that waits for budget room or a free investigation slot stays in Active and reads
  **Waiting for budget room** or **Waiting for a free slot** (**Budget wait** or **Slot
  wait** beside a clock in a narrow queue).
- **The rows.** Each row reads **Event activity · 312 events**; in a narrow queue the dashed
  circle and **312 events** stay and the words give way. The scope sorts by **Most
  events** by default, or **Latest**. A row that gains events updates in place and does
  not move; the order refreshes on **N new cases · Show**, Refresh or a sort change.
- **Open one.** The Summary reads **Not sent to the AI** and "Event activity: no signal
  sent these events to an investigation", with **Why it waits and what you can do**, which
  opens the case facts (`]`). They hold the waiting card: **Why is this waiting?** shows
  the decision **At the time** it was made (and, when a signal fired but the events share
  or the per-poll cap held it, says so), then the six signals **With today's settings**. Under it, three tools tune clusters like it, one case and one
  rule at a time: **Suppress similar** drafts a pending suppression proposal for Approvals,
  **Send this rule's event clusters to an investigation** puts the case's rule on the
  auto-forward allowlist (`settings:manage`; its confirm names the value and says it reaches
  every source), and **Set asset criticality** opens the asset editor. Each asks you to
  confirm.
- **A module is not a rule.** On an Elasticsearch source whose rule field is the default
  `event.module`, the case's value names the module that logged the events, not a detection
  rule. The case facts (`]`) then label it **Module** ("Logged by module nginx"), and the
  allowlist action is not offered. A person who could use it sees a note instead: "These
  events carry no detection rule: their rule value names the module that logged them, so
  their clusters are not sent to an investigation from here. A module can be added to the
  allowlist in Settings." The server refuses the same request (`409 rule_is_module`),
  because allowlisting a module would send every event cluster of that module, from every
  source, to an investigation. Until the case's triage read says whether its value is a
  module, the allowlist action stays disabled. **Suppress similar** still
  works on one field and value, and its confirm and the drafted proposal name the module.
- **Leave it.** Investigate, assign, acknowledge or close it as any other case. Once it has
  a verdict, an owner or a person's decision it moves to Active, and its SLA starts from
  that moment ("No SLA: event activity" until then), and so do its MTTA, dwell and MTTR; a
  close made while it was Event activity is not timed. A false-positive or benign close made
  while it was Event activity is left out of the analyst-confirmed outcomes the tuner and
  Agent effectiveness learn from; a true positive you classify on it, or grade later, still
  counts. Team activity still counts the close.
- **Bulk work.** Close, assign and set status work as anywhere. **Reinvestigate** takes up
  to 25 event clusters at a time, and its confirmation says where the events share of the
  AI budget stands: investigations of event clusters stop at that share, so some may not
  run.
- **Busy cases.** A case keeps references to its newest 1,000 events and counts all of
  them; the Summary's Scope says "The case keeps its newest 1,000 of 100,000 events." Its
  history keeps one attach entry per hour, for example "312 new events attached (12 times,
  14:02 to 14:58)".

Above the list, the queue has two rows of controls. The first holds the scope, **Live**,
**Refresh case queue**, a view menu (the sort order, **Compact rows**, **Hide queue** and
the keyboard shortcuts) and **About Case Manager**; in a queue narrower than 400 px,
Refresh and About move into the view menu. The second holds **Select visible** (for a
role that may do bulk work), the search, and one **Filters** control. The queue provides:

- search across the case ID and number, title, summary, status, AI verdict, entity,
  source, and assignee (every word you type must match);
- severity, status and **Closed by** filters behind **Filters**, each shown as a
  removable chip under the search while it is set, with **Clear all**; the status filter
  lists every lifecycle state, with needs-human cases shown as **Open · awaiting
  analyst**;
- **Closed by** for terminal cases ("Closed by the AI agent", "Closed by an analyst",
  "Closed by an analyst policy", "Closed by the system"). Choosing one shows **All**. It
  lives in the address as `closedBy` (`#/case_manager?closedBy=agent`), so a link keeps
  it, and the server answers it over every matching case;
- latest-updated, highest-risk, newest-created, and title ordering in the view menu;
- **Refresh case queue** in the queue's controls, plus live updates: a case that changes
  elsewhere updates its row, and a case that no longer matches the view leaves it.

A link can also open a case on one of its tabs, for example
`#/case_manager?caseId=<id>&tab=investigation`. `tab` is one of `overview` (Summary),
`evidence`, `investigation` (AI investigation), `runbook` (Response), `collab`
(Activity) or `chat`; `tab=summary` opens the Summary too, and the address is rewritten
to `overview`. `investigation` also opens the case's trace. Every tab opens for
everyone who can read the case. An older link still opens the case on the tab that
holds its content now: the retired `timeline` tab lands on Evidence's **What happened**
section, the retired `threat` tab on Evidence's **Threat context** section, and the
address is rewritten to the new tab. `section=entities` opens Evidence on its
**Entities** section. A link with any other `tab` value, opened in a new
tab or from another page, opens Case Manager without the case; followed while Case
Manager is already open, it opens the case and keeps the tab you are on (the Summary
when no case was open).

Each row has two lines: the title and its age, then the severity, the risk ("Risk 72"),
the status of an open case or the outcome of one that ended (never both), and the case
number, with the owner's initial at the end. In a queue narrower than about 416 px the
case number shows its sequence only ("000046"), so the status keeps its whole word; the
full number is in the row's hover title and on the case header. The shorter form is used
only when every case number in the queue starts the same way ("CASE-"); when your case
number template puts a date after the sequence, or the numbers in the queue start
differently, each row keeps its whole number. A coloured bar at a row's left edge marks a
Critical or High case nobody has responded to yet; point at the severity word to read it.
The list footer counts those rows beside a swatch of the bar, "14 awaiting a first response".
A small severity mark leads the row. For a
role that may do bulk work it turns into the row's checkbox when you point at or focus
the row, and it stays a checkbox while any case is selected, while a bulk job runs, and
on a touch screen. The runbook's progress is on the case's Response tab, and its next
step is on the Summary's **Response** module.
Selecting a row opens the case in the workspace without leaving the queue, and switching
cases never blanks the pane: the new case shows at once from its row and fills in as the
full record arrives. In a window wide enough for the split (1280 px and wider) the newest
case opens on arrival. In a narrower window, a phone included, the queue is the complete
first screen: no case opens until you choose one (a link that names a case still opens
it), and the case workspace then replaces the queue, with **Back** to return. With no case
open, the case pane says **No case
open** and offers up to three counted shortcuts into the queue, such as "4 critical
cases", "2 cases awaiting an analyst" or "1 review waiting".

## Keyboard

In **Triage → Case Manager** the queue is one tab stop. Press **?** in the queue (or choose
**Keyboard shortcuts** in the queue's view menu) for this list; it lists only the keys
your role can use:

| Keys | Action |
|---|---|
| ↑ ↓ or K J | Move through the queue and open the case |
| [ | Hide or show the queue (desktop width) |
| ] | Show or hide the case details |
| Home, End | First or last loaded case |
| X or Space | Select or clear the focused case |
| Shift+↑ ↓ or Shift+X | Extend the selection |
| Enter | Move focus into the open case |
| Esc | Clear the selection |
| / | Search the queue |
| ? | Show these shortcuts |
| A, C, E, H | Acknowledge, close, escalate, or hold the open case |
| R | Reinvestigate the open case |
| W | Watch the AI run, while one is under way |
| M, T | Change the owner or edit tags |
| Alt+1 to Alt+6 | Switch case tabs |

Alt+1 to Alt+6 open the case tabs in order: Summary, Evidence, AI investigation,
Response, Activity and Chat. Three keys changed meaning in version 0.2: Alt+2 opens Evidence (it
opened Runbook), Alt+4 opens Response (it opened Collaboration) and Alt+5 opens Activity
(it opened Chat). Chat moved to Alt+6. In the open case, **]** shows or hides the case
facts. **W** opens the AI run's details while an AI investigation is working on the
case, and **R** does nothing while one is.

Shortcuts never fire while you type in a field, and an action you lack the permission for
does nothing. After a dialog closes, focus returns to the control or row that opened it.

## Resize the desktop split

At desktop width, drag **Resize case queue** between the queue and detail panes.
Keyboard users can focus the divider and use Left/Right Arrow in 24-pixel steps,
Shift+Arrow in 48-pixel steps, Home/End for the allowed minimum/maximum, or
double-click to reset. Until you choose a width, the queue takes 28% of the board,
between 340 and 520 px. A chosen width stays between 320 and 680 px and never consumes
the detail pane's 560 px minimum. The chosen width is stored in this browser. Below the
desktop breakpoint, the selected case replaces the queue, and the back arrow at the
start of the case header returns to it instead of exposing a resize handle.

## Hide the queue

In **Triage → Case Manager** at desktop width, press **[** (or choose **Hide queue** in
the queue's view menu) to fold the queue into a narrow strip, so the case gets the width.
The strip keeps **Show
queue**, **Previous case** and **Next case**, and shows where the open case sits in the
loaded list. J and K still move through the cases, and **/** shows the queue and puts you
in its search. At the first or last case, Previous case or Next case is dimmed and does
nothing. If you close the open case while the queue is hidden, you land on **Show
queue**. Press **[** again, or select **Show queue**, to bring the queue back. The choice
is stored in this browser, and **Hide queue** is offered only where the queue and the
case sit side by side.

## When the AI is working on a case

You can see when an AI investigation is running on a case, and you can keep working
while it runs.

- In the case header, a chip shows a turning ring with **AI working** and the time since
  the run started ("AI working · 0:42"), or **AI queued** while it waits for a free
  investigation slot. On a phone the chip shows the ring with the word **AI** and no
  clock; its name still says the whole state. Select the chip, or press **W**, to see:
  - the step the run is on;
  - who or what started it. This is one of "You started it", "Started by" and the
    person's name (shown only to people who manage accounts), "Started by a person",
    "Started automatically", "Started by a background job", "Started when an
    investigation slot came free" or "Started by event detection";
  - the time cap;
  - what happens if you act now;
  - a link to its steps in the audit log.
- While the run works, the AI verdict is dimmed: it is the previous verdict, and
  the running investigation replaces it. **Reinvestigate** in **Take action** is
  unavailable, with the reason "An AI investigation is already running."
- In the queue, the row shows the same ring with **AI working** or **AI queued** at
  every queue width. In a narrow queue the status, the outcome and the severity word step
  aside for them; the case header still shows the status and the severity. A screen
  reader hears "AI investigation running" or "AI investigation waiting" at the end of the
  row's name; the time the run has taken is on the case header chip. The
  **Case Manager** item in the navigation shows how many cases the AI is investigating.
- On the **AI investigation** tab the trace updates every few seconds while the run is
  under way.
- Above the queue, a line says how many new alerts the AI is investigating, for example
  "AI is investigating 3 new alerts. They join the queue when the investigation
  finishes."
- When the run finishes, the chip reads **AI finished** for 6 seconds and a screen
  reader hears "AI investigation finished:" with the new status, once: when the finish
  message or the close dialog already says it, the chip does not say it again. A run that
  failed or was stopped reads **AI stopped** instead, in a neutral color with an alert
  mark, and its details say "AI investigation stopped".

The run's result decides the status. If you close a case or change its status while a
run is in progress, the result sets the status again when it finishes. Your
disposition, note, actions taken, comments and screenshots are kept. The close dialog
says this before you submit ("An AI investigation is running on this case. When it
finishes, its result replaces a close you make now."), and never stops you. If the run
finishes while the dialog is open, the dialog says so and names the verdict, for example
"The AI investigation finished with the verdict Needs human review. Check it before you
close.", and no finish message covers the dialog. If the run stopped or could not
finish, the dialog says so and that the case was not changed. A bulk close or status
change says how many of the selected cases have a run in progress. When the AI's result
replaces a close you made while the run was in progress, a warning on the case page says
so ("The AI investigation replaced your close of CASE-0042. Status: Open · awaiting
analyst. Your disposition and note are kept."), and you also get an Inbox notice. A close
made before you reinvestigated the case is not replaced: the finish message gives the new
status.

**Reinvestigate** starts a fresh run and its dialog closes at once, so you can keep
working. When the run finishes, the case shows the result, a short message appears, and
the person who started it gets an Inbox item. Runs started by a background job or
automatically send no Inbox item. If a run is already in progress on the case,
Reinvestigate says "An AI investigation is already running on this case." and the header
shows that run; no second run starts. Reinvestigating a closed case updates that same
case. If new events already opened another case for the same activity, you are pointed
to that open case instead.

The server tracks the queued and running investigations in memory on the backend that
runs them. A restart forgets them, and another backend replica cannot see them (see
[Known limitations](../releases/known-limitations.md)).

## Read the workspace

The case header stays in view while you scroll, and it is the same height for every
case. Its first line holds the title (one line, or up to two on a phone-width pane; the
full title is on hover), one primary
action chosen for the case's state, **Take action**, **Ask AI**, **More options** and
**Case facts**, which shows or hides the case facts:

| Case state | Primary action |
| --- | --- |
| New | **Acknowledge & investigate** |
| Open, investigating, or awaiting an analyst | **Close case** (Escalate is in **Take action**) |
| On hold | **Resume** |
| Escalated | **Mark resolved** |
| Resolved | **Close case**, its final close |
| Closed | **Reopen** |
| Closed by the AI agent and waiting for its auto-close review | **Start review** (Reopen is in **Take action**) |
| Closed by the AI agent, no review waiting | **Reopen** (**Review this auto-close** is in **Take action**) |

**Take action** holds every other command, and **More options** holds **Copy link** and
**Open in new tab**. **C** opens the close dialog whenever the case can be closed, even
when Close case is not the primary action. On a resolved or closed case, **Take action**
still offers **Set disposition**, so an outcome that reads **Outcome not recorded** can be
recorded without reopening the case. A case the AI agent closed is reviewed instead of
relabelled: **Review this auto-close** takes the place of Set disposition, and a case
picked for review shows a review chip in its header and a note at the top of the Summary
("Picked for auto-close review. Classify it yourself, then compare with the
AI.") with **Start review** as its primary action. Both open the review in a side sheet;
the case stays readable beside it, and recording the review never changes the case
unless you reopen it. In a narrow pane (a phone) the primary action keeps a short word
("Close", "Acknowledge", "Resolve", "Reopen"), **Take action** shows as an icon and also
holds **Copy link** and **Open in new tab**, so the header has one menu: **More options**
and **Ask AI** hide, and **Ask about this case** in **Take action** opens the same chat.

The second line of the header holds the facts every tab needs, on one line at every
width: the case number with a copy button, the severity, the status of an open case or
the outcome of one that ended, the risk, the AI verdict, the owner (select to reassign,
or **Assign to me**; this is the one place to change it), the SLA while the case is
open, and the review chip on a case waiting for its auto-close review. In a narrow pane
the later items hide first and the owner always stays; a hidden SLA is still in the case
facts' **Signal** section. On a short line the owner's name gives way first, whole (the
owner's initial stays, with the name on hover), then the AI verdict's words, then the start of a long case number; the status words stay whole
until the others have given way. A long case number keeps its last six characters and
shows the whole number when you point at it. The tabs sit under it. When they do not
all fit (on a phone), the tab row scrolls sideways, fades at an edge that has more tabs
past it, and moves to show the tab you open, whether you select it, use its Alt key or
follow a module's link.

Point at the risk, the AI verdict, the severity, the priority or the SLA to see a
one-line formula with the real numbers, and select it for the whole calculation with
**Copy calculation**. See [Explainable numbers](explainable-numbers.md).

### Case facts

The **case facts** list what is known about the case in one place, beside every tab.
When the case pane is about 52rem (832 px) wide or wider, they are a column on the
right; press **]** or select **Case facts** in the header to show or hide the column,
and the choice is stored in this browser. In a narrower pane, **Case facts** (or **]**)
opens the same facts in a side sheet that leaves the case usable. They come in six sections, each
folding open or closed and remembered in this browser:

- **Outcome**: the outcome of record (the analyst's classification, with who classified
  it and when, or **Not classified yet** while nobody has), the AI verdict and confidence (read against the auto-close bar for its
  verdict while the case is open; once it ended, the Summary's decision explainer names the bar
  it was decided against), how they relate,
  who decided, the objection window and, on a case the AI agent closed, its auto-close
  review (who reviewed it and when, or that the review expired);
- **Signal**: the risk score (its recorded factors are drawn on the Summary), the
  severity and whether the source reported it, the priority, impact and urgency, and the
  SLA;
- **Times**: every lifecycle clock, including when the case closed;
- **Source and entity**: where the case came from, its detection rules, the primary
  entity, and the related cases (select the count to open them on Evidence);
- **Tags and campaign**: the case's tags (**Edit tags**, or **T**) and the campaign it
  belongs to;
- **Record**, folded at first: the case number (with **Ask AI**), the Sample mark for
  demo data, the investigation cost (select it to see every AI call on the case), build,
  profile, the investigator runbook, the classification and AI verdict history, the
  notifications sent (**Show all (N)** when there are many), and **View all fields**.

**T** and **Edit tags** open the case facts first when they are hidden. Entity values
offer **Ask AI**, which opens a Workspace chat about that value (see
[Workspace Chat](chat.md#ask-ai-from-other-pages)).

### The six tabs

| Tab | Key | Purpose |
| --- | --- | --- |
| Summary | Alt+1 | The case at a glance, as a visual incident overview: a review note on a case waiting for its auto-close review and an investigation error, when present, then modules on calm panels, each with one small graphic drawn from what the case recorded (except the AI summary) and one link to the tab or section that holds all of it. **Situation** comes first, a band of three instruments: the AI verdict and its confidence on a meter against the auto-close bar of today's policy, with a one-line caption ("Meets bar 85% and ceiling 30 · today's policy", "Auto-close off for true positives", "Never auto-closes"; the whole sentence, whether the confidence and the risk together meet it, is on hover and read aloud), then one decision row, who settled the case as recorded ("Sent to an analyst by the case policy", "Closed automatically by the case policy", or a person's own close, "Closed by meera.pillai", with a small "agrees with AI" mark when the person's classification agrees with the AI; what the policy did before a person's close is in the Decision record; tagged Code, or Analyst when a person settled it, and named Analyst policy when an operator's declared-benign policy closed it) and **View record**, which opens the **Decision record** beside the case with the policy inputs word for word and the automation applied; the risk score as a stacked bar of the factors recorded when it was scored (each factor's points, explained on hover, and the auto-close ceiling as a tick; a case scored before the weights were recorded says so and lists the stored factor values); and, under an SLA policy, the response and resolve clocks, each a bar of the time used against its target ("Met in 10m of 2h", "Overdue by 42h"). **AI summary** (AI) follows: the model's own reading in at most three sentences, the **Recommended action** while the case is open, the logs the investigation queried, and up to four **Key findings**, each marked Found on a true positive or a case that needs a person, otherwise Finding, and Clear for a ruled-out check, whose event chips open those events on Evidence (a case the AI has not assessed says so, untagged, with its system summary; a queued or running AI investigation adds one line). **Response** (with a runbook) draws the run as a phase strip, one cell per step, with the next required step and **Open step**. **Attack chain** (AI) places the MITRE ATT&CK techniques on the tactics in kill-chain order, counting techniques, never tactics: each technique is drawn once, at the first of its tactics, with "+3 tactics" when ATT&CK lists it under more; up to three techniques are compact chips over a fifteen-tick position strip, and the full row of fifteen tactics draws from four techniques under three or more tactics; "+N more" opens Threat context. **Activity** draws two lanes with their own scales, so a ten-minute burst beside a four-day hold reads right: the detection window (the events as ticks, or a histogram past 40, saying "first 50 shown" when the case holds more events than one read returns) and the case clock (opened, decided, acknowledged, closed, numbered and listed in your time zone, which the module names as Evidence does, with the time to first response and to resolve in words, and "The AI investigation then replaced the close." when an AI run decided again after a person closed the case); **How this case was built** opens the six-stage input-to-decision story beside the case (Risk Assigned shows the arithmetic with the weights and event count of the scoring run, or with today's weights, said so, for a case scored before 0.2; Decision shows the decision recorded at the time; only the final marker pulses). **Scope** (SIEM) shows who touched what: a small flow from the events' sources (source addresses, else users) to their targets (destinations, else hosts), then the other values the events name, each with **Copy** and **Ask AI**; when every value is in every event it says so once, and event count bars show only when the counts differ. It reads the events only if you may read sources, and otherwise shows the primary entity and the rule's values and says why. **Related cases** (Code) lists up to five cases linked by correlation or with the same entity, with one dot per case up to three and a bar of their verdicts from four, a hover card on each number, and the campaign; **All related** opens them all on Evidence. The modules sit in one column on a narrow pane, two from a pane about 36rem wide and three from about 64rem, packed so no column is left with a gap |
| Evidence | Alt+2 | What the sources said: **What happened** (why the detection fired and the source evidence, shown as untrusted data), **Entities** (the primary entity with its scope, type and enrichment, to copy or ask about), **Threat context** (IOC reputation, MITRE ATT&CK mapping, and the redacted persisted alert → correlation cluster → opened case explanation), then the related cases (every case the Summary's Related cases counts: the same entity or rule, and the ones correlation grouped across sources, each with how it relates; never merged), the signature's anomaly baseline when it has one, and the case's raw events (see [Every record of a case](#every-record-of-a-case)) |
| AI investigation | Alt+3 | The AI's work only, under one advisory line: **AI assessment** (the model's reasoning, what it found and ruled out, the reproduction query, and the full assessment evidence one click away), the action the AI recommended (**Recommended action** while the case is open, **Recommended at triage** once it ended), the detailed **Investigation inputs**, the **Investigation trace** (folded; **Show trace**, a filter by All, Agent, Tool, Code, People, Chat or Runbook, and **Jump to decision**; each step's **Details** show what it recorded), and earlier gradings of the AI. The number on the tab counts the AI's own steps, the same number as the trace's "N AI steps" |
| Response | Alt+4 | For people who can read runbooks, the runbook on the case: its strip, progress, Next step card and phases (see [Work the runbook](#work-the-runbook)), then **Other tasks**, the case's free-form tasks. Everyone else sees the tasks alone, under **Tasks** |
| Activity | Alt+5 | **Discussion**, the case thread with reactions; **Files**, the screenshots on the case; and **History**, every lifecycle change with who made it, when, why and the actions taken (an automatic decision shows the reason it recorded, in plain words, and a long note shows three lines with **Show more**), with the full activity feed behind **Show all activity**. While the AI works on the case, its live steps read "Investigation in progress", then "Investigation finished". The owner is changed in the case header, not here |
| Chat | Alt+6 | Case-scoped use of the shared AI Analyst chat engine; its transcript stays when you switch tabs. Asked about the runbook, it names the same next step as the Next step card, by the same rule |

In **Files**, add screenshots by dropping them, pasting while the Activity tab has
focus, or choosing them (PNG, JPEG or WebP; each is resized to fit 2 MB). Anyone who can
comment on cases can add them; the person who added one, or anyone who can close cases,
can delete it. Select a screenshot to see it full size, step through the others, or
download it. The list updates when a teammate adds or deletes one.


### Every record of a case

Every record a case keeps can be reached from the case:

- **Events.** The Evidence tab lists the raw events behind the case, read again from
  their source, 50 at a time; **Load more events** reads the next 50. Select a time to
  open one event, with a **Table** view of every field and a **JSON** view you can
  search, copy or download. The message column keeps its room: Severity, Source IP,
  then User and Host join only as the pane gets wider. **Download these events
  (NDJSON)** saves the loaded rows, and **Open in Logs** searches the same window in Logs. When the events cannot be shown, the table says why: the case came
  from a push source, which keeps no copy that can be read back; the source no longer
  holds the events (older events age out first, so later pages may still have some); or
  the source was removed, turned off, or did not answer. You need `cases:read` and
  `sources:read`. The audit log records each read, at most once per person and case
  every ten minutes.
- **AI usage.** In the case facts' **Record** section, select the investigation cost to
  see every AI call on the case, newest first: what it was for (Router, Investigator,
  Case chat or Runbook AI help), its tier (Standard, Flex or Batch), the model, tokens,
  latency, the build that wrote it, cost, and the cost formula with its own rates. Each
  call says where its price came from: the catalog price, a price estimated from the
  model family, the default price for a model not in the price table, an
  administrator's override, or no charge. If a call's recorded cost differs from what
  its rates give, the call says so. Case chat spend and runbook AI help spend are each
  shown on their own line and are not part of the investigation cost. You need
  `cases:read` and `cost:view`; without `cost:view`, cost figures in step text read
  "hidden".
- **All fields.** **View all fields** in the Record section shows every stored field of
  the case. Search by field or value, copy the record as JSON, or download it.
- **Findings.** **More** shows a finding's full text. **Cites N events** opens the
  event table filtered to those events.
- **Waiting and on hold.** A case still waiting for an investigation says why, and
  **Why is this waiting?** lists the gates that decided it, using today's settings; a case
  routed since version 0.2.1 first shows the decision as it was recorded. A
  case on hold shows the reason given when it was put on hold.
- **Trace details.** On the AI investigation tab, open a trace step's **Details** to see
  the model, latency, tokens, cost and how the cost was found, plus the tool input,
  query and output. Values that come from logs are marked untrusted. The decision step
  says "No model call. Code made this decision.", because code decides and no ledger
  row exists for it. Runbook AI help a person asked for on a runbook step is its own
  step, named after the person who asked, with the cost of that one call; the **Runbook**
  filter shows only those steps.
- **AI drafts.** A runbook step whose note started from an AI draft says so, for example
  "Started from an AI draft (gpt-5.6-luna, 11:37 UTC).", and **Show the AI draft** shows
  the draft as the AI wrote it.
- **Gradings and reputation.** **Full record** on a grading shows its three scores, the
  AI verdict it graded and whether it came from the auto-close review. On an indicator,
  **Providers** lists each provider's answer and how the scores were combined.

Each fact has one home. The header keeps the case's current values (severity,
risk, the AI verdict and confidence, the status or outcome, the owner and the SLA), and
the Summary's Situation band draws the instrument behind them rather than repeating them:
the confidence against the auto-close bar, what the risk is made of, and the SLA clock.
What happened appears as an event: the Activity's case clock marks when the case was
decided, acknowledged or closed, and the decision line says who settled the case. The
case facts column is a digest beside the tabs, so the Summary may name what it also lists
(the primary entity, the related cases). The risk views (the Summary's risk composition
and the Risk Assigned stage under How this case was built) are explanatory, not a second
scoring engine. They render the score, confidence, and factors already recorded on the
case. If a factor was not persisted, the UI does not manufacture a contribution to make
the chart look full; the case facts' Signal section keeps its risk meter and no longer
lists the factors, which the Summary draws.

The Summary's AI summary is always the model's own reasoning, tagged as AI. It is never
the deterministic decision's text: that sentence belongs to the code and is shown, as the
code's, in the Situation band's decision line. A case the AI has not assessed says "The
AI has not assessed this case yet." (or "The AI did not assess this case." once it ended) and shows
its system summary under it, without the AI tag.

**Investigation inputs**, on the AI investigation tab, is also an evidence projection, not
a feature-enabled list. It appears only when the latest investigation run recorded
applicable context. It distinguishes approved operator **memory consulted**, indexed
**RAG knowledge retrieved**, **runbook references retrieved**, the **runbook whose
guidance the investigator received** (with its version; a matched runbook it never
received shows as **Selected only**), and an immutable **platform tuning** snapshot.
The tuning record describes a deterministic correlation or severity-threshold change
(never model fine-tuning) and includes its before/after values. Earlier-run inputs
never carry into a later reinvestigation, and
an unavailable provenance lookup is not rendered as an empty successful run. These
inputs may inform preprocessing or the agent assessment; deterministic case policy
remains the final close/escalate route authority.

## Work the runbook

A runbook is the procedure the people on a case follow: phases, steps with
instructions, read-only lookups, decisions, and recorded actions. A Published runbook
attaches to a case automatically when it matches (or the **Generic incident** fallback
does), and the version that attached stays pinned to the case. It guides people; it
never closes the case and never changes its verdict, and every step change is recorded
in the audit log.

The **Response** tab opens with:

- **The strip**: the runbook's title, its version, how and when it attached ("Matched
  automatically · 12:52 UTC", "Fallback", "Added by Asha Rao", "Suggested by the AI,
  accepted by Asha Rao"), **Why attached** (the criteria that matched and how matching
  works), **Add runbook**, and a menu with **Switch to version N** when a newer one is
  Published, **Export as Markdown**, **Open in the Runbooks library**, and **Abandon run**.
- **The progress line**, for example "4 of 11 steps done · 1 not applicable · 5
  required open · 1 waiting", as the strip's last line (its own short line on a phone).
- **The Next step card**: the first required step not yet done, with its phase, kind,
  focus, and its Escalate if and Benign if criteria. Depending on the step you can
  confirm an AI draft note (**Confirm and mark done**), write a note and **Mark done**,
  pick an option and **Record decision**, or record an action; **Not applicable**,
  **Blocked** and **Assign** are on the card too (in **More** on a phone, where the
  focus line folds into **Focus and criteria**). While an AI draft waits, the buttons
  come first and the draft follows them, showing its first four lines; a longer draft
  offers **Show the whole draft** for the rest (and **Show less**). **Edit note** opens
  the draft's text with **Confirm note and mark done** under it, and **Cancel edit**
  returns the draft to its place under the buttons. A note you are typing goes in the
  same save as **Mark done**, **Record action** or **Record decision**; otherwise it is
  saved when you leave it, or at once with **Save note**. If another change to the
  runbook is still being saved when you press a button, the step says so and you press
  it again. After you finish the step, focus moves to the new Next step and a screen
  reader hears "Step 5 done. Next, step 6: ..."; recording an action that now waits for
  approval moves on the same way ("Step 5 recorded."). A step waiting for someone's
  approval is never the next step; when the required steps left all wait for approval,
  the card says so and lists them. An action whose approval was rejected shows who
  rejected it and why, and you can record it again.
- **When every required step is done**, the run is completed and the card says **All
  required steps are done.**, offers **Close case** (it opens the close dialog), and lists
  any optional steps left. A completed run stays workable: you can still do its optional
  steps, and **Reopen step** on a finished step makes the run active again. Only an
  abandoned run is read only.
- **Phase tabs**, one per phase with its counts ("Contain 0/2") and a dot when a step
  waits for approval; arrow keys move between them, and the selected phase keeps an
  outline in forced colours. Below, each step is one row: open it for its instructions,
  lookup evidence, note, decision or action, approval, and the buttons **Mark done**,
  **Not applicable** and **Blocked** (each asks a reason), **Assign**, and **Reopen
  step**.
- **Other tasks**: the case's free-form tasks, with who added each one. They never count
  toward runbook progress.

**Lookups** read logs, enrichment, related cases, campaigns, or ATT&CK under your own
permissions. Their results are evidence shown as untrusted data, never as instructions;
a lookup whose data you cannot read says so instead of showing it. A lookup that runs
on attachment fills in on its own; one that runs on demand offers **Run lookup**. **Run
again** replaces the earlier result, and the step says so ("Ran again at 14:31 UTC; the
earlier result was replaced").

**Decisions** mark only the later steps still to do as Not applicable, with the reason
"Skipped by the decision 'Benign'". A recorded action keeps its record.

**Approvals**: when step approvals are on, an action waits for a person with the step's
approval role. The person who recorded the action cannot approve it, and someone without
the role sees "Only a SOC manager can approve this step." in place of a working
**Approve**; the step says so in both cases.

**The AI**, when it is on, can draft a step's note from its lookup results (**Draft
note**) and suggest a runbook in **Start runbook** when nothing but the fallback
matched. Each is one metered call with a dry-run estimate on hover; a draft is labelled
"AI draft · not part of the case until you confirm it", and the AI never marks a step
done, approves anything, or attaches a runbook by itself.

To start a runbook on a case, open the case in **Triage → Case Manager** and choose
**Start runbook** in **Take action**, or on the Response tab of a case with no runbook. It
lists the best match with why it matched, then other matches, the fallback, and every other
Published runbook, with a preview of the selected one's phases and an optional note. On
a phone the dialog takes the full height and the selected runbook shows its phases under
its own entry. A case with no runbook says "No runbook is attached to this case.", and
rules with no runbook are listed on the Runbooks page, where runbooks are written and
published. The Response tab shows no count
then, and **Abandoned** when the only runs on the case were abandoned.

Without `runbooks:run` the steps are read only, and the tab says "You can view this runbook but not
update it." While runbooks are turned off in Settings no runbook starts and the runs on
the case are read only too: "Runbooks are turned off in Settings, so steps cannot
change." A step that changed since you opened it shows the latest version with "This
step changed since you opened it. Showing the latest."; what you typed stays in the
field, and when someone else finished that step meanwhile, its row opens with your text
and the note. In Demo Mode the tab works the same way on the Demo cases.

In **Start runbook**, when no runbook is on the case yet, the best match is selected for you,
or the fallback when there is no best match and the AI has not suggested a runbook. Once a
runbook is on the case, nothing is selected for you, so choose one; when the best match is the
runbook already on the case, the other matches are listed first. Search reads names, rules and
techniques. People who manage or publish runbooks also see runbooks in trial with no published
version, under **In trial (not published yet)**; those cannot be started until they are
published.

## Single-case actions

**Take action** exposes only actions allowed by the case state and the signed-in
operator's permissions. Depending on context, it includes lifecycle actions, **Set
disposition**, **Reinvestigate**, **Start runbook**, **Refresh case**, **Ask about this
case**, **Change owner**, **Edit tags**, JSON export, Markdown report export, and
**Notify**; **More options** beside it copies the case link or opens the case in a new
tab. Destructive or billable operations require their existing
confirmation; server-side transition and authorization checks remain authoritative.

### Close or resolve with a disposition

Closing or resolving a case asks what the case was once: the **disposition**. The
dialog lists the dispositions as one list with a one-line definition each (press 1 to 6
to pick one); none is chosen in advance, so the choice is always yours, not a copy of
the AI verdict, which is shown beside the list as a hint. Once you pick, a line under
the list says how your call relates to the AI's: "Your classification agrees with the
AI", "Your classification overrides the AI (False positive → True positive)", or "Your
classification settles the AI's hand-off". On a wide
screen the classification is on the left and what you did is on the right:

- **Actions taken** (optional): what you did about the case, chosen from a fixed list
  (No action needed, Blocked an indicator, Isolated a host, Disabled an account, Reset
  credentials, Removed malware, Patched or hardened, Notified the owner, Escalated
  outside the SOC, Tuned the detection, Other), up to eight. They are recorded with your
  classification in the case history and the audit log. **No action needed** clears the
  others.
- **Analyst note**: optional, unless your disposition overrides the AI verdict. Then the
  note is required ("Say why you disagree with the AI."), because it is kept as
  precedent for later investigations; the footer says so until you write it.
- **Screenshots** (optional): images added here go to the case's **Files** on the
  Activity tab. The close never waits for an upload.
- **Rate the AI (optional)**, collapsed: stars for the AI's work and, on an override,
  **What did the AI miss?**. Whether you agree with the AI is worked out from your
  disposition, never asked, and recorded whether or not you open it. Grading is a
  separate step after the close: a failed grading never undoes the close.

Tags are edited in the case facts, not in this dialog. Its buttons stay in view however
long the form is. While an AI investigation runs on the case, the dialog says that the
run's result replaces a close you make now (see
[When the AI is working on a case](#when-the-ai-is-working-on-a-case)).

- **Close & next** (or **Resolve & next**) records the outcome and opens the next case
  in the queue.
- When the case's runbook still has required steps open, the dialog lists them, each
  with its status, and asks **Why are you closing with required steps open?** (1 to 5,000
  characters; optional when you mark a duplicate). The footer says what is still
  missing ("Pick a disposition."). The close is never blocked by the runbook: the reason
  is saved with your name in the case activity and the audit log, and the steps stay
  open in the runbook record. Automatic closes never look at runbook steps.
- After a close or resolve, a notice confirms the recorded outcome ("Closed as false
  positive.") with **Reopen** for eight seconds. Reopening keeps the outcome you
  recorded on file until you close the case again with a new one, so to correct a
  misclick, reopen and close it again with the right disposition. If an AI
  investigation that was running when you closed the case has since replaced your close,
  the notice goes away, and **Reopen** changes nothing: it says "The AI investigation
  already reopened this case." If someone else reopened it first, it says "This case was
  already reopened."

## Select cases and run bulk work

Row selection (the checkbox, X or Space, **Select all visible**) is offered only to a role
that can act on cases: `cases:write`, `cases:assign`, `cases:reinvestigate` or
`cases:close`. Use a row checkbox (or X, or Space) for an individual case. **Select all visible**
selects the loaded rows that match the current view; when more cases match than are
loaded, **Select all N matching** takes a snapshot of every matching case from the
server, up to 5,000. The row checkbox is separate from row navigation, so selecting
never opens a case. Changing search, filters, sort, or scope does not silently discard
hidden selections. Use **Clear case selection** (or Esc) to clear everything. The bulk
toolbar is shown only while at least one case is selected; rows being changed by bulk
work show their progress.

| Action | Permission | Input and behavior |
| --- | --- | --- |
| Close… | `cases:close` | A disposition is required, with an optional resolution and note; closes each selected case |
| Resolve… | `cases:close` | A disposition is required, with an optional reason and note; uses the analyst `resolve` action |
| Acknowledge | `cases:write` | Confirmation; sends `acknowledge` for every selection and moves each eligible case to Investigating |
| Assign | `cases:assign` | Analyst or team; changes owner without changing lifecycle status |
| Add tag | `cases:write` | Appends one non-empty tag while preserving and de-duplicating existing tags |
| Set status | `cases:write` | Choose Open, Investigating, On hold, or Escalated; the server validates each transition |
| Set disposition | `cases:write` | Choose True positive, False positive, Benign, Suspicious, Duplicate, or Undetermined without closing the case |
| Reinvestigate | `cases:reinvestigate` | Confirmation warns that each case reruns the full metered AI pipeline and may change verdict, confidence, and status |

A bulk close or resolve records the chosen disposition on every case as that analyst's
classification, exactly as a single close does. When some of the selected cases have
required runbook steps open, the dialog says how many and takes one optional shared
reason; a bulk close never fails a case for open steps. Screenshots are not taken in
bulk: add them on each case, under **Files** on its Activity tab.

**Set status** and **Set disposition** leave out the cases the AI agent closed (a
terminal case whose first decision was the agent's automatic close): "Cases the AI agent
closed are left out; review them instead." The form says how many of the selected
cases that is, the confirmation after submitting repeats it, and when every selected
case is one of them nothing is queued. Review such a case on its own instead of
relabelling it in bulk. A missing permission hides that action
rather than leaving an unusable menu item. In Demo Mode, bulk changes are unavailable
because they run as background jobs, which Demo Mode does not run; open a case to change
it.

The Console does not execute these selections as a browser-owned per-case loop.
Close, Resolve, Acknowledge, Set status, and Set disposition submit a `case_lifecycle`
job; Assign submits `case_assign`; Add tag submits `case_tag`; and Reinvestigate submits
`case_reinvestigate`. Each request carries the exact selected `case_ids` snapshot and
validated action input. A later selection, filter, assignee, tag, or status change in
the browser cannot mutate an accepted job.

The confirmation remains open while admission is ambiguous and reuses the same
per-intent idempotency key across a retry or double-submit. After `202 Accepted`, the
dialog closes immediately and the Console confirms that work is running in the
background. Reinvestigation retains its explicit warning that every selected case can
incur model cost and change verdict, confidence, or status. The authoritative progress,
success/failure counts, cancellation request, and bounded failure reasons then live in
**Analytics → Jobs** and the durable **Inbox** entry. Work is not cancelled when the
operator changes pages or reloads.

Cancellation is cooperative and does not undo completed case changes. Each item is
re-authorized and reloaded before execution; unsafe ambiguous in-progress items fail
closed after lease recovery rather than being applied twice. A terminal action opens
a current Cases context (active or resulting status, exact assignee, or exact tag) through
a strict same-app route allowlist. It is not an exact retained cohort of every attempted
case ID. Use the job counts and bounded failures together with case history and Audit.

## Authority and audit

The model may recommend a verdict, but deterministic `case_manager.decide()` remains
the sole automatic close/escalate authority. Human bulk lifecycle actions use the
same guarded server action path as their single-case equivalents; re-investigation
uses the existing metered case route. UI eligibility is guidance only: the backend
rechecks permission and state for every requested case.

Every successful change is audited. Job admission, start, checkpoints, and terminal
outcomes are also attributable and reconciled before side effects continue. Execution
rechecks the authenticated actor's live grants; losing authority fails closed. A mixed
terminal result keeps successful changes and reports failed case IDs within the bounded
failure projection; it does not roll the successful work back or falsely report an
all-or-nothing transaction.

Agreement statistics in grading and analytics count only grades that compare the
analyst's judgement with an AI verdict. Settling a needs-human hand-off, closing a
duplicate, or classifying a case with no AI verdict is recorded as feedback but is not
counted as agreement or disagreement.

## Cases the agent closed

The Automated scans page is gone (Round 14). It showed the same autonomous cases that
Case Manager shows with better filters and actions. An old `#/scans` bookmark now opens
Case Manager with **Closed by the AI agent** applied, and removing the chip shows the
whole queue again. Bulk **Set status** and **Set disposition** leave these cases out
(see [Select cases and run bulk work](#select-cases-and-run-bulk-work)).

## When to use the Cases page

Continue to use **Triage → Cases** when its table columns, saved views, or established
bulk workflow are a better fit. Opening a case from that table hands the record to Case
Manager rather than opening a second drawer, so evidence and actions have one canonical
detail implementation. Use Case Manager directly for continuous queue-to-evidence work.

See [Cases](cases.md), [Investigation](investigation.md),
[Background jobs](../operations/background-jobs.md), and
[Deterministic decisions](../concepts/deterministic-decisions.md).

---
title: Cases
description: Find, assess, assign, progress, and close cases without crossing the deterministic decision boundary.
---

# Cases

A case is Agentic SOC's durable, human-reviewable record for a correlated security story.
It preserves source provenance, selected event identifiers, risk, the agent verdict,
the code decision, analyst actions, cost, and an append-only lifecycle history.

## Find the work that matters

Open **Triage → Cases** for the established table workflow, or **Triage → Case
Manager** for the additive split-pane queue and case workspace. Search by display or
internal case ID, title, entity, rule, source, or tag. Narrow the table by status,
disposition, severity, assignee, time, or cross-source relationship. Saved views and
column choices are personal preferences; they do not change the underlying case.

The table sits on one **Case queue** panel. It opens on the columns a triage pass reads:
**Case ID**, **Title**, **Severity**, **Status**, **Outcome**, **Assignee** and
**Updated**. Confidence, Verdict, Risk, Entity, Category, Urgency, Alerts and Enrichments
are one click away in the **Columns** menu, and once you change the columns your choice
is kept. The search, three primary filters and **More filters** sit above the table, and
an active filter shows as a removable chip. When the list holds Demo cases, one **Demo**
badge beside the panel title says so (its tooltip: the cases are synthetic). A **Rule**
filter shows the cases one rule opened, which is where a rule sheet's **Show the N
cases** lands. On a phone the table becomes a list of cases, 50 at a time, the summary
strip is two columns, and every filter (and your saved views) is in one **Filters**
sheet.

The summary strip above the table counts the whole store, not only the loaded rows:
**Active**, **Resolved or closed**, **Needs human**, and the severity bands. Active,
Resolved or closed and each severity band show their share of the loaded cases under them;
Needs human reads "awaiting an analyst". Pressing a tile filters the table to it.
**Needs human** counts open cases that need a person: an active case whose status is
needs human or whose AI verdict is Needs human. A closed case is never counted there,
whatever the AI said. When a count cannot be read, the tile falls back to the loaded rows
and says so.

The **Outcome** column shows each case's outcome of record:

- the analyst's classification once a person has classified the case, for example
  **False positive** with the person glyph in the cell; its tooltip reads "Closed as
  false positive by an analyst";
- **Not recorded** for a case an analyst closed without recording a classification; its
  tooltip reads "Closed by analyst: outcome not recorded" ("Resolved by analyst: ..."
  for a resolved case);
- **Declared benign**, also with the person glyph, for an operator rule-policy close;
  its tooltip reads "Closed by analyst policy (declared benign)";
- **Auto-closed**, with the AI glyph, for an automatic close; the verdict it closed on,
  such as "Auto-closed as false positive", is its tooltip; and
- otherwise the case's current disposition, which no analyst has classified yet. Its
  tooltip says where that value came from: "Mapped from the AI verdict", "Recorded on
  the case", "No outcome recorded yet", or "Not yet assessed by the AI" (the cell then
  reads Undetermined), each followed by "no analyst has classified this case yet". There
  is one exception. When an analyst classified the case and a later AI investigation then
  set its status, for example a close that the run replaced, the tooltip reads
  "Classified by an analyst before a later AI investigation set the status".

The cell is a glyph and words at the Status column's size, with no badge, and a screen reader hears the tooltip's
words too. Once a person has classified, resolved or closed a case, or a rule policy or
the automatic close policy closed it, the column reads as the case header in Case
Manager does. Before that, Case Manager shows the AI's assessment (for example "AI:
Needs human") and this column shows the case's disposition, marked as no analyst's
call; see [The outcome of a case](case-manager.md#the-outcome-of-a-case).
Entity values in the table offer **Ask AI**, which opens a Workspace chat about that
value.

Case Manager is the intended successor. The Cases table itself remains available for
its mature table/saved-view workflow, but opening a row or case deep link shows a
short announced handoff and opens that exact record in Case Manager. The selected
`caseId` survives refresh and browser history. Use Case Manager directly when you
want queue, detail, and bulk operations in one continuous workspace. See the
dedicated [Case Manager guide](case-manager.md) for exact selection, resize,
permission, and failure semantics.

Selecting rows opens bulk actions. Closing or resolving cases, from the bulk bar or with
a row's one-click **Close** (shown only on an open row, and only with `cases:close`),
opens a dialog that requires a disposition, so every closed case records what it was.
When a case's runbook still has required steps open, the dialog also asks why; the close
is never blocked (see [Runbooks](../intelligence/runbooks.md)). Bulk **Set status** and
**Set disposition** leave out the cases the AI agent closed (a terminal case whose first
decision was the agent's automatic close): "Cases the AI agent closed are left out; review
them instead." The menus say how many of the selected cases that is, the confirmation
repeats it, and when every selected case is one of them nothing is queued; review such a
case on its own (see [Cases the agent closed](case-manager.md#cases-the-agent-closed)).
The bulk bar sits at the foot of the screen, centred on the page beside the navigation
rail and never over it. When its actions do not fit on one row they wrap onto a second,
so every action stays in view.
Bulk changes are unavailable in Demo Mode; the bar says so on its own line above its
actions. Long-running Case
Manager operations snapshot the
selected case IDs and submit one server-owned background job. The dialog closes after
`202 Accepted`; work continues across navigation or reload and reports progress in
**Analytics → Jobs** and **Inbox**. A partial terminal result keeps successful changes
and reports bounded per-case failures rather than rolling the whole selection back.

The terminal action opens a safely allow-listed Cases context such as active status,
resulting status, assignee, or tag. That destination is a useful current filter, not
an immutable cohort of every attempted ID: cases can change again and other cases can
match the same filter. Use job counts, case history, and Audit for exact accountability.

## Status and disposition are different

**Status** is the work lifecycle:

| Status | Meaning |
|---|---|
| New | Created but not yet investigated |
| Open / needs human | Investigated and awaiting an analyst |
| Investigating | An analyst or re-investigation is working the case |
| Escalated | Marked for analyst escalation |
| On hold | Paused for information, maintenance, or a third party |
| Resolved | Work is complete and pending final close or audit |
| Closed | Terminal |

**Disposition** is the investigative outcome: true positive, false positive, benign,
suspicious, duplicate, or undetermined. Closing with a disposition records the
analyst's conclusion; it does not rewrite the earlier agent verdict. Once an analyst
has classified a case, that classification is its headline ("Closed as false
positive"), and the AI verdict stays visible as a labelled second line.

## Work a case

The canonical Case Manager detail has six tabs, one lane each, on Alt+1 to Alt+6.
Cases no longer opens a separate sheet with another copy of the same controls. Beside
every tab, the **case facts** list the outcome, signal, times, source and entity, tags
and campaign, and the record. From a wide enough pane they are a column, shown or hidden
with **]**; a narrower pane opens them in a side sheet.

- **Summary**: the case at a glance, a visual incident overview with one small graphic per
  module, each tagged with where it comes from: the **Situation** band (the AI verdict and
  confidence against the auto-close bar of today's policy, the risk's recorded factors as a
  stacked bar and the SLA clock, with the decision line saying who settled the case;
  **View record** opens the policy inputs and automation applied), the AI summary (the
  AI's reading in at most three sentences, its recommended action and its key findings),
  the runbook's **Response** as a phase strip with its next step, the **Attack chain**
  (ATT&CK techniques on the tactics in order), the **Activity** (the detection window and
  the case clock on their own scales), the **Scope** (the values the events name, with
  counts) and the **Related cases**. **How this case was built** opens the input →
  correlate → risk assigned → triage → investigate → decision story in a side sheet; Risk Assigned shows the scoring run's arithmetic (with
  today's weights, said so, for older cases).
- **Evidence**: what the sources said. **What happened**, the entities, then **Threat
  context**: indicator reputation, ATT&CK context, and the persisted redacted Input
  alerts → Correlation cluster → Opened case explanation. Focus or hover its nodes for
  source counts, grouping, threshold/window, status, and verdict; raw identifiers and
  payloads are excluded. Related cases, any baseline and the raw events follow.
- **AI investigation**: the AI assessment, the investigation inputs, the full
  tool/reasoning trace, and earlier gradings of the AI.
- **Response**: the runbook attached to the case with its pinned version and progress,
  the Next step card, one tab per phase with its steps, and **Other tasks** (the case's
  free-form tasks). With no runbook attached it says so and offers **Start runbook**;
  the tab shows "Abandoned" when the only runs on the case were abandoned. A completed
  run stays workable (its optional steps, **Reopen step**); only an abandoned run, or
  every run while runbooks are turned off in Settings, is read only. Without
  `runbooks:read` the tab shows the tasks alone. See
  [Case Manager](case-manager.md#work-the-runbook).
- **Activity**: discussion with reactions, files, and the history with who, when, why
  and the actions taken; an automatic decision shows the reason it recorded.
- **Chat**: case-scoped questions using the shared chat engine.

In Case Manager, the header offers one primary action for the case's state, and **Take
action** holds the other state-changing, investigative, and export commands: the
lifecycle actions, disposition, re-investigation, **Start runbook**, refresh, case chat,
JSON/Markdown export, and notification as permissions allow. The tabs are intentionally
not repeated as menu actions. **More options** holds the case link. Exports are
available as JSON or a Markdown handoff report.

## While the AI works on a case

While an AI investigation runs on a case, its header shows **AI working** and the queue
row shows the same mark. The run's result decides the status when it finishes, even if a
person closed the case meanwhile; people's notes, dispositions and files are kept. See
[Case Manager](case-manager.md#when-the-ai-is-working-on-a-case). Point at the **AI
verdict** to see how the code decided, with the thresholds recorded at the time; see
[Explainable numbers](explainable-numbers.md#the-decision).

## Lifecycle actions and permissions

- Reading cases requires `cases:read`.
- Acknowledge, hold, resume, escalate, de-escalate, reopen, and non-terminal status
  changes require `cases:write`.
- Closing, resolving, or otherwise reaching a terminal state requires `cases:close`.
- Assignment requires `cases:assign`; discussion requires `cases:comment`.
- Re-investigation requires `cases:reinvestigate`.
- Seeing the runbook on the Response tab requires `runbooks:read`; starting a runbook and working its
  steps requires `runbooks:run`. Approving an action step also needs the step's
  approval role (someone without it sees which role can approve instead of a working
  **Approve**), and the person who recorded the action cannot approve it. Each
  read-only lookup also needs the grant of the data it reads.

The server rejects illegal transitions. Reopen a terminal case before moving it to
another non-terminal state; use the dedicated close or resolve action rather than a
generic status setter. A resolved case is the one exception: closing it is its final
step, so **Close case** works on it directly. A closed case cannot go back to Resolved
without a reopen. Setting a disposition changes no status, so it works on resolved and
closed cases alike.

Closing or resolving by hand is never blocked by a runbook. When the attached runbook
still has required steps open, the close dialog lists them and asks **Why are you
closing with required steps open?**; the answer is saved with your name in the case
activity and the audit log, and the steps stay open in the runbook record. Marking a
duplicate needs no reason, a bulk close takes one optional shared reason, and automatic
closes never look at runbook steps.

## Automatic decisions

The model produces `FALSE_POSITIVE`, `TRUE_POSITIVE`, or `NEEDS_HUMAN` with a
confidence value. Deterministic code then compares the verdict, confidence, risk,
and configured auto-close policy.

- False-positive auto-close is enabled by default only above its confidence bar and
  below its risk ceiling.
- True-positive auto-close is disabled by default and requires an explicit operator
  opt-in.
- `NEEDS_HUMAN` and missing verdicts can never auto-close.
- Automatically closed cases record an objection window and remain reopenable by
  an authorized analyst.

Analyst actions and automatic decisions are separately attributed in the history and
audit log.

## Close the feedback loop

When closing or resolving, select a disposition deliberately. The disposition picker
starts empty, so the recorded outcome is always your own choice. The dialog says
whether your classification agrees with the AI and records that for you; when it
overrides the AI verdict, say why in the note (required then), since the note is kept
as precedent for future investigations. Rating the AI's accuracy and reasoning is
optional, under **Rate the AI**.
Confirmed false positives can produce a pending suppression proposal and can be
indexed as prior-case context. Neither process silently changes decision policy.

See [Investigation](investigation.md), [Collaboration](collaboration.md),
[Background jobs](../operations/background-jobs.md),
[Runbooks](../intelligence/runbooks.md), and [Approvals](../automation/approvals.md).

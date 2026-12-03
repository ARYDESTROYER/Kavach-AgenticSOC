---
title: Runbooks
description: Write, review and publish your team's response procedures, and work through them on a case.
---

# Runbooks

Runbooks are your team's step-by-step response procedures. The matching runbook is
attached to each case that needs a person. Analysts work through it as a checklist; the AI
runs the read-only lookups and can draft notes. A runbook never closes a case; your case
policy does that.

Open **Intelligence → Runbooks** to see the library. Every runbook is used in three places:

- **The library and the editor**, where your team writes, reviews and publishes runbooks.
- **The case**, where the matching runbook appears on the Response tab of Case detail and
  Case Manager (the runbook and the case's tasks), with a Next step module on the Summary tab.
- **The investigator**, which reads the published runbook that specifically matches a
  cluster as trusted guidance before it investigates, and the knowledge search, which
  indexes published runbooks. The Generic incident fallback is never given to the
  investigator as guidance.

The library lists every runbook with where it came from (Built-in, Yours or Imported), the
rules and techniques it applies to, its state, its phases and steps, its runs in the last 30
days and when its review is due. The figures above the list count runs, completed runs and
cases with a runbook from your cases, so they need `cases:read`; without it they say so and
the rest of the page works. A figure that is still loading or could not be read says so
rather than showing a number, and when a month of runs is too large to count in full the run
figures read "at least". When you go back from a runbook to the library, focus moves to
the runbook you just left, on a phone too; if the library cannot be loaded, focus moves to
the library heading.

Reading runbooks needs `runbooks:read`. Writing, sending for review, retiring and
restoring a version as a draft need `runbooks:manage`. Publishing, sending a version back
to draft, restoring a retired runbook and marking a runbook reviewed need
`runbooks:publish`. Working through a runbook on a case needs `runbooks:run`.

## Phases and steps

A runbook is an ordered set of phases, each holding one or more steps. The phases are a
fixed vocabulary that follows NIST SP 800-61r3 and SANS PICERL; most runbooks use three or
four of them.

| Phase | NIST SP 800-61r3 | SANS |
|---|---|---|
| Triage | DE.AE, RS.MA | Identification |
| Investigate | RS.AN | Identification |
| Contain | RS.MI-01 | Containment |
| Eradicate | RS.MI-02 | Eradication |
| Recover | RC.RP | Recovery |
| Close and learn | RC.CO, ID.IM | Lessons learned |

Every step is one of five kinds:

| Kind | Who does it | What the case keeps |
|---|---|---|
| Check | A person verifies something, written as the question it answers | Status, a note and an optional link; "Escalate if" and "Benign if" are shown as a pair |
| Lookup | The suite runs a read-only query | The result, labelled "Collected automatically", with its parameters and when it ran |
| Decision | A person picks one of two to sixty options | The option, who and when; an option can mark later steps Not applicable |
| Action | A person acts in another system | Who, when, where and the outcome; Agentic SOC does not run the action |
| Record | A person notifies, documents or hands off | As for an action; Agentic SOC does not send anything |

A step is required unless it is marked optional. Closing a case by hand with a required
step still open asks for a reason; it never blocks the close. Automatic closes never look
at runbook steps, and recording a decision never changes the verdict.

Each step can also name who does it, who approves it (Action and Record steps, honoured only
when step approvals are on in Settings), the evidence it needs before Done, a target time
that is shown and never enforced, and RE&CT and D3FEND ids.

## Which runbook a case gets

**Applies when** lists the conditions a runbook needs. Each condition matches any of its
values, and a runbook needs every condition it lists:

- rules (exact rule values) and ATT&CK techniques (a parent technique matches its
  sub-techniques);
- entity types, sources (a source id or `type:<source type>`), a minimum severity and a
  minimum number of events;
- verdicts, case statuses and tags; and
- the fallback, which matches any case and is used only when nothing else matches. The
  built-in Generic incident runbook is the fallback, and
  **Attach Generic incident when nothing matches** in
  **Settings → Integrations → Runbooks → Runbooks on cases** turns it on or off.

When several runbooks match, the most specific wins: a rule match first, then a technique
match, then the other conditions, then the fallback. Ties go to the higher priority, then the
runbook that matched the most conditions, then the newest published, then the id in
alphabetical order. The case's Response tab says why a runbook was attached ("Matched rule
ssh_auth_failed and technique T1110").

Matching happens twice. Before the investigation, a cluster has no verdict, status, tags and
often no techniques yet. A condition whose fact is not known yet is tolerated only behind a
rule match, so a runbook that names its rules still guides the investigator; without a rule
match, an unknown fact blocks the match. When the case needs a person, every fact is known
and every condition the runbook lists must match.

Tags carried over from an earlier version of a runbook (its tags and keywords) are
conditions like any other: the case must carry the tag. Every converted runbook that gained
one carries an import note saying so.

Matching is free: no model is called. A runbook attaches to a case at most once; a later
change to the case attaches another runbook only when it matches more specifically than every
runbook already on the case, and it never removes one.

### The fallback and the investigator

Only a specific match guides the investigator. When the fallback is all that matches, the
case records it (it shows as **Selected only** in the Investigation view) and it attaches
for people, but the investigator gets no runbook block and no extra searches from it (its
text stays in the knowledge search like any Published runbook): a checklist that matches
every case says nothing about this one, and as trusted guidance it pulled verdicts toward
NEEDS_HUMAN. Guidance from a specific runbook can change the verdict the investigator
returns, and so which cases your policy closes automatically; turn **Guide the agent with
the matching runbook** off in Settings to give the investigator no runbook guidance, and
**Use Published runbooks in retrieval** off as well to keep runbook text out of its
knowledge search.

## Writing a runbook

In **Intelligence → Runbooks**, choose **New runbook**, or **Create a runbook** beside a
rule in **Rules with no runbook**, which starts with that rule in Applies when. The editor
has three views of the same runbook:

- **Edit** shows an outline of phases and steps beside the selected step's form. Add a step
  by kind from **Add step**, add a phase from **Add phase**, and move a step by dragging it or
  with Alt and the arrow keys. **Runbook details** at the top of the outline holds the title,
  summary, use when, prerequisites, priority, owner, review cadence, the techniques the
  runbook covers, search phrases and references (https links only).
- **Preview as analyst** shows the case's runbook as an analyst will see it before anyone
  starts. **Fill with** a recent matching case resolves the lookup values from that case (a
  screen reader hears when they arrive and which values the case does not have), and
  the meter shows the investigator guidance against its limit, for example "Investigator
  guidance: 2,140 of 6,000 characters". A version over it can be published, but the
  investigator is not given it. A fallback runbook shows no meter: it is a checklist for
  people and the investigator is never given it as guidance.
- **Source** shows the Markdown. Chips and front matter are the same fields; edit either, and
  the outline follows as you type.

The editor checks the runbook as you work and lists each problem beside its field and in a
summary under the outline; each entry in the summary moves to its field. A problem you fix
goes away at once. A new runbook shows a problem only once you leave its field or try to
save, and its summary once you try to save; a save the server refuses lists every problem
and moves focus to the summary. Publish stays unavailable while problems remain and says how
many ("Fix 2 problems to publish"). A new runbook's id must not be taken: the Id field says
so, and the rest of what you wrote is kept.

Nothing you type is lost to a save that is still running: an edit made meanwhile stays, and
the page shows it as unsaved. This holds for the first save of a new runbook too: its own page
opens with what you typed meanwhile as unsaved changes. While you have unsaved changes, the
actions that would replace them (Mark reviewed, Retire, Send back to draft and restoring a
version) wait until you save or discard. Changing a step's kind keeps what you wrote for the
old kind, such as Escalate if or the decision options, and brings it back if you switch back;
a field you cleared stays cleared, and removing the step, **Reload** or discarding the draft
lets go of anything kept this way. If the Markdown in **Source**
has a problem when you switch to another view, the editor asks first, because the outline
keeps only the last version that read correctly.

**Which cases would this match?** tests the runbook you are editing against the last 500
cases of the last 30 days: the cases that would get it, the cases where another runbook wins
(named), and the near misses with the condition that failed. Nothing is attached and no
metric changes. It needs `cases:read`.

A Lookup step's **Test with a case** runs the lookup once against a case you choose, without
saving anything. It needs `runbooks:manage`, `sources:read`, `cases:read` and the lookup's own
grant.

If someone else changes the runbook while you work on it, your next write says "Someone else
changed this draft. Reload it to see their changes." Your edit stays in the Source view until
you reload. **Reload** loads their version, so your next save is made on top of their change
and never over it. Your own version stays on the page as a labelled copy (**Show your
version**, **Copy your version**) until you dismiss it or leave, so you can take back what you
still need. When you had no unsaved edits (for example, you pressed **Publish** or **Retire**),
there is nothing of yours to keep: Reload loads their version and no copy is kept.

**Add condition** under the header opens a picker for the condition you choose (a rule, a
technique, the severity and so on). The picker stays open, with focus in it, until you press
**Done** or Escape or click elsewhere, so you can add several values in a row, by mouse or
keyboard. **Done** keeps what the picker shows: a value you typed but did not add with Enter
becomes a condition (if it is refused, the picker stays open and its field says why), and
**Minimum events** adds its 1 even if you leave the number as it is. Escape and a click
elsewhere add nothing. Done and Escape return you to the condition's chip you opened the picker
from, or to **Add condition**; a click on another field leaves you in that field.
Without `runbooks:manage`, `#/runbooks?id=new` says you cannot create runbooks instead of
opening an empty draft.

### Limits

Every field has a limit, which the editor counts as you type and the server checks when you
save. A draft may run over a field's limit, though never over the number of steps or the size
of the Markdown file; only a version within every limit can be published.

| What | Limit |
|---|---|
| Title | 120 characters |
| Summary (one line) | 2,800 characters |
| Use when, Prerequisites | 5,000 characters each |
| Owner | 1,200 characters |
| Steps | 400 per runbook |
| A step's title or question | 160 characters |
| A step's instructions | 20,000 characters |
| Focus, Escalate if, Benign if | 3,000 characters each (one line) |
| Decision options | 2 to 60 per Decision step, each label at most 800 characters |
| Rules in Applies when | 500, each at most 2,560 characters |
| Techniques | 500 |
| Sources | 200 |
| Tags | 200, each at most 640 characters |
| Search phrases | 50, each at most 2,000 characters |
| References | 100 https links, each at most 5,000 characters |
| A lookup filter value | 2,560 characters |
| The Markdown file | 640 KiB |

On a case, a step's note holds up to 40,000 characters, a reason (Not applicable, Blocked,
an approval, abandoning a run, or closing a case with required steps open) up to 5,000, a
step's evidence up to 100 links or ticket references (a link up to 5,000 characters, a
ticket reference up to 1,200), and a recorded action's where and outcome up to 2,000 and
5,000. An AI draft a person confirms as the note holds up to 20,000 characters. A case keeps
up to five runbook runs and 10 MiB of runbook records.

The investigator reads a runbook only up to its guidance limit, 6,000 characters unless an
administrator changes it (see [The Markdown format](#the-markdown-format)): that limit is
not a field limit, and long fields count toward it.

## Lookups

A Lookup step runs one read-only query with values from the case. Case values are passed as
parameters, never written into query text, and results are untrusted data shown as plain
text.

| Tool | Reads | Needs |
|---|---|---|
| Log counts (`log_stats`) | counts and top values in the case's sources, at most 50 keys | `sources:read` |
| Log search (`log_search`) | matching log rows, at most 20, shown to people only | `sources:read` |
| Indicator reputation (`enrich`) | the reputation of one case value, through the cached enrichment path | `enrichment:read` |
| Related cases (`related_cases`) | cases that share the entity or rule, at most 10 | `cases:read` |
| Campaign membership (`campaign`) | the campaign the case belongs to | `cases:read` |
| ATT&CK context (`mitre`) | the bundled technique reference | `runbooks:read` |

A viewer without a lookup's grant sees the step and its status but not the result.

**Case values** are written in double braces: `{{case.rule}}`, `{{case.source_id}}`,
`{{case.first_seen}}`, `{{case.last_seen}}`, `{{entity.ip}}`, `{{entity.user}}`,
`{{entity.host}}`, `{{entity.domain}}`, `{{entity.hash}}`, `{{entity.url}}` and
`{{entity.email}}`. A case without the value reads "This case has no source IP" (or the value
named) instead of running.

**Filter fields** for the log tools:

- `ip`, `user`, `host`, `rule`, `rule_name` and `severity` are logical names. Each means the
  source's own mapped field, so one runbook works on every source.
- `action` is the ECS field `event.action` on every source (it is empty where a source does
  not record it).
- Any other name is read as a log field path exactly as written, such as `event.outcome`,
  `destination.ip` or `url.domain`.

**Values**: `ip`, `user`, `host` and `rule` take their own case value (`ip` takes
`{{entity.ip}}`, `rule` takes `{{case.rule}}`) or a literal of the same kind, such as an IP
address for `ip`. `rule_name`, `severity` and `action` take a literal only. A physical path
takes a literal or any case value.

**Window**: by default an hour either side of the case
(`case_first_seen-1h..case_last_seen+1h`); you can also give `now-24h`, `now-7d`, `today`,
`yesterday`, `this_week`, `last_week` or your own range. A window spans at most 30 days and
never reaches past the moment the lookup runs.

**When it runs**: "When the runbook starts" runs it in the background, at no cost, as soon
as the runbook attaches; "When the analyst presses Run" waits for an analyst.

## Review and publishing

In **Intelligence → Runbooks**, a runbook moves through four states: **Draft**,
**In review**, **Published** and **Retired**.

- Editing a published runbook creates a draft; the published version stays live until the
  draft is published. Cases already working through a version keep that version, and the
  editor says how many ("3 open cases stay on v4").
- **Send for review** asks someone with `runbooks:publish` to look at it. They can publish it
  or send it back to draft with a reason. A publisher may also publish a draft directly.
- **Publish** makes that exact version live: it is bound to the version and its contents as
  you reviewed them, so a change made in the meantime is refused and you reload first.
- When separate approval is on (**The publisher must differ from the author** in
  **Settings → Integrations → Runbooks → Publishing and review**,
  `runbooks.require_distinct_approver`), nobody who wrote or edited a version can publish
  it; another person with publish rights must.
- **Retire** stops a runbook matching new cases. Runs that used it keep working and stay
  readable. A draft that was never published can be discarded; published history is never
  deleted.
- Each runbook has a review cadence (180 days by default). The library shows when a review
  is due, and **Mark reviewed** records the review without making a new version.

**History** lists every version with who published it, compares any two versions step by
step (steps added, removed, moved or edited, and which fields changed), and restores an old
version as a new draft. Restore waits while a draft or a version in review exists (discard or
publish it first) and while the editor holds unsaved changes.

Only a published version guides the investigator or enters the knowledge search. A draft,
a version in review and anything the AI writes never do.

### Sent back and retired versions

The reason a publisher gives when sending a version back shows on the draft, in the
governance strip, with who sent it back and when ("Show all" lists earlier ones), and on that
version in **History**, newest first, for as long as the version is kept.

A retired runbook opens read only on its retired version ("Retired · read only", with who
retired it and when), and someone with `runbooks:publish` can **Restore** it from the editor
header, which makes that version live again. A draft or a version in review the runbook still
holds is kept and named under **Waiting**, with its review notes; once the runbook is restored
you work on it as usual. Restoring a version as a draft from **History** is how you start a
retired runbook's next version: the draft waits beside the retired version until someone with
`runbooks:publish` restores the runbook.

## Trials

A trial measures what a new version would change before you publish it. It runs the
version's guidance in a separate investigation beside the normal one, on a sample of the
new cases it would guide once published, and compares what Agentic SOC would do with each.
It never changes a case, a verdict or what Agentic SOC decides, and it measures the AI
investigation only: the steps people follow are measured after you publish. A version goes
from **In trial** to **Published**; a trial never publishes anything by itself.

### Starting a trial

- **Start trial** (`runbooks:publish`) is in the editor header of a version in review, or
  of a draft, which it sends for review first. A version the investigator would not be
  given cannot start a trial, and the editor says why under the header before you click: a
  fallback (**Applies when: always**), a runbook that applies only after the verdict (it
  names a verdict or a case status), one that names techniques or tags but no rule, one
  over the investigator guidance limit, or one with problems to fix. Built-ins are trialled
  through a copy (**Duplicate to customise**).
- The **Start trial** dialog shows how many of the last 30 days' cases the version would
  have guided ("At least" when the read was capped), the limits that apply (cases per day,
  the trials' daily spend cap, and, when the AI budget has a limit, the share of it at which
  no separate investigation starts), and two
  settings for this trial: the **Target paired cases** (30 to 2,000, 100 by default) and the
  **Minimum days** (1 to 90, 14 by default). While row-level data scope applies to you, it
  counts no case and says "Trial figures are hidden while row-level data scope is on."
  instead.
- Only first investigations of new cases are sampled, at most a set number a day, and no
  separate investigation starts once the day's AI spend, the next call included, would reach
  the budget headroom or the trials' own daily cap. A live run that did not reach its verdict
  through the investigation (the kill switch, the time cap, a model failure or a budget
  block) is never sampled. Its model calls appear on the **Runbook trial** line of the Cost
  page and count inside the daily AI budget.
- Cases the router closes on its benign shortcut never read a runbook, so the trial cannot
  change them: they are counted, at no cost, and never take one of the trial's stored cases.

### While a trial runs

- The library shows the runbook as **In trial vN**, and **In trial** in the State filter
  lists every runbook with a running trial. A published runbook with a trial of its next
  version keeps **Published v2** with "v3 in trial" under it. The governance strip shows an
  **In trial** stage with the paired cases so far and the reading.
- Its version cannot be edited. **Stop trial and edit** (or **Stop trial** in **More**)
  asks for a reason and returns it to In review. The stopped trial stays on the Trial view,
  marked Stopped, until a new trial starts; it is then listed under **Earlier trials**. It is
  in **History** from the moment it stops.
- **Publish vN** opens a dialog with the reading. When it is **Not enough evidence yet** or
  **Trial behind**, you give a reason ("Why publish now"), which the publish row records
  with the trial's evidence. If a case was classified since the view was read and the
  reading changed, the dialog asks for the reason then. A publisher under row-level data
  scope cannot read the trial, so the dialog says so and always asks for the reason. Sending the version back or retiring the runbook ends the
  trial too, and retiring a runbook in trial needs `runbooks:publish`.
- When the normal investigation closed a case and the trial would not have, a person may be
  asked to review it in the [auto-close review](../automation/auto-close-review.md) queue,
  without being told why.
- The person who started the trial gets an Inbox notice when sampling stops, and one the
  first time the trial would have closed a case people confirmed as a threat. Each follows
  what that person could open now, checked as the Trial view checks them. When they could
  not open it (row-level data scope applies, or the account is gone, disabled or without
  the view's permissions), the first names no figure and does not invite a read of the
  trial, and the second is not sent, because it would name the reading and a case they may not read. When that
  cannot be checked right now, the notice waits for the next read of the trial.

### Reading a trial

The editor's **Trial** view (beside Edit and Preview, for people who can read cases) leads
with one word: **Trial ahead**, **No clear difference**, **Trial behind** or **Not enough
evidence yet**, why, and the progress toward the target and the minimum days. A trial's
figures and sampled cases come from every case it sampled, so while row-level data scope
applies to you the Trial view of a running trial reads "Trial figures are hidden while
row-level data scope is on." instead, as the runbook figures do, and the library shows the
trial's version and stage without its reading. The reading is checked in this order:

1. **Trial behind** at once when the trial would have closed a case the normal
   investigation did not, and people confirmed it as a threat (the case is named), or when
   the normal investigation made the right call significantly more often.
2. **Not enough evidence yet** before 30 paired cases, before the minimum days, while more
   than a fifth of the disagreements wait for a person's classification, or with fewer than
   10 classified disagreements before the target.
3. **Trial ahead** when the trial made the right call significantly more often.
4. **No clear difference** otherwise.

"Significantly" is an exact McNemar test on the classified disagreements, at 0.01 until the
trial reaches its target and 0.05 after, because a reading people look at every day is a
series of looks. These thresholds are fixed, not settings.

Below the reading:

- **Comparison**: the same paired cases in two columns, the normal investigation and the
  investigation with this version: would close automatically, would escalate, left for a
  person, agreed with people, right calls, missed threats, the median cost per case (with
  `cost:view`) and the median time to a verdict. Below 30 cases a share shows only its
  counts ("27 of 27"); from 30 it adds the rate ("30 of 31 · 96.8%"), and its explanation
  gives the 95% interval.
- **Where they differ**: the disagreements, how many people have classified, how many wait
  for a classification, the blind reviews asked, and the paired test, which reads **Nothing
  to test yet**, **No significant difference yet** or **Significant difference** (one input
  of the reading, never a reading of its own).
- **People**: on the cases the normal investigation sent to a person, how people classified
  them and how often each AI path matched their call, labelled **Comparison, not cause**:
  people saw the case after the normal investigation, so this is not a randomised human arm.
- **Compared with what the normal investigation had**: the same figures by the guidance the
  normal investigation was given (no runbook, an earlier version of this runbook, or another
  runbook), and **By rule**.
- **Sampled cases**: each case with both answers and people's classification. While a
  classification can still arrive (the case is open, or it was closed and a review of it is
  pending), both answers read "Hidden while the case is open or in review" and the Review
  column reads Hidden, for every viewer: nobody working or reviewing the case learns either
  answer, or why it was picked, here. They show once the case is classified, or closed with
  no review pending. While the review queue or a sampled case cannot be read, the case
  stays hidden and counts as waiting, and the Trial view says it cannot be read right now
  rather than show a reading built without it.
- **Not in the comparison**: cases the router closed on its benign shortcut before any
  runbook is read (the same by construction, counted at no cost), investigations that never
  read the runbook or are still running, cases left out and why (among them a real
  investigation Demo Mode paused), the Lookup dry run counts per lookup, and the spend so
  far. Each lookup of the dry run is also written to the Audit log, without its results.
- **Earlier trials** of this runbook, each with its paired cases and reading.

Every figure in the reading, the comparison, Where they differ, People, the two breakdown
tables and "Not in the comparison" explains itself: hover for the sentence, or select it for
the inputs, the steps and **Copy calculation**. (The sampled cases table lists each case's
recorded answers and cost as they are.) A share's explanation names its measure and its column, for
example "Would close automatically, normal investigation: 32 of 33 paired cases".

### Trial settings

**Settings → Integrations → Runbooks → Trials** (`runbooks.trial`) holds the switch for all
trials (off pauses every running trial), the sample (automatic, or a fixed share of the
matching cases), cases per trial per day, separate investigations per day for all trials,
the daily trial spend cap, the share of the daily budget at which trials stop, how many
trials may run at once, the defaults a new trial starts with (target paired cases, minimum
days), the days after which a trial stops sampling, the Lookup dry run, the disagreement
reviews and how many a day, and **Require a trial before publishing**. Trials need runbooks
and **Guide the agent with the matching runbook** on. The sample, the cases per trial per day,
the target, the minimum days, the days after which sampling stops, the Lookup dry run and the
disagreement reviews are copied onto a trial when it starts, so a change to them applies to
new trials. The switch, the separate investigations per day, the spend cap, the budget share,
the reviews per day, the trials at once and **Require a trial before publishing** apply at
once. See [Configuration](../reference/configuration.md#runbooks).

### Demo Mode

A seeded Demo starts with one runbook in trial, **Scanner triage with the approved scanner
list** (a copy of the built-in Scanning and reconnaissance runbook), with about 30 paired
cases over 18 days and a reading of Not enough evidence yet. Real trials are paused while
Demo Mode is on, and Start trial and Stop trial are refused, as every runbook write is.

## The built-in library

Twelve runbooks ship with Agentic SOC and are updated with its releases: phishing, malware
on an endpoint, ransomware, brute force and password spray, compromised account, cloud
identity and access keys, data exfiltration, web application attack, scanning and
reconnaissance, suspicious outbound traffic, privileged misuse and insider activity, and the
Generic incident fallback.

Built-ins are read only. **Duplicate to customise** makes a copy you own as a draft; once your
copy is published it replaces the built-in for matching, and the built-in is listed under
**Show replaced built-ins**. A case-automation rule that names the built-in still attaches it.
In Demo Mode the editor's write actions are shown disabled, with "Runbooks cannot be edited
in Demo Mode." beside them.

## The Markdown format

Every runbook has one Markdown file: front matter, then a heading per phase, then a heading
per step with its attributes and key lines. **Export as Markdown** writes exactly this form;
**Import Markdown** reads it and always creates a draft.

````markdown
---
id: brute-force-password-spray
title: Brute force and password spray
summary: Many failed sign-ins against one or more accounts, from one or many sources.
use_when: A detection reports repeated failed authentication against our accounts.
version: 4
priority: 60
owner: soc-leads
review_every_days: 180
mitre: [T1110, T1110.003]
applies_when:
  rule_ids: [ssh_auth_failed, win_logon_failure_burst]
  mitre: [T1110]
  entity_types: [ip, user]
references:
  - https://attack.mitre.org/techniques/T1110/
---

## Triage

### Is the source internal or external? {#source-scope kind=check}
Focus: source IP, its network zone and the asset inventory.
Escalate if: the source is an internal host that is not an approved scanner.
Benign if: the source is an approved vulnerability scanner or a known test.

Look the source up in the asset inventory before anything else.

### How many accounts were tried? {#accounts-tried kind=lookup}
```lookup
tool: log_stats
filter:
  source.ip: "{{entity.ip}}"
  event.outcome: failure
group_by: [user.name]
window: case_first_seen-1h..case_last_seen+1h
limit: 20
run: on_attach
```

## Investigate

### Is this a confirmed compromise? {#decide kind=decision}
Options:
- confirmed: Confirmed compromise
- suspicious: Suspicious, unconfirmed
- benign: Benign | skips: block-source, reset-credentials

## Contain

### Block the source at the edge {#block-source kind=action optional react=RA3101 d3fend=D3-NI}
Record where you blocked it (firewall, WAF or ticket number).
````

- A step heading carries `#<step id>` and `kind=` (both required), and optionally `optional`,
  `owner=<role>`, `approval=<role>`, `evidence=note` or `evidence=note_or_attachment`,
  `target=<n>m` or `target=<n>h`, `react=` and `d3fend=`.
- `Focus:`, `Escalate if:`, `Benign if:` and `Options:` are key lines at the start of a step.
  The rest is instructions for people: paragraphs, lists, bold, italics, inline code and https
  links. Instructions are never part of the investigator's guidance.
- A Lookup step holds its query in a fenced `lookup` block.
- `version` is written on export and ignored on import. An unknown key is reported as a
  problem, never dropped silently. A file is at most 640 KiB.

The investigator reads the title, summary and use when, then the kind, title, focus, escalate
and benign lines of each Triage and Investigate step, then the step titles of the later phases.
That guidance has a limit: 6,000 characters unless an administrator sets another, from
3,000 to 30,000, in **Investigator guidance limit** under Settings → Integrations → Runbooks.
A version over the limit can be published, and people run it as usual, but the investigator
is not given it, never only part of it: a later step's "Escalate if" can never be left out
while an earlier "Benign if" stays in. The investigation records why. The editor's meter,
the library and the runbook's page say so ("Too long for the AI investigator: people
only"), and the setting counts the Published runbooks over the value you enter.

A higher limit costs tokens: every 1,000 characters of guidance adds about 250 tokens to each
model step of an investigation, which the per-case token cap (`caps.max_tokens`, 20,000 by
default) counts. At the default an investigation makes the same steps it made at 3,000.
With 12 events and 20 knowledge passages, a four-step investigation reaches the cap past
about 8,000 characters and goes to a person, so raise the cap with the limit: a five-step
investigation at 30,000 characters uses about 65,000 tokens.

## Coming from an earlier version

Earlier versions kept two separate lists, "Reference runbooks" and "Response playbooks". On
upgrade, each stored document of either kind became one runbook: a document whose guidance
fits the new rules is published and due for review, and one that needs changes is a draft
with its problems listed. The library shows a one-time note with the counts and a
**Show imported** filter. The investigator now reads each step's title and focus line, so
check each imported runbook. A case-automation rule that named an earlier procedure attaches
the runbook it became; see [Detection and rules](../automation/rules.md).

## Related pages

- [Case Manager](../analyst/case-manager.md), where analysts work through a runbook.
- [Detection and rules](../automation/rules.md), for attaching a runbook from a rule.
- [Knowledge and memory](knowledge-memory.md), for the knowledge search and operator memory.
- [Permissions](../reference/permissions.md), for the runbook grants.

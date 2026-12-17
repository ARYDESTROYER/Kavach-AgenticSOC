---
title: Daily event review
description: Every morning at 06:00 one background run reads the previous day's event logs, finds leads by code and writes a report with the exact queries. Turn it on, read the report, grade and act on leads.
---

# Daily event review

Every morning at 06:00 in its time zone, the **daily event review** reads the previous day's
event logs (not the alerts) on the Elasticsearch and push sources you choose. It finds
**leads** by code: an indicator sweep, pairs never seen before, rare values, a seeded random
sample of the day and two library hunts. It writes a report with the exact query of every
read, sends an Inbox notice and adds a line to the Standup.

The review is **off by default**. It reads a whole day of your SIEM, so a SOC manager turns it
on after a passing source test. It never closes a case, never changes a source, and never
sends a log value outside Agentic SOC; it calls an AI model only when
[lead triage](#lead-triage-by-the-investigator) is on.

Open **Triage → Workspace → Hunts**. The address is
`#/hunts?tab=reports|leads|schedule|metrics`, with `run=<run id>` for one report and
`lead=<lead key>` for one lead (on the Reports tab, the lead's card in that report; on the
Leads tab, the lead's sheet when the lead is in the dates shown). A link to a report that is no
longer listed opens that report, or says it is no longer kept, never another one.

## What it reads, and when

- **Event logs only.** The review reads the feeds a source declares as **Events** (and push
  sources declared as events), and leaves out documents marked `event.kind` `alert` or
  `signal` inside them. A source whose feeds declare no Events feed is not read: declare one
  on the source page's **Feeds** tab. Alerts are already investigated by the pipeline; the
  review is about the activity no rule raised.
- **Elasticsearch and push sources.** OpenSearch and Wazuh sources are not reviewed in this
  version ("Not reviewed: the daily event review reads Elasticsearch sources and push sources
  only in this version."). A push source keeps only its newest 500 events, so the review sees
  those and nothing older; see
  [Send event logs to a searchable store](../sources/event-logs-by-push.md).
- **Two dates.** The **fire date** is the day the review runs (at 06:00); the **reviewed
  date** is the day before it, the day it reads. A report is named for its reviewed date:
  "Daily event review of Tuesday 15 Dec 2026 (Europe/London)".
- **The window** is the reviewed date from midnight to midnight in the review's zone (23 or
  25 hours on a clock-change day), ending no later than now minus the ingestion delay (15
  minutes by default). Data indexed later for that day is not reviewed.
- **The zone** is the one the Schedule tab names, else the SLA policy's zone (UTC when it has
  none). Every date and time on the page names its zone.
- **Days.** The review fires on the weekdays you choose (all seven by default). A skipped day
  is never reviewed later.
- **Catch-up.** When the backend was down at 06:00, setup was unfinished or a manual run was
  still running, the review still runs up to 12 hours late (**catch-up hours**); later than
  that, the day reads Missed with the reason.

## Turn it on

You need `hunts:manage` and `sources:read` (Super admin or SOC manager in the default roles),
and a fresh sign-in.

1. Open **Triage → Workspace → Hunts → Schedule**.
2. Under **What it reads**, choose up to 8 sources. Each needs a passing
   [Test connection](../sources/index.md) (Ready, or Works with warnings) in the last 7 days;
   a source that has none reads "Test this source first" with a link to its Test tab.
3. Check **Expected reads**, then **Save**.
4. Select **Turn on**. The dialog names the plan in one sentence ("Every day at 06:00
   (Europe/London) this reads the previous day's event logs on SIEM: about 21 reads, at most
   60. It never closes a case or sends a log value outside. You become its owner, and reads
   are audited as made for you."), lists each source's readiness and the fields each method
   reads, and warns when the run may reach its time limit. **Turn on** stays disabled, with
   the reason, until a source is ready.

<figure markdown="span">
[![The Turn on the daily event review? dialog over the Schedule tab: every day at 06:00 (UTC) it reads the previous day's event logs on Production SIEM, about 10 reads, at most 60, and never closes a case or sends a log value outside. Production SIEM reads Tested 17 Dec 2026: Ready, then what each method reads, Run once now (optional), Cancel and Turn on.](../assets/screenshots/hunts-enable.webp) ](../assets/screenshots/hunts-enable.webp)
<figcaption>Turn on, on a fresh install with one Elasticsearch source declared as events.</figcaption>
</figure>

You become the review's **owner**: its reads are audited as made on your behalf, and it runs
only while you still hold `hunts:manage`, `hunts:run` and `sources:read`.

**Turning it on never looks back.** The first review runs at the next 06:00 and covers the day
before it; turning it on at 10:00 reviews nothing today. **Run once now (optional)** in the
dialog reviews the last 24 hours at once.

With sign-in turned off there is no fresh sign-in step, and the owner reads "Anyone (sign-in
is off)". If sign-in is turned on later, the review pauses until someone turns it on again.

**Settings → General → Automation → Daily event review** shows whether it is on and when it
runs next, with **Open schedule** ("Reading the schedule" while it loads). The plan is edited
only on the Schedule tab: a change to `hunting` through the general settings answers "Change
the daily event review on the Hunts page, Schedule tab."

## The Hunts page

The title row shows the review's state and one main action:

| State | Chip | Action |
|---|---|---|
| Off, never turned on | Off | **Set up the review** (or "Ask a SOC manager to turn it on."); on the Schedule tab, **Turn on** |
| Off | Off | **Turn on** |
| On | On · next run Thu 06:00 (Europe/London) | **Run now** |
| Running | Running · Rare values, 3 of 7 | **Run now**, disabled ("A daily event review is running.") |
| Paused | Paused | **Turn on again** |
| Demo | Demo | none |

The page offers only what you may do. While role-based access is off, the server lets Super
admins and SOC managers change and turn on the review, those two and analysts and responders
run it, grade and promote, and Super admins, SOC managers and tier 2 analysts investigate a
lead; the page follows the same rule. **Turn on** also needs permission to read sources, and
says so when you lack it. Closing a dialog returns focus to the button that opened it.

### Reports

A day list on the left (a select on a phone), newest first, each day with its outcome
(Succeeded, Partial, Failed, Missed or Running), a **Manual** mark for a Run now report, and
its leads and new leads. The list header names the zone its dates are in.

The chosen report shows:

- **Header**: the reviewed day, when it started and finished, reads used of the cap, time,
  cost (when you hold `cost:view`), "History: 14 days", and any gap ("Finished with gaps: the
  read limit was reached").
- **Sources**: one chip per source with the feeds read, or why it was not read.
- **Leads**: the lead cards (below).
- **Methods**: one row per method with its hypothesis (Actor, Behaviour, Location, Evidence),
  its outcome and sentence, reads and leads, and the query sent to each source: a line in the
  Logs query language (or, for the indicator sweep, what it looks for), **Copy the request**
  (the request as sent), **Open in Logs** and **Show the request**. A request too long to keep
  whole says "Shortened, the full request is in the audit log." beside the button. When a
  method read a source more than once, the row says so; every read's query is in the audit
  log.
- **Random review**: the strata sampled, with counts, how many were sampled and how often the
  expected fields were filled; then the telemetry findings.
- **Download**: **Download NDJSON** or **Download CSV** in the report's `⋯` menu (the report,
  its methods and leads and, with `sources:read`, the leads' events re-read, at most 1,000).

### Leads

A table of leads from the last 14 reviewed dates (choose a range of at most 31 days), with
the reviewed date (the column head names the review's zone, as in "Reviewed (UTC)"; on a
phone the list says "Reviewed dates in UTC"), the entity, the methods, the score, New or Seen
before, the state (Open,
Useful, Benign, Not enough information, Promoted to case 1042, Suppressed until 12 Jan 2027)
and the review sample mark. Filter by method, state, grade or new. When a day held more leads
than its list keeps, a row says how many more are in that day's report.

<figure markdown="span">
[![The Leads tab of the Hunts page: filters for the last 14 days, any state, any grade, any method and new or seen before, 55 leads, and a table of reviewed date in UTC, entity, methods such as Random review, Indicator sweep and First-seen pairs, score, New or Seen before, state and the Sample mark.](../assets/screenshots/hunts-leads.webp) ](../assets/screenshots/hunts-leads.webp)
<figcaption>The Leads tab in the seeded Demo.</figcaption>
</figure>

<figure markdown="span">
[![The lead sheet over the Leads tab: Lead on 10.40.1.50 from the review of Wednesday 16 Dec 2026 (UTC), score 50, found by Random review and new today, its events with Open in Logs, the state Open, and Promote, Investigate, Mark benign and the three grades, which Demo mode cannot change.](../assets/screenshots/hunts-lead.webp) ](../assets/screenshots/hunts-lead.webp)
<figcaption>A lead's sheet in the seeded Demo.</figcaption>
</figure>

The table is one tab stop: Up and Down (or j and k) move between leads, Space selects, Enter
opens the lead sheet, Escape closes it and returns focus to the row. The grading keys **1**
(Useful), **2** (Benign) and **3** (Not enough information) work only while focus is in the
table, and the page announces what they did ("Graded 3 leads Useful."); in Demo Mode they
announce why nothing changed. The selection bar has the same grades as buttons. Opening a
lead writes its `run=` and `lead=` to the address, so the link opens the same sheet.

The **Suppressions** list below the table shows every active suppression; holders of
`hunts:manage` can remove one.

### Schedule

- **When**: the time (a 24-hour `HH:MM` field), the time zone, the days, and the next run
  with the day it will review. Without a zone of its own the review uses the SLA policy's,
  and says so; when that is UTC and your browser is elsewhere, the tab offers your browser's
  zone. A time earlier than the ingestion delay after midnight is refused, because the end of
  the reviewed day would not be indexed yet.
- **What it reads**: the sources (those the review cannot read are listed with the reason),
  the methods (slots 1 to 4 on or off, 0 to 2 library hunts a run, lead triage), and the
  **watchlist**: up to 200 addresses (or ranges), users, hosts, domains, hashes or URLs you
  want swept every day, each with a note.
- **Limits**: reads per run (60), minutes per run (30), the read deadline (20 seconds), the
  random sample size (200), history days (14), manual runs per day (2) and, when you hold
  `cost:view`, the lead triage spend limits.
- **Expected reads**: the reads each method reserves on each source, live as you edit, with
  the sentence that names the first method over the cap.
- **Library**: the six built-in hunts with their ATT&CK techniques, their queries, whether
  each source has the fields they need, and their ES|QL with **Copy** (see the
  [Hunt library](../intelligence/hunt-library.md)).
- **Owner and history**: the owner, when it was turned on, and the last 30 days as marks with
  their state and reason.
- **Save**, **Turn on**, **Turn off** and **Run now**. Save sends the plan revision you read;
  if someone saved since, it says "Someone changed the daily event review a moment ago." with
  **Reload**.

<figure markdown="span">
[![The Schedule tab of the Hunts page in Demo mode: When, at 06:00 in UTC every day with the next run and the day it reviews, and What it reads, the Elasticsearch (ECS logs) source marked Ready, the four methods switched on, Library hunts a run set to 2 and Lead triage by the investigator off by default.](../assets/screenshots/hunts-schedule.webp) ](../assets/screenshots/hunts-schedule.webp)
<figcaption>The Schedule tab in the seeded Demo, which cannot be changed there.</figcaption>
</figure>

After a change of time zone while the review is on, the tab warns, for a viewer who can read
the audit log and run or change the review, which hours the change leaves unreviewed: "Run
the review once now to cover it." This covers a change made on this tab and, when the review
has no zone of its own, a change of the SLA policy's zone in **Settings**, which moves the
review too. The warning comes from the change's audit record, so reading it is recorded as a
view of the audit log (once per plan change or zone in a browser session).

### Metrics

Lead precision (below), leads and new leads per method and per day, runs, missed days,
outcomes by method, data problems, reads, time and cost per run (median and 95th percentile),
and the ATT&CK techniques the hunts covered, over the last 90 days. Every figure has an
Explain.

<figure markdown="span">
[![The Metrics tab of the Hunts page with Demo figures: lead precision 13.3% with its 95% interval of 5.3% to 29.7%, 7 runs and 0 missed days, 55 leads with 49 new, 0 data problems, a Leads per day chart over the last 7 reports split into new and seen before, and the By method table from First-seen pairs.](../assets/screenshots/hunts-metrics.webp) ](../assets/screenshots/hunts-metrics.webp)
<figcaption>The Metrics tab, Demo figures.</figcaption>
</figure>

## The methods

One run works through up to seven methods ("slots") in order. One **read** is one method
against one source; a read sends at most 12 requests, one at a time.

| Slot | Method | What it looks for | Reads per source | Leads at most |
|---|---|---|---|---|
| 1 | Indicator sweep | Values on your watchlist, and the external indicators (outside addresses, domains, hashes, URLs) of cases a person classified true positive in the last 30 days, in every role field | 1 per kind group with something to sweep: addresses; users and hosts; domains, hashes and URLs | 4 |
| 2 | First-seen pairs | A user signing in successfully from an address range (`/24` or `/64`) it has not used in the history, and a user active on a host it has not used; the two kinds take turns | 2 | 4 |
| 3 | Rare values | One field a day, in turn: `process.name`, `dns.question.name`, `url.domain`, `user_agent.original`, `event.action`; values on at most 2 hosts and under 0.1% of the history | 1 | 3 |
| 4 | Random review | A seeded random sample of the day, scored (below), with a telemetry check | 4 | 5 |
| 5, 6 | Library hunts | The two built-in hunts the rotation picks for the day, among those your sources can run | what the read limit leaves, at most 10 each | 2 each |
| 7 | Lead triage | Off by default: a note by the investigator on the top leads | 4 per lead | none |

The history is the 14 days before the window (3 to 30). A pattern across midnight is seen:
the sequence reads one hour before the window. The library rotation favours a hunt whose
technique was the most common in last week's cases, one with no detection rule covering
it, and one that has not run for a while.

Each method ends with an outcome: **Validated** (found what its hypothesis describes),
**Invalidated** (looked and found nothing that matches), **Inconclusive** (found something,
or could not read everything, but not enough to say), **Failed (no data)** (the fields are
missing, or no source declares event logs) or **Not run** (read limit, time limit, turned
off, no source could be read, or spend limit).

## The read plan and the worst-case time

The plan reserves, per source, the fixed methods' reads (up to 3 + 2 + 1 + 4 = 10) and leaves
the rest of **reads per run** (60) to the two library hunts. With 60 reads, five sources fit
and leave 10 reads for the library; six fit exactly and leave none (the library methods read
"Not run: read limit"); seven do not, and saving or turning on answers "The plan needs 70
reads for the random review and the methods before it, more than the 60 allowed per run.
Turn a method off, choose fewer sources or raise the read limit."

Every read has a **deadline** (20 seconds) that covers its wait for the source's read limit
and every request; the remaining time is sent as the request's own timeout, so a slow shard
answers "at least" rather than holding the run. So a run takes at most reads per run times
the deadline: 20 minutes with the defaults, inside the 30-minute **time limit**. When the
limits allow more than the time limit, the Schedule tab and the turn-on dialog say "The run
may stop at its 30 minute limit before every read is made." A source that fails three reads
in a row is skipped for the rest of the run.

The review reads with the lowest priority of a source's shared read limit: at most a fifth of
it, and nothing while an investigation is waiting for that source. A read that cannot get a
turn before its deadline is not sent ("Not read: the source was busy.").

## The random review and telemetry check

Slot 4 reads a seeded random sample of the day's event records (200 by default), shared
between sources by the square root of their event counts and spread over each source's
datasets and outcomes, at least 3 from each and at most 20. The seed is derived from a secret
salt kept with the schedule, so nobody can predict which events a day will sample; it is
recorded in the report afterwards.

Each sampled event is scored for one entity (a user for a sign-in, a host for a process or
DNS event, an internal address for network traffic), then the method reads the history of
its rare values, failures followed by a success for the sampled users, and the hour-of-week
activity of the 20 highest-scoring entities. A sampled event becomes a lead from 25 points.

The same sample checks your telemetry: a field filled 20 points less often than in the
previous review, events stamped more than 5 minutes in the future (clock skew), events
arriving more than an hour late at the 95th percentile, and silent feeds. Each finding is a
data problem in the report.

## Leads

A **lead** is one entity (an address or network, a user, a host, a domain, a hash or another
value), or one entity with the value it was paired with, that one or more methods found. One
lead lists every method that found it. Its **score** adds up its components, each with an
Explain:

| Component | Points | When |
|---|---|---|
| Known indicator | 40 | A watchlist value, or an external indicator of a true-positive case of the last 30 days |
| First seen | 25 | A pair absent from a history read that was not cut |
| First seen, a successful sign-in | +10 | The pair is a successful sign-in |
| Rare value | up to 20 | A value with a tiny share of its history (20 when absent from it) |
| Library hunt finding | 30 | A finding of a library hunt |
| Failures, then a success | 15 | A failure then a success for the entity within 30 minutes |
| Outside its usual hours | 10 | No ordinary activity for the entity at that hour of the week in 14 days |
| Unusually busy | 15 | At least 50 events in that hour and ten times its usual for that hour of the week |

Failures never count as "unusually busy", so a scan or a spray is not mistaken for a busy
machine. Labels such as "Entity has an open case" or "Entity had case 1042" inform, and never
add points. A run keeps at most 40 leads, 3 per entity, 5 per stratum of the random review and
each method's own limit. A lead reads **New today**, or "Seen in 2 earlier reports since 11
Dec 2026".

**A lead's events are read when you ask.** The card says how many events on how many sources;
**Show the event** (or "Show 3 of them" when the report kept fewer than it counted) re-reads
them from their source, and each read is written to the audit log first. An event opens in
the one event sheet. Without `sources:read` you see counts and entity values only: "You can
see counts and entity values. Ask for permission to read sources to see the events." Events
that have left their source read "These events are no longer in SIEM." (for a push source,
"no longer in its newest 500"). A first-seen pair counted without its events kept is opened
with **Open in Logs** on both halves of the pair (for example `@user:"sgupta" AND
@ip:"10.20.1.0/24"`), so Logs shows the pair's events rather than every event of the user
that day.

Each run marks three of its leads, chosen by a hash nobody controls, as the **review sample**.
Lead precision is measured from those, so a person's choice of which leads to grade cannot
flatter it.

## Grade, Promote, Investigate, Mark benign

Each action is written to the audit log before it takes effect, and the lead's row and open
sheets update on every console at once.

- **Grade** (`hunts:run`): **Useful**, **Benign** or **Not enough information**. A later
  grade replaces the earlier one; both stay in the audit log.
- **Promote** (`hunts:run` and `cases:write`): "Open a case for 10.40.1.16? The case is held
  for Me and is never investigated or closed automatically." It re-reads the lead's events
  (audited, as you), and opens a case held for the assignee you choose (yourself by default;
  someone else needs `cases:assign`). The case is in Active with its response clock running,
  and later events for it attach without an investigation. If an open case already holds those
  events, the lead joins it; when that case belongs to someone, it stays with them ("The lead
  joined case 1042, which stays with Dana."). When a declared-benign policy matches the
  events, the case still stays open, because you opened it, and the notice says so. If none of
  the lead's events can be read any more: "This lead's events are no longer in SIEM, so it
  cannot become a case." While the lead's case is open, a second Promote, even at the same
  moment from another console, answers "This lead is already case 1042.", and Investigate
  starts an AI investigation of that case instead; the case's history, the metrics and the
  audit log count the promotion once.
- **Investigate** (`hunts:run`, `cases:write` and `cases:reinvestigate`; shown only to holders
  of `cases:reinvestigate`): opens the case as Promote does and starts an AI investigation at
  once. "The auto-close policy applies, as for any investigation a person starts."
- **Mark benign** (`hunts:manage`): hides the lead from later reports for the methods you
  choose (every method of the lead by default; one suppression per method family) for 1 to
  180 days (30 by default), with an optional reason. The lead then reads "Suppressed until 12
  Jan 2027"; a later report counts the findings it dropped. At most 500 suppressions; remove
  one from the **Suppressions** list on the Leads tab.

No lead is ever promoted automatically, and a lead's existence, score, order and actions never
depend on model text.

## Lead triage by the investigator

**Off by default.** Turn on **Lead triage by the investigator** on the Schedule tab (under
**What it reads**) to have the investigator read the top leads of each run (3 by default, 1 to
5) and write a note on each, after the other methods:

- Per lead it re-reads the lead's events on the source holding most of them (one read, up to
  50 events) and tells the investigator how many there are, over what time and of which kinds,
  with the earliest five as sample rows; then it makes at most 3 reads of its own in lead mode,
  starting from the lead's entity and pair. All four count in the run's read limit and are
  audited before they are sent.
- The note opens with "Assessment: likely malicious", "likely benign" or "needs a person to
  look", with the confidence, then up to five findings and a next step. The report keeps 600
  characters of it ("The full note is in the audit log.") and up to three event references
  the reads actually returned; a viewer without `sources:read` sees the note without them.
- Spend is capped by the run (**Spend per run**, USD 0.50), by the day (**Spend a day**, USD
  1.00) and by the AI budget: no model call once the day's AI spend would reach 80% of the
  daily budget, or the 30-day spend 80% of the monthly budget. Every call goes through the AI
  gateway on the `hunt` usage surface, inside the AI budget. Like runbook trials, lead triage
  follows this spend guard of its own and sits outside the events share of the budget
  (`budget.events_share`), which only decides which event clusters are sent to an
  investigation.
- A lead not triaged says why: "Not triaged: read limit", "Not triaged: the daily review's
  spend limit is reached", "Not triaged: the AI budget is nearly used" or "Not triaged: the
  investigation did not finish". Triage never makes a run Partial.

Triage never opens a case, never decides one, never changes a lead, and has no enrichment
tool, so a value read from a log never leaves for a third party. Log values reach the model
only inside untrusted-data fences, at most five rows a read; a note is plain text in the
Console and is never passed to chat.

## Lead precision and metrics

**Precision** is Useful divided by Useful plus Benign, over the review-sample leads graded in
the last 90 days, per method and overall, with its 95% Wilson interval. It shows from 30
graded sample leads; until then the tab reads "Not enough graded leads yet (12 of 30)." and
each method "12 of 30 graded". Not enough information is counted apart, and leads graded
outside the sample are shown as **Graded by choice**. A method with low precision is a method
to turn off.

## Notices, the Standup and Jobs

- **Inbox**: a notice when a review finishes ("Daily event review of 2026-12-15
  (Europe/London): 4 leads, 1 data problem.") or is paused. It goes to the review's owner and
  to whoever started a run unless they muted the **Daily event review** category; everyone
  else who can read hunts gets it only after turning the category on in their Inbox
  preferences (off by default for them).
- **Channels**: the trigger **Daily event review finished** under **Settings → Integrations →
  Alerting & notifications** (off by default) sends the same line and a link to the report
  to every enabled channel after a scheduled run, through the overridable `daily_review`
  template. Each send counts in the notification figures of **Settings → Health**, like a case
  notice.
- **Standup**: "Daily event review of 15 Dec 2026 (Europe/London): 4 leads (1 new), 1 data
  problem." with
  **Open the report**, from the newest scheduled report of the last 36 hours, for viewers who
  can read hunts.
- **Jobs**: each run is a **Daily event review** job whose status follows its report; its row
  opens the report. It shows no pop-up when it ends (the Inbox notice is the one notification),
  and it cannot be started from the Jobs page.
- **Health**: the **daily event review** row of background work shows when it runs next and
  why it is paused, and opens the Hunts page.
- **Chat**: ask "walk me through this morning's daily event review" (see
  [Threat hunting](threat-hunting.md#the-daily-event-review-in-chat)).

## Who can do what

| Action | Permission | Default roles |
|---|---|---|
| Read reports, leads, the schedule and metrics | `hunts:read` | Every role |
| Run now | `hunts:run` and `sources:read` | Super admin, SOC manager, Analyst tier 1 and 2, Responder |
| Grade, Promote | `hunts:run` (Promote also `cases:write`, and `cases:assign` for another assignee) | Super admin, SOC manager, Analyst tier 1 and 2, Responder |
| Investigate a lead | `hunts:run`, `cases:write`, `cases:reinvestigate` | Super admin, SOC manager, Analyst tier 2 |
| Change the schedule, turn on or off, Mark benign | `hunts:manage` (turning on also `sources:read` and a fresh sign-in) | Super admin, SOC manager |
| See a lead's events and the queries | `sources:read` | as for Logs |
| See costs | `cost:view` | as for Cost |

While role-based access is off, the same role floors apply ("Role-based access is off. Only
Super admins and SOC managers can change the daily event review until it is on."). See
[Permissions](../reference/permissions.md#hunts).

## Costs

The review costs nothing in model spend unless lead triage is on: every method is code over
your SIEM. Its load on the SIEM is bounded by the read limit, the deadlines, the time limit,
one request at a time per source, and the lowest priority of the shared read limit.

## Privacy and audit

The review reads a day of everyone's event logs. So:

- every read writes an audit row before it is sent (the actor `daily_event_review`, a
  service, on behalf of the owner), with its query; a read whose row cannot be written is
  not sent, and three such failures in a row stop the run;
- viewing a report writes one `hunt.report_viewed` row per person and report every ten
  minutes, and each download writes `hunt.report_downloaded`;
- grades, promotions, investigations, suppressions and schedule changes are audited before
  they take effect;
- the review's own reads never count in Team activity.

## What "no leads" means

"No leads for 15 Dec 2026. This is not a sign that nothing happened: the review samples and
counts, and does not see everything." A method that read nothing because a field is missing
says Failed (no data), not Invalidated. A read cut by a timeout or a failed shard says "at
least", and a history read that was cut never turns a value into "first seen" or "rare".

## When it pauses, misses a day or fails

| What you see | Why | What to do |
|---|---|---|
| Paused: Dana owned this review and can no longer run it | The owner's account was turned off, its sign-in generation changed, or it lost a grant | **Turn on again** to become its owner |
| Paused: the review was turned on while sign-in was off | Sign-in was turned on later | **Turn on again** |
| Paused: none of its sources remain | Its sources were deleted, or a sources reset removed them (deleting a source takes it out of the review's plan at once) | Choose a source, then **Turn on again** |
| Missed: The backend was not running at 06:00 | Later than the catch-up hours | Use **Run now** to review the last 24 hours |
| Missed: Setup was not finished, The emergency stop was on, Demo mode was on | The pipeline was gated | Nothing; the next day runs |
| Missed: A manual run was still running | A Run now outlasted the catch-up hours | Nothing |
| Failed: The run reached its 30 minute limit | Too many reads for the time | Fewer sources or methods, or a longer limit |
| Failed: No selected source could be read | Every source failed | Check the sources' health and Test connection |

A run whose owner could not be checked (a store read failed) fails that day only and does not
pause. One review runs at a time: **Run now** while one runs answers "A daily event review is
running. Wait for it to finish." Run now reviews the last 24 hours, at most twice a UTC day for
everyone together ("You have used today's 2 manual runs."; with **Manual runs a day** at 1,
"You have used today's manual run."; at 0, "Run now is off: Manual runs a day is set to 0.").
While the review is on, the refusal adds when the scheduled run still runs ("The scheduled run
still runs at 06:00 (Europe/London)."). With none of its sources still configured, Run now
answers "Choose at least one source that holds event logs."

A cases or sources reset taken while a run is queued or running cancels it; a scheduled run's
day then reads Failed: "The run was cancelled."

## Keeping, deleting and exporting

The report list keeps the last 90 days (at most 200 reports), and the metrics cover the last
90 days. A report the list no longer keeps is deleted, with its leads, by a later run (a link
to it then says it is no longer kept). A cases reset deletes the reports, leads and metrics
and keeps the schedule and the suppressions; a factory reset deletes everything.
`DELETE /api/hunts/reports` (with a fresh sign-in and the phrase `DELETE HUNT REPORTS`)
deletes the reports without a reset. The data export includes the plan, the schedule (without
its owner or salt), the reports, leads, suppressions and metrics.

## Demo Mode

The Demo shows seven reports, one for each of the seven days before the Demo started (in UTC),
computed by the real review over the Demo's **Elasticsearch (ECS logs)** source with owner
"Demo", at no cost. Each reads as run at 06:00 (UTC) the morning after its day, except that no
time is later than the Demo start: a Demo started before 06:00 UTC shows its newest report as
run just before it started. The schedule's history agrees with the reports, and the review
reads as turned on an hour before its first morning. The reports are read-only: every write is
refused ("Demo Mode is on. These reports are computed from the Demo events and cannot be
changed."), and the Metrics tab shows **Demo figures**: the seven reports' runs, leads and
per-run figures, with graded sample leads seeded before them so precision shows. Turning on,
Run now and lead triage are not available in Demo Mode.

Turning Demo Mode on computes the seven reports in the background, which takes a few seconds,
so the Standup line and the chat suggestion appear without anyone opening Hunts first; opening
Hunts before they are ready waits for them.

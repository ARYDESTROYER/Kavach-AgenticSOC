---
title: Logs and search
description: Search every event your sources hold with one query language, read an event and the events around it, and find cases, sources and destinations without changing source data.
---

# Logs and search

Open **Triage → Logs** to explore the events of every enabled source that can be
browsed. Logs is read-only and needs `sources:read` when role-based access is on.

## The explorer

The page reads, from the top:

- **The header** holds the time range, **Off** or **Live**, **Refresh results** and
  **Keyboard shortcuts**. The time range offers the last 15 minutes, 1 hour, 4 hours,
  24 hours, 7, 14 or 30 days, the calendar ranges (Today, Yesterday, This week, Last week,
  This month, in your time zone) and a **Custom range**. Logs opens on the last hour (the
  last 24 hours in Demo mode) and reads at most 90 days at a time.
- **The query bar**: type a query (see [The query language](#the-query-language)) and
  press Enter. **Query syntax** opens a short cheat sheet.
- **The source strip**: one chip per source with the number of events it matched, or
  what happened to it: *Not searched* (select the **?** beside it for the reason, for
  example "The query names other sources."), *Did not answer in 8 s*, *Could not be read*,
  *Does not allow patterns* or *Left out after row 200*. A source searched over the events
  it keeps in memory says *Held in memory*. **Try again** runs the whole search again from
  the first row. The name of a source that was not searched or did not answer opens its
  page in **Sources** on **Test**, to find out why. **Queries sent** shows the KQL and the
  Query DSL each source was sent, with Copy.
- **The field sidebar** (shown from 1,400 pixels wide; **Show fields** brings it back
  on a narrower screen, and on a phone it is behind **Fields**): the common fields first
  (`source.ip`, `destination.ip`, `user.name`, `host.name`, `event.action`,
  `event.outcome` and others, then each source's own mapped fields, so a Wazuh or
  custom-mapped source is never empty), then every other field, 40 at a time. Each row
  shows the share of matching events that have the field. Open a row for its top five
  values, each with **Filter for** and **Filter out**, then **Add as column**, **Show
  events that have this field** and how the counts were taken. **Hide empty fields** is on
  by default.
- **Events over time**: one bar per interval (at most 120 bars), split by **Level**,
  **Kind** (Events, Alerts and Undeclared, the same kinds as the Kind column, so a record
  whose feed or source declares no role is counted as Undeclared, never as an event) or
  **Source**. Split by **Kind**, the page counts records, since Events is one of the
  kinds: the chart reads **Records over time**, a bar reads "12 records" and the status
  line "4,812 records". When the query keeps only alerts (`@role:"alerts"` beside the other
  terms, as an alerts answer's Open in Logs writes it), the page counts alerts under Level
  and Source: **Alerts over time** and "132 alerts". Hover or focus a bar for its counts. Click a
  bar to read that interval, or drag across bars to read the span; **Back to** returns to
  the window you came from. From the keyboard the chart is one stop: Left and Right move
  between bars, Enter reads the focused bar, Shift with an arrow selects a span and Escape
  clears it.
- **The status line**: how many events match ("4,812 events", or "At least 10,000
  events" until the chart's exact count arrives; records under the **Kind** split, alerts
  for a query that keeps only alerts),
  **Newest first** or **Oldest first**,
  the rows shown ("Rows 1 to 200 of 4,812") and **Columns**. Each figure explains itself
  when you hover or select it.
- **The event table**: Time, Source, Level, Rule, Host and Message by default. The time
  is in your time zone and the column header names it; a group row marks each new day.
  An alert carries a bell beside its level. **Columns** adds Kind, User, Source IP,
  Destination, Action, Outcome and any field (**Add as column** in the sidebar or the
  event sheet), and **Reset** returns to the defaults; your choice follows you to other
  devices. With an entity condition in the query, **Matched as** joins the columns.
- **The Kind column** says what each record is, from the role its feed declares: **Alert**
  (a bell), **Event** (a pulse) or **Undeclared** (a dashed circle: the record's feed declares
  no role, so it is not known whether it is an alert or an event; the tooltip says so). A
  record from a source without feeds (a push source) reads the kind its source declares, and
  the tooltip says "Alert from a source without feeds." or "Event from a source without
  feeds.". The event sheet is titled by the same kind (Alert, Event or Record) and names the
  feed by its label. With Kind shown, the bell moves off the Level cell.
- **Load 200 more** reads the next rows, up to 2,000. Past that, narrow the time range or
  the query.

While a new search runs, the results you were reading stay on screen, dimmed, and each
part (rows, chart, fields) is replaced in place as its own answer arrives, so nothing
jumps. If some sources did not answer, a note says how many and the results leave them
out. If none answered, the page says so and each chip says why.

### Pivot on an entity

**Search this IP in any role** (from the event sheet) and the Round 18 chat links write
an entity condition such as `@ip:"10.40.1.42"`. An entity band then appears above the
chart: the value and its role, when it was first and last seen in the range, and
**Matched as** (how many events hold the value in each role field: source, destination,
client, server, host or related). An event can hold the value in several roles, so these
counts overlap and do not add up. **Remove** takes the condition out of the query;
**Ask AI** asks chat about the value.

## The query language

One query language serves Logs today and hunting later. It is close to KQL.

| You type | It finds |
|---|---|
| `user.name:alice` | events whose `user.name` is exactly `alice` |
| `message:"failed password"` | a phrase; quote any value that holds a space, a bracket or a quote |
| `event.outcome:(failure OR unknown)` | any of several values (at most 100) |
| `NOT event.outcome:success` or `-event.outcome:success` | everything else |
| `destination.port >= 1024`, `@timestamp > now-15m` | a comparison on a number or a time |
| `network.bytes:[1000 TO *]` | a range; `*` leaves an end open |
| `process.name:power*` | a pattern (`*` and `?`), which must start with a character |
| `process.name:*` | events that have the field at all |
| `failed` or `"failed password"` | free text over the message fields |

`AND`, `OR` and `NOT` are written in upper case; a lowercase `and`, `or` or `not` is
searched as a word, and the bar says so. `NOT` binds tightest, then `AND`, then `OR`;
writing two conditions side by side means `AND`. Use brackets to group.

**Letter case.** Keyword fields compare letter case exactly: `user.name:Alice` does not
find `alice`. Analysed text fields (such as `message` on most mappings) and free text
ignore letter case.

**Quoting and backslashes.** Inside quotes, write `\"` for a quote and `\\` for a
backslash; a backslash before any other character stays a backslash, so
`process.executable:"C:\Windows\System32\cmd.exe"` finds that path as typed. A quoted
value is never a pattern: `file.name:"*"` finds a file named `*`.

**Colons.** After `field:`, a value runs to the next space or bracket, so
`@ip:2001:db8::1`, `url.full:http://a.example/x` and
`@timestamp > 2026-12-12T09:30:00Z` read as one value each.

### Filter by rule, severity, source or entity

In **Triage → Logs**, filter by rule with `@rule:"Port scan against the web tier"`, by
severity with `@level:high` or `@level>=high`, by source with
`@source:"Elasticsearch (ECS logs)"` and by an entity with `@ip:192.0.2.150`. A rule's
sheet (**Open all N in Logs**), a case's **Open in Logs** and chat answers write these
filters for you.

**Keywords.** Words that start with `@` are the product's own:

| Keyword | Value |
|---|---|
| `@ip`, `@user`, `@host`, `@domain`, `@hash`, `@url` | the value in any role field of its kind (`@ip` takes a network such as `10.0.0.0/8`) |
| `@ip.source`, `@ip.destination`, `@user.source`, `@user.destination`, `@domain.source`, `@domain.destination` | the same, in one direction |
| `@level` | `info`, `low`, `medium`, `high` or `critical` on each source's own severity scale; also `@level>=high` |
| `@role` | `events` or `alerts`, from the source's feeds. `@role:events` also matches records whose feed declares no role; the Kind column tells them apart |
| `@feed` | a feed id |
| `@source` | a source id or its name |
| `@rule` | a rule, exactly as named; on a feed with its own rule field, also that field on the feed's own indices |

**When something is wrong.** About 300 milliseconds after you stop typing, the query is
checked: a problem is underlined at its exact place and listed under the bar ("Problem:
No source in this search has a field named "event.outcom"." with **Use event.outcome**).
Select a problem to move the cursor there. A query with a problem does not run; the
results of the last query that ran stay, and the bar says which query that was. Notes,
such as a field that only some sources have, never stop a search.

**Suggestions.** While you type, the bar suggests fields (with their type), the `@`
keywords and, after `field:`, values the sources hold. Up and Down move into the list,
Tab or Enter inserts the chosen suggestion, Enter with nothing chosen runs the query, and
Escape closes the list.

**Clicks write the query for you.** Filter for, Filter out, Search this IP in any role and
every Open in Logs turn a value into query text one way only, always as a quoted value,
so a value that looks like query syntax (`") OR ("`) stays a value. A value that cannot be
searched for (a line break, a control or invisible character, more than 1,024
characters) leaves the action disabled with "This value cannot be searched for. Copy it
instead." A filter added to a query with `OR` at the top is bracketed first, a filter that
is already there changes nothing, and Filter out replaces its own Filter for.

## The event sheet

Select a row (or press Enter on it) to read the event beside the list (from 1,280 pixels
wide; full screen on a phone). The sheet reads the event again from its source and shows
its time in your time zone (the other zone in the tooltip), source, index, event id, kind
and feed ("Alert, Detections feed", "Event, ECS event logs feed", or "Record, Firewall feed
(the feed declares no role)" for an undeclared record), level, rule, addresses, user, host,
action, outcome and message, then the record:

- **Table** lists every field and value; **Find a field or value** narrows it. Each row's
  menu offers **Filter for this value**, **Filter out this value**, **Add as column**,
  **Search this IP in any role** (on address, user, host, domain, hash and URL fields) and
  **Copy value**; an entity value also offers **Ask AI**.
- **JSON** shows the whole record, searchable, with **Copy JSON** and **Download**.

The footer has **Copy link** (a Logs link that opens this event with your columns and
sort), **Surrounding events**, and **Previous event** and **Next event** when the list
allows. Moving to the next event keeps the current one on screen, dimmed, until the next
one arrives. While the sheet is open beside the list, the list keeps its time, level, host
and message columns clear of the sheet. When the source no longer holds the event, the
sheet says why, with **Try again** when the source did not answer.

The **Rule** of an event is its detection rule. An ordinary event whose source names no
rule shows the module that logged it as **Module** instead, and the table leaves its Rule
cell empty, so a routine DNS or web event never reads as a rule.

The same sheet opens from a source's **Events** tab, a case's **Evidence** and a chat
answer's matching events. Off Logs, its filter actions and **Open in Logs** open Logs on
the event's source around the event's time.

### Surrounding events

**Surrounding events** shows the events just before and after this one, with the event
marked **This event**. **Around** picks the **Same source**, **Same host** or **Same
user**; **Show 5 earlier** and **Show 5 later** read more (then 25 at a time, up to 100
each side). An event with no host or user says so and shows the source's events instead.
**Back to the event** returns. Selecting one of the surrounding events opens it: on Logs
it becomes the open row; in a case's Evidence, a source's Events tab or a chat answer it
opens in the same sheet, with **Back to the first event**.

## Live

Set the time range's refresh to **Live** to follow new events: every 5 seconds, while the
tab is visible and the window ends now, new events appear at the top and are briefly
highlighted (not with reduced motion). The rate line ("about 2.4 events a second") explains
how it was worked out. Live pauses while the pointer is on the rows, a row has keyboard
focus, or an event or a rule is open; while it waits it counts the new events ("Live paused
while you read. 12 new events.") and **Resume** carries on. When more new events arrived
than one refresh shows, a row between the new and the older events says how many are not
shown, with **Show them**, which searches exactly that gap. After three failed refreshes
Live stops and says so. Live follows the newest events, so it runs with **Newest first**
and on a window that ends now; picking it with **Oldest first** or a window fixed in the
past says why it stays off.

## Keyboard

| Key | Where | Does |
|---|---|---|
| `/` | Logs | focus the query |
| `g` | Logs | go to the results (the row you last used, or the first) |
| `?` | Logs | list these keys |
| `j` or Down, `k` or Up | the table | next or previous row |
| Right, Left | a row | move between the row's time and its rule |
| Enter or `o` | the table | open the event |
| `[` and `]` | the event sheet | previous or next event |
| `f`, `F` | a field row of the sheet | filter for, filter out the value |
| `c` | a field row of the sheet | add the field as a column |
| Escape | anywhere | close the innermost layer |
| Shift+L | Logs | turn Live on or off |

The table is one stop for Tab: Tab reaches the row you last used and the next Tab leaves the
table. **Skip to the results**, the first stop after the query, goes there directly.
Keys never fire while you type in a field, or with Ctrl, Alt or Cmd held. Inside a case,
the event sheet's keys stay in the sheet and the Case Manager's own keys keep their
meaning.

## Links and the URL

The address holds the query as typed, the window (relative and calendar ranges are kept
as written, so a link reads the same to whoever opens it) and the open event, so Back
undoes a search and a link reopens the same view. Links from earlier versions still
open: their rule, severity, source and entity filters are written into the query once.

## Sources held in memory and event logs that arrive by push

An Elasticsearch pull source is searched natively over everything its index pattern holds,
typed by its own field mapping and read with its read-only key. OpenSearch and Wazuh indexer
sources cannot be read yet. A
push, queue or object-store receiver keeps only its newest 500 events in memory; Logs
searches those, comparing values exactly, and its chip says *Held in memory*.

!!! warning "Forward event logs you want to search"

    To search event logs that arrive by push (syslog, HTTP, queues), forward them to
    Elasticsearch as well and add that cluster as a pull source (OpenSearch cannot be read
    yet). The push buffer is volatile: restarting the backend clears it.

**Check a cluster before you rely on it.** An operator can run
`scripts/probe_log_explore.py` against an index with a read-only key: it reads the field
capabilities, sends the explorer's searches, chart and field reads, and prints each
request's status, time, total and any refused clause, never a document value.

## A rule's sheet

Pressing a rule anywhere in the Console (a log row, a case's facts, Auto-tuning, the
Cyber Defence Center's top signatures, a dashboard rule widget) opens the same rule
sheet, on the last 3 days unless it was opened from a page with its own window. A strip
at the top counts the rule's alerts in the window (exact, or a floor when a source could
not count all of its data) and, for every case the rule ever opened, the cases, how many
are still open and the analyst outcome. Below it are alerts over time by severity, the
top source IPs and targets, the latest alerts, the cases, and the rule's facts (where it
is defined, its tuning and any "declared benign" policy). Each part checks its own
permission, so a missing permission hides one part, never the sheet, and the sheet never
states a zero it did not count. Opening it calls no model. **Open all N in Logs** opens
Logs on that rule, **Show the N cases** opens those cases, and **Ask AI about this rule**
asks chat about it.

## Browse one source

From **Platform → Sources**, open a source and choose its **Events** tab: its newest 25
events of the last 24 hours in the same event table, with how many events it holds in that
time. Select a row to open the event sheet. **Open in Logs**, on the tab or in the source's
row menu on the Sources list, opens the explorer on that source. A source that is turned off
still shows its events: the tab says that nothing new arrives from it and shows the events
it still holds. A source whose connector cannot list events is not read; the tab says "This
source cannot list its events." and offers no **Open in Logs**. While Demo mode is on, a
real source that could list its events says "Demo mode is on, and the Demo view reads only
the Demo sources, so this source's events are not listed here." An empty result can mean a
quiet source, a mapping mismatch or a source that has not received data; check source health
before concluding that the pipeline is broken.

A case's **Evidence** offers **Search in Logs** beside its primary entity: Logs opens on the
last 7 days with every event that holds the value in any role (`@ip:"203.0.113.9"`).

## Global search and command palette

Use the command palette to find:

- cases by ID, title, entity, tag, or source;
- configured sources by name, type, or ID;
- navigation and Settings destinations; and
- your saved chat conversations by their content.

The palette also offers **New chat**, **Open Reports**, and **Ask AI**, which opens a new
Workspace Chat with what you typed in the composer, ready to review and send. Chat
entries are listed after pages and settings, so pressing Enter on a page name still
opens that page.

Pages come first under **Go to page** when their name is what you typed, starts with it,
or has a word that starts with it: "appro" finds **Approvals** and "audit" finds **Audit
log**. Enter always opens the first row on screen: when matching cases and sources arrive
a moment after you type, they are listed above the other rows and the selection moves back
to the top, unless you already moved it with the arrow keys or the pointer.

Global search is bounded and requires `cases:read`. It is a navigation aid, not an
unbounded raw-event search engine.

**Open in Logs** on a Workspace Chat result opens Logs with the exact query and absolute
time window behind that result, so you can inspect the events yourself. A result filtered to
alerts opens with `@role:"alerts"`; one filtered to event logs or to undeclared records offers
Copy query instead, since `@role:"events"` also matches records whose feed declares no role.

## What is recorded

Each person's searches are recorded as **Logs searched** rows (one per query and set of
sources every ten minutes, naming the query and the sources read), and opening an event or
its surrounding events as **Log event viewed**. Nothing you search is sent to a model.

## Treat log content as data

Log messages, field names, entities, and raw payload values can be attacker
controlled. Agentic SOC renders them as plain text and fences them before any model use.
Do not copy an instruction embedded in a log into a trusted runbook or memory entry
without independent verification.

Continue with [Investigation](investigation.md) or the
[source support matrix](../sources/support-matrix.md).

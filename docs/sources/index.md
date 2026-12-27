---
title: Connect sources
description: Add, test, monitor, and safely expand an Agentic SOC 0.2 source.
---

# Connect sources

This guide applies to **Agentic SOC 0.2** and is for operators and integrators. A source is
one configured connector instance: a particular cluster, sender, broker, bucket, or
file input with its own identity, transport, feeds, mappings, and secret presence.

## Choose the physical path

| Path | Who initiates delivery | Built-in examples |
| --- | --- | --- |
| Pull | Agentic SOC polls a read/search API | Elasticsearch (OpenSearch and the Wazuh indexer can be saved but are not read yet) |
| HTTP push | The source posts to Agentic SOC | Generic webhook, Splunk HEC-compatible receiver |
| Socket | The source connects to a listener | RFC 3164/5424 syslog over UDP or TCP |
| Queue or stream | Agentic SOC consumes a broker | Kafka, SQS, Kinesis, Event Hubs, Pub/Sub, RabbitMQ, NATS, MQTT, Redis Streams |
| Object or file | Agentic SOC reads new objects or file content | S3, GCS, Azure Blob, local file/directory |

See the [support matrix](support-matrix.md) before choosing a connector. Reserved
vendor names in the API do not imply a built-in runtime connector.

## Safe onboarding sequence

1. In **Sources**, select **Add source** and choose a connector. The flow is a short
   sequence of steps in a side sheet; the setup wizard embeds the same flow.
2. Give the source a descriptive display name; its stable source ID is derived from it
   and cannot be changed later.
3. Configure the smallest useful scope: one test index, alert feed, queue, bucket
   prefix, or authenticated sender. Secret values go with the save and are never shown
   again; the Console shows only whether each is configured.
4. Test it. A pull source is tested before it is saved, and a key with more access than
   Agentic SOC allows stops the flow. A push or broker receiver is tested after the save
   with **Check delivery**: the receiver checks, **Send a test event** and **Listen for
   the next event**.
5. Choose each feed's role (Alerts, Events or Ignore) and map the fields. The test's
   findings suggest both.
6. Send one synthetic record with a unique native ID.
7. Verify the source's **Overview**, **Events** and the resulting candidate or case
   before widening scope.

## The Sources page

The list shows one row per source: its status word and the reason, the connector, the
events in the last 24 hours with a 24-hour sparkline, the cases it opened, its **Last
test** and the newest event. The figures above the list (sources enabled, events in 24
hours, cases opened, need attention) each explain how they are counted. Two banners
list the sources whose key has more access than allowed and the sources whose key was
lost at a restart. On a phone the list becomes one row per source.

The status words, worst first:

| Word | Meaning |
| --- | --- |
| **Error** | The last poll failed, or the source cannot be read (its key is lost or refused, or the server is not Elasticsearch). The reason says which |
| **Silent** | No recent events: the source may have stopped sending |
| **Listening** | A push receiver that is running and has not received anything yet |
| **Active** | The last poll succeeded, or events arrived in the last 24 hours |
| **Ready** | A static source with nothing to poll |
| **Idle** | Enabled, with no poll or event to report yet |
| **Disabled** | Turned off |

A warning finding (for example a poll window cut short) shows beside the word. **Last
test** reads **Ready**, **N warnings**, **N problems**, **Incomplete** or **Not
tested**, and **changed since** when the source's settings changed after that test.

Select a source to open its page. Its header has **All sources** to go back, the
source's name, its status and one action: **Test now** for a viewer who manages sources,
otherwise **Open in Logs**. **More actions** holds the rest: **Open in Logs**, **Make
primary**, **Turn on** or **Turn off** and **Remove source**. When **Open in Logs** is the
only other action, as in Demo mode, it is a button of its own rather than a menu. **Turn on**
is refused, with the reason, while another enabled syslog source listens on the same port.
The tabs are **Overview**,
**Feeds**, **Fields** (what the test saw for each mapped field), **Events** (the newest 25
events in the last 24 hours), **Test**, **Configuration** and **History** (the source's
audit rows and polls). A push receiver has no Feeds or Fields tab.

The Overview starts with **About this source**: the status and its reason, the connector,
the preset it started from, how it ingests, whether it is the primary source, its role,
and its last test. When a feed holds events dated in the future, **Held until their time**
says how many, and **Read position** says how far ahead a read position stands; both link
to the Feeds tab, where each feed gives its own count, the latest such event and when it
was counted. Then come the figures for the last 24 hours against the usual band, volume,
polls and cases. Chart labels are in your time zone, which each chart names once.

Without the Manage sources permission, or in Demo mode, the page offers **Browse
connectors** in place of **Add source**; see
[Browse connectors](presets.md#browse-connectors). **Configuration** edits the source in sections
(Connection, Feeds, Field mapping, Display, Correlation, Severity) and saves the
source and its key in one request; **Test changes** tests the unsaved settings first. The
saved notice names the source by the name it was saved with, and notices stack above the save
bar rather than over its buttons. Straight after a save the page and the Sources list read the
source that save returned, and any source it made no longer primary, so a second save made
before the list reloads, of either source, is not refused.

A save is checked against the version of the source your changes started from. If someone
else changed the source since then, the save is refused (`409 source_changed`) and nothing is
overwritten. Making a source primary changes the one it replaces, so a save built on a reading
from before someone else's **Make primary** is refused too and never makes the old source
primary again. A threshold tuning change to a feed's severity floor, and its rollback, change the
source the same way, so a save built on a reading from before it is refused and never writes the
old floor back. A save for a source someone else removed is refused the same way and never
creates it again. The tab says "Someone changed this source after you opened it." (or "Someone
removed this source after you opened it.") and keeps your changes until you choose **Reload**,
which shows their changes and drops yours, or, for a removed source, shows that it is gone.
**Turn on**, **Turn off** and **Make primary** in the page's header are refused the same way
when the source was changed or removed elsewhere since the page last read it: nothing is saved,
a notice says which, and the page reads the source again. When one of them succeeds while you
have unsaved changes on **Configuration**, the change is carried into them, so a later save keeps
it. On the Sources list, a row's **Enabled** switch, **Make primary** in its row menu and the
bulk **Turn on** and **Turn off** are refused the same way when the source was changed or removed
elsewhere after the list loaded: nothing is saved for that source, a notice names it and says
which, and the list reloads with their change. A bulk action counts those sources apart from any
that failed and names one of them. A row's **Enabled** switch and **Make primary** are off while an
action of that row is saving (its switch, its **Make primary** or its removal) and, from the moment
a **Make primary** on another row is confirmed until its save lands, on the primary source that row
replaces (or the one a **Make primary** it waited for has just made primary); one row's action
finishing never turns another row's controls back on. A **Make primary** confirmed while a bulk
action is saving the row waits for that save and is built on what it saved. One confirmed while the
primary source it replaces is saving (its switch or a bulk action) waits for that save too, so
neither save is refused; if that save fails, its own notice says so and the row is still made
primary. A bulk action waits for your saves in flight right before it saves each source, and for any
that start while it waits, and builds each source on what they left, so when you confirm
**Make primary** on a row it has not reached yet or is about to save, neither that save nor the bulk
action's later saves of that row or of the primary source it replaced are refused. The setup
wizard's **Make primary** is refused the same way, and it runs one at a time: while one saves,
every row's **Make primary** is off, and the wizard's **Close**, **Apply changes** and **Launch
Agentic SOC** wait until it settles.
In the Add a source flow, **Save mappings** is built on the flow's own save, so a change someone
else saved to the new source in between is refused with the flow's conflict notice.

## Source lifecycle

Authorised operators create, update, enable, disable, and delete sources. A new enabled
primary source unsets the previous primary. Only a pull/search connector can be primary;
push receivers still participate fully in ingestion and cases. The Console offers Make
primary only for a source stored with ingest mode pull whose connector's manifest lists pull or
lists no ingest modes, and says it worked only when the server confirms it. Every built-in
connector lists its modes and no built-in push receiver lists pull, so a built-in receiver another
client stored with ingest mode pull is not offered it; a plugin receiver whose manifest lists none
is, and choosing it leaves it not primary with a notice that only a pull source can be the primary
source.
While Demo Mode is on, the Demo sources are read-only: a change to one is refused with
`409 source_demo_readonly`, and their **Configuration** is a read-only summary. A test of a
real source, through the source page or the older one-shot connection test, is refused
with `409 source_demo_active` until Demo Mode is off, so no real cluster is read while the
Demo runs.

Editing a source reconciles its background receiver set. Rotating a pull credential
rebuilds that source's query client for the next operation. A key belongs to its own
address: a source with its own URL never borrows the deployment's key, and changing its
address, with or without its type, asks for the key for the new address; a type change at
the same address does not.

Deleting a source removes its runtime secret values, its stored test report and stops
its receiver. It does not delete events from the upstream system. Review reset and
retention behaviour before treating source deletion as case-data deletion.

## Monitor coverage

The source page's **Overview** answers:

- Is the source enabled and configured?
- Did its latest poll succeed, and how many failed in the last 24 hours?
- When was its latest event seen, and how far behind is the feed?
- Is the source unexpectedly silent, or below its usual hourly band?
- How many events did it send in the last 24 hours, and how many cases did it open?
- Are all feeds failing or only one?

Every figure on the page has an explanation of how it was counted. The **Events** tab
is bounded. Pull sources run a scoped read; push sources show a recent process-local
live tail. Neither replaces the authoritative source archive.

## Agentic SOC 0.2 boundaries

Operate one backend replica. Runtime-entered source secrets are memory-only: a source
whose key was lost at a restart reads **Error** and asks for the key again. HTTP
push has no durable receipt inbox before processing, and several receivers have
transport-specific checkpoint or acknowledgment limits. Read the connector's
boundary in the [support matrix](support-matrix.md).

## Related pages

- [Vendor presets](presets.md)
- [Pull sources](pull.md)
- [HTTP and syslog](http-syslog.md)
- [Queues and object stores](queues-object-stores.md)
- [Feeds and field mapping](feeds-mapping.md)

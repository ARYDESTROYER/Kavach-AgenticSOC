---
title: Event logs by push
description: Send event logs to a searchable store so hunting in chat and the daily event review can read all of them in Agentic SOC 0.2.
---

# Send event logs to a searchable store

This guide applies to **Agentic SOC 0.2** and is for operators who send event logs to
Agentic SOC by push (a webhook, an HEC endpoint, syslog, a queue or an object store) and
want threat hunting in chat to read all of them.

## Why a push source is not enough for hunting

A push source hands each record to Agentic SOC once. Agentic SOC correlates it, scores it
and keeps a copy for browsing, but only the newest records:

> A push source keeps only its newest 500 events, so it cannot be reviewed or browsed after that.

Hunting reads a whole window of events, often a week, and compares it with the days
before it. A hunt therefore reads an Elasticsearch source in full and a push source only
from the events it still holds:

- A hunt that needs history (first seen, rare values) cannot read a push source at all.
- A push source none of whose newest 500 events falls in the hunt's window is a data gap
  for that hunt, never a zero: "Not read: this push source keeps only its newest 500
  events, and none of them falls in this window."
- A push source whose events in the window lack a field the hunt needs is a data gap
  that names the field.

A data gap means the hunt could not look there. When no source can look, the hunt ends
**Failed (no data)** and names what is missing; it never reads as "no activity".

For hunting, send the event logs to Elasticsearch as well, then add that Elasticsearch
as a pull source with an **Events** feed. Keep the push source if it delivers alerts you
want correlated straight away: the two work side by side.

## 1. Forward the event logs to Elasticsearch

Any shipper that writes to Elasticsearch works. Write in Elastic Common Schema (ECS)
where you can: hunts read `source.ip`, `destination.ip`, `destination.port`,
`user.name`, `host.name`, `event.category`, `event.action`, `event.outcome`,
`process.name` and `url.path`, and a field a source lacks becomes a data gap.

The shipper writes with its own credential. Agentic SOC never receives a key that can
write: it reads the indices with a separate read-only key (step 2).

### rsyslog

Add a file such as `/etc/rsyslog.d/60-agentic-soc.conf` with an Elasticsearch output, then
restart rsyslog:

```text
module(load="omelasticsearch")

template(name="agentic-soc-index" type="string" string="syslog-events-%$YEAR%.%$MONTH%.%$DAY%")

template(name="agentic-soc-ecs" type="list" option.jsonf="on") {
  property(outname="@timestamp" name="timereported" dateFormat="rfc3339" format="jsonf")
  property(outname="host.name" name="hostname" format="jsonf")
  property(outname="process.name" name="programname" format="jsonf")
  property(outname="message" name="msg" format="jsonf")
}

action(type="omelasticsearch"
       server="es.example.com" serverport="9200" usehttps="on"
       uid="syslog-writer" pwd="REPLACE_WITH_THE_WRITER_PASSWORD"
       template="agentic-soc-ecs"
       searchIndex="agentic-soc-index" dynSearchIndex="on"
       bulkmode="on" action.resumeretrycount="-1")
```

### Fluent Bit

Add an Elasticsearch output to the Fluent Bit configuration, then restart Fluent Bit:

```text
[OUTPUT]
    Name               es
    Match              *
    Host               es.example.com
    Port               9200
    tls                On
    HTTP_User          fluent-bit-writer
    HTTP_Passwd        ${ES_WRITER_PASSWORD}
    Logstash_Format    On
    Logstash_Prefix    fluent-bit-events
    Suppress_Type_Name On
```

### Vector

Add an Elasticsearch sink to the Vector configuration (`syslog_in` is the name of your
syslog source), then restart Vector:

```toml
[sinks.agentic_soc_events]
type = "elasticsearch"
inputs = ["syslog_in"]
endpoints = ["https://es.example.com:9200"]
mode = "bulk"
bulk.index = "vector-events-%Y.%m.%d"
auth.strategy = "basic"
auth.user = "vector-writer"
auth.password = "${ES_WRITER_PASSWORD}"
```

Each example writes one index a day under one prefix, so one index pattern
(`syslog-events-*`, `fluent-bit-events-*` or `vector-events-*`) reaches every day.

## 2. Add the Elasticsearch as a pull source with an Events feed

1. Create a read-only key for the index pattern: [Pull sources](pull.md) shows the
   request (**How to create a read-only key** under the key field). Agentic SOC refuses
   a key that can write, delete or manage the indices.
2. In **Sources**, select **Add a source** and choose **Elasticsearch**. Enter the
   address, the key and the index pattern.
3. On the source's **Feeds** tab, give the feed that holds the event logs the role
   **Events**. A feed of detections keeps the role **Alerts**; see
   [Feeds and field mapping](feeds-mapping.md).
4. Run **Test connection**. It shows what the key can read and a sample of the records.

A source with no Events feed is read as alerts or undeclared records, never as event
logs:

> {source} declares no Events feed, so the review does not read it. Declare one on its Feeds tab.

## 3. Check that hunting can read it

Ask chat "Which hunts are in the hunt library?". Each hunt lists the sources it is ready
on: a source appears there when it holds every field the hunt needs. Then run one, for
example "Run the hunt hunt-auth-spray over the last 7 days.". Its answer names the
records it read (alerts, events or undeclared records) and every data gap.

## OpenSearch and Wazuh

The bundled driver reads Elasticsearch only, so an OpenSearch source or a Wazuh indexer
is not hunted in this version. Chat says so for each such source:

> Hunting reads Elasticsearch sources and push sources only in this version.

The daily event review, when it is turned on, follows the same rule:

> Not reviewed: the daily event review reads Elasticsearch sources and push sources only in this version.

To hunt over those logs today, forward them to Elasticsearch as in step 1.

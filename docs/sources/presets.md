---
title: Vendor presets
description: Named starting points for common products over the connectors Agentic SOC already ships, with links to each vendor's setup pages.
---

# Vendor presets

This guide applies to **Agentic SOC 0.2** and is for operators connecting a product from a
preset. A vendor preset is a named starting point for a product, such as Fortinet FortiGate
or AWS CloudTrail, over a connector Agentic SOC already ships. It fills in the connector, the
message format, the field mapping and the severity ladder or severity values, lists the steps
on the vendor's side, and carries a synthetic sample you can preview before you save. Every
value it fills in can be changed before you save, and nothing about a preset is secret.

A source remembers which preset it started from as `config.preset_id`. The id is set only
when the source is created, and no later save can add or change it. A save that changes the
source's connector type drops it. No investigation, routing or decision reads it: a preset
changes what a source is configured with, never how a case is decided.

## Start from a preset

1. On **Sources**, choose **Add source**. The catalogue lists products first, grouped
   (Firewalls, Endpoint, Identity and sign-in, Cloud, Network monitoring, Operating systems,
   Standard formats and Log pipelines), then **Or choose a connector**. Search finds a
   product by its vendor, its name or the connector it uses: "fortinet", "cef" and "syslog"
   all find the FortiGate preset.
2. Choose a product card. **Connect** (a pull source) or **Configure** (a push source) opens
   filled in, with a note, "Started from the {name} preset". Change anything that differs for
   your setup, or choose **Use the plain connector instead** to start over from the bare
   connector; a name you typed is kept.
3. Follow **Set up the sender**: the steps on the vendor's side, any warnings, the
   vendor's pages (each opens in a new tab) and the date the steps were checked. A syslog
   preset also says which port the backend must publish.
4. A push source asks **What this source sends**: Alerts or Events. The preset chooses one;
   you can change it.
5. On **Field mapping**, **Check the mapping** shows the preset's synthetic sample. Choose
   **Preview the sample** to see how each record would be read (its address, user, host,
   rule name, severity in words and where its time came from) before anything is saved, or
   **Use my own payload** to paste one of yours and **Use the sample** to go back to it.
   Nothing is ingested.
6. **Review and save** lists what the preset set: **Started from**, **Records are**, the
   **Severity ladder maximum** and, when the preset adds evidence fields, what happens to your
   global list.

A saved source's page says **Started from** in its **About this source** panel, with **Set
up the sender** to read the vendor steps again, and its **Configuration** tab says "Started
from the {name} preset on {day}." A source whose preset this version does not include reads
"A preset this version does not include", with the stored id.

Two syslog sources cannot listen on the same port and protocol: the Console says which
source already listens there, under the **Port** field, before you save, and refuses to turn
a source on from the Sources list or its page while another enabled source listens there.

## Browse connectors

Where **Add source** is not offered, **Browse connectors** opens the same catalogue read
only: in Demo mode, which manages the sources, and for a viewer without the Manage sources
permission (also on an empty Sources page). Each product or connector opens its detail: how
it ingests, what it maps, the sender steps and the sample. **What it maps** names the field
the preset reads for each value, says when a CEF or LEEF preset reads it from the message,
and says **Not set by this preset** where the default fields apply when your records have
them. **Connect** is disabled there, with the reason beside it. A viewer who manages sources
can still preview the sample, at no cost; nothing is saved, ingested or audited.

Connectors this backend does not read directly yet, such as Splunk or Microsoft Sentinel,
are listed under **Not built yet**; several of them can send through a product preset. In
Demo mode, a type the Demo's own sources use is marked "simulated in this Demo": the Demo
simulates those sources, and a real deployment cannot connect them yet.

## How much a preset maps

| Word | Meaning |
| --- | --- |
| Fields mapped | Address, user, host, rule, severity and time come from each record. |
| Partly mapped | Some fields come from each record; the preset says which do not. |
| Message only | Stored and searchable as text. Addresses, users and rules are not extracted yet. |

## Presets in this release

<!-- Generated from backend/app/connectors/presets.py; test_connector_presets keeps it current. -->

| Preset | Connector | Syslog port | Records are | Maps | Checked on | Vendor page |
| --- | --- | --- | --- | --- | --- | --- |
| Fortinet FortiGate (CEF) | Syslog (RFC 3164 / 5424) | 5515/tcp | Events | Partly mapped | 22 December 2026 | [config log syslogd setting (FortiOS 7.4.1 CLI reference)](https://docs.fortinet.com/document/fortigate/7.4.1/cli-reference/409620/config-log-syslogd-setting) |
| Check Point Log Exporter (CEF) | Syslog (RFC 3164 / 5424) | 5516/tcp | Events | Partly mapped | 22 December 2026 | [Log Exporter Advanced Configuration in CLI (R81)](https://sc1.checkpoint.com/documents/R81/WebAdminGuides/EN/CP_R81_LoggingAndMonitoring_AdminGuide/Topics-LMG/Log-Exporter-Configuration-in-CLI-Advanced.htm) |
| Cisco ASA (syslog) | Syslog (RFC 3164 / 5424) | 5517/udp | Events | Message only | 22 December 2026 | [ASA General Operations CLI Configuration Guide 9.22, Logging](https://www.cisco.com/c/en/us/td/docs/security/asa/asa922/configuration/general/asa-922-general-config/monitor-syslog.html) |
| Microsoft Defender XDR events (Event Hubs) | Azure Event Hubs |  | Events | Partly mapped | 22 December 2026 | [Stream Microsoft Defender XDR events to Azure Event Hubs](https://learn.microsoft.com/en-us/defender-xdr/streaming-api-event-hub) |
| Microsoft Entra ID sign-in and audit logs (Event Hubs) | Azure Event Hubs |  | Events | Partly mapped | 22 December 2026 | [Stream Microsoft Entra logs to an event hub](https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-stream-logs-to-event-hub) |
| Amazon GuardDuty findings (S3 export) | AWS S3 / Security Lake |  | Alerts | Partly mapped | 22 December 2026 | [Exporting generated GuardDuty findings to Amazon S3 buckets](https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_exportfindings.html) |
| AWS CloudTrail (S3) | AWS S3 / Security Lake |  | Events | Partly mapped | 22 December 2026 | [Getting and viewing your CloudTrail log files](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/get-and-view-cloudtrail-log-files.html) |
| Google Cloud audit logs (Pub/Sub) | Google Cloud Pub/Sub |  | Events | Partly mapped | 22 December 2026 | [Route logs to supported destinations](https://docs.cloud.google.com/logging/docs/export/configure_export_v2) |
| Azure resource and activity logs (Event Hubs) | Azure Event Hubs |  | Events | Partly mapped | 22 December 2026 | [Stream Azure monitoring data to an event hub](https://learn.microsoft.com/en-us/azure/azure-monitor/data-collection/stream-monitoring-data-event-hubs) |
| Suricata alerts (EVE JSON over HTTP) | Generic Webhook (HTTP push) |  | Events | Fields mapped | 22 December 2026 | [EVE JSON format](https://docs.suricata.io/en/latest/output/eve/eve-json-format.html) |
| Zeek logs (JSON over HTTP) | Generic Webhook (HTTP push) |  | Events | Partly mapped | 22 December 2026 | [Zeek log formats](https://docs.zeek.org/en/master/tutorial/logs.html#zeek-log-formats) |
| Windows Security events (Elastic Agent or Winlogbeat) | Elasticsearch / ELK |  | Events | Partly mapped | 22 December 2026 | [Winlogbeat exported fields, security module](https://www.elastic.co/docs/reference/beats/winlogbeat/exported-fields-security) |
| Any CEF sender over syslog | Syslog (RFC 3164 / 5424) | 5518/tcp | Events | Partly mapped | 22 December 2026 | Your product's own guide |
| Any LEEF sender over syslog | Syslog (RFC 3164 / 5424) | 5519/tcp | Events | Partly mapped | 22 December 2026 | Your product's own guide |
| ECS JSON on Kafka (Logstash, Beats, Vector) | Apache Kafka / Redpanda |  | Events | Fields mapped | 22 December 2026 | Your product's own guide |
| Log shippers over HTTP (Fluent Bit, Vector) | Generic Webhook (HTTP push) |  | Events | Partly mapped | 22 December 2026 | [HTTP output](https://docs.fluentbit.io/manual/pipeline/outputs/http) |

16 presets ship in this release.

### Held presets

| Product | Why it is held | Follow-up |
| --- | --- | --- |
| Palo Alto Networks firewall (CEF) | Palo Alto Networks publishes CEF formats only up to PAN-OS 10.0 and does not support them on current releases. | Delimited parser or a key=value custom format |
| CrowdStrike Falcon SIEM Connector | Its setup documentation needs a customer sign-in to check. The generic CEF preset covers its CEF output. | Revisit with a tenant |
| GitHub audit log streaming | It posts to an HTTP Event Collector path that Agentic SOC does not serve. | HTTP Event Collector alias path |
| Stock HTTP Event Collector senders | Fluent Bit's splunk output and Splunk forwarders post to an HTTP Event Collector path that Agentic SOC does not serve. | HTTP Event Collector alias path |
| OpenTelemetry Collector | Its HTTP exporter sends OTLP, one nested document per request, which needs an OTLP unwrap. | OTLP envelope |
| AWS VPC Flow Logs | Space-delimited text with a header line, which needs a delimited parser. | Delimited parser |
| PAN-OS default CSV | Comma-separated fields per log type, which needs a delimited parser. | Delimited parser or a key=value custom format |
| CrowdStrike Falcon Data Replicator | Its SQS message is not an S3 object created notification. | Data Replicator message shape |
| Okta event hooks | Okta asks for a one-time verification handshake that the webhook receiver does not answer. | Webhook verification |
| Cisco ASA with fields | The ASA puts addresses inside the message text, which needs a message ID parser. | ASA message ID parser |

<!-- End of the generated tables. -->

Each preset was checked against the vendor pages named on it on the date it shows. Vendor
steps can change; if a step no longer matches your product, follow the vendor's page and
tell us.

## Syslog presets need their port published

Each syslog preset uses its own unprivileged port (5515 to 5519), listed in the Syslog port
column above, so two presets can run side by side. Senders reach a syslog source only once the Agentic SOC backend publishes that
port and protocol, which a Compose override does; see
[Publish the port](http-syslog.md#publish-the-port). A supervised update recreates the
backend without your override, so apply it again after each update.

## The time of a pushed record

A pushed record keeps its own time when Agentic SOC can read it. When it cannot (an RFC 3164
syslog line has no year and no time zone, and a CEF line over syslog loses its syslog
header), the event takes, in order:

1. a time read from the message that carries a time zone: CEF `rt`, FortiGate
   `FTNTFGTeventtime`, LEEF `devTime` or the RFC 5424 header;
2. the queue's own time, for Kafka, Amazon Kinesis, Azure Event Hubs, Google Cloud Pub/Sub and
   S3 event notifications; or
3. the time Agentic SOC received it.

The record itself is unchanged and its event id does not move. A time without a zone is
never read, because it would be a guess.

## Severity is read once

A push source's severity ladder maximum, such as 10 for a CEF source without severity values,
is applied once, when the record is read. Before 0.2.2 it was applied a second time by every
later reader, so a push source with a ladder maximum read every event as Critical. Pull sources
are unchanged.

Because the maximum is applied when the record is read, a raw value above it is clamped to
the top of the scale there. A push source therefore never reads as "out of range" on a case
and logs no line about it; if a push source's events read Critical more often than you
expect, check its ladder maximum against what the sender writes.

A pushed event is stored at the score of its OCSF level, so on a ladder of 10 CEF 0 and 1 read
Low, 2 and 3 Medium, 4 to 6 High and 7 to 10 Critical: CEF 7 and 8, High on the CEF scale, read
Critical, and a CEF 4 to 6 fires the default routing severity signal. A pushed event never reads
Info in this release.

A severity values map turns a vendor's words or an inverted ladder into numbers. The presets
write each value as the score that level is stored at, so each vendor level reads as the band of
its own name and a vendor Medium does not fire the default routing severity signal. Suricata
priority 1 reads High, 2 Medium, and 3 or anything else Low. Google Cloud and Azure Warning read
Medium and Error High; Critical, and Google Cloud's Alert and Emergency, read Critical; Default,
Debug, Info, Notice, Verbose and Informational read Low. Check Point's words read as their own
levels, with Very-High and Critical as Critical and Unknown and Informational as Low, and its
numbers by the CEF scale's names: 0 to 3 Low, 4 to 6 Medium, 7 and 8 High, and 9 and 10, Very-High
on the CEF scale, Critical.
These presets leave the ladder maximum blank, because a source never holds both (`422
source_severity_map_invalid`). See [Feeds and field mapping](feeds-mapping.md#severity-values).

## Trademarks

Product names are trademarks of their owners. Agentic SOC uses them only to say which
products it works with, and this implies no endorsement.

The catalogue draws no vendor logo. Each product shows the mark of its category (a
firewall, an endpoint, an identity provider and so on), and each connector the mark of its
transport; vendor names appear in text only.

## Related pages

- [Connect sources](index.md)
- [HTTP and syslog](http-syslog.md)
- [Queues and object stores](queues-object-stores.md)
- [Feeds and field mapping](feeds-mapping.md)

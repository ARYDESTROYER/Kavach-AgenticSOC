---
title: Pull sources
description: Configure, test and validate a read-only Elasticsearch source in Agentic SOC 0.2.
---

# Pull sources

This guide applies to **Agentic SOC 0.2** and is for operators connecting Elasticsearch,
OpenSearch, or a Wazuh indexer. Agentic SOC polls each enabled Elasticsearch source and feed
on its own cursor and also uses a primary pull source for ad-hoc read-only investigation
queries. OpenSearch and Wazuh indexer sources save, but Agentic SOC cannot read them yet.

## Supported connectors

| Connector | Typical scope | Notes |
| --- | --- | --- |
| Elasticsearch | One or more log or alert index patterns | First-class PIT plus `search_after` path |
| OpenSearch | OpenSearch-compatible patterns | Not readable yet: the bundled driver reads Elasticsearch only, so the source reads **Error** and its test stops at Identity |
| Wazuh | `wazuh-alerts-*` or a narrower pattern | Not readable yet, as for OpenSearch. Connect to the indexer, not the Wazuh dashboard |

Use the [support matrix](support-matrix.md) for exact current limits.

OpenSearch and Wazuh sources save, but Agentic SOC cannot read them yet, so their key
guides wait for that read path. [Where to find source keys](keys.md) shows how to
create a read-only Elasticsearch API key and where to find an Elastic Cloud endpoint.

## Least-privilege credential

The source credential should have only read and index-metadata access on the exact
patterns Agentic SOC needs. Never supply an Elastic superuser, `kibana_system`, an
OpenSearch administrator, or a Wazuh administrator. **Where do I find this?**, under the
Elasticsearch key field, opens the guide with the request that creates one named
`agentic-soc-read` with `read` and `view_index_metadata` on the patterns the source reads
(the default `all-logs-*` until you choose others).

Agentic SOC checks the key's identity and privileges and refuses to save a key with more
access than it allows: an `elastic` or `kibana_system` credential, a superuser, or a key
that can write, delete or manage the log indices (`422 source_key_too_powerful`, with
what was found and what to do). A source already saved with such a key shows a banner on
the Sources page until the key is replaced.

A key belongs to its own address. A source with its own URL uses only the key saved for
that URL; it never borrows the deployment's key. When this deployment already has an
Elasticsearch read key, **Where is the data?** offers **This deployment's Elasticsearch
connection**, which uses that address and key and needs no URL or key of its own.

A saved key never follows its source to a new address. Changing the URL (its scheme, host
or port) of a source with a saved key needs the key for the new address in the same save;
without it the save is refused (`422 source_key_required`, "Enter the API key (read-only)
for this address. A saved key is never sent to a new address.") and nothing changes.
Choosing **This deployment's Elasticsearch connection** clears the saved key instead. A
settings write cannot carry a key, so it cannot move a source that has one.

Saving a source never changes this deployment's own connection: a primary source with its
own URL reads through a client of its own.

When the Agentic SOC state backend is Elasticsearch, its application-state management
credential is separate from the source read credential. Do not combine them.

## Configure the source

1. In **Sources**, select **Add source** and choose Elasticsearch.
2. **Connect**: enter the cluster URL, the read-only key and, for a private CA, the CA
   certificate (paste the PEM text or give a path mounted into the backend container).
   Or choose **This deployment's Elasticsearch connection**.
3. **Test**: the test runs by itself (see below). Continue when it passes or has only
   warnings. Any other failure offers **Test again** and **Save without a passing
   test**, which saves the source turned off.
4. **Choose data**: the tested pattern becomes the first feed. Choose its role; the
   suggested role is selected. **Check pattern** counts what a pattern matches.
5. **Map fields**: set the time, source IP, user, host, rule, rule name, severity and
   message fields. Each choice shows how often the test saw the field set and a sample
   value.
6. **Review and save**: the source and its key are saved in one audited request. The
   source page opens and runs a test of the saved source.

## Test connection

The test runs in five groups, one request each, and shows each check's result as it
arrives:

| Group | Checks | What they read |
| --- | --- | --- |
| Connection | URL, Reach and TLS | The address, DNS, the TCP connection and the certificate. No credential is sent |
| Identity and privileges | Identity, Privileges, Cluster and version | Who the key is and what it may do. Cluster `monitor` is optional: without it, Cluster and version reads **Not permitted** |
| Indices and fields | Field capabilities, Time field, Index resolution, Entity coverage, Mapping coverage | The indices each feed pattern matches, the time field's type, and how often each mapped field is set |
| Data and samples | Freshness, Future-dated events, Ingestion lag, Volume, Alerts versus events, Scope filters, Sample events, Reporting hosts, Datasets | The newest event at or before now, events dated in the future, the lag, the hourly volume over 7 days, the alert share, what the scope filters exclude, sample records, hosts and datasets |
| Poll preview | Poll preview, Point in time and window, Latency | What the next poll would read, the point-in-time view, and how long the test's requests took |

Every check reads one of **Pass**, **Warning**, **Fail**, **Not permitted**, **Not run**
or **Info**. Open a check to see what it found, **What to do**, any fix the Console can
apply to the form, the requests it sent (bodies shown, keys never) and **Re-run this
check**. **Sample events** opens a viewer with each sample as fields, raw JSON or the
normalised record, and the samples a scope filter excluded. Values from the source are
shown as plain text.

A failure that makes later checks meaningless stops the test with what to fix: the
connection, the key, a key with too much access, no index matching, or a server this
backend cannot read yet. Later checks then read **Not run** and say why.

**Options** sets the window (24 hours by default), the sample size, whether the scope
filters apply and which feed to test; changing one re-runs only the checks it affects. At
most five feeds are tested at once. **Copy report** copies the result as Markdown.

The report of a saved source tested without unsaved changes is stored: the source's
**Last test** column and its **Test** tab show it, marked **changed since** when the
configuration has changed. A draft test (in the Add flow or **Test changes** on
**Configuration**) uses the supplied settings and secrets for that request only and is
never stored. Every test request writes one `source.tested` audit row.

## Polling and cursors

Each source/feed pair has an independent cursor. The first-class Elasticsearch path
uses a point-in-time view, `search_after`, a stable tie-breaker, and a bounded
late-arrival overlap. When a tick reaches its page bound, the next tick continues the
frontier rather than skipping ahead.

Overlapping feeds use deterministic ownership so a narrower pattern can own a record
without causing the broader feed to stall. Delivery retries and inclusive timestamp
boundaries are deduplicated with stable source-scoped identities.

Each poll reads up to the moment it starts by this server's clock, and never past it, so a
read position never moves into the future. An event dated in the future, from a sender whose
clock runs ahead or that writes local time labelled UTC, waits until its time arrives and is
then read; it is never skipped. Keep this server's clock synchronised: a server clock that
runs behind delays every event by as much. Test connection's **Future-dated events** check
counts, for each feed, the events polling holds back: those polling reads from the indices
the feed owns, inside the scope filters, dated more than a minute ahead of this server's
clock. For each feed it counts the same events as that feed's held-back count on the source
page, and its total counts each index once. An event polling does not read, such as one the
scope filters leave out or one in an index an ignored feed carves out, is not counted. On a
data stream, polling matches feeds against the backing index's own name, which a pattern
written for the stream does not match, so it reads an ignored feed's carve-out there too and
the check counts those events (see
[Known limitations](../releases/known-limitations.md#a-rows-role-comes-from-its-feeds-index-pattern)).
For the same reason a backing index two feeds read is counted under both of them, so there the
feeds' counts, and the source page's **Held until their time**, which adds them up, can be
higher than the check's total.
A read position in the future, which an earlier version could leave or this server's clock
moving back can cause, reads as a warning in **Poll preview**: polling resumes when the time
passes it, and events indexed late with earlier times stay searchable in Logs.

## Validate

After saving, the source page's **Overview** shows:

- the status word and its reason (Active, Idle, Silent, Error or Disabled);
- events in the last 24 hours against the usual band, the newest event and the feed lag;
- the polls in the last 24 hours and the last one's result; and
- the cases the source opened and the last test.

Then:

- open **Events** and verify the rows match the selected pattern;
- confirm the timestamp, rule, severity, entity, and source ID on a row;
- wait for a second poll and verify the cursor advances (**History** lists the polls);
  and
- confirm repeated polling attaches new evidence rather than creating a duplicate
  open case for the same active signature.

## Agentic SOC 0.2 boundaries

The offset fallback, for an endpoint that declines a point in time, is not claimed
exactly-once while a live index refreshes. Late-arrival acceptance is bounded by time, page count, and recent-ID
memory. Monitor catch-up lag and keep the source's retention long enough to replay
outside that overlap.

## Related pages

- [Feeds and field mapping](feeds-mapping.md)
- [Create your first case](../getting-started/first-case.md)
- [State, audit, and cost](../concepts/state-audit-cost.md)


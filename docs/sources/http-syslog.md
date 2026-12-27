---
title: HTTP and syslog sources
description: Configure authenticated webhook, Splunk HEC envelope, and network-restricted syslog ingestion in Agentic SOC 0.2.
---

# HTTP and syslog sources

This guide applies to **Agentic SOC 0.2** and is for integrators forwarding events directly
to Agentic SOC. HTTP uses the Agentic SOC API listener; syslog binds a separate UDP or TCP port.

## Generic webhook

In **Sources**, select **Add source** and choose **Generic Webhook**. The steps are
Choose, Configure, Field mapping (optional), Review and save, then **Check delivery**.
Select a body format or automatic detection, and choose one authentication mode:

| Mode | Use |
| --- | --- |
| `bearer` | Sender provides `Authorization: Bearer <token>` |
| `hmac` | Sender signs the exact request body with HMAC-SHA256 |
| `none` | Only behind a trusted authenticating proxy and restricted network |

Enter the token or shared secret on **Configure**; it is saved with the source in one
request and never shown again. You create the token yourself;
[Create a token for a webhook source](keys.md#receiver-token) shows how. Post records to:

```text
POST /api/ingest/<source-id>
```

Supported text formats include JSON objects/arrays, NDJSON, CEF, LEEF, GELF, and
key/value data. The API caps one request body at 25 MiB.

### Bearer example

```bash
curl --fail-with-body \
  -X POST https://soc.example.com/api/ingest/edr-webhook \
  -H 'Authorization: Bearer REPLACE_WITH_SOURCE_TOKEN' \
  -H 'Content-Type: application/json' \
  -d '{"event":{"id":"example-001"},"source":{"ip":"192.0.2.10"},"message":"Synthetic check"}'
```

Use the HEC connector for a Splunk HEC event envelope and `Authorization: Splunk
<token>` semantics (next section).

### Delivery contract

Authentication happens before payload parsing. If the batch cannot be persisted,
Agentic SOC returns `503` with a retry hint rather than claiming success. The sender must
retain and retry the complete request with stable native event IDs.

Agentic SOC 0.2 does not yet commit an independent durable receipt before correlation. A
process or host failure in that window can lose a pushed record, so keep the sender's
retry/retention path authoritative.

## Splunk HEC (HTTP Event Collector)

The **Splunk HEC (HTTP Event Collector)** connector accepts HEC event envelopes (`event`,
`time`, `host`, `source`, `sourcetype` and `fields`, one JSON object per line for a batch)
at the same address as a webhook source:

```text
POST /api/ingest/<source-id>
Authorization: Splunk <token>
```

`Authorization: Bearer <token>` is accepted too. Agentic SOC does not serve
`/services/collector`, the path a Splunk HEC endpoint uses. Splunk forwarders and the
Fluent Bit `splunk` output add that path themselves, so they cannot send to this
connector. Use a sender whose full address you can set, such as the Fluent
Bit `http` output or a script.

You create the HEC token yourself; **Generate a token** under **HEC token** makes one.
[Create a token for a Splunk HEC source](keys.md#hec-token) shows each step with an
example request.

## Syslog

The syslog receiver parses RFC 3164 and RFC 5424 messages. TCP supports newline and
RFC 6587 octet-counting framing. Configure:

- bind address;
- listener port;
- `udp`, `tcp` or `tls` protocol;
- TCP framing; and
- optional format hint.

Use a high port such as `5514` when the container or process does not have permission
to bind below 1024. Publish or route that port explicitly; the shared HTTP API port
does not receive syslog datagrams.

For `tls`, mount the server certificate and private key read-only into the backend
container and give their paths (and, for client certificates, a client CA). The listener
accepts TLS 1.2 or later, and with a client CA, **Require client certificate** turns on
mutual TLS. Selecting `tls` never falls back to plain TCP: the listener does not start
without its files. Syslog itself has no application authentication, so restrict network
reachability.

UDP can lose or reorder messages and cannot report a persistence failure to the
sender. Prefer TCP or a durable queue for loss-sensitive telemetry.

### Message format

**Message format** is **Auto** by default: each message is read in the format it looks like.
Choose CEF, LEEF or key=value (`cef`, `leef` or `kv`) when every message from the sender
uses it, as the CEF and LEEF [vendor presets](presets.md) do. A message in another format
is then kept as text without fields, with no severity, rather than read with another
format's numbers. RFC 5424 and RFC 3164 can be pinned the same way.

A CEF line's severity is on a ladder of 0 to 10 unless the sender says otherwise. For a source
without severity values, set the severity ladder maximum to the sender's ladder (10 for most CEF
senders, 8 for FortiGate); left blank, the number is read on 0 to 100 and reads far too low. With
a ladder of 10, CEF 0 and 1 read Low, 2 and 3 Medium, 4 to 6 High and 7 to 10 Critical, so CEF 7
and 8, High on the CEF scale, read Critical; see
[Severity values](feeds-mapping.md#severity-values). The Check Point preset reads its words and
numbers through severity values instead and leaves the maximum blank: a source never holds both.
A line whose own time cannot be read takes a time from the message, or the time it arrived; see
[The time of a pushed record](presets.md#the-time-of-a-pushed-record).

### Publish the port

A syslog source listens on its own port inside the backend container. Senders reach it only
once the backend publishes that port and protocol to the network, which a Compose override
does (deployment section 3.6 shows the file). The syslog presets use ports 5515 to 5519;
publish the one your source uses, for example `5515:5515/tcp` for the FortiGate preset. A
supervised update recreates the backend without your override, so apply it again after each
update. The source's **Listener** check reports a listener that could not start, such as a
port another source already uses.

## Check delivery

A push receiver is tested after it is saved. The last step of the Add flow, and the
source's **Test** tab afterwards, run the **Receiver checks**:

| Check | Applies to | What it says |
| --- | --- | --- |
| Endpoint | Webhook, HEC | The address senders post to, or that a turned-off source answers 404 |
| Authentication | Webhook, HEC | The mode and whether its token or shared secret is saved; `none` is a warning |
| Signed request | Webhook, HEC | A request signed with the saved credential is accepted and parses into one event. Nothing is ingested |
| Listener | Syslog | Listening on the protocol, address and port, and a self-check from the backend. A port in use or below 1024 says what to change |
| Recent deliveries | All | Events received in the last 24 hours and the newest one, or "Listening, nothing received yet." Refused requests for bad credentials are counted |

Nothing received is never reported as a failed connection: the source reads
**Listening** until the first event arrives.

**Check delivery** also offers:

- the address with **Copy** and a `curl` example for a webhook;
- **Send a test event**, which runs the Signed request check;
- **Listen for the next event**, which waits up to a minute for a real delivery from
  your sender and says when it arrives; and
- **Preview parse**: paste a payload and see the format detected, the normalised
  record and which fields were filled. The preview never ingests, counts or audits
  anything. **Use these mappings** copies the field mappings it suggests into the
  source's Field mapping, and **Save mappings** saves them.

## Verify

1. Send one synthetic message with a unique native ID or distinctive rule.
2. Confirm **Recent deliveries** and the source's newest event time change.
3. Open the source's **Events** tab and validate field mapping.
4. Confirm the candidate or case retains the correct source provenance.
5. Repeat the same HTTP delivery and verify it does not create a second event/case.

## Related pages

- [Vendor presets](presets.md)
- [Feeds and field mapping](feeds-mapping.md)
- [Queues and object stores](queues-object-stores.md)
- [Known limitations](../releases/known-limitations.md)


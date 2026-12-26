---
title: Queues and object stores
description: Connect broker, stream, object-store, and file receivers while preserving retry and checkpoint semantics.
---

# Queues and object stores

This guide applies to **Agentic SOC 0.2** and is for operators integrating retained
transports. The default full backend image includes the client libraries named by
the built-in connector manifests; an intentionally lean core build may omit them.

## Built-in families

| Family | Connectors |
| --- | --- |
| Brokers and queues | Kafka/Redpanda, AWS SQS, Azure Event Hubs, Google Pub/Sub, RabbitMQ, NATS/JetStream, MQTT, Redis Streams |
| Provider streams | AWS Kinesis |
| Object stores | AWS S3, Google Cloud Storage, Azure Blob Storage |
| Host files | Local file or directory tail |

Availability in the image proves packaging, not live-provider certification. Check
the [support matrix](support-matrix.md) for connector-specific limits.

## Configure a receiver

1. In **Sources**, select **Add source** and choose the connector. Create one source per
   independently owned topic, subscription, stream, bucket prefix, or file path.
2. Set a stable consumer-group, subscription, shard, prefix, or path identity.
3. Enter credentials on **Configure**, where they are saved with the source in one
   request, or set them in the deployment environment.
4. Match the parser hint to JSON, NDJSON, CEF, LEEF, GELF, syslog, key/value, or
   gzip-compressed text where supported.
5. Set provider visibility, lease, or acknowledgement timeouts longer than the
   expected processing interval.
6. Save, then use **Check delivery** (below) and send a synthetic record. Inspect the
   source's **Overview**, its **Events** and the resulting candidate or case.

## Check delivery

The **Receiver checks** for a queue, broker, object store or file are:

- **Consumer**: whether the client package is installed in this backend image (the
  lean `core` image omits most), and whether the consumer started and has run without
  failing since. A consumer that keeps failing reads **Fail** with the error, its
  credentials redacted. For a file receiver: whether the path is readable and how many
  files match.
- **Recent deliveries**: events received in the last 24 hours and the newest one, or
  "Listening, nothing received yet."

These checks stop at the client library, the receiver's state and the deliveries it has
seen: the test does not connect to the broker, read a topic, measure consumer lag or
peek at messages. **Preview parse** on the last step of the Add flow and on the
source's **Test** tab shows how a pasted payload would be parsed and normalised, and
suggests field mappings, without ingesting anything.

## Records lists, notification keys and time

Some services wrap many records in one message or file: AWS CloudTrail files hold
`{"Records": [...]}`, and Azure diagnostic settings, Microsoft Entra ID and Microsoft
Defender XDR send `{"records": [...]}` to Event Hubs. Set **Records list field** to the
list's field name (`Records` or `records`) and each entry becomes one event, numbered in
the order it arrives, so a retried message gives the same event ids. Entries that are not
objects are kept as message records, an empty list gives no events, and fields beside the
list are not copied into the records. Leave the field blank when each message is one
record. It applies to every payload receiver except syslog
(`422 source_records_path_invalid` elsewhere).

For S3, choose the **sqs-notification** discovery mode when the service names its files
out of order, as CloudTrail and GuardDuty do: **list** mode reads the keys after the last one
it processed and would skip a file written later under an earlier name. Amazon S3
URL-encodes the object key in a notification (a space arrives as `+`); Agentic SOC decodes it
before reading the object.

A record whose own time cannot be read takes the queue's own time when there is one: the
Kafka message timestamp, the Kinesis approximate arrival time, the Event Hubs enqueued time,
the Pub/Sub publish time or the S3 notification's event time. A backlog read after an
outage is then dated when it was queued, not when it was read. SQS, RabbitMQ, NATS, MQTT and
Redis Streams use the time Agentic SOC received the message. See
[Vendor presets](presets.md) for the presets over these receivers.

## Acknowledgment principle

The source transport should retain a record until Agentic SOC confirms processing. Kafka
withholds its offset commit after a processing error, and S3 notification mode
retains a failed queue message. Other transports must be tested against their client
and provider behavior.

Agentic SOC uses stable source identities and cursors to make retry safer, but network
exactly-once delivery is not claimed. Idempotent source IDs, retained input, and
replay procedures remain necessary.

## Checkpoints and restart

Object-store and Kinesis receivers can attach to the Agentic SOC cursor store. Broker
offsets or subscriptions may also be durable in the provider. The exact guarantee is
connector-specific; do not infer a shared durability level from the word “queue.”

Validate all of these before widening scope:

- restart after receipt but before case creation;
- duplicate delivery of one native event ID;
- a poison record followed by valid records;
- consumer rebalance, visibility timeout, or shard change;
- object overwrite and late arrival; and
- credential rotation.

## Important 0.2 limits

- There is no common durable receipt/dead-letter ledger before correlation.
- Event Hubs' default checkpoint path and some object/file progress paths require
  environment-specific validation.
- MQTT acknowledgment behavior is not suitable for a loss-intolerant path without
  explicit integration testing.
- S3 supports text formats and gzip, not Security Lake OCSF Parquet.
- A local file path must be mounted into the backend container.
- NATS core messaging is not replayable; use JetStream when retention matters.

Run one backend replica so receiver ownership and in-process supervision are not
duplicated.

## Related pages

- [Connect sources](index.md)
- [Vendor presets](presets.md)
- [Source support matrix](support-matrix.md)
- [Ingestion and investigation](../architecture/ingestion.md)

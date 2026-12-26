"""Round 21 (SRC-D9, SRC-D26, SRC-D27, SIGNOFF S10): the time a pushed record takes.

A record whose own time cannot be read used to land at epoch 0 (every RFC 3164 line and
every CEF line over syslog), so all such events of one rule shared rule bucket 0. It now
takes, in order: a time read from the message (CEF ``rt``, FortiGate
``FTNTFGTeventtime``, LEEF ``devTime``, the RFC 5424 header, each only with a zone), the
queue's own time for a broker or object store, or the time Agentic SOC received it. The
record and its event id are unchanged; ``metadata.original_time`` keeps the raw text.
"""

from __future__ import annotations

import asyncio
import json
import threading
import time
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from app.config import Preferences
from app.connectors.receivers import queues
from app.connectors.receivers.common import _fallback_time, epoch_ms, fallback_clock
from app.connectors.receivers.objectstore import S3Receiver
from app.connectors.receivers.queues import (
    AwsKinesisReceiver,
    AzureEventHubReceiver,
    GcpPubSubReceiver,
    KafkaReceiver,
    eventhub_transport_ms,
    kafka_transport_ms,
    kinesis_transport_ms,
    pubsub_transport_ms,
)
from app.connectors.receivers.syslog import SyslogReceiver
from app.connectors.receivers.webhook import WebhookReceiver
from app.constants import EntityType
from app.ocsf import generic_to_ocsf

T0 = 1_797_933_600_000      # 2026-12-22T10:00:00Z
PREFS = Preferences()


def _syslog(config: dict | None = None) -> SyslogReceiver:
    return SyslogReceiver(config=dict(config or {}), connector_id="sys")


def _sources(receiver, records):
    return [src for _, src in receiver.normalise_ocsf(receiver.prepare_records(records), PREFS)]


def test_rfc3164_gets_receipt_time() -> None:
    before = int(time.time() * 1000)
    [event] = _syslog().parse("<13>Dec 22 10:00:00 host1 sshd[42]: Accepted publickey", PREFS)
    after = int(time.time() * 1000)
    assert before <= event.timestamp_millis <= after
    records = _syslog()._records("<13>Dec 22 10:00:00 host1 sshd[42]: x")
    assert _sources(_syslog(), records) == ["received"]


def test_cef_rt_with_zone_is_read() -> None:
    line = "<14>Dec 22 10:00:00 h CEF:0|V|P|1|100|n|5|rt=Dec 22 2026 10:00:00 GMT src=198.51.100.7"
    receiver = _syslog({"format_hint": "cef"})
    [event] = receiver.parse(line, PREFS)
    assert event.timestamp_millis == T0
    assert _sources(receiver, receiver._records(line)) == ["message"]
    plus = "<14>Dec 22 10:00:00 h CEF:0|V|P|1|100|n|5|rt=Dec 22 2026 11:00:00.250 +01:00 src=198.51.100.7"
    [event] = receiver.parse(plus, PREFS)
    assert event.timestamp_millis == T0 + 250


def test_cef_rt_epoch_ms_is_read() -> None:
    line = f"<14>Dec 22 10:00:00 h CEF:0|V|P|1|100|n|5|rt={T0} src=198.51.100.7"
    [event] = _syslog({"format_hint": "cef"}).parse(line, PREFS)
    assert event.timestamp_millis == T0


def test_cef_rt_without_zone_is_not_read() -> None:
    line = "<14>Dec 22 10:00:00 h CEF:0|V|P|1|100|n|5|rt=Dec 22 2026 10:00:00 src=198.51.100.7"
    receiver = _syslog({"format_hint": "cef"})
    assert _sources(receiver, receiver._records(line)) == ["received"]
    [event] = receiver.parse(line, PREFS)
    assert event.timestamp_millis != T0 and event.timestamp_millis > 0


def test_fortigate_eventtime_in_nanoseconds_and_seconds() -> None:
    receiver = _syslog({"format_hint": "cef"})
    nanos = f"<189>Dec 22 10:00:00 fgt1 CEF: 0|Fortinet|Fortigate|v7.4.4|16384|x|7|FTNTFGTeventtime={T0}000000"
    seconds = f"<189>Dec 22 10:00:00 fgt1 CEF: 0|Fortinet|Fortigate|v6.4.2|32002|x|7|FTNTFGTeventtime={T0 // 1000}"
    assert receiver.parse(nanos, PREFS)[0].timestamp_millis == T0
    assert receiver.parse(seconds, PREFS)[0].timestamp_millis == T0


def test_leef_devtime_non_iso_with_zone() -> None:
    line = ("<13>Dec 22 10:00:00 app1 LEEF:2.0|V|P|1.0|Login|^|src=198.51.100.7^"
            "devTime=Dec 22 2026 10:00:00 UTC")
    receiver = _syslog({"format_hint": "leef"})
    [event] = receiver.parse(line, PREFS)
    assert event.timestamp_millis == T0
    assert _sources(receiver, receiver._records(line)) == ["message"]


def test_rfc5424_header_time_for_cef() -> None:
    line = "<134>1 2026-12-22T10:00:00Z cp-mgmt CheckPoint 1234 - - CEF:0|V|P|1|Log|Drop|5|src=198.51.100.7"
    receiver = _syslog({"format_hint": "cef"})
    [event] = receiver.parse(line, PREFS)
    assert event.timestamp_millis == T0
    unzoned = "<134>1 2026-12-22T10:00:00 cp-mgmt CheckPoint 1234 - - CEF:0|V|P|1|Log|Drop|5|src=198.51.100.7"
    assert _sources(receiver, receiver._records(unzoned)) == ["received"]


def test_rfc5424_record_keeps_its_time() -> None:
    receiver = _syslog()
    line = "<134>1 2026-12-22T10:00:00Z host1 app 1 - - message text"
    [event] = receiver.parse(line, PREFS)
    assert event.timestamp_millis == T0
    assert _sources(receiver, receiver._records(line)) == ["record"]


def test_original_time_keeps_raw_text() -> None:
    record = {"timestamp": "Dec 22 10:00:00", "message": "x"}
    event = generic_to_ocsf(record, PREFS, connector_id="w", fallback_time_ms=T0)
    assert event.time == T0
    assert event.metadata.original_time == "Dec 22 10:00:00"
    # A readable own time always wins over the fallback.
    own = generic_to_ocsf({"timestamp": "2026-12-22T09:00:00Z"}, PREFS, fallback_time_ms=T0)
    assert own.time == T0 - 3_600_000
    # A fallback that is not a positive integer is ignored: epoch 0 as before.
    for bad in (None, 0, -5, True, "1797933600000", 1.5):
        assert generic_to_ocsf({"message": "x"}, PREFS, fallback_time_ms=bad).time == 0


def test_event_ids_unchanged() -> None:
    records = [{"message": "one"}, {"message": "two"}, {"id": "native-1", "message": "three"}]
    plain = [generic_to_ocsf(r, PREFS, connector_id="w", record_index=i).event_id for i, r in enumerate(records)]
    receiver = WebhookReceiver(config={}, connector_id="w")
    with fallback_clock(T0, "transport"):
        events = receiver._normalise_records(records, PREFS)
    assert [e.id for e in events] == plain
    assert all(e.timestamp_millis == T0 for e in events)


def test_rule_clusters_no_longer_share_bucket_zero() -> None:
    receiver = _syslog({"format_hint": "cef"})
    line = "<14>Dec 22 10:00:00 h CEF:0|V|P|1|R-1|rule|5|src=198.51.100.7"
    with fallback_clock(T0, "received"):
        [first] = receiver.parse(line, PREFS)
    with fallback_clock(T0 + 3_600_000, "received"):
        [second] = receiver.parse(line, PREFS)
    assert first.entity_value(EntityType.RULE) != second.entity_value(EntityType.RULE)
    assert not first.entity_value(EntityType.RULE).endswith("|0")


def test_fallback_clock_context(earlier_heap_frozen) -> None:
    received_ms, source = _fallback_time()
    assert source == "received" and abs(received_ms - time.time() * 1000) < 5_000
    with fallback_clock(T0, "transport"):
        assert _fallback_time() == (T0, "transport")
        with fallback_clock(T0 + 1, "received"):
            assert _fallback_time() == (T0 + 1, "received")
        assert _fallback_time() == (T0, "transport")
        with fallback_clock(None, "transport"):
            assert _fallback_time()[1] == "received"
    assert _fallback_time()[1] == "received"


def test_transport_time_kafka_eventhubs_pubsub_kinesis_s3() -> None:
    stamp = datetime(2026, 12, 22, 10, 0, tzinfo=timezone.utc)
    assert kafka_transport_ms(SimpleNamespace(timestamp=lambda: (1, T0))) == T0
    assert kafka_transport_ms(SimpleNamespace(timestamp=lambda: (0, -1))) is None
    assert kafka_transport_ms(SimpleNamespace()) is None
    assert kinesis_transport_ms({"ApproximateArrivalTimestamp": stamp}) == T0
    assert kinesis_transport_ms({}) is None
    assert eventhub_transport_ms(SimpleNamespace(enqueued_time=stamp)) == T0
    assert eventhub_transport_ms(SimpleNamespace(enqueued_time=None)) is None
    assert pubsub_transport_ms(SimpleNamespace(publish_time=stamp.replace(tzinfo=None))) == T0
    assert epoch_ms("2026-12-22T10:00:00.000Z") == T0
    assert epoch_ms("not a time") is None and epoch_ms(True) is None and epoch_ms(0) is None


@pytest.mark.asyncio
async def test_kafka_consume_loop_passes_the_message_time(monkeypatch) -> None:
    emitted: list = []

    class _Message:
        def error(self):
            return None

        def value(self):
            return b"<13>Dec 22 10:00:00 host1 app: no readable time"

        def timestamp(self):
            return (1, T0)

    class _Consumer:
        def __init__(self, _conf):
            self.delivered = False

        def subscribe(self, _topics):
            return None

        def poll(self, _timeout):
            if self.delivered:
                return None
            self.delivered = True
            return _Message()

        def commit(self, *, message, asynchronous):
            receiver._running = False

        def close(self):
            return None

    monkeypatch.setattr(queues, "_require", lambda *_a: SimpleNamespace(Consumer=_Consumer))
    receiver = KafkaReceiver(config={"topic": "t"}, connector_id="k")

    async def emit(events):
        emitted.extend(events)

    await receiver.start(emit, PREFS)
    assert [e.timestamp_millis for e in emitted] == [T0]


@pytest.mark.asyncio
async def test_kinesis_and_eventhubs_loops_pass_their_times(monkeypatch) -> None:
    stamp = datetime(2026, 12, 22, 10, 0, tzinfo=timezone.utc)
    emitted: list = []

    async def emit(events):
        emitted.extend(events)

    kinesis = AwsKinesisReceiver(config={"stream_name": "s"}, connector_id="kin")
    calls = {"n": 0}

    class _Kinesis:
        def describe_stream(self, StreamName):
            return {"StreamDescription": {"Shards": [{"ShardId": "s-1"}]}}

        def get_shard_iterator(self, **_kw):
            return {"ShardIterator": "it"}

        def get_records(self, ShardIterator, Limit):
            calls["n"] += 1
            kinesis._running = False
            return {"Records": [{"Data": b"plain line", "SequenceNumber": "1",
                                 "ApproximateArrivalTimestamp": stamp}], "NextShardIterator": ""}

    async def _no_cursor():
        return None

    async def _save(_c):
        return None

    monkeypatch.setattr(kinesis, "_client", lambda: _Kinesis())
    monkeypatch.setattr(kinesis, "load_cursor", _no_cursor)
    monkeypatch.setattr(kinesis, "save_cursor", _save)
    monkeypatch.setattr(asyncio, "sleep", _instant_sleep)
    await kinesis.start(emit, PREFS)
    assert [e.timestamp_millis for e in emitted] == [T0]

    emitted.clear()
    hub = AzureEventHubReceiver(config={"eventhub_name": "h"}, connector_id="hub")

    class _Ctx:
        async def update_checkpoint(self, _event):
            return None

    class _Client:
        @classmethod
        def from_connection_string(cls, *_a, **_kw):
            return cls()

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return None

        async def receive(self, on_event, starting_position):
            event = SimpleNamespace(enqueued_time=stamp, body_as_str=lambda: "plain line")
            await on_event(_Ctx(), event)

    monkeypatch.setattr(queues, "_require", lambda *_a: SimpleNamespace(EventHubConsumerClient=_Client))
    await hub.start(emit, PREFS)
    assert [e.timestamp_millis for e in emitted] == [T0]


async def _instant_sleep(_seconds: float) -> None:
    return None


@pytest.mark.asyncio
async def test_pubsub_thread_callback_keeps_transport_time(monkeypatch) -> None:
    """Pub/Sub calls back on its own thread; the coroutine scheduled from there still
    carries the message's publish time, because the context is set inside it."""
    stamp = datetime(2026, 12, 22, 10, 0, tzinfo=timezone.utc)
    emitted: list = []
    acked: list = []

    async def emit(events):
        emitted.extend(events)

    class _Future:
        def __init__(self, callback):
            self.callback = callback

        def result(self):
            message = SimpleNamespace(data=b"plain line", publish_time=stamp,
                                      ack=lambda: acked.append(True), nack=lambda: acked.append(False))
            worker = threading.Thread(target=self.callback, args=(message,))
            worker.start()
            worker.join(10)

        def cancel(self):
            return None

    class _Subscriber:
        def subscription_path(self, project, sub):
            return f"{project}/{sub}"

        def subscribe(self, path, callback):
            return _Future(callback)

    monkeypatch.setattr(queues, "_require", lambda *_a: SimpleNamespace(SubscriberClient=_Subscriber))
    receiver = GcpPubSubReceiver(config={"project_id": "p", "subscription_id": "s"}, connector_id="ps")
    await receiver.start(emit, PREFS)
    assert acked == [True]
    assert [e.timestamp_millis for e in emitted] == [T0]


@pytest.mark.asyncio
async def test_s3_notification_event_time_is_the_transport_time(monkeypatch) -> None:
    receiver = S3Receiver(config={"mode": "sqs-notification", "notification_queue_url": "q"}, connector_id="s3")
    emitted: list = []
    deleted: list = []

    async def emit(events):
        emitted.extend(events)

    async def _save(_c):
        return None

    notification = {"Records": [{"eventTime": "2026-12-22T10:00:00.000Z",
                                 "s3": {"bucket": {"name": "b"}, "object": {"key": "logs/a+file.json"}}}]}

    class _Client:
        def receive_message(self, **_kw):
            receiver._running = False
            return {"Messages": [{"Body": json.dumps(notification), "ReceiptHandle": "r"}]}

        def delete_message(self, **kw):
            deleted.append(kw["ReceiptHandle"])

        def get_object(self, Bucket, Key):
            assert Key == "logs/a file.json"
            return {"Body": SimpleNamespace(read=lambda: b'{"message": "no time here"}')}

    monkeypatch.setattr(receiver, "_client", lambda service="s3": _Client())
    monkeypatch.setattr(receiver, "save_cursor", _save)
    receiver._running = True
    await receiver._run_sqs_notifications(emit, PREFS)
    assert [e.timestamp_millis for e in emitted] == [T0] and deleted == ["r"]


def test_pull_connector_unaffected() -> None:
    """The pull path normalises through ``ecs_to_ocsf`` and ``RawEvent.from_hit``, which
    never read the fallback clock."""
    from app.models import RawEvent
    from app.ocsf import ecs_to_ocsf

    hit = {"_id": "1", "_index": "logs", "_source": {"message": "no time"}}
    with fallback_clock(T0, "transport"):
        assert ecs_to_ocsf(hit, PREFS).time == 0
        assert RawEvent.from_hit(hit, PREFS).timestamp_millis == 0


def test_normalising_a_large_payload_keeps_at_most_two_ocsf_events_alive(monkeypatch) -> None:
    """Integration finding PERF-1 (ruling I2): each record becomes its event in one pass,
    so an OCSF event is freed once its RawEvent is built. Holding every OCSF event of the
    payload until the last record let the cyclic collector rescan a growing heap and
    roughly doubled the time a large batch held the event loop."""
    import gc
    import weakref

    from app.connectors.receivers import common

    live = {"now": 0, "peak": 0}

    def _dead() -> None:
        live["now"] -= 1

    real = common.generic_to_ocsf

    def _counting(*args, **kwargs):
        ev = real(*args, **kwargs)
        live["now"] += 1
        live["peak"] = max(live["peak"], live["now"])
        weakref.finalize(ev, _dead)
        return ev

    monkeypatch.setattr(common, "generic_to_ocsf", _counting)
    records = [{"@timestamp": "2026-12-22T10:00:00Z", "message": f"m{i}", "source": {"ip": "198.51.100.7"}}
               for i in range(500)]
    events = WebhookReceiver(config={}, connector_id="probe")._normalise_records(records, PREFS)
    gc.collect()
    assert len(events) == 500
    assert live["peak"] <= 2, live["peak"]
    # The public seam still hands back a list a caller can read twice.
    pairs = WebhookReceiver(config={}, connector_id="probe").normalise_ocsf(records[:3], PREFS)
    assert isinstance(pairs, list) and len(pairs) == 3 and len(pairs) == len(list(pairs))

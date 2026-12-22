"""Round 21 (SRC-D7): the records envelope, ``config.records_path``.

``{"Records": [...]}`` and ``{"records": [...]}`` read as one record per entry, unwrapped
before record ordinals are assigned, so a retried payload gives the same event ids.
"""

from __future__ import annotations

import gzip
import json

import pytest

from app.config import Preferences
from app.connectors.receivers.common import fallback_clock
from app.connectors.receivers.formats import records_path_from_config, unwrap_records
from app.connectors.receivers.objectstore import S3Receiver
from app.connectors.receivers.queues import AzureEventHubReceiver
from app.connectors.receivers.syslog import SyslogReceiver
from app.connectors.receivers.webhook import HECReceiver, WebhookReceiver

CLOUDTRAIL = {"Records": [
    {"eventTime": "2026-12-22T10:00:00Z", "eventName": "CreateAccessKey", "sourceIPAddress": "198.51.100.7",
     "userIdentity": {"arn": "arn:aws:iam::111122223333:user/alice"}},
    {"eventTime": "2026-12-22T10:00:05Z", "eventName": "ConsoleLogin", "sourceIPAddress": "203.0.113.9",
     "userIdentity": {"arn": "arn:aws:iam::111122223333:user/bob"}},
]}
AZURE = {"records": [
    {"time": "2026-12-22T10:00:00Z", "operationName": "VaultGet", "callerIpAddress": "198.51.100.7"},
    {"time": "2026-12-22T10:00:01Z", "operationName": "VaultList", "callerIpAddress": "198.51.100.8"},
    {"time": "2026-12-22T10:00:02Z", "operationName": "VaultDelete", "callerIpAddress": "198.51.100.9"},
]}

CT_MAP = {"field_mappings_extra": {"source_ip_field": "sourceIPAddress"}}


@pytest.fixture
def prefs() -> Preferences:
    return Preferences()


def test_cloudtrail_records_become_one_event_each(prefs) -> None:
    receiver = S3Receiver(config={"records_path": "Records", **CT_MAP}, connector_id="ct")
    events = receiver.parse(json.dumps(CLOUDTRAIL), prefs)
    assert [e.ip for e in events] == ["198.51.100.7", "203.0.113.9"]
    assert all(e.timestamp_millis > 0 for e in events)
    assert len({e.id for e in events}) == 2
    assert "Records" not in events[0].source


def test_azure_records_lower_case(prefs) -> None:
    receiver = AzureEventHubReceiver(config={"records_path": "records", "format_hint": "json",
                                             "source_ip_field": "callerIpAddress"}, connector_id="az")
    events = receiver.parse(json.dumps(AZURE), prefs)
    assert [e.ip for e in events] == ["198.51.100.7", "198.51.100.8", "198.51.100.9"]


def test_missing_key_passes_record_through(prefs) -> None:
    receiver = AzureEventHubReceiver(config={"records_path": "records"}, connector_id="az")
    record = {"time": "2026-12-22T10:00:00Z", "src_ip": "198.51.100.7"}
    events = receiver.parse(json.dumps(record), prefs)
    assert len(events) == 1 and events[0].ip == "198.51.100.7"
    # A key that holds something other than a list is not an envelope either.
    events = receiver.parse(json.dumps({"records": "not a list", "src_ip": "198.51.100.7"}), prefs)
    assert len(events) == 1 and events[0].source["records"] == "not a list"


def test_non_dict_entries_become_messages(prefs) -> None:
    receiver = AzureEventHubReceiver(config={"records_path": "records"}, connector_id="az")
    events = receiver.parse(json.dumps({"records": ["a line", 7, {"src_ip": "198.51.100.7"}]}), prefs)
    assert len(events) == 3
    assert events[0].source["message"] == "a line" and events[1].source["message"] == "7"
    assert events[2].ip == "198.51.100.7"


def test_empty_list_yields_no_events(prefs) -> None:
    receiver = AzureEventHubReceiver(config={"records_path": "records"}, connector_id="az")
    assert receiver.parse(json.dumps({"records": []}), prefs) == []


def test_ordinals_follow_the_flattened_order(prefs) -> None:
    """Records without a native id take the ordinal of their position after unwrapping."""
    receiver = WebhookReceiver(config={"records_path": "records", "format_hint": "ndjson"}, connector_id="wh")
    body = "\n".join([json.dumps({"records": [{"msg": "a"}, {"msg": "b"}]}), json.dumps({"msg": "c"})])
    events = receiver.handle_request(body.encode(), {}, prefs)
    assert [e.source.get("msg") for e in events] == ["a", "b", "c"]
    flat = WebhookReceiver(config={"format_hint": "ndjson"}, connector_id="wh")
    flat_events = flat.handle_request(
        "\n".join(json.dumps({"msg": m}) for m in "abc").encode(), {}, prefs)
    assert [e.id for e in events] == [e.id for e in flat_events]


def test_retry_of_the_same_payload_gives_the_same_ids(prefs) -> None:
    receiver = S3Receiver(config={"records_path": "Records"}, connector_id="ct")
    first = receiver.parse(json.dumps(CLOUDTRAIL), prefs)
    second = receiver.parse(json.dumps(CLOUDTRAIL), prefs)
    assert [e.id for e in first] == [e.id for e in second]


def test_webhook_and_hec_unwrap_through_common(prefs) -> None:
    webhook = WebhookReceiver(config={"records_path": "records"}, connector_id="wh")
    events = webhook.handle_request(json.dumps(AZURE).encode(), {"Content-Type": "application/json"}, prefs)
    assert len(events) == 3
    hec = HECReceiver(config={"records_path": "records"}, connector_id="hec")
    events = hec.handle_request(json.dumps({"event": AZURE}).encode(), {}, prefs)
    assert len(events) == 3


@pytest.mark.asyncio
async def test_object_store_unwrap_cloudtrail_object(prefs) -> None:
    receiver = S3Receiver(config={"records_path": "Records", **CT_MAP}, connector_id="ct")
    batches: list[list] = []

    async def emit(events):
        batches.append(list(events))

    async def _save_cursor(_cursor):
        return None

    receiver.save_cursor = _save_cursor  # type: ignore[method-assign]
    data = gzip.compress(json.dumps(CLOUDTRAIL).encode())
    await receiver._emit_object("AWSLogs/111122223333/CloudTrail/eu-west-1/x.json.gz", data, prefs, emit)
    assert [e.ip for e in batches[0]] == ["198.51.100.7", "203.0.113.9"]


_CORPUS = [
    ("webhook", WebhookReceiver, {}, json.dumps({"id": "a-1", "src_ip": "198.51.100.7", "severity": 40,
                                                 "@timestamp": "2026-12-22T10:00:00Z", "rule": "r"})),
    ("webhook-list", WebhookReceiver, {}, json.dumps([{"msg": "x", "time": "2026-12-22T10:00:00Z"},
                                                      {"msg": "y", "time": "2026-12-22T10:00:01Z"}])),
    ("syslog-5424", SyslogReceiver, {}, "<134>1 2026-12-22T10:00:00Z h app 1 - - message text"),
    ("syslog-cef", SyslogReceiver, {"format_hint": "cef"},
     "<14>1 2026-12-22T10:00:00Z h - - - - CEF:0|V|P|1|100|name|5|src=198.51.100.7"),
    ("envelope-without-path", AzureEventHubReceiver, {}, json.dumps(AZURE)),
]


#: What each corpus entry read at ``05583ede``, the base before this package: event id,
#: time, severity, address, user, host, rule and rule name, captured by running the same
#: receivers on that tree. Two times differ on purpose (SRC-D9, the time chain): the CEF
#: line over RFC 5424 read 0 and now takes the header's time, and the time-less envelope
#: read 0 and now takes the fallback clock. Every id and every other field is unchanged.
_FALLBACK_MS = 1_797_980_000_000
_GOLDEN = {
    "webhook": [("push:2e7d2c03a950:c00a8609280ec34856a43c3f2053ea66", 1797933600000, 50.0,
                 "198.51.100.7", None, None, "r", None)],
    "webhook-list": [("push:2e7d2c03a950:058d280ffab5b3a5da0bc2417d3d3cda", 1797933600000, 10.0,
                      None, None, None, None, None),
                     ("push:2e7d2c03a950:0f428cbaf1af1cc873492250ad817d11", 1797933601000, 10.0,
                      None, None, None, None, None)],
    "syslog-5424": [("push:2e7d2c03a950:b462931dacaf6fa10228915d5570366a", 1797933600000, 10.0,
                     None, None, "h", None, None)],
    # At the base: time 0.
    "syslog-cef": [("push:2e7d2c03a950:2ae4bebc2616dea3191755948bcaf76d", 1797933600000, 10.0,
                    "198.51.100.7", None, None, "100", "name")],
    # At the base: time 0.
    "envelope-without-path": [("push:2e7d2c03a950:14531bbcba124e0d39aa14feb6f7054a", _FALLBACK_MS, 10.0,
                               None, None, None, None, None)],
}


def test_golden_names_every_corpus_entry() -> None:
    assert set(_GOLDEN) == {c[0] for c in _CORPUS}


@pytest.mark.parametrize("name,cls,config,payload", _CORPUS, ids=[c[0] for c in _CORPUS])
def test_no_records_path_is_byte_identical(prefs, name, cls, config, payload) -> None:
    """Without ``records_path`` the receivers read exactly what they read before: the
    records are not unwrapped and every event matches the base's golden reading."""
    receiver = cls(config=dict(config), connector_id="c")
    records = receiver._records(payload) if cls is not WebhookReceiver else receiver._records_with_hint(
        receiver._preprocess(payload.encode()), receiver._hint())
    assert receiver.prepare_records(records) == records
    with fallback_clock(_FALLBACK_MS, "received"):
        events = receiver.parse(payload, prefs) if cls is not WebhookReceiver else receiver.handle_request(
            payload.encode(), {}, prefs)
    assert len(events) == len(records)
    for event, record in zip(events, records):
        assert event.source == record
    got = [(e.id, e.timestamp_millis, e.severity, e.ip, e.user, e.host, e.rule, e.rule_name) for e in events]
    assert got == _GOLDEN[name]

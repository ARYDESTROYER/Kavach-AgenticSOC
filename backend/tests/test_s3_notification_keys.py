"""Round 21 (SRC-D10): S3 notification keys are URL-decoded before the object is read.

Amazon S3 URL-encodes the object key in an event notification (a space arrives as ``+``),
so a key with a space or a special character was never found and the message was left
for retry forever.
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from app.config import Preferences
from app.connectors.receivers.objectstore import S3Receiver, s3_notification_object


def _record(key: str) -> dict:
    return {"eventTime": "2026-12-22T10:00:00.000Z",
            "s3": {"bucket": {"name": "b"}, "object": {"key": key}}}


def test_plus_and_percent_encoded_keys_are_decoded() -> None:
    assert s3_notification_object(_record("AWSLogs/red+flower.json")) == ("b", "AWSLogs/red flower.json")
    assert s3_notification_object(_record("a%2Bb%3Dc.json.gz")) == ("b", "a+b=c.json.gz")
    assert s3_notification_object(_record("plain/key.json")) == ("b", "plain/key.json")
    assert s3_notification_object({}) == ("", "")
    assert s3_notification_object("not a record") == ("", "")


@pytest.mark.asyncio
async def test_test_event_message_is_ignored_and_deleted(monkeypatch) -> None:
    """The s3:TestEvent Amazon S3 sends when a notification is set up names no object:
    nothing is fetched or emitted, and the message is deleted."""
    receiver = S3Receiver(config={"mode": "sqs-notification", "notification_queue_url": "q"}, connector_id="s3")
    deleted: list[str] = []
    fetched: list[str] = []
    emitted: list = []

    class _Client:
        def receive_message(self, **_kw):
            receiver._running = False
            body = {"Service": "Amazon S3", "Event": "s3:TestEvent", "Time": "2026-12-22T10:00:00.000Z",
                    "Bucket": "b", "RequestId": "r", "HostId": "h"}
            return {"Messages": [{"Body": json.dumps(body), "ReceiptHandle": "test-event"}]}

        def delete_message(self, **kw):
            deleted.append(kw["ReceiptHandle"])

        def get_object(self, Bucket, Key):
            fetched.append(Key)
            return {"Body": SimpleNamespace(read=lambda: b"{}")}

    async def emit(events):
        emitted.extend(events)

    monkeypatch.setattr(receiver, "_client", lambda service="s3": _Client())
    receiver._running = True
    await receiver._run_sqs_notifications(emit, Preferences())
    assert deleted == ["test-event"] and fetched == [] and emitted == []

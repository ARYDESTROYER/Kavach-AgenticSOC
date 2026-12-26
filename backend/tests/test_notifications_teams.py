"""Round 21 KGD part 1 (KGD-D9): the Teams channel's payload format.

Offline: a stub poster records each POST. Exactly ``payload_format: "adaptive_card"`` sends
an Adaptive Card 1.4 to a Teams Workflows webhook; any other value, or none, sends the older
MessageCard byte for byte as before. Both carry the same text and the result never names the
destination address.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.notifications.channel import NotificationEvent
from app.notifications.webhook import TeamsChannel

SECRET_URL = "https://example.com/workflows/hook-secret-part"

META = {
    "severity": "high", "risk_score": 82, "verdict": "", "status": "investigating",
    "entity": "198.51.100.23", "theme_color": "D7263D",
}


def _event(subject: str = "Case case-0042 escalated", text: str = "Three failed sign-ins.",
           meta: dict[str, Any] | None = None) -> NotificationEvent:
    return NotificationEvent(case=None, trigger="escalated", subject=subject, html="",
                             text=text, meta=dict(META if meta is None else meta))


class _Poster:
    def __init__(self, status: int = 202) -> None:
        self.calls: list[dict[str, Any]] = []
        self.status = status

    async def __call__(self, url: str, **kwargs: Any) -> tuple[int, str]:
        self.calls.append({"url": url, **kwargs})
        return self.status, "accepted at " + url


async def _send(config: dict[str, Any], event: NotificationEvent | None = None,
                poster: _Poster | None = None):
    poster = poster or _Poster()
    channel = TeamsChannel(config, SECRET_URL, poster=poster)
    result = await channel.send(event or _event())
    return result, poster


#: Today's MessageCard for ``_event()``, pinned dict for dict.
MESSAGE_CARD = {
    "@type": "MessageCard",
    "@context": "http://schema.org/extensions",
    "summary": "Case case-0042 escalated",
    "themeColor": "D7263D",
    "title": "Case case-0042 escalated",
    "sections": [{
        "facts": [
            {"name": "Severity", "value": "high"},
            {"name": "Risk", "value": "82"},
            {"name": "Status", "value": "investigating"},
            {"name": "Entity", "value": "198.51.100.23"},
        ],
        "text": "Three failed sign-ins.",
    }],
}


async def test_absent_payload_format_sends_the_message_card_unchanged():
    result, poster = await _send({"id": "t1", "name": "Teams"})
    assert result.ok is True
    assert poster.calls[0]["json"] == MESSAGE_CARD
    assert poster.calls[0]["url"] == SECRET_URL


async def test_message_card_value_sends_the_message_card():
    _, poster = await _send({"payload_format": "message_card"})
    assert poster.calls[0]["json"] == MESSAGE_CARD


@pytest.mark.parametrize("value", ["", "Adaptive_Card", "adaptive", "card", None, 1, ["adaptive_card"]])
async def test_unknown_value_falls_back(value):
    _, poster = await _send({"payload_format": value})
    assert poster.calls[0]["json"] == MESSAGE_CARD


async def test_adaptive_card_shape():
    subject = "S" * 350
    text = "T" * 4100
    meta = {"severity": "critical", "risk_score": 0, "verdict": None, "status": "",
            "entity": "host-7"}
    _, poster = await _send({"payload_format": "adaptive_card"},
                            _event(subject=subject, text=text, meta=meta))
    payload = poster.calls[0]["json"]
    assert payload["type"] == "message"
    assert len(payload["attachments"]) == 1
    attachment = payload["attachments"][0]
    assert attachment["contentType"] == "application/vnd.microsoft.card.adaptive"
    assert attachment["contentUrl"] is None
    card = attachment["content"]
    assert card["$schema"] == "http://adaptivecards.io/schemas/adaptive-card.json"
    assert card["type"] == "AdaptiveCard" and card["version"] == "1.4"
    title, facts, body_text = card["body"]
    assert title == {"type": "TextBlock", "text": "S" * 300, "weight": "Bolder",
                     "size": "Medium", "wrap": True}
    # The same facts as the MessageCard, in the same order, empty values dropped (0 kept).
    assert facts == {"type": "FactSet", "facts": [
        {"title": "Severity", "value": "critical"},
        {"title": "Risk", "value": "0"},
        {"title": "Entity", "value": "host-7"},
    ]}
    assert body_text == {"type": "TextBlock", "text": "T" * 4000, "wrap": True}


async def test_adaptive_card_leaves_out_empty_facts_and_text():
    _, poster = await _send({"payload_format": "adaptive_card"}, _event(text="", meta={}))
    body = poster.calls[0]["json"]["attachments"][0]["content"]["body"]
    assert [block["type"] for block in body] == ["TextBlock"]


async def test_adaptive_card_uses_the_same_text():
    _, card_poster = await _send({"payload_format": "adaptive_card"})
    _, message_poster = await _send({})
    card = card_poster.calls[0]["json"]["attachments"][0]["content"]
    message = message_poster.calls[0]["json"]
    assert card["body"][0]["text"] == message["title"] == message["summary"]
    assert card["body"][2]["text"] == message["sections"][0]["text"]
    assert [(f["title"], f["value"]) for f in card["body"][1]["facts"]] == [
        (f["name"], f["value"]) for f in message["sections"][0]["facts"]
    ]


@pytest.mark.parametrize("payload_format", ["adaptive_card", "message_card"])
@pytest.mark.parametrize("status", [202, 400])
async def test_detail_never_carries_the_url(payload_format, status):
    result, _ = await _send({"payload_format": payload_format}, poster=_Poster(status))
    assert result.ok is (status == 202)
    assert result.detail == f"teams responded HTTP {status}"
    assert "example.com" not in result.detail and "hook-secret-part" not in result.detail


async def test_no_address_is_a_failed_send_in_both_formats():
    for payload_format in ("adaptive_card", "message_card"):
        poster = _Poster()
        channel = TeamsChannel({"payload_format": payload_format}, "", poster=poster)
        result = await channel.send(_event())
        assert result.ok is False and poster.calls == []

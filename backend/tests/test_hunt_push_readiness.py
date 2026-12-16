"""Round 20 PUSH-01 (HUNT SPEC 6.5, 10.1, HUNT-D19, HUNT-D37): one wording for a source a hunt
or the review cannot read in full.

The readiness sentences (a push source, a source that is not Elasticsearch, a source with no
Events feed) live in ``engine/hunt_targets.py``; the hunt tools' ``not_searchable`` reasons, the
review (part 2), the Console (part 3) and the Help Center page ``sources/event-logs-by-push.md``
use them rather than new wording. The page is in the Help Center navigation.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.engine import hunt_targets as ht

ROOT = Path(__file__).resolve().parents[2]
PAGE = ROOT / "docs" / "sources" / "event-logs-by-push.md"


def test_the_three_readiness_sentences_are_the_specs() -> None:
    assert ht.readiness_sentence("push_ring", "Cloud proxy") == (
        "Cloud proxy keeps only its newest 500 events, so it cannot be reviewed or browsed after that.")
    assert ht.readiness_sentence("not_elasticsearch", "Wazuh") == (
        "Not reviewed: the daily event review reads Elasticsearch sources and push sources only in this version.")
    assert ht.readiness_sentence("no_event_feed", "Corpus SIEM") == (
        "Corpus SIEM declares no Events feed, so the review does not read it. Declare one on its Feeds tab.")
    assert ht.readiness_sentence("health_error", "x") is None
    assert ht.readiness_sentence("push_ring", "  ") == ht.READINESS_PUSH.format(source="This source")


def test_the_push_sentence_and_the_review_skip_share_their_words() -> None:
    assert ht.RING_KEEPS in ht.READINESS_PUSH
    assert ht.READINESS_NOT_ELASTICSEARCH == ht.NOT_ELASTICSEARCH_REVIEW
    assert ht.NOT_ELASTICSEARCH_CHAT.startswith("Hunting reads Elasticsearch sources and push sources only")
    assert set(ht.READINESS_SENTENCES) == {"push_ring", "not_elasticsearch", "no_event_feed"}


@pytest.mark.parametrize("sentence", [
    ht.READINESS_PUSH.format(source="A push source"),
    ht.READINESS_NO_EVENT_FEED,
    ht.NOT_ELASTICSEARCH_CHAT,
    ht.NOT_ELASTICSEARCH_REVIEW,
    ht.RING_EMPTY_WINDOW_SENTENCE,
])
def test_the_help_center_page_uses_the_same_words(sentence: str) -> None:
    text = " ".join(PAGE.read_text(encoding="utf-8").replace("> ", "").split())
    assert sentence in text


def test_the_page_is_in_the_help_center_navigation() -> None:
    nav = (ROOT / "mkdocs.yml").read_text(encoding="utf-8")
    assert "- Event logs by push: sources/event-logs-by-push.md" in nav
    text = PAGE.read_text(encoding="utf-8")
    assert text.startswith("---\ntitle: Event logs by push\n")
    assert chr(0x2013) not in text and chr(0x2014) not in text  # no en or em dash

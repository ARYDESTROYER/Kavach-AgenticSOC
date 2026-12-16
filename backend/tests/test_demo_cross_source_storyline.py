"""Round 20 (ruling LOGS1-R9 (1)): the Demo's cross-source storyline.

A few event documents on the Demo Elasticsearch source name one seeded case's user or host just
after its last event, added after every existing document, so a v2 investigation of that case cites
evidence on a source other than its own (the seeded Demo pin is in ``test_demo_investigator_v2``).
"""

from __future__ import annotations

from datetime import datetime
from types import SimpleNamespace
from typing import Any

from app.constants import EntityType
from app.engine.demo_elastic import DEMO_ELASTIC_SOURCE_ID, DemoElasticSource
from app.engine.demo_event_logs import (
    CROSS_SOURCE_EVENTS,
    EVENTS_INDEX_PREFIX,
    add_cross_source_storyline,
    cross_source_case,
)
from app.utils import to_millis

NOW = 1_800_000_000_000
LAST = NOW - 5 * 86_400_000


def _case(number: str, kind: str, value: str, verdict: str = "NEEDS_HUMAN", source: str = "demo-qradar",
          last: int = LAST) -> Any:
    return SimpleNamespace(
        case_id=f"id-{number}", case_number=number, entity=SimpleNamespace(type=EntityType(kind), value=value),
        verdict=SimpleNamespace(value=verdict), source_id=source, member_event_millis=[last - 60_000, last],
        first_seen_millis=last - 60_000)


def _all_docs(source: DemoElasticSource) -> dict[str, dict[str, Any]]:
    return {doc_id: doc for docs in source.client.docs.values() for doc_id, doc in docs.items()}


def test_the_case_is_the_first_person_case_on_a_unique_user_or_host() -> None:
    cases = [
        _case("CASE-000001", "ip", "192.0.2.9"),                       # not a user or host
        _case("CASE-000002", "user", "shared"),                        # another case shares it
        _case("CASE-000003", "user", "shared", verdict="FALSE_POSITIVE"),
        _case("CASE-000004", "user", "fp-user", verdict="FALSE_POSITIVE"),  # not for a person
        _case("CASE-000005", "host", "es-host", source=DEMO_ELASTIC_SOURCE_ID),  # already on that source
        _case("CASE-000007", "user", "later"),
        _case("CASE-000006", "user", "dsingh"),
    ]
    picked = cross_source_case(cases, elastic_source_id=DEMO_ELASTIC_SOURCE_ID)
    assert picked is not None and picked.case_number == "CASE-000006"
    assert cross_source_case(cases[:5], elastic_source_id=DEMO_ELASTIC_SOURCE_ID) is None
    assert cross_source_case([], elastic_source_id=DEMO_ELASTIC_SOURCE_ID) is None


def test_the_storyline_is_added_after_every_existing_document() -> None:
    source = DemoElasticSource(1337, now_millis=NOW)
    before = _all_docs(source)
    total, newest = source.events_total, source.last_event_millis
    case = _case("CASE-000005", "user", "dsingh")
    assert add_cross_source_storyline(source, [case]) == case.case_id
    after = _all_docs(source)
    # Every existing document keeps its id and content; the new ids continue the sequence.
    assert {k: after[k] for k in before} == before
    added = sorted(set(after) - set(before))
    assert added == [f"demo-es-{n:04d}" for n in range(total + 1, total + CROSS_SOURCE_EVENTS + 1)]
    assert source.events_total == total + CROSS_SOURCE_EVENTS and source.last_event_millis == newest
    assert source.count_since(LAST) >= CROSS_SOURCE_EVENTS
    for doc_id in added:
        doc = after[doc_id]
        stamp = to_millis(datetime.fromisoformat(doc["@timestamp"]))
        # Inside the investigator's case window: after the last event, within its 15 minutes.
        assert LAST < stamp <= LAST + 15 * 60_000
        assert doc["user"]["name"] == "dsingh" and doc["event"]["kind"] == "event"
        assert doc["host"]["name"] == "fin-app01"
    indices = {index for index, docs in source.client.docs.items() if set(docs) & set(added)}
    assert indices and all(index.startswith(EVENTS_INDEX_PREFIX) for index in indices)


def test_a_host_case_gets_its_host_named() -> None:
    source = DemoElasticSource(1337, now_millis=NOW)
    before = set(_all_docs(source))
    add_cross_source_storyline(source, [_case("CASE-000009", "host", "LP-WS-099")])
    added = [doc for doc_id, doc in _all_docs(source).items() if doc_id not in before]
    assert len(added) == CROSS_SOURCE_EVENTS and all(d["host"]["name"] == "LP-WS-099" for d in added)


def test_no_fitting_case_adds_nothing() -> None:
    source = DemoElasticSource(1337, now_millis=NOW)
    total = source.events_total
    assert add_cross_source_storyline(source, [_case("CASE-000001", "ip", "192.0.2.9")]) is None
    assert source.events_total == total


def test_a_case_from_the_last_day_is_never_chosen() -> None:
    # Its documents would fall in the day the Event activity cases read (and could postdate a
    # later start's clock), so the storyline waits for an older case.
    recent = _case("CASE-000002", "user", "fresh", last=NOW - 3_600_000)
    older = _case("CASE-000003", "user", "older")
    assert cross_source_case([recent, older], elastic_source_id=DEMO_ELASTIC_SOURCE_ID,
                             before_ms=NOW - 86_400_000).case_number == "CASE-000003"
    source = DemoElasticSource(1337, now_millis=NOW)
    total = source.events_total
    assert add_cross_source_storyline(source, [recent]) is None and source.events_total == total

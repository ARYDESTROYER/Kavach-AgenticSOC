"""Round 19 EVT: the Demo events corpus (EVT SPEC 6, D25, D34).

Deterministic for the seed and the clock; about 5,000 documents over 14 days; every
five-minute slot of the last 24 hours holds an event; the Round 18 documents keep their
ids and content, the detections move to the alerts indices; no value of the Round 18
storylines; @timestamp typed as a date; 42 detections in health; and the five storylines
found by the queries an analyst would type."""

from __future__ import annotations

import contextlib
import hashlib
import ipaddress
import json
import time
from datetime import datetime
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import Preferences
from app.engine import demo_elastic as de
from app.engine import log_explore as lx
from app.engine.demo_elastic import DEMO_ELASTIC_FEEDS, DemoElasticSource

NOW = 1_800_000_000_000
DAY = 86_400_000


def _docs(source: DemoElasticSource) -> list[tuple[str, str, dict[str, Any]]]:
    return sorted((index, doc_id, doc) for index, docs in source.client.docs.items() for doc_id, doc in docs.items())


def _ms(doc: dict[str, Any]) -> int:
    return int(datetime.fromisoformat(doc["@timestamp"]).timestamp() * 1000)


@pytest.fixture(scope="module")
def corpus() -> DemoElasticSource:
    return DemoElasticSource(1337, now_millis=NOW)


def test_the_corpus_is_deterministic_and_pinned(corpus: DemoElasticSource) -> None:
    again = DemoElasticSource(1337, now_millis=NOW)
    digest = hashlib.sha256(json.dumps(_docs(corpus), sort_keys=True).encode()).hexdigest()
    assert digest == hashlib.sha256(json.dumps(_docs(again), sort_keys=True).encode()).hexdigest()
    assert corpus.events_total == 5_059
    assert 4_600 <= DemoElasticSource(1337).events_total <= 5_400
    other = DemoElasticSource(7, now_millis=NOW)
    assert hashlib.sha256(json.dumps(_docs(other), sort_keys=True).encode()).hexdigest() != digest


def test_size_and_build_time(earlier_heap_frozen) -> None:
    # The collector's time over the earlier tests' heap is not the build's (Round 21): in a full
    # run here one full collection of 3.8 s landed inside the build and it read 4.01 s.
    started = time.perf_counter()
    source = DemoElasticSource(1337, now_millis=NOW)
    elapsed = time.perf_counter() - started
    assert len(json.dumps(_docs(source))) < 5_000_000
    # The budget is 300 ms on an idle machine; a shared CI box gets a generous bound.
    assert elapsed < 3.0


def test_fourteen_days_and_every_recent_slot_holds_an_event(corpus: DemoElasticSource) -> None:
    stamps = sorted(_ms(doc) for _i, _d, doc in _docs(corpus))
    assert stamps[-1] < NOW and stamps[0] >= NOW - 14 * DAY - 300_000
    first = (NOW - DAY) // 300_000 * 300_000
    for start in range(first, NOW - 300_000 + 1, 300_000):
        end = start + 300_000
        if not (NOW - DAY < end <= NOW):
            continue
        assert any(start <= ts < end for ts in stamps), start


def test_round18_documents_keep_their_ids_and_content(corpus: DemoElasticSource, monkeypatch) -> None:
    monkeypatch.setattr(de, "add_event_logs", lambda *_a, **_k: 0)
    round18 = de._seed_documents(1337, NOW).docs
    assert len(round18) == 201
    by_id = {doc_id: (index, doc) for index, doc_id, doc in _docs(corpus)}
    for _index, doc_id, doc in round18:
        index, now_doc = by_id[doc_id]
        assert now_doc == doc
        assert index.startswith("logs-demo-ecs-alerts-") == bool(doc.get("rule"))
    assert sum(1 for _i, _d, doc in round18 if doc.get("rule")) == 37


def test_the_new_documents_use_none_of_the_round18_values(corpus: DemoElasticSource) -> None:
    net = ipaddress.ip_network("198.51.100.0/24")
    blocked = {"203.0.113.77", "192.0.2.90", "203.0.113.190", "updates-win-sync.example", "svc_bureau", "pnair",
               "rmenon", "akulkarni", "appsrv02", "jumpbox01"}
    for _index, doc_id, doc in _docs(corpus):
        if int(doc_id.split("-")[-1]) <= 201:
            continue
        for ip in doc.get("related", {}).get("ip", []):
            assert ipaddress.ip_address(ip) not in net, doc_id
        text = json.dumps(doc)
        assert not any(value in text for value in blocked), doc_id


def test_every_detection_sits_in_an_alerts_index(corpus: DemoElasticSource) -> None:
    rules = [(index, doc) for index, _d, doc in _docs(corpus) if doc.get("rule")]
    assert len(rules) == 42 == corpus.alerts_total
    assert all(index.startswith("logs-demo-ecs-alerts-") and doc["event"]["kind"] == "alert" for index, doc in rules)
    assert all(not index.startswith("logs-demo-ecs-alerts-") for index, _d, doc in _docs(corpus) if not doc.get("rule"))
    assert corpus.activity_snapshot()["alerts_total"] == 42


async def test_types_feeds_and_roles(corpus: DemoElasticSource) -> None:
    caps = await corpus.connector.field_capabilities(Preferences(), None)
    assert caps["@timestamp"].types == frozenset({"date"})
    assert corpus.client.log_date_fields == {"@timestamp", "event.created", "event.ingested"}
    assert corpus.connector.config["index_patterns"] == [dict(f) for f in DEMO_ELASTIC_FEEDS]
    row = corpus.overlay_row()
    assert row["config"]["data_view_pattern"] == "logs-demo-ecs-alerts-*,logs-demo-ecs-*"
    prefs = corpus.connector._effective_prefs(Preferences())
    assert prefs.data_view_pattern == "logs-demo-ecs-alerts-*,logs-demo-ecs-*"
    resp = await corpus.client.search_logs(prefs.data_view_pattern, {"size": 10_000, "query": {"match_all": {}}})
    events = corpus.connector._to_result(resp, prefs, "*", None, None).events
    assert len(events) == corpus.events_total
    alerts = [ev for ev in events if ev.index_role == "alerts"]
    assert len(alerts) == 42 and {ev.feed_id for ev in alerts} == {"ecs-alerts"}
    assert {ev.feed_id for ev in events if ev.index_role == "events"} == {"ecs-logs"}


def test_count_since(corpus: DemoElasticSource) -> None:
    assert corpus.count_since(0) == corpus.events_total
    assert corpus.count_since(NOW) == 0
    stamps = sorted(_ms(doc) for _i, _d, doc in _docs(corpus))
    assert corpus.count_since(NOW - DAY) == sum(1 for ts in stamps if ts >= NOW - DAY)


# --------------------------------------------------------------------------- #
# The storylines, found the way an analyst searches
# --------------------------------------------------------------------------- #
def _state(source: DemoElasticSource) -> SimpleNamespace:
    return SimpleNamespace(
        demo_active=True, demo_sources_overlay=lambda: [source.overlay_row()],
        demo_source_connector=lambda sid: source.connector if sid == source.source_id else None,
        execution_prefs=Preferences(), demo_run_id="run", export_cursor_signing_key=b"k")


@pytest.mark.parametrize("q, count", [
    ("@ip:192.0.2.150 AND event.outcome:failure", 180),
    ("host.name:ws-0142 AND dns.question.type:TXT", 360),
    ("event.code:(4720 OR 4732) AND host.name:srv-dc03", 2),
    ("destination.port:4444", 12),
    ('@role:alerts AND rule.name:"Password spray against the VPN"', 1),
    ("@role:alerts", 42),
    ("@ip.source:192.0.2.200 AND event.action:deny", 80),
])
async def test_the_storylines_are_found_by_search(q: str, count: int) -> None:
    source = DemoElasticSource(1337)
    state = _state(source)
    window = lx.resolve_window("now-14d", "now", None)
    async with contextlib.AsyncExitStack() as stack:
        request = await lx.prepare(state, stack, q=q, window=window, timeout_s=10)
        result = await lx.search(request, sort="desc", size=200, columns=[], cursor=None, since_ms=None,
                                 cursor_base={"v": 1}, signing_key=b"k")
    assert result["total"] == {"count": count, "relation": "eq"}

"""HUNT-10 (Round 20 HUNT SPEC 4.12.7, 9.1 items 1 to 7): the in-memory fake's strict
mode, clock and sampling support.

Every expected answer here is built by hand from the documents, never by calling the
fake's own evaluators, so a regression in the fake cannot re-pin itself: the random
scores and the sampler's draw are computed by this file's own SHA-256 helpers, written
from the formulas of SPEC 4.12.7, and the fake's two formula functions are pinned to
literal values (``test_the_draw_formulas_are_the_spec_formulas``).
"""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime
from typing import Any

import pytest

from app.connectors.elastic import response_is_complete
from app.es.fake import InMemoryESClient, UnsupportedFakeQuery
from app.es.fake_sampling import (
    STRICT_AGGREGATION_KEYS,
    STRICT_COMPOSITE_SOURCES,
    STRICT_QUERY_KEYS,
    random_score_value,
    resolve_now_bound,
    sampler_keeps,
)

T0 = datetime(2026, 12, 14, 9, 0, tzinfo=UTC)
T0_MS = int(T0.timestamp() * 1000)
HOUR = 3_600_000


def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, tz=UTC).isoformat()


def _doc(i: int, *, user: str, host: str, outcome: str = "success", cost: float = 1.0,
         offset_ms: int = 0) -> dict[str, Any]:
    return {"@timestamp": _iso(T0_MS + offset_ms + i * 60_000), "user": {"name": user},
            "host": {"name": host}, "event": {"outcome": outcome, "category": "authentication"},
            "cost": cost}


ROWS = [
    ("logs-a", "a1", "alice", "ws-1", "failure", 1.5),
    ("logs-a", "a2", "alice", "ws-1", "success", 2.0),
    ("logs-a", "a3", "bob", "ws-2", "failure", 0.5),
    ("logs-b", "b1", "carol", "ws-1", "failure", 4.0),
    ("logs-b", "b2", "alice", "ws-3", "failure", 1.0),
    ("logs-b", "b3", "dave", "ws-4", "success", 3.0),
]


def _client(*, strict: bool = True, clock: Any = None) -> InMemoryESClient:
    es = InMemoryESClient(strict=strict, clock=clock)
    for i, (index, did, user, host, outcome, cost) in enumerate(ROWS):
        es.add_log(index, _doc(i, user=user, host=host, outcome=outcome, cost=cost), doc_id=did)
    return es


def _seq(index: str, did: str) -> int:
    return [d for (i, d, *_rest) in ROWS if i == index].index(did)


def _unit(text: str) -> float:
    """SPEC 4.12.7's draw, written out here: the first 8 bytes of SHA-256 of ``text``,
    big-endian, over 2^64."""
    return int.from_bytes(hashlib.sha256(text.encode()).digest()[:8], "big") / 2**64


def _score(seed: int, index: str, seq_no: int) -> float:
    """``random_score`` on ``_seq_no``: SHA-256(``seed:index:seq_no``)."""
    return _unit(f"{seed}:{index}:{seq_no}")


def _kept(seed: int, index: str, doc_id: str, probability: float) -> bool:
    """``random_sampler``: kept when SHA-256(``sampler:seed:index:id``) falls under the
    probability (every document at 1)."""
    return probability >= 1 or _unit(f"sampler:{seed}:{index}:{doc_id}") < probability


# --------------------------------------------------------------------------- #
# 1. _index and _id as composite sources and terms fields
# --------------------------------------------------------------------------- #
async def test_index_and_id_are_composite_sources_and_terms_fields() -> None:
    es = _client()
    resp = await es.search_logs("logs-*", {"size": 0, "aggs": {"g": {"composite": {
        "size": 10, "sources": [{"i": {"terms": {"field": "_index"}}}, {"d": {"terms": {"field": "_id"}}}]}}}})
    keys = [b["key"] for b in resp["aggregations"]["g"]["buckets"]]
    assert keys == [{"i": i, "d": d} for (i, d, *_r) in sorted(ROWS, key=lambda r: (r[0], r[1]))]
    assert all(b["doc_count"] == 1 for b in resp["aggregations"]["g"]["buckets"])

    terms = await es.search_logs("logs-*", {"size": 0, "aggs": {"t": {"terms": {"field": "_id", "size": 3}}}})
    assert [b["key"] for b in terms["aggregations"]["t"]["buckets"]] == ["a1", "a2", "a3"]

    by_id = await es.search_logs("logs-*", {"query": {"terms": {"_id": ["b2", "a1"]}}, "sort": [{"_id": "asc"}]})
    assert [h["_id"] for h in by_id["hits"]["hits"]] == ["a1", "b2"]
    one = await es.search_logs("logs-*", {"query": {"bool": {"filter": [
        {"term": {"_index": "logs-b"}}, {"term": {"_id": "b3"}}]}}})
    assert [(h["_index"], h["_id"]) for h in one["hits"]["hits"]] == [("logs-b", "b3")]


async def test_composite_sub_aggregations_see_index_id_and_score() -> None:
    es = _client()
    body = {"size": 0,
            "query": {"function_score": {"query": {"match_all": {}},
                                         "functions": [{"random_score": {"seed": 7, "field": "_seq_no"}}],
                                         "boost_mode": "replace"}},
            "aggs": {"g": {"composite": {"size": 10, "sources": [{"u": {"terms": {"field": "user.name"}}}]},
                           "aggs": {"top": {"top_hits": {"size": 5, "sort": [{"_score": "desc"}]}},
                                    "idx": {"terms": {"field": "_index"}}}}}}
    resp = await es.search_logs("logs-*", body)
    alice = next(b for b in resp["aggregations"]["g"]["buckets"] if b["key"] == {"u": "alice"})
    expected = sorted(((_score(7, i, _seq(i, d)), i, d) for (i, d, u, *_r) in ROWS if u == "alice"),
                      reverse=True)
    assert [(h["_index"], h["_id"]) for h in alice["top"]["hits"]["hits"]] == [(i, d) for (_s, i, d) in expected]
    assert [h["_score"] for h in alice["top"]["hits"]["hits"]] == pytest.approx([s for (s, _i, _d) in expected])
    assert {b["key"]: b["doc_count"] for b in alice["idx"]["buckets"]} == {"logs-a": 2, "logs-b": 1}


# --------------------------------------------------------------------------- #
# 2. function_score with random_score
# --------------------------------------------------------------------------- #
async def test_random_score_is_deterministic_by_seed_and_reads_seq_no() -> None:
    body = {"size": 10, "query": {"function_score": {"query": {"match_all": {}}, "functions": [
        {"random_score": {"seed": 42, "field": "_seq_no"}}], "boost_mode": "replace"}}}
    first = await _client().search_logs("logs-*", body)
    second = await _client().search_logs("logs-*", body)
    order = [(h["_index"], h["_id"]) for h in first["hits"]["hits"]]
    assert order == [(h["_index"], h["_id"]) for h in second["hits"]["hits"]]
    expected = sorted(((_score(42, i, _seq(i, d)), i, d) for (i, d, *_r) in ROWS), reverse=True)
    assert order == [(i, d) for (_s, i, d) in expected]
    assert [h["_score"] for h in first["hits"]["hits"]] == pytest.approx([s for (s, _i, _d) in expected])

    other = await _client().search_logs("logs-*", {**body, "query": {"function_score": {
        "query": {"match_all": {}}, "functions": [{"random_score": {"seed": 43, "field": "_seq_no"}}],
        "boost_mode": "replace"}}})
    assert [(h["_index"], h["_id"]) for h in other["hits"]["hits"]] != order


async def test_seq_no_follows_insertion_order_and_sorts() -> None:
    resp = await _client().search_logs("logs-b", {"size": 10, "sort": [{"_seq_no": "desc"}]})
    assert [h["_id"] for h in resp["hits"]["hits"]] == ["b3", "b2", "b1"]
    assert [h["sort"] for h in resp["hits"]["hits"]] == [[2], [1], [0]]


def test_the_draw_formulas_are_the_spec_formulas() -> None:
    """Literal pins (the first 8 bytes of each SHA-256, in hex), so a change to either
    formula shifts every canary seed's sample visibly rather than silently."""
    pins = {("42", "logs-a", 0): 0x8B2B3B80E0B9F6A0, ("42", "logs-b", 2): 0xA19297F1A953EFE4,
            ("7", "logs-a", 1): 0x181F786173696F9D}
    for (seed, index, seq_no), head in pins.items():
        assert random_score_value(int(seed), index, seq_no) == head / 2**64
        assert _score(int(seed), index, seq_no) == head / 2**64
    # sampler:11:big-1:d0 reads 0.3014 and sampler:11:big-1:d1 reads 0.9471.
    assert 0x4D26040B6D4CF7AC / 2**64 == pytest.approx(0.30136132506349955)
    assert sampler_keeps(11, "big-1", "d0", 0.31) is True and sampler_keeps(11, "big-1", "d0", 0.30) is False
    assert sampler_keeps(11, "big-1", "d1", 0.5) is False and sampler_keeps(11, "big-1", "d1", 1.0) is True
    assert _kept(11, "big-1", "d0", 0.31) and not _kept(11, "big-1", "d0", 0.30)
    # sampler:0:big-1:d7 reads 0.3312: an absent seed reads 0.
    assert sampler_keeps(0, "big-1", "d7", 0.34) and not sampler_keeps(0, "big-1", "d7", 0.33)


async def test_multiply_over_a_filter_only_query_scores_zero_as_elasticsearch() -> None:
    """Elasticsearch scores a filter-only ``bool`` 0, so ``boost_mode`` ``multiply`` (its
    default) gives every document 0 and the draw is not random; ``replace`` keeps the
    random value. A scoring clause (``must``) or an empty ``bool`` (``match_all``)
    scores 1, so ``multiply`` keeps the random value there."""
    window = {"bool": {"filter": [{"term": {"event.outcome": "failure"}}]}}
    fails = [(i, d) for (i, d, _u, _h, outcome, _c) in ROWS if outcome == "failure"]
    fn = [{"random_score": {"seed": 5, "field": "_seq_no"}}]

    for mode in ({}, {"boost_mode": "multiply"}):
        flat = await _client().search_logs("logs-*", {"size": 10, "query": {"function_score": {
            "query": window, "functions": fn, **mode}}})
        assert [h["_score"] for h in flat["hits"]["hits"]] == [0.0] * len(fails)
        # Every tie: index, then insertion order, as Elasticsearch breaks equal scores.
        assert [(h["_index"], h["_id"]) for h in flat["hits"]["hits"]] == fails

    expected = sorted(((_score(5, i, _seq(i, d)), i, d) for (i, d) in fails), reverse=True)
    drawn = await _client().search_logs("logs-*", {"size": 10, "query": {"function_score": {
        "query": window, "functions": fn, "boost_mode": "replace"}}})
    assert [(h["_index"], h["_id"]) for h in drawn["hits"]["hits"]] == [(i, d) for (_s, i, d) in expected]
    assert [h["_score"] for h in drawn["hits"]["hits"]] == pytest.approx([s for (s, _i, _d) in expected])

    for inner in ({"bool": {"must": [{"term": {"event.outcome": "failure"}}]}}, {"bool": {}}):
        scored = await _client().search_logs("logs-*", {"size": 10, "query": {"function_score": {
            "query": inner, "functions": fn}}})
        assert all(h["_score"] > 0 for h in scored["hits"]["hits"])
        assert [h["_score"] for h in scored["hits"]["hits"]] == pytest.approx(sorted(
            (_score(5, h["_index"], _seq(h["_index"], h["_id"])) for h in scored["hits"]["hits"]), reverse=True))


# --------------------------------------------------------------------------- #
# 3. top_hits
# --------------------------------------------------------------------------- #
async def test_top_hits_size_sort_and_source_includes() -> None:
    es = _client()
    resp = await es.search_logs("logs-*", {"size": 0, "aggs": {"g": {
        "terms": {"field": "host.name", "size": 1},
        "aggs": {"newest": {"top_hits": {"size": 2, "sort": [{"@timestamp": {"order": "desc"}}],
                                         "_source": {"includes": ["@timestamp", "user.name"]}}}}}}})
    bucket = resp["aggregations"]["g"]["buckets"][0]
    assert bucket["key"] == "ws-1" and bucket["doc_count"] == 3
    hits = bucket["newest"]["hits"]
    assert hits["total"] == {"value": 3, "relation": "eq"}
    assert [h["_id"] for h in hits["hits"]] == ["b1", "a2"]
    assert hits["hits"][0]["_source"] == {"@timestamp": _iso(T0_MS + 3 * 60_000), "user": {"name": "carol"}}
    assert hits["hits"][0]["_score"] is None


# --------------------------------------------------------------------------- #
# 4. random_sampler
# --------------------------------------------------------------------------- #
async def test_random_sampler_is_exact_at_one_and_scaled_by_seed_below() -> None:
    es = InMemoryESClient(strict=True)
    for n in range(400):
        es.add_log("big-1", {"@timestamp": _iso(T0_MS + n), "user": {"name": f"u{n % 4}"}}, doc_id=f"d{n}")
    exact = await es.search_logs("big-*", {"size": 0, "aggs": {"s": {
        "random_sampler": {"probability": 1, "seed": 3},
        "aggs": {"u": {"terms": {"field": "user.name"}}, "n": {"value_count": {"field": "user.name"}}}}}})
    assert exact["aggregations"]["s"]["doc_count"] == 400
    assert {b["key"]: b["doc_count"] for b in exact["aggregations"]["s"]["u"]["buckets"]} == \
        {"u0": 100, "u1": 100, "u2": 100, "u3": 100}
    assert exact["aggregations"]["s"]["n"]["value"] == 400

    body = {"size": 0, "aggs": {"s": {"random_sampler": {"probability": 0.25, "seed": 11},
                                      "aggs": {"u": {"terms": {"field": "user.name"}},
                                               "n": {"value_count": {"field": "user.name"}}}}}}
    kept = [n for n in range(400) if _kept(11, "big-1", f"d{n}", 0.25)]
    resp = await es.search_logs("big-*", body)
    sample = resp["aggregations"]["s"]
    assert sample["doc_count"] == len(kept) and sample["probability"] == 0.25 and sample["seed"] == 11
    per_user = {f"u{k}": sum(1 for n in kept if n % 4 == k) for k in range(4)}
    assert {b["key"]: b["doc_count"] for b in sample["u"]["buckets"]} == {u: c * 4 for u, c in per_user.items() if c}
    assert sample["n"]["value"] == len(kept) * 4
    again = await es.search_logs("big-*", body)
    assert again["aggregations"] == resp["aggregations"]
    other = await es.search_logs("big-*", {"size": 0, "aggs": {"s": {"random_sampler": {
        "probability": 0.25, "seed": 12}}}})
    assert other["aggregations"]["s"]["doc_count"] == sum(
        1 for n in range(400) if _kept(12, "big-1", f"d{n}", 0.25))
    absent_seed = await es.search_logs("big-*", {"size": 0, "aggs": {"s": {"random_sampler": {"probability": 0.25}}}})
    assert absent_seed["aggregations"]["s"]["doc_count"] == sum(
        1 for n in range(400) if _kept(0, "big-1", f"d{n}", 0.25))


# --------------------------------------------------------------------------- #
# 5. sum, value_count, filter, terms include and order
# --------------------------------------------------------------------------- #
async def test_sum_value_count_and_filter_with_sub_aggregations() -> None:
    resp = await _client().search_logs("logs-*", {"size": 0, "aggs": {
        "total": {"sum": {"field": "cost"}},
        "users": {"value_count": {"field": "user.name"}},
        "fails": {"filter": {"term": {"event.outcome": "failure"}},
                  "aggs": {"cost": {"sum": {"field": "cost"}},
                           "first": {"min": {"field": "@timestamp"}},
                           "who": {"cardinality": {"field": "user.name"}}}}}})
    aggs = resp["aggregations"]
    assert aggs["total"] == {"value": pytest.approx(12.0)}
    assert aggs["users"] == {"value": 6}
    assert aggs["fails"]["doc_count"] == 4
    assert aggs["fails"]["cost"] == {"value": pytest.approx(7.0)}
    assert aggs["fails"]["first"] == {"value": float(T0_MS)}
    assert aggs["fails"]["who"] == {"value": 3}


async def test_terms_include_and_order_by_a_cardinality_sub_aggregation() -> None:
    es = _client()
    included = await es.search_logs("logs-*", {"size": 0, "aggs": {"u": {"terms": {
        "field": "user.name", "include": ["bob", "dave", "nobody"], "shard_size": 2500}}}})
    assert included["aggregations"]["u"]["buckets"] == [{"key": "bob", "doc_count": 1},
                                                        {"key": "dave", "doc_count": 1}]
    assert included["aggregations"]["u"]["sum_other_doc_count"] == 0

    ordered = await es.search_logs("logs-*", {"size": 0, "aggs": {"u": {
        "terms": {"field": "user.name", "size": 2, "order": {"hosts": "desc"}},
        "aggs": {"hosts": {"cardinality": {"field": "host.name"}}}}}})
    buckets = ordered["aggregations"]["u"]["buckets"]
    # alice reached 2 hosts; bob, carol and dave 1 each (ties by key ascending).
    assert [(b["key"], b["doc_count"], b["hosts"]["value"]) for b in buckets] == [("alice", 3, 2), ("bob", 1, 1)]
    assert ordered["aggregations"]["u"]["sum_other_doc_count"] == 2


# --------------------------------------------------------------------------- #
# 6. the clock and partial answers
# --------------------------------------------------------------------------- #
async def test_the_clock_resolves_now_only_when_passed() -> None:
    now_s = (T0_MS + 2 * HOUR) / 1000.0
    body = {"query": {"range": {"@timestamp": {"gte": "now-1h"}}}, "size": 20}
    clocked = await _client(strict=True, clock=lambda: now_s).search_logs("logs-*", body)
    assert clocked["hits"]["total"]["value"] == 0  # every document is about two hours old
    wide = await _client(strict=True, clock=lambda: now_s).search_logs(
        "logs-*", {"query": {"range": {"@timestamp": {"gte": "now/d", "lt": "now+1d/d"}}}, "size": 20})
    assert wide["hits"]["total"]["value"] == 6
    lenient = await _client(strict=False).search_logs("logs-*", body)
    assert lenient["hits"]["total"]["value"] == 6  # skipped bound: today's behaviour
    with pytest.raises(UnsupportedFakeQuery) as exc:
        await _client(strict=True).search_logs("logs-*", body)
    assert exc.value.path == "query.range.@timestamp.gte"


def test_now_rounding_follows_the_operator() -> None:
    now = T0_MS + 37 * 60_000 + 5_000
    day = T0_MS - 9 * HOUR
    assert resolve_now_bound("now", "gte", now) == now
    assert resolve_now_bound("now-1d", "gte", now) == now - 24 * HOUR
    assert resolve_now_bound("now-15m", "lt", now) == now - 15 * 60_000
    assert resolve_now_bound("now/d", "gte", now) == day
    assert resolve_now_bound("now/d", "lt", now) == day
    assert resolve_now_bound("now/d", "lte", now) == day + 24 * HOUR - 1
    assert resolve_now_bound("now/d", "gt", now) == day + 24 * HOUR - 1
    assert resolve_now_bound("now-1d/h", "gte", now) == T0_MS - 24 * HOUR
    assert resolve_now_bound("now-1w", "gte", now) is None
    assert resolve_now_bound("2026-01-01||+1d", "gte", now) is None


@pytest.mark.parametrize("kind", ["timed_out", "failed_shards"])
async def test_inject_partial_answers_as_a_cut_read(kind: str) -> None:
    es = _client()
    whole = await es.search_logs("logs-*", {"size": 0})
    assert response_is_complete(whole) and whole["_shards"]["failed"] == 0 and whole["timed_out"] is False
    if kind == "timed_out":
        es.inject_partial(timed_out=True, count=1)
    else:
        es.inject_partial(failed_shards=1, count=1)
    cut = await es.search_logs("logs-*", {"size": 0})
    assert not response_is_complete(cut)
    assert cut["timed_out"] is (kind == "timed_out")
    assert cut["_shards"]["failed"] == (1 if kind == "failed_shards" else 0)
    after = await es.search_logs("logs-*", {"size": 0})
    assert response_is_complete(after)


async def test_inject_partial_picks_searches_with_when() -> None:
    es = _client()
    es.inject_partial(timed_out=True, when=lambda index, body: "aggs" in body)
    plain = await es.search_logs("logs-*", {"size": 1})
    agg = await es.search_logs("logs-*", {"size": 0, "aggs": {"c": {"value_count": {"field": "user.name"}}}})
    assert response_is_complete(plain) and not response_is_complete(agg)
    es.clear_partial()
    assert response_is_complete(await es.search_logs("logs-*", {"size": 0, "aggs": {
        "c": {"value_count": {"field": "user.name"}}}}))


# --------------------------------------------------------------------------- #
# 7. strict refusals, the feature table, and the lenient default
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("body, path", [
    ({"query": {"regexp": {"user.name": "a.*"}}}, "query.regexp"),
    ({"query": {"bool": {"filter": [{"nested": {"path": "x", "query": {}}}]}}}, "query.bool.filter[0].nested"),
    ({"query": {"bool": {"filter": {"term": {"a": 1}}}}}, "query.bool.filter"),
    ({"aggs": {"a": {"avg": {"field": "cost"}}}}, "aggs.a.avg"),
    ({"aggs": {"a": {"multi_terms": {"terms": [{"field": "a"}, {"field": "b"}]}}}}, "aggs.a.multi_terms"),
    ({"aggs": {"a": {"terms": {"field": "user.name"}, "aggs": {"b": {"percentiles": {"field": "cost"}}}}}},
     "aggs.a.aggs.b.percentiles"),
    ({"aggs": {"a": {"terms": {"field": "user.name", "missing": "x"}}}}, "aggs.a.terms.missing"),
    ({"aggs": {"a": {"terms": {"field": "user.name", "include": "a.*"}}}}, "aggs.a.terms.include"),
    ({"aggs": {"a": {"composite": {"sources": [{"h": {"histogram": {"field": "cost", "interval": 1}}}]}}}},
     "aggs.a.composite.sources[0].h.histogram"),
    ({"aggs": {"a": {"date_histogram": {"field": "@timestamp", "fixed_interval": "1h",
                                        "extended_bounds": {"min": 0, "max": 1}}}}},
     "aggs.a.date_histogram.extended_bounds"),
    ({"aggs": {"a": {"random_sampler": {"probability": 0.7}}}}, "aggs.a.random_sampler.probability"),
    ({"query": {"range": {"@timestamp": {"gte": "yesterday"}}}}, "query.range.@timestamp.gte"),
    ({"query": {"range": {"@timestamp": {"gte": "now-1w"}}}}, "query.range.@timestamp.gte"),
    ({"query": {"query_string": {"query": "a:1 OR b:2"}}}, "query.query_string"),
    # Elasticsearch joins bare spaces with OR (the fake ANDs them), reads a lower-case
    # ``and`` as a word, searches a bare word in every field (the fake: ``message``),
    # and reads ``/`` as a pattern.
    ({"query": {"query_string": {"query": "user.name:alice host.name:ws-1"}}}, "query.query_string"),
    ({"query": {"query_string": {"query": "user.name:alice and host.name:ws-1"}}}, "query.query_string"),
    ({"query": {"query_string": {"query": "user.name:alice AND"}}}, "query.query_string"),
    ({"query": {"query_string": {"query": "alice"}}}, "query.query_string"),
    ({"query": {"query_string": {"query": "source.ip:198.51.100.0/24"}}}, "query.query_string"),
    ({"query": {"query_string": {"query": "-user.name:alice"}}}, "query.query_string"),
    ({"query": {"query_string": {"query": "  "}}}, "query.query_string"),
    # Elasticsearch rounds a fixed interval in local time; the fake's widths are UTC.
    ({"aggs": {"a": {"date_histogram": {"field": "@timestamp", "fixed_interval": "1d", "time_zone": "+05:30"}}}},
     "aggs.a.date_histogram.time_zone"),
    ({"aggs": {"a": {"composite": {"sources": [{"d": {"date_histogram": {
        "field": "@timestamp", "fixed_interval": "1h", "time_zone": "Asia/Kolkata"}}}]}}}},
     "aggs.a.composite.sources[0].d.date_histogram.time_zone"),
    ({"query": {"function_score": {"query": {"match_all": {}}, "functions": [{"field_value_factor": {}}]}}},
     "query.function_score.functions[0]"),
    ({"collapse": {"field": "user.name"}}, "collapse"),
    ({"sort": [{"_script": {"type": "number"}}]}, "sort[0]._script"),
])
async def test_strict_mode_refuses_what_it_does_not_implement(body: dict[str, Any], path: str) -> None:
    es = _client(strict=True, clock=lambda: T0_MS / 1000.0)
    with pytest.raises(UnsupportedFakeQuery) as exc:
        await es.search_logs("logs-*", body)
    assert exc.value.path == path
    assert es.refusals == [path]


STRICT_TABLE_QUERIES: dict[str, dict[str, Any]] = {
    "bool": {"bool": {"filter": [{"match_all": {}}], "must_not": [{"term": {"user.name": "x"}}],
                      "should": [{"exists": {"field": "user.name"}}], "minimum_should_match": 1}},
    "term": {"term": {"user.name": {"value": "ALICE", "case_insensitive": True}}},
    "terms": {"terms": {"_index": ["logs-a"]}},
    "range": {"range": {"@timestamp": {"gte": "now-1d", "lte": T0_MS + HOUR, "format": "epoch_millis"}}},
    "exists": {"exists": {"field": "host.name"}},
    "match_all": {"match_all": {}},
    "function_score": {"function_score": {"query": {"match_all": {}}, "random_score": {"seed": 1, "field": "_seq_no"},
                                          "boost_mode": "multiply", "score_mode": "multiply"}},
    "ids": {"ids": {"values": ["a1"]}},
    "match": {"match": {"user.name": "alice"}},
    "match_phrase": {"match_phrase": {"user.name": "alice"}},
    "wildcard": {"wildcard": {"user.name": {"value": "al*"}}},
    "prefix": {"prefix": {"user.name": {"value": "AL", "case_insensitive": True}}},
    "multi_match": {"multi_match": {"query": "alice", "fields": ["user.name"], "lenient": True}},
    "query_string": {"query_string": {"query": "user.name:alice AND event.outcome:failure"}},
    "match_none": {"match_none": {}},
}
STRICT_TABLE_AGGS: dict[str, dict[str, Any]] = {
    "terms": {"terms": {"field": "user.name", "include": ["alice"], "order": {"_count": "desc"}, "shard_size": 10}},
    "composite": {"composite": {"size": 2, "after": {"d": 0}, "sources": [
        {"d": {"date_histogram": {"field": "@timestamp", "calendar_interval": "1h", "time_zone": "Asia/Kolkata"}}},
        {"i": {"terms": {"field": "_index"}}}, {"x": {"terms": {"field": "_id"}}}]}},
    "cardinality": {"cardinality": {"field": "user.name", "precision_threshold": 3000}},
    "value_count": {"value_count": {"field": "user.name"}},
    "min": {"min": {"field": "@timestamp"}},
    "max": {"max": {"field": "@timestamp"}},
    "sum": {"sum": {"field": "cost"}},
    "date_histogram": {"date_histogram": {"field": "@timestamp", "fixed_interval": "1m", "min_doc_count": 0}},
    "filter": {"filter": {"term": {"event.outcome": "failure"}}},
    "filters": {"filters": {"filters": {"f": {"term": {"event.outcome": "failure"}}}}},
    "top_hits": {"top_hits": {"size": 1, "sort": ["_score"], "_source": ["user.name"]}},
    "random_sampler": {"random_sampler": {"probability": 0.5, "seed": 9}},
}


def test_the_strict_feature_table_is_complete() -> None:
    assert set(STRICT_TABLE_QUERIES) == STRICT_QUERY_KEYS
    assert set(STRICT_TABLE_AGGS) == STRICT_AGGREGATION_KEYS
    assert STRICT_COMPOSITE_SOURCES == {"terms", "date_histogram"}


@pytest.mark.parametrize("key", sorted(STRICT_TABLE_QUERIES))
async def test_every_strict_query_entry_answers(key: str) -> None:
    es = _client(strict=True, clock=lambda: (T0_MS + HOUR) / 1000.0)
    resp = await es.search_logs("logs-*", {"query": STRICT_TABLE_QUERIES[key], "size": 10, "track_total_hits": True})
    assert "hits" in resp and es.refusals == []


@pytest.mark.parametrize("key", sorted(STRICT_TABLE_AGGS))
async def test_every_strict_aggregation_entry_answers(key: str) -> None:
    es = _client(strict=True)
    resp = await es.search_logs("logs-*", {"size": 0, "aggs": {"a": STRICT_TABLE_AGGS[key]}})
    assert "a" in resp["aggregations"] and es.refusals == []


@pytest.mark.parametrize("strict", [True, False])
async def test_the_match_long_form_reads_its_query(strict: bool) -> None:
    es = _client(strict=strict)
    short = await es.search_logs("logs-*", {"query": {"match": {"user.name": "alice"}}, "size": 10})
    long = await es.search_logs("logs-*", {"query": {"match": {"user.name": {"query": "alice"}}}, "size": 10})
    assert [h["_id"] for h in long["hits"]["hits"]] == ["a1", "a2", "b2"]
    assert [h["_id"] for h in short["hits"]["hits"]] == ["a1", "a2", "b2"]
    assert es.refusals == []


async def test_strict_reads_explicit_and_query_strings_and_utc_fixed_intervals() -> None:
    es = _client(strict=True)
    both = await es.search_logs("logs-*", {"size": 10, "query": {"query_string": {
        "query": "user.name:alice AND event.outcome:failure AND event.category:authentication"}}})
    assert [h["_id"] for h in both["hits"]["hits"]] == ["a1", "b2"]
    one = await es.search_logs("logs-*", {"size": 10, "query": {"query_string": {"query": "host.name:ws-1"}}})
    assert [h["_id"] for h in one["hits"]["hits"]] == ["a1", "a2", "b1"]
    hourly = await es.search_logs("logs-*", {"size": 0, "aggs": {"t": {"date_histogram": {
        "field": "@timestamp", "fixed_interval": "1h", "time_zone": "UTC"}}}})
    assert [(b["key"], b["doc_count"]) for b in hourly["aggregations"]["t"]["buckets"]] == [(T0_MS, 6)]
    assert es.refusals == []


async def test_strict_histogram_fills_empty_buckets_between_the_first_and_last() -> None:
    es = InMemoryESClient(strict=True)
    for minute in (0, 3):
        es.add_log("h-1", {"@timestamp": _iso(T0_MS + minute * 60_000)}, doc_id=f"m{minute}")
    resp = await es.search_logs("h-*", {"size": 0, "aggs": {"t": {"date_histogram": {
        "field": "@timestamp", "fixed_interval": "1m", "min_doc_count": 0}}}})
    assert [b["doc_count"] for b in resp["aggregations"]["t"]["buckets"]] == [1, 0, 0, 1]
    hourly = await es.search_logs("h-*", {"size": 0, "aggs": {"t": {"date_histogram": {
        "field": "@timestamp", "calendar_interval": "hour", "time_zone": "Asia/Kolkata", "min_doc_count": 0}}}})
    assert [b["doc_count"] for b in hourly["aggregations"]["t"]["buckets"]] == [2]


async def test_the_lenient_default_answers_as_before() -> None:
    es = _client(strict=False)
    assert InMemoryESClient().strict is False and InMemoryESClient().clock is None
    resp = await es.search_logs("logs-*", {"size": 0, "collapse": {"field": "x"}, "aggs": {
        "c": {"sum": {"field": "cost"}}, "u": {"terms": {"field": "user.name"}}}})
    assert "c" not in resp["aggregations"]                 # sum stays uncomputed (stores/usage)
    assert "sum_other_doc_count" not in resp["aggregations"]["u"]
    assert "_shards" not in resp and "timed_out" not in resp
    unknown = await es.search_logs("logs-*", {"query": {"regexp": {"user.name": "a.*"}}})
    assert unknown["hits"]["total"]["value"] == 0           # an unknown clause still matches nothing
    plain = await es.search_logs("logs-*", {"size": 10})
    assert [h["_id"] for h in plain["hits"]["hits"]] == [d for (_i, d, *_r) in ROWS]
    assert all(h["_score"] is None for h in plain["hits"]["hits"])
    assert es.refusals == []

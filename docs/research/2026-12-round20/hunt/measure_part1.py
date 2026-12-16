"""HUNT part 1 measurements (HUNT SPEC 9.4, HUNT-D26): corpus build and load times, and
a proxy for one review and for the tool gate on strict fakes.

The review engine, the tool gate and the scripted planner are built in later items, so
this script times what exists: ``build_corpus`` and ``load_corpus`` for both profiles,
and a fixed set of request bodies shaped like the review's reads (the primitives table
of HUNT SPEC 4.12.4: sweep, first-seen window and history, rare, the strata and the
random draw, rarity history, hour of week, a two-phase sequence, a distinct) sent to the
strict in-memory clients of the declared event sources. The figures are indicative on a
shared machine; re-run on the CI runner class before the seed counts are final.

Run from ``backend/``:  ``.venv/bin/python ../docs/research/2026-12-round20/hunt/measure_part1.py``
"""

from __future__ import annotations

import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "backend"))

import app.connectors.elastic
import app.models  # noqa: F401
from app.engine.hunt_eval.canaries import rotation_for_seed
from app.engine.hunt_eval.corpus import (
    DAY_MS,
    EDR_PREFIX,
    SIEM_EVENTS_PREFIX,
    SOURCE_EDR,
    SOURCE_SIEM,
    build_corpus,
    load_corpus,
)

NOW = 1_797_333_600_000


def window_filter(lo: int, hi: int) -> dict:
    return {"range": {"@timestamp": {"gte": lo, "lt": hi, "format": "epoch_millis"}}}


def event_only(prefix: str, lo: int, hi: int, *extra: dict) -> dict:
    return {"bool": {"filter": [{"wildcard": {"_index": {"value": f"{prefix}*"}}}, window_filter(lo, hi), *extra],
                     "must_not": [{"terms": {"event.kind": ["alert", "signal"]}}]}}


def review_bodies(prefix: str, lo: int, hi: int) -> list[dict]:
    """Request bodies shaped like one review's reads on one source (about 20)."""
    hist_lo = lo - 14 * DAY_MS
    auth_ok = [{"term": {"event.category": "authentication"}}, {"term": {"event.outcome": "success"}}]
    bodies: list[dict] = []
    # Slot 1: the indicator sweep (one request per kind group).
    values = ["192.0.2.163", "192.0.2.90", "203.0.113.150"]
    bodies.append({"size": 0, "query": event_only(prefix, lo, hi), "aggs": {"v": {"filters": {"filters": {
        v: {"bool": {"should": [{"term": {f: v}} for f in ("source.ip", "destination.ip", "related.ip")],
                     "minimum_should_match": 1}} for v in values}},
        "aggs": {"newest": {"top_hits": {"size": 3, "sort": [{"@timestamp": {"order": "desc"}}]}}}}}})
    # Slot 2: first-seen pairs, two kinds (window composite pages, history filters, prevalence).
    for pair in (("user.name", "source.ip"), ("user.name", "host.name")):
        bodies.append({"size": 0, "query": event_only(prefix, lo, hi, *auth_ok), "aggs": {"p": {"composite": {
            "size": 1000, "sources": [{"a": {"terms": {"field": pair[0]}}}, {"b": {"terms": {"field": pair[1]}}}]}}}})
        bodies.append({"size": 0, "query": event_only(prefix, hist_lo, lo, *auth_ok), "aggs": {"h": {"filters": {
            "filters": {f"p{n}": {"bool": {"filter": [{"term": {pair[0]: f"u{n}"}}, {"term": {pair[1]: f"v{n}"}}]}}
                        for n in range(200)}}}}})
        bodies.append({"size": 0, "query": event_only(prefix, hist_lo, lo), "aggs": {"pv": {"filters": {"filters": {
            f"s{n}": {"term": {pair[1]: f"v{n}"}} for n in range(50)}}, "aggs": {
            "c": {"cardinality": {"field": pair[0]}}}}}})
    # Slot 3: rare values (window composite with host cardinality, history terms include).
    bodies.append({"size": 0, "query": event_only(prefix, lo, hi), "aggs": {"r": {"composite": {
        "size": 1000, "sources": [{"v": {"terms": {"field": "process.name"}}}]},
        "aggs": {"hosts": {"cardinality": {"field": "host.name"}}}}}})
    bodies.append({"size": 0, "query": event_only(prefix, hist_lo, lo), "aggs": {
        "h": {"terms": {"field": "process.name", "include": [f"x{n}.exe" for n in range(100)], "size": 200}},
        "t": {"value_count": {"field": "process.name"}}}})
    # Slot 4: strata, the seeded draw, rarity history, a sequence and hour of week.
    bodies.append({"size": 0, "query": event_only(prefix, lo, hi), "aggs": {"s": {"composite": {"size": 1000, "sources": [
        {"i": {"terms": {"field": "_index"}}}, {"d": {"terms": {"field": "event.dataset"}}},
        {"o": {"terms": {"field": "event.outcome", "missing_bucket": True}}}]}}}})
    bodies.append({"size": 0, "query": {"function_score": {"query": event_only(prefix, lo, hi), "functions": [
        {"random_score": {"seed": 12345, "field": "_seq_no"}}], "boost_mode": "replace"}},
        "aggs": {"s": {"composite": {"size": 1000, "sources": [{"d": {"terms": {"field": "event.dataset"}}}]},
                       "aggs": {"top": {"top_hits": {"size": 20, "sort": [{"_score": "desc"}]}}}}}})
    bodies.append({"size": 0, "query": event_only(prefix, hist_lo, lo), "aggs": {
        f: {"terms": {"field": f, "include": [f"x{n}" for n in range(100)], "size": 200}}
        for f in ("process.name", "dns.question.name", "user_agent.original")}})
    first = {"bool": {"filter": [{"term": {"event.category": "authentication"}}, {"term": {"event.outcome": "failure"}}]}}
    then = {"bool": {"filter": auth_ok}}
    bodies.append({"size": 0, "query": event_only(prefix, lo - 3_600_000, hi, {"bool": {"should": [first, then],
                   "minimum_should_match": 1}}),
                   "aggs": {"k": {"composite": {"size": 1000, "sources": [{"u": {"terms": {"field": "user.name"}}}]},
                                  "aggs": {"first": {"filter": first, "aggs": {"lo": {"min": {"field": "@timestamp"}}}},
                                           "then": {"filter": then, "aggs": {"hi": {"max": {"field": "@timestamp"}}}}}}}})
    bodies.append({"size": 0, "query": event_only(prefix, lo - 3_600_000, hi), "aggs": {"k": {"composite": {
        "size": 25, "sources": [{"u": {"terms": {"field": "user.name"}}}]}, "aggs": {
        "first": {"filter": first, "aggs": {"t": {"top_hits": {"size": 50, "sort": [{"@timestamp": "asc"}],
                                                               "_source": {"includes": ["@timestamp"]}}}}},
        "then": {"filter": then, "aggs": {"t": {"top_hits": {"size": 50, "sort": [{"@timestamp": "asc"}],
                                                             "_source": {"includes": ["@timestamp"]}}}}}}}}})
    bodies.append({"size": 0, "query": event_only(prefix, hist_lo, hi), "aggs": {"e": {"filters": {"filters": {
        f"e{n}": {"term": {"host.name": f"wks-{n + 1:03d}"}} for n in range(20)}}, "aggs": {
        "h": {"date_histogram": {"field": "@timestamp", "calendar_interval": "1h", "time_zone": "UTC"}}}}}})
    # Slots 5 and 6: two library hunts (a distinct and a sequence).
    bodies.append({"size": 0, "query": event_only(prefix, lo, hi, {"term": {"event.outcome": "failure"}}),
                   "aggs": {"d": {"composite": {"size": 1000, "sources": [{"s": {"terms": {"field": "source.ip"}}}]},
                                  "aggs": {"n": {"cardinality": {"field": "user.name", "precision_threshold": 3000}},
                                           "lo": {"min": {"field": "@timestamp"}},
                                           "hi": {"max": {"field": "@timestamp"}}}}}})
    return bodies


def time_review(stack, lo: int, hi: int) -> tuple[float, int]:
    import asyncio

    async def run() -> int:
        sent = 0
        for source_id, prefix in ((SOURCE_SIEM, SIEM_EVENTS_PREFIX), (SOURCE_EDR, EDR_PREFIX)):
            client = stack.clients[source_id]
            for body in review_bodies(prefix, lo, hi):
                await client.search_logs("hunt-eval-*", body)
                sent += 1
        return sent

    t = time.perf_counter()
    sent = asyncio.run(run())
    return time.perf_counter() - t, sent


def main() -> None:
    builds: dict[str, list[float]] = {"full": [], "review": []}
    loads: dict[str, list[float]] = {"full": [], "review": []}
    for profile, seeds in (("full", range(3)), ("review", range(10))):
        for seed in seeds:
            t = time.perf_counter()
            corpus = build_corpus(seed, NOW, profile=profile, rotation=rotation_for_seed(seed))
            builds[profile].append(time.perf_counter() - t)
            t = time.perf_counter()
            load_corpus(corpus)
            loads[profile].append(time.perf_counter() - t)
    for profile, took in builds.items():
        print(f"{profile}: build median {statistics.median(took):.2f} s "
              f"(max {max(took):.2f} s), load median {statistics.median(loads[profile]):.2f} s")
    seeds_t: list[float] = []
    reviews: list[float] = []
    for seed in range(10):
        t = time.perf_counter()
        corpus = build_corpus(seed, NOW, profile="review", rotation=rotation_for_seed(seed))
        stack = load_corpus(corpus)
        lo, hi = corpus.review_window  # type: ignore[misc]
        took, sent = time_review(stack, lo, hi)
        reviews.append(took)
        seeds_t.append(time.perf_counter() - t)
    print(f"review proxy: {sent} requests, median {statistics.median(reviews):.2f} s (max {max(reviews):.2f} s)")
    print(f"one canary seed (build, load, review proxy): median {statistics.median(seeds_t):.2f} s, "
          f"max {max(seeds_t):.2f} s; 50 seeds about {50 * statistics.median(seeds_t):.0f} s")
    full = build_corpus(0, NOW, profile="full")
    stack = load_corpus(full)
    lo, hi = full.manifests["HUC-01"].window
    took, sent = time_review(stack, lo, hi)
    print(f"the same {sent} requests on the full corpus (a tool gate proxy): {took:.2f} s")


if __name__ == "__main__":
    main()

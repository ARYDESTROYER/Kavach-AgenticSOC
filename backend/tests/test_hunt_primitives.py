"""Round 20 HUNT-05 (HUNT SPEC 4.12.4, 4.12.5, 9.1 items 15 and 16): the hunt primitives.

Each primitive builds its request bodies in code; the bodies are pinned (golden), run on the STRICT
fake (``client.refusals == []``, so every key is one the fake implements and a real cluster
accepts, see ``scripts/probe_hunt_sampling.py``), and their answers are checked: ``distinct`` (with
the cardinality-ordered request when the composite stops at its cap), ``sequence`` with one and two
key fields, ``first_seen`` (exact pairs, /24 and /64 folding, the prevalence request, a short
history stated), ``rare`` (``terms`` with ``include``), ``sample`` (allocation and the draw with
``boost_mode`` ``replace``), ``sweep``, ``rarity_history`` and ``hour_of_week`` (at most 6,720
buckets, local hours in ``+05:30``). A property test drives every primitive with answers that
always fill their pages: no read sends more than its budget or more than 12 requests.
"""

from __future__ import annotations

import asyncio
import json
import random
from typing import Any

import pytest

from app.engine import hunt_primitives as hp
from app.engine.time_windows import zone_for
from app.es.fake import InMemoryESClient

DAY = 86_400_000
MIN = 60_000
#: A fixed window: 2026-12-14 00:00 UTC to 2026-12-15 00:00 UTC.
W0 = 1_797_206_400_000
W1 = W0 + DAY
NOW = W1


def _iso(ms: int) -> str:
    from datetime import datetime, timezone

    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def _client(docs: list[tuple[int, dict[str, Any]]], index: str = "logs-a") -> InMemoryESClient:
    client = InMemoryESClient(strict=True, clock=lambda: NOW / 1000)
    for i, (ms, doc) in enumerate(sorted(docs, key=lambda d: d[0])):
        client.add_log(index, {"@timestamp": _iso(ms), **doc}, doc_id=f"d{i}")
    client.set_log_field_types(index, {"@timestamp": "date"})
    client.log_date_fields = {"@timestamp"}
    return client


def _run(client: InMemoryESClient, primitive: hp.Primitive, scope: hp.Scope,
         sent: list[tuple[str, dict[str, Any]]] | None = None) -> hp.PrimitiveResult:
    def answer(request: hp.HuntRequest) -> hp.Reply:
        if sent is not None:
            sent.append((request.phase, json.loads(json.dumps(request.body))))
        return hp.Reply.of(asyncio.run(client.search_logs("logs-*", request.body)))

    result = hp.run_plan(primitive, scope, answer)
    assert client.refusals == [], client.refusals
    return result


def _auth(ip: str, user: str, outcome: str, **extra: Any) -> dict[str, Any]:
    return {"source": {"ip": ip}, "user": {"name": user},
            "event": {"category": "authentication", "outcome": outcome}, **extra}


SCOPE = hp.Scope(from_ms=W0, to_ms=W1)
RANGE = {"range": {"@timestamp": {"gte": W0, "lt": W1, "format": "epoch_millis"}}}


# --------------------------------------------------------------------------- #
# distinct
# --------------------------------------------------------------------------- #
def test_distinct_golden_bodies() -> None:
    d = hp.Distinct(["source.ip"], "user.name", min_distinct=3, min_count=10)
    gen = d.plan(SCOPE)
    first = next(gen)
    assert first.phase == "window" and not first.history
    assert first.body == {
        "size": 0, "query": {"bool": {"filter": [RANGE]}}, "track_total_hits": True,
        "aggs": {"keys": {"composite": {"size": 1000, "sources": [{"k0": {"terms": {"field": "source.ip"}}}]},
                          "aggs": {"distinct": {"cardinality": {"field": "user.name", "precision_threshold": 3000}},
                                   "first": {"min": {"field": "@timestamp"}},
                                   "last": {"max": {"field": "@timestamp"}}}}}}
    assert d.ranked_body(SCOPE)["aggs"]["ranked"]["terms"] == {
        "field": "source.ip", "size": 500, "shard_size": 2500, "order": [{"distinct": "desc"}]}


def test_distinct_finds_the_spray_and_honours_its_thresholds() -> None:
    docs = [(W0 + i * MIN, _auth("192.0.2.9", f"u{i % 5}", "failure")) for i in range(12)]
    docs += [(W0 + i * MIN, _auth("192.0.2.10", "u0", "failure")) for i in range(30)]
    docs += [(W0 + i * MIN, _auth("192.0.2.11", f"u{i}", "failure")) for i in range(4)]
    result = _run(_client(docs), hp.Distinct(["source.ip"], "user.name", min_distinct=3, min_count=10), SCOPE)
    assert [(c.key, c.count, c.distinct) for c in result.candidates] == [({"source.ip": "192.0.2.9"}, 12, 5)]
    assert result.basis == "exact" and result.window_total == 46


def test_distinct_ranks_by_cardinality_when_the_composite_stops_at_its_cap() -> None:
    page = {"aggregations": {"keys": {"after_key": {"k0": "x"}, "buckets": [
        {"key": {"k0": f"10.0.{i // 250}.{i % 250}"}, "doc_count": 1, "distinct": {"value": 1}}
        for i in range(1000)]}}, "hits": {"total": {"value": 1000, "relation": "eq"}}}
    phases: list[str] = []

    def answer(request: hp.HuntRequest) -> hp.Reply:
        phases.append(request.phase)
        if request.phase == "ranked":
            assert request.body["aggs"]["ranked"]["terms"]["order"] == [{"distinct": "desc"}]
            return hp.Reply.of({"aggregations": {"ranked": {"buckets": [
                {"key": "192.0.2.77", "doc_count": 40, "distinct": {"value": 25}}]}}})
        return hp.Reply.of(page)

    d = hp.Distinct(["source.ip"], "user.name", min_distinct=3)
    result = hp.run_plan(d, SCOPE, answer)
    assert phases.count("window") == hp.DISTINCT_PAGES and phases[-1] == "ranked"
    assert result.capped and result.basis == "at_least"
    assert result.candidates[0].key == {"source.ip": "192.0.2.77"} and result.candidates[0].approximate
    assert result.requests <= hp.BUDGETS["distinct"]


# --------------------------------------------------------------------------- #
# sequence
# --------------------------------------------------------------------------- #
FAIL = {"term": {"event.outcome": "failure"}}
OK = {"term": {"event.outcome": "success"}}


def test_sequence_match_is_pure() -> None:
    assert hp.sequence_match([10, 20], [30], within_ms=25, min_first=1) == (20, 30)
    assert hp.sequence_match([40], [30], within_ms=25, min_first=1) is None          # B before A
    assert hp.sequence_match([10], [100], within_ms=25, min_first=1) is None         # too far apart
    assert hp.sequence_match([10], [30], within_ms=25, min_first=2) is None          # min_first
    assert hp.sequence_match([10, 15], [30], within_ms=25, min_first=2) == (15, 30)
    assert hp.sequence_match([10], [30], within_ms=25, min_first=1, not_before_ms=31) is None


def test_sequence_one_key_finds_a_then_b_and_never_b_then_a() -> None:
    docs = [(W0 + 10 * MIN, _auth("192.0.2.1", "a", "failure")), (W0 + 20 * MIN, _auth("192.0.2.1", "a", "success")),
            (W0 + 10 * MIN, _auth("192.0.2.2", "b", "success")), (W0 + 20 * MIN, _auth("192.0.2.2", "b", "failure")),
            (W1 - 5 * MIN, _auth("192.0.2.3", "c", "failure")), (W1 + 5 * MIN, _auth("192.0.2.3", "c", "success")),
            (W0 + 10 * MIN, _auth("192.0.2.4", "d", "failure")), (W0 + 90 * MIN, _auth("192.0.2.4", "d", "success"))]
    sent: list[tuple[str, dict[str, Any]]] = []
    result = _run(_client(docs), hp.SequencePrimitive(["source.ip"], FAIL, OK, within_ms=30 * MIN), SCOPE, sent)
    assert [c.key for c in result.candidates] == [{"source.ip": "192.0.2.1"}]
    assert [p for p, _b in sent] == ["window", "check"]
    window = sent[0][1]
    assert window["aggs"]["keys"]["aggs"]["first"] == {"filter": FAIL, "aggs": {
        "min": {"min": {"field": "@timestamp"}}, "max": {"max": {"field": "@timestamp"}}}}


def test_sequence_two_keys_check_body_and_min_first() -> None:
    docs = [(W0 + 10 * MIN, _auth("192.0.2.5", "e", "failure")), (W0 + 20 * MIN, _auth("192.0.2.5", "e", "success")),
            (W0 + 10 * MIN, _auth("192.0.2.6", "f", "failure")), (W0 + 11 * MIN, _auth("192.0.2.6", "f", "failure")),
            (W0 + 20 * MIN, _auth("192.0.2.6", "f", "success"))]
    sent: list[tuple[str, dict[str, Any]]] = []
    seq = hp.SequencePrimitive(["source.ip", "user.name"], FAIL, OK, within_ms=30 * MIN, min_first=2)
    result = _run(_client(docs), seq, SCOPE, sent)
    assert [c.key for c in result.candidates] == [{"source.ip": "192.0.2.6", "user.name": "f"}]
    check = sent[1][1]
    keys = check["query"]["bool"]["filter"][-1]["bool"]
    assert keys["minimum_should_match"] == 1
    assert {"bool": {"filter": [{"term": {"source.ip": "192.0.2.6"}}, {"term": {"user.name": "f"}}]}} \
        in keys["should"]
    composite = check["aggs"]["keys"]
    assert [list(s) for s in composite["composite"]["sources"]] == [["k0"], ["k1"]]
    for side, cond in (("first", FAIL), ("then", OK)):
        assert composite["aggs"][side]["filter"] == cond
        hits = composite["aggs"][side]["aggs"]["hits"]["top_hits"]
        assert hits["size"] == hp.SEQUENCE_HITS and hits["sort"] == [{"@timestamp": "asc"}]


def test_sequence_reads_at_most_50_events_per_side_and_says_at_least() -> None:
    docs = [(W0 + i * 10_000, _auth("192.0.2.8", "g", "failure")) for i in range(60)]
    docs.append((W0 + 15 * MIN, _auth("192.0.2.8", "g", "success")))
    result = _run(_client(docs), hp.SequencePrimitive(["source.ip"], FAIL, OK, within_ms=30 * MIN), SCOPE)
    assert [c.key for c in result.candidates] == [{"source.ip": "192.0.2.8"}]
    assert result.basis == "at_least" and any("50" in n for n in result.notes)


# --------------------------------------------------------------------------- #
# first_seen
# --------------------------------------------------------------------------- #
def test_first_seen_folds_networks_reads_exact_pairs_and_states_a_short_history() -> None:
    docs = []
    for day in range(1, 6):   # history: 5 days only (asked 14)
        docs.append((W0 - day * DAY + 3_600_000, _auth("10.0.0.5", "alice", "success")))
        docs.append((W0 - day * DAY + 3_600_000, _auth("2001:db8::1", "bob", "success")))
        docs.append((W0 - day * DAY + 3_600_000, _auth("10.0.1.7", "carol", "success")))
    docs += [(W0 + 1 * 3_600_000, _auth("10.0.0.9", "alice", "success")),        # same /24: not new
             (W0 + 2 * 3_600_000, _auth("10.0.1.9", "alice", "success")),        # new /24 for alice
             (W0 + 3 * 3_600_000, _auth("2001:db8::ffff", "bob", "success")),    # same /64: not new
             (W0 + 4 * 3_600_000, _auth("2001:db8:0:1::1", "bob", "success"))]   # new /64
    sent: list[tuple[str, dict[str, Any]]] = []
    fs = hp.FirstSeen(["user.name", "source.ip"], pair_range="network", history_days=14)
    result = _run(_client(docs), fs, SCOPE, sent)
    keys = sorted((c.key["user.name"], c.key["source.ip"]) for c in result.candidates)
    assert keys == [("alice", "10.0.1.0/24"), ("bob", "2001:db8:0:1::/64")]
    assert "History: 5 days (the source keeps no older events)" in result.notes
    assert [p for p, _b in sent] == ["window", "history", "prevalence"]
    history = sent[1][1]
    assert history["query"]["bool"]["filter"][0]["range"]["@timestamp"] == {
        "gte": W0 - 14 * DAY, "lt": W0, "format": "epoch_millis"}
    pairs = history["aggs"]["pairs"]["filters"]["filters"]
    assert {"bool": {"filter": [{"term": {"user.name": "alice"}}, {"term": {"source.ip": "10.0.1.0/24"}}]}} \
        in pairs.values()
    assert history["aggs"]["earliest"] == {"min": {"field": "@timestamp"}}
    prevalence = sent[2][1]["aggs"]["seconds"]
    assert prevalence["aggs"]["firsts"]["cardinality"]["field"] == "user.name"
    # carol used 10.0.1.0/24 before: the new pair for alice has a prevalence of 1.
    alice = next(c for c in result.candidates if c.key["user.name"] == "alice")
    assert alice.detail["prevalence"] == 1


def _keyword_ip_client(ip_type: str) -> InMemoryESClient:
    docs = [(W0 - d * DAY, _auth("10.9.9.7", "alice", "success")) for d in range(1, 10)]
    docs.append((W0 + MIN, _auth("10.9.9.5", "alice", "success")))
    client = _client(docs)
    client.set_log_field_types("logs-a", {"source.ip": ip_type, "user.name": "keyword"})
    return client


def test_first_seen_folds_an_address_only_on_a_field_mapped_as_ip() -> None:
    """Review HUNT1-R8: a CIDR ``term`` is a range only on an ``ip`` field; on a ``keyword``
    field Elasticsearch matches its literal text, so every window pair would read new. A
    pair field typed otherwise compares exact values, said in a note."""
    on_ip = _run(_keyword_ip_client("ip"), hp.FirstSeen(
        ["user.name", "source.ip"], pair_range="network", field_types={"source.ip": "ip", "user.name": "keyword"}),
        SCOPE)
    assert on_ip.candidates == []   # 10.9.9.5 is in the /24 alice used before
    sent: list[tuple[str, dict[str, Any]]] = []
    on_keyword = _run(_keyword_ip_client("keyword"), hp.FirstSeen(
        ["user.name", "source.ip"], pair_range="network",
        field_types={"source.ip": "keyword", "user.name": "keyword"}), SCOPE, sent)
    assert [(c.key, c.note) for c in on_keyword.candidates] == [({"user.name": "alice", "source.ip": "10.9.9.5"}, None)]
    assert hp.NOT_IP_TYPED_NOTE.format(fields="source.ip") in on_keyword.notes
    history = sent[1][1]["aggs"]["pairs"]["filters"]["filters"]
    assert all("/" not in json.dumps(f) for f in history.values())
    # Unknown types (no capabilities): the address field's name decides, as in ECS.
    assert hp.FirstSeen(["user.name", "source.ip"], pair_range="network").folds("source.ip")
    assert not hp.FirstSeen(["user.name", "source.ip"], pair_range="exact", field_types={"source.ip": "ip"}).folds(
        "source.ip")
    assert hp.FirstSeen(["user.name", "client.address"], pair_range="network",
                        field_types={"client.address": "ip"}).folds("client.address")


def test_the_strict_fake_refuses_a_cidr_term_on_a_field_not_mapped_as_ip() -> None:
    from app.es.fake import UnsupportedFakeQuery

    body = {"size": 0, "query": {"bool": {"filter": [{"term": {"source.ip": "10.9.9.0/24"}}]}}}
    keyword = _keyword_ip_client("keyword")
    with pytest.raises(UnsupportedFakeQuery):
        asyncio.run(keyword.search_logs("logs-*", body))
    assert keyword.refusals == ["query.bool.filter[0].term.source.ip"]
    nested = {"size": 0, "query": {"match_all": {}},
              "aggs": {"p": {"filters": {"filters": {"a": {"terms": {"source.ip": ["10.9.9.0/24"]}}}}}}}
    with pytest.raises(UnsupportedFakeQuery):
        asyncio.run(_keyword_ip_client("keyword").search_logs("logs-*", nested))
    on_ip = _keyword_ip_client("ip")
    assert asyncio.run(on_ip.search_logs("logs-*", body))["hits"]["total"]["value"] == 10
    assert on_ip.refusals == []
    # An address (not a range) on a keyword field is ordinary text equality, never refused.
    exact = {"size": 0, "query": {"bool": {"filter": [{"term": {"source.ip": "10.9.9.5"}}]}}}
    assert asyncio.run(_keyword_ip_client("keyword").search_logs("logs-*", exact))["hits"]["total"]["value"] == 1


def test_network_of_folds_v4_and_v6() -> None:
    assert hp.network_of("10.1.2.3") == "10.1.2.0/24"
    assert hp.network_of("2001:db8:1:2:3::9") == "2001:db8:1:2::/64"
    assert hp.network_of("not-an-ip") is None


# --------------------------------------------------------------------------- #
# rare
# --------------------------------------------------------------------------- #
def test_rare_reads_the_history_with_terms_include() -> None:
    docs = []
    for day in range(1, 15):
        for host in ("h1", "h2", "h3"):
            docs.append((W0 - day * DAY + 3_600_000, {"process": {"name": "svchost.exe"}, "host": {"name": host}}))
    docs += [(W0 + 3_600_000, {"process": {"name": h}, "host": {"name": "h1"}}) for h in ("svchost.exe", "evil.exe")]
    docs += [(W0 + 7_200_000, {"process": {"name": "svchost.exe"}, "host": {"name": h}}) for h in ("h2", "h3")]
    sent: list[tuple[str, dict[str, Any]]] = []
    result = _run(_client(docs), hp.Rare("process.name", max_hosts=2), SCOPE, sent)
    assert [c.key for c in result.candidates] == [{"process.name": "evil.exe"}]
    assert result.candidates[0].detail["hosts"] == 1
    history = next(b for p, b in sent if p == "history")
    terms = history["aggs"]["values"]["terms"]
    assert terms["field"] == "process.name" and terms["include"] == ["evil.exe"]


# --------------------------------------------------------------------------- #
# sample
# --------------------------------------------------------------------------- #
def test_allocation_and_largest_remainder() -> None:
    assert hp.largest_remainder(10, {"a": 1, "b": 1, "c": 1}) == {"a": 4, "b": 3, "c": 3}
    strata = [hp.Stratum("f", "d1", "o", 10_000), hp.Stratum("f", "d2", "o", 100), hp.Stratum("f", "d3", "o", 2)]
    assert hp.allocate(strata, 30, per_stratum=20) == 30
    assert [s.allocated for s in strata][2] == 2 and all(s.allocated <= 20 for s in strata)


def test_the_draw_uses_random_score_on_seq_no_with_boost_mode_replace() -> None:
    docs = [(W0 + i * MIN, {"event": {"dataset": ["auth", "web"][i % 2], "outcome": "success"}}) for i in range(200)]
    sent: list[tuple[str, dict[str, Any]]] = []
    result = _run(_client(docs), hp.Sample(20, 99), SCOPE, sent)
    assert len(result.rows) == 20
    draw = next(b for p, b in sent if p == "draw")
    fs = draw["query"]["function_score"]
    assert fs["boost_mode"] == "replace" and fs["functions"] == [{"random_score": {"seed": 99, "field": "_seq_no"}}]
    hits = draw["aggs"]["strata"]["aggs"]["hits"]["top_hits"]
    assert hits["sort"] == [{"_score": "desc"}]
    # Same seed, same draw; another seed, another draw.
    again = _run(_client(docs), hp.Sample(20, 99), SCOPE)
    other = _run(_client(docs), hp.Sample(20, 100), SCOPE)
    ids = [r["id"] for r in result.rows]
    assert ids == [r["id"] for r in again.rows] and ids != [r["id"] for r in other.rows]


def test_a_stratum_over_a_million_draws_inside_random_sampler() -> None:
    def answer(request: hp.HuntRequest) -> hp.Reply:
        if request.phase == "window":
            return hp.Reply.of({"aggregations": {"strata": {"buckets": [
                {"key": {"index": "logs-a", "dataset": "auth", "outcome": "success"}, "doc_count": 2_000_000}]}}})
        assert request.phase == "draw"
        sampler = request.body["aggs"]["sampled"]["random_sampler"]
        assert sampler == {"probability": 0.05, "seed": 7}
        return hp.Reply.of({"aggregations": {"sampled": {"strata": {"buckets": []}}}})

    result = hp.run_plan(hp.Sample(10, 7), SCOPE, answer)
    assert any("estimates" in n for n in result.notes)


# --------------------------------------------------------------------------- #
# sweep, rarity_history, hour_of_week
# --------------------------------------------------------------------------- #
def test_sweep_and_rarity_history_bodies() -> None:
    docs = [(W0 + MIN, {"source": {"ip": "192.0.2.50"}, "process": {"name": "a.exe"}})]
    sweep = hp.Sweep([hp.SweepValue("ip:192.0.2.50", {"term": {"source.ip": "192.0.2.50"}})])
    sent: list[tuple[str, dict[str, Any]]] = []
    result = _run(_client(docs), sweep, SCOPE, sent)
    values = sent[0][1]["aggs"]["values"]
    assert values["filters"]["filters"]["v0"] == {"term": {"source.ip": "192.0.2.50"}}
    newest = values["aggs"]["newest"]["top_hits"]
    assert newest["size"] == 3 and newest["sort"] == [{"@timestamp": "desc"}]
    assert result.candidates and result.candidates[0].count == 1
    rh = hp.RarityHistory({"process.name": ["a.exe", "b.exe"]})
    body = rh.history_body(SCOPE)
    assert body["aggs"]["f0"]["terms"] == {"field": "process.name", "include": ["a.exe", "b.exe"], "size": 2}
    _run(_client(docs), hp.RarityHistory({"process.name": ["a.exe"]}), SCOPE)


def test_hour_of_week_reads_local_hours_in_a_half_hour_zone() -> None:
    assert hp.HourOfWeek.bucket_bound(20) == 6_720
    zone, _name = zone_for("+05:30")
    # 2026-12-14 18:45 UTC is Tuesday 00:15 on 15 December in +05:30.
    assert hp.local_hour_of_week(W0 + 18 * 3_600_000 + 45 * MIN, zone) == (1, 0, "2026-12-15")
    docs = [(W0 + 18 * 3_600_000 + 45 * MIN, _auth("192.0.2.60", "h", "success")),
            (W0 + 3 * 3_600_000, _auth("192.0.2.60", "h", "failure"))]   # a failure is never "busy"
    sent: list[tuple[str, dict[str, Any]]] = []
    how = hp.HourOfWeek([("source.ip", "192.0.2.60")], zone="+05:30")
    result = _run(_client(docs), how, SCOPE, sent)
    hist = sent[0][1]["aggs"]["entities"]["aggs"]["hours"]["date_histogram"]
    assert hist == {"field": "@timestamp", "calendar_interval": "1h", "time_zone": "+05:30", "min_doc_count": 1}
    entity = result.extra["entities"][0]
    assert entity["hours"] == {"1:0": {"2026-12-15": 1}}
    assert result.extra["buckets"] == 1 <= hp.HourOfWeek.bucket_bound(1)


# --------------------------------------------------------------------------- #
# Request budgets (property): answers that always fill the page.
# --------------------------------------------------------------------------- #
def _full_page(request: hp.HuntRequest) -> hp.Reply:
    body = json.dumps(request.body)
    aggs: dict[str, Any] = {}
    for name in ("keys", "strata"):
        if f'"{name}": {{"composite"' in body:
            sources = [list(s)[0] for s in (request.body["aggs"][name]["composite"]["sources"])]
            buckets = [{"key": {s: f"v{i}" for s in sources}, "doc_count": 1, "distinct": {"value": 5}}
                       for i in range(hp.COMPOSITE_PAGE)]
            aggs[name] = {"after_key": buckets[-1]["key"], "buckets": buckets}
    return hp.Reply.of({"aggregations": aggs, "hits": {"total": {"value": 10**7, "relation": "gte"}}})


@pytest.mark.parametrize("seed", range(12))
def test_no_read_sends_more_than_its_budget_or_twelve_requests(seed: int) -> None:
    rng = random.Random(seed)
    makers = [
        lambda: hp.Distinct(rng.sample(["source.ip", "user.name"], rng.randint(1, 2)), "host.name"),
        lambda: hp.SequencePrimitive(rng.sample(["source.ip", "user.name"], rng.randint(1, 2)), FAIL, OK,
                                     within_ms=rng.randint(1, 120) * MIN, min_first=rng.randint(1, 5)),
        lambda: hp.FirstSeen(["user.name", "source.ip"], pair_range=rng.choice(["exact", "network"])),
        lambda: hp.Rare("process.name", max_hosts=rng.randint(1, 5)),
        lambda: hp.Sample(rng.randint(1, 100), rng.randint(0, 10**6)),
        lambda: hp.Sweep([hp.SweepValue(f"ip:{i}", {"term": {"source.ip": f"192.0.2.{i}"}})
                          for i in range(rng.randint(1, 200))]),
        lambda: hp.RarityHistory({"process.name": [f"p{i}" for i in range(rng.randint(1, 50))]}),
        lambda: hp.HourOfWeek([("source.ip", f"192.0.2.{i}") for i in range(rng.randint(1, 30))]),
    ]
    for make in makers:
        primitive = make()
        result = hp.run_plan(primitive, SCOPE, _full_page)
        assert result.requests <= min(hp.MAX_REQUESTS_PER_READ, hp.BUDGETS[primitive.name]), primitive.name
        assert hp.BUDGETS[primitive.name] <= hp.MAX_REQUESTS_PER_READ


# --------------------------------------------------------------------------- #
# The read driver on the review path (9.1 item 16; review HUNT1-R7): one permit
# and one pre-send row per read, before its first request
# --------------------------------------------------------------------------- #
@pytest.fixture()
def review_conn(monkeypatch):
    from app.connectors.elastic import ElasticConnector
    from app.engine import source_read_limiter as srl

    srl.LIMITER.reset()
    docs = [(W0 + i * MIN, _auth("192.0.2.9", f"u{i}", "failure")) for i in range(5)]
    docs.append((W0 + 6 * MIN, _auth("192.0.2.9", "u1", "success")))
    client = _client(docs)
    sent: list[dict[str, Any]] = []
    original = client.search_logs

    async def spy(index: str, body: dict[str, Any]) -> Any:
        sent.append(body)
        return await original(index, body)

    monkeypatch.setattr(client, "search_logs", spy)
    yield ElasticConnector(client, config={"data_view_pattern": "logs-*"}, connector_id="s1"), client, sent
    srl.LIMITER.reset()


def _review_opts(before_send: Any, **record: Any) -> Any:
    import time

    from app.constants import READ_CLASS_REVIEW
    from app.engine.hunt_reader import ReadOptions

    return ReadOptions(read_class=READ_CLASS_REVIEW, deadline=time.monotonic() + 20, reserve_s=1.0,
                       before_send=before_send, record=record or {"slot": "slot2"})


async def test_a_review_read_takes_one_permit_and_writes_one_row_before_its_first_request(review_conn) -> None:
    from app.constants import READ_CLASS_REVIEW
    from app.engine import source_read_limiter as srl
    from app.engine.hunt_reader import read_native

    conn, client, sent = review_conn
    calls: list[dict[str, Any]] = []

    async def before_send(source_id: str, record: dict[str, Any], query: Any, language: Any) -> None:
        # The callback sees the read's record complete, before anything was sent.
        calls.append({"source_id": source_id, "sent_before": len(sent), **{k: record.get(k) for k in (
            "slot", "primitive", "phases", "request_budget", "first_body")}})

    seq = hp.SequencePrimitive(["source.ip"], FAIL, OK, within_ms=30 * MIN)
    out = await read_native(conn, "logs-*", seq, SCOPE, source_id="s1", opts=_review_opts(before_send))
    assert out.status == "ok" and out.requests == 2 and len(sent) == 2 and len(out.result.candidates) == 1
    (call,) = calls
    assert call["sent_before"] == 0 and call["source_id"] == "s1"
    assert (call["slot"], call["primitive"], call["phases"], call["request_budget"]) == (
        "slot2", "sequence", list(seq.phases), hp.BUDGETS["sequence"])
    assert call["first_body"] and '"timeout"' in call["first_body"]
    assert out.record.get("slot") == "slot2" and out.first_body is not None
    granted = srl.LIMITER.counters("s1")["granted"]
    assert granted[READ_CLASS_REVIEW] == 1 and client.refusals == []


async def test_a_review_read_whose_row_cannot_be_written_sends_nothing(review_conn) -> None:
    from app.connectors.base import AuditWriteFailed
    from app.engine.hunt_reader import AUDIT_SENTENCE, read_native

    conn, _client, sent = review_conn

    async def fails(*_args: Any) -> None:
        raise AuditWriteFailed(AuditWriteFailed.sentence)

    out = await read_native(conn, "logs-*", hp.Distinct(["source.ip"], "user.name"), SCOPE, source_id="s1",
                            opts=_review_opts(fails))
    assert (out.status, out.reason, out.requests) == ("audit_failed", AUDIT_SENTENCE, 0)
    assert sent == [] and out.request_hashes == []


async def test_a_review_read_refused_a_permit_sends_nothing(review_conn, monkeypatch) -> None:
    from app.engine import source_read_limiter as srl
    from app.engine.hunt_reader import BUSY_SENTENCE, read_native

    conn, _client, sent = review_conn
    calls: list[Any] = []

    async def refuse(*_args: Any, **_kw: Any) -> float:
        raise srl.SourceBusy(srl.SourceBusy.sentence)

    async def before_send(*args: Any) -> None:
        calls.append(args)

    monkeypatch.setattr(srl.LIMITER, "acquire", refuse)
    out = await read_native(conn, "logs-*", hp.Distinct(["source.ip"], "user.name"), SCOPE, source_id="s1",
                            opts=_review_opts(before_send))
    assert (out.status, out.reason, out.requests) == ("busy", BUSY_SENTENCE, 0)
    assert sent == [] and calls == []

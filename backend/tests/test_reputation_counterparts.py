"""Round 19 EVR (C17): the reputation signal reads the enrichment cache only.

At most 20 public counterpart addresses per cluster (source, destination, related), private ones
skipped, a per-tick read allowance, sentences with counts only, and the ``enrich:<ip>`` key the
enrichment tool writes. Offline: an in-memory cache stub, no provider call."""

from __future__ import annotations

import pytest

from app.constants import EntityType
from app.engine.correlation import cluster_from_events
from app.engine.events_routing import (
    EventRoutingContext,
    counterpart_addresses,
    route_decision,
)
from app.engine.risk import compute_routing_risk
from tests._evr_helpers import events, routing_prefs


class _Cache:
    def __init__(self, data: dict) -> None:
        self.data = dict(data)
        self.reads: list[str] = []

    async def get_json(self, key: str):
        self.reads.append(key)
        return self.data.get(key)

    async def set_json(self, key: str, value, ttl=None) -> None:
        self.data[key] = value


def _cluster_with_counterparts(n_public: int, *, private: int = 3):
    evs = events("10.1.1.1", max(3, n_public + private))
    for i, ev in enumerate(evs):
        if i < n_public:
            ev.source = {"destination": {"ip": f"8.{i // 250}.{i % 250}.9"}, "related": {"ip": ["10.9.9.9"]}}
        else:
            ev.source = {"source": {"ip": f"192.168.0.{i}"}}
    return cluster_from_events(EntityType.IP, "10.1.1.1", evs)


def test_at_most_twenty_public_counterparts_private_skipped() -> None:
    cluster = _cluster_with_counterparts(30)
    addrs = counterpart_addresses(cluster)
    assert len(addrs) == 20
    assert all(not a.startswith(("10.", "192.168.")) for a in addrs)
    assert len(set(addrs)) == 20


@pytest.mark.asyncio
async def test_the_cache_is_read_under_its_enrichment_key_and_bounded_per_tick() -> None:
    prefs = routing_prefs(enrichment=True)
    cache = _Cache({"enrich:8.0.3.9": {"reputation_score": 80}})
    ctx = EventRoutingContext(cache=cache, reads_per_tick=25)
    cluster = _cluster_with_counterparts(30)
    reading = (await ctx.readings(cluster, prefs)).reputation
    assert reading.state == "read" and reading.addresses == 20 and reading.over == 1 and reading.cached == 1
    assert len(cache.reads) == 20 and all(k.startswith("enrich:") for k in cache.reads)
    # The allowance left (5) is spent on the next cluster, then the reading says so.
    cache.data.clear()
    second = (await ctx.readings(_cluster_with_counterparts(30), prefs)).reputation
    assert second.state == "limit"
    ctx.new_tick()
    third = (await ctx.readings(_cluster_with_counterparts(30), prefs)).reputation
    assert third.state == "read"


@pytest.mark.asyncio
async def test_sentences_carry_counts_only() -> None:
    prefs = routing_prefs(enrichment=True)
    cache = _Cache({"enrich:8.0.3.9": {"reputation_score": 80}})
    ctx = EventRoutingContext(cache=cache)
    cluster = _cluster_with_counterparts(5)
    readings = await ctx.readings(cluster, prefs)
    score = compute_routing_risk(cluster, prefs, reputation=None).total
    decision = route_decision(cluster, prefs, routing_score=score, readings=readings)
    sentence = decision.signals[3].sentence
    assert decision.forward and sentence == (
        "1 of 5 public addresses in these events have a cached reputation of 50 or more")
    assert "8.0" not in sentence


@pytest.mark.asyncio
async def test_off_unavailable_and_no_address_states() -> None:
    off = await EventRoutingContext(cache=_Cache({})).readings(_cluster_with_counterparts(2), routing_prefs())
    assert off.reputation.state == "enrichment_off"
    no_cache = await EventRoutingContext(cache=None).readings(_cluster_with_counterparts(2),
                                                              routing_prefs(enrichment=True))
    assert no_cache.reputation.state == "unavailable"

    class _Broken(_Cache):
        async def get_json(self, key):
            raise RuntimeError("redis down")

    broken = await EventRoutingContext(cache=_Broken({})).readings(_cluster_with_counterparts(2),
                                                                   routing_prefs(enrichment=True))
    assert broken.reputation.state == "unavailable"
    private_only = await EventRoutingContext(cache=_Cache({})).readings(
        _cluster_with_counterparts(0), routing_prefs(enrichment=True))
    assert private_only.reputation.addresses == 0


@pytest.mark.asyncio
async def test_the_key_round_trips_through_the_enrichment_tool() -> None:
    """The key the signal reads is the one ``EnrichTool.enrich_ip`` reads and writes: a value the
    signal would count is the cached answer the tool returns, with no provider asked."""
    from app.config import Secrets
    from app.tools.enrich import EnrichTool

    prefs = routing_prefs(enrichment=True)
    cache = _Cache({"enrich:8.8.8.8": {"ip": "8.8.8.8", "reputation_score": 90, "is_malicious": True}})
    result = await EnrichTool(Secrets(), prefs, cache).enrich_ip("8.8.8.8")
    assert result.cached is True and result.reputation_score == 90
    cluster = cluster_from_events(EntityType.IP, "8.8.8.8", events("8.8.8.8", 3))
    reading = (await EventRoutingContext(cache=cache).readings(cluster, prefs)).reputation
    assert reading.over == 1 and reading.entity_score == 90.0

"""Round 19 EVT: field statistics and value suggestions (EVT SPEC 4.5, 4.7).

Presence and top values exact on the in-memory client, ``.keyword`` resolution, the ring
basis, two requests (presence first, top values second), the ``random_sampler`` body built
only when the first request's total is over 1,000,000 on Elasticsearch (never OpenSearch
or Wazuh), a canned sampler answer parsed into ``basis: "sample"``, a canned 400 retried
exactly once; ``/values`` finds a rare value outside the top 50 through the prefix
pre-filter."""

from __future__ import annotations

from typing import Any

from app.engine import log_explore as lx
from tests.explore_support import (
    BASE_MS,
    Recording,
    StatusError,
    doc,
    native_target,
    ring_event,
    ring_target,
    run,
)

FRM, TO = BASE_MS - 3_600_000, BASE_MS + 3_600_000


def _client() -> Recording:
    client = Recording()
    users = ["alice"] * 5 + ["bob"] * 3 + ["carol"]
    for i, user in enumerate(users):
        client.add_log("a-1", doc(BASE_MS + i * 1000, user={"name": user}, host={"name": f"h{i % 2}"}), doc_id=f"d{i}")
    client.add_log("a-1", doc(BASE_MS + 99_000), doc_id="bare")
    return client


async def test_presence_and_top_values_are_exact() -> None:
    client = _client()
    result = await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.field_stats(
        req, paths=["host.name", "nope.field"], top=["user.name"]))
    fields = {f["path"]: f for f in result["fields"]}
    assert result["total"] == {"count": 10, "relation": "eq"}
    assert fields["host.name"]["present"] == 9 and fields["host.name"]["top"] == []
    assert fields["nope.field"]["present"] == 0
    user = fields["user.name"]
    assert user["present"] == 9 and user["top"] == [{"value": "alice", "count": 5}, {"value": "bob", "count": 3},
                                                    {"value": "carol", "count": 1}]
    assert user["distinct"] == 3 and user["basis"] == "exact" and user["family"] == "keyword"
    assert user["sources"] == ["a"]
    searches = [b for b in client.bodies if "aggs" in b]
    assert "present" in searches[0]["aggs"] and "v0" in searches[1]["aggs"]


async def test_keyword_resolution_on_a_text_field() -> None:
    client = _client()
    client.set_log_field_types("a-1", {"user.name": "text", "user.name.keyword": "keyword"})
    for i in range(3):
        client.add_log("a-1", {**doc(BASE_MS + i), "user": {"name": "dave", "name.keyword": "dave"}},
                       doc_id=f"k{i}")
    await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.field_stats(
        req, paths=[], top=["user.name"]))
    top_body = [b for b in client.bodies if "aggs" in b and "v0" in b["aggs"]][-1]
    assert top_body["aggs"]["v0"] == {"terms": {"field": "user.name.keyword", "size": 5}}


async def test_ring_basis() -> None:
    events = [ring_event(f"e{i}", BASE_MS + i, user="alice" if i < 3 else "bob") for i in range(5)]
    result = await run([ring_target("p", events)], frm=FRM, to=TO, call=lambda req: lx.field_stats(
        req, paths=[], top=["user"]))
    field = result["fields"][0]
    assert field["basis"] == "ring" and field["top"][0] == {"value": "alice", "count": 3}
    assert result["total"] == {"count": 5, "relation": "gte"}


def _big_total(body: dict[str, Any]) -> dict[str, Any] | None:
    if "present" in (body.get("aggs") or {}):
        return {"hits": {"total": {"value": 2_000_000, "relation": "eq"}, "hits": []},
                "aggregations": {"present": {"buckets": {"user.name": {"doc_count": 1_500_000}}}}}
    if "sample" in (body.get("aggs") or {}):
        return {"hits": {"total": {"value": 2_000_000}, "hits": []}, "aggregations": {"sample": {
            "doc_count": 100_123,
            "v0": {"buckets": [{"key": "alice", "doc_count": 70_000}], "sum_other_doc_count": 30_123},
            "d0": {"value": 1_234}}}}
    return None


async def test_the_sampler_runs_only_over_a_million_events_on_elasticsearch() -> None:
    client = _client()
    client.canned = _big_total
    result = await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.field_stats(
        req, paths=[], top=["user.name"]))
    body = [b for b in client.bodies if "sample" in (b.get("aggs") or {})][0]
    sampler = body["aggs"]["sample"]["random_sampler"]
    assert sampler == {"probability": 0.05, "seed": 1919}
    field = result["fields"][0]
    assert field["basis"] == "sample" and field["sample_size"] == 100_123
    assert field["top"] == [{"value": "alice", "count": 70_000}] and field["other_count"] == 30_123
    assert field["distinct"] == 1_234
    for source_type in ("opensearch", "wazuh"):
        other = _client()
        other.canned = _big_total
        await run([native_target("a", other, source_type=source_type)], frm=FRM, to=TO,
                  call=lambda req: lx.field_stats(req, paths=[], top=["user.name"]))
        assert not any("sample" in (b.get("aggs") or {}) for b in other.bodies)


async def test_a_refused_sampler_is_retried_exactly_once_without_it() -> None:
    client = _client()
    client.canned = lambda body: _big_total(body) if "present" in (body.get("aggs") or {}) else None
    client.fail_on = lambda n, body: (StatusError(400, "unknown aggregation [random_sampler]")
                                      if "sample" in (body.get("aggs") or {}) else None)
    result = await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.field_stats(
        req, paths=[], top=["user.name"]))
    tops = [b for b in client.bodies if "v0" in (b.get("aggs") or {}) or "sample" in (b.get("aggs") or {})]
    assert len(tops) == 2 and "sample" in tops[0]["aggs"] and "v0" in tops[1]["aggs"]
    assert result["fields"][0]["basis"] == "exact" and result["fields"][0]["top"][0]["value"] == "alice"
    assert lx.sampler_probability(2_000_000) == 0.05 and lx.sampler_probability(10) == 0.49
    assert lx.sampler_probability(10**12) == 0.0001


async def test_values_find_a_rare_value_outside_the_top_fifty() -> None:
    client = Recording()
    for i in range(60):
        for j in range(3):
            client.add_log("a-1", doc(BASE_MS + i * 10 + j, user={"name": f"common{i:02d}"}), doc_id=f"c{i}-{j}")
    client.add_log("a-1", doc(BASE_MS + 5, user={"name": "Zed.Rare"}), doc_id="rare")
    result = await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.values(
        req, field_name="user.name", prefix="zed"))
    assert result["values"] == [{"value": "Zed.Rare", "count": 1}] and result["basis"] == "exact"
    body = [b for b in client.bodies if "v" in (b.get("aggs") or {})][-1]
    assert {"wildcard": {"user.name": {"value": "zed*", "case_insensitive": True}}} in body["query"]["bool"]["filter"]
    assert body["aggs"]["v"] == {"terms": {"field": "user.name", "size": 50}}
    plain = await run([native_target("a", client)], frm=FRM, to=TO, call=lambda req: lx.values(
        req, field_name="user.name", prefix=""))
    assert len(plain["values"]) == 10


def test_fixed_values() -> None:
    targets = [lx.ExploreTarget("demo-elastic", "Elasticsearch (ECS logs)", "native")]
    assert lx.fixed_values("@level", targets, {}, "h") == [{"value": "high", "count": 0}]
    assert [v["value"] for v in lx.fixed_values("@role", targets, {}, "")] == ["events", "alerts"]
    assert [v["value"] for v in lx.fixed_values("@source", targets, {}, "elastic")] == ["Elasticsearch (ECS logs)"]
    assert [v["value"] for v in lx.fixed_values("@feed", targets, {"x": ["ecs-alerts", "ecs-logs"]}, "")] == [
        "ecs-alerts", "ecs-logs"]
    assert lx.fixed_values("@rule", targets, {}, "") is None


async def test_the_basis_comes_from_the_sources_that_hold_the_field() -> None:
    client = _client()
    events = [ring_event("r1", BASE_MS, other="x")]
    result = await run([native_target("a", client, order=0), ring_target("p", events, order=1)], frm=FRM, to=TO,
                       call=lambda req: lx.field_stats(req, paths=[], top=["user.name"]))
    field = result["fields"][0]
    assert field["basis"] == "exact" and field["sources"] == ["a"]
    values = await run([native_target("a", client, order=0), ring_target("p", events, order=1)], frm=FRM, to=TO,
                       call=lambda req: lx.values(req, field_name="user.name", prefix=""))
    assert values["basis"] == "exact"


async def test_the_catalog_lists_a_wazuh_style_sources_mapped_fields_as_common() -> None:
    import contextlib

    from tests.explore_support import state

    client = Recording()
    client.add_log("wazuh-alerts-1", {"@timestamp": "2026-12-12T09:30:00Z", "data": {"srcip": "10.0.0.9",
                                                                                     "srcuser": "root"},
                                      "agent": {"name": "web-01"}, "rule": {"description": "sshd"}},
                   doc_id="w1")
    target = native_target("wazuh", client, config={"data_view_pattern": "wazuh-alerts-*", "field_mappings_extra": {
        "source_ip_field": "data.srcip", "user_field": "data.srcuser", "host_field": "agent.name",
        "rule_name_field": "rule.description"}})
    async with contextlib.AsyncExitStack() as stack:
        result = await lx.catalog(state(), stack, timeout_s=5, targets=[target])
    assert {"data.srcip", "data.srcuser", "agent.name", "rule.description"} <= set(result["common"])
    assert "source.ip" not in result["common"]
    assert {f["path"] for f in result["fields"]} >= {"data.srcip", "agent.name", "@timestamp"}
    assert any(v["name"] == "@ip" for v in result["virtual"]) and result["truncated"] is False

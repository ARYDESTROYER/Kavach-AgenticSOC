"""Round 19 SRC (sources SPEC 4.2): the in-memory client answers the source checks.

Identity (both flavours), privileges in the real ``_has_privileges`` shape, unknown
privilege names, index resolution (closed, hidden, data streams, aliases), settings,
``terms`` on ``_index`` with sub-aggregations, ``include_unmapped`` and
``log_date_fields``; and the defaults leave every existing answer unchanged.
"""

from __future__ import annotations

import pytest

from app.es.fake import FakeHTTPError, InMemoryESClient


@pytest.fixture
def es() -> InMemoryESClient:
    c = InMemoryESClient()
    c.add_log("logs-a-2026.12.01", {"@timestamp": "2026-12-01T10:00:00Z", "host": {"name": "h1"}})
    c.add_log("logs-a-2026.12.02", {"@timestamp": "2026-12-02T10:00:00Z", "host": {"name": "h2"},
                                    "event": {"kind": "alert"}})
    c.add_log("logs-b", {"@timestamp": "not a date"})
    c.add_log(".hidden-logs", {"@timestamp": "2026-12-02T11:00:00Z"})
    c.add_log(".ds-logs-net-2026.12.02-000001", {"@timestamp": "2026-12-02T12:00:00Z"})
    return c


async def test_identity_elasticsearch_and_opensearch(es: InMemoryESClient) -> None:
    ident = await es.authenticate_logs()
    assert ident["api_key"]["name"] == "agentic-soc-read" and ident["username"] == "agentic-soc-reader"
    with pytest.raises(FakeHTTPError) as info:
        await es.authinfo_logs()
    assert info.value.status_code == 404
    es.log_flavour = "opensearch"
    with pytest.raises(FakeHTTPError) as info2:
        await es.authenticate_logs()
    assert info2.value.status_code == 404 and info2.value.meta.status == 404
    assert (await es.authinfo_logs())["user_name"] == "agentic-soc-reader"


async def test_info_needs_monitor(es: InMemoryESClient) -> None:
    with pytest.raises(FakeHTTPError) as info:
        await es.info_logs()
    assert info.value.status_code == 403
    es.log_cluster_monitor = True
    assert (await es.info_logs())["version"]["number"] == "8.19.12"


async def test_privileges_shape_and_unknown_names(es: InMemoryESClient) -> None:
    resp = await es.has_privileges_logs(
        ["monitor", "manage"], [{"names": ["logs-*"], "privileges": ["read", "view_index_metadata", "write"]}])
    assert resp["index"]["logs-*"] == {"read": True, "view_index_metadata": True, "write": False}
    assert resp["cluster"] == {"monitor": False, "manage": False}
    assert resp["has_all_requested"] is False
    es.log_privileges = {"cluster": {"monitor"}, "index": {"all"}}
    resp2 = await es.has_privileges_logs(["monitor"], [{"names": ["logs-*"], "privileges": ["delete"]}])
    assert resp2["index"]["logs-*"]["delete"] is True and resp2["cluster"]["monitor"] is True
    es.log_unknown_privileges = {"manage_data_stream_lifecycle"}
    with pytest.raises(FakeHTTPError, match=r"unknown index privilege \[manage_data_stream_lifecycle\]"):
        await es.has_privileges_logs([], [{"names": ["x"], "privileges": ["manage_data_stream_lifecycle"]}])


async def test_resolve_index_states(es: InMemoryESClient) -> None:
    es.closed_log_indices = {"logs-a-2026.12.01"}
    resp = await es.resolve_index_logs("*")
    by_name = {row["name"]: row for row in resp["indices"]}
    assert by_name["logs-a-2026.12.01"]["attributes"] == ["closed"]
    assert by_name["logs-b"]["attributes"] == ["open"]
    assert "hidden" in by_name[".hidden-logs"]["attributes"]
    assert by_name[".ds-logs-net-2026.12.02-000001"]["data_stream"] == "logs-net"
    assert resp["data_streams"][0]["timestamp_field"] == "@timestamp"
    # A search does not read the closed index.
    hits = await es.search_logs("logs-a-*", {"size": 10})
    assert {h["_index"] for h in hits["hits"]["hits"]} == {"logs-a-2026.12.02"}


async def test_settings_answer(es: InMemoryESClient) -> None:
    es.log_settings = {"logs-b": {"index.max_result_window": 50000}}
    resp = await es.index_settings_logs("logs-*", ["index.max_result_window"])
    assert resp["logs-b"]["settings"] == {"index.max_result_window": 50000}
    assert resp["logs-a-2026.12.02"]["defaults"] == {"index.max_result_window": 10000}


async def test_index_terms_with_sub_aggregations(es: InMemoryESClient) -> None:
    resp = await es.search_logs("logs-*", {"size": 0, "aggs": {
        "idx": {"terms": {"field": "_index", "size": 10},
                "aggs": {"newest": {"max": {"field": "@timestamp"}}}},
        "f": {"filters": {"filters": {"a": {"term": {"_index": "logs-b"}}}}}}})
    buckets = {b["key"]: b for b in resp["aggregations"]["idx"]["buckets"]}
    assert set(buckets) == {"logs-a-2026.12.01", "logs-a-2026.12.02", "logs-b"}
    assert buckets["logs-a-2026.12.02"]["newest"]["value"] is not None
    assert buckets["logs-b"]["newest"]["value"] is None
    assert resp["aggregations"]["f"]["buckets"]["a"]["doc_count"] == 1
    # terms buckets on a normal field also take sub-aggregations.
    resp2 = await es.search_logs("logs-a-*", {"size": 0, "timeout": "3s", "aggs": {
        "hosts": {"terms": {"field": "host.name", "size": 5}, "aggs": {"last": {"max": {"field": "@timestamp"}}}}}})
    assert {b["key"] for b in resp2["aggregations"]["hosts"]["buckets"]} == {"h1", "h2"}
    # Searches and these aggregations read each query once (``fake._matcher``): it answers,
    # and raises, exactly as the per-document interpreter (``fake._matches``) does, malformed
    # clauses included.
    from app.es import fake

    es.add_log("logs-b", {"@timestamp": "2026-12-02T09:00:00Z", "source": {"ip": ["10.0.0.7", "x"]},
                          "user": {"name": ["Root", "b"]}, "n": None, "sev": "high"})
    queries = [
        {}, None, {"match_all": {}}, {"match_none": {}},
        {"term": {"host.name": "h1"}}, {"term": {"_index": "logs-b", "boost": 2}},
        {"term": {"user.name": {"value": "root", "case_insensitive": True}}}, {"term": {"_id": "nope"}},
        {"term": {"source.ip": "10.0.0.0/8"}}, {"terms": {"source.ip": ["10.0.0.7", "1.2.3.4"]}},
        {"terms": {"n": [None]}}, {"terms": {"_index": ["logs-b", "logs-c"]}}, {"exists": {"field": "event.kind"}},
        {"range": {"@timestamp": {"gte": "2026-12-02T00:00:00Z", "lt": "2026-12-03"}}},
        {"range": {"sev": {"gte": "garbage", "lte": "high"}}},
        {"bool": {"filter": [{"exists": {"field": "host.name"}}], "must_not": [{"term": {"host.name": "h2"}}]}},
        {"bool": {"should": [{"term": {"host.name": "h1"}}, {"term": {"host.name": "h2"}}],
                  "minimum_should_match": 2}},
        {"bool": {"must": [{"prefix": {"host.name": "h"}}], "should": [{"ids": {"values": ["x"]}}]}},
        {"bool": {"filter": {"term": {"host.name": "h1"}}}}, {"bool": {"should": [{}], "minimum_should_match": "75%"}},
        {"term": {"a": 1, "b": 2}}, {"range": {"@timestamp": "gte"}}, {"exists": {}}, "term", ["match_all"],
    ]

    def outcome(answer, *args):  # the answer, or the type of what it raised
        try:
            return answer(*args)
        except Exception as exc:  # noqa: BLE001
            return type(exc)

    rows = [(idx, did, src) for idx, docs in es.docs.items() for did, src in docs.items()]
    for query in queries:
        compiled = fake._matcher(query)
        for idx, did, src in rows:
            expected = outcome(fake._matches, query, did, src, idx)
            assert outcome(compiled, did, src, idx) == expected, query

    # A test replaces one of the interpreter's steps (``_matches``, ``_matches_bool``,
    # ``_term_match``, ``_range_match``) to emulate a real cluster: an analysed ``text`` field, an
    # ``_index`` wildcard. While one is replaced, a search and these aggregations read every
    # document through it, nested clauses included.
    from app.utils import dotted_get

    async def hosts(query):
        found = await es.search_logs("logs-a-*", {"size": 10, "query": query, "aggs": {
            "f": {"filter": query}, "fs": {"filters": {"filters": {"q": query}}}}})
        names = sorted(hit["_source"]["host"]["name"] for hit in found["hits"]["hits"])
        assert found["aggregations"]["f"]["doc_count"] == len(names), query
        assert found["aggregations"]["fs"]["buckets"]["q"]["doc_count"] == len(names), query
        return names

    nested = {"bool": {"filter": [{"term": {"host.name": "zzz"}}]}}
    in_bool = {"bool": {"filter": [{"term": {"host.name": "h1"}}]}}
    folded = {"term": {"host.name": "H1"}}
    newer = {"range": {"@timestamp": {"gte": "2026-12-02T00:00:00Z"}}}
    assert not fake._hooks_replaced()
    assert [await hosts(q) for q in (nested, in_bool, folded, newer)] == [[], ["h1"], [], ["h2"]]

    original_matches, original_bool = fake._matches, fake._matches_bool
    original_range = fake._range_match

    def matches(query, doc_id, src, index=""):  # the term on "zzz" matches every document
        if query == {"term": {"host.name": "zzz"}}:
            return True
        return original_matches(query, doc_id, src, index)

    def term_match(src, field, value, *, index="", insensitive=False):  # an analysed field
        return str(dotted_get(src, field)).lower() == str(value).lower()

    cases = [
        ("_matches", matches, nested, ["h1", "h2"]),
        ("_matches_bool", lambda b, *args: not original_bool(b, *args), in_bool, ["h2"]),
        ("_term_match", term_match, folded, ["h1"]),
        ("_range_match", lambda *args: not original_range(*args), newer, ["h1"]),
    ]
    for name, replacement, query, expected in cases:
        with pytest.MonkeyPatch.context() as mp:
            mp.setattr(fake, name, replacement)
            assert fake._hooks_replaced(), name
            assert await hosts(query) == expected, name
    assert not fake._hooks_replaced()
    assert await hosts(nested) == [] and await hosts(newer) == ["h2"]


async def test_field_caps_dates_and_unmapped(es: InMemoryESClient) -> None:
    plain = await es.field_caps_logs("logs-*", ["@timestamp"])
    assert set(plain["fields"]["@timestamp"]) == {"keyword"}  # the default: unchanged
    es.log_date_fields = {"@timestamp"}
    caps = await es.field_caps_logs("logs-*", ["@timestamp", "event.kind"], include_unmapped=True)
    ts = caps["fields"]["@timestamp"]
    assert ts["date"]["indices"] == ["logs-a-2026.12.01", "logs-a-2026.12.02"]
    assert ts["keyword"]["indices"] == ["logs-b"]
    kind = caps["fields"]["event.kind"]
    assert kind["keyword"]["indices"] == ["logs-a-2026.12.02"]
    assert sorted(kind["unmapped"]["indices"]) == ["logs-a-2026.12.01", "logs-b"]
    # A read for named fields walks only their branches (the index list read asks for the time
    # field alone) and answers each of them exactly as the read of every field does: dotted
    # keys, objects in lists, nulls, pinned types and addresses included.
    es.add_log("logs-c", {"a.b": 1, "a": {"b": "x", "c": [1, None, {"d": "1.2.3.4"}]}, "n": None,
                          "source": {"ip": ["10.0.0.1", "not an address"]}, "@timestamp": "2026-12-03T10:00:00Z"})
    es.add_log("logs-c", {"a": [{"b": 2}, {"b": {"e": 3}}], "user": {"name": "x"}})
    es.set_log_field_types("logs-c", {"user.name": ["text", "keyword"]})
    full = await es.field_caps_logs("logs-*", None)
    for fields in (["@timestamp"], ["a.b", "a.c", "a.c.d", "a.b.e", "a"], ["source.ip", "user.name", "n", "nope.x"]):
        narrow = await es.field_caps_logs("logs-*", fields)
        assert narrow["indices"] == full["indices"]
        assert narrow["fields"] == {p: full["fields"][p] for p in fields if p in full["fields"]}


async def test_errors_per_read(es: InMemoryESClient) -> None:
    es.log_errors = {"search": FakeHTTPError(401, "unable to authenticate"),
                     "pit": FakeHTTPError(400, "no pit")}
    with pytest.raises(FakeHTTPError):
        await es.search_logs("logs-*", {"size": 1})
    with pytest.raises(FakeHTTPError):
        await es.open_log_pit("logs-*")

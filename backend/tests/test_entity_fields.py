"""Round 18 LOGQ: the entity filter (``connectors/entity_fields.py``) and its native
compilation on the Elasticsearch family (LOGQ SPEC §2, §3, §4).

CI has no Elasticsearch, and the in-memory fake treats every ``.ip`` field as an IP
field, so the typing rules are proven here on GOLDEN request bodies: an ip-typed field
gets a ``term``, a keyword field a ``term``, a ``text`` field with a ``.keyword`` twin a
``term`` on the twin, a field the data view lacks is dropped, a network only reaches
ip-typed fields, and a value that is not an address never reaches an ``ip`` field."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pytest

from app.config import Preferences
from app.connectors.base import StructuredQuery
from app.connectors.elastic import ElasticConnector, LogFilterQuery, clear_field_caps_cache
from app.connectors.entity_fields import (
    MATCH_NOTHING,
    SKIP_ABSENT,
    SKIP_CIDR,
    SKIP_TYPE,
    EntityField,
    EntityMatch,
    FieldCap,
    entity_clause,
    entity_fields_for,
    event_entity_roles,
    exact_value_clause,
    infer_kind,
    matched_as_text,
    parse_field_caps,
    role_clauses,
    validate_entity,
)
from app.connectors.wazuh import WazuhConnector
from app.es.fake import InMemoryESClient
from app.utils import now_utc, to_millis


@pytest.fixture(autouse=True)
def _fresh_caps_cache():
    clear_field_caps_cache()
    yield
    clear_field_caps_cache()


def _cap(*types: str, aggregatable: bool = True) -> FieldCap:
    return FieldCap(frozenset(types), True, aggregatable)


IP = EntityMatch(kind="ip", value="203.0.113.7")


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("kind, value, expected", [
    (None, "203.0.113.7", ("ip", "203.0.113.7")),
    ("ip", " 2001:DB8::1 ", ("ip", "2001:db8::1")),
    (None, "10.1.2.3/16", ("ip", "10.1.0.0/16")),
    ("ip", "10.1.2.3/32", ("ip", "10.1.2.3")),
    (None, "D41D8CD98F00B204E9800998ECF8427E", ("hash", "d41d8cd98f00b204e9800998ecf8427e")),
    ("domain", "Evil.Example.", ("domain", "evil.example")),
    (None, "https://evil.example/a?b=1", ("url", "https://evil.example/a?b=1")),
    ("user", "CORP\\Alice", ("user", "CORP\\Alice")),
    ("host", "appsrv02", ("host", "appsrv02")),
])
def test_valid_entities_are_normalised(kind, value, expected) -> None:
    match = validate_entity(kind, value)
    assert isinstance(match, EntityMatch), match
    assert (match.kind, match.value) == expected


@pytest.mark.parametrize("kind, value, role, fragment", [
    (None, "alice", "any", "give entity_kind"),
    ("ip", "not-an-ip", "any", "not an IP"),
    ("hash", "abc", "any", "hexadecimal"),
    ("domain", "single", "any", "not a domain"),
    ("user", "a\nb", "any", "one line"),
    ("host", "web01", "source", "applies to an ip, user or domain"),
    ("ip", "203.0.113.7", "sideways", "any, source or destination"),
    ("nope", "x", "any", "entity_kind must be"),
    ("url", "http://a b", "any", "no spaces"),
])
def test_invalid_entities_name_the_accepted_forms(kind, value, role, fragment) -> None:
    error = validate_entity(kind, value, role)
    assert isinstance(error, str) and error.startswith("Invalid input") and fragment in error


def test_only_unambiguous_kinds_are_inferred() -> None:
    assert infer_kind("198.51.100.77") == "ip"
    assert infer_kind("a" * 64) == "hash"
    assert infer_kind("http://x.example") == "url"
    assert infer_kind("evil.example") is None  # a domain and a host name look alike
    assert infer_kind("alice") is None


# --------------------------------------------------------------------------- #
# Fields
# --------------------------------------------------------------------------- #
def test_ip_fields_are_the_ecs_roles_plus_the_mapped_field() -> None:
    prefs = Preferences().model_copy(update={"source_ip_field": "data.srcip"})
    fields = entity_fields_for("ip", prefs=prefs)
    paths = [f.path for f in fields]
    assert paths[:6] == ["source.ip", "destination.ip", "client.ip", "server.ip", "host.ip", "related.ip"]
    assert "data.srcip" in paths
    assert {f.label for f in fields if f.path == "data.srcip"} == {"source"}


def test_a_role_keeps_one_direction() -> None:
    source = [f.path for f in entity_fields_for("ip", role="source")]
    destination = [f.path for f in entity_fields_for("ip", role="destination")]
    assert source == ["source.ip", "client.ip"]
    assert destination == ["destination.ip", "server.ip"]


def test_the_operator_overlay_adds_fields_and_ignores_bad_paths() -> None:
    config = {"entity_fields": {"ip": ["fw.dst", {"field": "fw.src", "role": "source"}, "bad path!", 7]}}
    fields = entity_fields_for("ip", source_config=config)
    by_path = {f.path: f for f in fields}
    assert by_path["fw.dst"].label == "other"
    assert by_path["fw.src"].label == "source" and by_path["fw.src"].direction == "source"
    assert "bad path!" not in by_path


def test_wazuh_names_its_own_role_fields() -> None:
    conn = WazuhConnector(InMemoryESClient())
    fields = conn.entity_fields(conn._effective_prefs(Preferences()), "ip")
    by_path = {f.path: f for f in fields}
    assert by_path["data.dstip"].label == "destination" and by_path["data.dstip"].direction == "destination"
    assert by_path["agent.ip"].label == "host"


# --------------------------------------------------------------------------- #
# Golden clauses (LOGQ SPEC §2.1)
# --------------------------------------------------------------------------- #
def test_golden_ip_typed_fields_get_a_term_and_absent_fields_are_dropped() -> None:
    caps = {"source.ip": _cap("ip"), "destination.ip": _cap("ip"), "related.ip": _cap("ip")}
    built = entity_clause(entity_fields_for("ip"), IP, caps)
    assert built.clause == {"bool": {"should": [
        {"term": {"source.ip": "203.0.113.7"}},
        {"term": {"destination.ip": "203.0.113.7"}},
        {"term": {"related.ip": "203.0.113.7"}},
    ], "minimum_should_match": 1}}
    assert built.kql == ('(source.ip : "203.0.113.7" or destination.ip : "203.0.113.7" '
                         'or related.ip : "203.0.113.7")')
    assert ("client.ip", SKIP_ABSENT) in built.skipped and ("host.ip", SKIP_ABSENT) in built.skipped


def test_golden_keyword_field_gets_a_term() -> None:
    fields = [EntityField("source", "data.srcip", "source")]
    built = entity_clause(fields, IP, {"data.srcip": _cap("keyword")})
    assert built.clause["bool"]["should"] == [{"term": {"data.srcip": "203.0.113.7"}}]


def test_golden_text_with_a_keyword_twin_matches_the_twin() -> None:
    match = EntityMatch(kind="user", value="Alice Smith")
    caps = {"user.name": _cap("text", aggregatable=False), "user.name.keyword": _cap("keyword")}
    built = entity_clause([EntityField("user", "user.name", "source")], match, caps)
    assert built.clause["bool"]["should"] == [{"term": {"user.name.keyword": "Alice Smith"}}]
    assert built.kql == 'user.name.keyword : "Alice Smith"'
    assert built.fields_searched == ["user.name.keyword"]


def test_golden_text_only_is_a_phrase_match() -> None:
    match = EntityMatch(kind="host", value="web-01")
    built = entity_clause([EntityField("host", "host.name")], match, {"host.name": _cap("text")})
    assert built.clause["bool"]["should"] == [{"match_phrase": {"host.name": "web-01"}}]


def test_golden_mixed_keyword_and_text_uses_the_keyword_aware_form() -> None:
    match = EntityMatch(kind="host", value="web-01")
    built = entity_clause([EntityField("host", "host.name")], match, {"host.name": _cap("keyword", "text")})
    assert built.clause["bool"]["should"] == [exact_value_clause("host.name", "web-01")]


def test_golden_a_network_reaches_ip_fields_only() -> None:
    net = validate_entity("ip", "10.1.0.0/16")
    assert isinstance(net, EntityMatch) and net.is_network
    fields = [EntityField("source", "source.ip", "source"), EntityField("source", "data.srcip", "source")]
    built = entity_clause(fields, net, {"source.ip": _cap("ip"), "data.srcip": _cap("keyword")})
    assert built.clause["bool"]["should"] == [{"term": {"source.ip": "10.1.0.0/16"}}]
    assert ("data.srcip", SKIP_CIDR) in built.skipped


def test_golden_a_non_ip_value_never_reaches_an_ip_field() -> None:
    match = EntityMatch(kind="user", value="alice")
    fields = [EntityField("user", "user.name", "source"), EntityField("other", "client.ip")]
    built = entity_clause(fields, match, {"user.name": _cap("keyword"), "client.ip": _cap("ip")})
    assert built.clause["bool"]["should"] == [{"term": {"user.name": "alice"}}]
    assert ("client.ip", SKIP_TYPE) in built.skipped
    # Unknown capabilities: an ``.ip`` path is still never sent a non-IP value.
    untyped = entity_clause(fields, match, None)
    assert untyped.fields_searched == ["user.name"] and ("client.ip", SKIP_TYPE) in untyped.skipped


def test_golden_numeric_fields_are_dropped() -> None:
    match = EntityMatch(kind="host", value="web-01")
    built = entity_clause([EntityField("host", "host.id")], match, {"host.id": _cap("long")})
    assert built.clause == MATCH_NOTHING and built.kql == "not *" and built.matches_nothing


def test_golden_unknown_caps_use_the_keyword_aware_exact_form() -> None:
    built = entity_clause(entity_fields_for("ip")[:2], IP, None)
    assert built.clause["bool"]["should"] == [
        exact_value_clause("source.ip", "203.0.113.7"), exact_value_clause("destination.ip", "203.0.113.7"),
    ]
    assert not built.caps_known


def test_kql_escapes_every_value() -> None:
    match = EntityMatch(kind="user", value='a"b\\c')
    built = entity_clause([EntityField("user", "user.name", "source")], match, {"user.name": _cap("keyword")})
    assert built.kql == 'user.name : "a\\"b\\\\c"'
    assert built.clause["bool"]["should"] == [{"term": {"user.name": 'a"b\\c'}}]


def test_role_clauses_split_by_label_with_related_only() -> None:
    caps = {p: _cap("ip") for p in ("source.ip", "destination.ip", "related.ip")}
    roles = role_clauses(entity_clause(entity_fields_for("ip"), IP, caps))
    assert list(roles) == ["source", "destination", "related_only"]
    assert roles["related_only"] == {"bool": {
        "filter": [{"term": {"related.ip": "203.0.113.7"}}],
        "must_not": [{"term": {"source.ip": "203.0.113.7"}}, {"term": {"destination.ip": "203.0.113.7"}}],
    }}


def test_parse_field_caps_keeps_types_and_conflicts() -> None:
    caps = parse_field_caps({"fields": {
        "source.ip": {"ip": {"type": "ip", "searchable": True, "aggregatable": True}},
        "user.name": {"keyword": {"type": "keyword"}, "text": {"type": "text", "aggregatable": False}},
        "_id": {"_id": {"type": "_id"}},
        "user": {"object": {"type": "object"}},
    }})
    assert caps["source.ip"].types == {"ip"} and caps["source.ip"].family == "ip"
    assert caps["user.name"].types == {"keyword", "text"} and not caps["user.name"].aggregatable
    assert "_id" not in caps and "user" not in caps


# --------------------------------------------------------------------------- #
# The Python form
# --------------------------------------------------------------------------- #
def test_python_roles_report_the_matched_as_labels() -> None:
    fields = entity_fields_for("ip")
    as_source = {"source": {"ip": "203.0.113.7"}, "related": {"ip": ["203.0.113.7", "10.0.0.5"]}}
    as_destination = {"destination": {"ip": "203.0.113.7"}, "related": {"ip": ["203.0.113.7"]}}
    only_related = {"related": {"ip": ["203.0.113.7"]}}
    assert event_entity_roles(as_source, IP, fields) == ["source"]
    assert event_entity_roles(as_destination, IP, fields) == ["destination"]
    assert event_entity_roles(only_related, IP, fields) == ["related"]
    assert matched_as_text(["related"]) == "Related only"
    assert event_entity_roles({"source": {"ip": "203.0.113.8"}}, IP, fields) == []
    net = validate_entity("ip", "203.0.113.0/24")
    assert event_entity_roles(as_source, net, fields) == ["source"]


def test_python_roles_respect_the_role_asked() -> None:
    match = EntityMatch(kind="ip", value="203.0.113.7", role="destination")
    fields = entity_fields_for("ip", role="destination")
    assert event_entity_roles({"source": {"ip": "203.0.113.7"}}, match, fields, {"source": "203.0.113.7"}) == []
    assert event_entity_roles({"destination": {"ip": "203.0.113.7"}}, match, fields) == ["destination"]


# --------------------------------------------------------------------------- #
# Through the real ElasticConnector (LOGQ SPEC §2.2, §3)
# --------------------------------------------------------------------------- #
class _Recording(InMemoryESClient):
    def __init__(self) -> None:
        super().__init__()
        self.bodies: list[dict[str, Any]] = []

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        self.bodies.append(body)
        return await super().search_logs(index, body)


def _probe_es() -> _Recording:
    """The research probe: the address as source, as destination, as client (all three
    with ``related.ip``), and one unrelated event."""
    es = _Recording()
    now = to_millis(now_utc())
    iso = lambda ms: __import__("datetime").datetime.fromtimestamp(ms / 1000, tz=__import__("datetime").timezone.utc).isoformat()  # noqa: E731
    docs = [
        {"source": {"ip": "203.0.113.7"}, "destination": {"ip": "10.0.0.5", "port": 443}},
        {"source": {"ip": "10.0.0.9"}, "destination": {"ip": "203.0.113.7", "port": 22}},
        {"client": {"ip": "203.0.113.7"}, "source": {"ip": "10.0.0.10"}},
        {"source": {"ip": "10.0.0.11"}, "destination": {"ip": "10.0.0.12"}},
    ]
    for i, doc in enumerate(docs):
        doc["@timestamp"] = iso(now - (i + 1) * 60_000)
        doc["event"] = {"module": "fw", "outcome": "success" if i % 2 else "failure"}
        ips = [v["ip"] for k, v in doc.items() if isinstance(v, dict) and "ip" in v]
        doc["related"] = {"ip": ips}
        es.add_log("all-logs-a", doc, doc_id=f"d{i}")
    return es


async def test_entity_search_finds_every_role_on_the_real_connector() -> None:
    es = _probe_es()
    conn = ElasticConnector(es)
    old = await conn.search(Preferences(), StructuredQuery(ip="203.0.113.7", time_from="now-1h"))
    assert len(old.events) == 1  # the one-field ip filter: the source IP only
    result = await conn.search(Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h"))
    assert sorted(ev.id for ev in result.events) == ["d0", "d1", "d2"]
    body = es.bodies[-1]
    entity = body["query"]["bool"]["filter"][0]
    searched = [next(iter(c["term"])) for c in entity["bool"]["should"]]
    assert searched == ["source.ip", "destination.ip", "client.ip", "related.ip"]
    assert body["track_total_hits"] is True
    rendering = result.rendering
    assert rendering.entity_fields == searched and rendering.dsl == body
    assert {s["field"] for s in rendering.entity_skipped} >= {"server.ip", "host.ip"}


async def test_field_caps_are_read_once_and_cached() -> None:
    es = _probe_es()
    conn = ElasticConnector(es)
    for _ in range(3):
        await conn.search(Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h"))
    assert es.field_caps_calls == 1


async def test_a_failed_caps_read_falls_back_and_is_not_cached() -> None:
    es = _probe_es()
    es.field_caps_error = RuntimeError("403")
    conn = ElasticConnector(es)
    result = await conn.search(Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h"))
    assert sorted(ev.id for ev in result.events) == ["d0", "d1", "d2"]
    entity = es.bodies[-1]["query"]["bool"]["filter"][0]
    assert entity["bool"]["should"][0] == exact_value_clause("source.ip", "203.0.113.7")
    es.field_caps_error = None
    await conn.search(Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h"))
    assert es.field_caps_calls == 1  # read now, never cached while it failed


async def test_bounded_hit_tracking_and_a_server_timeout() -> None:
    es = _probe_es()
    conn = ElasticConnector(es)
    await conn.search(Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h",
                                                     track_total_hits=10_000, timeout_ms=7_000))
    body = es.bodies[-1]
    assert body["track_total_hits"] == 10_000 and body["timeout"] == "7000ms"
    # An ordinary query is byte-identical to before: no timeout, no tracking key.
    await conn.search(Preferences(), StructuredQuery(ip="203.0.113.7", time_from="now-1h"))
    assert "timeout" not in es.bodies[-1] and "track_total_hits" not in es.bodies[-1]


async def test_aggregate_counts_roles_counterparts_and_bounds() -> None:
    es = _probe_es()
    conn = ElasticConnector(es)
    agg = await conn.aggregate(
        Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h"),
        ["matched_as", "dest_ip", "dest_port", "user_agent"], "5m", 10, bounds=True,
    )
    assert agg is not None and agg.total == 3
    assert {b.key: b.count for b in agg.groups["matched_as"]} == {"source": 1, "destination": 1, "client": 1}
    assert agg.overlapping == ["matched_as"]
    assert {b.key for b in agg.groups["dest_ip"]} == {"10.0.0.5", "203.0.113.7"}
    assert agg.unavailable == {"user_agent": "not in this source"}
    assert "user_agent" not in agg.groups
    assert agg.first_seen and agg.last_seen and agg.first_seen <= agg.last_seen
    body = es.bodies[-1]
    assert body["aggs"]["g_matched_as"]["filters"]["filters"].keys() == {"source", "destination", "client",
                                                                         "related_only"}
    assert "over_time" in body["aggs"]["g_matched_as"]["aggs"]
    assert body["aggs"]["first_seen"] == {"min": {"field": "@timestamp"}}


async def test_a_group_with_no_value_in_the_matching_events_is_not_an_empty_list() -> None:
    es = _probe_es()
    conn = ElasticConnector(es)
    # dest_port exists in the data view but none of the client-role events carries it.
    match = EntityMatch(kind="ip", value="10.0.0.10")
    agg = await conn.aggregate(Preferences(), LogFilterQuery(entity_any=match, time_from="now-1h"),
                               ["dest_port"], None, 10)
    assert agg is not None and agg.total == 1
    assert agg.unavailable == {"dest_port": "no value in the matching events"}


async def test_an_absent_kind_matches_nothing_and_says_why() -> None:
    es = _probe_es()
    conn = ElasticConnector(es)
    match = EntityMatch(kind="hash", value="a" * 64)
    result = await conn.search(Preferences(), LogFilterQuery(entity_any=match, time_from="now-1h"))
    assert result.events == [] and result.rendering.entity_fields == []
    assert result.rendering.query.startswith("not *")
    assert {s["reason"] for s in result.rendering.entity_skipped} == {SKIP_ABSENT}


async def test_wazuh_entity_search_reads_its_destination_field() -> None:
    es = _Recording()
    # A minute old: an event in the same millisecond as the window's end is a fake ES
    # artefact (the fake compares microseconds a real date field does not keep).
    ts = datetime.fromtimestamp((to_millis(now_utc()) - 60_000) / 1000, tz=timezone.utc).isoformat()
    es.add_log("wazuh-alerts-1", {"timestamp": ts, "data": {"srcip": "10.0.0.2", "dstip": "203.0.113.7"},
                                  "rule": {"id": "5710", "level": 5}, "agent": {"name": "fw01"}}, doc_id="w1")
    conn = WazuhConnector(es, config={"data_view_pattern": "wazuh-alerts-*", "time_field": "timestamp",
                                      "source_ip_field": "data.srcip"})
    result = await conn.search(Preferences(), LogFilterQuery(entity_any=IP, time_from="now-1h"))
    assert [ev.id for ev in result.events] == ["w1"]
    assert "data.dstip" in result.rendering.entity_fields

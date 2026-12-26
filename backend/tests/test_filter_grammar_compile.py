"""Round 19 EVT: the filter grammar's compile, families, virtual fields, KQL and the
Python evaluation (EVT SPEC 4.2).

Families come from every mapping type a field has (``grammar_family``); bodies are JSON
values only (a 500-query property test); virtual fields compile per source; the Python
evaluation gives the same rows as the native compile over the Demo corpus (40 queries)."""

from __future__ import annotations

import json
import random
from typing import Any

import pytest

from app.config import Preferences
from app.connectors import filter_grammar as fg
from app.connectors.elastic import rule_identity_clause
from app.connectors.entity_fields import EntityMatch, FieldCap
from app.connectors.filter_grammar import CompileContext, compile_dsl, parse
from app.engine.demo_elastic import DemoElasticSource

NOW = 1_800_000_000_000


def _caps(**types: list[str] | str) -> dict[str, FieldCap]:
    return {k.replace("__", "."): FieldCap(frozenset([v] if isinstance(v, str) else v)) for k, v in types.items()}


CAPS = _caps(
    user__name="keyword", message="text", note="text", note__keyword="keyword", host__name=["keyword", "text"],
    source__ip="ip", destination__port="long", event__severity=["long", "double"], ts="date",
    flag="boolean", mixed=["ip", "keyword"], event__outcome="keyword",
)


def _ctx(caps: dict[str, FieldCap] | None = CAPS, **kw: Any) -> CompileContext:
    kw.setdefault("prefs", Preferences())
    kw.setdefault("now_ms", NOW)
    kw.setdefault("free_text_fields", ["message"])
    return CompileContext(source_id=kw.pop("source_id", "s1"), source_name=kw.pop("source_name", "One"),
                          caps=caps, **kw)


def _clause(q: str, **kw: Any) -> dict[str, Any] | None:
    parsed = parse(q)
    assert parsed.ok, [(i.code, i.message) for i in parsed.issues]
    return compile_dsl(parsed.ast, _ctx(**kw)).clause


def _issues(q: str, caps: dict[str, FieldCap] | None = CAPS, **kw: Any) -> list[tuple[str, str]]:
    parsed = parse(q)
    infos = [fg.SourceInfo("s1", "One", caps, **kw)]
    return [(i.code, i.message) for i in fg.check_query(parsed, infos, now_ms=NOW)]


# --------------------------------------------------------------------------- #
# Families
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("types, family", [
    (["long", "integer"], "number"), (["long", "double"], "number"), (["keyword", "constant_keyword"], "keyword"),
    (["keyword", "wildcard"], "keyword"), (["text", "match_only_text"], "text"), (["date", "date_nanos"], "date"),
    (["keyword", "text"], "string"), (["ip", "keyword"], "conflict"), (["long", "keyword"], "conflict"),
    (["ip"], "ip"), (["boolean"], "boolean"), (["geo_point"], "other"), (["keyword", "unmapped"], "keyword"),
])
def test_grammar_family_reads_every_type(types: list[str], family: str) -> None:
    assert fg.grammar_family(FieldCap(frozenset(types))) == family
    # Round 18 chat's FieldCap.family is not changed.
    if len(types) > 1:
        assert FieldCap(frozenset(types)).family == "mixed"


# --------------------------------------------------------------------------- #
# Bodies per family
# --------------------------------------------------------------------------- #
def test_bodies_per_family() -> None:
    assert _clause("user.name:alice") == {"term": {"user.name": "alice"}}
    assert _clause("user.name:al*") == {"wildcard": {"user.name": {"value": "al*"}}}
    assert _clause('message:"failed password"') == {"match_phrase": {"message": "failed password"}}
    assert _clause("note:fa*") == {"wildcard": {"note.keyword": {"value": "fa*"}}}
    string = _clause("host.name:web")
    assert string["bool"]["should"][0] == {"term": {"host.name.keyword": "web"}}
    assert _clause("source.ip:10.0.0.0/8") == {"term": {"source.ip": "10.0.0.0/8"}}
    assert _clause("source.ip:2001:db8::1") == {"term": {"source.ip": "2001:db8::1"}}
    assert _clause("destination.port:4444") == {"term": {"destination.port": 4444}}
    assert _clause('destination.port:"4444"') == {"term": {"destination.port": 4444}}
    assert _clause("destination.port >= 1024") == {"range": {"destination.port": {"gte": 1024}}}
    assert _clause("destination.port:[1000 TO *]") == {"range": {"destination.port": {"gte": 1000}}}
    assert _clause("ts > now-1h") == {"range": {"ts": {"gt": NOW - 3_600_000, "format": "epoch_millis"}}}
    assert _clause("ts:[2026-12-12 TO 2026-12-12T09:30:00Z]") == {
        "range": {"ts": {"gte": 1_797_033_600_000, "lte": 1_797_067_800_000, "format": "epoch_millis"}}}
    assert _clause("flag:true") == {"term": {"flag": True}}
    assert _clause("mixed:*") == {"exists": {"field": "mixed"}}
    assert _clause("user.name:(a OR b)") == {"terms": {"user.name": ["a", "b"]}}
    assert _clause("event.severity:6.5") == {"term": {"event.severity": 6.5}}


def test_a_wildcard_value_escapes_its_literal_parts() -> None:
    assert _clause("user.name:a\\*b*") == {"wildcard": {"user.name": {"value": "a\\*b*"}}}
    assert _clause('user.name:"a*"') == {"term": {"user.name": "a*"}}


@pytest.mark.parametrize("q, code", [
    ("destination.port:abc", "bad_number"), ("source.ip:nope", "bad_ip"), ("ts:2026-12-12", "use_range_for_dates"),
    ("ts > yesterday", "bad_date"), ("flag:maybe", "bad_boolean"), ("user.name >= a", "range_not_supported"),
    ("destination.port:4*", "wildcard_not_allowed"), ("message:fa*", "wildcard_on_text"),
    ("mixed:x", "type_conflict"), ("source.ip:[a TO b]", "range_not_supported"),
])
def test_family_errors(q: str, code: str) -> None:
    found = _issues(q)
    assert found and found[0][0] == code


def test_family_error_messages() -> None:
    assert _issues("destination.port:abc") == [
        ("bad_number", '"destination.port" holds numbers, and "abc" is not a number.')]
    assert _issues("user.name >= a") == [("range_not_supported",
                                          'Ranges work on numbers and times; "user.name" holds exact text.')]
    assert _issues("mixed:x") == [("type_conflict", '"mixed" has different types in different indices, so only '
                                                     '"mixed":* works on it.')]


def test_unknown_capabilities_compile_the_exact_form_with_a_warning() -> None:
    clause = _clause("user.name:alice", caps=None)
    assert clause["bool"]["should"][0] == {"term": {"user.name.keyword": "alice"}}
    assert _clause("destination.port > 5", caps=None) == {"range": {"destination.port": {"gt": 5}}}
    assert [c for c, _m in _issues("user.name:alice", caps=None)] == ["types_unknown"]


def test_a_field_absent_from_the_source_matches_nothing_there() -> None:
    compiled = compile_dsl(parse("nope.field:x").ast, _ctx())
    assert compiled.matches_nothing and compiled.skipped_reason == '"nope.field" is not in this source.'
    compiled = compile_dsl(parse("NOT nope.field:x").ast, _ctx())
    assert compiled.clause is None and not compiled.matches_nothing


# --------------------------------------------------------------------------- #
# Simplification
# --------------------------------------------------------------------------- #
def test_simplification() -> None:
    ctx = _ctx(source_id="s1", source_name="One")
    assert compile_dsl(parse("@source:s1 AND user.name:a").ast, ctx).clause == {"term": {"user.name": "a"}}
    other = compile_dsl(parse("@source:other AND user.name:a").ast, ctx)
    assert other.matches_nothing and other.skipped_reason == "The query names other sources."
    assert compile_dsl(parse("@source:other OR user.name:a").ast, ctx).clause == {"term": {"user.name": "a"}}
    assert compile_dsl(parse("@source:s1 OR user.name:a").ast, ctx).clause is None
    assert compile_dsl(parse("NOT @source:s1").ast, ctx).matches_nothing
    assert compile_dsl(parse("NOT @source:other").ast, ctx).clause is None
    assert compile_dsl(parse('@source:"ONE"').ast, ctx).clause is None


# --------------------------------------------------------------------------- #
# Virtual fields
# --------------------------------------------------------------------------- #
def test_role_and_feed_use_the_index_lists() -> None:
    ctx = _ctx(has_feeds=True, feed_roles={"det": "alerts", "all": "events"},
               role_indices={"alerts": ["a-1", "a-2"], "events": ["e-1"]}, feed_indices={"det": ["a-1", "a-2"]})
    assert compile_dsl(parse("@role:alerts").ast, ctx).clause == {"terms": {"_index": ["a-1", "a-2"]}}
    assert compile_dsl(parse("@feed:det").ast, ctx).clause == {"terms": {"_index": ["a-1", "a-2"]}}
    missing = compile_dsl(parse("@feed:other").ast, ctx)
    assert missing.matches_nothing and missing.skipped_reason == 'This source has no feed named "other".'
    plain = _ctx()
    assert compile_dsl(parse("@role:events").ast, plain).clause is None
    none = compile_dsl(parse("@role:alerts").ast, plain)
    assert none.matches_nothing and none.skipped_reason == "This source has no alerts feed."


def test_level_on_two_scales() -> None:
    hundred = _clause("@level>=high", scale_max=100.0)
    assert hundred == {"range": {"event.severity": {"gte": 48.0}}}
    fifteen = _clause("@level>=high", scale_max=15.0)
    assert fifteen["range"]["event.severity"]["gte"] == pytest.approx(7.2)
    info = _clause("@level:info", scale_max=100.0)
    assert info["bool"]["should"][1] == {"bool": {"must_not": [{"exists": {"field": "event.severity"}}]}}
    assert compile_dsl(parse("@level>critical").ast, _ctx()).matches_nothing
    assert compile_dsl(parse("@level>=info").ast, _ctx()).clause is None


def test_rule_and_entities_reuse_the_round_14_and_18_clauses() -> None:
    prefs = Preferences()
    assert _clause('@rule:"Port scan"', prefs=prefs) == rule_identity_clause(prefs, "Port scan")[0]
    match = EntityMatch(kind="ip", value="10.0.0.1")
    from app.connectors.entity_fields import entity_clause, entity_fields_for

    compiled = entity_clause(entity_fields_for("ip", prefs=prefs), match, CAPS)
    assert _clause("@ip:10.0.0.1", entities={match: compiled}) == compiled.clause


@pytest.mark.parametrize("q, code", [
    ("@source:nope", "unknown_source"), ("@feed:nope", "unknown_feed"), ("@ip:10.*", "virtual_pattern"),
    ("@role > events", "virtual_range"), ("@level:[low TO high]", "virtual_range"), ("@level:urgent", "bad_level"),
    ("@role:detections", "bad_role"), ("@ip:not-an-ip", "bad_entity"), ("@hash:xyz", "bad_entity"),
])
def test_virtual_field_errors(q: str, code: str) -> None:
    assert _issues(q)[0][0] == code


def test_virtual_messages() -> None:
    assert _issues("@source:nope")[0][1] == 'No source in this search is named "nope".'
    assert _issues("@ip:not-an-ip")[0][1] == "Entity is not an IP address or CIDR network."
    assert _issues("@role > events")[0][1] == ('"@role" takes exact values, not ranges. Only @level compares, '
                                                "for example @level>=high.")


def test_a_long_entity_list_is_too_complex() -> None:
    prefs = Preferences()
    from app.connectors.entity_fields import entity_clause, entity_fields_for

    values = [f"10.0.{i // 250}.{i % 250 + 1}" for i in range(100)]
    parsed = parse("@ip:(" + " OR ".join(values) + ")")
    assert parsed.ok
    entities = {}
    for value in values:
        match = EntityMatch(kind="ip", value=value)
        entities[match] = entity_clause(entity_fields_for("ip", prefs=prefs), match, None)
    compiled = compile_dsl(parsed.ast, _ctx(prefs=prefs, entities=entities))
    assert compiled.clause_count > fg.MAX_COMPILED_CLAUSES


# --------------------------------------------------------------------------- #
# KQL
# --------------------------------------------------------------------------- #
def test_kql_rendering() -> None:
    ctx = _ctx()
    assert compile_dsl(parse('user.name:"a\\"b"').ast, ctx).kql == 'user.name : "a\\"b"'
    assert compile_dsl(parse("user.name:a\\(b*").ast, ctx).kql == "user.name : a\\(b*"
    assert compile_dsl(parse("user.name:a?c").ast, ctx).kql is None
    assert compile_dsl(parse("NOT user.name:a OR destination.port >= 5").ast, ctx).kql == (
        'not (user.name : "a") or destination.port >= 5')
    assert compile_dsl(parse("").ast, ctx).kql == "*"


# --------------------------------------------------------------------------- #
# The property test: values are JSON values, never query text
# --------------------------------------------------------------------------- #
_FORBIDDEN = {"query_string", "simple_query_string", "regexp", "script", "script_score"}
_HOSTILE = ['") OR ("', "a OR b", "*", "\\", "user.name:*", "NOT x", "(", ")", "[1 TO 2]", "{\"a\":1}",
            "@level:info", "x\" OR NOT \"y", "\U0001F642", "C:\\Windows", "<script>", "%00"]
_FIELDS = ["user.name", "message", "note", "host.name", "event.outcome"]


def _walk(node: Any, keys: set[str], strings: list[str]) -> None:
    if isinstance(node, dict):
        for k, v in node.items():
            keys.add(k)
            _walk(v, keys, strings)
    elif isinstance(node, list):
        for item in node:
            _walk(item, keys, strings)
    elif isinstance(node, str):
        strings.append(node)


def test_five_hundred_generated_queries_bind_values_as_json() -> None:
    rng = random.Random(1919)
    ctx = _ctx()
    for _ in range(500):
        values: list[str] = []
        parts: list[str] = []
        for _n in range(rng.randint(1, 4)):
            value = rng.choice(_HOSTILE) + rng.choice(["", "x", " y"])
            values.append(value)
            text = fg.condition_text(rng.choice(_FIELDS), value, negate=rng.random() < 0.3)
            assert text is not None
            parts.append(text)
        joiner = rng.choice([" AND ", " OR ", " "])
        q = joiner.join(parts)
        parsed = parse(q)
        assert parsed.ok, (q, [(i.code, i.message) for i in parsed.issues])
        clause = compile_dsl(parsed.ast, ctx).clause
        keys: set[str] = set()
        strings: list[str] = []
        _walk(clause, keys, strings)
        assert not keys & _FORBIDDEN, q
        allowed = set(values) | set(_FIELDS) | {f"{f}.keyword" for f in _FIELDS}
        assert all(s in allowed for s in strings), (q, [s for s in strings if s not in allowed])
        json.dumps(clause)


# --------------------------------------------------------------------------- #
# Parity: the native compile and the Python evaluation agree on the Demo corpus
# --------------------------------------------------------------------------- #
PARITY_QUERIES = [
    "", "user.name:m.ito", "user.name:(m.ito OR a.shah)", "NOT event.outcome:success",
    "event.outcome:failure AND @level>=low", "@level:info", "@level<medium", "@level>=high", "@level:(low OR high)",
    "host.name:ws-0142 AND dns.question.type:TXT", "event.code:(4720 OR 4732)", "destination.port:4444",
    "destination.port >= 1024", "destination.port:[1 TO 100]", "source.ip:192.0.2.150", "source.ip:10.40.1.0/24",
    "@ip:192.0.2.150", "@ip.source:192.0.2.200", "@ip.destination:203.0.113.45", "@user:j.okafor",
    "@host:srv-dc03", "@role:alerts", "@role:events AND event.outcome:failure", "@feed:ecs-alerts",
    '@rule:"Password spray against the VPN"', "process.name:power*", "process.name:cmd.ex?",
    "dns.question.name:*", "NOT dns.question.name:*", "process.executable:\"C:\\Windows\\System32\\cmd.exe\"",
    "failed", '"failed to sign in"', "event.module:vpn OR event.module:dns", "-event.module:windows",
    "url.path:/hr/leave", "http.response.status_code:304", "event.category:authentication",
    "related.user:r.alvarez", "@timestamp > now-2d", "@timestamp:[now-10d TO now-8d] AND destination.port:4444",
]


@pytest.mark.asyncio
async def test_native_rows_equal_the_python_evaluation_on_the_demo_corpus() -> None:
    assert len(PARITY_QUERIES) == 40
    source = DemoElasticSource(1337, now_millis=NOW)
    conn = source.connector
    prefs = conn._effective_prefs(Preferences())
    caps = await conn.field_capabilities(Preferences(), None)
    everything = await conn._es.search_logs(prefs.data_view_pattern, {"size": 10_000, "query": {"match_all": {}}})
    events = conn._to_result(everything, prefs, "*", None, None).events
    assert len(events) == source.events_total
    from app.engine.log_explore import _role_feed_indices

    roles, feeds = await _role_feed_indices(conn, prefs, source.source_id)
    feed_roles = {f.id: f.role.value for f in conn._index_patterns()}
    for q in PARITY_QUERIES:
        parsed = parse(q)
        assert parsed.ok, q
        entities = {m: await conn.compile_entity(prefs, m) for m in fg.entity_matches(parsed.ast)}
        ctx = CompileContext(source_id=source.source_id, source_name=source.display_name, caps=caps, prefs=prefs,
                             scale_max=100.0, role_indices=roles, feed_indices=feeds, entities=entities,
                             free_text_fields=list(prefs.free_text_search_fields()), now_ms=NOW, has_feeds=True,
                             feed_roles=feed_roles,
                             entity_fields=lambda kind, role: conn.entity_fields(prefs, kind, role, python=True))
        compiled = compile_dsl(parsed.ast, ctx)
        assert not compiled.matches_nothing, q
        body = {"size": 10_000, "query": compiled.clause or {"match_all": {}}}
        native = {h["_id"] for h in (await conn._es.search_logs(prefs.data_view_pattern, body))["hits"]["hits"]}
        python = {ev.id for ev in events if fg.evaluate(parsed.ast, ctx, ev)}
        assert native == python, (q, len(native), len(python), sorted(native ^ python)[:5])


# --------------------------------------------------------------------------- #
# Patterns in Python run in linear time (EVT review RC-01: a backtracking regex froze the
# event loop on log text a sender controls)
# --------------------------------------------------------------------------- #
def _pattern(text: str) -> fg.Value:
    parsed = parse(f"message:{text}")
    assert parsed.ok, [(i.code, i.message) for i in parsed.issues]
    cond = fg.conditions(parsed.ast)[0]
    value = cond.values[0]
    assert value.pattern
    return value


def test_a_pathological_pattern_over_a_long_value_finishes_at_once(earlier_heap_frozen) -> None:
    import time

    value = _pattern("a*a*a*a*a*a*a*a*b")
    long_text = "a" * 10_000 + "c"
    started = time.perf_counter()
    assert fg.glob_fullmatch(value, long_text) is False
    assert fg.glob_fullmatch(value, "a" * 10_000 + "b") is True
    assert fg._py_value_match("keyword", value, "a" * 10_000) is False
    assert time.perf_counter() - started < 0.5


def test_the_glob_matcher_agrees_with_a_regex_on_random_cases() -> None:
    import re

    rng = random.Random(19)
    for _ in range(3_000):
        pattern = "".join(rng.choice("ab*?") for _ in range(rng.randint(1, 7)))
        if pattern[0] in "*?":
            pattern = "a" + pattern
        if "*" not in pattern and "?" not in pattern:
            pattern += "*"
        value = _pattern(pattern)
        regex = re.compile("".join(".*" if k == "star" else "." if k == "one" else re.escape(t)
                                   for k, t in value.parts or ()), re.DOTALL)
        for _ in range(6):
            candidate = "".join(rng.choice("ab\n") for _ in range(rng.randint(0, 9)))
            assert fg.glob_fullmatch(value, candidate) == (regex.fullmatch(candidate) is not None), (pattern, candidate)


def test_named_sources_reads_only_the_top_and_level() -> None:
    assert fg.named_sources(parse('@source:"ecs" AND user.name:a').ast) == ["ecs"]
    assert fg.named_sources(parse('@source:("a" OR "b")').ast) == ["a", "b"]
    assert fg.named_sources(parse('NOT @source:"ecs"').ast) == []
    assert fg.named_sources(parse('@source:"ecs" OR user.name:a').ast) == []
    assert fg.named_sources(parse("@source:ec*").ast) == []
    assert fg.named_sources(None) == []

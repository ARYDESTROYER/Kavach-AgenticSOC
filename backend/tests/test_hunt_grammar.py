"""Round 20 HUNT-05 (HUNT SPEC 4.12.4, 9.1 item 18): the hunt filter seam ``engine/hunt_grammar.py``.

A model's ``where``, ``first`` and ``then`` are the Logs explorer's grammar under the model's field
list: a field outside ``MODEL_FIELDS`` is refused (``field_not_allowed``), so are ``@role``,
``@source`` and ``@feed`` (the record kind and the sources are chosen by inputs); values compile as
bound JSON (an injection-looking value stays one value); the DSL and the Python evaluation a push
ring uses agree. ``grammar_text`` is the canonical text LOGS' grounding imports.
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from app.connectors import filter_grammar as fg
from app.connectors.entity_fields import parse_field_caps
from app.engine import hunt_grammar as hg

NOW = 1_797_333_600_000
CAPS = parse_field_caps({"indices": ["logs-a"], "fields": {
    "@timestamp": {"date": {"type": "date", "searchable": True, "aggregatable": True}},
    "event.outcome": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
    "event.category": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
    "user.name": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
    "source.ip": {"ip": {"type": "ip", "searchable": True, "aggregatable": True}},
    "destination.port": {"long": {"type": "long", "searchable": True, "aggregatable": True}},
    "url.path": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
}})
INFO = fg.SourceInfo("s1", "Source one", CAPS)


def _ctx(*, python: bool = False) -> fg.CompileContext:
    return fg.CompileContext(source_id="s1", source_name="Source one", caps=CAPS, now_ms=NOW, python_eval=python)


def _codes(result: object) -> list[str]:
    assert isinstance(result, list), result
    return [i.code for i in result]


@pytest.mark.parametrize("text", ["@role:events", "@source:siem", "@feed:ev", "user.name:a AND @role:alerts"])
def test_the_virtual_fields_that_choose_kinds_and_sources_are_refused(text: str) -> None:
    result = hg.model_where(text, [INFO], NOW)
    assert "field_not_allowed" in _codes(result)
    sentence = hg.issues_sentence(result, "where")
    assert sentence.startswith("Invalid input: where: ") and "record_kind" in sentence


def test_a_field_outside_the_model_list_is_refused() -> None:
    assert "user.password" not in fg.MODEL_FIELDS
    assert "field_not_allowed" in _codes(hg.model_where("user.password:x", [INFO], NOW))


def test_a_blank_text_is_no_condition_and_a_syntax_error_is_refused() -> None:
    assert hg.model_where(None, [INFO], NOW) is None
    assert hg.model_where("   ", [INFO], NOW) is None
    assert _codes(hg.model_where("user.name:(a OR", [INFO], NOW))


def test_a_leading_wildcard_is_refused() -> None:
    assert "leading_wildcard" in _codes(hg.model_where("url.path:*upload*", [INFO], NOW))
    assert isinstance(hg.model_where("url.path:/upload*", [INFO], NOW), hg.ModelFilter)


def test_an_injection_looking_value_compiles_as_one_bound_value() -> None:
    value = 'admin" OR *:* OR user.name:"x'
    checked = hg.model_where(f"user.name:{fg.quoted_value(value)}", [INFO], NOW)
    assert isinstance(checked, hg.ModelFilter)
    clause = checked.compile(_ctx()).clause
    assert clause == {"term": {"user.name": value}}, clause
    # The value is data inside the JSON body, never part of its structure.
    assert json.loads(json.dumps(clause)) == {"term": {"user.name": value}}


def test_check_conditions_returns_each_filter_or_the_first_refusal() -> None:
    checked = hg.check_conditions({"where": "event.category:authentication", "first": "event.outcome:failure",
                                   "then": "event.outcome:success"}, [INFO], NOW)
    assert isinstance(checked, hg.CheckedConditions)
    assert [k for k, _f in checked.items()] == ["where", "first", "then"]
    assert checked.text() == ('event.category:authentication AND (event.outcome:failure OR '
                              'event.outcome:success)')
    refused = hg.check_conditions({"where": "event.category:authentication", "then": "@role:alerts"}, [INFO], NOW)
    assert isinstance(refused, str) and refused.startswith("Invalid input: then: ")


def test_grammar_text_is_canonical_for_every_form() -> None:
    assert hg.grammar_text('event.outcome : "failure"') == 'event.outcome:"failure"'
    assert hg.grammar_text("") == "" and hg.grammar_text(None) == ""
    parsed = fg.parse("user.name:a   and   NOT user.name:b")
    assert hg.grammar_text(parsed) == hg.grammar_text(parsed.ast)
    assert hg.grammar_text(["event.outcome:failure", "user.name:a"]) == "event.outcome:failure AND user.name:a"
    assert hg.grammar_text({"where": "user.name:a"}) == "user.name:a"
    with pytest.raises(hg.GrammarTextError):
        hg.grammar_text("user.name:(a OR")


def test_the_dsl_and_the_python_evaluation_agree_on_every_event() -> None:
    """The push ring evaluates in Python what a native read sends as DSL: both agree."""
    from app.es.fake import InMemoryESClient
    import asyncio

    docs = []
    for i in range(60):
        docs.append({"@timestamp": "2026-12-15T00:00:00Z", "event": {
            "outcome": ["failure", "success", "unknown"][i % 3], "category": ["authentication", "web"][i % 2]},
            "user": {"name": f"user{i % 7}"}, "destination": {"port": 20 + i},
            "source": {"ip": f"192.0.2.{i % 11}"}, "url": {"path": ["/upload/a", "/login", "/x"][i % 3]}})
    client = InMemoryESClient(strict=True, clock=lambda: NOW / 1000)
    for i, doc in enumerate(docs):
        client.add_log("logs-a", doc, doc_id=f"d{i}")
    texts = ["event.outcome:failure", "event.category:authentication AND NOT user.name:user3",
             "destination.port >= 50 AND destination.port < 60", "url.path:/upload*",
             "source.ip:192.0.2.0/30", "event.outcome:(failure OR unknown) AND user.name:(user1 OR user2)"]
    for text in texts:
        checked = hg.model_where(text, [INFO], NOW)
        assert isinstance(checked, hg.ModelFilter), (text, checked)
        clause = checked.compile(_ctx()).clause
        body = {"size": 100, "query": {"bool": {"filter": [clause]}}, "track_total_hits": True}
        hits = asyncio.run(client.search_logs("logs-a", body))["hits"]["hits"]
        native = sorted(h["_id"] for h in hits)
        python = sorted(f"d{i}" for i, doc in enumerate(docs)
                        if checked.matches(_ctx(python=True), SimpleNamespace(source=doc, index="logs-a")))
        assert native == python, (text, native, python)
    assert client.refusals == []

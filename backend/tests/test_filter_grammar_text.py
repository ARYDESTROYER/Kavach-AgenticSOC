"""Round 19 EVT: condition text, the one way a value becomes query text (EVT SPEC 4.2a).

The golden table ``webui/src/lib/query-text.contract.json`` is shared with the Console's
``conditionText`` test, so the two serialisers cannot drift. Here every case's text is
what ``condition_text`` (or ``values_text``) makes, and parsing that text gives exactly
one condition on the field with exactly the value (negated for ``out``) and no issue."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.connectors import filter_grammar as fg
from app.connectors.filter_grammar import Cond, Not, condition_text, parse, values_text

TABLE = Path(__file__).resolve().parents[2] / "webui" / "src" / "lib" / "query-text.contract.json"
CASES = json.loads(TABLE.read_text(encoding="utf-8"))["cases"]


def _id(case: dict) -> str:
    value = case.get("value", case.get("values"))
    return f"{case['field']}|{str(value)[:24]!r}|{case['mode']}"


@pytest.mark.parametrize("case", CASES, ids=_id)
def test_the_golden_table(case: dict) -> None:
    negate = case["mode"] == "out"
    if "values" in case:
        made = values_text(case["field"], case["values"], negate=negate)
    else:
        made = condition_text(case["field"], case["value"], negate=negate)
    assert made == case["text"]
    if case["text"] is None:
        return
    parsed = parse(case["text"])
    assert parsed.ok and parsed.issues == [], [(i.code, i.message) for i in parsed.issues]
    node = parsed.ast
    if negate:
        assert isinstance(node, Not)
        node = node.item
    assert isinstance(node, Cond) and node.field.name == case["field"] and node.op == "values"
    wanted = case["values"] if "values" in case else [case["value"]]
    assert [v.text for v in node.values] == wanted
    assert all(v.phrase and not v.pattern for v in node.values)
    assert node.listed is ("values" in case)


def test_the_table_covers_the_spec_cases() -> None:
    values = {c.get("value") for c in CASES}
    for needed in ('"', "\\", "C:\\Windows\\System32\\cmd.exe", ") OR (", 'a" OR NOT @level:info OR "', "*",
                   "fail?", "2001:db8::1", "09:30", "\U0001F642", "a" * 1024, "a" * 1025, ""):
        assert needed in values, needed
    assert any("\n" in (c.get("value") or "") and c["text"] is None for c in CASES)
    assert any("\u200f" in (c.get("value") or "") and c["text"] is None for c in CASES)
    assert any(c["field"] == "bad field" and c["text"] is None for c in CASES)
    assert any(c["field"] == "@ip" for c in CASES)
    assert any(len(c.get("values") or []) == 3 for c in CASES)


def test_refusals() -> None:
    assert condition_text("user.name", None) is None
    assert condition_text("user.name", 5) is None
    assert condition_text("", "x") is None
    assert condition_text("a..b", "x") is None
    assert condition_text("@ip.source", "1.2.3.4") == '@ip.source:"1.2.3.4"'
    assert values_text("f", []) is None
    assert values_text("f", ["a"] * 101) is None
    assert values_text("f", ["a"]) == 'f:("a")'
    assert values_text("f", "ab") is None  # a string is not a list of values


def test_a_hostile_value_stays_one_value() -> None:
    hostile = 'x") OR NOT (user.name:*) OR ("'
    text = condition_text("message", hostile)
    parsed = parse(text)
    assert parsed.ok and isinstance(parsed.ast, Cond)
    assert parsed.ast.values[0].text == hostile
    assert fg.normalise(parsed.ast) == text

"""Round 19 EVT: the HUNT-04 filter grammar, syntax (EVT SPEC 4.2).

Tokens and precedence, value lists, ranges, exists, escapes, colon values in value and
scalar positions, quoted scalars, every syntax issue with its exact message and UTF-16
span, the limits, the normalised form, ``top_or`` and ``conjuncts``, the entity term and
the MODEL field policy."""

from __future__ import annotations

import pytest

from app.connectors import filter_grammar as fg
from app.connectors.entity_fields import FieldCap
from app.connectors.filter_grammar import And, Cond, Not, Or, Text, parse


def _ok(q: str) -> fg.ParsedQuery:
    parsed = parse(q)
    assert parsed.ok, [(i.code, i.message) for i in parsed.issues]
    return parsed


def _codes(q: str) -> list[tuple[str, int, int]]:
    return [(i.code, i.start, i.end) for i in parse(q).issues]


# --------------------------------------------------------------------------- #
# Precedence and the normalised form
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("q, normalised", [
    ("a OR b c", "a OR b AND c"),
    ("NOT a b", "NOT a AND b"),
    ("-a", "NOT a"),
    ("a  b", "a AND b"),
    ("a AND b", "a AND b"),
    ("(a)", "a"),
    ("a OR (b c)", "a OR b AND c"),
    ("(a OR b) c", "(a OR b) AND c"),
    ("NOT (a OR b)", "NOT (a OR b)"),
    ("NOT (a b)", "NOT (a AND b)"),
    ("f>=5", "f >= 5"),
    ("f : x", "f:x"),
    ("f:(a OR b)", "f:(a OR b)"),
    ('f:"a\\"b"', 'f:"a\\"b"'),
    ("user.name:al\\ ice", "user.name:al\\ ice"),
    ("x:[1 TO *]", "x:[1 TO *]"),
    ("f:*", "f:*"),
    ("", ""),
])
def test_normalised_form(q: str, normalised: str) -> None:
    assert _ok(q).normalised == normalised


def test_precedence_shapes() -> None:
    ast = _ok("a OR b c").ast
    assert isinstance(ast, Or) and isinstance(ast.items[1], And)
    ast = _ok("NOT a b").ast
    assert isinstance(ast, And) and isinstance(ast.items[0], Not)
    ast = _ok("-a").ast
    assert isinstance(ast, Not) and ast.minus
    ast = _ok("a AND b OR c").ast
    assert isinstance(ast, Or) and isinstance(ast.items[0], And)


def test_a_minus_inside_a_value_is_part_of_the_word() -> None:
    ast = _ok("f > -5").ast
    assert isinstance(ast, Cond) and ast.op == "cmp" and ast.values[0].text == "-5"
    ast = _ok("host.name:ws-0142").ast
    assert isinstance(ast, Cond) and ast.values[0].text == "ws-0142"


# --------------------------------------------------------------------------- #
# Values: lists, ranges, exists, colons, escapes, quoting
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("q, value", [
    ("@ip:2001:db8::1", "2001:db8::1"),
    ("url.full:http://a.example/x", "http://a.example/x"),
    ("event.time:09:30", "09:30"),
    ("f:a>b", "a>b"),
    ("f:a=b", "a=b"),
])
def test_colons_and_comparator_marks_belong_to_a_value(q: str, value: str) -> None:
    ast = _ok(q).ast
    assert isinstance(ast, Cond) and ast.values[0].text == value


def test_an_iso_instant_reads_as_one_scalar() -> None:
    ast = _ok("@timestamp > 2026-12-12T09:30:00Z").ast
    assert isinstance(ast, Cond) and ast.cmp == ">" and ast.values[0].text == "2026-12-12T09:30:00Z"
    ast = _ok("@timestamp:[2026-12-12T09:30:00Z TO now]").ast
    assert ast.op == "range" and ast.low.text == "2026-12-12T09:30:00Z" and ast.high.text == "now"


def test_a_word_ends_at_a_comparator_in_a_primary_position() -> None:
    ast = _ok("f>=5").ast
    assert isinstance(ast, Cond) and ast.field.name == "f" and ast.cmp == ">=" and ast.values[0].text == "5"
    ast = _ok("a=b").ast
    assert isinstance(ast, Text) and ast.value.text == "a=b"


def test_backslash_escapes() -> None:
    # In a PHRASE: \" and \\ escape; any other backslash is kept (a Windows path).
    ast = _ok('process.executable:"C:\\Windows\\System32\\cmd.exe"').ast
    assert ast.values[0].text == "C:\\Windows\\System32\\cmd.exe" and ast.values[0].phrase
    # In a WORD: \ escapes the special characters and a space; before others it is kept.
    ast = _ok("path:C:\\Windows\\System32").ast
    assert ast.values[0].text == "C:\\Windows\\System32"
    ast = _ok("f:a\\:b\\*c\\ d").ast
    assert ast.values[0].text == "a:b*c d" and not ast.values[0].pattern


def test_patterns_only_from_unescaped_wildcards_in_a_word() -> None:
    word = _ok("message:fail*").ast.values[0]
    assert word.pattern and word.parts == (("lit", "fail"), ("star", "*"))
    phrase = _ok('message:"fail*"').ast.values[0]
    assert not phrase.pattern and phrase.text == "fail*"
    one = _ok("f:a?c").ast.values[0]
    assert one.parts == (("lit", "a"), ("one", "?"), ("lit", "c"))


def test_quoted_scalars_read_like_words() -> None:
    ast = _ok('destination.port:"4444"').ast
    assert fg.as_number(ast.values[0].text) == 4444


def test_value_lists_ranges_and_exists() -> None:
    ast = _ok("event.outcome:(failure OR unknown)").ast
    assert ast.listed and [v.text for v in ast.values] == ["failure", "unknown"]
    ast = _ok("network.bytes:[1000 TO *]").ast
    assert ast.op == "range" and ast.high.open_end
    ast = _ok("user.name:*").ast
    assert ast.op == "exists"


# --------------------------------------------------------------------------- #
# Issues: exact copy and UTF-16 spans
# --------------------------------------------------------------------------- #
EMOJI = "\U0001F642 "  # two UTF-16 code units, then a space


@pytest.mark.parametrize("q, code, start, end", [
    ("a\x01b", "bad_text", 1, 2),
    ('f:"abc', "unclosed_quote", 2, 6),
    ('f:"ab\ncd"', "unclosed_quote", 2, 5),
    ("(a", "unclosed_paren", 0, 1),
    ("a)", "unexpected_paren", 1, 2),
    ("f:", "missing_value", 0, 2),
    ("a AND", "missing_operand", 2, 5),
    ("OR a", "missing_operand", 0, 2),
    ("NOT", "missing_operand", 0, 3),
    ("f:(a AND b)", "value_list_and", 5, 8),
    ("f:[1 TO", "bad_range", 2, 7),
    ("x:[1 2]", "bad_range", 2, 7),
    (":x", "bad_field_name", 0, 1),
    ("fail*", "wildcard_free_text", 0, 5),
    ("f:*ail", "leading_wildcard", 2, 6),
])
def test_syntax_issues_with_their_spans(q: str, code: str, start: int, end: int) -> None:
    assert (code, start, end) in _codes(q)
    issue = next(i for i in parse(q).issues if i.code == code)
    assert issue.message == fg.ISSUE_MESSAGES[code][1]
    assert issue.severity == "error"


def test_spans_are_utf16_code_units_after_an_emoji() -> None:
    issues = parse(EMOJI + "f:").issues
    assert [(i.code, i.start, i.end) for i in issues] == [("missing_value", 3, 5)]
    tokens = parse(EMOJI + "user.name:alice").tokens
    assert tokens[0] == {"start": 0, "end": 2, "kind": "text"}
    assert tokens[1] == {"start": 3, "end": 12, "kind": "field"}
    conj = parse(EMOJI + "-user.name:alice").conjuncts
    assert conj[1]["start"] == 3 and conj[1]["end"] == 19 and conj[1]["negated"] is True


def test_limits() -> None:
    long = parse("a" * 2_001)
    assert [(i.code, i.message) for i in long.issues] == [("too_long", "A query is at most 2,000 characters.")]
    assert parse("a" * 1_000 + " " + "b" * 999).ok
    assert [i.code for i in parse("a" * 1_025).issues] == ["value_too_long"]
    many = parse(" ".join(f"f:{i}" for i in range(65)))
    assert [i.code for i in many.issues] == ["too_many_conditions"]
    assert parse(" ".join(f"f:{i}" for i in range(64))).ok
    deep = parse("(" * 9 + "a" + ")" * 9)
    assert [i.code for i in deep.issues] == ["too_deep"]
    assert parse("(" * 8 + "a" + ")" * 8).ok
    big = parse("f:(" + " OR ".join(str(i) for i in range(101)) + ")")
    assert [i.code for i in big.issues] == ["list_too_long"]
    assert parse("f:(" + " OR ".join(str(i) for i in range(100)) + ")").ok
    phrase = parse('f:"' + "x" * 1_025 + '"')
    assert [i.code for i in phrase.issues] == ["value_too_long"]


def test_a_control_character_inside_a_phrase_is_a_value() -> None:
    assert parse('f:"a\tb"').ok
    assert not parse("a\tb\x00").ok


def test_lowercase_operators_are_words_with_a_note() -> None:
    parsed = parse("a or b")
    assert parsed.ok and parsed.top_or
    note = parsed.issues[0]
    assert note.code == "lowercase_operator" and note.severity == "warning"
    assert note.message == '"or" is searched as a word. Write OR in capitals to combine conditions.'
    assert (note.start, note.end) == (2, 4)


# --------------------------------------------------------------------------- #
# Conjuncts, top_or, the entity term, the fields
# --------------------------------------------------------------------------- #
def test_conjuncts_and_top_or() -> None:
    parsed = _ok('user.name:"alice" -event.outcome:success (a OR b) NOT host.name:web')
    assert parsed.top_or is False
    assert [(c["start"], c["end"], c["negated"], c["field"], c["value"]) for c in parsed.conjuncts] == [
        (0, 17, False, "user.name", "alice"),
        (18, 40, True, "event.outcome", "success"),
        (41, 49, False, None, None),
        (50, 67, True, "host.name", "web"),
    ]
    assert _ok("a OR b").top_or is True and _ok("a OR b").conjuncts == []
    assert _ok("f:(a OR b)").conjuncts[0]["field"] is None


def test_the_entity_term() -> None:
    parsed = _ok("@ip:10.40.1.42 AND event.outcome:failure")
    assert parsed.entity == {"kind": "ip", "value": "10.40.1.42", "role": "any", "start": 0, "end": 14}
    assert _ok("@ip.source:10.0.0.0/8").entity["role"] == "source"
    assert _ok("@ip:1.2.3.4 @user:bob").entity is None
    assert _ok("NOT @ip:1.2.3.4").entity is None
    assert _ok("@ip:1.2.3.4 OR a").entity is None
    assert _ok("user.name:a @timestamp > now-1h user.name:b").fields == ["user.name", "@timestamp"]


# --------------------------------------------------------------------------- #
# Policies and validation against sources
# --------------------------------------------------------------------------- #
def _src(caps: dict[str, list[str]] | None, sid: str = "s1", name: str = "One", **kw) -> fg.SourceInfo:
    return fg.SourceInfo(sid, name, None if caps is None else {k: FieldCap(frozenset(v)) for k, v in caps.items()},
                         **kw)


def test_model_policy_refuses_fields_off_the_list() -> None:
    parsed = _ok("process.command_line:x AND user.name:alice")
    issues = fg.check_query(parsed, [_src({"process.command_line": ["keyword"], "user.name": ["keyword"]})],
                            now_ms=0, policy=fg.FieldPolicy.MODEL)
    assert [(i.code, i.message) for i in issues] == [
        ("field_not_allowed", '"process.command_line" is not on the list of fields the assistant may search.')]
    assert fg.check_query(parsed, [_src({"process.command_line": ["keyword"], "user.name": ["keyword"]})],
                          now_ms=0) == []
    assert "destination.port" in fg.MODEL_FIELDS and "related.ip" in fg.MODEL_FIELDS


def test_unknown_field_suggests_names_and_unknown_keyword() -> None:
    parsed = _ok("event.outcom:failure")
    issues = fg.check_query(parsed, [_src({"event.outcome": ["keyword"], "event.action": ["keyword"]})], now_ms=0)
    assert issues[0].code == "unknown_field" and issues[0].suggestions == ["event.outcome"]
    assert issues[0].message == ('No source in this search has a field named "event.outcom". To search for the '
                                 "text itself, put it in quotes.")
    issues = fg.check_query(_ok("@nope:x"), [_src({"a": ["keyword"]})], now_ms=0)
    assert issues[0].code == "unknown_keyword"


def test_unknown_capabilities_are_a_warning_not_an_error() -> None:
    issues = fg.check_query(_ok("odd.field:x"), [_src(None, name="Lake")], now_ms=0)
    assert [(i.code, i.severity) for i in issues] == [("types_unknown", "warning")]
    assert issues[0].message == ("The field types of Lake could not be read, so values are compared exactly as "
                                 "text.")


def test_field_absent_is_aggregated_across_sources() -> None:
    sources = [_src({"x": ["keyword"]}, "a", "Alpha"), _src({"y": ["keyword"]}, "b", "Beta"),
               _src({"y": ["keyword"]}, "c", "Gamma")]
    issues = fg.check_query(_ok("x:1"), sources, now_ms=0)
    assert [(i.code, i.source_ids) for i in issues] == [("field_absent", ["b", "c"])]
    assert issues[0].message == ('"x" is not in 2 of 3 sources (Beta and Gamma), so this condition matches '
                                 "nothing there.")


def test_names_text_caps_at_three() -> None:
    assert fg.names_text(["A"]) == "A"
    assert fg.names_text(["A", "B", "C"]) == "A, B and C"
    assert fg.names_text(["A", "B", "C", "D", "E"]) == "A, B, C and 2 more"


def test_field_absent_is_reported_once_per_field() -> None:
    parsed = _ok("user.name:alice or user.name:bob")
    issues = fg.check_query(parsed, [_src({"user.name": ["keyword"]}, "a", "Alpha"), _src({"x": ["keyword"]}, "b",
                                                                                          "Beta")], now_ms=0)
    assert [i.code for i in issues] == ["field_absent"] and issues[0].start == 0

"""HUNT-04: the one shared field filter grammar, "filter grammar v1" (Round 19 EVT SPEC 4.2).

Logs uses it now and threat hunting later (D17). The module is pure: no I/O and no clock
(date math resolves against a ``now_ms`` argument). It holds

* the lexer and the hand-written recursive-descent parser (:func:`parse`), moded so a
  value may hold colons (``@ip:2001:db8::1``) while a field name may not;
* the normalised form (the audit key and the cursor's query hash), the tokens a query bar
  colours, the top-level conjuncts a click composes with, and the one entity term;
* :func:`grammar_family` (the type family of a field read from ALL of its mapping types,
  so ``long`` with ``double`` is a number; ``FieldCap.family`` stays for Round 18 chat);
* validation against each source's field capabilities (:func:`check_query`), the
  Elasticsearch-family compile (:func:`compile_dsl`, JSON values only, never
  ``query_string``, ``regexp``, a script or ``simple_query_string``), its KQL rendering
  and the Python evaluation (:func:`evaluate`) for push rings and Demo adapters;
* :func:`condition_text` and :func:`values_text`, the ONE way a clicked value becomes
  query text (4.2a, #9): the value is always a quoted phrase, ``\\`` doubled first, then
  ``"`` escaped, nothing else changed;
* :data:`ISSUE_MESSAGES`, every problem a query can have, in the exact Console copy.

Every value, field name and source name here is untrusted data (#9): it is bound as a JSON
value in a body, escaped in KQL and quoted in a message, never spliced into query text.
"""

from __future__ import annotations

import functools
import ipaddress
import math
import re
import unicodedata
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC
from enum import Enum
from typing import Any, Union

from .entity_fields import (
    DIRECTED_KINDS,
    ENTITY_ROLE_FIELDS,
    KEYWORD_SUBFIELD,
    EntityClause,
    EntityMatch,
    FieldCap,
    exact_value_clause,
    kql_text,
    valid_field_path,
    validate_entity,
)

# --------------------------------------------------------------------------- #
# Limits
# --------------------------------------------------------------------------- #
LOG_QUERY_MAX_CHARS = 2_000
MAX_CONDITIONS = 64
MAX_DEPTH = 8
MAX_LIST = 100
#: The longest value one condition may hold, typed or produced by the serialiser.
CONDITION_VALUE_MAX = 1_024
#: The most leaf clauses one source's compiled body may hold (OpenSearch's default
#: ``indices.query.bool.max_clause_count`` is 1,024).
MAX_COMPILED_CLAUSES = 1_000
MAX_SUGGESTIONS = 3
MAX_ISSUE_SOURCES = 32

OPERATORS = ("AND", "OR", "NOT", "TO")
#: Characters a backslash escapes in a WORD (and a space); before any other character
#: the backslash is kept.
_WORD_ESCAPABLE = frozenset('\\*?"()[]:<> ')
_WORD_END = frozenset('()[]"')
_PRIMARY_END = frozenset(':<>')
_COMPARATORS = (">=", "<=", ">", "<")

# --------------------------------------------------------------------------- #
# Virtual fields (the product's own tokens, compiled per source)
# --------------------------------------------------------------------------- #
#: Entity virtual fields: ``name -> (kind, role)``.
ENTITY_VIRTUAL: dict[str, tuple[str, str]] = {
    "@ip": ("ip", "any"), "@user": ("user", "any"), "@host": ("host", "any"),
    "@domain": ("domain", "any"), "@hash": ("hash", "any"), "@url": ("url", "any"),
}
for _kind in sorted(DIRECTED_KINDS):
    for _role in ("source", "destination"):
        ENTITY_VIRTUAL[f"@{_kind}.{_role}"] = (_kind, _role)
del _kind, _role

#: Every virtual field with the hint the Console's autocomplete shows.
VIRTUAL_HINTS: dict[str, str] = {
    "@source": "A source, by id or name",
    "@role": "events or alerts",
    "@feed": "A feed id",
    "@level": "info, low, medium, high or critical; also @level>=high",
    "@rule": "A rule, exactly as named",
    "@ip": "An address or a network, in any role",
    "@ip.source": "An address or a network, as the source",
    "@ip.destination": "An address or a network, as the destination",
    "@user": "A user, in any role",
    "@user.source": "A user, as the one acting",
    "@user.destination": "A user, as the target",
    "@host": "A host name, in any role",
    "@domain": "A domain, in any role",
    "@domain.source": "A domain, as the source",
    "@domain.destination": "A domain, as the destination",
    "@hash": "A file hash (MD5, SHA-1 or SHA-256)",
    "@url": "A full URL",
}
VIRTUAL_FIELDS: frozenset[str] = frozenset(VIRTUAL_HINTS)

LEVELS: tuple[str, ...] = ("info", "low", "medium", "high", "critical")
ROLES: tuple[str, ...] = ("events", "alerts")

# --------------------------------------------------------------------------- #
# Field policies
# --------------------------------------------------------------------------- #
class FieldPolicy(str, Enum):
    """Which real fields a query may name: any field a source has (people), or only
    the fixed ECS list a model may search (HUNT-05 adopts it)."""

    PEOPLE = "people"
    MODEL = "model"


_MODEL_EXTRA = (
    # The Round 18 group fields (``connectors.base._FIXED_AGGREGATE_PATHS``), fixed here.
    "event.action", "destination.ip", "source.ip", "destination.port", "url.domain",
    "dns.question.name", "url.path", "process.name", "process.parent.name", "file.hash.sha256",
    "event.outcome", "event.category", "source.geo.country_iso_code", "user_agent.original",
    # The ECS fields a model reads most.
    "@timestamp", "event.module", "event.dataset", "event.code", "event.kind", "file.name",
    "file.extension", "http.response.status_code", "network.transport", "network.direction",
    "source.port",
)
MODEL_FIELDS: frozenset[str] = frozenset(
    [f.path for fields in ENTITY_ROLE_FIELDS.values() for f in fields] + list(_MODEL_EXTRA)
)

# --------------------------------------------------------------------------- #
# Issues (exact Console copy; ``{f}`` and ``{v}`` are quoted plain values)
# --------------------------------------------------------------------------- #
ISSUE_MESSAGES: dict[str, tuple[str, str]] = {
    "bad_text": ("error", "The query contains a control character."),
    "too_long": ("error", "A query is at most 2,000 characters."),
    "too_many_conditions": ("error", "A query has at most 64 conditions."),
    "too_deep": ("error", "Brackets nest at most 8 deep."),
    "list_too_long": ("error", "A value list has at most 100 values."),
    "value_too_long": ("error", "A value is at most 1,024 characters."),
    "too_complex": ("error", "This query would send more than 1,000 conditions to {names}. Use fewer values."),
    "unclosed_quote": ("error", "This quote is not closed on the same line."),
    "unclosed_paren": ("error", "This bracket is not closed."),
    "unexpected_paren": ("error", "This closing bracket has no opening one."),
    "missing_value": ("error", "Add a value after the colon, or * to find events that have this field."),
    "missing_operand": ("error", "AND, OR and NOT need a condition on each side."),
    "value_list_and": ("error", "A value list takes OR only, for example user.name:(alice OR bob)."),
    "bad_range": ("error", "Write a range as [low TO high]; use * for an open end."),
    "bad_field_name": ("error", "A field name uses letters, digits, dots, dashes, underscores and @, "
                                "up to 200 characters."),
    "unknown_field": ("error", "No source in this search has a field named {f}. To search for the text "
                               "itself, put it in quotes."),
    "unknown_keyword": ("error", "{f} is not a search keyword. Keywords start with @: @ip, @user, @host, "
                                 "@domain, @hash, @url, @rule, @level, @role, @feed, @source."),
    "unknown_source": ("error", "No source in this search is named {v}."),
    "unknown_feed": ("error", "No source in this search has a feed named {v}."),
    "virtual_pattern": ("error", "{f} takes exact values, not patterns."),
    "virtual_range": ("error", "{f} takes exact values, not ranges. Only @level compares, for example "
                               "@level>=high."),
    "bad_level": ("error", "A level is info, low, medium, high or critical."),
    "bad_role": ("error", "A role is events or alerts."),
    "bad_rule": ("error", "A rule is 1 to 256 characters on one line."),
    "bad_entity": ("error", "{message}"),
    "bad_number": ("error", "{f} holds numbers, and {v} is not a number."),
    "bad_ip": ("error", "{f} holds addresses. Write an address or a network such as 10.0.0.0/8."),
    "bad_date": ("error", "Write a time as 2026-12-12, 2026-12-12T09:30:00Z or now-1h."),
    "bad_boolean": ("error", "{f} holds true or false."),
    "use_range_for_dates": ("error", "{f} is a time. Compare it with > or <, or a range [low TO high]."),
    "range_not_supported": ("error", "Ranges work on numbers and times; {f} holds {family}."),
    "wildcard_not_allowed": ("error", "Patterns with * or ? work on text and keyword fields; {f} holds "
                                      "{family}."),
    "wildcard_on_text": ("error", "{f} is analysed text without an exact copy, so it cannot take a pattern."),
    "wildcard_free_text": ("error", "A pattern needs a field, for example message:fail*."),
    "leading_wildcard": ("error", "A pattern cannot start with * or ?. Put at least one character first."),
    "type_conflict": ("error", "{f} has different types in different indices, so only {f}:* works on it."),
    "field_not_allowed": ("error", "{f} is not on the list of fields the assistant may search."),
    "lowercase_operator": ("warning", "{w} is searched as a word. Write {W} in capitals to combine "
                                      "conditions."),
    "field_absent": ("warning", "{f} is not in {k} of {n} sources ({names}), so this condition matches "
                                "nothing there."),
    "types_unknown": ("warning", "The field types of {names} could not be read, so values are compared "
                                 "exactly as text."),
    "python_match": ("warning", "{names} are searched in Agentic SOC over the events they hold, comparing "
                                "values exactly."),
}

#: The words a family reads as inside a message.
FAMILY_WORDS: dict[str, str] = {
    "keyword": "exact text", "text": "analysed text", "string": "text", "ip": "addresses",
    "number": "numbers", "date": "times", "boolean": "true or false",
    "conflict": "values of different types", "other": "values of another type",
}


def quoted_value(value: Any, limit: int = 120) -> str:
    """A value inside a message: one line of plain text in double quotes, a quote or a
    backslash inside escaped, cut with an ellipsis past ``limit`` characters."""
    text = "".join(ch if ch.isprintable() else "�" for ch in str(value))
    if len(text) > limit:
        text = text[: limit - 1] + "…"
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def names_text(names: Sequence[str]) -> str:
    """Up to three source names, then "and {r} more"."""
    shown = ["".join(ch if ch.isprintable() else "�" for ch in str(n)) for n in names]
    if len(shown) <= 3:
        if len(shown) <= 1:
            return shown[0] if shown else ""
        return ", ".join(shown[:-1]) + " and " + shown[-1]
    return ", ".join(shown[:3]) + f" and {len(shown) - 3} more"


@dataclass
class Issue:
    """One problem or note; positions are UTF-16 code units of the query, ``end``
    exclusive (converted from code points by :func:`parse`)."""

    code: str
    message: str
    start: int = 0
    end: int = 0
    severity: str = "error"
    source_ids: list[str] = field(default_factory=list)
    suggestions: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {"code": self.code, "message": self.message, "start": self.start, "end": self.end,
                "severity": self.severity, "source_ids": list(self.source_ids),
                "suggestions": list(self.suggestions)}


def make_issue(code: str, start: int = 0, end: int = 0, **params: Any) -> Issue:
    """An :class:`Issue` with its exact message (code point positions; :func:`parse` and
    :func:`check_query` convert them)."""
    severity, template = ISSUE_MESSAGES[code]
    values = {k: v for k, v in params.items() if k not in ("source_ids", "suggestions")}
    message = template.format(**values) if values or "{" in template else template
    return Issue(code, message, start, end, severity, list(params.get("source_ids") or [])[:MAX_ISSUE_SOURCES],
                 list(params.get("suggestions") or [])[:MAX_SUGGESTIONS])


# --------------------------------------------------------------------------- #
# The AST
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class Value:
    """One value as read: ``text`` unescaped (a pattern's wildcards as ``*`` and ``?``),
    ``raw`` as typed (a phrase with its quotes), ``parts`` the pattern's pieces
    (``("lit", text)``, ``("star", "*")``, ``("one", "?")``) or ``None``."""

    text: str
    raw: str
    phrase: bool
    parts: tuple[tuple[str, str], ...] | None
    start: int
    end: int

    @property
    def pattern(self) -> bool:
        return self.parts is not None

    @property
    def open_end(self) -> bool:
        return not self.phrase and self.raw == "*"


@dataclass(frozen=True)
class FieldName:
    name: str
    start: int
    end: int

    @property
    def virtual(self) -> bool:
        return self.name in VIRTUAL_FIELDS


@dataclass(frozen=True)
class Cond:
    """``field:value``, ``field:(a OR b)``, ``field:*``, ``field >= v`` or
    ``field:[low TO high]``."""

    field: FieldName
    op: str                       # values | exists | cmp | range
    values: tuple[Value, ...] = ()
    listed: bool = False          # the value-list form
    cmp: str | None = None
    low: Value | None = None
    high: Value | None = None
    start: int = 0
    end: int = 0


@dataclass(frozen=True)
class Text:
    value: Value
    start: int = 0
    end: int = 0


@dataclass(frozen=True)
class Not:
    item: Node
    minus: bool = False
    start: int = 0
    end: int = 0


@dataclass(frozen=True)
class And:
    items: tuple[Node, ...]
    start: int = 0
    end: int = 0


@dataclass(frozen=True)
class Or:
    items: tuple[Node, ...]
    start: int = 0
    end: int = 0


Node = Union[Cond, Text, Not, And, Or]


def walk(node: Node | None) -> Iterable[Node]:
    """Every node of a tree, parents first."""
    if node is None:
        return
    yield node
    if isinstance(node, Not):
        yield from walk(node.item)
    elif isinstance(node, (And, Or)):
        for item in node.items:
            yield from walk(item)


def conditions(node: Node | None) -> list[Cond]:
    return [n for n in walk(node) if isinstance(n, Cond)]


# --------------------------------------------------------------------------- #
# Parse result
# --------------------------------------------------------------------------- #
@dataclass
class ParsedQuery:
    q: str
    ast: Node | None
    issues: list[Issue]
    tokens: list[dict[str, Any]]
    normalised: str
    top_or: bool
    conjuncts: list[dict[str, Any]]
    entity: dict[str, Any] | None
    fields: list[str]
    #: Code point index to UTF-16 offset (``len(q) + 1`` entries).
    utf16: list[int] = field(default_factory=list, repr=False)

    @property
    def ok(self) -> bool:
        return not any(i.severity == "error" for i in self.issues)

    def to_utf16(self, index: int) -> int:
        if not self.utf16:
            return index
        return self.utf16[max(0, min(index, len(self.utf16) - 1))]

    def as_dict(self) -> dict[str, Any]:
        return {"q": self.q, "ok": self.ok, "normalised": self.normalised,
                "issues": [i.as_dict() for i in self.issues], "tokens": list(self.tokens),
                "entity": dict(self.entity) if self.entity else None, "fields": list(self.fields),
                "top_or": self.top_or, "conjuncts": [dict(c) for c in self.conjuncts]}


def _utf16_offsets(q: str) -> list[int]:
    out = [0]
    total = 0
    for ch in q:
        total += 2 if ord(ch) > 0xFFFF else 1
        out.append(total)
    return out


def _is_control(ch: str) -> bool:
    return unicodedata.category(ch).startswith("C") and ch not in "\t\r\n"


# --------------------------------------------------------------------------- #
# The parser
# --------------------------------------------------------------------------- #
class _Parser:
    def __init__(self, q: str) -> None:
        self.q = q
        self.n = len(q)
        self.i = 0
        self.issues: list[Issue] = []
        self.tokens: list[tuple[int, int, str]] = []
        self.count = 0
        self.depth = 0
        self._flagged: set[str] = set()

    # ----- helpers -----
    def issue(self, code: str, start: int, end: int, **params: Any) -> None:
        self.issues.append(make_issue(code, start, max(end, start), **params))

    def once(self, code: str, start: int, end: int, **params: Any) -> None:
        if code not in self._flagged:
            self._flagged.add(code)
            self.issue(code, start, end, **params)

    def token(self, start: int, end: int, kind: str) -> None:
        if end > start:
            self.tokens.append((start, end, kind))

    def ws(self) -> None:
        while self.i < self.n and self.q[self.i].isspace():
            self.i += 1

    def at_end(self) -> bool:
        return self.i >= self.n

    def peek_operator(self, at: int | None = None) -> str | None:
        i = self.i if at is None else at
        for word in OPERATORS:
            if self.q.startswith(word, i):
                after = i + len(word)
                if after >= self.n or self.q[after].isspace() or self.q[after] in _WORD_END:
                    return word
        return None

    def ends_operand(self) -> bool:
        """At the end, a closing bracket, or an AND/OR: no condition follows."""
        return self.at_end() or self.q[self.i] == ")" or self.peek_operator() in ("AND", "OR")

    def count_condition(self, start: int, end: int) -> None:
        self.count += 1
        if self.count > MAX_CONDITIONS:
            self.once("too_many_conditions", start, end)

    # ----- grammar -----
    def parse(self) -> Node | None:
        self.ws()
        if self.at_end():
            return None
        items: list[Node] = []
        node = self.parse_or()
        if node is not None:
            items.append(node)
        while True:
            self.ws()
            if self.at_end():
                break
            if self.q[self.i] == ")":
                self.issue("unexpected_paren", self.i, self.i + 1)
                self.token(self.i, self.i + 1, "paren")
                self.i += 1
                continue
            more = self.parse_or()
            if more is not None:
                items.append(more)
        if not items:
            return None
        if len(items) == 1:
            return items[0]
        return And(tuple(items), items[0].start, items[-1].end)

    def parse_or(self) -> Node | None:
        items: list[Node] = []
        first = self.parse_and()
        if first is not None:
            items.append(first)
        while True:
            self.ws()
            if self.peek_operator() != "OR":
                break
            op_start = self.i
            self.token(self.i, self.i + 2, "operator")
            self.i += 2
            self.ws()
            if not items or self.ends_operand():
                self.issue("missing_operand", op_start, op_start + 2)
                if self.peek_operator() in ("AND", "OR"):
                    continue
                break
            nxt = self.parse_and()
            if nxt is not None:
                items.append(nxt)
        if not items:
            return None
        if len(items) == 1:
            return items[0]
        return Or(tuple(items), items[0].start, items[-1].end)

    def parse_and(self) -> Node | None:
        items: list[Node] = []
        self.ws()
        while self.peek_operator() in ("AND", "OR"):
            word = self.peek_operator() or ""
            self.issue("missing_operand", self.i, self.i + len(word))
            self.token(self.i, self.i + len(word), "operator")
            self.i += len(word)
            self.ws()
        first = self.parse_not()
        if first is not None:
            items.append(first)
        while True:
            self.ws()
            if self.at_end() or self.q[self.i] == ")":
                break
            word = self.peek_operator()
            if word == "OR":
                break
            if word == "AND":
                op_start = self.i
                self.token(self.i, self.i + 3, "operator")
                self.i += 3
                self.ws()
                if not items or self.ends_operand():
                    self.issue("missing_operand", op_start, op_start + 3)
                    continue
            before = self.i
            nxt = self.parse_not()
            if nxt is not None:
                items.append(nxt)
            if self.i == before:  # never loop without consuming
                self.i += 1
        if not items:
            return None
        if len(items) == 1:
            return items[0]
        return And(tuple(items), items[0].start, items[-1].end)

    def parse_not(self) -> Node | None:
        self.ws()
        if self.at_end():
            return None
        start = self.i
        if self.peek_operator() == "NOT":
            self.token(self.i, self.i + 3, "operator")
            self.i += 3
            self.ws()
            if self.ends_operand():
                self.issue("missing_operand", start, start + 3)
                return None
            inner = self.parse_not()
            return Not(inner, False, start, inner.end) if inner is not None else None
        if self.q[self.i] == "-":
            nxt = self.q[self.i + 1] if self.i + 1 < self.n else ""
            if not nxt or nxt.isspace() or nxt == ")":
                self.issue("missing_operand", start, start + 1)
                self.i += 1
                return None
            self.token(self.i, self.i + 1, "operator")
            self.i += 1
            inner = self.parse_primary()
            return Not(inner, True, start, inner.end) if inner is not None else None
        return self.parse_primary()

    def parse_primary(self) -> Node | None:
        self.ws()
        if self.at_end():
            return None
        start = self.i
        ch = self.q[start]
        if ch == "(":
            return self.parse_group()
        if ch == ")":
            self.issue("unexpected_paren", start, start + 1)
            self.token(start, start + 1, "paren")
            self.i += 1
            return None
        if ch == '"':
            value = self.read_phrase()
            if value is None:
                return None
            self.token(value.start, value.end, "text")
            self.count_condition(value.start, value.end)
            return Text(value, value.start, value.end)
        if ch in "[]":
            self.issue("bad_range", start, start + 1)
            self.i += 1
            return None
        if ch in _PRIMARY_END:
            self.issue("bad_field_name", start, start + 1)
            self.i += 1
            return None
        word = self.read_word(primary=True)
        j = self.i
        while j < self.n and self.q[j].isspace():
            j += 1
        if j < self.n and self.q[j] == ":":
            return self.parse_field(word, j)
        if j < self.n and self.q[j] in "<>":
            return self.parse_comparison(word, j)
        # Free text.
        self.token(word.start, word.end, "text")
        self.count_condition(word.start, word.end)
        if word.raw.upper() in ("AND", "OR", "NOT") and word.raw not in OPERATORS:
            self.issue("lowercase_operator", word.start, word.end, w=quoted_value(word.raw), W=word.raw.upper())
        if word.pattern:
            self.issue("wildcard_free_text", word.start, word.end)
        return Text(word, word.start, word.end)

    def parse_group(self) -> Node | None:
        open_at = self.i
        self.token(open_at, open_at + 1, "paren")
        self.i += 1
        self.depth += 1
        if self.depth > MAX_DEPTH:
            self.once("too_deep", open_at, open_at + 1)
        self.ws()
        if self.at_end():
            self.issue("unclosed_paren", open_at, open_at + 1)
            self.depth -= 1
            return None
        if self.q[self.i] == ")":
            self.issue("missing_operand", open_at, self.i + 1)
            self.token(self.i, self.i + 1, "paren")
            self.i += 1
            self.depth -= 1
            return None
        inner = self.parse_or()
        self.ws()
        self.depth -= 1
        if not self.at_end() and self.q[self.i] == ")":
            self.token(self.i, self.i + 1, "paren")
            self.i += 1
            return replace(inner, start=open_at, end=self.i) if inner is not None else None
        self.issue("unclosed_paren", open_at, open_at + 1)
        return inner

    # ----- lexing -----
    def read_phrase(self) -> Value | None:
        start = self.i
        self.i += 1
        buf: list[str] = []
        while self.i < self.n:
            ch = self.q[self.i]
            if ch in "\r\n":
                self.issue("unclosed_quote", start, self.i)
                return None
            if ch == "\\" and self.i + 1 < self.n and self.q[self.i + 1] in '"\\':
                buf.append(self.q[self.i + 1])
                self.i += 2
                continue
            if ch == '"':
                self.i += 1
                text = "".join(buf)
                if len(text) > CONDITION_VALUE_MAX:
                    self.issue("value_too_long", start, self.i)
                return Value(text, self.q[start:self.i], True, None, start, self.i)
            buf.append(ch)
            self.i += 1
        self.issue("unclosed_quote", start, self.n)
        return None

    def read_word(self, *, primary: bool) -> Value:
        start = self.i
        lit: list[str] = []
        parts: list[tuple[str, str]] = []
        text: list[str] = []
        pattern = False
        while self.i < self.n:
            ch = self.q[self.i]
            if ch == "\\":
                nxt = self.q[self.i + 1] if self.i + 1 < self.n else ""
                if nxt and nxt in _WORD_ESCAPABLE:
                    lit.append(nxt)
                    text.append(nxt)
                    self.i += 2
                    continue
                lit.append("\\")
                text.append("\\")
                self.i += 1
                continue
            if ch.isspace() or ch in _WORD_END or (primary and ch in _PRIMARY_END):
                break
            if ch in "*?":
                if lit:
                    parts.append(("lit", "".join(lit)))
                    lit = []
                parts.append(("star", "*") if ch == "*" else ("one", "?"))
                text.append(ch)
                pattern = True
                self.i += 1
                continue
            lit.append(ch)
            text.append(ch)
            self.i += 1
        if lit:
            parts.append(("lit", "".join(lit)))
        joined = "".join(text)
        if len(joined) > CONDITION_VALUE_MAX:
            self.issue("value_too_long", start, self.i)
        return Value(joined, self.q[start:self.i], False, tuple(parts) if pattern else None, start, self.i)

    def read_value(self) -> Value | None:
        """A PHRASE or a value-position WORD at the cursor (``None`` when none starts)."""
        if self.at_end():
            return None
        ch = self.q[self.i]
        if ch == '"':
            return self.read_phrase()
        if ch.isspace() or ch in _WORD_END:
            return None
        word = self.read_word(primary=False)
        if word.pattern and word.parts and word.parts[0][0] != "lit" and word.raw != "*":
            self.issue("leading_wildcard", word.start, word.end)
        return word

    # ----- conditions -----
    def field_name(self, word: Value) -> FieldName | None:
        name = word.text
        if word.pattern or word.raw != word.text or not (name in VIRTUAL_FIELDS or valid_field_path(name)):
            self.issue("bad_field_name", word.start, word.end)
            return None
        self.token(word.start, word.end, "keyword" if name.startswith("@") and name in VIRTUAL_FIELDS
                   else "field")
        return FieldName(name, word.start, word.end)

    def parse_field(self, word: Value, colon: int) -> Node | None:
        fname = self.field_name(word)
        self.i = colon + 1
        self.ws()
        start = word.start
        if self.at_end() or self.q[self.i] in ")]":
            self.issue("missing_value", start, self.i)
            return None
        ch = self.q[self.i]
        if ch == "*" and (self.i + 1 >= self.n or self.q[self.i + 1].isspace() or self.q[self.i + 1] == ")"):
            self.token(self.i, self.i + 1, "value")
            self.i += 1
            self.count_condition(start, self.i)
            return Cond(fname, "exists", start=start, end=self.i) if fname else None
        if ch == "(":
            return self.parse_value_list(fname, start)
        if ch == "[":
            return self.parse_range(fname, start)
        value = self.read_value()
        if value is None:
            self.issue("missing_value", start, self.i)
            return None
        self.token(value.start, value.end, "value")
        self.count_condition(start, value.end)
        return Cond(fname, "values", (value,), start=start, end=value.end) if fname else None

    def parse_value_list(self, fname: FieldName | None, start: int) -> Node | None:
        open_at = self.i
        self.token(open_at, open_at + 1, "paren")
        self.i += 1
        values: list[Value] = []
        closed = False
        while True:
            self.ws()
            if self.at_end():
                break
            if self.q[self.i] == ")":
                self.token(self.i, self.i + 1, "paren")
                self.i += 1
                closed = True
                break
            if values:
                word = self.peek_operator()
                if word == "OR":
                    self.token(self.i, self.i + 2, "operator")
                    self.i += 2
                    self.ws()
                elif word in ("AND", "NOT"):
                    self.issue("value_list_and", self.i, self.i + len(word))
                    self.token(self.i, self.i + len(word), "operator")
                    self.i += len(word)
                    self.ws()
                else:
                    self.issue("value_list_and", self.i, self.i + 1)
                if self.at_end():
                    break
                if self.q[self.i] == ")":
                    self.issue("missing_value", start, self.i)
                    continue
            if self.q[self.i] in "([]":
                self.issue("missing_value", self.i, self.i + 1)
                self.i += 1
                continue
            value = self.read_value()
            if value is None:
                self.issue("missing_value", start, self.i)
                self.i += 1
                continue
            self.token(value.start, value.end, "value")
            values.append(value)
            if len(values) > MAX_LIST:
                self.once("list_too_long", value.start, value.end)
        if not closed:
            self.issue("unclosed_paren", open_at, open_at + 1)
        if not values:
            if closed:
                self.issue("missing_value", start, self.i)
            return None
        self.count_condition(start, self.i)
        return Cond(fname, "values", tuple(values), listed=True, start=start, end=self.i) if fname else None

    def parse_range(self, fname: FieldName | None, start: int) -> Node | None:
        open_at = self.i
        self.token(open_at, open_at + 1, "paren")
        self.i += 1
        self.ws()
        low = self.read_value()
        self.ws()
        ok = low is not None and self.peek_operator() == "TO"
        high = None
        if ok:
            self.token(self.i, self.i + 2, "operator")
            self.i += 2
            self.ws()
            high = self.read_value()
            self.ws()
            ok = high is not None and not self.at_end() and self.q[self.i] == "]"
        if not ok:
            close = self.q.find("]", self.i)
            end = close + 1 if close >= 0 else self.n
            self.issue("bad_range", open_at, end)
            self.i = end
            return None
        self.token(self.i, self.i + 1, "paren")
        self.i += 1
        for value in (low, high):
            if value is not None:
                self.token(value.start, value.end, "value")
        self.count_condition(start, self.i)
        return Cond(fname, "range", low=low, high=high, start=start, end=self.i) if fname else None

    def parse_comparison(self, word: Value, at: int) -> Node | None:
        fname = self.field_name(word)
        self.i = at
        cmp = next(c for c in _COMPARATORS if self.q.startswith(c, at))
        self.token(at, at + len(cmp), "comparator")
        self.i = at + len(cmp)
        self.ws()
        value = self.read_value()
        if value is None:
            self.issue("missing_value", word.start, self.i)
            return None
        self.token(value.start, value.end, "value")
        self.count_condition(word.start, value.end)
        return Cond(fname, "cmp", (value,), cmp=cmp, start=word.start, end=value.end) if fname else None


def _prescan(q: str) -> Issue | None:
    """``too_long``, or the first control character outside a phrase (``bad_text``)."""
    if len(q) > LOG_QUERY_MAX_CHARS:
        return make_issue("too_long", LOG_QUERY_MAX_CHARS, len(q))
    in_phrase = False
    i = 0
    while i < len(q):
        ch = q[i]
        if in_phrase:
            if ch == "\\" and i + 1 < len(q) and q[i + 1] in '"\\':
                i += 2
                continue
            if ch == '"' or ch in "\r\n":
                in_phrase = False
        elif ch == '"':
            in_phrase = True
        elif ch == "\\" and i + 1 < len(q):
            if _is_control(q[i + 1]):
                return make_issue("bad_text", i + 1, i + 2)
            i += 2
            continue
        elif _is_control(ch):
            return make_issue("bad_text", i, i + 1)
        i += 1
    return None


def parse(q: str) -> ParsedQuery:
    """Parse a query (syntax only; :func:`check_query` validates it against the sources).
    Positions in the result are UTF-16 code units."""
    q = "" if q is None else str(q)
    utf16 = _utf16_offsets(q)
    early = _prescan(q)
    if early is not None:
        parsed = ParsedQuery(q, None, [early], [], "", False, [], None, [], utf16)
        _convert_positions(parsed)
        return parsed
    p = _Parser(q)
    ast = p.parse()
    tokens = [{"start": s, "end": e, "kind": k} for s, e, k in sorted(p.tokens)]
    top_or = isinstance(ast, Or) or any(i.code == "lowercase_operator" for i in p.issues)
    parsed = ParsedQuery(
        q=q, ast=ast, issues=p.issues, tokens=tokens, normalised=normalise(ast), top_or=top_or,
        conjuncts=_conjuncts(ast), entity=_entity_term(ast), fields=_real_fields(ast), utf16=utf16,
    )
    _convert_positions(parsed)
    return parsed


def _convert_positions(parsed: ParsedQuery) -> None:
    conv = parsed.to_utf16
    for issue in parsed.issues:
        issue.start, issue.end = conv(issue.start), conv(issue.end)
    for token in parsed.tokens:
        token["start"], token["end"] = conv(token["start"]), conv(token["end"])
    for item in parsed.conjuncts:
        item["start"], item["end"] = conv(item["start"]), conv(item["end"])
    if parsed.entity:
        parsed.entity["start"], parsed.entity["end"] = conv(parsed.entity["start"]), conv(parsed.entity["end"])


# --------------------------------------------------------------------------- #
# Normalised form, conjuncts, the entity term
# --------------------------------------------------------------------------- #
def _value_text(value: Value) -> str:
    if value.phrase:
        return '"' + value.text.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return value.raw


def _print(node: Node | None, parent: str = "") -> str:
    if node is None:
        return ""
    if isinstance(node, Or):
        text = " OR ".join(_print(item, "or") for item in node.items)
        return f"({text})" if parent in ("and", "not") else text
    if isinstance(node, And):
        text = " AND ".join(_print(item, "and") for item in node.items)
        return f"({text})" if parent == "not" else text
    if isinstance(node, Not):
        return "NOT " + _print(node.item, "not")
    if isinstance(node, Text):
        return _value_text(node.value)
    name = node.field.name if node.field is not None else ""
    if node.op == "exists":
        return f"{name}:*"
    if node.op == "cmp":
        return f"{name} {node.cmp} {_value_text(node.values[0])}"
    if node.op == "range":
        return f"{name}:[{_value_text(node.low)} TO {_value_text(node.high)}]"  # type: ignore[arg-type]
    if node.listed:
        return f"{name}:(" + " OR ".join(_value_text(v) for v in node.values) + ")"
    return f"{name}:{_value_text(node.values[0])}"


def normalise(ast: Node | None) -> str:
    """The normalised form: one space between tokens, operators in capitals, adjacency
    written AND, ``-x`` written ``NOT x``, brackets only where precedence needs them."""
    return _print(ast)


def _single_value(cond: Cond) -> Value | None:
    if cond.op == "values" and not cond.listed and len(cond.values) == 1 and not cond.values[0].pattern:
        return cond.values[0]
    return None


def _conjuncts(ast: Node | None) -> list[dict[str, Any]]:
    if ast is None or isinstance(ast, Or):
        return []
    items = ast.items if isinstance(ast, And) else (ast,)
    out: list[dict[str, Any]] = []
    for item in items:
        negated = isinstance(item, Not)
        inner = item.item if negated else item
        entry: dict[str, Any] = {"start": item.start, "end": item.end, "negated": negated, "field": None,
                                 "value": None}
        if isinstance(inner, Cond) and inner.field is not None:
            value = _single_value(inner)
            if value is not None:
                entry["field"], entry["value"] = inner.field.name, value.text
        out.append(entry)
    return out


def _entity_term(ast: Node | None) -> dict[str, Any] | None:
    if ast is None or isinstance(ast, Or):
        return None
    items = ast.items if isinstance(ast, And) else (ast,)
    found: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, Cond) or item.field is None or item.field.name not in ENTITY_VIRTUAL:
            continue
        value = _single_value(item)
        if value is None:
            continue
        kind, role = ENTITY_VIRTUAL[item.field.name]
        match = validate_entity(kind, value.text, role)
        if isinstance(match, str):
            continue
        found.append({"kind": match.kind, "value": match.value, "role": match.role, "start": item.start,
                      "end": item.end})
    return found[0] if len(found) == 1 else None


def entity_match_of(parsed: ParsedQuery) -> EntityMatch | None:
    """The one top-level entity term as an :class:`EntityMatch` (``None`` without one)."""
    if not parsed.entity:
        return None
    return EntityMatch(kind=parsed.entity["kind"], value=parsed.entity["value"], role=parsed.entity["role"])


def _real_fields(ast: Node | None) -> list[str]:
    out: list[str] = []
    for cond in conditions(ast):
        if cond.field is not None and not cond.field.virtual and cond.field.name not in out:
            out.append(cond.field.name)
    return out


# --------------------------------------------------------------------------- #
# Condition text: the one way a value becomes query text (4.2a)
# --------------------------------------------------------------------------- #
def _servable_value(value: Any) -> bool:
    if not isinstance(value, str) or value == "" or len(value) > CONDITION_VALUE_MAX:
        return False
    return not any(ch in "  " or unicodedata.category(ch).startswith("C") for ch in value)


def _servable_field(name: Any) -> bool:
    return isinstance(name, str) and (name in VIRTUAL_FIELDS or valid_field_path(name))


def _phrase(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def condition_text(field_name: Any, value: Any, *, negate: bool = False) -> str | None:
    """``field:"value"`` (or ``NOT field:"value"``), the value always a quoted phrase;
    ``None`` when the field or the value cannot be searched for (the Console then
    offers Copy only)."""
    if not _servable_field(field_name) or not _servable_value(value):
        return None
    text = f"{field_name}:{_phrase(value)}"
    return f"NOT {text}" if negate else text


def values_text(field_name: Any, values: Sequence[Any], *, negate: bool = False) -> str | None:
    """``field:("a" OR "b")`` for 1 to 100 values (``None`` when any is refused)."""
    if not _servable_field(field_name) or not isinstance(values, (list, tuple)):
        return None
    if not 1 <= len(values) <= MAX_LIST or not all(_servable_value(v) for v in values):
        return None
    text = f"{field_name}:(" + " OR ".join(_phrase(v) for v in values) + ")"
    return f"NOT {text}" if negate else text


# --------------------------------------------------------------------------- #
# Families
# --------------------------------------------------------------------------- #
NUMBER_TYPES = frozenset({"long", "integer", "short", "byte", "double", "float", "half_float", "scaled_float",
                          "unsigned_long"})
KEYWORD_TYPES = frozenset({"keyword", "constant_keyword", "wildcard"})
TEXT_TYPES = frozenset({"text", "match_only_text"})
DATE_TYPES = frozenset({"date", "date_nanos"})


def grammar_family(cap: FieldCap | None) -> str | None:
    """The grammar family of a field, read from every mapping type it has: number,
    keyword, text, string (keyword with text), date, ip, boolean, other (one type the
    grammar has no rule for) or conflict. ``None`` for an unknown field. An ``unmapped``
    type (a capability read with unmapped fields included) is ignored."""
    if cap is None:
        return None
    types = {t for t in cap.types if t != "unmapped"}
    if not types:
        return "other"
    if types <= NUMBER_TYPES:
        return "number"
    if types <= KEYWORD_TYPES:
        return "keyword"
    if types <= TEXT_TYPES:
        return "text"
    if types <= DATE_TYPES:
        return "date"
    if types == {"ip"}:
        return "ip"
    if types == {"boolean"}:
        return "boolean"
    if types <= KEYWORD_TYPES | TEXT_TYPES:
        return "string"
    if len(types) == 1:
        return "other"
    return "conflict"


def infer_family(value: Any, path: str = "") -> str:
    """A field's family from one held value (a push ring or a Demo adapter has no
    mapping): as the in-memory client infers it, so every string is a keyword."""
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if path == "ip" or path.endswith(".ip"):
        try:
            ipaddress.ip_address(str(value).strip())
            return "ip"
        except ValueError:
            return "keyword"
    return "keyword"


_NUMBER_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")
_NOW_RE = re.compile(r"^now(?:-(\d{1,9})([smhdw]))?$")
_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)?(?:Z|[+-]\d{2}:?\d{2})?$")
_UNIT_MS = {"s": 1_000, "m": 60_000, "h": 3_600_000, "d": 86_400_000, "w": 604_800_000}


def as_number(text: str) -> int | float | None:
    if not _NUMBER_RE.match(text.strip()):
        return None
    try:
        if re.match(r"^[+-]?\d+$", text.strip()):
            return int(text.strip())
        value = float(text.strip())
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def as_ip(text: str) -> str | None:
    """The normalised address or network, or ``None``."""
    raw = text.strip()
    try:
        if "/" in raw:
            net = ipaddress.ip_network(raw, strict=False)
            return net.with_prefixlen if net.prefixlen != net.max_prefixlen else str(net.network_address)
        return str(ipaddress.ip_address(raw))
    except ValueError:
        return None


def as_millis(text: str, now_ms: int) -> int | None:
    """``now``, ``now-<n><s|m|h|d|w>`` (against ``now_ms``) or an ISO-8601 date or
    instant, as epoch milliseconds; ``None`` otherwise."""
    raw = text.strip()
    m = _NOW_RE.match(raw)
    if m:
        if m.group(1) is None:
            return int(now_ms)
        return int(now_ms) - int(m.group(1)) * _UNIT_MS[m.group(2)]
    if not _ISO_RE.match(raw):
        return None
    from ..utils import parse_es_timestamp

    dt = parse_es_timestamp(raw)
    if dt is None:
        return None
    return int(dt.timestamp() * 1000)


def as_boolean(text: str) -> bool | None:
    low = text.strip().lower()
    return True if low == "true" else False if low == "false" else None


# --------------------------------------------------------------------------- #
# Validation against the sources
# --------------------------------------------------------------------------- #
@dataclass
class SourceInfo:
    """What the grammar knows about one target source."""

    source_id: str
    source_name: str = ""
    caps: Mapping[str, FieldCap] | None = None
    mode: str = "native"                  # native | ring
    has_feeds: bool = False
    feed_roles: Mapping[str, str] = field(default_factory=dict)   # feed id -> role

    @property
    def name(self) -> str:
        return self.source_name or self.source_id


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def suggest_fields(name: str, known: Iterable[str]) -> list[str]:
    """Up to three field names at the smallest edit distance (ties alphabetical)."""
    ranked = sorted({k for k in known if k}, key=lambda k: (_levenshtein(name, k), k))
    if not ranked:
        return []
    best = _levenshtein(name, ranked[0])
    if best > max(3, len(name) // 3):
        return []
    return [k for k in ranked if _levenshtein(name, k) == best][:MAX_SUGGESTIONS]


def _source_matches(info: SourceInfo, value: str) -> bool:
    return value == info.source_id or value.casefold() == info.name.casefold()


def _values_of(cond: Cond) -> list[Value]:
    if cond.op == "values":
        return list(cond.values)
    if cond.op == "cmp":
        return list(cond.values)
    if cond.op == "range":
        return [v for v in (cond.low, cond.high) if v is not None]
    return []


def _family_issue(cond: Cond, family: str | None, now_ms: int) -> tuple[str, dict[str, Any], Value | None] | None:
    """The first problem of one real-field condition under one family (``None`` when it
    compiles). ``family`` ``None`` means unknown capabilities."""
    f = quoted_value(cond.field.name)
    if cond.op == "exists":
        return None
    if family == "conflict":
        return "type_conflict", {"f": f}, None
    fam_word = FAMILY_WORDS.get(family or "", "values")
    if cond.op == "values":
        for value in cond.values:
            if value.pattern:
                if family in ("ip", "number", "boolean", "other"):
                    return "wildcard_not_allowed", {"f": f, "family": fam_word}, value
                if family == "date":
                    return "use_range_for_dates", {"f": f}, value
                continue
            text = value.text
            if family == "number" and as_number(text) is None:
                return "bad_number", {"f": f, "v": quoted_value(text)}, value
            if family == "ip" and as_ip(text) is None:
                return "bad_ip", {"f": f}, value
            if family == "date":
                return "use_range_for_dates", {"f": f}, value
            if family == "boolean" and as_boolean(text) is None:
                return "bad_boolean", {"f": f}, value
        return None
    # A comparison or a range.
    if family in ("keyword", "text", "string", "ip", "boolean", "other"):
        return "range_not_supported", {"f": f, "family": fam_word}, None
    for value in _values_of(cond):
        if cond.op == "range" and value.open_end:
            continue
        if family == "number" and as_number(value.text) is None:
            return "bad_number", {"f": f, "v": quoted_value(value.text)}, value
        if family == "date" and as_millis(value.text, now_ms) is None:
            return "bad_date", {}, value
        if family is None and as_number(value.text) is None and as_millis(value.text, now_ms) is None:
            return "bad_number", {"f": f, "v": quoted_value(value.text)}, value
    return None


def _virtual_issue(cond: Cond, sources: Sequence[SourceInfo]) -> tuple[str, dict[str, Any], Value | None] | None:
    name = cond.field.name
    f = quoted_value(name)
    if cond.op == "exists":
        return "virtual_pattern", {"f": f}, None
    if name == "@level":
        if cond.op == "range":
            return "virtual_range", {"f": f}, None
        for value in _values_of(cond):
            if value.pattern:
                return "virtual_pattern", {"f": f}, value
            if value.text.strip().lower() not in LEVELS:
                return "bad_level", {}, value
        return None
    if cond.op in ("cmp", "range"):
        return "virtual_range", {"f": f}, None
    for value in cond.values:
        if value.pattern:
            return "virtual_pattern", {"f": f}, value
        text = value.text
        if name == "@role" and text.strip().lower() not in ROLES:
            return "bad_role", {}, value
        if name == "@source" and not any(_source_matches(s, text) for s in sources):
            return "unknown_source", {"v": quoted_value(text)}, value
        if name == "@feed" and not any(text in s.feed_roles for s in sources):
            return "unknown_feed", {"v": quoted_value(text)}, value
        if name == "@rule":
            from ..engine.log_rows import valid_rule_value

            if not valid_rule_value(text):
                return "bad_rule", {}, value
        if name in ENTITY_VIRTUAL:
            kind, role = ENTITY_VIRTUAL[name]
            checked = validate_entity(kind, text, role)
            if isinstance(checked, str):
                message = checked.removeprefix("Invalid input: ")
                message = message[:1].upper() + message[1:]
                return "bad_entity", {"message": message if message.endswith(".") else message + "."}, value
    return None


def check_query(
    parsed: ParsedQuery, sources: Sequence[SourceInfo], *, now_ms: int,
    policy: FieldPolicy = FieldPolicy.PEOPLE,
) -> list[Issue]:
    """Validate a parsed query against the target sources: virtual values, real fields
    (absent everywhere is an error with suggestions, absent somewhere a warning), the
    family rules per source, unknown capabilities and Python matching. Returns the
    issues in UTF-16 positions (the syntax issues are already on ``parsed``)."""
    issues: list[Issue] = []
    ast = parsed.ast
    conv = parsed.to_utf16
    ring_sources = [s for s in sources if s.mode == "ring"]
    unknown_caps = [s for s in sources if s.caps is None]
    known_paths: set[str] = set()
    for s in sources:
        if s.caps:
            known_paths.update(s.caps)
    seen: set[tuple[str, int, int]] = set()
    absent_reported: set[str] = set()

    def add(code: str, start: int, end: int, **params: Any) -> None:
        key = (code, start, end)
        if key in seen:
            return
        seen.add(key)
        issue = make_issue(code, start, end, **params)
        issue.start, issue.end = conv(issue.start), conv(issue.end)
        issues.append(issue)

    for cond in conditions(ast):
        if cond.field is None:
            continue
        name = cond.field.name
        span = (cond.start, cond.end)
        if cond.field.virtual:
            problem = _virtual_issue(cond, sources)
            if problem is not None:
                code, params, at = problem
                start, end = (at.start, at.end) if at is not None else span
                add(code, start, end, **params)
            continue
        if policy == FieldPolicy.MODEL and name not in MODEL_FIELDS:
            add("field_not_allowed", cond.field.start, cond.field.end, f=quoted_value(name))
            continue
        present = [s for s in sources if s.caps is not None and name in s.caps]
        absent = [s for s in sources if s.caps is not None and name not in s.caps]
        if not present and not unknown_caps:
            if name.startswith("@"):
                add("unknown_keyword", cond.field.start, cond.field.end, f=quoted_value(name))
            else:
                add("unknown_field", cond.field.start, cond.field.end, f=quoted_value(name),
                    suggestions=suggest_fields(name, known_paths))
            continue
        if absent and name not in absent_reported:
            # Once per field, for all such sources, on its first condition.
            absent_reported.add(name)
            add("field_absent", cond.field.start, cond.field.end, f=quoted_value(name), k=len(absent),
                n=len(sources), names=names_text([s.name for s in absent]),
                source_ids=[s.source_id for s in absent])
        by_problem: dict[tuple[str, int, int], tuple[dict[str, Any], list[str]]] = {}
        families: list[tuple[SourceInfo, str | None]] = [(s, grammar_family(s.caps.get(name))) for s in present]
        families += [(s, None) for s in unknown_caps]
        for info, family in families:
            problem = _family_issue(cond, family, parsed_now(now_ms))
            if problem is None:
                if family == "text" and any(v.pattern for v in _values_of(cond)):
                    caps = info.caps or {}
                    if grammar_family(caps.get(f"{name}.{KEYWORD_SUBFIELD}")) not in ("keyword",):
                        key = ("wildcard_on_text", cond.field.start, cond.end)
                        by_problem.setdefault(key, ({"f": quoted_value(name)}, []))[1].append(info.source_id)
                continue
            code, params, at = problem
            start, end = (at.start, at.end) if at is not None else span
            by_problem.setdefault((code, start, end), (params, []))[1].append(info.source_id)
        for (code, start, end), (params, ids) in by_problem.items():
            add(code, start, end, source_ids=ids, **params)
    if unknown_caps and ast is not None and (parsed.fields or any(isinstance(n, Cond) for n in walk(ast))):
        add("types_unknown", 0, 0, names=names_text([s.name for s in unknown_caps]),
            source_ids=[s.source_id for s in unknown_caps])
    if ring_sources and ast is not None:
        add("python_match", 0, 0, names=names_text([s.name for s in ring_sources]),
            source_ids=[s.source_id for s in ring_sources])
    return issues


def parsed_now(now_ms: int) -> int:
    return int(now_ms)


# --------------------------------------------------------------------------- #
# Compile (the Elasticsearch family)
# --------------------------------------------------------------------------- #
class _All:
    def __repr__(self) -> str:  # pragma: no cover
        return "MATCH_ALL"


@dataclass(frozen=True)
class _None:
    reason: str = "The query cannot match anything here."


MATCH_ALL = _All()
Compiledish = Union[dict, _All, _None]
NOTHING_REASON = "The query cannot match anything here."


@dataclass
class CompileContext:
    """Everything one source's compile needs, resolved by the caller beforehand (the
    capabilities, the entity clauses, the index lists of its feeds)."""

    source_id: str
    source_name: str = ""
    caps: Mapping[str, FieldCap] | None = None
    prefs: Any = None
    scale_max: float = 100.0
    push_role: str | None = None
    role_indices: dict[str, list[str]] | None = None
    feed_indices: dict[str, list[str]] | None = None
    entities: dict[EntityMatch, EntityClause] = field(default_factory=dict)
    free_text_fields: list[str] = field(default_factory=list)
    now_ms: int = 0
    has_feeds: bool = False
    feed_roles: Mapping[str, str] = field(default_factory=dict)
    #: Python evaluation: ``(kind, role) -> entity fields`` (the source's own list).
    entity_fields: Callable[[str, str], Any] | None = None
    #: The source is matched in Python (a push ring): ``@role`` and the entity keywords
    #: are decided per row by :func:`evaluate`, never refused here, since a ring has no
    #: feeds and no entity clauses but its rows carry a role and the entity fields.
    python_eval: bool = False
    #: Round 21 (FIX-D10): the feeds' own rule fields ``@rule`` also matches on each feed's
    #: own indices (``connectors.elastic.FeedRuleScope``), read by the caller beforehand.
    rule_scopes: tuple[Any, ...] = ()


@dataclass
class Compiled:
    clause: dict[str, Any] | None          # None: match everything
    kql: str | None
    warnings: list[Issue]
    matches_nothing: bool
    skipped_reason: str | None
    clause_count: int


@dataclass
class _Out:
    clause: Compiledish
    kql: str | None


def _kql_pattern(value: Value) -> str | None:
    if value.parts is None:
        return None
    out: list[str] = []
    for kind, text in value.parts:
        if kind == "one":
            return None
        if kind == "star":
            out.append("*")
            continue
        for ch in text:
            out.append("\\" + ch if ch in '\\():<>"*{}' or ch.isspace() else ch)
    return "".join(out)


def _wildcard_value(value: Value) -> str:
    """An Elasticsearch ``wildcard`` value: literal ``\\``, ``*`` and ``?`` escaped."""
    out: list[str] = []
    for kind, text in value.parts or ():
        if kind == "star":
            out.append("*")
        elif kind == "one":
            out.append("?")
        else:
            out.append(text.replace("\\", "\\\\").replace("*", "\\*").replace("?", "\\?"))
    return "".join(out)


def _quote_kql(value: Any) -> str:
    return f'"{kql_text(value)}"'


def _and(outs: list[_Out]) -> _Out:
    clauses: list[dict[str, Any]] = []
    kqls: list[str | None] = []
    for out in outs:
        if isinstance(out.clause, _None):
            return _Out(out.clause, None)
        if isinstance(out.clause, _All):
            continue
        clauses.append(out.clause)
        kqls.append(out.kql)
    if not clauses:
        return _Out(MATCH_ALL, "*")
    kql = None if any(k is None for k in kqls) else " and ".join(
        f"({k})" if " or " in k else k for k in kqls)  # type: ignore[union-attr]
    if len(clauses) == 1:
        return _Out(clauses[0], kqls[0])
    return _Out({"bool": {"filter": clauses}}, kql)


def _or(outs: list[_Out]) -> _Out:
    clauses: list[dict[str, Any]] = []
    kqls: list[str | None] = []
    reason: _None | None = None
    for out in outs:
        if isinstance(out.clause, _All):
            return _Out(MATCH_ALL, "*")
        if isinstance(out.clause, _None):
            reason = reason or out.clause
            continue
        clauses.append(out.clause)
        kqls.append(out.kql)
    if not clauses:
        return _Out(reason or _None(), None)
    kql = None if any(k is None for k in kqls) else " or ".join(kqls)  # type: ignore[arg-type]
    if len(clauses) == 1:
        return _Out(clauses[0], kqls[0])
    return _Out({"bool": {"should": clauses, "minimum_should_match": 1}}, kql)


def _not(out: _Out) -> _Out:
    if isinstance(out.clause, _All):
        return _Out(_None(), None)
    if isinstance(out.clause, _None):
        return _Out(MATCH_ALL, "*")
    kql = None if out.kql is None else f"not ({out.kql})"
    return _Out({"bool": {"must_not": [out.clause]}}, kql)


def _field_none(name: str) -> _None:
    return _None(f"{quoted_value(name)} is not in this source.")


def _value_clause(name: str, family: str | None, value: Value, caps: Mapping[str, FieldCap] | None) -> _Out:
    text = value.text
    if value.pattern:
        wc = {"value": _wildcard_value(value)}
        kql_pat = _kql_pattern(value)
        if family == "keyword":
            return _Out({"wildcard": {name: wc}}, None if kql_pat is None else f"{name} : {kql_pat}")
        if family in ("text", "string"):
            sub = f"{name}.{KEYWORD_SUBFIELD}"
            target = sub if caps is not None and sub in caps else name
            return _Out({"wildcard": {target: wc}}, None if kql_pat is None else f"{target} : {kql_pat}")
        # Unknown capabilities: the keyword-aware form.
        sub = f"{name}.{KEYWORD_SUBFIELD}"
        clause = {"bool": {"should": [
            {"wildcard": {sub: wc}},
            {"bool": {"filter": [{"wildcard": {name: wc}}], "must_not": [{"exists": {"field": sub}}]}},
        ], "minimum_should_match": 1}}
        return _Out(clause, None if kql_pat is None else f"{name} : {kql_pat}")
    if family == "keyword" or family == "other":
        return _Out({"term": {name: text}}, f"{name} : {_quote_kql(text)}")
    if family == "text":
        return _Out({"match_phrase": {name: text}}, f"{name} : {_quote_kql(text)}")
    if family == "ip":
        ip = as_ip(text) or text
        return _Out({"term": {name: ip}}, f"{name} : {_quote_kql(ip)}")
    if family == "number":
        number = as_number(text)
        return _Out({"term": {name: number}}, f"{name} : {number}")
    if family == "boolean":
        flag = as_boolean(text)
        return _Out({"term": {name: flag}}, f"{name} : {'true' if flag else 'false'}")
    # string (keyword with text) or unknown capabilities: the keyword-aware exact form.
    return _Out(exact_value_clause(name, text), f"{name} : {_quote_kql(text)}")


def _bound(value: Value, family: str | None, now_ms: int) -> tuple[Any, str]:
    """``(body value, KQL text)`` of one comparison bound."""
    if family == "date":
        ms = as_millis(value.text, now_ms)
        return ms, _quote_kql(_iso(ms))
    number = as_number(value.text)
    if number is not None:
        return number, str(number)
    ms = as_millis(value.text, now_ms)
    if ms is not None:
        return ms, _quote_kql(_iso(ms))
    return value.text, _quote_kql(value.text)


def _iso(ms: int | None) -> str:
    from datetime import datetime

    if ms is None:
        return ""
    dt = datetime.fromtimestamp(ms / 1000.0, tz=UTC)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{int(ms) % 1000:03d}Z"


_CMP_KEYS = {">=": "gte", "<=": "lte", ">": "gt", "<": "lt"}


def _range_clause(name: str, family: str | None, cond: Cond, now_ms: int) -> _Out:
    bounds: dict[str, Any] = {}
    kqls: list[str] = []
    date_like = family == "date"
    if cond.op == "cmp":
        value = cond.values[0]
        body, text = _bound(value, family, now_ms)
        bounds[_CMP_KEYS[cond.cmp or ">="]] = body
        kqls.append(f"{name} {cond.cmp} {text}")
        date_like = date_like or (family is None and as_number(value.text) is None)
    else:
        for key, value in (("gte", cond.low), ("lte", cond.high)):
            if value is None or value.open_end:
                continue
            body, text = _bound(value, family, now_ms)
            bounds[key] = body
            kqls.append(f"{name} {'>=' if key == 'gte' else '<='} {text}")
            date_like = date_like or (family is None and as_number(value.text) is None)
    if not bounds:
        return _Out({"exists": {"field": name}}, f"{name} : *")
    if date_like:
        bounds["format"] = "epoch_millis"
    kql = " and ".join(kqls)
    return _Out({"range": {name: bounds}}, f"({kql})" if len(kqls) > 1 else kql)


def _level_set(cond: Cond) -> set[str]:
    if cond.op == "cmp":
        level = cond.values[0].text.strip().lower()
        index = LEVELS.index(level)
        return {
            ">=": set(LEVELS[index:]), ">": set(LEVELS[index + 1:]),
            "<=": set(LEVELS[: index + 1]), "<": set(LEVELS[:index]),
        }[cond.cmp or ">="]
    return {v.text.strip().lower() for v in cond.values}


def level_clause(levels: set[str], severity_field: str, scale_max: float) -> _Out:
    """The raw range(s) of a set of levels on one source's own severity scale."""
    from ..engine.severity_levels import raw_floor
    from .elastic import severity_upper_clause

    if not levels:
        return _Out(_None(), None)
    if levels >= set(LEVELS):
        return _Out(MATCH_ALL, "*")
    runs: list[list[str]] = []
    for level in LEVELS:
        if level in levels:
            if runs and LEVELS.index(runs[-1][-1]) == LEVELS.index(level) - 1:
                runs[-1].append(level)
            else:
                runs.append([level])
    outs: list[_Out] = []
    for run in runs:
        low, high = run[0], run[-1]
        gte = raw_floor(low, scale_max)
        upper_index = LEVELS.index(high) + 1
        lt = raw_floor(LEVELS[upper_index], scale_max) if upper_index < len(LEVELS) else None
        parts: list[_Out] = []
        if gte is not None:
            parts.append(_Out({"range": {severity_field: {"gte": gte}}}, f"{severity_field} >= {_num(gte)}"))
        if lt is not None:
            clause, kql = severity_upper_clause(severity_field, lt, include_missing=gte is None)
            parts.append(_Out(clause, kql))
        outs.append(_and(parts))
    return _or(outs)


def _num(value: float) -> str:
    return str(int(value)) if float(value).is_integer() else repr(float(value))


def _index_terms(indices: list[str]) -> _Out:
    if not indices:
        return _Out(_None(), None)
    kql = "_index : (" + " or ".join(_quote_kql(i) for i in indices) + ")"
    return _Out({"terms": {"_index": list(indices)}}, kql)


def _per_row(name: str) -> _Out:
    """A condition a Python-matched source decides per row: neither everything nor
    nothing, so a negation stays a negation. The clause is never sent anywhere."""
    return _Out({"python": {"field": name}}, None)


def _virtual_out(cond: Cond, ctx: CompileContext) -> _Out:
    name = cond.field.name
    if name == "@level":
        severity_field = getattr(ctx.prefs, "severity_field", "event.severity") if ctx.prefs else "event.severity"
        return level_clause(_level_set(cond), severity_field, ctx.scale_max)
    outs: list[_Out] = []
    for value in cond.values:
        text = value.text
        if name == "@source":
            ok = text == ctx.source_id or text.casefold() == (ctx.source_name or ctx.source_id).casefold()
            outs.append(_Out(MATCH_ALL, "*") if ok else _Out(_None("The query names other sources."), None))
        elif name == "@role":
            role = text.strip().lower()
            if ctx.python_eval:
                outs.append(_per_row(name))
            elif not ctx.has_feeds:
                outs.append(_Out(MATCH_ALL, "*") if role == "events"
                            else _Out(_None("This source has no alerts feed."), None))
            elif role == "alerts" and "alerts" not in set(ctx.feed_roles.values()):
                outs.append(_Out(_None("This source has no alerts feed."), None))
            else:
                outs.append(_index_terms(list((ctx.role_indices or {}).get(role, []))))
        elif name == "@feed":
            if text not in ctx.feed_roles:
                outs.append(_Out(_None(f"This source has no feed named {quoted_value(text)}."), None))
            else:
                outs.append(_index_terms(list((ctx.feed_indices or {}).get(text, []))))
        elif name == "@rule":
            from .elastic import rule_identity_clause

            clause, kql = rule_identity_clause(ctx.prefs, text, feed_scopes=ctx.rule_scopes)
            outs.append(_Out(clause, kql))
        elif name in ENTITY_VIRTUAL:
            kind, role = ENTITY_VIRTUAL[name]
            match = validate_entity(kind, text, role)
            if isinstance(match, str):
                outs.append(_Out(_None(), None))
                continue
            if ctx.python_eval:
                outs.append(_per_row(name))
                continue
            compiled = ctx.entities.get(match)
            if compiled is None or compiled.matches_nothing:
                outs.append(_Out(_None(), None))
            else:
                outs.append(_Out(compiled.clause, compiled.kql))
    return _or(outs)


def _free_text_out(value: Value, ctx: CompileContext) -> _Out:
    fields = list(ctx.free_text_fields) or ["message"]
    spec: dict[str, Any] = {"query": value.text, "fields": fields, "lenient": True}
    if value.phrase:
        spec["type"] = "phrase"
    kql = " or ".join(f"{f} : {_quote_kql(value.text)}" for f in fields)
    return _Out({"multi_match": spec}, f"({kql})" if len(fields) > 1 else kql)


def _compile(node: Node | None, ctx: CompileContext) -> _Out:
    if node is None:
        return _Out(MATCH_ALL, "*")
    if isinstance(node, And):
        return _and([_compile(item, ctx) for item in node.items])
    if isinstance(node, Or):
        return _or([_compile(item, ctx) for item in node.items])
    if isinstance(node, Not):
        return _not(_compile(node.item, ctx))
    if isinstance(node, Text):
        return _free_text_out(node.value, ctx)
    if node.field.virtual:
        return _virtual_out(node, ctx)
    name = node.field.name
    caps = ctx.caps
    cap = caps.get(name) if caps is not None else None
    if caps is not None and cap is None:
        return _Out(_field_none(name), None)
    family = grammar_family(cap) if cap is not None else None
    if node.op == "exists":
        return _Out({"exists": {"field": name}}, f"{name} : *")
    if node.op in ("cmp", "range"):
        return _range_clause(name, family, node, ctx.now_ms)
    outs = [_value_clause(name, family, v, caps) for v in node.values]
    terms = [o for o in outs if isinstance(o.clause, dict) and set(o.clause) == {"term"}
             and not isinstance(next(iter(o.clause["term"].values())), dict)]
    if len(outs) > 1 and len(terms) == len(outs):
        values = [next(iter(o.clause["term"].values())) for o in outs]  # type: ignore[union-attr]
        kql = f"{name} : (" + " or ".join(
            _quote_kql(v) if isinstance(v, str) else str(v).lower() if isinstance(v, bool) else str(v)
            for v in values) + ")"
        return _Out({"terms": {name: values}}, kql)
    return _or(outs)


_LEAF_KEYS = frozenset({"term", "terms", "range", "wildcard", "match_phrase", "exists", "ids", "multi_match",
                        "match", "prefix", "match_all", "match_none"})


def count_leaves(clause: Any) -> int:
    """The leaf queries of a compiled body (``bool`` containers are not leaves)."""
    if isinstance(clause, list):
        return sum(count_leaves(c) for c in clause)
    if not isinstance(clause, dict):
        return 0
    total = 0
    for key, value in clause.items():
        if key == "bool" and isinstance(value, dict):
            for part in ("filter", "must", "should", "must_not"):
                total += count_leaves(value.get(part) or [])
        elif key in _LEAF_KEYS:
            total += 1
    return total


def compile_dsl(ast: Node | None, ctx: CompileContext) -> Compiled:
    """One source's clause (``None``: everything), its KQL (``None`` when the query has
    no KQL form: a pattern holding ``?``) and whether it can match nothing here (the
    source is then not read, with the reason)."""
    out = _compile(ast, ctx)
    if isinstance(out.clause, _None):
        return Compiled(None, None, [], True, out.clause.reason, 0)
    if isinstance(out.clause, _All):
        return Compiled(None, "*", [], False, None, 0)
    return Compiled(out.clause, out.kql, [], False, None, count_leaves(out.clause))


# --------------------------------------------------------------------------- #
# Python evaluation (push rings, Demo adapters)
# --------------------------------------------------------------------------- #
MESSAGE_FIELDS = ("message", "description", "full_log", "event.original", "log.message", "event.action",
                  "rule.description")


def _dotted(doc: Mapping[str, Any], path: str) -> Any:
    if not isinstance(doc, Mapping):
        return None
    if path in doc:
        return doc[path]
    cur: Any = doc
    for part in path.split("."):
        if isinstance(cur, Mapping) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _scalars(raw: Any) -> list[Any]:
    if raw is None:
        return []
    items = raw if isinstance(raw, (list, tuple)) else [raw]
    out: list[Any] = []
    for item in items:
        if item is None or isinstance(item, dict):
            continue
        if isinstance(item, (list, tuple)):
            out.extend(x for x in item if x is not None and not isinstance(x, (dict, list, tuple)))
        else:
            out.append(item)
    return out


@functools.lru_cache(maxsize=256)
def _glob_segments(parts: tuple[tuple[str, str], ...]) -> tuple[tuple[Any, int], ...]:
    """A pattern split at its stars into fixed-length segments, each a literal string
    (found with ``str.find``) or, when it holds a ``?``, a regex of literals and ``.``
    only (no quantifier, so it never backtracks). Each segment carries its length."""
    segments: list[list[tuple[str, str]]] = [[]]
    for kind, text in parts:
        if kind == "star":
            segments.append([])
        else:
            segments[-1].append((kind, text))
    out: list[tuple[Any, int]] = []
    for seg in segments:
        if any(kind == "one" for kind, _ in seg):
            body = "".join("." if kind == "one" else re.escape(text) for kind, text in seg)
            length = sum(1 if kind == "one" else len(text) for kind, text in seg)
            out.append((re.compile(body, re.DOTALL), length))
        else:
            lit = "".join(text for _kind, text in seg)
            out.append((lit, len(lit)))
    return tuple(out)


def _segment_at(segment: Any, candidate: str, pos: int) -> bool:
    if isinstance(segment, str):
        return candidate.startswith(segment, pos)
    return segment.match(candidate, pos) is not None


def _segment_find(segment: Any, candidate: str, pos: int, end: int) -> int:
    if isinstance(segment, str):
        return candidate.find(segment, pos, end)
    found = segment.search(candidate, pos, end)
    return found.start() if found is not None else -1


def glob_fullmatch(value: Value, candidate: str) -> bool:
    """Whether ``candidate`` matches the whole pattern (``*`` any run, ``?`` one
    character), in time linear in ``len(candidate)`` times the pattern's length.

    A regex of ``.*`` pieces backtracks catastrophically on log text a sender controls
    (``a*a*a*a*b`` over a long run of ``a``); here each segment between two stars is
    found leftmost in order, which is exact for globs: the first segment is anchored at
    the start, the last at the end, and an earlier match never prevents a later one."""
    segments = _glob_segments(tuple(value.parts or ()))
    n = len(candidate)
    if len(segments) == 1:
        segment, length = segments[0]
        return length == n and _segment_at(segment, candidate, 0)
    first, first_len = segments[0]
    last, last_len = segments[-1]
    if first_len + last_len > n or not _segment_at(first, candidate, 0):
        return False
    tail = n - last_len
    if not _segment_at(last, candidate, tail):
        return False
    pos = first_len
    for segment, length in segments[1:-1]:
        if not length:
            continue
        found = _segment_find(segment, candidate, pos, tail)
        if found < 0:
            return False
        pos = found + length
    return pos <= tail


def _doc_millis(raw: Any) -> float | None:
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return float(raw)
    from ..utils import parse_es_timestamp

    dt = parse_es_timestamp(raw) if isinstance(raw, str) else None
    return dt.timestamp() * 1000.0 if dt is not None else None


def _py_value_match(family: str | None, value: Value, candidate: Any) -> bool:
    if value.pattern:
        return isinstance(candidate, str) and glob_fullmatch(value, candidate)
    text = value.text
    if family == "ip":
        try:
            address = ipaddress.ip_address(str(candidate).strip())
            if "/" in text:
                net = ipaddress.ip_network(text.strip(), strict=False)
                return address.version == net.version and address in net
            return address == ipaddress.ip_address(text.strip())
        except ValueError:
            return False
    if family == "number":
        wanted = as_number(text)
        try:
            return wanted is not None and float(candidate) == float(wanted)
        except (TypeError, ValueError):
            return False
    if family == "boolean":
        return isinstance(candidate, bool) and candidate == as_boolean(text)
    if family == "text":
        return text.lower() in str(candidate).lower()
    return str(candidate) == text


def _py_compare(op: str, left: float, right: float) -> bool:
    return {"gte": left >= right, "gt": left > right, "lte": left <= right, "lt": left < right}[op]


def _ring_family(ctx: CompileContext, name: str, values: list[Any]) -> str | None:
    cap = ctx.caps.get(name) if ctx.caps is not None else None
    if cap is not None:
        return grammar_family(cap)
    return infer_family(values[0], name) if values else None


def evaluate(ast: Node | None, ctx: CompileContext, ev: Any) -> bool:
    """The Python form of :func:`compile_dsl` over one event (``RawEvent``-like: a
    ``source`` document, ``severity``, ``index_role``, ``feed_id``, the identity
    values). Free text is a case-insensitive substring over the message fields and the
    free-text fields; every other value compares exactly."""
    if ast is None:
        return True
    if isinstance(ast, And):
        return all(evaluate(item, ctx, ev) for item in ast.items)
    if isinstance(ast, Or):
        return any(evaluate(item, ctx, ev) for item in ast.items)
    if isinstance(ast, Not):
        return not evaluate(ast.item, ctx, ev)
    doc = getattr(ev, "source", None) or {}
    if isinstance(ast, Text):
        needle = ast.value.text.lower()
        for path in dict.fromkeys([*MESSAGE_FIELDS, *ctx.free_text_fields]):
            for candidate in _scalars(_dotted(doc, path)):
                if needle in str(candidate).lower():
                    return True
        return False
    name = ast.field.name
    if ast.field.virtual:
        return _py_virtual(ast, ctx, ev)
    values = _scalars(_dotted(doc, name))
    if ast.op == "exists":
        return bool(values)
    family = _ring_family(ctx, name, values)
    if ast.op == "values":
        return any(_py_value_match(family, v, c) for v in ast.values for c in values)
    bounds: list[tuple[str, Value]] = []
    if ast.op == "cmp":
        bounds.append((_CMP_KEYS[ast.cmp or ">="], ast.values[0]))
    else:
        if ast.low is not None and not ast.low.open_end:
            bounds.append(("gte", ast.low))
        if ast.high is not None and not ast.high.open_end:
            bounds.append(("lte", ast.high))
    for candidate in values:
        ok = True
        for op, value in bounds:
            if family == "date" or (family != "number" and as_number(value.text) is None):
                left = _doc_millis(candidate)
                right = as_millis(value.text, ctx.now_ms)
            else:
                try:
                    left = float(candidate)
                except (TypeError, ValueError):
                    left = None
                right = as_number(value.text)
            if left is None or right is None or not _py_compare(op, float(left), float(right)):
                ok = False
                break
        if ok:
            return True
    return False


def _py_virtual(cond: Cond, ctx: CompileContext, ev: Any) -> bool:
    name = cond.field.name
    if name == "@level":
        from ..engine.severity_levels import level_of_raw

        return level_of_raw(getattr(ev, "severity", None), ctx.scale_max) in _level_set(cond)
    for value in cond.values:
        text = value.text
        if name == "@source":
            if text == ctx.source_id or text.casefold() == (ctx.source_name or ctx.source_id).casefold():
                return True
        elif name == "@role":
            role = "alerts" if (ctx.push_role == "alerts"
                                or getattr(ev, "index_role", None) == "alerts") else "events"
            if role == text.strip().lower():
                return True
        elif name == "@feed":
            if str(getattr(ev, "feed_id", "") or "") == text:
                return True
        elif name == "@rule":
            from ..engine.log_rows import event_rule_identities

            if text in event_rule_identities(ev, ctx.prefs):
                return True
        elif name in ENTITY_VIRTUAL:
            kind, role = ENTITY_VIRTUAL[name]
            match = validate_entity(kind, text, role)
            if isinstance(match, str):
                continue
            from .entity_fields import entity_fields_for, event_entity_roles, identity_for

            fields = (ctx.entity_fields(kind, role) if ctx.entity_fields is not None
                      else entity_fields_for(kind, prefs=ctx.prefs, role=role, python=True))
            identity = identity_for(kind, getattr(ev, "ip", None), getattr(ev, "user", None),
                                    getattr(ev, "host", None))
            if event_entity_roles(getattr(ev, "source", None) or {}, match, fields, identity):
                return True
    return False


def entity_matches(ast: Node | None) -> list[EntityMatch]:
    """Every entity value the query names (each compiled once per source)."""
    out: list[EntityMatch] = []
    for cond in conditions(ast):
        if cond.field is None or cond.field.name not in ENTITY_VIRTUAL or cond.op != "values":
            continue
        kind, role = ENTITY_VIRTUAL[cond.field.name]
        for value in cond.values:
            match = validate_entity(kind, value.text, role)
            if isinstance(match, EntityMatch) and match not in out:
                out.append(match)
    return out


def names_virtual(ast: Node | None, name: str) -> bool:
    return any(c.field is not None and c.field.name == name for c in conditions(ast))


def named_sources(ast: Node | None) -> list[str]:
    """The source ids or names a query requires at its top AND level
    (``@source:"id"``, ``@source:("a" OR "b")``); patterns and negations name none.
    A configured source that is turned off is still searched when the query names it
    this way (a source's Events tab), as the Round 18 source logs route read it."""
    items = ast.items if isinstance(ast, And) else (ast,) if ast is not None else ()
    out: list[str] = []
    for item in items:
        if isinstance(item, Cond) and item.field.name == "@source" and item.op == "values":
            out += [v.text for v in item.values if not v.pattern and v.text not in out]
    return out


__all__ = [
    "CONDITION_VALUE_MAX",
    "ENTITY_VIRTUAL",
    "FAMILY_WORDS",
    "ISSUE_MESSAGES",
    "LEVELS",
    "LOG_QUERY_MAX_CHARS",
    "MAX_COMPILED_CLAUSES",
    "MODEL_FIELDS",
    "ROLES",
    "VIRTUAL_FIELDS",
    "VIRTUAL_HINTS",
    "CompileContext",
    "Compiled",
    "Cond",
    "FieldPolicy",
    "Issue",
    "ParsedQuery",
    "SourceInfo",
    "Value",
    "check_query",
    "compile_dsl",
    "condition_text",
    "count_leaves",
    "entity_match_of",
    "entity_matches",
    "evaluate",
    "grammar_family",
    "infer_family",
    "level_clause",
    "make_issue",
    "names_text",
    "named_sources",
    "names_virtual",
    "normalise",
    "parse",
    "quoted_value",
    "suggest_fields",
    "values_text",
    "walk",
]

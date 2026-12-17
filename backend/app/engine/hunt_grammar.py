"""The filter grammar seam of hunting (Round 20, HUNT SPEC 4.12.4, HUNT-05, HUNT-D27).

A model never writes a request body. It chooses a hunting primitive, its fields and,
optionally, filter conditions (``where``, ``first``, ``then``) in the Round 19 filter
grammar (``connectors/filter_grammar.py``). This module is the one place those texts are
read:

* :func:`parse_model_text` parses one text and refuses ``@role``, ``@source`` and
  ``@feed``: the record kind is chosen only by ``record_kind`` and the sources only by
  ``source_id`` or ``all_sources``, so the two can never disagree (HUNT-D27);
* :func:`model_where` also checks the text against the target sources' field
  capabilities under ``FieldPolicy.MODEL`` (the fixed model field list) and returns a
  :class:`ModelFilter`, compiled per source with bound JSON values (never ``query_string``)
  and matched in Python on a push ring;
* :func:`grammar_text` gives the canonical grammar text of a read's conditions, for the
  reports, the query blocks and LOGS' evidence ``grammar`` (``agents/investigator_logs``).

Every value here is untrusted (#9): it is bound as a JSON value in a body and quoted in a
message, never spliced into query text. Pure: no I/O and no clock.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from ..connectors import filter_grammar as fg

#: Virtual fields a model's filter may not name (HUNT-D27; ``@feed`` too, as the catalogue).
REFUSED_VIRTUAL_FIELDS: frozenset[str] = frozenset({"@role", "@source", "@feed"})
#: The longest filter text one input may hold (the grammar's own bound).
MAX_FILTER_CHARS = fg.LOG_QUERY_MAX_CHARS
#: The keys of a read's conditions, in the order :func:`grammar_text` joins them.
CONDITION_KEYS: tuple[str, ...] = ("where", "first", "then")
REFUSED_SENTENCE = ("{f} is not allowed in a hunt filter: the record kind is chosen by record_kind and "
                    "the sources by source_id or all_sources.")


class GrammarTextError(ValueError):
    """A text that does not parse (``grammar_text`` raises it; LOGS' caller reads null)."""


@dataclass(frozen=True)
class ModelFilter:
    """One checked filter text: its parse and the warnings the sources gave (a field absent
    from some sources, types that could not be read). ``ast`` is ``None`` for no condition."""

    text: str
    parsed: fg.ParsedQuery
    warnings: tuple[fg.Issue, ...] = ()

    @property
    def ast(self) -> fg.Node | None:
        return self.parsed.ast

    @property
    def canonical(self) -> str:
        return fg.normalise(self.parsed.ast)

    def entity_matches(self) -> list[Any]:
        return fg.entity_matches(self.parsed.ast)

    def compile(self, ctx: fg.CompileContext) -> fg.Compiled:
        """The clause for one source (``Compiled.clause`` ``None``: everything)."""
        return fg.compile_dsl(self.parsed.ast, ctx)

    def matches(self, ctx: fg.CompileContext, ev: Any) -> bool:
        """The Python form over one held event (a push ring)."""
        return fg.evaluate(self.parsed.ast, ctx, ev)


def _refused(parsed: fg.ParsedQuery) -> list[fg.Issue]:
    out: list[fg.Issue] = []
    for cond in fg.conditions(parsed.ast):
        name = cond.field.name if cond.field is not None else ""
        if name in REFUSED_VIRTUAL_FIELDS:
            issue = fg.Issue("field_not_allowed", REFUSED_SENTENCE.format(f=fg.quoted_value(name)),
                             parsed.to_utf16(cond.field.start), parsed.to_utf16(cond.field.end), "error")
            out.append(issue)
    return out


def parse_model_text(text: Any) -> fg.ParsedQuery | list[fg.Issue]:
    """Parse one model filter text (syntax and the refused virtual fields only)."""
    if not isinstance(text, str):
        return [fg.make_issue("bad_text")]
    parsed = fg.parse(text)
    errors = [i for i in parsed.issues if i.severity == "error"]
    if errors:
        return errors
    refused = _refused(parsed)
    return refused or parsed


def model_where(text: Any, infos: Sequence[fg.SourceInfo], now_ms: int) -> ModelFilter | list[fg.Issue] | None:
    """A model's ``where`` (or ``first``, ``then``) text checked for the target sources:
    ``None`` for a blank text, the error issues when it cannot be used (a syntax problem, a
    field outside the model list, ``@role``, ``@source`` or ``@feed``, a value its field
    cannot hold), else the :class:`ModelFilter` with the warnings."""
    if text is None or (isinstance(text, str) and not text.strip()):
        return None
    parsed = parse_model_text(text)
    if isinstance(parsed, list):
        return parsed
    issues = fg.check_query(parsed, list(infos), now_ms=now_ms, policy=fg.FieldPolicy.MODEL)
    errors = [i for i in issues if i.severity == "error"]
    if errors:
        return errors
    warnings = tuple(i for i in list(parsed.issues) + issues if i.severity == "warning")
    return ModelFilter(text=text, parsed=parsed, warnings=warnings)


def issues_sentence(issues: Sequence[fg.Issue], field_name: str = "where") -> str:
    """One engine sentence for a refused filter (the first two problems, by code and text)."""
    shown = [f"{i.message} ({i.code})" for i in list(issues)[:2]]
    more = f" and {len(issues) - 2} more" if len(issues) > 2 else ""
    return f"Invalid input: {field_name}: " + "; ".join(shown) + more


# --------------------------------------------------------------------------- #
# Canonical grammar text
# --------------------------------------------------------------------------- #
def _node_of(item: Any) -> fg.Node | None:
    if item is None:
        return None
    if isinstance(item, ModelFilter):
        return item.ast
    if isinstance(item, fg.ParsedQuery):
        return item.ast
    if isinstance(item, (fg.Cond, fg.Text, fg.Not, fg.And, fg.Or)):
        return item
    if isinstance(item, str):
        if not item.strip():
            return None
        parsed = fg.parse(item)
        if not parsed.ok:
            raise GrammarTextError("the filter text does not parse")
        return parsed.ast
    raise GrammarTextError("unsupported condition")


def _and(nodes: Sequence[fg.Node | None]) -> fg.Node | None:
    kept = [n for n in nodes if n is not None]
    if not kept:
        return None
    if len(kept) == 1:
        return kept[0]
    items: list[fg.Node] = []
    for node in kept:
        items.extend(node.items if isinstance(node, fg.And) else (node,))
    return fg.And(tuple(items))


def _or(nodes: Sequence[fg.Node | None]) -> fg.Node | None:
    kept = [n for n in nodes if n is not None]
    if not kept:
        return None
    if len(kept) == 1:
        return kept[0]
    return fg.Or(tuple(kept))


def conditions_node(conditions: Any) -> fg.Node | None:
    """The tree a read filtered on: one text or parse as is; a mapping of ``where``,
    ``first`` and ``then`` as ``where AND (first OR then)`` (the population a sequence read
    holds); a sequence of conditions ANDed."""
    if isinstance(conditions, Mapping):
        where = _node_of(conditions.get("where"))
        pair = _or([_node_of(conditions.get("first")), _node_of(conditions.get("then"))])
        return _and([where, pair])
    if isinstance(conditions, (list, tuple)):
        return _and([_node_of(item) for item in conditions])
    return _node_of(conditions)


def grammar_text(conditions: Any) -> str:
    """The canonical grammar text of a read's conditions (HUNT SPEC 4.12.4): one text (as
    LOGS' grounding passes the read's ``where``), a :class:`ModelFilter`, a parse, a tree, a
    mapping of ``where``, ``first`` and ``then``, or a list of conditions ANDed. The text is
    normalised (operators in capitals, one space, brackets only where needed); ``""`` for no
    condition. Raises :class:`GrammarTextError` when a text does not parse."""
    return fg.normalise(conditions_node(conditions))


@dataclass
class CheckedConditions:
    """The checked ``where``, ``first`` and ``then`` of one call (each ``None`` when absent)."""

    where: ModelFilter | None = None
    first: ModelFilter | None = None
    then: ModelFilter | None = None
    warnings: list[fg.Issue] = field(default_factory=list)

    def items(self) -> list[tuple[str, ModelFilter]]:
        return [(k, getattr(self, k)) for k in CONDITION_KEYS if getattr(self, k) is not None]

    def text(self) -> str:
        """The canonical text of everything the read filtered on."""
        return grammar_text({k: f for k, f in self.items()})


def check_conditions(texts: Mapping[str, Any], infos: Sequence[fg.SourceInfo],
                     now_ms: int) -> CheckedConditions | str:
    """Check every given condition text; an engine sentence for the first refused one."""
    out = CheckedConditions()
    for key in CONDITION_KEYS:
        checked = model_where(texts.get(key), infos, now_ms)
        if isinstance(checked, list):
            return issues_sentence(checked, key)
        setattr(out, key, checked)
        if checked is not None:
            out.warnings.extend(checked.warnings)
    return out


__all__ = [
    "CONDITION_KEYS", "MAX_FILTER_CHARS", "REFUSED_VIRTUAL_FIELDS", "CheckedConditions", "GrammarTextError",
    "ModelFilter", "check_conditions", "conditions_node", "grammar_text", "issues_sentence", "model_where",
    "parse_model_text",
]

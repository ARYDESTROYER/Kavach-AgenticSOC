"""Runbook matching: Applies when, selection and Why attached (Round 14 SPEC §4.10.4).

Pure and deterministic. :func:`match` takes a frozen :class:`CaseFacts` and the
catalog of matchable versions (every Published operator runbook and every built-in
not replaced by a Published operator copy; never a draft, an in-review or a retired
version, see :func:`matchable_catalog`) and returns the winner with a structured
explanation. It costs nothing (no model call, #6) and never reads or writes a store.

Semantics of ``applies_when`` (``app.models.AppliesWhen``):

* Every present criterion is any-of; every present criterion must match.
  ``rule_ids`` match a case rule value exactly, and an entry starting with ``pattern:``
  matches the rule values its glob matches (Round 21, :func:`glob_match`); ``mitre`` matches a case technique,
  a parent technique (``T1110``) matching its sub-techniques (``T1110.003``) but not
  the reverse; ``entity_types`` the case's entity kinds; ``severity_at_least`` the
  case severity on the ladder info < low < medium < high < critical; ``sources`` a
  source id or ``type:<SourceType>``; ``verdicts`` and ``statuses`` the case's;
  ``any_tags`` a case tag (case-insensitive); ``min_event_count`` the event count.
* A fact the case cannot answer yet is PENDING, not failed: before an investigation
  a cluster has no verdict, status, analyst tags and usually no techniques
  (``CaseFacts`` carries ``None`` for them). Pending ``mitre``, ``any_tags``,
  ``severity_at_least`` and ``min_event_count`` are tolerated only behind a rule
  match: a runbook that names rules is chosen by its rules for the investigator's
  guidance, and those criteria are checked when the case is evaluated again after
  the verdict (D43), when every fact is known. A runbook with no rule match and a
  pending criterion does not match yet, so a technique-only runbook never matches
  every case on its entity type alone.
* A pending ``verdicts`` or ``statuses`` criterion always blocks, rule match or not.
  The verdict and the status are what the investigation and the case policy decide,
  so a runbook that applies only to an outcome (``verdicts: [FALSE_POSITIVE]``)
  never becomes the investigator's trusted guidance before that outcome exists: its
  text would steer the very verdict it is conditioned on (#3, #9). Such a runbook
  matches only in the evaluation after the verdict.
* Source types are configuration, never pending: a ``type:<SourceType>`` criterion
  matches only when the caller resolved the case's source ids to types
  (``source_types``); without them it fails (it is listed as missed, with the source
  ids the case has), so an operator's source condition is never silently skipped.
* ``always`` marks the fallback (Generic incident); it is the lowest tier and wins
  only when nothing else matched. A runbook with no criterion at all never matches
  automatically (it is attached by hand).

Selection: the highest tier (3 when ``rule_ids`` matched; 2 when ``mitre`` matched
and the runbook has no ``rule_ids``; 1 when only other criteria matched; 0 for the
fallback), then the highest ``priority``, then the most matched criteria, then the
newest ``published_at``, then the id ascending. A tie that survives to the id rule is
reported (``MatchExplanation.tie``, :attr:`MatchResult.tied`).
"""

from __future__ import annotations

import re
import weakref
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import (Any, Callable, Collection, Generic, Iterable, Literal, Mapping, Sequence,
                    TypeVar)

from ..models import (
    SEVERITY_LEVELS,
    AppliesWhen,
    MatchedCriterion,
    MatchExplanation,
    MissedCriterion,
    RunbookDefinition,
)
from .priority import band_of_case
from .runbook_lookup import ENTITY_TYPE_TO_KIND
from .runbook_model import RULE_PATTERN_MAX_CHARS, RULE_PATTERN_PREFIX, RULE_PATTERNS_MAX, rule_pattern_valid

# --------------------------------------------------------------------------- #
# Case facts
# --------------------------------------------------------------------------- #
#: Values reported in an explanation are bounded so a stored ``attached_reason``
#: stays small whatever the case carries.
EXPLANATION_MAX_VALUES = 20
EXPLANATION_MAX_VALUE_CHARS = 256
_SEVERITY_RANK = {level: rank for rank, level in enumerate(SEVERITY_LEVELS)}
#: Runbook entity kinds a case entity type maps to (a rule-keyed case has none).
CASE_ENTITY_KINDS: dict[str, str] = dict(ENTITY_TYPE_TO_KIND)


@dataclass(frozen=True)
class CaseFacts:
    """What a case (or a cluster before it is investigated) says about itself.

    ``None`` means "not known yet" (pending): ``verdict``, ``status``, ``tags`` and
    ``mitre`` before an investigation, ``severity`` or ``event_count`` when nobody
    computed them. ``source_types`` is ``None`` when the caller did not resolve source
    ids to types; a ``type:`` criterion then fails rather than waits (the module
    docstring says why). An empty tuple means "known to be none"."""

    rule_values: tuple[str, ...] = ()
    entity_types: frozenset[str] = frozenset()
    severity: str | None = None
    source_ids: tuple[str, ...] = ()
    source_types: tuple[str, ...] | None = None
    verdict: str | None = None
    status: str | None = None
    tags: tuple[str, ...] | None = None
    event_count: int | None = None
    mitre: tuple[str, ...] | None = None


#: An ATT&CK technique or sub-technique id. ``Case.mitre`` is model output that log
#: content can steer, so a value outside this grammar is never matched, stored or
#: written into an explanation.
_TECHNIQUE_RE = re.compile(r"^T\d{4}(?:\.\d{3})?$")


def technique_id(value: Any) -> str | None:
    """``value`` as an upper-case technique id (``T1110``, ``T1110.003``), or ``None``
    when it is not one."""
    if not isinstance(value, str):
        return None
    text = value.strip().upper()
    return text if _TECHNIQUE_RE.match(text) else None


def _techniques(values: Iterable[Any]) -> tuple[str, ...]:
    """The well-formed technique ids among ``values``, upper case, first seen first."""
    return _dedup(technique_id(v) for v in values)


def _dedup(values: Iterable[Any]) -> tuple[str, ...]:
    out: list[str] = []
    for value in values:
        if isinstance(value, str):
            text = value.strip()
            if text and text not in out:
                out.append(text)
    return tuple(out)


def _enum_value(value: Any) -> str | None:
    raw = getattr(value, "value", value)
    return raw if isinstance(raw, str) and raw else None


def _source_types(source_ids: tuple[str, ...], mapping: Mapping[str, str] | None) -> tuple[str, ...] | None:
    if mapping is None:
        return None
    return _dedup(_enum_value(mapping.get(sid)) for sid in source_ids)


def case_event_count(case: Any) -> int | None:
    """How many events a stored case holds: its member list (``member_event_keys``,
    else ``member_event_ids``), which is what :func:`case_facts_from_cluster` counts
    (``Cluster.count``) for the same incident; else the trigger's ``observed_count``
    for a case stored without members; else ``None`` (unknown). The observed count is
    only the densest window of the primary rule, so it is never preferred over the
    members (the rule ``engine.threshold_tuner`` follows)."""
    # Round 19 (EVR, C15): every member attached (the retained list keeps the newest 1,000), the
    # rule ``engine.case_members.case_member_count`` states, inline so this module stays pure.
    retained = len(getattr(case, "member_event_keys", None) or getattr(case, "member_event_ids", None) or [])
    stored = getattr(case, "member_count", 0)
    members = max(retained, stored if isinstance(stored, int) and not isinstance(stored, bool) else 0)
    if members:
        return members
    trigger = getattr(case, "trigger_reason", None)
    observed = getattr(trigger, "observed_count", 0) if trigger is not None else 0
    if isinstance(observed, int) and not isinstance(observed, bool) and observed > 0:
        return observed
    return None


def case_facts_from_case(
    case: Any,
    *,
    prefs: Any = None,
    severity: str | None = None,
    source_types: Mapping[str, str] | None = None,
) -> CaseFacts:
    """:class:`CaseFacts` for a stored :class:`app.models.Case` (the attachment path
    and the second evaluation after the verdict).

    Pass ``prefs``, the live :class:`app.config.Preferences`: the severity band is
    then derived on the case source's declared severity ladder by the one shared
    helper ``engine.priority.band_of_case(case, prefs)``. Without it the helper reads
    the source's severity on the 0 to 100 identity ladder, so a Wazuh level 12 on a
    declared 0 to 16 ladder would read "low" where the Console shows "critical".
    ``severity``, when given, is used as the band as it is. ``source_types`` maps a
    source id to its ``SourceType`` value; pass it whenever the catalog may hold a
    ``type:`` criterion, which fails without it. The techniques are known once the
    case has a verdict; before that an empty list is pending.

    The facts agree with :func:`case_facts_from_cluster` for the same incident: the
    event count is the member count (:func:`case_event_count`) and the sources are
    the case's own (``source_id``). ``source_breakdown`` is never read: the
    cross-source pass sets it to the sources of every case in the linked group (the
    same value on every member), so it says what other cases saw, not this one."""
    rule_values: list[Any] = list(getattr(case, "rule_ids", None) or [])
    trigger = getattr(case, "trigger_reason", None)
    if trigger is not None:
        rule_values += [getattr(trigger, "rule_value", ""), *(getattr(trigger, "rule_values", None) or [])]
    entity = getattr(case, "entity", None)
    kinds: set[str] = set()
    if entity is not None:
        kind = CASE_ENTITY_KINDS.get(_enum_value(getattr(entity, "type", None)) or "")
        if kind:
            kinds.add(kind)
    band = severity if severity in _SEVERITY_RANK else band_of_case(case, prefs)
    source_ids = _dedup([getattr(case, "source_id", None)])
    verdict = _enum_value(getattr(case, "verdict", None))
    mitre_values = _techniques(getattr(case, "mitre", None) or [])
    count = case_event_count(case)
    return CaseFacts(
        rule_values=_dedup(rule_values),
        entity_types=frozenset(kinds),
        severity=band if band in _SEVERITY_RANK else None,
        source_ids=source_ids,
        source_types=_source_types(source_ids, source_types),
        verdict=verdict,
        status=_enum_value(getattr(case, "status", None)),
        tags=_dedup(getattr(case, "tags", None) or []),
        event_count=count,
        mitre=mitre_values if (verdict is not None or mitre_values) else None,
    )


def case_facts_from_cluster(
    cluster: Any,
    *,
    severity: str | None = None,
    source_types: Mapping[str, str] | None = None,
    mitre: Iterable[str] | None = None,
) -> CaseFacts:
    """:class:`CaseFacts` for a correlated :class:`app.models.Cluster` before its
    investigation (the investigator guidance path). Verdict, status and tags are
    pending (a runbook conditioned on a verdict or a status never matches here);
    ``mitre`` is known only when the caller extracted techniques the source asserted
    on the cluster's events. Pass ``source_types`` as for
    :func:`case_facts_from_case`."""
    rule_values: list[Any] = list(getattr(cluster, "rule_values", None) or [])
    try:
        primary = cluster.primary_rule()
    except Exception:  # noqa: BLE001 - a malformed cluster has no primary rule
        primary = None
    if primary:
        rule_values.insert(0, primary)
    entity = getattr(cluster, "entity", None)
    kinds: set[str] = set()
    if entity is not None:
        kind = CASE_ENTITY_KINDS.get(_enum_value(getattr(entity, "type", None)) or "")
        if kind:
            kinds.add(kind)
    try:
        source_ids = _dedup(cluster.contributing_source_ids())
    except Exception:  # noqa: BLE001
        source_ids = _dedup([getattr(cluster, "source_id", None)])
    count = int(getattr(cluster, "count", 0) or 0) or len(getattr(cluster, "member_event_keys", None) or []) or None
    mitre_values = _techniques(mitre) if mitre is not None else ()
    return CaseFacts(
        rule_values=_dedup(rule_values),
        entity_types=frozenset(kinds),
        severity=severity if severity in _SEVERITY_RANK else None,
        source_ids=source_ids,
        source_types=_source_types(source_ids, source_types),
        verdict=None,
        status=None,
        tags=None,
        event_count=count,
        mitre=mitre_values or None,
    )


# --------------------------------------------------------------------------- #
# The catalog
# --------------------------------------------------------------------------- #
RunbookOrigin = Literal["builtin", "operator", "imported"]


@dataclass(frozen=True)
class MatchableRunbook:
    """One matchable version: a built-in, or the live (Published) version of an
    operator runbook. ``published_at`` is ISO-8601 (``None`` for a built-in, which
    then counts as the oldest on the published-at tie rule)."""

    id: str
    version: int
    definition: RunbookDefinition
    origin: RunbookOrigin = "builtin"
    published_at: str | None = None

    @property
    def title(self) -> str:
        return self.definition.title


def matchable_catalog(
    builtins: Iterable[MatchableRunbook],
    operator_published: Iterable[MatchableRunbook],
    *,
    replaced_builtin_ids: Iterable[str] = (),
) -> tuple[MatchableRunbook, ...]:
    """The catalog :func:`match` runs over: every Published operator runbook (the
    caller passes only live, non-retired versions) and every built-in that no
    Published operator copy replaces. A built-in id always wins an id collision (an
    operator document that shadowed a bundled id was never used, §4.10.17). Ordered
    built-ins first, then operator runbooks, each by id."""
    replaced = set(replaced_builtin_ids)
    out: dict[str, MatchableRunbook] = {}
    for item in sorted(builtins, key=lambda r: r.id):
        if item.id not in replaced and item.id not in out:
            out[item.id] = item
    for item in sorted(operator_published, key=lambda r: r.id):
        if item.id not in out:
            out[item.id] = item
    return tuple(out.values())


# --------------------------------------------------------------------------- #
# Evaluation
# --------------------------------------------------------------------------- #
_LIST_CRITERIA = ("rule_ids", "mitre", "entity_types", "sources", "verdicts", "statuses", "any_tags")
#: Criteria whose fact is the outcome of the investigation or the case policy: while
#: it is pending the runbook never matches, even behind a rule match (module
#: docstring).
OUTCOME_CRITERIA: frozenset[str] = frozenset({"verdicts", "statuses"})
#: The order criteria are evaluated and listed in an explanation.
CRITERIA_ORDER: tuple[str, ...] = (
    "rule_ids", "mitre", "entity_types", "severity_at_least", "sources", "verdicts", "statuses",
    "any_tags", "min_event_count", "always",
)


def _bounded(values: Iterable[str]) -> list[str]:
    out: list[str] = []
    for value in values:
        if len(out) >= EXPLANATION_MAX_VALUES:
            break
        text = str(value)
        out.append(text if len(text) <= EXPLANATION_MAX_VALUE_CHARS else text[:EXPLANATION_MAX_VALUE_CHARS])
    return out


def technique_matches(expected: str, actual: str) -> bool:
    """A runbook technique matches a case technique when they are equal or the
    runbook names the parent of the case's sub-technique (``T1110`` matches
    ``T1110.003``; ``T1110.003`` does not match ``T1110``). Both must be well-formed
    technique ids: anything else (``T1110.`` followed by free text) never matches."""
    want = technique_id(expected)
    have = technique_id(actual)
    if want is None or have is None:
        return False
    return have == want or ("." not in want and have.startswith(want + "."))


def present_criteria(aw: AppliesWhen) -> list[str]:
    """The criteria a runbook states, in :data:`CRITERIA_ORDER`."""
    out: list[str] = []
    for name in CRITERIA_ORDER:
        if name in _LIST_CRITERIA:
            if getattr(aw, name):
                out.append(name)
        elif name == "severity_at_least" and aw.severity_at_least is not None:
            out.append(name)
        elif name == "min_event_count" and aw.min_event_count is not None:
            out.append(name)
        elif name == "always" and aw.always:
            out.append(name)
    return out


@dataclass(frozen=True)
class Evaluation:
    """One runbook evaluated against one case. ``pending`` lists criteria whose fact
    is not known yet; ``matches`` is the rule of the module docstring; ``tier`` is
    ``None`` when it does not match. When it does not match, ``missed`` holds every
    failed criterion and then every pending one (``actual`` ``None``). When it
    matches with pending criteria (behind a rule match), they are in ``pending`` and
    in the explanation's ``missed`` with ``actual`` ``None`` ("not known yet"), so the
    Why attached text lists them too."""

    matched: tuple[MatchedCriterion, ...]
    missed: tuple[MissedCriterion, ...]
    pending: tuple[str, ...]
    matches: bool
    tier: int | None

    def explanation(self, *, tie: bool = False) -> MatchExplanation:
        return MatchExplanation(
            tier=self.tier if self.tier is not None else 0,
            matched=list(self.matched),
            missed=list(self.missed),
            tie=tie,
        )


# --------------------------------------------------------------------------- #
# Rule name patterns (Round 21, R21-RBS, RBS-D13)
# --------------------------------------------------------------------------- #
#: The prefix and bounds of a rule name pattern live with its validation in
#: ``runbook_model`` (``RULE_PATTERN_PREFIX``, ``RULE_PATTERN_MAX_CHARS``, ``RULE_PATTERNS_MAX``).
#: How much of a case rule value a pattern is compared with.
RULE_PATTERN_VALUE_MAX_CHARS = 512


def split_rule_entries(entries: Iterable[Any]) -> tuple[list[str], list[str]]:
    """``(literals, patterns)`` of ``applies_when.rule_ids``: the trimmed entries compared as
    written, and the trimmed glob text of each valid ``pattern:`` entry, at most
    :data:`RULE_PATTERNS_MAX`. A pattern the editor's validation refuses (empty, over
    :data:`RULE_PATTERN_MAX_CHARS` characters, more than 3 ``*``, fewer than 4 letters or digits;
    ``runbook_model.rule_pattern_valid``) is dropped, so it never matches: a stored
    ``pattern:*`` cannot match every case, and a long pattern is never cut to a shorter one that
    matches more (the safe direction, as RBS-D13 takes for a rollback)."""
    literals: list[str] = []
    patterns: list[str] = []
    for raw in entries:
        if not isinstance(raw, str):
            continue
        entry = raw.strip()
        if not entry:
            continue
        if entry.startswith(RULE_PATTERN_PREFIX):
            glob = entry[len(RULE_PATTERN_PREFIX):].strip()
            if len(patterns) < RULE_PATTERNS_MAX and rule_pattern_valid(glob):
                patterns.append(glob)
        else:
            literals.append(entry)
    return literals, patterns


#: Compiled patterns kept between calls (a pattern is short and the catalogue small); the
#: cache is emptied when it reaches this size, so it stays bounded whatever is stored.
_GLOB_CACHE_MAX = 4096
_GLOB_CACHE: dict[str, "_Glob"] = {}
_VALUE_CACHE_MAX = 512
_VALUE_CACHE: dict[str, "_Text"] = {}


@dataclass(frozen=True)
class _Piece:
    """One run of a pattern between two ``*``: its length and its literal chunks as
    ``(offset, text)`` (the ``?`` positions are the gaps between them)."""

    length: int
    chunks: tuple[tuple[int, str], ...]
    literal: str | None  # the whole piece when it holds no ``?``


@dataclass(frozen=True)
class _Glob:
    pieces: tuple[_Piece, ...]


class _Text:
    """A casefolded value (its first 512 characters) and, made on first use, one bit mask per
    character: bit ``i`` is set where the text holds that character."""

    __slots__ = ("text", "_masks")

    def __init__(self, text: str) -> None:
        self.text = text
        self._masks: dict[str, int] = {}

    def mask(self, char: str) -> int:
        found = self._masks.get(char)
        if found is None:
            found = 0
            i = self.text.find(char)
            while i >= 0:
                found |= 1 << i
                i = self.text.find(char, i + 1)
            self._masks[char] = found
        return found


def _piece(text: str) -> _Piece:
    chunks: list[tuple[int, str]] = []
    start = 0
    for index, char in enumerate(text + "?"):
        if char == "?":
            if index > start:
                chunks.append((start, text[start:index]))
            start = index + 1
    return _Piece(length=len(text), chunks=tuple(chunks), literal=None if "?" in text else text)


def _compiled(pattern: str) -> _Glob:
    found = _GLOB_CACHE.get(pattern)
    if found is None:
        if len(_GLOB_CACHE) >= _GLOB_CACHE_MAX:
            _GLOB_CACHE.clear()
        found = _Glob(pieces=tuple(_piece(part) for part in pattern.casefold().split("*")))
        _GLOB_CACHE[pattern] = found
    return found


def _text_of(value: str) -> _Text:
    head = value[:RULE_PATTERN_VALUE_MAX_CHARS]
    found = _VALUE_CACHE.get(head)
    if found is None:
        if len(_VALUE_CACHE) >= _VALUE_CACHE_MAX:
            _VALUE_CACHE.clear()
        found = _Text(head.casefold())
        _VALUE_CACHE[head] = found
    return found


def _piece_at(piece: _Piece, text: str, pos: int) -> bool:
    """Whether ``piece`` matches ``text`` exactly at ``pos``."""
    if pos < 0 or pos + piece.length > len(text):
        return False
    return all(text.startswith(chunk, pos + offset) for offset, chunk in piece.chunks)


def _piece_find(piece: _Piece, source: _Text, pos: int, end: int) -> int:
    """The first start ``i >= pos`` where ``piece`` matches with ``i + length <= end``, or
    ``-1``. A piece without ``?`` is a plain substring search; a piece with ``?`` intersects
    the shifted character masks of its literal characters (bit parallel, so the cost is one
    big-integer operation per literal character, whatever the text holds)."""
    last = end - piece.length
    if last < pos:
        return -1
    if piece.literal is not None:
        return source.text.find(piece.literal, pos, end)
    starts = ((1 << (last + 1)) - 1) >> pos << pos
    for offset, chunk in piece.chunks:
        for step, char in enumerate(chunk):
            starts &= source.mask(char) >> (offset + step)
            if not starts:
                return -1
    return (starts & -starts).bit_length() - 1


def glob_match(pattern: str, value: str) -> bool:
    """Whether ``value`` matches the glob ``pattern``: ``*`` any run of characters, ``?`` one
    character, case ignored (``casefold``), against the first 512 characters of ``value``.

    No regular expression. The pattern is split at each ``*``; the first piece must match at
    the start, the last at the end, and each middle piece is found leftmost after the one
    before (the greedy leftmost choice is always safe between two ``*``). A piece without
    ``?`` is a substring search; a piece with ``?`` uses bit masks of the value's characters.
    The result equals the iterative two-pointer wildcard algorithm (a differential test
    holds them together) at a bounded cost: one Rules selection over 212 runbooks of 20
    patterns of the slowest shape stays under 2 s."""
    glob = _compiled(pattern)
    source = _text_of(value)
    text = source.text
    pieces = glob.pieces
    if len(pieces) == 1:
        return len(text) == pieces[0].length and _piece_at(pieces[0], text, 0)
    first, last = pieces[0], pieces[-1]
    low = first.length
    high = len(text) - last.length
    if high < low or not _piece_at(first, text, 0) or not _piece_at(last, text, high):
        return False
    pos = low
    for piece in pieces[1:-1]:
        found = _piece_find(piece, source, pos, high)
        if found < 0:
            return False
        pos = found + piece.length
    return True


def _rule_hit(value: str, literals: list[str], patterns: list[str]) -> bool:
    return value in literals or any(glob_match(p, value) for p in patterns)


# --------------------------------------------------------------------------- #
# What a runbook says, computed once per definition (Round 21, SIGNOFF I13)
# --------------------------------------------------------------------------- #
_K = TypeVar("_K")
_V = TypeVar("_V")
#: How many definitions a :class:`DefinitionCache` holds; it is emptied when full, so it stays
#: bounded whatever passes through it (the live catalogue is far smaller).
DEFINITION_CACHE_MAX = 4096
#: How many distinct contents a :class:`DefinitionCache` built ``by_content`` remembers; when
#: full it is emptied, or, built ``evict_oldest``, drops its oldest content for each new one (the
#: built-in and operator catalogues, a trial's as-if-published copy and the Demo overlay fit many
#: times over).
DEFINITION_CONTENT_MAX = 1024
_ABSENT = object()
#: The small immutable values compiled forms hold, one object per distinct value
#: (:func:`_shared`).
_SHARED: dict[Any, Any] = {}
_SHARED_MAX = 4096
_T = TypeVar("_T")


def _shared(value: _T) -> _T:
    """``value`` (a frozenset, or a tuple of text), the same object for every compiled form that
    holds an equal one: both are immutable, so sharing one changes nothing a reader sees. Few
    runbooks differ in these small values (the criteria they state, their entity types, verdicts
    and statuses, their techniques' base ids and tactics), so a catalogue holds a handful of each
    rather than one per runbook, for the collector to track and for the next collection to count
    towards (SIGNOFF I22). Bounded by :data:`_SHARED_MAX`, emptied when full."""
    try:
        found = _SHARED.get(value)
    except TypeError:  # a value that cannot be hashed is kept as it is
        return value
    if found is not None and type(found) is type(value):
        return found  # type: ignore[no-any-return]
    if len(_SHARED) >= _SHARED_MAX:
        _SHARED.clear()
    _SHARED[value] = value
    return value


def _shared_set(values: Iterable[Any]) -> frozenset[Any]:
    """``frozenset(values)``, shared with every compiled form whose set holds the same values
    (:func:`_shared`)."""
    return _shared(frozenset(values))


#: What a compiled form holds for no values: one empty frozenset that every form shares (it is
#: immutable, and ``value in`` reads it as it reads a dictionary of keys).
_NO_KEYS: frozenset[Any] = frozenset()


def _keys(values: Iterable[Any]) -> Collection[Any]:
    """``values`` as a dictionary of keys, for a compiled form that only asks whether a value is
    one of them (``value in keys``, as fast as a frozenset's): a dictionary of text keys is one
    the cyclic collector never tracks, where a frozenset is always tracked (SIGNOFF I22). No
    values: the one shared empty set, :data:`_NO_KEYS`. Never written to after it is built."""
    return dict.fromkeys(values) or _NO_KEYS


class _Entry(weakref.ref):
    """One :class:`DefinitionCache` entry: a weak reference to the definition that also holds
    the definition's ``id`` (``key``), the snapshot the value was built from (``kept``) and the
    value. It is the one object an entry adds that the cyclic collector tracks: the snapshot is
    a tuple of atomic values and tuples of them, which the collector stops tracking at its first
    pass, and the callback that removes the entry when its definition is collected is one
    function per cache, not a closure per entry (SIGNOFF I22)."""

    __slots__ = ("key", "kept", "value")
    key: int
    kept: tuple[Any, ...]
    value: Any


class DefinitionCache(Generic[_K, _V]):
    """Values derived from one runbook definition object, built once and reused while that
    object lives and still holds what the value was built from.

    The key is the object itself (its ``id``, checked through a weak reference, so a new object
    that later takes the same address is never served a dead one's value, and an entry goes when
    its definition is collected). Each entry also keeps the values the build read (``snapshot``),
    compared with the definition's on every read, by value: a definition whose field is assigned
    a new value, or whose list is edited in place (appended to, an item replaced, emptied), is
    built again. ``snapshot`` returns those values as immutable copies, every list as a tuple of
    its items, so an edit made in place to the definition's list is seen when its next snapshot
    is compared with the one kept (SIGNOFF I22: a tuple of atomic values is one object the cyclic
    collector stops tracking, where a copied list stays tracked for as long as the entry lives).

    ``by_content``: a definition seen for the first time whose snapshot equals, by value, one
    already built (a catalogue decoded again after a library write, the Demo overlay's copies,
    a replay cell's catalogue) is given that value instead of building it again; the snapshot is
    the content table's key. This is right only while the build reads nothing its snapshot
    leaves out; the two production caches name every field they read
    (``tests/test_round21_selection_cache.py`` holds the build's reads to the snapshot's), and a
    cache whose snapshot is partial leaves ``by_content`` off. The values are immutable and
    computed from the content alone, so a value shared between two definitions tells neither
    anything it does not already hold. Bounded by :data:`DEFINITION_CACHE_MAX` definitions and
    :data:`DEFINITION_CONTENT_MAX` contents, each table emptied when full.

    ``evict_oldest``: a full content table drops its oldest content for each one it files (the
    order kept in a ring of the table's size), rather than being emptied (SIGNOFF I22,
    PERF3-V1). Emptied whole, a table of large values frees a thousand of them at once, which
    the cyclic collector's young count, already at zero, cannot set against the new values it
    goes on counting, so while definitions churn its young collections, and the full ones they
    lead to, land in the calls that file values; dropping one value for each new one keeps the
    count where it was. The selection cache, whose values are the larger ones, is built so.

    Safe to use from the event loop and the selection worker threads at once on the CPython the
    backend ships (SIGNOFF I23): every read and write is one dictionary or list operation, which
    is atomic, the values are immutable, and a race only builds a value twice or drops an entry
    early, which is a miss, never a wrong answer (two values filed into one slot of the ring at
    once can leave one outside it, which then goes when the table is next found full). A value
    goes into the content table only when the definition still holds, after the build, what it
    held before, so a definition edited while it is built never files its value under the
    content it no longer has."""

    __slots__ = ("_build", "_snapshot", "_entries", "_max", "_by_content", "_content",
                 "_content_max", "_gone", "_with_snapshot", "_ring", "_ring_at", "builds")

    def __init__(self, build: Callable[..., _V], snapshot: Callable[[_K], tuple[Any, ...]],
                 max_entries: int = DEFINITION_CACHE_MAX, *, by_content: bool = False,
                 content_max: int = DEFINITION_CONTENT_MAX, with_snapshot: bool = False,
                 evict_oldest: bool = False) -> None:
        self._build = build
        #: ``build(definition, snapshot)`` rather than ``build(definition)``: a build that hands
        #: part of its snapshot on (the selection cache gives the compiled Applies when its own).
        self._with_snapshot = with_snapshot
        self._snapshot = snapshot
        entries: dict[int, _Entry] = {}
        self._entries = entries
        self._max = max_entries
        self._by_content = by_content
        self._content: dict[tuple[Any, ...], _V] = {}
        self._content_max = content_max
        #: ``evict_oldest``: the content table's keys in the order they were filed, one slot per
        #: content the table holds, and the slot the next one takes.
        self._ring: list[Any] | None = [None] * content_max if evict_oldest else None
        self._ring_at = 0
        #: How many values were built (a test counts them).
        self.builds = 0

        def gone(entry: _Entry) -> None:
            """The definition of ``entry`` was collected: its entry goes, unless the key already
            holds a newer one (a new object at the same address)."""
            if entries.get(entry.key) is entry:
                entries.pop(entry.key, None)

        self._gone = gone

    def get(self, definition: _K) -> _V:
        key = id(definition)
        snapshot = self._snapshot(definition)
        entry = self._entries.get(key)
        if entry is not None and entry() is definition and entry.kept == snapshot:
            return entry.value
        shared = self._by_content
        value: Any = _ABSENT
        if shared:
            try:
                value = self._content.get(snapshot, _ABSENT)
            except TypeError:  # a value that cannot be hashed: this definition skips the layer
                shared = False
        if value is _ABSENT:
            value = (self._build(definition, snapshot) if self._with_snapshot
                     else self._build(definition))
            self.builds += 1
            if shared and self._snapshot(definition) == snapshot:
                self._file(snapshot, value)
        entries = self._entries
        if len(entries) >= self._max:
            entries.clear()
        entry = _Entry(definition, self._gone)
        entry.key = key
        entry.kept = snapshot
        entry.value = value
        entries[key] = entry
        return value

    def by_content(self, definition: _K, snapshot: tuple[Any, ...]) -> _V:
        """The value for ``definition`` whose snapshot is ``snapshot`` (equal to what
        ``snapshot(definition)`` gives), from the content table, or built and filed there,
        without an entry of its own: for a caller that keeps the value inside its own (the
        selection cache's compiled form holds the compiled Applies when), so the definition
        costs that caller one entry, not two. A later :meth:`get` for the definition finds the
        value by its content. ``by_content`` caches only."""
        try:
            value = self._content.get(snapshot, _ABSENT)
            hashable = True
        except TypeError:  # a value that cannot be hashed: build it, as :meth:`get` would
            value, hashable = _ABSENT, False
        if value is _ABSENT:
            value = (self._build(definition, snapshot) if self._with_snapshot
                     else self._build(definition))
            self.builds += 1
            if hashable and self._snapshot(definition) == snapshot:
                self._file(snapshot, value)
        return value

    def _file(self, snapshot: tuple[Any, ...], value: _V) -> None:
        """Files ``value`` in the content table under ``snapshot``, keeping the table bounded:
        built ``evict_oldest``, the content filed longest ago goes first; otherwise a full table
        is emptied."""
        content = self._content
        ring = self._ring
        if ring is not None:
            at = self._ring_at
            self._ring_at = (at + 1) % len(ring)
            oldest = ring[at]
            ring[at] = snapshot
            if oldest is not None:
                content.pop(oldest, None)
        if len(content) >= self._content_max:
            content.clear()
        content[snapshot] = value

    def __len__(self) -> int:
        return len(self._entries)

    def clear(self) -> None:
        self._entries.clear()
        self._content.clear()
        if self._ring is not None:
            self._ring[:] = [None] * len(self._ring)
            self._ring_at = 0


def _criteria_snapshot(definition: Any) -> tuple[Any, ...]:
    """Every value :class:`CompiledCriteria` is built from: each field of ``applies_when``, every
    list as a tuple of its items (compared by value, so equal values give an equal build)."""
    aw = definition.applies_when
    return (tuple(aw.rule_ids), tuple(aw.mitre), tuple(aw.entity_types), aw.severity_at_least,
            tuple(aw.sources), tuple(aw.verdicts), tuple(aw.statuses), tuple(aw.any_tags),
            aw.min_event_count, aw.always)


@dataclass(frozen=True, eq=False)
class CompiledCriteria:
    """A runbook's ``applies_when`` as :func:`match` reads it, computed once per definition
    (:func:`compiled_criteria`): the criteria it states, in :data:`CRITERIA_ORDER`, and each
    criterion's expected values in the form a comparison needs. :func:`_matches_tier` decides
    from these exactly what :func:`evaluate` decides; :func:`evaluate` still builds every
    explanation. A value only ever looked up (``value in``) is a dictionary of keys
    (:func:`_keys`), or for a few literal rule ids the tuple of them, and the technique ids and
    entity types are frozensets shared by every runbook that holds the same ones
    (:func:`_shared_set`), so the collector tracks as few objects per runbook as Python allows
    (SIGNOFF I22); none of them is written to after it is built."""

    names: tuple[str, ...]
    always: bool
    rule_literals: Collection[str]
    rule_literal_list: tuple[str, ...]
    rule_patterns: tuple[str, ...]
    mitre_ids: frozenset[str]
    entity_types: frozenset[str]
    severity_rank: int
    source_ids: Collection[str]
    source_types: Collection[str]
    verdicts: tuple[str, ...]
    statuses: tuple[str, ...]
    tags: Collection[str]
    min_event_count: int
    has_rule_ids: bool


#: Up to this many literal rule ids, all text, are looked up in the runbook's tuple of them (as
#: fast as in a dictionary at this size, with the same answer for text) rather than in a
#: dictionary of their own: one object fewer per runbook (SIGNOFF I22).
_FEW_LITERALS = 4


def _compile_criteria(definition: Any, snapshot: tuple[Any, ...] | None = None) -> CompiledCriteria:
    """``snapshot``: ``definition``'s :func:`_criteria_snapshot` as the cache took it; when the
    rule ids are all plain literals, the compiled form holds the snapshot's own tuple of them
    rather than an equal copy (SIGNOFF I22)."""
    aw = definition.applies_when
    wanted = [r.strip() for r in aw.rule_ids if r and r.strip()]
    literals, patterns = split_rule_entries(wanted)
    literal_list = tuple(literals)
    if snapshot is not None and literal_list == snapshot[0]:
        literal_list = snapshot[0]
    texts = [v for v in literals if isinstance(v, str)]
    mitre_wanted = [t.strip().upper() for t in aw.mitre if t and t.strip()]
    sources = [s.strip() for s in aw.sources]
    return CompiledCriteria(
        names=_shared(tuple(present_criteria(aw))),
        always=bool(aw.always),
        rule_literals=(literal_list if len(texts) == len(literals) <= _FEW_LITERALS
                       else _keys(texts)),
        rule_literal_list=literal_list,
        rule_patterns=tuple(patterns),
        mitre_ids=_shared_set(t for t in (technique_id(w) for w in mitre_wanted) if t is not None),
        entity_types=_shared_set(aw.entity_types),
        severity_rank=(_SEVERITY_RANK[aw.severity_at_least or "info"]
                       if aw.severity_at_least is not None else 0),
        source_ids=_keys(s for s in sources if s and not s.startswith("type:")),
        source_types=_keys(s[5:] for s in sources if s.startswith("type:")),
        verdicts=_shared(tuple(aw.verdicts)),
        statuses=_shared(tuple(s.strip() for s in aw.statuses)),
        tags=_keys(t.strip().casefold() for t in aw.any_tags if t.strip()),
        min_event_count=int(aw.min_event_count or 0),
        has_rule_ids=bool(aw.rule_ids),
    )


_CRITERIA_CACHE: DefinitionCache[Any, CompiledCriteria] = DefinitionCache(
    _compile_criteria, _criteria_snapshot, by_content=True, with_snapshot=True)


def compiled_criteria(definition: RunbookDefinition) -> CompiledCriteria:
    """``definition``'s :class:`CompiledCriteria`, built once per definition object (or shared
    with an earlier definition whose Applies when holds the same values)."""
    return _CRITERIA_CACHE.get(definition)


class _CaseProbe:
    """What :func:`_matches_tier` reads of one case, computed once per :func:`match` call: the
    case's techniques held to the grammar (``None`` while pending)."""

    __slots__ = ("facts", "techniques")

    def __init__(self, facts: CaseFacts) -> None:
        self.facts = facts
        self.techniques = _techniques(facts.mitre) if facts.mitre is not None else None


_MISSED, _MATCHED, _PENDING = 0, 1, 2


def _rule_value_hit(value: Any, criteria: CompiledCriteria) -> bool:
    """:func:`_rule_hit` on the compiled form: a literal (a set lookup for text, the list for any
    other value, as ``in`` on a list compares) or a pattern."""
    if isinstance(value, str):
        if value in criteria.rule_literals:
            return True
    elif value in criteria.rule_literal_list:
        return True
    patterns = criteria.rule_patterns
    return bool(patterns) and any(glob_match(p, value) for p in patterns)


def _state(name: str, criteria: CompiledCriteria, probe: _CaseProbe) -> int:
    """Whether one present criterion matched, missed or waits, as :func:`_check` decides it (the
    values :func:`_check` reports are left to :func:`evaluate`)."""
    facts = probe.facts
    if name == "rule_ids":
        return _MATCHED if any(_rule_value_hit(r, criteria) for r in facts.rule_values) else _MISSED
    if name == "mitre":
        have = probe.techniques
        if have is None:
            return _PENDING
        for t in have:
            # A parent the runbook names covers its sub-techniques; the base id holds no dot, so
            # it is one of the runbook's ids exactly when it is one of its parents.
            if t in criteria.mitre_ids or ("." in t and t.split(".")[0] in criteria.mitre_ids):
                return _MATCHED
        return _MISSED
    if name == "entity_types":
        return _MISSED if criteria.entity_types.isdisjoint(facts.entity_types) else _MATCHED
    if name == "severity_at_least":
        if facts.severity is None:
            return _PENDING
        met = _SEVERITY_RANK.get(facts.severity, -1) >= criteria.severity_rank
        return _MATCHED if met else _MISSED
    if name == "sources":
        if any(s in criteria.source_ids for s in facts.source_ids):
            return _MATCHED
        if facts.source_types and any(t in criteria.source_types for t in facts.source_types):
            return _MATCHED
        return _MISSED
    if name == "verdicts":
        if facts.verdict is None:
            return _PENDING
        return _MATCHED if facts.verdict in criteria.verdicts else _MISSED
    if name == "statuses":
        if facts.status is None:
            return _PENDING
        return _MATCHED if facts.status in criteria.statuses else _MISSED
    if name == "any_tags":
        if facts.tags is None:
            return _PENDING
        return _MATCHED if any(t.casefold() in criteria.tags for t in facts.tags) else _MISSED
    if name == "min_event_count":
        if facts.event_count is None:
            return _PENDING
        return _MATCHED if facts.event_count >= criteria.min_event_count else _MISSED
    if name == "always":
        return _MATCHED
    raise ValueError(f"unknown criterion {name}")  # pragma: no cover


def criteria_block(criteria: CompiledCriteria, names: Iterable[str], probe: _CaseProbe) -> bool:
    """Whether one of ``names`` (criteria ``criteria`` states) misses on the case, or waits for
    the verdict or the status, as :func:`_check` decides it."""
    for name in names:
        state = _state(name, criteria, probe)
        if state == _MISSED or (state == _PENDING and name in OUTCOME_CRITERIA):
            return True
    return False


def _matches_tier(criteria: CompiledCriteria, probe: _CaseProbe) -> int | None:
    """The tier :func:`evaluate` gives this runbook on this case, or ``None`` when it does not
    match, decided without building an explanation: it stops at the first criterion that misses
    (any miss fails the match) or waits for the verdict or the status (which always blocks), so
    a runbook whose rules do not name the case costs one rule lookup."""
    if criteria.always:
        return 0
    if not criteria.names:
        return None
    matched = rule_hit = mitre_hit = pending = False
    for name in criteria.names:
        state = _state(name, criteria, probe)
        if state == _MISSED:
            return None
        if state == _MATCHED:
            matched = True
            if name == "rule_ids":
                rule_hit = True
            elif name == "mitre":
                mitre_hit = True
        elif name in OUTCOME_CRITERIA:
            return None
        else:
            pending = True
    if not matched or (pending and not rule_hit):
        return None
    if rule_hit:
        return 3
    return 2 if mitre_hit and not criteria.has_rule_ids else 1


def _check(name: str, aw: AppliesWhen, facts: CaseFacts) -> tuple[str, Any, Any]:
    """``("matched", value, None)``, ``("missed", expected, actual)`` or
    ``("pending", expected, None)`` for one present criterion."""
    if name == "rule_ids":
        wanted = [r.strip() for r in aw.rule_ids if r and r.strip()]
        literals, patterns = split_rule_entries(wanted)
        # A pattern hit is a rule hit (tier 3); the value reported is the case's rule value.
        hits = [r for r in facts.rule_values if _rule_hit(r, literals, patterns)]
        if hits:
            return "matched", _bounded(hits), None
        return "missed", _bounded(wanted), _bounded(facts.rule_values)
    if name == "mitre":
        wanted = [t.strip().upper() for t in aw.mitre if t and t.strip()]
        if facts.mitre is None:
            return "pending", _bounded(wanted), None
        have = _techniques(facts.mitre)  # facts built by hand are held to the grammar too
        hits = [t for t in have if any(technique_matches(w, t) for w in wanted)]
        if hits:
            return "matched", _bounded(hits), None
        return "missed", _bounded(wanted), _bounded(have)
    if name == "entity_types":
        hits = [t for t in aw.entity_types if t in facts.entity_types]
        if hits:
            return "matched", _bounded(hits), None
        return "missed", list(aw.entity_types), sorted(facts.entity_types)
    if name == "severity_at_least":
        if facts.severity is None:
            return "pending", aw.severity_at_least, None
        if _SEVERITY_RANK.get(facts.severity, -1) >= _SEVERITY_RANK[aw.severity_at_least or "info"]:
            return "matched", facts.severity, None
        return "missed", aw.severity_at_least, facts.severity
    if name == "sources":
        wanted_ids = [s.strip() for s in aw.sources if s.strip() and not s.strip().startswith("type:")]
        wanted_types = [s.strip()[5:] for s in aw.sources if s.strip().startswith("type:")]
        hits = [s for s in facts.source_ids if s in wanted_ids]
        if facts.source_types:
            hits += [f"type:{t}" for t in facts.source_types if t in wanted_types]
        if hits:
            return "matched", _bounded(hits), None
        # Source types are configuration, never "not known yet": without them a
        # ``type:`` criterion fails closed (the module docstring).
        actual = list(facts.source_ids) + [f"type:{t}" for t in (facts.source_types or ())]
        return "missed", _bounded(aw.sources), _bounded(actual)
    if name == "verdicts":
        if facts.verdict is None:
            return "pending", list(aw.verdicts), None
        if facts.verdict in aw.verdicts:
            return "matched", facts.verdict, None
        return "missed", list(aw.verdicts), facts.verdict
    if name == "statuses":
        if facts.status is None:
            return "pending", _bounded(aw.statuses), None
        if facts.status in [s.strip() for s in aw.statuses]:
            return "matched", facts.status, None
        return "missed", _bounded(aw.statuses), facts.status
    if name == "any_tags":
        if facts.tags is None:
            return "pending", _bounded(aw.any_tags), None
        wanted = {t.strip().casefold() for t in aw.any_tags if t.strip()}
        hits = [t for t in facts.tags if t.casefold() in wanted]
        if hits:
            return "matched", _bounded(hits), None
        return "missed", _bounded(aw.any_tags), _bounded(facts.tags)
    if name == "min_event_count":
        if facts.event_count is None:
            return "pending", aw.min_event_count, None
        if facts.event_count >= int(aw.min_event_count or 0):
            return "matched", facts.event_count, None
        return "missed", aw.min_event_count, facts.event_count
    if name == "always":
        return "matched", None, None
    raise ValueError(f"unknown criterion {name}")  # pragma: no cover


def evaluate(facts: CaseFacts, definition: RunbookDefinition) -> Evaluation:
    """Evaluate one runbook's ``applies_when`` against ``facts`` (see the module
    docstring for the rule)."""
    aw = definition.applies_when
    names = compiled_criteria(definition).names
    matched: list[MatchedCriterion] = []
    missed: list[MissedCriterion] = []
    pending: list[tuple[str, Any]] = []
    for name in names:
        state, a, b = _check(name, aw, facts)
        if state == "matched":
            matched.append(MatchedCriterion(criterion=name, value=a))
        elif state == "missed":
            missed.append(MissedCriterion(criterion=name, expected=a, actual=b))
        else:
            pending.append((name, a))
    matched_names = {m.criterion for m in matched}
    if aw.always:
        return Evaluation(tuple(matched), (), (), True, 0)
    if not names:
        return Evaluation((), (), (), False, None)
    rule_hit = "rule_ids" in matched_names
    waits_for_outcome = any(name in OUTCOME_CRITERIA for name, _ in pending)
    ok = not missed and bool(matched) and not waits_for_outcome and (not pending or rule_hit)
    # A pending criterion is reported as missed with no actual value ("not known
    # yet"): when it keeps the runbook from matching, and when the runbook matched on
    # its rules without it, so the explanation never hides a condition that was not
    # checked.
    missed += [MissedCriterion(criterion=name, expected=expected, actual=None)
               for name, expected in pending]
    tier: int | None = None
    if ok:
        if rule_hit:
            tier = 3
        elif "mitre" in matched_names and not aw.rule_ids:
            tier = 2
        else:
            tier = 1
    return Evaluation(tuple(matched), tuple(missed), tuple(name for name, _ in pending), ok, tier)


def near_misses(facts: CaseFacts, runbook: RunbookDefinition | MatchableRunbook) -> list[MissedCriterion]:
    """The criteria that keep ``runbook`` from matching ``facts`` (empty when it
    matches): every failed criterion and, when they block the match, the ones whose
    fact is not known yet (``actual`` ``None``). Used by the editor's match preview."""
    definition = runbook.definition if isinstance(runbook, MatchableRunbook) else runbook
    result = evaluate(facts, definition)
    return [] if result.matches else list(result.missed)


#: A near miss in the match preview: at least one criterion matched and exactly
#: this many failed.
NEAR_MISS_MAX_FAILED = 1


def is_near_miss(result: Evaluation) -> bool:
    """True when ``result`` did not match but came close: at least one criterion
    matched and exactly one failed (a fallback or an empty runbook never is)."""
    return (not result.matches and bool(result.matched)
            and 0 < len(result.missed) <= NEAR_MISS_MAX_FAILED)


# --------------------------------------------------------------------------- #
# Selection
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class RankedCandidate:
    """A matching runbook with its explanation and rank key."""

    runbook: MatchableRunbook
    evaluation: Evaluation
    explanation: MatchExplanation

    @property
    def tier(self) -> int:
        return self.explanation.tier


@dataclass(frozen=True)
class MatchResult:
    """The winner (``None`` when nothing matched), its explanation, every matching
    candidate in rank order, and the ids that tied with the winner up to the id rule
    (the winner first; empty without a tie)."""

    winner: MatchableRunbook | None
    explanation: MatchExplanation | None
    candidates: tuple[RankedCandidate, ...] = field(default_factory=tuple)
    tied: tuple[str, ...] = ()


def _published_ts(value: str | None) -> float:
    if not value:
        return float("-inf")
    try:
        moment = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return float("-inf")
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.timestamp()


def _rank_key(item: MatchableRunbook, result: Evaluation) -> tuple[Any, ...]:
    return (
        -(result.tier if result.tier is not None else -1),
        -int(item.definition.priority),
        -len(result.matched),
        -_published_ts(item.published_at),
    )


def match(
    facts: CaseFacts,
    catalog: Iterable[MatchableRunbook],
    *,
    fallback: bool = True,
) -> MatchResult:
    """Choose the runbook for ``facts`` from ``catalog`` (see the module docstring).
    ``fallback=False`` (``runbooks.fallback`` off) leaves out every ``always``
    runbook. Pure and deterministic: the same facts and catalog always give the same
    result.

    Each runbook is first decided on its compiled criteria (:func:`compiled_criteria`,
    :func:`_matches_tier`), which never builds an explanation; only a runbook that matches is
    evaluated in full, so the result is :func:`evaluate`'s for every candidate."""
    compiled = _CRITERIA_CACHE.get  # compiled_criteria without its own call frame, per runbook
    return match_compiled(facts, [(item, compiled(item.definition)) for item in catalog],
                          fallback=fallback)


def match_compiled(
    facts: CaseFacts,
    pairs: Sequence[tuple[MatchableRunbook, CompiledCriteria]],
    *,
    fallback: bool = True,
) -> MatchResult:
    """:func:`match` over ``(runbook, compiled_criteria(runbook.definition))`` pairs, for a
    caller that already holds each runbook's compiled criteria (the selector's preparation)."""
    probe = _CaseProbe(facts)
    scored: list[tuple[tuple[Any, ...], MatchableRunbook, Evaluation]] = []
    for item, criteria in pairs:
        if not fallback and criteria.always:
            continue
        if _matches_tier(criteria, probe) is None:
            continue
        result = evaluate(facts, item.definition)
        if result.matches:
            scored.append((_rank_key(item, result), item, result))
    if not scored:
        return MatchResult(None, None, (), ())
    scored.sort(key=lambda entry: (entry[0], entry[1].id))
    top_key = scored[0][0]
    tied = tuple(entry[1].id for entry in scored if entry[0] == top_key)
    tie = len(tied) > 1
    candidates = tuple(
        RankedCandidate(item, result, result.explanation(tie=(tie and index == 0)))
        for index, (_key, item, result) in enumerate(scored)
    )
    winner = candidates[0]
    return MatchResult(winner.runbook, winner.explanation, candidates, tied if tie else ())


# --------------------------------------------------------------------------- #
# Plain words (audit rows, chat, the Why attached summary)
# --------------------------------------------------------------------------- #
_CRITERION_NOUNS: dict[str, tuple[str, str]] = {
    "rule_ids": ("rule", "rules"),
    "mitre": ("technique", "techniques"),
    "entity_types": ("entity type", "entity types"),
    "sources": ("source", "sources"),
    "any_tags": ("tag", "tags"),
}
_VERDICT_WORDS = {"TRUE_POSITIVE": "true positive", "FALSE_POSITIVE": "false positive",
                  "NEEDS_HUMAN": "needs a person"}


def _join(parts: list[str]) -> str:
    if len(parts) <= 1:
        return "".join(parts)
    return ", ".join(parts[:-1]) + " and " + parts[-1]


def _criterion_words(item: MatchedCriterion) -> str:
    name, value = item.criterion, item.value
    if name in _CRITERION_NOUNS:
        values = [str(v) for v in (value if isinstance(value, list) else [value])]
        if name == "sources":
            values = [f"type {v[5:]}" if v.startswith("type:") else v for v in values]
        single, plural = _CRITERION_NOUNS[name]
        return f"{single if len(values) == 1 else plural} {_join(values)}"
    if name == "severity_at_least":
        return f"severity {value}"
    if name == "verdicts":
        return f"verdict {_VERDICT_WORDS.get(str(value), str(value))}"
    if name == "statuses":
        return f"status {str(value).replace('_', ' ')}"
    if name == "min_event_count":
        count = int(value) if isinstance(value, int) else 0
        return f"{count:,} events"
    return name


def describe_explanation(explanation: MatchExplanation | None, *, tied: int = 0) -> str:
    """One sentence for an explanation: "Matched rule ssh_auth_failed and technique
    T1110", "Fallback: no other runbook matched this case.", with the tie sentence
    appended when ``explanation.tie`` is set: "2 runbooks matched equally; the first
    by name was chosen." when ``tied`` gives the count (2 or more), else "More than
    one runbook matched equally; ..." (a stored explanation keeps no count)."""
    if explanation is None:
        return "No runbook matched this case."
    if explanation.tier == 0:
        text = "Fallback: no other runbook matched this case."
    else:
        parts = [_criterion_words(m) for m in explanation.matched]
        text = ("Matched " + _join(parts) + ".") if parts else "Matched."
    if explanation.tie:
        # A stored explanation keeps only ``tie``; the count is known only when the
        # caller still has the match result.
        text += (f" {tied:,} runbooks matched equally; the first by name was chosen." if tied >= 2
                 else " More than one runbook matched equally; the first by name was chosen.")
    return text


__all__ = [
    "CRITERIA_ORDER",
    "CaseFacts",
    "CompiledCriteria",
    "DefinitionCache",
    "Evaluation",
    "MatchResult",
    "MatchableRunbook",
    "NEAR_MISS_MAX_FAILED",
    "RankedCandidate",
    "case_event_count",
    "case_facts_from_case",
    "case_facts_from_cluster",
    "compiled_criteria",
    "criteria_block",
    "RULE_PATTERNS_MAX",
    "RULE_PATTERN_MAX_CHARS",
    "RULE_PATTERN_PREFIX",
    "describe_explanation",
    "evaluate",
    "glob_match",
    "is_near_miss",
    "match",
    "match_compiled",
    "matchable_catalog",
    "near_misses",
    "present_criteria",
    "split_rule_entries",
    "technique_id",
    "technique_matches",
]

"""Runbook selection: one selector for every place a runbook is chosen (Round 21, R21-RBS).

A case gets a runbook at several moments: the investigator's guidance before the verdict
(``agents/pipeline._select_runbook``), the attachment after it (``runbook_runs``), the Start
runbook picker's Best match, the editor's match preview, a trial's population and the Compare
views. Each of them calls :func:`select` with the facts of that moment
(:class:`SelectionInput`), the matchable catalogue and the method in force
(:class:`SelectionContext`), and reads back one :class:`Selection`: the winner, its
explanation, its posture and a bounded :class:`~app.models.SelectionRecord` to store.

Four methods sit behind ``Preferences.runbooks.selection.mode`` (round decision D2):

* ``rules`` (the default, D1): today's Applies when matcher (``engine.runbook_match.match``),
  unchanged in choice. The golden Rules table (``tests/fixtures/runbook_selection``) pins it.
* ``scored``, ``similar`` and ``ai_shortlist``: Weighted score, Similar description and AI picks
  from a shortlist. They land in parts 2 and 3; until then :func:`select` raises
  ``NotImplementedError`` for them and nothing calls them.

Postures: ``guides_agent`` (the investigator is given the runbook), ``people_only`` (attached as
a checklist for people, never guidance), ``fallback`` (the ``always`` runbook, never guidance)
and ``none``. Under Rules a winner of tier 1 to 3 guides, the fallback (tier 0) does not.

Pure: no store, no model, no log source (#1, #6). The selection facts it reads come from what
the pipeline already holds (the cluster's member events, the stored case). Log-derived values
are untrusted (#9): rule names and source-reported techniques are compared, held to the
technique grammar, and never treated as an instruction. Nothing here reads or writes a case's
status, disposition or decision, and ``engine/case_manager.py`` is never imported (#3).
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import Any, Iterable, Mapping, Sequence

from ..models import (
    CaseSelectionFacts,
    MatchExplanation,
    RecordedAiChoice,
    SelectionAlternative,
    SelectionRecord,
    selection_techniques,
)
from ..stored_text import single_line
from ..utils import dotted_get
from .runbook_match import (
    RULE_PATTERN_PREFIX,
    CaseFacts,
    MatchableRunbook,
    MatchResult,
    case_facts_from_case,
    case_facts_from_cluster,
    describe_explanation,
    glob_match,
    match,
    technique_id,
)

logger = logging.getLogger("tlsoc.engine.runbook_select")

#: The version of the weights and constants of the methods other than Rules (RBS-D19): a
#: code constant stamped on every record they write, never configuration. Part 2 pins a hash
#: of the weights table so a change to it needs a version bump.
SELECTION_WEIGHTS_VERSION = 1

SELECTION_METHODS: tuple[str, ...] = ("rules", "scored", "similar", "ai_shortlist")
BASIS_BEFORE = "before_verdict"
BASIS_AFTER = "after_verdict"

#: Extraction bounds (SPEC 4.1.1).
EXTRACT_MAX_EVENTS = 200
EXTRACT_MAX_LEAVES_PER_PATH = 50
RULE_NAMES_MAX = 5
RULE_NAME_MAX_CHARS = 200
SOURCE_TECHNIQUES_MAX = 20
#: Where an event names its rule when ``RawEvent.rule_name`` is empty, first non-empty wins.
RULE_NAME_PATHS: tuple[str, ...] = ("kibana.alert.rule.name", "rule.name", "rule.description")
#: Where an event's source reports ATT&CK techniques. A segment that meets a list maps over
#: its elements. The Elastic Security and Splunk Enterprise Security paths follow the vendors'
#: schemas and are unverified against live data in the sandbox; the Demo exercises
#: ``rule.mitre.id`` (Wazuh), ``mitre_technique_id`` (Splunk HEC) and ``mitre`` (syslog).
SOURCE_TECHNIQUE_PATHS: tuple[str, ...] = (
    "threat.technique.id",
    "threat.technique.subtechnique.id",
    "kibana.alert.rule.threat.technique.id",
    "kibana.alert.rule.threat.technique.subtechnique.id",
    "rule.mitre.id",
    "mitre_technique_id",
    "annotations.mitre_attack.mitre_technique_id",
    "mitre",
)
#: Read only on events of the Demo sources (the Demo's Entra ID stand-in keeps its
#: storyline's techniques there).
DEMO_TECHNIQUE_PATH = "_demo.mitre_technique_id"
_TECHNIQUE_SPLIT_RE = re.compile(r"[,;\s]+")
_NORM_RULE_RE = re.compile(r"[^a-z0-9]+")
#: A rule id entry that is a rule name pattern (RBS-D13); an older release compares it as a literal.
PATTERN_PREFIX = RULE_PATTERN_PREFIX


# --------------------------------------------------------------------------- #
# Facts
# --------------------------------------------------------------------------- #
@lru_cache(maxsize=1)
def _demo_source_ids() -> frozenset[str]:
    from .demo_sources import DEMO_SOURCE_SPECS

    return frozenset(spec.source_id for spec in DEMO_SOURCE_SPECS.values())


#: How many lists inside lists a path walk descends into (Round 21 review, RBS1-T6): a value
#: nested deeper is not read, so an event of nested lists can never exhaust the stack.
EXTRACT_MAX_LIST_DEPTH = 8


def _leaves(node: Any, parts: Sequence[str], out: list[Any], limit: int, depth: int = 0) -> None:
    """Append to ``out`` the scalar values at the dotted ``parts`` of ``node``: a segment that
    meets a list maps over its elements, and a key that holds the rest of the path flattened
    (``{"threat.technique.id": [...]}``) is read too. At most ``limit`` values, and lists nested
    more than :data:`EXTRACT_MAX_LIST_DEPTH` deep are not read (the dotted path bounds the
    dictionaries)."""
    if len(out) >= limit:
        return
    if isinstance(node, list):
        if depth >= EXTRACT_MAX_LIST_DEPTH:
            return
        for item in node:
            _leaves(item, parts, out, limit, depth + 1)
            if len(out) >= limit:
                return
        return
    if not parts:
        if node is not None and not isinstance(node, dict):
            out.append(node)
        return
    if not isinstance(node, dict):
        return
    for cut in range(len(parts), 0, -1):
        key = ".".join(parts[:cut])
        if key in node:
            _leaves(node[key], parts[cut:], out, limit, depth)
            if len(out) >= limit:
                return


def values_at(doc: Any, path: str, *, limit: int = EXTRACT_MAX_LEAVES_PER_PATH) -> list[Any]:
    """The scalar values at ``path`` in ``doc`` (lists mapped over, at most ``limit``)."""
    out: list[Any] = []
    _leaves(doc, path.split("."), out, limit)
    return out


def _event_rule_name(event: Any) -> str | None:
    name = getattr(event, "rule_name", None)
    if isinstance(name, str) and name.strip():
        return name
    source = getattr(event, "source", None)
    if not isinstance(source, dict):
        return None
    for path in RULE_NAME_PATHS:
        value = dotted_get(source, path)
        if isinstance(value, str) and value.strip():
            return value
    return None


def _clean_name(value: str) -> str:
    return single_line(value, None).strip()[:RULE_NAME_MAX_CHARS].strip()


def extract_selection_facts(
    events: Iterable[Any],
    *,
    rule_values: Iterable[str] = (),
    recorded_at: str = "",
) -> CaseSelectionFacts:
    """The selection facts of a cluster's member events (SPEC 4.1.1). Pure. Reads at most the
    first :data:`EXTRACT_MAX_EVENTS` events in their stored order.

    * Rule names: each event's ``rule_name``, else the first non-empty string of
      :data:`RULE_NAME_PATHS`; cleaned to one line of at most 200 characters; a name equal
      (ignoring case) to one of ``rule_values`` is dropped; unique ignoring case, first seen
      first, at most 5.
    * Source-reported techniques: the values at :data:`SOURCE_TECHNIQUE_PATHS` (and, for an
      event of a Demo source, :data:`DEMO_TECHNIQUE_PATH`), a string split on commas,
      semicolons and white space, each item held to the technique grammar; unique, first seen
      first, at most 20."""
    values = {str(v).casefold() for v in rule_values if isinstance(v, str) and v.strip()}
    names: list[str] = []
    seen_names: set[str] = set()
    techniques: list[str] = []
    demo_ids = _demo_source_ids()
    for index, event in enumerate(events):
        if index >= EXTRACT_MAX_EVENTS:
            break
        raw_name = _event_rule_name(event)
        if raw_name is not None and len(names) < RULE_NAMES_MAX:
            name = _clean_name(raw_name)
            key = name.casefold()
            if name and key not in values and key not in seen_names:
                seen_names.add(key)
                names.append(name)
        if len(techniques) >= SOURCE_TECHNIQUES_MAX:
            continue
        source = getattr(event, "source", None)
        if not isinstance(source, dict):
            continue
        paths: tuple[str, ...] = SOURCE_TECHNIQUE_PATHS
        if getattr(event, "source_id", None) in demo_ids:
            paths = (*paths, DEMO_TECHNIQUE_PATH)
        for path in paths:
            for leaf in values_at(source, path):
                if not isinstance(leaf, str):
                    continue
                for item in _TECHNIQUE_SPLIT_RE.split(leaf):
                    technique = technique_id(item)
                    if technique and technique not in techniques:
                        techniques.append(technique)
                        if len(techniques) >= SOURCE_TECHNIQUES_MAX:
                            break
                if len(techniques) >= SOURCE_TECHNIQUES_MAX:
                    break
            if len(techniques) >= SOURCE_TECHNIQUES_MAX:
                break
    return CaseSelectionFacts(recorded_at=recorded_at, rule_names=names, source_techniques=techniques)


def known_tags(tags: Iterable[Any]) -> tuple[str, ...]:
    """A case's tags as the matcher reads them: trimmed text, first seen first."""
    out: list[str] = []
    for tag in tags:
        if isinstance(tag, str):
            text = tag.strip()
            if text and text not in out:
                out.append(text)
    return tuple(out)


def source_types_of(prefs: Any) -> dict[str, str]:
    """Each configured source id to its ``SourceType`` value."""
    out: dict[str, str] = {}
    for source in getattr(prefs, "sources", None) or []:
        raw = getattr(source, "source_type", None)
        value = getattr(raw, "value", raw)
        if getattr(source, "id", None) and value:
            out[str(source.id)] = str(value)
    return out


def operator_rule_facts(prefs: Any, rule_values: Iterable[str]) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """The techniques (held to the grammar) and descriptions the operator declared on the
    enabled ``Preferences.rule_catalog`` entries named like one of ``rule_values``: trusted
    operator configuration, read live."""
    wanted = {v for v in rule_values if isinstance(v, str) and v}
    techniques: list[str] = []
    descriptions: list[str] = []
    for entry in getattr(prefs, "rule_catalog", None) or []:
        if not getattr(entry, "enabled", True) or getattr(entry, "name", None) not in wanted:
            continue
        for raw in getattr(entry, "mitre", None) or []:
            technique = technique_id(raw)
            if technique and technique not in techniques:
                techniques.append(technique)
        description = getattr(entry, "description", "")
        if isinstance(description, str) and description.strip():
            text = single_line(description, 500).strip()
            if text and text not in descriptions:
                descriptions.append(text)
    return tuple(techniques[:SOURCE_TECHNIQUES_MAX]), tuple(descriptions[:RULE_NAMES_MAX])


@dataclass(frozen=True)
class SelectionInput:
    """What a selection reads (SPEC 4.1). ``facts`` feeds Rules exactly as before; the rest
    feeds the other methods. ``basis`` is ``before_verdict`` or ``after_verdict``;
    ``facts_recorded`` is False for an after-the-verdict input whose case has no selection
    facts (a case created before selection facts were recorded)."""

    facts: CaseFacts
    basis: str = BASIS_BEFORE
    rule_names: tuple[str, ...] = ()
    source_techniques: tuple[str, ...] = ()
    operator_techniques: tuple[str, ...] = ()
    operator_descriptions: tuple[str, ...] = ()
    model_techniques: tuple[str, ...] = ()
    ai_choice: RecordedAiChoice | None = None
    facts_recorded: bool = True
    primary_rule: str | None = None


def selection_input_from_cluster(
    cluster: Any,
    prefs: Any,
    *,
    severity: str | None = None,
    source_types: Mapping[str, str] | None = None,
    tags: Iterable[Any] | None = None,
    selection_facts: CaseSelectionFacts | None = None,
) -> SelectionInput:
    """The before-the-verdict input of the investigator's guidance. ``tags`` are the stored
    case's tags on a re-investigation (``None`` leaves them pending, as for a new cluster).
    ``selection_facts`` defaults to :func:`extract_selection_facts` over the cluster's member
    events."""
    facts = case_facts_from_cluster(cluster, severity=severity, source_types=source_types)
    if tags is not None:
        # A case's tags are known on a re-investigation, so a tag condition is checked here
        # exactly as the attachment after the verdict checks it, and the two agree.
        facts = replace(facts, tags=known_tags(tags))
    extracted = selection_facts
    if extracted is None:
        try:
            extracted = extract_selection_facts(
                getattr(cluster, "member_events", None) or [], rule_values=facts.rule_values,
            )
        except Exception as exc:  # noqa: BLE001 - the facts other methods read never break Rules
            logger.warning("Selection facts not extracted for the selection (%s); reading none", exc)
            extracted = CaseSelectionFacts()
    operator_techniques, operator_descriptions = operator_rule_facts(prefs, facts.rule_values)
    try:
        primary = cluster.primary_rule()
    except Exception:  # noqa: BLE001 - a malformed cluster has no primary rule
        primary = None
    return SelectionInput(
        facts=facts,
        basis=BASIS_BEFORE,
        rule_names=tuple(extracted.rule_names),
        source_techniques=tuple(extracted.source_techniques),
        operator_techniques=operator_techniques,
        operator_descriptions=operator_descriptions,
        ai_choice=extracted.ai_choice,
        facts_recorded=True,
        primary_rule=primary or None,
    )


def selection_input_from_case(
    case: Any,
    prefs: Any,
    *,
    pre_verdict: bool,
    source_types: Mapping[str, str] | None = None,
) -> SelectionInput:
    """The input for a stored case. ``pre_verdict`` reads the case as it stood before its
    first verdict (verdict, status, tags and techniques pending again: the trial preview and
    Settings Compare); otherwise after the verdict (the attachment, the picker, the case's
    Compare), with the investigation's techniques as model techniques. The rule names and
    source techniques come from ``Case.selection_facts``; without them (or when they were never
    extracted, ``recorded_at`` empty) ``facts_recorded`` is False."""
    types = source_types if source_types is not None else source_types_of(prefs)
    facts = case_facts_from_case(case, prefs=prefs, source_types=types)
    if pre_verdict:
        facts = replace(facts, verdict=None, status=None, tags=None, mitre=None)
    stored = getattr(case, "selection_facts", None)
    if not isinstance(stored, CaseSelectionFacts):
        stored = None
    # ``recorded_at`` marks facts extracted from the case's events (a block holding only the
    # guidance, written for a case whose events were not in hand, keeps it empty).
    recorded = stored is not None and bool(stored.recorded_at)
    operator_techniques, operator_descriptions = operator_rule_facts(prefs, facts.rule_values)
    model = () if pre_verdict else tuple(selection_techniques(list(getattr(case, "mitre", None) or [])))
    rule_ids = list(getattr(case, "rule_ids", None) or [])
    return SelectionInput(
        facts=facts,
        basis=BASIS_BEFORE if pre_verdict else BASIS_AFTER,
        rule_names=tuple(stored.rule_names) if stored is not None else (),
        source_techniques=tuple(stored.source_techniques) if stored is not None else (),
        operator_techniques=operator_techniques,
        operator_descriptions=operator_descriptions,
        model_techniques=model,
        ai_choice=stored.ai_choice if stored is not None else None,
        facts_recorded=recorded,
        primary_rule=(rule_ids[0] if rule_ids else None),
    )


# --------------------------------------------------------------------------- #
# The selector
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class SelectionContext:
    """The method and its settings. ``method`` overrides ``config.mode`` (the previews and
    Compare choose a method); ``fallback`` is ``runbooks.fallback``."""

    config: Any = None
    fallback: bool = True
    method: str | None = None

    @property
    def effective_method(self) -> str:
        if self.method is not None:
            return self.method
        mode = getattr(self.config, "mode", None)
        return mode if mode in SELECTION_METHODS else "rules"


def context_from_prefs(prefs: Any, *, method: str | None = None) -> SelectionContext:
    """The selection context of ``prefs``: its ``runbooks.selection`` block and fallback switch."""
    runbooks = getattr(prefs, "runbooks", None)
    return SelectionContext(
        config=getattr(runbooks, "selection", None),
        fallback=bool(getattr(runbooks, "fallback", True)),
        method=method,
    )


@dataclass(frozen=True)
class RankedPick:
    """One ranked candidate: the runbook, its tier, its score (``None`` under Rules) and its
    explanation."""

    runbook: MatchableRunbook
    tier: int
    score: float | None = None
    explanation: MatchExplanation | None = None


@dataclass(frozen=True)
class Selection:
    """What :func:`select` chose and why. ``tier`` is ``None`` when nothing was chosen;
    ``tied`` is the number of runbooks that tied with the winner up to the id rule (0 without a
    tie); ``ranked`` holds the top 5 candidates; ``shortlist`` and ``needs_model`` are AI picks'
    (part 3). ``match_result`` is the Rules matcher's whole result when Rules ran."""

    method: str
    winner: MatchableRunbook | None
    explanation: MatchExplanation | None
    posture: str
    tier: int | None
    tied: int
    record: SelectionRecord
    ranked: tuple[RankedPick, ...] = ()
    shortlist: tuple[MatchableRunbook, ...] = ()
    needs_model: bool = False
    match_result: MatchResult | None = field(default=None, compare=False)


def _rules_selection(inputs: SelectionInput, result: MatchResult) -> Selection:
    winner, explanation = result.winner, result.explanation
    candidates = result.candidates
    if winner is None or explanation is None:
        posture, tier = "none", None
    else:
        tier = int(explanation.tier)
        posture = "fallback" if tier == 0 else "guides_agent"
    record = SelectionRecord(
        method="rules",
        posture=posture,
        basis=inputs.basis,
        exact_matches=sum(1 for c in candidates if c.tier >= 1),
        alternatives=[SelectionAlternative(id=c.runbook.id, tier=int(c.tier)) for c in candidates[1:4]],
        facts_recorded=inputs.facts_recorded,
    )
    ranked = tuple(
        RankedPick(runbook=c.runbook, tier=int(c.tier), score=None, explanation=c.explanation)
        for c in candidates[:5]
    )
    return Selection(
        method="rules", winner=winner, explanation=explanation, posture=posture, tier=tier,
        tied=len(result.tied), record=record, ranked=ranked, match_result=result,
    )


def select(inputs: SelectionInput, catalog: Iterable[MatchableRunbook], ctx: SelectionContext) -> Selection:
    """Choose a runbook for ``inputs`` from ``catalog`` (the matchable catalogue: Published
    versions and the built-ins no Published copy replaces) by the method of ``ctx``. Pure and
    deterministic; the code path only (no model is ever called here)."""
    method = ctx.effective_method
    if method == "rules":
        result = match(inputs.facts, tuple(catalog), fallback=ctx.fallback)
        return _rules_selection(inputs, result)
    if method in SELECTION_METHODS:
        raise NotImplementedError(f"the {method} selection method lands in a later part")
    raise ValueError(f"unknown selection method {method!r}")


def describe_selection(selection: Selection) -> str:
    """One plain sentence for a selection (the audit ``runbook_reason`` and the case
    rationale). Rules reads exactly as before: the match explanation's sentence."""
    if selection.method == "rules":
        return describe_explanation(selection.explanation, tied=selection.tied)
    raise NotImplementedError(f"the {selection.method} selection method lands in a later part")


# --------------------------------------------------------------------------- #
# Rule values
# --------------------------------------------------------------------------- #
def norm_rule(value: Any) -> str:
    """A rule value as the methods other than Rules compare it: case folded, every run of
    characters other than ``a-z`` and ``0-9`` collapsed to ``_``, leading and trailing ``_``
    removed. An empty result never matches anything."""
    if not isinstance(value, str):
        return ""
    return _NORM_RULE_RE.sub("_", value.casefold()).strip("_")


def is_pattern_entry(value: Any) -> bool:
    """Whether an ``applies_when.rule_ids`` entry is a rule name pattern (RBS-D13)."""
    return isinstance(value, str) and value.strip().startswith(PATTERN_PREFIX)


def scan_legacy_pattern_ids(entries: Iterable[Any]) -> list[tuple[str, int]]:
    """Log one warning per runbook version whose Applies when holds a rule id starting with
    ``pattern:`` (SPEC 4.3). Before Round 21 such an entry was a literal rule value; from this
    release it is a rule name pattern, and one that is not a valid pattern
    (``runbook_model.rule_pattern_valid``) never matches. Nothing is rewritten. Returns ``(id,
    version)`` of each version found. Called once at startup on the Published catalogue the
    pipeline reads."""
    from .runbook_model import rule_pattern_valid

    found: list[tuple[str, int]] = []
    for entry in entries:
        definition = getattr(entry, "definition", None)
        applies = getattr(definition, "applies_when", None)
        rule_ids = getattr(applies, "rule_ids", None) or []
        patterns = [r.strip()[len(PATTERN_PREFIX):].strip() for r in rule_ids if is_pattern_entry(r)]
        if patterns:
            runbook_id = str(getattr(entry, "id", "") or "")
            version = int(getattr(entry, "version", 0) or 0)
            logger.warning(
                "Runbook %s version %s has a rule id starting with pattern:; it is read as a rule "
                "name pattern from this release", runbook_id, version,
            )
            invalid = sum(1 for glob in patterns if not rule_pattern_valid(glob))
            if invalid:
                logger.warning(
                    "Runbook %s version %s: %d of its pattern: entries are not valid rule name "
                    "patterns and never match", runbook_id, version, invalid,
                )
            found.append((runbook_id, version))
    return found


__all__ = [
    "BASIS_AFTER",
    "BASIS_BEFORE",
    "DEMO_TECHNIQUE_PATH",
    "PATTERN_PREFIX",
    "RULE_NAME_PATHS",
    "RankedPick",
    "SELECTION_METHODS",
    "SELECTION_WEIGHTS_VERSION",
    "SOURCE_TECHNIQUE_PATHS",
    "Selection",
    "SelectionContext",
    "SelectionInput",
    "context_from_prefs",
    "describe_selection",
    "extract_selection_facts",
    "glob_match",
    "is_pattern_entry",
    "known_tags",
    "norm_rule",
    "operator_rule_facts",
    "scan_legacy_pattern_ids",
    "select",
    "selection_input_from_case",
    "selection_input_from_cluster",
    "source_types_of",
    "values_at",
]

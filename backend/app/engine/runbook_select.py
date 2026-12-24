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
* ``scored`` (Weighted score: factors summed, in three stages with exact matches first),
  ``similar`` (Similar description: lexical BM25 between the detection's words and each
  runbook's own text, among the runbooks the detection's evidence points to, exact matches
  first) and
  ``ai_shortlist`` (AI picks from a shortlist: code decides when it is confident; on a close
  call :func:`select` marks the selection ``needs_model`` and the pipeline alone may ask the
  model, through ``ask_model``). The evidence rules the last two read
  (:func:`evidence_rules_table`) were retuned on the development splits in Round 21.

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

import asyncio
import contextvars
import functools
import logging
import re
import unicodedata
import weakref
from contextlib import asynccontextmanager
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import (Any, AsyncIterator, Awaitable, Callable, Collection, Iterable, Mapping,
                    NamedTuple, Sequence, TypeVar)

from ..models import (
    CaseSelectionFacts,
    MatchedCriterion,
    MatchExplanation,
    MissedCriterion,
    RecordedAiChoice,
    SelectionAi,
    SelectionAlternative,
    SelectionFactor,
    SelectionRecord,
    selection_techniques,
)
from ..stored_text import single_line
from ..utils import dotted_get, round_half_up
from .runbook_match import (
    OUTCOME_CRITERIA,
    RULE_PATTERN_PREFIX,
    CaseFacts,
    CompiledCriteria,
    DefinitionCache,
    Evaluation,
    MatchableRunbook,
    MatchResult,
    _CaseProbe,
    _check,
    _CRITERIA_CACHE,
    _keys,
    _shared,
    _shared_set,
    case_facts_from_case,
    case_facts_from_cluster,
    compiled_criteria,
    criteria_block,
    describe_explanation,
    glob_match,
    match,
    match_compiled,
    split_rule_entries,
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
        """``method`` when given (a preview, Compare or the gate choose any built method), else
        the configured mode when a person may choose it (SIGNOFF S5: a method that missed its
        corpus gate runs as Rules even when an in-memory settings copy names it)."""
        if self.method is not None:
            return self.method
        from ..config import RUNBOOK_SELECTION_AVAILABLE_MODES

        mode = getattr(self.config, "mode", None)
        return mode if mode in SELECTION_METHODS and mode in RUNBOOK_SELECTION_AVAILABLE_MODES else "rules"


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
    #: Ties a selection to the preparation it came from (B, C and D), so the model step reuses
    #: it; ``None`` under Rules.
    handle: Any = field(default=None, compare=False, repr=False)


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


# --------------------------------------------------------------------------- #
# The weights and constants of Weighted score, Similar description and AI picks
# (SELECTION_WEIGHTS_VERSION = 1, SPEC 4.4 to 4.6). A test pins a hash of this table
# (RBS-D19): a change to any value needs a version bump.
# --------------------------------------------------------------------------- #
WEIGHT_RULE = 0.60
WEIGHT_APPLIES_WHEN = 0.40
WEIGHT_TECHNIQUE = 0.50
WEIGHT_TECHNIQUE_PARENT = 0.45
WEIGHT_TECHNIQUE_FAMILY = 0.35
WEIGHT_TACTIC = 0.15
WEIGHT_ENTITY_TYPE = 0.08
WEIGHT_SOURCE = 0.08
WEIGHT_SEVERITY = 0.04
#: The priority factor is ``priority / PRIORITY_DIVISOR`` (0 to 0.05).
PRIORITY_DIVISOR = 2000
#: How much a technique counts by where it came from: an operator's declaration in Detection
#: & Rules, the detection's own fields, or the investigation (after the verdict only).
ORIGIN_MULTIPLIERS: dict[str, float] = {"operator": 1.0, "source": 0.8, "model": 0.8}
#: Weighted score candidates within this of each other rank by priority, then id.
TIE_BAND = 0.01
BM25_K1 = 1.2
BM25_B = 0.75
DOC_MAX_TOKENS = 2000
QUERY_MAX_TOKENS = 64
QUERY_RULE_VALUES_MAX = 5
TOKEN_MIN_CHARS = 3
#: A trailing ``s`` is stripped from tokens longer than this.
PLURAL_STRIP_AFTER = 4
STOP_WORDS: frozenset[str] = frozenset(
    "a an the of to on in for and or with by from is are be any one our we us it its this that as at".split()
)
#: Reciprocal Rank Fusion constant of the AI's shortlist.
RRF_K = 60
#: Similar description's list for the shortlist holds runbooks scoring at least this share of
#: its floor.
SHORTLIST_SIMILAR_SHARE = 0.6
SHARED_TERM_MAX_CHARS = 40


def weights_table() -> dict[str, Any]:
    """Every weight and constant the methods other than Rules read, for the version pin."""
    return {
        "version": SELECTION_WEIGHTS_VERSION,
        "rule": WEIGHT_RULE, "applies_when": WEIGHT_APPLIES_WHEN, "technique": WEIGHT_TECHNIQUE,
        "technique_parent": WEIGHT_TECHNIQUE_PARENT, "technique_family": WEIGHT_TECHNIQUE_FAMILY,
        "tactic": WEIGHT_TACTIC, "entity_type": WEIGHT_ENTITY_TYPE, "source": WEIGHT_SOURCE,
        "severity": WEIGHT_SEVERITY, "priority_divisor": PRIORITY_DIVISOR,
        "origins": dict(sorted(ORIGIN_MULTIPLIERS.items())), "tie_band": TIE_BAND,
        "bm25_k1": BM25_K1, "bm25_b": BM25_B, "doc_max_tokens": DOC_MAX_TOKENS,
        "query_max_tokens": QUERY_MAX_TOKENS, "query_rule_values_max": QUERY_RULE_VALUES_MAX,
        "token_min_chars": TOKEN_MIN_CHARS, "plural_strip_after": PLURAL_STRIP_AFTER,
        "stop_words": sorted(STOP_WORDS), "rrf_k": RRF_K,
        "shortlist_similar_share": SHORTLIST_SIMILAR_SHARE,
    }


def weights_table_sha256() -> str:
    import hashlib
    import json

    return hashlib.sha256(json.dumps(weights_table(), sort_keys=True).encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------- #
# The evidence rules of Similar description and AI picks from a shortlist (Round 21 retune,
# SIGNOFF W6): frozen on the development splits (the tune corpus and the first holdout) before
# the second holdout exists, apart from the weights above, which they leave unchanged. A test
# pins a hash of :func:`evidence_rules_table`; a change to any of them needs a version bump.
# Rules and Weighted score read none of them.
# --------------------------------------------------------------------------- #
SELECTION_EVIDENCE_RULES_VERSION = 1
#: Similar description, without an exact match, ranks only the gated runbooks that carry an
#: evidence factor (a rule, an Applies when match, a technique, its family or a shared tactic,
#: :data:`_EVIDENCE_FACTORS`). The words of a rule name, which the log source wrote (#9), order
#: the runbooks the evidence points to and never put one forward on their own, as Weighted
#: score's people-only stage already asks for an evidence factor.
SIMILAR_REQUIRES_EVIDENCE = True
#: Between two or more exact matches that the words do not separate (the lead fails), Similar
#: description takes the first of Weighted score's order of those exact matches (their technique,
#: entity, source and severity evidence, then priority) rather than Rules' order (priority).
#: ``"rules"`` is the order before the retune.
SIMILAR_EXACT_TIEBREAK = "scored"
#: AI picks takes from Similar description's ranking, for its shortlist, only runbooks that carry
#: an evidence factor, as it takes from Weighted score's: a runbook that only shares words with
#: the rule name never reaches the shortlist, so the model is never asked to choose it.
SHORTLIST_REQUIRES_EVIDENCE = True


def evidence_rules_table() -> dict[str, Any]:
    """The evidence rules Similar description and AI picks read, for the version pin."""
    return {
        "version": SELECTION_EVIDENCE_RULES_VERSION,
        "evidence_factors": sorted(_EVIDENCE_FACTORS),
        "similar_requires_evidence": SIMILAR_REQUIRES_EVIDENCE,
        "similar_exact_tiebreak": SIMILAR_EXACT_TIEBREAK,
        "shortlist_requires_evidence": SHORTLIST_REQUIRES_EVIDENCE,
    }


def evidence_rules_table_sha256() -> str:
    import hashlib
    import json

    text = json.dumps(evidence_rules_table(), sort_keys=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def round4(value: float) -> float:
    """Four decimals, a half always going up (the Console's Explain builder computes
    ``Math.floor(x * 10000 + 0.5) / 10000`` on the same doubles)."""
    return round_half_up(float(value) * 10_000) / 10_000


METHOD_LABELS: dict[str, str] = {
    "rules": "Rules", "scored": "Weighted score", "similar": "Similar description",
    "ai_shortlist": "AI picks from a shortlist",
}
#: The words for a failed AI call (SPEC 9.3).
AI_FAILURE_WORDS: dict[str, str] = {
    "budget": "the AI budget for today is used up",
    "timeout": "it took too long",
    "provider": "the AI service did not answer",
    "invalid": "its answer was not on the shortlist",
    "parse": "its answer could not be read",
}
PEOPLE_ONLY_SENTENCE = ("It was not confident enough to guide the agent, so it is a checklist for "
                        "people only.")


# --------------------------------------------------------------------------- #
# Evidence (shared by B, C and D)
# --------------------------------------------------------------------------- #
@lru_cache(maxsize=2048)
def _tactics_of(technique: str) -> tuple[str, ...]:
    from . import mitre

    found = mitre.technique(technique)
    return tuple(found.get("tactics") or ()) if found else ()


@lru_cache(maxsize=2048)
def _technique_words(technique: str) -> str:
    """The ATT&CK name of ``technique`` from the bundled corpus; a sub-technique also carries
    its parent's name, as ATT&CK writes it ("Valid Accounts: Cloud Accounts")."""
    from . import mitre

    found = mitre.technique(technique)
    name = str(found.get("name") or "") if found else ""
    if "." in technique:
        parent = mitre.technique(technique.split(".")[0])
        parent_name = str(parent.get("name") or "") if parent else ""
        if parent_name:
            name = f"{parent_name}: {name}" if name else parent_name
    return name


def _runbook_techniques(definition: Any) -> tuple[str, ...]:
    """The techniques that choose a runbook under B, C and D: Applies when's ``mitre`` and the
    header's ``mitre`` (RBS-D26), held to the grammar."""
    return _techniques_of(tuple(definition.applies_when.mitre or ()), tuple(definition.mitre or ()))


@lru_cache(maxsize=4096)
def _techniques_of(applies: tuple[str, ...], header: tuple[str, ...]) -> tuple[str, ...]:
    out: list[str] = []
    for raw in (*applies, *header):
        technique = technique_id(raw)
        if technique and technique not in out:
            out.append(technique)
    return tuple(out)


def _case_techniques(inputs: SelectionInput, config: Any) -> tuple[tuple[str, str], ...]:
    """``(technique, origin)`` for every technique the case names, operator first."""
    out: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    use_source = bool(getattr(config, "use_source_techniques", True))
    groups: list[tuple[str, Iterable[str]]] = [("operator", inputs.operator_techniques)]
    if use_source:
        groups.append(("source", inputs.source_techniques))
    if inputs.basis == BASIS_AFTER:
        groups.append(("model", inputs.model_techniques))
    for origin, values in groups:
        for raw in values:
            technique = technique_id(raw)
            if technique and (technique, origin) not in seen:
                seen.add((technique, origin))
                out.append((technique, origin))
    return tuple(out)


class _Factor(NamedTuple):
    """A factor as the hot loop counts it; :meth:`_Member.factor_models` makes the bounded
    ``SelectionFactor`` records only for the members a selection records."""

    name: str
    weight: float
    value: str | None = None
    origin: str | None = None


class _Member:
    """One pool member under B, C and D: whether it is an exact match (RBS-D3) with Rules'
    evaluation, whether it passed the gates (SPEC 4.2), and its weighted score. The
    explanation and the factor records are built only when a selection reads them. A plain
    slotted class (I13): a pool member is made for every runbook on every case, and it is never
    compared or hashed, only read."""

    __slots__ = ("runbook", "evaluation", "exact", "gated", "score", "factors", "evidence",
                 "structural", "tier", "matched", "missed")

    def __init__(self, *, runbook: MatchableRunbook, evaluation: Evaluation | None, exact: bool,
                 gated: bool, score: float, factors: tuple[_Factor, ...], evidence: bool,
                 structural: bool, tier: int, matched: tuple[tuple[str, Any], ...] = (),
                 missed: tuple[tuple[str, Any], ...] = ()) -> None:
        self.runbook = runbook
        self.evaluation = evaluation
        self.exact = exact
        self.gated = gated
        self.score = score
        self.factors = factors
        self.evidence = evidence
        self.structural = structural
        self.tier = tier
        self.matched = matched
        self.missed = missed

    @property
    def explanation(self) -> MatchExplanation:
        if self.exact and self.evaluation is not None:
            return self.evaluation.explanation()
        return MatchExplanation(
            tier=self.tier,
            matched=[MatchedCriterion(criterion=name, value=value) for name, value in self.matched],
            missed=[MissedCriterion(criterion=name, expected=value, actual=None) for name, value in self.missed],
        )

    def factor_models(self) -> list[SelectionFactor]:
        return [SelectionFactor(name=f.name, weight=f.weight, value=f.value, origin=f.origin) for f in self.factors]


def _technique_weights() -> dict[str, tuple[float, float, float, float]]:
    """Each origin's rounded technique weights (equal, parent, family, tactic): the values
    :func:`_technique_factor` counts, read from the weights table when asked."""
    return {origin: (round4(WEIGHT_TECHNIQUE * multiplier),
                     round4(WEIGHT_TECHNIQUE_PARENT * multiplier),
                     round4(WEIGHT_TECHNIQUE_FAMILY * multiplier),
                     round4(WEIGHT_TACTIC * multiplier))
            for origin, multiplier in ORIGIN_MULTIPLIERS.items()}


def _technique_factor(case_techniques: Sequence[tuple[str, str]], runbook_techniques: Sequence[str],
                      weights: Mapping[str, tuple[float, float, float, float]] | None = None,
                      runbook_tactics: Sequence[tuple[str, ...]] | None = None) -> _Factor | None:
    """The one technique factor a runbook earns (SPEC 4.4): an equal technique (0.50) or the
    runbook naming its parent (0.45); else the same base id (0.35); else a shared tactic
    (0.15); each times the origin multiplier, the best value over every case technique (the
    first of the highest, case technique by case technique, runbook technique by runbook
    technique). ``weights`` (:func:`_technique_weights`) and ``runbook_tactics`` (each runbook
    technique's tactics, in order) are what a caller already holds; they change nothing."""
    if not case_techniques or not runbook_techniques:
        return None
    table = weights if weights is not None else _technique_weights()
    named = set(runbook_techniques)
    best: _Factor | None = None
    # An equal technique outweighs the runbook naming its parent at the same origin, and the
    # factor's value is the case technique either way, so each case technique offers at most
    # one factor here: equal, else its parent named (``T1110`` covers ``T1110.003``).
    for technique, origin in case_techniques:
        equal, parent, _family, _tactic = table[origin]
        if technique in named:
            weight = equal
        elif "." in technique and technique.split(".")[0] in named:
            weight = parent
        else:
            continue
        if best is None or weight > best.weight:
            best = _Factor("technique", weight, technique, origin)
    if best is not None:
        return best
    bases = {wanted.split(".")[0] for wanted in runbook_techniques}
    for technique, origin in case_techniques:
        family = table[origin][2]
        if technique.split(".")[0] in bases and (best is None or family > best.weight):
            best = _Factor("technique_family", family, technique, origin)
    if best is not None:
        return best
    wanted_tactics = (runbook_tactics if runbook_tactics is not None
                      else tuple(_tactics_of(wanted) for wanted in runbook_techniques))
    for technique, origin in case_techniques:
        tactic_weight = table[origin][3]
        tactics = _tactics_of(technique)
        if not tactics:
            continue
        for theirs in wanted_tactics:
            shared = [t for t in tactics if t in theirs]
            if shared and (best is None or tactic_weight > best.weight):
                best = _Factor("tactic", tactic_weight, shared[0], origin)
    return best


def _rule_split(rule_ids: Iterable[str]) -> tuple[Collection[str], tuple[str, ...]]:
    """A runbook's rule ids as the rule factor compares them (:func:`_scored_member`): the
    literals under :func:`norm_rule` (a dictionary of keys, which the cyclic collector never
    tracks, SIGNOFF I22) and the ``pattern:`` entries. A case rule value is a rule hit when its
    :func:`norm_rule` form is one of the literals or a pattern matches it. Called once per
    compiled runbook (:func:`_compile_selection`), so it keeps no cache of its own."""
    literals, patterns = split_rule_entries(rule_ids)
    return _keys(normed for normed in (norm_rule(r) for r in literals) if normed), tuple(patterns)


#: The priority factor of each priority, one object per value (a factor is immutable): a
#: catalogue then holds at most 101 of them for the collector to track, not one per runbook.
_PRIORITY_FACTORS: dict[int, _Factor] = {}
_PRIORITY_FACTORS_MAX = 1024


def _priority_factor(priority: int) -> _Factor:
    found = _PRIORITY_FACTORS.get(priority)
    if found is None:
        if len(_PRIORITY_FACTORS) >= _PRIORITY_FACTORS_MAX:
            _PRIORITY_FACTORS.clear()
        found = _PRIORITY_FACTORS.setdefault(
            priority, _Factor("priority", round4(priority / PRIORITY_DIVISOR), str(priority)))
    return found


_EVIDENCE_FACTORS = frozenset({"rule", "applies_when", "technique", "technique_family", "tactic"})
_GATE_CRITERIA = ("entity_types", "severity_at_least", "sources", "verdicts", "statuses", "any_tags",
                  "min_event_count")


_W_RULE = round4(WEIGHT_RULE)
_W_APPLIES_WHEN = round4(WEIGHT_APPLIES_WHEN)
_W_ENTITY_TYPE = round4(WEIGHT_ENTITY_TYPE)
_W_SOURCE = round4(WEIGHT_SOURCE)
_W_SEVERITY = round4(WEIGHT_SEVERITY)


# --------------------------------------------------------------------------- #
# What B, C and D read of a runbook, computed once per definition (SIGNOFF I13)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True, eq=False)
class _SelectionRunbook:
    """A runbook as Weighted score, Similar description and AI picks read it, built once per
    definition object, or shared with one that holds the same values (:func:`_selection_runbook`),
    instead of once per case: its compiled Applies
    when (``criteria``, which Rules reads too), the gate criteria it states in
    :data:`runbook_match.CRITERIA_ORDER`, its rule ids as :func:`_rule_split` gives them, its
    techniques with their base ids and tactics (so a runbook that shares nothing with a case is
    known to earn no technique factor without the search), its priority factor and its document
    for Similar description (the token counts, the length and the set of terms). As in
    :class:`runbook_match.CompiledCriteria`, a value only looked up is a dictionary of keys and a
    small set compared with ``isdisjoint`` a shared frozenset, so the collector tracks few objects
    per runbook (SIGNOFF I22); nothing in it is written to after it is built."""

    criteria: CompiledCriteria
    gate_names: tuple[str, ...]
    rule_wanted: Collection[str]
    rule_patterns: tuple[str, ...]
    techniques: tuple[str, ...]
    technique_bases: frozenset[str]
    technique_tactics: frozenset[str]
    tactics_by_technique: tuple[tuple[str, ...], ...]
    priority_factor: _Factor
    doc_tf: Mapping[str, int]
    doc_length: int
    doc_terms: frozenset[str]


#: How many leading values of :func:`_selection_snapshot` are Applies when's, in the order of
#: :func:`runbook_match._criteria_snapshot` (a test holds the two together).
_CRITERIA_FIELDS = 10


def _selection_snapshot(definition: Any) -> tuple[Any, ...]:
    """Every value :class:`_SelectionRunbook` is built from (compared by value, so equal values
    give an equal build): Applies when's fields, as :func:`runbook_match._criteria_snapshot`
    gives them (written out here rather than called, as this is read for every runbook on
    every case), and the header's techniques, priority, title, summary, Use when and retrieval
    queries, every list as a tuple of its items. The header's two lists are read as the build
    reads them (``or ()``), so a ``None`` there snapshots as an empty list does."""
    aw = definition.applies_when
    return (tuple(aw.rule_ids), tuple(aw.mitre), tuple(aw.entity_types), aw.severity_at_least,
            tuple(aw.sources), tuple(aw.verdicts), tuple(aw.statuses), tuple(aw.any_tags),
            aw.min_event_count, aw.always, tuple(definition.mitre or ()), definition.priority,
            definition.title, definition.summary, definition.use_when,
            tuple(definition.retrieval_queries or ()))


def _compile_selection(definition: Any,
                       snapshot: tuple[Any, ...] | None = None) -> _SelectionRunbook:
    """``snapshot``: ``definition``'s :func:`_selection_snapshot`, as the cache took it; its first
    ten values are the compiled Applies when's snapshot (:func:`runbook_match._criteria_snapshot`),
    so the compiled Applies when is taken from that cache's content table under them, without an
    entry of its own (this form holds it), and its key shares their tuples (SIGNOFF I22)."""
    from collections import Counter

    aw = definition.applies_when
    if snapshot is None:
        snapshot = _selection_snapshot(definition)
    criteria = _CRITERIA_CACHE.by_content(definition, snapshot[:_CRITERIA_FIELDS])
    wanted, patterns = _rule_split(aw.rule_ids)
    techniques = _runbook_techniques(definition)
    priority = int(definition.priority)
    toks = _document_words(definition.title, definition.summary, definition.use_when,
                           tuple(definition.retrieval_queries or ()), tuple(aw.rule_ids or ()),
                           techniques)
    # Built from the counter's items, not copied from the counter itself, so the counts are a
    # dictionary the collector never tracks (the same keys, in the same order). It is never
    # written to after this, like every other value here (I22: a read-only proxy around it was
    # one more object per runbook for the collector).
    tf = dict(Counter(toks).items())
    return _SelectionRunbook(
        criteria=criteria,
        gate_names=_shared(tuple(name for name in criteria.names if name in _GATE_CRITERIA)),
        rule_wanted=wanted,
        rule_patterns=patterns,
        techniques=techniques,
        technique_bases=_shared_set(t.split(".")[0] for t in techniques),
        technique_tactics=_shared_set(tactic for t in techniques for tactic in _tactics_of(t)),
        tactics_by_technique=_shared(tuple(_tactics_of(t) for t in techniques)),
        priority_factor=_priority_factor(priority),
        doc_tf=tf,
        doc_length=len(toks),
        doc_terms=frozenset(tf),
    )


_SELECTION_CACHE: DefinitionCache[Any, _SelectionRunbook] = DefinitionCache(
    _compile_selection, _selection_snapshot, by_content=True, with_snapshot=True,
    evict_oldest=True)


def _selection_runbook(definition: Any) -> _SelectionRunbook:
    """``definition`` as B, C and D read it (:class:`_SelectionRunbook`), built once per
    definition object, or shared with an earlier definition that holds the same values
    (``runbook_match.DefinitionCache``)."""
    return _SELECTION_CACHE.get(definition)


class _CaseView:
    """What every pool member reads of one case, computed once per preparation: the facts, each
    rule value with its :func:`norm_rule` form, the case's techniques with their origins, and the
    base ids and tactics of those techniques."""

    __slots__ = ("facts", "probe", "rules", "techniques", "bases", "tactics", "weights")

    def __init__(self, facts: CaseFacts, case_techniques: tuple[tuple[str, str], ...]) -> None:
        self.facts = facts
        self.probe = _CaseProbe(facts)
        self.weights = _technique_weights()
        self.rules = tuple((value, norm_rule(value)) for value in facts.rule_values)
        self.techniques = case_techniques
        self.bases = frozenset(t.split(".")[0] for t, _origin in case_techniques)
        self.tactics = frozenset(tactic for t, _origin in case_techniques
                                 for tactic in _tactics_of(t))


class _Ungated:
    """A pool member that is not an exact match and misses a gate or waits for the verdict or
    the status, so it is not gated (SPEC 4.2): every selection reads only ``gated`` (and
    ``exact``) of it, so it is not scored. :meth:`full` builds the whole member when asked
    (``_Prepared.member``), exactly as :func:`_member` would have."""

    __slots__ = ("runbook", "evaluation", "_sel", "_case")
    gated = False
    exact = False

    def __init__(self, runbook: MatchableRunbook, evaluation: Evaluation | None,
                 sel: _SelectionRunbook, case: _CaseView) -> None:
        self.runbook = runbook
        self.evaluation = evaluation
        self._sel = sel
        self._case = case

    def full(self) -> _Member:
        return _scored_member(self.runbook, self._sel, self._case, self.evaluation)


def _member(item: MatchableRunbook, sel: _SelectionRunbook, case: _CaseView,
            evaluation: Evaluation | None = None) -> _Member | _Ungated:
    """``evaluation`` is Rules' evaluation of ``item`` when Rules matched it (the one match of
    :func:`_prepare`, so no runbook is evaluated twice); ``None``: Rules did not match it. A
    member that cannot be gated is left unscored (:class:`_Ungated`)."""
    exact = bool(evaluation is not None and evaluation.matches and evaluation.tier is not None
                 and evaluation.tier >= 1)
    if not exact and sel.gate_names and criteria_block(sel.criteria, sel.gate_names, case.probe):
        return _Ungated(item, evaluation, sel, case)
    return _scored_member(item, sel, case, evaluation)


def _scored_member(item: MatchableRunbook, sel: _SelectionRunbook, case: _CaseView,
                   evaluation: Evaluation | None) -> _Member:
    """The whole pool member: its factors, score, evidence, gates and tier (SPEC 4.2, 4.4)."""
    definition = item.definition
    aw = definition.applies_when
    facts = case.facts
    exact = bool(evaluation is not None and evaluation.matches and evaluation.tier is not None
                 and evaluation.tier >= 1)
    factors: list[_Factor] = []
    matched: list[tuple[str, Any]] = []
    if sel.criteria.has_rule_ids:
        # The case rule values the runbook's rule ids name under :func:`norm_rule`, or that one of
        # its ``pattern:`` entries matches, first seen first.
        rule_hits: list[str] = []
        wanted, patterns = sel.rule_wanted, sel.rule_patterns
        for value, normed in case.rules:
            if (normed in wanted or (patterns and any(glob_match(p, value) for p in patterns))) \
                    and value not in rule_hits:
                rule_hits.append(value)
        if rule_hits:
            factors.append(_Factor("rule", _W_RULE, rule_hits[0]))
            matched.append(("rule_ids", rule_hits[:20]))
    if exact:
        factors.append(_Factor("applies_when", _W_APPLIES_WHEN))
    technique: _Factor | None = None
    # A technique factor needs a shared base id (an equal technique, a parent or a family) or a
    # shared tactic; without either, :func:`_technique_factor` finds none, so it is not searched.
    if case.techniques and sel.techniques and not (
            sel.technique_bases.isdisjoint(case.bases)
            and sel.technique_tactics.isdisjoint(case.tactics)):
        technique = _technique_factor(case.techniques, sel.techniques, case.weights,
                                      sel.tactics_by_technique)
    if technique is not None:
        factors.append(technique)
        if technique.name == "technique":
            matched.append(("mitre", [technique.value]))
    missed: list[tuple[str, Any]] = []
    gate_missed = False
    waits_for_outcome = False
    pending_kept: list[str] = []
    for name in sel.gate_names:
        state, a, b = _check(name, aw, facts)
        if state == "matched":
            matched.append((name, a))
            if name == "entity_types":
                value = a[0] if isinstance(a, list) and a else a
                factors.append(_Factor("entity_type", _W_ENTITY_TYPE, str(value)))
            elif name == "sources":
                value = a[0] if isinstance(a, list) and a else a
                factors.append(_Factor("source", _W_SOURCE, str(value)))
            elif name == "severity_at_least":
                factors.append(_Factor("severity", _W_SEVERITY, str(aw.severity_at_least)))
        elif state == "missed":
            gate_missed = True
        else:
            if name in OUTCOME_CRITERIA:
                waits_for_outcome = True
            pending_kept.append(name)
            missed.append((name, a))
    factors.append(sel.priority_factor)
    names = {f[0] for f in factors}
    evidence = bool(names & _EVIDENCE_FACTORS)
    # Structural (RBS-D4): a rule, an Applies when match, or a technique or technique family
    # factor of origin operator or source; the technique factor is the only one of those names.
    structural = bool({"rule", "applies_when"} & names) or (
        technique is not None and technique.name in ("technique", "technique_family")
        and technique.origin in ("operator", "source"))
    gated = exact or (not gate_missed and not waits_for_outcome and (not pending_kept or evidence))
    score = round4(sum([f[1] for f in factors]))
    if exact:
        assert evaluation is not None
        tier = int(evaluation.tier or 1)
    elif "rule" in names:
        tier = 3
    elif names & {"technique", "technique_family"}:
        tier = 2
    else:
        tier = 1
    return _Member(runbook=item, evaluation=evaluation, exact=exact, gated=gated, score=score,
                   factors=tuple(factors), evidence=evidence, structural=structural, tier=tier,
                   matched=tuple(matched), missed=tuple(missed))


def _band_rank(members: Sequence[_Member], score: Callable[[_Member], float]) -> list[_Member]:
    """Score descending; candidates within :data:`TIE_BAND` of the first of their band rank by
    priority descending, then id ascending."""
    ordered = sorted(members, key=lambda m: (-score(m), m.runbook.id))
    out: list[_Member] = []
    while ordered:
        anchor = score(ordered[0])
        band = [m for m in ordered if score(m) >= anchor - TIE_BAND - 1e-12]
        band.sort(key=lambda m: (-int(m.runbook.definition.priority), m.runbook.id))
        out.extend(band)
        taken = {id(m) for m in band}
        ordered = [m for m in ordered if id(m) not in taken]
    return out


def _band_tied(ranked: Sequence[_Member], score: Callable[[_Member], float]) -> int:
    """How many of the top band share the winner's priority (0 when the id decided nothing)."""
    if len(ranked) < 2:
        return 0
    top = ranked[0]
    tied = [m for m in ranked if score(m) >= score(top) - TIE_BAND - 1e-12
            and int(m.runbook.definition.priority) == int(top.runbook.definition.priority)]
    return len(tied) if len(tied) > 1 else 0


# --------------------------------------------------------------------------- #
# Similar description (SPEC 4.5)
# --------------------------------------------------------------------------- #
_TOKEN_RE = re.compile(r"[a-z0-9]+")


def tokens(text: str) -> list[str]:
    """Case folded ``[a-z0-9]`` runs, stop words and tokens under 3 characters dropped, a
    trailing ``s`` stripped from tokens longer than 4 characters."""
    out: list[str] = []
    for raw in _TOKEN_RE.findall(str(text).casefold()):
        if len(raw) < TOKEN_MIN_CHARS or raw in STOP_WORDS:
            continue
        if len(raw) > PLURAL_STRIP_AFTER and raw.endswith("s"):
            raw = raw[:-1]
        out.append(raw)
    return out


def _rule_id_words(rule_ids: Iterable[str]) -> list[str]:
    words: list[str] = []
    for raw in rule_ids:
        if not isinstance(raw, str):
            continue
        text = raw.strip()
        if text.startswith(PATTERN_PREFIX):
            text = text[len(PATTERN_PREFIX):]
        words.append(text.replace("*", " ").replace("?", " "))
    return words


@lru_cache(maxsize=1024)
def _document_tokens(key: tuple[Any, ...]) -> tuple[str, ...]:
    """A runbook's document tokens. ``key`` holds everything the tokens depend on: ``(id,
    version, origin, published_at, title, summary, use_when, retrieval_queries, rule_ids,
    techniques)``, so the Demo overlay (which changes rule ids, not the version) is a new key.
    Thread safe: ``lru_cache`` guards its own structure and the value is an immutable tuple."""
    (_id, _version, _origin, _published, title, summary, use_when, queries, rule_ids, techniques) = key
    return _document_words(title, summary, use_when, queries, rule_ids, techniques)


def _document_words(title: str, summary: str, use_when: str, queries: Sequence[str],
                    rule_ids: Sequence[str], techniques: Sequence[str]) -> tuple[str, ...]:
    """The document tokens of :func:`_document_tokens`: the title twice, the summary, Use when,
    every retrieval query, the techniques' ATT&CK names and the rule ids' words, at most
    :data:`DOC_MAX_TOKENS`."""
    parts: list[str] = [title, title, summary, use_when, *queries,
                        *(_technique_words(t) for t in techniques), *_rule_id_words(rule_ids)]
    out: list[str] = []
    for part in parts:
        out.extend(_text_tokens(part) if type(part) is str else tokens(part))
        if len(out) >= DOC_MAX_TOKENS:
            break
    return tuple(out[:DOC_MAX_TOKENS])


#: The longest text :func:`_text_tokens` keeps (SIGNOFF I22, PERF3-V3); a longer one is
#: tokenised again each time a runbook that holds it is compiled. A token is at least three
#: letters or digits and two tokens are kept apart by another character, so a kept text holds
#: at most 64 tokens whatever case folding makes of it, and the table at most
#: :data:`_TEXT_TOKENS_MAX` texts: about 17 MB at worst, the keys included (9 MB for plain ASCII
#: text), where texts of any length let 4,096 of them hold a few hundred.
_TEXT_TOKENS_MAX_CHARS = 128
_TEXT_TOKENS_MAX = 4096


def _text_tokens(text: str) -> Sequence[str]:
    """:func:`tokens` of one text, kept by text when it is no longer than
    :data:`_TEXT_TOKENS_MAX_CHARS` (SIGNOFF I22): a runbook whose summary or rules changed
    tokenises only what changed again, its title, short texts and technique names being texts it
    held before."""
    if len(text) > _TEXT_TOKENS_MAX_CHARS:
        return tokens(text)
    return _kept_text_tokens(text)


@lru_cache(maxsize=_TEXT_TOKENS_MAX)
def _kept_text_tokens(text: str) -> tuple[str, ...]:
    """:func:`_text_tokens` of a short text, kept. Thread safe: ``lru_cache`` guards its own
    structure, and the value is an immutable tuple."""
    return tuple(tokens(text))


@lru_cache(maxsize=1024)
def _document_index(key: tuple[Any, ...]) -> tuple[Mapping[str, int], int]:
    from collections import Counter
    from types import MappingProxyType

    toks = _document_tokens(key)
    return MappingProxyType(dict(Counter(toks))), len(toks)


def _document_key(item: MatchableRunbook) -> tuple[Any, ...]:
    d = item.definition
    return (item.id, item.version, item.origin, item.published_at, d.title, d.summary, d.use_when,
            tuple(d.retrieval_queries or ()), tuple(d.applies_when.rule_ids or ()),
            _runbook_techniques(d))


def query_tokens(inputs: SelectionInput, config: Any) -> tuple[str, ...]:
    """The case query (a whitelist only, SPEC 4.5): the rule values split into words (at most
    5 values), the rule names, the operator's descriptions and the ATT&CK names of the
    techniques; never message text or any other event field. At most 64 tokens, first seen
    first."""
    parts: list[str] = []
    for value in inputs.facts.rule_values[:QUERY_RULE_VALUES_MAX]:
        parts.append(value)
    parts.extend(inputs.rule_names)
    parts.extend(inputs.operator_descriptions)
    for technique, _origin in _case_techniques(inputs, config):
        parts.append(_technique_words(technique))
    out: list[str] = []
    for part in parts:
        for token in tokens(part):
            if token not in out:
                out.append(token)
                if len(out) >= QUERY_MAX_TOKENS:
                    return tuple(out)
    return tuple(out)


@dataclass(frozen=True)
class _Similar:
    scores: Mapping[str, float]
    contributions: Mapping[str, tuple[tuple[str, float], ...]]


def _bm25(pool: Sequence[MatchableRunbook], query: Sequence[str]) -> _Similar:
    """BM25 (k1 1.2, b 0.75) of ``query`` against every pool member, the statistics over the
    whole pool (SPEC 4.5)."""
    import math

    indexes = [(_document_index(_document_key(item)), item.id) for item in pool]
    n_docs = len(indexes)
    if not n_docs or not query:
        return _Similar({item.id: 0.0 for item in pool}, {})
    avgdl = sum(length for (_tf, length), _id in indexes) / n_docs or 1.0
    idf: dict[str, float] = {}
    for token in query:
        n_t = sum(1 for (tf, _length), _id in indexes if token in tf)
        idf[token] = math.log(1.0 + (n_docs - n_t + 0.5) / (n_t + 0.5))
    scores: dict[str, float] = {}
    contributions: dict[str, tuple[tuple[str, float], ...]] = {}
    for (tf, length), runbook_id in indexes:
        parts: list[tuple[str, float]] = []
        norm = BM25_K1 * (1.0 - BM25_B + BM25_B * length / avgdl)
        for token in query:
            freq = tf.get(token, 0)
            if freq:
                parts.append((token, idf[token] * freq * (BM25_K1 + 1.0) / (freq + norm)))
        scores[runbook_id] = round4(sum(c for _t, c in parts))
        contributions[runbook_id] = tuple(sorted(parts, key=lambda p: (-p[1], p[0])))
    return _Similar(scores, contributions)


def _bm25_compiled(docs: Sequence[tuple[str, _SelectionRunbook]], query: Sequence[str],
                   scored: frozenset[str] | None = None) -> _Similar:
    """:func:`_bm25` on the pool's compiled documents (``(runbook id, compiled)`` in pool order),
    with the same arithmetic in the same order: a document frequency is the count of documents
    whose term set holds the token, and a document's contributions are summed in query order,
    visiting only the query tokens it holds. A query that repeats a token (the case query never
    does, :func:`query_tokens`) is scored token by token, as :func:`_bm25` scores it. With
    ``scored``, only the documents of those runbook ids are scored (the statistics still count
    every document); the others are left out of the result, which then reads 0 for them."""
    import math
    from collections import Counter
    from itertools import chain

    n_docs = len(docs)
    if not n_docs or not query:
        return _Similar({runbook_id: 0.0 for runbook_id, _sel in docs}, {})
    avgdl = sum(sel.doc_length for _id, sel in docs) / n_docs or 1.0
    terms = frozenset(query)
    distinct = len(terms) == len(query)
    order = {token: index for index, token in enumerate(query)}
    shared = [sel.doc_terms & terms for _id, sel in docs]
    counts = Counter(chain.from_iterable(shared))
    idf: dict[str, float] = {}
    for token in query:
        n_t = counts.get(token, 0)
        idf[token] = math.log(1.0 + (n_docs - n_t + 0.5) / (n_t + 0.5))
    scores: dict[str, float] = {}
    contributions: dict[str, tuple[tuple[str, float], ...]] = {}
    nothing = round4(sum(()))  # a document that shares no token scores what an empty sum rounds to
    for (runbook_id, sel), common in zip(docs, shared):
        if scored is not None and runbook_id not in scored:
            continue
        if not common:
            scores[runbook_id] = nothing
            contributions[runbook_id] = ()
            continue
        tf = sel.doc_tf
        norm = BM25_K1 * (1.0 - BM25_B + BM25_B * sel.doc_length / avgdl)
        if not distinct:
            visit: Iterable[str] = [t for t in query if t in common]
        elif len(common) == 1:
            visit = common
        else:
            visit = sorted(common, key=order.__getitem__)
        parts: list[tuple[str, float]] = []
        for token in visit:
            freq = tf[token]
            parts.append((token, idf[token] * freq * (BM25_K1 + 1.0) / (freq + norm)))
        scores[runbook_id] = round4(sum(c for _t, c in parts))
        contributions[runbook_id] = (tuple(parts) if len(parts) == 1
                                     else tuple(sorted(parts, key=lambda p: (-p[1], p[0]))))
    return _Similar(scores, contributions)


# --------------------------------------------------------------------------- #
# The shared preparation of B, C and D
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class _Prepared:
    inputs: SelectionInput
    config: Any
    fallback_on: bool
    rules: MatchResult
    pool: tuple[MatchableRunbook, ...]
    #: Every pool member in pool order; one that cannot be gated is an :class:`_Ungated`.
    members: tuple[_Member | _Ungated, ...]
    exact: tuple[_Member, ...]  # in Rules' order
    fallback: MatchResult
    query: tuple[str, ...]
    similar: _Similar

    def member(self, runbook_id: str) -> _Member | None:
        found = next((m for m in self.members if m.runbook.id == runbook_id), None)
        return found.full() if isinstance(found, _Ungated) else found


def _config_of(ctx: SelectionContext) -> Any:
    if ctx.config is not None:
        return ctx.config
    from ..config import RunbookSelectionConfig

    return RunbookSelectionConfig()


def _prepare(inputs: SelectionInput, catalog: Sequence[MatchableRunbook], ctx: SelectionContext,
             rules: MatchResult | None = None) -> _Prepared:
    config = _config_of(ctx)
    # Each runbook's compiled form, looked up once and read by Rules' match, the pool members,
    # the fallback and Similar description alike (I13).
    compiled = [(item, _selection_runbook(item.definition)) for item in catalog]
    if rules is None:
        rules = match_compiled(inputs.facts, [(item, sel.criteria) for item, sel in compiled],
                               fallback=ctx.fallback)
    # Rules' evaluation of every runbook it matched, by object: the members reuse it.
    evaluations = {id(c.runbook): c.evaluation for c in rules.candidates}
    present = [(item, sel) for item, sel in compiled
               if not sel.criteria.always and sel.criteria.names]
    pool = tuple(item for item, _sel in present)
    case_techniques = _case_techniques(inputs, config)
    case = _CaseView(inputs.facts, case_techniques)
    members = tuple(_member(item, sel, case, evaluations.get(id(item))) for item, sel in present)
    by_id = {m.runbook.id: m for m in members}
    exact = tuple(by_id[c.runbook.id] for c in rules.candidates
                  if c.tier >= 1 and c.runbook.id in by_id and by_id[c.runbook.id].exact)
    always = [(item, sel.criteria) for item, sel in compiled if sel.criteria.always]
    fallback = (match_compiled(inputs.facts, always, fallback=True) if ctx.fallback and always
                else MatchResult(None, None))
    query = query_tokens(inputs, config)
    # Only a gated member's words are ever read (every reader filters on ``gated`` first), so
    # Similar description scores those; the statistics still count the whole pool.
    gated_ids = frozenset(m.runbook.id for m in members if m.gated)
    similar = _bm25_compiled([(item.id, sel) for item, sel in present], query, scored=gated_ids)
    return _Prepared(inputs=inputs, config=config, fallback_on=ctx.fallback, rules=rules, pool=pool,
                     members=members, exact=exact, fallback=fallback, query=query, similar=similar)


def _num(value: float | None) -> str:
    if value is None:
        return ""
    text = f"{round4(value):.4f}".rstrip("0").rstrip(".")
    return text or "0"


def _ranked_picks(ranked: Sequence[_Member], score: Callable[[_Member], float]) -> tuple[RankedPick, ...]:
    return tuple(RankedPick(runbook=m.runbook, tier=m.tier, score=score(m), explanation=m.explanation)
                 for m in ranked[:5])


def _alternatives(ranked: Sequence[_Member], score: Callable[[_Member], float]) -> list[SelectionAlternative]:
    return [SelectionAlternative(id=m.runbook.id, tier=m.tier, score=score(m)) for m in ranked[1:4]]


def _fallback_or_none(prep: _Prepared, method: str, record: dict[str, Any]) -> Selection:
    """No candidate: the fallback (posture ``fallback``) or nothing (``none``)."""
    winner, explanation = prep.fallback.winner, prep.fallback.explanation
    posture = "fallback" if winner is not None else "none"
    rec = SelectionRecord(method=method, posture=posture, basis=prep.inputs.basis,
                          weights_version=SELECTION_WEIGHTS_VERSION, exact_matches=len(prep.exact),
                          facts_recorded=prep.inputs.facts_recorded, **record)
    return Selection(method=method, winner=winner, explanation=explanation, posture=posture,
                     tier=0 if winner is not None else None, tied=0, record=rec)


def _member_selection(prep: _Prepared, method: str, member: _Member, posture: str, *,
                      ranked: Sequence[_Member], score: Callable[[_Member], float], tied: int,
                      record: dict[str, Any]) -> Selection:
    explanation = member.explanation
    if tied:
        explanation = explanation.model_copy(update={"tie": True})
    rec = SelectionRecord(method=method, posture=posture, basis=prep.inputs.basis,
                          weights_version=SELECTION_WEIGHTS_VERSION, exact_matches=len(prep.exact),
                          facts_recorded=prep.inputs.facts_recorded, alternatives=_alternatives(ranked, score),
                          **record)
    return Selection(method=method, winner=member.runbook, explanation=explanation, posture=posture,
                     tier=member.tier, tied=tied, record=rec, ranked=_ranked_picks(ranked, score))


# --------------------------------------------------------------------------- #
# Method B, Weighted score (SPEC 4.4)
# --------------------------------------------------------------------------- #
def _scored_stages(prep: _Prepared) -> tuple[list[_Member], list[_Member], list[_Member]]:
    bar = float(prep.config.min_score)
    score = lambda m: m.score  # noqa: E731
    gated = [m for m in prep.members if m.gated]
    stage1 = _band_rank([m for m in gated if m.exact], score)
    stage2 = _band_rank([m for m in gated if not m.exact and m.score >= bar and m.structural], score)
    taken = {m.runbook.id for m in stage2}
    stage3 = _band_rank([m for m in gated if not m.exact and m.runbook.id not in taken
                         and m.score >= bar / 2 and m.evidence], score)
    return stage1, stage2, stage3


def _select_scored(prep: _Prepared) -> Selection:
    bar = float(prep.config.min_score)
    score = lambda m: m.score  # noqa: E731
    stage1, stage2, stage3 = _scored_stages(prep)
    ranked = [*stage1, *stage2, *stage3]
    if stage1:
        chosen, posture = stage1, "guides_agent"
    elif stage2:
        chosen, posture = stage2, "guides_agent"
    elif stage3:
        chosen, posture = stage3, "people_only"
    else:
        best = max((m.score for m in prep.members if m.gated), default=None)
        return _fallback_or_none(prep, "scored", {"bar": bar, "score": best})
    winner = chosen[0]
    runner = ranked[1] if len(ranked) > 1 else None
    record = {"score": winner.score, "bar": bar, "factors": winner.factor_models(),
              "runner_up": runner.runbook.id if runner else None,
              "runner_up_score": runner.score if runner else None}
    return _member_selection(prep, "scored", winner, posture, ranked=ranked, score=score,
                             tied=_band_tied(chosen, score), record=record)


# --------------------------------------------------------------------------- #
# Method C, Similar description (SPEC 4.5)
# --------------------------------------------------------------------------- #
def _similar_score(prep: _Prepared) -> Callable[[_Member], float]:
    return lambda m: prep.similar.scores.get(m.runbook.id, 0.0)


def _similar_rank(members: Sequence[_Member], score: Callable[[_Member], float]) -> list[_Member]:
    return sorted(members, key=lambda m: (-score(m), -int(m.runbook.definition.priority), m.runbook.id))


def _shared_terms(prep: _Prepared, runbook_id: str) -> tuple[list[str], list[str]]:
    contributions = prep.similar.contributions.get(runbook_id, ())
    terms = [t[:SHARED_TERM_MAX_CHARS] for t, _c in contributions][:8]
    used: list[str] = []
    wanted = set(terms)
    for name in prep.inputs.rule_names:
        if wanted & set(tokens(name)) and name not in used:
            used.append(name)
        if len(used) >= 2:
            break
    return terms, used


def _similar_record(prep: _Prepared, winner: _Member, runner: _Member | None,
                    score: Callable[[_Member], float]) -> dict[str, Any]:
    terms, used = _shared_terms(prep, winner.runbook.id)
    return {"score": score(winner), "bar": float(prep.config.similar_min_score),
            "runner_up": runner.runbook.id if runner else None,
            "runner_up_score": score(runner) if runner else None,
            "shared_terms": terms, "rule_names_used": used}


def _select_similar(prep: _Prepared) -> Selection:
    floor = float(prep.config.similar_min_score)
    margin = float(prep.config.similar_margin)
    score = _similar_score(prep)
    if prep.exact:
        ranked = _similar_rank(prep.exact, score)
        winner = ranked[0]
        tied: int | None = None
        if len(ranked) >= 2:
            top, second = score(ranked[0]), score(ranked[1])
            if not (top >= floor and second <= (1.0 - margin) * top):
                if SIMILAR_EXACT_TIEBREAK == "scored":
                    # The words do not separate the exact matches: their evidence does
                    # (Weighted score's first stage), then priority.
                    by_evidence = _band_rank(prep.exact, lambda m: m.score)
                    winner = by_evidence[0]
                    tied = _band_tied(by_evidence, lambda m: m.score)
                else:
                    winner = prep.exact[0]  # the exact match Rules ranks first
                ranked = [winner, *[m for m in ranked if m is not winner]]
        runner = ranked[1] if len(ranked) > 1 else None
        if tied is None:
            tied = len(prep.rules.tied) if winner is prep.exact[0] and prep.rules.tied else 0
        return _member_selection(prep, "similar", winner, "guides_agent", ranked=ranked, score=score,
                                 tied=tied, record=_similar_record(prep, winner, runner, score))
    gated = [m for m in prep.members if m.gated and score(m) > 0
             and (m.evidence or not SIMILAR_REQUIRES_EVIDENCE)]
    ranked = _similar_rank(gated, score)
    if not ranked:
        return _fallback_or_none(prep, "similar", {"bar": floor})
    winner = ranked[0]
    runner = ranked[1] if len(ranked) > 1 else None
    top = score(winner)
    second = score(runner) if runner is not None else 0.0
    confident = top >= floor and second <= (1.0 - margin) * top
    if confident and winner.structural:
        posture = "guides_agent"
    elif top >= floor:
        posture = "people_only"
    else:
        return _fallback_or_none(prep, "similar", {"bar": floor, "score": top})
    tied = 2 if runner is not None and second == top and int(runner.runbook.definition.priority) == int(
        winner.runbook.definition.priority) else 0
    return _member_selection(prep, "similar", winner, posture, ranked=ranked, score=score, tied=tied,
                             record=_similar_record(prep, winner, runner, score))


# --------------------------------------------------------------------------- #
# Method D, AI picks from a shortlist: the code path (SPEC 4.6; the model call is ``ask_model``)
# --------------------------------------------------------------------------- #
def _rrf(lists: Sequence[Sequence[_Member]], *, limit: int, first: Sequence[_Member] = ()) -> list[_Member]:
    """Reciprocal Rank Fusion (k = 60) of ``lists``, ties by id, ``first`` kept at the head."""
    scores: dict[str, float] = {}
    members: dict[str, _Member] = {}
    for ranking in lists:
        for rank, member in enumerate(ranking, start=1):
            scores[member.runbook.id] = scores.get(member.runbook.id, 0.0) + 1.0 / (RRF_K + rank)
            members[member.runbook.id] = member
    out: list[_Member] = []
    for member in first:
        if member.runbook.id not in {m.runbook.id for m in out}:
            out.append(member)
    for runbook_id in sorted(scores, key=lambda i: (-scores[i], i)):
        if runbook_id not in {m.runbook.id for m in out}:
            out.append(members[runbook_id])
    return out[:limit]


def _ai_record(prep: _Prepared, member: _Member | None, *, decided_by: str, ai: SelectionAi,
               fallback_reason: str | None = None) -> dict[str, Any]:
    record: dict[str, Any] = {"decided_by": decided_by, "ai": ai, "bar": float(prep.config.min_score)}
    if fallback_reason is not None:
        record["fallback_reason"] = fallback_reason
    if member is not None:
        record["score"] = member.score
        record["factors"] = member.factor_models()
    return record


def _ai_selection(prep: _Prepared, member: _Member, posture: str, *, ranked: Sequence[_Member],
                  decided_by: str, ai: SelectionAi, fallback_reason: str | None = None,
                  needs_model: bool = False, shortlist: Sequence[_Member] = ()) -> Selection:
    score = lambda m: m.score  # noqa: E731
    order = [member, *[m for m in ranked if m is not member]]
    selection = _member_selection(prep, "ai_shortlist", member, posture, ranked=order, score=score, tied=0,
                                  record=_ai_record(prep, member, decided_by=decided_by, ai=ai,
                                                    fallback_reason=fallback_reason))
    return replace(selection, shortlist=tuple(m.runbook for m in shortlist), needs_model=needs_model)


def _wrap_ai(selection: Selection, prep: _Prepared, *, decided_by: str, ai: SelectionAi,
             fallback_reason: str | None = None, shortlist: Sequence[_Member] = ()) -> Selection:
    """Another method's selection presented as AI picks' (``decided_by`` names it)."""
    data = selection.record.model_dump()
    data.update(method="ai_shortlist", decided_by=decided_by, ai=ai.model_dump(),
                weights_version=SELECTION_WEIGHTS_VERSION)
    if fallback_reason is not None:
        data["fallback_reason"] = fallback_reason
    record = SelectionRecord.model_validate(data)
    return replace(selection, method="ai_shortlist", record=record,
                   shortlist=tuple(m.runbook for m in shortlist))


@dataclass(frozen=True)
class _AiPlan:
    """What D's code path settled, or the close call it leaves to the model."""

    exact: bool
    shortlist: tuple[_Member, ...]
    code_pick: Selection | None  # decided by code (no model call)
    scored: Selection
    similar: Selection
    #: The confident code pick whether or not ``ai_close_calls_only`` lets it decide alone.
    code_candidate: Selection | None = None


def _ai_plan(prep: _Prepared, *, scored: Selection | None = None,
             similar: Selection | None = None) -> _AiPlan:
    """D's code path on ``prep``. ``scored`` and ``similar`` are B's and C's selections on the same
    preparation when the caller already made them (:func:`select_all`); they are made here
    otherwise."""
    config = prep.config
    size = int(config.ai_shortlist_size)
    close_calls_only = bool(config.ai_close_calls_only)
    scored = scored if scored is not None else _select_scored(prep)
    similar = similar if similar is not None else _select_similar(prep)
    if prep.exact:
        b_pick = prep.member(scored.winner.id) if scored.winner is not None else None
        c_pick = prep.member(similar.winner.id) if similar.winner is not None else None
        b_rank = _band_rank(prep.exact, lambda m: m.score)
        c_rank = _similar_rank(prep.exact, _similar_score(prep))
        head = [m for m in (b_pick, c_pick) if m is not None]
        shortlist = tuple(_rrf([b_rank, c_rank], limit=max(size, len({m.runbook.id for m in head})), first=head))
        if b_pick is not None and c_pick is not None and b_pick.runbook.id == c_pick.runbook.id and (
                close_calls_only or len(prep.exact) < 2):
            code = _wrap_ai(scored, prep, decided_by="scored", ai=SelectionAi(outcome="not_needed"))
            return _AiPlan(True, shortlist, code, scored, similar, code)
        return _AiPlan(True, shortlist, None, scored, similar)
    code_pick: Selection | None = None
    if scored.posture == "guides_agent" and similar.posture == "guides_agent":
        if scored.winner is not None and similar.winner is not None and scored.winner.id == similar.winner.id:
            code_pick = _wrap_ai(scored, prep, decided_by="scored", ai=SelectionAi(outcome="not_needed"))
    elif scored.posture == "guides_agent":
        code_pick = _wrap_ai(scored, prep, decided_by="scored", ai=SelectionAi(outcome="not_needed"))
    elif similar.posture == "guides_agent":
        code_pick = _wrap_ai(similar, prep, decided_by="similar", ai=SelectionAi(outcome="not_needed"))
    bar = float(config.min_score)
    floor = float(config.similar_min_score)
    sim = _similar_score(prep)
    gated = [m for m in prep.members if m.gated]
    b_list = _band_rank([m for m in gated if m.score >= bar / 2 and m.evidence], lambda m: m.score)
    c_list = _similar_rank([m for m in gated
                            if sim(m) >= SHORTLIST_SIMILAR_SHARE * floor and sim(m) > 0
                            and (m.evidence or not SHORTLIST_REQUIRES_EVIDENCE)], sim)
    first: list[_Member] = []
    if code_pick is not None and not close_calls_only and code_pick.winner is not None:
        member = prep.member(code_pick.winner.id)
        if member is not None:
            first.append(member)
    shortlist = tuple(_rrf([b_list, c_list], limit=size, first=first))
    return _AiPlan(False, shortlist, code_pick if close_calls_only else None, scored, similar, code_pick)


def ai_structural(selection: Selection, runbook_id: str) -> bool:
    """Whether the AI choosing ``runbook_id`` would be structurally backed (RBS-D4)."""
    prep = selection_prepared(selection)
    member = prep.member(runbook_id) if prep is not None else None
    return bool(member is not None and member.structural)


def _ai_choice_selection(prep: _Prepared, plan: _AiPlan, choice: str | None, confidence: str | None, *,
                         ai: SelectionAi) -> Selection:
    """The selection for an AI answer (``choice`` a shortlist id, or ``None`` for none)."""
    shortlist = plan.shortlist
    if choice is None:
        if plan.exact:
            return _wrap_ai(plan.scored, prep, decided_by="scored", ai=ai, shortlist=shortlist)
        fallback = _fallback_or_none(prep, "ai_shortlist", {"decided_by": "ai_shortlist", "ai": ai})
        return replace(fallback, shortlist=tuple(m.runbook for m in shortlist))
    member = next(m for m in shortlist if m.runbook.id == choice)
    if plan.exact:
        posture = "guides_agent"
    else:
        posture = "guides_agent" if confidence in ("high", "medium") and member.structural else "people_only"
    return _ai_selection(prep, member, posture, ranked=list(shortlist), decided_by="ai_shortlist", ai=ai,
                         shortlist=shortlist)


def _select_ai(prep: _Prepared, *, scored: Selection | None = None,
               similar: Selection | None = None) -> Selection:
    plan = _ai_plan(prep, scored=scored, similar=similar)
    if plan.code_pick is not None:
        return replace(plan.code_pick, shortlist=tuple(m.runbook for m in plan.shortlist))
    shortlist = plan.shortlist
    ids = [m.runbook.id for m in shortlist]
    if not plan.exact:
        if not shortlist:
            return _fallback_or_none(prep, "ai_shortlist", {
                "decided_by": "ai_shortlist", "ai": SelectionAi(outcome="not_needed")})
        candidate = plan.code_candidate
        if len(shortlist) == 1 and candidate is not None and candidate.winner is not None \
                and candidate.winner.id == ids[0]:
            return replace(candidate, shortlist=tuple(m.runbook for m in shortlist))
        if len(shortlist) == 1:
            ai = SelectionAi(outcome="not_needed", shortlist=ids)
            posture = "people_only"
            return _ai_selection(prep, shortlist[0], posture, ranked=list(shortlist), decided_by="ai_shortlist",
                                 ai=ai, shortlist=shortlist)
    recorded = prep.inputs.ai_choice if prep.inputs.basis == BASIS_AFTER else None
    if recorded is not None and (recorded.runbook_id is None or recorded.runbook_id in ids):
        ai = SelectionAi(asked=True, outcome="reused", shortlist=ids, choice=recorded.runbook_id,
                         confidence=recorded.confidence)
        return _ai_choice_selection(prep, plan, recorded.runbook_id, recorded.confidence, ai=ai)
    ai = SelectionAi(outcome="not_asked", shortlist=ids)
    candidate = plan.code_candidate
    if plan.exact:
        selection = _wrap_ai(plan.scored, prep, decided_by="scored", ai=ai, shortlist=shortlist)
    elif candidate is not None and candidate.winner is not None:
        # Asking on every shortlist (``ai_close_calls_only`` off) without the model: the
        # confident code pick stands rather than a people-only first entry.
        decided = candidate.record.decided_by or "scored"
        source = plan.scored if decided == "scored" else plan.similar
        selection = _wrap_ai(source, prep, decided_by=decided, ai=ai, shortlist=shortlist)
    else:
        selection = _ai_selection(prep, shortlist[0], "people_only", ranked=list(shortlist),
                                  decided_by="ai_shortlist", ai=ai, shortlist=shortlist)
    return replace(selection, needs_model=True)


# --------------------------------------------------------------------------- #
# The selector
# --------------------------------------------------------------------------- #
#: The preparation behind a selection, kept so the model step (``ask_model``) and the
#: answer's posture reuse it without recomputing. Weak keys: an entry lives as long as its
#: selection.
_PREPARED: "weakref.WeakKeyDictionary[Any, _Prepared]" = weakref.WeakKeyDictionary()


class _Handle:
    """A weak-referenceable token tying a selection to its preparation."""

    __slots__ = ("__weakref__",)


def selection_prepared(selection: Selection) -> _Prepared | None:
    handle = selection.handle
    return _PREPARED.get(handle) if handle is not None else None


def _with_handle(selection: Selection, prep: _Prepared) -> Selection:
    handle = _Handle()
    _PREPARED[handle] = prep
    return replace(selection, handle=handle)


def select(inputs: SelectionInput, catalog: Iterable[MatchableRunbook], ctx: SelectionContext) -> Selection:
    """Choose a runbook for ``inputs`` from ``catalog`` (the matchable catalogue: Published
    versions and the built-ins no Published copy replaces) by the method of ``ctx``. Pure and
    deterministic; the code path only (no model is ever called here; AI picks marks a close
    call ``needs_model``)."""
    method = ctx.effective_method
    entries = tuple(catalog)
    if method == "rules":
        result = match(inputs.facts, entries, fallback=ctx.fallback)
        return _rules_selection(inputs, result)
    if method not in SELECTION_METHODS:
        raise ValueError(f"unknown selection method {method!r}")
    prep = _prepare(inputs, entries, ctx)
    if method == "scored":
        selection = _select_scored(prep)
    elif method == "similar":
        selection = _select_similar(prep)
    else:
        selection = _select_ai(prep)
    return _with_handle(selection, prep)


def select_all(inputs: SelectionInput, catalog: Iterable[MatchableRunbook], ctx: SelectionContext,
               ) -> dict[str, Selection]:
    """Every method's code path pick on one input, sharing one preparation (Compare): Rules'
    match is the preparation's, and AI picks reads the Weighted score and Similar description
    selections made here rather than making them again."""
    entries = tuple(catalog)
    prep = _prepare(inputs, entries, ctx)
    rules = _rules_selection(inputs, prep.rules)
    scored = _select_scored(prep)
    similar = _select_similar(prep)
    return {
        "rules": rules,
        "scored": _with_handle(scored, prep),
        "similar": _with_handle(similar, prep),
        "ai_shortlist": _with_handle(_select_ai(prep, scored=scored, similar=similar), prep),
    }


def apply_ai_answer(selection: Selection, *, choice: str | None, confidence: str | None, reason: str | None,
                    model: str | None = None, tokens_used: int | None = None) -> Selection:
    """The selection an AI answer gives for a close call (``selection.needs_model``):
    ``choice`` a shortlist id or ``None`` (none). Raises ``ValueError`` for an id not on the
    shortlist (the caller records ``invalid`` and falls back)."""
    prep = selection_prepared(selection)
    if prep is None or not selection.needs_model:
        raise ValueError("this selection is not a close call")
    plan = _ai_plan(prep)
    ids = [m.runbook.id for m in plan.shortlist]
    if choice is not None and choice not in ids:
        raise ValueError("the answer names a runbook that is not on the shortlist")
    level = confidence if confidence in ("high", "medium", "low") else "low"
    ai = SelectionAi(asked=True, outcome="answered" if choice is not None else "none", shortlist=ids,
                     choice=choice, confidence=level, reason=reason, model=model, tokens=tokens_used)
    return _with_handle(_ai_choice_selection(prep, plan, choice, level, ai=ai), prep)


def ai_failure_selection(selection: Selection, reason: str, *, model: str | None = None,
                         tokens_used: int | None = None) -> Selection:
    """A failed AI call (SPEC 4.6 step 7): Weighted score's result with its posture when it has
    a pick (guides or people only), else Rules'. ``decided_by`` names the method used and
    ``fallback_reason`` the failure. Between exact matches, Weighted score's exact match
    guides."""
    prep = selection_prepared(selection)
    if prep is None:
        raise ValueError("this selection carries no preparation")
    plan = _ai_plan(prep)
    ids = [m.runbook.id for m in plan.shortlist]
    ai = SelectionAi(asked=reason not in ("budget",), outcome=reason, shortlist=ids, model=model,
                     tokens=tokens_used)
    scored = plan.scored
    if scored.winner is not None and scored.posture in ("guides_agent", "people_only"):
        out = _wrap_ai(scored, prep, decided_by="scored", ai=ai, fallback_reason=reason, shortlist=plan.shortlist)
    else:
        rules = _rules_selection(prep.inputs, prep.rules)
        out = _wrap_ai(rules, prep, decided_by="rules", ai=ai, fallback_reason=reason, shortlist=plan.shortlist)
    return _with_handle(out, prep)


# --------------------------------------------------------------------------- #
# The AI call (part 3, SPEC 4.6.1): pure helpers and the one awaited step
# --------------------------------------------------------------------------- #
#: The AI's answer may take this long (RBS-D8); its time sits outside the case clock.
AI_CALL_TIMEOUT_SECONDS = 20.0
#: The output budget of the call: the rule's model setting held between these (the floor and
#: the ceiling the runbook AI help uses for the same JSON shape).
AI_MAX_TOKENS_FLOOR = 300
AI_MAX_TOKENS_CEILING = 900
#: The failure codes of a call (SPEC 4.6 step 7).
AI_FAILURE_CODES = ("budget", "timeout", "provider", "invalid", "parse")
FACT_SHEET_RULES_MAX = 5
FACT_SHEET_RULE_MAX_CHARS = 200
FACT_SHEET_TECHNIQUES_MAX = 20
#: The AI's reason as the record keeps it: plain text, at most 280 characters.
SELECTION_REASON_LIMIT = 280


class AiCallFailed(Exception):
    """The call failed before an answer (``reason`` one of :data:`AI_FAILURE_CODES`)."""

    def __init__(self, reason: str, *, model: str | None = None, tokens: int | None = None) -> None:
        super().__init__(reason)
        self.reason = reason if reason in AI_FAILURE_CODES else "provider"
        self.model = model
        self.tokens = tokens


@dataclass(frozen=True)
class AiAnswer:
    """What the model returned for one call: its text, the model that answered and the tokens
    the call used (never its cost)."""

    text: str
    model: str | None = None
    tokens: int | None = None


def ai_max_tokens(configured: Any) -> int:
    """The call's ``max_tokens``: the rule's model setting held to 300 to 900."""
    try:
        value = int(configured)
    except (TypeError, ValueError):
        value = AI_MAX_TOKENS_FLOOR
    return min(max(value, AI_MAX_TOKENS_FLOOR), AI_MAX_TOKENS_CEILING)


def fact_sheet(inputs: SelectionInput, *, config: Any = None) -> dict[str, Any]:
    """The case as the AI reads it (SPEC 4.6.1): names and counts only, never a raw event or
    message text (#7). Every value is untrusted case data; the caller fences it (#9). ``config``
    is the selection's own ``runbooks.selection`` block: with ``use_source_techniques`` off no
    source-reported technique reaches the model (SPEC 5.1, the #9 bound); ``None`` reads every
    origin."""
    facts = inputs.facts
    techniques: list[dict[str, Any]] = []
    view = config if config is not None else RunbookSelectionConfigView()
    for technique, origin in _case_techniques(inputs, view):
        if len(techniques) >= FACT_SHEET_TECHNIQUES_MAX:
            break
        techniques.append({"id": technique, "name": _technique_words(technique), "origin": origin})
    return {
        "rule_values": [str(v)[:FACT_SHEET_RULE_MAX_CHARS] for v in list(facts.rule_values)[:FACT_SHEET_RULES_MAX]],
        "rule_names": [str(v)[:FACT_SHEET_RULE_MAX_CHARS] for v in list(inputs.rule_names)[:FACT_SHEET_RULES_MAX]],
        "techniques": techniques,
        "entity_kind": sorted(facts.entity_types),
        "source_types": sorted(set(facts.source_types or ())),
        "severity": facts.severity,
        "event_count": facts.event_count,
    }


class RunbookSelectionConfigView:
    """Every technique origin counts on a fact sheet built without the selection's config (the
    multipliers are the scorer's)."""

    use_source_techniques = True


def shortlist_rows(selection: Selection) -> list[dict[str, Any]]:
    """The shortlisted runbooks as the prompt lists them: id, title, summary, when to use and
    the technique lines (``T1110 Brute Force``)."""
    rows: list[dict[str, Any]] = []
    for item in selection.shortlist:
        definition = item.definition
        lines = []
        for technique in _runbook_techniques(definition)[:10]:
            name = _technique_words(technique)
            lines.append(f"{technique} {name}".strip())
        rows.append({"id": item.id, "title": definition.title, "summary": definition.summary,
                     "use_when": getattr(definition, "use_when", "") or "", "techniques": lines})
    return rows


def parse_ai_answer(text: str, shortlist_ids: Sequence[str]) -> tuple[str | None, str, str]:
    """``(choice, confidence, reason)`` of an answer: ``choice`` a shortlist id or ``None`` for
    none. Raises :class:`AiCallFailed` with ``parse`` for an unreadable answer and ``invalid``
    for an id that is not on the shortlist (the answer is an enum, #9)."""
    from ..utils import extract_json

    try:
        data = extract_json(text or "")
    except Exception as exc:  # noqa: BLE001 - any unreadable answer is a parse failure
        raise AiCallFailed("parse") from exc
    if not isinstance(data, dict) or "choice" not in data:
        raise AiCallFailed("parse")
    raw = data.get("choice")
    if raw is None or (isinstance(raw, str) and raw.strip().casefold() in ("none", "")):
        choice: str | None = None
    elif isinstance(raw, str) and raw.strip() in shortlist_ids:
        choice = raw.strip()
    else:
        raise AiCallFailed("invalid")
    confidence = data.get("confidence")
    level = confidence if confidence in ("high", "medium", "low") else "low"
    reason = " ".join(str(data.get("reason") or "").split())
    reason = "".join(ch for ch in reason if unicodedata.category(ch)[0] != "C")[:SELECTION_REASON_LIMIT]
    return choice, level, reason



async def ask_model(selection: Selection, inputs: SelectionInput,
                    call: Callable[[list[dict[str, str]]], Awaitable[AiAnswer]]) -> Selection:
    """AI picks' close call (``selection.needs_model``): build the one prompt (the shortlist as
    trusted library text, the fact sheet fenced), await ``call`` (the caller's one gateway call,
    #6) and apply the answer. A failure (:class:`AiCallFailed`, a timeout, any error) falls back
    by SPEC 4.6 step 7. Never raises for the model's behaviour; the answer is validated against
    the shortlist, so an injected id can never be chosen (#9)."""
    from ..agents.prompts import build_runbook_select_messages

    if not selection.needs_model:
        return selection
    prep = selection_prepared(selection)
    sheet = fact_sheet(inputs, config=prep.config if prep is not None else None)
    messages = build_runbook_select_messages(shortlist=shortlist_rows(selection), fact_sheet=sheet)
    model: str | None = None
    tokens: int | None = None
    try:
        answer = await call(messages)
        model, tokens = answer.model, answer.tokens
        ids = [item.id for item in selection.shortlist]
        choice, confidence, reason = parse_ai_answer(answer.text, ids)
    except AiCallFailed as exc:
        return ai_failure_selection(selection, exc.reason, model=exc.model or model, tokens_used=exc.tokens or tokens)
    except asyncio.TimeoutError:
        return ai_failure_selection(selection, "timeout", model=model, tokens_used=tokens)
    except Exception as exc:  # noqa: BLE001 - a failed call never fails the investigation
        logger.warning("runbook selection model call failed: %s", type(exc).__name__)
        return ai_failure_selection(selection, "provider", model=model, tokens_used=tokens)
    return apply_ai_answer(selection, choice=choice, confidence=confidence, reason=reason,
                           model=model, tokens_used=tokens)


#: Round 21 (RBS-D15): how many runbooks "Suggest a runbook" offers the AI.
SUGGESTION_POOL_SIZE = 8


def suggestion_pool(inputs: SelectionInput, catalog: Iterable[MatchableRunbook], ctx: SelectionContext, *,
                    limit: int = SUGGESTION_POOL_SIZE) -> tuple[MatchableRunbook, ...]:
    """The runbooks "Suggest a runbook" offers the AI (RBS-D15): the top ``limit`` by the code
    ranking (Weighted score's and Similar description's rankings of the gated pool, fused by
    Reciprocal Rank Fusion, ties by id), filled up to ``limit`` by title when fewer rank. The
    fallback (an ``always`` runbook) is never offered. Pure; no model call."""
    entries = tuple(item for item in catalog if not item.definition.applies_when.always)
    if not entries:
        return ()
    prep = _prepare(inputs, entries, ctx)
    sim = _similar_score(prep)
    gated = [m for m in prep.members if m.gated]
    by_score = _band_rank([m for m in gated if m.evidence or m.exact], lambda m: m.score)
    by_words = _similar_rank([m for m in gated if sim(m) > 0], sim)
    ranked = [m.runbook for m in _rrf([by_score, by_words], limit=limit)]
    seen = {item.id for item in ranked}
    for item in sorted(entries, key=lambda e: (e.definition.title.casefold(), e.id)):
        if len(ranked) >= limit:
            break
        if item.id not in seen:
            seen.add(item.id)
            ranked.append(item)
    return tuple(ranked[:limit])


def recorded_ai_choice(selection: Selection, *, at: str) -> RecordedAiChoice | None:
    """The AI's answer as the case records it (``Case.selection_facts.ai_choice``), so an answer
    already paid for is reused after the verdict; ``None`` when the AI did not answer."""
    record = selection.record
    ai = record.ai
    if ai is None or not ai.asked or ai.outcome not in ("answered", "none"):
        return None
    winner = selection.winner if ai.outcome == "answered" else None
    return RecordedAiChoice(runbook_id=ai.choice if ai.outcome == "answered" else None,
                            version=winner.version if winner is not None else None,
                            confidence=ai.confidence, shortlist=list(ai.shortlist), asked_at=at,
                            weights_version=SELECTION_WEIGHTS_VERSION)


def _factor_words(factor: SelectionFactor) -> str:
    value = factor.value or ""
    words = {
        "rule": f"rule {value}", "applies_when": "Applies when", "technique": f"technique {value}",
        "technique_family": f"technique family {value}", "tactic": f"shared tactic {value}",
        "entity_type": f"entity type {value}", "source": f"source {value}",
        "severity": f"severity {value} or higher", "priority": f"priority {value}",
    }
    return words.get(factor.name, factor.name)


def _join_words(parts: list[str]) -> str:
    if len(parts) <= 1:
        return "".join(parts)
    return ", ".join(parts[:-1]) + " and " + parts[-1]


def _scored_sentence(record: SelectionRecord) -> str:
    factors = _join_words([_factor_words(f) for f in record.factors])
    return (f"Chosen by Weighted score: {_num(record.score)} against a bar of {_num(record.bar)}"
            + (f", from {factors}." if factors else "."))


def _similar_sentence(record: SelectionRecord) -> str:
    text = f"Chosen by Similar description: {_num(record.score)} against {_num(record.runner_up_score or 0)}"
    if record.shared_terms:
        return text + f", on the words {_join_words(list(record.shared_terms))}."
    return text + "."


def describe_selection(selection: Selection) -> str:
    """One plain sentence for a selection (the audit ``runbook_reason`` and the case
    rationale, SPEC 9.9). Rules reads exactly as before: the match explanation's sentence."""
    if selection.method == "rules":
        return describe_explanation(selection.explanation, tied=selection.tied)
    record = selection.record
    if selection.posture in ("fallback", "none") and not (
            record.ai is not None and record.ai.outcome == "none"):
        text = describe_explanation(selection.explanation, tied=0)
    elif selection.method == "scored":
        text = _scored_sentence(record)
    elif selection.method == "similar":
        text = _similar_sentence(record)
    else:
        decided = record.decided_by or "ai_shortlist"
        ai = record.ai
        if decided == "scored":
            text = _scored_sentence(record)
        elif decided == "similar":
            text = _similar_sentence(record)
        elif decided == "rules":
            text = describe_explanation(selection.explanation, tied=selection.tied)
        elif ai is not None and ai.outcome == "none":
            text = ("The AI chose none of the shortlist, so the fallback was attached."
                    if selection.winner is not None else "The AI chose none of the shortlist.")
        elif ai is not None and ai.outcome == "not_asked":
            text = (f"AI picks from a shortlist found a close call among {len(ai.shortlist)} runbooks; the AI "
                    "was not asked here, so the first on the shortlist was chosen.")
        else:
            count = len(ai.shortlist) if ai is not None else 0
            confidence = (ai.confidence if ai is not None else None) or "low"
            text = f"Chosen by the AI from a shortlist of {count}: {confidence} confidence."
        if record.fallback_reason in AI_FAILURE_WORDS:
            label = METHOD_LABELS.get(decided, decided)
            text = f"The AI could not answer ({AI_FAILURE_WORDS[record.fallback_reason]}), so {label} chose. " + text
    if selection.posture == "people_only":
        text = f"{text} {PEOPLE_ONLY_SENTENCE}"
    return text


# --------------------------------------------------------------------------- #
# Bounded selection work off the event loop (RBS-D21)
# --------------------------------------------------------------------------- #
SELECTION_WORK_SLOTS = 2
_WORK_SLOTS = {"busy": 0}


class SelectionBusy(Exception):
    """Every selection work slot is taken; the route answers 429."""


_T = TypeVar("_T")


class SelectionSlot:
    """A held selection work slot. :meth:`run` runs the fold in a worker thread; the slot is
    released once the ``async with`` block has ended and every thread it started has returned,
    so a cancelled request never frees its slot while its fold still runs (RBS-D21: at most
    :data:`SELECTION_WORK_SLOTS` folds at a time, cancelled or not)."""

    def __init__(self) -> None:
        self._threads = 0
        self._closed = False
        self._released = False

    async def run(self, fn: Callable[..., _T], /, *args: Any, **kwargs: Any) -> _T:
        """``fn(*args, **kwargs)`` in a worker thread (as :func:`asyncio.to_thread`, context
        variables copied). Cancelling the caller does not cancel the thread; the slot stays
        taken until it returns."""
        loop = asyncio.get_running_loop()
        context = contextvars.copy_context()
        future = loop.run_in_executor(None, functools.partial(context.run, fn, *args, **kwargs))
        self._threads += 1
        future.add_done_callback(self._thread_done)
        return await asyncio.shield(future)

    def _thread_done(self, _future: Any) -> None:
        self._threads -= 1
        self._release_if_idle()

    def _close(self) -> None:
        self._closed = True
        self._release_if_idle()

    def _release_if_idle(self) -> None:
        if self._closed and self._threads == 0 and not self._released:
            self._released = True
            _WORK_SLOTS["busy"] -= 1


@asynccontextmanager
async def selection_work_slot() -> AsyncIterator[SelectionSlot]:
    """One of :data:`SELECTION_WORK_SLOTS` process slots for selection over many cases
    (Settings Compare, a match preview or a trial preview under a method other than Rules),
    tried without waiting: :class:`SelectionBusy` when none is free. Run the fold with the
    slot's :meth:`SelectionSlot.run`, so the slot is held until the thread returns."""
    if _WORK_SLOTS["busy"] >= SELECTION_WORK_SLOTS:
        raise SelectionBusy()
    _WORK_SLOTS["busy"] += 1
    slot = SelectionSlot()
    try:
        yield slot
    finally:
        slot._close()  # noqa: SLF001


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
    "METHOD_LABELS",
    "SELECTION_WORK_SLOTS",
    "Selection",
    "SelectionBusy",
    "SelectionContext",
    "SelectionInput",
    "ai_failure_selection",
    "apply_ai_answer",
    "context_from_prefs",
    "describe_selection",
    "suggestion_pool",
    "SUGGESTION_POOL_SIZE",
    "ask_model",
    "fact_sheet",
    "parse_ai_answer",
    "recorded_ai_choice",
    "shortlist_rows",
    "AiAnswer",
    "AiCallFailed",
    "ai_max_tokens",
    "AI_CALL_TIMEOUT_SECONDS",
    "extract_selection_facts",
    "glob_match",
    "is_pattern_entry",
    "known_tags",
    "norm_rule",
    "operator_rule_facts",
    "query_tokens",
    "round4",
    "scan_legacy_pattern_ids",
    "select",
    "select_all",
    "selection_input_from_case",
    "selection_prepared",
    "SelectionSlot",
    "selection_work_slot",
    "selection_input_from_cluster",
    "source_types_of",
    "tokens",
    "values_at",
    "weights_table",
    "weights_table_sha256",
]

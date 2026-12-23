"""Runbook trials: the pure rules (Round 17).

A trial runs a version that is in review in a separate investigation beside the normal
one, on a sample of the new cases it would guide once published, and compares what
Agentic SOC would do with each; a publisher then decides whether to publish it. This
module holds every rule that needs no I/O: whether a version can be trialled at all,
the catalog the trial version is matched in, which live runs may be sampled and at what
rate, the spend rules, the self-healing end of a trial whose version changed, what a
viewer may see of a trial, and the plain shapes the trial's audit rows take.

Pure and synchronous: no I/O, no clock (every instant is an argument), no model call
(#6). It imports nothing from ``engine/case_manager.py`` (the spine guard): a trial never
decides a case, and nothing here is an input to ``decide()`` (#3). The separate
investigation (a later package) is the only trial module that reaches ``decide()``, and
only through ``engine.replay.scoring.offline_decision`` and its isolated stack.

What a trial can measure: a runbook guides the AI investigator (its Published rendering
enters the trusted runbook block, #9) and is a checklist for people. Only the first can
be run twice on the same case, so a trial measures the AI investigation; the steps
people follow are measured after publishing.
"""

from __future__ import annotations

import hashlib
import re
import secrets
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping

from ..config import runbook_guidance_budget
from ..models import (
    RunbookDefinition,
    RunbookTrialEligibility,
    RunbookTrialMeta,
    RunbookTrialSettings,
    RunbookTrialSummary,
)
from .runbook_match import (
    OUTCOME_CRITERIA,
    CaseFacts,
    MatchableRunbook,
    MatchResult,
    case_facts_from_case,
    match,
    present_criteria,
    technique_id,
    technique_matches,
)
from .runbook_model import BUILTIN_RUNBOOK_IDS, prompt_chars, validate_runbook

# --------------------------------------------------------------------------- #
# Constants
# --------------------------------------------------------------------------- #
#: The salt of a trial's sample score. A new version string starts a different sample.
TRIAL_SALT = "runbook-trial:v1:"
#: The lowest automatic (and fixed) sample rate. Low enough that a rule with tens of
#: thousands of matching cases a day still spreads the per-trial cap over the day
#: rather than reaching it by mid-morning, which would bias the sample to early cases.
TRIAL_RATE_FLOOR = 0.0005
#: At most one separate investigation per live case, across every trial (the trial
#: whose version ranks first in the as-if-published match wins the case).
MAX_SHADOWS_PER_CASE = 1
#: The in-process queue of separate investigations waiting to run.
SHADOW_QUEUE_MAX = 50
#: Ended trials kept per runbook.
TRIAL_HISTORY_MAX = 20
#: A trial's id and a record's id: a fixed prefix and 12 or 16 hex characters.
TRIAL_ID_PREFIX = "trial-"
RECORD_ID_PREFIX = "rbt-"
TRIAL_ID_RE = re.compile(r"^trial-[0-9a-f]{12}$")
RECORD_ID_RE = re.compile(r"^rbt-[0-9a-f]{16}$")

#: The error code of a refused start (``422``), with the reason code and its sentence.
TRIAL_INELIGIBLE_CODE = "runbook_trial_ineligible"
#: The other stable refusal codes the trial routes answer.
TRIAL_ACTIVE_CODE = "runbook_trial_active"          # 409: draft save/discard during a trial
TRIAL_STATE_CODE = "runbook_trial_state"            # 409: no trial to stop, one already running
TRIAL_LIMIT_CODE = "runbook_trial_limit"            # 409: max_active_trials reached
TRIAL_REASON_REQUIRED_CODE = "runbook_trial_reason_required"  # 422: publish from a weak reading
TRIAL_REQUIRED_CODE = "runbook_trial_required"      # 409: require_trial_before_publish

#: The sentence of each reason a version cannot start a trial. Plain sentence case,
#: never the retired procedure word; the Console shows it before the click.
INELIGIBLE_MESSAGES: dict[str, str] = {
    "runbooks_off": "Runbooks are turned off, so a trial has nothing to measure.",
    "guidance_off": (
        "Investigator guidance is off, so publishing this runbook would not change any "
        "investigation. Turn it on in Settings to run a trial."
    ),
    "trials_off": "Runbook trials are turned off in Settings.",
    "builtin": (
        "Built-in runbooks cannot be trialled directly. Duplicate it to customise, then "
        "trial your copy."
    ),
    "not_in_review": "Only a version that is in review, or a draft, can start a trial.",
    "fallback": (
        "This runbook applies to every case (Applies when: always). The investigator is "
        "never given it, so a trial has nothing to compare."
    ),
    "no_criteria": (
        "This runbook has no Applies when conditions, so it never matches a case on its "
        "own. Add a condition to run a trial."
    ),
    "after_verdict": (
        "This runbook applies after the verdict (it names a verdict or a case status), so "
        "it never guides the investigator and a trial has nothing to compare."
    ),
    "never_matches_before_verdict": (
        "This runbook names techniques or tags but no rule. Those are not known before "
        "the investigation, so it never guides the investigator. Add a rule to run a trial."
    ),
    # Round 21 (R21-RBS SPEC 9.7): the same code under a selection method other than Rules.
    "never_matches_before_verdict:no_rule_no_technique": (
        "This runbook names tags but no rule and no technique. Tags are not known before the "
        "investigation, so with the selection method in force it never guides the investigator. "
        "Add a rule or a technique to run a trial."
    ),
    "never_matches_before_verdict:techniques_off": (
        "This runbook names techniques but no rule. Techniques the source reports are turned off "
        "in Settings, and no detection rule in Detection & Rules declares one of its techniques, so "
        "it never guides the investigator. Add a rule, declare one of its techniques on a detection "
        "rule, or turn source techniques on to run a trial."
    ),
    "invalid": "This version has problems to fix before it can be trialled or published.",
    "over_guidance_limit": (
        "This version's investigator guidance is longer than the limit in Settings, so "
        "the investigator would not be given it. Shorten it, or raise the limit, to run "
        "a trial."
    ),
    # Round 19 (D5, Move back to trial).
    "same_as_live": (
        "This version's text is the live version's, so both investigations would get the "
        "same guidance."
    ),
    "has_working_version": (
        "This runbook has a draft or a version in review. Discard it, or publish it, before "
        "moving the live version back to trial."
    ),
    "trial_running": "A trial is already running on this runbook. Stop it first.",
    "not_published": "Only a published version can be moved back to trial.",
}

# --------------------------------------------------------------------------- #
# Round 19 telemetry and Move back to trial constants
# --------------------------------------------------------------------------- #
#: The tool kinds an arm's tool calls are counted under; any other tool is ``other``.
TRIAL_TOOL_KINDS: tuple[str, ...] = ("es_query", "enrich", "rag_retrieve")
TRIAL_TOOL_OTHER = "other"
#: Lookup steps counted one by one in ``counters.lookup_steps`` (the rest fold into
#: ``other``), models named one by one in ``counters.models`` (the rest under
#: ``other``), and the longest model or role name kept.
TRIAL_LOOKUP_STEPS_MAX = 12
TRIAL_SPEND_NAMES_MAX = 8
TRIAL_SPEND_NAME_MAX_CHARS = 64
#: The trials overview: ended trials of the last 90 days, at most 25 listed, and at
#: most 50 entries kept in the index's ``recent`` hint.
TRIAL_RECENT_DAYS = 90
TRIAL_RECENT_MAX = 25
TRIAL_RECENT_INDEX_MAX = 50
#: The clamps applied when a record is written (so a record keeps its page bound).
TRIAL_COUNT_MAX = 9_999
TRIAL_TOKENS_MAX = 99_999_999
TRIAL_CASE_NUMBER_MAX_CHARS = 48
TRIAL_STATUS_MAX_CHARS = 24
TRIAL_PATH_MAX_CHARS = 32
TRIAL_SEVERITY_MAX_CHARS = 16
TRIAL_SOURCE_ID_MAX_CHARS = 64
TRIAL_ENTITY_KIND_MAX_CHARS = 32
#: The code of a Move back to trial whose trial could not start after the library
#: write (the store cause), and the note of a trial ended because it could not be
#: added to the running trials.
TRIAL_NOT_STARTED_CODE = "runbook_trial_not_started"
TRIAL_NOT_INDEXED_NOTE = (
    "The trial could not be added to the running trials, so it was stopped before it sampled a case."
)
#: The investigator tool kind each Lookup step tool names (``None``: no investigator
#: tool does this; people run it).
LOOKUP_TO_INVESTIGATOR_TOOL: dict[str, str] = {
    "log_search": "es_query", "log_stats": "es_query", "enrich": "enrich",
}


#: Round 20 (LOGS-D25): the v2 investigator's log tools, counted as ``es_query`` ("Log search"),
#: so the Console's tool kinds do not change.
V2_LOG_TOOLS: frozenset[str] = frozenset({
    "opening_read", "investigate_entity", "log_stats", "search_logs", "log_fields", "surrounding_events",
})


def tool_kind(tool_name: Any) -> str:
    """The kind an investigator tool call is counted under (:data:`TRIAL_TOOL_KINDS`,
    else :data:`TRIAL_TOOL_OTHER`). Round 20: the v2 log tools count as ``es_query``."""
    name = str(tool_name or "").strip()
    if name in V2_LOG_TOOLS:
        return "es_query"
    return name if name in TRIAL_TOOL_KINDS else TRIAL_TOOL_OTHER


def clamp_count(value: Any, limit: int = TRIAL_COUNT_MAX) -> int:
    try:
        number = int(value or 0)
    except (TypeError, ValueError):
        return 0
    return max(0, min(int(limit), number))


def clamp_tools(tools: Mapping[str, Any] | None) -> dict[str, int] | None:
    """``tools`` with only the allowed keys (anything else folds into ``other``) and
    every count clamped, or None."""
    if tools is None:
        return None
    out: dict[str, int] = {}
    for name, count in tools.items():
        kind = tool_kind(name)
        out[kind] = clamp_count(out.get(kind, 0) + clamp_count(count))
    return {k: v for k, v in sorted(out.items()) if v > 0}

#: The criteria a case cannot answer before its first investigation and that a runbook
#: without a rule match therefore waits on forever: techniques (the investigator's
#: selection passes none) and tags (a new case has none).
_PENDING_WITHOUT_RULE = ("mitre", "any_tags")


# --------------------------------------------------------------------------- #
# Eligibility
# --------------------------------------------------------------------------- #
def _eligibility(reason: str | None) -> RunbookTrialEligibility:
    if reason is None:
        return RunbookTrialEligibility(eligible=True)
    # A worded variant (``code:variant``) keeps the stable code on the wire.
    code = reason.split(":", 1)[0]
    return RunbookTrialEligibility(eligible=False, reason=code, message=INELIGIBLE_MESSAGES[reason])


def selection_terms(prefs: Any) -> tuple[str, bool, frozenset[str]]:
    """The selection method in force, whether source techniques count, and every technique an
    enabled ``Preferences.rule_catalog`` entry declares (held to the grammar), for trial
    eligibility under a method other than Rules (RBS-D10)."""
    from .runbook_select import context_from_prefs

    context = context_from_prefs(prefs)
    config = getattr(getattr(prefs, "runbooks", None), "selection", None)
    use_source = bool(getattr(config, "use_source_techniques", True))
    declared: set[str] = set()
    for entry in getattr(prefs, "rule_catalog", None) or []:
        if not getattr(entry, "enabled", True):
            continue
        for raw in getattr(entry, "mitre", None) or []:
            technique = technique_id(raw)
            if technique:
                declared.add(technique)
    return context.effective_method, use_source, frozenset(declared)


def pre_verdict_blocker(
    defn: RunbookDefinition,
    *,
    method: str = "rules",
    use_source_techniques: bool = True,
    operator_techniques: frozenset[str] = frozenset(),
) -> str | None:
    """Why ``defn`` can never be the investigator's runbook on a new case, or None.

    Evaluates Applies when against the facts as they stand before the verdict
    (``runbook_match``: a verdict or status criterion always waits; techniques and tags
    wait, and are tolerated only behind a rule match; source types, entity types,
    severity and event counts are known). The fallback is never given to the
    investigator, and a runbook with no condition never matches on its own."""
    aw = defn.applies_when
    if aw.always:
        return "fallback"
    names = present_criteria(aw)
    if not names:
        return "no_criteria"
    if any(name in OUTCOME_CRITERIA for name in names):
        return "after_verdict"
    if method == "rules":
        if not aw.rule_ids and any(name in _PENDING_WITHOUT_RULE for name in names):
            return "never_matches_before_verdict"
        return None
    # Round 21 (RBS-D10): under Weighted score, Similar description and AI picks a version Rules
    # accepts stays trialable (an exact match before the verdict always guides, RBS-D3). A version
    # Rules blocks (no rule, but a technique or tag that waits) guides only through a technique:
    # one the source reports (when that counts) or one an operator declares on a detection rule,
    # equal, its child or of the same family, as the Weighted score's structural factors count it.
    if aw.rule_ids or not any(name in _PENDING_WITHOUT_RULE for name in names):
        return None
    techniques = [t for t in (technique_id(v) for v in (*(aw.mitre or ()), *(defn.mitre or ()))) if t]
    if not techniques:
        return "never_matches_before_verdict:no_rule_no_technique"
    if not use_source_techniques and not any(
            _same_family(t, declared) for t in techniques for declared in operator_techniques):
        return "never_matches_before_verdict:techniques_off"
    return None


def _same_family(runbook_technique: str, declared: str) -> bool:
    """Whether an operator-declared technique counts for ``runbook_technique`` as the Weighted
    score's structural factors count it: equal, the runbook naming its parent, or the same base
    id (``technique_family``). Both must be well-formed technique ids."""
    if technique_matches(runbook_technique, declared):
        return True
    want = technique_id(runbook_technique)
    have = technique_id(declared)
    return bool(want and have and want.split(".")[0] == have.split(".")[0])


def trial_eligibility(
    defn: RunbookDefinition,
    *,
    runbook_id: str,
    version: int,
    origin: str,
    prefs: Any,
    state: str = "in_review",
    content_hash: str | None = None,
    live_hash: str | None = None,
) -> RunbookTrialEligibility:
    """Whether ``version`` of ``runbook_id`` can start a trial, with the reason and the
    sentence when it cannot (checked in this order): runbooks, investigator guidance and
    trials are on; it is an operator version in review or a draft; its text is not the
    live version's (Round 19, D5: ``content_hash`` equal to ``live_hash``, both given);
    it can guide the investigator before the verdict (:func:`pre_verdict_blocker`); it
    passes the same validation a publish requires; and its investigator rendering fits
    the investigator guidance limit in force, read through
    ``config.runbook_guidance_budget`` exactly as the library and the investigator read
    it (a version over it is published for people only, so a trial would compare
    nothing)."""
    cfg = getattr(prefs, "runbooks", None)
    if cfg is not None and not getattr(cfg, "enabled", True):
        return _eligibility("runbooks_off")
    if cfg is not None and not getattr(cfg, "investigator_guidance", True):
        return _eligibility("guidance_off")
    trial_cfg = getattr(cfg, "trial", None) if cfg is not None else None
    if trial_cfg is not None and not getattr(trial_cfg, "enabled", True):
        return _eligibility("trials_off")
    if origin == "builtin" or runbook_id in BUILTIN_RUNBOOK_IDS:
        return _eligibility("builtin")
    if state not in ("in_review", "draft"):
        return _eligibility("not_in_review")
    if content_hash and live_hash and content_hash == live_hash:
        return _eligibility("same_as_live")
    method, use_source, declared = selection_terms(prefs)
    blocker = pre_verdict_blocker(defn, method=method, use_source_techniques=use_source,
                                  operator_techniques=declared)
    if blocker is not None:
        return _eligibility(blocker)
    if validate_runbook(defn, origin="operator", version=version):
        return _eligibility("invalid")
    if prompt_chars(defn, version) > runbook_guidance_budget(prefs):
        return _eligibility("over_guidance_limit")
    return _eligibility(None)


def return_eligibility(
    doc: Any,
    *,
    prefs: Any,
    active_trial: bool,
    meanwhile_hash: str | None,
    origin: str | None = None,
) -> RunbookTrialEligibility:
    """Whether the live version of ``doc`` (a stored runbook) can be moved back to trial
    (Round 19), checked in this order: a built-in never; a live version is needed; no
    draft or version in review may exist; no trial may be running; then the live text
    must pass :func:`trial_eligibility` as the trial version it would become (the next
    version number, because the guidance length and validation render the version
    label), with ``meanwhile_hash`` the text new cases get meanwhile (``same_as_live``
    when it is the same text)."""
    from .runbook_catalog import stored_hash, working_version

    runbook_id = str(getattr(doc, "id", "") or "")
    kind = origin or str(getattr(doc, "origin", "operator") or "operator")
    if kind == "builtin" or runbook_id in BUILTIN_RUNBOOK_IDS:
        return _eligibility("builtin")
    live = getattr(doc, "live", None)
    if live is None:
        return _eligibility("not_published")
    if working_version(doc) is not None:
        return _eligibility("has_working_version")
    if active_trial:
        return _eligibility("trial_running")
    return trial_eligibility(
        live.definition, runbook_id=runbook_id, version=int(doc.next_version_number()), origin=kind,
        prefs=prefs, state="in_review", content_hash=stored_hash(live), live_hash=meanwhile_hash,
    )


# --------------------------------------------------------------------------- #
# The as-if-published catalog and the population
# --------------------------------------------------------------------------- #
def trial_matchable(
    runbook_id: str, version: int, defn: RunbookDefinition, *, started_at: str, origin: str = "operator",
) -> MatchableRunbook:
    """The trial version as a matchable entry, as if published when the trial started
    (the newest-published tie rule then treats it as a fresh publish)."""
    return MatchableRunbook(
        id=runbook_id, version=int(version), definition=defn,
        origin="imported" if origin == "imported" else "operator", published_at=started_at or None,
    )


def as_published_catalog(
    catalog: Iterable[MatchableRunbook],
    trial_entry: MatchableRunbook,
    *,
    replaces: str | None = None,
) -> tuple[MatchableRunbook, ...]:
    """The catalog the trial version is matched in: ``catalog`` (the live matchable
    catalog) with the runbook's live version replaced by ``trial_entry`` (or the entry
    added when it has no live version) and the built-in it ``replaces`` removed, exactly
    as publishing would leave it. Built-ins first, then operator runbooks, each by id
    (``matchable_catalog``'s order)."""
    out = [
        item for item in catalog
        if item.id != trial_entry.id and not (replaces and item.id == replaces)
    ]
    out.append(trial_entry)
    builtins = sorted((i for i in out if i.origin == "builtin"), key=lambda r: r.id)
    operators = sorted((i for i in out if i.origin != "builtin"), key=lambda r: r.id)
    return tuple(builtins + operators)


@dataclass(frozen=True)
class PopulationMatch:
    """Whether a case is in a trial's population: the trial version would be the
    investigator's runbook (tier 1 or higher) if it were published."""

    in_population: bool
    tier: int | None
    result: MatchResult


def population_match(
    facts: CaseFacts,
    catalog_as_published: Iterable[MatchableRunbook],
    *,
    runbook_id: str,
    version: int,
    fallback: bool = True,
    selection: Any = None,
    inputs: Any = None,
) -> PopulationMatch:
    """Match ``facts`` (the facts the live selection used, before the verdict) in the
    as-if-published catalog. In the population when the winner is the trial version and
    its tier is 1 or higher (the fallback, tier 0, is never given to the investigator).
    This is exactly the runbook's own Applies when, as the matcher resolves it.

    Round 21 (R21-RBS 5.8): with ``selection`` (an ``engine.runbook_select.SelectionContext``)
    naming a method other than Rules, the method's code path chooses on ``inputs`` (a
    ``SelectionInput``; ``facts`` alone when not given): in the population when it picks the
    trial version with the posture ``guides_agent``. Under AI picks a close call without an
    exact match is never in the population (its code path does not guide)."""
    catalog = tuple(catalog_as_published)
    result = match(facts, catalog, fallback=fallback)
    method = getattr(selection, "effective_method", "rules") if selection is not None else "rules"
    if method == "rules":
        winner, explanation = result.winner, result.explanation
        tier = explanation.tier if explanation is not None else None
        ok = (
            winner is not None and winner.id == runbook_id and int(winner.version) == int(version)
            and tier is not None and tier >= 1
        )
        return PopulationMatch(in_population=ok, tier=tier, result=result)
    from dataclasses import replace as _replace

    from .runbook_select import SelectionInput, select

    given = inputs if inputs is not None else SelectionInput(facts=facts)
    chosen = select(given, catalog, _replace(selection, fallback=fallback))
    winner = chosen.winner
    tier = chosen.tier
    ok = (
        winner is not None and winner.id == runbook_id and int(winner.version) == int(version)
        and chosen.posture == "guides_agent" and tier is not None and tier >= 1
    )
    return PopulationMatch(in_population=ok, tier=tier, result=result)


def pre_verdict_facts_from_case(
    case: Any,
    *,
    prefs: Any = None,
    source_types: Mapping[str, str] | None = None,
) -> CaseFacts:
    """A stored case's facts as they stood before its first verdict: the verdict, the
    status, the tags and the techniques are pending again. The Start trial preview reads
    these, so it counts the cases the trial would have sampled, not the ones that match
    once the outcome is known."""
    facts = case_facts_from_case(case, prefs=prefs, source_types=source_types)
    return replace(facts, verdict=None, status=None, tags=None, mitre=None)


@dataclass(frozen=True)
class TrialPreview:
    """How many of the ``considered`` recent cases would have been in the trial's
    population, and the rough daily figure. ``at_least`` is true when the read was
    capped, so the counts are lower bounds."""

    considered: int
    matched: int
    days: int
    per_day: float
    at_least: bool
    #: Round 19: each matched case's normal investigation cost (``Case.token_cost``),
    #: for the Start trial and Move back to trial estimates.
    matched_costs: tuple[float, ...] = ()


def trial_preview(
    cases: Iterable[Any],
    catalog_as_published: Iterable[MatchableRunbook],
    *,
    runbook_id: str,
    version: int,
    days: int,
    capped: bool,
    fallback: bool = True,
    prefs: Any = None,
    source_types: Mapping[str, str] | None = None,
) -> TrialPreview:
    """The Start trial population preview over recent ``cases`` (the caller reads a
    bounded window and says whether it was ``capped``). Event activity, open or closed while
    it was, is left out (Round 19): it is never investigated, so a trial never samples it,
    and its cost of nothing would pull the median down."""
    from .events_routing import closed_as_event_activity, is_event_activity
    from .runbook_select import context_from_prefs, selection_input_from_case

    catalog = tuple(catalog_as_published)
    considered = matched = 0
    costs: list[float] = []
    # Round 21 (R21-RBS 5.8): the method in force; under one other than Rules the stored
    # case's recorded selection facts feed it, as they stood before the verdict.
    context = context_from_prefs(prefs) if prefs is not None else None
    by_method = context is not None and context.effective_method != "rules"
    for case in cases:
        if is_event_activity(case) or closed_as_event_activity(case):
            continue
        considered += 1
        facts = pre_verdict_facts_from_case(case, prefs=prefs, source_types=source_types)
        inputs = (selection_input_from_case(case, prefs, pre_verdict=True, source_types=source_types)
                  if by_method else None)
        if population_match(facts, catalog, runbook_id=runbook_id, version=version, fallback=fallback,
                            selection=context if by_method else None, inputs=inputs).in_population:
            matched += 1
            try:
                costs.append(float(getattr(case, "token_cost", 0.0) or 0.0))
            except (TypeError, ValueError):
                costs.append(0.0)
    span = max(1, int(days))
    return TrialPreview(
        considered=considered, matched=matched, days=span,
        per_day=round(matched / span, 1), at_least=bool(capped), matched_costs=tuple(costs),
    )


def trial_estimates(*, per_day: float, max_cases_per_day: int, target_pairs: int, min_days: int,
                    matched_costs: Iterable[float]) -> tuple[float, int | None, float | None, float | None]:
    """The Start trial estimates (SPEC 5.1): paired cases a day at today's pace and the
    daily cap (``min(per_day, max_cases_per_day)``), the days to the target (at least
    the minimum; ``None`` with no case a day), the median normal investigation cost of
    the matched cases and the target's cost at that rate (``None`` without a case)."""
    import math
    import statistics

    per_paired = round(min(float(per_day), float(max_cases_per_day)), 4)
    days = None
    if per_paired > 0:
        days = max(int(min_days), int(math.ceil(int(target_pairs) / per_paired)))
    costs = [float(c) for c in matched_costs]
    median = round(statistics.median(costs), 6) if costs else None
    cost = round(median * int(target_pairs), 6) if median is not None else None
    return per_paired, days, median, cost


# --------------------------------------------------------------------------- #
# Sampling
# --------------------------------------------------------------------------- #
def trial_score(trial_id: str, case_id: str) -> float:
    """The deterministic sample score of ``case_id`` in ``trial_id``: the first 8 bytes
    of ``sha256(TRIAL_SALT + trial_id + ":" + case_id)`` over 2**64. The case id is
    minted by the server, so an alert cannot steer the sample."""
    digest = hashlib.sha256(f"{TRIAL_SALT}{trial_id}:{case_id}".encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big") / float(2 ** 64)


def auto_rate(cap: int, matched_yesterday: int | None) -> float:
    """The automatic sample rate: the per-trial daily cap over yesterday's matched
    cases, within :data:`TRIAL_RATE_FLOOR` to 1. The first day (no yesterday) uses 1."""
    if matched_yesterday is None:
        return 1.0
    rate = int(cap) / max(1, int(matched_yesterday))
    return max(TRIAL_RATE_FLOOR, min(1.0, rate))


def sample_rate_for(settings: RunbookTrialSettings, matched_yesterday: int | None) -> float:
    """The day's rate: the trial's fixed ``sample_rate`` when it has one, else
    :func:`auto_rate` aimed at its ``max_cases_per_day``."""
    if settings.sample_rate is not None:
        return max(TRIAL_RATE_FLOOR, min(1.0, float(settings.sample_rate)))
    return auto_rate(settings.max_cases_per_day, matched_yesterday)


def is_first_investigation(existing: Any) -> bool:
    """True when a live run investigates a case for the first time, so both arms start
    from the same empty case state: no stored case yet, or a stored candidate that has
    no verdict and no decision on record. An event-feed detection, a drained deferred
    candidate and a below-floor candidate are first investigations of a case that
    already exists; a re-investigation of a decided case is not."""
    if existing is None:
        return True
    if getattr(existing, "verdict", None) is not None:
        return False
    for entry in getattr(existing, "history", None) or []:
        if isinstance(entry, Mapping) and entry.get("event") == "decision":
            return False
    return True


#: The ``consultation_path`` the procedure provenance records when the router's benign
#: shortcut ended the run: no runbook was consulted, so a trial version cannot change
#: the outcome and the pair is identical by construction.
ROUTER_SHORTCUT_PATH = "router_benign_shortcut"


def identical_by_construction(consultation_path: str | None) -> bool:
    """True when the live run never consulted a runbook because the router took its
    benign shortcut: the pair is recorded at $0 with no separate investigation and is
    shown apart from the test."""
    return str(consultation_path or "") == ROUTER_SHORTCUT_PATH


@dataclass(frozen=True)
class SampleDecision:
    """Whether a live run joins a trial's sample, the reason, the score and the rate."""

    sampled: bool
    reason: str
    score: float
    rate: float


def sample_decision(
    *,
    trial: RunbookTrialMeta,
    case_id: str,
    now: datetime,
    trials_enabled: bool,
    first_investigation: bool,
    live_eligible: bool,
    in_population: bool,
    already_recorded: bool,
    other_trial_won: bool,
    records_full: bool,
    rate: float,
    trial_today: int,
    global_today: int,
    global_cap: int,
    spend_block: str | None,
    queue_full: bool,
) -> SampleDecision:
    """Decide (pure) whether a live run is sampled into ``trial``. The reasons, checked
    in this order: ``not_in_population``, ``trials_off``, ``not_collecting``,
    ``max_days``, ``record_bound``, ``reinvestigation``, ``ineligible_live``,
    ``already_recorded``, ``another_trial``, ``above_rate``, ``cap_trial``,
    ``cap_global``, then the spend block (``spend_cap`` or ``headroom``) and
    ``queue_full``; ``sampled`` when every rule allows it. The caller counts a skip under
    its reason (no audit row, no record)."""
    score = trial_score(trial.trial_id, case_id)

    def out(sampled: bool, reason: str) -> SampleDecision:
        return SampleDecision(sampled=sampled, reason=reason, score=score, rate=rate)

    if not in_population:
        return out(False, "not_in_population")
    if not trials_enabled:
        return out(False, "trials_off")
    if trial.phase != "collecting":
        return out(False, "not_collecting")
    if days_running(trial, now) >= int(trial.settings.max_days):
        return out(False, "max_days")
    if records_full:
        return out(False, "record_bound")
    if not first_investigation:
        return out(False, "reinvestigation")
    if not live_eligible:
        return out(False, "ineligible_live")
    if already_recorded:
        return out(False, "already_recorded")
    if other_trial_won:
        return out(False, "another_trial")
    if score >= rate:
        return out(False, "above_rate")
    if trial_today >= int(trial.settings.max_cases_per_day):
        return out(False, "cap_trial")
    if global_today >= int(global_cap):
        return out(False, "cap_global")
    if spend_block:
        return out(False, spend_block)
    if queue_full:
        return out(False, "queue_full")
    return out(True, "sampled")


# --------------------------------------------------------------------------- #
# Spend
# --------------------------------------------------------------------------- #
def spend_block(
    *,
    trial_spent_today: float,
    day_spent: float,
    month_spent: float,
    estimate: float,
    budget: Any,
    daily_spend_usd: float,
    budget_headroom: float,
) -> str | None:
    """Why a separate investigation may not start, or None (pure).

    * ``spend_cap``: the trials' own spend today (the UTC day of the budget's ledger
      bucket, ``BudgetGate.surface_spend_today("runbook_trial")``) plus ``estimate``
      would pass ``daily_spend_usd``.
    * ``headroom``: with the budget on, the day's AI spend (``BudgetGate`` daily, chat
      excluded as the budget excludes it) plus ``estimate`` would reach
      ``budget_headroom`` of ``budget.daily_usd``, or the 30-day spend plus ``estimate``
      that share of ``budget.monthly_usd`` (the call about to start counts, as the
      tenant gate counts it). Live investigations keep the rest. With the budget off or
      no ceiling set, the headroom rule has nothing to measure against and the trial cap
      alone binds.

    The tenant budget gate itself still runs on every call of the separate
    investigation (trial spend is inside the daily budget, never exempt)."""
    extra = max(0.0, float(estimate))
    if float(trial_spent_today) + extra > float(daily_spend_usd):
        return "spend_cap"
    if budget is None or not getattr(budget, "enabled", False):
        return None
    share = float(budget_headroom)
    for spent, cap in (
        (day_spent, getattr(budget, "daily_usd", None)),
        (month_spent, getattr(budget, "monthly_usd", None)),
    ):
        try:
            ceiling = float(cap) if cap is not None else None
        except (TypeError, ValueError):
            ceiling = None
        if ceiling is not None and ceiling > 0 and float(spent) + extra >= share * ceiling:
            return "headroom"
    return None


# --------------------------------------------------------------------------- #
# Lifecycle
# --------------------------------------------------------------------------- #
def _parse(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def days_running(trial: RunbookTrialMeta, now: datetime) -> int:
    """Whole days from the trial's start to ``now`` (or to its end)."""
    start = _parse(trial.started_at)
    if start is None:
        return 0
    end = _parse(trial.ended_at) or now
    return max(0, int((end - start).total_seconds() // 86_400))


def new_trial_id() -> str:
    return f"{TRIAL_ID_PREFIX}{secrets.token_hex(6)}"


def new_record_id() -> str:
    return f"{RECORD_ID_PREFIX}{secrets.token_hex(8)}"


def is_active(trial: RunbookTrialMeta | None) -> bool:
    """A trial that has not ended (collecting or complete)."""
    return trial is not None and trial.phase != "ended"


def ended(trial: RunbookTrialMeta, *, reason: str, by: str | None, at: str, note: str | None = None) -> RunbookTrialMeta:
    """``trial`` ended with ``reason`` (a copy; the caller stores it in the history)."""
    return trial.model_copy(update={
        "phase": "ended", "end_reason": reason, "ended_by": by, "ended_at": at,
        "end_note": (note or None),
    })


def selection_changed_note(old: str | None, new: str | None) -> str:
    """The ``end_note`` of a trial a selection method change ended (SPEC 9.7)."""
    from .runbook_select import METHOD_LABELS

    return (f"The runbook selection method changed from {METHOD_LABELS.get(str(old), str(old or 'unknown'))} "
            f"to {METHOD_LABELS.get(str(new), str(new))}.")


def ended_by_selection(trial: RunbookTrialMeta, *, new_method: str, by: str | None, at: str) -> RunbookTrialMeta:
    """``trial`` ended because the selection method changed (RBS-D9): ``end_reason``
    ``stopped`` (a value every build reads, for rollback), ``ended_because``
    ``selection_changed`` and the sentence as ``end_note``."""
    out = ended(trial, reason="stopped", by=by, at=at,
                note=selection_changed_note(trial.selection_method, new_method))
    return out.model_copy(update={"ended_because": "selection_changed"})


def end_on_read(
    trial: RunbookTrialMeta | None,
    *,
    in_review_version: int | None,
    in_review_hash: str | None,
    live_version: int | None,
    live_hash: str | None,
    at: str,
    selection_method: str | None = None,
) -> RunbookTrialMeta | None:
    """The self-healing end: an active trial whose version is no longer in review with
    the pinned content hash ends on read. When the trialled text is now the live
    version (a publish that wrote the library but did not end the trial) it reads
    ``published``; otherwise ``version_changed`` (an edit, a send back, a discard or an
    older build changed the version). Returns the ended copy, or None when nothing
    changed."""
    if not is_active(trial):
        return None
    assert trial is not None
    if in_review_version == trial.version and (in_review_hash or "") == trial.content_hash:
        # Round 21 (RBS-D9): the backstop for an eager end that failed. A runbook trial whose
        # recorded method is known and is not the method in force ends here (no audit row,
        # reading or notice, as ``version_changed``); an unknown method never ends on read.
        if (selection_method is not None and trial.subject == "runbook"
                and trial.selection_method is not None and trial.selection_method != selection_method):
            return ended_by_selection(trial, new_method=selection_method, by=None, at=at)
        return None
    if live_version == trial.version and (live_hash or "") == trial.content_hash:
        return ended(trial, reason="published", by=None, at=at)
    return ended(trial, reason="version_changed", by=None, at=at)


def phase_now(trial: RunbookTrialMeta, *, now: datetime, records_full: bool) -> str:
    """``complete`` once sampling stops (``max_days`` reached or the record bound
    reached); the phase as stored otherwise. Reaching ``target_pairs`` only switches the
    reading to its final threshold, never stops sampling."""
    if trial.phase != "collecting":
        return trial.phase
    if records_full or days_running(trial, now) >= int(trial.settings.max_days):
        return "complete"
    return "collecting"


def settings_snapshot(config: Any, *, target_pairs: int | None = None, min_days: int | None = None) -> RunbookTrialSettings:
    """The settings a new trial snapshots from ``runbooks.trial`` and the start body."""
    return RunbookTrialSettings(
        target_pairs=int(target_pairs if target_pairs is not None else getattr(config, "target_pairs_default", 100)),
        min_days=int(min_days if min_days is not None else getattr(config, "min_days_default", 14)),
        max_days=int(getattr(config, "max_days", 90)),
        sample_rate=getattr(config, "sample_rate", None),
        max_cases_per_day=int(getattr(config, "max_cases_per_trial_per_day", 20)),
        lookup_dry_run=bool(getattr(config, "lookup_dry_run", True)),
        disagreement_review=bool(getattr(config, "disagreement_review", True)),
    )


# --------------------------------------------------------------------------- #
# What a viewer sees
# --------------------------------------------------------------------------- #
def summary_of(trial: RunbookTrialMeta) -> RunbookTrialSummary:
    """The trial chip of a library row and the editor header."""
    return RunbookTrialSummary(
        trial_id=trial.trial_id, version=trial.version, phase=trial.phase,
        started_at=trial.started_at or None, started_by=trial.started_by or None,
        paired=int(trial.last_paired), reading=trial.last_reading,
        target_pairs=int(trial.settings.target_pairs), min_days=int(trial.settings.min_days),
        origin=trial.origin, reading_at=trial.reading_at, subject=trial.subject,
    )


def visible_trial(
    summary: RunbookTrialSummary | None,
    *,
    can_see_unpublished: bool,
    has_public_version: bool,
    can_read_cases: bool,
) -> RunbookTrialSummary | None:
    """What a viewer may see of a trial chip. A viewer without ``runbooks:manage`` or
    ``runbooks:publish`` sees it only on a runbook with a live or retired version (a
    never-published runbook's row would show its in-review title and summary, so it
    stays hidden and its trial routes answer 404). A viewer without ``cases:read`` gets
    the version and the phase only."""
    if summary is None:
        return None
    if not can_see_unpublished and not has_public_version:
        return None
    if not can_read_cases:
        return RunbookTrialSummary(version=summary.version, phase=summary.phase)
    return summary


def trial_routes_visible(*, can_see_unpublished: bool, has_public_version: bool) -> bool:
    """Whether the trial view and its records exist for this viewer (else 404)."""
    return bool(can_see_unpublished or has_public_version)


def incumbent_kind(incumbent: Mapping[str, Any] | Any | None, *, runbook_id: str) -> str:
    """Which guidance the normal investigation had: ``none`` (no runbook, or one that was
    not given to the investigator), ``earlier_version`` (the same runbook's live
    version) or ``other_runbook``."""
    if incumbent is None:
        return "none"
    get = incumbent.get if isinstance(incumbent, Mapping) else (lambda k, d=None: getattr(incumbent, k, d))
    rid = str(get("runbook_id", "") or "")
    status = str(get("status", "") or "")
    if not rid or (status and status != "matched"):
        return "none"
    return "earlier_version" if rid == runbook_id else "other_runbook"


# --------------------------------------------------------------------------- #
# Audit row shapes (the separate investigation writes them; #2, #9)
# --------------------------------------------------------------------------- #
def trial_shadow_summary(*, record_id: str, outcome: str, calls: int, tokens: int, cost_usd: float) -> str:
    """The ``result_summary`` of a ``runbook.trial_shadow_run`` row: ids, codes and
    counts, and the spend in the ``cost=`` form ``api/cost_text.withhold_row_cost_text``
    withholds on every read path for a viewer without ``cost:view``. Never a verdict:
    the audit log cannot leak the separate investigation's outcome around the
    blinding."""
    return (
        f"runbook trial shadow record={record_id} outcome={outcome} "
        f"calls={int(calls)} tokens={int(tokens)} cost={float(cost_usd):.6f}"
    )


def trial_shadow_fields(*, trial_id: str, version: int, record_id: str, case_ref: str, outcome: str,
                        reason: str | None) -> dict[str, Any]:
    """The ``tool_input`` of a ``runbook.trial_shadow_run`` row: no cost (it is in the
    summary text) and no verdict."""
    return {
        "trial_id": trial_id, "version": int(version), "record_id": record_id,
        "case_ref": case_ref, "outcome": outcome, "reason": reason,
    }


def query_fingerprint(query: Any) -> str:
    """A short hash of a log query, so a ``runbook.trial_shadow_step`` row records which
    query ran without copying attacker-influenceable text into the audit log (#9)."""
    text = query if isinstance(query, str) else repr(query)
    return hashlib.sha256(text.encode("utf-8", "replace")).hexdigest()[:16]


def trial_step_fields(*, record_id: str, tool: str, query: Any, status: str, rows: int | None) -> dict[str, Any]:
    """The ``tool_input`` of a ``runbook.trial_shadow_step`` row: one durable line per
    tool step of a separate investigation (the tool, a hash of its query, the status
    and the row count), keyed by the record id, never on the live case."""
    return {
        "record_id": record_id, "tool": str(tool)[:64], "query_sha": query_fingerprint(query),
        "status": str(status)[:32], "rows": int(rows) if isinstance(rows, int) else None,
    }


__all__ = [
    "INELIGIBLE_MESSAGES", "LOOKUP_TO_INVESTIGATOR_TOOL", "MAX_SHADOWS_PER_CASE", "RECORD_ID_PREFIX",
    "ROUTER_SHORTCUT_PATH", "TRIAL_COUNT_MAX", "TRIAL_NOT_INDEXED_NOTE", "TRIAL_NOT_STARTED_CODE",
    "TRIAL_RECENT_DAYS", "TRIAL_RECENT_INDEX_MAX", "TRIAL_RECENT_MAX", "TRIAL_TOKENS_MAX", "TRIAL_TOOL_KINDS",
    "TRIAL_TOOL_OTHER", "clamp_count", "clamp_tools", "return_eligibility", "tool_kind",
    "SHADOW_QUEUE_MAX", "TRIAL_ACTIVE_CODE", "TRIAL_HISTORY_MAX", "TRIAL_ID_PREFIX",
    "TRIAL_INELIGIBLE_CODE", "TRIAL_LIMIT_CODE", "TRIAL_RATE_FLOOR", "TRIAL_REASON_REQUIRED_CODE",
    "TRIAL_REQUIRED_CODE", "TRIAL_SALT", "TRIAL_STATE_CODE", "PopulationMatch", "SampleDecision",
    "TrialPreview", "as_published_catalog", "auto_rate", "days_running", "end_on_read", "ended",
    "identical_by_construction", "incumbent_kind", "is_active", "is_first_investigation",
    "new_record_id", "new_trial_id", "phase_now", "population_match", "pre_verdict_blocker",
    "pre_verdict_facts_from_case", "query_fingerprint", "sample_decision", "sample_rate_for",
    "settings_snapshot", "spend_block", "summary_of", "trial_eligibility", "trial_matchable",
    "trial_estimates", "trial_preview", "trial_routes_visible", "trial_score", "trial_shadow_fields",
    "trial_shadow_summary", "trial_step_fields", "visible_trial",
]

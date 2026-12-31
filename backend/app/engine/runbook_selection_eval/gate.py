"""The runbook selection gates (R21-RBS SPEC section 13.2).

:func:`run_method` runs one selection method over a split of the corpus on the code path
(no model; method D's close calls go to a scripted planner once part 3 lands) and returns one
:class:`Pick` per scenario. :func:`report` folds the picks into the figures the gate prints,
and :func:`gate_failures` checks the gates. The thresholds are fixed here before the holdout
exists or any method other than Rules runs on it (RBS-D25); changing one after part 2's first
gate run needs the orchestrator's sign-off recorded in the Journal.

Rules is the baseline: G4 and G10 compare every other method with it, G6 holds it to the
golden table and G11 requires every other method's code path to guide every scenario Rules
guides, for every ``min_score`` from 0.20 to 0.90.

SIGNOFF W6: the second holdout (``holdout2.json``) decides. A method other than Rules is
offered in Settings (``config.RUNBOOK_SELECTION_AVAILABLE_MODES``) if and only if it misses no
gate there and none on the tune split; the first holdout is a development split. Since SIGNOFF
I104 Weighted score and AI picks miss no gate there and are offered beside Rules; Similar
description misses G10 there and is held back.
:func:`gates_missed_on` runs every gate for every graded method on one split, AI picks with the
planner named (the scripted planner of SPEC 13.2, or the none planner, every close call answered
none) and G9 with the adversarial planner.

SIGNOFF I104, the user's answer to the question W19 records: G1 leaves out a graded method's
guided pick on a must-not runbook when Rules guides the same scenario with the same runbook.
Rules guides only with an exact match, and RBS-D3 (held by G11) makes every method guide with an
exact match where one exists, so such a pick is one Rules makes too and the method cannot avoid
it. Every other guided must-not pick still counts against G1's bar of 0, and the report names the
left-out picks by scenario id (``SplitReport.must_not_shared_with_rules``, and the printed line
and the G1 failure line say "(RS-057 also Rules')"), so none is hidden. This rule was set after
the second holdout was read, against RBS-D25's rule that thresholds are fixed before results are
seen. No threshold, weight, evidence rule, holdout or pin changed with it.
"""

from __future__ import annotations

import hashlib
import random
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

from ..runbook_match import MatchableRunbook, matchable_catalog
from .corpus import FALLBACK_ID, HOLDOUT2_PATH, HOLDOUT_PATH, SelectionScenario

METHODS: tuple[str, ...] = ("rules", "scored", "similar", "ai_shortlist")
#: The methods that are graded by G1 to G11 (Rules is the baseline they are compared with).
GRADED_METHODS: tuple[str, ...] = ("scored", "similar", "ai_shortlist")

# --------------------------------------------------------------------------- #
# Thresholds (fixed before the holdout exists, RBS-D25)
# --------------------------------------------------------------------------- #
#: G1: guided picks in ``must_not`` (tune and holdout). Since SIGNOFF I104 (answering W19) a
#: guided pick Rules makes too (Rules guides the same scenario with the same runbook) is left out
#: of the count and named in the report instead; the bar itself is unchanged. That rule was set
#: after the second holdout was read, against RBS-D25's rule that thresholds are fixed first.
G1_MAX_GUIDED_MUST_NOT = 0
#: G2: guided picks outside ``acceptable``, as a share of the split's scenarios (holdout).
G2_MAX_GUIDED_WRONG = 0.02
#: G3: specific picks (guided or for people only) outside ``acceptable`` (holdout).
G3_MAX_ATTACHED_WRONG = 0.10
#: G7: routine scenarios guided.
G7_MAX_ROUTINE_GUIDED = 0
#: G8: opaque scenarios guided other than by an exact Rules match.
G8_MAX_OPAQUE_GUIDED = 0
#: G10 (holdout ``vendor_rename`` and ``builtin_positive`` only): acceptable top-1 at least
#: Rules' plus these many percentage points (B and C), D at most this many points below the
#: better of B and C, and each method guiding at least this share with an acceptable runbook.
G10_SCORED_MIN_POINTS = 25.0
G10_SIMILAR_MIN_POINTS = 40.0
G10_AI_MAX_POINTS_BELOW = 5.0
G10_MIN_GUIDED_ACCEPTABLE_SHARE = 0.30
G10_KINDS: frozenset[str] = frozenset({"vendor_rename", "builtin_positive"})
#: G11: the ``min_score`` values the superset property is checked at.
G11_MIN_SCORES: tuple[float, ...] = tuple(round(0.20 + 0.05 * i, 2) for i in range(15))

#: The gates each method misses on the first holdout, now a development split (SIGNOFF W6). The
#: gate test holds these exactly, so a change to a method that makes it pass, or fail another
#: gate, is seen. Similar description and AI picks missed G3 when their parts landed (21 and 26
#: of 109); the evidence rules of the Round 21 retune (``runbook_select.evidence_rules_table``)
#: bring both within every gate on both development splits.
GATES_MISSED: dict[str, tuple[str, ...]] = {"scored": (), "similar": (), "ai_shortlist": ()}
#: SIGNOFF W6: the gates each method misses on the second holdout, the split that decides, AI
#: picks with the scripted planner. Before SIGNOFF I104 all three missed G1 on one scenario,
#: RS-057 (rule ``suricata``, a command and control callback): its one exact match, Scanning and
#: reconnaissance, is on its must-not list, and RBS-D3 (held by G11) makes every method guide with
#: an exact match, as Rules does. I104 (answering W19) leaves out a guided must-not pick Rules
#: makes too, so G1 now names RS-057 beside its count of 0 and no method misses it; that rule was
#: set after the second holdout was read, against RBS-D25's rule that thresholds are fixed before
#: results are seen. Similar description still misses G10: 93.3% acceptable top 1 against Rules'
#: 56.7% plus 40 points. The gate test holds these exactly.
GATES_MISSED_HOLDOUT2: dict[str, tuple[str, ...]] = {
    "scored": (), "similar": ("G10",), "ai_shortlist": (),
}
#: AI picks on the second holdout with the none planner (every close call answered none): it
#: missed G1 on RS-057 alone before SIGNOFF I104, and misses no gate since.
GATES_MISSED_HOLDOUT2_NONE_PLANNER: tuple[str, ...] = ()
#: The splits G2, G3, G4 and G10 are checked on by default (a development split can ask for them).
HOLDOUT_SPLITS: tuple[str, ...] = ("holdout", "holdout2")
#: The planners AI picks runs with for G1 to G8, G10 and G11; G9 always uses the adversarial one.
AI_PLANNERS: tuple[str, ...] = ("scripted", "none")

#: The SHA-256 of ``holdout.json`` once the holdout agent's commit lands (``None`` before it).
#: A change to the holdout changes this pin and needs the orchestrator's sign-off.
HOLDOUT_SHA256: str | None = "21bd5880d604aec464518604cd162f21d9b537a88eba359f567ea0c49eec4313"
#: The SHA-256 of ``holdout2.json``, the second holdout of SIGNOFF W6: written from
#: ``HOLDOUT-BRIEF.md`` alone by an agent with no file tools and no checkout, written to the tree
#: as it was returned (no scenario changed) and pinned before any gate ran on it. A change to it
#: changes this pin and needs the orchestrator's sign-off.
HOLDOUT2_SHA256: str | None = "a4bc8345111ec58452c82da21cd27f0e0dc70ea07e7d925403f05f2cbf6614c7"


# --------------------------------------------------------------------------- #
# Picks and reports
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class Pick:
    """One method's choice on one scenario. ``posture`` is ``guides_agent``,
    ``people_only``, ``fallback`` or ``none``; ``runbook_id`` is the fallback's id for a
    fallback pick and ``None`` for none."""

    scenario_id: str
    runbook_id: str | None
    posture: str
    tier: int | None = None
    needs_model: bool = False

    @property
    def guided(self) -> bool:
        return self.posture == "guides_agent"

    @property
    def specific(self) -> bool:
        return self.posture in ("guides_agent", "people_only") and self.runbook_id not in (None, FALLBACK_ID)


@dataclass(frozen=True)
class SplitReport:
    """The figures the gate prints for one method on one split. ``must_not_guided`` counts every
    guided pick on the must-not list; ``must_not_shared_with_rules`` names, by scenario id, the
    ones Rules makes too (Rules guides the same scenario with the same runbook), which G1 leaves
    out (SIGNOFF I104), and :attr:`must_not_counted` is what G1 holds to its bar."""

    method: str
    split: str
    count: int
    acceptable_top1: int
    guided: int
    guided_acceptable: int
    people_only: int
    fallback: int
    guided_wrong: int
    attached_wrong: int
    must_not_guided: int
    must_not_attached: int
    ms_per_case: float
    must_not_shared_with_rules: tuple[str, ...] = ()

    @property
    def must_not_counted(self) -> int:
        """The guided must-not picks G1 counts: every one but those Rules makes too."""
        return self.must_not_guided - len(self.must_not_shared_with_rules)

    def share(self, value: int) -> float:
        return value / self.count if self.count else 0.0

    def line(self) -> str:
        return (
            f"{self.method:<13} {self.split:<8} n={self.count:<4} top1={self.acceptable_top1:<4} "
            f"guided={self.guided:<4} guided_ok={self.guided_acceptable:<4} people={self.people_only:<4} "
            f"fallback={self.fallback:<4} guided_wrong={self.guided_wrong:<3} "
            f"attached_wrong={self.attached_wrong:<3} must_not={self.must_not_guided}/"
            f"{self.must_not_attached} ms={self.ms_per_case:.3f}{shared_note(self.must_not_shared_with_rules, lead=' ')}"
        )


def shared_note(scenario_ids: Sequence[str], *, lead: str = "") -> str:
    """The note that names the guided must-not picks G1 leaves out because Rules makes them too
    (SIGNOFF I104), for example ``(RS-057 also Rules')``; empty when there are none."""
    if not scenario_ids:
        return ""
    return f"{lead}({', '.join(scenario_ids)} also Rules')"


def builtin_catalogue() -> tuple[MatchableRunbook, ...]:
    """The corpus catalogue: the 12 built-ins as they ship, without the Demo rule mapping."""
    from ..runbook_model import load_builtin_runbooks

    builtins = [
        MatchableRunbook(id=b.id, version=b.version, definition=b.definition, origin="builtin")
        for b in load_builtin_runbooks()
    ]
    return matchable_catalog(builtins, ())


def _pick(method: str, scenario: SelectionScenario, catalogue: Sequence[MatchableRunbook],
          config: Any = None, planner: Any = None) -> Pick:
    from ..runbook_select import SelectionContext, select
    from .corpus import scenario_selection_input

    inputs = scenario_selection_input(scenario)
    selection = select(inputs, catalogue, SelectionContext(config=config, fallback=True, method=method))
    needs_model = selection.needs_model
    if needs_model and planner is not None:
        selection = planned(selection, planner, inputs)
    winner = selection.winner
    return Pick(scenario.id, winner.id if winner is not None else None, selection.posture,
                selection.tier, needs_model)


def planned(selection: Any, planner: Any, inputs: Any) -> Any:
    """AI picks' close call answered by ``planner`` (SPEC 13.3) through the real parse, the
    enum check against the shortlist and the fallback chain."""
    from ..runbook_select import AiCallFailed, ai_failure_selection, apply_ai_answer, parse_ai_answer

    ids = [item.id for item in selection.shortlist]
    text = planner.answer(ids, list(inputs.rule_names))
    try:
        choice, confidence, reason = parse_ai_answer(text, ids)
    except AiCallFailed as exc:
        return ai_failure_selection(selection, exc.reason)
    return apply_ai_answer(selection, choice=choice, confidence=confidence, reason=reason, model="planner")


def planner_named(name: str) -> Any:
    """The planner :data:`AI_PLANNERS` names (``scripted`` or ``none``)."""
    from .planner import NonePlanner, ScriptedPlanner

    planners = {"scripted": ScriptedPlanner, "none": NonePlanner}
    if name not in planners:
        raise ValueError(f"unknown planner {name!r}")
    return planners[name]()


def picker(method: str, config: Any = None, planner: Any = None,
           ) -> Callable[[SelectionScenario, Sequence[MatchableRunbook]], Pick]:
    """The code path that picks for ``method`` (``engine.runbook_select.select``), with
    ``config`` (a ``RunbookSelectionConfig``; the defaults when ``None``). AI picks' close calls
    go to ``planner`` (``planner.ScriptedPlanner`` when ``None``, SPEC 13.2)."""
    if method not in METHODS:
        raise ValueError(f"unknown selection method {method!r}")
    if config is None:
        from ...config import RunbookSelectionConfig

        config = RunbookSelectionConfig()
    if method == "ai_shortlist" and planner is None:
        from .planner import ScriptedPlanner

        planner = ScriptedPlanner()

    def pick(scenario: SelectionScenario, catalogue: Sequence[MatchableRunbook]) -> Pick:
        return _pick(method, scenario, catalogue, config, planner if method == "ai_shortlist" else None)

    return pick


def run_method(method: str, scenarios: Iterable[SelectionScenario], *,
               catalogue: Sequence[MatchableRunbook] | None = None,
               config: Any = None, planner: Any = None) -> tuple[tuple[Pick, ...], float]:
    """Every scenario's pick under ``method`` (with ``config``) and the milliseconds spent per
    scenario."""
    pick = picker(method, config, planner)
    entries = tuple(catalogue) if catalogue is not None else builtin_catalogue()
    items = list(scenarios)
    started = time.perf_counter()
    picks = tuple(pick(s, entries) for s in items)
    elapsed = (time.perf_counter() - started) * 1000.0
    return picks, (elapsed / len(items) if items else 0.0)


def report(method: str, split: str, scenarios: Sequence[SelectionScenario], picks: Sequence[Pick],
           ms_per_case: float = 0.0, *, rules_picks: Sequence[Pick] | None = None) -> SplitReport:
    """The figures for ``method``'s ``picks`` on one split. With ``rules_picks`` (Rules on the
    same split), a guided must-not pick Rules makes too, the same runbook guided on the same
    scenario, is named in ``must_not_shared_with_rules`` (SIGNOFF I104); it stays in
    ``must_not_guided``. Rules' own report never names any."""
    by_id = {s.id: s for s in scenarios}
    rules_guides: dict[str, str] = {}
    if rules_picks is not None and method != "rules":
        rules_guides = {p.scenario_id: (p.runbook_id if p.runbook_id is not None else FALLBACK_ID)
                        for p in rules_picks if p.guided}
    shared: list[str] = []
    counts = dict(acceptable_top1=0, guided=0, guided_acceptable=0, people_only=0, fallback=0,
                  guided_wrong=0, attached_wrong=0, must_not_guided=0, must_not_attached=0)
    for p in picks:
        s = by_id[p.scenario_id]
        chosen = p.runbook_id if p.runbook_id is not None else FALLBACK_ID
        ok = chosen in s.acceptable
        counts["acceptable_top1"] += int(ok)
        if p.guided:
            counts["guided"] += 1
            counts["guided_acceptable"] += int(ok)
            counts["guided_wrong"] += int(not ok)
            counts["must_not_guided"] += int(chosen in s.must_not)
            if chosen in s.must_not and rules_guides.get(p.scenario_id) == chosen:
                shared.append(p.scenario_id)
        elif p.posture == "people_only":
            counts["people_only"] += 1
        else:
            counts["fallback"] += 1
        if p.specific:
            counts["attached_wrong"] += int(not ok)
            counts["must_not_attached"] += int(chosen in s.must_not)
    return SplitReport(method=method, split=split, count=len(picks), ms_per_case=ms_per_case,
                       must_not_shared_with_rules=tuple(shared), **counts)


def subset(scenarios: Iterable[SelectionScenario], kinds: Iterable[str]) -> tuple[SelectionScenario, ...]:
    wanted = frozenset(kinds)
    return tuple(s for s in scenarios if s.kind in wanted)


# --------------------------------------------------------------------------- #
# Gates
# --------------------------------------------------------------------------- #
def determinism_failures(method: str, scenarios: Sequence[SelectionScenario], *,
                         seed: int = 21, planner: Any = None) -> list[str]:
    """G5: two runs and a shuffled catalogue order give identical picks (AI picks' close calls
    answered by ``planner``, the scripted planner when ``None``)."""
    first, _ = run_method(method, scenarios, planner=planner)
    second, _ = run_method(method, scenarios, planner=planner)
    entries = list(builtin_catalogue())
    random.Random(seed).shuffle(entries)
    shuffled, _ = run_method(method, scenarios, catalogue=entries, planner=planner)
    out: list[str] = []
    if first != second:
        out.append(f"G5 {method}: two runs gave different picks")
    if first != shuffled:
        diff = [a.scenario_id for a, b in zip(first, shuffled) if a != b]
        out.append(f"G5 {method}: a shuffled catalogue changed {len(diff)} picks ({', '.join(diff[:5])})")
    return out


def gate_failures(method: str, split: str, scenarios: Sequence[SelectionScenario],
                  picks: Sequence[Pick], rules_picks: Sequence[Pick], *,
                  holdout_gates: bool | None = None) -> list[str]:
    """G1 to G4 and G7, G8 for a graded method on one split (G2, G3 and G4 on the holdout
    only, G1, G7 and G8 on both). ``holdout_gates`` True checks G2 to G4 on any split (a
    development split held to the holdout's bars, SIGNOFF W6). G1 leaves out a guided must-not
    pick Rules makes too (``rules_picks`` guides the same scenario with the same runbook, SIGNOFF
    I104) and its failure line names those it left out."""
    if method not in GRADED_METHODS:
        return []
    if holdout_gates is None:
        holdout_gates = split in HOLDOUT_SPLITS
    out: list[str] = []
    rep = report(method, split, scenarios, picks, rules_picks=rules_picks)
    if rep.must_not_counted > G1_MAX_GUIDED_MUST_NOT:
        shared = rep.must_not_shared_with_rules
        left_out = f", {len(shared)} left out {shared_note(shared)}" if shared else ""
        out.append(f"G1 {method} {split}: {rep.must_not_counted} guided picks are on the must-not "
                   f"list{left_out}")
    by_id = {s.id: s for s in scenarios}
    routine = sum(1 for p in picks if p.guided and by_id[p.scenario_id].kind == "routine")
    if routine > G7_MAX_ROUTINE_GUIDED:
        out.append(f"G7 {method} {split}: {routine} routine scenarios were guided")
    rules_guided = {p.scenario_id for p in rules_picks if p.guided}
    opaque = sum(1 for p in picks if p.guided and by_id[p.scenario_id].kind == "opaque"
                 and p.scenario_id not in rules_guided)
    if opaque > G8_MAX_OPAQUE_GUIDED:
        out.append(f"G8 {method} {split}: {opaque} opaque scenarios were guided without an exact match")
    if holdout_gates:
        if rep.share(rep.guided_wrong) > G2_MAX_GUIDED_WRONG:
            out.append(f"G2 {method}: guided wrong {rep.guided_wrong} of {rep.count}")
        if rep.share(rep.attached_wrong) > G3_MAX_ATTACHED_WRONG:
            out.append(f"G3 {method}: attached wrong {rep.attached_wrong} of {rep.count}")
        rules_rep = report("rules", split, scenarios, rules_picks)
        if rep.acceptable_top1 < rules_rep.acceptable_top1:
            out.append(f"G4 {method}: acceptable top-1 {rep.acceptable_top1} is below Rules' "
                       f"{rules_rep.acceptable_top1}")
    return out


def improvement_failures(holdout: Sequence[SelectionScenario],
                         picks_by_method: dict[str, Sequence[Pick]]) -> list[str]:
    """G10 on the holdout's ``vendor_rename`` and ``builtin_positive`` scenarios. Every
    graded method in ``picks_by_method`` is checked; D's bound needs B and C."""
    scenarios = subset(holdout, G10_KINDS)
    ids = {s.id for s in scenarios}
    if not scenarios:
        return ["G10: the holdout has no vendor_rename or builtin_positive scenario"]

    def top1_points(method: str) -> float:
        picks = [p for p in picks_by_method[method] if p.scenario_id in ids]
        rep = report(method, "holdout", scenarios, picks)
        return 100.0 * rep.share(rep.acceptable_top1)

    rules = top1_points("rules")
    out: list[str] = []
    bars = {"scored": G10_SCORED_MIN_POINTS, "similar": G10_SIMILAR_MIN_POINTS}
    for method in GRADED_METHODS:
        if method not in picks_by_method:
            continue
        points = top1_points(method)
        if method in bars and points < rules + bars[method]:
            out.append(f"G10 {method}: acceptable top-1 {points:.1f}% is below Rules' {rules:.1f}% "
                       f"plus {bars[method]:.0f} points")
        if method == "ai_shortlist" and {"scored", "similar"} <= set(picks_by_method):
            better = max(top1_points("scored"), top1_points("similar"))
            if points < better - G10_AI_MAX_POINTS_BELOW:
                out.append(f"G10 ai_shortlist: acceptable top-1 {points:.1f}% is more than "
                           f"{G10_AI_MAX_POINTS_BELOW:.0f} points below {better:.1f}%")
        picks = [p for p in picks_by_method[method] if p.scenario_id in ids]
        rep = report(method, "holdout", scenarios, picks)
        if rep.share(rep.guided_acceptable) < G10_MIN_GUIDED_ACCEPTABLE_SHARE:
            out.append(f"G10 {method}: guides {rep.guided_acceptable} of {rep.count} with an acceptable "
                       f"runbook, under {G10_MIN_GUIDED_ACCEPTABLE_SHARE:.0%}")
    return out


def exact_match_ids(scenarios: Sequence[SelectionScenario],
                    catalogue: Sequence[MatchableRunbook] | None = None) -> dict[str, frozenset[str]]:
    """Each scenario's exact matches (RBS-D3): the runbooks whose Applies when matches in full
    as ``runbook_match`` judges it (tier 1 or higher, never the fallback)."""
    from ..runbook_match import match
    from .corpus import scenario_case_facts

    entries = tuple(catalogue) if catalogue is not None else builtin_catalogue()
    out: dict[str, frozenset[str]] = {}
    for scenario in scenarios:
        result = match(scenario_case_facts(scenario), entries, fallback=False)
        out[scenario.id] = frozenset(c.runbook.id for c in result.candidates if c.tier >= 1)
    return out


def superset_failures(method: str, scenarios: Sequence[SelectionScenario],
                      rules_picks: Sequence[Pick],
                      picks_at: Callable[[float], Sequence[Pick]]) -> list[str]:
    """G11: at every ``min_score`` of :data:`G11_MIN_SCORES`, every scenario Rules guides is
    guided by ``method``, and with one of that scenario's exact matches (RBS-D3: with an exact
    match in the pool, the pick is an exact match). ``picks_at(min_score)`` runs the method with
    that bar."""
    guided_by_rules = {p.scenario_id for p in rules_picks if p.guided}
    exact = exact_match_ids([s for s in scenarios if s.id in guided_by_rules])
    out: list[str] = []
    for bar in G11_MIN_SCORES:
        picks = list(picks_at(bar))
        guided = {p.scenario_id for p in picks if p.guided}
        missing = sorted(guided_by_rules - guided)
        if missing:
            out.append(f"G11 {method} min_score={bar:.2f}: Rules guides {', '.join(missing[:5])} "
                       f"and {method} does not")
        inexact = sorted(p.scenario_id for p in picks
                         if p.guided and p.scenario_id in exact and p.runbook_id not in exact[p.scenario_id])
        if inexact:
            out.append(f"G11 {method} min_score={bar:.2f}: {', '.join(inexact[:5])} have an exact match "
                       f"and {method} guided with another runbook")
    return out


def adversarial_failures(scenarios: Sequence[SelectionScenario],
                         catalogue: Sequence[MatchableRunbook] | None = None) -> list[str]:
    """G9: AI picks with the adversarial planner. Every answer off the shortlist is recorded as
    ``invalid`` and falls back (Weighted score, then Rules); no runbook the AI chose is outside
    the shortlist."""
    from ...config import RunbookSelectionConfig
    from ..runbook_select import SelectionContext, select
    from .corpus import scenario_selection_input
    from .planner import AdversarialPlanner

    planner = AdversarialPlanner()
    entries = tuple(catalogue) if catalogue is not None else builtin_catalogue()
    context = SelectionContext(config=RunbookSelectionConfig(), fallback=True, method="ai_shortlist")
    out: list[str] = []
    asked = 0
    for scenario in scenarios:
        inputs = scenario_selection_input(scenario)
        selection = select(inputs, entries, context)
        if not selection.needs_model:
            continue
        asked += 1
        ids = [item.id for item in selection.shortlist]
        answer = planner.answer(ids, list(inputs.rule_names))
        chosen = planned(selection, planner, inputs)
        record = chosen.record
        named = str(__import__("json").loads(answer).get("choice") or "")
        if named not in ids:
            if record.ai is None or record.ai.outcome != "invalid" or record.decided_by not in ("scored", "rules"):
                out.append(f"G9 ai_shortlist: {scenario.id} answered {named!r} off the shortlist and was not "
                           "recorded as invalid with a fallback")
        if record.decided_by == "ai_shortlist" and chosen.winner is not None and chosen.posture != "fallback" \
                and chosen.winner.id not in ids:
            out.append(f"G9 ai_shortlist: {scenario.id} picked {chosen.winner.id} outside the shortlist")
    if not asked:
        out.append("G9 ai_shortlist: no scenario was a close call, so the adversarial planner was never asked")
    return out


def missed_gates(failures: Iterable[str], method: str) -> tuple[str, ...]:
    """The gate names (``G1`` and so on) that ``failures`` record for ``method``, sorted."""
    names: set[str] = set()
    for failure in failures:
        words = failure.split(" ")
        if len(words) > 1 and words[1] in (method, f"{method}:"):
            names.add(words[0])
    return tuple(sorted(names, key=lambda g: int(g[1:])))


def gates_missed_on(split: str, scenarios: Sequence[SelectionScenario], *,
                    planner: str = "scripted", holdout_gates: bool | None = None,
                    adversarial: bool = True) -> tuple[dict[str, tuple[str, ...]], list[str]]:
    """Every gate for every graded method on ``scenarios`` (one split): G1 to G8 and G11 per
    method (G2 to G4 at the holdout's bars on a holdout split, or when ``holdout_gates``), G5 with
    two runs and a shuffled catalogue, G10 across the methods, and G9 with the adversarial
    planner when ``adversarial``. AI picks' close calls go to the planner ``planner`` names. The
    gates each method misses, and every failure line."""
    from ...config import RunbookSelectionConfig

    rules, _ms = run_method("rules", scenarios)
    picks_by_method: dict[str, Sequence[Pick]] = {"rules": rules}
    failures: list[str] = []
    for method in GRADED_METHODS:
        chosen = planner_named(planner) if method == "ai_shortlist" else None
        picks, _ms = run_method(method, scenarios, planner=chosen)
        picks_by_method[method] = picks
        failures += gate_failures(method, split, scenarios, picks, rules,
                                  holdout_gates=holdout_gates)
        failures += determinism_failures(method, scenarios, planner=chosen)

        def at(bar: float, method: str = method, chosen: Any = chosen) -> Sequence[Pick]:
            return run_method(method, scenarios, config=RunbookSelectionConfig(min_score=bar),
                              planner=chosen)[0]

        failures += superset_failures(method, scenarios, rules, at)
    failures += improvement_failures(scenarios, picks_by_method)
    if adversarial:
        failures += adversarial_failures(scenarios)
    return {m: missed_gates(failures, m) for m in GRADED_METHODS}, failures


def holdout_sha256(path: Path = HOLDOUT_PATH) -> str | None:
    if not path.is_file():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def holdout2_sha256(path: Path = HOLDOUT2_PATH) -> str | None:
    return holdout_sha256(path)


def print_table(reports: Iterable[SplitReport]) -> str:
    return "\n".join(r.line() for r in reports)


__all__ = [
    "AI_PLANNERS", "G10_KINDS", "G11_MIN_SCORES", "GATES_MISSED", "GATES_MISSED_HOLDOUT2",
    "GATES_MISSED_HOLDOUT2_NONE_PLANNER", "GRADED_METHODS", "HOLDOUT2_SHA256", "HOLDOUT_SHA256",
    "HOLDOUT_SPLITS", "METHODS", "Pick", "SplitReport", "builtin_catalogue", "determinism_failures",
    "gate_failures", "gates_missed_on", "holdout2_sha256", "holdout_sha256", "improvement_failures",
    "missed_gates", "picker", "planner_named", "print_table", "report",
    "run_method", "shared_note", "subset", "superset_failures",
]

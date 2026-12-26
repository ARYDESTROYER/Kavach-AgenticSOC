"""One runbook's Performance (Round 19 TRIAL, SPEC 4.10, D8).

What happened with a runbook once it was published: its runs started in a window (in
all and by version: completed, abandoned and still active, with the median and the
nine-in-ten time to complete), how the runs were attached, the median time of each
phase and step, the cases it guided that were created in the window (the AI's verdict
mix, how they ended, how people classified them, how often the AI's verdict matched
people's, the automatic closes later confirmed a threat, and the median time people
took to resolve the ones they handled), and the human-handled guided cases with and
without a completed run (a comparison, never a cause).

A pure fold (:func:`fold`) over the run ledger rows, the runbook's version definitions
and the window's cases, plus one async reader (:func:`performance`). Read only: no
write, no model call (#6), no log read (#1); nothing here is an input to ``decide()``
(#3). ``engine/metrics.py`` (which imports the case manager) is imported inside the
reader only, as ``runbook_catalog.metrics`` does, so this module never imports
``engine/case_manager.py`` at module level. Live cases only: no trial arm, so no
blinding concern, and no cost.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Callable, Iterable, Mapping

from ..constants import TERMINAL_CASE_STATUSES
from ..models import (
    RunbookDefinition,
    RunbookMetricsCohort,
    RunbookMetricsCohorts,
    RunbookPerformance,
    RunbookPerformanceGuided,
    RunbookPerformancePhaseRow,
    RunbookPerformanceStepRow,
    RunbookPerformanceVersionRow,
)
from .analyst_outcomes import analyst_confirmed_outcome

#: Steps listed (in the newest version's step order).
PERFORMANCE_MAX_STEPS = 100
#: The nine-in-ten time to complete needs this many completed runs.
P90_MIN_RUNS = 10
#: A rate (and its interval) needs this many cases.
MIN_RATE_N = 30
ATTACHED_KINDS = ("rule", "fallback", "person", "suggestion")


def _parse(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _minutes(start: Any, end: Any) -> float | None:
    a, b = _parse(start), _parse(end)
    if a is None or b is None or b < a:
        return None
    return (b - a).total_seconds() / 60.0


def percentile(values: Iterable[float], q: float) -> float | None:
    """Linear interpolation between closest ranks (the method of
    ``engine.metrics.percentile``)."""
    items = sorted(float(v) for v in values)
    if not items:
        return None
    if len(items) == 1:
        return round(items[0], 4)
    position = (len(items) - 1) * float(q)
    low = math.floor(position)
    high = min(low + 1, len(items) - 1)
    return round(items[low] + (items[high] - items[low]) * (position - low), 4)


def _value(raw: Any) -> str:
    return str(getattr(raw, "value", raw) or "")


def _outcome_of(case: Any) -> str:
    """``auto_closed`` (closed by the AI agent), ``escalated`` or ``person``."""
    status = _value(getattr(case, "status", None))
    if status == "closed" and _value(getattr(case, "decision_by", None)) == "agent":
        return "auto_closed"
    if status == "escalated":
        return "escalated"
    return "person"


def _human_handled(case: Any) -> bool:
    if _value(getattr(case, "status", None)) not in TERMINAL_CASE_STATUSES:
        return True
    return _value(getattr(case, "decision_by", None)) == "analyst"


def _share(count: int, of: int) -> Any:
    from .runbook_trial_stats import share

    return share(count, of, minimum=MIN_RATE_N)


def _row(version: int, rows: list[Any]) -> RunbookPerformanceVersionRow:
    durations = [m for r in rows if r.status == "completed"
                 for m in [_minutes(r.started_at, r.completed_at)] if m is not None]
    return RunbookPerformanceVersionRow(
        version=version, started=len(rows),
        completed=sum(1 for r in rows if r.status == "completed"),
        abandoned=sum(1 for r in rows if r.status == "abandoned"),
        active=sum(1 for r in rows if r.status == "active"),
        median_minutes=percentile(durations, 0.5),
        p90_minutes=percentile(durations, 0.9) if len(durations) >= P90_MIN_RUNS else None,
    )


def fold(
    *,
    runbook_id: str,
    rows: Iterable[Any],
    definitions: Mapping[int, RunbookDefinition],
    cases: Iterable[Any],
    completed_case_ids: set[str],
    mttr: Callable[[list[Any]], RunbookMetricsCohort],
    in_window: Callable[[Any], bool],
) -> RunbookPerformance:
    """Every Performance figure (pure). ``rows`` are ledger rows; only this runbook's
    runs STARTED in the window count (``in_window``). ``cases`` are the cases CREATED in
    the window; only those this runbook guided (``case.runbook_id``) count.
    ``completed_case_ids`` are the cases with a completed run of this runbook (any
    time). ``mttr`` folds a case list into its median time to resolve."""
    runs = [r for r in rows if r.runbook_id == runbook_id and in_window(r.started_at)]
    out = RunbookPerformance(runbook_id=runbook_id)
    out.runs = _row(0, runs)
    versions = sorted({int(r.version) for r in runs}, reverse=True)
    guided = [c for c in cases if str(getattr(c, "runbook_id", "") or "") == runbook_id]
    by_version_cases: dict[int, list[Any]] = {}
    for case in guided:
        number = getattr(case, "runbook_version", None)
        if isinstance(number, int):
            by_version_cases.setdefault(number, []).append(case)
    for version in sorted(set(versions) | set(by_version_cases), reverse=True):
        row = _row(version, [r for r in runs if int(r.version) == version])
        members = by_version_cases.get(version, [])
        outcomes = Counter(_outcome_of(c) for c in members)
        row.guided_cases = len(members)
        row.auto_closed = outcomes.get("auto_closed", 0)
        row.escalated = outcomes.get("escalated", 0)
        row.left_for_person = outcomes.get("person", 0)
        out.by_version.append(row)
    totals = Counter(_outcome_of(c) for c in guided)
    out.runs.guided_cases = len(guided)
    out.runs.auto_closed = totals.get("auto_closed", 0)
    out.runs.escalated = totals.get("escalated", 0)
    out.runs.left_for_person = totals.get("person", 0)
    attached = Counter(str(r.attached_by) for r in runs)
    out.attached_by = {kind: int(attached.get(kind, 0)) for kind in ATTACHED_KINDS}
    # Round 21 (R21-RBS 4.8): the ``rule`` runs a selection method attached for people only.
    out.attached_people_only = sum(
        1 for r in runs
        if str(r.attached_by) == "rule" and getattr(r, "selection_posture", None) == "people_only"
    )

    # Phases and steps, over completed runs (step ids matched across versions).
    phase_minutes: dict[str, list[float]] = {}
    step_minutes: dict[str, list[float]] = {}
    step_skips: Counter[str] = Counter()
    for run in runs:
        if run.status != "completed":
            continue
        defn = definitions.get(int(run.version))
        index = {s.id: s.phase for s in defn.steps} if defn is not None else {}
        phase_sum: dict[str, float] = {}
        for step_id, seconds in (run.step_durations or {}).items():
            if not isinstance(seconds, (int, float)) or seconds < 0:
                continue
            step_minutes.setdefault(step_id, []).append(seconds / 60.0)
            phase = index.get(step_id)
            if phase is not None:
                phase_sum[phase] = phase_sum.get(phase, 0.0) + seconds / 60.0
        for phase, total in phase_sum.items():
            phase_minutes.setdefault(phase, []).append(total)
        for step_id in run.skipped_step_ids or []:
            step_skips[step_id] += 1
    phase_order: list[str] = []
    for number in sorted(definitions, reverse=True):
        for phase in definitions[number].phases:
            if phase not in phase_order:
                phase_order.append(phase)
    out.phases = [
        RunbookPerformancePhaseRow(phase=phase, median_minutes=percentile(phase_minutes[phase], 0.5),  # type: ignore[arg-type]
                                   runs=len(phase_minutes[phase]))
        for phase in phase_order + sorted(p for p in phase_minutes if p not in phase_order)
        if phase in phase_minutes
    ]
    seen: list[tuple[str, str, str, int]] = []
    known: set[str] = set()
    for number in sorted(definitions, reverse=True):
        for position, step in enumerate(definitions[number].steps, start=1):
            if step.id not in known:
                known.add(step.id)
                seen.append((step.id, step.title, step.phase, position))
    for step_id in sorted((set(step_minutes) | set(step_skips)) - known):
        seen.append((step_id, step_id, "", 0))
    out.steps = [
        RunbookPerformanceStepRow(
            step_id=step_id, title=title, phase=phase, position=position,
            median_minutes=percentile(step_minutes.get(step_id, []), 0.5),
            done=len(step_minutes.get(step_id, [])), skipped=int(step_skips.get(step_id, 0)),
        )
        for step_id, title, phase, position in seen
    ][:PERFORMANCE_MAX_STEPS]

    # The cases it guided.
    verdicts = Counter((_value(getattr(c, "verdict", None)) or "none") for c in guided)
    info = RunbookPerformanceGuided(
        cases=len(guided), verdicts=dict(sorted(verdicts.items())),
        auto_closed=totals.get("auto_closed", 0), escalated=totals.get("escalated", 0),
        left_for_person=totals.get("person", 0),
    )
    agreed = 0
    for case in guided:
        outcome, _source = analyst_confirmed_outcome(case)
        if outcome not in ("false_positive", "true_positive"):
            continue
        info.classified += 1
        if outcome == "false_positive":
            info.people_false_positive += 1
        else:
            info.people_threat += 1
            if _outcome_of(case) == "auto_closed":
                info.auto_closed_threats += 1
        said = {"FALSE_POSITIVE": "false_positive", "TRUE_POSITIVE": "true_positive"}.get(
            _value(getattr(case, "verdict", None)).upper())
        if said == outcome:
            agreed += 1
    info.agreed = _share(agreed, info.classified)
    handled = [c for c in guided if _human_handled(c)]
    block = mttr(handled)
    info.mttr_p50_minutes = block.mttr_p50_minutes
    info.mttr_cases = block.cases
    out.guided = info
    with_run = [c for c in handled if str(getattr(c, "case_id", "")) in completed_case_ids]
    without = [c for c in handled if str(getattr(c, "case_id", "")) not in completed_case_ids]
    out.cohorts = RunbookMetricsCohorts(with_completed_run=mttr(with_run), without=mttr(without))
    return out


async def performance(
    *,
    runbook_id: str,
    definitions: Mapping[int, RunbookDefinition],
    runs_store: Any,
    cases_store: Any,
    window: Any,
) -> RunbookPerformance:
    """Read the run ledger months of the window and the cases created in it (at most
    ``runbook_catalog.METRICS_MAX_CASES``), then :func:`fold`. ``partial`` is set when a
    ledger month reached its cap, the window reaches past the ledger's retention, or the
    case read stopped at its cap: the affected figures are then lower bounds."""
    from . import runbook_catalog as catalog
    from .metrics import lifecycle_intervals
    from ..stores.runbook_runs import retained_months
    from ..utils import iso_now, now_utc

    start: datetime | None = window.start
    end: datetime = window.end
    now = now_utc()
    rows, capped = await catalog._ledger_months(  # noqa: SLF001 - the catalog's own ledger reader
        runs_store, catalog._months_between(start, max(end, now)))  # noqa: SLF001
    retention_cut = start is None or start.strftime("%Y-%m") < min(retained_months())
    cases, case_cap = await catalog.cases_in_window(cases_store, start, end)
    completed = {str(r.case_id) for r in rows if r.runbook_id == runbook_id and r.status == "completed"}

    def in_window(value: Any) -> bool:
        moment = _parse(value)
        return moment is not None and moment < end and (start is None or moment >= start)

    def mttr(group: list[Any]) -> RunbookMetricsCohort:
        if not group:
            return RunbookMetricsCohort(cases=0, mttr_p50_minutes=None)
        block = lifecycle_intervals(group)["mttr_minutes"]
        count = int(block.get("count") or 0)
        p50 = block.get("p50")
        return RunbookMetricsCohort(
            cases=count, mttr_p50_minutes=float(p50) if isinstance(p50, (int, float)) and count else None,
        )

    out = fold(runbook_id=runbook_id, rows=rows, definitions=definitions, cases=cases,
               completed_case_ids=completed, mttr=mttr, in_window=in_window)
    out.window_label = catalog._sentence_label(window.label)  # noqa: SLF001
    out.partial = bool(capped or retention_cut or case_cap)
    out.generated_at = iso_now()
    return out


__all__ = ["ATTACHED_KINDS", "PERFORMANCE_MAX_STEPS", "fold", "percentile", "performance"]

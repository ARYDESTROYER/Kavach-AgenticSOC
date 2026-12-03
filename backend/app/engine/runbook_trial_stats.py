"""Runbook trials: the statistics and the reading (Round 17).

Pure: no I/O, no clock (``now`` is an argument), no model call (#6), and nothing from
``engine/case_manager.py`` (the spine guard). Inputs are a trial, its records and the
people's labels the caller read at statistics time (so a later or corrected
classification is reflected); outputs are the wire models of ``GET
/api/runbooks/{id}/trial``.

Units. A *paired* record has both arms' actions and is not left out. Each arm's
*action* is ``close`` (Agentic SOC would close it automatically), ``escalate`` or
``person`` (left for a person), from ``decide()`` run offline on that arm's verdict,
confidence and risk score with the same policy. At the decision level only ``close``
against "not close" matters, so a pair needs a label only when the arms differ there
(a *decision-discordant* pair): with a binary label exactly one arm made the right
call. Labels come only from ``analyst_outcomes.analyst_confirmed_outcome`` (graded
feedback or an explicit classification; a model-derived disposition and an "unsure"
review grade label nothing).

The comparison the operator asked for has three columns: the normal investigation (the
live run as it ran, broken down by the guidance it had: none, an earlier version of
this runbook, or another runbook), the investigation with this version (the trial), and
people (the cases the normal investigation sent to a person: how people classified
them, how long they took, and how often each AI path's verdict matched their call; a
comparison, not a cause).

The reading (checked in this order):

1. **Trial behind** when any trial-only missed threat exists (the trial would close a
   case the normal path did not, and people confirmed a threat), or ``b > c`` with
   ``p < alpha``.
2. **Not enough evidence yet** when days running ``< min_days``, or paired ``<
   MIN_PAIRS``, or ``waiting > MAX_WAITING_SHARE * discordant``, or (``b + c <
   MIN_CLASSIFIED_DISAGREEMENTS`` and paired ``< target_pairs``).
3. **Trial ahead** when ``c > b`` and ``p < alpha``.
4. **No clear difference** otherwise.

``b`` counts the classified discordant pairs where the normal investigation made the
right call, ``c`` those where the trial did; ``p`` is the two-sided exact McNemar on
``(b, c)`` (``engine/stats.py``). ``alpha`` is :data:`ALPHA_INTERIM` until the trial
reaches its target and :data:`ALPHA_FINAL` from then on: a reading people check every
day is a sequence of looks, and the stricter interim threshold limits the chance of a
false "Trial ahead" before the planned sample is in. The constants are fixed, not
settings, so a reading cannot be tuned into a result. No composite score, no rate
without its n, no rate below :data:`MIN_RATE_N`.
"""

from __future__ import annotations

import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping

from ..constants import TERMINAL_CASE_STATUSES
from ..models import (
    RunbookTrialArm,
    RunbookTrialCaseRef,
    RunbookTrialDisagreements,
    RunbookTrialIncumbentRow,
    RunbookTrialLookupTotals,
    RunbookTrialMeta,
    RunbookTrialPeople,
    RunbookTrialReadingReason,
    RunbookTrialReadingView,
    RunbookTrialRecord,
    RunbookTrialRecordArmView,
    RunbookTrialRecordView,
    RunbookTrialRuleRow,
    RunbookTrialSeparate,
    RunbookTrialShare,
    RunbookTrialTest,
)
from . import stats
from .analyst_outcomes import analyst_confirmed_outcome
from .runbook_trial import days_running, incumbent_kind

# --------------------------------------------------------------------------- #
# Fixed constants (not settings: the reading cannot be tuned into a result)
# --------------------------------------------------------------------------- #
MIN_PAIRS = 30
MIN_CLASSIFIED_DISAGREEMENTS = 10
ALPHA_FINAL = 0.05
ALPHA_INTERIM = 0.01
MAX_WAITING_SHARE = 0.2
#: No rate is given below this many cases (the Wilson interval rule of the product).
MIN_RATE_N = 30
#: Rows of the per-rule and incumbent breakdowns.
MAX_RULE_ROWS = 10
MAX_INCUMBENT_ROWS = 10
#: Cases named in the trial-only missed threat list.
MAX_MISSED_LISTED = 20

FALSE_POSITIVE = "false_positive"
TRUE_POSITIVE = "true_positive"
_VERDICT_LABEL = {"FALSE_POSITIVE": FALSE_POSITIVE, "TRUE_POSITIVE": TRUE_POSITIVE}


# --------------------------------------------------------------------------- #
# Labels
# --------------------------------------------------------------------------- #
#: The review state of a case whose auto-close review ledger could not be read, or
#: whose case could not be read at all: a review of it may be pending, so the case is
#: treated as one that can still be labelled (blinded, and waiting), never as one with
#: no review (review finding F2) and never as one that does not exist.
REVIEW_UNKNOWN = "unknown"


@dataclass(frozen=True)
class CaseLabel:
    """What people said about a live case, read when the figures are computed.

    ``outcome`` is ``false_positive``, ``true_positive`` or ``None``; ``terminal`` says
    the case is closed or resolved; ``review`` is the state of its auto-close review
    (``pending``, ``completed``, ``expired``, :data:`REVIEW_UNKNOWN` when the review
    ledger or the case itself could not be read, or ``None``); ``resolve_seconds`` is the
    time from the case's creation to its first close or resolve."""

    outcome: str | None = None
    terminal: bool = False
    review: str | None = None
    resolve_seconds: float | None = None
    case_number: str = ""

    @property
    def classified(self) -> bool:
        return self.outcome in (FALSE_POSITIVE, TRUE_POSITIVE)

    @property
    def can_still_be_labelled(self) -> bool:
        """A label can still arrive: the case is open, or a review of it is pending
        (or may be: the review ledger could not be read). A closed case with no
        classification and no pending review stays unlabelled (an expired review request
        among them), so it never holds the reading at "Not enough evidence yet"
        forever."""
        return not self.terminal or self.review in ("pending", REVIEW_UNKNOWN)


def labels_complete(labels: Mapping[str, CaseLabel]) -> bool:
    """Whether ``labels`` were read with every case and the review ledger: False when
    any review state is :data:`REVIEW_UNKNOWN`, so a reading built on them is not
    presented, or stored, as complete."""
    return not any(label.review == REVIEW_UNKNOWN for label in labels.values())


def _parse(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _status(case: Any) -> str:
    value = getattr(case, "status", None)
    return str(getattr(value, "value", value) or "")


def resolve_seconds(case: Any) -> float | None:
    """Seconds from the case's creation to its first transition into a terminal status
    (closed or resolved), or None."""
    created = _parse(getattr(case, "created_at", None))
    if created is None:
        return None
    for entry in getattr(case, "status_history", None) or []:
        to_status = getattr(entry, "to_status", None) if not isinstance(entry, Mapping) else entry.get("to_status")
        if str(to_status or "") in TERMINAL_CASE_STATUSES:
            at = getattr(entry, "at", None) if not isinstance(entry, Mapping) else entry.get("at")
            moment = _parse(at)
            if moment is not None and moment >= created:
                return round((moment - created).total_seconds(), 1)
    return None


def label_from_case(case: Any, *, review: str | None = None) -> CaseLabel:
    """The :class:`CaseLabel` of a stored case (``review`` from the auto-close review
    ledger, when the case has an entry)."""
    outcome, _source = analyst_confirmed_outcome(case)
    return CaseLabel(
        outcome=outcome if outcome in (FALSE_POSITIVE, TRUE_POSITIVE) else None,
        terminal=_status(case) in TERMINAL_CASE_STATUSES,
        review=review,
        resolve_seconds=resolve_seconds(case),
        case_number=str(getattr(case, "case_number", "") or ""),
    )


# --------------------------------------------------------------------------- #
# Records
# --------------------------------------------------------------------------- #
def normal_action(record: RunbookTrialRecord) -> str | None:
    """The normal arm's action for the comparison: its offline projection (the same
    policy both arms are scored with), else what it did."""
    return record.live.offline_action or record.live.action


def exclusion_of(record: RunbookTrialRecord) -> str | None:
    """Why ``record`` is left out of every figure, or None. A recorded reason wins;
    otherwise a live outcome that differs from its offline projection is
    ``policy_drift`` and a separate investigation that ended badly is excluded under its
    status."""
    if record.excluded:
        return record.exclusion_reason or "failed"
    if record.live.action and record.live.offline_action and record.live.action != record.live.offline_action:
        return "policy_drift"
    if record.shadow.status in ("failed", "timeout", "budget", "kill_switch"):
        return record.shadow.status
    return None


def kind_of(record: RunbookTrialRecord) -> str:
    """``excluded``, ``pending``, ``identical`` (the router's benign shortcut: the
    runbook could not change the outcome), ``not_consulted`` (the separate investigation
    never read the runbook) or ``paired``."""
    if exclusion_of(record) is not None:
        return "excluded"
    if record.shadow.status == "pending":
        return "pending"
    if record.shadow.status == "identical":
        return "identical"
    if record.shadow.runbook_consulted is False:
        return "not_consulted"
    if record.shadow.status == "ok" and record.shadow.action and normal_action(record):
        return "paired"
    return "excluded"


def _closes(action: str | None) -> bool:
    return action == "close"


def _verdict_label(verdict: str | None) -> str | None:
    return _VERDICT_LABEL.get(str(verdict or "").upper())


def right_call(action: str | None, outcome: str | None) -> bool | None:
    """Whether an action was right for a labelled case: close on a false positive, or
    not close on a threat. None without a label."""
    if outcome not in (FALSE_POSITIVE, TRUE_POSITIVE):
        return None
    return _closes(action) if outcome == FALSE_POSITIVE else not _closes(action)


# --------------------------------------------------------------------------- #
# Figures
# --------------------------------------------------------------------------- #
def share(count: int, of: int, *, minimum: int = MIN_RATE_N) -> RunbookTrialShare:
    """``count`` of ``of``, with a rate and its Wilson 95% interval only from
    ``minimum`` (``engine/stats.py``, unrounded there, rounded to 4 decimals here)."""
    out = RunbookTrialShare(count=int(count), of=int(of), minimum=int(minimum))
    if of >= minimum and of > 0:
        interval = stats.wilson_interval(count, of)
        out.rate = round(count / of, 4)
        out.interval = [round(interval[0], 4), round(interval[1], 4)] if interval else None
    return out


def _median(values: Iterable[float | None]) -> float | None:
    items = [float(v) for v in values if v is not None]
    return round(statistics.median(items), 6) if items else None


def _arm(
    name: str,
    pairs: list[RunbookTrialRecord],
    labels: Mapping[str, CaseLabel],
    *,
    include_cost: bool,
) -> RunbookTrialArm:
    actions: list[str | None] = []
    verdicts: list[str | None] = []
    costs: list[float | None] = []
    seconds: list[float | None] = []
    for record in pairs:
        if name == "normal":
            actions.append(normal_action(record))
            verdicts.append(record.live.verdict)
            costs.append(record.live.cost_usd)
            seconds.append(record.live.seconds)
        else:
            actions.append(record.shadow.action)
            verdicts.append(record.shadow.verdict)
            costs.append(record.shadow.cost_usd)
            seconds.append(record.shadow.seconds)
    n = len(pairs)
    counts = Counter(actions)
    classified = agreed = no_call = missed = right = 0
    for record, action, verdict in zip(pairs, actions, verdicts):
        label = labels.get(record.case_id)
        if label is None or not label.classified:
            continue
        classified += 1
        said = _verdict_label(verdict)
        if said is None:
            no_call += 1
        elif said == label.outcome:
            agreed += 1
        if _closes(action) and label.outcome == TRUE_POSITIVE:
            missed += 1
        if right_call(action, label.outcome):
            right += 1
    return RunbookTrialArm(
        arm=name,  # type: ignore[arg-type]
        would_close=share(counts.get("close", 0), n),
        would_escalate=share(counts.get("escalate", 0), n),
        left_for_person=share(counts.get("person", 0), n),
        agreed_with_people=share(agreed, classified),
        made_no_call=no_call,
        missed_threats=missed,
        right_calls=share(right, classified),
        median_cost_usd=_median(costs) if include_cost else None,
        median_seconds=_median(seconds),
    )


@dataclass(frozen=True)
class Discordance:
    """The decision-discordant pairs and how each stands."""

    discordant: list[RunbookTrialRecord]
    b: int
    c: int
    waiting: int
    unlabelled: int
    trial_only_missed: list[RunbookTrialRecord]


def discordance(pairs: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel]) -> Discordance:
    """Split the decision-discordant pairs into normal right (``b``), trial right
    (``c``), waiting for a label and unlabelled for good, and list the trial-only missed
    threats."""
    discordant = [r for r in pairs if _closes(normal_action(r)) != _closes(r.shadow.action)]
    b = c = waiting = unlabelled = 0
    missed: list[RunbookTrialRecord] = []
    for record in discordant:
        label = labels.get(record.case_id) or CaseLabel()
        if label.classified:
            if right_call(record.shadow.action, label.outcome):
                c += 1
            else:
                b += 1
            if _closes(record.shadow.action) and label.outcome == TRUE_POSITIVE:
                missed.append(record)
        elif label.can_still_be_labelled:
            waiting += 1
        else:
            unlabelled += 1
    return Discordance(discordant, b, c, waiting, unlabelled, missed)


def mcnemar_test(b: int, c: int, *, interim: bool) -> RunbookTrialTest:
    """The paired test on ``(b, c)`` with the threshold in force."""
    alpha = ALPHA_INTERIM if interim else ALPHA_FINAL
    if b + c == 0:
        return RunbookTrialTest(b=0, c=0, p_exact=None, chi2_corrected=None, alpha=alpha,
                                interim=interim, significant=False)
    p = stats.mcnemar_exact(b, c)
    return RunbookTrialTest(
        b=int(b), c=int(c), p_exact=round(p, 6), chi2_corrected=stats.mcnemar_chi2_corrected(b, c),
        alpha=alpha, interim=interim, significant=p < alpha,
    )


def reading(
    trial: RunbookTrialMeta,
    *,
    paired: int,
    disc: Discordance,
    test: RunbookTrialTest,
    now: datetime,
) -> RunbookTrialReadingView:
    """The one reading and its reasons (the module docstring's order)."""
    target = int(trial.settings.target_pairs)
    min_days = int(trial.settings.min_days)
    days = days_running(trial, now)
    base: dict[str, Any] = {
        "paired": paired, "target_pairs": target, "days_running": days, "min_days": min_days,
        "alpha": test.alpha, "interim": test.interim,
    }
    p = test.p_exact
    if disc.trial_only_missed:
        return RunbookTrialReadingView(reading="trial_behind", reasons=[
            RunbookTrialReadingReason(code="trial_only_missed_threat", have=len(disc.trial_only_missed), need=0),
        ], **base)
    if disc.b > disc.c and p is not None and p < test.alpha:
        return RunbookTrialReadingView(reading="trial_behind", reasons=[
            RunbookTrialReadingReason(code="normal_right_more_often", have=p, need=test.alpha),
        ], **base)
    missing: list[RunbookTrialReadingReason] = []
    if days < min_days:
        missing.append(RunbookTrialReadingReason(code="min_days", have=days, need=min_days))
    if paired < MIN_PAIRS:
        missing.append(RunbookTrialReadingReason(code="min_pairs", have=paired, need=MIN_PAIRS))
    discordant = len(disc.discordant)
    if disc.waiting > MAX_WAITING_SHARE * discordant:
        missing.append(RunbookTrialReadingReason(
            code="waiting_for_classification", have=disc.waiting,
            need=int(MAX_WAITING_SHARE * discordant),
        ))
    classified = disc.b + disc.c
    if classified < MIN_CLASSIFIED_DISAGREEMENTS and paired < target:
        missing.append(RunbookTrialReadingReason(
            code="classified_disagreements", have=classified, need=MIN_CLASSIFIED_DISAGREEMENTS,
        ))
    if missing:
        return RunbookTrialReadingView(reading="not_enough_evidence", reasons=missing, **base)
    if disc.c > disc.b and p is not None and p < test.alpha:
        return RunbookTrialReadingView(reading="trial_ahead", reasons=[
            RunbookTrialReadingReason(code="trial_right_more_often", have=p, need=test.alpha),
        ], **base)
    if classified < MIN_CLASSIFIED_DISAGREEMENTS:
        reason = RunbookTrialReadingReason(code="changed_few_cases", have=discordant, need=paired)
    else:
        reason = RunbookTrialReadingReason(code="no_significant_difference", have=p, need=test.alpha)
    return RunbookTrialReadingView(reading="no_clear_difference", reasons=[reason], **base)


def _people(pairs: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel]) -> RunbookTrialPeople:
    sent = [r for r in pairs if not _closes(normal_action(r))]
    classified = fp = tp = trial_matched = normal_matched = 0
    resolve: list[float] = []
    for record in sent:
        label = labels.get(record.case_id)
        if label is None:
            continue
        if label.resolve_seconds is not None and label.terminal:
            resolve.append(label.resolve_seconds)
        if not label.classified:
            continue
        classified += 1
        if label.outcome == FALSE_POSITIVE:
            fp += 1
        else:
            tp += 1
        if _verdict_label(record.shadow.verdict) == label.outcome:
            trial_matched += 1
        if _verdict_label(record.live.verdict) == label.outcome:
            normal_matched += 1
    return RunbookTrialPeople(
        cases=len(sent), classified=classified, false_positive=fp, threat=tp,
        resolved=len(resolve),
        median_resolve_seconds=round(statistics.median(resolve), 1) if resolve else None,
        trial_matched=share(trial_matched, classified),
        normal_matched=share(normal_matched, classified),
    )


def _incumbents(pairs: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel], *, runbook_id: str) -> list[RunbookTrialIncumbentRow]:
    groups: dict[tuple[str, str | None, int | None], list[RunbookTrialRecord]] = defaultdict(list)
    for record in pairs:
        kind = incumbent_kind(record.incumbent, runbook_id=runbook_id)
        if kind == "none" or record.incumbent is None:
            key: tuple[str, str | None, int | None] = ("none", None, None)
        else:
            key = (kind, record.incumbent.runbook_id, record.incumbent.version)
        groups[key].append(record)
    rows: list[RunbookTrialIncumbentRow] = []
    for (kind, rid, version), members in groups.items():
        disc = discordance(members, labels)
        rows.append(RunbookTrialIncumbentRow(
            kind=kind, runbook_id=rid, version=version,  # type: ignore[arg-type]
            paired=len(members), discordant=len(disc.discordant), trial_right=disc.c,
            normal_right=disc.b, waiting=disc.waiting,
        ))
    rows.sort(key=lambda row: (-row.paired, row.kind, row.runbook_id or "", row.version or 0))
    return rows[:MAX_INCUMBENT_ROWS]


def _per_rule(pairs: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel]) -> list[RunbookTrialRuleRow]:
    groups: dict[str, list[RunbookTrialRecord]] = defaultdict(list)
    for record in pairs:
        groups[record.rule or ""].append(record)
    rows = []
    for rule, members in groups.items():
        disc = discordance(members, labels)
        rows.append(RunbookTrialRuleRow(
            rule=rule, paired=len(members), discordant=len(disc.discordant),
            trial_right=disc.c, normal_right=disc.b,
        ))
    rows.sort(key=lambda row: (-row.paired, row.rule))
    return rows[:MAX_RULE_ROWS]


@dataclass(frozen=True)
class TrialFigures:
    """Every figure of the trial view except the trial metadata and its history."""

    reading: RunbookTrialReadingView
    normal: RunbookTrialArm
    with_trial: RunbookTrialArm
    disagreements: RunbookTrialDisagreements
    test: RunbookTrialTest
    people: RunbookTrialPeople
    incumbents: list[RunbookTrialIncumbentRow]
    per_rule: list[RunbookTrialRuleRow]
    lookups: RunbookTrialLookupTotals
    separate: RunbookTrialSeparate
    spend_usd: float | None
    trial_only_missed: int


def figures(
    trial: RunbookTrialMeta,
    records: Iterable[RunbookTrialRecord],
    labels: Mapping[str, CaseLabel],
    *,
    now: datetime,
    include_cost: bool,
) -> TrialFigures:
    """Every figure of one trial (pure)."""
    records = [r for r in records if r.trial_id == trial.trial_id]
    pairs: list[RunbookTrialRecord] = []
    separate = RunbookTrialSeparate()
    excluded: Counter[str] = Counter()
    lookups = RunbookTrialLookupTotals()
    spend = 0.0
    for record in records:
        spend += float(record.shadow.cost_usd or 0.0)
        if record.lookups is not None:
            lookups.records += 1
            for name in ("ok", "empty", "partial", "error", "not_applicable"):
                setattr(lookups, name, getattr(lookups, name) + int(getattr(record.lookups, name)))
        kind = kind_of(record)
        if kind == "paired":
            pairs.append(record)
        elif kind == "identical":
            separate.identical_by_construction += 1
        elif kind == "not_consulted":
            separate.not_consulted += 1
        elif kind == "pending":
            separate.pending += 1
        else:
            excluded[exclusion_of(record) or "failed"] += 1
    # Identical pairs are counted on the trial, never written as records (so they
    # never fill the record bound); records from before that rule still count above.
    separate.identical_by_construction += int(getattr(trial.counters, "identical", 0) or 0)
    separate.excluded = dict(sorted(excluded.items()))
    disc = discordance(pairs, labels)
    interim = len(pairs) < int(trial.settings.target_pairs)
    test = mcnemar_test(disc.b, disc.c, interim=interim)
    work = [r for r in pairs if _closes(r.shadow.action) and not _closes(normal_action(r))]
    work_fp = sum(1 for r in work if (labels.get(r.case_id) or CaseLabel()).outcome == FALSE_POSITIVE)
    work_tp = sum(1 for r in work if (labels.get(r.case_id) or CaseLabel()).outcome == TRUE_POSITIVE)
    same_verdict = sum(
        1 for r in pairs if str(r.live.verdict or "").upper() == str(r.shadow.verdict or "").upper()
    )
    missed_sorted = sorted(disc.trial_only_missed, key=lambda r: r.sampled_at, reverse=True)
    disagreements = RunbookTrialDisagreements(
        paired=len(pairs), same_verdict=same_verdict, discordant=len(disc.discordant),
        classified=disc.b + disc.c, trial_right=disc.c, normal_right=disc.b,
        waiting=disc.waiting, unlabelled=disc.unlabelled,
        reviews_requested=sum(1 for r in disc.discordant if r.review_id),
        trial_only_missed=[
            RunbookTrialCaseRef(case_id=r.case_id, case_number=r.case_number, rule=r.rule)
            for r in missed_sorted[:MAX_MISSED_LISTED]
        ],
        work_off_people=len(work), work_off_people_false_positive=work_fp,
        work_off_people_threat=work_tp,
    )
    return TrialFigures(
        reading=reading(trial, paired=len(pairs), disc=disc, test=test, now=now),
        normal=_arm("normal", pairs, labels, include_cost=include_cost),
        with_trial=_arm("trial", pairs, labels, include_cost=include_cost),
        disagreements=disagreements,
        test=test,
        people=_people(pairs, labels),
        incumbents=_incumbents(pairs, labels, runbook_id=trial.runbook_id),
        per_rule=_per_rule(pairs, labels),
        lookups=lookups,
        separate=separate,
        spend_usd=round(spend, 6) if include_cost else None,
        trial_only_missed=len(disc.trial_only_missed),
    )


# --------------------------------------------------------------------------- #
# Blinding
# --------------------------------------------------------------------------- #
def blinded(label: CaseLabel | None) -> bool:
    """True while a label can still arrive and none has: the case is open, or it is
    closed with a review of it pending (a disagreement review is only ever asked for a
    case the live path closed). Both arms' verdicts, actions and costs, and whether a
    review was requested, are then withheld from every viewer, a Super admin included,
    so nobody working or reviewing the case can learn either AI path's answer, or why
    the case was picked, from the trial page."""
    if label is None:
        return True
    return not label.classified and label.can_still_be_labelled


def blind(record: RunbookTrialRecord, label: CaseLabel | None, *, runbook_id: str,
          include_cost: bool) -> RunbookTrialRecordView:
    """One record as the records table shows it."""
    hidden = blinded(label)

    def arm(verdict: str | None, action: str | None, status: str | None, cost: float | None) -> RunbookTrialRecordArmView:
        if hidden:
            return RunbookTrialRecordArmView(hidden="until_closed")
        return RunbookTrialRecordArmView(
            verdict=verdict, action=action, status=status,  # type: ignore[arg-type]
            cost_usd=(float(cost) if cost is not None else None) if include_cost else None,
        )

    outcome = label.outcome if label is not None and label.classified else None
    return RunbookTrialRecordView(
        record_id=record.record_id, case_id=record.case_id,
        case_number=record.case_number or (label.case_number if label else ""),
        sampled_at=record.sampled_at, rule=record.rule,
        incumbent_kind=incumbent_kind(record.incumbent, runbook_id=runbook_id),  # type: ignore[arg-type]
        normal=arm(record.live.verdict, normal_action(record), record.live.status, record.live.cost_usd),
        with_trial=arm(record.shadow.verdict, record.shadow.action, record.shadow.status, record.shadow.cost_usd),
        people=outcome,  # type: ignore[arg-type]
        # Whether a review was asked is itself a hint while the review is pending.
        review_requested=None if hidden else bool(record.review_id),
        excluded=exclusion_of(record) is not None,
        exclusion_reason=exclusion_of(record),  # type: ignore[arg-type]
    )


__all__ = [
    "ALPHA_FINAL", "ALPHA_INTERIM", "FALSE_POSITIVE", "MAX_WAITING_SHARE",
    "MIN_CLASSIFIED_DISAGREEMENTS", "MIN_PAIRS", "MIN_RATE_N", "REVIEW_UNKNOWN", "TRUE_POSITIVE",
    "CaseLabel", "Discordance", "TrialFigures", "blind", "blinded", "discordance", "exclusion_of",
    "figures", "kind_of", "label_from_case", "labels_complete", "mcnemar_test", "normal_action",
    "reading", "resolve_seconds", "right_call", "share",
]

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

import math
import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Iterable, Mapping

from ..constants import TERMINAL_CASE_STATUSES
from ..models import (
    RunbookTrialArm,
    RunbookTrialBin,
    RunbookTrialBreakdownRow,
    RunbookTrialCalibrationBin,
    RunbookTrialCaseRef,
    RunbookTrialDayPoint,
    RunbookTrialDisagreements,
    RunbookTrialDistribution,
    RunbookTrialFunnelStep,
    RunbookTrialIncumbentRow,
    RunbookTrialLimits,
    RunbookTrialLookupStepRow,
    RunbookTrialLookupTotals,
    RunbookTrialMatrixCell,
    RunbookTrialMeta,
    RunbookTrialMetaView,
    RunbookTrialOutcomeArm,
    RunbookTrialPairedDifference,
    RunbookTrialPeople,
    RunbookTrialProgress,
    RunbookTrialReadingReason,
    RunbookTrialReadingView,
    RunbookTrialRecord,
    RunbookTrialRecordArmView,
    RunbookTrialRecordView,
    RunbookTrialReviews,
    RunbookTrialRuleRow,
    RunbookTrialSeparate,
    RunbookTrialShare,
    RunbookTrialSpend,
    RunbookTrialSpendRow,
    RunbookTrialStepUse,
    RunbookTrialTelemetry,
    RunbookTrialTest,
    RunbookTrialToolRow,
)
from . import stats
from .analyst_outcomes import analyst_confirmed_outcome
from .runbook_trial import (
    LOOKUP_TO_INVESTIGATOR_TOOL,
    TRIAL_TOOL_KINDS,
    TRIAL_TOOL_OTHER,
    days_running,
    incumbent_kind,
)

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
    #: Round 19: the review entry's own classification (``false_positive``,
    #: ``true_positive``, ``benign`` or ``unsure``), for the blind reviews figure.
    review_classification: str | None = None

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


def label_from_case(case: Any, *, review: str | None = None,
                    review_classification: str | None = None) -> CaseLabel:
    """The :class:`CaseLabel` of a stored case (``review`` from the auto-close review
    ledger, when the case has an entry)."""
    outcome, _source = analyst_confirmed_outcome(case)
    return CaseLabel(
        outcome=outcome if outcome in (FALSE_POSITIVE, TRUE_POSITIVE) else None,
        terminal=_status(case) in TERMINAL_CASE_STATUSES,
        review=review,
        resolve_seconds=resolve_seconds(case),
        case_number=str(getattr(case, "case_number", "") or ""),
        review_classification=review_classification or None,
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
        # Round 19 (D31, SPEC 4.7): the answers count only the cases that can be shown;
        # ``waiting`` is always 0 for one release.
        shown = [r for r in members if not blinded(labels.get(r.case_id))]
        disc = discordance(shown, labels)
        rows.append(RunbookTrialIncumbentRow(
            kind=kind, runbook_id=rid, version=version,  # type: ignore[arg-type]
            paired=len(members), discordant=len(disc.discordant), trial_right=disc.c,
            normal_right=disc.b, waiting=0, blinded=len(members) - len(shown),
        ))
    rows.sort(key=lambda row: (-row.paired, row.kind, row.runbook_id or "", row.version or 0))
    return rows[:MAX_INCUMBENT_ROWS]


def _per_rule(pairs: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel]) -> list[RunbookTrialRuleRow]:
    groups: dict[str, list[RunbookTrialRecord]] = defaultdict(list)
    for record in pairs:
        groups[record.rule or ""].append(record)
    rows = []
    for rule, members in groups.items():
        # Round 19 (D31, SPEC 4.7): the answers count only the cases that can be shown.
        shown = [r for r in members if not blinded(labels.get(r.case_id))]
        disc = discordance(shown, labels)
        rows.append(RunbookTrialRuleRow(
            rule=rule, paired=len(members), discordant=len(disc.discordant),
            trial_right=disc.c, normal_right=disc.b, blinded=len(members) - len(shown),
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


def tool_steps(tools: Mapping[str, int] | None) -> int | None:
    """An arm's tool steps: the sum of its tool calls by kind (None: not recorded)."""
    if tools is None:
        return None
    return sum(int(v or 0) for v in tools.values())


def blind(record: RunbookTrialRecord, label: CaseLabel | None, *, runbook_id: str,
          include_cost: bool, source_labels: Mapping[str, str] | None = None) -> RunbookTrialRecordView:
    """One record as the records table shows it. Round 19: every arm figure (verdict,
    action, status, cost, confidence, risk score, time, calls, tokens and tools) and
    the record's Lookup dry run counts are hidden while blinded, for every viewer; the
    record's attributes (day, tier, severity, source, entity kind) are not answers and
    are always shown. ``source_labels`` maps a source id to its display name (given
    only to a viewer with ``sources:read``)."""
    hidden = blinded(label)

    def arm(verdict: str | None, action: str | None, status: str | None, cost: float | None, *,
            confidence: float | None, risk: float | None, seconds: float | None, calls: int | None,
            tokens: int | None, tools: Mapping[str, int] | None) -> RunbookTrialRecordArmView:
        if hidden:
            return RunbookTrialRecordArmView(hidden="until_closed")
        return RunbookTrialRecordArmView(
            verdict=verdict, action=action, status=status,  # type: ignore[arg-type]
            cost_usd=(float(cost) if cost is not None else None) if include_cost else None,
            confidence=confidence, risk_score=risk, seconds=seconds, calls=calls, tokens=tokens,
            tool_steps=tool_steps(tools), tools=dict(tools) if tools is not None else None,
        )

    live, shadow = record.live, record.shadow
    outcome = label.outcome if label is not None and label.classified else None
    labels = source_labels or {}
    return RunbookTrialRecordView(
        record_id=record.record_id, case_id=record.case_id,
        case_number=record.case_number or (label.case_number if label else ""),
        sampled_at=record.sampled_at, rule=record.rule,
        incumbent_kind=incumbent_kind(record.incumbent, runbook_id=runbook_id),  # type: ignore[arg-type]
        normal=arm(live.verdict, normal_action(record), live.status, live.cost_usd,
                   confidence=live.confidence, risk=live.risk_score, seconds=live.seconds, calls=live.calls,
                   tokens=live.tokens, tools=live.tools),
        with_trial=arm(shadow.verdict, shadow.action, shadow.status, shadow.cost_usd,
                       confidence=shadow.confidence, risk=shadow.risk_score, seconds=shadow.seconds,
                       calls=shadow.calls, tokens=shadow.tokens, tools=shadow.tools),
        people=outcome,  # type: ignore[arg-type]
        # Whether a review was asked is itself a hint while the review is pending.
        review_requested=None if hidden else bool(record.review_id),
        excluded=exclusion_of(record) is not None,
        exclusion_reason=exclusion_of(record),  # type: ignore[arg-type]
        day=record.day, tier=record.tier, severity=record.severity, source_id=record.source_id,
        source_label=(labels.get(record.source_id) if record.source_id else None),
        entity_kind=record.entity_kind,
        # A dry run happens only when the normal path did not close the case, so its
        # counts are an answer and stay hidden while blinded.
        lookups=None if hidden else record.lookups,
    )


# --------------------------------------------------------------------------- #
# Round 19: cost withholding, progress and the telemetry (SPEC 4.6, 4.7)
# --------------------------------------------------------------------------- #
TRIAL_DAY_POINTS_MAX = 90
TRIAL_RULE_ROWS_MAX = 500
TRIAL_PROJECTION_DAYS = 7
TRIAL_RISK_DIFF = 0.5
NEEDED_SEARCH_MAX = 2_000
#: A percentile is given only from this many values.
P50_MIN_N = 3
P90_MIN_N = 10
#: The bin edges (lower inclusive, upper exclusive; the last bin open, except the
#: confidence and risk score bins, which close at their scale's top, inclusive).
BIN_EDGES: dict[str, tuple[float, ...]] = {
    "seconds": (0, 30, 60, 120, 300),
    "cost_usd": (0, 0.01, 0.05, 0.10, 0.50),
    "confidence": (0, 0.5, 0.6, 0.7, 0.8, 0.9),
    "risk_score": (0, 20, 40, 60, 80),
    "calls": (0, 2, 4, 8, 16),
    "tokens": (0, 2_000, 5_000, 10_000, 20_000),
    "tool_steps": (0, 1, 3, 6, 10),
    "resolve_seconds": (0, 900, 3_600, 14_400, 86_400),
}
_CLOSED_TOP = {"confidence": 1.0, "risk_score": 100.0}
NOT_RECORDED = "not_recorded"
ACTIONS = ("close", "escalate", "person")
VERDICTS = ("FALSE_POSITIVE", "TRUE_POSITIVE", "NEEDS_HUMAN", "none")
BREAKDOWN_KEYS = ("rule", "severity", "source", "entity_kind", "tier", "incumbent")
_LOOKUP_STATUSES = ("ok", "empty", "partial", "error", "not_applicable")


def withhold_counter_costs(counters: dict[str, Any]) -> dict[str, Any]:
    """The counters (as JSON) with every cost ``None``: the spend in all and each
    model's and role's cost (for a viewer without ``cost:view``)."""
    out = dict(counters)
    out["spend_usd"] = None
    for name in ("models", "roles"):
        out[name] = {k: {**dict(v), "cost_usd": None} for k, v in (counters.get(name) or {}).items()}
    return out


def meta_view(meta: RunbookTrialMeta, *, include_cost: bool) -> RunbookTrialMetaView:
    """A trial as the trial view shows it, its counters' costs withheld without
    ``cost:view``."""
    data = meta.model_dump(mode="json")
    if not include_cost:
        data["counters"] = withhold_counter_costs(data.get("counters") or {})
    return RunbookTrialMetaView.model_validate(data)


def _percentile(values: Iterable[float], q: float) -> float | None:
    """Linear interpolation between closest ranks (the method of
    ``engine.metrics.percentile``, which this module does not import because it imports
    the case manager): the vector 4, 9, 31, 62 gives p50 20.0 and p90 52.7."""
    items = sorted(float(v) for v in values)
    if not items:
        return None
    if len(items) == 1:
        return items[0]
    position = (len(items) - 1) * float(q)
    low = math.floor(position)
    high = min(low + 1, len(items) - 1)
    fraction = position - low
    return round(items[low] + (items[high] - items[low]) * fraction, 6)


def _bins(metric: str, normal: list[float], trial: list[float]) -> list[RunbookTrialBin]:
    edges = BIN_EDGES[metric]
    top = _CLOSED_TOP.get(metric)
    out: list[RunbookTrialBin] = []
    for index, low in enumerate(edges):
        high = edges[index + 1] if index + 1 < len(edges) else top
        last = index + 1 == len(edges)

        def inside(value: float, low: float = low, high: float | None = high, last: bool = last) -> bool:
            if value < low:
                return False
            if last:
                return True
            return high is None or value < high

        out.append(RunbookTrialBin(
            low=float(low), high=(float(high) if high is not None else None),
            normal=sum(1 for v in normal if inside(v)), trial=sum(1 for v in trial if inside(v)),
        ))
    return out


def distribution(metric: str, normal: list[float | None], trial: list[float | None]) -> RunbookTrialDistribution:
    """One metric's distribution per arm (``None`` values count as missing)."""
    n_values = [float(v) for v in normal if v is not None]
    t_values = [float(v) for v in trial if v is not None]

    def pct(values: list[float], q: float, minimum: int) -> float | None:
        return _percentile(values, q) if len(values) >= minimum else None

    return RunbookTrialDistribution(
        metric=metric,  # type: ignore[arg-type]
        n_normal=len(n_values), n_trial=len(t_values),
        missing_normal=len(normal) - len(n_values), missing_trial=len(trial) - len(t_values),
        p50_normal=pct(n_values, 0.5, P50_MIN_N), p90_normal=pct(n_values, 0.9, P90_MIN_N),
        p50_trial=pct(t_values, 0.5, P50_MIN_N), p90_trial=pct(t_values, 0.9, P90_MIN_N),
        bins=_bins(metric, n_values, t_values),
    )


def _smallest(predicate: Callable[[int], bool], start: int) -> int | None:
    """The smallest value from ``start`` to ``start + NEEDED_SEARCH_MAX`` (both included)
    for which ``predicate`` holds, or None when it holds for none of them.

    Found by binary search, which gives the answer a value-by-value scan gives as long as
    the predicate is monotone in the window: false up to some value, true from it on.
    Every caller passes "exact McNemar p below alpha" for a pair whose smaller cell stays
    fixed while the other one grows (:func:`needed_for_ahead` grows ``c`` from ``b + 1``,
    :func:`needed_for_behind` grows ``b`` from ``c + 1``, and the smallest one-sided count
    grows ``k`` in ``(0, k)`` from 1), and that p never rises as the larger cell grows:

    * With the smaller cell fixed at ``k`` and ``n = b + c``, the tail is ``P(X <= k)`` for
      ``X`` the number of heads in ``n`` fair coin tosses. One more toss adds a head with
      chance one half, so the tail over ``n + 1`` tosses is the tail over ``n`` less half
      the chance of exactly ``k`` heads in ``n``: ``P(X' <= k) = P(X <= k) - P(X = k) / 2``.
      The exact tail falls with every step.
    * ``stats.mcnemar_exact`` turns the exact tail into a float with one correctly rounded
      integer division. Rounding to the nearest float never puts two numbers in the
      opposite order, so the float tail never rises (two steps can round to the same
      float, and a tail below the smallest float rounds to 0.0).
    * Doubling a float is exact and ``min(1, x)`` keeps the order, so p never rises, and
      "p below alpha" is false up to some value and true from it on.

    The window and the None past it are the scan's. The search treats the value just past
    the window as true without testing it, so it tests at most
    ``ceil(log2(NEEDED_SEARCH_MAX + 2))`` values (11) instead of up to 2,001, each one an
    exact McNemar over up to about 6,000 tosses."""
    low = int(start)
    past = low + NEEDED_SEARCH_MAX + 1
    high = past
    # Every value below ``low`` is false, ``high`` is true (or the value past the window).
    while low < high:
        middle = (low + high) // 2
        if predicate(middle):
            high = middle
        else:
            low = middle + 1
    return None if low == past else low


def needed_for_ahead(b: int, *, before_target: bool) -> int | None:
    """The smallest number of classified disagreements the trial must be right on
    (``c``) for "Trial ahead" while the normal investigation is right on ``b``:
    before the target the larger of the smallest ``c > b`` with exact p below 0.01 and
    the minimum of classified disagreements less ``b``; from the target the smallest
    ``c > b`` with p below 0.05. None past the search bound."""
    alpha = ALPHA_INTERIM if before_target else ALPHA_FINAL
    found = _smallest(lambda c: stats.mcnemar_exact(b, c) < alpha, b + 1)
    if found is None:
        return None
    if before_target:
        return max(found, MIN_CLASSIFIED_DISAGREEMENTS - int(b))
    return found


def needed_for_behind(c: int, *, alpha: float) -> int | None:
    """The smallest ``b > c`` with exact p below ``alpha`` (no minimum applies)."""
    return _smallest(lambda b: stats.mcnemar_exact(b, c) < alpha, c + 1)


def _day_add(day: str, days: int) -> str:
    try:
        return (date.fromisoformat(day[:10]) + timedelta(days=int(days))).isoformat()
    except ValueError:
        return ""


def progress_of(
    trial: RunbookTrialMeta,
    records: Iterable[RunbookTrialRecord],
    labels: Mapping[str, CaseLabel],
    disc: Discordance,
    test: RunbookTrialTest,
    *,
    now: datetime,
    today: str,
    start_day: str,
    records_full: bool,
) -> RunbookTrialProgress:
    """The progress toward the target and the projection (SPEC 4.6, pure). Days are
    operator days (``today`` and the trial's ``start_day``)."""
    records = [r for r in records if r.trial_id == trial.trial_id]
    pairs = [r for r in records if kind_of(r) == "paired"]
    paired = len(pairs)
    target = int(trial.settings.target_pairs)
    running = days_running(trial, now)
    window = min(TRIAL_PROJECTION_DAYS, running + 1)
    recent_days = {_day_add(today, -offset) for offset in range(window)}
    recent = sum(1 for r in pairs if r.day in recent_days)
    per_day = round(recent / window, 4) if window > 0 else None
    remaining = max(0, target - paired)
    sampling_end = _day_add(start_day, int(trial.settings.max_days))
    out = RunbookTrialProgress(
        paired=paired, target_pairs=target, days_running=running, min_days=int(trial.settings.min_days),
        max_days=int(trial.settings.max_days), classified=disc.b + disc.c,
        classified_needed=MIN_CLASSIFIED_DISAGREEMENTS if paired < target else 0,
        discordant=len(disc.discordant), disagreement_rate=share(len(disc.discordant), paired),
        paired_last_7_days=recent, window_days=window, per_day=per_day, remaining_pairs=remaining,
        min_days_day=_day_add(start_day, int(trial.settings.min_days)), sampling_ends_day=sampling_end,
        alpha=test.alpha, interim=test.interim,
        smallest_one_sided=_smallest(lambda k: stats.mcnemar_exact(0, k) < test.alpha, 1) or 0,
        needed_c_for_ahead=needed_for_ahead(disc.b, before_target=paired < target),
        needed_b_for_behind=needed_for_behind(disc.c, alpha=test.alpha),
    )
    if trial.phase == "ended":
        out.projection = "ended"
    elif trial.phase == "complete":
        out.projection = "sampling_stopped"
        out.sampling_stopped_reason = "record_bound" if records_full else "max_days"
    elif remaining == 0:
        out.projection = "reached"
    elif not per_day:
        out.projection = "no_recent_pairs"
    else:
        days = math.ceil(remaining / per_day)
        projected = _day_add(today, days)
        out.projected_target_day = projected
        if sampling_end and projected > sampling_end:
            out.projection = "after_max_days"
            try:
                left = (date.fromisoformat(sampling_end) - date.fromisoformat(today[:10])).days
            except ValueError:
                left = 0
            out.projected_paired_at_end = paired + math.floor(per_day * max(0, left))
        else:
            out.projection = "on_track"
    return out


def _arm_values(record: RunbookTrialRecord, arm: str) -> dict[str, Any]:
    if arm == "normal":
        live = record.live
        return {
            "action": normal_action(record), "verdict": live.verdict, "confidence": live.confidence,
            "risk_score": live.risk_score, "seconds": live.seconds, "cost_usd": live.cost_usd,
            "calls": live.calls, "tokens": live.tokens, "tools": live.tools,
        }
    shadow = record.shadow
    return {
        "action": shadow.action, "verdict": shadow.verdict, "confidence": shadow.confidence,
        "risk_score": shadow.risk_score, "seconds": shadow.seconds, "cost_usd": shadow.cost_usd,
        "calls": shadow.calls, "tokens": shadow.tokens, "tools": shadow.tools,
    }


def _verdict_key(verdict: Any) -> str:
    value = str(verdict or "").upper()
    return value if value in VERDICTS[:3] else "none"


def _outcome_arm(arm: str, classified: list[RunbookTrialRecord],
                 labels: Mapping[str, CaseLabel]) -> RunbookTrialOutcomeArm:
    out = RunbookTrialOutcomeArm(arm=arm)  # type: ignore[arg-type]
    right = agreed = 0
    for record in classified:
        label = labels[record.case_id]
        values = _arm_values(record, arm)
        closes = _closes(values["action"])
        out.classified += 1
        if label.outcome == FALSE_POSITIVE:
            out.false_positive += 1
            if closes:
                out.closed_false_positive += 1
            else:
                out.not_closed_false_positive += 1
        else:
            out.threat += 1
            if closes:
                out.closed_threat += 1
            else:
                out.not_closed_threat += 1
        if right_call(values["action"], label.outcome):
            right += 1
        if _verdict_label(values["verdict"]) == label.outcome:
            agreed += 1
    out.right_calls = share(right, out.classified)
    out.agreed = share(agreed, out.classified)
    out.missed_threat_rate = share(out.closed_threat, out.threat)
    out.extra_work_rate = share(out.not_closed_false_positive, out.false_positive)
    return out


def _breakdown_key(record: RunbookTrialRecord, key: str, runbook_id: str) -> str:
    if key == "rule":
        return record.rule or NOT_RECORDED
    if key == "severity":
        return record.severity or NOT_RECORDED
    if key == "source":
        return record.source_id or NOT_RECORDED
    if key == "entity_kind":
        return record.entity_kind or NOT_RECORDED
    if key == "tier":
        return str(record.tier) if record.tier is not None else NOT_RECORDED
    return incumbent_kind(record.incumbent, runbook_id=runbook_id)


def breakdown(pairs: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel], key: str, *,
              runbook_id: str, source_labels: Mapping[str, str] | None = None) -> list[RunbookTrialBreakdownRow]:
    """One breakdown (SPEC 4.6 rows 14 to 17): ``paired`` and ``blinded`` over every
    paired case, every answer field over the paired cases that can be shown."""
    groups: dict[str, list[RunbookTrialRecord]] = defaultdict(list)
    for record in pairs:
        groups[_breakdown_key(record, key, runbook_id)].append(record)
    rows: list[RunbookTrialBreakdownRow] = []
    names = source_labels or {}
    for value, members in groups.items():
        shown = [r for r in members if not blinded(labels.get(r.case_id))]
        disc = discordance(shown, labels)
        label = names.get(value, value) if key == "source" else value
        rows.append(RunbookTrialBreakdownRow(
            key=value, label=label, paired=len(members), blinded=len(members) - len(shown), shown=len(shown),
            discordant=len(disc.discordant), trial_right=disc.c, normal_right=disc.b,
            unlabelled=disc.unlabelled,
            normal_close=sum(1 for r in shown if _closes(normal_action(r))),
            trial_close=sum(1 for r in shown if _closes(r.shadow.action)),
        ))
    rows.sort(key=lambda row: (-row.paired, row.key))
    return rows


def _day_list(start_day: str, end_day: str) -> list[str]:
    try:
        first = date.fromisoformat(start_day[:10])
        last = date.fromisoformat(end_day[:10])
    except ValueError:
        return []
    if last < first:
        return []
    count = (last - first).days + 1
    return [(first + timedelta(days=offset)).isoformat() for offset in range(count)]


def trial_days(start_day: str, end_day: str) -> tuple[list[str], bool]:
    """The operator days of a trial from its first day to ``end_day``, the newest
    :data:`TRIAL_DAY_POINTS_MAX`, and whether older ones were left out."""
    days = _day_list(start_day, end_day)
    if len(days) > TRIAL_DAY_POINTS_MAX:
        return days[-TRIAL_DAY_POINTS_MAX:], True
    return days, False


def day_points(trial: RunbookTrialMeta, records: list[RunbookTrialRecord], labels: Mapping[str, CaseLabel],
               days: list[str], day_docs: Mapping[str, Any], *, today: str,
               ring_days: int = 120) -> list[RunbookTrialDayPoint]:
    """The day series (SPEC 4.6 row 18): ring counts from the day documents (``None``
    once the day left the ring), record counts per day, ``discordant`` over the cases
    that can be shown only, and the day's stored reading snapshot. No spend."""
    by_day: dict[str, list[RunbookTrialRecord]] = defaultdict(list)
    for record in records:
        by_day[record.day].append(record)
    try:
        today_ord = date.fromisoformat(today[:10]).toordinal()
    except ValueError:
        today_ord = None
    out: list[RunbookTrialDayPoint] = []
    for day in days:
        doc = day_docs.get(day)
        try:
            age = (today_ord - date.fromisoformat(day).toordinal()) if today_ord is not None else 0
        except ValueError:
            age = ring_days
        in_ring = doc is not None and not bool(getattr(doc, "foreign", False)) and 0 <= age < ring_days
        entry = (getattr(doc, "trials", {}) or {}).get(trial.trial_id) if in_ring else None
        entry = entry or {}
        members = by_day.get(day, [])
        pairs = [r for r in members if kind_of(r) == "paired"]
        shown = [r for r in pairs if not blinded(labels.get(r.case_id))]
        snap = entry.get("snap") if isinstance(entry.get("snap"), Mapping) else None
        point = RunbookTrialDayPoint(
            day=day, in_ring=in_ring,
            recorded=len(members), paired=len(pairs),
            excluded=sum(1 for r in members if kind_of(r) == "excluded"),
            blinded=len(pairs) - len(shown),
            discordant=sum(1 for r in shown if _closes(normal_action(r)) != _closes(r.shadow.action)),
        )
        if in_ring:
            point.population = int(entry.get("population", 0) or 0)
            point.sampled = int(entry.get("sampled", 0) or 0)
            point.shadows = int(entry.get("shadows", 0) or 0)
            point.identical = int(entry.get("identical", 0) or 0)
            point.skipped = {str(k): int(v or 0) for k, v in (entry.get("skipped") or {}).items()}
            point.cap_reached = bool(entry.get("cap_reached"))
        if snap is not None:
            reading = snap.get("reading")
            point.reading = reading if reading in (
                "trial_behind", "not_enough_evidence", "trial_ahead", "no_clear_difference") else None
            point.reading_paired = int(snap.get("paired", 0) or 0)
            point.b = int(snap.get("b", 0) or 0)
            point.c = int(snap.get("c", 0) or 0)
        out.append(point)
    return out


def _lookup_steps(definition: Any) -> list[Any]:
    return [s for s in (getattr(definition, "steps", None) or [])
            if getattr(s, "kind", "") == "lookup" and getattr(s, "lookup", None) is not None]


def telemetry(
    trial: RunbookTrialMeta,
    records: Iterable[RunbookTrialRecord],
    labels: Mapping[str, CaseLabel],
    *,
    now: datetime,
    today: str,
    start_day: str,
    days: list[str],
    days_truncated: bool,
    day_docs: Mapping[str, Any],
    definition: Any | None,
    include_cost: bool,
    limits: RunbookTrialLimits,
    source_labels: Mapping[str, str] | None = None,
) -> RunbookTrialTelemetry:
    """Every telemetry figure of one trial (SPEC 4.6, pure). Hidden cases' answers
    count only in the whole-trial totals (SPEC 4.7)."""
    records = [r for r in records if r.trial_id == trial.trial_id]
    base = figures(trial, records, labels, now=now, include_cost=include_cost)
    pairs = [r for r in records if kind_of(r) == "paired"]
    shown = [r for r in pairs if not blinded(labels.get(r.case_id))]
    hidden = len(pairs) - len(shown)
    classified = [r for r in pairs if (labels.get(r.case_id) or CaseLabel()).classified]
    disc = discordance(pairs, labels)
    out = RunbookTrialTelemetry(
        runbook_id=trial.runbook_id, trial_id=trial.trial_id, version=trial.version,
        cost_withheld=not include_cost, paired=len(pairs), blinded=hidden, test=base.test,
    )
    # Funnel (whole trial).
    counters = trial.counters
    separate = base.separate
    sampled = int(counters.sampled)
    recorded = int(counters.recorded)
    identical = int(separate.identical_by_construction)
    out.funnel = [
        RunbookTrialFunnelStep(key="matched", count=int(counters.population)),
        RunbookTrialFunnelStep(key="sampled", count=sampled, of=int(counters.population),
                               reasons=dict(sorted(counters.skipped.items()))),
        RunbookTrialFunnelStep(key="identical", count=identical, of=sampled),
        RunbookTrialFunnelStep(key="recorded", count=recorded, of=sampled),
        RunbookTrialFunnelStep(key="not_recorded", count=max(0, sampled - identical - recorded), of=sampled),
        RunbookTrialFunnelStep(key="left_out", count=sum(separate.excluded.values()), of=recorded,
                               reasons=dict(separate.excluded)),
        RunbookTrialFunnelStep(key="running", count=int(separate.pending), of=recorded),
        RunbookTrialFunnelStep(key="not_consulted", count=int(separate.not_consulted), of=recorded),
        RunbookTrialFunnelStep(key="paired", count=len(pairs), of=recorded),
        RunbookTrialFunnelStep(key="disagreed", count=len(disc.discordant), of=len(pairs)),
        RunbookTrialFunnelStep(key="classified", count=disc.b + disc.c, of=len(disc.discordant),
                               reasons={"waiting": disc.waiting, "unlabelled": disc.unlabelled}),
    ]
    # Outcomes (classified only) and the paired difference.
    out.normal_outcomes = _outcome_arm("normal", classified, labels)
    out.trial_outcomes = _outcome_arm("trial", classified, labels)
    out.paired_difference = RunbookTrialPairedDifference(
        classified=disc.b + disc.c, b=disc.b, c=disc.c, difference=disc.c - disc.b,
    )
    # Verdict against decision and the matrices (shown cases only).
    vd = Counter()
    action_cells: Counter[tuple[str, str]] = Counter()
    verdict_cells: Counter[tuple[str, str]] = Counter()
    for record in shown:
        same_verdict = str(record.live.verdict or "").upper() == str(record.shadow.verdict or "").upper()
        same_decision = _closes(normal_action(record)) == _closes(record.shadow.action)
        vd[f"{'same' if same_verdict else 'different'}_verdict_{'same' if same_decision else 'different'}_decision"] += 1
        action_cells[(str(normal_action(record)), str(record.shadow.action))] += 1
        verdict_cells[(_verdict_key(record.live.verdict), _verdict_key(record.shadow.verdict))] += 1
    out.verdict_decision = {
        key: int(vd.get(key, 0)) for key in (
            "same_verdict_same_decision", "same_verdict_different_decision",
            "different_verdict_same_decision", "different_verdict_different_decision",
        )
    }
    out.verdict_decision_hidden = hidden
    out.action_matrix = [RunbookTrialMatrixCell(normal=a, trial=b, count=int(action_cells.get((a, b), 0)))
                         for a in ACTIONS for b in ACTIONS]
    out.verdict_matrix = [RunbookTrialMatrixCell(normal=a, trial=b, count=int(verdict_cells.get((a, b), 0)))
                          for a in VERDICTS for b in VERDICTS]
    out.matrix_n = len(shown)
    out.matrix_hidden = hidden
    # Distributions (shown cases only; cost only with cost:view).
    metrics = ["seconds", "cost_usd", "confidence", "risk_score", "calls", "tokens", "tool_steps"]
    if not include_cost:
        metrics.remove("cost_usd")
    for metric in metrics:
        normal_values: list[float | None] = []
        trial_values: list[float | None] = []
        for record in shown:
            for arm, bucket in (("normal", normal_values), ("trial", trial_values)):
                values = _arm_values(record, arm)
                value = tool_steps(values["tools"]) if metric == "tool_steps" else values[metric]
                bucket.append(float(value) if value is not None else None)
        out.distributions.append(distribution(metric, normal_values, trial_values))
    # Calibration (classified only) and risk differences (shown only).
    edges = BIN_EDGES["confidence"]
    for index, low in enumerate(edges):
        high = edges[index + 1] if index + 1 < len(edges) else 1.0
        last = index + 1 == len(edges)

        def inside(value: float, low: float = low, high: float = high, last: bool = last) -> bool:
            return value >= low and (value <= high if last else value < high)

        cell = RunbookTrialCalibrationBin(low=float(low), high=float(high))
        n_right = t_right = 0
        for record in classified:
            outcome = labels[record.case_id].outcome
            if inside(float(record.live.confidence or 0.0)):
                cell.normal_classified += 1
                n_right += 1 if right_call(normal_action(record), outcome) else 0
            if inside(float(record.shadow.confidence or 0.0)):
                cell.trial_classified += 1
                t_right += 1 if right_call(record.shadow.action, outcome) else 0
        cell.normal_right = share(n_right, cell.normal_classified)
        cell.trial_right = share(t_right, cell.trial_classified)
        out.calibration.append(cell)
    out.risk_differs = sum(
        1 for r in shown if abs(float(r.live.risk_score or 0.0) - float(r.shadow.risk_score or 0.0)) > TRIAL_RISK_DIFF
    )
    # Tool use (shown only).
    normal_recorded = [r for r in shown if r.live.tools is not None]
    trial_recorded = [r for r in shown if r.shadow.tools is not None]
    for tool in (*TRIAL_TOOL_KINDS, TRIAL_TOOL_OTHER):
        row = RunbookTrialToolRow(
            tool=tool,
            trial_cases=share(sum(1 for r in trial_recorded if int((r.shadow.tools or {}).get(tool, 0)) > 0),
                              len(trial_recorded)),
            trial_calls=sum(int((r.shadow.tools or {}).get(tool, 0)) for r in trial_recorded),
        )
        if normal_recorded:
            row.normal_cases = share(sum(1 for r in normal_recorded if int((r.live.tools or {}).get(tool, 0)) > 0),
                                     len(normal_recorded))
            row.normal_calls = sum(int((r.live.tools or {}).get(tool, 0)) for r in normal_recorded)
        out.tools.append(row)
    # Step use (phase 1: the tool kind a Lookup step names) and Lookups by step.
    steps = _lookup_steps(definition)
    for step in steps:
        lookup_tool = str(getattr(step.lookup, "tool", "") or "")
        investigator_tool = LOOKUP_TO_INVESTIGATOR_TOOL.get(lookup_tool)
        used = None
        if investigator_tool is not None:
            used = share(sum(1 for r in trial_recorded if int((r.shadow.tools or {}).get(investigator_tool, 0)) > 0),
                         len(trial_recorded))
        out.step_use.append(RunbookTrialStepUse(
            step_id=str(step.id), title=str(getattr(step, "title", "") or ""), lookup_tool=lookup_tool,
            investigator_tool=investigator_tool, used=used,
        ))
    titles = {str(step.id): str(getattr(step, "title", "") or "") for step in steps}
    order = [str(step.id) for step in steps]
    keys = [k for k in order if k in counters.lookup_steps] + sorted(
        k for k in counters.lookup_steps if k not in order)
    for key in keys:
        cell = counters.lookup_steps.get(key) or {}
        out.lookups.append(RunbookTrialLookupStepRow(
            step_id=key, title=titles.get(key, ""),
            **{name: int(cell.get(name, 0) or 0) for name in _LOOKUP_STATUSES},
        ))
    # Breakdowns (attributes count all; answers only the shown cases).
    for key in BREAKDOWN_KEYS:
        rows = breakdown(pairs, labels, key, runbook_id=trial.runbook_id, source_labels=source_labels)
        if key == "rule":
            out.rules_total = len(rows)
            out.rules_truncated = len(rows) > TRIAL_RULE_ROWS_MAX
            rows = rows[:TRIAL_RULE_ROWS_MAX]
        out.breakdowns[key] = rows
    # Day series.
    out.days = day_points(trial, records, labels, days, day_docs, today=today)
    out.days_truncated = days_truncated
    # Spend (whole trial; costs only with cost:view).
    spend = float(sum(float(r.shadow.cost_usd or 0.0) for r in records))
    per_paired = (spend / len(pairs)) if pairs else None
    remaining = max(0, int(trial.settings.target_pairs) - len(pairs))

    def rows_of(cells: Mapping[str, Any]) -> list[RunbookTrialSpendRow]:
        items = sorted(cells.items(), key=lambda kv: (-float(kv[1].cost_usd or 0.0), kv[0]))
        return [RunbookTrialSpendRow(name=name, calls=int(cell.calls), tokens=int(cell.tokens),
                                     cost_usd=round(float(cell.cost_usd), 6) if include_cost else None)
                for name, cell in items]

    out.spend = RunbookTrialSpend(
        spend_usd=round(spend, 6) if include_cost else None,
        per_paired_usd=round(per_paired, 6) if include_cost and per_paired is not None else None,
        projected_to_target_usd=(round(per_paired * remaining, 6)
                                 if include_cost and per_paired is not None else None),
        by_model=rows_of(counters.models), by_role=rows_of(counters.roles),
    )
    out.limits = limits
    # Blind reviews.
    reviews = RunbookTrialReviews()
    classes: Counter[str] = Counter()
    for record in records:
        if not record.review_id:
            continue
        reviews.requested += 1
        label = labels.get(record.case_id) or CaseLabel()
        if label.review == "pending":
            reviews.pending += 1
        elif label.review == "completed":
            reviews.completed += 1
            if label.review_classification:
                classes[label.review_classification] += 1
            if label.classified:
                if right_call(record.shadow.action, label.outcome):
                    reviews.trial_right += 1
                elif right_call(normal_action(record), label.outcome):
                    reviews.normal_right += 1
        elif label.review == "expired":
            reviews.expired += 1
    reviews.classifications = {name: int(classes.get(name, 0))
                               for name in ("false_positive", "true_positive", "benign", "unsure")}
    out.reviews = reviews
    # People resolve time (the cases the normal investigation sent to a person).
    people = [
        labels[r.case_id].resolve_seconds for r in pairs
        if not _closes(normal_action(r)) and r.case_id in labels and labels[r.case_id].terminal
        and labels[r.case_id].resolve_seconds is not None
    ]
    out.people_resolve = distribution("resolve_seconds", list(people), [])
    return out


__all__ = [
    "ALPHA_FINAL", "ALPHA_INTERIM", "BIN_EDGES", "BREAKDOWN_KEYS", "NOT_RECORDED", "P50_MIN_N", "P90_MIN_N",
    "TRIAL_DAY_POINTS_MAX", "TRIAL_RULE_ROWS_MAX", "breakdown", "day_points", "distribution", "meta_view",
    "needed_for_ahead", "needed_for_behind", "progress_of", "telemetry", "tool_steps", "trial_days",
    "withhold_counter_costs",
    "FALSE_POSITIVE", "MAX_WAITING_SHARE",
    "MIN_CLASSIFIED_DISAGREEMENTS", "MIN_PAIRS", "MIN_RATE_N", "REVIEW_UNKNOWN", "TRUE_POSITIVE",
    "CaseLabel", "Discordance", "TrialFigures", "blind", "blinded", "discordance", "exclusion_of",
    "figures", "kind_of", "label_from_case", "labels_complete", "mcnemar_test", "normal_action",
    "reading", "resolve_seconds", "right_call", "share",
]

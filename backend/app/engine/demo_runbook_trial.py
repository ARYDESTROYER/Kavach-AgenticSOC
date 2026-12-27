"""Round 17 runbook trials: the Demo-only trial fixture (critique 5).

The runbook library is the REAL store and is read only while Demo Mode is on (D45), so a
trial can never be started there. To show the feature, a Demo enable builds:

* one Demo operator runbook, an operator copy of the built-in scanning and
  reconnaissance runbook with one more line of guidance for known scanners, version 1 in
  review, held in memory on the Demo stack (:func:`demo_trial_runbook`), never written to
  the library. :class:`DemoRunbookLibraryView` adds it to what the library and detail
  routes and the Demo trial service read while that Demo stack is the active one; every
  other runbook is the real library, unchanged, and every write still goes to the real
  store, which refuses it in Demo Mode;
* one trial of that version on the Demo stack's own ``runbook_trials`` store (the Demo
  KV), with one record per seeded scanning case created since the trial started
  (:func:`demo_trial_records`). The normal arm is the seeded case as it stands (its
  verdict, its action and what ``decide()`` run offline on it gives, read-only through
  ``replay.scoring.offline_decision``); the trial arm is illustrative, built
  deterministically from the case, at no cost (the Demo model is $0). People's labels
  are read from the seeded cases when the figures are computed, as for a real trial.

Round 19 adds, for the telemetry and the Move back to trial path (SPEC section 6):

* the records spread over the trial's days (each record's day from its place in the
  population, its time of day from its rank, never before its case was created), with
  the Round 19 record fields (severity, source, entity kind, calls, tokens and tool
  kinds per arm) and the trial's spend by model and role and its Lookup dry run by step;
* one day document per day of the trial (matched, sampled, separate investigations,
  benign shortcuts, a few skips and one day the trial's cap was reached) with that
  day's reading snapshot, computed over the records up to that day with today's seeded
  labels;
* two display-only operator runbooks (:func:`demo_display_runbooks`), held in the Demo
  view only and left out of its published catalog, so neither guides nor matches a Demo
  case and no Demo pin changes: ``brute-force-tuned`` (two published versions, for the
  Trial a change chooser and the Move back to trial dialog) and
  ``phishing-sender-checks`` (a published version and an eligible draft, for the draft's
  Start trial dialog).

Real trials are never touched: the real store, the real library and the real trial
service are not read or written here, and the real service pauses while Demo Mode is
on. ``decide()`` is reached only read-only, through ``replay.scoring.offline_decision``
(#3); no case is written.
"""

from __future__ import annotations

import hashlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Mapping

from ..models import (
    RunbookRef,
    RunbookTrialCounters,
    RunbookTrialSpendCell,
    RunbookTrialIncumbent,
    RunbookTrialLiveArm,
    RunbookTrialLookupCounts,
    RunbookTrialMeta,
    RunbookTrialRecord,
    RunbookTrialSettings,
    RunbookTrialShadowArm,
)

logger = logging.getLogger("tlsoc.engine.demo_runbook_trial")

#: The Demo operator runbook in trial, and the built-in it copies (and would replace
#: once published).
DEMO_TRIAL_RUNBOOK_ID = "scanner-triage-tuned"
DEMO_TRIAL_BASE_ID = "scanning-reconnaissance"
DEMO_TRIAL_TITLE = "Scanner triage with the approved scanner list"
DEMO_TRIAL_SUMMARY = (
    "Scanning and reconnaissance, tuned: the investigator checks the approved scanner "
    "list and the assessment calendar before anything else."
)
#: The guidance the copy adds to its first check (what the trial measures).
DEMO_TRIAL_BENIGN_LINE = (
    "the source is on the approved scanner list, or it touched under 50 hosts with no "
    "successful request and no file or process created."
)
#: Who wrote the version and who started its trial (two Demo SOC team members, so the
#: second approver rule reads naturally).
DEMO_TRIAL_AUTHOR = "meera.pillai"
DEMO_TRIAL_STARTER = "asha.iyer"
#: How long ago the Demo trial started (past the default 14 day minimum).
DEMO_TRIAL_DAYS = 18
#: The Demo trial's cap on cases a day before its records are laid out (an operator can
#: choose up to 1,000 in Settings). The seed then sets the trial's cap to the separate
#: investigations of the day the Demo shows it reached (:func:`demo_trial_cap`), so the
#: seeded burst of scanner cases is sampled whole and that day holds exactly the cap.
DEMO_TRIAL_MAX_CASES_PER_DAY = 60
#: How many of the seeded cases the router would have closed on its benign shortcut
#: (a pair the runbook cannot change: shown apart, at no cost).
DEMO_IDENTICAL = 4
#: Round 19: the hours of the day (UTC) the Demo records are spread over, and the skips
#: seeded on every third day that has records (review DEMO-3: never on a day before the
#: Demo's cases existed).
DEMO_DAY_HOURS = (8, 20)
DEMO_ABOVE_RATE_EVERY = 3
DEMO_ABOVE_RATE_SKIPS = 2
#: The blind review's record is sampled at most this many hours before Demo start, so
#: its review waits in the queue (inside the review's expiry) as a real one would.
DEMO_REVIEW_PICK_HOURS = 6
#: A record is sampled at least this many minutes after its case was created (a trial
#: samples a case after its first investigation, never before the case exists).
DEMO_SAMPLED_AFTER_MINUTES = 3
DEMO_MODEL = "demo-model"
#: Round 19: the two display-only operator runbooks (never in the Demo's published
#: catalog, so they never guide or match a Demo case).
DEMO_TUNED_ID = "brute-force-tuned"
DEMO_TUNED_BASE_ID = "brute-force-password-spray"
DEMO_TUNED_TITLE = "Brute force with lockout checks"
DEMO_SENDER_ID = "phishing-sender-checks"
DEMO_SENDER_BASE_ID = "phishing-suspicious-email"
DEMO_SENDER_TITLE = "Phishing with sender checks"
DEMO_DISPLAY_ONLY: frozenset[str] = frozenset({DEMO_TUNED_ID, DEMO_SENDER_ID})


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _rank(seed: int, salt: str, case_id: str) -> str:
    return hashlib.sha256(f"demo-trial:{seed}:{salt}:{case_id}".encode("utf-8")).hexdigest()


def demo_trial_rules() -> list[str]:
    """The rules the Demo copy names: the built-in's own and every Demo rule the Demo
    overlay maps to the built-in, so the copy matches what the built-in matches in the
    Demo, by rule (a criterion known before the verdict, critique 3)."""
    from .demo_runtime import demo_rule_runbooks
    from .runbook_model import builtin_runbook

    base = builtin_runbook(DEMO_TRIAL_BASE_ID)
    own = list(base.definition.applies_when.rule_ids) if base is not None else []
    extra = sorted(rule for rule, rid in demo_rule_runbooks().items() if rid == DEMO_TRIAL_BASE_ID)
    return list(dict.fromkeys([*extra, *own]))


def demo_trial_definition() -> Any:
    """The Demo copy's definition: the built-in's, with the Demo rules, its own id and
    title, and one more line of benign guidance on its first check."""
    from .runbook_model import builtin_runbook

    base = builtin_runbook(DEMO_TRIAL_BASE_ID)
    if base is None:  # pragma: no cover - the built-in ships with the package
        raise LookupError(DEMO_TRIAL_BASE_ID)
    defn = base.definition.model_copy(deep=True)
    steps = list(defn.steps)
    for index, step in enumerate(steps):
        if step.kind == "check":
            benign = (step.benign_if or "").rstrip(".")
            joined = f"{benign}; or {DEMO_TRIAL_BENIGN_LINE}" if benign else DEMO_TRIAL_BENIGN_LINE
            steps[index] = step.model_copy(update={"benign_if": joined[:1].upper() + joined[1:]})
            break
    return defn.model_copy(update={
        "id": DEMO_TRIAL_RUNBOOK_ID,
        "title": DEMO_TRIAL_TITLE,
        "summary": DEMO_TRIAL_SUMMARY,
        "owner": "SOC detection engineering",
        "steps": steps,
        "applies_when": defn.applies_when.model_copy(update={"rule_ids": demo_trial_rules()}),
    })


def demo_trial_runbook(now: datetime) -> Any:
    """The Demo operator runbook (a ``StoredRunbook``): version 1 in review, written by
    :data:`DEMO_TRIAL_AUTHOR` before the trial started."""
    from ..stores.runbook_library import StoredRunbook
    from .runbook_catalog import new_version, with_editors
    from .runbook_model import builtin_runbook

    base = builtin_runbook(DEMO_TRIAL_BASE_ID)
    written = now - timedelta(days=DEMO_TRIAL_DAYS, hours=3)
    version = new_version(demo_trial_definition(), number=1, state="in_review",
                          author=DEMO_TRIAL_AUTHOR, now=_iso(written))
    version = version.model_copy(update={"submitted_by": DEMO_TRIAL_AUTHOR, "submitted_at": _iso(written)})
    doc = StoredRunbook(
        id=DEMO_TRIAL_RUNBOOK_ID, origin="operator", versions=[version],
        replaces=DEMO_TRIAL_BASE_ID,
        derived_from=RunbookRef(id=DEMO_TRIAL_BASE_ID, version=base.version if base is not None else 1),
        created_at=_iso(written), created_by=DEMO_TRIAL_AUTHOR,
        updated_at=_iso(written), updated_by=DEMO_TRIAL_AUTHOR,
    )
    return with_editors(doc, 1, [DEMO_TRIAL_AUTHOR])


class DemoRunbookLibraryView:
    """The runbook library as the active Demo stack shows it: the real library plus the
    Demo runbooks the stack holds in memory (critique 5). Reads only: ``get``,
    ``require``, ``list_rows``, ``read_index``, ``published_catalog``, ``count`` and
    (Round 21) ``manual_catalog`` add the Demo runbooks; every other attribute is the
    real library's (its writes refuse in Demo Mode, ``409 runbook_demo_readonly``)."""

    def __init__(self, real: Any, extra: Mapping[str, Any],
                 display_only: frozenset[str] = DEMO_DISPLAY_ONLY) -> None:
        self._real = real
        self._extra = dict(extra)
        #: Round 19: Demo runbooks shown in the library only, never in the published
        #: catalog (they guide and match no Demo case).
        self._display_only = frozenset(display_only)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._real, name)

    @property
    def real(self) -> Any:
        return self._real

    def demo_ids(self) -> frozenset[str]:
        return frozenset(self._extra)

    async def get(self, runbook_id: str) -> Any:
        record = self._extra.get(runbook_id)
        if record is not None:
            return record
        return await self._real.get(runbook_id)

    async def require(self, runbook_id: str) -> Any:
        record = self._extra.get(runbook_id)
        if record is not None:
            return record
        return await self._real.require(runbook_id)

    def _extra_rows(self) -> list[Any]:
        from ..stores.runbook_library import index_row_for

        return [index_row_for(record.runbook, record.revision) for record in self._extra.values()]

    async def list_rows(self) -> list[Any]:
        rows = [r for r in await self._real.list_rows() if r.id not in self._extra]
        return sorted([*rows, *self._extra_rows()], key=lambda r: r.id)

    async def read_index(self) -> Any:
        from dataclasses import replace

        index = await self._real.read_index()
        rows = [r for r in index.rows if r.id not in self._extra]
        return replace(index, rows=tuple(sorted([*rows, *self._extra_rows()], key=lambda r: r.id)))

    async def count(self) -> int:
        return len(await self.list_rows())

    async def published_catalog(self) -> Any:
        from ..stores.runbook_library import PublishedRunbook

        published = tuple(p for p in await self._real.published_catalog() if p.runbook.id not in self._extra)
        extra = tuple(
            PublishedRunbook(runbook=r.runbook, live=r.runbook.live, revision=r.revision)
            for rid, r in self._extra.items() if r.runbook.live is not None and rid not in self._display_only
        )
        return published + extra

    async def manual_catalog(self) -> tuple[Any, ...]:
        """Round 21 (RBT-D9): the display-only Demo runbooks that have a live version,
        sorted by id, as ``PublishedRunbook`` records. They are started by hand on Demo
        cases only: ``runbook_runs.load_catalog`` adds them to ``RunbookCatalog.manual``,
        never to the published catalog, so they never match, guide, replace a built-in
        or enter the AI suggestion pool. Read only."""
        from ..stores.runbook_library import PublishedRunbook

        return tuple(
            PublishedRunbook(runbook=r.runbook, live=r.runbook.live, revision=r.revision)
            for rid, r in sorted(self._extra.items())
            if rid in self._display_only and r.runbook.live is not None
        )


# --------------------------------------------------------------------------- #
# The seeded trial
# --------------------------------------------------------------------------- #
def _status(case: Any) -> str:
    value = getattr(case, "status", None)
    return str(getattr(value, "value", value) or "")


def _verdict(case: Any) -> str | None:
    value = getattr(case, "verdict", None)
    value = getattr(value, "value", value)
    return str(value) if value else None


def demo_trial_population(cases: Iterable[Any], *, started: datetime) -> list[Any]:
    """The seeded cases the Demo copy would have guided (by rule) and that were created
    after the trial started, oldest first."""
    rules = set(demo_trial_rules())
    out = []
    for case in cases:
        created = _parse(getattr(case, "created_at", None))
        if created is None or created < started:
            continue
        if not any(r in rules for r in (getattr(case, "rule_ids", None) or [])):
            continue
        out.append(case)
    return sorted(out, key=lambda c: (str(getattr(c, "created_at", "")), str(getattr(c, "case_id", ""))))


def _seconds(seed: int, salt: str, case_id: str, low: int, high: int) -> float:
    span = max(1, high - low)
    return float(low + int(_rank(seed, salt, case_id)[:6], 16) % span)


def _sampled_moment(index: int, total: int, *, seed: int, case_id: str, started: datetime,
                    now: datetime, created: datetime | None = None) -> datetime:
    """Round 19: record ``index`` of ``total`` is spread over the trial's days (its day
    from its place in the population, ``floor(index * DEMO_TRIAL_DAYS / total)`` days
    after the start day), at a time of day from its rank between 08:00 and 20:00 UTC,
    at most one minute before ``now``. A case is never sampled before it exists: the
    moment is at least :data:`DEMO_SAMPLED_AFTER_MINUTES` after the case was created,
    and a case created within the last minute is sampled at its creation (so later than
    one minute before ``now``)."""
    start_day = started.astimezone(timezone.utc).date()
    offset = (index * DEMO_TRIAL_DAYS) // max(1, total)
    low, high = DEMO_DAY_HOURS
    minutes = int(_rank(seed, "t", case_id)[:6], 16) % ((high - low) * 60)
    moment = datetime(start_day.year, start_day.month, start_day.day, tzinfo=timezone.utc) + timedelta(
        days=offset, hours=low, minutes=minutes)
    floor = started if created is None else max(started, created + timedelta(minutes=DEMO_SAMPLED_AFTER_MINUTES))
    moment = min(max(moment, floor), now - timedelta(minutes=1))
    return moment if created is None else max(moment, created)


def _severity(case: Any, prefs: Any) -> str | None:
    try:
        from .priority import band_of_case

        band = band_of_case(case, prefs)
    except Exception:  # noqa: BLE001 - an attribute, never an answer
        band = getattr(case, "severity_band", None)
    return str(band)[:16] if band else None


def _entity_kind(case: Any) -> str | None:
    entity = getattr(case, "entity", None)
    kind = getattr(getattr(entity, "type", None), "value", getattr(entity, "type", None))
    return str(kind)[:32] if kind else None


def demo_trial_records(
    trial: RunbookTrialMeta,
    cases: Iterable[Any],
    *,
    seed: int,
    prefs: Any,
    started: datetime,
    now: datetime | None = None,
) -> list[RunbookTrialRecord]:
    """One record per case of the Demo trial's population (pure and deterministic for a
    seed). The normal arm is the case as it stands; the trial arm is illustrative:

    * :data:`DEMO_IDENTICAL` closes the router would have taken on its benign shortcut
      (``identical``: shown apart, $0);
    * the open case the normal investigation left for a person, which the trial would
      close (a pair waiting for people's classification, blinded in the records);
    * one automatic close the trial would have escalated (a classified disagreement
      the normal investigation got right);
    * one automatic close with no classification the trial would have left for a person
      (the case a blind review is asked for);
    * one separate investigation that timed out (left out of every figure);
    * every other case the same call, with this version's guidance read.
    """
    from .analyst_outcomes import analyst_confirmed_outcome
    from .auto_close_review import operator_day, operator_zone
    from .precedent import case_rule_identity
    from .runbook_trial import trial_score
    from .runbook_trial_shadow import live_action

    now = now or (started + timedelta(days=DEMO_TRIAL_DAYS))
    zone = operator_zone(prefs)
    population = sorted(
        demo_trial_population(cases, started=started),
        key=lambda c: (str(getattr(c, "created_at", "")), _rank(seed, "order", str(c.case_id))),
    )
    closes = [c for c in population if live_action(c) == "close"]
    ordered = sorted(closes, key=lambda c: _rank(seed, "pick", c.case_id))
    labelled_fp = [c for c in ordered if analyst_confirmed_outcome(c)[0] == "false_positive"]
    unlabelled = [c for c in ordered if analyst_confirmed_outcome(c)[0] is None]
    identical = {c.case_id for c in labelled_fp[:DEMO_IDENTICAL]}
    escalated_right = labelled_fp[DEMO_IDENTICAL].case_id if len(labelled_fp) > DEMO_IDENTICAL else None
    timed_out = labelled_fp[DEMO_IDENTICAL + 1].case_id if len(labelled_fp) > DEMO_IDENTICAL + 1 else None
    # The blind review is asked for the newest unclassified close. Round 19 spreads the
    # records over the trial's days, so that record is sampled within the last day (below)
    # to stay inside the review's expiry and wait in the queue.
    newest = sorted(unlabelled, key=lambda c: str(getattr(c, "created_at", "")), reverse=True)
    review_pick = newest[0].case_id if newest else None

    records: list[RunbookTrialRecord] = []
    total = len(population)
    for index, case in enumerate(population):
        case_id = str(case.case_id)
        sampled = _sampled_moment(index, total, seed=seed, case_id=case_id, started=started, now=now,
                                  created=_parse(getattr(case, "created_at", None)))
        if case_id == review_pick:
            sampled = max(sampled, now - timedelta(hours=DEMO_REVIEW_PICK_HOURS))
        action = live_action(case)
        verdict = _verdict(case)
        confidence = float(getattr(case, "confidence", 0.0) or 0.0)
        risk = float(getattr(case, "risk_score", 0.0) or 0.0)
        live_seconds = _seconds(seed, "live", case_id, 38, 96)
        live = RunbookTrialLiveArm(
            verdict=verdict, confidence=confidence, risk_score=risk, status=_status(case),
            action=action,  # type: ignore[arg-type]
            offline_action=_offline(verdict, confidence, risk, prefs),  # type: ignore[arg-type]
            cost_usd=round(float(getattr(case, "token_cost", 0.0) or 0.0), 6),
            seconds=live_seconds,
            runbook_consulted=case_id not in identical,
            consultation_path="router_benign_shortcut" if case_id in identical else "investigator",
            # Round 19: the live run's calls, tokens and tool kinds (illustrative).
            calls=4, tokens=7_200 + int(_rank(seed, "tok", case_id)[:4], 16) % 2_601,
            tools={"enrich": 1, "es_query": 2},
        )
        # The Demo model is $0, so the separate investigations of the Demo cost nothing
        # (the normal arm keeps each seeded case's own simulated cost).
        shadow_cost = 0.0
        shadow_seconds = round(live_seconds * 0.85, 1)
        excluded = False
        exclusion = None
        lookups = None
        if case_id in identical:
            shadow = RunbookTrialShadowArm(
                status="identical", verdict=verdict, confidence=confidence, risk_score=risk,
                action=live.offline_action, runbook_consulted=False,
                consultation_path="router_benign_shortcut",
            )
        elif case_id == timed_out:
            shadow = RunbookTrialShadowArm(status="timeout", cost_usd=shadow_cost, calls=3,
                                           tokens=5_400, seconds=180.0)
            excluded, exclusion = True, "timeout"
        elif case_id == escalated_right:
            shadow = _shadow("TRUE_POSITIVE", 0.71, max(risk, 46.0), prefs, cost=shadow_cost,
                             seconds=shadow_seconds, shadow_id=f"case-{_rank(seed, 'sh', case_id)[:12]}")
        elif case_id == review_pick:
            shadow = _shadow("NEEDS_HUMAN", 0.55, risk, prefs, cost=shadow_cost, seconds=shadow_seconds,
                             shadow_id=f"case-{_rank(seed, 'sh', case_id)[:12]}")
        elif action != "close":
            # The normal investigation left it for a person; with this version's benign
            # line the trial would have closed it.
            shadow = _shadow("FALSE_POSITIVE", 0.94, risk, prefs, cost=shadow_cost, seconds=shadow_seconds,
                             shadow_id=f"case-{_rank(seed, 'sh', case_id)[:12]}")
            lookups = RunbookTrialLookupCounts(ok=1, empty=1)
        else:
            shadow = _shadow(verdict or "FALSE_POSITIVE", min(0.99, confidence + 0.02), risk, prefs,
                             cost=shadow_cost, seconds=shadow_seconds,
                             shadow_id=f"case-{_rank(seed, 'sh', case_id)[:12]}")
        if shadow.status == "ok":
            # One rank-chosen fifth of the separate investigations ran one query only.
            fifth = int(_rank(seed, "tools", case_id)[:4], 16) % 5 == 0
            shadow = shadow.model_copy(update={
                "tools": {"es_query": 1} if fifth else {"enrich": 1, "es_query": 3},
            })
        records.append(RunbookTrialRecord(
            record_id=f"rbt-{_rank(seed, 'rec', case_id)[:16]}",
            trial_id=trial.trial_id, case_id=case_id,
            case_number=str(getattr(case, "case_number", "") or "")[:48],
            sampled_at=_iso(sampled), day=operator_day(sampled, zone), rate=1.0,
            score=trial_score(trial.trial_id, case_id),
            rule=str(case_rule_identity(case) or "")[:256], tier=3,
            severity=_severity(case, prefs),
            source_id=str(getattr(case, "source_id", None) or "")[:64] or None,
            entity_kind=_entity_kind(case),
            incumbent=RunbookTrialIncumbent(
                runbook_id=str(getattr(case, "runbook_id", None) or DEMO_TRIAL_BASE_ID),
                version=getattr(case, "runbook_version", None) or 1, status="matched",
            ),
            live=live, shadow=shadow, lookups=lookups, excluded=excluded, exclusion_reason=exclusion,
        ))
    return records


def _offline(verdict: str | None, confidence: float, risk: float, prefs: Any) -> str | None:
    """What ``decide()`` run offline gives for a stored verdict string (read-only,
    through ``replay.scoring.offline_decision``)."""
    from ..constants import Verdict
    from .runbook_trial_shadow import offline_action

    if not verdict:
        return None
    try:
        value = Verdict(verdict)
    except ValueError:
        return None
    return offline_action(value, confidence, risk, prefs)


def _shadow(verdict: str, confidence: float, risk: float, prefs: Any, *, cost: float, seconds: float,
            shadow_id: str) -> RunbookTrialShadowArm:
    return RunbookTrialShadowArm(
        status="ok", shadow_case_id=shadow_id, verdict=verdict, confidence=round(confidence, 4),
        risk_score=risk, action=_offline(verdict, confidence, risk, prefs),  # type: ignore[arg-type]
        cost_usd=cost, calls=4, tokens=7_800, seconds=seconds, runbook_consulted=True,
        consultation_path="investigator", retrieval_observation_status="measured",
    )


def _day_end(day: str, now: datetime) -> datetime:
    """The end of an operator day (as a UTC instant, never after ``now``)."""
    try:
        moment = datetime.fromisoformat(f"{day}T23:59:00+00:00")
    except ValueError:
        return now
    return min(moment, now)


def demo_trial_days(trial: RunbookTrialMeta, records: list[RunbookTrialRecord], *, now: datetime,
                    zone: str) -> dict[str, dict[str, Any]]:
    """Round 19: the Demo trial's day documents (pure): for every operator day from the
    trial's first to today, its matched, sampled, separate investigation and benign
    shortcut counts from that day's records (the snapshot is added by the seed).

    The illustrative skips fall only on days that have records, so no day counts a
    matched case before the Demo's cases existed (review DEMO-3): two ``above_rate``
    skips on every third such day from the first, and one ``cap_trial`` skip with
    ``cap_reached`` on the day with the most separate investigations (the latest of a
    tie), whose count the seed makes the trial's daily cap (:func:`demo_trial_cap`)."""
    from .auto_close_review import operator_day

    started = _parse(trial.started_at) or now
    first = datetime.fromisoformat(operator_day(started, zone)).date()
    last = datetime.fromisoformat(operator_day(now, zone)).date()
    by_day: dict[str, list[RunbookTrialRecord]] = {}
    for record in records:
        by_day.setdefault(record.day, []).append(record)
    active = sorted(by_day)
    above = {key for position, key in enumerate(active) if position % DEMO_ABOVE_RATE_EVERY == 0}
    shadows_by_day = {key: sum(1 for r in by_day[key] if r.shadow.status != "identical") for key in active}
    busiest = max(active, key=lambda key: (shadows_by_day[key], key), default=None)
    cap_day = busiest if busiest is not None and shadows_by_day[busiest] > 0 else None
    out: dict[str, dict[str, Any]] = {}
    day = first
    while day <= last:
        key = day.isoformat()
        members = by_day.get(key, [])
        identical = sum(1 for r in members if r.shadow.status == "identical")
        skipped: dict[str, int] = {}
        if key in above:
            skipped["above_rate"] = DEMO_ABOVE_RATE_SKIPS
        if key == cap_day:
            skipped["cap_trial"] = 1
        out[key] = {
            "population": len(members) + sum(skipped.values()), "sampled": len(members),
            "shadows": len(members) - identical, "identical": identical, "skipped": skipped,
            "cap_reached": key == cap_day,
        }
        day += timedelta(days=1)
    return out


def demo_trial_cap(days: Mapping[str, Mapping[str, Any]]) -> int:
    """Round 19 (review DEMO-3): the Demo trial's cases a day, the separate
    investigations of the day its day documents say the cap was reached, so that day
    holds exactly the cap and no other day passes it (:data:`DEMO_TRIAL_MAX_CASES_PER_DAY`
    when no day reached it)."""
    reached = [int(entry.get("shadows", 0) or 0) for entry in days.values() if entry.get("cap_reached")]
    return max(1, reached[0]) if reached else DEMO_TRIAL_MAX_CASES_PER_DAY


def demo_trial_spend(records: list[RunbookTrialRecord], definition: Any) -> dict[str, Any]:
    """Round 19: the Demo trial's spend counters (the Demo model costs nothing): calls
    and tokens by model and by role, and the Lookup dry run by step (each record's
    first Lookup step returned data, its second was empty)."""
    shadows = [r for r in records if r.shadow.status not in ("identical", "pending")]
    calls = sum(int(r.shadow.calls) for r in shadows)
    tokens = sum(int(r.shadow.tokens) for r in shadows)
    router_calls = len(shadows)
    router_tokens = 1_200 * router_calls
    steps = [str(getattr(s, "id", "") or "") for s in (getattr(definition, "steps", None) or [])
             if getattr(s, "kind", "") == "lookup"][:12]
    lookup_steps: dict[str, dict[str, int]] = {
        step: {"ok": 0, "empty": 0, "partial": 0, "error": 0, "not_applicable": 0} for step in steps
    }
    for record in records:
        if record.lookups is None or not steps:
            continue
        lookup_steps[steps[0]]["ok"] += 1
        if len(steps) > 1:
            lookup_steps[steps[1]]["empty"] += 1
    return {
        "spend_usd": 0.0,
        "models": {DEMO_MODEL: RunbookTrialSpendCell(calls=calls, tokens=tokens, cost_usd=0.0)},
        "roles": {
            "router": RunbookTrialSpendCell(calls=router_calls, tokens=router_tokens, cost_usd=0.0),
            "investigator": RunbookTrialSpendCell(calls=max(0, calls - router_calls),
                                                  tokens=max(0, tokens - router_tokens), cost_usd=0.0),
        },
        "lookup_steps": {k: v for k, v in lookup_steps.items() if any(v.values())},
    }


def _copy_definition(base_id: str, runbook_id: str, title: str, *, extra_step: Any) -> Any:
    from .runbook_model import builtin_runbook

    base = builtin_runbook(base_id)
    if base is None:  # pragma: no cover - the built-ins ship with the package
        raise LookupError(base_id)
    defn = base.definition.model_copy(deep=True)
    steps = list(defn.steps)
    if extra_step is not None:
        steps.insert(1, extra_step)
    return defn.model_copy(update={"id": runbook_id, "title": title, "steps": steps,
                                   "owner": "SOC detection engineering"})


def demo_display_runbooks(now: datetime) -> dict[str, Any]:
    """Round 19: the two display-only Demo operator runbooks (``StoredRunbookRecord``),
    held in memory on the Demo stack and left out of its published catalog:

    * ``brute-force-tuned``: version 1 published 40 days before Demo start by
      :data:`DEMO_TRIAL_AUTHOR` and superseded by version 2, published 12 days before by
      :data:`DEMO_TRIAL_STARTER`; no draft (the Trial a change chooser and the Move back
      to trial dialog);
    * ``phishing-sender-checks``: version 1 published 20 days before by
      :data:`DEMO_TRIAL_AUTHOR` and a draft version 2 by :data:`DEMO_TRIAL_STARTER` with
      one more step, eligible for a trial (the draft's Start trial dialog)."""
    from ..models import RunbookStep
    from ..stores.runbook_library import StoredRunbook, StoredRunbookRecord
    from .runbook_catalog import new_version, with_editors

    lockout = RunbookStep(
        id="lockout-state", phase="triage", kind="check", title="Check the lockout state",
        instructions="Check whether the targeted accounts are locked out, and since when.",
        benign_if="No account was locked out and no attempt succeeded.",
    )
    tuned_v1_defn = _copy_definition(DEMO_TUNED_BASE_ID, DEMO_TUNED_ID, DEMO_TUNED_TITLE, extra_step=None)
    tuned_v2_defn = _copy_definition(DEMO_TUNED_BASE_ID, DEMO_TUNED_ID, DEMO_TUNED_TITLE, extra_step=lockout)
    v1_at = _iso(now - timedelta(days=40))
    v2_at = _iso(now - timedelta(days=12))
    tuned_v1 = new_version(tuned_v1_defn, number=1, state="superseded", author=DEMO_TRIAL_AUTHOR, now=v1_at)
    tuned_v1 = tuned_v1.model_copy(update={"published_by": DEMO_TRIAL_AUTHOR, "published_at": v1_at,
                                           "superseded_at": v2_at})
    tuned_v2 = new_version(tuned_v2_defn, number=2, state="published", author=DEMO_TRIAL_STARTER, now=v2_at)
    tuned_v2 = tuned_v2.model_copy(update={"published_by": DEMO_TRIAL_STARTER, "published_at": v2_at})
    tuned = StoredRunbook(
        id=DEMO_TUNED_ID, origin="operator", versions=[tuned_v1, tuned_v2],
        derived_from=RunbookRef(id=DEMO_TUNED_BASE_ID, version=1),
        last_reviewed_at=v2_at, last_reviewed_by=DEMO_TRIAL_STARTER,
        created_at=v1_at, created_by=DEMO_TRIAL_AUTHOR, updated_at=v2_at, updated_by=DEMO_TRIAL_STARTER,
    )
    tuned = with_editors(with_editors(tuned, 1, [DEMO_TRIAL_AUTHOR]), 2, [DEMO_TRIAL_STARTER])
    sender_step = RunbookStep(
        id="sender-domain-age", phase="triage", kind="check", title="Check the sender domain's age",
        instructions="Check when the sender's domain was registered; a domain under 30 days old is a warning sign.",
    )
    sender_v1_defn = _copy_definition(DEMO_SENDER_BASE_ID, DEMO_SENDER_ID, DEMO_SENDER_TITLE, extra_step=None)
    sender_v2_defn = _copy_definition(DEMO_SENDER_BASE_ID, DEMO_SENDER_ID, DEMO_SENDER_TITLE,
                                      extra_step=sender_step)
    s1_at = _iso(now - timedelta(days=20))
    draft_at = _iso(now - timedelta(days=2))
    sender_v1 = new_version(sender_v1_defn, number=1, state="published", author=DEMO_TRIAL_AUTHOR, now=s1_at)
    sender_v1 = sender_v1.model_copy(update={"published_by": DEMO_TRIAL_AUTHOR, "published_at": s1_at})
    sender_v2 = new_version(sender_v2_defn, number=2, state="draft", author=DEMO_TRIAL_STARTER, now=draft_at)
    sender = StoredRunbook(
        id=DEMO_SENDER_ID, origin="operator", versions=[sender_v1, sender_v2],
        derived_from=RunbookRef(id=DEMO_SENDER_BASE_ID, version=1),
        last_reviewed_at=s1_at, last_reviewed_by=DEMO_TRIAL_AUTHOR,
        created_at=s1_at, created_by=DEMO_TRIAL_AUTHOR, updated_at=draft_at, updated_by=DEMO_TRIAL_STARTER,
    )
    sender = with_editors(with_editors(sender, 1, [DEMO_TRIAL_AUTHOR]), 2, [DEMO_TRIAL_STARTER])
    return {
        DEMO_TUNED_ID: StoredRunbookRecord(runbook=tuned, revision=1),
        DEMO_SENDER_ID: StoredRunbookRecord(runbook=sender, revision=1),
    }


def demo_runbooks(now: datetime) -> dict[str, Any]:
    """Every Demo-only runbook the Demo stack holds in memory (Round 19): the runbook in
    trial and the two display-only ones."""
    from ..stores.runbook_library import StoredRunbookRecord

    return {
        DEMO_TRIAL_RUNBOOK_ID: StoredRunbookRecord(runbook=demo_trial_runbook(now), revision=1),
        **demo_display_runbooks(now),
    }


def demo_trial_meta(*, seed: int, now: datetime, content_hash: str,
                    selection_method: str | None = "rules") -> RunbookTrialMeta:
    """The Demo trial's metadata. Round 21 (R21-RBS 5.8): ``selection_method`` is the Demo
    settings' method when it is seeded; a method held later in the Demo run never ends it
    (``runbook_trial_running.method_in_force`` reads no method while Demo Mode is on)."""
    started = now - timedelta(days=DEMO_TRIAL_DAYS)
    digest = hashlib.sha256(f"demo-trial-id:{seed}".encode("utf-8")).hexdigest()
    return RunbookTrialMeta(
        trial_id=f"trial-{digest[:12]}", runbook_id=DEMO_TRIAL_RUNBOOK_ID, version=1,
        content_hash=content_hash, started_at=_iso(started), started_by=DEMO_TRIAL_STARTER,
        settings=RunbookTrialSettings(max_cases_per_day=DEMO_TRIAL_MAX_CASES_PER_DAY),
        selection_method=selection_method,  # type: ignore[arg-type]
    )


async def seed_demo_runbook_trial(
    store: Any,
    cases: Iterable[Any],
    *,
    record: Any,
    seed: int,
    now_millis: int,
    prefs: Any,
    review: Any = None,
) -> int:
    """Write the Demo trial of ``record`` (the Demo runbook) and its records into the
    Demo stack's ``store``. ``review`` is an async callable ``(case, when)`` that asks a blind
    review of one case and returns its review id (the Demo stack's auto-close review),
    or None.
    Returns the records written; never raises (a failure is logged and Demo Mode starts
    without the trial)."""
    from .analyst_outcomes import analyst_confirmed_outcome
    from .runbook_catalog import stored_hash

    try:
        now = datetime.fromtimestamp(now_millis / 1000, tz=timezone.utc)
        version = record.runbook.in_review
        from .runbook_select import context_from_prefs

        meta = demo_trial_meta(seed=seed, now=now, content_hash=stored_hash(version),
                               selection_method=context_from_prefs(prefs).effective_method)
        started = _parse(meta.started_at) or now
        cases = list(cases)
        by_id = {str(c.case_id): c for c in cases}
        records = demo_trial_records(meta, cases, seed=seed, prefs=prefs, started=started, now=now)
        from .auto_close_review import operator_zone

        days = demo_trial_days(meta, records, now=now, zone=operator_zone(prefs))
        # Review DEMO-3: the day the Demo shows the cap reached holds exactly the cap.
        meta = meta.model_copy(update={"settings": meta.settings.model_copy(
            update={"max_cases_per_day": demo_trial_cap(days)})})
        if review is not None:
            for index, item in enumerate(records):
                if (item.shadow.status == "ok" and item.live.action == "close"
                        and item.shadow.action not in (None, "close")
                        and analyst_confirmed_outcome(by_id[item.case_id])[0] is None):
                    review_id = await review(by_id[item.case_id], _parse(item.sampled_at) or now)
                    if review_id:
                        records[index] = item.model_copy(update={"review_id": review_id})
        await store.start(meta, max_active=10)
        # The router's benign shortcuts are counted on the trial, never written as
        # records (as a real trial counts them).
        identical = [item for item in records if item.shadow.status == "identical"]
        stored = [item for item in records if item.shadow.status != "identical"]
        for item in stored:
            await store.append_record(item)
        excluded: dict[str, int] = {}
        for item in stored:
            if item.excluded and item.exclusion_reason:
                excluded[item.exclusion_reason] = excluded.get(item.exclusion_reason, 0) + 1
        # The reading as the Trial view computes it, stored on the trial so the library row
        # and the governance strip show it before anyone opens the view.
        from . import runbook_trial_stats as stats

        labels = {
            item.case_id: stats.label_from_case(by_id[item.case_id], review="pending" if item.review_id else None)
            for item in stored if item.case_id in by_id
        }
        skips: dict[str, int] = {}
        for entry in days.values():
            for reason, count in entry["skipped"].items():
                skips[reason] = skips.get(reason, 0) + int(count)
        counters = RunbookTrialCounters(
            population=len(records) + sum(skips.values()), sampled=len(records), recorded=len(stored),
            identical=len(identical), excluded=excluded, skipped=skips,
            cap_days=sum(1 for entry in days.values() if entry.get("cap_reached")),
            **demo_trial_spend(stored, version.definition),
        )
        seeded = meta.model_copy(update={"counters": counters})
        # Each day's reading snapshot, over the records up to that day (today's labels).
        for day, entry in sorted(days.items()):
            upto = [item for item in stored if item.day <= day]
            snap_figures = stats.figures(seeded, upto, labels, now=_day_end(day, now), include_cost=False)
            entry["snap"] = {
                "at": _iso(_day_end(day, now)), "paired": int(snap_figures.disagreements.paired),
                "b": int(snap_figures.test.b), "c": int(snap_figures.test.c),
                "reading": snap_figures.reading.reading,
            }

            def change(doc: Any, entry: dict[str, Any] = entry) -> Any:
                doc.trials[meta.trial_id] = dict(entry)
                doc.shadows = int(doc.shadows) + int(entry["shadows"])
                return doc

            await store.update_day(day, change)
        figures = stats.figures(seeded, stored, labels, now=now, include_cost=False)
        update = {"counters": counters, "last_reading": figures.reading.reading,
                  "last_paired": int(figures.disagreements.paired), "reading_at": _iso(now)}
        await store.update_current(meta.runbook_id, meta.trial_id,
                                   lambda current: current.model_copy(update=update))
        return len(stored)
    except Exception as exc:  # noqa: BLE001 - the Demo starts without the trial
        logger.warning("demo runbook trial not seeded: %s", exc)
        return 0


__all__ = [
    "DEMO_DISPLAY_ONLY", "DEMO_IDENTICAL", "DEMO_SENDER_ID", "DEMO_TRIAL_AUTHOR", "DEMO_TRIAL_BASE_ID",
    "DEMO_TRIAL_DAYS", "DEMO_TRIAL_RUNBOOK_ID", "DEMO_TRIAL_STARTER", "DEMO_TRIAL_TITLE", "DEMO_TUNED_ID",
    "DemoRunbookLibraryView", "demo_display_runbooks", "demo_runbooks", "demo_trial_cap", "demo_trial_days",
    "demo_trial_spend", "demo_trial_definition", "demo_trial_meta", "demo_trial_population", "demo_trial_records",
    "demo_trial_rules", "demo_trial_runbook", "seed_demo_runbook_trial",
]

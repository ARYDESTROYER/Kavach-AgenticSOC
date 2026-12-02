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
#: The Demo trial's own cap on cases a day, so the seeded burst of scanner cases is
#: sampled whole (an operator can choose up to 1,000 in Settings).
DEMO_TRIAL_MAX_CASES_PER_DAY = 60
#: How many of the seeded cases the router would have closed on its benign shortcut
#: (a pair the runbook cannot change: shown apart, at no cost).
DEMO_IDENTICAL = 4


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
    ``require``, ``list_rows``, ``read_index``, ``published_catalog`` and ``count``
    add the Demo runbooks; every other attribute is the real library's (its writes
    refuse in Demo Mode, ``409 runbook_demo_readonly``)."""

    def __init__(self, real: Any, extra: Mapping[str, Any]) -> None:
        self._real = real
        self._extra = dict(extra)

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
            for r in self._extra.values() if r.runbook.live is not None
        )
        return published + extra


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


def demo_trial_records(
    trial: RunbookTrialMeta,
    cases: Iterable[Any],
    *,
    seed: int,
    prefs: Any,
    started: datetime,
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
    from .precedent import case_rule_identity
    from .runbook_trial import trial_score
    from .runbook_trial_shadow import live_action

    population = demo_trial_population(cases, started=started)
    closes = [c for c in population if live_action(c) == "close"]
    ordered = sorted(closes, key=lambda c: _rank(seed, "pick", c.case_id))
    labelled_fp = [c for c in ordered if analyst_confirmed_outcome(c)[0] == "false_positive"]
    unlabelled = [c for c in ordered if analyst_confirmed_outcome(c)[0] is None]
    identical = {c.case_id for c in labelled_fp[:DEMO_IDENTICAL]}
    escalated_right = labelled_fp[DEMO_IDENTICAL].case_id if len(labelled_fp) > DEMO_IDENTICAL else None
    timed_out = labelled_fp[DEMO_IDENTICAL + 1].case_id if len(labelled_fp) > DEMO_IDENTICAL + 1 else None
    # The blind review is asked for the newest unclassified close (still within the
    # review's expiry, so it waits in the queue).
    newest = sorted(unlabelled, key=lambda c: str(getattr(c, "created_at", "")), reverse=True)
    review_pick = newest[0].case_id if newest else None

    records: list[RunbookTrialRecord] = []
    for case in population:
        case_id = str(case.case_id)
        created = _parse(getattr(case, "created_at", None)) or started
        sampled = created + timedelta(minutes=3)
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
        records.append(RunbookTrialRecord(
            record_id=f"rbt-{_rank(seed, 'rec', case_id)[:16]}",
            trial_id=trial.trial_id, case_id=case_id,
            case_number=str(getattr(case, "case_number", "") or ""),
            sampled_at=_iso(sampled), day=sampled.date().isoformat(), rate=1.0,
            score=trial_score(trial.trial_id, case_id),
            rule=str(case_rule_identity(case) or "")[:256], tier=3,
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


def demo_trial_meta(*, seed: int, now: datetime, content_hash: str) -> RunbookTrialMeta:
    started = now - timedelta(days=DEMO_TRIAL_DAYS)
    digest = hashlib.sha256(f"demo-trial-id:{seed}".encode("utf-8")).hexdigest()
    return RunbookTrialMeta(
        trial_id=f"trial-{digest[:12]}", runbook_id=DEMO_TRIAL_RUNBOOK_ID, version=1,
        content_hash=content_hash, started_at=_iso(started), started_by=DEMO_TRIAL_STARTER,
        settings=RunbookTrialSettings(max_cases_per_day=DEMO_TRIAL_MAX_CASES_PER_DAY),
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
        meta = demo_trial_meta(seed=seed, now=now, content_hash=stored_hash(version))
        started = _parse(meta.started_at) or now
        cases = list(cases)
        by_id = {str(c.case_id): c for c in cases}
        records = demo_trial_records(meta, cases, seed=seed, prefs=prefs, started=started)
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
        counters = RunbookTrialCounters(population=len(records), sampled=len(records), recorded=len(stored),
                                        identical=len(identical), excluded=excluded)
        # The reading as the Trial view computes it, stored on the trial so the library row
        # and the governance strip show it before anyone opens the view.
        from . import runbook_trial_stats as stats

        labels = {
            item.case_id: stats.label_from_case(by_id[item.case_id], review="pending" if item.review_id else None)
            for item in stored if item.case_id in by_id
        }
        seeded = meta.model_copy(update={"counters": counters})
        figures = stats.figures(seeded, stored, labels, now=now, include_cost=False)
        update = {"counters": counters, "last_reading": figures.reading.reading,
                  "last_paired": int(figures.disagreements.paired)}
        await store.update_current(meta.runbook_id, meta.trial_id,
                                   lambda current: current.model_copy(update=update))
        return len(stored)
    except Exception as exc:  # noqa: BLE001 - the Demo starts without the trial
        logger.warning("demo runbook trial not seeded: %s", exc)
        return 0


__all__ = [
    "DEMO_IDENTICAL", "DEMO_TRIAL_AUTHOR", "DEMO_TRIAL_BASE_ID", "DEMO_TRIAL_DAYS",
    "DEMO_TRIAL_RUNBOOK_ID", "DEMO_TRIAL_STARTER", "DEMO_TRIAL_TITLE", "DemoRunbookLibraryView",
    "demo_trial_definition", "demo_trial_meta", "demo_trial_population", "demo_trial_records",
    "demo_trial_rules", "demo_trial_runbook", "seed_demo_runbook_trial",
]

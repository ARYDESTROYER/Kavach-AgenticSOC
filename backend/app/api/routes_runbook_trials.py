"""Runbook trials API (Round 17).

A trial runs a version that is in review in a separate investigation beside the normal
one, on a sample of the new cases it would guide once published, and compares what
Agentic SOC would do with each (``engine/runbook_trial_shadow.py``). People read the
comparison here and decide: Publish, or Stop trial. Nothing here changes a case or
feeds ``decide()`` (#3).

Routes (auto-discovered by ``main.discover_feature_routers``):

* ``GET /api/runbooks/{id}/trial``: the current (or last) trial with its reading, both
  arms, the disagreements and the paired test, the People column and the breakdowns by
  incumbent and by rule (``engine/runbook_trial_stats.py``). ``runbooks:read`` and
  ``cases:read``; cost figures need ``cost:view`` (``cost_withheld`` otherwise). Cached
  per viewer for :data:`VIEW_CACHE_SECONDS`, and dropped on every trial write
  (critique 23f).
* ``GET /api/runbooks/{id}/trial/records``: the sampled cases, 50 a page, newest first,
  with a signed cursor. While a label can still arrive (the case is open, or closed with
  its review pending) both arms, their costs and whether a review was asked are hidden,
  for every viewer (the blinding rule).
* ``GET /api/runbooks/{id}/trial/preview``: what a trial would sample, on the facts as
  they stood before the verdict (critique 22), with whether the version can start
  (E3: the Console explains a refusal before the click).
* ``POST /api/runbooks/{id}/trial``: Start trial (``runbooks:publish``). A version the
  investigator would not be given cannot start: ``422 runbook_trial_ineligible`` with a
  stable reason and its sentence (E3).
* ``POST /api/runbooks/{id}/trial/stop``: Stop trial with a reason
  (``runbooks:publish``); the version stays In review.

The view and the records answer ``409 runbook_scope_unsupported`` while row-level data
scope applies to the caller: the figures and the sampled cases come from cases the
caller may not read row by row, so a scoped caller gets none of them, like the runbook
metrics and the match preview (SPEC D16). The library and detail chip keep the version
and the phase only for such a caller, and the preview counts no case and says
``scoped``. The trial's Inbox notices name no figure to a starter this view would refuse
now (``engine.runbook_trial_shadow.notify_complete`` and ``notify_missed_threat``; the
missed-threat notice is not sent at all).

Every write is audited BEFORE it becomes visible (``audit.write.audited_write``, the
control audit: the library is real state); a refusal writes no row. While Demo Mode is
on the library is read only, so Start and Stop answer ``409 runbook_demo_readonly``.

Visibility (critique 14): a viewer without ``runbooks:manage`` or ``runbooks:publish``
never sees a never-published runbook; its trial routes answer ``404`` like its detail.

The helpers at the bottom are shared with ``routes_runbooks.py`` (the trial overlay on
the list and detail, the publish evidence, the governance ends).
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib
import hmac
import json
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..audit.context import audit_context
from ..audit.write import audited_write
from ..constants import ActionType
from ..engine import runbook_catalog as catalog
from ..engine import runbook_trial as RT
from ..engine import runbook_trial_stats as stats
from ..engine.runbook_catalog import CatalogError
from ..engine.runbook_model import builtin_runbook
from ..engine.runbook_trial_running import method_in_force, read_running_trials, trial_hashes
from ..models import (
    RunbookDetail,
    RunbookTrialLimits,
    RunbookTrialListItem,
    RunbookTrialsOverview,
    RunbookTrialTelemetry,
    RunbookReturnMeanwhileOption,
    RunbookReturnToTrialBody,
    RunbookTrialMeta,
    RunbookTrialPreview,
    RunbookTrialProgress,
    RunbookTrialRecordsPage,
    RunbookTrialStartBody,
    RunbookTrialStopBody,
    RunbookTrialSummary,
    RunbookTrialView,
)
from ..state import AppState
from ..utils import iso_now
from .deps import current_username, get_state, require_permission, resolve_grants

logger = logging.getLogger("tlsoc.api.runbook_trials")

router = APIRouter(prefix="/api")

_READ = require_permission("runbooks", "read")
_PUBLISH = require_permission("runbooks", "publish")
_CASES_READ = require_permission("cases", "read")

#: The trial view is cached per viewer this long (it is recomputed from up to 2,000
#: records and their cases); every trial write drops the cache.
VIEW_CACHE_SECONDS = 60.0
VIEW_CACHE_MAX = 256
RECORDS_PAGE_SIZE = 50
CURSOR_MAX_CHARS = 512
_CURSOR_VERSION = 2
#: The preview reads the cases of the last 30 days, at most this many.
PREVIEW_DAYS = 30
PREVIEW_MAX_CASES = 2_000
#: Retiring a runbook with a running trial ends the trial, which only a publisher may
#: do (critique 23c).
TRIAL_RETIRE_CODE = "runbook_trial_publish_required"

_SURFACE = "runbooks"

# The per-viewer view cache: key -> (expires at, generation, view).
_VIEW_CACHE: dict[tuple[Any, ...], tuple[float, int, RunbookTrialView]] = {}
_GENERATION = {"n": 0}


def invalidate_trial_views() -> None:
    """Drop every cached trial view (a start, stop, publish, send back or retire), and
    (Round 19) every cached telemetry and overview."""
    _GENERATION["n"] += 1
    _VIEW_CACHE.clear()
    _EXTRA_CACHE.clear()


def _http(status: int, code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def _now() -> datetime:
    return datetime.now(timezone.utc)


# --------------------------------------------------------------------------- #
# Shared reads (also used by routes_runbooks.py)
# --------------------------------------------------------------------------- #
#: Round 21 (RBT): moved to ``engine.runbook_trial_running.trial_hashes``; kept for the
#: route's own callers.
_hashes = trial_hashes


async def _self_heal(state: AppState, runbook_id: str, meta: RunbookTrialMeta | None, doc: Any) -> RunbookTrialMeta | None:
    """The runbook's trial as it stands: an active trial whose version is no longer in
    review with the pinned hash ends here (``published`` or ``version_changed``) and
    reads as None. Best effort: a store refusal leaves it as read."""
    if meta is None or meta.phase == "ended":
        return meta
    in_review_version, in_review_hash, live_version, live_hash = _hashes(doc)
    # Round 21 (RBS-D9): a trial a selection method change ended reads as ended here too.
    ended = RT.end_on_read(meta, in_review_version=in_review_version, in_review_hash=in_review_hash,
                           live_version=live_version, live_hash=live_hash, at=iso_now(),
                           selection_method=method_in_force(state))
    if ended is None:
        return meta
    try:
        await state.runbook_trials.end(runbook_id, ended)
        invalidate_trial_views()
        _note_changed(state)
    except Exception as exc:  # noqa: BLE001 - the next read retries
        logger.info("runbook trial self-healing end skipped for %s: %s", runbook_id[:80], exc)
    return None


async def active_trial_for(state: AppState, runbook_id: str, record: Any | None) -> RunbookTrialMeta | None:
    """The runbook's trial that has not ended, after the self-healing end, or None."""
    try:
        meta = await state.runbook_trials.current(runbook_id)
    except Exception as exc:  # noqa: BLE001 - an unreadable trial store hides the chip
        logger.warning("runbook trial not read for %s: %s", runbook_id[:80], exc)
        return None
    if meta is None:
        return None
    doc = getattr(record, "runbook", None) if record is not None else None
    if doc is None:
        return meta if meta.phase != "ended" else None
    healed = await _self_heal(state, runbook_id, meta, doc)
    return healed if healed is not None and healed.phase != "ended" else None


async def trial_summaries(state: AppState) -> dict[str, RunbookTrialSummary]:
    """Every runbook's running trial as its chip (one read of the active index and of
    each running trial, at most ``max_active_trials``), after the self-healing end.
    Round 21 (RBT): the reads are ``engine.runbook_trial_running.read_running_trials``
    (the one reader Start runbook shares; it never writes a trial); this route keeps the
    self-healing end's write. Round 20 (LOGS SPEC 4.13): the investigator log access
    comparison is a setting's evidence, never a runbook's chip."""
    out: dict[str, RunbookTrialSummary] = {}
    for read in await read_running_trials(state):
        meta = read.meta
        if meta.phase == "ended":
            continue
        if read.record is None:
            out[meta.runbook_id] = RT.summary_of(_with_phase(meta, None))
            continue
        if read.ended is not None:
            try:
                await state.runbook_trials.end(meta.runbook_id, read.ended)
                invalidate_trial_views()
                _note_changed(state)
            except Exception as exc:  # noqa: BLE001 (the next read retries)
                logger.info("runbook trial self-healing end skipped for %s: %s", meta.runbook_id[:80], exc)
            continue
        out[meta.runbook_id] = RT.summary_of(_with_phase(meta, None))
    return out


def _selection_method(state: AppState) -> str:
    """The runbook selection method in force (Round 21, RBS-D9), recorded on every trial
    this release starts: a later change of method ends it."""
    from ..engine.runbook_select import context_from_prefs

    prefs = getattr(state, "execution_prefs", None) or state.prefs
    return context_from_prefs(prefs).effective_method


def _library(state: AppState) -> Any:
    """The library the trial reads use (the Demo trial's runbook included while Demo
    Mode is on, critique 5)."""
    return getattr(state, "runbook_library_view", None) or state.runbook_library


def _with_phase(meta: RunbookTrialMeta, records_full: bool | None) -> RunbookTrialMeta:
    """``meta`` with its phase as it stands now (``complete`` once ``max_days`` has
    passed, even before the worker wrote it)."""
    phase = RT.phase_now(meta, now=_now(), records_full=bool(records_full))
    return meta if phase == meta.phase else meta.model_copy(update={"phase": phase})


def eligibility_for(state: AppState, record: Any | None, runbook_id: str) -> Any:
    """Whether the runbook's working version can start a trial (E3), read with the
    settings the investigator runs on (``execution_prefs``)."""
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    if builtin_runbook(runbook_id) is not None:
        item = builtin_runbook(runbook_id)
        return RT.trial_eligibility(item.definition, runbook_id=runbook_id, version=item.version,  # type: ignore[union-attr]
                                    origin="builtin", prefs=prefs)
    doc = getattr(record, "runbook", None)
    working = catalog.working_version(doc) if doc is not None else None
    if working is None:
        return None
    live = getattr(doc, "live", None)
    return RT.trial_eligibility(working.definition, runbook_id=runbook_id, version=working.version,
                                origin=getattr(doc, "origin", "operator"), prefs=prefs, state=working.state,
                                content_hash=catalog.stored_hash(working),
                                live_hash=catalog.stored_hash(live) if live is not None else None)


def return_eligibility_for(state: AppState, record: Any | None) -> Any:
    """Round 19: whether the live version of an operator runbook can be moved back to
    trial (the detail's ``return_to_trial``; the meanwhile choice is checked by the
    preview and the move itself), or None without a live version."""
    doc = getattr(record, "runbook", None)
    if doc is None or getattr(doc, "live", None) is None:
        return None
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    return RT.return_eligibility(doc, prefs=prefs, active_trial=False, meanwhile_hash=None)


async def _labels(state: AppState, case_ids: list[str], now: datetime, *,
                  complete: bool = False) -> dict[str, stats.CaseLabel]:
    """People's labels for the trial's cases, read now (a later or corrected
    classification counts): one bounded bulk case read, and the review state from the
    auto-close review ledger (``engine.runbook_trial_shadow.read_labels``). When the
    cases or the ledger cannot be read the labels are unknown (blinded and waiting); with
    ``complete`` that raises instead, so a reading is never built on such a read (the
    view answers ``503 runbook_trial_unavailable``, a publish or a stop records what
    it can)."""
    from ..engine.runbook_trial_shadow import read_labels

    expiry = int(getattr(getattr(state.prefs, "auto_close_review", None), "expiry_days", 7) or 7)
    labels = await read_labels(state.cases, state.auto_close_review, case_ids, now=now, expiry_days=expiry)
    if complete and not stats.labels_complete(labels):
        raise RuntimeError("the trial's cases or the auto-close review ledger could not be read")
    return labels


def _has_ceiling(state: AppState, field: str) -> bool:
    """Whether the AI budget is on with a positive ``field`` limit (the headroom rule
    measures against it; ``engine.runbook_trial.spend_block``)."""
    budget = getattr(state.prefs, "budget", None)
    if budget is None or not getattr(budget, "enabled", False):
        return False
    try:
        return float(getattr(budget, field, None) or 0.0) > 0.0
    except (TypeError, ValueError):
        return False


async def trial_evidence(state: AppState, meta: RunbookTrialMeta) -> dict[str, Any]:
    """The evidence a publish or a stop records with the trial: the reading and the
    counts it rests on (ids, codes and counts only)."""
    now = _now()
    records = await state.runbook_trials.records(meta.trial_id)
    labels = await _labels(state, [r.case_id for r in records], now, complete=True)
    figures = stats.figures(meta, records, labels, now=now, include_cost=False)
    return {
        "trial_id": meta.trial_id,
        "version": meta.version,
        "reading": figures.reading.reading,
        "paired": figures.disagreements.paired,
        "b": figures.test.b,
        "c": figures.test.c,
        "waiting": figures.disagreements.waiting,
        "unlabelled": figures.disagreements.unlabelled,
        "trial_only_missed": figures.trial_only_missed,
    }


def _note_changed(state: AppState) -> None:
    try:
        service = getattr(state, "trial_shadows", None)
        if service is not None:
            service.note_trials_changed()
    except Exception:  # noqa: BLE001
        pass


async def end_trial(state: AppState, runbook_id: str, meta: RunbookTrialMeta, *, reason: str, actor: str,
                    note: str | None = None, evidence: dict[str, Any] | None = None) -> None:
    """End ``meta`` with ``reason`` after the governance write that caused it (a publish,
    a send back, a retire). The overlay end is recorded in the trial history, not as a
    second audit row; best effort, the self-healing read ends it otherwise. Round 19: a
    publish passes its ``evidence``, so the ended trial keeps its final reading."""
    ended = RT.ended(meta, reason=reason, by=actor or None, at=iso_now(), note=note)
    if evidence and evidence.get("reading") and "paired" in evidence:
        ended = ended.model_copy(update={
            "last_reading": evidence["reading"], "last_paired": int(evidence.get("paired", 0) or 0),
            "reading_at": ended.ended_at,
        })
    try:
        await state.runbook_trials.end(runbook_id, ended)
    except Exception as exc:  # noqa: BLE001
        logger.warning("runbook trial end (%s) skipped for %s: %s", reason, runbook_id[:80], exc)
    invalidate_trial_views()
    _note_changed(state)


# --------------------------------------------------------------------------- #
# Guards
# --------------------------------------------------------------------------- #
async def _viewer_and_record(state: AppState, request: Request, runbook_id: str):
    """The viewer and the stored runbook, or ``404`` when the viewer may not see the
    runbook's trial (critique 14)."""
    from .routes_runbooks import _record, _row, _viewer

    viewer = await _viewer(state, request)
    if builtin_runbook(runbook_id) is not None:
        return viewer, None
    record = await _record(state, runbook_id)
    if record is None:
        raise _http(404, "runbook_not_found", "This runbook does not exist, or you cannot see it.")
    row = _row(record)
    if not RT.trial_routes_visible(can_see_unpublished=viewer.can_see_unpublished,
                                   has_public_version=row.live_version is not None or bool(row.retired)):
        raise _http(404, "runbook_not_found", "This runbook does not exist, or you cannot see it.")
    return viewer, record


def _refuse_scoped(viewer: Any) -> None:
    """``409 runbook_scope_unsupported`` while row-level data scope applies to the
    caller's case reads: a trial's figures and its sampled cases are read from every
    case it sampled, whatever the caller's scope (review finding F1; the rule of the
    runbook metrics, SPEC D16)."""
    if viewer.scoped:
        raise _http(409, "runbook_scope_unsupported",
                    "Trial figures are hidden while row-level data scope is on.")


async def _cost_visible(request: Request) -> bool:
    try:
        return ("cost", "view") in await resolve_grants(request, [("cost", "view")])
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        return False


def _cache_key(state: AppState, request: Request, runbook_id: str, cost: bool) -> tuple[Any, ...]:
    demo = getattr(state, "demo_run_id", None) or ""
    return (current_username(request) or "", runbook_id, bool(cost), demo)


# --------------------------------------------------------------------------- #
# The view
# --------------------------------------------------------------------------- #
async def build_view(state: AppState, runbook_id: str, *, include_cost: bool) -> RunbookTrialView:
    """The trial view of one runbook (no cache). Also records the reading on the trial
    (the library chip) and sends the starter's Inbox notices once: the trial completed,
    and the first trial-only missed threat."""
    now = _now()
    store = state.runbook_trials
    doc = await store.load_trial_doc(runbook_id)
    meta = doc.current
    previous_source = list(doc.history)
    if meta is None and previous_source:
        meta, previous_source = previous_source[0], previous_source[1:]
    view = RunbookTrialView(runbook_id=runbook_id, cost_withheld=not include_cost, generated_at=iso_now())
    if meta is None:
        return view
    records = await store.records(meta.trial_id)
    labels = await _labels(state, [r.case_id for r in records], now, complete=True)
    # The figures and the progress are pure folds over what was just read (the trial, its
    # records and the labels). At a trial's 2,000 records they take tens of milliseconds
    # together, so each runs in a worker thread, given only these objects and never a
    # store, the bus or the state. The thread still shares the interpreter lock, so the
    # event loop gets its turn every few milliseconds instead of waiting for the whole
    # fold. The reading is stored on the loop in between, since the progress reads the
    # trial as it stands after that write.
    figures = await asyncio.to_thread(stats.figures, meta, records, labels, now=now, include_cost=include_cost)
    active = meta.phase != "ended"
    records_full = False
    if active:
        records_full = await store.records_full(meta.trial_id)
        meta = await _record_progress(state, meta, figures, records_full=records_full)
    # Round 19: the counters' costs are withheld without cost:view (SPEC 4.2).
    view.trial = stats.meta_view(meta, include_cost=include_cost)
    view.progress = await asyncio.to_thread(
        _progress, meta, records, labels, figures.test, now=now, today=_operator_day(state, now),
        start_day=_start_day(state, meta, now), records_full=records_full,
    )
    view.reading = figures.reading
    view.normal = figures.normal
    view.with_trial = figures.with_trial
    view.disagreements = figures.disagreements
    view.test = figures.test
    view.people = figures.people
    view.incumbents = figures.incumbents
    view.per_rule = figures.per_rule
    view.lookups = figures.lookups
    view.separate = figures.separate
    view.spend_usd = figures.spend_usd
    view.previous = [RT.summary_of(m) for m in previous_source[:5]]
    return view


def _progress(meta: RunbookTrialMeta, records: list[Any], labels: dict[str, stats.CaseLabel], test: Any, *,
              now: datetime, today: str, start_day: str, records_full: bool) -> RunbookTrialProgress:
    """The progress card of the trial view (pure, so :func:`build_view` runs it in a
    worker thread): the trial's paired records, their disagreements and
    :func:`stats.progress_of`, whose needed counts are at most three bounded searches."""
    pairs = [r for r in records if r.trial_id == meta.trial_id and stats.kind_of(r) == "paired"]
    return stats.progress_of(
        meta, records, labels, stats.discordance(pairs, labels), test, now=now,
        today=today, start_day=start_day, records_full=records_full,
    )


async def _record_progress(state: AppState, meta: RunbookTrialMeta, figures: Any, *,
                           records_full: bool) -> RunbookTrialMeta:
    """Store the reading on the running trial (when it moved), move it to ``complete``
    once sampling has stopped, and send the starter's notices once each."""
    from ..engine.runbook_trial_shadow import (
        notify_complete,
        notify_missed_threat,
        notify_reading,
        record_day_snapshot,
    )

    now = _now()
    phase = RT.phase_now(meta, now=now, records_full=records_full)
    reading = figures.reading.reading
    paired = int(figures.disagreements.paired)
    if phase != meta.phase or reading != meta.last_reading or paired != meta.last_paired:
        update: dict[str, Any] = {"phase": phase, "last_reading": reading, "last_paired": paired}
        if reading != meta.last_reading or paired != meta.last_paired:
            # Round 19: when a result or a label last changed the figures.
            update["reading_at"] = iso_now()

        def change(current: RunbookTrialMeta) -> RunbookTrialMeta:
            return current.model_copy(update=update)

        try:
            saved = await state.runbook_trials.update_current(meta.runbook_id, meta.trial_id, change)
            if saved is not None:
                meta = saved
        except Exception as exc:  # noqa: BLE001 - the reading is still served
            logger.info("runbook trial reading not stored: %s", exc)
            meta = meta.model_copy(update=update)
    # Round 19: today's reading snapshot (the Over time series), only when it moved.
    await record_day_snapshot(state.runbook_trials, meta, figures, now=now, day=_operator_day(state, now))
    service = getattr(state, "trial_shadows", None)
    env = getattr(service, "env", None)
    if env is not None:
        if meta.phase == "complete" and not meta.notified_complete:
            await notify_complete(env, meta)
        missed_sent = False
        if figures.trial_only_missed > 0 and not meta.notified_missed_threat:
            missed_sent = await notify_missed_threat(env, meta)
        if reading == "trial_behind" and figures.trial_only_missed > 0:
            # The missed-threat notice tells this reading: once it was sent, the reading
            # is recorded as told; until then no second notice is sent.
            if missed_sent or meta.notified_missed_threat:
                await notify_reading(env, meta, reading, missed_threat_sent=True)
        else:
            await notify_reading(env, meta, reading)
    return meta


def _start_day(state: AppState, meta: RunbookTrialMeta, now: datetime) -> str:
    """The operator day the trial started on."""
    return _operator_day(state, RT._parse(meta.started_at) or now)  # noqa: SLF001 - the shared parser


def _operator_day(state: AppState, now: datetime) -> str:
    """The operator day of ``now`` (``SlaPolicy.timezone``), the day the case caps use."""
    from ..engine.auto_close_review import operator_day

    return operator_day(now, _operator_zone(state))


def _operator_zone(state: AppState) -> str:
    """The operator time zone name the trial days are in (UTC when unset or unknown)."""
    from ..engine.auto_close_review import operator_zone

    prefs = getattr(state, "execution_prefs", None) or state.prefs
    return operator_zone(prefs)


@router.get("/runbooks/{runbook_id}/trial", response_model=RunbookTrialView)
async def get_trial(
    runbook_id: str,
    request: Request,
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialView:
    """The current or last trial of a runbook and its reading. ``409
    runbook_scope_unsupported`` while row-level data scope applies to the caller;
    ``503 runbook_trial_unavailable`` when the trial, its cases or the review ledger
    cannot be read."""
    viewer, _record = await _viewer_and_record(state, request, runbook_id)
    _refuse_scoped(viewer)
    include_cost = await _cost_visible(request)
    key = _cache_key(state, request, runbook_id, include_cost)
    cached = _VIEW_CACHE.get(key)
    if cached is not None and cached[0] > time.monotonic() and cached[1] == _GENERATION["n"]:
        return cached[2]
    generation = _GENERATION["n"]
    try:
        view = await build_view(state, runbook_id, include_cost=include_cost)
    except Exception as exc:  # noqa: BLE001 - an outage is reported, never guessed
        logger.warning("runbook trial view not built for %s: %s", runbook_id[:80], exc)
        raise _http(503, "runbook_trial_unavailable",
                    "The trial could not be read right now. Try again.") from exc
    if generation == _GENERATION["n"]:
        if len(_VIEW_CACHE) >= VIEW_CACHE_MAX:
            _VIEW_CACHE.clear()
        _VIEW_CACHE[key] = (time.monotonic() + VIEW_CACHE_SECONDS, generation, view)
    return view


# --------------------------------------------------------------------------- #
# Round 19: the telemetry and the trials overview (cached per viewer like the view)
# --------------------------------------------------------------------------- #
_EXTRA_CACHE: dict[tuple[Any, ...], tuple[float, int, Any]] = {}


def _cache_read(key: tuple[Any, ...]) -> Any | None:
    cached = _EXTRA_CACHE.get(key)
    if cached is not None and cached[0] > time.monotonic() and cached[1] == _GENERATION["n"]:
        return cached[2]
    return None


def _cache_write(key: tuple[Any, ...], generation: int, value: Any) -> None:
    if generation != _GENERATION["n"]:
        return
    if len(_EXTRA_CACHE) >= VIEW_CACHE_MAX:
        _EXTRA_CACHE.clear()
    _EXTRA_CACHE[key] = (time.monotonic() + VIEW_CACHE_SECONDS, generation, value)


async def _trials_spent_today(state: AppState) -> float:
    """All trials' spend since 00:00 UTC (the ledger's today bucket); $0 in Demo (the
    Demo model costs nothing) and on a read failure (fail-open, as the budget reads)."""
    if getattr(state, "demo_active", False):
        return 0.0
    gate = getattr(state, "budget_gate", None)
    if gate is None:
        return 0.0
    from ..constants import RUNBOOK_TRIAL_LEDGER_SURFACE

    try:
        return round(float(await gate.surface_spend_today(RUNBOOK_TRIAL_LEDGER_SURFACE)), 6)
    except Exception:  # noqa: BLE001
        return 0.0


async def build_telemetry(state: AppState, runbook_id: str, *, trial_id: str | None, include_cost: bool,
                          sources_read: bool) -> RunbookTrialTelemetry:
    """Every telemetry figure of one trial (no cache): one read of its records (at most
    eight pages), one bulk label read, the day documents of its days (at most 90, eight
    at a time) and its version's definition; never a per-record read."""
    now = _now()
    store = state.runbook_trials
    doc = await store.load_trial_doc(runbook_id)
    meta = doc.find(trial_id) if trial_id else (doc.current or (doc.history[0] if doc.history else None))
    if meta is None:
        return RunbookTrialTelemetry(runbook_id=runbook_id, cost_withheld=not include_cost, generated_at=iso_now(),
                                     day_zone=_operator_zone(state))
    records = await store.records(meta.trial_id)
    labels = await _labels(state, [r.case_id for r in records], now, complete=True)
    today = _operator_day(state, now)
    start_day = _start_day(state, meta, now)
    end_day = _operator_day(state, RT._parse(meta.ended_at) or now) if meta.ended_at else today  # noqa: SLF001
    days, truncated = stats.trial_days(start_day, end_day)
    day_docs = await store.load_days(days)
    definition = None
    try:
        record = await _library(state).get(runbook_id)
        version = record.runbook.version(int(meta.version)) if record is not None else None
        definition = version.definition if version is not None else None
    except Exception as exc:  # noqa: BLE001 - only the step titles degrade
        logger.info("runbook trial version not read for %s: %s", runbook_id[:80], exc)
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    config = prefs.runbooks.trial
    skips = {key: int(meta.counters.skipped.get(key, 0) or 0)
             for key in ("spend_cap", "headroom", "cap_trial", "cap_global", "queue_full")}
    limits = RunbookTrialLimits(
        trials_spent_today_usd=await _trials_spent_today(state) if include_cost else None,
        daily_spend_usd=float(config.daily_spend_usd) if include_cost else None,
        budget_headroom=float(config.budget_headroom),
        max_cases_per_day=int(meta.settings.max_cases_per_day),
        max_shadow_runs_per_day=int(config.max_shadow_runs_per_day),
        cap_days=int(meta.counters.cap_days), skips=skips,
    )
    names = source_labels_for(state, sources_read)
    # The telemetry is a pure fold over what was just read (the records, the labels, the
    # day documents and the version's definition). At a trial's 2,000 records it takes
    # over a tenth of a second, so it runs in a worker thread, given only these objects
    # and never a store, the bus or the state. The thread still shares the interpreter
    # lock, so this adds no parallel work: the event loop gets its turn every few
    # milliseconds, and keeps serving other requests, polling and the event stream,
    # instead of waiting for the whole fold.
    out = await asyncio.to_thread(
        stats.telemetry,
        meta, records, labels, now=now, today=today, start_day=start_day, days=days,
        days_truncated=truncated, day_docs=day_docs, definition=definition, include_cost=include_cost,
        limits=limits, source_labels=names,
    )
    out.generated_at = iso_now()
    out.day_zone = _operator_zone(state)
    return out


@router.get("/runbooks/{runbook_id}/trial/telemetry", response_model=RunbookTrialTelemetry)
async def get_trial_telemetry(
    runbook_id: str,
    request: Request,
    trial_id: str | None = Query(None, max_length=32),
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialTelemetry:
    """Round 19: every figure of one trial beyond the reading (the current trial, else
    the newest ended one, or ``trial_id``): the funnel, both arms' outcomes, the paired
    difference, the agreement matrices, the distributions and calibration, tool and
    step use, the Lookup dry run by step, the breakdowns, the day series, the spend,
    the limits, the blind reviews and people's resolve time. Hidden cases' answers count
    only in the whole-trial totals (SPEC 4.7). ``409 runbook_scope_unsupported`` under
    row-level data scope; ``503 runbook_trial_unavailable`` when the records, the cases
    or the review ledger cannot be read."""
    viewer, _record = await _viewer_and_record(state, request, runbook_id)
    _refuse_scoped(viewer)
    include_cost = await _cost_visible(request)
    sources_read = await _sources_visible(request)
    key = ("telemetry", *_cache_key(state, request, runbook_id, include_cost), trial_id or "", sources_read)
    cached = _cache_read(key)
    if cached is not None:
        return cached
    generation = _GENERATION["n"]
    try:
        out = await build_telemetry(state, runbook_id, trial_id=trial_id, include_cost=include_cost,
                                    sources_read=sources_read)
    except Exception as exc:  # noqa: BLE001 - an outage is reported, never guessed
        logger.warning("runbook trial telemetry not built for %s: %s", runbook_id[:80], exc)
        raise _http(503, "runbook_trial_unavailable", "The trial could not be read right now. Try again.") from exc
    _cache_write(key, generation, out)
    return out


async def _read_trial_docs(state: AppState, runbook_ids: list[str]) -> dict[str, Any]:
    gate = asyncio.Semaphore(8)

    async def one(runbook_id: str) -> tuple[str, Any]:
        async with gate:
            return runbook_id, await state.runbook_trials.load_trial_doc(runbook_id)

    return dict(await asyncio.gather(*(one(rid) for rid in runbook_ids)))


async def _recent_index(state: AppState, now: datetime) -> dict[str, str]:
    """The ``recent`` hint, backfilled once from the library's operator runbooks'
    trial documents when the index has none (a store from before Round 19): best
    effort, a failed store retries on the next uncached read."""
    from ..stores.runbook_trials import prune_recent

    store = state.runbook_trials
    recent = await store.recent_hint()
    if recent is not None:
        return prune_recent(recent, now=now)
    from ..models import MAX_OPERATOR_RUNBOOKS

    rows = list(await _library(state).list_rows())[:MAX_OPERATOR_RUNBOOKS]
    docs = await _read_trial_docs(state, [row.id for row in rows])
    found: dict[str, str] = {}
    for runbook_id, doc in docs.items():
        for meta in doc.history:
            if meta.ended_at and (runbook_id not in found or meta.ended_at > found[runbook_id]):
                found[runbook_id] = meta.ended_at
    found = prune_recent(found, now=now)
    try:
        await store.set_recent(found, now=now)
    except Exception as exc:  # noqa: BLE001 - served anyway, stored on a later read
        logger.info("runbook trial recent index not stored: %s", exc)
    return found


async def build_overview(state: AppState, viewer: Any, *, include_cost: bool) -> RunbookTrialsOverview:
    """Every running trial and every trial ended in the last 90 days (at most 25),
    running first, newest first, each with its stored reading (never recomputed)."""
    now = _now()
    await trial_summaries(state)  # the self-healing end of the running trials
    active = await state.runbook_trials._index()  # noqa: SLF001 - the store's own hint
    recent = await _recent_index(state, now)
    # Round 20 (LOGS SPEC 4.13): the investigator log access comparison is never listed here.
    from ..constants import INVESTIGATOR_MODE_TRIAL_ID

    ids = sorted((set(active) | set(recent)) - {INVESTIGATOR_MODE_TRIAL_ID})
    docs = await _read_trial_docs(state, ids)
    snap = await catalog.snapshot(_library(state))
    cutoff = now - timedelta(days=RT.TRIAL_RECENT_DAYS)
    running: list[RunbookTrialListItem] = []
    ended: list[RunbookTrialListItem] = []
    for runbook_id in ids:
        row = snap.row(runbook_id)
        if row is None:
            continue
        public = row.live_version is not None or bool(row.retired)
        if not RT.trial_routes_visible(can_see_unpublished=viewer.can_see_unpublished, has_public_version=public):
            continue
        doc = docs.get(runbook_id)
        if doc is None:
            continue
        metas = ([doc.current] if doc.current is not None else []) + list(doc.history)
        for meta in metas:
            if meta.subject != "runbook":
                continue
            item = RunbookTrialListItem(
                runbook_id=runbook_id, title=row.title or runbook_id, origin=row.origin,
                trial_id=meta.trial_id, version=meta.version, trial_origin=meta.origin,
                returned_from_version=meta.returned_from_version if meta.origin == "returned" else None,
                phase=_with_phase(meta, None).phase if meta.phase != "ended" else "ended",
                started_at=meta.started_at, started_by=meta.started_by, ended_at=meta.ended_at,
                ended_by=meta.ended_by, end_reason=meta.end_reason, reading=meta.last_reading,
                paired=int(meta.last_paired), reading_at=meta.reading_at,
                target_pairs=int(meta.settings.target_pairs), min_days=int(meta.settings.min_days),
                days_running=RT.days_running(meta, now),
                spend_usd=round(float(meta.counters.spend_usd or 0.0), 6) if include_cost else None,
                live_version=row.live_version,
            )
            if meta.phase != "ended":
                running.append(item)
                continue
            ended_at = RT._parse(meta.ended_at)  # noqa: SLF001
            if ended_at is not None and ended_at >= cutoff:
                ended.append(item)
    running.sort(key=lambda i: (i.started_at, i.trial_id), reverse=True)
    ended.sort(key=lambda i: (i.ended_at or "", i.trial_id), reverse=True)
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    return RunbookTrialsOverview(
        trials=running + ended[:RT.TRIAL_RECENT_MAX], running=len(running),
        max_active_trials=int(prefs.runbooks.trial.max_active_trials), cost_withheld=not include_cost,
        generated_at=iso_now(),
    )


@router.get("/runbook-trials", response_model=RunbookTrialsOverview)
async def get_runbook_trials(
    request: Request,
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialsOverview:
    """Round 19: every running trial and the trials ended in the last 90 days, for the
    library's Trials panel. A viewer without ``runbooks:manage`` or ``runbooks:publish``
    sees only trials of runbooks with a public version. ``409
    runbook_scope_unsupported`` under row-level data scope; ``503
    runbook_trial_unavailable`` when the trial index cannot be read."""
    from .routes_runbooks import _viewer

    viewer = await _viewer(state, request)
    _refuse_scoped(viewer)
    include_cost = await _cost_visible(request)
    key = ("overview", *_cache_key(state, request, "", include_cost), viewer.can_see_unpublished)
    cached = _cache_read(key)
    if cached is not None:
        return cached
    generation = _GENERATION["n"]
    try:
        out = await build_overview(state, viewer, include_cost=include_cost)
    except Exception as exc:  # noqa: BLE001 - an outage is reported, never guessed
        logger.warning("runbook trials overview not built: %s", exc)
        raise _http(503, "runbook_trial_unavailable", "The trial could not be read right now. Try again.") from exc
    _cache_write(key, generation, out)
    return out


# --------------------------------------------------------------------------- #
# The records (signed cursor)
# --------------------------------------------------------------------------- #
def _cursor_key(state: AppState) -> bytes:
    return hashlib.sha256(b"agentic-soc:runbook-trial-records-cursor:v1\x00" + state.export_cursor_signing_key).digest()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _encode_cursor(state: AppState, payload: dict[str, Any]) -> str:
    body = _b64(json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8"))
    signature = _b64(hmac.new(_cursor_key(state), body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{signature}"


def _decode_cursor(state: AppState, cursor: str, *, viewer: str, trial_id: str, filters_hash: str) -> str:
    """The record id a version 2 cursor resumes after (Round 19: a keyset bound to the
    filters and the sort). A version 1 cursor, another filter set, another viewer,
    trial or Demo run answers ``400 runbook_trial_cursor_invalid``."""
    invalid = _http(400, "runbook_trial_cursor_invalid", "That cursor is not one this server issued.")
    if len(cursor) > CURSOR_MAX_CHARS or not cursor.isascii() or cursor.count(".") != 1:
        raise invalid
    body, signature = cursor.split(".", 1)
    expected = _b64(hmac.new(_cursor_key(state), body.encode("ascii"), hashlib.sha256).digest())
    if not hmac.compare_digest(expected.encode("ascii"), signature.encode("ascii")):
        raise invalid
    try:
        value = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)).decode("utf-8"))
    except (binascii.Error, UnicodeDecodeError, json.JSONDecodeError, ValueError):
        raise invalid from None
    if (
        not isinstance(value, dict) or value.get("v") != _CURSOR_VERSION
        or value.get("sub") != hashlib.sha256(viewer.encode("utf-8")).hexdigest()
        or value.get("t") != trial_id or value.get("d") != (getattr(state, "demo_run_id", None) or "")
        or value.get("f") != filters_hash
        or not isinstance(value.get("after"), str) or not value["after"]
    ):
        raise invalid
    return str(value["after"])


#: Round 19 records filters (SPEC 4.1). Attribute filters may return hidden records
#: (their answers hidden); answer filters consider paired records that can be shown.
_ATTRIBUTE_FILTERS = ("rule", "day", "incumbent", "severity", "source_id", "entity_kind", "tier", "people",
                      "excluded")
_ANSWER_FILTERS = ("disagreement", "normal_action", "trial_action", "verdict_cell")
_SORTS = ("newest", "oldest", "rule", "case")
_FILTER_MAX_CHARS = {"rule": 256, "day": 10, "incumbent": 16, "severity": 16, "source_id": 64,
                     "entity_kind": 32, "tier": 1, "people": 16, "excluded": 32, "disagreement": 5,
                     "normal_action": 8, "trial_action": 8, "verdict_cell": 40, "sort": 8}
_DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_EXCLUSIONS = ("policy_drift", "trial_lost_match", "lost_on_restart", "failed", "timeout", "budget",
               "kill_switch", "spend_cap", "headroom", "reset", "trial_ended", "demo_paused",
               "guidance_unavailable")
_VERDICT_KEYS = ("FALSE_POSITIVE", "TRUE_POSITIVE", "NEEDS_HUMAN", "none")


def _record_filters(request: Request) -> tuple[dict[str, str], str]:
    """The filters and the sort of a records request, validated (each at most once;
    an unknown value answers ``422 runbook_invalid``)."""
    params = request.query_params
    out: dict[str, str] = {}
    for name in (*_ATTRIBUTE_FILTERS, *_ANSWER_FILTERS, "sort"):
        values = params.getlist(name)
        if not values:
            continue
        if len(values) > 1:
            raise _http(422, "runbook_invalid", f"Give {name} at most once.")
        value = values[0]
        if len(value) > _FILTER_MAX_CHARS[name] or not value:
            raise _http(422, "runbook_invalid", f"{name} is not a value this list understands.")
        ok = {
            "day": bool(_DAY_RE.match(value)),
            "incumbent": value in ("none", "earlier_version", "other_runbook"),
            "tier": value in ("0", "1", "2", "3"),
            "people": value in ("false_positive", "true_positive", "waiting", "unlabelled"),
            "excluded": value in ("true", "false", *_EXCLUSIONS),
            "disagreement": value in ("true", "false"),
            "normal_action": value in ("close", "escalate", "person"),
            "trial_action": value in ("close", "escalate", "person"),
            "verdict_cell": value.count(":") == 1 and all(p in _VERDICT_KEYS for p in value.split(":")),
            "sort": value in _SORTS,
        }.get(name, True)
        if not ok:
            raise _http(422, "runbook_invalid", f"{name} is not a value this list understands.")
        out[name] = value
    sort = out.pop("sort", "newest")
    return out, sort


def _filters_hash(filters: dict[str, str], sort: str) -> str:
    canonical = json.dumps({"filters": dict(sorted(filters.items())), "sort": sort}, sort_keys=True,
                           separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def _sort_key(sort: str):
    def newest(r: Any) -> tuple[str, str]:
        return (r.sampled_at or "", r.record_id)

    if sort == "oldest":
        return lambda records: sorted(records, key=newest)
    if sort == "rule":
        return lambda records: sorted(sorted(records, key=newest, reverse=True), key=lambda r: r.rule or "")
    if sort == "case":
        return lambda records: sorted(sorted(records, key=newest, reverse=True),
                                      key=lambda r: r.case_number or r.case_id)
    return lambda records: sorted(records, key=newest, reverse=True)


def _attribute_match(record: Any, label: Any, filters: dict[str, str], runbook_id: str) -> bool:
    for name, value in filters.items():
        if name == "rule" and (record.rule or stats.NOT_RECORDED) != value:
            return False
        if name == "day" and record.day != value:
            return False
        if name == "incumbent" and RT.incumbent_kind(record.incumbent, runbook_id=runbook_id) != value:
            return False
        if name == "severity" and (record.severity or stats.NOT_RECORDED) != value:
            return False
        if name == "source_id" and (record.source_id or stats.NOT_RECORDED) != value:
            return False
        if name == "entity_kind" and (record.entity_kind or stats.NOT_RECORDED) != value:
            return False
        if name == "tier" and str(record.tier) != value:
            return False
        if name == "people":
            if value == "waiting":
                if not stats.blinded(label):
                    return False
            elif value == "unlabelled":
                if label is None or label.classified or stats.blinded(label):
                    return False
            elif label is None or not label.classified or label.outcome != value:
                return False
        if name == "excluded":
            reason = stats.exclusion_of(record)
            if value == "true" and reason is None:
                return False
            if value == "false" and reason is not None:
                return False
            if value not in ("true", "false") and reason != value:
                return False
    return True


def _answer_match(record: Any, label: Any, filters: dict[str, str]) -> bool:
    """Answer filters consider only paired records that can be shown."""
    if not any(name in filters for name in _ANSWER_FILTERS):
        return True
    if stats.kind_of(record) != "paired" or stats.blinded(label):
        return False
    normal = stats.normal_action(record)
    if "disagreement" in filters:
        discordant = (normal == "close") != (record.shadow.action == "close")
        if discordant != (filters["disagreement"] == "true"):
            return False
    if "normal_action" in filters and normal != filters["normal_action"]:
        return False
    if "trial_action" in filters and record.shadow.action != filters["trial_action"]:
        return False
    if "verdict_cell" in filters:
        cell = f"{stats._verdict_key(record.live.verdict)}:{stats._verdict_key(record.shadow.verdict)}"  # noqa: SLF001
        if cell != filters["verdict_cell"]:
            return False
    return True


def source_labels_for(state: AppState, granted: bool) -> dict[str, str]:
    """Each source id's display name for a viewer with ``sources:read`` (else none, and
    the Console shows the id). In Demo Mode the seeded Demo sources are named too."""
    if not granted:
        return {}
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    out: dict[str, str] = {}
    for source in getattr(prefs, "sources", None) or []:
        sid = str(getattr(source, "id", "") or "")
        if sid:
            out[sid] = str(getattr(source, "display_name", "") or sid)
    if getattr(state, "demo_active", False):
        from ..engine.demo_generator import DEMO_SOURCE_NAMES

        for sid, name in DEMO_SOURCE_NAMES.items():
            out.setdefault(sid, name)
    return out


async def _sources_visible(request: Request) -> bool:
    try:
        return ("sources", "read") in await resolve_grants(request, [("sources", "read")])
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        return False


@router.get("/runbooks/{runbook_id}/trial/records", response_model=RunbookTrialRecordsPage)
async def get_trial_records(
    runbook_id: str,
    request: Request,
    trial_id: str | None = Query(None, max_length=32),
    cursor: str | None = Query(None, max_length=CURSOR_MAX_CHARS),
    # Round 19 filters and the sort, documented here and validated by
    # ``_record_filters`` (each at most once; an unknown value answers 422 runbook_invalid).
    rule: str | None = Query(None, description="Exact rule identity, at most 256 characters."),
    day: str | None = Query(None, description="An operator day, YYYY-MM-DD."),
    incumbent: str | None = Query(None, description="none, earlier_version or other_runbook."),
    severity: str | None = Query(None, description="A severity band, at most 16 characters."),
    source_id: str | None = Query(None, description="A source id, at most 64 characters."),
    entity_kind: str | None = Query(None, description="An entity kind, at most 32 characters."),
    tier: str | None = Query(None, description="The match tier, 0 to 3."),
    people: str | None = Query(None, description="false_positive, true_positive, waiting or unlabelled."),
    excluded: str | None = Query(None, description="true, false, or an exclusion reason."),
    disagreement: str | None = Query(None, description="true or false (cases that can be shown only)."),
    normal_action: str | None = Query(None, description="close, escalate or person (cases that can be shown)."),
    trial_action: str | None = Query(None, description="close, escalate or person (cases that can be shown)."),
    verdict_cell: str | None = Query(None, description="<normal>:<trial> over FALSE_POSITIVE, TRUE_POSITIVE, "
                                                       "NEEDS_HUMAN and none (cases that can be shown)."),
    sort: str | None = Query(None, description="newest (default), oldest, rule or case."),
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialRecordsPage:
    """The sampled cases of the current trial (or of ``trial_id``), 50 a page, blinded:
    both arms are hidden (``until_closed``) while the case is open or closed with its
    review pending and has no classification, for every viewer (also while its case or
    the review ledger cannot be read). Round 19: attribute filters (``rule``, ``day``,
    ``incumbent``, ``severity``, ``source_id``, ``entity_kind``, ``tier``, ``people``,
    ``excluded``) may return hidden records; answer filters (``disagreement``,
    ``normal_action``, ``trial_action``, ``verdict_cell``) consider only paired records
    that can be shown, and ``hidden_by_blinding`` counts the hidden ones matching the
    attribute filters; ``sort`` is over immutable record fields; the cursor is a keyset
    bound to the filters. ``409 runbook_scope_unsupported`` while row-level data scope
    applies to the caller."""
    caller, _record = await _viewer_and_record(state, request, runbook_id)
    _refuse_scoped(caller)
    filters, sort = _record_filters(request)
    include_cost = await _cost_visible(request)
    doc = await state.runbook_trials.load_trial_doc(runbook_id)
    meta = doc.find(trial_id) if trial_id else (doc.current or (doc.history[0] if doc.history else None))
    if meta is None:
        return RunbookTrialRecordsPage()
    viewer = current_username(request) or ""
    fhash = _filters_hash(filters, sort)
    after = _decode_cursor(state, cursor, viewer=viewer, trial_id=meta.trial_id, filters_hash=fhash) if cursor else None
    records = [r for r in await state.runbook_trials.records(meta.trial_id) if r.trial_id == meta.trial_id]
    ordered = _sort_key(sort)(records)
    start = 0
    if after is not None:
        position = next((i for i, r in enumerate(ordered) if r.record_id == after), None)
        if position is None:
            raise _http(400, "runbook_trial_cursor_invalid", "That cursor is not one this server issued.")
        start = position + 1
    now = _now()
    if filters:
        # One bulk label read for the whole trial (the filters need every label).
        labels = await _labels(state, [r.case_id for r in records], now)
        attribute = {k: v for k, v in filters.items() if k in _ATTRIBUTE_FILTERS}
        matches = [r for r in ordered
                   if _attribute_match(r, labels.get(r.case_id), attribute, runbook_id)
                   and _answer_match(r, labels.get(r.case_id), filters)]
        hidden = 0
        if any(name in filters for name in _ANSWER_FILTERS):
            hidden = sum(1 for r in ordered
                         if stats.kind_of(r) == "paired" and stats.blinded(labels.get(r.case_id))
                         and _attribute_match(r, labels.get(r.case_id), attribute, runbook_id))
        matched_ids = {r.record_id for r in matches}
        remaining = [r for r in ordered[start:] if r.record_id in matched_ids]
        filtered_total = len(matches)
    else:
        remaining = ordered[start:]
        labels = None
        hidden = 0
        filtered_total = len(ordered)
    page = remaining[:RECORDS_PAGE_SIZE]
    if labels is None:
        labels = await _labels(state, [r.case_id for r in page], now)
    names = source_labels_for(state, await _sources_visible(request))
    rows = [stats.blind(r, labels.get(r.case_id), runbook_id=runbook_id, include_cost=include_cost,
                        source_labels=names) for r in page]
    next_cursor = None
    if len(remaining) > len(page) and page:
        next_cursor = _encode_cursor(state, {
            "v": _CURSOR_VERSION, "t": meta.trial_id, "f": fhash, "after": page[-1].record_id,
            "sub": hashlib.sha256(viewer.encode("utf-8")).hexdigest(),
            "d": getattr(state, "demo_run_id", None) or "",
        })
    return RunbookTrialRecordsPage(records=rows, total=len(records), next_cursor=next_cursor,
                                   filtered_total=filtered_total, hidden_by_blinding=hidden)


# --------------------------------------------------------------------------- #
# The Start trial preview (critique 22)
# --------------------------------------------------------------------------- #
@router.get("/runbooks/{runbook_id}/trial/preview", response_model=RunbookTrialPreview)
async def get_trial_preview(
    runbook_id: str,
    request: Request,
    mode: Literal["start", "return"] = Query("start"),
    meanwhile: Literal["previous", "none"] = Query("previous"),
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialPreview:
    """What a trial of the working version would sample: the cases of the last 30 days
    that the version would have guided on the facts as they stood before their verdict
    (at least, when the read was capped), whether it can start and why not, and the
    settings a start would snapshot. While row-level data scope applies to the caller
    no case is counted and ``scoped`` is true.

    Round 19: the estimates (days to the target and, with ``cost:view``, the cost), and
    ``mode=return``: the live version as if moved back to trial (as the next version
    number), with the return eligibility for ``meanwhile``, the meanwhile options, the
    live version and its open runs. A read, so it works in Demo Mode."""
    viewer, record = await _viewer_and_record(state, request, runbook_id)
    if not viewer.can_see_unpublished:
        raise _http(404, "runbook_not_found", "This runbook does not exist, or you cannot see it.")
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    config = prefs.runbooks.trial
    cost = await _cost_visible(request)
    doc = getattr(record, "runbook", None)
    options: list[RunbookReturnMeanwhileOption] = []
    live_version: int | None = None
    if mode == "return":
        live = getattr(doc, "live", None) if doc is not None else None
        subject = live
        version = int(doc.next_version_number()) if doc is not None else 1
        if doc is None:
            eligibility = RT._eligibility("builtin")  # noqa: SLF001 - the shared sentences
        else:
            active = await active_trial_for(state, runbook_id, record) is not None
            options = _meanwhile_options(state, doc)
            restored = (catalog.previous_published(doc, int(live.version))
                        if live is not None and meanwhile == "previous" else None)
            # The live text's return eligibility with the chosen meanwhile text; whether
            # that choice is available is on its option.
            eligibility = RT.return_eligibility(
                doc, prefs=prefs, active_trial=active,
                meanwhile_hash=catalog.stored_hash(restored) if restored is not None else None,
            )
            live_version = int(live.version) if live is not None else None
    else:
        eligibility = eligibility_for(state, record, runbook_id) or RT._eligibility("not_in_review")  # noqa: SLF001
        subject = catalog.working_version(doc) if doc is not None else None
        version = int(subject.version) if subject is not None else 1
    settings = RT.settings_snapshot(config)
    out = RunbookTrialPreview(
        version=version, days=PREVIEW_DAYS, eligibility=eligibility, settings=settings,
        max_shadow_runs_per_day=int(config.max_shadow_runs_per_day),
        daily_spend_usd=float(config.daily_spend_usd) if cost else None,
        budget_headroom=float(config.budget_headroom),
        headroom_daily=_has_ceiling(state, "daily_usd"),
        headroom_monthly=_has_ceiling(state, "monthly_usd"),
        max_active_trials=int(config.max_active_trials),
        trials_enabled=bool(config.enabled),
        scoped=bool(viewer.scoped),
        live_version=live_version, meanwhile_options=options,
        selection_method=_selection_method(state),  # type: ignore[arg-type]
    )
    try:
        out.active_trials = len(await state.runbook_trials.runbook_trials_running())
    except Exception:  # noqa: BLE001
        out.active_trials = 0
    if subject is None or viewer.scoped:
        return out
    if mode == "return" and live_version is not None and viewer.sees_case_figures:
        try:
            out.open_runs_on_live = int((await catalog.open_runs_by_version(
                state.runbook_runs, runbook_id)).get(live_version, 0))
        except Exception as exc:  # noqa: BLE001 - the figure degrades alone
            logger.warning("runbook open runs not read for %s: %s", runbook_id[:80], exc)
    entries = await catalog.matchable(_library(state), builtin_overlay=catalog.builtin_overlay_of(state))
    entry = RT.trial_matchable(runbook_id, version, subject.definition, started_at=iso_now(),
                               origin=getattr(doc, "origin", "operator"))
    as_published = RT.as_published_catalog(entries, entry, replaces=getattr(doc, "replaces", None))
    cases, capped = await _recent_cases(state)

    def run_preview() -> Any:
        return RT.trial_preview(
            cases, as_published, runbook_id=runbook_id, version=version, days=PREVIEW_DAYS, capped=capped,
            fallback=bool(getattr(prefs.runbooks, "fallback", True)), prefs=prefs,
            source_types=catalog.source_types_of(prefs),
        )

    if _selection_method(state) == "rules":
        preview = run_preview()
    else:
        # Round 21 (RBS-D21): a method other than Rules runs over the cases off the event loop,
        # under the process limiter shared with Settings Compare and the match preview.
        import asyncio

        from ..engine.runbook_select import SelectionBusy, selection_work_slot

        try:
            async with selection_work_slot():
                preview = await asyncio.to_thread(run_preview)
        except SelectionBusy as exc:
            raise _http(429, "runbook_preview_busy", "The trial preview is busy. Try again in a moment.") from exc
    out.considered, out.matched = preview.considered, preview.matched
    out.per_day, out.at_least = preview.per_day, preview.at_least
    per_paired, days, median, estimate = RT.trial_estimates(
        per_day=preview.per_day, max_cases_per_day=settings.max_cases_per_day,
        target_pairs=settings.target_pairs, min_days=settings.min_days, matched_costs=preview.matched_costs,
    )
    out.estimated_paired_per_day, out.estimated_days = per_paired, days
    if cost:
        out.median_case_cost_usd, out.estimated_cost_usd = median, estimate
    return out


def _meanwhile_options(state: AppState, doc: Any) -> list[RunbookReturnMeanwhileOption]:
    """What new cases may get while the live version is in trial (SPEC 5.4): the
    previous published version (when there is one that can be made live again, with
    its guidance limit and same-text flags), or no version of this runbook."""
    from ..config import runbook_guidance_budget
    from ..engine.runbook_model import builtin_runbook as builtin

    live = getattr(doc, "live", None)
    out: list[RunbookReturnMeanwhileOption] = []
    previous = catalog.previous_published(doc, int(live.version)) if live is not None else None
    if previous is None:
        out.append(RunbookReturnMeanwhileOption(
            meanwhile="previous", available=False,
            message="There is no earlier published version to make live.",
        ))
    else:
        prefs = getattr(state, "execution_prefs", None) or state.prefs
        invalid = bool(catalog.publishable_issues(previous.definition, origin=doc.origin, version=previous.version))
        same = live is not None and catalog.stored_hash(previous) == catalog.stored_hash(live)
        over = (not previous.definition.applies_when.always
                and int(previous.prompt_chars) > runbook_guidance_budget(prefs))
        if invalid:
            message = (f"Version {previous.version:,} has problems to fix, so it cannot be made live again.")
        elif same:
            message = RT.INELIGIBLE_MESSAGES["same_as_live"]
        else:
            message = "It becomes live again."
            if over:
                message += (" It is over the investigator guidance limit, so people can follow it but the "
                            "investigator is not given it.")
        out.append(RunbookReturnMeanwhileOption(
            meanwhile="previous", available=not invalid and not same, version=int(previous.version),
            published_at=previous.published_at, published_by=previous.published_by,
            over_guidance_budget=over, invalid=invalid, same_as_live=same, message=message,
        ))
    replaces = getattr(doc, "replaces", None)
    item = builtin(replaces) if replaces else None
    if item is not None:
        message = f"The built-in runbook {item.title} matches these cases again."
    else:
        message = ("Another runbook, the fallback, or no runbook applies, as for any case this runbook does "
                   "not match.")
    out.append(RunbookReturnMeanwhileOption(
        meanwhile="none", available=live is not None,
        builtin_matches_again=item.id if item is not None else None,
        builtin_title=item.title if item is not None else "", message=message,
    ))
    return out


async def _recent_cases(state: AppState) -> tuple[list[Any], bool]:
    try:
        # Open Event activity is never sampled: left out of the read where the store can, and out of
        # the population by ``trial_preview`` everywhere.
        cases = await catalog.recent_cases(state.cases, days=PREVIEW_DAYS, limit=PREVIEW_MAX_CASES + 1,
                                           activity="exclude")
    except Exception as exc:  # noqa: BLE001 - the preview degrades to none
        logger.warning("runbook trial preview cases not read: %s", exc)
        return [], True
    capped = len(cases) > PREVIEW_MAX_CASES
    return list(cases[:PREVIEW_MAX_CASES]), capped


# --------------------------------------------------------------------------- #
# Start and stop
# --------------------------------------------------------------------------- #
@router.post("/runbooks/{runbook_id}/trial", response_model=RunbookDetail)
async def start_trial(
    runbook_id: str,
    body: RunbookTrialStartBody,
    request: Request,
    state: AppState = Depends(get_state),
    _publish=Depends(_PUBLISH),
) -> RunbookDetail:
    """Start a trial of the version in review (or of a draft, which the start sends for
    review in the same write). Refused, with no audit row, in Demo Mode, on a built-in,
    on a stale revision or text, on a version the investigator would not be given
    (``422 runbook_trial_ineligible`` with the reason and its sentence), when the
    publisher wrote the version and a second approver is required, when the runbook
    already has a trial, and at ``max_active_trials``."""
    from .routes_runbooks import _demo_guard, _detail, _raise, _require_record, _title, _viewer

    viewer = await _viewer(state, request)
    _demo_guard(state)
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    if builtin_runbook(runbook_id) is not None:
        eligibility = eligibility_for(state, None, runbook_id)
        raise _http(422, RT.TRIAL_INELIGIBLE_CODE, eligibility.message, reason=eligibility.reason)
    record = await _require_record(state, runbook_id)
    if int(body.expected_revision) != record.revision:
        await _raise(state, viewer, runbook_id, CatalogError(
            409, "runbook_conflict", "Someone else changed this runbook. Reload it to see their changes.",
            revision=record.revision))
    doc = record.runbook
    working = catalog.working_version(doc)
    if working is None or int(working.version) != int(body.version):
        raise _http(409, RT.TRIAL_STATE_CODE, "Only the version in review, or the draft, can start a trial.")
    if catalog.stored_hash(working) != body.content_hash:
        await _raise(state, viewer, runbook_id, CatalogError(
            409, "runbook_conflict", "This version changed after you reviewed it. Reload it and review it again.",
            revision=record.revision))
    live = doc.live
    eligibility = RT.trial_eligibility(working.definition, runbook_id=runbook_id, version=working.version,
                                       origin=doc.origin, prefs=prefs, state=working.state,
                                       content_hash=catalog.stored_hash(working),
                                       live_hash=catalog.stored_hash(live) if live is not None else None)
    if not eligibility.eligible:
        raise _http(422, RT.TRIAL_INELIGIBLE_CODE, eligibility.message, reason=eligibility.reason)
    actor = current_username(request) or ""
    if bool(getattr(prefs.runbooks, "require_distinct_approver", False)):
        if not actor or actor in catalog.version_editors(doc, int(working.version)):
            raise _http(403, "runbook_distinct_approver",
                        "You wrote or edited this version, so another person with publish rights must "
                        "start its trial.")
    if await active_trial_for(state, runbook_id, record) is not None:
        raise _http(409, RT.TRIAL_STATE_CODE, "This runbook already has a trial running.")
    config = prefs.runbooks.trial
    try:
        running = len(await state.runbook_trials.runbook_trials_running())
    except Exception as exc:  # noqa: BLE001
        raise _http(503, "runbook_trial_unavailable", "The trial store could not be read right now.") from exc
    if running >= int(config.max_active_trials):
        raise _http(409, RT.TRIAL_LIMIT_CODE,
                    f"{running:,} trials are already running, the most Settings allows. Stop one first.")
    now = iso_now()
    planned = doc
    if working.state == "draft":
        try:
            planned = catalog.t_submit(doc.model_copy(deep=True), int(working.version), actor=actor, now=now)
        except CatalogError as err:
            await _raise(state, viewer, runbook_id, err)
    settings = RT.settings_snapshot(config, target_pairs=body.target_pairs, min_days=body.min_days)
    meta = RunbookTrialMeta(
        trial_id=RT.new_trial_id(), runbook_id=runbook_id, version=int(working.version),
        content_hash=body.content_hash, started_at=now, started_by=actor, settings=settings,
        selection_method=_selection_method(state),  # type: ignore[arg-type]
    )

    async def write() -> Any:
        from ..stores.runbook_trials import TrialLimitError, TrialStateError

        if working.state == "draft":
            await state.runbook_library.update(
                runbook_id, lambda d: catalog.t_submit(d, int(working.version), actor=actor, now=now),
                expected_revision=record.revision,
            )
        try:
            return await state.runbook_trials.start(meta, max_active=int(config.max_active_trials))
        except TrialLimitError as exc:
            raise _http(409, RT.TRIAL_LIMIT_CODE, str(exc)) from exc
        except TrialStateError as exc:
            raise _http(409, RT.TRIAL_STATE_CODE, str(exc)) from exc

    changes = [c for c in [
        catalog.audit_change(f"version {working.version} state", working.state, "trial"),
    ] if c]
    await audited_write(
        state, sink="control", action="runbook.trial_started",
        target=_target(runbook_id, _title(planned)), expected_revision=record.revision,
        changes=changes, write=write, action_type=ActionType.RUNBOOK, actor=actor, actor_type="human",
        surface=_SURFACE, context=audit_context(request),
        result_summary=f"Started a trial of version {working.version:,}.",
        tool_input={
            "runbook_id": runbook_id, "trial_id": meta.trial_id, "version": meta.version,
            "content_hash": meta.content_hash, "settings": settings.model_dump(mode="json"),
            "submitted": working.state == "draft",
        },
    )
    invalidate_trial_views()
    _note_changed(state)
    return await _detail(state, viewer, runbook_id)


@router.post("/runbooks/{runbook_id}/trial/stop", response_model=RunbookDetail)
async def stop_trial(
    runbook_id: str,
    body: RunbookTrialStopBody,
    request: Request,
    state: AppState = Depends(get_state),
    _publish=Depends(_PUBLISH),
) -> RunbookDetail:
    """Stop the running trial with a reason; the version stays In review, ready to be
    published or sent back. The final figures are recorded on the audit row."""
    from .routes_runbooks import _demo_guard, _detail, _raise, _require_record, _title, _viewer

    viewer = await _viewer(state, request)
    _demo_guard(state)
    reason = (body.reason or "").strip()
    if not reason:
        raise _http(422, "runbook_invalid", "Give a reason for stopping the trial.")
    record = await _require_record(state, runbook_id)
    if body.expected_revision is not None and int(body.expected_revision) != record.revision:
        await _raise(state, viewer, runbook_id, CatalogError(
            409, "runbook_conflict", "Someone else changed this runbook. Reload it to see their changes.",
            revision=record.revision))
    meta = await active_trial_for(state, runbook_id, record)
    if meta is None:
        raise _http(409, RT.TRIAL_STATE_CODE, "This runbook has no trial running.")
    try:
        evidence = await trial_evidence(state, meta)
    except Exception as exc:  # noqa: BLE001 - the stop still records what it can
        logger.warning("runbook trial evidence not read for %s: %s", runbook_id[:80], exc)
        evidence = {"trial_id": meta.trial_id, "version": meta.version}
    actor = current_username(request) or ""
    ended = RT.ended(meta, reason="stopped", by=actor or None, at=iso_now(), note=reason)
    if evidence.get("reading"):
        ended = ended.model_copy(update={"last_reading": evidence["reading"],
                                         "last_paired": int(evidence.get("paired", 0) or 0),
                                         "reading_at": ended.ended_at})

    async def write() -> Any:
        saved = await state.runbook_trials.end(runbook_id, ended)
        if saved is None:
            raise _http(409, RT.TRIAL_STATE_CODE, "This runbook has no trial running.")
        return saved

    await audited_write(
        state, sink="control", action="runbook.trial_stopped",
        target=_target(runbook_id, _title(record.runbook)), expected_revision=record.revision,
        changes=[c for c in [catalog.audit_change(f"version {meta.version} state", "trial", "in_review")] if c],
        write=write, action_type=ActionType.RUNBOOK, actor=actor, actor_type="human",
        surface=_SURFACE, context=audit_context(request),
        result_summary=f"Stopped the trial of version {meta.version:,}.",
        tool_input={"runbook_id": runbook_id, "reason": reason, "trial": evidence},
    )
    invalidate_trial_views()
    _note_changed(state)
    return await _detail(state, viewer, runbook_id)


# --------------------------------------------------------------------------- #
# Round 19: Move back to trial (D2 to D5, D28)
# --------------------------------------------------------------------------- #
RETURN_REASON_REQUIRED = "Give a reason for moving this version back to trial."


def _meanwhile_words(restored: int | None) -> str:
    return (f"version {restored:,} is live meanwhile" if restored is not None
            else "no version of this runbook is live meanwhile")


def _not_started_message(*, reverted: bool, trial: str, number: int, copy: int, restored: int | None) -> str:
    if reverted:
        return f"The trial could not start, so nothing changed: version {number:,} is still live. Try again."
    if trial == "unknown":
        return (f"The trial store could not be read, so this page cannot tell whether the trial started. "
                f"Version {copy:,} is in review and version {number:,} is no longer live. Reload this runbook "
                "to see its state.")
    live_words = f"version {restored:,} is live" if restored is not None else "no version of this runbook is live"
    return (f"The trial could not start. Version {copy:,} is in review and version {number:,} is no longer "
            f"live; {live_words}. Start its trial from this page, or publish it.")


async def _published_from_trial(state: AppState, runbook_id: str, number: int) -> str | None:
    """The newest ended trial of ``runbook_id`` that published version ``number`` (the
    banner link of a returned trial), or None (also when the store cannot be read)."""
    try:
        doc = await state.runbook_trials.load_trial_doc(runbook_id)
    except Exception:  # noqa: BLE001 - only a link
        return None
    for meta in doc.history:
        if meta.end_reason == "published" and int(meta.version) == int(number):
            return meta.trial_id
    return None


@router.post("/runbooks/{runbook_id}/return-to-trial", response_model=RunbookDetail)
async def return_to_trial(
    runbook_id: str,
    body: RunbookReturnToTrialBody,
    request: Request,
    state: AppState = Depends(get_state),
    _publish=Depends(_PUBLISH),
) -> RunbookDetail:
    """Move the live version back to trial (Round 19, D2 to D5). Its text becomes the
    next version number, in review and in trial (D28: published text is never edited in
    place); ``meanwhile`` makes the previous published version live again, or leaves no
    version of this runbook live. No distinct approver and no fresh sign-in (D3).

    The library is written first, then the trial starts (D4). When the trial cannot
    start, the trial document is read again: a trial that is current is indexed (the
    start succeeded) or ended as stopped, and the library change is reverted in the same
    request (audited); the answer says whether it was reverted and whether the trial
    started. A refusal before the write writes no audit row."""
    from ..audit.write import AuditUnavailableError
    from ..stores.runbook_trials import TrialLimitError, TrialStateError
    from .routes_runbooks import (
        _check_document,
        _demo_guard,
        _detail,
        _raise,
        _reproject_ids,
        _require_record,
        _title,
        _viewer,
    )

    viewer = await _viewer(state, request)
    _demo_guard(state)                                                       # 1
    if builtin_runbook(runbook_id) is not None:                              # 2
        raise _http(422, RT.TRIAL_INELIGIBLE_CODE, RT.INELIGIBLE_MESSAGES["builtin"], reason="builtin")
    reason = (body.reason or "").strip()
    if not reason:                                                           # 3
        raise _http(422, "runbook_invalid", RETURN_REASON_REQUIRED)
    record = await _require_record(state, runbook_id)                        # 4
    if int(body.expected_revision) != record.revision:                       # 5
        await _raise(state, viewer, runbook_id, CatalogError(
            409, "runbook_conflict", "Someone else changed this runbook. Reload it to see their changes.",
            revision=record.revision))
    doc = record.runbook
    live = doc.live
    if live is None or int(live.version) != int(body.version):              # 6
        raise _http(409, "runbook_state", catalog.RETURN_ONLY_LIVE)
    if catalog.stored_hash(live) != body.content_hash:                       # 7
        await _raise(state, viewer, runbook_id, CatalogError(
            409, "runbook_conflict", "This version changed after you reviewed it. Reload it and review it again.",
            revision=record.revision))
    if catalog.working_version(doc) is not None:                             # 8
        raise _http(409, "runbook_state", catalog.RETURN_HAS_WORKING)
    if await active_trial_for(state, runbook_id, record) is not None:        # 9
        raise _http(409, RT.TRIAL_STATE_CODE, "This runbook already has a trial running.")
    restored = None
    if body.meanwhile == "previous":
        restored = catalog.previous_published(doc, int(live.version))
        if restored is None:                                                 # 10
            raise _http(409, "runbook_state", catalog.RETURN_NO_PREVIOUS)
        if catalog.publishable_issues(restored.definition, origin=doc.origin, version=restored.version):
            err = catalog.previous_invalid(restored)                         # 11
            raise HTTPException(status_code=err.status, detail=err.detail())
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    eligibility = RT.return_eligibility(                                     # 12
        doc, prefs=prefs, active_trial=False,
        meanwhile_hash=catalog.stored_hash(restored) if restored is not None else None,
    )
    if not eligibility.eligible:
        raise _http(422, RT.TRIAL_INELIGIBLE_CODE, eligibility.message, reason=eligibility.reason)
    config = prefs.runbooks.trial
    try:
        running = len(await state.runbook_trials.runbook_trials_running())
    except Exception as exc:  # noqa: BLE001                                 # 14
        raise _http(503, "runbook_trial_unavailable", "The trial store could not be read right now.") from exc
    if running >= int(config.max_active_trials):                             # 13
        raise _http(409, RT.TRIAL_LIMIT_CODE,
                    f"{running:,} trials are already running, the most Settings allows. Stop one first.")

    actor = current_username(request) or ""
    now = iso_now()
    number = int(live.version)
    copy_number = int(doc.next_version_number())
    restored_number = int(restored.version) if restored is not None else None
    meanwhile = body.meanwhile

    def apply(d: Any) -> Any:
        return catalog.t_return_to_trial(d, number, meanwhile=meanwhile, reason=reason, actor=actor, now=now)

    try:
        planned = apply(doc.model_copy(deep=True))
    except CatalogError as err:
        await _raise(state, viewer, runbook_id, err)
        raise AssertionError("unreachable") from err  # pragma: no cover
    _check_document(planned)
    settings = RT.settings_snapshot(config, target_pairs=body.target_pairs, min_days=body.min_days)
    published_from = await _published_from_trial(state, runbook_id, number)
    meta = RunbookTrialMeta(
        trial_id=RT.new_trial_id(), runbook_id=runbook_id, version=copy_number,
        content_hash=catalog.stored_hash(live), started_at=now, started_by=actor, settings=settings,
        origin="returned", returned_from_version=number, meanwhile=meanwhile,
        restored_version=restored_number, published_from_trial=published_from,
        selection_method=_selection_method(state),  # type: ignore[arg-type]
    )
    reproject = _reproject_ids(doc)

    def spawn_reprojection() -> None:
        try:
            state.spawn_mutation_task(catalog.reproject(getattr(state, "rag", None), set(reproject)),
                                      name=f"runbook-reproject-{runbook_id[:40]}")
        except Exception as exc:  # noqa: BLE001 - the change is saved; retrieval catches up
            logger.warning("runbook reprojection not started for %s: %s", runbook_id[:80], exc)

    async def revert(revision: int, cause: str, trial_ended: bool) -> bool:
        """The compensation (D4), audited; True when the library change was undone."""
        def undo(d: Any) -> Any:
            return catalog.t_undo_return_to_trial(d, copied=copy_number, number=number,
                                                  restored=restored_number, actor=actor, now=iso_now())

        try:
            inverse = catalog.state_changes(planned, undo(planned.model_copy(deep=True)))
        except CatalogError:
            inverse = []
        try:
            await audited_write(
                state, sink="control", action="runbook.return_to_trial_reverted",
                failure="runbook.return_to_trial_revert_failed",
                target=_target(runbook_id, _title(planned)), expected_revision=revision,
                changes=inverse,
                write=lambda: state.runbook_library.update(runbook_id, undo, expected_revision=revision),
                action_type=ActionType.RUNBOOK, actor=actor, actor_type="human", surface=_SURFACE,
                context=audit_context(request),
                result_summary=(f"The trial of version {copy_number:,} could not start, so version "
                                f"{number:,} is live again."),
                tool_input={
                    "runbook_id": runbook_id, "trial_id": meta.trial_id, "version": copy_number,
                    "copied_from": number, "restored_version": restored_number, "cause": cause,
                    "trial_ended": trial_ended,
                },
            )
        except AuditUnavailableError:
            return False
        except Exception as exc:  # noqa: BLE001 - a failed revert is reported, never raised as it
            logger.warning("runbook move back to trial not reverted for %s: %s", runbook_id[:80], exc)
            return False
        return True

    async def write() -> Any:
        # (a) the library first (D4).
        try:
            updated = await state.runbook_library.update(runbook_id, apply, expected_revision=record.revision)
        except Exception as exc:  # noqa: BLE001 - mapped to its HTTP answer (409 runbook_conflict)
            await _raise(state, viewer, runbook_id, exc)
            raise AssertionError("unreachable") from exc  # pragma: no cover
        # (b) then the trial.
        try:
            await state.runbook_trials.start(meta, max_active=int(config.max_active_trials))
            return updated
        except TrialLimitError:
            cause = "trial_limit"
        except TrialStateError:
            cause = "trial_state"
        except Exception:  # noqa: BLE001 - the store: decided by the re-read below
            cause = "trial_store"
        # (c) the start raised: read the trial document again before deciding, because
        # either of its writes can fail after it landed.
        reread_ok, end_failed, trial_ended = True, False, False
        try:
            current = (await state.runbook_trials.load_trial_doc(runbook_id)).current
        except Exception:  # noqa: BLE001
            reread_ok, current = False, None
        if reread_ok and current is not None and current.trial_id == meta.trial_id:
            try:
                if await state.runbook_trials.ensure_indexed(runbook_id, meta.trial_id):
                    return updated  # the start succeeded after all
            except Exception as exc:  # noqa: BLE001
                logger.warning("runbook trial not indexed for %s: %s", runbook_id[:80], exc)
            try:
                saved = await state.runbook_trials.end(runbook_id, RT.ended(
                    current, reason="stopped", by=actor or None, at=iso_now(), note=RT.TRIAL_NOT_INDEXED_NOTE))
                trial_ended = saved is not None
            except Exception as exc:  # noqa: BLE001
                # Only the trial document's write matters (the entry is not indexed):
                # read it again to tell whether that write landed before the error.
                logger.warning("runbook trial not ended for %s: %s", runbook_id[:80], exc)
                try:
                    after_end = (await state.runbook_trials.load_trial_doc(runbook_id)).current
                    trial_ended = after_end is None or after_end.trial_id != meta.trial_id
                    end_failed = not trial_ended
                except Exception:  # noqa: BLE001
                    end_failed = True
        reverted = await revert(updated.revision, cause, trial_ended)
        trial = "unknown" if (not reverted and (not reread_ok or end_failed)) else "not_started"
        invalidate_trial_views()
        _note_changed(state)
        spawn_reprojection()
        status, code = {
            "trial_limit": (409, RT.TRIAL_LIMIT_CODE),
            "trial_state": (409, RT.TRIAL_STATE_CODE),
        }.get(cause, (503, RT.TRIAL_NOT_STARTED_CODE))
        raise _http(status, code, _not_started_message(
            reverted=reverted, trial=trial, number=number, copy=copy_number, restored=restored_number,
        ), reverted=reverted, trial=trial, cause=cause, trial_ended=trial_ended)

    async def after(_result: Any) -> None:
        spawn_reprojection()

    live_after = planned.live
    changes = catalog.state_changes(doc, planned) + [c for c in [
        catalog.audit_change("live content_hash", catalog.stored_hash(live),
                             catalog.stored_hash(live_after) if live_after is not None else None),
        catalog.audit_change("withdrawn_reason", None, reason),
    ] if c]
    await audited_write(
        state, sink="control", action="runbook.returned_to_trial", failure="runbook.return_to_trial_failed",
        target=_target(runbook_id, _title(planned)), expected_revision=record.revision,
        changes=changes, write=write, action_type=ActionType.RUNBOOK, actor=actor, actor_type="human",
        surface=_SURFACE, context=audit_context(request),
        result_summary=(f"Moved version {number:,} back to trial as version {copy_number:,}; "
                        f"{_meanwhile_words(restored_number)}."),
        tool_input={
            "runbook_id": runbook_id, "trial_id": meta.trial_id, "version": copy_number,
            "copied_from": number, "content_hash": meta.content_hash, "meanwhile": meanwhile,
            "restored_version": restored_number, "reason": reason,
            "settings": settings.model_dump(mode="json"), "published_from_trial": published_from,
        },
        after_write=after,
    )
    invalidate_trial_views()
    _note_changed(state)
    return await _detail(state, viewer, runbook_id)


def _target(runbook_id: str, label: str = "") -> Any:
    from .routes_runbooks import _target as target

    return target(runbook_id, label)


__all__ = [
    "PREVIEW_DAYS", "RECORDS_PAGE_SIZE", "TRIAL_RETIRE_CODE", "VIEW_CACHE_SECONDS",
    "active_trial_for", "build_view", "eligibility_for", "end_trial", "invalidate_trial_views",
    "return_eligibility_for", "return_to_trial", "router", "trial_evidence", "trial_summaries",
]

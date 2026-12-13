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

import base64
import binascii
import hashlib
import hmac
import json
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..audit.context import audit_context
from ..audit.write import audited_write
from ..constants import ActionType
from ..engine import runbook_catalog as catalog
from ..engine import runbook_trial as RT
from ..engine import runbook_trial_stats as stats
from ..engine.runbook_catalog import CatalogError
from ..engine.runbook_model import builtin_runbook
from ..models import (
    RunbookDetail,
    RunbookReturnToTrialBody,
    RunbookTrialMeta,
    RunbookTrialMetaView,
    RunbookTrialPreview,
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
_CURSOR_VERSION = 1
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
    """Drop every cached trial view (a start, stop, publish, send back or retire)."""
    _GENERATION["n"] += 1
    _VIEW_CACHE.clear()


def _http(status: int, code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def _now() -> datetime:
    return datetime.now(timezone.utc)


# --------------------------------------------------------------------------- #
# Shared reads (also used by routes_runbooks.py)
# --------------------------------------------------------------------------- #
def _hashes(doc: Any) -> tuple[int | None, str | None, int | None, str | None]:
    in_review = getattr(doc, "in_review", None) if doc is not None else None
    live = getattr(doc, "live", None) if doc is not None else None
    return (
        getattr(in_review, "version", None),
        catalog.stored_hash(in_review) if in_review is not None else None,
        getattr(live, "version", None),
        catalog.stored_hash(live) if live is not None else None,
    )


async def _self_heal(state: AppState, runbook_id: str, meta: RunbookTrialMeta | None, doc: Any) -> RunbookTrialMeta | None:
    """The runbook's trial as it stands: an active trial whose version is no longer in
    review with the pinned hash ends here (``published`` or ``version_changed``) and
    reads as None. Best effort: a store refusal leaves it as read."""
    if meta is None or meta.phase == "ended":
        return meta
    in_review_version, in_review_hash, live_version, live_hash = _hashes(doc)
    ended = RT.end_on_read(meta, in_review_version=in_review_version, in_review_hash=in_review_hash,
                           live_version=live_version, live_hash=live_hash, at=iso_now())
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
    each running trial, at most ``max_active_trials``), after the self-healing end."""
    out: dict[str, RunbookTrialSummary] = {}
    try:
        trials = await state.runbook_trials.active_trials()
    except Exception as exc:  # noqa: BLE001 - the chips degrade alone
        logger.warning("runbook trials not read for the library: %s", exc)
        return out
    for meta in trials:
        try:
            record = await _library(state).get(meta.runbook_id)
        except Exception:  # noqa: BLE001
            record = None
        current = await _self_heal(state, meta.runbook_id, meta, getattr(record, "runbook", None)) \
            if record is not None else meta
        if current is not None and current.phase != "ended":
            out[meta.runbook_id] = RT.summary_of(_with_phase(current, None))
    return out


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
    figures = stats.figures(meta, records, labels, now=now, include_cost=include_cost)
    active = meta.phase != "ended"
    if active:
        meta = await _record_progress(state, meta, figures, records_full=await store.records_full(meta.trial_id))
    view.trial = RunbookTrialMetaView.model_validate(meta.model_dump(mode="json"))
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


async def _record_progress(state: AppState, meta: RunbookTrialMeta, figures: Any, *,
                           records_full: bool) -> RunbookTrialMeta:
    """Store the reading on the running trial (when it moved), move it to ``complete``
    once sampling has stopped, and send the starter's notices once each."""
    from ..engine.runbook_trial_shadow import notify_complete, notify_missed_threat

    phase = RT.phase_now(meta, now=_now(), records_full=records_full)
    reading = figures.reading.reading
    paired = int(figures.disagreements.paired)
    if phase != meta.phase or reading != meta.last_reading or paired != meta.last_paired:
        def change(current: RunbookTrialMeta) -> RunbookTrialMeta:
            return current.model_copy(update={"phase": phase, "last_reading": reading, "last_paired": paired})

        try:
            saved = await state.runbook_trials.update_current(meta.runbook_id, meta.trial_id, change)
            if saved is not None:
                meta = saved
        except Exception as exc:  # noqa: BLE001 - the reading is still served
            logger.info("runbook trial reading not stored: %s", exc)
            meta = meta.model_copy(update={"phase": phase, "last_reading": reading, "last_paired": paired})
    service = getattr(state, "trial_shadows", None)
    env = getattr(service, "env", None)
    if env is not None:
        if meta.phase == "complete" and not meta.notified_complete:
            await notify_complete(env, meta)
        if figures.trial_only_missed > 0 and not meta.notified_missed_threat:
            await notify_missed_threat(env, meta)
    return meta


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


def _decode_cursor(state: AppState, cursor: str, *, viewer: str, trial_id: str) -> int:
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
        or not isinstance(value.get("o"), int) or value["o"] < 0
    ):
        raise invalid
    return int(value["o"])


@router.get("/runbooks/{runbook_id}/trial/records", response_model=RunbookTrialRecordsPage)
async def get_trial_records(
    runbook_id: str,
    request: Request,
    trial_id: str | None = Query(None, max_length=32),
    cursor: str | None = Query(None, max_length=CURSOR_MAX_CHARS),
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialRecordsPage:
    """The sampled cases of the current trial (or of ``trial_id``), newest first, 50 a
    page, blinded: both arms are hidden (``until_closed``) while the case is open or
    closed with its review pending and has no classification, for every viewer (also
    while its case or the review ledger cannot be read). ``409 runbook_scope_unsupported``
    while row-level data scope applies to the caller."""
    caller, _record = await _viewer_and_record(state, request, runbook_id)
    _refuse_scoped(caller)
    include_cost = await _cost_visible(request)
    doc = await state.runbook_trials.load_trial_doc(runbook_id)
    meta = doc.find(trial_id) if trial_id else (doc.current or (doc.history[0] if doc.history else None))
    if meta is None:
        return RunbookTrialRecordsPage()
    viewer = current_username(request) or ""
    offset = _decode_cursor(state, cursor, viewer=viewer, trial_id=meta.trial_id) if cursor else 0
    records = list(reversed(await state.runbook_trials.records(meta.trial_id)))
    page = records[offset: offset + RECORDS_PAGE_SIZE]
    labels = await _labels(state, [r.case_id for r in page], _now())
    rows = [stats.blind(r, labels.get(r.case_id), runbook_id=runbook_id, include_cost=include_cost) for r in page]
    next_offset = offset + len(page)
    next_cursor = None
    if next_offset < len(records):
        next_cursor = _encode_cursor(state, {
            "v": _CURSOR_VERSION, "t": meta.trial_id, "o": next_offset,
            "sub": hashlib.sha256(viewer.encode("utf-8")).hexdigest(),
            "d": getattr(state, "demo_run_id", None) or "",
        })
    return RunbookTrialRecordsPage(records=rows, total=len(records), next_cursor=next_cursor)


# --------------------------------------------------------------------------- #
# The Start trial preview (critique 22)
# --------------------------------------------------------------------------- #
@router.get("/runbooks/{runbook_id}/trial/preview", response_model=RunbookTrialPreview)
async def get_trial_preview(
    runbook_id: str,
    request: Request,
    state: AppState = Depends(get_state),
    _read=Depends(_READ),
    _cases=Depends(_CASES_READ),
) -> RunbookTrialPreview:
    """What a trial of the working version would sample: the cases of the last 30 days
    that the version would have guided on the facts as they stood before their verdict
    (at least, when the read was capped), whether it can start and why not, and the
    settings a start would snapshot. While row-level data scope applies to the caller
    no case is counted and ``scoped`` is true."""
    viewer, record = await _viewer_and_record(state, request, runbook_id)
    if not viewer.can_see_unpublished:
        raise _http(404, "runbook_not_found", "This runbook does not exist, or you cannot see it.")
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    config = prefs.runbooks.trial
    eligibility = eligibility_for(state, record, runbook_id)
    doc = getattr(record, "runbook", None)
    working = catalog.working_version(doc) if doc is not None else None
    version = int(working.version) if working is not None else 1
    out = RunbookTrialPreview(
        version=version, days=PREVIEW_DAYS,
        eligibility=eligibility or RT._eligibility("not_in_review"),  # noqa: SLF001 - the shared sentences
        settings=RT.settings_snapshot(config),
        max_shadow_runs_per_day=int(config.max_shadow_runs_per_day),
        daily_spend_usd=float(config.daily_spend_usd) if await _cost_visible(request) else None,
        budget_headroom=float(config.budget_headroom),
        headroom_daily=_has_ceiling(state, "daily_usd"),
        headroom_monthly=_has_ceiling(state, "monthly_usd"),
        max_active_trials=int(config.max_active_trials),
        trials_enabled=bool(config.enabled),
        scoped=bool(viewer.scoped),
    )
    try:
        out.active_trials = len(await state.runbook_trials.active_trials())
    except Exception:  # noqa: BLE001
        out.active_trials = 0
    if working is None or viewer.scoped:
        return out
    entries = await catalog.matchable(_library(state), builtin_overlay=catalog.builtin_overlay_of(state))
    entry = RT.trial_matchable(runbook_id, version, working.definition, started_at=iso_now(),
                               origin=getattr(doc, "origin", "operator"))
    as_published = RT.as_published_catalog(entries, entry, replaces=getattr(doc, "replaces", None))
    cases, capped = await _recent_cases(state)
    preview = RT.trial_preview(
        cases, as_published, runbook_id=runbook_id, version=version, days=PREVIEW_DAYS, capped=capped,
        fallback=bool(getattr(prefs.runbooks, "fallback", True)), prefs=prefs,
        source_types=catalog.source_types_of(prefs),
    )
    out.considered, out.matched = preview.considered, preview.matched
    out.per_day, out.at_least = preview.per_day, preview.at_least
    return out


async def _recent_cases(state: AppState) -> tuple[list[Any], bool]:
    try:
        cases = await catalog.recent_cases(state.cases, days=PREVIEW_DAYS, limit=PREVIEW_MAX_CASES + 1)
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
        running = len(await state.runbook_trials.active_trials())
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
        running = len(await state.runbook_trials.active_trials())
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

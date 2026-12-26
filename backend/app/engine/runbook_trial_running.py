"""Round 21 (RBT): the one reader of running runbook trials.

Start runbook (``engine.runbook_runs.candidates_for_case``), the attach path
(``engine.runbook_runs.attach_by_person``) and the library's trial chips
(``api.routes_runbook_trials.trial_summaries``) all ask the same question: which runbook
trials are running now, and on which version. This module answers it once.

* **Read only.** It never ends or updates a trial and never writes the library. Two
  store repairs stay exactly as they were and are the stores' own, not trial writes:
  the trial store drops a stale entry from its active index hint
  (``RunbookTrialStore.active_trials``), and the library re-projects a stale index row
  (``RunbookLibraryStore.get`` and ``published_catalog``, skipped while the store is read
  only, which it is in Demo Mode). The self-healing end of a trial whose version changed
  is written by the library route alone: here such a trial reads as not running.
* **Fail-soft.** An unreadable trial store gives no trials, so the picker lists what it
  listed before; a runbook that cannot be read skips its one trial.
* **Few reads.** A Published runbook's document comes from the catalog the caller
  already loaded (``RunbookCatalog.published_docs``, cached per index revision); the
  library is read only for a runbook in trial with no Published version, and only for a
  caller who may see unpublished runbooks.
* **Blinding** (Round 17): a running trial is reported by its version only. Whether a
  case was or will be sampled is never read here.

It imports nothing from ``engine/case_manager.py``, ``api/*`` or any agent, and makes no
model call (#3, #6).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Mapping

from ..models import RunbookDefinition, RunbookTrialMeta
from ..utils import iso_now
from . import runbook_catalog as catalog
from . import runbook_trial as RT

logger = logging.getLogger("tlsoc.engine.runbook_trial_running")

__all__ = [
    "RunningTrial",
    "TrialRead",
    "active_library",
    "ended_on_read",
    "method_in_force",
    "read_running_trials",
    "running_trial_for",
    "running_trials",
    "trial_hashes",
]


def active_library(state: Any) -> Any | None:
    """``state.runbook_library_view`` when the state has one (the Demo view while Demo
    Mode is on, the real library otherwise), else ``state.runbook_library``, else None.
    A ``SimpleNamespace`` holding only ``runbook_library`` (``AppState._runbook_catalog``)
    therefore reads the real library."""
    view = getattr(state, "runbook_library_view", None)
    if view is not None:
        return view
    return getattr(state, "runbook_library", None)


def trial_hashes(doc: Any) -> tuple[int | None, str | None, int | None, str | None]:
    """The runbook's in-review version and its content hash, and its live version and
    its content hash (``runbook_catalog.stored_hash``); ``None`` for what it lacks."""
    in_review = getattr(doc, "in_review", None) if doc is not None else None
    live = getattr(doc, "live", None) if doc is not None else None
    return (
        getattr(in_review, "version", None),
        catalog.stored_hash(in_review) if in_review is not None else None,
        getattr(live, "version", None),
        catalog.stored_hash(live) if live is not None else None,
    )


def ended_on_read(meta: RunbookTrialMeta, doc: Any, *, selection_method: str | None = None) -> RunbookTrialMeta | None:
    """What the self-healing end would end ``meta`` as, or None while it runs (pure).
    Round 21 (R21-RBS, RBS-D9): ``selection_method`` is the runbook selection method in force;
    a trial whose recorded method differs reads as ended."""
    in_review_version, in_review_hash, live_version, live_hash = trial_hashes(doc)
    return RT.end_on_read(
        meta, in_review_version=in_review_version, in_review_hash=in_review_hash,
        live_version=live_version, live_hash=live_hash, at=iso_now(), selection_method=selection_method,
    )


def method_in_force(state: Any) -> str | None:
    """The runbook selection method in force on the real stack, read once per call; None when
    it cannot be read, and while Demo Mode is on (the Demo's synthetic trial is never ended by
    a method the Demo run holds, and the real trials are not read then): no trial then ends on
    read for the method."""
    try:
        from .runbook_select import context_from_prefs

        if bool(getattr(state, "demo_active", False)):
            return None
        prefs = getattr(state, "execution_prefs", None) or getattr(state, "prefs", None)
        return context_from_prefs(prefs).effective_method if prefs is not None else None
    except Exception:  # noqa: BLE001 (a reader never fails on the method)
        return None


@dataclass(frozen=True)
class TrialRead:
    """One running runbook trial as the library route reads it."""

    #: A running runbook trial (subject ``runbook``).
    meta: RunbookTrialMeta
    #: The runbook from the active library; None when unreadable or absent.
    record: Any | None
    #: ``ended_on_read(meta, record.runbook)``; None while it runs or when ``record`` is None.
    ended: RunbookTrialMeta | None


@dataclass(frozen=True)
class RunningTrial:
    """A runbook trial that is running now, as the picker and the attach path read it."""

    runbook_id: str
    #: The version in trial (the runbook's in-review version).
    version: int
    #: The runbook's live version, None when it has none.
    live_version: int | None
    #: The in-review definition's title, summary and phases (plain text).
    title: str
    summary: str
    phases: tuple[str, ...]
    #: The document's origin: ``operator`` or ``imported``.
    origin: str
    #: The in-review definition (search reads its rules and techniques).
    definition: RunbookDefinition


def _running(meta: RunbookTrialMeta, doc: Any, *, selection_method: str | None = None) -> RunningTrial | None:
    """``meta`` as a :class:`RunningTrial` over ``doc``, or None when it is not running
    (ended, another subject, no version in review, a version that changed, or a selection
    method that changed)."""
    if doc is None or meta.phase == "ended" or meta.subject != "runbook":
        return None
    in_review = getattr(doc, "in_review", None)
    if in_review is None or ended_on_read(meta, doc, selection_method=selection_method) is not None:
        return None
    definition = in_review.definition
    live = getattr(doc, "live", None)
    origin = "imported" if getattr(doc, "origin", "operator") == "imported" else "operator"
    return RunningTrial(
        runbook_id=meta.runbook_id,
        version=int(in_review.version),
        live_version=int(live.version) if live is not None else None,
        title=definition.title,
        summary=definition.summary,
        phases=tuple(definition.phases),
        origin=origin,
        definition=definition,
    )


async def read_running_trials(state: Any) -> list[TrialRead]:
    """For the library route's trial chips only: one ``runbook_trials_running()`` read
    (the active real or Demo store; the ``@investigator-logs`` comparison is never in
    it) and one ``get`` per trial from :func:`active_library`. Ordered by runbook id. A
    store failure is logged at warning and gives ``[]``; a library failure for one
    runbook gives that entry ``record=None``. Never ends or updates a trial."""
    try:
        metas = await state.runbook_trials.runbook_trials_running()
    except Exception as exc:  # noqa: BLE001 (the chips degrade alone)
        logger.warning("runbook trials not read: %s", exc)
        return []
    library = active_library(state)
    method = method_in_force(state)
    out: list[TrialRead] = []
    for meta in sorted(metas, key=lambda m: m.runbook_id):
        try:
            record = await library.get(meta.runbook_id) if library is not None else None
        except Exception:  # noqa: BLE001 (one unreadable runbook keeps its chip as stored)
            record = None
        ended = (ended_on_read(meta, getattr(record, "runbook", None), selection_method=method)
                 if record is not None else None)
        out.append(TrialRead(meta=meta, record=record, ended=ended))
    return out


async def running_trials(
    state: Any, *, docs: Mapping[str, Any], include_unpublished: bool,
) -> dict[str, RunningTrial]:
    """The trials that are running now, by runbook id, for the picker. One
    ``runbook_trials_running()`` read. A trial's document is ``docs[runbook_id]`` (the
    Published documents the caller's catalog already holds); when it is absent and
    ``include_unpublished``, one ``get`` from :func:`active_library` (a failure skips that
    trial); when it is absent otherwise, the trial is skipped without any read. A trial
    is kept when its document has an in-review version and the self-healing end would
    not end it. Never raises."""
    store = getattr(state, "runbook_trials", None)
    if store is None:
        return {}
    try:
        metas = await store.runbook_trials_running()
    except Exception as exc:  # noqa: BLE001 (no trials: the picker lists what it listed before)
        logger.info("runbook trials not read for Start runbook: %s", exc)
        return {}
    library = None
    method = method_in_force(state)
    out: dict[str, RunningTrial] = {}
    for meta in metas:
        try:
            doc = docs.get(meta.runbook_id)
            if doc is None:
                if not include_unpublished:
                    continue
                if library is None:
                    library = active_library(state)
                if library is None:
                    continue
                record = await library.get(meta.runbook_id)
                doc = getattr(record, "runbook", None) if record is not None else None
            running = _running(meta, doc, selection_method=method)
        except Exception as exc:  # noqa: BLE001 (skip the one trial)
            logger.info("runbook trial for %s not read for Start runbook: %s", str(meta.runbook_id)[:80], exc)
            continue
        if running is not None:
            out[meta.runbook_id] = running
    return out


async def running_trial_for(state: Any, runbook_id: str, doc: Any | None) -> RunningTrial | None:
    """The one runbook's running trial: one ``current(runbook_id)`` read checked against
    ``doc``, the document the caller already holds (never a library read here). None for
    ``doc is None``, an ended trial, a changed version or any failure."""
    if doc is None or not runbook_id:
        return None
    store = getattr(state, "runbook_trials", None)
    if store is None:
        return None
    try:
        meta = await store.current(runbook_id)
        if meta is None:
            return None
        return _running(meta, doc, selection_method=method_in_force(state))
    except Exception as exc:  # noqa: BLE001 (a start never fails on a trial read)
        logger.info("runbook trial for %s not read: %s", str(runbook_id)[:80], exc)
        return None

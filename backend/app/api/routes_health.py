"""The Health page's reads (Round 20 HEALTH, health SPEC 4.3 to 4.5 and 5.5).

* ``GET /api/health/runtime?history=none|hour|day`` (``settings:read``): one
  server-assembled reading of every runtime signal, its verdict, the section states and
  the checks that hold, filtered for the viewer (HEALTH-D9). The shared reading is built
  at most every 5 seconds per stack (single flight); each viewer pays only the filter.
  Reading it writes nothing, starts no work and calls no network (HEALTH-D14): the store
  probe is a read, the source rows never schedule the key check, and the release check,
  the update supervisor and the readiness sentinel are never touched.
* ``GET /api/health/runtime/support`` (``settings:read``): the secret-free JSON summary
  for Copy diagnostics (HEALTH-D11), withholding what the page withholds for the same
  viewer, after one coalesced ``health.support_copied`` audit row per viewer per 10
  minutes (HEALTH-D10), written to the control audit before the answer, best effort.

A dependency that fails is an unknown, never an error. Only a defect in the assembler
itself answers ``503 {"detail": {"code": "health_unavailable"}}``, logged with the
exception's class, never its text (A23b).
"""

from __future__ import annotations

import asyncio
import logging
import weakref
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse

from ..audit.context import audit_context
from ..audit.views import ViewRecorder
from ..constants import ActionType
from ..engine import health_assess, runtime_health
from ..models_health import (
    AiBlock,
    ApiReading,
    ApplicationBlock,
    BackgroundBlock,
    CachesBlock,
    CollectionReading,
    EventLoopReading,
    HealthSupportSummary,
    ProcessCpu,
    ProcessMemory,
    RealtimeBlock,
    RuntimeHealth,
    SourcesBlock,
    StoreBlock,
)
from ..state import AppState
from .deps import get_state, require_permission, resolve_access

logger = logging.getLogger("tlsoc.api.health")

router = APIRouter(prefix="/api", tags=["health"])

#: The shared reading is reused for this long (health SPEC 5.5).
SNAPSHOT_TTL_S = 5.0
SUPPORT_ACTION = "health.support_copied"
SUPPORT_SURFACE = "health"
SUPPORT_COALESCE_SECONDS = 600.0
SUPPORT_SUMMARY = "Copied the Health diagnostics summary."
UNAVAILABLE = {"code": "health_unavailable"}

#: Copy diagnostics writes one ``health.support_copied`` row per viewer per 10 minutes.
SUPPORT_RECORDER = ViewRecorder(
    window=SUPPORT_COALESCE_SECONDS, action=SUPPORT_ACTION, surface=SUPPORT_SURFACE,
    action_type=ActionType.AUDIT_VIEW,
)

_READ = require_permission("settings", "read")

#: Per application state: the shared reading and the build in flight, by stack key.
_CACHE: weakref.WeakKeyDictionary[Any, dict[str, Any]] = weakref.WeakKeyDictionary()


def _stack_key(state: AppState) -> str:
    """``state.demo_run_id or "real"``: a Demo reading is never served after Demo mode
    ends (health SPEC 4.9)."""
    return str(getattr(state, "demo_run_id", None) or "real")


def _fill_missing(state: AppState, snap: Any) -> None:
    """A block whose read failed is replaced by an empty one (its unknown is already
    listed), so the page still renders every other figure."""
    if snap.application is None:
        from .. import __version__

        snap.application = ApplicationBlock(
            version=__version__, release_channel="testing", commit_sha="unknown", build_time="unknown",
            provenance_complete=False, started_at=snap.started_at, uptime_seconds=runtime_health.uptime_seconds(),
            background_started=runtime_health.background_started(),
            platform=runtime_health.fail_open(runtime_health.platform_text, "unknown", set(), "platform"),
            memory=ProcessMemory(), cpu=ProcessCpu(), event_loop=EventLoopReading(), api=ApiReading(),
            threads=0, asyncio_tasks=0,
        )
    if snap.store is None:
        snap.store = StoreBlock(
            backend=runtime_health.store_backend(state), store_type=runtime_health.store_type(state),
            persistent=runtime_health.store_type(state) != "InMemoryESClient", top_bar="unreachable",
        )
    if snap.sources is None:
        snap.sources = SourcesBlock(collection=CollectionReading(running=False))
    if snap.ai is None:
        snap.ai = AiBlock()
    if snap.background is None:
        snap.background = BackgroundBlock()
    if snap.realtime is None:
        snap.realtime = RealtimeBlock()
    if snap.caches is None:
        snap.caches = CachesBlock()


async def _assemble(state: AppState) -> RuntimeHealth:
    """The shared, unfiltered reading (health SPEC 5.5 steps 2 to 4)."""
    hub = runtime_health.hub_for(state)
    sampler = runtime_health.sampler_for(state)
    snap = await runtime_health.collect(state, with_rows=True, refresh=True, sampler=sampler)
    if sampler is not None and sampler.running:
        # The dwell state and the "since" map are the sampler's: a route read never
        # erases or resets a time the sampler holds.
        previous, commit = sampler.state, False
    else:
        previous, commit = hub.assess_state or health_assess.AssessState(), True
    checks, sections, new_state = health_assess.assess(
        snap, demo_active=snap.demo_active, previous=previous, now=snap.now)
    if commit:
        hub.assess_state = new_state
    _fill_missing(state, snap)
    return RuntimeHealth(
        summary=health_assess.build_summary(snap, checks, sections),
        demo_active=snap.demo_active,
        application=snap.application, store=snap.store, sources=snap.sources, ai=snap.ai,
        background=snap.background, realtime=snap.realtime, caches=snap.caches, audit=snap.audit,
        history=None, restricted=[],
    )


async def shared_reading(state: AppState) -> RuntimeHealth:
    """The shared reading, built at most every 5 s per stack; concurrent requests await
    the same build (single flight, A21)."""
    slot = _CACHE.setdefault(state, {"value": None, "at": None, "key": None, "building": {}})
    key = _stack_key(state)
    now = runtime_health.CLOCKS.mono()
    if slot["key"] == key and slot["value"] is not None and now - slot["at"] < SNAPSHOT_TTL_S:
        return slot["value"]
    building: dict[str, asyncio.Future] = slot["building"]
    future = building.get(key)
    if future is not None:
        return await asyncio.shield(future)
    future = asyncio.get_running_loop().create_future()
    future.add_done_callback(lambda f: f.cancelled() or f.exception())
    building[key] = future
    try:
        value = await _assemble(state)
    except BaseException as exc:
        if not future.done():
            future.set_exception(exc)
        raise
    finally:
        building.pop(key, None)
    slot.update(value=value, at=runtime_health.CLOCKS.mono(), key=key)
    if not future.done():
        future.set_result(value)
    return value


async def _reading_or_503(state: AppState) -> RuntimeHealth:
    try:
        return await shared_reading(state)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 (a defect: logged by class, never its text)
        logger.error("Health could not be assembled (%s)", type(exc).__name__)
        raise HTTPException(status_code=503, detail=dict(UNAVAILABLE)) from None


#: The list items whose ``None``-valued optional fields are left out of the body (the
#: schema marks them optional, so an absent key and ``null`` mean the same): fifty
#: source rows and the worker rows stay inside the 40 KiB budget (health SPEC 5.5).
_SPARSE_LISTS: tuple[tuple[str, str], ...] = (("sources", "rows"), ("background", "workers"))


def _body(view: RuntimeHealth) -> dict[str, Any]:
    body = view.model_dump(mode="json")
    for block, key in _SPARSE_LISTS:
        items = (body.get(block) or {}).get(key)
        if isinstance(items, list):
            body[block][key] = [{k: v for k, v in item.items() if v is not None} for item in items]
    return body


@router.get("/health/runtime", response_model=RuntimeHealth)
async def runtime_health_read(
    request: Request,
    history: Literal["none", "hour", "day"] = Query(default="hour"),
    state: AppState = Depends(get_state),
    _=Depends(_READ),
) -> JSONResponse:
    """Every runtime signal this backend keeps, its verdict and reasons, for this
    viewer (see the module docstring). Writes nothing. A source or worker row leaves
    out its optional fields that are ``null``."""
    shared = await _reading_or_503(state)
    access = await resolve_access(request)
    view = health_assess.filter_for_viewer(shared, access.allows)
    if history != "none":
        sampler = runtime_health.sampler_for(state)
        if sampler is not None:
            try:
                # The trend follows the blocks' grants (HEALTH-D9): a series whose
                # block this viewer may not read is left out.
                view.history = health_assess.filter_history(
                    sampler.history(history, demo=shared.demo_active), view.restricted)
            except Exception as exc:  # noqa: BLE001 (trends are optional)
                logger.debug("health history failed (%s)", type(exc).__name__)
    return JSONResponse(_body(view), headers={"Cache-Control": "no-store"})


@router.get("/health/runtime/support", response_model=HealthSupportSummary)
async def runtime_health_support(
    request: Request,
    response: Response,
    state: AppState = Depends(get_state),
    _=Depends(_READ),
) -> HealthSupportSummary:
    """The Copy diagnostics summary (HEALTH-D11): ids, enums, counts, durations,
    versions and timestamps only, withholding what the page withholds for this viewer.
    One coalesced ``health.support_copied`` audit row per viewer per 10 minutes, written
    before the answer; a failed write is counted as a dropped view row and the read
    still answers."""
    response.headers["Cache-Control"] = "no-store"
    shared = await _reading_or_503(state)
    access = await resolve_access(request)
    view = health_assess.filter_for_viewer(shared, access.allows)
    try:
        summary = health_assess.support_summary(view, access.allows)
    except Exception as exc:  # noqa: BLE001 (a defect: logged by class, never its text)
        logger.error("Health support summary failed (%s)", type(exc).__name__)
        raise HTTPException(status_code=503, detail=dict(UNAVAILABLE)) from None
    user = getattr(access, "user", None)
    await SUPPORT_RECORDER.note(
        state.control_audit,
        actor=str(getattr(user, "username", "") or "") or "default",
        view={"view": "health_support"},
        summary=SUPPORT_SUMMARY,
        context=audit_context(request),
    )
    return summary


def reset() -> None:
    """Tests only."""
    _CACHE.clear()
    SUPPORT_RECORDER.reset()


__all__ = ["SUPPORT_RECORDER", "router", "runtime_health_read", "runtime_health_support", "shared_reading"]

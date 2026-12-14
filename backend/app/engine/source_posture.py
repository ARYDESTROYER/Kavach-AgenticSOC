"""A saved source's key posture and its background refresher (Round 19 SRC, D9, sources
SPEC 4.6).

A saved source whose key has more access than Agentic SOC allows keeps polling; its
health row reads Error with the finding "Its key has more access than Agentic SOC
allows." The posture lives in a process-local :data:`POSTURE_CACHE` seeded from the
``source_tests`` store and updated on every write (a test, a save, a check). Missing or
older than six hours, it is refreshed by one single-flight task started from
``GET /api/sources/health``, 60 s after startup and after every ``rebuild_log_source``
(the real stack only; at most once per source per six hours, failures included), which
writes a ``source.key_checked`` audit row first and then stores the result.

Only identity and privilege reads on the source's own read-only client (#1); nothing
here changes a source, a case or ``decide()``.
"""

from __future__ import annotations

import asyncio
import logging
import time
import weakref
from datetime import datetime
from typing import Any

from ..models_sources import SourceKeyPosture
from ..utils import now_utc

logger = logging.getLogger("tlsoc.source_posture")

POSTURE_TTL_S = 21600
POSTURE_STARTUP_DELAY_S = 60
KEY_CHECK_ACTOR = "source_posture"

#: ``{(kv identity, source_id): SourceKeyPosture}``
POSTURE_CACHE: dict[tuple[int, str], SourceKeyPosture] = {}
_ATTEMPTED: dict[tuple[int, str], float] = {}
_SEEDED: set[int] = set()
_TASKS: dict[int, asyncio.Task[Any]] = {}
#: ``{stack: weak reference to the store the stack id names}``: an id is reused once its
#: store is gone, and a new store under a reused id never inherits the old one's entries.
_STORES: dict[int, Any] = {}
#: Tests may turn the background refresher on for an AppState without a poller.
FORCE_REFRESH = False


def _stack(state: Any) -> int:
    kv = getattr(state, "kv", None)
    stack = id(kv)
    ref = _STORES.get(stack)
    if ref is not None and ref() is kv:
        return stack
    if ref is not None:
        # The store this id named is gone and a new one took its id: nothing it cached,
        # attempted, seeded or scheduled belongs to the new one.
        _forget_stack_id(stack)
    try:
        _STORES[stack] = weakref.ref(kv)
    except TypeError:  # not weakly referenceable (no store at all): nothing to track
        return stack
    if len(_STORES) > 64:  # Demo stacks come and go: drop the bookkeeping of gone stores
        for old in [k for k, r in _STORES.items() if r() is None]:
            _STORES.pop(old, None)
            _forget_stack_id(old)
    return stack


def _forget_stack_id(stack: int) -> None:
    for cache in (POSTURE_CACHE, _ATTEMPTED):
        for key in [k for k in cache if k[0] == stack]:
            cache.pop(key, None)
    _SEEDED.discard(stack)
    task = _TASKS.pop(stack, None)
    if task is not None:
        _drop(task)


def cached(state: Any, source_id: str) -> SourceKeyPosture | None:
    return POSTURE_CACHE.get((_stack(state), str(source_id)))


async def remember(state: Any, source_id: str, posture: SourceKeyPosture, *, store: Any = None) -> None:
    """Keep ``posture`` for the source (cache and store)."""
    POSTURE_CACHE[(_stack(state), str(source_id))] = posture
    if store is None:
        from ..stores.source_tests import source_test_store_for

        store = source_test_store_for(state.kv)
    await store.put_posture(str(source_id), posture)


def forget(state: Any, source_id: str) -> None:
    key = (_stack(state), str(source_id))
    POSTURE_CACHE.pop(key, None)
    _ATTEMPTED.pop(key, None)


def forget_stack(state: Any) -> None:
    """Drop every cached posture, attempt and seed mark of this stack (the sources and
    factory resets), so a source re-created with the same id never inherits a finding."""
    stack = _stack(state)
    for cache in (POSTURE_CACHE, _ATTEMPTED):
        for key in [k for k in cache if k[0] == stack]:
            cache.pop(key, None)
    _SEEDED.discard(stack)


async def seed(state: Any) -> None:
    """Fill the cache from the store once per stack (cheap: one read per source)."""
    stack = _stack(state)
    if stack in _SEEDED:
        return
    _SEEDED.add(stack)
    try:
        from ..stores.source_tests import source_test_store_for

        store = source_test_store_for(state.kv)
        for src in getattr(state.prefs, "sources", []) or []:
            posture = await store.posture(src.id)
            if posture is not None:
                POSTURE_CACHE.setdefault((stack, src.id), posture)
    except Exception as exc:  # noqa: BLE001 (advisory)
        logger.info("source key posture seed skipped: %s", type(exc).__name__)


def _age_s(posture: SourceKeyPosture | None) -> float | None:
    if posture is None or not posture.checked_at:
        return None
    try:
        then = datetime.fromisoformat(str(posture.checked_at))
        return (now_utc() - then).total_seconds()
    except (TypeError, ValueError):
        return None


def _due(state: Any, src: Any) -> bool:
    from ..connectors.registry import get_registry

    try:
        if not get_registry().is_pull(src.source_type) or get_registry().is_receiver(src.source_type):
            return False
    except Exception:  # noqa: BLE001
        return False
    key = (_stack(state), str(src.id))
    last = _ATTEMPTED.get(key)
    if last is not None and time.monotonic() - last < POSTURE_TTL_S:
        return False
    age = _age_s(POSTURE_CACHE.get(key))
    return age is None or age >= POSTURE_TTL_S


def refresher_enabled(state: Any) -> bool:
    """The real stack with live receivers (a served backend), or a test that asks."""
    return FORCE_REFRESH or bool(getattr(state, "_receivers_enabled", False))


def _drop(task: asyncio.Task[Any]) -> None:
    """Cancel a refresher task wherever it runs, and never touch a closed loop.

    A task on the running loop, or on an open loop that is not running, is cancelled in
    place; one on another thread's running loop is cancelled through that loop's
    thread-safe queue; one whose loop is closed is only forgotten (it went with its loop).
    """
    if task.done():
        return
    try:
        loop = task.get_loop()
        if loop.is_closed():
            return
        try:
            current: asyncio.AbstractEventLoop | None = asyncio.get_running_loop()
        except RuntimeError:
            current = None
        if loop is current or not loop.is_running():
            task.cancel()
        else:
            loop.call_soon_threadsafe(task.cancel)
    except RuntimeError:  # the loop closed in the meantime
        pass


def schedule(state: Any, *, delay_s: float = 0.0) -> asyncio.Task[Any] | None:
    """Start the single-flight refresher when one is not running (never in Demo).

    A refresher left on another event loop (an earlier server in the same process, or a
    loop that has closed) is cancelled and forgotten, and a new one starts on this loop.
    """
    if not refresher_enabled(state) or getattr(state, "demo_active", False):
        return None
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return None
    stack = _stack(state)
    running = _TASKS.get(stack)
    if running is not None and not running.done():
        if running.get_loop() is loop:
            return running
        _drop(running)
    task = loop.create_task(_refresh(state, delay_s))
    _TASKS[stack] = task

    def _done(finished: asyncio.Task[Any], stack: int = stack) -> None:
        if _TASKS.get(stack) is finished:
            _TASKS.pop(stack, None)

    task.add_done_callback(_done)
    return task


async def stop(state: Any) -> None:
    """Cancel this stack's refresher at shutdown, before its loop closes."""
    task = _TASKS.pop(_stack(state), None)
    if task is None or task.done():
        return
    _drop(task)
    try:
        if task.get_loop() is asyncio.get_running_loop():
            await asyncio.wait({task}, timeout=1.0)
    except RuntimeError:
        pass


async def _refresh(state: Any, delay_s: float) -> None:
    if delay_s > 0:
        await asyncio.sleep(delay_s)
    await seed(state)
    for src in list(getattr(state.prefs, "sources", []) or []):
        if getattr(state, "demo_active", False):
            return
        if not _due(state, src):
            continue
        _ATTEMPTED[(_stack(state), str(src.id))] = time.monotonic()
        try:
            await check_one(state, src)
        except Exception as exc:  # noqa: BLE001 (one source never stops the rest)
            logger.info("key check of %s failed: %s", src.id, type(exc).__name__)


async def check_one(state: Any, src: Any) -> SourceKeyPosture:
    """Check one saved source's key; audit the check, then store the result."""
    from ..api.routes_source_test import manifest_labels
    from ..constants import ActionType
    from ..models import AuditTarget
    from . import source_test as engine

    labels, secret_keys = manifest_labels(src.source_type.value)
    target = engine.build_target(prefs=state.prefs, secrets=state.secrets, deployment_client=state.es, saved=src,
                                 source_type=src.source_type.value, labels=labels, secret_keys=secret_keys)
    try:
        posture = await engine.key_posture(target, via="check")
    finally:
        await target.close()
    outcome = "failure" if posture.status == "unknown" else "success"
    await state.control_audit.record_strict(
        action_type=ActionType.ES_QUERY, surface="sources", actor=KEY_CHECK_ACTOR, actor_type="system",
        action="source.key_checked", outcome=outcome, source_id=src.id,
        target=AuditTarget(type="source", id=src.id, label=src.display_name or src.id),
        tool_input={"posture": posture.status, "reasons": posture.reasons[:4],
                    "endpoint": target.connection.endpoint},
        result_summary=f"Checked the key of source {engine.quote(src.id)}: {posture.status}.",
    )
    await remember(state, src.id, posture)
    return posture


def reset() -> None:
    """Tests only. Safe from any thread and with any loop state: a refresher on a closed
    loop is forgotten, one on another loop is cancelled there (:func:`_drop`)."""
    POSTURE_CACHE.clear()
    _ATTEMPTED.clear()
    _SEEDED.clear()
    _STORES.clear()
    tasks = list(_TASKS.values())
    _TASKS.clear()
    for task in tasks:
        _drop(task)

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
#: Tests may turn the background refresher on for an AppState without a poller.
FORCE_REFRESH = False


def _stack(state: Any) -> int:
    return id(getattr(state, "kv", None))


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


def schedule(state: Any, *, delay_s: float = 0.0) -> asyncio.Task[Any] | None:
    """Start the single-flight refresher when one is not running (never in Demo)."""
    if not refresher_enabled(state) or getattr(state, "demo_active", False):
        return None
    stack = _stack(state)
    running = _TASKS.get(stack)
    if running is not None and not running.done():
        return running
    try:
        task = asyncio.get_running_loop().create_task(_refresh(state, delay_s))
    except RuntimeError:
        return None
    _TASKS[stack] = task
    return task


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
    """Tests only."""
    POSTURE_CACHE.clear()
    _ATTEMPTED.clear()
    _SEEDED.clear()
    for task in _TASKS.values():
        task.cancel()
    _TASKS.clear()

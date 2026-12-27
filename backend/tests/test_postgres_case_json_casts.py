"""PostgreSQL acceptance: epoch-scale JSON integers on the cases table (Round 21, FIX-D1, FIX-D16).

The drain's second pass reads event-born deferred candidates decided in the last 24 hours,
comparing ``routing.decided_at_ms`` (epoch milliseconds, about 1.77e12) with a bound
parameter. Through 0.2.1 the value was read with ``as_integer()``, which casts to
``INTEGER``: on PostgreSQL with asyncpg the compared parameter was bound as ``int4`` and the
read failed before the server saw it, every time it ran, with or without rows. The
``member_count`` sort cast the same way. SQLite's ``INTEGER`` is already 64-bit, so only a
real PostgreSQL server proves the fix: both values are read as text and cast once to
``BIGINT``.

This module also holds ``test_only_and_exclude_on_postgresql``, moved here unchanged from
``test_case_list_activity.py`` (where no lane ran it); its helpers stay in that module and are
imported from it, as ``round19_trial_helpers`` is.

Point ``POSTGRES_TEST_DB_URL`` (or a ``postgresql`` ``STATE_DB_URL``) at a server; the URL is
used only to create and drop one scratch database per test. Without it the whole module skips;
the PostgreSQL acceptance step in CI refuses a skip.
"""

from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import fail_open
from app.engine.events_routing import EVENTS_SHARE_REASON_DAILY
from app.engine.poller_manager import PollerManager
from app.models import Case, CaseRouting, Entity
from app.stores.sql import SqlCaseRepository, build_async_engine, create_all
from app.utils import now_utc, to_millis
from tests.test_case_list_activity import (
    EXPECTED_ONLY,
    LEGACY_CANDIDATE,
    _case,
    _corpus,
    _postgres_url,
)

POSTGRES_URL = _postgres_url()

pytestmark = [
    pytest.mark.asyncio,
    pytest.mark.skipif(
        not POSTGRES_URL,
        reason=(
            "no PostgreSQL configured; set POSTGRES_TEST_DB_URL (or a postgresql "
            "STATE_DB_URL) to run the real-PostgreSQL JSON cast tests"
        ),
    ),
]

#: A tick far in the future, so every saved case is older than it.
TICK = "2099-01-01T00:00:00+00:00"
HOUR_MS = 3600 * 1000


@asynccontextmanager
async def _scratch_engine():
    """One scratch database for one test, dropped afterwards."""
    admin = create_async_engine(POSTGRES_URL, isolation_level="AUTOCOMMIT")
    database = f"tlsoc_test_{uuid.uuid4().hex[:16]}"
    try:
        async with admin.connect() as conn:
            await conn.execute(text(f'CREATE DATABASE "{database}"'))
        url = make_url(POSTGRES_URL).set(database=database)
        engine = build_async_engine(url.render_as_string(hide_password=False))
        try:
            await create_all(engine)
            yield engine
        finally:
            await engine.dispose()
            async with admin.connect() as conn:
                await conn.execute(text(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE)'))
    finally:
        await admin.dispose()


def _deferred(i: int, *, rank: int, decided_ms: int | None) -> Case:
    """An event-born candidate the events share held, decided at ``decided_ms`` (no routing
    record at all when None)."""
    return Case(
        case_id=f"case-{i:03d}", cluster_signature=f"sig-{i}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=f"198.51.100.{i}"), status=CaseStatus.OPEN,
        awaiting_reason=EVENTS_SHARE_REASON_DAILY, origin_role="event",
        created_at=f"2026-12-01T00:00:{i:02d}+00:00",
        routing=None if decided_ms is None else CaseRouting(
            mode="signal", gate="signal", rank=rank, decided_at_ms=decided_ms),
    )


def _drain_corpus(now_ms: int) -> list[Case]:
    return [
        _deferred(1, rank=2, decided_ms=now_ms - HOUR_MS),          # an hour ago: drained
        _deferred(2, rank=5, decided_ms=now_ms - 2 * HOUR_MS),      # higher rank first
        _deferred(3, rank=2, decided_ms=now_ms - HOUR_MS // 2),     # same rank, newer first
        _deferred(4, rank=6, decided_ms=now_ms - 25 * HOUR_MS),     # 25 hours ago: left out
        _deferred(5, rank=6, decided_ms=None),                      # no routing: left out
    ]


async def test_the_event_drain_reads_real_epoch_milliseconds() -> None:
    now_ms = to_millis(now_utc())
    async with _scratch_engine() as engine:
        store = SqlCaseRepository(engine)
        for case in _drain_corpus(now_ms):
            await store.save(case)
        page = await store.list_event_deferred_candidates(
            older_than=TICK, decided_after_ms=now_ms - 24 * HOUR_MS, limit=50,
        )
        # Rank descending, then newest first; the 25 hour old case and the one with no
        # routing record are left out, as the Elasticsearch and in-memory stores leave them.
        assert [c.case_id for c in page] == ["case-002", "case-003", "case-001"]
        assert all(c.routing is not None and c.routing.decided_at_ms > 2**31 for c in page)


async def test_member_count_sorts_past_the_32_bit_range() -> None:
    async with _scratch_engine() as engine:
        store = SqlCaseRepository(engine)
        await store.save(_case(1, member_count=3_000_000_000))
        await store.save(_case(2, member_count=40))
        await store.save(_case(3, member_count=2_147_483_648))
        # A legacy row stored without the field at all.
        legacy = _case(4).model_dump(mode="json")
        legacy.pop("member_count", None)
        await store.save(Case.model_validate(legacy))
        async with engine.begin() as conn:
            await conn.execute(text(
                "UPDATE cases SET doc = (doc::jsonb - 'member_count')::json WHERE case_id = 'case-004'"))
        down, _ = await store.list(sort_field="member_count", sort_order="desc", limit=50)
        assert [c.case_id for c in down] == ["case-001", "case-003", "case-002", "case-004"]
        up, _ = await store.list(sort_field="member_count", sort_order="asc", limit=50)
        assert [c.case_id for c in up] == ["case-002", "case-003", "case-001", "case-004"]


async def test_the_poller_drains_event_candidates_on_postgresql() -> None:
    now_ms = to_millis(now_utc())
    async with _scratch_engine() as engine:
        store = SqlCaseRepository(engine)
        for case in _drain_corpus(now_ms):
            await store.save(case)
        manager = PollerManager.__new__(PollerManager)
        manager._state = SimpleNamespace(  # noqa: SLF001 (the drain reads only these)
            real_cases=store, real_pipeline=SimpleNamespace(routing_signals=None),
        )
        manager.last_drain_skipped_events_share = 0
        drained: list[str] = []

        async def _drain_one(case: Any, _prefs: Any) -> bool:
            drained.append(case.case_id)
            return True

        manager._drain_one = _drain_one  # noqa: SLF001
        count = await manager._drain_event_deferred(None, older_than=TICK, left=5)  # noqa: SLF001
        assert count == 3
        assert drained == ["case-002", "case-003", "case-001"]
        assert fail_open.totals()["event_drain_read"] == 0


async def test_only_and_exclude_on_postgresql() -> None:
    """EVR-RC-1 on the PostgreSQL lane: ``NOT`` of the predicate keeps a row with no origin."""
    async with _scratch_engine() as engine:
        store = SqlCaseRepository(engine)
        for case in _corpus():
            await store.save(case)
        only, total = await store.list(activity="only", limit=50)
        assert {c.case_id for c in only} == EXPECTED_ONLY and total == 2
        rest, total = await store.list(activity="exclude", limit=50)
        assert {c.case_id for c in rest} == {c.case_id for c in _corpus()} - EXPECTED_ONLY and total == 8
        active, _total, _exact = await store.list_window(
            activity="exclude", status_group="active", limit=50)
        assert LEGACY_CANDIDATE in {c.case_id for c in active}

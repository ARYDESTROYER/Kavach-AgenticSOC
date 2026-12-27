"""Round 21 (FIX-D1): epoch-scale JSON integers are read as ``BIGINT`` on every dialect.

``routing.decided_at_ms`` (the drain's filter and order) and ``member_count`` (the case sort)
are read as text and cast once to ``BIGINT``, so PostgreSQL never casts them to ``INTEGER``
first. These offline tests pin the compiled SQL on both dialects and the drain's behaviour on
SQLite; ``test_postgres_case_json_casts.py`` runs the same reads on a real PostgreSQL server."""

from __future__ import annotations

import re

import pytest
from sqlalchemy.dialects import postgresql, sqlite

from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine.events_routing import EVENTS_SHARE_REASON_DAILY
from app.models import Case, CaseRouting, Entity
from app.stores.sql import SqlCaseRepository, build_async_engine, create_all
from app.stores.sql.json_read import readable_json
from app.stores.sql.models import CaseRow
from app.stores.sql.repositories import _case_sort_column, _json_bigint
from app.utils import now_utc, to_millis

TICK = "2099-01-01T00:00:00+00:00"
HOUR_MS = 3600 * 1000


def _sql(expr, dialect) -> str:
    return str(expr.compile(dialect=dialect))


def test_json_bigint_compiles_to_one_bigint_cast_on_postgresql() -> None:
    sql = _sql(_json_bigint(readable_json(CaseRow.doc), ("routing", "decided_at_ms")),
               postgresql.dialect())
    # Text, then one integer cast: never INTEGER, which overflows past 2,147,483,647.
    assert sql.startswith("CAST(CAST(") and sql.endswith("AS VARCHAR) AS BIGINT)")
    assert "#>>" in sql
    assert "INTEGER" not in sql
    assert len(re.findall(r"AS BIGINT\)", sql)) == 1


def test_json_bigint_compiles_unchanged_affinity_on_sqlite() -> None:
    sql = _sql(_json_bigint(readable_json(CaseRow.doc), ("routing", "decided_at_ms")),
               sqlite.dialect())
    assert sql == "CAST(JSON_EXTRACT(cases.doc, ?) AS BIGINT)"


def test_member_count_sort_and_drain_filter_use_bigint() -> None:
    for dialect in (postgresql.dialect(), sqlite.dialect()):
        sort_sql = _sql(_case_sort_column("member_count"), dialect)
        assert sort_sql.endswith("AS BIGINT)") and "INTEGER" not in sort_sql
    # The other sorts are unchanged: risk_score stays a float, timestamps stay columns.
    assert _sql(_case_sort_column("risk_score"), sqlite.dialect()).endswith("AS FLOAT)")
    assert _sql(_case_sort_column("created_at"), sqlite.dialect()) == "cases.created_at"


def _deferred(i: int, *, rank: int, decided_ms: int | None) -> Case:
    return Case(
        case_id=f"case-{i:03d}", cluster_signature=f"sig-{i}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=f"198.51.100.{i}"), status=CaseStatus.OPEN,
        awaiting_reason=EVENTS_SHARE_REASON_DAILY, origin_role="event",
        created_at=f"2026-12-01T00:00:{i:02d}+00:00",
        routing=None if decided_ms is None else CaseRouting(
            mode="signal", gate="signal", rank=rank, decided_at_ms=decided_ms),
    )


@pytest.mark.asyncio
async def test_the_drain_on_sqlite_still_orders_by_rank_then_newest() -> None:
    now_ms = to_millis(now_utc())
    engine = build_async_engine("sqlite+aiosqlite:///:memory:")
    await create_all(engine)
    try:
        store = SqlCaseRepository(engine)
        for case in (
            _deferred(1, rank=2, decided_ms=now_ms - HOUR_MS),
            _deferred(2, rank=5, decided_ms=now_ms - 2 * HOUR_MS),
            _deferred(3, rank=2, decided_ms=now_ms - HOUR_MS // 2),
            _deferred(4, rank=6, decided_ms=now_ms - 25 * HOUR_MS),
            _deferred(5, rank=6, decided_ms=None),
        ):
            await store.save(case)
        page = await store.list_event_deferred_candidates(
            older_than=TICK, decided_after_ms=now_ms - 24 * HOUR_MS, limit=50,
        )
        assert [c.case_id for c in page] == ["case-002", "case-003", "case-001"]
        # The limit still applies after the order.
        head = await store.list_event_deferred_candidates(
            older_than=TICK, decided_after_ms=now_ms - 24 * HOUR_MS, limit=1,
        )
        assert [c.case_id for c in head] == ["case-002"]
    finally:
        await engine.dispose()

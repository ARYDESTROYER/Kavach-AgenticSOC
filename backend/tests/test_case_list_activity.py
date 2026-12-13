"""Round 19 EVR (4.10, D16, C02, C03): ``GET /api/cases`` Event activity scope and compact rows.

``activity=only|exclude`` is exact on the Elasticsearch store (in memory), on SQLite and on the queue
scan path; a share-deferred event cluster is not Event activity; the 400 messages; ``compact=true``
drops the member lists (the worst case shrinks by at least 120,000 bytes); the ``member_count`` sort
puts legacy rows last; the echo keys. Offline."""

from __future__ import annotations

import json

import pytest

from app.api.routes import _queue_is_event_activity
from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
from app.engine.events_routing import EVENTS_SHARE_REASON_DAILY, NO_SIGNAL_REASON, is_event_activity
from app.es.fake import InMemoryESClient
from app.models import Case, Entity
from app.stores.cases import CaseStore


def _case(i: int, **kw) -> Case:
    base = dict(
        case_id=f"case-{i:03d}", cluster_signature=f"sig-{i}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=f"10.0.0.{i}"), status=CaseStatus.OPEN,
        created_at=f"2026-12-01T00:00:{i:02d}+00:00",
    )
    base.update(kw)
    return Case(**base)


def _corpus() -> list[Case]:
    return [
        _case(1, origin_role="event", awaiting_reason=NO_SIGNAL_REASON, member_count=300,
              member_event_ids=[f"a{j}" for j in range(5)]),
        _case(2, origin_role="event", awaiting_reason=NO_SIGNAL_REASON, member_count=40),
        _case(3, origin_role="event", awaiting_reason=EVENTS_SHARE_REASON_DAILY, member_count=9),  # C02
        _case(4, origin_role="event", awaiting_reason=NO_SIGNAL_REASON, assignee="alice", member_count=7),
        _case(5, origin_role="alert", member_count=2),
        _case(6, origin_role="event", verdict=Verdict.FALSE_POSITIVE, awaiting_reason=NO_SIGNAL_REASON),
        _case(7, origin_role="event", awaiting_reason=NO_SIGNAL_REASON, status=CaseStatus.CLOSED),
        _case(8),  # legacy, no origin
        _case(9, origin_role="event", awaiting_reason=""),
        # A legacy candidate (no origin) held below the routing floor: open, no verdict, no
        # decider, no assignee and a reason that is not a deferral. It stays in Active.
        _case(11, awaiting_reason="available-signal routing score 35.7 is below the auto-investigate floor 70"),
    ]


LEGACY_CANDIDATE = "case-011"


EXPECTED_ONLY = {"case-001", "case-002"}


def test_the_corpus_agrees_with_the_shared_rule() -> None:
    assert {c.case_id for c in _corpus() if is_event_activity(c)} == EXPECTED_ONLY
    for case in _corpus():
        assert _queue_is_event_activity(case.model_dump(mode="json")) is is_event_activity(case)


@pytest.mark.asyncio
async def test_only_and_exclude_on_the_elasticsearch_store() -> None:
    store = CaseStore(InMemoryESClient())
    for case in _corpus():
        await store.save(case)
    only, total = await store.list(activity="only", limit=50)
    assert {c.case_id for c in only} == EXPECTED_ONLY and total == 2
    rest, total = await store.list(activity="exclude", limit=50)
    assert {c.case_id for c in rest} == {c.case_id for c in _corpus()} - EXPECTED_ONLY and total == 8
    windowed, total, exact = await store.list_window(
        activity="only", status_group="active", limit=50)
    assert {c.case_id for c in windowed} == EXPECTED_ONLY and total == 2
    active, _total, _exact = await store.list_window(
        activity="exclude", status_group="active", limit=50)
    assert LEGACY_CANDIDATE in {c.case_id for c in active}
    by_count, _ = await store.list(activity="only", sort_field="member_count", sort_order="desc", limit=50)
    assert [c.case_id for c in by_count] == ["case-001", "case-002"]


@pytest.mark.asyncio
async def test_only_and_exclude_on_sqlite() -> None:
    from app.stores.sql import SqlCaseRepository, build_async_engine, create_all

    engine = build_async_engine("sqlite+aiosqlite:///:memory:")
    await create_all(engine)
    try:
        store = SqlCaseRepository(engine)
        for case in _corpus():
            await store.save(case)
        only, total = await store.list(activity="only", limit=50)
        assert {c.case_id for c in only} == EXPECTED_ONLY and total == 2
        rest, total = await store.list(activity="exclude", limit=50)
        # EVR-RC-1: the legacy candidate (no origin_role) is kept; SQL NULL must not drop it.
        assert {c.case_id for c in rest} == {c.case_id for c in _corpus()} - EXPECTED_ONLY and total == 8
        windowed, total, _exact = await store.list_window(activity="only", status_group="active", limit=50)
        assert {c.case_id for c in windowed} == EXPECTED_ONLY
        active, _total, _exact = await store.list_window(
            activity="exclude", status_group="active", limit=50)
        assert LEGACY_CANDIDATE in {c.case_id for c in active}
        ordered, _ = await store.list(sort_field="member_count", sort_order="desc", limit=50)
        counts = [c.member_count for c in ordered]
        assert counts[:4] == [300, 40, 9, 7]
        assert ordered[-1].case_id in {"case-006", "case-007", "case-008", "case-009", LEGACY_CANDIDATE}
    finally:
        await engine.dispose()


def _postgres_url() -> str:
    import os

    for name in ("POSTGRES_TEST_DB_URL", "STATE_DB_URL"):
        candidate = (os.environ.get(name) or "").strip()
        if candidate.startswith("postgresql"):
            return candidate
    return ""


@pytest.mark.asyncio
@pytest.mark.skipif(not _postgres_url(), reason="no PostgreSQL configured (POSTGRES_TEST_DB_URL)")
async def test_only_and_exclude_on_postgresql() -> None:
    """EVR-RC-1 on the PostgreSQL lane: ``NOT`` of the predicate keeps a row with no origin."""
    import uuid

    from sqlalchemy import text
    from sqlalchemy.engine import make_url
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.stores.sql import SqlCaseRepository, build_async_engine, create_all

    admin = create_async_engine(_postgres_url(), isolation_level="AUTOCOMMIT")
    database = f"tlsoc_test_{uuid.uuid4().hex[:16]}"
    try:
        async with admin.connect() as conn:
            await conn.execute(text(f'CREATE DATABASE "{database}"'))
        url = make_url(_postgres_url()).set(database=database)
        engine = build_async_engine(url.render_as_string(hide_password=False))
        try:
            await create_all(engine)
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
        finally:
            await engine.dispose()
            async with admin.connect() as conn:
                await conn.execute(text(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE)'))
    finally:
        await admin.dispose()


@pytest.mark.asyncio
async def test_the_member_count_sort_puts_legacy_rows_last_on_elasticsearch() -> None:
    async def run():
        es = InMemoryESClient()
        store = CaseStore(es)
        for case in _corpus():
            await store.save(case)
        # A legacy row stored without the field at all.
        legacy = _case(10).model_dump(mode="json")
        legacy.pop("member_count", None)
        await es.index_doc("tlsoc-agent-cases", legacy, doc_id="case-010", refresh=True)
        ordered, _ = await store.list(sort_field="member_count", sort_order="desc", limit=50)
        return [c.case_id for c in ordered]

    ids = await run()
    assert ids[0] == "case-001" and ids[-1] == "case-010"


# --------------------------------------------------------------------------- #
# Round 19 integration: ``member_count`` is a sort field on every store, legacy rows last
# --------------------------------------------------------------------------- #
def _counted() -> list[Case]:
    return [_case(1, member_count=300), _case(2, member_count=40), _case(3, member_count=9)]


def _legacy_doc() -> dict:
    legacy = _case(10).model_dump(mode="json")
    legacy.pop("member_count", None)
    return legacy


@pytest.mark.asyncio
@pytest.mark.parametrize("order", ["desc", "asc"])
async def test_the_member_count_sort_on_the_elasticsearch_store_both_ways(order: str) -> None:
    es = InMemoryESClient()
    store = CaseStore(es)
    for case in _counted():
        await store.save(case)
    await es.index_doc("tlsoc-agent-cases", _legacy_doc(), doc_id="case-010", refresh=True)
    ordered, _ = await store.list(sort_field="member_count", sort_order=order, limit=50)
    ids = [c.case_id for c in ordered]
    counted = ["case-001", "case-002", "case-003"]
    assert ids == (counted if order == "desc" else counted[::-1]) + ["case-010"], ids


@pytest.mark.asyncio
@pytest.mark.parametrize("order", ["desc", "asc"])
async def test_the_member_count_sort_on_sqlite_both_ways(order: str) -> None:
    from app.stores.sql import SqlCaseRepository, build_async_engine, create_all
    from app.stores.sql.models import CaseRow

    engine = build_async_engine("sqlite+aiosqlite:///:memory:")
    await create_all(engine)
    try:
        store = SqlCaseRepository(engine)
        for case in _counted():
            await store.save(case)
        legacy = _legacy_doc()
        from sqlalchemy.ext.asyncio import AsyncSession

        async with AsyncSession(engine) as session:
            session.add(CaseRow(case_id="case-010", cluster_signature="sig-10", status="open",
                                source_surface=legacy["source_surface"], entity_value="10.0.0.10",
                                created_at=legacy["created_at"], updated_at=legacy["created_at"], doc=legacy))
            await session.commit()
        ordered, _ = await store.list(sort_field="member_count", sort_order=order, limit=50)
        ids = [c.case_id for c in ordered]
        counted = ["case-001", "case-002", "case-003"]
        assert ids == (counted if order == "desc" else counted[::-1]) + ["case-010"], ids
    finally:
        await engine.dispose()


def test_the_route_lists_member_count_as_a_sort_field_and_scans_it_both_ways(client) -> None:
    from app.api.routes import CASE_SORT_FIELDS

    assert "member_count" in CASE_SORT_FIELDS
    state = client.app.state.tlsoc
    for case in _counted():
        client.portal.call(state.cases.save, case)
    client.portal.call(lambda: state.cases._es.index_doc(  # noqa: SLF001 - a row from before Round 19
        "tlsoc-agent-cases", _legacy_doc(), doc_id="case-010", refresh=True))
    counted = ["case-001", "case-002", "case-003"]
    for order in ("desc", "asc"):
        expected = (counted if order == "desc" else counted[::-1]) + ["case-010"]
        body = client.get("/api/cases", params={"sort_field": "member_count", "sort_order": order,
                                                "limit": 50}).json()
        assert "member_count" in body["sortable_fields"] and body["sort_field"] == "member_count"
        assert [c["case_id"] for c in body["cases"]] == expected, (order, body["cases"])
        # The exact queue scan (a search term) orders the same way.
        scanned = client.get("/api/cases", params={"sort_field": "member_count", "sort_order": order,
                                                   "q": "10.0.0", "limit": 50}).json()
        assert [c["case_id"] for c in scanned["cases"]] == expected, (order, scanned["cases"])


# --------------------------------------------------------------------------- #
# The route
# --------------------------------------------------------------------------- #
def _seed(client) -> None:
    state = client.app.state.tlsoc
    for case in _corpus():
        client.portal.call(state.cases.save, case)


def test_the_route_only_exclude_echoes_and_errors(client) -> None:
    _seed(client)
    res = client.get("/api/cases", params={"activity": "Only", "limit": 50})
    assert res.status_code == 200, res.text
    body = res.json()
    assert {c["case_id"] for c in body["cases"]} == EXPECTED_ONLY and body["total"] == 2
    assert body["activity_applied"] == "only"
    assert body["events_routing"] == {"mode": "signal", "changed_on_upgrade": False}
    assert all("origin_role" in c and "member_count" in c and "routing" in c for c in body["cases"])
    res = client.get("/api/cases", params={"activity": "exclude", "status_group": "active", "limit": 50})
    assert res.status_code == 200 and not ({c["case_id"] for c in res.json()["cases"]} & EXPECTED_ONLY)
    assert LEGACY_CANDIDATE in {c["case_id"] for c in res.json()["cases"]}
    res = client.get("/api/cases", params={"activity": "nope"})
    assert res.status_code == 400
    assert res.json()["detail"] == "unknown activity 'nope'; expected one of ['exclude', 'only']"
    res = client.get("/api/cases", params={"activity": "only", "review": "pending"})
    assert res.status_code == 400
    assert res.json()["detail"] == "activity and review are mutually exclusive; send one"
    assert client.get("/api/cases", params={"compact": "maybe"}).status_code == 422


def test_the_route_scan_path_agrees(client) -> None:
    """A search term sends the request through the exact queue scan."""
    _seed(client)
    res = client.get("/api/cases", params={"activity": "only", "q": "10.0.0", "limit": 50})
    assert res.status_code == 200, res.text
    assert {c["case_id"] for c in res.json()["cases"]} == EXPECTED_ONLY
    res = client.get("/api/cases", params={"activity": "only", "q": "10.0.0",
                                           "sort_field": "member_count", "limit": 50})
    assert [c["case_id"] for c in res.json()["cases"]] == ["case-001", "case-002"]


def test_compact_drops_the_member_lists(client) -> None:
    _seed(client)
    full = client.get("/api/cases", params={"limit": 50}).json()
    assert any(c["member_event_ids"] for c in full["cases"])
    res = client.get("/api/cases", params={"limit": 50, "compact": "true"})
    body = res.json()
    assert body["compact_applied"] is True
    for row in body["cases"]:
        assert "member_event_ids" not in row and "member_event_keys" not in row
        assert "member_event_millis" not in row and "member_count" in row


def test_the_compact_worst_case_shrinks_by_at_least_120000_bytes(client) -> None:
    """C03: 1,000 keys of 80 characters and 1,000 ids of 40 (with their times)."""
    state = client.app.state.tlsoc
    worst = _case(50, origin_role="event", awaiting_reason=NO_SIGNAL_REASON,
                  member_event_keys=[("k" * 70) + f"{i:010d}" for i in range(1000)],
                  member_event_ids=[("i" * 30) + f"{i:010d}" for i in range(1000)],
                  member_event_millis=[1_765_000_000_000 + i for i in range(1000)])
    client.portal.call(state.cases.save, worst)
    full = client.get("/api/cases", params={"limit": 1, "activity": "only"}).content
    compact = client.get("/api/cases", params={"limit": 1, "activity": "only", "compact": "true"}).content
    assert len(full) - len(compact) >= 120_000
    assert json.loads(compact)["cases"][0]["member_count"] == 1000

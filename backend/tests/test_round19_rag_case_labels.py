"""Round 19 UIX SPEC 4.2: ``GET /api/rag/documents`` labels resolved-case documents.

A resolved-case precedent document (``source == "resolved_case"``, id
``resolved_case:<case_id>``) carries no time and an internal id. The route adds
``case_label`` (the case number) and ``case_closed_at`` (ISO) from the case store's 200
most recently updated closed cases, for a caller that also holds ``cases:read`` and only
for the cases row-level scope lets it read. Other documents carry neither key. A slow or
failed case read leaves every label ``None``; the page degrades, it never fails."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.api import case_labels
from app.api import routes_rag
from app.api.case_labels import resolve_case_labels
from app.api.deps import require_auth
from app.config import Secrets
from app.constants import CaseStatus, EntityType, SourceSurface
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import Case, Entity, StatusHistoryEntry
from app.state import AppState
from tests._auth_helpers import ready_user

BASE = datetime(2026, 12, 1, 9, 0, tzinfo=timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.isoformat()


def _case(
    case_id: str, *, number: str = "", status: CaseStatus = CaseStatus.CLOSED,
    closed: datetime | None = None, updated: datetime | None = None,
    history: list[StatusHistoryEntry] | None = None,
) -> Case:
    closed = closed or BASE
    return Case(
        case_id=case_id,
        case_number=number,
        cluster_signature=f"sig-{case_id}",
        source_surface=SourceSurface.AUTOMATED_SCAN,
        status=status,
        entity=Entity(type=EntityType.IP, value="203.0.113.9"),
        title=f"Case {case_id}",
        created_at=_iso(closed - timedelta(hours=2)),
        updated_at=_iso(updated or closed),
        status_history=history if history is not None else [
            StatusHistoryEntry(from_status="open", to_status=status.value, by="analyst",
                               at=_iso(closed)),
        ],
    )


def _doc(document_id: str, source: str, **extra: Any) -> dict[str, Any]:
    return {"document_id": document_id, "title": document_id, "source": source,
            "chunk_count": 1, "embedding_model": "local", "dim": 256, "added_at": "",
            "tags": [], **extra}


def _app(*, auth: bool = False, denies: dict | None = None) -> FastAPI:
    from app.api.routes import router as monolith_router
    from tests.conftest import mount_moved_routers

    secrets = Secrets(
        _env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
        openai_api_key=None,
        **({"auth_enabled": True, "auth_jwt_secret": "uix-rag", "auth_seed_admin": True}
           if auth else {}),
    )
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        prefs = state.prefs.model_copy(deep=True)
        prefs.setup_complete = True
        if auth:
            prefs.rbac.enabled = True
            if denies is not None:
                prefs.rbac.denies = denies
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    deps = [Depends(require_auth)] if auth else None
    api.include_router(monolith_router, **({"dependencies": deps} if deps else {}))
    mount_moved_routers(api, dependencies=deps)
    return api


def _state(c: TestClient) -> AppState:
    return c.app.state.tlsoc


def _serve(c: TestClient, docs: list[dict[str, Any]]) -> None:
    """The corpus answers ``docs`` (resolved-case documents carry no ``added_at``)."""
    rag = _state(c).rag_service

    async def listing() -> list[dict[str, Any]]:
        return [dict(d) for d in docs]

    rag.list_documents = listing


def _save(c: TestClient, *cases: Case) -> None:
    for case in cases:
        c.portal.call(_state(c).cases.save, case)


def _by_id(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {d["document_id"]: d for d in body["documents"]}


@pytest.fixture
def client():
    with TestClient(_app()) as c:
        yield c


def test_a_resolved_case_document_gains_its_number_and_closed_instant(
    earlier_heap_frozen, client,
) -> None:
    closed = BASE + timedelta(days=3, hours=4)
    _save(client, _case("c-1", number="CASE-000039", closed=closed))
    _serve(client, [_doc("resolved_case:c-1", "resolved_case")])
    doc = _by_id(client.get("/api/rag/documents").json())["resolved_case:c-1"]
    assert doc["added_at"] == ""  # the precedent carries no time of its own
    assert doc["case_label"] == "CASE-000039"
    assert doc["case_closed_at"] == "2026-12-04T13:00:00Z"


def test_the_closed_instant_is_the_first_terminal_transition(
    earlier_heap_frozen, client,
) -> None:
    first = BASE + timedelta(days=1)
    history = [
        StatusHistoryEntry(from_status="open", to_status="investigating", by="a", at=_iso(BASE)),
        StatusHistoryEntry(from_status="investigating", to_status="resolved", by="a", at=_iso(first)),
        StatusHistoryEntry(from_status="resolved", to_status="closed", by="a",
                           at=_iso(first + timedelta(hours=5))),
    ]
    _save(client, _case("c-1", number="CASE-000001", updated=first + timedelta(hours=5),
                        history=history))
    _serve(client, [_doc("resolved_case:c-1", "resolved_case")])
    doc = _by_id(client.get("/api/rag/documents").json())["resolved_case:c-1"]
    assert doc["case_closed_at"] == "2026-12-02T09:00:00Z"


def test_a_case_without_a_number_has_no_label_but_a_date(earlier_heap_frozen, client) -> None:
    _save(client, _case("c-2", number="", closed=BASE))
    _serve(client, [_doc("resolved_case:c-2", "resolved_case")])
    doc = _by_id(client.get("/api/rag/documents").json())["resolved_case:c-2"]
    assert doc["case_label"] is None
    assert doc["case_closed_at"] == "2026-12-01T09:00:00Z"


def test_other_documents_carry_neither_key(earlier_heap_frozen, client) -> None:
    _save(client, _case("c-1", number="CASE-000001"))
    _serve(client, [
        _doc("resolved_case:c-1", "resolved_case"),
        _doc("seed:runbook", "runbook"),
        _doc("imported:notes:abc", "imported", added_at="2026-12-01T00:00:00Z"),
        _doc("resolved_case:c-1", "imported"),  # an id that looks like one, wrong source
        _doc("seed:resolved_case", "resolved_case"),  # the legacy blob names no case
    ])
    docs = client.get("/api/rag/documents").json()["documents"]
    assert docs[0]["case_label"] == "CASE-000001"
    for doc in docs[1:]:
        assert "case_label" not in doc and "case_closed_at" not in doc


def test_a_case_that_is_not_in_the_store_reads_none(client) -> None:
    _serve(client, [_doc("resolved_case:gone", "resolved_case")])
    doc = _by_id(client.get("/api/rag/documents").json())["resolved_case:gone"]
    assert doc["case_label"] is None and doc["case_closed_at"] is None


def test_only_the_200_most_recently_updated_closed_cases_are_labelled(
    earlier_heap_frozen, client,
) -> None:
    cases = []
    for i in range(250):
        status = CaseStatus.CLOSED if i % 2 else CaseStatus.RESOLVED
        cases.append(_case(f"c-{i:03d}", number=f"CASE-{i:06d}", status=status,
                           closed=BASE + timedelta(minutes=i)))
    _save(client, *cases)
    _serve(client, [_doc(f"resolved_case:c-{i:03d}", "resolved_case") for i in range(250)])
    docs = _by_id(client.get("/api/rag/documents").json())
    labelled = {did for did, d in docs.items() if d["case_label"]}
    assert len(labelled) == 200
    assert labelled == {f"resolved_case:c-{i:03d}" for i in range(50, 250)}
    assert docs["resolved_case:c-049"]["case_closed_at"] is None


def test_a_reopened_case_is_not_labelled(client) -> None:
    history = [
        StatusHistoryEntry(from_status="open", to_status="closed", by="a", at=_iso(BASE)),
        StatusHistoryEntry(from_status="closed", to_status="open", by="a",
                           at=_iso(BASE + timedelta(hours=1))),
    ]
    _save(client, _case("c-3", number="CASE-000003", status=CaseStatus.OPEN, history=history,
                        updated=BASE + timedelta(hours=1)))
    _serve(client, [_doc("resolved_case:c-3", "resolved_case")])
    doc = _by_id(client.get("/api/rag/documents").json())["resolved_case:c-3"]
    assert doc["case_label"] is None and doc["case_closed_at"] is None


def test_a_case_read_past_the_deadline_labels_nothing(client) -> None:
    _save(client, _case("c-1", number="CASE-000001"))
    _serve(client, [_doc("resolved_case:c-1", "resolved_case")])
    store = _state(client).cases
    original = store.list

    async def stalled(**kwargs):
        await asyncio.sleep(1.0)
        return await original(**kwargs)

    store.list = stalled
    try:
        r = client.get("/api/rag/documents")
    finally:
        store.list = original
    assert r.status_code == 200
    doc = _by_id(r.json())["resolved_case:c-1"]
    assert doc["case_label"] is None and doc["case_closed_at"] is None


def test_a_case_read_that_raises_labels_nothing(client) -> None:
    _save(client, _case("c-1", number="CASE-000001"))
    _serve(client, [_doc("resolved_case:c-1", "resolved_case")])
    store = _state(client).cases
    original = store.list

    async def broken(**_kwargs):
        raise RuntimeError("store down")

    store.list = broken
    try:
        r = client.get("/api/rag/documents")
    finally:
        store.list = original
    assert r.status_code == 200
    assert _by_id(r.json())["resolved_case:c-1"]["case_label"] is None


def test_no_cases_read_without_cases_read(earlier_heap_frozen) -> None:
    with TestClient(_app(auth=True, denies={"analyst_tier1": {"cases": ["read"]}})) as c:
        c.cookies.clear()
        assert c.post("/api/auth/login",
                      json={"username": "Admin", "password": "Admin@123"}).status_code == 200
        ready_user(c, "Admin", "Admin@123")
        c.post("/api/auth/login", json={"username": "Admin", "password": "Admin@123"})
        r = c.post("/api/users", json={"username": "t1", "password": "t1-pass-123456",
                                       "role": "analyst_tier1"})
        assert r.status_code == 200, r.text
        _save(c, _case("c-1", number="CASE-000001"))
        _serve(c, [_doc("resolved_case:c-1", "resolved_case")])
        # The admin (cases:read) sees the label.
        doc = _by_id(c.get("/api/rag/documents").json())["resolved_case:c-1"]
        assert doc["case_label"] == "CASE-000001"
        ready_user(c, "t1", "t1-pass-123456")
        c.cookies.clear()
        assert c.post("/api/auth/login",
                      json={"username": "t1", "password": "t1-pass-123456"}).status_code == 200
        store = _state(c).cases
        original = store.list
        reads: list[dict[str, Any]] = []

        async def spy(**kwargs):
            reads.append(kwargs)
            return await original(**kwargs)

        store.list = spy
        try:
            r = c.get("/api/rag/documents")
        finally:
            store.list = original
        assert r.status_code == 200
        doc = _by_id(r.json())["resolved_case:c-1"]
        assert doc["case_label"] is None and doc["case_closed_at"] is None
        assert reads == []  # no case is read for a caller without cases:read


@pytest.mark.asyncio
async def test_row_scope_refuses_one_case(earlier_heap_frozen) -> None:
    from app.stores.cases import CaseStore  # noqa: F401 - the real store shape

    class Store:
        def __init__(self, cases: list[Case]) -> None:
            self.cases = cases

        async def list(self, *, status=None, sort_field="created_at", sort_order="desc",
                       limit=50, **_kw):
            rows = [c for c in self.cases if c.status.value == status]
            rows.sort(key=lambda c: c.updated_at, reverse=sort_order == "desc")
            return rows[:limit], len(rows)

    store = Store([_case("a", number="CASE-1"), _case("b", number="CASE-2")])
    out = await resolve_case_labels(store, {"a", "b"}, visible=lambda c: c.case_id != "b")
    assert set(out) == {"a"} and out["a"]["label"] == "CASE-1"

    def broken(_case: Case) -> bool:
        raise RuntimeError("predicate down")

    assert await resolve_case_labels(store, {"a", "b"}, visible=broken) == {}


def test_row_scope_is_applied_by_the_route(earlier_heap_frozen, client, monkeypatch) -> None:
    _save(client, _case("c-1", number="CASE-000001"), _case("c-2", number="CASE-000002"))
    _serve(client, [_doc("resolved_case:c-1", "resolved_case"),
                    _doc("resolved_case:c-2", "resolved_case")])
    monkeypatch.setattr(routes_rag, "_case_row_scope",
                        lambda _request, _state: (lambda case: case.case_id != "c-2"))
    docs = _by_id(client.get("/api/rag/documents").json())
    assert docs["resolved_case:c-1"]["case_label"] == "CASE-000001"
    assert docs["resolved_case:c-2"]["case_label"] is None


def test_the_scope_rule_fails_closed(client, monkeypatch) -> None:
    from app.engine import chat_starters

    monkeypatch.setattr(chat_starters, "object_scoped", lambda _state, _role: True)
    _save(client, _case("c-1", number="CASE-000001"))
    _serve(client, [_doc("resolved_case:c-1", "resolved_case")])
    # Scope applies; with auth off there is no user, so can_object refuses the row.
    doc = _by_id(client.get("/api/rag/documents").json())["resolved_case:c-1"]
    assert doc["case_label"] is None


def test_demo_mode_reads_the_demo_case_store(earlier_heap_frozen, client) -> None:
    state = _state(client)
    _save(client, _case("real-1", number="CASE-REAL"))
    client.portal.call(state.enable_demo)
    try:
        docs = client.get("/api/rag/documents").json()["documents"]
        resolved = [d for d in docs if d.get("source") == "resolved_case"
                    and str(d.get("document_id", "")).startswith("resolved_case:")]
        assert resolved, "the seeded Demo corpus holds resolved-case precedents"
        labelled = [d for d in resolved if d["case_label"]]
        assert labelled, "Demo precedents are labelled from the Demo case store"
        demo_numbers = {
            c.case_number for c in client.portal.call(
                lambda: state.cases.list(status="closed", limit=500))[0]
        } | {
            c.case_number for c in client.portal.call(
                lambda: state.cases.list(status="resolved", limit=500))[0]
        }
        for d in labelled:
            assert d["case_label"] in demo_numbers
            assert d["case_label"] != "CASE-REAL"
            assert not d["case_label"].startswith("case-")  # never the internal id
    finally:
        client.portal.call(state.disable_demo)


def test_module_bounds_are_the_spec_values() -> None:
    assert case_labels.CASE_LABEL_LIMIT == 200
    assert case_labels.CASE_LABEL_DEADLINE_S == 0.3

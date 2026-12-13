"""Round 19 UIX SPEC 4.4: the Demo inbox.

Four notifications per recipient (a system line, an assignment, a mention and an
escalation on seeded cases), built purely and deterministically by
``engine/demo_inbox.build_demo_notifications`` and written by one ``fanout`` call into
the Demo stack's own inbox when Demo Mode is turned on. The real inbox is never
written; a reset re-seeds once into a fresh Demo inbox."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Secrets
from app.constants import CaseStatus, EntityType, NotificationCategory, SourceSurface
from app.engine.demo_inbox import (
    DEMO_INBOX_AGES_MS,
    DEMO_MENTION_BODY,
    DEMO_SYSTEM_BODY,
    DEMO_SYSTEM_TITLE,
    build_demo_notifications,
)
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import Case, Entity
from app.state import AppState

NOW_MS = int(datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc).timestamp() * 1000)


def _case(case_id: str, number: str, status: CaseStatus, title: str = "", **extra) -> Case:
    case = Case(
        case_id=case_id, case_number=number, cluster_signature=f"sig-{case_id}",
        source_surface=SourceSurface.AUTOMATED_SCAN, status=status,
        entity=Entity(type=EntityType.IP, value="203.0.113.9"),
        title=title or f"Suspicious activity on {case_id}",
    )
    for key, value in extra.items():
        object.__setattr__(case, key, value)
    return case


def _cases() -> list[Case]:
    # Listed out of order: the builder orders them by case number.
    return [
        _case("c-esc-2", "CASE-000030", CaseStatus.ESCALATED, "Second escalation"),
        _case("c-closed", "CASE-000001", CaseStatus.CLOSED),
        _case("c-open", "CASE-000010", CaseStatus.OPEN, "x" * 120),
        _case("c-esc-1", "CASE-000020", CaseStatus.ESCALATED, "First escalation"),
        _case("c-nonum", "", CaseStatus.ESCALATED),
    ]


def test_four_items_with_ids_categories_states_and_order() -> None:
    notes = build_demo_notifications(7, NOW_MS, _cases(), ["alice"])
    # Built oldest first: the case items, then the system line at the enable instant.
    assert [n.id for n in notes] == [f"ntf-demo-7-{n}-alice" for n in (2, 3, 4, 1)]
    assert [n.category for n in notes] == [
        NotificationCategory.ASSIGNMENT.value, NotificationCategory.MENTION.value,
        NotificationCategory.CASE_ESCALATED.value, NotificationCategory.SYSTEM.value,
    ]
    assert [n.state for n in notes] == ["seen", "unseen", "unseen", "read"]
    assigned, mention, escalated, system = notes
    assert (system.title, system.body, system.case_id) == (DEMO_SYSTEM_TITLE, DEMO_SYSTEM_BODY, None)
    assert system.ref == {} and system.read_at == system.created_at
    # Item 2: the first open case by case number (CASE-000010, open).
    assert assigned.case_id == "c-open" and assigned.title == "CASE-000010 was assigned to you"
    assert len(assigned.body) == 80 and assigned.body.endswith("…")
    # Item 3: the first escalated case not used by item 2.
    assert mention.case_id == "c-esc-1"
    assert mention.title == "A teammate mentioned you on CASE-000020"
    assert mention.body == DEMO_MENTION_BODY
    # Item 4: the next escalated case.
    assert escalated.case_id == "c-esc-2" and escalated.title == "CASE-000030 was escalated"
    assert escalated.body == "The agent escalated it for an analyst: Second escalation."
    for note in notes[:3]:
        assert note.ref == {"demo": True} and note.url is None and note.read_at is None
    created = [datetime.fromisoformat(n.created_at) for n in notes]
    assert created == sorted(created)  # built oldest first
    ages = [NOW_MS - int(dt.timestamp() * 1000) for dt in created]
    assert ages == [DEMO_INBOX_AGES_MS[n - 1] for n in (2, 3, 4, 1)]
    assert ages == [130 * 60_000, 26 * 60_000, 4 * 60_000, 0]


def test_the_system_line_is_stamped_at_the_enable_instant() -> None:
    # "Demo mode is on" must not read "1d ago" moments after Demo mode was turned on.
    system = build_demo_notifications(7, NOW_MS, _cases(), ["alice"])[-1]
    assert system.title == DEMO_SYSTEM_TITLE
    assert int(datetime.fromisoformat(system.created_at).timestamp() * 1000) == NOW_MS
    # It is the only item even with no seeded cases, still at the enable instant.
    only = build_demo_notifications(7, NOW_MS, [], ["alice"])
    assert [n.category for n in only] == ["system"]
    assert int(datetime.fromisoformat(only[0].created_at).timestamp() * 1000) == NOW_MS


def test_deterministic_and_no_approval_item() -> None:
    a = build_demo_notifications(3, NOW_MS, _cases(), ["alice", "bob"])
    b = build_demo_notifications(3, NOW_MS, list(reversed(_cases())), ["alice", "bob"])
    assert [n.model_dump() for n in a] == [n.model_dump() for n in b]
    assert NotificationCategory.APPROVAL.value not in {n.category for n in a}


def test_item_major_order_for_several_recipients() -> None:
    notes = build_demo_notifications(1, NOW_MS, _cases(), ["alice", "bob"])
    assert [(n.id.split("-")[3], n.recipient) for n in notes] == [
        ("2", "alice"), ("2", "bob"), ("3", "alice"), ("3", "bob"),
        ("4", "alice"), ("4", "bob"), ("1", "alice"), ("1", "bob"),
    ]


def test_an_event_activity_case_is_skipped() -> None:
    cases = _cases()
    cases.append(_case("c-event", "CASE-000005", CaseStatus.OPEN, origin_role="event"))
    notes = build_demo_notifications(1, NOW_MS, cases, ["alice"])
    assert notes[0].case_id == "c-open"  # CASE-000005 is earlier but event activity


def test_a_missing_case_leaves_its_item_out() -> None:
    only_open = [_case("c-open", "CASE-000010", CaseStatus.OPEN)]
    notes = build_demo_notifications(1, NOW_MS, only_open, ["alice"])
    assert [n.category for n in notes] == ["assignment", "system"]
    assert build_demo_notifications(1, NOW_MS, [], ["alice"])[0].category == "system"
    assert len(build_demo_notifications(1, NOW_MS, [], ["alice"])) == 1


def test_titles_are_plain_text() -> None:
    hostile = '<img src=x onerror="alert(1)">'
    cases = [_case("c-open", "CASE-000010", CaseStatus.OPEN, hostile)]
    note = build_demo_notifications(1, NOW_MS, cases, ["alice"])[0]
    assert note.body == hostile  # stored verbatim as data; the Console renders text


def _app(*, auth: bool = False) -> FastAPI:
    secrets = Secrets(
        _env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
        openai_api_key=None,
        **({"auth_enabled": True, "auth_jwt_secret": "uix-inbox", "auth_seed_admin": True}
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
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    from app.api.routes_inapp import router as inapp_router

    api.include_router(inapp_router)
    return api


def _items(c: TestClient, store, user: str) -> list:
    return c.portal.call(lambda: store.list_for_user(user, limit=200))[0]


def test_auth_off_seeds_the_default_bucket_in_one_fanout_and_never_the_real_inbox(
    monkeypatch,
) -> None:
    from app.stores.inbox import InboxStore

    calls: list[int] = []
    original = InboxStore.fanout

    async def counting(self, recipients, build):
        calls.append(len(recipients))
        return await original(self, recipients, build)

    monkeypatch.setattr(InboxStore, "fanout", counting)
    with TestClient(_app()) as c:
        state: AppState = c.app.state.tlsoc
        real = state._real_inbox  # noqa: SLF001 - the test checks the real store stays empty
        c.portal.call(state.enable_demo)
        try:
            demo_inbox = state.inbox
            assert demo_inbox is not real
            items = _items(c, demo_inbox, "default")
            assert len(items) == 4
            # Newest first: the system line (the enable instant), then the escalation, the
            # mention and the assignment.
            assert [n.category for n in items] == [
                "system", "case_escalated", "mention", "assignment"]
            assert calls == [4]  # one fanout, the (item, recipient) pairs
            seed = state.prefs.demo.seed
            assert {n.id for n in items} == {f"ntf-demo-{seed}-{k}-default" for k in (1, 2, 3, 4)}
            for note in items[1:]:
                case = c.portal.call(state.cases.get, note.case_id)
                assert case is not None and case.case_number in note.title
            assert _items(c, real, "default") == []
            # The Inbox route answers the Demo items.
            body = c.get("/api/notifications/inbox").json()
            assert body["total"] == 4
            assert [i["id"] for i in body["items"]] == [n.id for n in items]
            unread = c.get("/api/notifications/inbox/unread-count").json()
            assert unread.get("count", unread.get("unread")) == 3  # seen plus two unseen
            # A reset re-seeds once into a fresh Demo inbox.
            c.portal.call(state.reset_demo)
            assert len(_items(c, state.inbox, "default")) == 4
        finally:
            c.portal.call(state.disable_demo)
        assert _items(c, real, "default") == []


def test_auth_on_seeds_every_account_sorted() -> None:
    with TestClient(_app(auth=True)) as c:
        state: AppState = c.app.state.tlsoc
        from app.models import User

        users = c.portal.call(state.users.list)
        assert users, "the seeded admin exists"
        template = users[0]
        for name in ("zed", "amy"):
            c.portal.call(state.users.save, template.model_copy(update={"username": name}))
        c.portal.call(state.enable_demo)
        try:
            names = sorted(u.username.lower() for u in c.portal.call(state.users.list))
            for name in names:
                assert len(_items(c, state.inbox, name)) == 4, name
            assert _items(c, state.inbox, "default") == []
            assert isinstance(template, User)
        finally:
            c.portal.call(state.disable_demo)


@pytest.mark.asyncio
async def test_a_failing_inbox_never_blocks_enable(monkeypatch) -> None:
    from app.stores.inbox import InboxStore

    async def boom(self, recipients, build):
        raise RuntimeError("inbox down")

    monkeypatch.setattr(InboxStore, "fanout", boom)
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                      anthropic_api_key=None, openai_api_key=None)
    mock = MockProvider()
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    try:
        status = await state.enable_demo()
        assert status.get("active") is True
    finally:
        await state.disable_demo()
        await state.shutdown()

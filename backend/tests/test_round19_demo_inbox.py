"""Round 19 UIX SPEC 4.4: the Demo inbox.

Up to four notifications per recipient (a system line, an assignment, a mention and an
escalation on seeded cases), built purely and deterministically by
``engine/demo_inbox.build_demo_notifications`` and written by one ``fanout`` call into
the Demo stack's own inbox when Demo Mode is turned on. The real inbox is never
written; a reset re-seeds once into a fresh Demo inbox.

Round 19 integration review DEMO-7: every item says what the seeded data holds. The
assignment goes only to the account that owns the case and is dated when the owner took it
(nobody is told about a teammate's assignment, so the stock Demo, whose cases the Demo
teammates own, has none), the mention is a real thread message by a teammate that mentions
the accounts it is sent to (never its author; none with auth off) and is written with the
route's activity entry and delivery rows, and the escalation is dated when the case was
escalated."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Secrets
from app.constants import CaseStatus, EntityType, NotificationCategory, SourceSurface
from app.engine.demo_generator import demo_assignment_moment
from app.engine.demo_inbox import (
    DEMO_MENTION_AGE_MS,
    DEMO_MENTION_BODY,
    DEMO_MENTION_BODY_OTHER,
    DEMO_SYSTEM_BODY,
    DEMO_SYSTEM_TITLE,
    build_demo_notifications,
    demo_mention_message,
)
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import Case, Entity, StatusHistoryEntry
from app.state import AppState

NOW_MS = int(datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc).timestamp() * 1000)
NOW = datetime.fromtimestamp(NOW_MS / 1000, tz=timezone.utc)


def _iso(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


def _case(case_id: str, number: str, status: CaseStatus, title: str = "", *,
          entity: EntityType = EntityType.IP, **extra) -> Case:
    case = Case(
        case_id=case_id, case_number=number, cluster_signature=f"sig-{case_id}",
        source_surface=SourceSurface.AUTOMATED_SCAN, status=status,
        entity=Entity(type=entity, value="srv-web01" if entity == EntityType.HOST else "203.0.113.9"),
        title=title or f"Suspicious activity on {case_id}", created_at=_iso(5),
    )
    for key, value in extra.items():
        object.__setattr__(case, key, value)
    return case


def _escalated(case_id: str, number: str, title: str, days: float, **extra) -> Case:
    return _case(case_id, number, CaseStatus.ESCALATED, title, status_history=[
        StatusHistoryEntry(from_status="new", to_status="escalated", by="system", at=_iso(days))], **extra)


def _cases() -> list[Case]:
    # Listed out of order: the builder orders them by case number.
    return [
        _escalated("c-esc-2", "CASE-000030", "Second escalation", 2.0),
        _case("c-closed", "CASE-000001", CaseStatus.CLOSED),
        _case("c-unowned", "CASE-000005", CaseStatus.OPEN, "Nobody owns this"),
        _case("c-bot", "CASE-000006", CaseStatus.ON_HOLD, "Owned by the automation", assignee="auto-triage"),
        _case("c-open", "CASE-000010", CaseStatus.OPEN, "x" * 120, assignee="farhan.qureshi"),
        _escalated("c-esc-1", "CASE-000020", "First escalation", 3.0),
        _escalated("c-esc-host", "CASE-000025", "Host escalation", 4.0, entity=EntityType.HOST,
                   assignee="meera.pillai"),
        _case("c-nonum", "", CaseStatus.ESCALATED),
    ]


def _ms(iso: str) -> int:
    return int(datetime.fromisoformat(iso).timestamp() * 1000)


def _alice_owns_the_open_case() -> list[Case]:
    cases = _cases()
    for case in cases:
        if case.case_id == "c-open":
            object.__setattr__(case, "assignee", "Alice")
    return cases


def test_four_items_say_what_the_seed_holds() -> None:
    notes = build_demo_notifications(7, NOW_MS, _alice_owns_the_open_case(), ["alice"])
    by_n = {n.id.split("-")[3]: n for n in notes}
    assert set(by_n) == {"1", "2", "3", "4"}
    assigned, mention, escalated, system = by_n["2"], by_n["3"], by_n["4"], by_n["1"]
    assert [assigned.category, mention.category, escalated.category, system.category] == [
        NotificationCategory.ASSIGNMENT.value, NotificationCategory.MENTION.value,
        NotificationCategory.CASE_ESCALATED.value, NotificationCategory.SYSTEM.value,
    ]
    assert [assigned.state, mention.state, escalated.state, system.state] == ["seen", "unseen", "unseen", "read"]
    assert (system.title, system.body, system.case_id) == (DEMO_SYSTEM_TITLE, DEMO_SYSTEM_BODY, None)
    assert system.ref == {} and system.read_at == system.created_at
    # Item 2: the first open case an account owns, told to its owner only, dated when the
    # owner took it (the instant its Team activity row records).
    assert assigned.case_id == "c-open" and assigned.title == "CASE-000010 was assigned to you"
    assert assigned.recipient == "alice"
    assert len(assigned.body) == 80 and assigned.body.endswith("…")
    open_case = next(c for c in _alice_owns_the_open_case() if c.case_id == "c-open")
    assert _ms(assigned.created_at) == int(demo_assignment_moment(open_case, now_millis=NOW_MS).timestamp() * 1000)
    # Item 3: a real message by a teammate on an escalated host case, mentioning alice.
    assert mention.case_id == "c-esc-host"
    assert mention.title == "meera.pillai mentioned you on CASE-000025"
    assert mention.body == f"@alice {DEMO_MENTION_BODY}"
    message = demo_mention_message(7, NOW_MS, _alice_owns_the_open_case(), ["alice"])
    assert message is not None and message.case_id == "c-esc-host" and message.author == "meera.pillai"
    assert message.mentions == ["alice"] and message.body == mention.body
    assert mention.ref == {"demo": True, "message_id": message.id}
    assert _ms(mention.created_at) == NOW_MS - DEMO_MENTION_AGE_MS == _ms(message.created_at)
    # Item 4: the next escalated case, dated when it was escalated.
    assert escalated.case_id == "c-esc-1" and escalated.title == "CASE-000020 was escalated"
    assert escalated.body == "The agent escalated it for an analyst: First escalation."
    assert _ms(escalated.created_at) == _ms(_iso(3.0))
    for note in (assigned, mention, escalated):
        assert note.url is None and note.read_at is None and note.ref.get("demo") is True
    # Built oldest first, so one fanout lists the newest (the system line, at the enable
    # instant) first.
    created = [_ms(n.created_at) for n in notes]
    assert created == sorted(created) and created[-1] == NOW_MS and notes[-1] is system


def test_only_the_owner_is_told_of_an_assignment() -> None:
    notes = build_demo_notifications(7, NOW_MS, _cases(), ["alice", "farhan.qureshi"])
    titles = {n.recipient: n.title for n in notes if n.category == "assignment"}
    assert titles == {"farhan.qureshi": "CASE-000010 was assigned to you"}


def test_a_teammates_assignment_is_never_announced() -> None:
    """The verifier's DEMO-7 nit: the product never tells anyone about someone else's
    assignment, so a case only a Demo teammate owns gives no assignment item."""
    notes = build_demo_notifications(7, NOW_MS, _cases(), ["alice"])
    assert [n for n in notes if n.category == "assignment"] == []
    assert [n.category for n in notes] == ["case_escalated", "mention", "system"]


def test_a_case_no_account_owns_is_never_called_assigned() -> None:
    cases = [c for c in _cases() if c.case_id != "c-open"]
    for case in cases:
        if case.case_id == "c-esc-host":
            object.__setattr__(case, "assignee", "alice")
    notes = build_demo_notifications(7, NOW_MS, cases, ["alice"])
    assigned = [n for n in notes if n.category == "assignment"]
    # The unowned case and the automation's case are skipped; alice owns the host escalation.
    assert [(n.case_id, n.recipient) for n in assigned] == [("c-esc-host", "alice")]
    assert assigned[0].title == "CASE-000025 was assigned to you"
    # The mention then goes to another escalated case, with words that do not name a host.
    mention = next(n for n in notes if n.category == "mention")
    assert mention.case_id == "c-esc-1" and mention.body == f"@alice {DEMO_MENTION_BODY_OTHER}"


def test_the_author_never_mentions_their_own_account() -> None:
    """The thread route drops a self-mention: an account named like the teammate who writes
    the message is not mentioned, and with no other account there is no mention."""
    # Nobody owns these escalations, so seed 7 chooses the author: farhan.qureshi.
    cases = [c for c in _cases() if c.case_id in ("c-esc-1", "c-esc-2")]
    notes = build_demo_notifications(7, NOW_MS, cases, ["alice", "farhan.qureshi"])
    mention = [n for n in notes if n.category == "mention"]
    assert [n.recipient for n in mention] == ["alice"]
    assert mention[0].title == "farhan.qureshi mentioned you on CASE-000020"
    message = demo_mention_message(7, NOW_MS, cases, ["alice", "farhan.qureshi"])
    assert message is not None and message.author == "farhan.qureshi" and message.mentions == ["alice"]
    assert "@farhan.qureshi" not in message.body
    alone = build_demo_notifications(7, NOW_MS, cases, ["farhan.qureshi"])
    assert [n.category for n in alone] == ["case_escalated", "system"]
    assert demo_mention_message(7, NOW_MS, cases, ["farhan.qureshi"]) is None


def test_with_no_account_there_is_no_mention() -> None:
    notes = build_demo_notifications(7, NOW_MS, _cases(), ["default"])
    assert [n.category for n in notes if n.category == "mention"] == []
    assert demo_mention_message(7, NOW_MS, _cases(), ["default"]) is None
    assert {n.category for n in notes} == {"case_escalated", "system"}


def test_the_mention_goes_only_to_the_accounts_it_names() -> None:
    notes = build_demo_notifications(1, NOW_MS, _cases(), ["alice", "bob"])
    mentions = [n for n in notes if n.category == "mention"]
    assert [n.recipient for n in mentions] == ["alice", "bob"]
    assert mentions[0].body == f"@alice @bob {DEMO_MENTION_BODY}"


def test_deterministic_and_no_approval_item() -> None:
    a = build_demo_notifications(3, NOW_MS, _cases(), ["alice", "bob"])
    b = build_demo_notifications(3, NOW_MS, list(reversed(_cases())), ["alice", "bob"])
    assert [n.model_dump() for n in a] == [n.model_dump() for n in b]
    assert NotificationCategory.APPROVAL.value not in {n.category for n in a}


def test_item_major_order_for_several_recipients() -> None:
    notes = build_demo_notifications(1, NOW_MS, _alice_owns_the_open_case(), ["alice", "bob"])
    items = [(n.id.split("-")[3], n.recipient) for n in notes]
    # Item-major (each item's recipients together), the items oldest first; the assignment
    # goes to its owner only.
    assert items == [("2", "alice")] + [(k, r) for k in ("4", "3", "1") for r in ("alice", "bob")]


def test_an_event_activity_case_is_skipped() -> None:
    cases = _alice_owns_the_open_case()
    cases.append(_case("c-event", "CASE-000002", CaseStatus.OPEN, origin_role="event", assignee="alice"))
    notes = build_demo_notifications(1, NOW_MS, cases, ["alice"])
    assert next(n for n in notes if n.category == "assignment").case_id == "c-open"


def test_a_missing_case_leaves_its_item_out() -> None:
    only_open = [_case("c-open", "CASE-000010", CaseStatus.OPEN, assignee="alice")]
    notes = build_demo_notifications(1, NOW_MS, only_open, ["alice"])
    assert [n.category for n in notes] == ["assignment", "system"]
    assert build_demo_notifications(1, NOW_MS, [], ["alice"])[0].category == "system"
    assert len(build_demo_notifications(1, NOW_MS, [], ["alice"])) == 1


def test_the_system_line_is_stamped_at_the_enable_instant() -> None:
    # "Demo mode is on" must not read "1d ago" moments after Demo mode was turned on.
    system = build_demo_notifications(7, NOW_MS, _cases(), ["alice"])[-1]
    assert system.title == DEMO_SYSTEM_TITLE
    assert _ms(system.created_at) == NOW_MS
    only = build_demo_notifications(7, NOW_MS, [], ["alice"])
    assert [n.category for n in only] == ["system"] and _ms(only[0].created_at) == NOW_MS


def test_titles_are_plain_text() -> None:
    hostile = '<img src=x onerror="alert(1)">'
    cases = [_case("c-open", "CASE-000010", CaseStatus.OPEN, hostile, assignee="alice")]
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


def _check_against_the_seed(c: TestClient, state: AppState, items: list) -> None:
    """Each case item says what its seeded case holds (DEMO-7)."""
    now_ms = None
    for note in items:
        if note.case_id is None:
            now_ms = _ms(note.created_at)
            continue
        case = c.portal.call(state.cases.get, note.case_id)
        assert case is not None and case.case_number in note.title
        if note.category == "assignment":
            assert (case.assignee or "").lower() == note.recipient, (case.assignee, note.recipient)
            assert note.title.endswith("was assigned to you"), note.title
            assert _ms(note.created_at) == int(
                demo_assignment_moment(case, now_millis=now_ms or _ms(items[0].created_at)).timestamp() * 1000)
        elif note.category == "case_escalated":
            moves = [e.at for e in case.status_history if e.to_status == "escalated"]
            assert moves and _ms(note.created_at) == _ms(moves[-1])
        elif note.category == "mention":
            thread = c.portal.call(state.case_threads.list_for_case, note.case_id)
            message = next(m for m in thread if m.id == note.ref["message_id"])
            assert note.recipient in message.mentions and f"@{note.recipient}" in message.body
            assert note.title == f"{message.author} mentioned you on {case.case_number}"
            if "host" in message.body:
                assert case.entity.type == EntityType.HOST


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
            # With auth off there is no account to mention, and no account owns a case: the
            # system line and the escalation, newest first (the system line at the enable
            # instant).
            assert len(items) == 2
            assert items[0].category == "system"
            assert {n.category for n in items} == {"system", "case_escalated"}
            created = [_ms(n.created_at) for n in items]
            assert created == sorted(created, reverse=True)
            assert calls == [2]  # one fanout, the (item, recipient) pairs
            seed = state.prefs.demo.seed
            assert {n.id for n in items} == {f"ntf-demo-{seed}-{k}-default" for k in (1, 4)}
            _check_against_the_seed(c, state, list(reversed(items)))
            assert _items(c, real, "default") == []
            # The Inbox route answers the Demo items.
            body = c.get("/api/notifications/inbox").json()
            assert body["total"] == 2
            assert [i["id"] for i in body["items"]] == [n.id for n in items]
            unread = c.get("/api/notifications/inbox/unread-count").json()
            assert unread.get("count", unread.get("unread")) == 1  # the unseen escalation
            # A reset re-seeds once into a fresh Demo inbox.
            c.portal.call(state.reset_demo)
            assert len(_items(c, state.inbox, "default")) == 2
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
            mentioned: set[str] = set()
            for name in names:
                items = _items(c, state.inbox, name)
                # No account owns a seeded case, so nobody is told of an assignment.
                assert len(items) == 3, name
                assert {n.category for n in items} == {"system", "mention", "case_escalated"}
                _check_against_the_seed(c, state, list(reversed(items)))
                mentioned.add(next(n for n in items if n.category == "mention").ref["message_id"])
            assert _items(c, state.inbox, "default") == []
            assert isinstance(template, User)
            # One message mentions every account, and the thread post is audited by its author.
            (message_id,) = mentioned
            mention = next(n for n in _items(c, state.inbox, names[0]) if n.category == "mention")
            thread = c.portal.call(state.case_threads.list_for_case, mention.case_id)
            message = next(m for m in thread if m.id == message_id)
            assert message.mentions == names and message.author_type == "human"
            rows = c.portal.call(state.audit.records_for_case, mention.case_id)
            posts = [r for r in rows if str(r.get("action_type")) == "thread_post"]
            assert [(r.get("actor"), r.get("result_summary")) for r in posts] == [
                (message.author, f"thread post (human) mentions={len(names)}")]
            # What the thread route writes beside the post: the case's "commented" activity
            # entry and one system delivery row per mention notice (the verifier's DEMO-7 nit).
            deliveries = [r for r in rows if str(r.get("action_type")) == "inapp_notify"]
            assert sorted((r.get("actor"), r.get("actor_type"), r.get("result_summary"))
                          for r in deliveries) == [
                (message.author, "system", f"mention -> {name}") for name in names]
            activity = c.portal.call(state.case_activity.list_for_case, mention.case_id)
            commented = [a for a in activity if a.kind == "commented"]
            assert [(a.actor, a.ts, a.ref) for a in commented] == [
                (message.author, message.created_at,
                 {"message_id": message.id, "author_type": "human"})]
            assert commented[0].summary == message.body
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

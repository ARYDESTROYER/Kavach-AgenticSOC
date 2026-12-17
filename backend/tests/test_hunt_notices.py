"""Round 20 HUNT part 2 (SPEC 4.9.2, 9.1 item 59, HUNT-D16): the daily event review's
notices. In-app: the owner or actor unless muted, other readers only when they turned the
category on; a pause to the managers. Channels: one templated line and a link, only when the
organisation trigger is on, never a log value."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import NotificationChannelConfig, NotificationConfig, NotificationTriggers, Preferences
from app.engine import hunt_notify as hn
from app.notifications.dispatch import NotificationService

SUMMARY = {"run_id": "hunt-0123456789ab", "kind": "scheduled", "reviewed_date": "2026-12-14", "zone": "Europe/Berlin",
           "state": "succeeded", "leads": 3, "new_leads": 2, "data_problems": 1}


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


class _Inbox:
    def __init__(self) -> None:
        self.items: list[Any] = []

    async def append(self, note: Any) -> Any:
        self.items.append(note)
        return note


class _Users:
    def __init__(self, *users: tuple[str, str]) -> None:
        self.rows = [SimpleNamespace(username=u, role=r, active=True, prefs={}) for u, r in users]

    async def list(self) -> list[Any]:
        return self.rows


class _Prefs:
    def __init__(self, entries: dict[str, dict[str, Any]]) -> None:
        self.entries = entries

    async def get(self, user: str) -> Any:
        entry = self.entries.get(user)
        return SimpleNamespace(categories={hn.CATEGORY: entry} if entry is not None else {})


def _state(*, auth: bool = True, entries: dict[str, dict[str, Any]] | None = None) -> Any:
    return SimpleNamespace(
        auth=SimpleNamespace(is_enabled=auth), real_inbox=_Inbox(),
        users=_Users(("owner", "soc_manager"), ("fan", "analyst_tier1"), ("quiet", "analyst_tier2"),
                     ("boss", "soc_manager"), ("aud", "auditor")),
        notif_prefs=_Prefs(entries or {}), prefs=Preferences(), notifications=None,
    )


def test_the_owner_gets_the_notice_and_other_readers_only_when_they_asked(run) -> None:
    state = _state(entries={"fan": {"enabled": True}, "quiet": {"enabled": False}})
    sent = run(hn.notify_run(state, SUMMARY, principal="owner", scheduled=True))
    names = [n.recipient for n in state.real_inbox.items]
    assert sent == 2 and names == ["owner", "fan"]
    note = state.real_inbox.items[0]
    assert note.category == "hunt_report" and note.url == "#/hunts?run=hunt-0123456789ab"
    assert note.body == "Daily event review of 2026-12-14 (Europe/Berlin): 3 leads, 1 data problem."


def test_an_owner_who_muted_the_category_gets_none(run) -> None:
    state = _state(entries={"owner": {"enabled": False}})
    assert run(hn.notify_run(state, SUMMARY, principal="owner", scheduled=False)) == 0


def test_sign_in_off_sends_to_the_one_anonymous_inbox(run) -> None:
    state = _state(auth=False)
    assert run(hn.notify_run(state, SUMMARY, principal="", scheduled=False)) == 1
    assert state.real_inbox.items[0].recipient == ""


def test_the_lines_carry_counts_dates_and_the_zone_only() -> None:
    assert hn.run_line({**SUMMARY, "state": "partial"}, gap="Corpus EDR") == (
        "Daily event review of 2026-12-14 (Europe/Berlin) finished with gaps: Corpus EDR could not be read. 3 leads.")
    assert hn.run_line({**SUMMARY, "state": "failed"}, sentence="The run was cancelled.") == (
        "Daily event review of 2026-12-14 (Europe/Berlin) did not finish: The run was cancelled.")


def test_a_pause_goes_to_the_managers(run) -> None:
    state = _state()
    assert run(hn.notify_paused(state, "Paused: none of its sources remain.")) == 2
    assert sorted(n.recipient for n in state.real_inbox.items) == ["boss", "owner"]
    assert state.real_inbox.items[0].severity == "warning"


def _service(trigger_on: bool) -> tuple[NotificationService, list[Any]]:
    prefs = Preferences(notifications=NotificationConfig(
        enabled=True, base_url="https://soc.example",
        channels=[NotificationChannelConfig(id="hook", type="webhook", name="Hook", enabled=True,
                                            config={"url": "https://hooks.example/x"})],
        triggers=NotificationTriggers(on_daily_review=trigger_on)))
    service = NotificationService(get_prefs=lambda: prefs, secrets=SimpleNamespace(notification_secrets={}))
    sent: list[Any] = []

    async def send_one(ch: Any, event: Any) -> dict[str, Any]:
        sent.append(event)
        return {"channel_id": ch.id, "type": ch.type, "ok": True, "detail": "sent"}

    service._send_one = send_one  # type: ignore[method-assign]
    return service, sent


def test_the_channel_trigger_sends_one_templated_line(run) -> None:
    service, sent = _service(True)
    line = hn.run_line(SUMMARY)
    results = run(service.dispatch_daily_review({**SUMMARY, "line": line}))
    assert [r["ok"] for r in results] == [True] and len(sent) == 1
    event = sent[0]
    assert event.trigger == "daily_review"
    assert line in event.text and "https://soc.example/#/hunts?run=hunt-0123456789ab" in event.text
    assert "Daily event review" in event.subject
    # Sent again for the same run inside the dedup window: nothing.
    assert run(service.dispatch_daily_review({**SUMMARY, "line": line})) == []


def test_the_channel_trigger_is_off_by_default(run) -> None:
    assert NotificationTriggers().on_daily_review is False
    service, sent = _service(False)
    assert run(service.dispatch_daily_review({**SUMMARY, "line": "x"})) == [] and sent == []


class _KV:
    """The stored custom-roles document (``custom_roles`` / ``roles``) and nothing else."""

    def __init__(self, roles: list[dict[str, Any]]) -> None:
        self.roles = roles

    async def get_strict(self, ns: str, key: str) -> Any:
        from app.constants import CUSTOM_ROLES_KEY, CUSTOM_ROLES_NS

        if (ns, key) == (CUSTOM_ROLES_NS, CUSTOM_ROLES_KEY):
            return {"roles": {"default": self.roles}}
        return None


def test_a_stored_custom_role_reaches_the_pause_and_run_notices(run) -> None:
    """HUNT2-R8: with role-based access on, the audience resolves the stored custom roles as
    the owner check does: a tier 1 analyst given ``hunts:manage`` by a stored role gets the
    pause notice, and an Auditor (whose ``hunts:read`` this deployment removed) given it back
    by a stored role gets the run notice it asked for."""
    state = _state(entries={"fan": {"enabled": True}, "aud": {"enabled": True}})
    rbac = Preferences().rbac.model_copy(update={"enabled": True, "roles": {"auditor": {"hunts": []}}})
    state.prefs = Preferences().model_copy(update={"rbac": rbac})
    state.kv = _KV([{"name": "hunt_lead", "grants": {"hunts": ["manage"]}},
                    {"name": "hunt_reader", "grants": {"hunts": ["read"]}}])
    for user in state.users.rows:
        if user.username == "fan":
            user.prefs = {"custom_roles": ["hunt_lead"]}
        if user.username == "aud":
            user.prefs = {"custom_roles": ["hunt_reader"]}
    assert run(hn.notify_paused(state, "Paused: none of its sources remain.")) == 3
    assert sorted(n.recipient for n in state.real_inbox.items) == ["boss", "fan", "owner"]
    state.real_inbox.items.clear()
    run(hn.notify_run(state, SUMMARY, principal="owner", scheduled=False))
    assert [n.recipient for n in state.real_inbox.items] == ["owner", "fan", "aud"]
    # Without the stored document the Auditor holds no hunts:read here and gets nothing.
    state.kv = _KV([])
    state.real_inbox.items.clear()
    run(hn.notify_run(state, SUMMARY, principal="owner", scheduled=False))
    assert [n.recipient for n in state.real_inbox.items] == ["owner", "fan"]

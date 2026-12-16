"""Round 20 HUNT part 2 (SPEC 4.8.1, 9.1 items 43 to 45, HUNT-D36): the owner check reads
``alive``, ``lost`` or ``unknown`` from one strict read of the users and custom roles
documents; only ``lost`` pauses the schedule."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import Preferences
from app.constants import CUSTOM_ROLES_KEY, CUSTOM_ROLES_NS, USERS_KEY, USERS_NS
from app.engine import hunt_schedule as sched
from app.engine.jobs import account_generation

CREATED = "2026-01-01T00:00:00+00:00"


class _KV:
    def __init__(self, users: list[dict[str, Any]] | None, *, fail: bool = False) -> None:
        self.users, self.fail = users, fail

    async def get_strict(self, ns: str, key: str) -> Any:
        if self.fail:
            raise RuntimeError("the store is down")
        if (ns, key) == (USERS_NS, USERS_KEY):
            return {"entries": self.users or []}
        if (ns, key) == (CUSTOM_ROLES_NS, CUSTOM_ROLES_KEY):
            return {"roles": {"default": []}}
        return None


def _user(name: str = "alice", role: str = "soc_manager", *, active: bool = True) -> dict[str, Any]:
    return {"username": name, "password_hash": "x", "role": role, "active": active, "created_at": CREATED}


def _state(users: list[dict[str, Any]] | None = None, *, auth: bool = True, fail: bool = False,
           rbac: bool = False) -> Any:
    prefs = Preferences()
    prefs.rbac.enabled = rbac
    return SimpleNamespace(auth=SimpleNamespace(is_enabled=auth), kv=_KV(users, fail=fail), prefs=prefs,
                           secrets=SimpleNamespace(auth_admin_username="admin"))


def check(state: Any, owner: str = "alice", *, generation: str | None = None, scheduled: bool = True,
          recorded_auth_off: bool = False) -> sched.OwnerCheck:
    gen = account_generation(owner, CREATED) if generation is None else generation
    return asyncio.run(sched.owner_check(state, owner, gen, scheduled=scheduled,
                                         recorded_auth_off=recorded_auth_off))


def test_an_active_manager_is_alive() -> None:
    assert check(_state([_user()])).status == "alive"


def test_a_read_failure_is_unknown_and_never_lost() -> None:
    assert check(_state([_user()], fail=True)).status == "unknown"


@pytest.mark.parametrize("users,generation,reason", [
    ([_user(active=False)], None, "inactive"),
    ([_user()], "another-generation", "generation_changed"),
    ([], None, "account_gone"),
    ([_user(role="analyst_tier2")], None, "role_floor"),
])
def test_the_lost_answers(users: list[dict[str, Any]], generation: str | None, reason: str) -> None:
    got = check(_state(users), generation=generation)
    assert (got.status, got.reason) == ("lost", reason)


def test_a_manual_run_needs_only_the_run_floor() -> None:
    assert check(_state([_user(role="analyst_tier1")]), scheduled=False).status == "alive"
    assert check(_state([_user(role="auditor")]), scheduled=False).status == "lost"


def test_with_access_on_a_demoted_owner_is_lost() -> None:
    # A scheduled run needs hunts:manage; an Analyst tier 2 holds hunts:run only.
    assert check(_state([_user(role="analyst_tier2")], rbac=True)).status == "lost"
    assert check(_state([_user(role="soc_manager")], rbac=True)).status == "alive"


def test_sign_in_off_is_always_alive_and_turning_it_on_loses_the_owner() -> None:
    assert check(_state(auth=False), owner="", generation="").status == "alive"
    got = check(_state([_user()]), owner="", generation="", recorded_auth_off=True)
    assert (got.status, got.reason) == ("lost", "auth_off_owner")
    doc = sched.with_defaults({"state": "paused", "paused_reason": "owner_lost", "owner": "",
                               "owner_auth_off": True})
    assert sched.pause_sentence(doc) == sched.PAUSE_AUTH_OFF


def test_the_environment_admin_is_alive_with_its_generation() -> None:
    assert check(_state([]), owner="admin", generation="env-admin").status == "alive"
    assert check(_state([]), owner="admin", generation="other").status == "lost"

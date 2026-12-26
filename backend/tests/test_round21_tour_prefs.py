"""Round 21 TOUR part 1: the guided tour keys on the backend (TOUR SPEC 5.1, 7, 12.1).

Covers, offline (fake Elasticsearch, mock model):

* the three ``UserPrefs.misc`` keys, ``tours_seen``, ``tours_offer`` and ``tours_auto``,
  normalised on load: an invalid value is removed, never coerced, and a bad value never
  fails the bucket;
* finishing a tour (``tours_seen``) is an audited preference change: one
  ``user.preferences_updated`` row before it is saved, none for a resend, ``503
  audit_unavailable`` with nothing saved when the audit cannot be written, to the real
  audit log with Demo mode on and off; the offer and its switch are not audited;
* the one-time offer stamped on every new account (the three create paths and the seeded
  admin on a completed installation) and on the first setup completion, never on an
  existing account, never failing the request it rides on;
* the keys live in the existing ``user_prefs`` document only, and go with the account and
  with a factory reset;
* the stamped tour is the Console tour of the Console's catalogue.
"""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from starlette.requests import Request

from app import whats_new
from app.api import routes as routes_mod
from app.api.deps import require_auth
from app.api.routes import router as monolith_router
from app.api.routes_prefs import router as prefs_router
from app.api.routes_setup import router as setup_router
from app.config import Secrets
from app.constants import USER_PREFS_NS, ResetScope, UserRole
from app.engine.reset import reset_service
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import (
    MAX_TOURS_SEEN,
    TOUR_OFFER_NEW_ACCOUNT,
    TOURS_AUTO_PREF_KEY,
    TOURS_OFFER_PREF_KEY,
    TOURS_SEEN_PREF_KEY,
    WHATS_NEW_SEEN_PREF_KEY,
    UserPrefs,
)
from app.state import AppState

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
CATALOG = REPO / "webui/src/soc/tours/catalog.json"
STRONG = "Str0ng-OOBE-Pass!"


@pytest.fixture(autouse=True)
def _fresh_latest_cache():
    whats_new.latest_update_id.cache_clear()
    yield
    whats_new.latest_update_id.cache_clear()


def _secrets(**overrides: Any) -> Secrets:
    values: dict[str, Any] = dict(
        _env_file=None, es_store_enabled=False, redis_url="",
        anthropic_api_key=None, openai_api_key=None,
        auth_enabled=True, auth_jwt_secret="round21-tour-secret", auth_seed_admin=True,
    )
    values.update(overrides)
    return Secrets(**values)


def _client(*, setup_complete: bool = True, es: InMemoryESClient | None = None,
            **secret_overrides: Any) -> tuple[TestClient, FastAPI]:
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=_secrets(**secret_overrides), es=es or InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        if state.prefs.setup_complete != setup_complete:
            await state.update_prefs(state.prefs.model_copy(update={"setup_complete": setup_complete}))
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    for router in (monolith_router, prefs_router, setup_router):
        api.include_router(router, dependencies=[Depends(require_auth)])
    return TestClient(api), api


def _state(api: FastAPI) -> AppState:
    return api.state.tlsoc


def _admin(client: TestClient) -> dict[str, str]:
    client.cookies.clear()
    response = client.post("/api/auth/login", json={"username": "Admin", "password": "Admin@123"})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


def _pref_rows(client: TestClient, repo: Any) -> list[dict[str, Any]]:
    rows = client.portal.call(lambda: repo.records(limit=1000))
    return [r for r in rows if r.get("action") == "user.preferences_updated"]


def _tour_rows(client: TestClient, repo: Any) -> list[dict[str, Any]]:
    return [r for r in _pref_rows(client, repo)
            if any(c.get("field") == "misc.tours_seen" for c in r.get("changes") or [])]


def _misc(client: TestClient, api: FastAPI, username: str | None) -> dict[str, Any]:
    prefs = client.portal.call(_state(api).user_prefs.get, username)
    return dict(prefs.misc or {})


# --------------------------------------------------------------------------- #
# Normalisation
# --------------------------------------------------------------------------- #
def test_tour_keys_are_normalised_on_load() -> None:
    good = UserPrefs(misc={
        TOURS_SEEN_PREF_KEY: ["console.1", "logs.2", "case-manager.1"],
        TOURS_OFFER_PREF_KEY: "console:3",
        TOURS_AUTO_PREF_KEY: False,
        "density": "compact",
    })
    assert good.misc[TOURS_SEEN_PREF_KEY] == ["console.1", "logs.2", "case-manager.1"]
    assert (good.tours_seen, good.tours_offer, good.tours_auto) == (
        ["console.1", "logs.2", "case-manager.1"], "console:3", False)
    assert good.misc["density"] == "compact"

    # Invalid items are dropped; a repeated id keeps its last position.
    mixed = UserPrefs(misc={TOURS_SEEN_PREF_KEY: [
        "console.1", "Logs.1", "logs", "logs.0", "logs.1000", 7, None, "logs.1", "console.1", "a.1",
    ]})
    assert mixed.tours_seen == ["logs.1", "console.1"]

    # More than the bound keeps the newest.
    many = [f"tour{chr(97 + i // 26)}{chr(97 + i % 26)}.1" for i in range(MAX_TOURS_SEEN + 5)]
    assert UserPrefs(misc={TOURS_SEEN_PREF_KEY: many}).tours_seen == many[-MAX_TOURS_SEEN:]

    for bad_offer in ("console:4", "console:0", "Console:1", "console", 3, "", None, "console:1 "):
        assert TOURS_OFFER_PREF_KEY not in UserPrefs(misc={TOURS_OFFER_PREF_KEY: bad_offer}).misc
    for offer in ("console:1", "console:2", "case-manager:3"):
        assert UserPrefs(misc={TOURS_OFFER_PREF_KEY: offer}).tours_offer == offer

    bad = UserPrefs(misc={TOURS_SEEN_PREF_KEY: "console.1", TOURS_AUTO_PREF_KEY: "false"})
    assert bad.misc == {}
    assert (bad.tours_seen, bad.tours_offer, bad.tours_auto) == ([], None, True)
    assert UserPrefs().tours_auto is True and UserPrefs().tours_seen == [] and UserPrefs().tours_offer is None


def test_a_long_seen_list_is_normalised_in_linear_time(earlier_heap_frozen) -> None:
    """Review TOUR1-R1: a long list of distinct valid items is cut to the newest 30 in
    order without quadratic work (the old normaliser took seconds at 20,000 items)."""
    import time

    letters = "abcdefghijklmnopqrstuvwxyz"
    items = [f"t{letters[i // 26 // 999 % 26]}{letters[i // 999 % 26]}{letters[i % 26]}.{i % 999 + 1}"
             for i in range(100_000)]
    # A repeat near the end keeps only its last position.
    repeated, last = items[-5], items[-1]
    items += [repeated, last]
    expected: list[str] = []
    for item in reversed(items):
        if item not in expected:
            expected.append(item)
        if len(expected) == MAX_TOURS_SEEN:
            break
    expected.reverse()
    started = time.perf_counter()
    kept = UserPrefs(misc={TOURS_SEEN_PREF_KEY: items}).tours_seen
    elapsed = time.perf_counter() - started
    assert kept == expected
    assert len(kept) == MAX_TOURS_SEEN and kept[-2:] == [repeated, last]
    assert len(set(kept)) == MAX_TOURS_SEEN
    assert elapsed < 0.5, elapsed


def test_a_null_offer_clears_the_key() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        client.portal.call(lambda: _state(api).user_prefs.patch("Admin", misc={TOURS_OFFER_PREF_KEY: "console:2"}))
        assert _misc(client, api, "Admin")[TOURS_OFFER_PREF_KEY] == "console:2"
        response = client.put("/api/prefs/user", headers=auth, json={"misc": {TOURS_OFFER_PREF_KEY: None}})
        assert response.status_code == 200, response.text
        assert TOURS_OFFER_PREF_KEY not in response.json()["misc"]
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, "Admin")


def test_switching_off_clears_the_offer_in_one_write() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        repo = _state(api).control_audit
        client.portal.call(lambda: _state(api).user_prefs.patch("Admin", misc={TOURS_OFFER_PREF_KEY: "console:3"}))
        before = len(_pref_rows(client, repo))
        response = client.put("/api/prefs/user", headers=auth,
                              json={"misc": {TOURS_AUTO_PREF_KEY: False, TOURS_OFFER_PREF_KEY: None}})
        assert response.status_code == 200, response.text
        misc = _misc(client, api, "Admin")
        assert misc[TOURS_AUTO_PREF_KEY] is False
        assert TOURS_OFFER_PREF_KEY not in misc
        assert len(_pref_rows(client, repo)) == before


def test_a_bad_tour_value_never_fails_the_bucket() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        assert client.put("/api/prefs/user", headers=auth, json={"theme_mode": "dark"}).status_code == 200
        view = client.post("/api/views", headers=auth, json={"name": "Mine", "scope": "cases", "filters": {}})
        assert view.status_code in (200, 201), view.text
        bad = client.put("/api/prefs/user", headers=auth, json={"misc": {
            TOURS_SEEN_PREF_KEY: {"not": "a list"}, TOURS_OFFER_PREF_KEY: "console:9",
            TOURS_AUTO_PREF_KEY: "yes",
        }})
        assert bad.status_code == 200, bad.text
        stored = client.portal.call(_state(api).user_prefs.get, "Admin")
    assert stored.theme_mode == "dark"
    assert [v.name for v in stored.saved_views] == ["Mine"]
    assert not {TOURS_SEEN_PREF_KEY, TOURS_OFFER_PREF_KEY, TOURS_AUTO_PREF_KEY} & set(stored.misc)


# --------------------------------------------------------------------------- #
# Finishing a tour is audited; the offer and the switch are not
# --------------------------------------------------------------------------- #
def test_finishing_a_tour_is_audited_once_and_a_resend_writes_no_row() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        repo = _state(api).control_audit
        before = len(_tour_rows(client, repo))
        first = client.put("/api/prefs/user", headers=auth, json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1"]}})
        assert first.status_code == 200, first.text
        assert first.json()["misc"][TOURS_SEEN_PREF_KEY] == ["console.1"]
        again = client.put("/api/prefs/user", headers=auth, json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1"]}})
        assert again.status_code == 200
        # A resend that normalises to the stored list (a repeat folded) writes no row.
        folded = client.put("/api/prefs/user", headers=auth,
                            json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1", "console.1", "Bad"]}})
        assert folded.status_code == 200
        assert len(_tour_rows(client, repo)) - before == 1
        second = client.put("/api/prefs/user", headers=auth,
                            json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1", "logs.1"]}})
        assert second.status_code == 200
        rows = _tour_rows(client, repo)
    assert len(rows) - before == 2
    assert {row["target"]["id"] for row in rows} == {"Admin"}
    assert {row["result_summary"] for row in rows} == {"updated personal preferences: tours_seen"}

    def _value(raw: Any) -> Any:
        # The audit change record carries a list as its JSON text.
        return json.loads(raw) if isinstance(raw, str) else raw

    changes = [c for row in rows for c in row["changes"] if c["field"] == "misc.tours_seen"]
    assert {(json.dumps(_value(c["before"])), json.dumps(_value(c["after"]))) for c in changes} == {
        ("null", '["console.1"]'), ('["console.1"]', '["console.1", "logs.1"]'),
    }


def test_the_offer_and_the_switch_are_not_audited() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        repo = _state(api).control_audit
        before = len(_pref_rows(client, repo))
        for misc in ({TOURS_OFFER_PREF_KEY: "console:2"}, {TOURS_OFFER_PREF_KEY: None},
                     {TOURS_AUTO_PREF_KEY: False}, {TOURS_AUTO_PREF_KEY: True}):
            response = client.put("/api/prefs/user", headers=auth, json={"misc": misc})
            assert response.status_code == 200, response.text
        assert len(_pref_rows(client, repo)) == before


def test_the_row_is_refused_with_503_when_the_audit_is_down(monkeypatch) -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        repo = _state(api).control_audit

        async def _down(**_kwargs: Any) -> None:
            raise RuntimeError("audit store unreachable")

        monkeypatch.setattr(repo, "record_strict", _down)
        response = client.put("/api/prefs/user", headers=auth, json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1"]}})
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "audit_unavailable"
        monkeypatch.undo()
        assert TOURS_SEEN_PREF_KEY not in _misc(client, api, "Admin")


def test_the_row_goes_to_the_real_log_with_demo_on_and_off() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        state = _state(api)
        client.portal.call(state.enable_demo)
        try:
            on = client.put("/api/prefs/user", headers=auth, json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1"]}})
            assert on.status_code == 200, on.text
            demo_rows = _tour_rows(client, state.demo_audit)
            real_rows = _tour_rows(client, state.control_audit)
        finally:
            client.portal.call(state.disable_demo)
        # The marker is a real preference: it outlives Demo mode.
        assert _misc(client, api, "Admin")[TOURS_SEEN_PREF_KEY] == ["console.1"]
        off = client.put("/api/prefs/user", headers=auth,
                         json={"misc": {TOURS_SEEN_PREF_KEY: ["console.1", "chat.1"]}})
        assert off.status_code == 200
        after_rows = _tour_rows(client, state.control_audit)
    assert len(real_rows) == 1
    assert demo_rows == []
    assert len(after_rows) == 2


# --------------------------------------------------------------------------- #
# The offer stamp on new accounts
# --------------------------------------------------------------------------- #
def _sso_request(state: AppState) -> Request:
    api = FastAPI()
    api.state.tlsoc = state
    return Request({"type": "http", "method": "GET", "path": "/api/auth/sso/callback",
                    "headers": [], "client": ("192.0.2.10", 443), "query_string": b"", "app": api})


async def _sso_state() -> AppState:
    from app.config import SSOConfig, SSOProvider

    mock = MockProvider()
    state = AppState.create(secrets=_secrets(), es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    sso = SSOConfig(enabled=True, providers=[SSOProvider(
        id="corp", type="generic", client_id="a", auto_create_users=True,
        discovery_url="https://idp.corp.test/.well-known/openid-configuration")])
    await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True, "sso": sso}))
    return state


async def _seeding_state(**overrides: Any) -> AppState:
    mock = MockProvider()
    state = AppState.create(secrets=_secrets(**overrides), es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    return state


def test_new_accounts_are_stamped_with_the_offer_through_users_and_setup() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        made = client.post("/api/users", headers=auth, json={"username": "new-analyst", "password": "new-analyst-pass"})
        assert made.status_code == 200, made.text
        misc = _misc(client, api, "new-analyst")
        assert misc[TOURS_OFFER_PREF_KEY] == TOUR_OFFER_NEW_ACCOUNT == "console:3"
        assert misc[WHATS_NEW_SEEN_PREF_KEY] == whats_new.latest_update_id()
        # The creator's bucket is unchanged.
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, "Admin")

    client, api = _client(setup_complete=False, auth_seed_admin=False)
    with client:
        response = client.post("/api/setup/account", json={"username": "root", "password": STRONG})
        assert response.status_code == 200, response.text
        assert _misc(client, api, "root")[TOURS_OFFER_PREF_KEY] == TOUR_OFFER_NEW_ACCOUNT


async def test_new_accounts_are_stamped_with_the_offer_through_single_sign_on() -> None:
    state = await _sso_state()
    analyst = UserRole.ANALYST_TIER1.value
    try:
        name, refusal = await routes_mod._provision_sso_user(
            state, _sso_request(state), "corp",
            {"sub": "ana-sub", "email": "ana@corp.test", "email_verified": True}, analyst)
        assert (name, refusal) == ("ana@corp.test", None)
        assert (await state.user_prefs.get("ana@corp.test")).tours_offer == TOUR_OFFER_NEW_ACCOUNT
        # A returning sign-in is not a create: a cleared offer stays cleared.
        await state.user_prefs.patch("ana@corp.test", misc={TOURS_OFFER_PREF_KEY: None})
        again, _ = await routes_mod._provision_sso_user(
            state, _sso_request(state), "corp",
            {"sub": "ana-sub", "email": "ana@corp.test", "email_verified": True}, analyst)
        assert again == "ana@corp.test"
        assert (await state.user_prefs.get("ana@corp.test")).tours_offer is None
    finally:
        await state.shutdown()


async def test_new_accounts_are_stamped_with_the_offer_when_seeded_on_a_completed_install() -> None:
    state = await _seeding_state()
    try:
        # Before setup completes (a fresh install, the local demo) the seed is not stamped.
        assert state.prefs.setup_complete is False
        assert (await state.user_prefs.get("Admin")).tours_offer is None
        assert await state.users.delete("Admin")
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        await state.seed_users()
        assert await state.users.get("Admin") is not None
        assert (await state.user_prefs.get("Admin")).tours_offer == TOUR_OFFER_NEW_ACCOUNT
    finally:
        await state.shutdown()


def test_a_missing_notes_file_still_stamps_the_offer(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(whats_new, "LATEST_FILE", tmp_path / "absent.json")
    whats_new.latest_update_id.cache_clear()
    client, api = _client()
    with client:
        auth = _admin(client)
        made = client.post("/api/users", headers=auth, json={"username": "no-notes", "password": "no-notes-pass"})
        assert made.status_code == 200, made.text
        misc = _misc(client, api, "no-notes")
    assert misc[TOURS_OFFER_PREF_KEY] == TOUR_OFFER_NEW_ACCOUNT
    assert WHATS_NEW_SEEN_PREF_KEY not in misc


# --------------------------------------------------------------------------- #
# The first setup completion
# --------------------------------------------------------------------------- #
def test_setup_complete_stamps_the_caller_once_with_sign_in_on() -> None:
    client, api = _client(setup_complete=False)
    with client:
        auth = _admin(client)
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, "Admin")
        before = len(_pref_rows(client, _state(api).control_audit))
        done = client.post("/api/setup/complete", headers=auth)
        assert done.status_code == 200, done.text
        assert _misc(client, api, "Admin")[TOURS_OFFER_PREF_KEY] == TOUR_OFFER_NEW_ACCOUNT
        # The stamp writes no preference row of its own (the setup row records the event).
        assert len(_pref_rows(client, _state(api).control_audit)) == before
        # The person takes or declines the offer; a second completion stamps nothing.
        assert client.put("/api/prefs/user", headers=auth,
                          json={"misc": {TOURS_OFFER_PREF_KEY: None}}).status_code == 200
        again = client.post("/api/setup/complete", headers=auth)
        assert again.status_code == 200
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, "Admin")
        # Nobody else's bucket is stamped, the shared one included.
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, None)


def test_setup_complete_stamps_the_shared_bucket_with_sign_in_off() -> None:
    client, api = _client(setup_complete=False, auth_enabled=False)
    with client:
        done = client.post("/api/setup/complete")
        assert done.status_code == 200, done.text
        assert _misc(client, api, None)[TOURS_OFFER_PREF_KEY] == TOUR_OFFER_NEW_ACCOUNT
        assert client.put("/api/prefs/user", json={"misc": {TOURS_OFFER_PREF_KEY: None}}).status_code == 200
        assert client.post("/api/setup/complete").status_code == 200
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, None)


def test_setup_complete_stands_when_the_stamp_fails(monkeypatch) -> None:
    client, api = _client(setup_complete=False)
    with client:
        auth = _admin(client)
        state = _state(api)

        async def _broken(*_args: Any, **_kwargs: Any) -> None:
            raise RuntimeError("prefs store down")

        monkeypatch.setattr(state.user_prefs, "patch", _broken)
        done = client.post("/api/setup/complete", headers=auth)
        assert done.status_code == 200, done.text
        assert done.json()["setup_complete"] is True
        monkeypatch.undo()
        assert state.prefs.setup_complete is True
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, "Admin")


def test_an_existing_account_is_not_stamped() -> None:
    es = InMemoryESClient()
    # The Admin seeded before setup completed is an existing account once setup completes
    # without it (a script, another administrator): nothing stamps it afterwards.
    client, api = _client(setup_complete=True, es=es)
    with client:
        auth = _admin(client)
        assert client.put("/api/prefs/user", headers=auth, json={"theme_mode": "dark"}).status_code == 200
        settings = client.get("/api/settings", headers=auth)
        assert settings.status_code == 200, settings.text
        saved = client.put("/api/settings", headers=auth, json=settings.json())
        assert saved.status_code == 200, saved.text
        assert TOURS_OFFER_PREF_KEY not in _misc(client, api, "Admin")
    # A restart of the completed installation seeds nobody and stamps nobody.
    client, api = _client(setup_complete=True, es=es)
    with client:
        assert _state(api).prefs.setup_complete is True
        stored = client.portal.call(_state(api).user_prefs.get, "Admin")
    # The same bucket survived the restart (the theme the person chose), with no offer.
    assert stored.theme_mode == "dark"
    assert TOURS_OFFER_PREF_KEY not in (stored.misc or {})


# --------------------------------------------------------------------------- #
# Storage
# --------------------------------------------------------------------------- #
def test_the_keys_live_in_the_prefs_bucket_only(monkeypatch) -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        kv = _state(api).kv
        written: list[str] = []
        for name in ("put", "put_if"):
            original = getattr(kv, name)

            def _spy(namespace: str, *args: Any, _original: Any = original, **kwargs: Any) -> Any:
                written.append(namespace)
                return _original(namespace, *args, **kwargs)

            monkeypatch.setattr(kv, name, _spy)
        for misc in ({TOURS_SEEN_PREF_KEY: ["console.1"]}, {TOURS_OFFER_PREF_KEY: "console:2"},
                     {TOURS_AUTO_PREF_KEY: False, TOURS_OFFER_PREF_KEY: None}):
            response = client.put("/api/prefs/user", headers=auth, json={"misc": misc})
            assert response.status_code == 200, response.text
        made = client.post("/api/users", headers=auth, json={"username": "kv-check", "password": "kv-check-pass"})
        assert made.status_code == 200, made.text
    # The audit rows go to the audit index, the user record to the users store; every
    # tour key is in the one preferences document.
    tour_writes = [ns for ns in written if ns == USER_PREFS_NS]
    assert tour_writes, written
    assert set(written) <= {USER_PREFS_NS, "users"}, written


def test_user_delete_and_factory_reset_clear_the_tour_keys() -> None:
    client, api = _client()
    with client:
        auth = _admin(client)
        made = client.post("/api/users", headers=auth, json={"username": "leaver", "password": "leaver-pass-1"})
        assert made.status_code == 200, made.text
        client.portal.call(lambda: _state(api).user_prefs.patch(
            "leaver", misc={TOURS_SEEN_PREF_KEY: ["console.1"], TOURS_AUTO_PREF_KEY: False}))
        assert _misc(client, api, "leaver")[TOURS_SEEN_PREF_KEY] == ["console.1"]
        assert client.delete("/api/users/leaver", headers=auth).status_code == 200
        assert not {TOURS_SEEN_PREF_KEY, TOURS_OFFER_PREF_KEY, TOURS_AUTO_PREF_KEY} & set(_misc(client, api, "leaver"))

        assert client.put("/api/prefs/user", headers=auth, json={"misc": {
            TOURS_SEEN_PREF_KEY: ["console.1"], TOURS_OFFER_PREF_KEY: "console:1"}}).status_code == 200
        receipt = client.portal.call(lambda: reset_service(_state(api), ResetScope.FACTORY))
        assert "preferences" in receipt["cleared"], receipt
        assert not {TOURS_SEEN_PREF_KEY, TOURS_OFFER_PREF_KEY} & set(_misc(client, api, "Admin"))


def test_the_stamped_tour_is_the_console_tour_of_the_catalogue() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    ids = [tour["id"] for tour in catalog["tours"]]
    stamped_id, times = TOUR_OFFER_NEW_ACCOUNT.split(":")
    assert stamped_id == "console" and stamped_id in ids
    assert ids[0] == "console"
    assert 1 <= int(times) <= 3
    # Every catalogue id and version fits the marker grammar the backend keeps.
    for tour in catalog["tours"]:
        entry = f"{tour['id']}.{tour['version']}"
        assert UserPrefs(misc={TOURS_SEEN_PREF_KEY: [entry]}).tours_seen == [entry]
        assert UserPrefs(misc={TOURS_OFFER_PREF_KEY: f"{tour['id']}:1"}).tours_offer == f"{tour['id']}:1"

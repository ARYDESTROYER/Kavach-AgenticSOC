"""Round 17 (R17-SIGN review): a fresh sign-in checks the second factor.

``POST /api/auth/reauth`` stamps the session's freshness, which unlocks the actions
behind ``require_fresh_auth`` (exports, factory reset, the RBAC switch, turning
two-factor off). Before Round 17 it checked only the password, so a session with the
password alone could pass a step-up on an account with two-factor sign-in. Now, when the
account has it turned on, the code is checked under the sign-in rules:

* no code: ``401 reauth_required`` with ``reason: code_required``; nothing counted;
* a wrong code: ``401 reauth_required`` with ``reason: bad_code``, counted toward the
  same lock as sign-in, which then answers ``429 mfa_locked`` without checking a code;
* a current code: accepted once (its time step is consumed, so a replay is refused);
* a recovery code: accepted and spent, as at sign-in;
* an account without two-factor: the password alone, as before.
"""

from __future__ import annotations

from contextlib import asynccontextmanager

import pytest
import pytest_asyncio
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import MFA_LOCK_THRESHOLD, router
from app.auth import mfa as mfa_mod
from app.auth.passwords import hash_password
from app.config import Secrets
from app.constants import UserRole
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState

# Pinned to the middle of a TOTP step, so the server and the test share one "now".
_FROZEN_NOW = 1_782_700_000.0 + 15.0


@pytest.fixture(autouse=True)
def frozen_clock(monkeypatch):
    monkeypatch.setattr(mfa_mod.time, "time", lambda: _FROZEN_NOW)
    yield


def _totp(secret: str, step_offset: int = 0) -> str:
    return mfa_mod.totp(secret, ts=_FROZEN_NOW + step_offset * 30)


@pytest_asyncio.fixture
async def auth_state():
    secrets = Secrets(
        _env_file=None,
        es_store_enabled=False,
        redis_url="",
        auth_enabled=True,
        auth_jwt_secret="test-secret",
        auth_seed_admin=False,
    )
    mock = MockProvider()
    overrides = {"anthropic": mock, "openai": mock, "mock": mock}
    state = AppState.create(secrets=secrets, es=InMemoryESClient(), provider_overrides=overrides)
    await state.startup(start_poller=False)
    await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
    for name in ("alice", "bob"):
        await state.users.create(
            username=name,
            password_hash=hash_password(f"{name}-password"),
            role=UserRole.ANALYST_TIER1.value,
            active=True,
            must_change_password=False,
        )
    await state.refresh_users()
    yield state
    await state.shutdown()


@pytest.fixture
def client(auth_state):
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.tlsoc = auth_state
        yield

    app = FastAPI(lifespan=lifespan)
    app.include_router(router)
    with TestClient(app) as c:
        yield c


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _signin(client, username: str) -> str:
    """A session token for ``username`` (no second factor yet)."""
    resp = client.post(
        "/api/auth/login", json={"username": username, "password": f"{username}-password"},
    )
    assert resp.status_code == 200, resp.text
    # Every later request names its session by the bearer token alone (the cookie jar
    # would otherwise carry the last account signed in).
    client.cookies.clear()
    return resp.json()["token"]


def _enroll(client, token: str) -> tuple[str, list[str]]:
    """Turn two-factor on for the session's account; the confirm consumes step 0."""
    setup = client.post("/api/auth/mfa/setup", headers=_bearer(token)).json()
    confirm = client.post(
        "/api/auth/mfa/confirm", json={"code": _totp(setup["secret"])}, headers=_bearer(token),
    )
    assert confirm.status_code == 200, confirm.text
    return setup["secret"], setup["recovery_codes"]


def _reauth(client, token: str, password: str, code: str | None = None):
    body: dict[str, str] = {"password": password}
    if code is not None:
        body["code"] = code
    return client.post("/api/auth/reauth", json=body, headers=_bearer(token))


def _failed_count(client, state: AppState, username: str) -> int:
    """The account's stored count of failed second-factor checks."""
    user = client.portal.call(state.users.get, username)
    return int(user.mfa_failed_count or 0)


def _audit_rows(client, state: AppState) -> list[dict]:
    return client.portal.call(lambda: state.control_audit.records(limit=1000))


# --------------------------------------------------------------------------- #
# Two-factor on
# --------------------------------------------------------------------------- #
def test_mfa_on_missing_code_is_refused_and_not_counted(client, auth_state):
    token = _signin(client, "alice")
    _enroll(client, token)
    resp = _reauth(client, token, "alice-password")
    assert resp.status_code == 401
    assert resp.json()["detail"] == {"code": "reauth_required", "reason": "code_required"}
    # A blank code is the same as none.
    blank = _reauth(client, token, "alice-password", "   ")
    assert blank.json()["detail"]["reason"] == "code_required"
    assert _failed_count(client, auth_state, "alice") == 0


def test_mfa_on_wrong_code_is_refused_and_counted(client, auth_state):
    token = _signin(client, "alice")
    _enroll(client, token)
    resp = _reauth(client, token, "alice-password", "000000")
    assert resp.status_code == 401
    assert resp.json()["detail"] == {"code": "reauth_required", "reason": "bad_code"}
    assert _failed_count(client, auth_state, "alice") == 1


def test_mfa_on_right_code_is_accepted_once(client, auth_state):
    token = _signin(client, "alice")
    secret, _ = _enroll(client, token)
    code = _totp(secret, step_offset=1)  # the confirm consumed the current step
    ok = _reauth(client, token, "alice-password", code)
    assert ok.status_code == 200 and ok.json() == {"ok": True}
    # The same step again is a replay, refused as a wrong code.
    replay = _reauth(client, token, "alice-password", code)
    assert replay.status_code == 401
    assert replay.json()["detail"]["reason"] == "bad_code"


def test_mfa_on_right_code_resets_the_failure_count(client, auth_state):
    token = _signin(client, "alice")
    secret, _ = _enroll(client, token)
    assert _reauth(client, token, "alice-password", "000000").status_code == 401
    assert _reauth(client, token, "alice-password", _totp(secret, 1)).status_code == 200
    assert _failed_count(client, auth_state, "alice") == 0


def test_mfa_on_recovery_code_is_accepted_and_spent(client):
    token = _signin(client, "alice")
    _secret, recovery = _enroll(client, token)
    assert _reauth(client, token, "alice-password", recovery[0].lower()).status_code == 200
    again = _reauth(client, token, "alice-password", recovery[0])
    assert again.status_code == 401
    assert again.json()["detail"]["reason"] == "bad_code"


def test_mfa_on_wrong_password_is_checked_first(client, auth_state):
    token = _signin(client, "alice")
    secret, _ = _enroll(client, token)
    resp = _reauth(client, token, "wrong", _totp(secret, 1))
    assert resp.status_code == 401
    assert resp.json()["detail"] == {"code": "reauth_required", "reason": "bad_password"}
    # The code was never read, so it still works.
    assert _reauth(client, token, "alice-password", _totp(secret, 1)).status_code == 200
    assert _failed_count(client, auth_state, "alice") == 0


def test_mfa_on_wrong_codes_lock_like_sign_in(client, auth_state):
    token = _signin(client, "alice")
    secret, _ = _enroll(client, token)
    for _ in range(MFA_LOCK_THRESHOLD):
        assert _reauth(client, token, "alice-password", "000000").status_code == 401
    locked = _reauth(client, token, "alice-password", _totp(secret, 1))
    assert locked.status_code == 429
    assert locked.json()["detail"]["code"] == "mfa_locked"
    # The sign-in code step is locked by the same count.
    pending = client.post(
        "/api/auth/login", json={"username": "alice", "password": "alice-password"},
    ).json()["pending_token"]
    verify = client.post(
        "/api/auth/mfa/verify", json={"pending_token": pending, "code": _totp(secret, 1)},
    )
    assert verify.status_code == 429
    assert verify.json()["detail"]["code"] == "mfa_locked"


def test_mfa_on_reauth_unlocks_a_fresh_auth_route(client):
    """The stamp still unlocks a ``require_fresh_auth`` route once the code is right."""
    token = _signin(client, "alice")
    secret, recovery = _enroll(client, token)
    assert _reauth(client, token, "alice-password", recovery[0]).status_code == 200
    # Turning two-factor off (behind a fresh sign-in) takes a code of its own: the next
    # step, since the confirm consumed the current one.
    off = client.post(
        "/api/auth/mfa/disable", json={"code": _totp(secret, 1)}, headers=_bearer(token),
    )
    assert off.status_code == 200, off.text


def test_mfa_on_audits_each_refusal(client, auth_state):
    token = _signin(client, "alice")
    _enroll(client, token)
    _reauth(client, token, "alice-password")
    _reauth(client, token, "alice-password", "000000")
    rows = _audit_rows(client, auth_state)
    missing = [r for r in rows if r.get("action") == "auth.reauth_failed"]
    assert len(missing) == 1 and missing[0]["outcome"] == "failure"
    assert "two-factor code missing" in missing[0]["result_summary"]
    wrong = [r for r in rows if r.get("action") == "auth.mfa_failed"]
    assert len(wrong) == 1 and wrong[0]["outcome"] == "failure"
    assert "reauth refused: invalid code" in wrong[0]["result_summary"]
    # The code itself is never recorded.
    assert "000000" not in str(rows)


# --------------------------------------------------------------------------- #
# Two-factor off
# --------------------------------------------------------------------------- #
def test_mfa_off_password_alone(client):
    token = _signin(client, "bob")
    ok = _reauth(client, token, "bob-password")
    assert ok.status_code == 200 and ok.json() == {"ok": True}
    # A code sent anyway is ignored for an account without two-factor.
    assert _reauth(client, token, "bob-password", "123456").status_code == 200
    bad = _reauth(client, token, "wrong")
    assert bad.status_code == 401
    assert bad.json()["detail"] == {"code": "reauth_required", "reason": "bad_password"}


def test_mfa_off_for_one_account_does_not_change_another(client):
    alice = _signin(client, "alice")
    _enroll(client, alice)
    bob = _signin(client, "bob")
    assert _reauth(client, bob, "bob-password").status_code == 200
    assert _reauth(client, alice, "alice-password").json()["detail"]["reason"] == "code_required"


# --------------------------------------------------------------------------- #
# Review finding F3: the configured code length reaches the code entries
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("digits", [6, 7, 8])
def test_the_configured_code_length_reaches_the_sign_in_and_the_fresh_sign_in(client, auth_state, digits):
    """``mfa.digits`` may be 6 to 8 and the server checks codes of that length, so the
    Console's code entries must learn it: the signed-in ``/auth/me`` user carries
    ``mfa_digits`` (the fresh sign-in dialog) and so does the sign-in's second-factor
    challenge (the Enter your code step). A code of that length then passes reauth."""
    mfa = auth_state.prefs.mfa.model_copy(update={"digits": digits})
    client.portal.call(auth_state.update_prefs, auth_state.prefs.model_copy(update={"mfa": mfa}))
    token = _signin(client, "alice")
    me = client.get("/api/auth/me", headers=_bearer(token)).json()
    assert me["user"]["mfa_digits"] == digits
    setup = client.post("/api/auth/mfa/setup", headers=_bearer(token)).json()
    confirm = client.post(
        "/api/auth/mfa/confirm",
        json={"code": mfa_mod.totp(setup["secret"], ts=_FROZEN_NOW, digits=digits)},
        headers=_bearer(token),
    )
    assert confirm.status_code == 200, confirm.text
    challenge = client.post("/api/auth/login", json={"username": "alice", "password": "alice-password"})
    client.cookies.clear()
    assert challenge.status_code == 200, challenge.text
    body = challenge.json()
    assert body["requires_mfa"] is True and body["mfa_digits"] == digits and "token" not in body
    code = mfa_mod.totp(setup["secret"], ts=_FROZEN_NOW + 30, digits=digits)
    assert len(code) == digits
    assert _reauth(client, token, "alice-password", code).status_code == 200

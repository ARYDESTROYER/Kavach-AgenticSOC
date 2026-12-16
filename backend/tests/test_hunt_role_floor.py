"""Round 20 HUNT (SPEC 4.3, HUNT-D23, 9.1 item 44): every Hunts route for every default role,
with role-based access off and on, gives the same answer.

With access off the route's role floor decides (``403 hunts_role_required`` and one Access
denied row); with access on the permission matrix does (``403 permission denied``). The table
asserts the floors the SPEC names: an Analyst tier 1 cannot change the review but can run it,
grade and Promote, and cannot Investigate or suppress (suppressions are the manage floor, SPEC
5.4); an Analyst tier 2 can Investigate; an Auditor can only read. Requests that pass the gate fail later on purpose (an unknown lead, a stale
revision, a missing confirmation), so nothing changes between the two modes."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.api.deps import require_auth
from app.config import Secrets
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from tests._auth_helpers import ready_user

LEAD = "hunt-0123456789ab.0123456789abcdef"
RUN = "hunt-0123456789ab"
PASSWORD = "floor-pass-12345"
ROLES = ("super_admin", "soc_manager", "analyst_tier2", "analyst_tier1", "responder", "auditor")

#: (name, method, path, body, the floor the SPEC names)
ROUTES: tuple[tuple[str, str, str, Any, str], ...] = (
    ("schedule", "GET", "/api/hunts/schedule", None, "read"),
    ("plan", "PUT", "/api/hunts/schedule", {"plan": {}, "expected_plan_revision": 999}, "manage"),
    ("preview", "POST", "/api/hunts/plan/preview", {"plan": {}}, "read"),
    ("enable", "POST", "/api/hunts/schedule/enable", {"expected_state_revision": 999, "expected_plan_revision": 999},
     "manage"),
    ("disable", "POST", "/api/hunts/schedule/disable", {"expected_state_revision": 999}, "manage"),
    ("run_now", "POST", "/api/hunts/runs", {}, "run"),
    ("active", "GET", "/api/hunts/runs/active", None, "read"),
    ("reports", "GET", "/api/hunts/reports", None, "read"),
    ("report", "GET", f"/api/hunts/reports/{RUN}", None, "read"),
    ("rows", "GET", f"/api/hunts/reports/{RUN}/rows?candidates=1", None, "read"),
    ("download", "GET", f"/api/hunts/reports/{RUN}/download?format=csv", None, "read"),
    ("purge", "DELETE", "/api/hunts/reports", {"confirm": "no"}, "manage"),
    ("leads", "GET", "/api/hunts/leads", None, "read"),
    ("grade", "POST", f"/api/hunts/leads/{LEAD}/grade", {"grade": "useful"}, "run"),
    ("promote", "POST", f"/api/hunts/leads/{LEAD}/promote", {}, "run"),
    ("investigate", "POST", f"/api/hunts/leads/{LEAD}/investigate", {}, "investigate"),
    ("suppressions", "GET", "/api/hunts/suppressions", None, "read"),
    ("suppress", "POST", "/api/hunts/suppressions", {"lead_id": LEAD, "method": "random", "days": 7}, "manage"),
    ("unsuppress", "DELETE", "/api/hunts/suppressions/sup-000000000000", None, "manage"),
    ("metrics", "GET", "/api/hunts/metrics", None, "read"),
    ("library", "GET", "/api/hunts/library", None, "read"),
)
#: Who passes each floor (HUNT-D23), the same sets the default matrix grants.
ALLOWED: dict[str, frozenset[str]] = {
    "read": frozenset(ROLES),
    "run": frozenset({"super_admin", "soc_manager", "analyst_tier2", "analyst_tier1", "responder"}),
    "investigate": frozenset({"super_admin", "soc_manager", "analyst_tier2"}),
    "manage": frozenset({"super_admin", "soc_manager"}),
}


def _make_app(tmp_path) -> FastAPI:
    secrets = Secrets(
        _env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None, openai_api_key=None,
        auth_enabled=True, auth_jwt_secret="hunt-role-floor-secret", auth_seed_admin=True,
        jobs_artifact_dir=str(tmp_path / "artifacts"),
    )
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(api: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        await state.job_runner.stop()
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        api.state.tlsoc = state
        yield
        await state.shutdown()

    from app.api.routes import router
    from app.api.routes_hunts import router as hunts_router

    api = FastAPI(lifespan=lifespan)
    for r in (router, hunts_router):
        api.include_router(r, dependencies=[Depends(require_auth)])
    return api


def _login(c: TestClient, username: str, password: str) -> None:
    c.cookies.clear()
    response = c.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text


@pytest.fixture
def client(tmp_path):
    with TestClient(_make_app(tmp_path)) as c:
        _login(c, "Admin", "Admin@123")
        for role in ROLES[1:]:
            created = c.post("/api/users", json={"username": f"u_{role}", "password": PASSWORD, "role": role})
            assert created.status_code == 200, created.text
            ready_user(c, f"u_{role}", PASSWORD)
        yield c


def _set_rbac(c: TestClient, enabled: bool) -> None:
    state: AppState = c.app.state.tlsoc

    async def flip() -> None:
        prefs = state.prefs.model_copy(update={"rbac": state.prefs.rbac.model_copy(update={"enabled": enabled})})
        await state.update_prefs(prefs)

    c.portal.call(flip)


def _answers(c: TestClient) -> dict[tuple[str, str], tuple[int, str]]:
    out: dict[tuple[str, str], tuple[int, str]] = {}
    for role in ROLES:
        if role == "super_admin":
            _login(c, "Admin", "Admin@123")
        else:
            _login(c, f"u_{role}", PASSWORD)
        for name, method, path, body, _floor in ROUTES:
            resp = c.request(method, path, json=body)
            detail = resp.json().get("detail") if resp.headers.get("content-type", "").startswith("application/json") \
                else None
            code = detail.get("code", "") if isinstance(detail, dict) else str(detail or "")
            out[(role, name)] = (resp.status_code, code)
    return out


def _denials(c: TestClient) -> list[dict[str, Any]]:
    state: AppState = c.app.state.tlsoc
    return c.portal.call(lambda: state.control_audit.records(action_type="access_denied", limit=2000))


def test_every_route_answers_the_same_with_access_off_and_on(client) -> None:
    _set_rbac(client, False)
    off = _answers(client)
    _set_rbac(client, True)
    on = _answers(client)
    problems: list[str] = []
    for name, _method, _path, _body, floor in ROUTES:
        for role in ROLES:
            want_allowed = role in ALLOWED[floor]
            for mode, got in (("off", off), ("on", on)):
                status, code = got[(role, name)]
                if (status == 403) == want_allowed or status in (401, 500):
                    problems.append(f"{name} as {role} with access {mode}: {status} {code}")
            if (off[(role, name)][0] == 403) != (on[(role, name)][0] == 403):
                problems.append(f"{name} as {role}: access off {off[(role, name)]}, access on {on[(role, name)]}")
    assert not problems, "\n".join(problems)
    # With access off a refusal is the floor's, with access on the matrix's.
    assert off[("analyst_tier1", "enable")] == (403, "hunts_role_required")
    assert off[("analyst_tier1", "investigate")] == (403, "hunts_role_required")
    assert off[("auditor", "grade")] == (403, "hunts_role_required")
    assert on[("analyst_tier1", "enable")][0] == 403 and on[("analyst_tier1", "enable")][1] != "hunts_role_required"


def test_a_floor_refusal_writes_one_access_denied_row(client) -> None:
    _set_rbac(client, False)
    _login(client, "u_analyst_tier1", PASSWORD)
    before = len(_denials(client))
    refused = client.post("/api/hunts/schedule/enable", json={"expected_state_revision": 0,
                                                              "expected_plan_revision": 0})
    assert refused.status_code == 403 and refused.json()["detail"]["code"] == "hunts_role_required"
    rows = _denials(client)
    assert len(rows) == before + 1
    assert any(r["actor"] == "u_analyst_tier1" and r["tool_input"]["route"] == "/api/hunts/schedule/enable"
               for r in rows)

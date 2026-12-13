"""Round 19 UIX SPEC 4.5: ``GET /api/roles`` names the modified built-in roles.

``modified_builtin_roles`` lists the built-in roles whose resolved grants differ from the
built-in defaults (an override, the additive resources layer or a deny); a custom role
never appears. The Console marks those rows "Modified" and pins its "By default:"
sentences against ``docs/research/2026-12-round19/ui/samples/roles-default.json``, which
this test holds equal to the response's matrix with no override, so the sentences cannot
drift from ``DEFAULT_MATRIX`` silently."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Secrets
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.rbac.policy import DEFAULT_MATRIX
from app.state import AppState

SAMPLE = (Path(__file__).resolve().parents[2]
          / "docs/research/2026-12-round19/ui/samples/roles-default.json")


def _app(rbac: dict[str, Any] | None = None) -> FastAPI:
    from app.api.routes import router as monolith_router

    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                      anthropic_api_key=None, openai_api_key=None)
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        prefs = state.prefs.model_copy(deep=True)
        prefs.setup_complete = True
        for key, value in (rbac or {}).items():
            setattr(prefs.rbac, key, value)
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(monolith_router)
    return api


def _roles(rbac: dict[str, Any] | None = None) -> dict[str, Any]:
    with TestClient(_app(rbac)) as c:
        r = c.get("/api/roles")
        assert r.status_code == 200, r.text
        return r.json()


def test_no_override_gives_an_empty_list() -> None:
    body = _roles()
    assert body["modified_builtin_roles"] == []
    # The field sits beside the matrix; the other keys are unchanged.
    assert {"roles", "default_role", "rbac_enabled", "matrix", "custom_roles"} <= set(body)


def test_an_added_grant_marks_the_role() -> None:
    body = _roles({"roles": {"analyst_tier1": {"cases": ["read", "update", "comment", "close"]}}})
    assert "close" in body["matrix"]["analyst_tier1"]["cases"]
    assert body["modified_builtin_roles"] == ["analyst_tier1"]


def test_an_additive_resource_layer_marks_the_role() -> None:
    body = _roles({"resources": {"responder": {"cases": ["close"]}}})
    assert body["modified_builtin_roles"] == ["responder"]


def test_a_deny_marks_the_role() -> None:
    body = _roles({"denies": {"auditor": {"audit": ["export"]}}})
    assert body["modified_builtin_roles"] == ["auditor"]


def test_an_override_equal_to_the_default_is_not_modified() -> None:
    same = sorted(DEFAULT_MATRIX["analyst_tier2"]["cases"], reverse=True)
    body = _roles({"roles": {"analyst_tier2": {"cases": same}}})
    assert body["modified_builtin_roles"] == []


def test_a_custom_role_never_appears() -> None:
    body = _roles({"custom_roles": [{
        "name": "night_shift", "description": "Night shift", "inherits": ["analyst_tier1"],
        "grants": {"cases": ["close"]},
    }]})
    assert "night_shift" in body["matrix"]
    assert body["modified_builtin_roles"] == []


def test_the_order_follows_the_built_in_roles() -> None:
    body = _roles({"denies": {"auditor": {"audit": ["export"]},
                              "soc_manager": {"users": ["manage"]}}})
    assert body["modified_builtin_roles"] == ["soc_manager", "auditor"]
    assert list(DEFAULT_MATRIX).index("soc_manager") < list(DEFAULT_MATRIX).index("auditor")


def test_the_part_one_sample_is_the_default_matrix() -> None:
    sample = json.loads(SAMPLE.read_text(encoding="utf-8"))
    body = _roles()
    assert sample["matrix"] == body["matrix"]
    assert sample["modified_builtin_roles"] == []
    # The facts the Console's "By default:" sentences rest on (UIX SPEC 5.12).
    m = sample["matrix"]
    assert "close" not in m["analyst_tier1"]["cases"]
    assert "close" not in m["responder"]["cases"]
    assert "close" in m["analyst_tier2"]["cases"]
    for resource, actions in m["auditor"].items():
        assert set(actions) <= {"read", "view", "export"}, resource
        if "export" in actions:
            assert resource == "audit"

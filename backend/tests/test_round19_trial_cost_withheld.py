"""Round 19 TRIAL: cost fields are sent only with ``cost:view`` (SPEC 4.1).

Every response of the package (the trial view, the telemetry, the records, the preview
in both modes, the trials overview and Performance) is walked recursively for a viewer
without ``cost:view``: no non-null key ending in ``_usd``, no ``cost_usd``
distribution, and ``cost_withheld`` true where the response carries it. With
``cost:view`` the same fields are set. A real role without ``cost:view`` is checked on
the routes it can read."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models import RunbookTrialSpendCell

from tests.round19_trial_helpers import (
    CLASSIFIED_FP,
    CLASSIFIED_TP,
    D1,
    backdate,
    install,
    patch_labels,
    record,
    start_trial,
)
from tests.test_runbook_library_api import ADMIN, add_user, auth_secrets, create, login, publish
from tests.test_runbook_trial_api import RULES, _app, _detail

RID = "acme-cost"


def _usd_values(value: Any, path: str = "") -> list[tuple[str, Any]]:
    out: list[tuple[str, Any]] = []
    if isinstance(value, dict):
        for key, inner in value.items():
            where = f"{path}.{key}"
            if key.endswith("_usd") or key == "cost_usd":
                out.append((where, inner))
            out.extend(_usd_values(inner, where))
    elif isinstance(value, list):
        for index, inner in enumerate(value):
            out.extend(_usd_values(inner, f"{path}[{index}]"))
    return out


def _seed(client: TestClient, monkeypatch) -> None:
    state = client.app.state.tlsoc
    meta = start_trial(client, RID)
    backdate(client, RID, meta.trial_id, days=2)
    client.portal.call(lambda: state.runbook_trials.update_current(RID, meta.trial_id, lambda m: m.model_copy(
        update={"counters": m.counters.model_copy(update={
            "spend_usd": 0.06,
            "models": {"m": RunbookTrialSpendCell(calls=2, tokens=10, cost_usd=0.06)},
            "roles": {"investigator": RunbookTrialSpendCell(calls=2, tokens=10, cost_usd=0.06)},
        })})))
    install(client, [record(meta.trial_id, 1, day=D1), record(meta.trial_id, 2, normal="close", day=D1)])
    patch_labels(monkeypatch, {"case-001": CLASSIFIED_FP, "case-002": CLASSIFIED_TP})
    # A published runbook with two versions for the Move back preview and Performance.
    create(client, "acme-cost-live", applies_when=RULES)
    publish(client, "acme-cost-live")
    detail = _detail(client, "acme-cost-live")
    client.put("/api/runbooks/acme-cost-live/draft", json={
        "definition": {**detail["live"]["definition"], "summary": "Version two."},
        "expected_revision": detail["revision"]})
    publish(client, "acme-cost-live")


def _responses(client: TestClient) -> dict[str, Any]:
    paths = {
        "view": f"/api/runbooks/{RID}/trial",
        "telemetry": f"/api/runbooks/{RID}/trial/telemetry",
        "records": f"/api/runbooks/{RID}/trial/records",
        "preview_start": f"/api/runbooks/{RID}/trial/preview",
        "preview_return": "/api/runbooks/acme-cost-live/trial/preview?mode=return",
        "overview": "/api/runbook-trials",
        "performance": "/api/runbooks/acme-cost-live/performance",
    }
    out = {}
    for name, path in paths.items():
        response = client.get(path)
        assert response.status_code == 200, (name, response.text)
        out[name] = response.json()
    return out


@pytest.fixture
def box(monkeypatch) -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        _seed(client, monkeypatch)
        holder["client"] = client
        yield holder


def test_without_cost_view_no_response_carries_a_cost(box, monkeypatch) -> None:
    from app.api import routes_runbook_trials as routes

    async def no_cost(_request):
        return False

    monkeypatch.setattr(routes, "_cost_visible", no_cost)
    responses = _responses(box["client"])
    for name, body in responses.items():
        leaked = [(path, value) for path, value in _usd_values(body) if value is not None]
        assert leaked == [], (name, leaked)
        if "cost_withheld" in body:
            assert body["cost_withheld"] is True, name
    metrics = {d["metric"] for d in responses["telemetry"]["distributions"]}
    assert "cost_usd" not in metrics
    assert responses["view"]["trial"]["counters"]["spend_usd"] is None
    assert responses["view"]["trial"]["counters"]["models"]["m"]["cost_usd"] is None


def test_with_cost_view_the_same_fields_are_set(box) -> None:
    responses = _responses(box["client"])
    assert responses["view"]["spend_usd"] is not None and responses["view"]["trial"]["counters"]["spend_usd"] == 0.06
    assert responses["telemetry"]["spend"]["spend_usd"] is not None
    assert responses["telemetry"]["limits"]["daily_spend_usd"] is not None
    assert "cost_usd" in {d["metric"] for d in responses["telemetry"]["distributions"]}
    assert responses["records"]["records"][0]["with_trial"]["cost_usd"] is not None
    assert responses["preview_start"]["daily_spend_usd"] is not None
    assert responses["overview"]["trials"][0]["spend_usd"] == 0.06
    assert responses["overview"]["cost_withheld"] is False


@pytest.fixture
def tier1_box(monkeypatch) -> Any:
    holder: dict[str, Any] = {}
    rbac = {"denies": {"analyst_tier1": {"cost": ["view"]}}}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True, rbac=rbac)) as client:
        holder["client"] = client
        add_user(client, "tier1", "analyst_tier1")
        login(client, *ADMIN)
        _seed(client, monkeypatch)
        yield holder


def test_a_role_without_cost_view_gets_no_cost(tier1_box) -> None:
    client = tier1_box["client"]
    # A trial a reader may see: the live version moved back with the previous one live.
    detail = _detail(client, "acme-cost-live")
    moved = client.post("/api/runbooks/acme-cost-live/return-to-trial", json={
        "expected_revision": detail["revision"], "version": detail["live"]["version"],
        "content_hash": detail["live"]["content_hash"], "meanwhile": "previous", "reason": "Measure it."})
    assert moved.status_code == 200, moved.text
    login(client, "tier1", "user-pass-12345")
    paths = ("/api/runbook-trials", "/api/runbooks/acme-cost-live/performance",
             "/api/runbooks/acme-cost-live/trial", "/api/runbooks/acme-cost-live/trial/telemetry",
             "/api/runbooks/acme-cost-live/trial/records")
    for path in paths:
        response = client.get(path)
        assert response.status_code == 200, (path, response.text)
        body = response.json()
        assert [p for p, v in _usd_values(body) if v is not None] == [], path
        if "cost_withheld" in body:
            assert body["cost_withheld"] is True, path
    overview = client.get("/api/runbook-trials").json()
    assert [t["runbook_id"] for t in overview["trials"]] == ["acme-cost-live"]  # the in-review one is hidden

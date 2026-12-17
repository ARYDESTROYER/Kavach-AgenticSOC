"""Round 20 (LOGS SPEC 4.7 routes 2 to 4, 4.13, 9.1 T4 and T5): the investigator log access
comparison's routes and its place among the runbook trials.

* ``GET /api/investigator-logs/comparison`` under ``settings:read`` and ``cases:read``:
  ``available`` with its reasons (Demo, trials off, already reading all sources before any
  comparison ran), the trial view ("Not enough evidence yet" below the target, costs withheld
  without ``cost:view``), ``409`` under row-level data scope, ``503`` when the store fails;
* ``POST /start`` and ``/stop`` under ``settings:manage``: audit first, the strict write, the
  ``409`` codes, ``503`` and ``422`` on an out-of-range number with the field named;
* runbook listings never show the comparison; ``max_active_trials`` never counts it; the
  runbook routes refuse ``@investigator-logs``; the cases reset clears it.
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.routes_investigator_logs import router as logs_router
from app.api.routes_runbook_trials import router as trials_router
from app.constants import INVESTIGATOR_MODE_TRIAL_ID
from app.engine import investigator_mode_trial as MT

from tests.test_runbook_library_api import ADMIN, add_user, auth_secrets, login, make_app
from tests.test_runbook_trial_api import _in_review, _start


def _app(holder: dict[str, Any], **kwargs: Any):
    api = make_app(holder, **kwargs)
    deps = []
    if kwargs.get("auth"):
        from fastapi import Depends

        from app.api.deps import require_auth

        deps = [Depends(require_auth)]
    api.include_router(trials_router, dependencies=deps)
    api.include_router(logs_router, dependencies=deps)
    return api


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


def _rows(state, action: str) -> list[dict[str, Any]]:
    return sorted(
        [doc for bucket in state.es.docs.values() for doc in bucket.values()
         if isinstance(doc, dict) and doc.get("action") == action],
        key=lambda r: str(r.get("ts") or ""),
    )


async def _set_prefs(state, **blocks: Any) -> None:
    prefs = state.prefs
    for name, update in blocks.items():
        block = getattr(prefs, name)
        prefs = prefs.model_copy(update={name: block.model_copy(update=update)})
    await state.update_prefs(prefs)


def _call(client: TestClient, fn, *args: Any) -> Any:
    """Run ``fn`` on the test client's event loop (the app's state lives there)."""
    return client.portal.call(fn, *args)


# --------------------------------------------------------------------------- #
# Route 2: the reading
# --------------------------------------------------------------------------- #
def test_before_any_comparison_the_route_is_available_with_no_view(box) -> None:
    response = box["client"].get("/api/investigator-logs/comparison")
    assert response.status_code == 200, response.text
    assert response.json() == {"available": True, "reason": None, "view": None}


def test_start_writes_the_audit_row_first_then_the_trial_and_the_view_reads_not_enough_evidence(box) -> None:
    client, state = box["client"], box["state"]
    response = client.post("/api/investigator-logs/comparison/start",
                           json={"target_pairs": 60, "min_days": 7, "max_cases_per_day": 5})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["available"] is True and body["view"]["runbook_id"] == INVESTIGATOR_MODE_TRIAL_ID
    trial = body["view"]["trial"]
    assert trial["subject"] == "investigator_mode" and trial["version"] == 2 and trial["phase"] == "collecting"
    assert trial["settings"]["target_pairs"] == 60 and trial["settings"]["min_days"] == 7
    assert trial["settings"]["max_cases_per_day"] == 5 and trial["settings"]["sample_rate"] is None
    assert trial["settings"]["lookup_dry_run"] is False
    # T4: below the target the reading is "Not enough evidence yet".
    assert body["view"]["reading"]["reading"] == "not_enough_evidence"
    (row,) = _rows(state, "investigator_logs.comparison_started")
    assert row["outcome"] == "success" and row["actor_type"] == "human"
    assert row["target"]["type"] == "setting" and row["target"]["id"] == "investigator_logs"
    assert row["tool_input"]["trial_id"] == trial["trial_id"]
    # A second start is refused while one runs, with no second row.
    again = client.post("/api/investigator-logs/comparison/start", json={})
    assert again.status_code == 409 and again.json()["detail"]["code"] == "investigator_logs_comparison_running"
    assert len(_rows(state, "investigator_logs.comparison_started")) == 1
    read = client.get("/api/investigator-logs/comparison")
    assert read.status_code == 200 and read.json()["view"]["trial"]["trial_id"] == trial["trial_id"]


def test_stop_writes_the_audit_row_then_ends_the_comparison(box) -> None:
    client, state = box["client"], box["state"]
    assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 200
    response = client.post("/api/investigator-logs/comparison/stop", json={"note": "Enough for now."})
    assert response.status_code == 200, response.text
    trial = response.json()["view"]["trial"]
    assert trial["phase"] == "ended" and trial["end_reason"] == "stopped" and trial["end_note"] == "Enough for now."
    (row,) = _rows(state, "investigator_logs.comparison_stopped")
    assert row["outcome"] == "success" and row["tool_input"]["note"] == "Enough for now."
    assert row["target"]["id"] == "investigator_logs"
    again = client.post("/api/investigator-logs/comparison/stop", json={})
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "investigator_logs_comparison_not_running"
    # A new comparison may start after the last one ended.
    assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 200


@pytest.mark.parametrize("body, field", [
    ({"target_pairs": 10}, "target_pairs"), ({"target_pairs": 2001}, "target_pairs"),
    ({"min_days": 0}, "min_days"), ({"min_days": 91}, "min_days"),
    ({"max_cases_per_day": 0}, "max_cases_per_day"), ({"max_cases_per_day": 1001}, "max_cases_per_day"),
    ({"surprise": 1}, "surprise"),
])
def test_an_out_of_range_number_is_refused_with_the_field_named(box, body, field) -> None:
    client, state = box["client"], box["state"]
    response = client.post("/api/investigator-logs/comparison/start", json=body)
    assert response.status_code == 422
    assert any(field in [str(p) for p in err["loc"]] for err in response.json()["detail"])
    assert not _rows(state, "investigator_logs.comparison_started")


def test_trials_off_and_reading_all_sources_refuse_and_read_unavailable(box) -> None:
    client, state = box["client"], box["state"]

    async def trials(enabled: bool) -> None:
        prefs = state.prefs
        runbooks = prefs.runbooks.model_copy(update={"trial": prefs.runbooks.trial.model_copy(update={"enabled": enabled})})
        await state.update_prefs(prefs.model_copy(update={"runbooks": runbooks}))

    async def mode(value: str) -> None:
        await _set_prefs(state, investigator_logs={"mode": value})

    _call(client, trials, False)
    off = client.post("/api/investigator-logs/comparison/start", json={})
    assert off.status_code == 409 and off.json()["detail"]["code"] == "investigator_logs_trials_off"
    assert client.get("/api/investigator-logs/comparison").json() == {
        "available": False, "reason": "trials_off", "view": None}
    _call(client, trials, True)
    _call(client, mode, "v2")
    v2 = client.post("/api/investigator-logs/comparison/start", json={})
    assert v2.status_code == 409 and v2.json()["detail"]["code"] == "investigator_logs_mode_is_v2"
    assert client.get("/api/investigator-logs/comparison").json() == {
        "available": False, "reason": "mode_is_v2", "view": None}
    assert not _rows(state, "investigator_logs.comparison_started")


def test_switching_to_v2_ends_a_running_comparison_on_read(box) -> None:
    client, state = box["client"], box["state"]
    assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 200

    async def mode() -> None:
        await _set_prefs(state, investigator_logs={"mode": "v2"})

    _call(client, mode)
    read = client.get("/api/investigator-logs/comparison").json()
    # A comparison ran, so the view stays readable; it ended mode_changed. A new one cannot
    # start while investigations read all sources, so the answer says so and the Console offers
    # no Start the start route would refuse (review LOGS2-R4).
    assert read["available"] is False and read["reason"] == "mode_is_v2"
    assert read["view"]["trial"]["phase"] == "ended" and read["view"]["trial"]["end_reason"] == "mode_changed"
    refused = client.post("/api/investigator-logs/comparison/start", json={})
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "investigator_logs_mode_is_v2"


def test_demo_mode_reads_unavailable_and_refuses_writes(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    monkeypatch.setattr(type(state), "demo_active", property(lambda self: True))
    assert client.get("/api/investigator-logs/comparison").json() == {
        "available": False, "reason": "demo", "view": None}
    for path in ("/api/investigator-logs/comparison/start", "/api/investigator-logs/comparison/stop"):
        response = client.post(path, json={})
        assert response.status_code == 409 and response.json()["detail"]["code"] == "investigator_logs_demo_readonly"


def test_row_level_scope_answers_409(box, monkeypatch) -> None:
    from app.api import routes_investigator_logs as R

    client = box["client"]
    monkeypatch.setattr(R, "_scoped", lambda state, request: True)
    for method, path in (("get", "/api/investigator-logs/comparison"),
                         ("post", "/api/investigator-logs/comparison/start"),
                         ("post", "/api/investigator-logs/comparison/stop")):
        response = getattr(client, method)(path, **({"json": {}} if method == "post" else {}))
        assert response.status_code == 409, path
        assert response.json()["detail"]["code"] == "investigator_logs_scope_unsupported"


def test_an_unreadable_store_answers_503(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]

    async def broken(_runbook_id: str) -> Any:
        from app.stores.runbook_trials import RunbookTrialsUnavailable

        raise RunbookTrialsUnavailable("down")

    monkeypatch.setattr(state.real_runbook_trials, "load_trial_doc", broken)
    for method, path in (("get", "/api/investigator-logs/comparison"),
                         ("post", "/api/investigator-logs/comparison/start"),
                         ("post", "/api/investigator-logs/comparison/stop")):
        response = getattr(client, method)(path, **({"json": {}} if method == "post" else {}))
        assert response.status_code == 503, path
        assert response.json()["detail"]["code"] == "investigator_logs_comparison_unavailable"


# --------------------------------------------------------------------------- #
# Runbook views never show it; max_active_trials never counts it (SPEC 4.13)
# --------------------------------------------------------------------------- #
def test_runbook_listings_never_show_the_comparison_and_never_count_it(box) -> None:
    client, state = box["client"], box["state"]

    async def one_trial() -> None:
        prefs = state.prefs
        runbooks = prefs.runbooks.model_copy(update={
            "trial": prefs.runbooks.trial.model_copy(update={"max_active_trials": 1})})
        await state.update_prefs(prefs.model_copy(update={"runbooks": runbooks}))

    _call(client, one_trial)
    assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 200
    # A runbook trial still starts at max_active_trials 1: the comparison is not counted.
    _in_review(client, "acme-trial")
    started = _start(client, "acme-trial")
    assert started.status_code == 200, started.text
    overview = client.get("/api/runbook-trials").json()
    assert [t["runbook_id"] for t in overview["trials"]] == ["acme-trial"] and overview["running"] == 1
    listing = client.get("/api/runbooks").json()
    assert INVESTIGATOR_MODE_TRIAL_ID not in str(listing)
    # The runbook routes refuse the reserved id.
    for method, path in (("get", f"/api/runbooks/{INVESTIGATOR_MODE_TRIAL_ID}/trial"),
                         ("get", f"/api/runbooks/{INVESTIGATOR_MODE_TRIAL_ID}/trial/telemetry"),
                         ("post", f"/api/runbooks/{INVESTIGATOR_MODE_TRIAL_ID}/trial/stop")):
        response = getattr(client, method)(path, **({"json": {"reason": "x"}} if method == "post" else {}))
        assert response.status_code == 404, (path, response.text)
    # The comparison is still running.
    assert client.get("/api/investigator-logs/comparison").json()["view"]["trial"]["phase"] == "collecting"


def test_the_cases_reset_clears_the_comparison(box) -> None:
    client, state = box["client"], box["state"]
    assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 200
    from app.engine.reset import _clear_runbook_trials

    _call(client, _clear_runbook_trials, state)

    async def current() -> Any:
        return await state.real_runbook_trials.load_trial_doc(INVESTIGATOR_MODE_TRIAL_ID)

    doc = _call(client, current)
    assert doc.current is None and doc.history == []


# --------------------------------------------------------------------------- #
# Permissions
# --------------------------------------------------------------------------- #
def test_the_routes_need_their_grants() -> None:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True)) as client:
        holder["client"] = client
        add_user(client, "tier1", "analyst_tier1")
        login(client, "tier1", "user-pass-12345")
        # Analysts read settings and cases, so they read the comparison, and never start it.
        assert client.get("/api/investigator-logs/comparison").status_code == 200
        assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 403
        assert client.post("/api/investigator-logs/comparison/stop", json={}).status_code == 403
        login(client, *ADMIN)
        assert client.post("/api/investigator-logs/comparison/start", json={}).status_code == 200


def test_the_route_grants_are_declared() -> None:
    from tests.test_docs_round16_helpcenter import _route_grants

    assert _route_grants(logs_router, "/api/investigator-logs/comparison") == ["settings:read", "cases:read"]
    assert _route_grants(logs_router, "/api/investigator-logs/comparison/start") == ["settings:manage"]
    assert _route_grants(logs_router, "/api/investigator-logs/comparison/stop") == ["settings:manage"]


def test_the_comparison_constants() -> None:
    assert MT.MODE_TRIAL_ID == "@investigator-logs" and MT.SETTINGS_URL.endswith("&a=advanced-investigator-logs")

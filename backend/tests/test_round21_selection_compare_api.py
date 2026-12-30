"""R21-RBS part 2: the Compare routes (SPEC 5.3) and the method on the match preview.

* ``GET /api/cases/{id}/runbooks/selection``: each method's pick on one case after its verdict,
  the honesty line for a case with no recorded facts, which methods a person may choose;
* ``POST /api/runbook-selection/compare``: every method over the recent cases before their
  verdict, Event activity left out, a draft checked as a settings write is, the 30 s cache, the
  shared work slot (``429 runbook_compare_busy``), the AI estimate only with ``cost:view``, and
  the Demo note;
* ``GET /api/runbook-selection/trials-affected``: the running runbook trials a change would end,
  hidden ones counted, nothing in Demo Mode;
* ``POST /api/runbooks/match-preview`` with ``method``: the preview by method, its close calls,
  and ``429 runbook_preview_busy``.

No model call, no write, no audit row (#2 is untouched: these are reads).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes_runbook_selection as S
from app.config import RUNBOOK_SELECTION_AVAILABLE_MODES
from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import runbook_select as RS
from app.models import Case, CaseSelectionFacts, Entity
from app.utils import now_utc

from tests.test_round21_start_runbook_trials import (  # noqa: F401 (fixtures)
    ADMIN,
    _never_published_in_trial,
    _no_lookups,
    login,
)
from tests.test_round21_selection_contract import scored_available  # noqa: F401 (fixture)
from tests.test_runbook_library_api import add_user, auth_secrets, make_app


def _app(holder: dict[str, Any], **kwargs: Any):
    from app.api.routes_runbook_trials import router as trials_router

    api = make_app(holder, **kwargs)
    deps = []
    if kwargs.get("auth"):
        from fastapi import Depends

        from app.api.deps import require_auth

        deps = [Depends(require_auth)]
    api.include_router(S.router, dependencies=deps)
    api.include_router(trials_router, dependencies=deps)
    return api


@pytest.fixture(autouse=True)
def _fresh_cache() -> Any:
    S.clear_compare_cache()
    yield
    S.clear_compare_cache()


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


#: Grants this file takes away: a Tier 1 analyst cannot read runbooks; an auditor cannot see
#: costs.
DENIES = {"analyst_tier1": {"runbooks": ["read"]}, "auditor": {"cost": ["view"]}}


@pytest.fixture
def rbac_box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True, rbac={"denies": DENIES})) as client:
        holder["client"] = client
        add_user(client, "tier1", "analyst_tier1")
        add_user(client, "watcher", "auditor")
        add_user(client, "manager", "soc_manager")
        login(client, *ADMIN)
        yield holder


def _case(case_id: str, *, rule: str = "sshd", facts: CaseSelectionFacts | None = None, **kw: Any) -> Case:
    base: dict[str, Any] = dict(
        case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.INVESTIGATE,
        rule_ids=[rule], entity=Entity(type=EntityType.IP, value="203.0.113.7"), status=CaseStatus.NEEDS_HUMAN,
        case_number=f"CASE-{case_id[-3:]}", title=f"Case {case_id}",
        created_at=(now_utc() - timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
        selection_facts=facts,
    )
    base.update(kw)
    return Case(**base)


def _facts(**kw: Any) -> CaseSelectionFacts:
    return CaseSelectionFacts(recorded_at="2026-12-23T00:00:00Z", **kw)


def _save(holder: dict[str, Any], *cases: Case) -> None:
    for case in cases:
        holder["client"].portal.call(holder["state"].cases.save, case)


# --------------------------------------------------------------------------- #
# One case
# --------------------------------------------------------------------------- #
def _code(response: Any) -> str:
    return str((response.json().get("detail") or {}).get("code", ""))


def test_case_route_grants_and_picks(box, rbac_box) -> None:
    client = box["client"]
    _save(box, _case("case-001", facts=_facts(rule_names=["SSH brute force"])))
    body = client.get("/api/cases/case-001/runbooks/selection").json()
    assert body["in_force"] == "rules" and body["facts_recorded"] is True and body["note"] is None
    assert body["available_methods"] == list(RUNBOOK_SELECTION_AVAILABLE_MODES)
    picks = {p["method"]: p for p in body["picks"]}
    assert list(picks) == ["rules", "scored", "similar", "ai_shortlist"]
    assert picks["rules"]["runbook_id"] == "brute-force-password-spray"
    assert picks["scored"]["runbook_id"] == "brute-force-password-spray"
    assert picks["scored"]["posture"] == "guides_agent" and picks["scored"]["record"]["method"] == "scored"
    # Each method's flag is the release's (SIGNOFF W6 and I104: Rules, Weighted score and AI
    # picks); Compare still shows Similar description's pick.
    assert {m: p["available"] for m, p in picks.items()} == {
        m: m in RUNBOOK_SELECTION_AVAILABLE_MODES for m in picks}
    assert all(p["needs_ai"] is False for m, p in picks.items() if m != "ai_shortlist")
    # runbooks:read and cases:read: a Tier 1 analyst without runbooks:read is refused.
    rbac = rbac_box["client"]
    _save(rbac_box, _case("case-001", facts=_facts()))
    login(rbac, "tier1", "user-pass-12345")
    assert rbac.get("/api/cases/case-001/runbooks/selection").status_code == 403
    login(rbac, "watcher", "user-pass-12345")
    assert rbac.get("/api/cases/case-001/runbooks/selection").status_code == 200


def test_case_route_honesty_line(box) -> None:
    client = box["client"]
    _save(box, _case("case-002"))
    body = client.get("/api/cases/case-002/runbooks/selection").json()
    assert body["facts_recorded"] is False and body["note"] == S.CASE_HONESTY_LINE
    assert client.get("/api/cases/nope/runbooks/selection").status_code == 404


def _runbooks_off(holder: dict[str, Any]) -> None:
    state = holder["state"]
    holder["client"].portal.call(state.update_prefs, state.prefs.model_copy(update={
        "runbooks": state.prefs.runbooks.model_copy(update={"enabled": False})}))


def test_compare_runbooks_off_409(box) -> None:
    client = box["client"]
    _save(box, _case("case-003"))
    _runbooks_off(box)
    response = client.get("/api/cases/case-003/runbooks/selection")
    assert response.status_code == 409 and _code(response) == "runbook_state"
    response = client.post("/api/runbook-selection/compare", json={})
    assert response.status_code == 409 and _code(response) == "runbook_state"


# --------------------------------------------------------------------------- #
# Compare
# --------------------------------------------------------------------------- #
def test_compare_facts_missing_count(box) -> None:
    client = box["client"]
    _save(box,
          _case("case-011", facts=_facts()),
          _case("case-012", rule="identity_signin", facts=_facts(source_techniques=["T1078.004"]),
                entity=Entity(type=EntityType.USER, value="amy")),
          _case("case-013", rule="no_such_rule"))
    body = client.post("/api/runbook-selection/compare", json={}).json()
    assert body["considered"] == 3 and body["in_force"] == "rules" and body["window_label"] == "Last 30 days"
    methods = {m["method"]: m for m in body["methods"]}
    assert list(methods) == ["rules", "scored", "similar", "ai_shortlist"]
    assert methods["similar"]["available"] is False
    for row in methods.values():
        assert row["guides"] + row["people_only"] + row["fallback_or_none"] == 3
    assert methods["rules"]["same_as_in_force"] == 3
    assert isinstance(methods["ai_shortlist"]["close_calls"], int)
    assert body["facts_missing"] == 1 and "1 of 3 cases were created before" in body["note"]
    assert body["differences"] and all(set(d["picks"]) == set(methods) for d in body["differences"])


def test_compare_leaves_event_activity_out(box) -> None:
    client = box["client"]
    activity = _case("case-022", facts=_facts(), origin_role="event", status=CaseStatus.OPEN,
                     awaiting_reason="No signal sent this cluster to an investigation.")
    from app.engine.events_routing import is_event_activity

    assert is_event_activity(activity)
    _save(box, _case("case-021", facts=_facts()), activity)
    assert client.post("/api/runbook-selection/compare", json={}).json()["considered"] == 1


@pytest.mark.usefixtures("scored_available")
def test_compare_draft_settings_422(box) -> None:
    client = box["client"]
    _save(box, _case("case-031", facts=_facts()))
    body = client.post("/api/runbook-selection/compare", json={
        "settings": {"runbooks": {"selection": {"mode": "scored"}}}}).json()
    assert body["in_force"] == "scored"
    bad = client.post("/api/runbook-selection/compare", json={
        "settings": {"runbooks": {"selection": {"min_score": 0.95}}}})
    assert bad.status_code == 422
    assert "min_score must be a number from 0.2 to 0.9" in str(bad.json()["detail"])
    # The draft is never saved.
    assert box["state"].prefs.runbooks.selection.mode == "rules"


def test_compare_cache(box, monkeypatch: pytest.MonkeyPatch) -> None:
    client = box["client"]
    _save(box, _case("case-041", facts=_facts()))
    calls: list[int] = []
    real = S.compare_cases

    def counted(*args: Any, **kwargs: Any) -> Any:
        calls.append(1)
        return real(*args, **kwargs)

    monkeypatch.setattr(S, "compare_cases", counted)
    first = client.post("/api/runbook-selection/compare", json={}).json()
    second = client.post("/api/runbook-selection/compare", json={}).json()
    assert first == second and len(calls) == 1
    # Another body is another entry.
    client.post("/api/runbook-selection/compare", json={"settings": {"selection": {"min_score": 0.6}}})
    assert len(calls) == 2


def test_compare_busy_429(box, monkeypatch: pytest.MonkeyPatch) -> None:
    client = box["client"]
    monkeypatch.setitem(RS._WORK_SLOTS, "busy", RS.SELECTION_WORK_SLOTS)  # noqa: SLF001
    response = client.post("/api/runbook-selection/compare", json={})
    assert response.status_code == 429 and _code(response) == "runbook_compare_busy"


def test_compare_off_event_loop(box, monkeypatch: pytest.MonkeyPatch) -> None:
    """The fold runs in a worker thread (RBS-D21), never on the loop."""
    import threading

    client = box["client"]
    _save(box, _case("case-045", facts=_facts()))
    threads: list[str] = []
    real = S.compare_cases

    def where(*args: Any, **kwargs: Any) -> Any:
        threads.append(threading.current_thread().name)
        return real(*args, **kwargs)

    monkeypatch.setattr(S, "compare_cases", where)
    loop_thread: list[str] = []

    async def probe() -> None:
        loop_thread.append(threading.current_thread().name)

    client.portal.call(probe)
    assert client.post("/api/runbook-selection/compare", json={}).status_code == 200
    assert threads and threads[0] != loop_thread[0]


def test_compare_cost_needs_cost_view(rbac_box) -> None:
    client = rbac_box["client"]
    _save(rbac_box, _case("case-051", facts=_facts()))
    login(client, "manager", "user-pass-12345")
    shown = {m["method"]: m for m in client.post("/api/runbook-selection/compare", json={}).json()["methods"]}
    assert shown["ai_shortlist"]["estimated_cost_usd"] is not None
    login(client, "watcher", "user-pass-12345")
    hidden = {m["method"]: m for m in client.post("/api/runbook-selection/compare", json={}).json()["methods"]}
    assert hidden["ai_shortlist"]["estimated_cost_usd"] is None
    # The figures themselves need no cost grant.
    assert hidden["ai_shortlist"]["close_calls"] == shown["ai_shortlist"]["close_calls"]


@pytest.mark.asyncio
async def test_compare_estimate_uses_rule_model(app_state, monkeypatch: pytest.MonkeyPatch) -> None:
    """The estimate prices each close call on the model its rule routes to (router role)."""
    from app.config import ModelConfig
    from app.engine import runbook_runs as runs_engine

    prefs = app_state.prefs.model_copy(update={"rule_model_override": {
        "pinned_rule": ModelConfig(provider="openai", model="gpt-4o-mini")}})
    seen: list[str] = []

    async def fake(_gateway: Any, model: str, prompt: int, completion: int, *, demo: bool) -> float:
        seen.append(model)
        assert (prompt, completion) == (S.AI_ESTIMATE_PROMPT_TOKENS, S.AI_ESTIMATE_COMPLETION_TOKENS)
        return 0.001

    monkeypatch.setattr(runs_engine, "_estimate_cost", fake)
    total = await S._ai_estimate(app_state, prefs, ["pinned_rule", "other_rule"], demo=False)  # noqa: SLF001
    assert seen[0] == "gpt-4o-mini" and seen[1] == prefs.model_for("router").model
    assert total == 0.002


def test_compare_demo_note_and_plain_catalogue(box) -> None:
    client, state = box["client"], box["state"]
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=0))
    try:
        body = client.post("/api/runbook-selection/compare", json={}).json()
        assert body["note"].startswith(S.DEMO_NOTE)
        ai = next(m for m in body["methods"] if m["method"] == "ai_shortlist")
        assert ai["estimate_simulated"] is True
    finally:
        client.portal.call(state.disable_demo)
    # The built-ins as they ship: no Demo rule mapping in the compared catalogue.
    from app.engine.runbook_model import load_builtin_runbooks

    shipped = {b.id: list(b.definition.applies_when.rule_ids) for b in load_builtin_runbooks()}

    class _Loaded:
        operator: tuple = ()
        replaced: frozenset = frozenset()

    entries = S._demo_catalogue(_Loaded())  # noqa: SLF001
    assert {e.id: list(e.definition.applies_when.rule_ids) for e in entries} == shipped


def test_compare_grants_and_scope_409(box, rbac_box, monkeypatch: pytest.MonkeyPatch) -> None:
    rbac = rbac_box["client"]
    login(rbac, "tier1", "user-pass-12345")
    assert rbac.post("/api/runbook-selection/compare", json={}).status_code == 403
    from app.api import routes_runbooks

    monkeypatch.setattr(routes_runbooks, "_object_scoped", lambda _state, _request: True)
    response = box["client"].post("/api/runbook-selection/compare", json={})
    assert response.status_code == 409 and _code(response) == "runbook_scope_unsupported"


# --------------------------------------------------------------------------- #
# Trials a change would end
# --------------------------------------------------------------------------- #
def test_trials_affected_lists_running_trials(box) -> None:
    client, state = box["client"], box["state"]
    assert client.get("/api/runbook-selection/trials-affected").json()["total"] == 0
    _never_published_in_trial(client)
    body = client.get("/api/runbook-selection/trials-affected").json()
    assert body["total"] == 1 and body["hidden"] == 0
    assert body["trials"] == [{"runbook_id": "acme-new", "title": "Acme new triage", "version": 1}]
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=0))
    try:
        demo = client.get("/api/runbook-selection/trials-affected").json()
        assert demo["demo"] is True and demo["total"] == 0 and demo["trials"] == []
    finally:
        client.portal.call(state.disable_demo)


@pytest.mark.usefixtures("scored_available")
def test_trials_affected_to_leaves_out_trials_of_that_method(box) -> None:
    """The save ends only the trials recorded under another method, so the confirm's list and
    total leave out a trial recorded under the method chosen (review RBS-A7)."""
    client = box["client"]
    _never_published_in_trial(client)
    url = "/api/runbook-selection/trials-affected"
    assert client.get(url).json()["total"] == 1
    assert client.get(url, params={"to": "scored"}).json()["total"] == 1
    same = client.get(url, params={"to": "rules"}).json()
    assert same["total"] == 0 and same["trials"] == [] and same["hidden"] == 0
    refused = client.get(url, params={"to": "similar"})
    assert refused.status_code == 422
    assert refused.json()["detail"]["code"] == "runbook_selection_method_unavailable"


def test_trials_affected_counts_hidden(rbac_box) -> None:
    """An auditor reads runbooks but cannot open a runbook with no published version in
    trial: counted in ``hidden``, never listed."""
    client = rbac_box["client"]
    _never_published_in_trial(client)
    login(client, "watcher", "user-pass-12345")
    body = client.get("/api/runbook-selection/trials-affected").json()
    assert body["total"] == 1 and body["hidden"] == 1 and body["trials"] == []

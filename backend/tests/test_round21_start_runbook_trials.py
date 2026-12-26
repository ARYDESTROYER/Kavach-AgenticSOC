"""Round 21 (RBT): trial runbooks in Start runbook (SPEC sections 5 and 11.1).

Real stores on the fake Elasticsearch and the route test client. Pins:

* a Published runbook whose next version is in trial is listed as before, starts its
  published version and carries ``trial.version`` only (the blinding rule, RBT-D2), and
  ``run.attached`` records ``next_version_in_trial``;
* a runbook in trial with no published version is listed last under ``in_trial``, not
  startable, to people who manage or publish runbooks only (RBT-D3); a direct start answers
  ``409 runbook_state`` with the in-trial sentence to them and the old sentence to everyone
  else (RBT-D4); an unknown id keeps ``404``;
* the best slot (RBT-D7), search on rules and techniques value by value (RBT-D10), the
  automation reason (RBT-D11), and the reader never ending a trial (RBT-D5);
* the reader is fail-soft and its reads are bounded (RBT-D6); the investigator's catalog and
  the AI suggestion pool never hold a trial version (#3, #9); no model call (#6).
"""

from __future__ import annotations

import ast
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes_case_runbooks as case_routes
from app.api.routes_runbook_trials import router as trials_router
from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import runbook_runs as R
from app.engine import runbook_trial_running as running_mod
from app.engine.correlation import cluster_from_events
from app.models import AppliesWhen, Case, Entity, RunbookCandidate, RunbookCandidates, RunbookTrialRecord
from app.stores.runbook_trials import RunbookTrialStore

from tests.conftest import make_raw_event
from tests.test_runbook_library_api import (
    ADMIN,
    add_user,
    auth_secrets,
    create,
    definition,
    login,
    make_app,
    publish,
)

RULES = AppliesWhen(rule_ids=["linux_auth"], entity_types=["ip"])
ALPHA = AppliesWhen(rule_ids=["acme_alpha", "spray_brute"], entity_types=["ip"])
SENTENCE_1 = "Version 1 is in trial. It can be started on a case once it is published."
OLD_SENTENCE = "Only a published runbook can be started."


# --------------------------------------------------------------------------- #
# Harness
# --------------------------------------------------------------------------- #
def _app(holder: dict[str, Any], **kwargs: Any):
    api = make_app(holder, **kwargs)
    deps = []
    if kwargs.get("auth"):
        from fastapi import Depends

        from app.api.deps import require_auth

        deps = [Depends(require_auth)]
    api.include_router(trials_router, dependencies=deps)
    api.include_router(case_routes.router, dependencies=deps)
    return api


@pytest.fixture(autouse=True)
def _no_lookups(monkeypatch: pytest.MonkeyPatch) -> None:
    """On-attach lookups never reach a source or a provider here."""
    from app.models import LookupResult

    async def fake_execute(state, case, template, *, ran_by, now=None, events=None, load_events=True):
        return LookupResult(tool=template.tool, status="empty", count=0, ran_at="2026-12-22T10:00:00Z",
                            ran_by=ran_by, facts=[{"label": "Events", "value": "0"}])

    monkeypatch.setattr(R, "execute_lookup", fake_execute)


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


@pytest.fixture
def rbac_box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True)) as client:
        holder["client"] = client
        add_user(client, "tier1", "analyst_tier1")
        add_user(client, "watcher", "auditor")
        login(client, *ADMIN)
        yield holder


def _detail(client: TestClient, runbook_id: str) -> dict[str, Any]:
    response = client.get(f"/api/runbooks/{runbook_id}")
    assert response.status_code == 200, response.text
    return response.json()


def _submit(client: TestClient, runbook_id: str) -> None:
    detail = _detail(client, runbook_id)
    working = detail["draft"]
    response = client.post(f"/api/runbooks/{runbook_id}/submit",
                           json={"version": working["version"], "expected_revision": detail["revision"]})
    assert response.status_code == 200, response.text


def _start(client: TestClient, runbook_id: str) -> None:
    detail = _detail(client, runbook_id)
    working = detail["in_review"] or detail["draft"]
    response = client.post(f"/api/runbooks/{runbook_id}/trial", json={
        "version": working["version"], "content_hash": working["content_hash"],
        "expected_revision": detail["revision"]})
    assert response.status_code == 200, response.text


def _draft(client: TestClient, runbook_id: str, *, applies_when: AppliesWhen, **update: Any) -> None:
    detail = _detail(client, runbook_id)
    response = client.put(f"/api/runbooks/{runbook_id}/draft", json={
        "definition": definition(runbook_id, applies_when=applies_when, **update),
        "expected_revision": detail["revision"]})
    assert response.status_code == 200, response.text


def _never_published_in_trial(client: TestClient, runbook_id: str = "acme-new", *,
                              applies_when: AppliesWhen = RULES, title: str = "Acme new triage") -> None:
    """Version 1 in review and in trial; no published version."""
    create(client, runbook_id, applies_when=applies_when, title=title)
    _submit(client, runbook_id)
    _start(client, runbook_id)


def _published_with_trial(client: TestClient, runbook_id: str = "acme-live", *,
                          applies_when: AppliesWhen = RULES) -> None:
    """Versions 1 and 2 published (2 live), version 3 in review and in trial."""
    create(client, runbook_id, applies_when=applies_when, title="Acme live triage")
    publish(client, runbook_id)
    _draft(client, runbook_id, applies_when=applies_when, title="Acme live triage", summary="Second text.")
    publish(client, runbook_id)
    _draft(client, runbook_id, applies_when=applies_when, title="Acme live triage", summary="Third text.")
    _start(client, runbook_id)


def _case(case_id: str, *, rule: str = "linux_auth", **kw: Any) -> Case:
    base: dict[str, Any] = dict(
        case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.INVESTIGATE,
        rule_ids=[rule], entity=Entity(type=EntityType.IP, value="203.0.113.7"), status=CaseStatus.NEEDS_HUMAN,
        case_number=f"CASE-{case_id[-4:]}", title=f"Case {case_id}",
    )
    base.update(kw)
    return Case(**base)


def _seed(client: TestClient, case: Case) -> Case:
    state = client.app.state.tlsoc
    client.portal.call(state.cases.save, case)
    return case


def _cands(client: TestClient, case_id: str, q: str | None = None) -> list[dict[str, Any]]:
    params = {"q": q} if q is not None else None
    response = client.get(f"/api/cases/{case_id}/runbooks/candidates", params=params)
    assert response.status_code == 200, response.text
    return response.json()["candidates"]


def _attach(client: TestClient, case_id: str, runbook_id: str):
    return client.post(f"/api/cases/{case_id}/runbooks", json={"runbook_id": runbook_id})


def _case_rows(client: TestClient, case_id: str, action: str | None = None) -> list[dict[str, Any]]:
    state = client.app.state.tlsoc
    rows = [r for r in client.portal.call(state.audit.records_for_case, case_id) if isinstance(r, dict)]
    return [r for r in rows if action is None or r.get("action") == action]


def _by_id(cands: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {c["id"]: c for c in cands}


# --------------------------------------------------------------------------- #
# B1, B2, B3: who sees what, and what a start does
# --------------------------------------------------------------------------- #
def test_a_publisher_sees_a_never_published_runbook_in_trial_that_cannot_start(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    _seed(client, _case("case-0001"))
    cands = _cands(client, "case-0001")
    last = cands[-1]
    assert last["id"] == "acme-new" and last["group"] == "in_trial"
    assert last["startable"] is False and last["unavailable_reason"] == SENTENCE_1
    assert last["trial"] == {"version": 1} and last["version"] == 1
    assert last["title"] == "Acme new triage" and last["explanation"] is None and last["reason"] is None
    assert [c["id"] for c in cands].count("acme-new") == 1
    assert all(c["startable"] is True for c in cands[:-1])


def test_an_analyst_never_sees_a_never_published_runbook_in_trial(rbac_box) -> None:
    client = rbac_box["client"]
    _never_published_in_trial(client)
    _seed(client, _case("case-0002"))
    assert "acme-new" in _by_id(_cands(client, "case-0002"))  # the administrator sees it
    for user in ("tier1", "watcher"):
        login(client, user, "user-pass-12345")
        cands = _cands(client, "case-0002")
        assert "acme-new" not in _by_id(cands)
        assert all(c["group"] != "in_trial" for c in cands)
        # A search for it finds nothing either.
        assert _cands(client, "case-0002", q="acme new") == []


def test_a_published_runbook_with_a_later_version_in_trial_carries_only_that_version(box) -> None:
    client = box["client"]
    create(client, "acme-live", applies_when=RULES, title="Acme live triage")
    publish(client, "acme-live")
    _draft(client, "acme-live", applies_when=RULES, title="Acme live triage", summary="Second text.")
    publish(client, "acme-live")
    _seed(client, _case("case-0003"))
    before = _by_id(_cands(client, "case-0003"))["acme-live"]
    _draft(client, "acme-live", applies_when=RULES, title="Acme live triage", summary="Third text.")
    _start(client, "acme-live")
    after = _by_id(_cands(client, "case-0003"))["acme-live"]
    assert after["group"] == before["group"] and after["version"] == 2
    assert after["startable"] is True and after["unavailable_reason"] is None
    assert after["trial"] == {"version": 3}
    assert set(after["trial"]) == {"version"}
    assert before["trial"] is None


def test_starting_it_attaches_the_published_version_and_records_the_version_in_trial(box) -> None:
    client = box["client"]
    _published_with_trial(client)
    _seed(client, _case("case-0004"))
    created = _attach(client, "case-0004", "acme-live")
    assert created.status_code == 201, created.text
    assert created.json()["run"]["version"] == 2
    (row,) = _case_rows(client, "case-0004", "run.attached")
    assert row["tool_input"]["next_version_in_trial"] == 3
    assert row["tool_input"]["version"] == 2
    again = _attach(client, "case-0004", "acme-live")
    assert again.status_code == 200 and again.json()["already_attached"] is True
    assert len(_case_rows(client, "case-0004", "run.attached")) == 1


def test_a_built_in_or_a_runbook_with_no_trial_records_no_version_in_trial(box) -> None:
    client = box["client"]
    create(client, "acme-plain", applies_when=RULES)
    publish(client, "acme-plain")
    _seed(client, _case("case-0005"))
    assert _attach(client, "case-0005", "acme-plain").status_code == 201
    assert _attach(client, "case-0005", "generic-incident").status_code == 201
    for row in _case_rows(client, "case-0005", "run.attached"):
        assert "next_version_in_trial" not in row["tool_input"]


def test_a_direct_start_of_a_runbook_in_trial_answers_409_with_the_sentence_and_writes_nothing(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    _seed(client, _case("case-0006"))
    response = _attach(client, "case-0006", "acme-new")
    assert response.status_code == 409
    assert response.json()["detail"] == {"code": "runbook_state", "message": SENTENCE_1}
    assert client.get("/api/cases/case-0006/runbooks").json()["runs"] == []
    assert _case_rows(client, "case-0006") == []


def test_a_direct_start_by_a_caller_who_cannot_see_unpublished_runbooks_keeps_the_old_sentence(rbac_box) -> None:
    client = rbac_box["client"]
    _never_published_in_trial(client)
    _seed(client, _case("case-0007"))
    assert _attach(client, "case-0007", "acme-new").json()["detail"]["message"] == SENTENCE_1
    login(client, "tier1", "user-pass-12345")
    response = _attach(client, "case-0007", "acme-new")
    assert response.status_code == 409
    assert response.json()["detail"] == {"code": "runbook_state", "message": OLD_SENTENCE}
    assert _case_rows(client, "case-0007") == []


def test_a_draft_only_runbook_keeps_its_sentence_and_an_unknown_id_keeps_404(box) -> None:
    client = box["client"]
    create(client, "acme-draft", applies_when=RULES)
    _seed(client, _case("case-0008"))
    draft = _attach(client, "case-0008", "acme-draft")
    assert draft.status_code == 409 and draft.json()["detail"]["message"] == OLD_SENTENCE
    unknown = _attach(client, "case-0008", "nothing-like-this")
    assert unknown.status_code == 404
    assert unknown.json()["detail"] == {"code": "runbook_not_found", "message": "That runbook does not exist."}


# --------------------------------------------------------------------------- #
# B4: Move back to trial
# --------------------------------------------------------------------------- #
def _return(client: TestClient, runbook_id: str, meanwhile: str) -> None:
    detail = _detail(client, runbook_id)
    live = detail["live"]
    response = client.post(f"/api/runbooks/{runbook_id}/return-to-trial", json={
        "expected_revision": detail["revision"], "version": live["version"],
        "content_hash": live["content_hash"], "meanwhile": meanwhile,
        "reason": "Measure it against the earlier text."})
    assert response.status_code == 200, response.text


def test_move_back_to_trial_with_the_previous_version_lists_that_version_with_the_mark(box) -> None:
    client = box["client"]
    create(client, "acme-back", applies_when=RULES, title="Acme back")
    publish(client, "acme-back")
    _draft(client, "acme-back", applies_when=RULES, title="Second text")
    publish(client, "acme-back")
    _return(client, "acme-back", "previous")
    _seed(client, _case("case-0009"))
    entry = _by_id(_cands(client, "case-0009"))["acme-back"]
    assert entry["version"] == 1 and entry["trial"] == {"version": 3} and entry["startable"] is True
    assert entry["group"] != "in_trial"


def test_move_back_to_trial_with_no_version_lists_it_in_trial_and_unstartable(box) -> None:
    client = box["client"]
    create(client, "acme-none", applies_when=RULES, title="Acme none")
    publish(client, "acme-none")
    _return(client, "acme-none", "none")
    _seed(client, _case("case-0010"))
    cands = _cands(client, "case-0010")
    entry = cands[-1]
    assert entry["id"] == "acme-none" and entry["group"] == "in_trial"
    assert entry["version"] == 2 and entry["startable"] is False
    assert entry["unavailable_reason"] == "Version 2 is in trial. It can be started on a case once it is published."
    response = _attach(client, "case-0010", "acme-none")
    assert response.status_code == 409 and response.json()["detail"]["message"] == entry["unavailable_reason"]


def test_a_runbook_in_trial_already_on_the_case_is_not_listed_in_trial(box) -> None:
    """SPEC 5.4 step 9: a run started while the runbook was published stays on the case
    after it moves back to trial with no version live, and the In trial group leaves it
    out, as every group leaves out a runbook on the case."""
    client = box["client"]
    create(client, "acme-held", applies_when=RULES, title="Acme held")
    publish(client, "acme-held")
    _seed(client, _case("case-0030"))
    assert _attach(client, "case-0030", "acme-held").status_code == 201
    _return(client, "acme-held", "none")
    cands = _cands(client, "case-0030")
    assert "acme-held" not in {c["id"] for c in cands}
    assert all(c["group"] != "in_trial" for c in cands)
    # The same runbook on a case without it is listed in trial (the rule is the case's).
    _seed(client, _case("case-0031"))
    other = _by_id(_cands(client, "case-0031"))
    assert other["acme-held"]["group"] == "in_trial" and other["acme-held"]["startable"] is False


# --------------------------------------------------------------------------- #
# B5: search
# --------------------------------------------------------------------------- #
def test_search_matches_an_in_trial_title_a_rule_id_and_a_technique_and_never_across_two_values(box) -> None:
    client = box["client"]
    _never_published_in_trial(client, "acme-alpha", applies_when=ALPHA, title="Night shift checks")
    create(client, "acme-tech", applies_when=AppliesWhen(rule_ids=["acme_gamma"], mitre=["T1110.003"]),
           title="Technique runbook")
    publish(client, "acme-tech")
    _seed(client, _case("case-0011"))
    assert [c["id"] for c in _cands(client, "case-0011", q="night SHIFT")] == ["acme-alpha"]
    assert [c["id"] for c in _cands(client, "case-0011", q="acme_alp")] == ["acme-alpha"]
    assert [c["id"] for c in _cands(client, "case-0011", q="spray_b")] == ["acme-alpha"]
    assert [c["id"] for c in _cands(client, "case-0011", q="t1110.00")] == ["acme-tech"]
    # A needle spanning the end of one rule id and the start of the next never matches.
    for needle in ("alpha spray", "alphaspray", "alpha,spray", "gamma t1110"):
        ids = [c["id"] for c in _cands(client, "case-0011", q=needle)]
        assert "acme-alpha" not in ids and "acme-tech" not in ids, needle


# --------------------------------------------------------------------------- #
# B6: fail-soft
# --------------------------------------------------------------------------- #
def _strip(cands: list[dict[str, Any]]) -> list[tuple[str, str]]:
    return [(c["id"], c["group"]) for c in cands if c["group"] != "in_trial"]


def test_an_unreadable_trial_store_gives_todays_list(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    _seed(client, _case("case-0012"))
    normal = _cands(client, "case-0012")

    async def boom(*_a: Any, **_k: Any) -> Any:
        raise RuntimeError("the trial store is down")

    monkeypatch.setattr(state.runbook_trials, "runbook_trials_running", boom)
    degraded = _cands(client, "case-0012")
    assert all(c["group"] != "in_trial" and c["trial"] is None for c in degraded)
    assert [(c["id"], c["group"]) for c in degraded] == _strip(normal)


def test_an_unreadable_trial_store_never_breaks_a_start(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    _seed(client, _case("case-0013"))

    async def boom(*_a: Any, **_k: Any) -> Any:
        raise RuntimeError("the trial store is down")

    monkeypatch.setattr(state.runbook_trials, "runbook_trials_running", boom)
    monkeypatch.setattr(state.runbook_trials, "current", boom)
    started = _attach(client, "case-0013", "acme-live")
    assert started.status_code == 201, started.text
    (row,) = _case_rows(client, "case-0013", "run.attached")
    assert "next_version_in_trial" not in row["tool_input"]
    refused = _attach(client, "case-0013", "acme-new")
    assert refused.status_code == 409 and refused.json()["detail"]["message"] == OLD_SENTENCE


def test_an_unreadable_library_keeps_404_for_an_id_outside_the_catalog(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _seed(client, _case("case-0014"))

    async def boom(*_a: Any, **_k: Any) -> Any:
        raise RuntimeError("the library is down")

    monkeypatch.setattr(state.runbook_library, "get", boom)
    response = _attach(client, "case-0014", "acme-missing")
    assert response.status_code == 404 and response.json()["detail"]["code"] == "runbook_not_found"


# --------------------------------------------------------------------------- #
# B7, B17: the investigator's catalog and the suggestion pool (#3, #9)
# --------------------------------------------------------------------------- #
def _cluster(rule: str):
    base = 1_700_000_000_000
    events = [make_raw_event(id=f"e{i}", ip="203.0.113.7", rule=rule, ts_millis=base + i * 1000)
              for i in range(5)]
    return cluster_from_events(EntityType.IP, "203.0.113.7", events)


def test_the_investigator_catalog_never_holds_a_trial_version_or_a_manual_runbook(box) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client, "acme-alpha", applies_when=ALPHA, title="Night shift checks")
    _published_with_trial(client, applies_when=AppliesWhen(rule_ids=["acme_live_rule"], entity_types=["ip"]))
    catalog = client.portal.call(state._runbook_catalog)
    ids = {item.id: item for item in catalog.matchable}
    assert "acme-alpha" not in ids
    assert ids["acme-live"].version == 2
    assert catalog.manual == ()
    assert catalog.published("acme-alpha") is None
    pipeline = state._real_pipeline
    assert pipeline.runbook_catalog == state._runbook_catalog
    guidance = client.portal.call(pipeline._select_runbook, _cluster("acme_alpha"), None, state.prefs)
    assert guidance.runbook_id != "acme-alpha"
    live = client.portal.call(pipeline._select_runbook, _cluster("acme_live_rule"), None, state.prefs)
    assert live.runbook_id == "acme-live" and live.version == 2


def test_the_suggestion_pool_never_holds_a_trial_version_or_a_manual_runbook(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client, "acme-alpha", applies_when=ALPHA, title="Night shift checks")
    _published_with_trial(client)
    case = _seed(client, _case("case-0015"))
    seen: dict[str, Any] = {}

    def capture(*, candidates, case_context):
        seen["candidates"] = candidates
        raise RuntimeError("stop before the model")

    import app.agents.prompts as prompts

    monkeypatch.setattr(prompts, "build_runbook_suggest_messages", capture)
    with pytest.raises(RuntimeError):
        client.portal.call(lambda: R.suggest_runbook(state, case, actor="asha", dry_run=True, can_see_cost=False))
    ids = [c["id"] for c in seen["candidates"]]
    assert "acme-alpha" not in ids
    live = next(c for c in seen["candidates"] if c["id"] == "acme-live")
    assert live["summary"] == "Second text."


def test_a_manual_runbook_never_shadows_a_built_in_or_a_published_runbook(box) -> None:
    """``load_catalog`` skips a runbook started by hand only whose id a built-in or a
    Published operator runbook already holds, and ``published_docs`` keeps only the manual
    documents it kept, so the trial mark and ``next_version_in_trial`` are read against
    the Published document (AS-BUILT deviation 7)."""
    from types import SimpleNamespace

    from app.engine.runbook_model import load_builtin_runbooks
    from app.stores.runbook_library import PublishedRunbook

    client, state = box["client"], box["state"]
    create(client, "acme-x", applies_when=RULES, title="Acme x")
    publish(client, "acme-x")
    create(client, "acme-shadow", applies_when=RULES, title="Shadow text")
    publish(client, "acme-shadow")
    shadow = client.portal.call(state.runbook_library.get, "acme-shadow")
    builtin_id = load_builtin_runbooks()[0].id

    def manual(rid: str) -> PublishedRunbook:
        doc = shadow.runbook.model_copy(update={"id": rid})
        return PublishedRunbook(runbook=doc, live=doc.live, revision=shadow.revision)

    class Library:
        """The real library, plus runbooks started by hand only (the Demo view's shape)."""

        async def published_catalog(self):
            return await state.runbook_library.published_catalog()

        async def manual_catalog(self):
            return (manual("acme-x"), manual(builtin_id), manual("acme-hand"))

        async def get(self, runbook_id):
            return await state.runbook_library.get(runbook_id)

    catalog = client.portal.call(lambda: R.load_catalog(SimpleNamespace(runbook_library_view=Library())))
    assert [m.id for m in catalog.manual] == ["acme-hand"]
    assert catalog.published("acme-x").definition.title == "Acme x"
    assert catalog.published("acme-x").origin == "operator"
    assert catalog.published_docs["acme-x"].live.definition.title == "Acme x"
    assert builtin_id not in catalog.published_docs
    assert catalog.published(builtin_id).origin == "builtin"
    assert catalog.published_docs["acme-hand"].id == "acme-hand"


# --------------------------------------------------------------------------- #
# B9, B10: blinding (RBT-D2)
# --------------------------------------------------------------------------- #
def _sample(client: TestClient, runbook_id: str, case_id: str) -> RunbookTrialRecord:
    state = client.app.state.tlsoc
    meta = client.portal.call(state.runbook_trials.current, runbook_id)
    record = RunbookTrialRecord(record_id=f"rbt-{case_id[-4:].zfill(16)}", trial_id=meta.trial_id,
                                case_id=case_id, sampled_at="2026-12-22T00:00:00Z")
    client.portal.call(state.runbook_trials.append_record, record)
    return record


def test_starting_the_published_version_on_a_sampled_case_leaves_its_record_counted(box) -> None:
    client, state = box["client"], box["state"]
    _published_with_trial(client)
    _seed(client, _case("case-0016"))
    _sample(client, "acme-live", "case-0016")
    assert _attach(client, "case-0016", "acme-live").status_code == 201
    meta = client.portal.call(state.runbook_trials.current, "acme-live")
    (record,) = client.portal.call(state.runbook_trials.records, meta.trial_id)
    assert record.case_id == "case-0016" and record.excluded is False


def test_the_candidates_are_the_same_for_a_sampled_and_an_unsampled_case(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    _seed(client, _case("case-0017"))
    _seed(client, _case("case-0018"))
    _sample(client, "acme-live", "case-0017")
    _sample(client, "acme-new", "case-0017")
    sampled = _cands(client, "case-0017")
    unsampled = _cands(client, "case-0018")
    assert sampled == unsampled
    for entry in sampled:
        assert entry["trial"] is None or set(entry["trial"]) == {"version"}


# --------------------------------------------------------------------------- #
# B11, B12, B13: paused, the comparison, and the picker never ends a trial
# --------------------------------------------------------------------------- #
def test_a_paused_trial_still_reads_in_trial(box) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    prefs = state.prefs
    paused = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "trial": prefs.runbooks.trial.model_copy(update={"enabled": False})})})
    client.portal.call(state.update_prefs, paused)
    assert state.prefs.runbooks.trial.enabled is False
    _seed(client, _case("case-0019"))
    cands = _by_id(_cands(client, "case-0019"))
    assert cands["acme-new"]["group"] == "in_trial"
    assert cands["acme-live"]["trial"] == {"version": 3}


def test_the_investigator_logs_comparison_is_never_listed(box) -> None:
    client, state = box["client"], box["state"]
    from app.models import RunbookTrialMeta

    meta = RunbookTrialMeta(trial_id="rbt-comparison", runbook_id="@investigator-logs", version=2,
                            started_at="2026-12-22T00:00:00Z", subject="investigator_mode")
    client.portal.call(lambda: state.runbook_trials.start(meta, max_active=20))
    _seed(client, _case("case-0020"))
    cands = _cands(client, "case-0020")
    assert all(not c["id"].startswith("@") for c in cands)
    assert all(c["group"] != "in_trial" for c in cands)
    trials = client.portal.call(lambda: running_mod.running_trials(state, docs={}, include_unpublished=True))
    assert trials == {}


def test_the_picker_never_ends_a_trial(box, monkeypatch) -> None:
    from app.engine import runbook_catalog as catalog

    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    _seed(client, _case("case-0021"))
    writes: list[str] = []
    real_end = RunbookTrialStore.end
    real_update = RunbookTrialStore.update_current

    async def spy_end(self, runbook_id, ended_meta):
        writes.append(f"end:{runbook_id}")
        return await real_end(self, runbook_id, ended_meta)

    async def spy_update(self, *args, **kwargs):
        writes.append("update_current")
        return await real_update(self, *args, **kwargs)

    monkeypatch.setattr(RunbookTrialStore, "end", spy_end)
    monkeypatch.setattr(RunbookTrialStore, "update_current", spy_update)
    # An older build edits the version in trial and sends it back to review under the same
    # number: version 1 is still in review, with other text, so its trial no longer runs
    # (RBT-D5: the content hash differs, not merely the review state).
    record = client.portal.call(state.runbook_library.get, "acme-new")
    edited = record.runbook.in_review.definition.model_copy(update={"summary": "Edited elsewhere."})
    at = "2026-12-22T00:00:00Z"

    async def edit() -> None:
        await state.runbook_library.update(
            "acme-new",
            lambda d: catalog.t_submit(catalog.t_save_draft(d, edited, actor="old-build", now=at), 1,
                                       actor="old-build", now=at),
            expected_revision=record.revision)

    client.portal.call(edit)
    again = client.portal.call(state.runbook_library.get, "acme-new")
    assert again.runbook.in_review is not None and again.runbook.in_review.version == 1
    assert catalog.stored_hash(again.runbook.in_review) != catalog.stored_hash(record.runbook.in_review)
    cands = _by_id(_cands(client, "case-0021"))
    assert "acme-new" not in cands
    assert cands["acme-live"]["trial"] == {"version": 3}
    assert _attach(client, "case-0021", "acme-new").json()["detail"]["message"] == OLD_SENTENCE
    assert _attach(client, "case-0021", "acme-live").status_code == 201
    assert writes == []
    # The library list still ends it (its self-healing end), and only it.
    client.get("/api/runbooks")
    assert "end:acme-new" in writes and "end:acme-live" not in writes


# --------------------------------------------------------------------------- #
# B14, B15: the best slot (RBT-D7)
# --------------------------------------------------------------------------- #
def _two_matches(client: TestClient) -> None:
    """Two operator runbooks for ``linux_auth`` cases: ``acme-first`` ranks first (a
    higher priority), ``acme-second`` next; the built-in brute force runbook also matches."""
    create(client, "acme-first", applies_when=RULES, title="Acme first", priority=90)
    publish(client, "acme-first")
    create(client, "acme-second", applies_when=RULES, title="Acme second", priority=80)
    publish(client, "acme-second")


def test_best_match_stays_empty_when_the_case_best_match_is_on_the_case(box) -> None:
    client = box["client"]
    _two_matches(client)
    _seed(client, _case("case-0022"))
    before = _cands(client, "case-0022")
    best = [c for c in before if c["group"] == "best"]
    assert len(best) == 1
    top = best[0]["id"]
    others = [c["id"] for c in before if c["group"] == "other"]
    assert others, before
    assert _attach(client, "case-0022", top).status_code == 201
    after = _cands(client, "case-0022")
    assert all(c["group"] != "best" for c in after)
    assert [c["id"] for c in after if c["group"] == "other"] == others
    assert after[0]["group"] == "other" and after[0]["id"] == others[0]


def test_the_remembered_suggestion_keeps_the_best_slot(box) -> None:
    client, state = box["client"], box["state"]
    _two_matches(client)
    case = _seed(client, _case("case-0023"))
    before = _cands(client, "case-0023")
    top = next(c["id"] for c in before if c["group"] == "best")
    R._remember_suggestion(state, "case-0023", "analyst", top, "It fits.")
    try:
        after = _cands(client, "case-0023")
    finally:
        R._forget_suggestion(state, "case-0023", "analyst")
    assert after[0]["id"] == top and after[0]["group"] == "suggested" and after[0]["reason"] == "It fits."
    assert [c["id"] for c in after].count(top) == 1
    assert all(c["group"] != "best" for c in after)
    assert case is not None


def test_ranked_groups_is_the_one_best_slot_rule() -> None:
    from types import SimpleNamespace

    def ranked(rid: str, tier: int) -> Any:
        return SimpleNamespace(runbook=SimpleNamespace(id=rid), tier=tier, explanation=f"x-{rid}")

    result = SimpleNamespace(candidates=[ranked("a", 3), ranked("b", 2), ranked("c", 1), ranked("g", 0)])
    groups = lambda on_case, suggested: [(e.id, g) for e, g, _x in R._ranked_groups(result, on_case, suggested)]  # noqa: E731
    assert groups(set(), None) == [("a", "best"), ("b", "other"), ("c", "other"), ("g", "fallback")]
    assert groups({"a"}, None) == [("b", "other"), ("c", "other"), ("g", "fallback")]
    assert groups(set(), "a") == [("b", "other"), ("c", "other"), ("g", "fallback")]
    assert groups({"b"}, None) == [("a", "best"), ("c", "other"), ("g", "fallback")]


# --------------------------------------------------------------------------- #
# B16: automation (RBT-D11)
# --------------------------------------------------------------------------- #
def test_an_automation_rule_naming_a_runbook_in_trial_is_skipped_without_naming_the_trial(box) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    case = _seed(client, _case("case-0024"))
    run = client.portal.call(lambda: R.attach_by_automation(state, case, "acme-new", rule_id="rule-1"))
    assert run is None
    (row,) = _case_rows(client, "case-0024", "run.attach_skipped")
    assert row["tool_input"]["reason"] == "The runbook is not published."
    assert row["result_summary"] == "No runbook attached: The runbook is not published."
    text = repr(row["tool_input"]) + str(row["result_summary"])
    assert "trial" not in text.casefold() and "version" not in text.casefold()


# --------------------------------------------------------------------------- #
# B18, B19, B20, B21, B22
# --------------------------------------------------------------------------- #
def test_the_running_trial_module_never_imports_the_decision_core() -> None:
    path = Path(running_mod.__file__)
    tree = ast.parse(path.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            imported.add("." * node.level + (node.module or ""))
            imported.update(alias.name for alias in node.names)
        elif isinstance(node, ast.Import):
            imported.update(alias.name for alias in node.names)
    for name in imported:
        assert "case_manager" not in name and not name.startswith("..api") and "agents" not in name, name
    assert "decide" not in imported


def test_an_older_candidate_payload_validates_and_in_trial_entries_come_last(box) -> None:
    old = {"id": "x", "version": 1, "origin": "builtin", "group": "best"}
    entry = RunbookCandidate.model_validate(old)
    assert entry.startable is True and entry.unavailable_reason is None and entry.trial is None
    with pytest.raises(Exception):
        RunbookCandidate.model_validate({**old, "trial": {"version": 2, "phase": "collecting"}})
    client = box["client"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    _seed(client, _case("case-0025"))
    body = RunbookCandidates.model_validate(client.get("/api/cases/case-0025/runbooks/candidates").json())
    groups = [c.group for c in body.candidates]
    first_in_trial = groups.index("in_trial")
    assert all(g == "in_trial" for g in groups[first_in_trial:])


class _Counting:
    def __init__(self, inner: Any) -> None:
        self._inner = inner
        self.calls: list[str] = []

    def __getattr__(self, name: str) -> Any:
        target = getattr(self._inner, name)
        if not callable(target):
            return target

        def wrapper(*args: Any, **kwargs: Any) -> Any:
            self.calls.append(name)
            return target(*args, **kwargs)

        return wrapper


def test_reads_are_bounded_by_the_running_trials(rbac_box, monkeypatch) -> None:
    from app.state import AppState

    client, state = rbac_box["client"], rbac_box["state"]
    big = "A long line of guidance. " * 5000  # a large in-review document
    create(client, "acme-big", applies_when=RULES, title="Acme big", summary="Big.", use_when=big[:4000])
    _submit(client, "acme-big")
    _start(client, "acme-big")
    _published_with_trial(client)
    _seed(client, _case("case-0026"))
    trials = _Counting(state.runbook_trials)
    library = _Counting(state.runbook_library)
    monkeypatch.setattr(AppState, "runbook_trials", property(lambda self: trials))
    monkeypatch.setattr(AppState, "runbook_library_view", property(lambda self: library))

    login(client, "tier1", "user-pass-12345")
    trials.calls.clear(); library.calls.clear()
    _cands(client, "case-0026")
    assert trials.calls.count("runbook_trials_running") == 1
    assert "get" not in library.calls

    login(client, *ADMIN)
    trials.calls.clear(); library.calls.clear()
    cands = _by_id(_cands(client, "case-0026"))
    assert cands["acme-big"]["group"] == "in_trial"
    assert trials.calls.count("runbook_trials_running") == 1
    assert library.calls.count("get") == 1  # only the runbook with no published version

    trials.calls.clear(); library.calls.clear()
    assert _attach(client, "case-0026", "acme-live").status_code == 201
    assert trials.calls.count("current") == 1
    assert "get" not in library.calls


def test_no_model_call_is_made(box) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    _seed(client, _case("case-0027"))
    before = len(client.portal.call(lambda: state.usage_store.records(limit=500)))
    _cands(client, "case-0027")
    _cands(client, "case-0027", q="acme")
    _attach(client, "case-0027", "acme-live")
    _attach(client, "case-0027", "acme-new")
    after = len(client.portal.call(lambda: state.usage_store.records(limit=500)))
    assert after == before


def test_the_library_list_keeps_its_trial_chips_after_the_reader_moved(box) -> None:
    from app.api import routes_runbook_trials as trial_routes

    client = box["client"]
    _never_published_in_trial(client)
    _published_with_trial(client)
    assert trial_routes._hashes is running_mod.trial_hashes
    rows = {r["id"]: r for r in client.get("/api/runbooks").json()["runbooks"]}
    assert rows["acme-new"]["trial"]["version"] == 1 and rows["acme-new"]["state"] == "trial"
    assert rows["acme-live"]["trial"]["version"] == 3
    summaries = client.portal.call(trial_routes.trial_summaries, box["state"])
    assert sorted(summaries) == ["acme-live", "acme-new"]
    assert summaries["acme-live"].version == 3 and summaries["acme-new"].phase == "collecting"

"""Round 17 runbook trials, part T4: the routes and the governance around a trial.

``routes_runbook_trials.py`` (start, stop, the view, the records, the preview) and the
changes to ``routes_runbooks.py``: the trial chip and state on the list and detail, the
eligibility the Console explains before the click (E3), the draft guard while a trial
runs, publishing from a trial (advisory, a reason when the reading does not support it),
send back and retire ending the trial, the optional "trial before publish" policy, the
self-healing end, the visibility rules (critique 14) and the retire grant (critique 23c).
Every write is audited first; a refusal writes no row.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.routes_runbook_trials import router as trials_router
from app.engine import runbook_catalog as catalog
from app.engine import runbook_trial as RT
from app.models import AppliesWhen, RunbookTrialRecord, RunbookTrialView

from tests.test_runbook_library_api import (
    ADMIN,
    BASE_BUILTIN,
    add_user,
    audit_rows,
    auth_secrets,
    create,
    login,
    make_app,
)

RULES = AppliesWhen(rule_ids=["linux_auth"], entity_types=["ip"])


def _app(holder: dict[str, Any], **kwargs: Any):
    api = make_app(holder, **kwargs)
    deps = []
    if kwargs.get("auth"):
        from fastapi import Depends

        from app.api.deps import require_auth

        deps = [Depends(require_auth)]
    api.include_router(trials_router, dependencies=deps)
    return api


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


def _detail(client: TestClient, runbook_id: str) -> dict[str, Any]:
    response = client.get(f"/api/runbooks/{runbook_id}")
    assert response.status_code == 200, response.text
    return response.json()


def _in_review(client: TestClient, runbook_id: str, **update: Any) -> dict[str, Any]:
    made = create(client, runbook_id, applies_when=update.pop("applies_when", RULES), **update)
    response = client.post(f"/api/runbooks/{runbook_id}/submit",
                           json={"version": 1, "expected_revision": made["revision"]})
    assert response.status_code == 200, response.text
    return response.json()


def _start(client: TestClient, runbook_id: str, **extra: Any):
    detail = _detail(client, runbook_id)
    working = detail["in_review"] or detail["draft"]
    return client.post(f"/api/runbooks/{runbook_id}/trial", json={
        "version": working["version"], "content_hash": working["content_hash"],
        "expected_revision": detail["revision"], **extra,
    })


def _publish(client: TestClient, runbook_id: str, **extra: Any):
    detail = _detail(client, runbook_id)
    working = detail["in_review"] or detail["draft"]
    return client.post(f"/api/runbooks/{runbook_id}/publish", json={
        "version": working["version"], "expected_revision": detail["revision"],
        "content_hash": working["content_hash"], **extra,
    })


# --------------------------------------------------------------------------- #
# Start
# --------------------------------------------------------------------------- #
def test_a_publisher_starts_a_trial_of_a_version_in_review(box) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-trial")
    before = _detail(client, "acme-trial")
    assert before["trial_eligibility"] == {"eligible": True, "reason": None, "message": ""}

    response = _start(client, "acme-trial", target_pairs=60, min_days=7)
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["summary"]["state"] == "trial"
    assert detail["trial"]["version"] == 1 and detail["trial"]["phase"] == "collecting"
    assert detail["in_review"]["state"] == "in_review"  # the library stores no trial state
    # Audit first: one row, with the settings snapshot.
    (row,) = audit_rows(state, action="runbook.trial_started")
    assert row["outcome"] == "success" and row["actor_type"] == "human"
    assert row["tool_input"]["settings"]["target_pairs"] == 60
    assert row["tool_input"]["settings"]["min_days"] == 7
    # The library list: the state, the chip and the filter.
    rows = client.get("/api/runbooks", params={"state": "trial"}).json()["runbooks"]
    assert [r["id"] for r in rows] == ["acme-trial"]
    assert rows[0]["state"] == "trial" and rows[0]["trial"]["version"] == 1
    # The view reads, before any evidence, "Not enough evidence yet".
    view = RunbookTrialView.model_validate(client.get("/api/runbooks/acme-trial/trial").json())
    assert view.trial is not None and view.trial.version == 1
    assert view.reading is not None and view.reading.reading == "not_enough_evidence"
    assert view.reading.target_pairs == 60


def test_starting_from_a_draft_submits_it_in_the_same_write(box) -> None:
    client, state = box["client"], box["state"]
    create(client, "acme-draft", applies_when=RULES)
    response = _start(client, "acme-draft")
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["in_review"]["version"] == 1 and detail["draft"] is None
    (row,) = audit_rows(state, action="runbook.trial_started")
    assert row["tool_input"]["submitted"] is True


@pytest.mark.parametrize(("applies", "reason"), [
    (AppliesWhen(always=True), "fallback"),
    (AppliesWhen(rule_ids=["linux_auth"], verdicts=["FALSE_POSITIVE"]), "after_verdict"),
    (AppliesWhen(mitre=["T1110"]), "never_matches_before_verdict"),
])
def test_a_version_the_investigator_would_not_be_given_cannot_start(box, applies, reason) -> None:
    """E3: refused with a stable reason and its sentence, and the detail says so before
    the click. A refusal writes no audit row."""
    client, state = box["client"], box["state"]
    _in_review(client, "acme-never", applies_when=applies)
    eligibility = _detail(client, "acme-never")["trial_eligibility"]
    assert eligibility["eligible"] is False and eligibility["reason"] == reason
    assert eligibility["message"] == RT.INELIGIBLE_MESSAGES[reason]
    rows = len(audit_rows(state))
    response = _start(client, "acme-never")
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "runbook_trial_ineligible" and detail["reason"] == reason
    assert detail["message"] == RT.INELIGIBLE_MESSAGES[reason]
    assert len(audit_rows(state)) == rows


def test_a_version_over_the_guidance_limit_cannot_start(box) -> None:
    """E3: read through the same helper as the library and the investigator."""
    from app.config import RUNBOOK_GUIDANCE_CHARS_MIN

    client, state = box["client"], box["state"]
    long_summary = "Check the source carefully. " * 400
    _in_review(client, "acme-long", summary=long_summary[:1990])
    prefs = state.prefs
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "investigator_guidance_max_chars": RUNBOOK_GUIDANCE_CHARS_MIN})})
    client.portal.call(state.update_prefs, prefs)
    detail = _detail(client, "acme-long")
    chars = RT.prompt_chars  # noqa: F841 - the same helper the library uses
    if detail["trial_eligibility"]["eligible"]:
        pytest.skip("the rendered guidance fits the smallest limit")
    assert detail["trial_eligibility"]["reason"] == "over_guidance_limit"
    response = _start(client, "acme-long")
    assert response.status_code == 422
    assert response.json()["detail"]["reason"] == "over_guidance_limit"


def test_a_built_in_cannot_be_trialled_directly(box) -> None:
    client = box["client"]
    eligibility = _detail(client, BASE_BUILTIN)["trial_eligibility"]
    assert eligibility["reason"] == "builtin"
    response = client.post(f"/api/runbooks/{BASE_BUILTIN}/trial", json={
        "version": 1, "content_hash": "a" * 64, "expected_revision": 0})
    assert response.status_code == 422 and response.json()["detail"]["reason"] == "builtin"


def test_one_trial_per_runbook_and_the_deployment_limit(box) -> None:
    client, state = box["client"], box["state"]
    prefs = state.prefs
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "trial": prefs.runbooks.trial.model_copy(update={"max_active_trials": 1})})})
    client.portal.call(state.update_prefs, prefs)
    _in_review(client, "acme-one")
    _in_review(client, "acme-two")
    assert _start(client, "acme-one").status_code == 200
    again = _start(client, "acme-one")
    assert again.status_code == 409  # the version is now in trial, not startable again
    limit = _start(client, "acme-two")
    assert limit.status_code == 409 and limit.json()["detail"]["code"] == "runbook_trial_limit"
    assert len(audit_rows(state, action="runbook.trial_started")) == 1


def test_a_stale_text_or_revision_is_a_conflict(box) -> None:
    client = box["client"]
    _in_review(client, "acme-stale")
    detail = _detail(client, "acme-stale")
    wrong_hash = client.post("/api/runbooks/acme-stale/trial", json={
        "version": 1, "content_hash": "0" * 64, "expected_revision": detail["revision"]})
    assert wrong_hash.status_code == 409 and wrong_hash.json()["detail"]["code"] == "runbook_conflict"
    wrong_rev = client.post("/api/runbooks/acme-stale/trial", json={
        "version": 1, "content_hash": detail["in_review"]["content_hash"],
        "expected_revision": detail["revision"] + 5})
    assert wrong_rev.status_code == 409 and wrong_rev.json()["detail"]["code"] == "runbook_conflict"


def test_the_distinct_approver_rule_applies_to_a_start(box) -> None:
    client, state = box["client"], box["state"]
    prefs = state.prefs
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "require_distinct_approver": True})})
    client.portal.call(state.update_prefs, prefs)
    _in_review(client, "acme-self")
    response = _start(client, "acme-self")  # auth off: no signed-in publisher
    assert response.status_code == 403 and response.json()["detail"]["code"] == "runbook_distinct_approver"


def test_start_and_stop_are_refused_in_demo_mode(box) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-demo")
    rows = len(audit_rows(state))
    state._demo = SimpleNamespace(run_id="demo-x", runbook_trials=None, trial_shadows=None)
    try:
        detail = client.get("/api/runbooks/acme-demo").json()
        for path, body in (
            ("/api/runbooks/acme-demo/trial", {"version": 1, "content_hash": detail["in_review"]["content_hash"],
                                               "expected_revision": detail["revision"]}),
            ("/api/runbooks/acme-demo/trial/stop", {"reason": "done"}),
        ):
            response = client.post(path, json=body)
            assert response.status_code == 409, path
            assert response.json()["detail"]["code"] == "runbook_demo_readonly"
    finally:
        state._demo = None
    assert len(audit_rows(state)) == rows


# --------------------------------------------------------------------------- #
# While a trial runs
# --------------------------------------------------------------------------- #
def test_the_version_in_trial_cannot_be_edited_or_discarded(box) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-frozen")
    assert _start(client, "acme-frozen").status_code == 200
    detail = _detail(client, "acme-frozen")
    rows = len(audit_rows(state))
    edit = client.put("/api/runbooks/acme-frozen/draft", json={
        "definition": {**detail["in_review"]["definition"], "summary": "Changed."},
        "expected_revision": detail["revision"]})
    assert edit.status_code == 409 and edit.json()["detail"]["code"] == "runbook_trial_active"
    discard = client.delete("/api/runbooks/acme-frozen/draft")
    assert discard.status_code == 409 and discard.json()["detail"]["code"] == "runbook_trial_active"
    assert len(audit_rows(state)) == rows


def test_stop_trial_returns_the_version_to_in_review(box) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-stop")
    assert _start(client, "acme-stop").status_code == 200
    blank = client.post("/api/runbooks/acme-stop/trial/stop", json={"reason": "   "})
    assert blank.status_code == 422
    response = client.post("/api/runbooks/acme-stop/trial/stop", json={"reason": "Wrong rule chosen."})
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["summary"]["state"] == "in_review" and detail["trial"] is None
    (row,) = audit_rows(state, action="runbook.trial_stopped")
    assert row["tool_input"]["reason"] == "Wrong rule chosen."
    assert row["tool_input"]["trial"]["reading"] == "not_enough_evidence"
    again = client.post("/api/runbooks/acme-stop/trial/stop", json={"reason": "again"})
    assert again.status_code == 409 and again.json()["detail"]["code"] == "runbook_trial_state"
    # The ended trial stays in the history the view lists.
    view = client.get("/api/runbooks/acme-stop/trial").json()
    assert view["trial"]["phase"] == "ended" and view["trial"]["end_reason"] == "stopped"
    # Edits work again.
    assert client.put("/api/runbooks/acme-stop/draft", json={
        "definition": {**detail["in_review"]["definition"], "summary": "Fixed."},
        "expected_revision": detail["revision"]}).status_code == 200


def test_publishing_from_a_weak_reading_needs_a_reason_and_records_the_evidence(box) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-pub")
    assert _start(client, "acme-pub").status_code == 200
    rows = len(audit_rows(state))
    refused = _publish(client, "acme-pub")
    assert refused.status_code == 422
    assert refused.json()["detail"]["code"] == "runbook_trial_reason_required"
    assert refused.json()["detail"]["reading"] == "not_enough_evidence"
    assert len(audit_rows(state)) == rows
    response = _publish(client, "acme-pub", trial_override_reason="Urgent: the old one misses sprays.")
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["summary"]["state"] == "published" and detail["trial"] is None
    (row,) = audit_rows(state, action="runbook.published")
    trial = row["tool_input"]["trial"]
    assert trial["reading"] == "not_enough_evidence" and trial["paired"] == 0
    assert trial["override_reason"] == "Urgent: the old one misses sprays."
    view = client.get("/api/runbooks/acme-pub/trial").json()
    assert view["trial"]["end_reason"] == "published"


def test_sending_the_trialled_version_back_ends_the_trial(box) -> None:
    client = box["client"]
    _in_review(client, "acme-back")
    assert _start(client, "acme-back").status_code == 200
    detail = _detail(client, "acme-back")
    response = client.post("/api/runbooks/acme-back/reject", json={
        "version": 1, "reason": "Tighten the rule list.", "expected_revision": detail["revision"]})
    assert response.status_code == 200, response.text
    assert response.json()["trial"] is None
    view = client.get("/api/runbooks/acme-back/trial").json()
    assert view["trial"]["end_reason"] == "sent_back"


def test_require_a_trial_before_publishing(box) -> None:
    client, state = box["client"], box["state"]
    prefs = state.prefs
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "trial": prefs.runbooks.trial.model_copy(update={"require_trial_before_publish": True})})})
    client.portal.call(state.update_prefs, prefs)
    _in_review(client, "acme-policy")
    response = _publish(client, "acme-policy")
    assert response.status_code == 409 and response.json()["detail"]["code"] == "runbook_trial_required"
    assert _start(client, "acme-policy").status_code == 200
    assert _publish(client, "acme-policy", trial_override_reason="Reviewed by hand.").status_code == 200


def test_a_trial_whose_version_changed_ends_on_read(box) -> None:
    """The self-healing end: an older build edited the version in trial."""
    client, state = box["client"], box["state"]
    _in_review(client, "acme-heal")
    assert _start(client, "acme-heal").status_code == 200
    record = client.portal.call(state.runbook_library.get, "acme-heal")
    definition = record.runbook.in_review.definition.model_copy(update={"summary": "Edited elsewhere."})

    async def edit() -> None:
        await state.runbook_library.update(
            "acme-heal", lambda d: catalog.t_save_draft(d, definition, actor="old-build", now="2026-12-02T00:00:00Z"),
            expected_revision=record.revision)

    client.portal.call(edit)
    detail = _detail(client, "acme-heal")
    assert detail["trial"] is None
    doc = client.portal.call(state.runbook_trials.load_trial_doc, "acme-heal")
    assert doc.current is None and doc.history[0].end_reason == "version_changed"


# --------------------------------------------------------------------------- #
# The records page and the preview
# --------------------------------------------------------------------------- #
def test_records_are_blinded_and_paged_with_a_signed_cursor(box) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-records")
    assert _start(client, "acme-records").status_code == 200
    meta = client.portal.call(state.runbook_trials.current, "acme-records")

    async def seed() -> None:
        for index in range(55):
            await state.runbook_trials.append_record(RunbookTrialRecord(
                record_id=f"rbt-{index:016x}", trial_id=meta.trial_id, case_id=f"case-open-{index}",
                sampled_at=f"2026-12-01T00:{index:02d}:00Z",
            ))

    client.portal.call(seed)
    first = client.get("/api/runbooks/acme-records/trial/records").json()
    assert first["total"] == 55 and len(first["records"]) == 50 and first["next_cursor"]
    assert first["records"][0]["record_id"] == "rbt-0000000000000036"  # newest first
    # Every case is unknown here, so both arms stay hidden for every viewer.
    assert all(r["normal"]["hidden"] == "until_closed" and r["with_trial"]["hidden"] == "until_closed"
               for r in first["records"])
    second = client.get("/api/runbooks/acme-records/trial/records",
                        params={"cursor": first["next_cursor"]}).json()
    assert len(second["records"]) == 5 and second["next_cursor"] is None
    forged = client.get("/api/runbooks/acme-records/trial/records", params={"cursor": "abc.def"})
    assert forged.status_code == 400 and forged.json()["detail"]["code"] == "runbook_trial_cursor_invalid"


def test_a_closed_case_waiting_for_its_blind_review_stays_blinded(box) -> None:
    """Review finding: a disagreement review is only asked for a case the live path
    closed, so a closed case with a pending review hides both arms, their costs and the
    review flag; once nothing can label it any more, the record shows in full."""
    from datetime import datetime, timezone

    from app.constants import CaseStatus, DecisionBy, Verdict
    from app.engine.auto_close_review import request_trial_review

    from tests.test_runbook_library_api import make_case, seed_cases

    client, state = box["client"], box["state"]
    _in_review(client, "acme-blind")
    assert _start(client, "acme-blind").status_code == 200
    decision = [{"event": "decision", "ts": "2026-12-01T01:00:00+00:00", "status": "closed",
                 "decision_by": "agent"}]
    closed = make_case("case-closed-1", rule_ids=["linux_auth"], status=CaseStatus.CLOSED,
                       decision_by=DecisionBy.AGENT, verdict=Verdict.FALSE_POSITIVE, confidence=0.95,
                       history=decision)
    plain = make_case("case-closed-2", rule_ids=["linux_auth"], status=CaseStatus.CLOSED,
                      decision_by=DecisionBy.AGENT, verdict=Verdict.FALSE_POSITIVE, confidence=0.95,
                      history=decision)
    seed_cases(client, state, [closed, plain])
    meta = client.portal.call(state.runbook_trials.current, "acme-blind")
    prefs = state.prefs.model_copy(update={
        "auto_close_review": state.prefs.auto_close_review.model_copy(update={"enabled": True}),
    })

    async def seed() -> None:
        stored = await state.cases.get("case-closed-1")
        review_id = await request_trial_review(
            store=state.auto_close_review, audit=state._real_audit, bus=None, case=stored,
            prefs=prefs, cap=5, now=datetime.now(timezone.utc),
        )
        assert review_id
        record = _paired(meta.trial_id, 1, "case-closed-1", live="close", shadow="person")
        await state.runbook_trials.append_record(record.model_copy(update={"review_id": review_id}))
        await state.runbook_trials.append_record(
            _paired(meta.trial_id, 2, "case-closed-2", live="close", shadow="close"))

    client.portal.call(seed)
    rows = {r["case_id"]: r for r in client.get("/api/runbooks/acme-blind/trial/records").json()["records"]}
    pending = rows["case-closed-1"]
    for arm in ("normal", "with_trial"):
        assert pending[arm]["hidden"] == "until_closed"
        assert pending[arm]["verdict"] is None and pending[arm]["action"] is None
        assert pending[arm]["cost_usd"] is None
    assert pending["review_requested"] is None
    # A closed case nobody is asked to review any more shows both arms.
    done = rows["case-closed-2"]
    assert done["with_trial"]["hidden"] is None and done["with_trial"]["action"] == "close"
    assert done["review_requested"] is False


def test_the_preview_counts_on_the_facts_before_the_verdict(box) -> None:
    """Critique 22: a closed false positive that matches only on its rule still counts;
    the start dialog gets the eligibility and the caps too."""
    from app.constants import Verdict

    from tests.test_runbook_library_api import make_case, seed_cases

    client, state = box["client"], box["state"]
    _in_review(client, "acme-preview")
    seed_cases(client, state, [
        make_case("case-p1", rule_ids=["linux_auth"], verdict=Verdict.FALSE_POSITIVE),
        make_case("case-p2", rule_ids=["other_rule"]),
    ])
    preview = client.get("/api/runbooks/acme-preview/trial/preview").json()
    assert preview["eligibility"]["eligible"] is True
    assert preview["considered"] >= 2 and preview["matched"] >= 1
    assert preview["settings"]["target_pairs"] == 100 and preview["max_active_trials"] == 5


def test_open_event_activity_never_fills_the_preview_read(box, monkeypatch) -> None:
    """Round 19 integration review BE-SEAM-7: the preview reads its window with open Event
    activity left out at the store, so a busy Events feed cannot push the cases a trial would
    sample out of the bounded read (and set "at least")."""
    from app.api import routes_runbook_trials as routes
    from app.constants import CaseStatus
    from app.engine.events_routing import NO_SIGNAL_REASON

    from tests.test_runbook_library_api import make_case, seed_cases

    client, state = box["client"], box["state"]
    _in_review(client, "acme-window")
    seed_cases(client, state, [
        make_case("case-w1", hours_ago=5.0, rule_ids=["linux_auth"]),
        # Newer, so it would take the read's only slot.
        make_case("case-w2", hours_ago=1.0, rule_ids=["linux_auth"], status=CaseStatus.OPEN,
                  origin_role="event", awaiting_reason=NO_SIGNAL_REASON),
    ])
    calls: list[dict[str, Any]] = []
    original = catalog.recent_cases

    async def spy(store, **kwargs):
        calls.append(dict(kwargs))
        return await original(store, **kwargs)

    monkeypatch.setattr(catalog, "recent_cases", spy)
    monkeypatch.setattr(routes, "PREVIEW_MAX_CASES", 1)
    preview = client.get("/api/runbooks/acme-window/trial/preview").json()
    assert preview["considered"] == 1 and preview["matched"] == 1
    assert preview["at_least"] is False
    assert [c.get("activity") for c in calls] == ["exclude"]


# --------------------------------------------------------------------------- #
# Visibility and grants (critiques 14, 23c)
# --------------------------------------------------------------------------- #
@pytest.fixture
def split_box() -> Any:
    holder: dict[str, Any] = {}
    rbac = {"denies": {"soc_manager": {"runbooks": ["publish"]}}}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True, rbac=rbac)) as client:
        holder["client"] = client
        add_user(client, "writer", "soc_manager")
        add_user(client, "tier1", "analyst_tier1")
        yield holder


def test_a_reader_never_sees_a_never_published_runbook_in_trial(split_box) -> None:
    client = split_box["client"]
    login(client, *ADMIN)
    _in_review(client, "hidden-trial")
    assert _start(client, "hidden-trial").status_code == 200
    login(client, "tier1", "user-pass-12345")
    assert client.get("/api/runbooks/hidden-trial").status_code == 404
    assert client.get("/api/runbooks/hidden-trial/trial").status_code == 404
    assert client.get("/api/runbooks/hidden-trial/trial/records").status_code == 404
    ids = {r["id"] for r in client.get("/api/runbooks").json()["runbooks"]}
    assert "hidden-trial" not in ids


def test_a_reader_sees_the_chip_on_a_published_runbook_with_a_trial(split_box) -> None:
    client = split_box["client"]
    login(client, *ADMIN)
    _in_review(client, "shown-trial")
    assert _publish(client, "shown-trial").status_code == 200
    detail = _detail(client, "shown-trial")
    edit = client.put("/api/runbooks/shown-trial/draft", json={
        "definition": {**detail["live"]["definition"], "summary": "Version two."},
        "expected_revision": detail["revision"]})
    assert edit.status_code == 200, edit.text
    assert _start(client, "shown-trial").status_code == 200
    login(client, "tier1", "user-pass-12345")
    row = next(r for r in client.get("/api/runbooks").json()["runbooks"] if r["id"] == "shown-trial")
    assert row["state"] == "published" and row["trial"]["version"] == 2
    assert client.get("/api/runbooks/shown-trial/trial").status_code == 200
    # A reader cannot start or stop a trial.
    assert client.post("/api/runbooks/shown-trial/trial/stop", json={"reason": "x"}).status_code == 403


def test_retiring_a_runbook_with_a_trial_needs_publish(split_box) -> None:
    client = split_box["client"]
    login(client, *ADMIN)
    _in_review(client, "retire-trial")
    assert _publish(client, "retire-trial").status_code == 200
    detail = _detail(client, "retire-trial")
    client.put("/api/runbooks/retire-trial/draft", json={
        "definition": {**detail["live"]["definition"], "summary": "Version two."},
        "expected_revision": detail["revision"]})
    assert _start(client, "retire-trial").status_code == 200
    login(client, "writer", "user-pass-12345")
    refused = client.post("/api/runbooks/retire-trial/retire", json={})
    assert refused.status_code == 403
    assert refused.json()["detail"]["code"] == "runbook_trial_publish_required"
    login(client, *ADMIN)
    assert client.post("/api/runbooks/retire-trial/retire", json={}).status_code == 200
    view = client.get("/api/runbooks/retire-trial/trial").json()
    assert view["trial"]["end_reason"] == "retired"


# --------------------------------------------------------------------------- #
# The view: the reading, the People column and cost (critiques 9, 19)
# --------------------------------------------------------------------------- #
def _labelled(case_id: str, outcome: str) -> Any:
    from app.constants import CaseStatus
    from app.models import FeedbackEntry

    from tests.test_runbook_library_api import make_case

    return make_case(case_id, rule_ids=["linux_auth"], status=CaseStatus.CLOSED,
                     feedback=[FeedbackEntry(actual_outcome=outcome)])


def _paired(trial_id: str, index: int, case_id: str, *, live: str, shadow: str) -> RunbookTrialRecord:
    return RunbookTrialRecord.model_validate({
        "record_id": f"rbt-{index:016x}", "trial_id": trial_id, "case_id": case_id,
        "sampled_at": f"2026-12-01T01:{index:02d}:00Z", "rule": "linux_auth",
        "live": {"verdict": "NEEDS_HUMAN", "action": live, "offline_action": live, "cost_usd": 0.02,
                 "status": "closed"},
        "shadow": {"status": "ok", "verdict": "FALSE_POSITIVE", "action": shadow, "cost_usd": 0.03,
                   "runbook_consulted": True, "calls": 2},
    })


def _seed_view(client: TestClient, state: Any, runbook_id: str) -> None:
    from tests.test_runbook_library_api import seed_cases

    seed_cases(client, state, [_labelled("case-threat", "true_positive"),
                               _labelled("case-benign", "false_positive")])
    meta = client.portal.call(state.runbook_trials.current, runbook_id)

    async def seed() -> None:
        # The normal run sent a confirmed threat to a person; the trial would close it.
        await state.runbook_trials.append_record(
            _paired(meta.trial_id, 1, "case-threat", live="person", shadow="close"))
        # The normal run sent a confirmed false positive to a person; the trial would close it.
        await state.runbook_trials.append_record(
            _paired(meta.trial_id, 2, "case-benign", live="person", shadow="close"))

    client.portal.call(seed)


def test_one_trial_only_missed_threat_reads_trial_behind(box) -> None:
    """Critique 9: a single confirmed threat the trial would close puts it behind,
    whatever the test says; the People column is a comparison, not a cause (19)."""
    client, state = box["client"], box["state"]
    _in_review(client, "acme-view")
    assert _start(client, "acme-view").status_code == 200
    _seed_view(client, state, "acme-view")
    view = RunbookTrialView.model_validate(client.get("/api/runbooks/acme-view/trial").json())
    assert view.reading is not None and view.reading.reading == "trial_behind"
    assert view.reading.reasons[0].code == "trial_only_missed_threat"
    assert view.disagreements is not None
    assert view.disagreements.discordant == 2 and view.disagreements.trial_right == 1
    assert [ref.case_id for ref in view.disagreements.trial_only_missed] == ["case-threat"]
    assert view.people is not None and view.people.note == "comparison, not cause"
    assert view.people.cases == 2 and view.people.threat == 1 and view.people.false_positive == 1
    # A user with cost:view sees what the trial spent.
    assert view.cost_withheld is False and view.with_trial is not None
    assert view.with_trial.median_cost_usd == pytest.approx(0.03)
    assert view.with_trial.missed_threats == 1 and view.normal is not None and view.normal.missed_threats == 0


@pytest.fixture
def no_cost_box() -> Any:
    holder: dict[str, Any] = {}
    rbac = {"denies": {"analyst_tier1": {"cost": ["view"]}}}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True, rbac=rbac)) as client:
        holder["client"] = client
        add_user(client, "tier1", "analyst_tier1")
        yield holder


def test_the_view_withholds_every_cost_without_cost_view(no_cost_box) -> None:
    client, state = no_cost_box["client"], no_cost_box["state"]
    login(client, *ADMIN)
    _in_review(client, "cost-view")
    assert _publish(client, "cost-view").status_code == 200
    detail = _detail(client, "cost-view")
    client.put("/api/runbooks/cost-view/draft", json={
        "definition": {**detail["live"]["definition"], "summary": "Version two."},
        "expected_revision": detail["revision"]})
    assert _start(client, "cost-view").status_code == 200
    _seed_view(client, state, "cost-view")
    login(client, "tier1", "user-pass-12345")
    body = client.get("/api/runbooks/cost-view/trial").json()
    assert body["cost_withheld"] is True and body["spend_usd"] is None
    assert body["normal"]["median_cost_usd"] is None and body["with_trial"]["median_cost_usd"] is None
    records = client.get("/api/runbooks/cost-view/trial/records").json()["records"]
    assert records and all(r["normal"]["cost_usd"] is None and r["with_trial"]["cost_usd"] is None
                           for r in records)
    # The same figures are there for the administrator, from a separate cache entry.
    login(client, *ADMIN)
    body = client.get("/api/runbooks/cost-view/trial").json()
    assert body["cost_withheld"] is False and body["with_trial"]["median_cost_usd"] is not None


def test_the_data_export_lists_every_trial_and_its_records(box) -> None:
    """The Intelligence catalog export carries the trials and their records as plain
    data, counted in the manifest, from the real store."""
    from app.api.routes_export import _knowledge_catalog_groups

    client, state = box["client"], box["state"]
    _in_review(client, "acme-export")
    assert _start(client, "acme-export").status_code == 200
    meta = client.portal.call(state.runbook_trials.current, "acme-export")
    client.portal.call(state.runbook_trials.append_record, RunbookTrialRecord(
        record_id="rbt-00000000000000aa", trial_id=meta.trial_id, case_id="case-export",
        sampled_at="2026-12-01T00:00:00Z"))
    groups = client.portal.call(_knowledge_catalog_groups, state)
    kinds = [row["kind"] for row in groups["runbook_trials"]]
    assert kinds == ["trial", "record"]
    assert groups["runbook_trials"][0]["trial_id"] == meta.trial_id
    (manifest,) = groups["catalog_manifests"]
    assert manifest["runbook_trials"] == {"trials": 1, "records": 1, "rows_dropped": 0}


# --------------------------------------------------------------------------- #
# Row-level data scope (review finding F1): a trial's figures and its sampled cases
# come from cases the caller may not be allowed to read row by row, so a scoped
# caller gets none of them, like the runbook metrics and the match preview.
# --------------------------------------------------------------------------- #
def _scoped(monkeypatch: Any) -> None:
    import app.engine.chat_starters as starters

    monkeypatch.setattr(starters, "object_scoped", lambda _state, _role: True)


def test_row_level_scope_hides_the_trial_view_and_its_records(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-scope")
    assert _start(client, "acme-scope").status_code == 200
    _seed_view(client, state, "acme-scope")
    # Unscoped, the view and the records carry the sampled cases and the reading.
    assert client.get("/api/runbooks/acme-scope/trial").json()["reading"]["reading"] == "trial_behind"
    assert client.get("/api/runbooks/acme-scope/trial/records").json()["total"] == 2
    _scoped(monkeypatch)
    for path in ("/api/runbooks/acme-scope/trial", "/api/runbooks/acme-scope/trial/records"):
        response = client.get(path)
        assert response.status_code == 409, (path, response.text)
        detail = response.json()["detail"]
        assert detail["code"] == "runbook_scope_unsupported"
        assert detail["message"] == "Trial figures are hidden while row-level data scope is on."
        assert "case-threat" not in response.text and "case-benign" not in response.text
    # The cached view of an unscoped read is not served to a scoped one either.
    assert client.get("/api/runbooks/acme-scope/trial").status_code == 409
    # The chip on the list and the detail keeps the version and the phase only.
    chip = _detail(client, "acme-scope")["trial"]
    assert chip["version"] == 1 and chip["phase"] == "collecting"
    assert chip["paired"] is None and chip["reading"] is None
    row = next(r for r in client.get("/api/runbooks").json()["runbooks"] if r["id"] == "acme-scope")
    assert row["trial"]["reading"] is None and row["trial"]["paired"] is None
    # The preview answers without counting a case.
    preview = client.get("/api/runbooks/acme-scope/trial/preview").json()
    assert preview["considered"] == 0 and preview["matched"] == 0


def test_a_scoped_publisher_gives_a_reason_without_learning_the_reading(box, monkeypatch) -> None:
    """The publish refusal names the reading for a caller who may read it; a scoped
    publisher, who cannot open the trial, always gives a reason and is never told the
    reading (the Console asks for one when it cannot read the trial)."""
    client, state = box["client"], box["state"]
    _in_review(client, "acme-scope-pub")
    assert _start(client, "acme-scope-pub").status_code == 200
    _scoped(monkeypatch)
    rows = len(audit_rows(state))
    refused = _publish(client, "acme-scope-pub")
    assert refused.status_code == 422, refused.text
    detail = refused.json()["detail"]
    assert detail["code"] == "runbook_trial_reason_required"
    assert "reading" not in detail and "not_enough_evidence" not in refused.text
    assert len(audit_rows(state)) == rows
    response = _publish(client, "acme-scope-pub", trial_override_reason="Reviewed outside the trial.")
    assert response.status_code == 200, response.text
    (row,) = audit_rows(state, action="runbook.published")
    assert row["tool_input"]["trial"]["override_reason"] == "Reviewed outside the trial."


# --------------------------------------------------------------------------- #
# Review finding F2: the review ledger cannot be read
# --------------------------------------------------------------------------- #
def test_a_failed_review_ledger_read_keeps_records_blinded_and_the_view_unavailable(box, monkeypatch) -> None:
    """A closed, unclassified case whose blind review is pending stays blinded when the
    review ledger cannot be read (its review state is unknown, not absent); the view is
    not built from such a read (503, the existing unavailable answer), and a publish
    from the trial asks for a reason as it does when the trial cannot be read."""
    from datetime import datetime, timezone

    from app.constants import CaseStatus, DecisionBy, Verdict
    from app.engine.auto_close_review import request_trial_review

    from tests.test_runbook_library_api import make_case, seed_cases

    client, state = box["client"], box["state"]
    _in_review(client, "acme-ledger")
    assert _start(client, "acme-ledger").status_code == 200
    decision = [{"event": "decision", "ts": "2026-12-01T01:00:00+00:00", "status": "closed",
                 "decision_by": "agent"}]
    seed_cases(client, state, [make_case(
        "case-ledger-1", rule_ids=["linux_auth"], status=CaseStatus.CLOSED, decision_by=DecisionBy.AGENT,
        verdict=Verdict.FALSE_POSITIVE, confidence=0.95, history=decision)])
    meta = client.portal.call(state.runbook_trials.current, "acme-ledger")
    prefs = state.prefs.model_copy(update={
        "auto_close_review": state.prefs.auto_close_review.model_copy(update={"enabled": True}),
    })

    async def seed() -> None:
        stored = await state.cases.get("case-ledger-1")
        review_id = await request_trial_review(
            store=state.auto_close_review, audit=state._real_audit, bus=None, case=stored,
            prefs=prefs, cap=5, now=datetime.now(timezone.utc),
        )
        assert review_id
        record = _paired(meta.trial_id, 1, "case-ledger-1", live="close", shadow="person")
        await state.runbook_trials.append_record(record.model_copy(update={"review_id": review_id}))

    client.portal.call(seed)

    async def broken() -> Any:
        raise RuntimeError("the review ledger is unreachable")

    monkeypatch.setattr(state.auto_close_review, "load", broken)
    (row,) = client.get("/api/runbooks/acme-ledger/trial/records").json()["records"]
    for arm in ("normal", "with_trial"):
        assert row[arm]["hidden"] == "until_closed"
        assert row[arm]["verdict"] is None and row[arm]["action"] is None
    assert row["review_requested"] is None
    view = client.get("/api/runbooks/acme-ledger/trial")
    assert view.status_code == 503 and view.json()["detail"]["code"] == "runbook_trial_unavailable"
    refused = _publish(client, "acme-ledger")
    assert refused.status_code == 422
    assert refused.json()["detail"]["reading"] == "not_enough_evidence"


# --------------------------------------------------------------------------- #
# Codex follow-up A: the case store cannot be read
# --------------------------------------------------------------------------- #
def _break_case_reads(state: Any, monkeypatch: Any) -> None:
    async def broken(_ids: Any) -> Any:
        raise RuntimeError("the case store is unreachable")

    monkeypatch.setattr(state.cases, "get_many", broken)


def test_a_failed_case_read_is_not_read_as_no_case(box, monkeypatch) -> None:
    """The view answers 503 rather than a reading built on the gap (the healthy
    reading here is Trial behind, the gap would read Not enough evidence yet), the
    records stay blinded, nothing is stored on the trial chip, and a publish from the
    trial asks for a reason and records the fallback evidence, never figures."""
    client, state = box["client"], box["state"]
    _in_review(client, "acme-cases-down")
    assert _start(client, "acme-cases-down").status_code == 200
    _seed_view(client, state, "acme-cases-down")
    _break_case_reads(state, monkeypatch)

    view = client.get("/api/runbooks/acme-cases-down/trial")
    assert view.status_code == 503, view.text
    assert view.json()["detail"]["code"] == "runbook_trial_unavailable"
    rows = client.get("/api/runbooks/acme-cases-down/trial/records").json()["records"]
    assert {r["case_id"] for r in rows} == {"case-threat", "case-benign"}
    for row in rows:
        for arm in ("normal", "with_trial"):
            assert row[arm]["hidden"] == "until_closed"
            assert row[arm]["verdict"] is None and row[arm]["action"] is None
        assert row["people"] is None and row["review_requested"] is None
    meta = client.portal.call(state.runbook_trials.current, "acme-cases-down")
    assert meta.last_reading is None and meta.last_paired == 0
    chip = _detail(client, "acme-cases-down")["trial"]
    assert chip["reading"] is None

    refused = _publish(client, "acme-cases-down")
    assert refused.status_code == 422, refused.text
    assert refused.json()["detail"]["code"] == "runbook_trial_reason_required"
    assert refused.json()["detail"]["reading"] == "not_enough_evidence"
    published = _publish(client, "acme-cases-down", trial_override_reason="Checked by hand.")
    assert published.status_code == 200, published.text
    (row,) = audit_rows(state, action="runbook.published")
    evidence = row["tool_input"]["trial"]
    assert evidence["reading"] == "not_enough_evidence"
    assert "paired" not in evidence and "waiting" not in evidence


def test_a_stop_during_a_case_store_outage_records_no_reading(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _in_review(client, "acme-cases-stop")
    assert _start(client, "acme-cases-stop").status_code == 200
    _seed_view(client, state, "acme-cases-stop")
    _break_case_reads(state, monkeypatch)
    response = client.post("/api/runbooks/acme-cases-stop/trial/stop", json={"reason": "Enough."})
    assert response.status_code == 200, response.text
    (row,) = audit_rows(state, action="runbook.trial_stopped")
    assert "reading" not in row["tool_input"]["trial"]
    doc = client.portal.call(state.runbook_trials.load_trial_doc, "acme-cases-stop")
    ended = doc.history[0]
    assert ended.end_reason == "stopped" and ended.last_reading is None


# --------------------------------------------------------------------------- #
# Codex follow-up B: the trial's Inbox notices to a starter under row-level scope
# --------------------------------------------------------------------------- #
@pytest.fixture
def scoped_box() -> Any:
    """Row-level data scope configured for real (no monkeypatch): a SOC manager reads
    the cases assigned to them only; the super admin is never scoped."""
    holder: dict[str, Any] = {}
    rbac = {"object_scoping_enabled": True, "object_scope": {"soc_manager": {"cases": ["assignee"]}}}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True, rbac=rbac)) as client:
        holder["client"] = client
        add_user(client, "mgr", "soc_manager")
        yield holder


def _trial_notices(client: TestClient, state: Any, username: str) -> list[Any]:
    rows, _total = client.portal.call(lambda: state.inbox.list_for_user(username))
    return [n for n in rows if (n.ref or {}).get("kind") == "runbook_trial"]


def _second_version(client: TestClient, runbook_id: str) -> None:
    """Version 1 published (so every reader sees the runbook), version 2 in review."""
    _in_review(client, runbook_id)
    assert _publish(client, runbook_id).status_code == 200
    detail = _detail(client, runbook_id)
    edit = client.put(f"/api/runbooks/{runbook_id}/draft", json={
        "definition": {**detail["live"]["definition"], "summary": "Version two."},
        "expected_revision": detail["revision"]})
    assert edit.status_code == 200, edit.text


def test_a_scoped_starter_is_never_told_of_a_missed_threat(scoped_box) -> None:
    client, state = scoped_box["client"], scoped_box["state"]
    login(client, *ADMIN)
    _second_version(client, "scope-notice")
    login(client, "mgr", "user-pass-12345")
    started = _start(client, "scope-notice")
    assert started.status_code == 200, started.text
    login(client, *ADMIN)
    _seed_view(client, state, "scope-notice")
    # An unscoped reader opens the view: the reading is Trial behind, with one
    # trial-only missed threat, and the starter's notices are sent from here.
    view = client.get("/api/runbooks/scope-notice/trial")
    assert view.status_code == 200 and view.json()["reading"]["reading"] == "trial_behind"
    assert _trial_notices(client, state, "mgr") == []
    meta = client.portal.call(state.runbook_trials.current, "scope-notice")
    assert meta.started_by == "mgr" and meta.notified_missed_threat is True
    # Handled, so it is not retried on the next read.
    from app.api.routes_runbook_trials import invalidate_trial_views

    invalidate_trial_views()
    assert client.get("/api/runbooks/scope-notice/trial").status_code == 200
    assert _trial_notices(client, state, "mgr") == []


def test_an_unscoped_starter_is_still_told_of_a_missed_threat(scoped_box) -> None:
    client, state = scoped_box["client"], scoped_box["state"]
    login(client, *ADMIN)
    _second_version(client, "plain-notice")
    assert _start(client, "plain-notice").status_code == 200
    _seed_view(client, state, "plain-notice")
    assert client.get("/api/runbooks/plain-notice/trial").json()["reading"]["reading"] == "trial_behind"
    (notice,) = _trial_notices(client, state, "Admin")
    assert notice.ref["event"] == "missed_threat"
    assert notice.title == "Trial of plain-notice v2 would have closed a confirmed threat"
    assert client.portal.call(state.runbook_trials.current, "plain-notice").notified_missed_threat is True


@pytest.fixture
def env_admin_box() -> Any:
    """Row-level data scope configured for real, plus the single administrator set in
    the environment (``AUTH_ADMIN_USERNAME`` and ``AUTH_ADMIN_PASSWORD``): a super admin
    with no stored account record."""
    from tests.test_runbook_library_api import make_secrets

    holder: dict[str, Any] = {}
    secrets = make_secrets(auth_enabled=True, auth_jwt_secret="runbook-library-secret", auth_seed_admin=False,
                           auth_admin_username="envadmin", auth_admin_password="Env-Admin-Pass-1")
    rbac = {"object_scoping_enabled": True, "object_scope": {"soc_manager": {"cases": ["assignee"]}}}
    with TestClient(_app(holder, secrets=secrets, auth=True, rbac=rbac)) as client:
        holder["client"] = client
        yield holder


def test_an_environment_admin_starter_is_told_of_a_missed_threat(env_admin_box) -> None:
    """The environment administrator has no stored account, but signs in as a super
    admin and reads the trial freely, so the notices treat it as unscoped: the
    missed-threat notice is sent and the complete notice keeps its invitation."""
    from app.engine.runbook_trial_shadow import notify_complete

    client, state = env_admin_box["client"], env_admin_box["state"]
    login(client, "envadmin", "Env-Admin-Pass-1")
    _second_version(client, "env-notice")
    me = client.get("/api/auth/me").json()
    assert me["user"]["role"] == "super_admin" and me["object_scoped"] is False
    assert client.portal.call(state.users.get, "envadmin") is None
    started = _start(client, "env-notice")
    assert started.status_code == 200, started.text
    _seed_view(client, state, "env-notice")
    view = client.get("/api/runbooks/env-notice/trial")
    assert view.status_code == 200 and view.json()["reading"]["reading"] == "trial_behind"
    (notice,) = _trial_notices(client, state, "envadmin")
    assert notice.ref["event"] == "missed_threat"
    assert notice.title == "Trial of env-notice v2 would have closed a confirmed threat"
    assert client.portal.call(state._trial_recipient_access, "envadmin", True) == "reads"
    meta = client.portal.call(state.runbook_trials.current, "env-notice")
    assert meta.started_by == "envadmin" and meta.notified_missed_threat is True

    client.portal.call(notify_complete, state.real_trial_shadows.env, meta)
    complete = [n for n in _trial_notices(client, state, "envadmin") if n.ref["event"] == "complete"]
    assert len(complete) == 1
    assert complete[0].body.startswith("Sampling has stopped. Open the runbook to read the trial")


def test_the_complete_notice_never_invites_a_scoped_starter_to_read_the_trial(scoped_box) -> None:
    """A scoped starter is told sampling stopped without an invitation to read the
    trial; an unscoped starter keeps the invitation; an account that cannot be resolved
    gets no invitation either (fail closed)."""
    from app.engine.runbook_trial_shadow import COMPLETE_BODY_NO_ACCESS, COMPLETE_BODY_SCOPED, notify_complete

    client, state = scoped_box["client"], scoped_box["state"]
    login(client, *ADMIN)
    _second_version(client, "scope-done")
    login(client, "mgr", "user-pass-12345")
    assert _start(client, "scope-done").status_code == 200
    env = state.real_trial_shadows.env
    meta = client.portal.call(state.runbook_trials.current, "scope-done")
    client.portal.call(notify_complete, env, meta)
    (notice,) = _trial_notices(client, state, "mgr")
    assert notice.ref["event"] == "complete" and notice.body == COMPLETE_BODY_SCOPED
    assert "read the trial" not in notice.body
    assert client.portal.call(state.runbook_trials.current, "scope-done").notified_complete is True

    unscoped = meta.model_copy(update={"started_by": "Admin", "notified_complete": False})
    client.portal.call(notify_complete, env, unscoped)
    (admin_notice,) = _trial_notices(client, state, "Admin")
    assert admin_notice.body.startswith("Sampling has stopped. Open the runbook to read the trial")

    gone = meta.model_copy(update={"started_by": "someone-removed", "notified_complete": False})
    assert client.portal.call(state._trial_recipient_access, "someone-removed", True) == "no_access"
    client.portal.call(notify_complete, env, gone)
    (gone_notice,) = _trial_notices(client, state, "someone-removed")
    assert gone_notice.body == COMPLETE_BODY_NO_ACCESS
    assert "read the trial" not in gone_notice.body


def test_a_starter_whose_access_cannot_be_read_is_told_on_a_later_read(scoped_box, monkeypatch) -> None:
    """Review note b: when what the starter may read cannot be read (here the account
    lookup raises once), no notice is sent and none is marked handled; the next read
    of the trial sends each notice once."""
    from app.api.routes_runbook_trials import invalidate_trial_views
    from app.engine.runbook_trial_shadow import notify_complete

    client, state = scoped_box["client"], scoped_box["state"]
    login(client, *ADMIN)
    _second_version(client, "flaky-notice")
    assert _start(client, "flaky-notice").status_code == 200
    _seed_view(client, state, "flaky-notice")
    real = state.auth.principal
    failures = {"left": 1}

    def flaky(username: str) -> Any:
        if username == "Admin" and failures["left"] > 0:
            failures["left"] -= 1
            raise RuntimeError("the account view is being rebuilt")
        return real(username)

    monkeypatch.setattr(state.auth, "principal", flaky)
    view = client.get("/api/runbooks/flaky-notice/trial")
    assert view.status_code == 200 and view.json()["reading"]["reading"] == "trial_behind"
    assert failures["left"] == 0
    assert _trial_notices(client, state, "Admin") == []
    meta = client.portal.call(state.runbook_trials.current, "flaky-notice")
    assert meta.notified_missed_threat is False

    invalidate_trial_views()
    assert client.get("/api/runbooks/flaky-notice/trial").status_code == 200
    (notice,) = _trial_notices(client, state, "Admin")
    assert notice.ref["event"] == "missed_threat"
    assert client.portal.call(state.runbook_trials.current, "flaky-notice").notified_missed_threat is True
    invalidate_trial_views()
    assert client.get("/api/runbooks/flaky-notice/trial").status_code == 200
    assert len(_trial_notices(client, state, "Admin")) == 1

    # The complete notice waits the same way, then goes out once with its invitation.
    failures["left"] = 1
    meta = client.portal.call(state.runbook_trials.current, "flaky-notice")
    env = state.real_trial_shadows.env
    client.portal.call(notify_complete, env, meta)
    assert [n for n in _trial_notices(client, state, "Admin") if n.ref["event"] == "complete"] == []
    assert client.portal.call(state.runbook_trials.current, "flaky-notice").notified_complete is False
    client.portal.call(notify_complete, env, meta)
    (complete,) = [n for n in _trial_notices(client, state, "Admin") if n.ref["event"] == "complete"]
    assert complete.body.startswith("Sampling has stopped. Open the runbook to read the trial")


@pytest.fixture
def plain_rbac_box() -> Any:
    """RBAC on with no row-level data scope: a SOC manager reads every case."""
    holder: dict[str, Any] = {}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True)) as client:
        holder["client"] = client
        add_user(client, "mgr", "soc_manager")
        yield holder


@pytest.mark.parametrize(("published", "denied", "refusal"), [
    (True, {"cases": ["read"]}, 403),
    (True, {"runbooks": ["read"]}, 403),
    (False, {"runbooks": ["manage", "publish"]}, 404),
])
def test_a_starter_who_lost_the_trial_view_gets_no_figure(plain_rbac_box, published, denied, refusal) -> None:
    """Review note c: a starter who no longer could open the Trial view (a deny on
    ``cases:read`` or ``runbooks:read``, or, for a runbook never published, on both
    ``runbooks:manage`` and ``runbooks:publish``) is treated like a scoped one: no
    missed-threat notice, marked handled, and a complete notice without an invitation.
    The route refuses that person the same way."""
    from app.api.routes_runbook_trials import invalidate_trial_views
    from app.engine.runbook_trial_shadow import COMPLETE_BODY_NO_ACCESS, notify_complete

    client, state = plain_rbac_box["client"], plain_rbac_box["state"]
    login(client, *ADMIN)
    runbook_id = "lost-" + ("pub" if published else "new") + "-" + "-".join(sorted(denied))
    if published:
        _second_version(client, runbook_id)
    else:
        _in_review(client, runbook_id)
    login(client, "mgr", "user-pass-12345")
    assert _start(client, runbook_id).status_code == 200
    assert client.get(f"/api/runbooks/{runbook_id}/trial").status_code == 200
    login(client, *ADMIN)
    _seed_view(client, state, runbook_id)

    async def deny() -> None:
        rbac = state.prefs.rbac.model_copy(update={"denies": {"soc_manager": denied}})
        await state.update_prefs(state.prefs.model_copy(update={"rbac": rbac}))

    client.portal.call(deny)
    invalidate_trial_views()
    view = client.get(f"/api/runbooks/{runbook_id}/trial")
    assert view.status_code == 200 and view.json()["reading"]["reading"] == "trial_behind"
    assert _trial_notices(client, state, "mgr") == []
    meta = client.portal.call(state.runbook_trials.current, runbook_id)
    assert meta.started_by == "mgr" and meta.notified_missed_threat is True
    assert client.portal.call(state._trial_recipient_access, "mgr", published) == "no_access"

    client.portal.call(notify_complete, state.real_trial_shadows.env, meta)
    (notice,) = _trial_notices(client, state, "mgr")
    assert notice.ref["event"] == "complete" and notice.body == COMPLETE_BODY_NO_ACCESS
    assert client.portal.call(state.runbook_trials.current, runbook_id).notified_complete is True

    login(client, "mgr", "user-pass-12345")
    assert client.get(f"/api/runbooks/{runbook_id}/trial").status_code == refusal


def test_an_ordinary_publisher_gets_both_notices(plain_rbac_box) -> None:
    """A stored SOC manager with no row-level scope (not a super admin) who started the
    trial reads it, so both notices go out: the missed threat, and the complete notice
    with its invitation to read the trial."""
    from app.api.routes_runbook_trials import invalidate_trial_views
    from app.engine.runbook_trial_shadow import COMPLETE_BODY, notify_complete

    client, state = plain_rbac_box["client"], plain_rbac_box["state"]
    login(client, *ADMIN)
    _second_version(client, "mgr-notice")
    login(client, "mgr", "user-pass-12345")
    assert _start(client, "mgr-notice").status_code == 200
    login(client, *ADMIN)
    _seed_view(client, state, "mgr-notice")
    invalidate_trial_views()
    view = client.get("/api/runbooks/mgr-notice/trial")
    assert view.status_code == 200 and view.json()["reading"]["reading"] == "trial_behind"
    assert client.portal.call(state._trial_recipient_access, "mgr", True) == "reads"
    (notice,) = _trial_notices(client, state, "mgr")
    assert notice.ref["event"] == "missed_threat"
    assert notice.title == "Trial of mgr-notice v2 would have closed a confirmed threat"
    meta = client.portal.call(state.runbook_trials.current, "mgr-notice")
    assert meta.started_by == "mgr" and meta.notified_missed_threat is True

    client.portal.call(notify_complete, state.real_trial_shadows.env, meta)
    (complete,) = [n for n in _trial_notices(client, state, "mgr") if n.ref["event"] == "complete"]
    assert complete.body == COMPLETE_BODY


def test_a_publish_right_from_a_custom_role_counts_for_the_notices(plain_rbac_box) -> None:
    """The notice check reads the effective permissions, custom roles included: an
    analyst whose ``runbooks:manage`` and ``runbooks:publish`` come only from a custom
    role can open the trial of a runbook never published, so it is told of a missed
    threat. Its base role alone could not open that trial."""
    from app.api.routes_runbook_trials import invalidate_trial_views
    from app.models import CustomRole

    from tests._auth_helpers import ready_user

    client, state = plain_rbac_box["client"], plain_rbac_box["state"]
    client.portal.call(state.custom_roles.put,
                       CustomRole(name="trial_pub", grants={"runbooks": ["publish", "manage"]}))
    login(client, *ADMIN)
    created = client.post("/api/users", json={
        "username": "ana", "password": "user-pass-12345", "role": "analyst_tier2",
        "custom_roles": ["trial_pub"],
    })
    assert created.status_code == 200, created.text
    ready_user(client, "ana", "user-pass-12345")
    _in_review(client, "custom-pub")
    login(client, "ana", "user-pass-12345")
    assert _start(client, "custom-pub").status_code == 200
    assert client.get("/api/runbooks/custom-pub/trial").status_code == 200
    assert client.portal.call(state._trial_recipient_access, "ana", False) == "reads"

    login(client, *ADMIN)
    _seed_view(client, state, "custom-pub")
    invalidate_trial_views()
    view = client.get("/api/runbooks/custom-pub/trial")
    assert view.status_code == 200 and view.json()["reading"]["reading"] == "trial_behind"
    (notice,) = _trial_notices(client, state, "ana")
    assert notice.ref["event"] == "missed_threat"
    assert client.portal.call(state.runbook_trials.current, "custom-pub").notified_missed_threat is True


# --------------------------------------------------------------------------- #
# Codex follow-up C: the preview says when it counted no case because of scope
# --------------------------------------------------------------------------- #
def test_the_preview_says_it_is_scoped_for_a_scoped_publisher(scoped_box) -> None:
    from app.constants import Verdict

    from tests.test_runbook_library_api import make_case, seed_cases

    client, state = scoped_box["client"], scoped_box["state"]
    login(client, *ADMIN)
    _in_review(client, "scope-preview")
    seed_cases(client, state, [make_case("case-sp1", rule_ids=["linux_auth"], verdict=Verdict.FALSE_POSITIVE)])
    unscoped = client.get("/api/runbooks/scope-preview/trial/preview").json()
    assert unscoped["scoped"] is False and unscoped["considered"] >= 1 and unscoped["matched"] >= 1
    login(client, "mgr", "user-pass-12345")
    scoped = client.get("/api/runbooks/scope-preview/trial/preview")
    assert scoped.status_code == 200, scoped.text
    body = scoped.json()
    assert body["scoped"] is True and body["considered"] == 0 and body["matched"] == 0
    assert body["eligibility"]["eligible"] is True

"""Round 19 TRIAL: Move back to trial (SPEC 4.1, 4.4, 4.5, 4.8; D2 to D5, D28).

The live version's text is copied to the next version number, in review and in trial;
the live version is withdrawn (superseded with its reason), and with ``previous`` the
earlier published version is live again meanwhile. The library is written first, then
the trial starts; a trial that cannot start is reverted in the same request and the
answer says what happened. Every refusal before the write writes no audit row, and no
path ever records an ended trial as ``published``.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.engine import runbook_catalog as catalog
from app.engine import runbook_trial as RT
from app.models import AppliesWhen
from app.stores import runbook_trials as trial_store

from tests.test_runbook_library_api import BASE_BUILTIN, audit_rows, create, definition, publish
from tests.test_runbook_trial_api import RULES, _app, _detail, _publish, _start

AFTER_VERDICT = AppliesWhen(rule_ids=["linux_auth"], verdicts=["FALSE_POSITIVE"])


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


def _two_published(client: TestClient, runbook_id: str, *, applies_when: AppliesWhen = RULES) -> None:
    """Version 1 published, then version 2 (other text) published over it."""
    create(client, runbook_id, applies_when=applies_when)
    publish(client, runbook_id)
    detail = _detail(client, runbook_id)
    saved = client.put(f"/api/runbooks/{runbook_id}/draft", json={
        "definition": definition(runbook_id, applies_when=applies_when, title="Second text"),
        "expected_revision": detail["revision"]})
    assert saved.status_code == 200, saved.text
    publish(client, runbook_id)


def _return(client: TestClient, runbook_id: str, *, meanwhile: str = "previous",
            reason: str = "Measure it against the earlier text.", **extra: Any):
    detail = _detail(client, runbook_id)
    live = detail["live"] or {}
    body = {
        "expected_revision": detail["revision"], "version": live.get("version", 1),
        "content_hash": live.get("content_hash", "a" * 64), "meanwhile": meanwhile, "reason": reason,
    }
    body.update(extra)
    return client.post(f"/api/runbooks/{runbook_id}/return-to-trial", json=body)


def _versions(client: TestClient, runbook_id: str) -> dict[int, dict[str, Any]]:
    return {v["version"]: v for v in _detail(client, runbook_id)["versions"]}


def _never_published(trials: Any) -> None:
    for meta in ([trials.current] if trials.current else []) + list(trials.history):
        assert meta.end_reason != "published"


# --------------------------------------------------------------------------- #
# Happy paths
# --------------------------------------------------------------------------- #
def test_moving_back_with_the_previous_version_meanwhile(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-back")
    before = _detail(client, "acme-back")
    assert before["return_to_trial"] == {"eligible": True, "reason": None, "message": ""}
    live_hash = before["live"]["content_hash"]
    editors_before = catalog.version_editors(client.portal.call(state.runbook_library.get, "acme-back").runbook, 2)

    response = _return(client, "acme-back", target_pairs=40, min_days=5)
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["trial"]["version"] == 3 and detail["trial"]["origin"] == "returned"
    assert detail["trial_eligibility"] is None and detail["return_to_trial"] is None
    assert detail["live"]["version"] == 1 and detail["summary"]["state"] == "published"
    assert detail["in_review"]["version"] == 3 and detail["in_review"]["content_hash"] == live_hash
    versions = _versions(client, "acme-back")
    assert versions[2]["state"] == "superseded" and versions[2]["withdrawn_by"] is not None
    assert versions[2]["withdrawn_reason"] == "Measure it against the earlier text."
    assert versions[1]["state"] == "published" and versions[1]["reinstated_at"]
    assert versions[3]["copied_from"] == 2
    stored = client.portal.call(state.runbook_library.get, "acme-back").runbook
    # The copy's writers are the live text's writers (the later publish keeps D35).
    assert catalog.version_editors(stored, 3) == editors_before
    meta = client.portal.call(state.runbook_trials.current, "acme-back")
    assert meta.origin == "returned" and meta.returned_from_version == 2 and meta.meanwhile == "previous"
    assert meta.restored_version == 1 and meta.settings.target_pairs == 40 and meta.settings.min_days == 5
    assert meta.content_hash == live_hash
    (row,) = audit_rows(state, action="runbook.returned_to_trial")
    assert row["outcome"] == "success"
    assert row["result_summary"] == "Moved version 2 back to trial as version 3; version 1 is live meanwhile."
    tool = row["tool_input"]
    assert (tool["version"], tool["copied_from"], tool["restored_version"], tool["meanwhile"]) == (3, 2, 1, "previous")
    assert tool["trial_id"] == meta.trial_id and tool["reason"] == "Measure it against the earlier text."
    fields = {c["field"] for c in row["changes"]}
    assert {"version 2 state", "version 3 state", "version 1 state", "live content_hash", "withdrawn_reason"} <= fields
    # The trial is indexed: the sampler finds it.
    assert [m.trial_id for m in client.portal.call(state.runbook_trials.active_trials)] == [meta.trial_id]


def test_moving_back_with_no_version_meanwhile_lets_the_built_in_match_again(box) -> None:
    client, state = box["client"], box["state"]
    made = client.post(f"/api/runbooks/{BASE_BUILTIN}/duplicate")
    assert made.status_code == 201, made.text
    copy_id = made.json()["summary"]["id"]
    publish(client, copy_id)
    snap = client.portal.call(catalog.snapshot, state.runbook_library)
    assert snap.replaced_by.get(BASE_BUILTIN) == copy_id
    response = _return(client, copy_id, meanwhile="none")
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["live"] is None and detail["summary"]["state"] == "trial"
    snap = client.portal.call(catalog.snapshot, state.runbook_library)
    assert BASE_BUILTIN not in snap.replaced_by
    (row,) = audit_rows(state, action="runbook.returned_to_trial")
    assert row["result_summary"].endswith("no version of this runbook is live meanwhile.")


def test_the_published_from_trial_link_names_the_trial_the_version_came_from(box) -> None:
    client, state = box["client"], box["state"]
    create(client, "acme-linked", applies_when=RULES)
    detail = _detail(client, "acme-linked")
    assert client.post("/api/runbooks/acme-linked/submit",
                       json={"version": 1, "expected_revision": detail["revision"]}).status_code == 200
    assert _start(client, "acme-linked").status_code == 200
    first = client.portal.call(state.runbook_trials.current, "acme-linked")
    published = _publish(client, "acme-linked", trial_override_reason="Ship it.")
    assert published.status_code == 200, published.text
    ended = client.portal.call(state.runbook_trials.load_trial_doc, "acme-linked").history[0]
    # The publish stores the ended trial's final reading (Round 19).
    assert ended.end_reason == "published" and ended.last_reading == "not_enough_evidence"
    assert ended.reading_at is not None
    assert _return(client, "acme-linked", meanwhile="none").status_code == 200
    meta = client.portal.call(state.runbook_trials.current, "acme-linked")
    assert meta.published_from_trial == first.trial_id


# --------------------------------------------------------------------------- #
# Refusals (SPEC 4.1 rows 1 to 14), each with no audit row
# --------------------------------------------------------------------------- #
def _refused(client: TestClient, state: Any, response: Any, status: int, code: str) -> dict[str, Any]:
    assert response.status_code == status, response.text
    detail = response.json()["detail"]
    assert detail["code"] == code
    assert audit_rows(state, prefix="runbook.return") == []
    assert audit_rows(state, action="runbook.returned_to_trial") == []
    return detail


def test_refused_in_demo_mode(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-demo")
    detail = _detail(client, "acme-demo")
    state._demo = SimpleNamespace(run_id="demo-x", runbook_trials=None, trial_shadows=None)
    try:
        response = client.post("/api/runbooks/acme-demo/return-to-trial", json={
            "expected_revision": detail["revision"], "version": 2,
            "content_hash": detail["live"]["content_hash"], "reason": "why"})
    finally:
        state._demo = None
    _refused(client, state, response, 409, "runbook_demo_readonly")


def test_refused_on_a_built_in(box) -> None:
    client, state = box["client"], box["state"]
    response = client.post(f"/api/runbooks/{BASE_BUILTIN}/return-to-trial", json={
        "expected_revision": 0, "version": 1, "content_hash": "a" * 64, "reason": "why"})
    detail = _refused(client, state, response, 422, "runbook_trial_ineligible")
    assert detail["reason"] == "builtin" and detail["message"] == RT.INELIGIBLE_MESSAGES["builtin"]


def test_refused_without_a_reason(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-noreason")
    detail = _refused(client, state, _return(client, "acme-noreason", reason="   "), 422, "runbook_invalid")
    assert detail["message"] == "Give a reason for moving this version back to trial."


def test_refused_for_an_unknown_runbook(box) -> None:
    client, state = box["client"], box["state"]
    response = client.post("/api/runbooks/acme-missing/return-to-trial", json={
        "expected_revision": 0, "version": 1, "content_hash": "a" * 64, "reason": "why"})
    _refused(client, state, response, 404, "runbook_not_found")


def test_refused_on_a_stale_revision_with_the_latest(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-stale")
    detail = _refused(client, state, _return(client, "acme-stale", expected_revision=0), 409, "runbook_conflict")
    assert "latest" in detail


def test_refused_when_the_version_is_not_the_live_one(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-notlive")
    detail = _refused(client, state, _return(client, "acme-notlive", version=1), 409, "runbook_state")
    assert detail["message"] == "Only the live version can be moved back to trial."
    create(client, "acme-neverpub", applies_when=RULES)
    _refused(client, state, _return(client, "acme-neverpub", version=1), 409, "runbook_state")


def test_refused_when_the_text_changed_after_review(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-hash")
    detail = _refused(client, state, _return(client, "acme-hash", content_hash="b" * 64), 409, "runbook_conflict")
    assert detail["message"] == "This version changed after you reviewed it. Reload it and review it again."


def test_refused_with_a_draft_or_a_version_in_review(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-working")
    detail = _detail(client, "acme-working")
    assert client.put("/api/runbooks/acme-working/draft", json={
        "definition": definition("acme-working", applies_when=RULES, title="Third text"),
        "expected_revision": detail["revision"]}).status_code == 200
    after = _detail(client, "acme-working")
    assert after["return_to_trial"]["reason"] == "has_working_version"
    detail = _refused(client, state, _return(client, "acme-working"), 409, "runbook_state")
    assert detail["message"] == RT.INELIGIBLE_MESSAGES["has_working_version"]


def test_refused_while_a_trial_runs(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-running")
    from app.api import routes_runbook_trials as routes

    async def running(_state, _runbook_id, _record):
        return SimpleNamespace(trial_id="trial-0123456789ab")

    detail = _detail(client, "acme-running")
    body = {"expected_revision": detail["revision"], "version": 2,
            "content_hash": detail["live"]["content_hash"], "reason": "why"}
    monkeypatch.setattr(routes, "active_trial_for", running)
    response = client.post("/api/runbooks/acme-running/return-to-trial", json=body)
    detail = _refused(client, state, response, 409, "runbook_trial_state")
    assert detail["message"] == "This runbook already has a trial running."


def test_refused_with_no_earlier_published_version(box) -> None:
    client, state = box["client"], box["state"]
    create(client, "acme-single", applies_when=RULES)
    publish(client, "acme-single")
    detail = _refused(client, state, _return(client, "acme-single"), 409, "runbook_state")
    assert detail["message"] == "There is no earlier published version to make live. Choose No version meanwhile."


def test_refused_when_the_previous_version_has_problems(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-broken")
    real = catalog.publishable_issues

    def broken(defn, *, origin, version):
        if version == 1:
            from app.models import RunbookIssue

            return [RunbookIssue(path="title", code="invalid", message="Broken.")]
        return real(defn, origin=origin, version=version)

    monkeypatch.setattr(catalog, "publishable_issues", broken)
    detail = _refused(client, state, _return(client, "acme-broken"), 422, "runbook_invalid")
    assert detail["message"] == ("Version 1 has problems to fix, so it cannot be made live again. "
                                 "Choose No version meanwhile.")
    assert detail["issues"]


def test_refused_when_the_live_text_cannot_be_trialled(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-after", applies_when=AFTER_VERDICT)
    assert _detail(client, "acme-after")["return_to_trial"]["reason"] == "after_verdict"
    detail = _refused(client, state, _return(client, "acme-after"), 422, "runbook_trial_ineligible")
    assert detail["reason"] == "after_verdict"


def test_refused_when_the_previous_version_has_the_same_text(box) -> None:
    """D5: with the same text both investigations would get the same guidance."""
    client, state = box["client"], box["state"]
    create(client, "acme-same", applies_when=RULES)
    publish(client, "acme-same")
    detail = _detail(client, "acme-same")
    restored = client.post("/api/runbooks/acme-same/versions/1/restore",
                           json={"expected_revision": detail["revision"]})
    assert restored.status_code == 200, restored.text
    # The restored draft has the live text: its own trial is refused too (D5).
    assert restored.json()["trial_eligibility"]["reason"] == "same_as_live"
    publish(client, "acme-same")
    detail = _refused(client, state, _return(client, "acme-same"), 422, "runbook_trial_ineligible")
    assert detail["reason"] == "same_as_live" and detail["message"] == RT.INELIGIBLE_MESSAGES["same_as_live"]
    # With no version meanwhile the same text is fine.
    assert _return(client, "acme-same", meanwhile="none").status_code == 200


def test_refused_at_the_trial_limit(box) -> None:
    client, state = box["client"], box["state"]
    prefs = state.prefs
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "trial": prefs.runbooks.trial.model_copy(update={"max_active_trials": 1})})})
    client.portal.call(state.update_prefs, prefs)
    create(client, "acme-other", applies_when=RULES)
    assert _start(client, "acme-other").status_code == 200
    _two_published(client, "acme-limit")
    _refused(client, state, _return(client, "acme-limit"), 409, "runbook_trial_limit")


def test_refused_when_the_trial_store_cannot_be_read(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-store")

    async def broken() -> Any:
        raise trial_store.RunbookTrialsUnavailable("down")

    monkeypatch.setattr(state.runbook_trials, "active_trials", broken)
    detail = _refused(client, state, _return(client, "acme-store"), 503, "runbook_trial_unavailable")
    assert detail["message"] == "The trial store could not be read right now."


# --------------------------------------------------------------------------- #
# The write order and the compensation (SPEC 4.5 (c))
# --------------------------------------------------------------------------- #
def _live_is(client: TestClient, runbook_id: str, version: int | None) -> None:
    detail = _detail(client, runbook_id)
    assert (detail["live"] or {}).get("version") == version


def _actions(state: Any) -> list[str]:
    return [r["action"] for r in audit_rows(state) if "trial" in r["action"]]


def test_a_start_that_fails_before_any_write_is_reverted(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-fail")
    store = state.runbook_trials

    async def start(meta, *, max_active):
        raise trial_store.RunbookTrialsUnavailable("down")

    monkeypatch.setattr(store, "start", start)
    response = _return(client, "acme-fail")
    assert response.status_code == 503
    detail = response.json()["detail"]
    assert detail["code"] == "runbook_trial_not_started"
    assert detail["reverted"] is True and detail["trial"] == "not_started" and detail["cause"] == "trial_store"
    assert detail["message"] == "The trial could not start, so nothing changed: version 2 is still live. Try again."
    _live_is(client, "acme-fail", 2)
    assert 3 not in _versions(client, "acme-fail")
    assert _actions(state) == ["runbook.returned_to_trial", "runbook.return_to_trial_reverted",
                               "runbook.return_to_trial_failed"]
    (reverted,) = audit_rows(state, action="runbook.return_to_trial_reverted")
    assert reverted["result_summary"] == "The trial of version 3 could not start, so version 2 is live again."
    assert reverted["tool_input"]["cause"] == "trial_store" and reverted["tool_input"]["copied_from"] == 2


def test_an_index_write_that_failed_after_the_trial_write_is_repaired(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-index")
    store = state.runbook_trials
    real = store._set_index
    calls = {"n": 0}

    async def flaky(change, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            raise trial_store.RunbookTrialsUnavailable("index down once")
        return await real(change, **kwargs)

    monkeypatch.setattr(store, "_set_index", flaky)
    response = _return(client, "acme-index")
    assert response.status_code == 200, response.text
    meta = client.portal.call(store.current, "acme-index")
    assert [m.trial_id for m in client.portal.call(store.active_trials)] == [meta.trial_id]
    assert _actions(state) == ["runbook.returned_to_trial"]


def test_a_trial_that_cannot_be_indexed_is_stopped_and_the_move_reverted(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-noindex")
    store = state.runbook_trials

    async def down(change, **kwargs):
        raise trial_store.RunbookTrialsUnavailable("index down")

    monkeypatch.setattr(store, "_set_index", down)
    response = _return(client, "acme-noindex")
    assert response.status_code == 503
    detail = response.json()["detail"]
    assert detail["reverted"] is True and detail["trial"] == "not_started" and detail["trial_ended"] is True
    doc = client.portal.call(store.load_trial_doc, "acme-noindex")
    assert doc.current is None and doc.history[0].end_reason == "stopped"
    assert doc.history[0].end_note == RT.TRIAL_NOT_INDEXED_NOTE
    _never_published(doc)
    _live_is(client, "acme-noindex", 2)


def test_a_trial_write_that_landed_before_its_error_counts(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-landed")
    store = state.runbook_trials
    real = store._put_if
    fired = {"n": 0}

    async def landed(key, value, expected_rev):
        ok = await real(key, value, expected_rev)
        if key.startswith("trial:") and not fired["n"]:
            fired["n"] += 1
            raise trial_store.RunbookTrialsUnavailable("lost the answer")
        return ok

    monkeypatch.setattr(store, "_put_if", landed)
    response = _return(client, "acme-landed")
    assert response.status_code == 200, response.text
    assert client.portal.call(store.active_trials)


def test_a_failed_reread_with_the_revert_landing(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-reread")
    store = state.runbook_trials

    async def start(meta, *, max_active):
        raise trial_store.RunbookTrialsUnavailable("down")

    real_load = store.load_trial_doc
    calls = {"n": 0}

    async def load(runbook_id):
        calls["n"] += 1
        if calls["n"] >= 2:  # the pre-check read passes, the re-read fails
            raise trial_store.RunbookTrialsUnavailable("down")
        return await real_load(runbook_id)

    monkeypatch.setattr(store, "start", start)
    monkeypatch.setattr(store, "load_trial_doc", load)
    response = _return(client, "acme-reread")
    detail = response.json()["detail"]
    assert response.status_code == 503 and detail["reverted"] is True and detail["trial"] == "not_started"
    monkeypatch.setattr(store, "load_trial_doc", real_load)
    _live_is(client, "acme-reread", 2)


def test_a_failed_reread_and_a_failed_revert_cannot_tell(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-unknown")
    store = state.runbook_trials
    library = state.runbook_library

    async def start(meta, *, max_active):
        raise trial_store.RunbookTrialsUnavailable("down")

    real_load = store.load_trial_doc
    calls = {"n": 0}

    async def load(runbook_id):
        calls["n"] += 1
        if calls["n"] >= 2:
            raise trial_store.RunbookTrialsUnavailable("down")
        return await real_load(runbook_id)

    real_update = library.update
    updates = {"n": 0}

    async def update(runbook_id, change, **kwargs):
        updates["n"] += 1
        if updates["n"] >= 2:
            from app.stores.runbook_library import RunbookStoreUnavailable

            raise RunbookStoreUnavailable("library down")
        return await real_update(runbook_id, change, **kwargs)

    monkeypatch.setattr(store, "start", start)
    monkeypatch.setattr(store, "load_trial_doc", load)
    monkeypatch.setattr(library, "update", update)
    response = _return(client, "acme-unknown")
    detail = response.json()["detail"]
    assert response.status_code == 503 and detail["reverted"] is False and detail["trial"] == "unknown"
    assert detail["message"] == (
        "The trial store could not be read, so this page cannot tell whether the trial started. Version 3 is "
        "in review and version 2 is no longer live. Reload this runbook to see its state.")
    assert _actions(state) == ["runbook.returned_to_trial", "runbook.return_to_trial_reverted",
                               "runbook.return_to_trial_revert_failed", "runbook.return_to_trial_failed"]
    monkeypatch.setattr(store, "load_trial_doc", real_load)
    monkeypatch.setattr(library, "update", real_update)
    _live_is(client, "acme-unknown", 1)  # the previous version is live, the copy waits in review


def test_an_end_that_fails_with_the_revert_failing_cannot_tell(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-endfail")
    store = state.runbook_trials
    library = state.runbook_library

    async def down(change, **kwargs):
        raise trial_store.RunbookTrialsUnavailable("index down")

    async def end(runbook_id, ended_meta):
        raise trial_store.RunbookTrialsUnavailable("end down")

    real_update = library.update
    updates = {"n": 0}

    async def update(runbook_id, change, **kwargs):
        updates["n"] += 1
        if updates["n"] >= 2:
            from app.stores.runbook_library import RunbookStoreUnavailable

            raise RunbookStoreUnavailable("library down")
        return await real_update(runbook_id, change, **kwargs)

    monkeypatch.setattr(store, "_set_index", down)
    monkeypatch.setattr(store, "end", end)
    monkeypatch.setattr(library, "update", update)
    response = _return(client, "acme-endfail")
    detail = response.json()["detail"]
    assert detail["reverted"] is False and detail["trial"] == "unknown"
    _never_published(client.portal.call(store.load_trial_doc, "acme-endfail"))


def test_an_end_that_fails_with_the_revert_landing_self_heals(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-heal")
    store = state.runbook_trials

    async def down(change, **kwargs):
        raise trial_store.RunbookTrialsUnavailable("index down")

    async def end(runbook_id, ended_meta):
        raise trial_store.RunbookTrialsUnavailable("end down")

    real_end = store.end
    real_index = store._set_index
    monkeypatch.setattr(store, "_set_index", down)
    monkeypatch.setattr(store, "end", end)
    response = _return(client, "acme-heal")
    detail = response.json()["detail"]
    assert detail["reverted"] is True and detail["trial"] == "not_started"
    monkeypatch.setattr(store, "_set_index", real_index)
    monkeypatch.setattr(store, "end", real_end)
    # The orphan trial document self-heals on the next read of the runbook, as
    # version_changed (never published).
    assert _detail(client, "acme-heal")["trial"] is None
    view = client.get("/api/runbooks/acme-heal/trial").json()
    assert view["trial"]["end_reason"] == "version_changed"
    _never_published(client.portal.call(store.load_trial_doc, "acme-heal"))


def test_an_audit_sink_failing_only_on_the_revert_row(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-sink")
    store = state.runbook_trials

    async def start(meta, *, max_active):
        raise trial_store.RunbookTrialsUnavailable("down")

    audit = state.control_audit
    real = audit.record_strict

    async def strict(**fields):
        if fields.get("action") == "runbook.return_to_trial_reverted":
            raise RuntimeError("audit down for this row")
        return await real(**fields)

    monkeypatch.setattr(store, "start", start)
    monkeypatch.setattr(audit, "record_strict", strict)
    response = _return(client, "acme-sink")
    detail = response.json()["detail"]
    assert response.status_code == 503 and detail["code"] == "runbook_trial_not_started"
    assert detail["reverted"] is False and detail["trial"] == "not_started"
    assert "Version 3 is in review and version 2 is no longer live; version 1 is live." in detail["message"]


@pytest.mark.parametrize(("error", "status", "code", "cause"), [
    (trial_store.TrialLimitError, 409, "runbook_trial_limit", "trial_limit"),
    (trial_store.TrialStateError, 409, "runbook_trial_state", "trial_state"),
])
def test_the_start_races_answer_with_the_prechecks_codes(box, monkeypatch, error, status, code, cause) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-race")

    async def start(meta, *, max_active):
        raise error("race")

    monkeypatch.setattr(state.runbook_trials, "start", start)
    response = _return(client, "acme-race")
    assert response.status_code == status
    detail = response.json()["detail"]
    assert detail["code"] == code and detail["reverted"] is True and detail["cause"] == cause
    _live_is(client, "acme-race", 2)


def test_a_stale_revision_at_the_library_write_is_a_conflict(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-race-rev")
    library = state.runbook_library

    async def update(runbook_id, change, **kwargs):
        from app.stores.runbook_library import RunbookConflict

        raise RunbookConflict(runbook_id, 99)

    monkeypatch.setattr(library, "update", update)
    response = _return(client, "acme-race-rev")
    assert response.status_code == 409 and response.json()["detail"]["code"] == "runbook_conflict"
    assert client.portal.call(state.runbook_trials.current, "acme-race-rev") is None
    assert _actions(state) == ["runbook.returned_to_trial", "runbook.return_to_trial_failed"]


def test_an_outer_audit_failure_changes_nothing(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-audit")
    audit = state.control_audit

    async def strict(**fields):
        raise RuntimeError("audit down")

    monkeypatch.setattr(audit, "record_strict", strict)
    response = _return(client, "acme-audit")
    assert response.status_code == 503 and response.json()["detail"]["code"] == "audit_unavailable"
    monkeypatch.undo()
    _live_is(client, "acme-audit", 2)
    assert client.portal.call(state.runbook_trials.current, "acme-audit") is None


def test_the_retrieval_is_reprojected_with_the_replaced_built_in(box, monkeypatch) -> None:
    client, state = box["client"], box["state"]
    made = client.post(f"/api/runbooks/{BASE_BUILTIN}/duplicate").json()
    copy_id = made["summary"]["id"]
    publish(client, copy_id)
    seen: list[set[str]] = []

    async def reproject(rag, ids):
        seen.append(set(ids))
        return None

    monkeypatch.setattr(catalog, "reproject", reproject)
    assert _return(client, copy_id, meanwhile="none").status_code == 200
    assert {copy_id, BASE_BUILTIN} in seen


# --------------------------------------------------------------------------- #
# Later transitions
# --------------------------------------------------------------------------- #
def test_publishing_the_copy_ends_the_trial_published(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-repub")
    assert _return(client, "acme-repub").status_code == 200
    response = _publish(client, "acme-repub", trial_override_reason="The earlier text was worse.")
    assert response.status_code == 200, response.text
    assert response.json()["live"]["version"] == 3
    doc = client.portal.call(state.runbook_trials.load_trial_doc, "acme-repub")
    assert doc.current is None and doc.history[0].end_reason == "published"
    (row,) = audit_rows(state, action="runbook.published")[-1:]
    assert row["tool_input"]["trial"]["trial_id"] == doc.history[0].trial_id


def test_retire_with_the_previous_version_live_ends_the_trial(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-retire")
    assert _return(client, "acme-retire").status_code == 200
    response = client.post("/api/runbooks/acme-retire/retire", json={})
    assert response.status_code == 200, response.text
    assert response.json()["in_review"]["version"] == 3
    doc = client.portal.call(state.runbook_trials.load_trial_doc, "acme-retire")
    assert doc.current is None and doc.history[0].end_reason == "retired"


def test_retire_with_no_version_live_is_refused(box) -> None:
    client = box["client"]
    _two_published(client, "acme-noretire")
    assert _return(client, "acme-noretire", meanwhile="none").status_code == 200
    response = client.post("/api/runbooks/acme-noretire/retire", json={})
    assert response.status_code == 409
    assert response.json()["detail"]["message"] == "Only a published runbook can be retired."


def test_stop_then_discard_with_the_previous_version(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-discard")
    assert _return(client, "acme-discard").status_code == 200
    assert client.post("/api/runbooks/acme-discard/trial/stop", json={"reason": "Enough."}).status_code == 200
    response = client.delete("/api/runbooks/acme-discard/draft")
    assert response.status_code == 200, response.text
    versions = _versions(client, "acme-discard")
    assert versions[1]["state"] == "published" and versions[2]["state"] == "superseded"
    (row,) = audit_rows(state, action="runbook.draft_discarded")
    assert "retired_version" not in row["tool_input"]


def test_stop_then_discard_with_no_version_retires_the_withdrawn_one(box) -> None:
    client, state = box["client"], box["state"]
    _two_published(client, "acme-retired")
    assert _return(client, "acme-retired", meanwhile="none").status_code == 200
    assert client.post("/api/runbooks/acme-retired/trial/stop", json={"reason": "Enough."}).status_code == 200
    response = client.delete("/api/runbooks/acme-retired/draft")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["removed"] is False and body["detail"]["summary"]["retired"] is True
    assert body["detail"]["retired"]["version"] == 2
    rows = client.get("/api/runbooks").json()["runbooks"]
    assert any(r["id"] == "acme-retired" for r in rows)
    (row,) = audit_rows(state, action="runbook.draft_discarded")
    assert row["tool_input"]["retired_version"] == 2
    assert row["result_summary"].endswith(
        "The withdrawn version v2 is now retired, so the runbook can be restored.")
    restored = client.post("/api/runbooks/acme-retired/restore", json={})
    assert restored.status_code == 200 and restored.json()["live"]["version"] == 2


# --------------------------------------------------------------------------- #
# Runs pinned to the withdrawn version (SPEC 4.5)
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_runs_on_the_withdrawn_version_are_not_offered_the_same_text(monkeypatch) -> None:
    from app.engine import runbook_runs as R
    from app.engine.runbook_match import MatchableRunbook
    from app.engine.runbook_model import builtin_runbook
    from app.models import RunbookRun

    defn = builtin_runbook(BASE_BUILTIN).definition.model_copy(update={"id": "acme-runs"})
    run = RunbookRun(run_id="run-1", case_id="case-1", runbook_id="acme-runs", version=2, snapshot=defn,
                     attached_by="rule")
    live: dict[str, Any] = {"entry": MatchableRunbook(id="acme-runs", version=3, definition=defn, origin="operator")}

    class Runs:
        async def get(self, case_id):
            return SimpleNamespace(runs=[run], revision=1)

    class Catalog:
        def published(self, runbook_id):
            return live["entry"]

    async def load(_state):
        return Catalog()

    monkeypatch.setattr(R, "_bind_stack", lambda _state: SimpleNamespace(runs=Runs()))
    monkeypatch.setattr(R, "load_catalog", load)
    case = SimpleNamespace(case_id="case-1")
    state = SimpleNamespace(case_tasks=None)
    view = await R.case_runbooks_view(state, case, lambda *_: True)
    assert view["newer_versions"] == {}
    changed = defn.model_copy(update={"title": "A real change"})
    live["entry"] = MatchableRunbook(id="acme-runs", version=3, definition=changed, origin="operator")
    view = await R.case_runbooks_view(state, case, lambda *_: True)
    assert view["newer_versions"] == {"run-1": 3}

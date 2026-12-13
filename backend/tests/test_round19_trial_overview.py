"""Round 19 TRIAL: ``GET /api/runbook-trials`` (SPEC 4.1, 4.9).

Running and recently ended trials, running first; the index's ``recent`` hint is set by
an end, pruned to 90 days and 50 entries, kept when the running trials are rewritten,
and backfilled once from the library's trial documents when absent (and retried after a
failed store); a viewer without manage or publish sees only trials of runbooks with a
public version; costs need ``cost:view``; row-level scope answers 409; the Demo store is
read while Demo Mode is on.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.stores import runbook_trials as trial_store
from app.stores.runbook_trials import INDEX_JSON_FIELD, INDEX_KEY, prune_recent

from tests.round19_trial_helpers import start_trial
from tests.test_runbook_library_api import ADMIN, add_user, auth_secrets, create, login, publish
from tests.test_runbook_trial_api import RULES, _app, _detail


@pytest.fixture
def box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        holder["client"] = client
        yield holder


def _overview(client: TestClient) -> dict[str, Any]:
    from app.api.routes_runbook_trials import invalidate_trial_views

    invalidate_trial_views()
    response = client.get("/api/runbook-trials")
    assert response.status_code == 200, response.text
    return response.json()


def _stop(client: TestClient, runbook_id: str) -> None:
    assert client.post(f"/api/runbooks/{runbook_id}/trial/stop", json={"reason": "Enough."}).status_code == 200


def test_running_and_ended_trials_running_first(box) -> None:
    client = box["client"]
    start_trial(client, "acme-old")
    _stop(client, "acme-old")
    start_trial(client, "acme-new")
    body = _overview(client)
    assert body["running"] == 1 and body["max_active_trials"] >= 1
    assert [(t["runbook_id"], t["phase"]) for t in body["trials"]] == [("acme-new", "collecting"),
                                                                       ("acme-old", "ended")]
    ended = body["trials"][1]
    assert ended["end_reason"] == "stopped" and ended["reading"] == "not_enough_evidence"
    assert ended["target_pairs"] == 100 and ended["trial_origin"] == "start"
    assert body["cost_withheld"] is False and body["trials"][0]["spend_usd"] == 0.0


def test_a_moved_back_trial_names_the_version_whose_text_it_copied(box) -> None:
    """Two trials of one reused version number (a copy discarded frees it) read apart in
    the Trials panel by the published version each copied (TRIAL-X11)."""
    from tests.test_round19_trial_return import _return, _two_published

    client = box["client"]
    _two_published(client, "acme-moved")
    response = _return(client, "acme-moved")
    assert response.status_code == 200, response.text
    start_trial(client, "acme-plain")
    rows = {t["runbook_id"]: t for t in _overview(client)["trials"]}
    assert rows["acme-moved"]["trial_origin"] == "returned" and rows["acme-moved"]["returned_from_version"] == 2
    assert rows["acme-plain"]["trial_origin"] == "start" and rows["acme-plain"]["returned_from_version"] is None


def test_the_recent_hint_is_set_by_an_end_and_kept_when_running_trials_change(box) -> None:
    client = box["client"]
    state = client.app.state.tlsoc
    store = state.runbook_trials
    _overview(client)  # the first read stores an empty hint (nothing to backfill)
    assert client.portal.call(store.recent_hint) == {}
    start_trial(client, "acme-a")
    _stop(client, "acme-a")
    assert set(client.portal.call(store.recent_hint)) == {"acme-a"}
    start_trial(client, "acme-b")  # rewrites the running trials
    assert set(client.portal.call(store.recent_hint)) == {"acme-a"}


def test_the_hint_is_pruned_to_ninety_days_and_fifty_entries() -> None:
    now = datetime(2026, 12, 13, tzinfo=timezone.utc)
    recent = {f"rb-{i:03d}": (now - timedelta(days=i)).isoformat() for i in range(120)}
    pruned = prune_recent(recent, now=now)
    assert len(pruned) == 50 and "rb-000" in pruned and "rb-049" in pruned and "rb-050" not in pruned
    assert prune_recent({"old": (now - timedelta(days=91)).isoformat(), "bad": "nope"}, now=now) == {}


def _drop_hint(client: TestClient) -> None:
    """The index as a build from before Round 19 wrote it: no ``recent`` key."""
    import json

    state = client.app.state.tlsoc
    store = state.runbook_trials

    async def run() -> None:
        raw = await store._get(INDEX_KEY)  # noqa: SLF001
        parsed = json.loads(raw[INDEX_JSON_FIELD])
        parsed.pop("recent", None)
        raw[INDEX_JSON_FIELD] = json.dumps(parsed)
        rev = int(raw.get("_rev", 0))
        raw["_rev"] = rev + 1
        assert await store._put_if(INDEX_KEY, raw, rev)  # noqa: SLF001

    client.portal.call(run)


def test_a_missing_hint_is_backfilled_once_from_the_trial_documents(box, monkeypatch) -> None:
    client = box["client"]
    state = client.app.state.tlsoc
    store = state.runbook_trials
    start_trial(client, "acme-old")
    _stop(client, "acme-old")
    _drop_hint(client)
    assert client.portal.call(store.recent_hint) is None
    # A failed store still serves the list and tries again on the next read.
    real = store.set_recent

    async def broken(recent, *, now=None):
        raise trial_store.RunbookTrialsUnavailable("down")

    monkeypatch.setattr(store, "set_recent", broken)
    assert [t["runbook_id"] for t in _overview(client)["trials"]] == ["acme-old"]
    assert client.portal.call(store.recent_hint) is None
    monkeypatch.setattr(store, "set_recent", real)
    assert [t["runbook_id"] for t in _overview(client)["trials"]] == ["acme-old"]
    assert set(client.portal.call(store.recent_hint)) == {"acme-old"}


def test_row_level_scope_hides_the_overview(box, monkeypatch) -> None:
    from app.api import routes_runbooks

    monkeypatch.setattr(routes_runbooks, "_object_scoped", lambda _state, _request: True)
    response = box["client"].get("/api/runbook-trials")
    assert response.status_code == 409 and response.json()["detail"]["code"] == "runbook_scope_unsupported"


def test_an_unreadable_index_is_reported(box, monkeypatch) -> None:
    client = box["client"]
    store = client.app.state.tlsoc.runbook_trials

    async def broken() -> Any:
        raise trial_store.RunbookTrialsUnavailable("down")

    monkeypatch.setattr(store, "_index", broken)
    from app.api.routes_runbook_trials import invalidate_trial_views

    invalidate_trial_views()
    response = client.get("/api/runbook-trials")
    assert response.status_code == 503 and response.json()["detail"]["code"] == "runbook_trial_unavailable"


@pytest.fixture
def reader_box() -> Any:
    holder: dict[str, Any] = {}
    with TestClient(_app(holder, secrets=auth_secrets(), auth=True)) as client:
        holder["client"] = client
        add_user(client, "tier1", "analyst_tier1")
        login(client, *ADMIN)
        yield holder


def test_a_reader_sees_only_trials_of_runbooks_with_a_public_version(reader_box) -> None:
    client = reader_box["client"]
    start_trial(client, "acme-hidden")  # never published
    create(client, "acme-public", applies_when=RULES)
    publish(client, "acme-public")
    detail = _detail(client, "acme-public")
    client.put("/api/runbooks/acme-public/draft", json={
        "definition": {**detail["live"]["definition"], "summary": "Version two."},
        "expected_revision": detail["revision"]})
    detail = _detail(client, "acme-public")
    working = detail["draft"]
    assert client.post("/api/runbooks/acme-public/trial", json={
        "version": working["version"], "content_hash": working["content_hash"],
        "expected_revision": detail["revision"]}).status_code == 200
    assert {t["runbook_id"] for t in _overview(client)["trials"]} == {"acme-hidden", "acme-public"}
    login(client, "tier1", "user-pass-12345")
    assert {t["runbook_id"] for t in _overview(client)["trials"]} == {"acme-public"}


def test_the_demo_trials_are_listed_in_demo_mode() -> None:
    from tests.test_runbook_trial_demo import SEED, _app as demo_app

    with TestClient(demo_app()) as client:
        state = client.app.state.tlsoc
        client.portal.call(lambda: state.enable_demo(mode="seeded", seed=SEED))
        try:
            body = _overview(client)
            assert [t["runbook_id"] for t in body["trials"]] == ["scanner-triage-tuned"]
            assert body["trials"][0]["paired"] >= 30 and body["trials"][0]["reading"] is not None
        finally:
            client.portal.call(state.disable_demo)
        assert _overview(client)["trials"] == []

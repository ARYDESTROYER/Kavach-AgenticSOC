"""Round 19 EVR (4.2, C01, C34): events routing configuration.

Repair on load for every field and bad value; the one-time migration (only an explicit Events feed
sets ``changed_on_upgrade``); ``undeclared_role_sources`` for each shape; the 422 messages of a
settings write; ``changed_on_upgrade`` cleared by an explicit mode save and kept otherwise;
``PUT /api/budget`` keeping a stored share. Offline."""

from __future__ import annotations

from contextlib import asynccontextmanager

import pytest

from app.config import Preferences
from app.engine.events_routing import undeclared_role_sources


def _persisted(**extra) -> dict:
    doc = Preferences().model_dump(mode="json")
    doc.pop("events_routing", None)
    doc.update(extra)
    return doc


# --------------------------------------------------------------------------- #
# Repair on load
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("key,bad,expected", [
    ("mode", "loud", "signal"), ("mode", 3, "signal"), ("mode", None, "signal"),
    ("severity_signal", "medium", "high"), ("severity_signal", [], "high"),
    ("mitre_rule_signal", "yes", True), ("mitre_rule_signal", 1, True),
    ("changed_on_upgrade", "true", False),
    ("asset_criticality_min", True, 70), ("asset_criticality_min", "x", 70),
    ("asset_criticality_min", 0, 1), ("asset_criticality_min", 250, 100),
    ("asset_criticality_min", 70.6, 71),
    ("asset_cooldown_hours", -5, 0), ("asset_cooldown_hours", 500, 168),
    ("asset_cooldown_hours", float("nan"), 24),
    ("attach_save_seconds", 5, 30), ("attach_save_seconds", 99999, 3600),
    ("attach_save_seconds", None, 120),
])
def test_each_bad_value_is_repaired_never_rejected(key, bad, expected) -> None:
    prefs = Preferences.model_validate(_persisted(events_routing={key: bad}))
    assert getattr(prefs.events_routing, key) == expected


def test_case_and_space_in_a_mode_are_normalised() -> None:
    prefs = Preferences.model_validate({"events_routing": {"mode": " Volume ", "severity_signal": "CRITICAL"}})
    assert prefs.events_routing.mode == "volume" and prefs.events_routing.severity_signal == "critical"


def test_a_non_object_block_reads_the_defaults() -> None:
    prefs = Preferences.model_validate({"events_routing": "on"})
    assert prefs.events_routing.mode == "signal" and prefs.events_routing.attach_save_seconds == 120


@pytest.mark.parametrize("bad,expected", [
    (True, 0.6), ("x", 0.6), (float("nan"), 0.6), (-1, 0.0), (7, 1.0), (0.45, 0.45),
])
def test_the_events_share_is_repaired(bad, expected) -> None:
    budget = Preferences().budget.model_dump(mode="json")
    budget["events_share"] = bad
    assert Preferences.model_validate({"budget": budget}).budget.events_share == expected


def test_the_rest_of_the_document_survives_a_repair() -> None:
    doc = _persisted(events_routing={"mode": "bogus"}, auto_investigate_risk_floor=55)
    prefs = Preferences.model_validate(doc)
    assert prefs.auto_investigate_risk_floor == 55


# --------------------------------------------------------------------------- #
# The migration
# --------------------------------------------------------------------------- #
def _source(*, sid: str = "s1", patterns=None, mode: str = "pull", role: str | None = None) -> dict:
    cfg: dict = {}
    if patterns is not None:
        cfg["index_patterns"] = patterns
    if role is not None:
        cfg["role"] = role
    return {"id": sid, "source_type": "elasticsearch" if mode == "pull" else "webhook",
            "ingest_mode": mode, "config": cfg}


@pytest.mark.parametrize("sources", [
    [],
    [_source(patterns=["all-logs-*"])],
    [_source(patterns=[{"pattern": "logs-*"}])],
    [_source(mode="push_http")],
    [_source(patterns=[{"pattern": "alerts-*", "role": "alerts"}])],
])
def test_migration_without_an_explicit_events_feed_changes_nothing(sources) -> None:
    prefs = Preferences.model_validate(_persisted(sources=sources))
    assert prefs.events_routing.mode == "signal"
    assert prefs.events_routing.changed_on_upgrade is False


@pytest.mark.parametrize("sources", [
    [_source(patterns=[{"pattern": "alerts-*", "role": "alerts"}, {"pattern": "logs-*", "role": "events"}])],
    [_source(mode="push_http", role="events")],
])
def test_migration_with_an_explicit_events_feed_marks_changed_on_upgrade(sources) -> None:
    prefs = Preferences.model_validate(_persisted(sources=sources))
    assert prefs.events_routing.mode == "signal" and prefs.events_routing.changed_on_upgrade is True


def test_fresh_programmatic_and_already_migrated_documents_are_left_alone() -> None:
    assert Preferences().events_routing.changed_on_upgrade is False
    explicit = [_source(patterns=[{"pattern": "logs-*", "role": "events"}])]
    # A programmatic construction (no persisted markers) never migrates.
    assert Preferences.model_validate({"sources": explicit}).events_routing.changed_on_upgrade is False
    # Already migrated: the stored choice stands.
    doc = _persisted(sources=explicit, events_routing={"mode": "volume", "changed_on_upgrade": False})
    prefs = Preferences.model_validate(doc)
    assert prefs.events_routing.mode == "volume" and prefs.events_routing.changed_on_upgrade is False


# --------------------------------------------------------------------------- #
# undeclared_role_sources
# --------------------------------------------------------------------------- #
def test_undeclared_role_sources_for_each_shape() -> None:
    assert [s.to_dict() for s in undeclared_role_sources({"sources": []})] == [
        {"source_id": "elasticsearch", "name": "", "implicit": True}]
    shapes = {
        "bare": _source(sid="bare", patterns=["all-logs-*"]),
        "norole": _source(sid="norole", patterns=[{"pattern": "logs-*"}]),
        "absent": _source(sid="absent"),
        "pushbare": _source(sid="pushbare", mode="push_http"),
        "declared": _source(sid="declared", patterns=[{"pattern": "logs-*", "role": "events"}]),
        "pushrole": _source(sid="pushrole", mode="push_http", role="alerts"),
        "pushfeeds": _source(sid="pushfeeds", mode="push_http", patterns=[{"pattern": "x", "role": "alerts"}]),
        "disabledbare": {**_source(sid="disabledbare", patterns=["a-*"]), "enabled": False},
        "disabledentry": _source(sid="disabledentry", patterns=[
            {"pattern": "a-*", "role": "events"}, {"pattern": "b-*", "enabled": False}]),
    }
    got = {s.source_id for s in undeclared_role_sources({"sources": list(shapes.values())})}
    assert got == {"bare", "norole", "absent", "pushbare"}
    prefs = Preferences.model_validate({"sources": list(shapes.values())})
    assert {s.source_id for s in undeclared_role_sources(prefs)} == got
    assert undeclared_role_sources(Preferences())[0].implicit is True


# --------------------------------------------------------------------------- #
# Settings writes
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("body,detail", [
    ({"events_routing": "x"}, "Invalid settings: events_routing must be an object"),
    ({"events_routing": {"mode": "loud"}},
     "Invalid settings: events_routing.mode must be \"signal\" or \"volume\" (received 'loud')"),
    ({"events_routing": {"severity_signal": "medium"}},
     "Invalid settings: events_routing.severity_signal must be \"high\", \"critical\" or \"off\" "
     "(received 'medium')"),
    ({"events_routing": {"mitre_rule_signal": "yes"}},
     "Invalid settings: events_routing.mitre_rule_signal must be true or false (received 'yes')"),
    ({"events_routing": {"asset_criticality_min": 0}},
     "Invalid settings: events_routing.asset_criticality_min must be a whole number from 1 to 100 "
     "(received 0)"),
    ({"events_routing": {"asset_cooldown_hours": 169}},
     "Invalid settings: events_routing.asset_cooldown_hours must be a whole number from 0 to 168 "
     "(received 169)"),
    ({"events_routing": {"attach_save_seconds": 29.5}},
     "Invalid settings: events_routing.attach_save_seconds must be a whole number from 30 to 3,600 "
     "(received 29.5)"),
    ({"budget": {"events_share": 1.5}},
     "Invalid settings: budget.events_share must be a number from 0 to 1 (received 1.5)"),
    ({"budget": {"events_share": True}},
     "Invalid settings: budget.events_share must be a number from 0 to 1 (received True)"),
])
def test_settings_writes_answer_422(client, body, detail) -> None:
    res = client.put("/api/settings", json=body)
    assert res.status_code == 422, res.text
    assert res.json()["detail"] == detail


def test_changed_on_upgrade_clears_on_an_explicit_mode_save_and_is_kept_otherwise(client) -> None:
    """C34 as re-pinned in the EVR fix round (X16): the Console's Save sends the whole
    ``events_routing`` block, mode included, so the mode clears the note only when it CHANGES; an
    admin who keeps the upgrade's mode clears it with ``changed_on_upgrade: false``. A body never sets
    it to true."""
    state = client.app.state.tlsoc

    def flag() -> None:
        flagged = state.prefs.model_copy(deep=True)
        flagged.events_routing.changed_on_upgrade = True
        client.portal.call(state.update_prefs, flagged)  # the TestClient owns the loop

    flag()
    res = client.put("/api/settings", json={"events_routing": {"severity_signal": "critical"}})
    assert res.status_code == 200, res.text
    assert state.prefs.events_routing.changed_on_upgrade is True
    assert state.prefs.events_routing.severity_signal == "critical"
    # The whole block with the SAME mode (a severity edit saved from the Console): kept.
    block = {**state.prefs.events_routing.model_dump(mode="json"), "asset_cooldown_hours": 12}
    res = client.put("/api/settings", json={"events_routing": block})
    assert res.status_code == 200 and state.prefs.events_routing.changed_on_upgrade is True
    assert state.prefs.events_routing.asset_cooldown_hours == 12
    # A changed mode clears it.
    res = client.put("/api/settings", json={"events_routing": {"mode": "volume"}})
    assert res.status_code == 200 and state.prefs.events_routing.changed_on_upgrade is False
    res = client.put("/api/settings", json={"events_routing": {"changed_on_upgrade": True}})
    assert res.status_code == 200 and state.prefs.events_routing.changed_on_upgrade is False
    # Keeping the upgrade's mode: ``changed_on_upgrade: false`` with the same mode clears it.
    res = client.put("/api/settings", json={"events_routing": {"mode": "signal"}})
    flag()
    res = client.put("/api/settings", json={"events_routing": {**block, "mode": "signal",
                                                                 "changed_on_upgrade": False}})
    assert res.status_code == 200 and state.prefs.events_routing.changed_on_upgrade is False


# --------------------------------------------------------------------------- #
# PUT /api/budget
# --------------------------------------------------------------------------- #
@pytest.fixture
def budget_client(secrets, mock_provider):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import router
    from app.api.routes_models import router as models_router
    from app.es.fake import InMemoryESClient
    from app.state import AppState

    overrides = {"anthropic": mock_provider, "openai": mock_provider, "mock": mock_provider}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(), provider_overrides=overrides)
        await state.startup(start_poller=False)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(models_router)
    with TestClient(api) as c:
        yield c


def test_put_budget_keeps_a_stored_share_when_omitted_and_422s_out_of_range(budget_client) -> None:
    c = budget_client
    state = c.app.state.tlsoc
    assert c.put("/api/budget", json={"enabled": True, "daily_usd": 10, "events_share": 0.4}).status_code == 200
    assert state.prefs.budget.events_share == 0.4
    res = c.put("/api/budget", json={"enabled": True, "daily_usd": 20})
    assert res.status_code == 200 and res.json()["budget"]["events_share"] == 0.4
    assert state.prefs.budget.daily_usd == 20 and state.prefs.budget.events_share == 0.4
    assert c.put("/api/budget", json={"enabled": True, "events_share": 1.5}).status_code == 422
    status = c.get("/api/budget/status").json()
    share = status["events_share"]
    assert share["share"] == 0.4 and share["applies"] is True and share["reached"] is False
    assert share["reached_at"] is None and share["limit_usd"] == 8.0

"""Rulings I63 and I64: the other writers of a stored source keep its revision honest.

``POST /api/sources`` refuses a save built on an older reading (``expected_updated_at``, 409
``source_changed``). That holds only when every writer that changes a stored source gives it a
fresh ``updated_at``:

* I63: the threshold tuner's applied ``severity_floor`` change to a feed, and its rollback,
  give the source a fresh revision in the same write, so a list or page save built on the
  reading from before is refused and never writes the old floor back.
* I64: ``PUT /api/settings`` gives a fresh revision to each stored source whose content it
  changes, and keeps the stored revision of each source it leaves unchanged (equal content
  apart from ``updated_at``), whatever revision the body carries for it.
"""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.api.routes_tuning import router as tuning_router
from app.config import Secrets, ThresholdTuningConfig
from tests.test_round4_wave3_tuner import _closed_case
from tests.test_source_test_route import _build_app


def _client() -> TestClient:
    app = _build_app(Secrets(anthropic_api_key=None, openai_api_key=None))
    app.include_router(tuning_router)
    return TestClient(app)


def _feeds(floor: int) -> list[dict[str, Any]]:
    return [{"pattern": "alerts-*", "id": "feedA", "role": "events", "severity_floor": floor,
             "query": "floor_rule"}]


def _source(client: TestClient, source_id: str) -> dict[str, Any]:
    listed = client.get("/api/sources").json()["sources"]
    return next(s for s in listed if s["id"] == source_id)


def _floor(client: TestClient) -> int:
    return int(client.app.state.tlsoc.prefs.source_by_id("src1").feeds()[0].severity_floor)


def _page_save(reading: dict[str, Any], **change: Any) -> dict[str, Any]:
    """A list or page save as the Console builds it: the source as it was read, one field
    changed, and the revision of that reading."""
    return {
        "id": reading["id"],
        "source_type": reading["source_type"],
        "display_name": reading["display_name"],
        "enabled": change.get("enabled", reading["enabled"]),
        "is_primary": reading["is_primary"],
        "config": reading["config"],
        "expected_updated_at": reading["updated_at"],
    }


def _tuned_source(client: TestClient) -> dict[str, Any]:
    """A stored source whose feed carries a rule the tuner can quiet, with automatic tuning
    on (correlation ``n`` tuning off, so the tuner raises the feed's ``severity_floor``)."""
    state = client.app.state.tlsoc
    cfg = ThresholdTuningConfig(enabled=True, min_samples=25, fp_rate_target=0.30, max_n_step=0,
                                shadow_eval=True, cadence="nightly", auto_apply_confirmed=True)

    async def tune_on() -> None:
        await state.update_prefs(state.prefs.model_copy(update={"threshold_tuning": cfg}))

    client.portal.call(tune_on)
    saved = client.post("/api/sources", json={"id": "src1", "source_type": "elasticsearch",
                                              "display_name": "Feeds", "config": {"index_patterns": _feeds(2)}})
    assert saved.status_code == 200, saved.text
    return _source(client, "src1")


def _tune(client: TestClient) -> Any:
    """One pass of the tuner as the scheduler runs it (the state's bound writers)."""
    state = client.app.state.tlsoc
    cases = [_closed_case(case_id=f"rev-{i}", rule="floor_rule") for i in range(30)]

    async def run() -> Any:
        return await state.threshold_tuner(state.prefs, cases)

    return client.portal.call(run)


def test_a_tuner_severity_floor_change_refuses_a_save_built_on_the_reading_before() -> None:
    """I63: before the fix the stale save answered 200 and wrote the old floor (2) back."""
    with _client() as client:
        before = _tuned_source(client)
        outcome = _tune(client)
        assert [(r.target, r.before, r.after) for r in outcome.auto_applied] == [("severity_floor", 2, 3)]
        assert _floor(client) == 3
        tuned = _source(client, "src1")
        assert tuned["updated_at"] != before["updated_at"]

        stale = client.post("/api/sources", json=_page_save(before, enabled=False))
        assert stale.status_code == 409, stale.text
        assert stale.json()["detail"]["code"] == "source_changed"
        assert stale.json()["detail"]["removed"] is False
        assert _floor(client) == 3
        assert _source(client, "src1")["enabled"] is True

        # A save built on the tuned reading is accepted and keeps the tuned floor.
        fresh = client.post("/api/sources", json=_page_save(tuned, enabled=False))
        assert fresh.status_code == 200, fresh.text
        assert _floor(client) == 3


def test_a_tuner_rollback_refuses_a_save_built_on_the_reading_before() -> None:
    """I63: the rollback through its route gives the source a fresh revision too; before the
    fix a save built on the tuned reading answered 200 and wrote the raised floor (3) back."""
    with _client() as client:
        _tuned_source(client)
        assert len(_tune(client).auto_applied) == 1
        tuned = _source(client, "src1")
        assert _floor(client) == 3

        rolled = client.post("/api/tuning/src1:feedA/rollback")
        assert rolled.status_code == 200, rolled.text
        assert _floor(client) == 2
        restored = _source(client, "src1")
        assert restored["updated_at"] != tuned["updated_at"]

        stale = client.post("/api/sources", json=_page_save(tuned, enabled=False))
        assert stale.status_code == 409, stale.text
        assert stale.json()["detail"]["code"] == "source_changed"
        assert _floor(client) == 2
        assert _source(client, "src1")["enabled"] is True


def _settings_sources(client: TestClient) -> list[dict[str, Any]]:
    """The sources as ``GET /api/settings`` answers them (what a client sends back)."""
    return client.get("/api/settings").json()["prefs"]["sources"]


def test_a_settings_write_that_changes_a_source_refuses_a_page_save_built_before() -> None:
    """I64: before the fix the body's sources were stored as sent, so the changed source kept
    the revision the body carried and a page save built on the earlier reading was accepted,
    writing the earlier name back."""
    with _client() as client:
        for sid, name in (("wh1", "Hook one"), ("wh2", "Hook two")):
            r = client.post("/api/sources", json={"id": sid, "source_type": "webhook",
                                                  "display_name": name, "config": {}})
            assert r.status_code == 200, r.text
        page_reading = _source(client, "wh1")
        sources = _settings_sources(client)
        renamed = [dict(s, display_name="Renamed in settings") if s["id"] == "wh1" else s for s in sources]

        put = client.put("/api/settings", json={"sources": renamed})
        assert put.status_code == 200, put.text
        after = _source(client, "wh1")
        assert after["display_name"] == "Renamed in settings"
        assert after["updated_at"] != page_reading["updated_at"]

        stale = client.post("/api/sources", json=_page_save(page_reading, enabled=False))
        assert stale.status_code == 409, stale.text
        assert stale.json()["detail"]["code"] == "source_changed"
        assert _source(client, "wh1")["display_name"] == "Renamed in settings"
        assert _source(client, "wh1")["enabled"] is True


def test_a_settings_write_keeps_the_revision_of_a_source_it_leaves_unchanged() -> None:
    """I64: an unchanged source keeps its stored revision whatever the body says, so a page
    save built on it is still accepted; before the fix the source took the body's revision
    (or a fresh one when the body left it out) and that save was refused."""
    with _client() as client:
        for sid, name in (("wh1", "Hook one"), ("wh2", "Hook two")):
            r = client.post("/api/sources", json={"id": sid, "source_type": "webhook",
                                                  "display_name": name, "config": {}})
            assert r.status_code == 200, r.text
        page_reading = _source(client, "wh2")
        sources = _settings_sources(client)
        body = []
        for s in sources:
            if s["id"] == "wh1":
                body.append(dict(s, display_name="Renamed in settings"))
            else:
                body.append(dict(s, updated_at="a-revision-the-client-made-up"))
        assert client.put("/api/settings", json={"sources": body}).status_code == 200
        assert _source(client, "wh2")["updated_at"] == page_reading["updated_at"]

        # Left out of the body, the stored revision is kept as well.
        sources = _settings_sources(client)
        bare = [{k: v for k, v in s.items() if k != "updated_at"} for s in sources]
        assert client.put("/api/settings", json={"sources": bare}).status_code == 200
        assert _source(client, "wh2")["updated_at"] == page_reading["updated_at"]

        ok = client.post("/api/sources", json=_page_save(page_reading, enabled=False))
        assert ok.status_code == 200, ok.text
        assert _source(client, "wh2")["enabled"] is False

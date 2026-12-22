"""R21-RBS part 1 (SPEC 12.1): the runbook selection contract, with no behaviour change.

The configuration block and its write checks, the selector's Rules path, the selection facts
on cases and their storage, the recording on the ``runbook.selected`` row, rule name
patterns and the editor's warnings. Rules stays the default and chooses exactly as before
(the golden table holds that); nothing here calls a model or reads a log source.
"""

from __future__ import annotations

import logging

import pytest

from app.api.runbook_selection_settings import (
    DEMO_REFUSAL_MESSAGE,
    guard_selection_mode_in_demo,
    reject_out_of_range_runbook_selection,
)
from app.config import (
    RUNBOOK_SELECTION_BOUNDS,
    RUNBOOK_SELECTION_MODES,
    Preferences,
    RunbookSelectionConfig,
)


# --------------------------------------------------------------------------- #
# Configuration (SPEC 5.1)
# --------------------------------------------------------------------------- #
def test_defaults_and_repair(caplog: pytest.LogCaptureFixture) -> None:
    prefs = Preferences()
    sel = prefs.runbooks.selection
    assert (sel.mode, sel.min_score, sel.similar_min_score, sel.similar_margin) == ("rules", 0.40, 2.5, 0.40)
    assert (sel.ai_close_calls_only, sel.ai_shortlist_size, sel.use_source_techniques) == (True, 3, True)
    assert RUNBOOK_SELECTION_MODES == ("rules", "scored", "similar", "ai_shortlist")
    # An absent block, a null block and a malformed block all read the defaults.
    assert Preferences.model_validate({"runbooks": {}}).runbooks.selection == RunbookSelectionConfig()
    assert Preferences.model_validate({"runbooks": {"selection": None}}).runbooks.selection.mode == "rules"
    with caplog.at_level(logging.WARNING, logger="tlsoc.config"):
        assert RunbookSelectionConfig.model_validate("scored") == RunbookSelectionConfig()
    # An unknown mode repairs to rules, with the warning.
    caplog.clear()
    with caplog.at_level(logging.WARNING):
        repaired = RunbookSelectionConfig.model_validate({"mode": "precedent"})
    assert repaired.mode == "rules"
    assert "Preferences.runbooks.selection.mode='precedent' is not a selection method; repaired to 'rules'" in caplog.text
    # Each bound clamps; a non-number takes its default; the size is truncated to a whole number.
    out = RunbookSelectionConfig.model_validate({
        "min_score": 5, "similar_min_score": 0.1, "similar_margin": "wide", "ai_shortlist_size": 4.9,
    })
    assert (out.min_score, out.similar_min_score, out.similar_margin, out.ai_shortlist_size) == (0.9, 1.0, 0.4, 4)
    assert RunbookSelectionConfig.model_validate({"ai_shortlist_size": 99}).ai_shortlist_size == 5
    assert RunbookSelectionConfig.model_validate({"min_score": True}).min_score == 0.40
    # Switches repair through the shared spelling rule.
    out = RunbookSelectionConfig.model_validate({"ai_close_calls_only": "off", "use_source_techniques": "maybe"})
    assert out.ai_close_calls_only is False and out.use_source_techniques is True
    # Every mode is accepted as written.
    for mode in RUNBOOK_SELECTION_MODES:
        assert RunbookSelectionConfig.model_validate({"mode": mode}).mode == mode
    assert set(RUNBOOK_SELECTION_BOUNDS) == {"min_score", "similar_min_score", "similar_margin", "ai_shortlist_size"}


def test_selection_block_marks_a_current_runbooks_block() -> None:
    """A stored ``runbooks`` block that names only ``selection`` is in the current vocabulary:
    it is stamped, never remapped as a retired block."""
    prefs = Preferences.model_validate({"runbooks": {"enabled": False, "selection": {"mode": "scored"}}})
    assert prefs.runbooks.enabled is False
    assert prefs.runbooks.selection.mode == "scored"


@pytest.mark.parametrize(("block", "detail"), [
    ("scored", "Invalid settings: runbooks.selection must be an object"),
    ({"mode": "fancy"},
     "Invalid settings: runbooks.selection.mode must be rules, scored, similar or ai_shortlist (received 'fancy')"),
    ({"min_score": 0.95},
     "Invalid settings: runbooks.selection.min_score must be a number from 0.2 to 0.9 (received 0.95)"),
    ({"min_score": "0.5"},
     "Invalid settings: runbooks.selection.min_score must be a number from 0.2 to 0.9 (received '0.5')"),
    ({"similar_min_score": 11},
     "Invalid settings: runbooks.selection.similar_min_score must be a number from 1 to 10 (received 11)"),
    ({"similar_margin": 0.01},
     "Invalid settings: runbooks.selection.similar_margin must be a number from 0.05 to 0.7 (received 0.01)"),
    ({"ai_shortlist_size": 2.5},
     "Invalid settings: runbooks.selection.ai_shortlist_size must be a whole number from 2 to 5 (received 2.5)"),
    ({"ai_shortlist_size": 6},
     "Invalid settings: runbooks.selection.ai_shortlist_size must be a whole number from 2 to 5 (received 6)"),
    ({"ai_close_calls_only": "yes"},
     "Invalid settings: runbooks.selection.ai_close_calls_only must be true or false (received 'yes')"),
    ({"use_source_techniques": 1},
     "Invalid settings: runbooks.selection.use_source_techniques must be true or false (received 1)"),
])
def test_settings_422_messages(client, block, detail) -> None:
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as caught:
        reject_out_of_range_runbook_selection(block)
    assert caught.value.status_code == 422
    assert caught.value.detail == detail
    r = client.put("/api/settings", json={"runbooks": {"selection": block}})
    assert r.status_code == 422, r.text
    assert r.json()["detail"] == detail


def test_settings_accepts_every_valid_value(client) -> None:
    body = {"mode": "similar", "min_score": 0.2, "similar_min_score": 10, "similar_margin": 0.7,
            "ai_close_calls_only": False, "ai_shortlist_size": 5.0, "use_source_techniques": False}
    reject_out_of_range_runbook_selection(body)
    r = client.put("/api/settings", json={"runbooks": {"selection": body}})
    assert r.status_code == 200, r.text
    sel = r.json()["prefs"]["runbooks"]["selection"]
    assert sel["mode"] == "similar" and sel["ai_shortlist_size"] == 5 and sel["use_source_techniques"] is False


def test_settings_body_only(client) -> None:
    """A stored out-of-range value (repaired on load) never answers 422: only the body is checked."""
    state = client.app.state.tlsoc
    stored = state.prefs.model_dump(mode="json")
    stored["runbooks"]["selection"] = {"mode": "nonsense", "min_score": 9}
    client.portal.call(state.update_prefs, Preferences.model_validate(stored))
    assert state.prefs.runbooks.selection.mode == "rules"
    r = client.put("/api/settings", json={"runbooks": {"fallback": True}})
    assert r.status_code == 200, r.text
    # An unrelated save keeps the stored block as it reads.
    assert r.json()["prefs"]["runbooks"]["selection"]["min_score"] == 0.9


def test_selection_null_means_no_change(client) -> None:
    r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "scored", "min_score": 0.55}}})
    assert r.status_code == 200, r.text
    r = client.put("/api/settings", json={"runbooks": {"selection": None, "fallback": False}})
    assert r.status_code == 200, r.text
    sel = r.json()["prefs"]["runbooks"]["selection"]
    assert sel["mode"] == "scored" and sel["min_score"] == 0.55
    assert r.json()["prefs"]["runbooks"]["fallback"] is False
    assert client.app.state.tlsoc.prefs.runbooks.selection.mode == "scored"


def test_mode_change_refused_in_demo_guard() -> None:
    from types import SimpleNamespace

    from fastapi import HTTPException

    current = Preferences()
    changed = Preferences.model_validate({"runbooks": {"selection": {"mode": "similar"}}})
    other_key = Preferences.model_validate({"runbooks": {"selection": {"min_score": 0.6}}})
    demo = SimpleNamespace(demo_active=True)
    real = SimpleNamespace(demo_active=False)
    guard_selection_mode_in_demo(real, current, changed)
    guard_selection_mode_in_demo(demo, current, other_key)
    with pytest.raises(HTTPException) as caught:
        guard_selection_mode_in_demo(demo, current, changed)
    assert caught.value.status_code == 409
    assert caught.value.detail == {"code": "runbook_selection_demo", "message": DEMO_REFUSAL_MESSAGE}
    assert DEMO_REFUSAL_MESSAGE == "Change how runbooks are chosen after you leave Demo mode."


def test_mode_change_refused_in_demo(client) -> None:
    state = client.app.state.tlsoc
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337))
    try:
        r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "scored"}}})
        assert r.status_code == 409, r.text
        assert r.json()["detail"]["code"] == "runbook_selection_demo"
        assert state.prefs.runbooks.selection.mode == "rules"
        # Every other selection key saves in Demo Mode.
        r = client.put("/api/settings", json={"runbooks": {"selection": {"min_score": 0.65}}})
        assert r.status_code == 200, r.text
        assert state.prefs.runbooks.selection.min_score == 0.65
        assert state.prefs.runbooks.selection.mode == "rules"
    finally:
        client.portal.call(state.disable_demo)
    # Outside Demo Mode the method saves.
    r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "scored"}}})
    assert r.status_code == 200, r.text
    assert state.prefs.runbooks.selection.mode == "scored"

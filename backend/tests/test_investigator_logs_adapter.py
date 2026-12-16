"""Round 20 (LOGS SPEC 4.1, C12): the ``investigator_logs`` configuration and the two log read caps.

Part 1 step A holds C12: repair on load for every new field (a non-dict block, out-of-range
ints, bad enums, bad bools, the two caps above their maximum); 422 on out-of-range writes with
the field named; the ``mode_version`` migration moves a stored ``v1`` once only when the constant
is patched to 1, with no audit row and no notice; a settings write keeps the stamp. The adapter's
own items (C2 to C11, C14, C15) are part 1 step B.
"""

from __future__ import annotations

import pytest

from app import config as config_mod
from app.config import (
    CAPS_MAXIMUMS,
    INVESTIGATOR_LOGS_INT_BOUNDS,
    CapsConfig,
    InvestigatorLogsConfig,
    Preferences,
)
from app.preferences_roundtrip import MIGRATION_STAMP_KEYS


# --------------------------------------------------------------------------- #
# Defaults and the caps the investigation runs under
# --------------------------------------------------------------------------- #
def test_the_defaults() -> None:
    logs = Preferences().investigator_logs
    assert (logs.mode, logs.sources, logs.max_window, logs.opening_read) == ("v1", "all", "30d", True)
    assert (logs.max_tool_calls, logs.max_tokens, logs.timeout_seconds) == (8, 120_000, 300)
    assert logs.enrich_counterparts is False and logs.mode_version == 0
    caps = Preferences().caps
    assert caps.max_log_reads_per_investigation == 12 and caps.max_log_reads_per_minute_per_source == 120
    assert CAPS_MAXIMUMS["max_log_reads_per_investigation"] == 100
    assert CAPS_MAXIMUMS["max_log_reads_per_minute_per_source"] == 6_000
    assert INVESTIGATOR_LOGS_INT_BOUNDS == {"max_tool_calls": (2, 20), "max_tokens": (1_000, None),
                                            "timeout_seconds": (30, None)}


def test_v1_keeps_its_caps_and_v2_takes_its_own() -> None:
    prefs = Preferences()
    assert prefs.investigation_caps() is prefs.caps
    v2 = Preferences.model_validate({"investigator_logs": {"mode": "v2", "max_tool_calls": 10,
                                                           "max_tokens": 50_000, "timeout_seconds": 200}})
    caps = v2.investigation_caps()
    assert (caps.max_tool_calls, caps.max_tokens, caps.timeout_seconds) == (10, 50_000, 200)
    assert v2.caps.max_tool_calls == CapsConfig().max_tool_calls  # the stored caps are unchanged


# --------------------------------------------------------------------------- #
# Repair on load
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("block", [None, "v2", 7, ["mode"]])
def test_a_non_dict_block_reads_the_defaults(block) -> None:
    prefs = Preferences.model_validate({"investigator_logs": block})
    assert prefs.investigator_logs == InvestigatorLogsConfig()


def test_every_field_is_repaired_never_rejected() -> None:
    prefs = Preferences.model_validate({"investigator_logs": {
        "mode": "v3", "sources": "some", "max_window": "90d", "opening_read": "yes",
        "enrich_counterparts": 1, "max_tool_calls": 99, "max_tokens": 5, "timeout_seconds": True,
    }, "auto_close": {"false_positive": {"enabled": False}}})
    logs = prefs.investigator_logs
    assert (logs.mode, logs.sources, logs.max_window) == ("v1", "all", "30d")
    assert logs.opening_read is True and logs.enrich_counterparts is False
    assert logs.max_tool_calls == 20 and logs.max_tokens == 1_000 and logs.timeout_seconds == 300
    # The rest of the stored document is preserved.
    assert prefs.auto_close.false_positive.enabled is False
    low = Preferences.model_validate({"investigator_logs": {"max_tool_calls": 0, "timeout_seconds": 3.7}})
    assert low.investigator_logs.max_tool_calls == 2 and low.investigator_logs.timeout_seconds == 30


def test_the_two_caps_are_clamped_to_their_maximum_on_load() -> None:
    prefs = Preferences.model_validate({"caps": {"max_log_reads_per_investigation": 1_000,
                                                 "max_log_reads_per_minute_per_source": 10**6}})
    assert prefs.caps.max_log_reads_per_investigation == 100
    assert prefs.caps.max_log_reads_per_minute_per_source == 6_000
    floor = Preferences.model_validate({"caps": {"max_log_reads_per_investigation": 0,
                                                 "max_log_reads_per_minute_per_source": 1}})
    assert floor.caps.max_log_reads_per_investigation == 1
    assert floor.caps.max_log_reads_per_minute_per_source == 10


# --------------------------------------------------------------------------- #
# The migration marker
# --------------------------------------------------------------------------- #
def test_nothing_moves_while_the_constant_is_zero() -> None:
    assert config_mod.CURRENT_INVESTIGATOR_LOGS_VERSION == 0
    prefs = Preferences.model_validate({"investigator_logs": {"mode": "v1", "mode_version": 5}})
    assert prefs.investigator_logs.mode == "v1" and prefs.investigator_logs.mode_version == 0


def test_a_stored_v1_moves_once_when_the_constant_is_one(monkeypatch, caplog) -> None:
    monkeypatch.setattr(config_mod, "CURRENT_INVESTIGATOR_LOGS_VERSION", 1)
    moved = Preferences.model_validate({"investigator_logs": {"mode": "v1"}})
    assert moved.investigator_logs.mode == "v2" and moved.investigator_logs.mode_version == 1
    # An absent block read v1, so it moves too (an upgrade from a build without the block).
    absent = Preferences.model_validate({})
    assert absent.investigator_logs.mode == "v2" and absent.investigator_logs.mode_version == 1
    stored = Preferences.model_validate({"investigator_logs": {"mode": "v1"}}).model_dump(mode="json")
    # Once: a later choice of v1 at the current version stays v1.
    stored["investigator_logs"]["mode"] = "v1"
    again = Preferences.model_validate(stored)
    assert again.investigator_logs.mode == "v1" and again.investigator_logs.mode_version == 1
    kept = Preferences.model_validate({"investigator_logs": {"mode": "v2", "mode_version": 0}})
    assert kept.investigator_logs.mode == "v2"


def test_the_stamp_is_a_migration_key() -> None:
    assert ("investigator_logs", "mode_version") in MIGRATION_STAMP_KEYS


# --------------------------------------------------------------------------- #
# Settings writes
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("body,detail", [
    ({"investigator_logs": "v2"}, "Invalid settings: investigator_logs must be an object"),
    ({"investigator_logs": {"mode": "v3"}},
     "Invalid settings: investigator_logs.mode must be v1 or v2 (received 'v3')"),
    ({"investigator_logs": {"sources": "some"}},
     "Invalid settings: investigator_logs.sources must be all or origin (received 'some')"),
    ({"investigator_logs": {"max_window": "90d"}},
     "Invalid settings: investigator_logs.max_window must be 24h, 7d or 30d (received '90d')"),
    ({"investigator_logs": {"opening_read": "yes"}},
     "Invalid settings: investigator_logs.opening_read must be true or false (received 'yes')"),
    ({"investigator_logs": {"max_tool_calls": 21}},
     "Invalid settings: investigator_logs.max_tool_calls must be between 2 and 20 (received 21)"),
    ({"investigator_logs": {"max_tokens": 999}},
     "Invalid settings: investigator_logs.max_tokens must be at least 1000 (received 999)"),
    ({"investigator_logs": {"timeout_seconds": 29.5}},
     "Invalid settings: investigator_logs.timeout_seconds must be at least 30 (received 29.5)"),
    ({"caps": {"max_log_reads_per_investigation": 101}},
     "Invalid settings: caps.max_log_reads_per_investigation must be at most 100 (received 101)"),
    ({"caps": {"max_log_reads_per_minute_per_source": 9}},
     "Invalid settings: caps.max_log_reads_per_minute_per_source must be at least 10 (received 9)"),
])
def test_settings_writes_answer_422(client, body, detail) -> None:
    res = client.put("/api/settings", json=body)
    assert res.status_code == 422, res.text
    assert res.json()["detail"] == detail


def test_a_settings_write_keeps_the_stamp(client) -> None:
    state = client.app.state.tlsoc
    res = client.put("/api/settings", json={"investigator_logs": {"mode": "v2", "mode_version": 9}})
    assert res.status_code == 200, res.text
    assert state.prefs.investigator_logs.mode == "v2"
    assert state.prefs.investigator_logs.mode_version == 0
    res = client.put("/api/settings", json={"caps": {"max_log_reads_per_investigation": 40}})
    assert res.status_code == 200 and state.prefs.caps.max_log_reads_per_investigation == 40
    assert state.prefs.investigator_logs.mode == "v2"

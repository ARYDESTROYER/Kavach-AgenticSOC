"""R21-RBS part 1 (SPEC 12.1): the runbook selection contract, with no behaviour change.

The configuration block and its write checks, the selector's Rules path, the selection facts
on cases and their storage, the recording on the ``runbook.selected`` row, rule name
patterns and the editor's warnings. Rules stays the default and chooses exactly as before
(the golden table holds that); nothing here calls a model or reads a log source.
"""

from __future__ import annotations

import logging

import pytest

from app import config as config_module
from app.api.runbook_selection_settings import (
    hold_selection_mode_in_demo,
    overlay_demo_selection_mode,
    reject_out_of_range_runbook_selection,
)
from app.config import (
    RUNBOOK_SELECTION_AVAILABLE_MODES,
    RUNBOOK_SELECTION_BOUNDS,
    RUNBOOK_SELECTION_MODES,
    Preferences,
    RunbookSelectionConfig,
)


def make_selection_methods_available(monkeypatch: pytest.MonkeyPatch, *methods: str) -> None:
    """Make built selection methods choosable for one test's run, beside Rules. SIGNOFF W6 holds
    back a method that misses a gate on the second holdout (since SIGNOFF I104 that is Similar
    description alone); the load repair, the settings check, the selection routes and the
    selector all read ``config.RUNBOOK_SELECTION_AVAILABLE_MODES`` when asked, so a test of how
    a method behaves once a person has chosen it sets it here, never in the shipped tuple."""
    monkeypatch.setattr(config_module, "RUNBOOK_SELECTION_AVAILABLE_MODES", ("rules", *methods))


@pytest.fixture
def scored_available(monkeypatch: pytest.MonkeyPatch) -> None:
    """A release where Weighted score may be chosen (:func:`make_selection_methods_available`)."""
    make_selection_methods_available(monkeypatch, "scored")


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
    # Every available mode is accepted as written; a built method that missed its corpus gate
    # (SIGNOFF S5) reads Rules, with the warning.
    for mode in RUNBOOK_SELECTION_MODES:
        if mode in RUNBOOK_SELECTION_AVAILABLE_MODES:
            assert RunbookSelectionConfig.model_validate({"mode": mode}).mode == mode
            continue
        caplog.clear()
        with caplog.at_level(logging.WARNING):
            assert RunbookSelectionConfig.model_validate({"mode": mode}).mode == "rules"
        assert (f"Preferences.runbooks.selection.mode={mode!r} is not available in this release; "
                "repaired to 'rules'") in caplog.text
    assert set(RUNBOOK_SELECTION_BOUNDS) == {"min_score", "similar_min_score", "similar_margin", "ai_shortlist_size"}


@pytest.mark.usefixtures("scored_available")
def test_selection_block_marks_a_current_runbooks_block() -> None:
    """A stored ``runbooks`` block that names only ``selection`` is in the current vocabulary:
    it is stamped, never remapped as a retired block."""
    prefs = Preferences.model_validate({"runbooks": {"enabled": False, "selection": {"mode": "scored"}}})
    assert prefs.runbooks.enabled is False
    assert prefs.runbooks.selection.mode == "scored"


#: The available methods as the 422 lists them ("rules or scored").
_CHOICES = (RUNBOOK_SELECTION_AVAILABLE_MODES[0] if len(RUNBOOK_SELECTION_AVAILABLE_MODES) == 1 else
            ", ".join(RUNBOOK_SELECTION_AVAILABLE_MODES[:-1]) + " or " + RUNBOOK_SELECTION_AVAILABLE_MODES[-1])


@pytest.mark.parametrize(("block", "detail"), [
    ("scored", "Invalid settings: runbooks.selection must be an object"),
    ({"mode": "fancy"},
     f"Invalid settings: runbooks.selection.mode must be {_CHOICES} (received 'fancy')"),
    *[({"mode": mode},
       f"Invalid settings: runbooks.selection.mode {mode} is not available in this release: it missed its "
       f"selection quality gate (choose {_CHOICES})")
      for mode in RUNBOOK_SELECTION_MODES if mode not in RUNBOOK_SELECTION_AVAILABLE_MODES],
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


@pytest.mark.usefixtures("scored_available")
def test_settings_accepts_every_valid_value(client) -> None:
    body = {"mode": "scored", "min_score": 0.2, "similar_min_score": 10, "similar_margin": 0.7,
            "ai_close_calls_only": False, "ai_shortlist_size": 5.0, "use_source_techniques": False}
    reject_out_of_range_runbook_selection(body)
    r = client.put("/api/settings", json={"runbooks": {"selection": body}})
    assert r.status_code == 200, r.text
    sel = r.json()["prefs"]["runbooks"]["selection"]
    assert sel["mode"] == "scored" and sel["ai_shortlist_size"] == 5 and sel["use_source_techniques"] is False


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


@pytest.mark.usefixtures("scored_available")
def test_selection_null_means_no_change(client) -> None:
    r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "scored", "min_score": 0.55}}})
    assert r.status_code == 200, r.text
    r = client.put("/api/settings", json={"runbooks": {"selection": None, "fallback": False}})
    assert r.status_code == 200, r.text
    sel = r.json()["prefs"]["runbooks"]["selection"]
    assert sel["mode"] == "scored" and sel["min_score"] == 0.55
    assert r.json()["prefs"]["runbooks"]["fallback"] is False
    assert client.app.state.tlsoc.prefs.runbooks.selection.mode == "scored"


@pytest.mark.usefixtures("scored_available")
def test_mode_change_in_demo_is_held_not_stored_unit() -> None:
    """SIGNOFF S6: in Demo Mode the real save keeps the stored method and the method asked for
    is returned for the Demo run to hold; off Demo Mode nothing changes."""
    from types import SimpleNamespace

    current = Preferences()
    changed = Preferences.model_validate({"runbooks": {"selection": {"mode": "scored", "min_score": 0.6}}})
    body = {"runbooks": {"selection": {"mode": "scored", "min_score": 0.6}}}
    real = SimpleNamespace(demo_active=False)
    assert hold_selection_mode_in_demo(real, body, current, changed) == (changed, None)
    demo = SimpleNamespace(demo_active=True)
    kept, asked = hold_selection_mode_in_demo(demo, body, current, changed)
    assert asked == "scored"
    assert kept.runbooks.selection.mode == "rules" and kept.runbooks.selection.min_score == 0.6
    # A body that does not name the method asks for nothing.
    other = Preferences.model_validate({"runbooks": {"selection": {"min_score": 0.6}}})
    assert hold_selection_mode_in_demo(demo, {"runbooks": {"selection": {"min_score": 0.6}}}, current, other) == (
        other, None)
    # The overlay shows the Demo's method only while one is held.
    doc = Preferences().model_dump(mode="json")
    assert overlay_demo_selection_mode(SimpleNamespace(demo_selection_mode=None), doc)["runbooks"]["selection"][
        "mode"] == "rules"
    assert overlay_demo_selection_mode(SimpleNamespace(demo_selection_mode="scored"), doc)["runbooks"][
        "selection"]["mode"] == "scored"


@pytest.mark.usefixtures("scored_available")
def test_mode_change_in_demo_is_held_in_the_demo(client) -> None:
    """SIGNOFF S6 (review RBS1-R2, RBS1-T1): a person evaluating in the seeded Demo can switch
    methods. The Demo run holds the method (its execution settings and the settings reads show
    it, audited in the Demo audit log), the stored method never changes (so no real runbook
    trial ends), and the choice ends with the Demo run."""
    state = client.app.state.tlsoc
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=0))
    try:
        r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "scored"}}})
        assert r.status_code == 200, r.text
        assert r.json()["prefs"]["runbooks"]["selection"]["mode"] == "scored"
        assert state.prefs.runbooks.selection.mode == "rules"
        assert state.execution_prefs.runbooks.selection.mode == "scored"
        assert state.demo_selection_mode == "scored"
        assert client.get("/api/settings").json()["prefs"]["runbooks"]["selection"]["mode"] == "scored"
        assert client.get("/api/settings/runbooks").json()["value"]["selection"]["mode"] == "scored"
        rows = client.portal.call(lambda: state.audit.records(surface="settings", limit=50))
        held = [row for row in rows if any(c.get("field") == "runbooks.selection.mode"
                                           for c in (row.get("changes") or []))]
        assert held and held[0]["changes"][0]["before"] == "rules" and held[0]["changes"][0]["after"] == "scored"
        # The real settings' audit log records no change of method: the stored one never moved.
        real_rows = client.portal.call(lambda: state.control_audit.records(surface="settings", limit=50))
        assert not [row for row in real_rows if any(c.get("field") == "runbooks.selection.mode"
                                                    for c in (row.get("changes") or []))]
        # Every other selection key saves to the stored settings in Demo Mode, and the Demo's
        # method stays held.
        r = client.put("/api/settings", json={"runbooks": {"selection": {"min_score": 0.65}}})
        assert r.status_code == 200, r.text
        assert state.prefs.runbooks.selection.min_score == 0.65
        assert state.prefs.runbooks.selection.mode == "rules"
        assert r.json()["prefs"]["runbooks"]["selection"]["mode"] == "scored"
        assert state.execution_prefs.runbooks.selection.min_score == 0.65
    finally:
        client.portal.call(state.disable_demo)
    # The choice ended with the Demo run; outside Demo Mode the method saves.
    assert state.demo_selection_mode is None
    assert client.get("/api/settings").json()["prefs"]["runbooks"]["selection"]["mode"] == "rules"
    r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "scored"}}})
    assert r.status_code == 200, r.text
    assert state.prefs.runbooks.selection.mode == "scored"


def test_this_release_offers_weighted_score_and_ai_picks(client, caplog: pytest.LogCaptureFixture) -> None:
    """SIGNOFF I104: once G1 counts against a method only the must-not picks Rules does not make
    too, Weighted score and AI picks pass every gate on the second holdout and the tune split, so
    the shipped release offers them beside Rules, which stays the default; Similar description
    misses G10 and is held back. A stored ``scored`` or ``ai_shortlist`` reads as stored and runs
    as itself; a stored ``similar`` reads Rules, with the warning; a settings write takes the
    first two and refuses Similar description, naming the methods it may choose."""
    from app.engine.runbook_select import SelectionContext, context_from_prefs

    assert RUNBOOK_SELECTION_AVAILABLE_MODES == ("rules", "scored", "ai_shortlist")
    assert Preferences().runbooks.selection.mode == "rules"
    state = client.app.state.tlsoc
    for mode in ("scored", "ai_shortlist"):
        caplog.clear()
        with caplog.at_level(logging.WARNING):
            stored = Preferences.model_validate({"runbooks": {"selection": {"mode": mode}}})
        assert stored.runbooks.selection.mode == mode
        assert "not available in this release" not in caplog.text
        assert context_from_prefs(stored).effective_method == mode
        r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": mode}}})
        assert r.status_code == 200, r.text
        assert r.json()["prefs"]["runbooks"]["selection"]["mode"] == mode
        assert state.prefs.runbooks.selection.mode == mode
        assert client.get("/api/settings").json()["prefs"]["runbooks"]["selection"]["mode"] == mode
    caplog.clear()
    with caplog.at_level(logging.WARNING):
        stored = Preferences.model_validate({"runbooks": {"selection": {"mode": "similar"}}})
    assert stored.runbooks.selection.mode == "rules"
    assert ("Preferences.runbooks.selection.mode='similar' is not available in this release; "
            "repaired to 'rules'") in caplog.text
    # An in-memory copy that names Similar description still runs Rules.
    held = stored.runbooks.selection.model_copy(update={"mode": "similar"})
    assert SelectionContext(config=held).effective_method == "rules"
    r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "similar"}}})
    assert r.status_code == 422, r.text
    assert r.json()["detail"] == (
        "Invalid settings: runbooks.selection.mode similar is not available in this release: it "
        "missed its selection quality gate (choose rules, scored or ai_shortlist)")
    assert state.prefs.runbooks.selection.mode == "ai_shortlist"


def test_mode_change_in_demo_holds_each_offered_method(client) -> None:
    """SIGNOFF S6 with the methods this release offers (SIGNOFF I104): in the seeded Demo a
    person can switch to Weighted score or AI picks and the Demo run holds it while the stored
    method stays Rules; Similar description is refused there as everywhere."""
    state = client.app.state.tlsoc
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=0))
    try:
        for mode in ("scored", "ai_shortlist"):
            r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": mode}}})
            assert r.status_code == 200, r.text
            assert r.json()["prefs"]["runbooks"]["selection"]["mode"] == mode
            assert state.demo_selection_mode == mode
            assert state.execution_prefs.runbooks.selection.mode == mode
            assert state.prefs.runbooks.selection.mode == "rules"
        r = client.put("/api/settings", json={"runbooks": {"selection": {"mode": "similar"}}})
        assert r.status_code == 422, r.text
        assert state.demo_selection_mode == "ai_shortlist"
    finally:
        client.portal.call(state.disable_demo)
    assert state.demo_selection_mode is None
    assert state.prefs.runbooks.selection.mode == "rules"


# --------------------------------------------------------------------------- #
# Selection facts from member events (SPEC 4.1.1)
# --------------------------------------------------------------------------- #
def _event(i: int = 0, *, rule_name: str | None = None, source: dict | None = None,
           source_id: str | None = "src-a"):
    from app.models import RawEvent

    return RawEvent(id=f"e{i}", source=source or {}, rule_name=rule_name, source_id=source_id)


def test_extract_rule_names_paths_and_bounds() -> None:
    from app.engine.runbook_select import extract_selection_facts

    events = [
        _event(1, rule_name="Brute force against SSH"),
        _event(2, rule_name="  "),  # empty: falls back to the paths
        _event(3, source={"kibana.alert.rule.name": "Kibana rule"}),
        _event(4, source={"kibana": {"alert": {"rule": {"name": "Nested kibana rule"}}}}),
        _event(5, source={"rule": {"name": "", "description": "Wazuh description"}}),
        _event(6, rule_name="brute FORCE against ssh"),  # a duplicate ignoring case
        _event(7, rule_name="SSHD-FAIL"),  # equal to a rule value ignoring case: dropped
        _event(8, rule_name="x" * 400),
        _event(9, rule_name="sixth name"),
        _event(10, rule_name="line one\nline\x00two"),
    ]
    facts = extract_selection_facts(events, rule_values=["sshd-fail"], recorded_at="2026-12-22T00:00:00Z")
    assert facts.rule_names == [
        "Brute force against SSH", "Kibana rule", "Nested kibana rule", "Wazuh description", "x" * 200,
    ]
    assert facts.recorded_at == "2026-12-22T00:00:00Z"
    assert all(len(n) <= 200 for n in facts.rule_names)
    # Cleaned to one line.
    only = extract_selection_facts([_event(1, rule_name="line one\nline\x00two")])
    assert only.rule_names == ["line onelinetwo"]


def test_extract_source_techniques_paths_lists_and_strings() -> None:
    from app.engine.runbook_select import SOURCE_TECHNIQUE_PATHS, extract_selection_facts

    assert "rule.mitre.id" in SOURCE_TECHNIQUE_PATHS and "_demo.mitre_technique_id" not in SOURCE_TECHNIQUE_PATHS
    events = [
        _event(1, source={"threat": {"technique": [{"id": "T1110", "subtechnique": [{"id": "T1110.003"}]},
                                                     {"id": ["t1078"]}]}}),
        _event(2, source={"kibana.alert.rule.threat": [{"technique": {"id": "T1566"}}]}),
        _event(3, source={"rule": {"mitre": {"id": ["T1021.001", "not-a-technique"]}}}),
        _event(4, source={"mitre_technique_id": "T1190, T1505.003;T1059 bad"}),
        _event(5, source={"annotations": {"mitre_attack": {"mitre_technique_id": ["T1048"]}}}),
        _event(6, source={"mitre": "T1110,T1486"}),
        _event(7, source={"mitre": {"technique": "T9999"}}),  # an object, not a leaf: ignored
        _event(8, source={"threat.technique.id": "T1071"}),  # a flattened key
    ]
    facts = extract_selection_facts(events)
    assert facts.source_techniques == [
        "T1110", "T1078", "T1110.003", "T1566", "T1021.001", "T1190", "T1505.003", "T1059", "T1048",
        "T1486", "T1071",
    ]
    many = [_event(i, source={"mitre": f"T{1000 + i}"}) for i in range(40)]
    assert len(extract_selection_facts(many).source_techniques) == 20


def test_extract_demo_path_only_for_demo_sources() -> None:
    from app.engine.demo_sources import DEMO_SOURCE_SPECS
    from app.engine.runbook_select import extract_selection_facts

    demo_id = DEMO_SOURCE_SPECS["entra"].source_id
    source = {"_demo": {"mitre_technique_id": ["T1078", "T1556"]}}
    assert extract_selection_facts([_event(1, source=source, source_id=demo_id)]).source_techniques == [
        "T1078", "T1556"]
    assert extract_selection_facts([_event(1, source=source, source_id="tenant-entra")]).source_techniques == []


def test_extract_reads_at_most_200_events() -> None:
    from app.engine.runbook_select import extract_selection_facts

    events = [_event(i, source={}) for i in range(200)] + [_event(200, rule_name="late", source={"mitre": "T1110"})]
    facts = extract_selection_facts(events)
    assert facts.rule_names == [] and facts.source_techniques == []


def test_case_selection_facts_repair_on_load() -> None:
    from app.constants import EntityType, SourceSurface
    from app.models import Case, CaseSelectionFacts, Entity

    def case(facts):
        return Case(case_id="c", cluster_signature="s", source_surface=SourceSurface.INVESTIGATE,
                    entity=Entity(type=EntityType.IP, value="192.0.2.1"), selection_facts=facts)

    repaired = case({
        "version": "x", "recorded_at": 5,
        "rule_names": ["a" * 300, "b", "b", " ", "c\x00d", "e", "f", "g"],
        "source_techniques": ["t1110", "T1110", "bad", 5, "T1021.001"] + [f"T{1000 + i}" for i in range(30)],
        "ai_choice": {"confidence": "certain"},
        "guidance": {"runbook_id": "brute-force-password-spray", "version": 1, "method": "rules",
                     "posture": "guides_agent", "at": "2026-12-22T00:00:00Z"},
        "unknown": "kept out",
    }).selection_facts
    assert isinstance(repaired, CaseSelectionFacts)
    assert repaired.version == 1 and repaired.recorded_at == ""
    assert repaired.rule_names == ["a" * 200, "b", "cd", "e", "f"]
    assert repaired.source_techniques[:2] == ["T1110", "T1021.001"] and len(repaired.source_techniques) == 20
    assert repaired.ai_choice is None
    assert repaired.guidance is not None and repaired.guidance.runbook_id == "brute-force-password-spray"
    # A malformed block reads as "not recorded"; a case always loads.
    assert case("junk").selection_facts is None
    assert case(["a"]).selection_facts is None
    assert case(None).selection_facts is None
    # An unknown method from a newer build reads the guidance as absent, never rejects the case.
    newer = case({"guidance": {"method": "precedent", "posture": "guides_agent"}}).selection_facts
    assert newer is not None and newer.guidance is None


# --------------------------------------------------------------------------- #
# The selector (SPEC 4.3, 5.2)
# --------------------------------------------------------------------------- #
def _catalog():
    from app.agents.pipeline import builtin_runbook_catalog

    return builtin_runbook_catalog()


def test_rules_selection_record_and_postures() -> None:
    from app.config import RunbookSelectionConfig
    from app.engine.runbook_match import CaseFacts
    from app.engine.runbook_select import SelectionContext, SelectionInput, describe_selection, select

    ctx = SelectionContext(config=RunbookSelectionConfig(), fallback=True)
    shared = select(SelectionInput(facts=CaseFacts(rule_values=("identity_signin",))), _catalog(), ctx)
    assert shared.method == "rules" and shared.posture == "guides_agent" and shared.tier == 3
    assert shared.winner is not None and shared.winner.id == "compromised-account"
    record = shared.record
    assert (record.method, record.posture, record.basis, record.weights_version) == (
        "rules", "guides_agent", "before_verdict", None)
    assert record.exact_matches == 2
    assert [(a.id, a.tier, a.score) for a in record.alternatives] == [
        ("cloud-identity-keys", 3, None), ("generic-incident", 0, None)]
    assert record.factors == [] and record.facts_recorded is True
    assert describe_selection(shared) == "Matched rule identity_signin."
    fallback = select(SelectionInput(facts=CaseFacts(rule_values=("nothing-matches",))), _catalog(), ctx)
    assert (fallback.posture, fallback.tier, fallback.winner.id) == ("fallback", 0, "generic-incident")
    assert fallback.record.exact_matches == 0
    none = select(SelectionInput(facts=CaseFacts(rule_values=("nothing-matches",))), _catalog(),
                  SelectionContext(config=RunbookSelectionConfig(), fallback=False))
    assert (none.posture, none.tier, none.winner) == ("none", None, None)
    assert describe_selection(none) == "No runbook matched this case."


def test_every_method_is_built() -> None:
    """Part 2 builds Weighted score, Similar description and AI picks' code path; a method name
    outside the four is refused."""
    from app.engine.runbook_match import CaseFacts
    from app.engine.runbook_select import SelectionContext, SelectionInput, select

    for method in ("scored", "similar", "ai_shortlist"):
        picked = select(SelectionInput(facts=CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))),
                        _catalog(), SelectionContext(method=method))
        assert picked.method == method and picked.winner is not None
        assert picked.winner.id == "brute-force-password-spray" and picked.posture == "guides_agent"
    with pytest.raises(ValueError):
        select(SelectionInput(facts=CaseFacts()), _catalog(), SelectionContext(method="precedent"))


def test_selection_input_from_case_reads_recorded_facts() -> None:
    from app.constants import EntityType, SourceSurface, Verdict
    from app.engine.runbook_select import selection_input_from_case
    from app.models import Case, Entity

    prefs = Preferences()
    case = Case(case_id="c", cluster_signature="s", source_surface=SourceSurface.INVESTIGATE,
                entity=Entity(type=EntityType.USER, value="alice"), rule_ids=["identity_signin"],
                verdict=Verdict.NEEDS_HUMAN, mitre=["T1078.004", "junk"], tags=["vip"],
                selection_facts={"recorded_at": "2026-12-22T00:00:00Z", "rule_names": ["Risky sign-in"],
                                 "source_techniques": ["T1078"]})
    after = selection_input_from_case(case, prefs, pre_verdict=False)
    assert after.basis == "after_verdict" and after.facts_recorded is True
    assert after.rule_names == ("Risky sign-in",) and after.source_techniques == ("T1078",)
    assert after.model_techniques == ("T1078.004",)
    assert after.facts.verdict == "NEEDS_HUMAN" and after.facts.tags == ("vip",)
    before = selection_input_from_case(case, prefs, pre_verdict=True)
    assert before.basis == "before_verdict" and before.model_techniques == ()
    assert (before.facts.verdict, before.facts.status, before.facts.tags, before.facts.mitre) == (None,) * 4
    legacy = selection_input_from_case(case.model_copy(update={"selection_facts": None}), prefs, pre_verdict=False)
    assert legacy.facts_recorded is False and legacy.rule_names == ()


def test_unpublished_and_manual_never_candidates() -> None:
    """Only Published runbooks are candidates: a draft and a version in review (a trial
    version is a version in review) never reach the selector."""
    import asyncio
    from types import SimpleNamespace

    from app.config import RunbookSelectionConfig
    from app.engine.runbook_match import CaseFacts
    from app.engine.runbook_runs import load_catalog
    from app.engine.runbook_select import SelectionContext, SelectionInput, select
    from app.es.fake import InMemoryESClient
    from app.models import AppliesWhen, RunbookDefinition, RunbookStep, RunbookVersionDoc
    from app.stores.memory import EsKVStore
    from app.stores.runbook_library import RunbookLibraryStore, StoredRunbook

    def doc(runbook_id: str, state: str, priority: int) -> StoredRunbook:
        definition = RunbookDefinition(
            id=runbook_id, title=f"Runbook {runbook_id}", summary="s", phases=["triage"], priority=priority,
            applies_when=AppliesWhen(rule_ids=["acme_rule"]),
            steps=[RunbookStep(id="s1", phase="triage", kind="check", title="Is it expected?")],
        )
        version = RunbookVersionDoc(
            version=1, state=state, definition=definition, author="alice", created_at="2026-10-01T00:00:00+00:00",
            published_at="2026-10-02T00:00:00+00:00" if state == "published" else None,
        )
        return StoredRunbook(id=runbook_id, versions=[version], created_by="alice")

    async def run():
        store = RunbookLibraryStore(EsKVStore(InMemoryESClient()))
        await store.create(doc("acme-draft", "draft", 100))
        await store.create(doc("acme-review", "in_review", 100))
        await store.create(doc("acme-live", "published", 10))
        return await load_catalog(SimpleNamespace(runbook_library=store))

    catalog = asyncio.run(run())
    ids = {entry.id for entry in catalog.matchable}
    assert "acme-live" in ids and not ({"acme-draft", "acme-review"} & ids)
    picked = select(SelectionInput(facts=CaseFacts(rule_values=("acme_rule",))), catalog.matchable,
                    SelectionContext(config=RunbookSelectionConfig()))
    assert picked.winner is not None and picked.winner.id == "acme-live"


def _imports(path) -> list[str]:
    import ast

    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (node.module or "")
            names.append(module)
            names.extend(f"{module}.{alias.name}" for alias in node.names)
    return names


def test_case_manager_untouched() -> None:
    """#3: the decision core is byte-identical, and the selection modules import none of it."""
    import hashlib
    from pathlib import Path

    app = Path(__file__).resolve().parents[1] / "app"
    pins = {
        "case_manager.py": "df09001ff38d6e988d5210f1df99e5ff30943a766418fcdadadedcc8338bceb0",
        "risk.py": "eedefbf740f5082c211c565b3774d49f553f43d513ed55bffed940a9db19b42d",
        "signatures.py": "6176901285784adeaa882c48eb705bfdf757436247edcffd7960af77c48eab0a",
    }
    for name, sha in pins.items():
        assert hashlib.sha256((app / "engine" / name).read_bytes()).hexdigest() == sha, name
    modules = [app / "engine" / "runbook_select.py", app / "api" / "runbook_selection_settings.py",
               *sorted((app / "engine" / "runbook_selection_eval").glob("*.py"))]
    for path in modules:
        imports = _imports(path)
        for banned in ("case_manager", "engine.risk", ".risk", "signatures"):
            assert not any(i.endswith(banned) or f"{banned}." in i for i in imports), (path.name, banned)
    # ``decide()`` never reads the selection facts.
    assert "selection_facts" not in (app / "engine" / "case_manager.py").read_text(encoding="utf-8")


def test_selection_reads_no_log_source() -> None:
    """#1: selection reads facts the pipeline already holds. The selector imports no log
    client, connector or tool, and selecting with every member event in hand makes no call."""
    from pathlib import Path

    from app.config import RunbookSelectionConfig
    from app.engine.runbook_select import SelectionContext, select, selection_input_from_cluster
    from app.models import Cluster, Entity
    from app.constants import EntityType

    app = Path(__file__).resolve().parents[1] / "app"
    for module in _imports(app / "engine" / "runbook_select.py"):
        segments = set(module.lstrip(".").split("."))
        assert not ({"es", "connectors", "tools", "llm", "gateway"} & segments), module

    cluster = Cluster(signature="sig", entity=Entity(type=EntityType.IP, value="192.0.2.7"),
                      group_by=EntityType.IP, rule_values=["sshd"],
                      member_events=[_event(1, rule_name="SSH brute force", source={"mitre": "T1110"})])
    inputs = selection_input_from_cluster(cluster, Preferences())
    assert inputs.rule_names == ("SSH brute force",) and inputs.source_techniques == ("T1110",)
    picked = select(inputs, _catalog(), SelectionContext(config=RunbookSelectionConfig()))
    assert picked.winner is not None and picked.winner.id == "brute-force-password-spray"


# --------------------------------------------------------------------------- #
# Selection facts on cases (SPEC 5.6, RBS-D6)
# --------------------------------------------------------------------------- #
def _named_cluster(rule: str = "web_shell_php", *, n: int = 3, name: str = "PHP web shell executed",
                   technique: str = "T1505.003", ip: str = "10.10.109.72"):
    from app.constants import EntityType
    from app.engine.correlation import cluster_from_events
    from tests.conftest import make_raw_event

    base = 1_700_000_000_000
    events = []
    for i in range(n):
        ev = make_raw_event(id=f"e{i}", ip=ip, rule=rule, ts_millis=base + i * 1000)
        ev.rule_name = name
        ev.source["threat"] = {"technique": {"id": [technique]}}
        events.append(ev)
    return cluster_from_events(EntityType.IP, ip, events)


def _quiet(prefs):
    return prefs.model_copy(update={"enrichment": prefs.enrichment.model_copy(update={"enabled": False})})


async def test_pipeline_stamps_selection_facts(app_state, mock_provider) -> None:
    """All four builders write the facts of the cluster's member events."""
    from app.agents.pipeline import _fail_to_human_case
    from app.config import AnalystRulePolicy
    from app.constants import SourceSurface

    prefs = _quiet(app_state.prefs)
    # 1. The investigation (``_assemble_case``).
    case = await app_state.pipeline.investigate_cluster(
        _named_cluster(), SourceSurface.AUTOMATED_SCAN, prefs, force=True)
    facts = case.selection_facts
    assert facts is not None and facts.recorded_at
    assert facts.rule_names == ["PHP web shell executed"]
    assert facts.source_techniques == ["T1505.003"]
    stored = await app_state.cases.get(case.case_id)
    assert stored.selection_facts == facts
    # 2. The candidate (``_register_candidate_locked``).
    candidate = await app_state.pipeline.register_candidate(
        _named_cluster("dns_tunnel", name="DNS tunnelling suspected", technique="T1071.004", ip="10.10.109.73"),
        SourceSurface.AUTOMATED_SCAN, prefs, awaiting_reason="below the floor")
    assert candidate.selection_facts.rule_names == ["DNS tunnelling suspected"]
    assert candidate.selection_facts.source_techniques == ["T1071.004"]
    # 3. The declared-benign close (``_close_by_analyst_policy``).
    declared = prefs.model_copy(update={"analyst_rule_policies": [
        AnalystRulePolicy(rule_id="ci_runner", reason="Internal CI runner.")]})
    await app_state.update_prefs(declared)
    closed = await app_state.pipeline.investigate_cluster(
        _named_cluster("ci_runner", name="CI runner shell", technique="T1059", ip="10.10.109.74"),
        SourceSurface.AUTOMATED_SCAN, app_state.prefs)
    assert closed.analyst_policy is not None
    assert closed.selection_facts.rule_names == ["CI runner shell"]
    assert closed.selection_facts.source_techniques == ["T1059"]
    # 4. The failed run (``_fail_to_human_case``).
    failed = _fail_to_human_case("case-failed", _named_cluster(), SourceSurface.AUTOMATED_SCAN, "boom",
                                 None, prefs)
    assert failed.selection_facts.rule_names == ["PHP web shell executed"]


def _stored_case_with_facts():
    from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
    from app.models import Case, Entity

    return Case(
        case_id="case-kept", cluster_signature="sig-kept", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value="10.10.109.72"), rule_ids=["web_shell_php"],
        verdict=Verdict.NEEDS_HUMAN, status=CaseStatus.NEEDS_HUMAN,
        selection_facts={
            "recorded_at": "2026-12-01T00:00:00Z", "rule_names": ["Earlier name"],
            "source_techniques": ["T1190"],
            "ai_choice": {"runbook_id": "web-application-attack", "version": 1, "confidence": "high",
                          "shortlist": ["web-application-attack", "scanning-reconnaissance"],
                          "asked_at": "2026-12-01T00:00:00Z"},
            "guidance": {"runbook_id": "web-application-attack", "version": 1, "method": "rules",
                         "posture": "guides_agent", "at": "2026-12-01T00:00:00Z"},
        },
    )


def test_builders_keep_ai_choice_and_guidance_they_do_not_write() -> None:
    from app.agents.pipeline import _fail_to_human_case, _selection_facts
    from app.constants import SourceSurface

    existing = _stored_case_with_facts()
    rebuilt = _fail_to_human_case("case-kept", _named_cluster(), SourceSurface.AUTOMATED_SCAN, "boom",
                                  existing, Preferences())
    facts = rebuilt.selection_facts
    assert facts.rule_names == ["PHP web shell executed"]  # this run's members
    assert facts.ai_choice == existing.selection_facts.ai_choice
    assert facts.guidance == existing.selection_facts.guidance
    # The stored case is never mutated by the rebuild.
    assert existing.selection_facts.rule_names == ["Earlier name"]
    # The investigation path replaces only the guidance.
    from app.models import RecordedGuidance

    fresh = RecordedGuidance(runbook_id=None, method="rules", posture="fallback", at="2026-12-22T00:00:00Z")
    out = _selection_facts(existing, _named_cluster(), guidance=fresh)
    assert out.guidance == fresh and out.ai_choice == existing.selection_facts.ai_choice


def test_rebuild_without_members_keeps_facts() -> None:
    from app.agents.pipeline import _fail_to_human_case, _selection_facts
    from app.constants import SourceSurface
    from app.models import RecordedGuidance

    existing = _stored_case_with_facts()
    bare = _named_cluster()
    bare.member_events = []
    rebuilt = _fail_to_human_case("case-kept", bare, SourceSurface.AUTOMATED_SCAN, "boom", existing,
                                  Preferences())
    assert rebuilt.selection_facts == existing.selection_facts
    # A case with no stored facts and no members gets none, unless a guidance is written; then
    # the block holds only the guidance and says its facts were not recorded.
    assert _selection_facts(None, bare) is None
    only = _selection_facts(None, bare, guidance=RecordedGuidance(posture="none"))
    assert only is not None and only.recorded_at == "" and only.rule_names == []
    from app.engine.runbook_select import selection_input_from_case

    legacy = existing.model_copy(update={"selection_facts": only})
    assert selection_input_from_case(legacy, Preferences(), pre_verdict=False).facts_recorded is False


async def test_cases_mapping_extension_adds_selection_facts_only() -> None:
    import json

    from app.es import indices as indices_mod
    from app.es.fake import InMemoryESClient
    from app.es.indices import CASES_INDEX, CASES_MAPPING, bootstrap_indices, index_template_body
    from app.stores.cases import CaseStore

    assert CASES_MAPPING["properties"]["selection_facts"] == {"type": "object", "enabled": False}
    es = InMemoryESClient()
    old = json.loads(json.dumps(CASES_MAPPING))
    old["properties"].pop("selection_facts")
    await es.put_index_template(f"{CASES_INDEX}-template", index_template_body(CASES_INDEX, old))
    await es.create_index(f"{CASES_INDEX}-000001", {"aliases": {CASES_INDEX: {"is_write_index": True}},
                                                    "mappings": old})
    await bootstrap_indices(es)
    template = await es.get_index_template(f"{CASES_INDEX}-template")
    props = template["template"]["mappings"]["properties"]
    assert props["selection_facts"] == {"type": "object", "enabled": False}
    # Nothing else of the template moved: the only difference is the added property.
    assert {k: v for k, v in props.items() if k != "selection_facts"} == old["properties"]
    live = await es.get_index_mapping(f"{CASES_INDEX}-000001")
    live_props = next(iter(live.values()))["mappings"]["properties"]
    assert live_props["selection_facts"] == {"type": "object", "enabled": False}
    assert indices_mod.cases_selection_facts_storable(es) is True
    store = CaseStore(es)
    await store.save(_stored_case_with_facts())
    back = await store.get("case-kept")
    assert back.selection_facts.rule_names == ["Earlier name"]
    # The deploy template mirrors the mapping.
    from pathlib import Path

    golden = Path(__file__).resolve().parents[2] / "deploy" / "mappings" / "tlsoc-agent-cases.template.json"
    body = json.loads(golden.read_text())
    assert body["template"]["mappings"]["properties"]["selection_facts"] == {"type": "object", "enabled": False}


async def test_selection_facts_left_out_when_not_storable(caplog) -> None:
    import json

    from app.es import indices as indices_mod
    from app.es.fake import InMemoryESClient
    from app.es.indices import CASES_INDEX, CASES_MAPPING, bootstrap_indices, index_template_body
    from app.stores.cases import CaseStore

    # A live index that already maps ``selection_facts`` another way (dynamically, as text).
    es = InMemoryESClient()
    other = json.loads(json.dumps(CASES_MAPPING))
    other["properties"]["selection_facts"] = {"properties": {"rule_names": {"type": "text"}}}
    await es.put_index_template(f"{CASES_INDEX}-template", index_template_body(CASES_INDEX, other))
    await es.create_index(f"{CASES_INDEX}-000001", {"aliases": {CASES_INDEX: {"is_write_index": True}},
                                                    "mappings": other})
    await bootstrap_indices(es)
    assert indices_mod.cases_selection_facts_storable(es) is False
    store = CaseStore(es)
    with caplog.at_level(logging.WARNING):
        await store.save(_stored_case_with_facts())
        await store.save(_stored_case_with_facts())
    back = await store.get("case-kept")
    assert back is not None and back.selection_facts is None
    assert caplog.text.count("Runbook selection facts are left out of stored cases") == 1

    # A client that cannot read mappings: the facts are left out too.
    class _NoMappingES(InMemoryESClient):
        async def get_index_mapping(self, index):
            raise NotImplementedError("no mapping API")

    blind = _NoMappingES()
    await blind.put_index_template(f"{CASES_INDEX}-template", index_template_body(CASES_INDEX, CASES_MAPPING))
    await blind.create_index(f"{CASES_INDEX}-000001", {"aliases": {CASES_INDEX: {"is_write_index": True}}})
    await bootstrap_indices(blind)
    assert indices_mod.cases_selection_facts_storable(blind) is False


def test_older_reader_compatibility() -> None:
    """An older reader (a ``Case`` model without the field, extra keys ignored) loads a whole
    document written with ``selection_facts``; trial end reasons and ``attached_by`` keep the
    values an older release knows (SPEC 12.1, review RBS1-R9)."""
    from typing import get_args

    from pydantic import ConfigDict, create_model

    from app import models as m

    older_model = create_model(  # type: ignore[call-overload]
        "OlderCase",
        __config__=ConfigDict(extra="ignore"),
        **{name: (info.annotation, info) for name, info in m.Case.model_fields.items() if name != "selection_facts"},
    )
    assert "selection_facts" not in older_model.model_fields
    doc = _stored_case_with_facts().model_dump(mode="json")
    assert doc["selection_facts"]["rule_names"] == ["Earlier name"]
    older = older_model.model_validate(doc)
    assert older.case_id == "case-kept" and older.rule_ids == ["web_shell_php"]
    assert "selection_facts" not in older.model_dump()
    # Today's Case ignores an unknown key (no ``extra="forbid"``): an older reader reads it whole.
    assert m.Case.model_config.get("extra") in (None, "ignore")
    assert "selection_changed" not in set(get_args(m.RunbookTrialEndReason))
    assert set(get_args(m.RunAttachedBy)) == {"rule", "fallback", "person", "suggestion"}


async def test_selection_facts_round_trip_on_sqlite() -> None:
    """The SQL case repository stores the whole document, so the facts round trip on SQLite (the
    PostgreSQL lane's store) with no schema change (SPEC 12.1, review RBS1-T10)."""
    from app.stores.sql import SqlCaseRepository, build_async_engine, create_all

    engine = build_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        await create_all(engine)
        repo = SqlCaseRepository(engine)
        case = _stored_case_with_facts()
        await repo.save(case)
        read = await repo.get(case.case_id)
        assert read is not None
        assert read.selection_facts == case.selection_facts
        assert read.selection_facts.ai_choice.shortlist == ["web-application-attack", "scanning-reconnaissance"]
        assert read.selection_facts.guidance.method == "rules"
        # A case without facts reads None ("not recorded"), never an empty object.
        bare = case.model_copy(update={"case_id": "case-bare", "cluster_signature": "sig-bare",
                                       "selection_facts": None})
        await repo.save(bare)
        assert (await repo.get("case-bare")).selection_facts is None
    finally:
        await engine.dispose()


# --------------------------------------------------------------------------- #
# The seeded Demo history (SPEC 5.10)
# --------------------------------------------------------------------------- #
def _seeded_cases():
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import runbook_selection_golden as golden

    return golden.seeded_demo_cases(Preferences())


def test_demo_facts_from_story_rule_names() -> None:
    """A storyline case's stamped facts are what live extraction reads from that storyline's
    events as the case's own Demo source renders them, for every Demo source."""
    import random

    from app.engine import demo_generator as gen
    from app.engine.demo_runbook_selection import demo_selection_facts
    from app.engine.demo_sources import DEMO_SOURCE_SPECS, NativeDemoSource
    from app.engine.runbook_select import extract_selection_facts

    seen_sources = set()
    for case in _seeded_cases():
        story = next((gen.NATIVE_RULE_TO_STORY.get(r) for r in case.rule_ids if r in gen.NATIVE_RULE_TO_STORY), None)
        if story is None:
            continue
        key = next(k for k, spec in DEMO_SOURCE_SPECS.items() if spec.source_id == case.source_id)
        fresh = NativeDemoSource(key).storyline_raw(gen._STORYLINE_BY_ID[story], random.Random(7),  # noqa: SLF001
                                                    1_800_000_000_000, Preferences())
        expected = extract_selection_facts(fresh, rule_values=case.rule_ids)
        stamped = demo_selection_facts(case)
        assert (stamped.rule_names, stamped.source_techniques) == (expected.rule_names, expected.source_techniques)
        assert stamped.recorded_at == case.created_at
        seen_sources.add(key)
        if key == "qradar":
            # A QRadar offense names the rule by its value and carries no technique.
            assert stamped.rule_names == [] and stamped.source_techniques == []
        else:
            assert stamped.rule_names == [gen._STORYLINE_BY_ID[story].name]  # noqa: SLF001
            assert stamped.source_techniques == list(gen._STORYLINE_BY_ID[story].techniques)  # noqa: SLF001
    assert seen_sources == set(DEMO_SOURCE_SPECS)


def test_demo_cases_without_story_get_empty_recorded_facts() -> None:
    from app.engine.demo_runbook_selection import demo_selection_facts, stamp_demo_selection_facts

    cases = _seeded_cases()
    assert stamp_demo_selection_facts(cases) == len(cases)
    plain = [c for c in cases if c.rule_ids and c.rule_ids[0] in ("demo_noisy_scanner", "LP-ES-RISK-0099",
                                                                    "osquery_process_event", "web_access")]
    assert plain
    for case in plain:
        facts = case.selection_facts
        assert facts is not None and facts.recorded_at and facts.rule_names == [] and facts.source_techniques == []
    # The generator's own storyline rule on no Demo source reads its per-event names.
    from app.constants import EntityType, SourceSurface
    from app.models import Case, Entity

    legacy = Case(case_id="c", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
                  entity=Entity(type=EntityType.IP, value="198.51.100.42"), rule_ids=["demo_rdp_bruteforce"],
                  created_at="2026-12-01T00:00:00Z")
    facts = demo_selection_facts(legacy)
    assert facts.rule_names == ["RDP brute-force attempt", "RDP brute-force succeeded"]
    assert facts.source_techniques == ["T1110", "T1021.001"]
    # A case already stamped keeps its facts.
    assert stamp_demo_selection_facts(cases) == 0


async def test_every_seeded_demo_case_has_recorded_facts() -> None:
    """Enabling the seeded Demo leaves no case without selection facts (RBS-D6, D17): the
    seeded history is stamped through ``state.py``'s hook and the Event activity cases carry the
    facts of their member events (review RBS1-R4)."""
    from app.config import Secrets
    from app.engine.events_routing import is_event_activity
    from app.es.fake import InMemoryESClient
    from app.llm.providers import MockProvider
    from app.state import AppState

    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                      anthropic_api_key=None, openai_api_key=None)
    state = AppState.create(
        secrets=secrets, es=InMemoryESClient(),
        provider_overrides={"anthropic": MockProvider(), "openai": MockProvider(), "mock": MockProvider()},
    )
    await state.startup(start_poller=False)
    try:
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        await state.enable_demo(mode="seeded", seed=1337, history_days=10)
        cases, _ = await state.cases.list(limit=500, sort_field="created_at")
        assert len(cases) > 20
        missing = [c.case_id for c in cases if c.selection_facts is None or not c.selection_facts.recorded_at]
        assert missing == []
        activity = [c for c in cases if is_event_activity(c)]
        assert activity, "the seeded Demo holds Event activity cases"
        assert all(c.selection_facts.recorded_at == c.created_at for c in activity)
    finally:
        await state.disable_demo()
        await state.shutdown()


def test_demo_facts_deterministic() -> None:
    from app.engine.demo_runbook_selection import demo_selection_facts

    first = [demo_selection_facts(c).model_dump() for c in _seeded_cases()]
    second = [demo_selection_facts(c).model_dump() for c in _seeded_cases()]
    assert first == second


# --------------------------------------------------------------------------- #
# The record under Rules (SPEC 5.4) and the latest guidance (RBS-D23)
# --------------------------------------------------------------------------- #
async def test_selected_row_carries_rules_record(app_state, mock_provider) -> None:
    from app.constants import SourceSurface

    case = await app_state.pipeline.investigate_cluster(
        _named_cluster("sshd", name="SSH brute force", technique="T1110", ip="10.10.109.81"),
        SourceSurface.AUTOMATED_SCAN, _quiet(app_state.prefs), force=True)
    rows = [r for r in await app_state.audit.records_for_case(case.case_id)
            if r.get("action") == "runbook.selected"]
    assert rows, "the runbook.selected row is written"
    row = rows[-1]
    tool_input = row["tool_input"]
    assert tool_input["selection_method"] == "rules"
    payload = tool_input["runbook_selection"]
    assert payload["id"] == "brute-force-password-spray" and payload["status"] == "matched"
    record = payload["selection"]
    assert record["method"] == "rules" and record["posture"] == "guides_agent"
    assert record["basis"] == "before_verdict" and record["weights_version"] is None
    # ``result_summary`` keeps its ``key=value`` tokens.
    assert "runbook=brute-force-password-spray v1" in row["result_summary"]
    assert "reason=matched:" in row["result_summary"]


def test_rules_guidance_survives_a_pathological_event(monkeypatch: pytest.MonkeyPatch) -> None:
    """Rules never reads the member events' names or techniques, so neither a deeply nested
    list in an event nor a failing extraction can take its guidance away (review RBS1-T6)."""
    from app.agents.investigator import select_investigator_runbook
    from app.agents.pipeline import builtin_runbook_catalog
    from app.config import Preferences
    from app.engine import runbook_select

    cluster = _named_cluster("sshd", name="SSH brute force", technique="T1110", ip="10.10.109.83")
    nested: list = ["T1110"]
    for _ in range(3000):
        nested = [nested]
    cluster.member_events[0].source["mitre"] = nested
    guidance = select_investigator_runbook(cluster, Preferences(), builtin_runbook_catalog())
    assert guidance.status == "matched" and guidance.runbook_id == "brute-force-password-spray"
    assert runbook_select.values_at({"mitre": nested}, "mitre") == []

    def broken(*_a, **_k):
        raise RuntimeError("extraction failed")

    monkeypatch.setattr(runbook_select, "extract_selection_facts", broken)
    guidance = select_investigator_runbook(cluster, Preferences(), builtin_runbook_catalog())
    assert guidance.status == "matched" and guidance.runbook_id == "brute-force-password-spray"


async def test_selection_reads_the_facts_the_case_records(app_state, mock_provider, monkeypatch) -> None:
    """The investigation extracts its facts once: the selection reads exactly the names and
    techniques the case records, and the pipeline asks for Rules by name (review RBS1-R8)."""
    from app.agents import pipeline as pipeline_module
    from app.constants import SourceSurface

    seen: list[dict] = []
    real = pipeline_module.select_investigator_runbook

    def spy(*args, **kwargs):
        seen.append(kwargs)
        return real(*args, **kwargs)

    monkeypatch.setattr(pipeline_module, "select_investigator_runbook", spy)
    case = await app_state.pipeline.investigate_cluster(
        _named_cluster("sshd", name="SSH brute force", technique="T1110", ip="10.10.109.84"),
        SourceSurface.AUTOMATED_SCAN, _quiet(app_state.prefs), force=True)
    assert len(seen) == 1 and seen[0]["method"] is None  # the method in force
    read = seen[0]["selection_facts"]
    assert read.rule_names == case.selection_facts.rule_names == ["SSH brute force"]
    assert read.source_techniques == case.selection_facts.source_techniques == ["T1110"]
    assert read.recorded_at == case.selection_facts.recorded_at


@pytest.mark.parametrize("mode", ["scored", "similar", "ai_shortlist"])
async def test_pipeline_follows_the_stored_method(app_state, mock_provider, mode) -> None:
    """Part 2 runs the stored method before the verdict; a method that is not available (SIGNOFF
    S5) runs Rules even when an in-memory settings copy names it. On a case one runbook matches
    exactly, every method guides with that runbook (RBS-D3)."""
    from app.constants import SourceSurface

    prefs = _quiet(app_state.prefs)
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "selection": prefs.runbooks.selection.model_copy(update={"mode": mode})})})
    assert prefs.runbooks.selection.mode == mode
    case = await app_state.pipeline.investigate_cluster(
        _named_cluster("sshd", name="SSH brute force", technique="T1110", ip="10.10.109.85"),
        SourceSurface.AUTOMATED_SCAN, prefs, force=True)
    rows = [r for r in await app_state.audit.records_for_case(case.case_id)
            if r.get("action") == "runbook.selected"]
    tool_input = rows[-1]["tool_input"]
    ran = mode if mode in RUNBOOK_SELECTION_AVAILABLE_MODES else "rules"
    assert tool_input["runbook_status"] == "matched"
    assert tool_input["runbook_selection"]["id"] == "brute-force-password-spray"
    assert tool_input["selection_method"] == ran
    assert tool_input["runbook_selection"]["selection"]["method"] == ran
    assert case.selection_facts.guidance is not None and case.selection_facts.guidance.method == ran


async def test_selected_row_without_a_runbook_carries_the_record(app_state, mock_provider) -> None:
    from app.constants import SourceSurface

    prefs = _quiet(app_state.prefs)
    prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={"fallback": False})})
    case = await app_state.pipeline.investigate_cluster(
        _named_cluster("acme_unknown", name="Unknown thing", technique="T1001", ip="10.10.109.82"),
        SourceSurface.AUTOMATED_SCAN, prefs, force=True)
    rows = [r for r in await app_state.audit.records_for_case(case.case_id)
            if r.get("action") == "runbook.selected"]
    tool_input = rows[-1]["tool_input"]
    assert tool_input["runbook_selection"] is None and tool_input["runbook_status"] == "no_match"
    assert tool_input["selection"]["posture"] == "none" and tool_input["selection_method"] == "rules"


async def test_assemble_case_stamps_guidance(app_state, mock_provider) -> None:
    from app.constants import SourceSurface

    prefs = _quiet(app_state.prefs)
    case = await app_state.pipeline.investigate_cluster(
        _named_cluster("sshd", name="SSH brute force", technique="T1110", ip="10.10.109.83"),
        SourceSurface.AUTOMATED_SCAN, prefs, force=True)
    guidance = case.selection_facts.guidance
    assert guidance is not None and guidance.method == "rules" and guidance.posture == "guides_agent"
    assert guidance.at
    # Given only when the investigator consulted it, as ``Case.runbook_id`` records it.
    if case.runbook_id:
        assert (guidance.runbook_id, guidance.version) == (case.runbook_id, case.runbook_version)
    else:
        assert guidance.runbook_id is None
    # A case only the fallback matches: the investigator is given no runbook.
    other = await app_state.pipeline.investigate_cluster(
        _named_cluster("acme_unknown", name="Unknown thing", technique="T1001", ip="10.10.109.84"),
        SourceSurface.AUTOMATED_SCAN, prefs, force=True)
    fallback = other.selection_facts.guidance
    assert fallback is not None and fallback.runbook_id is None and fallback.posture == "fallback"


def test_recorded_guidance_given_or_not() -> None:
    from app.agents.investigator import GUIDANCE_MATCHED, RunbookGuidance
    from app.agents.pipeline import _recorded_guidance

    guidance = RunbookGuidance(status=GUIDANCE_MATCHED, runbook_id="web-application-attack", version=2,
                               text="...", posture="guides_agent")
    given = _recorded_guidance(guidance, given=True)
    assert (given.runbook_id, given.version, given.method, given.posture) == (
        "web-application-attack", 2, "rules", "guides_agent")
    not_given = _recorded_guidance(guidance, given=False)
    assert (not_given.runbook_id, not_given.version) == (None, None)


def test_people_only_never_reaches_the_prompt_part1() -> None:
    """The ``people_only`` status exists for the methods of later parts: such a pick is named
    and explained, never given to the investigator. Rules never makes one."""
    from app.agents.investigator import GUIDANCE_PEOPLE_ONLY, guidance_from_selection
    from app.config import RunbookSelectionConfig
    from app.engine.runbook_match import CaseFacts
    from app.engine.runbook_select import SelectionContext, SelectionInput, select
    from app.models import SelectionRecord

    rules = select(SelectionInput(facts=CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))),
                   _catalog(), SelectionContext(config=RunbookSelectionConfig()))
    assert rules.posture == "guides_agent"
    people = rules.__class__(
        method="scored", winner=rules.winner, explanation=rules.explanation, posture="people_only",
        tier=rules.tier, tied=0,
        record=SelectionRecord(method="scored", posture="people_only", basis="before_verdict"),
    )
    import app.agents.investigator as inv

    original = inv.describe_selection
    inv.describe_selection = lambda selection: "Chosen by Weighted score."
    try:
        guidance = guidance_from_selection(people, Preferences())
    finally:
        inv.describe_selection = original
    assert guidance.status == GUIDANCE_PEOPLE_ONLY == "people_only"
    assert guidance.runbook_id == "brute-force-password-spray" and guidance.text is None
    assert guidance.selected is False and guidance.retrieval_queries == ()
    assert guidance.audit_outcome == "success" and guidance.reason == "Chosen by Weighted score."
    assert guidance.selection_payload()["selection"]["posture"] == "people_only"


# --------------------------------------------------------------------------- #
# Rule name patterns (SPEC 4.3, RBS-D13)
# --------------------------------------------------------------------------- #
def _reference_glob(pattern: str, value: str) -> bool:
    """The iterative two-pointer wildcard algorithm the SPEC names: the reference the bounded
    matcher must agree with."""
    p = pattern.casefold()
    t = value[:512].casefold()
    pi = ti = 0
    star = -1
    mark = 0
    while ti < len(t):
        if pi < len(p) and (p[pi] == "?" or (p[pi] != "*" and p[pi] == t[ti])):
            pi += 1
            ti += 1
        elif pi < len(p) and p[pi] == "*":
            star, mark = pi, ti
            pi += 1
        elif star != -1:
            pi = star + 1
            mark += 1
            ti = mark
        else:
            return False
    while pi < len(p) and p[pi] == "*":
        pi += 1
    return pi == len(p)


def test_pattern_glob_matches_case_insensitive_and_linear(earlier_heap_frozen) -> None:
    import random
    import time

    from app.engine.runbook_match import glob_match

    assert glob_match("LP QRadar: *brute force*", "lp qradar: SSH Brute Force from 10 hosts")
    assert glob_match("*BRUTE?FORCE*", "ssh brute-force")
    assert not glob_match("*brute force", "brute force attempt")
    assert glob_match("auth*", "auth") and not glob_match("auth?", "auth")
    assert glob_match("*", "") and glob_match("*", "anything")
    # Only the first 512 characters of a value are compared.
    assert not glob_match("*tail", "x" * 600 + "tail")
    assert glob_match("x*", "x" * 600 + "tail")
    # The bounded matcher gives the reference algorithm's answer on every input.
    rng = random.Random(21)
    for _ in range(20_000):
        pattern = "".join(rng.choice("abA?*") for _ in range(rng.randint(0, 9)))
        value = "".join(rng.choice("abB") for _ in range(rng.randint(0, 12)))
        assert glob_match(pattern, value) == _reference_glob(pattern, value), (pattern, value)
    # The 512 by 200 worst case stays well inside its bound.
    shapes = ["*" + "a?" * 98 + "b*", "*" + "a" * 197 + "b*", "*" + "a" * 198 + "b",
              "*" + "a?" * 48 + "b*" + "a?" * 48 + "b*"]
    value = "a" * 512
    for shape in shapes:
        started = time.perf_counter()
        assert glob_match(shape, value) is False
        assert (time.perf_counter() - started) < 0.05, shape


def _definition_with_rules(rule_ids: list[str], *, runbook_id: str = "acme-patterns", priority: int | None = None):
    from app.engine.runbook_model import builtin_runbook

    base = builtin_runbook("brute-force-password-spray")
    assert base is not None
    applies = base.definition.applies_when.model_copy(update={"rule_ids": rule_ids})
    update: dict = {"id": runbook_id, "applies_when": applies}
    if priority is not None:
        update["priority"] = priority
    return base.definition.model_copy(update=update)


def test_pattern_validation_messages() -> None:
    from app.engine.runbook_model import validate_runbook

    def issues(rule_ids: list[str]) -> list[tuple[str, str, str]]:
        found = validate_runbook(_definition_with_rules(rule_ids), origin="operator")
        return [(i.path, i.code, i.message) for i in found if "pattern" in i.message]

    assert issues(["pattern:LP QRadar: *brute force*", "pattern:ssh?auth", "sshd"]) == []
    long_glob = "a" * 201
    assert issues(["pattern:", "pattern:*a*b*c*d", "pattern:a?b*", f"pattern:{long_glob}"]) == [
        ("applies_when.rule_ids[0]", "invalid", "Rule pattern 'pattern:' is empty after pattern:."),
        ("applies_when.rule_ids[1]", "invalid", "Rule pattern 'pattern:*a*b*c*d' has more than 3 *."),
        ("applies_when.rule_ids[2]", "invalid",
         "Rule pattern 'pattern:a?b*' needs at least 4 letters or digits besides * and ?."),
        ("applies_when.rule_ids[3]", "invalid",
         f"Rule pattern 'pattern:{'a' * 72}' is longer than 200 characters."),
    ]
    many = [f"pattern:rule{n:02d}*" for n in range(21)]
    assert issues(many) == [
        ("applies_when.rule_ids", "invalid", "A runbook can hold at most 20 rule patterns (21 given)."),
    ]
    assert issues(many[:20]) == []


def _matchable(runbook_id: str, rule_ids: list[str], *, priority: int = 50, published_at: str | None = None):
    from app.engine.runbook_match import MatchableRunbook

    return MatchableRunbook(
        id=runbook_id, version=1, origin="operator", published_at=published_at,
        definition=_definition_with_rules(rule_ids, runbook_id=runbook_id, priority=priority),
    )


def test_pattern_is_a_rule_hit_tier_3() -> None:
    from app.engine.runbook_match import CaseFacts, evaluate, match

    entry = _matchable("acme-brute", ["pattern:LP QRadar: *brute force*"])
    facts = CaseFacts(rule_values=("LP QRadar: SSH Brute Force", "other"), entity_types=("ip",))
    evaluation = evaluate(facts, entry.definition)
    assert evaluation.matches and evaluation.tier == 3
    result = match(facts, (entry,))
    assert result.winner is not None and result.winner.id == "acme-brute"
    assert result.explanation is not None and result.explanation.tier == 3
    rule = next(c for c in result.explanation.matched if c.criterion == "rule_ids")
    assert rule.value == ["LP QRadar: SSH Brute Force"]
    # A stored literal that does not start with the prefix still compares exactly.
    exact = _matchable("acme-exact", ["LP QRadar: *brute force*"])
    assert not evaluate(facts, exact.definition).matches


def test_invalid_stored_patterns_never_match(caplog: pytest.LogCaptureFixture) -> None:
    """A stored version written outside validation (before this release, or by hand) whose
    pattern the editor would refuse never matches: ``pattern:*`` cannot match every case, and an
    over-long pattern is never cut to a shorter one that matches more."""
    from app.engine.runbook_match import CaseFacts, evaluate, match, split_rule_entries
    from app.engine.runbook_model import rule_pattern_issues
    from app.engine.runbook_select import scan_legacy_pattern_ids

    facts = CaseFacts(rule_values=("sshd", "ab", "x" * 200), entity_types=("ip",))
    for entry in ("pattern:*", "pattern:ab", "pattern:a*b*c*d*e", "pattern:   ", "pattern:" + "x" * 200 + "*"):
        assert rule_pattern_issues([entry]), entry
        stored = _matchable("acme-legacy", [entry])
        assert not evaluate(facts, stored.definition).matches, entry
        assert match(facts, (stored,), fallback=False).winner is None, entry
    assert split_rule_entries(["pattern:*", "pattern:sshd*", "sshd"]) == (["sshd"], ["sshd*"])
    # A valid pattern beside an invalid one still matches.
    mixed = _matchable("acme-mixed", ["pattern:*", "pattern:*sshd*"])
    assert match(facts, (mixed,), fallback=False).winner.id == "acme-mixed"
    with caplog.at_level(logging.WARNING):
        scan_legacy_pattern_ids([mixed])
    assert "Runbook acme-mixed version 1: 1 of its pattern: entries are not valid rule name patterns" in caplog.text


def test_pattern_ranks_equal_to_exact_id() -> None:
    from app.engine.runbook_match import CaseFacts, match

    facts = CaseFacts(rule_values=("sshd",), entity_types=("ip",))
    exact = _matchable("acme-b-exact", ["sshd"], published_at="2026-12-01T00:00:00+00:00")
    pattern = _matchable("acme-a-pattern", ["pattern:sshd*"], published_at="2026-12-02T00:00:00+00:00")
    # Same tier and priority: the newer publish wins, whichever one is the pattern.
    assert match(facts, (exact, pattern)).winner.id == "acme-a-pattern"
    older = pattern.__class__(**{**pattern.__dict__, "published_at": "2026-11-01T00:00:00+00:00"})
    assert match(facts, (exact, older)).winner.id == "acme-b-exact"
    # A higher priority is how an author makes the exact id win.
    higher = _matchable("acme-b-exact", ["sshd"], priority=60, published_at="2026-12-01T00:00:00+00:00")
    assert match(facts, (higher, pattern)).winner.id == "acme-b-exact"


def test_pattern_whole_catalogue_worst_case(earlier_heap_frozen) -> None:
    import itertools
    import string
    import time

    from app.config import RunbookSelectionConfig
    from app.engine import runbook_match
    from app.engine.runbook_match import CaseFacts
    from app.engine.runbook_select import SelectionContext, SelectionInput, select

    # 20 distinct patterns of the slowest valid shape (3 stars at most) on each of 212 runbooks.
    tails = ("".join(t) for t in itertools.product(string.ascii_lowercase[2:] + string.digits, repeat=3))
    catalogue = []
    for n in range(212):
        patterns = [f"pattern:*{'a?' * 97}{next(tails)}*" for _ in range(20)]
        catalogue.append(_matchable(f"acme-{n:03d}", patterns, priority=n % 90))
    values = tuple("a" * 511 + str(k) for k in range(5))
    ctx = SelectionContext(config=RunbookSelectionConfig(), fallback=False)
    worst: list[float] = []
    for _ in range(3):  # up to three cold runs, so one noisy moment on a shared runner does not fail it
        runbook_match._GLOB_CACHE.clear()
        runbook_match._VALUE_CACHE.clear()
        started = time.perf_counter()
        picked = select(SelectionInput(facts=CaseFacts(rule_values=values, entity_types=("ip",))), catalogue, ctx)
        worst.append(time.perf_counter() - started)
        assert picked.winner is None
        if worst[-1] < 2.0:
            break
    assert min(worst) < 2.0, worst
    # A realistic catalogue: two ordinary patterns per runbook.
    realistic = [
        _matchable(f"acme-{n:03d}", [f"pattern:*rule {n} brute force*", f"pattern:LP QRadar: *{n} spray*"])
        for n in range(212)
    ]
    real_values = ("LP QRadar: SSH brute force", "sshd", "linux_auth", "Multiple login failures", "auth")
    timings = []
    for _ in range(3):  # the best of three, so one noisy moment on a shared runner does not fail it
        started = time.perf_counter()
        select(SelectionInput(facts=CaseFacts(rule_values=real_values, entity_types=("ip",))), realistic, ctx)
        timings.append(time.perf_counter() - started)
    assert min(timings) < 0.02, timings


def test_legacy_pattern_ids_logged_at_startup(caplog: pytest.LogCaptureFixture) -> None:
    import asyncio

    from app.config import Secrets
    from app.es.fake import InMemoryESClient
    from app.engine.runbook_select import scan_legacy_pattern_ids
    from app.models import RunbookVersionDoc
    from app.state import AppState
    from app.stores.runbook_library import StoredRunbook

    legacy = _matchable("acme-legacy", ["pattern:old literal", "sshd"])
    with caplog.at_level(logging.WARNING):
        assert scan_legacy_pattern_ids([legacy, _matchable("acme-plain", ["sshd"])]) == [("acme-legacy", 1)]
    assert ("Runbook acme-legacy version 1 has a rule id starting with pattern:; it is read as a rule name "
            "pattern from this release") in caplog.text

    es = InMemoryESClient()
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)

    async def boot(store_legacy: bool) -> None:
        state = AppState.create(secrets=secrets, es=es)
        await state.startup(start_poller=False)
        if store_legacy:
            definition = _definition_with_rules(["pattern:old literal*"], runbook_id="acme-legacy")
            await state.runbook_library.create(StoredRunbook(
                id="acme-legacy", created_by="alice",
                versions=[RunbookVersionDoc(version=1, state="published", definition=definition, author="alice",
                                            created_at="2026-10-01T00:00:00+00:00",
                                            published_at="2026-10-02T00:00:00+00:00")],
            ))
        await state.shutdown()

    caplog.clear()
    with caplog.at_level(logging.WARNING):
        asyncio.run(boot(True))
        assert "acme-legacy" not in caplog.text
        asyncio.run(boot(False))
    assert "Runbook acme-legacy version 1 has a rule id starting with pattern:" in caplog.text


# --------------------------------------------------------------------------- #
# Editor warnings (SPEC 9.6, RBS-D14)
# --------------------------------------------------------------------------- #
def _library_app():
    from fastapi.testclient import TestClient

    from tests.test_runbook_library_api import make_app

    box: dict = {}
    return TestClient(make_app(box)), box


def test_validate_warnings_shared_rule_and_builtin_copy(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.engine import runbook_catalog
    from app.engine.runbook_model import builtin_runbook
    from tests.test_runbook_library_api import definition

    def title(runbook_id: str) -> str:
        found = builtin_runbook(runbook_id)
        assert found is not None
        return found.definition.title

    client, _box = _library_app()
    with client:
        body = {"definition": definition("acme-brute")}
        checked = client.post("/api/runbooks/validate", json=body).json()
        assert checked["issues"] == []
        codes = [w["code"] for w in checked["warnings"]]
        assert codes.count("shared_rule") == 8 and codes[-1] == "duplicates_builtin"
        first = checked["warnings"][0]
        assert first == {
            "path": "applies_when.rule_ids[0]", "code": "shared_rule",
            "message": (f"Rule mail_auth is also in {title('brute-force-password-spray')}, which is published. "
                        "Rules gives it to the runbook with the higher priority; the other methods let "
                        "techniques and words decide."),
        }
        assert checked["warnings"][-1]["message"] == (
            f"This runbook has the same rules and priority as the built-in {title('brute-force-password-spray')} "
            "and does not replace it. Cases go to whichever was published last. Set Replaces to the built-in, "
            "or change the rules or the priority.")
        # The holder named is the published runbook with the higher priority.
        identity = client.post("/api/runbooks/validate", json={
            "definition": definition("acme-identity", applies_when={"rule_ids": ["identity_signin"],
                                                                     "entity_types": ["user"]})}).json()
        assert [w["message"].split(",")[0] for w in identity["warnings"]] == [
            f"Rule identity_signin is also in {title('compromised-account')}"]
        # At most 10 shared rules are listed, then one line with the others.
        web = builtin_runbook("web-application-attack")
        assert web is not None
        many = [*web.definition.applies_when.rule_ids, "sshd"]
        wide = client.post("/api/runbooks/validate", json={
            "definition": definition("acme-wide", priority=31, applies_when={"rule_ids": many})}).json()
        shared = [w for w in wide["warnings"] if w["code"] == "shared_rule"]
        assert len(shared) == 11
        assert shared[-1] == {"path": "applies_when.rule_ids", "code": "shared_rule",
                              "message": "2 more rules are shared with other runbooks."}
        # One more shared rule reads in the singular.
        fewer = [*web.definition.applies_when.rule_ids[1:], "sshd"]
        one = client.post("/api/runbooks/validate", json={
            "definition": definition("acme-fewer", priority=31, applies_when={"rule_ids": fewer})}).json()
        assert [w for w in one["warnings"] if w["code"] == "shared_rule"][-1]["message"] == (
            "1 more rule is shared with other runbooks.")
        # A copy that replaces its built-in is not warned about that built-in.
        copy_id = client.post("/api/runbooks/brute-force-password-spray/duplicate").json()["summary"]["id"]
        copied = client.post("/api/runbooks/validate", json={"definition": definition(copy_id)}).json()
        assert all(w["code"] != "duplicates_builtin" for w in copied["warnings"])
        assert all(title("brute-force-password-spray") not in w["message"] for w in copied["warnings"])
        # A library that cannot be read gives no warnings, never an error.

        async def unreadable(*_a, **_k):
            raise RuntimeError("library down")

        monkeypatch.setattr(runbook_catalog, "matchable", unreadable)
        quiet = client.post("/api/runbooks/validate", json=body)
        assert quiet.status_code == 200 and quiet.json()["warnings"] == [] and quiet.json()["issues"] == []


def test_warnings_never_block_publish() -> None:
    from tests.test_runbook_library_api import create, publish

    client, box = _library_app()
    with client:
        create(client, "acme-brute")
        detail = client.get("/api/runbooks/acme-brute").json()
        working = detail["draft"] or detail["in_review"]
        checked = client.post("/api/runbooks/validate", json={"definition": working["definition"]}).json()
        assert checked["issues"] == [] and any(w["code"] == "duplicates_builtin" for w in checked["warnings"])
        live = publish(client, "acme-brute")
        assert live["summary"]["id"] == "acme-brute"
        assert box["state"] is not None

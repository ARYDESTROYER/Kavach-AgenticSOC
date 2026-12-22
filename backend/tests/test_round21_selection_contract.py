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


def test_other_methods_are_not_built_in_part_1() -> None:
    from app.config import RunbookSelectionConfig
    from app.engine.runbook_match import CaseFacts
    from app.engine.runbook_select import SelectionContext, SelectionInput, select

    for method in ("scored", "similar", "ai_shortlist"):
        with pytest.raises(NotImplementedError):
            select(SelectionInput(facts=CaseFacts()), _catalog(),
                   SelectionContext(config=RunbookSelectionConfig(mode=method)))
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
                selection_facts={"rule_names": ["Risky sign-in"], "source_techniques": ["T1078"]})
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

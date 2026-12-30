"""R21-RBS part 2: runbook trials through the selector (SPEC 5.8, RBS-D9, RBS-D10).

* a trial records the selection method in force when it starts;
* a change of method ends every running runbook trial eagerly after the save, audited first
  on the control audit (``runbook.trial_stopped`` with ``ended_because`` ``selection_changed``),
  with one Inbox notice to its starter and one ``runbook.selection_changed`` row;
* the read-time end is the backstop, and an unknown recorded method never ends on read;
* a Demo-held method never ends a trial (SIGNOFF S6);
* eligibility and the population follow the method (RBS-D10).
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import RunbookSelectionConfig
from app.engine import runbook_trial as RT
from app.engine.runbook_match import CaseFacts, MatchableRunbook
from app.engine.runbook_select import SelectionContext, SelectionInput
from app.engine.runbook_selection_eval import gate
from app.engine.runbook_trial_running import method_in_force
from app.models import AppliesWhen, RunbookDefinition, RunbookStep, RunbookTrialMeta

from tests.test_round21_selection_contract import scored_available  # noqa: F401 (fixture)
from tests.test_round21_start_runbook_trials import (  # noqa: F401 (fixtures)
    ADMIN,
    _app,
    _never_published_in_trial,
    _no_lookups,
    box,
    login,
    rbac_box,
)

#: These tests change the method in force and watch what follows, so Weighted score may be chosen
#: for their run whatever the release offers (since SIGNOFF I104 it offers Weighted score).
pytestmark = pytest.mark.usefixtures("scored_available")


def _store(holder: dict[str, Any]) -> Any:
    return holder["state"].real_runbook_trials


def _current(holder: dict[str, Any], runbook_id: str = "acme-new") -> RunbookTrialMeta:
    """The runbook's current trial, else its newest ended one."""
    doc = holder["client"].portal.call(_store(holder).load_trial_doc, runbook_id)
    meta = doc.current or (doc.history[0] if doc.history else None)
    assert meta is not None
    return meta


def _control_rows(holder: dict[str, Any], action: str) -> list[dict[str, Any]]:
    state = holder["state"]
    rows = holder["client"].portal.call(lambda: state.control_audit.records(limit=200))
    return [r for r in rows if r.get("action") == action]


def _set_mode(client: TestClient, mode: str) -> None:
    response = client.put("/api/settings", json={"runbooks": {"selection": {"mode": mode}}})
    assert response.status_code == 200, response.text


# --------------------------------------------------------------------------- #
# Recording and ending
# --------------------------------------------------------------------------- #
def test_trial_records_method_at_start(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    assert _current(box).selection_method == "rules"
    view = client.get("/api/runbooks/acme-new/trial").json()
    assert view["trial"]["selection_method"] == "rules" and view["trial"]["ended_because"] is None


def test_method_change_ends_trials_audit_first(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    trial_id = _current(box).trial_id
    _set_mode(client, "scored")
    meta = _current(box)
    assert meta.phase == "ended" and meta.end_reason == "stopped"
    assert meta.ended_because == "selection_changed"
    assert meta.end_note == "The runbook selection method changed from Rules to Weighted score."
    stopped = _control_rows(box, "runbook.trial_stopped")
    assert stopped and stopped[0]["tool_input"]["ended_because"] == "selection_changed"
    assert stopped[0]["tool_input"]["from"] == "rules" and stopped[0]["tool_input"]["to"] == "scored"
    assert "because the runbook selection method changed" in stopped[0]["result_summary"]
    changed = _control_rows(box, "runbook.selection_changed")
    assert len(changed) == 1 and changed[0]["tool_input"]["trials_ended"] == [trial_id]
    assert changed[0]["result_summary"] == "Runbook selection changed from Rules to Weighted score."
    # The trial view reads it as ended, with the reason.
    view = client.get("/api/runbooks/acme-new/trial").json()
    assert view["trial"]["ended_because"] == "selection_changed"


def test_other_selection_keys_end_nothing(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    response = client.put("/api/settings", json={"runbooks": {"selection": {"min_score": 0.6}}})
    assert response.status_code == 200, response.text
    assert _current(box).phase != "ended"
    assert not _control_rows(box, "runbook.selection_changed")


def test_trial_started_after_the_change_records_the_new_method(box) -> None:
    client = box["client"]
    _set_mode(client, "scored")
    assert _control_rows(box, "runbook.selection_changed")[0]["tool_input"]["trials_ended"] == []
    _never_published_in_trial(client)
    meta = _current(box)
    assert meta.selection_method == "scored" and meta.phase != "ended"
    # Saving the same method again ends nothing.
    _set_mode(client, "scored")
    assert _current(box).phase != "ended"


def test_eager_end_notifies_starter_once(rbac_box) -> None:
    client, state = rbac_box["client"], rbac_box["state"]
    _never_published_in_trial(client)
    assert _current(rbac_box).started_by == ADMIN[0]
    response = client.post("/api/auth/reauth", json={"password": ADMIN[1]})
    assert response.status_code == 200, response.text
    _set_mode(client, "scored")
    notices, _total = client.portal.call(state._real_inbox.list_for_user, ADMIN[0])  # noqa: SLF001
    ended = [n for n in notices if n.title == "Your runbook trial ended"]
    assert len(ended) == 1 and "changed from Rules to Weighted score" in ended[0].body
    assert ended[0].ref["event"] == "selection_changed"


def test_demo_trial_seeded_with_method_never_ended(box) -> None:
    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=0))
    try:
        _set_mode(client, "scored")
        assert state.prefs.runbooks.selection.mode == "rules"
        assert method_in_force(state) is None
        # The Demo's own trial records the method it was seeded under and is never ended by it.
        from app.engine.demo_runbook_trial import DEMO_TRIAL_RUNBOOK_ID

        view = client.get(f"/api/runbooks/{DEMO_TRIAL_RUNBOOK_ID}/trial").json()
        assert view["trial"]["selection_method"] == "rules" and view["trial"]["ended_because"] is None
    finally:
        client.portal.call(state.disable_demo)
    assert _current(box).phase != "ended"
    assert not _control_rows(box, "runbook.selection_changed")
    assert method_in_force(state) == "rules"


def test_eager_end_keeps_final_reading(box) -> None:
    client = box["client"]
    _never_published_in_trial(client)
    _set_mode(client, "scored")
    meta = _current(box)
    assert meta.last_reading is not None and meta.reading_at == meta.ended_at
    stopped = _control_rows(box, "runbook.trial_stopped")[0]
    assert stopped["tool_input"]["trial"]["reading"] == meta.last_reading


def test_picker_hides_trial_ended_by_method(box, monkeypatch: pytest.MonkeyPatch) -> None:
    """The eager end fails: RBT's reader still treats the trial as ended (the read-time end)."""
    from app.audit import write as audit_write
    from app.engine import runbook_trial_running as running_mod

    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    assert "acme-new" in client.portal.call(lambda: running_mod.running_trials(state, docs={}, include_unpublished=True))

    async def broken(*_args: Any, **_kwargs: Any) -> Any:
        raise RuntimeError("audit store unavailable")

    monkeypatch.setattr(audit_write, "audited_write", broken)
    _set_mode(client, "scored")
    assert client.portal.call(_store(box).current, "acme-new") is not None  # not ended in the store
    assert "acme-new" not in client.portal.call(lambda: running_mod.running_trials(state, docs={}, include_unpublished=True))
    chips = client.portal.call(lambda: running_mod.read_running_trials(state))
    assert [t.ended.ended_because for t in chips if t.meta.runbook_id == "acme-new"] == ["selection_changed"]


def test_trial_preview_names_the_method_in_force(box) -> None:
    # R21-RBS part 4 (SPEC 8.8): the Start trial dialog says which method counted the cases.
    client = box["client"]
    _never_published_in_trial(client)
    assert client.get("/api/runbooks/acme-new/trial/preview").json()["selection_method"] == "rules"
    _set_mode(client, "scored")
    assert client.get("/api/runbooks/acme-new/trial/preview").json()["selection_method"] == "scored"


def test_trial_preview_off_event_loop_busy_429(box, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.engine import runbook_select as RS

    client, state = box["client"], box["state"]
    _never_published_in_trial(client)
    client.portal.call(state.update_prefs, state.prefs.model_copy(update={"runbooks": state.prefs.runbooks.model_copy(
        update={"selection": RunbookSelectionConfig(mode="scored")})}))
    assert client.get("/api/runbooks/acme-new/trial/preview").status_code == 200
    monkeypatch.setitem(RS._WORK_SLOTS, "busy", RS.SELECTION_WORK_SLOTS)  # noqa: SLF001
    response = client.get("/api/runbooks/acme-new/trial/preview")
    assert response.status_code == 429 and response.json()["detail"]["code"] == "runbook_preview_busy"


@pytest.mark.asyncio
async def test_sampler_skips_mismatched_trial(app_state) -> None:
    """A trial recorded under Rules, with Weighted score now in force (the eager end never ran):
    the sampler ends it on read and samples nothing."""
    from app.engine import runbook_catalog as catalog
    from app.models import RunbookTrialSettings
    from app.utils import iso_now

    from tests.test_runbook_trial_shadow import _definition, _drain, _investigate, _settled

    await _settled(app_state)
    now = iso_now()
    doc = catalog.new_operator_runbook(_definition("op-trial"), actor="author", now=now)
    await app_state.runbook_library.create(doc)
    record = await app_state.runbook_library.update(
        "op-trial", lambda d: catalog.t_submit(d, 1, actor="author", now=now), expected_revision=1)
    meta = RunbookTrialMeta(trial_id=RT.new_trial_id(), runbook_id="op-trial", version=1,
                            content_hash=catalog.stored_hash(record.runbook.in_review), started_at=now,
                            started_by="publisher", settings=RunbookTrialSettings(sample_rate=1.0),
                            selection_method="rules")
    await app_state.real_runbook_trials.start(meta, max_active=5)
    prefs = app_state.prefs
    await app_state.update_prefs(prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(
        update={"selection": RunbookSelectionConfig(mode="scored")})}))
    app_state.real_trial_shadows.note_trials_changed()
    await _investigate(app_state)
    await _drain(app_state)
    assert await app_state.real_runbook_trials.records(meta.trial_id) == []
    doc_after = await app_state.real_runbook_trials.load_trial_doc("op-trial")
    assert doc_after.current is None and doc_after.history[0].ended_because == "selection_changed"


# --------------------------------------------------------------------------- #
# The read-time backstop (pure)
# --------------------------------------------------------------------------- #
def _meta(method: str | None) -> RunbookTrialMeta:
    return RunbookTrialMeta(trial_id="t-1", runbook_id="acme", version=2, content_hash="h",
                            started_at="2026-12-20T00:00:00Z", started_by="admin", selection_method=method)


def _end(meta: RunbookTrialMeta, method: str | None) -> RunbookTrialMeta | None:
    return RT.end_on_read(meta, in_review_version=2, in_review_hash="h", live_version=1, live_hash="x",
                          at="2026-12-23T00:00:00Z", selection_method=method)


def test_end_on_read_selection_changed() -> None:
    ended = _end(_meta("rules"), "scored")
    assert ended is not None and ended.end_reason == "stopped" and ended.ended_because == "selection_changed"
    assert ended.ended_by is None and ended.phase == "ended"
    assert _end(_meta("scored"), "scored") is None


def test_end_on_read_unknown_method_never_ends() -> None:
    # A document without ``selection_method``, as an older build writes it.
    older = RunbookTrialMeta.model_validate({k: v for k, v in _meta("rules").model_dump(mode="json").items()
                                             if k not in ("selection_method", "ended_because")})
    assert older.selection_method is None
    assert _end(older, "scored") is None
    # Nor when the method in force cannot be read.
    assert _end(_meta("rules"), None) is None


def test_end_encoding_rollback_safe() -> None:
    """``end_reason`` is ``stopped``, a value every build reads; ``ended_because`` is additive."""
    from typing import get_args

    from app.models import RunbookTrialEndReason

    ended = _end(_meta("rules"), "scored")
    assert ended is not None and "stopped" in get_args(RunbookTrialEndReason)
    dumped = ended.model_dump(mode="json")
    older = {k: v for k, v in dumped.items() if k not in ("selection_method", "ended_because")}
    assert RunbookTrialMeta.model_validate(older).end_reason == "stopped"


def test_version_change_keeps_precedence() -> None:
    """A version that changed ends as before, whatever the method."""
    ended = RT.end_on_read(_meta("rules"), in_review_version=3, in_review_hash="other", live_version=1,
                           live_hash="x", at="2026-12-23T00:00:00Z", selection_method="scored")
    assert ended is not None and ended.end_reason == "version_changed" and ended.ended_because is None


def test_investigator_logs_comparison_continues() -> None:
    meta = _meta("rules").model_copy(update={"subject": "investigator_mode"})
    assert _end(meta, "scored") is None


# --------------------------------------------------------------------------- #
# Eligibility and population by method (RBS-D10)
# --------------------------------------------------------------------------- #
def _defn(**applies: Any) -> RunbookDefinition:
    return RunbookDefinition(id="acme", title="Acme", summary="s", applies_when=AppliesWhen(**applies),
                             phases=["triage"], steps=[RunbookStep(id="s1", phase="triage", title="t", kind="check")])


def test_eligibility_by_method() -> None:
    technique_only = _defn(mitre=["T1110"])
    tags_only = _defn(any_tags=["vip"])
    assert RT.pre_verdict_blocker(technique_only) == "never_matches_before_verdict"
    assert RT.pre_verdict_blocker(technique_only, method="scored") is None
    assert RT.pre_verdict_blocker(tags_only, method="scored") == "never_matches_before_verdict:no_rule_no_technique"
    assert RT.pre_verdict_blocker(_defn(rule_ids=["x"]), method="scored") is None
    eligibility = RT._eligibility("never_matches_before_verdict:no_rule_no_technique")  # noqa: SLF001
    assert eligibility.reason == "never_matches_before_verdict" and "no rule and no technique" in eligibility.message


def test_eligibility_operator_technique_with_source_techniques_off() -> None:
    technique_only = _defn(mitre=["T1110"])
    assert (RT.pre_verdict_blocker(technique_only, method="scored", use_source_techniques=False)
            == "never_matches_before_verdict:techniques_off")
    assert RT.pre_verdict_blocker(technique_only, method="scored", use_source_techniques=False,
                                  operator_techniques=frozenset({"T1110.003"})) is None
    eligibility = RT._eligibility("never_matches_before_verdict:techniques_off")  # noqa: SLF001
    assert eligibility.reason == "never_matches_before_verdict" and "turn source techniques on" in eligibility.message


def test_eligibility_entity_only_version_under_other_methods() -> None:
    """A version Rules accepts (no rule, no technique, no tag, but criteria known before the
    verdict) is an exact match and guides under every method (RBS-D3), so it stays trialable;
    eligibility and the population agree under Weighted score (review RBS-A2)."""
    entity_only = _defn(entity_types=["ip"], sources=["type:wazuh"])
    assert RT.pre_verdict_blocker(entity_only) is None
    for method in ("scored", "similar", "ai_shortlist"):
        assert RT.pre_verdict_blocker(entity_only, method=method) is None
        assert RT.pre_verdict_blocker(entity_only, method=method, use_source_techniques=False) is None
    builtins = gate.builtin_catalogue()
    trial = MatchableRunbook(id="acme", version=2, origin="operator", definition=entity_only)
    facts = CaseFacts(rule_values=("zzz-unknown",), entity_types=frozenset({"ip"}),
                      source_types=frozenset({"wazuh"}))
    ctx = SelectionContext(config=RunbookSelectionConfig(mode="scored"))
    pop = RT.population_match(facts, (*builtins, trial), runbook_id="acme", version=2,
                              selection=ctx, inputs=SelectionInput(facts=facts))
    assert pop.in_population
    # Tags without a rule still wait under every method (no technique to guide through).
    assert (RT.pre_verdict_blocker(_defn(entity_types=["ip"], any_tags=["vip"]), method="scored")
            == "never_matches_before_verdict:no_rule_no_technique")


def test_eligibility_operator_technique_of_the_same_family() -> None:
    """With source techniques off an operator-declared technique of the same family counts, as
    the Weighted score's structural ``technique_family`` factor counts it (review RBS-A9)."""
    sibling = _defn(mitre=["T1078.003"])
    assert RT.pre_verdict_blocker(sibling, method="scored", use_source_techniques=False,
                                  operator_techniques=frozenset({"T1078.004"})) is None
    assert RT.pre_verdict_blocker(sibling, method="scored", use_source_techniques=False,
                                  operator_techniques=frozenset({"T1078"})) is None
    assert (RT.pre_verdict_blocker(sibling, method="scored", use_source_techniques=False,
                                   operator_techniques=frozenset({"T1110.003"}))
            == "never_matches_before_verdict:techniques_off")


def test_population_rules_unchanged() -> None:
    builtins = gate.builtin_catalogue()
    facts = CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))
    brute = next(b for b in builtins if b.id == "brute-force-password-spray")
    plain = RT.population_match(facts, builtins, runbook_id=brute.id, version=brute.version)
    ruled = RT.population_match(facts, builtins, runbook_id=brute.id, version=brute.version,
                                selection=SelectionContext(config=RunbookSelectionConfig(mode="rules")))
    assert plain == ruled and plain.in_population and plain.tier == 3


def test_preview_uses_selection_facts() -> None:
    """Under a method other than Rules the trial preview reads each stored case's recorded
    selection facts (the techniques its source reported), as they stood before the verdict."""
    from app.config import Preferences
    from app.constants import CaseStatus, EntityType, SourceSurface
    from app.models import Case, CaseSelectionFacts, Entity

    builtins = gate.builtin_catalogue()
    trial = MatchableRunbook(id="acme", version=2, origin="operator",
                             definition=_defn(mitre=["T1649"]).model_copy(update={"priority": 99}))
    catalog = (*builtins, trial)

    def case(case_id: str, techniques: list[str]) -> Case:
        return Case(case_id=case_id, cluster_signature=case_id, source_surface=SourceSurface.INVESTIGATE,
                    rule_ids=["unknown"], entity=Entity(type=EntityType.IP, value="203.0.113.7"),
                    status=CaseStatus.NEEDS_HUMAN, created_at="2026-12-22T00:00:00Z",
                    selection_facts=CaseSelectionFacts(recorded_at="x", source_techniques=techniques))

    cases = [case("c1", ["T1649"]), case("c2", [])]
    prefs = Preferences()
    rules = RT.trial_preview(cases, catalog, runbook_id="acme", version=2, days=30, capped=False, prefs=prefs)
    scored_prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "selection": RunbookSelectionConfig(mode="scored")})})
    scored = RT.trial_preview(cases, catalog, runbook_id="acme", version=2, days=30, capped=False,
                              prefs=scored_prefs)
    assert rules.matched == 0 and scored.matched == 1 and scored.considered == 2


def test_population_by_method() -> None:
    builtins = gate.builtin_catalogue()
    trial = MatchableRunbook(id="acme", version=2, origin="operator", definition=_defn(mitre=["T1649"]).model_copy(
        update={"priority": 99}))
    catalog = (*builtins, trial)
    facts = CaseFacts(rule_values=("unknown",), entity_types=frozenset({"ip"}))
    rules = RT.population_match(facts, catalog, runbook_id="acme", version=2)
    assert not rules.in_population
    context = SelectionContext(config=RunbookSelectionConfig(mode="scored"))
    inputs = SelectionInput(facts=facts, basis="before_verdict", source_techniques=("T1649",))
    scored = RT.population_match(facts, catalog, runbook_id="acme", version=2, selection=context, inputs=inputs)
    assert scored.in_population
    # A people-only pick is never in the population.
    weak = SelectionContext(config=RunbookSelectionConfig(mode="scored", min_score=0.9))
    assert not RT.population_match(facts, catalog, runbook_id="acme", version=2, selection=weak,
                                   inputs=inputs).in_population


def test_a_failing_trial_end_never_fails_the_settings_save(monkeypatch) -> None:
    """The settings save is done before the trials end: an unexpected failure there answers
    200 and still drops the in-memory key of a source the same write removed (#1, review
    RBS-A6)."""
    from tests.test_source_upsert_atomic import _client, _keyed_corp, _no_network

    from app.api import runbook_selection_settings as RSS

    async def boom(*_args: Any, **_kwargs: Any) -> list[str]:
        raise RuntimeError("unexpected")

    monkeypatch.setattr(RSS, "after_settings_saved", boom)
    _no_network(monkeypatch)
    with _client() as client:
        _keyed_corp(client)
        state = client.app.state.tlsoc
        others = [s.model_dump(mode="json") for s in state.prefs.sources if s.id != "corp"]
        saved = client.put("/api/settings", json={"sources": others, "runbooks": {"selection": {"mode": "scored"}}})
        assert saved.status_code == 200, saved.text
        assert state.prefs.runbooks.selection.mode == "scored"
        assert state.prefs.source_by_id("corp") is None
        assert state.secrets.source_secrets("corp") == {}

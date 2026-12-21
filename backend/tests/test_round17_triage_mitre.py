"""Round 17 (the case Summary): ``GET /api/cases/{id}/triage`` carries ``mitre``.

The Summary's Context module names the case's MITRE ATT&CK techniques without a request
of its own: they ride on the triage read the case header already makes. The contract:

* ``mitre`` lists the techniques exactly as the threat context's MITRE section lists them
  (``engine/mitre.map_many``): the bundled curated corpus only, unknown ids dropped, a
  sub-technique the corpus lacks read as its parent, de-duplicated in first-seen order;
  at most eight ``{id, name, tactics}`` entries in the corpus's own words;
* ``mitre_total`` is how many the threat context lists in all, so the Summary's
  "+N more" is ``mitre_total`` minus the techniques it shows;
* both follow the threat-context switches (``enabled`` and ``mitre_enabled``);
* ``[]`` and ``0`` for a case without techniques and on the not-found shell;
* read only: the case document is unchanged, and the route touches nothing but the
  case store and the preferences (no enrichment, no RAG, no model call).
"""

from __future__ import annotations

import copy

from app.api.routes_triage import TRIAGE_MITRE_MAX, case_triage
from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
from app.engine import mitre as mitre_module
from app.models import Case, Entity, TriggerReason


def _case(case_id: str, mitre: list[str]) -> Case:
    return Case(
        case_id=case_id,
        cluster_signature=f"sig:{case_id}",
        source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.USER, value="vpatel"),
        risk_score=20.0,
        verdict=Verdict.TRUE_POSITIVE,
        confidence=0.99,
        status=CaseStatus.ESCALATED,
        mitre=mitre,
        trigger_reason=TriggerReason(rule_value="LP-ES-RISK-1001", sentence="six events from user vpatel"),
    )


async def test_triage_lists_the_case_techniques_from_the_corpus_in_first_seen_order(app_state):
    await app_state.cases.save(_case("case-m1", ["T1566", "T1110", "T1078"]))
    res = await case_triage("case-m1", app_state)
    assert [t["id"] for t in res["mitre"]] == ["T1566", "T1110", "T1078"]
    brute = res["mitre"][1]
    assert brute == {"id": "T1110", "name": "Brute Force", "tactics": ["Credential Access"]}
    # Tactics are the corpus's own words (Title Case), never re-cased.
    assert "Initial Access" in res["mitre"][0]["tactics"]
    assert res["mitre_total"] == 3


async def test_unknown_ids_are_dropped_and_a_missing_sub_technique_reads_as_its_parent(app_state):
    # T1059.999 is not in the corpus: it reads as T1059. "T9999" and junk are dropped, and a
    # second id resolving to the same parent is not listed twice.
    await app_state.cases.save(_case("case-m2", ["T9999", "<img src=x onerror=1>", "T1059.999", "t1059", "T1110.001"]))
    res = await case_triage("case-m2", app_state)
    ids = [t["id"] for t in res["mitre"]]
    assert ids == ["T1059", "T1110.001"]
    assert res["mitre_total"] == 2
    # The list is the threat context's list, one rule for both surfaces.
    assert ids == [m["id"] for m in mitre_module.map_many(["T9999", "<img src=x onerror=1>", "T1059.999", "t1059", "T1110.001"])]


async def test_at_most_eight_entries_with_the_total_beside_them(app_state):
    known = ["T1001", "T1003", "T1005", "T1007", "T1010", "T1012", "T1014", "T1016", "T1018", "T1020"]
    assert all(mitre_module.technique(t) for t in known)
    await app_state.cases.save(_case("case-m3", known))
    res = await case_triage("case-m3", app_state)
    assert TRIAGE_MITRE_MAX == 8
    assert len(res["mitre"]) == 8
    assert [t["id"] for t in res["mitre"]] == known[:8]
    assert res["mitre_total"] == 10


async def test_a_case_without_techniques_and_the_not_found_shell_read_empty(app_state):
    await app_state.cases.save(_case("case-m4", []))
    res = await case_triage("case-m4", app_state)
    assert res["mitre"] == [] and res["mitre_total"] == 0
    shell = await case_triage("no-such-case", app_state)
    assert shell["found"] is False
    assert shell["mitre"] == [] and shell["mitre_total"] == 0


async def test_the_threat_context_switches_turn_the_list_off(app_state):
    await app_state.cases.save(_case("case-m5", ["T1110"]))
    prefs = app_state.prefs
    off = prefs.model_copy(update={"threat_context": prefs.threat_context.model_copy(update={"mitre_enabled": False})})
    await app_state.update_prefs(off)
    res = await case_triage("case-m5", app_state)
    assert res["mitre"] == [] and res["mitre_total"] == 0
    disabled = prefs.model_copy(update={"threat_context": prefs.threat_context.model_copy(update={"enabled": False})})
    await app_state.update_prefs(disabled)
    res = await case_triage("case-m5", app_state)
    assert res["mitre"] == [] and res["mitre_total"] == 0
    await app_state.update_prefs(prefs)
    res = await case_triage("case-m5", app_state)
    assert [t["id"] for t in res["mitre"]] == ["T1110"]


async def test_the_read_changes_nothing_and_touches_only_the_case_store_and_preferences(app_state):
    await app_state.cases.save(_case("case-m6", ["T1110", "T1566"]))
    before = copy.deepcopy((await app_state.cases.get("case-m6")).model_dump(mode="json"))

    class OnlyCasesAndPrefs:
        """The route may read the case store and the preferences, nothing else: an
        enrichment, RAG or model attribute read raises."""

        def __init__(self, state):
            self.cases = state.cases
            self.execution_prefs = state.execution_prefs

        def __getattr__(self, name):  # only reached for attributes not set above
            raise AssertionError(f"the triage read touched state.{name}")

    res = await case_triage("case-m6", OnlyCasesAndPrefs(app_state))
    assert [t["id"] for t in res["mitre"]] == ["T1110", "T1566"]
    after = (await app_state.cases.get("case-m6")).model_dump(mode="json")
    assert after == before

"""R21-RBS (SPEC section 14): the golden Rules table holds.

Rules is the default selection method and must choose exactly as it did before Round 21:
the winner, its version, tier, the tie flag, the matched and missed criteria and the
investigator guidance status, for every seeded Demo case at both moments and every
corpus scenario. Each row is recomputed from its FROZEN facts (never by reseeding the
Demo), so another package's Demo change cannot move it; a changed built-in catalogue is
named apart from a changed pick.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import runbook_selection_golden as golden  # noqa: E402

from app.config import Preferences  # noqa: E402

TABLE = golden.load_table()


def test_golden_generated_from_unchanged_matcher() -> None:
    assert re.fullmatch(r"[0-9a-f]{40}", TABLE["generated_from"])
    assert TABLE["generated_from"] == golden.GENERATED_FROM
    assert TABLE["matcher"] == "engine.runbook_match.match"
    assert TABLE["generator"] == "backend/tests/runbook_selection_golden.py"
    assert TABLE["schema"] == golden.GOLDEN_SCHEMA
    assert TABLE["demo_seed"] == golden.DEMO_SEED
    assert TABLE["now_millis"] == golden.NOW_MILLIS


def test_golden_catalogue_fingerprints() -> None:
    """A changed built-in catalogue (or a hand-edited mapping) fails here, apart from any
    change to a pick."""
    assert golden.builtin_fingerprint() == TABLE["builtin_fingerprint"], (
        "The built-in runbooks changed; regenerate the golden table with the orchestrator's sign-off"
    )
    mapping = TABLE["demo_rule_mapping"]
    assert golden.mapping_fingerprint(mapping) == TABLE["demo_rule_mapping_fingerprint"]


def test_golden_rows_cover_both_moments_and_catalogues() -> None:
    rows = TABLE["rows"]
    demo = [r for r in rows if r["catalogue"] == golden.CATALOGUE_DEMO]
    assert len(demo) >= 150
    assert {r["moment"] for r in demo} == {golden.MOMENT_BEFORE, golden.MOMENT_AFTER}
    keys = [r["key"] for r in rows]
    assert len(keys) == len(set(keys))
    # The table is not vacuous: Rules guides on some rows and gives the fallback on others.
    before = [r for r in rows if r["moment"] == golden.MOMENT_BEFORE]
    statuses = {r["guidance_status"] for r in before}
    assert {"matched", "fallback"} <= statuses


@pytest.mark.parametrize("row", TABLE["rows"], ids=lambda r: r["key"])
def test_rules_golden_unchanged(row: dict) -> None:
    prefs = Preferences()
    entries = golden.catalogue(row["catalogue"], TABLE["demo_rule_mapping"])
    facts = golden.facts_from_json(row["facts"])
    assert golden.facts_to_json(facts) == row["facts"]
    got = golden.rules_outcome_unchanged(facts, entries, moment=row["moment"], prefs=prefs)
    want = {k: row[k] for k in got}
    assert got == want
    # The Round 21 selector, with the Rules method, chooses exactly the same.
    assert golden.rules_outcome_selector(facts, entries, moment=row["moment"], prefs=prefs) == want


def test_overlay_from_mapping_is_the_demo_overlay() -> None:
    """The helper rebuilds the overlay exactly as the Demo builds it from a mapping."""
    from app.engine.demo_runtime import demo_rule_runbooks, overlay_demo_runbooks

    entries = golden.builtin_entries()
    rebuilt = golden.overlay_from_mapping(entries, demo_rule_runbooks())
    live = overlay_demo_runbooks(entries)
    assert [(e.id, e.definition.applies_when.rule_ids) for e in rebuilt] == [
        (e.id, e.definition.applies_when.rule_ids) for e in live
    ]

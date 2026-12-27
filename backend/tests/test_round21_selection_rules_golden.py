"""R21-RBS (SPEC section 14): the golden Rules table holds.

Rules is the default selection method and must choose exactly as it did before Round 21:
the winner, its version, tier, the tie flag, the matched and missed criteria and the
investigator guidance status, for every seeded Demo case at both moments and every
corpus scenario. Each row is recomputed from its FROZEN facts (never by reseeding the
Demo), so another package's Demo change cannot move it; a changed built-in catalogue is
named apart from a changed pick.
"""

from __future__ import annotations

import copy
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


def test_golden_appended_rows_are_recorded() -> None:
    """Rows added after generation (``--add-corpus``) name the commit that added them."""
    keys = {row["key"] for row in TABLE["rows"]}
    for entry in TABLE.get("rows_appended", []):
        assert set(entry) == {"commit", "keys"} and entry["keys"]
        assert set(entry["keys"]) <= keys
        assert all(key.startswith("corpus:") for key in entry["keys"])


def test_append_mode_keeps_every_row_and_adds_only_new_corpus_rows(monkeypatch: pytest.MonkeyPatch) -> None:
    """``--add-corpus`` never rewrites a stored row (review RBS1-R3): it keeps them byte for
    byte and appends only corpus keys the table lacks, recording the commit."""
    stored_corpus = [{"key": r["key"], "moment": r["moment"], "catalogue": r["catalogue"], "facts": r["facts"]}
                     for r in TABLE["rows"] if r["key"].startswith("corpus:")]
    extra = copy.deepcopy(stored_corpus[0])
    extra["key"] = "corpus:holdout:hx-test-only"
    monkeypatch.setattr(golden, "corpus_rows_inputs", lambda: [*copy.deepcopy(stored_corpus), extra])
    table, keys = golden.append_corpus_rows(copy.deepcopy(TABLE), commit="c" * 40)
    assert keys == ["corpus:holdout:hx-test-only"]
    assert table["rows"][: len(TABLE["rows"])] == TABLE["rows"]
    assert len(table["rows"]) == len(TABLE["rows"]) + 1
    assert table["generated_from"] == TABLE["generated_from"]
    assert table["rows_appended"][-1] == {"commit": "c" * 40, "keys": keys}
    first = next(r for r in TABLE["rows"] if r["key"] == stored_corpus[0]["key"])
    assert {k: v for k, v in table["rows"][-1].items() if k != "key"} == {k: v for k, v in first.items() if k != "key"}
    # Nothing new: nothing appended, nothing recorded.
    monkeypatch.setattr(golden, "corpus_rows_inputs", lambda: copy.deepcopy(stored_corpus))
    same, none = golden.append_corpus_rows(copy.deepcopy(TABLE), commit="d" * 40)
    assert none == [] and same == TABLE


def test_append_mode_refuses_a_moved_row() -> None:
    tampered = copy.deepcopy(TABLE)
    row = next(r for r in tampered["rows"] if r["winner"])
    row["winner"] = "generic-incident" if row["winner"] != "generic-incident" else "scanning-reconnaissance"
    with pytest.raises(golden.GoldenDrift):
        golden.append_corpus_rows(tampered, commit="e" * 40)
    changed = copy.deepcopy(TABLE)
    changed["builtin_fingerprint"] = "0" * 64
    with pytest.raises(golden.GoldenDrift):
        golden.append_corpus_rows(changed, commit="e" * 40)


def test_write_refuses_an_existing_table(tmp_path: Path) -> None:
    target = tmp_path / "rules_golden.json"
    target.write_text("{}\n", encoding="utf-8")
    assert golden.main(["--write"], path=target) == 2
    assert golden.main(["--write", "--regenerate"], path=target) == 2
    assert target.read_text(encoding="utf-8") == "{}\n"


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

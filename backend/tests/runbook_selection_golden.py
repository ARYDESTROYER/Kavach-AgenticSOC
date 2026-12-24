"""The golden Rules table of runbook selection (R21-RBS SPEC section 14). A test helper,
never shipped.

The table pins every choice the Rules method makes, so a later change to how a runbook
is chosen can prove that Rules (the default) still chooses exactly as it did before
Round 21. It was generated once from the unchanged matcher at the RBS base commit and is
recomputed by ``tests/test_round21_selection_rules_golden.py`` from FROZEN inputs:

* Each row stores the ``CaseFacts`` it was matched with, every field, ``None`` kept as
  ``null``, and the name of the catalogue it was matched against (``builtin``, the 12
  bundled runbooks as they ship, or ``demo_overlay``, the same with the Demo rule mapping
  added, as the Demo runs).
* The file stores the Demo rule mapping once (``demo_runtime.demo_rule_runbooks()`` at
  generation), so the test rebuilds the overlay from the stored mapping and never reseeds
  the Demo: another package's Demo change cannot churn the table.
* Two fingerprints name a changed catalogue apart from a changed pick: the SHA-256 of the
  built-ins as Rules reads them (id, version, priority, Applies when) and the SHA-256 of
  the stored mapping.

Rows: the seeded Demo cases (seed 1337, :data:`NOW_MILLIS`), each at two moments
(``before_verdict`` from ``runbook_trial.pre_verdict_facts_from_case`` and
``after_verdict`` from ``runbook_match.case_facts_from_case``), and every scenario of
the runbook selection corpus (``engine/runbook_selection_eval``), before the verdict: the tune
split, the first holdout (``holdout.json``) and the second (``holdout2.json``, SIGNOFF W6). A
corpus row's key names its split and its id (``corpus:holdout2:RS-001``), since the two holdouts
each number their scenarios from ``RS-001``.

Add the rows of corpus scenarios the table does not hold yet (a holdout, when it lands),
from ``backend/``::

    python tests/runbook_selection_golden.py --add-corpus

That mode is append-only: it keeps every stored row byte for byte, recomputes each from its
frozen facts with today's matcher and refuses to write if any outcome differs or a catalogue
fingerprint changed, then appends only the new corpus rows and records the commit that added
them under ``rows_appended``; ``generated_from`` stays the commit that generated the table.

``--write`` writes a whole table only where none exists. Regenerating an existing table
(``--write --regenerate --note "..."``) rebuilds every row from the live Demo seed and the
live matcher; it needs the orchestrator's sign-off recorded in the Journal, because the table
is the evidence that Rules did not move.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from dataclasses import fields
from pathlib import Path
from typing import Any, Iterable, Mapping

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from app.config import Preferences, runbook_guidance_budget  # noqa: E402
from app.engine.runbook_match import (  # noqa: E402
    CaseFacts,
    MatchableRunbook,
    MatchResult,
    case_facts_from_case,
    match,
    matchable_catalog,
)
from app.engine.runbook_model import load_builtin_runbooks, render_runbook_prompt  # noqa: E402

GOLDEN_PATH = _BACKEND / "tests" / "fixtures" / "runbook_selection" / "rules_golden.json"
#: The commit whose unchanged matcher generated the table (the RBS base).
GENERATED_FROM = "05583ede53cb1c3ee586e259fb6ee3c52a56717b"
GOLDEN_SCHEMA = 1
DEMO_SEED = 1337
#: 2026-01-01T00:00:00Z: a fixed instant for the seeded Demo history.
NOW_MILLIS = 1_767_225_600_000
DEMO_HISTORY_DAYS = 30
CATALOGUE_BUILTIN = "builtin"
CATALOGUE_DEMO = "demo_overlay"
MOMENT_BEFORE = "before_verdict"
MOMENT_AFTER = "after_verdict"

_FACT_FIELDS: tuple[str, ...] = tuple(f.name for f in fields(CaseFacts))


# --------------------------------------------------------------------------- #
# Frozen facts
# --------------------------------------------------------------------------- #
def facts_to_json(facts: CaseFacts) -> dict[str, Any]:
    """Every field of ``facts``, ``None`` kept as ``null``; the entity kinds sorted."""
    out: dict[str, Any] = {}
    for name in _FACT_FIELDS:
        value = getattr(facts, name)
        if isinstance(value, frozenset):
            value = sorted(value)
        elif isinstance(value, tuple):
            value = list(value)
        out[name] = value
    return out


def facts_from_json(data: Mapping[str, Any]) -> CaseFacts:
    """The :class:`CaseFacts` a golden row stored (the inverse of :func:`facts_to_json`)."""
    def tup(value: Any) -> tuple[str, ...] | None:
        return None if value is None else tuple(value)

    return CaseFacts(
        rule_values=tuple(data.get("rule_values") or ()),
        entity_types=frozenset(data.get("entity_types") or ()),
        severity=data.get("severity"),
        source_ids=tuple(data.get("source_ids") or ()),
        source_types=tup(data.get("source_types")),
        verdict=data.get("verdict"),
        status=data.get("status"),
        tags=tup(data.get("tags")),
        event_count=data.get("event_count"),
        mitre=tup(data.get("mitre")),
    )


# --------------------------------------------------------------------------- #
# Catalogues and fingerprints
# --------------------------------------------------------------------------- #
def builtin_entries() -> tuple[MatchableRunbook, ...]:
    """The 12 bundled runbooks as the matcher reads them (no operator runbook)."""
    builtins = [
        MatchableRunbook(id=b.id, version=b.version, definition=b.definition, origin="builtin")
        for b in load_builtin_runbooks()
    ]
    return matchable_catalog(builtins, ())


def overlay_from_mapping(entries: Iterable[MatchableRunbook],
                         mapping: Mapping[str, str]) -> tuple[MatchableRunbook, ...]:
    """``entries`` with the stored Demo rule mapping added to the built-ins that cover each
    rule, as ``demo_runtime.overlay_demo_runbooks`` adds it (same order, no duplicate)."""
    by_runbook: dict[str, list[str]] = {}
    for rule, runbook_id in mapping.items():
        by_runbook.setdefault(runbook_id, []).append(rule)
    out: list[MatchableRunbook] = []
    for entry in entries:
        extra = by_runbook.get(entry.id)
        if not extra or entry.origin != "builtin":
            out.append(entry)
            continue
        applies = entry.definition.applies_when
        rule_ids = list(dict.fromkeys([*applies.rule_ids, *extra]))
        definition = entry.definition.model_copy(update={
            "applies_when": applies.model_copy(update={"rule_ids": rule_ids}),
        })
        out.append(MatchableRunbook(id=entry.id, version=entry.version, definition=definition,
                                    origin=entry.origin, published_at=entry.published_at))
    return tuple(out)


def catalogue(name: str, mapping: Mapping[str, str]) -> tuple[MatchableRunbook, ...]:
    entries = builtin_entries()
    if name == CATALOGUE_DEMO:
        return overlay_from_mapping(entries, mapping)
    if name == CATALOGUE_BUILTIN:
        return entries
    raise ValueError(f"unknown golden catalogue {name!r}")


def _sha(value: Any) -> str:
    text = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def builtin_fingerprint() -> str:
    """The SHA-256 of the built-ins as Rules reads them: id, version, priority and
    Applies when, in the catalogue's order."""
    return _sha([
        {"id": e.id, "version": e.version, "priority": int(e.definition.priority),
         "applies_when": e.definition.applies_when.model_dump(mode="json")}
        for e in builtin_entries()
    ])


def mapping_fingerprint(mapping: Mapping[str, str]) -> str:
    """The SHA-256 of the stored Demo rule mapping, in its stored order."""
    return _sha([[rule, runbook] for rule, runbook in mapping.items()])


# --------------------------------------------------------------------------- #
# The unchanged Rules choice (the code at the RBS base)
# --------------------------------------------------------------------------- #
def guidance_status_unchanged(result: MatchResult, prefs: Preferences) -> str:
    """The investigator guidance status ``agents.investigator.select_investigator_runbook``
    gave at the RBS base for a match ``result`` (runbooks and guidance on, as by default):
    no winner ``no_match``; the fallback ``fallback``; a rendering over the guidance limit
    ``over_budget``; otherwise ``matched``."""
    winner, explanation = result.winner, result.explanation
    if winner is None or explanation is None:
        return "no_match"
    if explanation.tier == 0:
        return "fallback"
    if len(render_runbook_prompt(winner.definition, winner.version)) > runbook_guidance_budget(prefs):
        return "over_budget"
    return "matched"


def outcome_of_match(result: MatchResult) -> dict[str, Any]:
    """The pick of a golden row: winner, version, tier, tie, the tied count, the matched
    criteria (name and value) and the missed criteria's names."""
    winner, explanation = result.winner, result.explanation
    if winner is None or explanation is None:
        return {"winner": None, "version": None, "tier": None, "tie": False, "tied": 0,
                "matched": [], "missed": []}
    return {
        "winner": winner.id,
        "version": int(winner.version),
        "tier": int(explanation.tier),
        "tie": bool(explanation.tie),
        "tied": len(result.tied),
        "matched": [m.model_dump(mode="json") for m in explanation.matched],
        "missed": [m.criterion for m in explanation.missed],
    }


def rules_outcome_unchanged(facts: CaseFacts, entries: tuple[MatchableRunbook, ...], *,
                            moment: str, prefs: Preferences) -> dict[str, Any]:
    """A golden row's outcome from the unchanged matcher (fallback on, as by default)."""
    result = match(facts, entries, fallback=True)
    out = outcome_of_match(result)
    out["guidance_status"] = guidance_status_unchanged(result, prefs) if moment == MOMENT_BEFORE else None
    return out


def rules_outcome_selector(facts: CaseFacts, entries: tuple[MatchableRunbook, ...], *,
                           moment: str, prefs: Preferences) -> dict[str, Any]:
    """The same outcome through the Round 21 selector (``engine.runbook_select.select`` with
    the Rules method) and the investigator's ``guidance_from_selection``: what the golden table
    holds the selector to."""
    from app.agents.investigator import guidance_from_selection
    from app.config import RunbookSelectionConfig
    from app.engine.runbook_select import SelectionContext, SelectionInput, select

    basis = "before_verdict" if moment == MOMENT_BEFORE else "after_verdict"
    selection = select(SelectionInput(facts=facts, basis=basis), entries,
                       SelectionContext(config=RunbookSelectionConfig(), fallback=True, method="rules"))
    result = selection.match_result
    assert result is not None
    out = outcome_of_match(result)
    assert (out["winner"], out["tier"], out["tied"]) == (
        selection.winner.id if selection.winner else None, selection.tier, selection.tied)
    out["guidance_status"] = guidance_from_selection(selection, prefs).status if moment == MOMENT_BEFORE else None
    return out


# --------------------------------------------------------------------------- #
# Inputs: the seeded Demo cases and the corpus
# --------------------------------------------------------------------------- #
def demo_source_types() -> dict[str, str]:
    from app.engine.demo_sources import DEMO_SOURCE_SPECS

    return {spec.source_id: spec.source_type.value for spec in DEMO_SOURCE_SPECS.values()}


def seeded_demo_cases(prefs: Preferences) -> list[Any]:
    """Every case the Demo seeds for :data:`DEMO_SEED` at :data:`NOW_MILLIS` (history, the
    recent trio and the capability cases, in enable order), with the trigger reasons the
    Demo sources record for them (``seed_demo_case_rows``), as Demo enable saves them."""
    from app.engine import demo_generator as gen
    from app.engine.demo_sources import DEMO_SOURCE_SPECS, DemoSourceMap, NativeDemoSource

    org = gen.build_org(DEMO_SEED)
    history = gen.generate_historical_cases(DEMO_SEED, org, history_days=DEMO_HISTORY_DAYS,
                                            run_id="golden", now_millis=NOW_MILLIS, prefs=prefs)
    recent, _hits = gen.generate_recent_preseed(DEMO_SEED, org, run_id="golden",
                                                now_millis=NOW_MILLIS, prefs=prefs)
    hitl, tuner = gen.generate_capability_seed_cases(DEMO_SEED, org, run_id="golden",
                                                     now_millis=NOW_MILLIS, prefs=prefs)
    cases = [*history, *recent, *hitl, *tuner]
    sources = DemoSourceMap({key: NativeDemoSource(key) for key in DEMO_SOURCE_SPECS})
    gen.seed_demo_case_rows(sources, cases, prefs)
    return cases


def demo_rows_inputs(prefs: Preferences) -> list[dict[str, Any]]:
    """The Demo rows' keys and frozen facts (before and after the verdict)."""
    from app.engine.runbook_trial import pre_verdict_facts_from_case

    types = demo_source_types()
    rows: list[dict[str, Any]] = []
    for index, case in enumerate(seeded_demo_cases(prefs)):
        before = pre_verdict_facts_from_case(case, prefs=prefs, source_types=types)
        after = case_facts_from_case(case, prefs=prefs, source_types=types)
        for moment, facts in ((MOMENT_BEFORE, before), (MOMENT_AFTER, after)):
            rows.append({
                "key": f"demo:{index:03d}:{case.case_id}:{moment}",
                "moment": moment,
                "catalogue": CATALOGUE_DEMO,
                "facts": facts_to_json(facts),
            })
    return rows


def corpus_rows_inputs() -> list[dict[str, Any]]:
    """The corpus rows' keys and frozen facts (before the verdict, plain built-ins): every split,
    the second holdout included."""
    from app.engine.runbook_selection_eval.corpus import load_scenarios, scenario_case_facts

    rows: list[dict[str, Any]] = []
    for scenario in load_scenarios(include_holdout=True, include_holdout2=True):
        rows.append({
            "key": f"corpus:{scenario.split}:{scenario.id}",
            "moment": MOMENT_BEFORE,
            "catalogue": CATALOGUE_BUILTIN,
            "facts": facts_to_json(scenario_case_facts(scenario)),
        })
    return rows


def build_table() -> dict[str, Any]:
    """The whole golden document, computed with the unchanged matcher."""
    from app.engine.demo_runtime import demo_rule_runbooks

    prefs = Preferences()
    mapping = dict(demo_rule_runbooks())
    rows = [*demo_rows_inputs(prefs), *corpus_rows_inputs()]
    for row in rows:
        entries = catalogue(row["catalogue"], mapping)
        row.update(rules_outcome_unchanged(facts_from_json(row["facts"]), entries,
                                           moment=row["moment"], prefs=prefs))
    return {
        "schema": GOLDEN_SCHEMA,
        "generated_from": GENERATED_FROM,
        "generator": "backend/tests/runbook_selection_golden.py",
        "matcher": "engine.runbook_match.match",
        "demo_seed": DEMO_SEED,
        "now_millis": NOW_MILLIS,
        "builtin_fingerprint": builtin_fingerprint(),
        "demo_rule_mapping": mapping,
        "demo_rule_mapping_fingerprint": mapping_fingerprint(mapping),
        "rows": rows,
    }


def load_table(path: Path = GOLDEN_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _dump(table: Mapping[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(table, indent=1, ensure_ascii=True) + "\n", encoding="utf-8")


def write_table(path: Path = GOLDEN_PATH, *, note: str | None = None) -> dict[str, Any]:
    """Write a whole table built now (:func:`build_table`); ``note`` records why an existing
    table was regenerated."""
    table = build_table()
    if note:
        table["regenerated_note"] = note
    _dump(table, path)
    return table


class GoldenDrift(Exception):
    """An append would hide a change to Rules: a stored row's outcome or a catalogue moved."""


def append_corpus_rows(table: Mapping[str, Any], *, commit: str) -> tuple[dict[str, Any], list[str]]:
    """The stored ``table`` with the rows of the corpus scenarios it does not hold yet appended,
    and their keys. Append-only: every stored row is kept byte for byte and is first recomputed
    from its frozen facts with today's matcher; a different outcome, or a changed catalogue
    fingerprint, raises :class:`GoldenDrift` and nothing is appended. The new rows are matched
    against the stored catalogue and recorded under ``rows_appended`` with ``commit``."""
    prefs = Preferences()
    mapping = dict(table["demo_rule_mapping"])
    if builtin_fingerprint() != table["builtin_fingerprint"]:
        raise GoldenDrift("The built-in runbooks changed since the table was generated.")
    if mapping_fingerprint(mapping) != table["demo_rule_mapping_fingerprint"]:
        raise GoldenDrift("The stored Demo rule mapping no longer matches its fingerprint.")
    moved: list[str] = []
    for row in table["rows"]:
        got = rules_outcome_unchanged(facts_from_json(row["facts"]), catalogue(row["catalogue"], mapping),
                                      moment=row["moment"], prefs=prefs)
        if got != {k: row.get(k) for k in got}:
            moved.append(row["key"])
    if moved:
        raise GoldenDrift(f"{len(moved)} stored rows no longer recompute the same: {', '.join(moved[:5])}")
    present = {row["key"] for row in table["rows"]}
    added: list[dict[str, Any]] = []
    for row in corpus_rows_inputs():
        if row["key"] in present:
            continue
        row.update(rules_outcome_unchanged(facts_from_json(row["facts"]), catalogue(row["catalogue"], mapping),
                                           moment=row["moment"], prefs=prefs))
        added.append(row)
    out = json.loads(json.dumps(table))
    if added:
        out["rows"] = [*out["rows"], *added]
        out["rows_appended"] = [*out.get("rows_appended", []),
                                {"commit": commit, "keys": [row["key"] for row in added]}]
    return out, [row["key"] for row in added]


def _head_commit() -> str:
    import subprocess

    try:
        return subprocess.run(["git", "rev-parse", "HEAD"], cwd=_BACKEND, capture_output=True, text=True,
                              check=True).stdout.strip()
    except Exception:  # noqa: BLE001 - a checkout without git records that it could not tell
        return "unknown"


def main(argv: list[str] | None = None, *, path: Path | None = None) -> int:
    path = path or GOLDEN_PATH
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--add-corpus", action="store_true",
                        help="append the rows of corpus scenarios the stored table does not hold (append-only)")
    parser.add_argument("--commit", default=None, help="the commit the appended rows are computed at")
    parser.add_argument("--write", action="store_true", help="write a whole table where none exists")
    parser.add_argument("--regenerate", action="store_true",
                        help="with --write: rebuild an existing table (needs the orchestrator's sign-off)")
    parser.add_argument("--note", default=None, help="with --regenerate: why the table is rebuilt")
    args = parser.parse_args(argv)
    if args.add_corpus:
        try:
            table, keys = append_corpus_rows(load_table(path), commit=args.commit or _head_commit())
        except GoldenDrift as exc:
            print(f"refused: {exc} Nothing was written.")
            return 1
        if keys:
            _dump(table, path)
        print(f"appended {len(keys)} rows to {path}")
        return 0
    if not args.write:
        table = build_table()
        print(f"{len(table['rows'])} rows; pass --add-corpus to append new corpus rows")
        return 0
    if path.exists() and not args.regenerate:
        print("refused: the golden table exists. Use --add-corpus to append new corpus rows, or "
              "--write --regenerate --note with the orchestrator's sign-off.")
        return 2
    if args.regenerate and not (args.note or "").strip():
        print("refused: --regenerate needs --note saying why, with the orchestrator's sign-off.")
        return 2
    table = write_table(path, note=(args.note or "").strip() or None)
    print(f"wrote {len(table['rows'])} rows to {path}")
    return 0


__all__ = [
    "CATALOGUE_BUILTIN", "CATALOGUE_DEMO", "GOLDEN_PATH", "GoldenDrift", "MOMENT_AFTER", "MOMENT_BEFORE",
    "append_corpus_rows", "builtin_fingerprint", "catalogue", "facts_from_json", "facts_to_json", "load_table",
    "mapping_fingerprint", "outcome_of_match", "rules_outcome_selector", "rules_outcome_unchanged",
]

if __name__ == "__main__":  # pragma: no cover - a maintainer's command
    raise SystemExit(main())

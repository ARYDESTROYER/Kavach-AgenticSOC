#!/usr/bin/env python3
"""Measure the runbook selection timings against their design targets (RBS D-20, SIGNOFF I13).

Round 21 (R21-RBS SPEC 11). On the CI performance catalogue (the 12 built-in runbooks and 200
synthetic ones, 212 in all) with the document cache warm, the script times, in this process's
CPU time and in wall time:

* per case, over 120 inputs: every method's code path together (``select_all``, which is also the
  case Compare), and each method alone through ``select``, p50 and p95 per round;
* per case, the same two ways with the catalogue decoded again for every case (new definition
  objects with the same content, as after a library write, under the Demo overlay or in a replay
  cell) and with every runbook new to the process for every case (its content never seen, as on
  the first case after a restart or after every runbook changed: a marker added to every summary
  and a rule id that names no case added to every runbook's Applies when, so neither the
  compiled Applies when nor the rest is shared with an earlier copy); the copies are made before
  the clock starts and each is released right after its case, as a request drops the catalogue
  it loaded, and each of these rows is timed with the cyclic garbage collector running, as in
  service, with the reading paused for each timed call beside it (the full collections that
  landed in the timed calls are counted);
* Settings Compare over 500 stored cases with all four methods (``compare_cases``);
* a match preview over 500 cases under Weighted score (``_match_preview_cases``), and the largest
  gap a 10 ms ``asyncio`` probe sees while that preview runs in a worker thread, beside the
  longest full collection of the garbage collector meanwhile (which holds every thread).

The catalogue, the inputs and the cases are the ones that
``backend/tests/test_round21_selection_perf.py`` builds (the same seeds; a test holds the two
together). Run it from the backend folder with the backend's virtual environment, on as idle a
machine as you can get:

    cd backend && .venv/bin/python ../scripts/measure_runbook_selection.py [--rounds 3] [--json]

It prints the load average before and after, then one row per measure with every round and its
target. Nothing is written, no network is used and no model is called. The figures are recorded
in ``docs/research/2026-12-round21/RBS/AS-BUILT.md`` (sections 41, 43 and 44, I13 and I22).
"""

from __future__ import annotations

import argparse
import asyncio
import gc
import itertools
import json
import logging
import os
import random
import statistics
import sys
import time
from typing import Any, Callable, Sequence

BACKEND = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), os.pardir,
                                       "backend"))

#: The synthetic catalogue's words, techniques and entity types (the CI performance test's).
WORDS = ("login", "password", "spray", "token", "beacon", "dns", "tunnel", "privilege", "service",
         "account", "mailbox", "rule", "forward", "upload", "archive", "shell", "web", "scanner",
         "port", "lateral", "kerberos", "ticket", "registry", "persistence", "driver", "ransom",
         "encrypt", "exfiltration", "cloud", "storage", "bucket", "key", "secret", "phish", "link")
TECHNIQUES = ("T1110", "T1110.003", "T1078", "T1078.004", "T1059", "T1059.001", "T1071",
              "T1071.004", "T1048", "T1486", "T1566", "T1566.002", "T1190", "T1046", "T1021",
              "T1558", "T1003", "T1547", "T1552", "T1098")
ENTITY_TYPES = ("ip", "user", "host", "domain")
SYNTHETIC_RUNBOOKS = 200
INPUTS = 120
WARM_INPUTS = 10
CASES = 500

#: SPEC 11's design targets on an idle machine (milliseconds per case, seconds per fold).
TARGET_CASE_P95_MS = 4.0
TARGET_RULES_MS = 1.0
TARGET_CASE_COMPARE_MS = 10.0
TARGET_PREVIEW_S = 2.5
TARGET_COMPARE_S = 3.0
TARGET_LOOP_GAP_MS = 100.0


# --------------------------------------------------------------------------- #
# The CI performance catalogue, inputs and cases (tests/test_round21_selection_perf.py)
# --------------------------------------------------------------------------- #
def synthetic(n: int = SYNTHETIC_RUNBOOKS, seed: int = 21) -> tuple[Any, ...]:
    from app.engine.runbook_match import MatchableRunbook
    from app.models import AppliesWhen, RunbookDefinition, RunbookStep

    rnd = random.Random(seed)
    out = []
    for i in range(n):
        words = rnd.sample(WORDS, 6)
        defn = RunbookDefinition(
            id=f"op-{i:03d}", title=" ".join(words[:3]).capitalize(), summary=" ".join(words),
            use_when=f"Use when {' and '.join(words[2:5])} are seen together.",
            applies_when=AppliesWhen(rule_ids=[f"vendor_{w}_{i}" for w in words[:2]],
                                     mitre=rnd.sample(TECHNIQUES, 2),
                                     entity_types=rnd.sample(ENTITY_TYPES, 2)),
            priority=rnd.randint(10, 90), phases=["triage"],
            steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
        )
        out.append(MatchableRunbook(id=defn.id, version=1, definition=defn, origin="operator",
                                    published_at="2026-12-01T00:00:00Z"))
    return tuple(out)


def catalogue() -> tuple[Any, ...]:
    from app.engine.runbook_selection_eval import gate

    entries = (*gate.builtin_catalogue(), *synthetic())
    assert len(entries) == 212
    return entries


def inputs(n: int = INPUTS, seed: int = 7) -> list[Any]:
    from app.engine import runbook_select as RS
    from app.engine.runbook_match import CaseFacts

    rnd = random.Random(seed)
    out = []
    for _i in range(n):
        words = rnd.sample(WORDS, 4)
        facts = CaseFacts(rule_values=(f"vendor_{words[0]}_{rnd.randint(0, 400)}",),
                          entity_types=frozenset(rnd.sample(ENTITY_TYPES, 1)), severity="high")
        out.append(RS.SelectionInput(facts=facts, basis="before_verdict",
                                     rule_names=(" ".join(words),),
                                     source_techniques=tuple(rnd.sample(TECHNIQUES, 2)),
                                     primary_rule=facts.rule_values[0]))
    return out


def cases(n: int = CASES) -> list[Any]:
    from app.constants import CaseStatus, EntityType, SourceSurface
    from app.models import Case, CaseSelectionFacts, Entity

    out = []
    for i, item in enumerate(inputs(n, seed=11)):
        out.append(Case(
            case_id=f"case-{i:04d}", cluster_signature=f"sig-{i}",
            source_surface=SourceSurface.INVESTIGATE, rule_ids=list(item.facts.rule_values),
            entity=Entity(type=EntityType.IP, value="203.0.113.7"), status=CaseStatus.NEEDS_HUMAN,
            created_at="2026-12-22T00:00:00Z", title=f"Case {i}",
            selection_facts=CaseSelectionFacts(recorded_at="x", rule_names=list(item.rule_names),
                                               source_techniques=list(item.source_techniques)),
        ))
    return out


def preview_definition() -> Any:
    from app.models import AppliesWhen, RunbookDefinition, RunbookStep

    return RunbookDefinition(
        id="acme-preview", title="Acme preview", summary="Login password spray triage.",
        applies_when=AppliesWhen(mitre=["T1110"]), phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )


# --------------------------------------------------------------------------- #
# Timing
# --------------------------------------------------------------------------- #
def _pct(samples: Sequence[float], q: float) -> float:
    ordered = sorted(samples)
    return ordered[max(0, int(round(q * len(ordered))) - 1)]


def per_case(fn: Callable[[Any], Any], items: Sequence[Any], rounds: int) -> list[dict[str, float]]:
    out = []
    for _round in range(rounds):
        cpu, wall = [], []
        for item in items:
            c0, w0 = time.process_time(), time.perf_counter()
            fn(item)
            cpu.append((time.process_time() - c0) * 1000.0)
            wall.append((time.perf_counter() - w0) * 1000.0)
        out.append({"cpu_p50": statistics.median(cpu), "cpu_p95": _pct(cpu, 0.95),
                    "wall_p50": statistics.median(wall), "wall_p95": _pct(wall, 0.95)})
    return out


def per_case_on(fn: Callable[[Any, Any], Any], items: Sequence[Any], rounds: int,
                make: Callable[[int], Any], *, collector: bool = True) -> list[dict[str, float]]:
    """:func:`per_case` with a catalogue ``make(n)`` built for each case before its clock starts
    (``n`` counts every case of every round) and released right after its call, before the next
    one is built, as a request drops the catalogue it loaded (SIGNOFF I22, PERF3-V1: whether the
    old catalogue is still alive while the next is built moves where the collections land).
    ``collector``: the cyclic garbage collector runs as it does in service, so the full
    collections that the cache entries' objects bring about land in the timed calls (each round
    counts them, ``full``); ``False`` pauses it for each timed call, which leaves out every
    collection, the copies' garbage included."""
    out = []
    made = 0
    timing = [False]
    full = [0]

    def count(phase: str, info: dict[str, Any]) -> None:
        if phase == "stop" and timing[0] and info.get("generation") == 2:
            full[0] += 1

    gc.callbacks.append(count)
    try:
        for _round in range(rounds):
            cpu, wall = [], []
            full[0] = 0
            for item in items:
                catalogue = make(made)
                made += 1
                if not collector:
                    gc.disable()
                timing[0] = True
                try:
                    c0, w0 = time.process_time(), time.perf_counter()
                    fn(item, catalogue)
                    cpu.append((time.process_time() - c0) * 1000.0)
                    wall.append((time.perf_counter() - w0) * 1000.0)
                finally:
                    timing[0] = False
                    if not collector:
                        gc.enable()
                catalogue = None  # released with its case
            out.append({"cpu_p50": statistics.median(cpu), "cpu_p95": _pct(cpu, 0.95),
                        "wall_p50": statistics.median(wall), "wall_p95": _pct(wall, 0.95),
                        "full": full[0]})
    finally:
        gc.callbacks.remove(count)
    return out


def decoded_again(entries: Sequence[Any], marker: str | None = None) -> tuple[Any, ...]:
    """``entries`` with new definition objects: the same content, or, with ``marker``, content
    no runbook has had before: ``marker`` added to every summary and the rule id
    ``never_<marker>`` (which no case names) added to every runbook's Applies when."""
    from app.engine.runbook_match import MatchableRunbook

    out = []
    for e in entries:
        definition = e.definition.model_copy(deep=True)
        if marker is not None:
            definition.summary = f"{definition.summary} {marker}"
            definition.applies_when.rule_ids.append(f"never_{marker}")
        out.append(MatchableRunbook(id=e.id, version=e.version, definition=definition,
                                    origin=e.origin, published_at=e.published_at))
    return tuple(out)


def per_fold(fn: Callable[[], Any], rounds: int) -> list[dict[str, float]]:
    out = []
    for _round in range(rounds):
        c0, w0 = time.process_time(), time.perf_counter()
        fn()
        out.append({"cpu_s": time.process_time() - c0, "wall_s": time.perf_counter() - w0})
    return out


async def _loop_gap(fn: Callable[[], Any]) -> tuple[float, float]:
    """The largest gap, in milliseconds, a probe that sleeps 10 ms sees while ``fn`` runs in a
    worker thread (SPEC 11's loop test), and the longest full collection of the cyclic garbage
    collector meanwhile: a full collection holds every thread, so on a large heap it, not the
    fold, sets the floor of the gap."""
    gaps: list[float] = []
    pauses: list[float] = []
    started: list[float] = []
    stop = asyncio.Event()

    def collector(phase: str, info: dict[str, Any]) -> None:
        if info.get("generation") != 2:
            return
        if phase == "start":
            started.append(time.perf_counter())
        elif started:
            pauses.append((time.perf_counter() - started.pop()) * 1000.0)

    async def probe() -> None:
        last = time.perf_counter()
        while not stop.is_set():
            await asyncio.sleep(0.01)
            now = time.perf_counter()
            gaps.append((now - last) * 1000.0)
            last = now

    task = asyncio.create_task(probe())
    await asyncio.sleep(0.02)
    gc.callbacks.append(collector)
    try:
        await asyncio.to_thread(fn)
    finally:
        gc.callbacks.remove(collector)
    stop.set()
    await task
    return (max(gaps) if gaps else 0.0), (max(pauses) if pauses else 0.0)


def measure(rounds: int) -> dict[str, Any]:
    from app.api import routes_runbook_selection as S
    from app.config import Preferences, RunbookSelectionConfig
    from app.engine import runbook_catalog
    from app.engine import runbook_select as RS
    from app.engine.runbook_match import MatchableRunbook

    entries = catalogue()
    items = inputs()
    context = RS.SelectionContext(config=RunbookSelectionConfig())
    for item in items[:WARM_INPUTS]:  # warm the document and compiled runbook caches
        RS.select_all(item, entries, context)
    figures: dict[str, Any] = {"catalogue": len(entries), "inputs": len(items), "rounds": rounds}
    figures["select_all"] = per_case(lambda i: RS.select_all(i, entries, context), items, rounds)
    for method in RS.SELECTION_METHODS:
        chosen = RS.SelectionContext(config=RunbookSelectionConfig(), method=method)
        figures[f"select_{method}"] = per_case(lambda i, c=chosen: RS.select(i, entries, c), items,
                                               rounds)
    rules = RS.SelectionContext(config=RunbookSelectionConfig(), method="rules")
    serial = itertools.count()  # one marker per copy across every row: no content is seen twice
    for label, make in (("decoded", lambda _n: decoded_again(entries)),
                        ("new", lambda _n: decoded_again(entries, f"unseen{next(serial)}"))):
        for suffix, collector in (("", True), ("_paused", False)):
            figures[f"select_all_{label}{suffix}"] = per_case_on(
                lambda i, c: RS.select_all(i, c, context), items, rounds, make,
                collector=collector)
            figures[f"select_rules_{label}{suffix}"] = per_case_on(
                lambda i, c: RS.select(i, c, rules), items, rounds, make, collector=collector)
    stored = cases()
    prefs = Preferences()
    figures["compare_500"] = per_fold(lambda: S.compare_cases(stored, entries, prefs), rounds)
    definition = preview_definition()
    overlay = MatchableRunbook(id=definition.id, version=1, definition=definition,
                               origin="operator", published_at="2026-12-24T00:00:00Z")
    preview_entries = (*entries, overlay)
    scored = RS.SelectionContext(config=RunbookSelectionConfig(mode="scored"), method="scored")

    def preview() -> Any:
        return runbook_catalog._match_preview_cases(  # noqa: SLF001 - the preview's own loop
            stored, preview_entries, definition, prefs=prefs, fallback=True, context=scored)

    figures["preview_500_scored"] = per_fold(preview, rounds)
    loop = [asyncio.run(_loop_gap(preview)) for _ in range(rounds)]
    figures["preview_loop_gap_ms"] = [gap for gap, _pause in loop]
    figures["preview_full_collection_ms"] = [pause for _gap, pause in loop]
    figures["tracked_objects"] = len(gc.get_objects())
    return figures


# --------------------------------------------------------------------------- #
# The D-20 table
# --------------------------------------------------------------------------- #
def _rounds(rows: Sequence[dict[str, float]], key: str) -> str:
    """Every round's figure for ``key``, two decimals, in round order."""
    return ", ".join(f"{row[key]:.2f}" for row in rows)


def _counts(rows: Sequence[dict[str, Any]], key: str) -> str:
    """Every round's count for ``key``, in round order."""
    return ", ".join(str(row[key]) for row in rows)


def _met(values: Sequence[float], target: float) -> str:
    return "met" if max(values) <= target else "missed"


def table(figures: dict[str, Any], load_before: tuple[float, ...], load_after: tuple[float, ...],
          ) -> str:
    lines = [
        f"Load average before {load_before[0]:.2f} {load_before[1]:.2f} {load_before[2]:.2f}, "
        f"after {load_after[0]:.2f} {load_after[1]:.2f} {load_after[2]:.2f}; "
        f"{figures['catalogue']} runbooks, {figures['inputs']} inputs, {figures['rounds']} rounds.",
        "",
        "| Measure | CPU p50 (ms) | CPU p95 (ms) | Wall p50 (ms) | Wall p95 (ms) | Target | |",
        "|---|---|---|---|---|---|---|",
    ]
    case_rows = [
        ("Every method's code path (select_all, the case Compare)", "select_all",
         f"{TARGET_CASE_P95_MS:g} ms p95 for B, C and D; {TARGET_CASE_COMPARE_MS:g} ms Compare",
         TARGET_CASE_P95_MS),
        ("Rules alone (select)", "select_rules", f"well under {TARGET_RULES_MS:g} ms",
         TARGET_RULES_MS),
        ("Weighted score alone", "select_scored", f"{TARGET_CASE_P95_MS:g} ms p95",
         TARGET_CASE_P95_MS),
        ("Similar description alone", "select_similar", f"{TARGET_CASE_P95_MS:g} ms p95",
         TARGET_CASE_P95_MS),
        ("AI picks alone (its code path)", "select_ai_shortlist", f"{TARGET_CASE_P95_MS:g} ms p95",
         TARGET_CASE_P95_MS),
    ]
    for label, what in (("catalogue decoded again", "decoded"), ("every runbook new", "new")):
        for suffix, how in (("", "collector running"), ("_paused", "collector paused")):
            case_rows += [
                (f"Every method's code path, {label} each case, {how}",
                 f"select_all_{what}{suffix}", "", None),
                (f"Rules alone, {label} each case, {how}", f"select_rules_{what}{suffix}", "",
                 None),
            ]
    for label, key, target, bound in case_rows:
        rows = figures[key]
        worst = [row["cpu_p95"] for row in rows] + [row["wall_p95"] for row in rows]
        verdict = _met(worst, bound) if bound is not None else "no target"
        if bound is None and key.endswith(("_decoded", "_new")):
            verdict += f"; full collections in the timed calls {_counts(rows, 'full')}"
        lines.append(f"| {label} | {_rounds(rows, 'cpu_p50')} | {_rounds(rows, 'cpu_p95')} | "
                     f"{_rounds(rows, 'wall_p50')} | {_rounds(rows, 'wall_p95')} | {target} | "
                     f"{verdict} |")
    lines += [
        "",
        "| Measure | CPU (s) | Wall (s) | Target | |",
        "|---|---|---|---|---|",
    ]
    fold_rows = [
        ("Settings Compare, 500 cases, four methods", "compare_500", TARGET_COMPARE_S),
        ("Match preview, 500 cases, Weighted score", "preview_500_scored", TARGET_PREVIEW_S),
    ]
    for label, key, bound in fold_rows:
        rows = figures[key]
        worst = [row["cpu_s"] for row in rows] + [row["wall_s"] for row in rows]
        lines.append(f"| {label} | {_rounds(rows, 'cpu_s')} | {_rounds(rows, 'wall_s')} | "
                     f"{bound:g} s | {_met(worst, bound)} |")
    gaps = figures["preview_loop_gap_ms"]
    pauses = figures["preview_full_collection_ms"]
    lines.append(f"| Largest event loop gap during that preview (ms) | | "
                 f"{', '.join(f'{g:.1f}' for g in gaps)} | {TARGET_LOOP_GAP_MS:g} ms | "
                 f"{_met(gaps, TARGET_LOOP_GAP_MS)} |")
    lines.append(f"| Longest full garbage collection meanwhile (ms) | | "
                 f"{', '.join(f'{p:.1f}' for p in pauses)} | | "
                 f"{figures['tracked_objects']:,} objects tracked |")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("--rounds", type=int, default=3, help="rounds per measure (default 3)")
    parser.add_argument("--json", action="store_true", help="print the figures as JSON")
    args = parser.parse_args()
    sys.path.insert(0, BACKEND)
    os.chdir(BACKEND)
    logging.disable(logging.WARNING)
    load_before = os.getloadavg()
    figures = measure(max(1, args.rounds))
    load_after = os.getloadavg()
    if args.json:
        print(json.dumps({**figures, "load_before": load_before, "load_after": load_after},
                         indent=1))
    else:
        print(table(figures, load_before, load_after))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

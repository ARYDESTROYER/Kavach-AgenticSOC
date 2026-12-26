"""R21-RBS part 2: selection performance bounds (SPEC 11, RBS-D21).

CI bounds, generous against slow runners: one case, Weighted score, Similar description and AI
picks' code path together, under 20 ms at the 95th percentile on a 212-runbook catalogue with
the document cache warm; Settings Compare over 500 cases with all four methods under 10 s; and a
500-case match preview under Weighted score never holds the event loop (a probe that sleeps
10 ms records no gap above 100 ms). The as-built records the measured figures.
"""

from __future__ import annotations

import asyncio
import random
import time
from typing import Any

import pytest

from app.api import routes_runbook_selection as S
from app.config import Preferences, RunbookSelectionConfig
from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import runbook_catalog as catalog
from app.engine import runbook_select as RS
from app.engine.runbook_match import CaseFacts, MatchableRunbook
from app.engine.runbook_selection_eval import gate
from app.models import AppliesWhen, Case, CaseSelectionFacts, Entity, RunbookDefinition, RunbookStep

WORDS = ("login", "password", "spray", "token", "beacon", "dns", "tunnel", "privilege", "service",
         "account", "mailbox", "rule", "forward", "upload", "archive", "shell", "web", "scanner",
         "port", "lateral", "kerberos", "ticket", "registry", "persistence", "driver", "ransom",
         "encrypt", "exfiltration", "cloud", "storage", "bucket", "key", "secret", "phish", "link")
TECHNIQUES = ("T1110", "T1110.003", "T1078", "T1078.004", "T1059", "T1059.001", "T1071", "T1071.004",
              "T1048", "T1486", "T1566", "T1566.002", "T1190", "T1046", "T1021", "T1558", "T1003",
              "T1547", "T1552", "T1098")
ENTITY_TYPES = ("ip", "user", "host", "domain")


def _synthetic(n: int, seed: int = 21) -> tuple[MatchableRunbook, ...]:
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        words = rnd.sample(WORDS, 6)
        defn = RunbookDefinition(
            id=f"op-{i:03d}", title=" ".join(words[:3]).capitalize(), summary=" ".join(words),
            use_when=f"Use when {' and '.join(words[2:5])} are seen together.",
            applies_when=AppliesWhen(rule_ids=[f"vendor_{w}_{i}" for w in words[:2]],
                                     mitre=rnd.sample(TECHNIQUES, 2), entity_types=rnd.sample(ENTITY_TYPES, 2)),
            priority=rnd.randint(10, 90), phases=["triage"],
            steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
        )
        out.append(MatchableRunbook(id=defn.id, version=1, definition=defn, origin="operator",
                                    published_at="2026-12-01T00:00:00Z"))
    return out


def _catalogue() -> tuple[MatchableRunbook, ...]:
    entries = (*gate.builtin_catalogue(), *_synthetic(200))
    assert len(entries) == 212
    return entries


def _inputs(n: int, seed: int = 7) -> list[RS.SelectionInput]:
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        words = rnd.sample(WORDS, 4)
        facts = CaseFacts(rule_values=(f"vendor_{words[0]}_{rnd.randint(0, 400)}",),
                          entity_types=frozenset(rnd.sample(ENTITY_TYPES, 1)), severity="high")
        out.append(RS.SelectionInput(facts=facts, basis="before_verdict",
                                     rule_names=(" ".join(words),),
                                     source_techniques=tuple(rnd.sample(TECHNIQUES, 2)),
                                     primary_rule=facts.rule_values[0]))
    return out


def _p95(samples: list[float]) -> float:
    ordered = sorted(samples)
    return ordered[max(0, int(round(0.95 * len(ordered))) - 1)]


def test_single_selection_under_bound(earlier_heap_frozen) -> None:
    """Rules and B, C and D's code path together (``select_all``), timed on this process's CPU
    time so that other work on a shared runner does not count; the best of three rounds."""
    entries = _catalogue()
    context = RS.SelectionContext(config=RunbookSelectionConfig())
    inputs = _inputs(120)
    for item in inputs[:10]:  # warm the document cache
        RS.select_all(item, entries, context)
    rounds = []
    for _round in range(3):
        timings = []
        for item in inputs:
            start = time.process_time()
            picks = RS.select_all(item, entries, context)
            timings.append((time.process_time() - start) * 1000.0)
            assert set(picks) == set(RS.SELECTION_METHODS)
        rounds.append(_p95(timings))
    assert min(rounds) < 20.0, f"p95 {min(rounds):.2f} ms"


def _cases(n: int) -> list[Case]:
    out = []
    for i, item in enumerate(_inputs(n, seed=11)):
        out.append(Case(
            case_id=f"case-{i:04d}", cluster_signature=f"sig-{i}", source_surface=SourceSurface.INVESTIGATE,
            rule_ids=list(item.facts.rule_values), entity=Entity(type=EntityType.IP, value="203.0.113.7"),
            status=CaseStatus.NEEDS_HUMAN, created_at="2026-12-22T00:00:00Z", title=f"Case {i}",
            selection_facts=CaseSelectionFacts(recorded_at="x", rule_names=list(item.rule_names),
                                               source_techniques=list(item.source_techniques)),
        ))
    return out


def test_compare_500_under_bound(earlier_heap_frozen) -> None:
    entries = _catalogue()
    cases = _cases(500)
    start = time.process_time()
    out, _rules = S.compare_cases(cases, entries, Preferences())
    seconds = time.process_time() - start
    assert out.considered == 500
    assert seconds < 10.0, f"compare took {seconds:.2f} s"


class _Cases:
    def __init__(self, cases: list[Case]) -> None:
        self._cases = cases

    async def list_window(self, **_kwargs: Any) -> tuple[list[Case], int, bool]:
        return self._cases, len(self._cases), True


@pytest.mark.asyncio
async def test_preview_does_not_hold_the_event_loop(earlier_heap_frozen, app_state) -> None:
    cases = _cases(500)
    prefs = app_state.prefs.model_copy(update={"runbooks": app_state.prefs.runbooks.model_copy(update={
        "selection": RunbookSelectionConfig(mode="scored")})})
    definition = RunbookDefinition(
        id="acme-preview", title="Acme preview", summary="Login password spray triage.",
        applies_when=AppliesWhen(mitre=["T1110"]), phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )

    async def measured() -> tuple[Any, float, float]:
        gaps: list[float] = []
        stop = asyncio.Event()

        async def probe() -> None:
            last = time.perf_counter()
            while not stop.is_set():
                await asyncio.sleep(0.01)
                now = time.perf_counter()
                gaps.append(now - last)
                last = now

        task = asyncio.create_task(probe())
        await asyncio.sleep(0.02)
        start = time.perf_counter()
        async with RS.selection_work_slot():
            preview = await catalog.match_preview(
                library_store=app_state.runbook_library, cases_store=_Cases(cases), prefs=prefs,
                definition=definition, origin="operator", replaces=None, fallback=True, method="scored",
            )
        seconds = time.perf_counter() - start
        stop.set()
        await task
        return preview, seconds, max(gaps)

    # The best of three runs, so a runner's scheduling spike is not read as the loop being held:
    # a preview run on the loop would show one gap as long as the whole preview, every run.
    runs = [await measured() for _ in range(3)]
    preview, seconds, _gap = runs[0]
    assert preview.method == "scored" and preview.considered == 500
    assert seconds < 10.0
    best = min(gap for _p, _s, gap in runs)
    assert best < 0.1, f"largest loop gap {best * 1000:.0f} ms"


@pytest.mark.asyncio
async def test_cancelled_request_keeps_its_slot_until_the_thread_returns(
    earlier_heap_frozen,
) -> None:
    """RBS-D21 bounds the folds that run at once, cancelled or not: cancelling the request that
    holds a slot does not free it while its worker thread still runs (review RBS-A5)."""
    import threading

    assert RS._WORK_SLOTS["busy"] == 0  # noqa: SLF001
    release = threading.Event()
    started = threading.Event()

    def fold() -> str:
        started.set()
        release.wait(5)
        return "done"

    async def request() -> str:
        async with RS.selection_work_slot() as slot:
            return await slot.run(fold)

    task = asyncio.create_task(request())
    while not started.is_set():
        await asyncio.sleep(0.005)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert RS._WORK_SLOTS["busy"] == 1  # noqa: SLF001
    release.set()
    for _ in range(200):
        if RS._WORK_SLOTS["busy"] == 0:  # noqa: SLF001
            break
        await asyncio.sleep(0.01)
    assert RS._WORK_SLOTS["busy"] == 0  # noqa: SLF001
    # A slot whose fold returns normally is released when the block ends.
    async with RS.selection_work_slot() as slot:
        assert await slot.run(lambda: 7) == 7
        assert RS._WORK_SLOTS["busy"] == 1  # noqa: SLF001
    assert RS._WORK_SLOTS["busy"] == 0  # noqa: SLF001

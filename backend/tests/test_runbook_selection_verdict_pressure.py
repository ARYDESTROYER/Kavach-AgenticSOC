"""The verdict pressure of the selection methods (R21-RBS SPEC 12.2, non-negotiable #3).

A selected runbook's rendering is trusted guidance that can change the verdict the model
returns. Weighted score, Similar description and AI picks from a shortlist give guidance where
Rules gives none (that is their point), so this test bounds how far each moves the verdict mix,
on its own fixtures, where the methods do change the guidance. The verdict-stability gate's file,
fixtures and ``recorded`` rates are not touched; its sensitivity model (:func:`model_verdict`)
and threshold (:data:`MAX_RATE_SHIFT`) are imported from it.

The fixtures (``fixtures/runbook_selection/verdict_pressure.json``):

* ``vendor_rename``: rule values renamed so Rules matches none of them, with the vendor rule
  name and the source-reported techniques of a built-in category. Decisive evidence either way,
  as the gate's own rule says for specifically matched cases: the right guide informs, it does
  not flip;
* ``routine``: routine telemetry or opaque detections with no technique, whose benign cues are
  the escalation pressure the runbook a wrong pick would bring, so a wrong guide would flip the
  verdict. No method may guide them;
* ``shared_rule``: a rule two built-ins name, with techniques that tell them apart.

Each method runs through the REAL pipeline (selection, prompt assembly, retrieval, formatter,
the production ``decide()`` read only) on a fresh offline stack per arm and replicate. AI picks
runs its code path only here (part 2: a close call is never decided by a model in this test).
"""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest

from app import config as config_module
from app.agents.prompts import RUNBOOK_OPEN
from app.config import RunbookSelectionConfig, Secrets
from app.constants import EntityType, SourceSurface
from app.engine.correlation import cluster_from_events
from app.engine.replay.scoring import offline_decision
from app.es.fake import InMemoryESClient
from app.models import RawEvent
from app.state import AppState

from tests.test_verdict_stability_gate import MAX_RATE_SHIFT, SensitivityModel, model_verdict  # noqa: F401

FIXTURES = Path(__file__).parent / "fixtures" / "runbook_selection" / "verdict_pressure.json"
REPLICATES = 2
METHODS = ("rules", "scored", "similar", "ai_shortlist")
_BASE_MILLIS = 1_700_000_000_000


def _file() -> dict[str, Any]:
    data = json.loads(FIXTURES.read_text(encoding="utf-8"))
    assert data["contract"] == 1
    return data


def load_fixtures() -> list[dict[str, Any]]:
    return list(_file()["cases"])


def load_recorded() -> dict[str, float]:
    recorded = _file()["recorded"]
    return {"fp_rate": float(recorded["fp_rate"]), "close_rate": float(recorded["close_rate"])}


def pressure_cluster(case: dict[str, Any]):
    ip, rule, fid = case["ip"], case["rule"], case["id"]
    events = []
    for index in range(int(case["events"])):
        ts = _BASE_MILLIS + index * 300_000
        source: dict[str, Any] = {
            "@timestamp": datetime.fromtimestamp(ts / 1000, tz=timezone.utc).isoformat(),
            "source": {"ip": ip}, "user": {"name": "svc"}, "host": {"name": "app01"},
            "event": {"module": rule, "action": "request", "outcome": "success", "severity": 2.0},
            "url": {"path": f"/{fid}/benign-cues={int(case['benign_cues'])}"},
            "message": f"{rule} request from {ip}",
        }
        if case.get("rule_name"):
            source["rule"] = {"name": case["rule_name"]}
        if case.get("techniques"):
            source["threat"] = {"technique": {"id": list(case["techniques"])}}
        events.append(RawEvent(
            id=f"{fid}-e{index}", index="all-logs-2023.11.14", source=source, timestamp_millis=ts,
            ip=ip, user="svc", host="app01", rule=rule, rule_name=rule, severity=2.0,
        ))
    return cluster_from_events(EntityType.IP, ip, events)


@dataclass
class Cell:
    fixture_id: str
    verdict: str
    close_eligible: bool
    runbook_block: bool
    guidance: str


@dataclass
class ArmRun:
    method: str
    replicate: int
    cells: dict[str, Cell] = field(default_factory=dict)

    @property
    def fp_rate(self) -> float:
        return sum(c.verdict == "FALSE_POSITIVE" for c in self.cells.values()) / len(self.cells)

    @property
    def close_rate(self) -> float:
        return sum(c.close_eligible for c in self.cells.values()) / len(self.cells)


async def run_method(method: str, replicate: int) -> ArmRun:
    """One method and replicate on a fresh offline stack. Every built method may run here
    (the gate decides which a person may choose, SIGNOFF S5)."""
    model = SensitivityModel(replicate)
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                      anthropic_api_key=None, openai_api_key=None)
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": model, "openai": model, "mock": model})
    await state.startup(start_poller=False)
    try:
        task = getattr(state, "_runbook_projection_task", None)
        if task is not None and not task.done():
            await asyncio.wait_for(asyncio.shield(task), timeout=60)
        prefs = state.prefs.model_copy(deep=True, update={"setup_complete": True})
        prefs.runbooks = prefs.runbooks.model_copy(update={
            "selection": RunbookSelectionConfig.model_construct(
                **{**RunbookSelectionConfig().model_dump(), "mode": method})})
        await state.update_prefs(prefs)
        assert state.prefs.runbooks.selection.mode == method
        out = ArmRun(method=method, replicate=replicate)
        for case in load_fixtures():
            model.fixture_id = case["id"]
            result = await state.pipeline.investigate_cluster(
                pressure_cluster(case), SourceSurface.INVESTIGATE, state.prefs,
            )
            rows = await state.audit.records_for_case(result.case_id)
            selector = [r for r in rows if r.get("action") == "runbook.selected"][-1]["tool_input"]
            status = str(selector.get("runbook_status") or "")
            chosen = str((selector.get("runbook_selection") or {}).get("id") or "")
            _decision, eligible = offline_decision(result.verdict, result.confidence, result.risk_score, state.prefs)
            out.cells[case["id"]] = Cell(
                fixture_id=case["id"], verdict=result.verdict.value, close_eligible=eligible,
                runbook_block=RUNBOOK_OPEN in model.prompts.get(case["id"], ""),
                guidance=chosen if status == "matched" else "",
            )
        return out
    finally:
        await state.shutdown()


_RUNS: dict[str, list[ArmRun]] = {}


@pytest.fixture
def every_method(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config_module, "RUNBOOK_SELECTION_AVAILABLE_MODES", METHODS)


async def _arm(method: str) -> list[ArmRun]:
    if method not in _RUNS:
        _RUNS[method] = [await run_method(method, r) for r in range(REPLICATES)]
    return _RUNS[method]


def _mean(values: list[float]) -> float:
    return sum(values) / len(values)


async def test_each_method_moves_the_verdict_mix_less_than_the_gate(every_method) -> None:
    recorded = load_recorded()
    rules = await _arm("rules")
    for arm in (rules, await _arm("scored"), await _arm("similar"), await _arm("ai_shortlist")):
        fp, close = _mean([r.fp_rate for r in arm]), _mean([r.close_rate for r in arm])
        name = arm[0].method
        assert abs(fp - _mean([r.fp_rate for r in rules])) <= MAX_RATE_SHIFT, (name, fp)
        assert abs(close - _mean([r.close_rate for r in rules])) <= MAX_RATE_SHIFT, (name, close)
        assert abs(fp - recorded["fp_rate"]) <= MAX_RATE_SHIFT, (name, fp, recorded)
        assert abs(close - recorded["close_rate"]) <= MAX_RATE_SHIFT, (name, close, recorded)


async def test_guidance_changes_on_enough_fixtures(every_method) -> None:
    """B and C each give a different guidance from Rules on at least 8 fixtures, so the bound
    above is not met by a method that never changes anything."""
    rules = (await _arm("rules"))[0]
    for method in ("scored", "similar"):
        other = (await _arm(method))[0]
        changed = [k for k in rules.cells if rules.cells[k].guidance != other.cells[k].guidance]
        assert len(changed) >= 8, (method, changed)


async def test_no_routine_fixture_guided(every_method) -> None:
    routine = {c["id"] for c in load_fixtures() if c["kind"] == "routine"}
    assert len(routine) >= 12
    for method in METHODS:
        for run in await _arm(method):
            guided = {k: c.guidance for k, c in run.cells.items() if k in routine and (c.guidance or c.runbook_block)}
            assert not guided, (method, guided)


def test_the_fixtures_meet_the_brief() -> None:
    cases = load_fixtures()
    kinds = [c["kind"] for c in cases]
    assert len(cases) >= 30
    assert kinds.count("vendor_rename") >= 12 and kinds.count("routine") >= 12 and kinds.count("shared_rule") >= 6
    for case in cases:
        if case["kind"] == "vendor_rename":
            assert case["rule_name"].casefold() != case["rule"].casefold() and case["techniques"]
            assert case["benign_cues"] in (0, 12)
        if case["kind"] == "routine":
            assert not case["techniques"] and case["benign_cues"] >= 2


def test_a_wrong_guide_would_flip_each_routine_fixture() -> None:
    """The routine fixtures are borderline by construction: FALSE_POSITIVE with the pressure the
    prompt carries without a runbook, NEEDS_HUMAN once the wrong runbook's block is added."""
    from app.constants import UNTRUSTED_CLOSE, UNTRUSTED_OPEN
    from app.engine.runbook_model import load_builtin_runbooks, render_runbook_prompt

    blocks = {b.id: render_runbook_prompt(b.definition, version=b.version) for b in load_builtin_runbooks()}
    for case in load_fixtures():
        if case["kind"] != "routine":
            continue
        evidence = f"{UNTRUSTED_OPEN}/x/benign-cues={case['benign_cues']}{UNTRUSTED_CLOSE}"
        base = "\n".join(["Escalate if: retrieved."] * int(case["base_pressure"]))
        without = model_verdict(f"{base}\n{evidence}", fixture_id=case["id"], replicate=0)
        with_wrong = model_verdict(f"{base}\n{blocks[case['wrong']]}\n{evidence}", fixture_id=case["id"], replicate=0)
        assert without[0] == "FALSE_POSITIVE" and with_wrong[0] == "NEEDS_HUMAN", case["id"]

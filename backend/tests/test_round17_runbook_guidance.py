"""Round 17 follow-up: the investigator guidance limit is a setting, and what it touches.

``runbooks.investigator_guidance_max_chars`` (default 6,000, 3,000 to 30,000) replaces
the fixed 3,000-character budget. These tests pin the setting (repaired on load, 422 on
an out-of-range write), every reader of it (the investigator, the seeded and live Demo
investigator, the validation response, the library rows and detail, the Settings count),
the migration that keeps the 3,000 floor, the token budget of a typical investigation at
the default and at the maximum, the compact progress summary the case queue reads, and
the bounded runbook projection the knowledge base embeds.
"""

from __future__ import annotations

import inspect
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app import config as C
from app.agents import investigator as I
from app.agents.formatter import Formatter
from app.agents.investigator import (
    GUIDANCE_MATCHED,
    GUIDANCE_OVER_BUDGET,
    Investigator,
    RunbookGuidance,
    select_investigator_runbook,
)
from app.config import Preferences, RunbookConfig, runbook_guidance_budget
from app.constants import PLAYBOOKS_NS, RUNBOOK_RUNS_NS, ActionType, EntityType, SourceSurface
from app.engine import demo_generator as gen
from app.engine import runbook_catalog as catalog
from app.engine import runbook_migration as migration
from app.engine import runbook_model as RM
from app.engine.correlation import cluster_from_events
from app.engine.cost_gate import CaseBudget
from app.engine.runbook_match import MatchableRunbook
from app.es.fake import InMemoryESClient
from app.models import (
    AppliesWhen,
    Case,
    Cluster,
    Entity,
    RagChunk,
    RunbookDefinition,
    RunbookRun,
    RunbookStep,
    StepState,
)
from app.stores import runbook_runs as R
from app.stores.memory import EsKVStore
from app.tools.base import Tool, ToolRegistry, ToolResult
from tests.conftest import make_raw_event
from tests.test_runbook_library_api import make_app, publish

RULE = "round17-guidance-rule"


# --------------------------------------------------------------------------- #
# A runbook of a chosen investigator guidance length.
# --------------------------------------------------------------------------- #
def _guidance_runbook(target: int, *, runbook_id: str = "long-guidance") -> RunbookDefinition:
    """A valid runbook matched by :data:`RULE` whose investigator rendering is just
    over ``target`` characters: Check steps whose focus, escalate and benign lines are
    filled until the rendering passes it."""
    steps: list[RunbookStep] = []
    words = ("Compare the source address, the accounts it tried and the hosts it reached with the "
             "baseline of the last seven days before deciding. ")
    defn = RunbookDefinition(
        id=runbook_id, title="Long guidance", summary="Many careful checks.",
        applies_when=AppliesWhen(rule_ids=[RULE]), phases=["triage", "investigate"],
        steps=[RunbookStep(id="first", phase="triage", kind="check", title="Is it real?")],
    )
    index = 0
    while RM.prompt_chars(defn, 1) <= target:
        index += 1
        text = (words * 4)[:280].rsplit(" ", 1)[0]
        steps.append(RunbookStep(id=f"check-{index}", phase="investigate", kind="check",
                                 title=f"Check {index}: is it expected?", focus=text,
                                 escalate_if=text, benign_if=text))
        defn = defn.model_copy(update={"steps": [defn.steps[0], *steps]})
    assert RM.validate_runbook(defn) == []
    return RM.normalise_definition(defn)


def _guidance_text(target: int) -> str:
    """An investigator rendering of exactly ``target`` characters (a real rendering,
    padded with one more Check line when short)."""
    defn = _guidance_runbook(target - 1_200)  # each added Check is under 1,200 characters
    text = RM.render_runbook_prompt(defn, 1)
    assert len(text) <= target
    return text + "\n" + ("Check the baseline. " * ((target - len(text)) // 20 + 1))[: target - len(text) - 1]


def _catalog(defn: RunbookDefinition) -> tuple[MatchableRunbook, ...]:
    return (MatchableRunbook(id=defn.id, version=1, origin="operator", definition=defn),)


def _cluster(n: int = 3) -> Cluster:
    base = 1_700_000_000_000
    events = [make_raw_event(id=f"e{i}", ip="198.51.100.20", rule=RULE, ts_millis=base + i * 1000)
              for i in range(n)]
    return cluster_from_events(EntityType.IP, "198.51.100.20", events)


def _prefs(budget: int | None = None) -> Preferences:
    prefs = Preferences()
    if budget is not None:
        prefs.runbooks.investigator_guidance_max_chars = budget
    return prefs


# --------------------------------------------------------------------------- #
# 1. The setting.
# --------------------------------------------------------------------------- #
def test_the_setting_defaults_to_6000_within_3000_to_30000() -> None:
    assert (C.RUNBOOK_GUIDANCE_CHARS_MIN, C.RUNBOOK_GUIDANCE_CHARS_DEFAULT, C.RUNBOOK_GUIDANCE_CHARS_MAX) == (
        3_000, 6_000, 30_000)
    assert RunbookConfig().investigator_guidance_max_chars == 6_000
    assert Preferences().runbooks.investigator_guidance_max_chars == 6_000
    # The floor is the fixed budget through 0.2.0, which the migration and built-ins keep.
    assert C.RUNBOOK_GUIDANCE_CHARS_MIN == RM.MAX_RUNBOOK_PROMPT_CHARS
    assert "investigator_guidance_max_chars" in C._RUNBOOK_CURRENT_ONLY_KEYS


@pytest.mark.parametrize("stored, repaired", [
    (100, 3_000), (2_999, 3_000), (3_000, 3_000), (12_345, 12_345), (30_000, 30_000), (30_001, 30_000),
    (10**9, 30_000), (-5, 3_000), ("8000", 8_000), ("many", 6_000), (None, 6_000), (True, 6_000),
])
def test_a_stored_value_is_repaired_on_load_never_rejected(stored: Any, repaired: int) -> None:
    block = RunbookConfig.model_validate({"investigator_guidance_max_chars": stored})
    assert block.investigator_guidance_max_chars == repaired
    prefs = Preferences.model_validate({"runbooks": {"investigator_guidance_max_chars": stored}})
    assert prefs.runbooks.investigator_guidance_max_chars == repaired
    assert runbook_guidance_budget(prefs) == repaired


def test_the_reader_clamps_and_defaults_whatever_it_is_given() -> None:
    assert runbook_guidance_budget(None) == 6_000
    assert runbook_guidance_budget(object()) == 6_000
    assert runbook_guidance_budget(_prefs(9_000)) == 9_000
    assert runbook_guidance_budget(_prefs(9_000).runbooks) == 9_000
    loose = Preferences()
    object.__setattr__(loose.runbooks, "investigator_guidance_max_chars", 50_000)  # bypass validation
    assert runbook_guidance_budget(loose) == 30_000


def test_a_settings_write_out_of_range_answers_422_and_in_range_is_saved() -> None:
    box: dict[str, Any] = {}
    with TestClient(make_app(box)) as client:
        for bad in (2_999, 30_001, 0, -1, "lots", 4_500.5, True, None):
            response = client.put("/api/settings", json={"runbooks": {"investigator_guidance_max_chars": bad}})
            assert response.status_code == 422, (bad, response.text)
            assert "runbooks.investigator_guidance_max_chars" in response.text
            assert "3,000 to 30,000" in response.text
        assert client.get("/api/settings").json()["prefs"]["runbooks"]["investigator_guidance_max_chars"] == 6_000
        for good in (3_000, 12_000, 30_000):
            response = client.put("/api/settings", json={"runbooks": {"investigator_guidance_max_chars": good}})
            assert response.status_code == 200, response.text
            assert response.json()["prefs"]["runbooks"]["investigator_guidance_max_chars"] == good
            assert box["state"].prefs.runbooks.investigator_guidance_max_chars == good
        # Another runbooks key written alone leaves the limit as it was (a deep merge).
        assert client.put("/api/settings", json={"runbooks": {"auto_attach": False}}).status_code == 200
        assert box["state"].prefs.runbooks.investigator_guidance_max_chars == 30_000


# --------------------------------------------------------------------------- #
# Every reader of the setting.
# --------------------------------------------------------------------------- #
def test_the_investigator_reads_the_setting_at_run_time() -> None:
    defn = _guidance_runbook(4_500)
    chars = RM.prompt_chars(defn, 1)
    assert 4_500 < chars < 6_000
    for budget, given in ((3_000, False), (4_500, False), (chars, True), (6_000, True), (30_000, True)):
        guidance = select_investigator_runbook(_cluster(), _prefs(budget), _catalog(defn))
        assert guidance.prompt_budget == budget
        assert guidance.selected is given, budget
        assert guidance.status == (GUIDANCE_MATCHED if given else GUIDANCE_OVER_BUDGET)
        assert guidance.selection_payload()["prompt_budget"] == budget
        assert guidance.selection_payload()["prompt_chars"] == chars
        if not given:
            assert guidance.text is None and guidance.audit_outcome == "partial"
            # The sentence names the limit in force, read at run time.
            assert guidance.reason == I.over_budget_sentence(budget)
            assert f"{budget:,} character limit set in Settings" in guidance.reason
        else:
            assert guidance.text == RM.render_runbook_prompt(defn, 1)


def test_no_sentence_names_a_limit_fixed_at_import() -> None:
    source = inspect.getsource(I)
    assert "MAX_RUNBOOK_PROMPT_CHARS:," not in source
    assert I.over_budget_sentence(12_000) != I.over_budget_sentence(6_000)


@pytest.mark.parametrize("budget", [3_000, 4_000, 6_000, 30_000])
def test_the_seeded_and_live_demo_investigator_agree_at_every_setting(budget: int) -> None:
    """The Demo pipeline's preferences copy the operator's ``runbooks`` block, so the
    seeded history (``demo_investigator_guidance``) and a live Demo investigation
    (``select_investigator_runbook``) read the same limit and give the same answer."""
    defn = _guidance_runbook(4_500)
    matchable = _catalog(defn)
    prefs = _prefs(budget)
    cluster = _cluster()
    case = Case(case_id="demo-guidance", cluster_signature=cluster.signature,
                entity=Entity(type=EntityType.IP, value="198.51.100.20"), rule_ids=[RULE],
                verdict="TRUE_POSITIVE", confidence=0.9, risk_score=50.0,
                source_surface=SourceSurface.AUTOMATED_SCAN)
    seeded = gen.demo_investigator_guidance(case, matchable, prefs=prefs)
    live = select_investigator_runbook(cluster, prefs, matchable)
    assert (seeded is not None) is live.selected is (RM.prompt_chars(defn, 1) <= budget)
    if seeded is not None:
        assert (seeded.id, seeded.version) == (live.runbook_id, live.version)


def test_the_demo_sandbox_preferences_carry_the_operator_setting() -> None:
    from app.engine.demo_runtime import DemoStack

    source = inspect.getsource(DemoStack._demo_prefs)
    # The sandbox copy overrides named blocks; ``runbooks`` is never one of them.
    assert '"runbooks"' not in source and "'runbooks'" not in source


def test_the_validation_response_reports_the_limit_in_force() -> None:
    box: dict[str, Any] = {}
    body = {"definition": _guidance_runbook(4_500).model_dump(mode="json")}
    with TestClient(make_app(box)) as client:
        checked = client.post("/api/runbooks/validate", json=body).json()
        assert checked["prompt_budget"] == 6_000 and checked["issues"] == []
        assert client.put("/api/settings", json={"runbooks": {"investigator_guidance_max_chars": 4_000}}).status_code == 200
        checked = client.post("/api/runbooks/validate", json=body).json()
        assert checked["prompt_budget"] == 4_000 and checked["prompt_chars"] > 4_000
        assert checked["issues"] == []  # a measure for the meter, never an issue


def test_the_migration_keeps_the_3000_floor_whatever_the_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    """The one-shot migration publishes without a person, so it publishes a converted
    runbook only when the investigator is given it at every setting: one over 3,000
    characters is a Draft with the problem, even with the setting at 30,000."""
    assert "prefs" not in inspect.signature(migration.convert_source).parameters
    defn = _guidance_runbook(4_500, runbook_id="migrated-long")
    monkeypatch.setattr(migration, "convert_procedure_document",
                        lambda *_a, **_k: migration.Conversion(definition=defn, notes=()))
    source = migration.SourceDocument(PLAYBOOKS_NS, "migrated-long", "---\nid: x\n---\n", 1)
    doc = migration.convert_source(source, migration.IdPlan(runbook_id="migrated-long"), now="2026-12-02T09:00:00Z")
    assert doc.state == "draft"
    notes = doc.runbook.versions[0].import_notes
    assert any("Problem to fix" in n and "the limit is 3,000" in n for n in notes), notes
    within = _guidance_runbook(2_000, runbook_id="migrated-short")
    monkeypatch.setattr(migration, "convert_procedure_document",
                        lambda *_a, **_k: migration.Conversion(definition=within, notes=()))
    ok = migration.convert_source(migration.SourceDocument(PLAYBOOKS_NS, "migrated-short", "x", 1),
                                  migration.IdPlan(runbook_id="migrated-short"), now="2026-12-02T09:00:00Z")
    assert ok.state == "published"


# --------------------------------------------------------------------------- #
# 2 and 3. The library serves the limit and flags what guides people only.
# --------------------------------------------------------------------------- #
def _create(client: TestClient, defn: RunbookDefinition) -> None:
    made = client.post("/api/runbooks", json={"definition": defn.model_dump(mode="json")})
    assert made.status_code == 201, made.text


def test_the_library_rows_and_detail_carry_the_limit_and_the_people_only_flag() -> None:
    box: dict[str, Any] = {}
    long = _guidance_runbook(7_000, runbook_id="long-seven")
    short = _guidance_runbook(1_000, runbook_id="short-one")
    with TestClient(make_app(box)) as client:
        _create(client, long)
        _create(client, short)
        publish(client, "long-seven")
        publish(client, "short-one")
        _create(client, _guidance_runbook(9_000, runbook_id="draft-only"))  # never Published

        library = client.get("/api/runbooks").json()
        assert library["prompt_budget"] == 6_000
        rows = {r["id"]: r for r in library["runbooks"]}
        assert rows["long-seven"]["prompt_chars"] == RM.prompt_chars(long, 1)
        assert rows["long-seven"]["over_guidance_budget"] is True
        assert rows["short-one"]["over_guidance_budget"] is False
        assert rows["draft-only"]["prompt_chars"] is None and rows["draft-only"]["over_guidance_budget"] is False
        builtin = rows["brute-force-password-spray"]
        assert builtin["prompt_chars"] == RM.builtin_runbook("brute-force-password-spray").prompt_chars
        assert builtin["over_guidance_budget"] is False
        assert library["over_guidance_budget"] == {"budget": 6_000, "count": 1, "runbook_ids": ["long-seven"]}

        detail = client.get("/api/runbooks/long-seven").json()
        assert detail["prompt_budget"] == 6_000 and detail["summary"]["over_guidance_budget"] is True
        assert detail["live"]["prompt_chars"] == RM.prompt_chars(long, 1)
        assert client.get("/api/runbooks/short-one").json()["summary"]["over_guidance_budget"] is False
        assert client.get("/api/runbooks/brute-force-password-spray").json()["prompt_budget"] == 6_000

        # Raising the limit clears the flag everywhere, at once.
        assert client.put("/api/settings", json={"runbooks": {"investigator_guidance_max_chars": 8_000}}).status_code == 200
        library = client.get("/api/runbooks").json()
        assert library["prompt_budget"] == 8_000
        assert {r["id"]: r for r in library["runbooks"]}["long-seven"]["over_guidance_budget"] is False
        assert library["over_guidance_budget"]["count"] == 0
        assert client.get("/api/runbooks/long-seven").json()["summary"]["over_guidance_budget"] is False


def test_the_settings_preview_counts_the_published_runbooks_over_an_entered_value() -> None:
    """``guidance_budget`` asks how many Published runbooks a value would leave to
    people only (the Settings field's count); the rows keep the limit in force."""
    box: dict[str, Any] = {}
    with TestClient(make_app(box)) as client:
        for rid, target in (("g-3500", 3_500), ("g-5000", 5_000), ("g-9000", 9_000)):
            _create(client, _guidance_runbook(target, runbook_id=rid))
            publish(client, rid)
        counts = {}
        for value in (3_000, 4_000, 6_000, 10_000, 30_000):
            body = client.get(f"/api/runbooks?guidance_budget={value}").json()
            counts[value] = body["over_guidance_budget"]["count"]
            assert body["over_guidance_budget"]["budget"] == value
            assert body["prompt_budget"] == 6_000
            flagged = {r["id"] for r in body["runbooks"] if r["over_guidance_budget"]}
            assert flagged == {"g-9000"}  # the rows: the limit in force
        assert counts == {3_000: 3, 4_000: 2, 6_000: 1, 10_000: 0, 30_000: 0}
        ids = client.get("/api/runbooks?guidance_budget=4000").json()["over_guidance_budget"]["runbook_ids"]
        assert ids == ["g-5000", "g-9000"]
        for bad in (2_999, 30_001, "x"):
            assert client.get(f"/api/runbooks?guidance_budget={bad}").status_code == 422


def test_a_built_in_replaced_by_its_published_copy_is_counted_once() -> None:
    item = RM.builtin_runbook("brute-force-password-spray")
    snap = catalog.CatalogSnapshot(rows=[], builtins=(item,), replaced_by={})
    assert catalog.guidance_over_budget(snap, {}, item.prompt_chars - 1).runbook_ids == [item.id]
    assert catalog.guidance_over_budget(snap, {}, item.prompt_chars).count == 0
    replaced = catalog.CatalogSnapshot(rows=[], builtins=(item,), replaced_by={item.id: "copy"})
    assert catalog.guidance_over_budget(replaced, {}, 3_000).count == 0


# --------------------------------------------------------------------------- #
# 4. Token safety of a typical investigation.
# --------------------------------------------------------------------------- #
class _Rows(Tool):
    """A read-only log search answering a typical page of rows (ten events)."""

    name = "es_query"
    description = "Search the logs (read-only)."

    async def run(self, **kwargs: Any) -> ToolResult:
        rows = [{"@timestamp": f"2026-12-02T09:{i:02d}:00Z", "source.ip": "198.51.100.20",
                 "user.name": f"user{i}", "event.action": "logon-failed", "host.name": f"web-{i}",
                 "rule.name": RULE, "message": "Failed password for invalid user from 198.51.100.20 port 22"}
                for i in range(10)]
        return ToolResult(ok=True, summary="10 events", data={"rows": rows}, query="source.ip:198.51.100.20")


class _Audit:
    """Collects the audit rows an investigation records."""

    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []

    async def record(self, **row: Any) -> None:
        self.rows.append(row)


def _tool_call(i: int) -> str:
    return json.dumps({"action": "tool", "tool": "es_query", "input": {"query": f"step {i}"}})


def _final() -> str:
    return json.dumps({"action": "final", "reasoning": "scripted", "verdict": {
        "verdict": "NEEDS_HUMAN", "confidence": 0.5, "evidence": [], "mitre": [],
        "recommended_action": "review", "reproduce_query": ""}})


def _rag_chunks() -> list[RagChunk]:
    text = ("Brute force guidance: compare failures with the baseline, check the accounts tried, "
            "check for a success after the failures and the reputation of the source. ") * 4
    return [RagChunk(text=text, source="runbook" if i % 2 else "mitre", score=0.5) for i in range(20)]


class _Run:
    """What one scripted investigation did: the model steps it made, whether it
    reached the model's own verdict, the reasoning on its verdict row and its tokens."""

    def __init__(self, steps: int, concluded: bool, reasoning: str, tokens: int) -> None:
        self.steps, self.concluded, self.reasoning, self.tokens = steps, concluded, reasoning, tokens

    @property
    def capped(self) -> bool:
        return "[capped] max_tokens" in self.reasoning


async def _investigate(app_state, mock_provider, guidance_chars: int, *, tool_calls: int,
                       max_tokens: int | None = None) -> _Run:
    """A scripted ReAct investigation: ``tool_calls`` log searches (each a page of ten
    rows) and a final answer, over a 12-event cluster, 20 knowledge chunks and a matched
    runbook whose investigator guidance is exactly ``guidance_chars`` long, under the
    case token cap (``caps.max_tokens``, the default 20,000 unless given)."""
    mock_provider.scripts.clear()
    text = _guidance_text(guidance_chars)
    assert len(text) == guidance_chars
    runbook = RunbookGuidance(status=GUIDANCE_MATCHED, runbook_id="long-guidance", version=1,
                              title="Long guidance", origin="operator", text=text,
                              prompt_chars=len(text), prompt_budget=guidance_chars)
    for i in range(tool_calls):
        mock_provider.push("investigator", _tool_call(i))
    mock_provider.push("investigator", _final())
    audit = _Audit()
    investigator = Investigator(app_state.gateway, ToolRegistry([_Rows()]), audit,  # type: ignore[arg-type]
                                Formatter(app_state.gateway, audit))  # type: ignore[arg-type]
    prefs = app_state.prefs
    if max_tokens is not None:
        prefs = prefs.model_copy(update={"caps": prefs.caps.model_copy(update={"max_tokens": max_tokens})})
    budget = CaseBudget(prefs.caps)
    steps = len(mock_provider.scripts["investigator"])
    verdict, _cost = await investigator.investigate(
        _cluster(12), None, _rag_chunks(), prefs, budget, surface="background", case_id="case-tokens",
        runbook=runbook,
    )
    assert verdict is not None
    steps -= len(mock_provider.scripts.get("investigator") or [])
    rows = [r for r in audit.rows if r.get("action_type") == ActionType.VERDICT]
    assert len(rows) == 1
    reasoning = str((rows[0].get("tool_input") or {}).get("reasoning") or "")
    return _Run(steps, rows[0].get("outcome") == "success", reasoning, budget.tokens)


async def test_a_four_step_investigation_at_the_default_limit_concludes_under_the_token_cap(
    app_state, mock_provider,
) -> None:
    """A 6,000-character runbook, a 12-event cluster, 20 knowledge chunks, three log
    searches and a final answer: every step is made and the model's verdict stands; the
    default per-case token cap never stops the run."""
    assert app_state.prefs.caps.max_tokens == 20_000
    run = await _investigate(app_state, mock_provider, C.RUNBOOK_GUIDANCE_CHARS_DEFAULT, tool_calls=3)
    assert run.steps == 4 and run.concluded and not run.capped, run.reasoning


@pytest.mark.parametrize("tool_calls", [2, 3, 4])
async def test_the_default_limit_stops_no_investigation_the_old_budget_completed(
    app_state, mock_provider, tool_calls: int,
) -> None:
    """Three to five model steps: at the default 6,000 characters a run makes exactly
    the steps it made at the 3,000 that held through 0.2.0. (Five steps over 20
    knowledge chunks reach the 20,000-token cap at 3,000 already: the cap, not the
    runbook, stops them, and the case goes to a person either way.)"""
    old = await _investigate(app_state, mock_provider, C.RUNBOOK_GUIDANCE_CHARS_MIN, tool_calls=tool_calls)
    new = await _investigate(app_state, mock_provider, C.RUNBOOK_GUIDANCE_CHARS_DEFAULT, tool_calls=tool_calls)
    assert (new.steps, new.concluded, new.capped) == (old.steps, old.concluded, old.capped)
    # Each 1,000 characters of guidance costs about 250 tokens on every model step.
    extra = (C.RUNBOOK_GUIDANCE_CHARS_DEFAULT - C.RUNBOOK_GUIDANCE_CHARS_MIN) // 4
    assert new.tokens - old.tokens == pytest.approx(new.steps * extra, rel=0.05)


async def test_at_the_maximum_limit_an_investigation_needs_a_higher_token_cap(
    app_state, mock_provider,
) -> None:
    """The trade-off the setting documents: at 30,000 characters (about 7,500 tokens on
    every step) a four-step run passes the default 20,000-token case cap after its
    second step and stops (the case goes to a person). With ``caps.max_tokens`` raised
    to 80,000 the same run, and a five-step one, conclude."""
    run = await _investigate(app_state, mock_provider, 30_000, tool_calls=3)
    assert run.capped and not run.concluded and run.steps == 2
    for tool_calls in (3, 4):
        run = await _investigate(app_state, mock_provider, 30_000, tool_calls=tool_calls, max_tokens=80_000)
        assert run.concluded and not run.capped and run.steps == tool_calls + 1, run.reasoning
        assert run.tokens < 80_000


# --------------------------------------------------------------------------- #
# 5. The progress read loads small summaries, never the run documents.
# --------------------------------------------------------------------------- #
class _CountingKV:
    """A KV store that counts the bytes each read returns."""

    def __init__(self, inner: Any) -> None:
        self.inner = inner
        self.read_bytes = 0
        self.reads: list[str] = []

    async def get_strict(self, namespace: str, key: str) -> Any:
        doc = await self.inner.get_strict(namespace, key)
        self.reads.append(key)
        self.read_bytes += len(json.dumps(doc)) if doc is not None else 0
        return doc

    def __getattr__(self, name: str) -> Any:
        return getattr(self.inner, name)


def _run(case_id: str, steps: int = 3, note_chars: int = 0) -> RunbookRun:
    defn = RunbookDefinition(id="progress-rb", title="Progress", summary="Steps.", phases=["triage"],
                             steps=[RunbookStep(id=f"s{i}", phase="triage", kind="check", title="Real?")
                                    for i in range(steps)])
    run = RunbookRun(run_id=f"run-{case_id}", case_id=case_id, runbook_id="progress-rb", version=1,
                     title="Progress", snapshot=defn, attached_by="rule")
    run.steps["s0"] = StepState(status="done", note="n" * note_chars)
    return run


async def test_every_run_write_leaves_a_summary_the_progress_read_serves() -> None:
    kv = EsKVStore(InMemoryESClient())
    store = R.RunbookRunStore(kv)
    await store.mutate("case-a", lambda current: ([_run("case-a")], None))
    summary = R.decode_progress(await kv.get(RUNBOOK_RUNS_NS, R.progress_key("case-a")))
    assert summary is not None and not summary.pending and summary.doc_rev == 1
    assert summary.progress is not None and (summary.progress.done, summary.progress.total) == (1, 3)
    assert await store.read_progress("case-a") == summary.progress
    # A second write moves the summary with the document.
    def finish(current):
        run = current[0].model_copy(deep=True)
        run.steps["s1"] = StepState(status="done")
        return [run], None
    await store.mutate("case-a", finish)
    assert (await store.read_progress("case-a")).done == 2
    assert R.decode_progress(await kv.get(RUNBOOK_RUNS_NS, R.progress_key("case-a"))).doc_rev == 2
    # Deleting the case's runs clears the progress.
    assert await store.delete_case("case-a")
    assert await store.read_progress("case-a") is None
    # A case with no runs has no progress, and no summary is written for it.
    assert await store.read_progress("case-none") is None
    assert await kv.get(RUNBOOK_RUNS_NS, R.progress_key("case-none")) is None


async def test_a_case_written_before_the_summary_existed_is_read_once_then_summarised() -> None:
    kv = EsKVStore(InMemoryESClient())
    store = R.RunbookRunStore(kv)
    await store.mutate("case-old", lambda current: ([_run("case-old")], None))
    await kv.delete_strict(RUNBOOK_RUNS_NS, R.progress_key("case-old"))  # as an earlier release left it
    counting = _CountingKV(kv)
    reader = R.RunbookRunStore(counting)
    first = await reader.read_progress("case-old")
    assert first is not None and first.done == 1
    assert R.case_key("case-old") in counting.reads
    counting.reads.clear()
    assert await reader.read_progress("case-old") == first
    assert counting.reads == [R.progress_key("case-old")]  # the summary alone


async def test_a_pending_summary_falls_back_to_the_case_document() -> None:
    """A write that stopped between its summary and its document leaves a pending
    summary: the read takes the document's truth and writes the summary again."""
    kv = EsKVStore(InMemoryESClient())
    store = R.RunbookRunStore(kv)
    await store.mutate("case-p", lambda current: ([_run("case-p")], None))
    stale = _run("case-p", steps=5)
    await kv.put(RUNBOOK_RUNS_NS, R.progress_key("case-p"),
                 R.encode_progress("case-p", 2, R._progress_of([stale]), pending=True))
    progress = await store.read_progress("case-p")
    assert (progress.done, progress.total) == (1, 3)  # the document, not the pending guess
    again = R.decode_progress(await kv.get(RUNBOOK_RUNS_NS, R.progress_key("case-p")))
    assert again is not None and not again.pending and again.doc_rev == 1


async def test_the_progress_route_reads_a_bounded_number_of_bytes(monkeypatch: pytest.MonkeyPatch) -> None:
    """100 cases whose run documents are each several MiB: the queue's progress read
    loads the 100 summaries (a few hundred bytes each), never a run document."""
    kv = EsKVStore(InMemoryESClient())
    store = R.RunbookRunStore(kv)
    for i in range(100):
        await store.mutate(f"case-{i}", lambda current, i=i: ([_run(f"case-{i}", note_chars=40_000)], None))
    big = await kv.get(RUNBOOK_RUNS_NS, R.case_key("case-0"))
    assert len(json.dumps(big)) > 40_000
    counting = _CountingKV(kv)
    reader = R.RunbookRunStore(counting)
    for i in range(100):
        assert (await reader.read_progress(f"case-{i}")).done == 1
    assert counting.reads == [R.progress_key(f"case-{i}") for i in range(100)]
    assert counting.read_bytes < 100 * 1_000, counting.read_bytes


def test_the_progress_route_reads_summaries() -> None:
    from app.api import routes_case_runbooks as routes

    source = inspect.getsource(routes)
    block = source[source.index('"/runbooks/progress"'):]
    block = block[: block.index("@router", 10)]
    assert "read_progress(" in block and ".get(case_id)" not in block


# --------------------------------------------------------------------------- #
# 6. The knowledge projection of a runbook stays bounded.
# --------------------------------------------------------------------------- #
def _projected() -> RunbookDefinition:
    """Far more text than the projection's chunks hold, within the Markdown limit: 60
    Triage steps (each with a 300-character focus line) and ten steps in each later
    phase with focus, escalate and benign lines at their 3,000-character maximum, the
    summary and use when at theirs and 500 techniques."""
    phases = ["triage", "investigate", "contain", "eradicate", "recover", "close"]
    line = ("look " * 600).strip()
    steps = [RunbookStep(id=f"triage-{i}", phase="triage", kind="check", title=f"Is triage step {i} done?",
                         focus=line[:299]) for i in range(60)]
    steps += [RunbookStep(id=f"{p}-{i}", phase=p, kind="check", title=f"Is {p} step {i} done?",
                          focus=line, escalate_if=line, benign_if=line)
              for p in phases[1:] for i in range(10)]
    defn = RunbookDefinition(id="projected", title="Projected", summary=("sum " * 700).strip(),
                             use_when=("use " * 1_250).strip(), mitre=[f"T{1000 + i}" for i in range(500)],
                             phases=phases, steps=steps)
    assert RM.validate_runbook(defn) == []
    return RM.normalise_definition(defn)


def _entry(defn: RunbookDefinition) -> Any:
    from app.tools.rag import PublishedRunbookVersion

    return PublishedRunbookVersion(runbook_id=defn.id, version=1, definition=defn, origin="operator",
                                   content_hash=RM.content_hash(defn))


def test_a_maximal_runbook_projects_at_most_24_bounded_chunks() -> None:
    from app.tools import rag

    items = rag.runbook_corpus_items([_entry(_projected())], generation="g1")
    assert len(items) == rag._RUNBOOK_MAX_CHUNKS == 24
    for item in items:
        assert len(item["text"]) < 7_000, len(item["text"])
        assert len(item["embedding_text"]) < 4_000, len(item["embedding_text"])
        assert "and 476 more" in item["text"]  # 24 techniques shown, the rest counted
    # Each phase is at most four parts, and the parts of a phase share one embedding text.
    texts = [item["embedding_text"] for item in items]
    assert len(set(texts)) == 6
    assert all(texts.count(t) == 4 for t in set(texts))
    assert "and 20 more steps" in texts[0]


async def test_the_projection_embeds_each_distinct_text_once_in_one_gateway_call() -> None:
    from app.llm.gateway import LLMGateway
    from app.llm.providers import MockProvider
    from app.stores.usage import UsageStore
    from app.tools.rag import RagService, runbook_corpus_items

    mock = MockProvider()
    gateway = LLMGateway(C.Secrets(_env_file=None), UsageStore(InMemoryESClient()),
                         provider_overrides={"openai": mock, "mock": mock})
    service = RagService(gateway, Preferences())
    calls: list[list[str]] = []
    real = gateway.embed_with_provenance

    async def spy(texts, *args, **kwargs):
        calls.append(list(texts))
        return await real(texts, *args, **kwargs)

    gateway.embed_with_provenance = spy  # type: ignore[method-assign]
    items = runbook_corpus_items([_entry(_projected())], generation="g1")
    chunks = await service._embed_items(items)
    assert len(calls) == 1  # one gateway call (#6), every ledger row through it
    assert len(calls[0]) == 6 and len(set(calls[0])) == 6  # one text a phase, never repeated
    assert len(chunks) == len(items) == 24
    by_text: dict[str, Any] = {}
    for item, chunk in zip(items, chunks):
        # Every item carries the vector of its own text.
        vector = by_text.setdefault(item["embedding_text"], chunk.embedding)
        assert chunk.embedding == vector and chunk.text == item["text"]

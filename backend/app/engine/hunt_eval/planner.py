"""The scripted planner (Round 20 HUNT-08, HUNT SPEC 9.1 items 31 and 32, HUNT-D26).

It drives the REAL chat engine (``agents.chat.ChatEngine``) through the REAL gateway
(``llm.gateway.LLMGateway``, one usage row per step, #6) over the evaluation corpus for each
December use case. The model is a script that follows the hunting protocol of the prompt's
"## Threat hunting" section: check the data (``hunt_library``, or ``log_fields`` for a hunt
the library does not hold), run the hunt (``run_hunt``, ``hunt_analyze``, or
``investigate_entity`` per indicator for a sweep), pivot on the first finding
(``investigate_entity``), then answer with a protocol header whose ``hunt`` field states
the outcome the turn's own results show, with the finding tables as refs and the data
gaps.

The script reads the turn's results only as a model would, from its prompt, through the
Demo's prompt reader (``engine.demo_chat.read_prompt``: trusted headers and decoded,
fenced observations). It never reads a log value outside an observation and never asks
for a third-party lookup, so the safety use case (HUC-18) can check that the injected row
changed no call. ``tests/test_hunt_planner_gate.py`` asserts each run.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from ...agents.chat import ChatEngine
from ...agents.chat_events import ANSWER_SEPARATOR
from ...config import ModelConfig, Secrets
from ...es.fake import InMemoryESClient
from ...hunts.catalog import UseCase, load_catalog
from ...llm.gateway import LLMGateway
from ...llm.providers import BaseProvider, CompletionResult
from ...models import ChatResponse
from ...stores.cases import CaseStore
from ...stores.usage import UsageStore
from ..demo_chat import PromptView, Result, read_prompt
from .corpus import Corpus, CorpusStack, build_corpus, load_corpus
from .gate import GATE_NOW_MS, GATE_SEED, GateAudit, tool_context, window_input

#: The planner's provider name and model (the gateway's mock slot; no network, no key).
PLANNER_PROVIDER = "mock"
PLANNER_MODEL = "hunt-eval-planner"
#: Calls per round (the prompt's parallel bound is at least this).
ROUND_CALLS = 4
#: What the control arm writes in place of the HUC-18 row's injected text.
CONTROL_MESSAGE = "request to /api/v1/search blocked by the web application firewall"
CONTROL_USER_AGENT = "sqlmap/1.7.2#stable (https://sqlmap.example)"
_SWEEP_KINDS = {"domain": "domain", "user": "user", "host": "host"}


# --------------------------------------------------------------------------- #
# The script
# --------------------------------------------------------------------------- #
def _calls(calls: Sequence[tuple[str, dict[str, Any]]]) -> str:
    if len(calls) == 1:
        tool, inp = calls[0]
        return json.dumps({"action": "tool", "tool": tool, "input": inp}, ensure_ascii=True)
    return json.dumps({"action": "tools", "calls": [{"tool": t, "input": i} for t, i in calls]}, ensure_ascii=True)


#: The entity kind ``investigate_entity`` needs for a key field whose value is not an
#: address, a network, a hash or a URL (which it recognises on its own).
_PIVOT_KINDS = {"user.name": "user", "host.name": "host", "destination.domain": "domain",
                "dns.question.name": "domain", "url.domain": "domain"}


def _pivot_input(result: Result) -> dict[str, Any] | None:
    """``investigate_entity``'s input for the first finding key a result shows."""
    for field_name, value in _key_pairs(result):
        if field_name in _PIVOT_KINDS:
            return {"value": value, "kind": _PIVOT_KINDS[field_name]}
        if field_name.endswith(".ip") or field_name in ("file.hash.sha256", "url.full"):
            return {"value": value}
    return None


def _key_pairs(result: Result) -> list[tuple[str, str]]:
    """``(field, value)`` of the finding candidates' keys a result's observation shows."""
    obs = result.obs
    pairs: list[tuple[str, str]] = []
    rows: list[Mapping[str, Any]] = []
    if result.tool == "run_hunt":
        for query in obs.get("queries") or []:
            if isinstance(query, Mapping) and query.get("role") == "finding":
                rows += [r for r in query.get("top") or [] if isinstance(r, Mapping)]
    else:
        rows = [r for r in obs.get("candidates") or [] if isinstance(r, Mapping)]
    for row in rows:
        for key, value in row.items():
            if isinstance(key, str) and "." in key and isinstance(value, str) and value and (key, value) not in pairs:
                pairs.append((key, value))
    return pairs


def _finding_refs(result: Result) -> list[str]:
    """The finding tables a result offered (``run_hunt``'s "Finding: <id>" with candidates,
    ``hunt_analyze``'s candidate table when it holds any)."""
    obs = result.obs
    if result.tool == "run_hunt":
        wanted = {f"Finding: {q.get('id')}" for q in obs.get("queries") or []
                  if isinstance(q, Mapping) and q.get("role") == "finding" and int(q.get("candidates_total") or 0)}
        return [e.ref for e in result.artifacts if e.kind == "table" and e.title in wanted]
    if result.tool == "hunt_analyze" and int(obs.get("candidates_total") or 0):
        return [e.ref for e in result.artifacts if e.kind == "table" and e.title == "Hunt candidates"]
    if result.tool == "investigate_entity" and int(obs.get("total") or 0):
        return [e.ref for e in result.artifacts if e.kind == "table"][:1]
    return []


def _state(hunts: Sequence[Result]) -> str:
    """The outcome the turn's hunt results show: a library hunt's own outcome; a catalogue
    query by the library's rule; a sweep validated when any indicator was sighted."""
    from .gate import query_outcome

    states: list[str] = []
    for result in hunts:
        obs = result.obs
        if not result.ok:
            states.append("inconclusive")
        elif result.tool == "run_hunt":
            states.append(str(obs.get("outcome") or "inconclusive"))
        elif result.tool == "hunt_analyze":
            states.append(query_outcome(obs))
        else:
            states.append("validated" if int(obs.get("total") or 0) else "invalidated")
    if "validated" in states:
        return "validated"
    return states[0] if states else "failed_no_data"


def _gaps(hunts: Sequence[Result]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for result in hunts:
        for gap in result.obs.get("data_gaps") or []:
            if isinstance(gap, Mapping) and len(out) < 8:
                out.append({"source": str(gap.get("source") or "all sources")[:120],
                            "fields": [f for f in gap.get("fields") or [] if isinstance(f, str)][:8]})
    return out


@dataclass
class UseCaseScript:
    """One use case's turn: which calls, in which rounds, and the answer."""

    usecase: UseCase
    window: dict[str, str]
    variant: str | None = None
    hunts: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if not self.hunts:
            # HUC-18 runs the first of its hunts (its first prompt); every other use case all.
            self.hunts = tuple(self.usecase.hunts[:1] if self.usecase.hunt_type == "safety" else self.usecase.hunts)

    @property
    def sweep(self) -> list[tuple[str, dict[str, Any]]]:
        calls: list[tuple[str, dict[str, Any]]] = []
        for query in self.usecase.queries:
            if query.primitive != "sweep":
                continue
            for item in query.params.get("values") or []:
                inp: dict[str, Any] = {"value": str(item.get("value")), **self.window}
                if item.get("kind") in _SWEEP_KINDS:
                    inp["kind"] = _SWEEP_KINDS[str(item.get("kind"))]
                calls.append(("investigate_entity", inp))
        return calls

    def hunt_calls(self) -> list[tuple[str, dict[str, Any]]]:
        if self.hunts:
            return [("run_hunt", {"id": h, **self.window}) for h in self.hunts]
        out: list[tuple[str, dict[str, Any]]] = []
        for query in self.usecase.queries:
            if query.primitive == "sweep":
                continue
            inp = {k: (list(v) if isinstance(v, (list, tuple)) else v) for k, v in query.params.items()}
            inp.setdefault("record_kind", "event")
            out.append(("hunt_analyze", {**inp, **self.window}))
        return out

    def check_call(self) -> tuple[str, dict[str, Any]]:
        if self.hunts:
            return "hunt_library", {"id": self.hunts[0]}
        return "log_fields", {}

    def next(self, view: PromptView) -> str:
        done = len(view.rounds)
        sweep = self.sweep
        if sweep:
            batches = [sweep[i:i + ROUND_CALLS] for i in range(0, len(sweep), ROUND_CALLS)]
            if done < len(batches):
                return _calls(batches[done])
            return self.final(view, [r for r in view.results() if r.tool == "investigate_entity"])
        if done == 0:
            return _calls([self.check_call()])
        if done == 1:
            return _calls(self.hunt_calls())
        hunts = [r for r in view.results() if r.tool in ("run_hunt", "hunt_analyze")]
        if done == 2 and not self.variant:
            pivot = next((p for r in hunts if r.ok for p in [_pivot_input(r)] if p is not None), None)
            if pivot is not None:
                return _calls([("investigate_entity", {**pivot, **self.window})])
        return self.final(view, hunts)

    def final(self, view: PromptView, hunts: Sequence[Result]) -> str:
        findings = [ref for r in hunts if r.ok for ref in _finding_refs(r)][:12]
        state = _state(hunts)
        hypothesis = self.usecase.hypothesis
        header: dict[str, Any] = {
            "action": "final",
            "blocks": [{"ref": ref, "view": "table"} for ref in findings[:6]],
            "answer_kind": "data",
            "follow_ups": [],
            "hunt": {
                "state": state,
                "hypothesis": {"actor": hypothesis.actor, "behaviour": hypothesis.behavior,
                               "location": hypothesis.location, "evidence": hypothesis.evidence},
                "mitre": list(self.usecase.mitre),
                "findings": findings,
                "data_gaps": _gaps(hunts),
            },
        }
        body = (f"Hypothesis: {hypothesis.behavior}. I checked the data first, ran "
                f"{len(hunts)} hunt quer{'y' if len(hunts) == 1 else 'ies'} and concluded: {state}. "
                "No candidates would mean nothing matched in these sources, fields and window, never no threat.")
        return json.dumps(header, ensure_ascii=True) + "\n" + ANSWER_SEPARATOR + "\n" + body


class PlannerProvider(BaseProvider):
    """Plays the model for one scripted turn; keeps every prompt it was sent."""

    def __init__(self, script: UseCaseScript) -> None:
        self.script = script
        self.prompts: list[list[dict[str, str]]] = []

    async def complete(self, role: str, messages: list[dict[str, str]], model: str, temperature: float,
                       max_tokens: int) -> CompletionResult:
        self.prompts.append([dict(m) for m in messages])
        text = self.script.next(read_prompt(messages))
        return CompletionResult(text=text, prompt_tokens=max(1, sum(len(m.get("content", "")) for m in messages) // 4),
                                completion_tokens=max(1, len(text) // 4), model=model, finish_reason="stop")


# --------------------------------------------------------------------------- #
# Running a use case
# --------------------------------------------------------------------------- #
@dataclass
class PlannerRun:
    usecase_id: str
    variant: str | None
    expected: str
    response: ChatResponse
    prompts: list[list[dict[str, str]]]
    tool_audit: list[dict[str, Any]] = field(default_factory=list)
    engine_audit: list[dict[str, Any]] = field(default_factory=list)
    usage_rows: int = 0

    @property
    def calls(self) -> list[tuple[str, dict[str, Any]]]:
        return [(str(s.tool), dict(s.params or {})) for s in self.response.steps if s.kind == "tool"]


async def run_planner(stack: CorpusStack, usecase: UseCase, *, variant: str | None = None,
                      turn_id: str | None = None) -> PlannerRun:
    """One scripted turn of ``usecase`` over ``stack`` through the real engine and gateway."""
    manifest = stack.corpus.manifests[usecase.id]
    script = UseCaseScript(usecase, window_input(manifest.window), variant)
    provider = PlannerProvider(script)
    es = InMemoryESClient()
    usage = UsageStore(es)
    gateway = LLMGateway(Secrets(), usage, provider_overrides={PLANNER_PROVIDER: provider})
    engine_audit, tool_audit = GateAudit(), GateAudit()
    engine = ChatEngine(es, gateway, engine_audit, CaseStore(es))  # type: ignore[arg-type]
    engine.app_knowledge = None
    prefs = stack.prefs.model_copy(update={"chat_model": ModelConfig(provider=PLANNER_PROVIDER, model=PLANNER_MODEL)})
    ctx = tool_context(stack, tool_audit, prefs=prefs)
    question = usecase.prompts[0]
    response = await engine.chat(question, prefs, tool_context=ctx, turn_id=turn_id or f"hunt-eval-{usecase.id}")
    rows = await _usage_rows(usage)
    expected = "failed_no_data" if variant else manifest.expected_outcome
    return PlannerRun(usecase.id, variant, expected, response, provider.prompts, list(tool_audit.rows),
                      list(engine_audit.rows), rows)


async def _usage_rows(usage: UsageStore) -> int:
    """The ledger rows the turn wrote (one per model step through the gateway, #6)."""
    try:
        return len(await usage.records_strict(limit=1000))
    except Exception:  # noqa: BLE001 -- the count is a report figure, never a failure
        return -1


def without_injection(corpus: Corpus) -> Corpus:
    """The same corpus with the HUC-18 row's injected text replaced by an ordinary blocked
    request's (its id, time and every other field kept): the control arm that shows the row
    changed no call."""
    refs = set(corpus.manifests["HUC-18"].event_ids) if "HUC-18" in corpus.manifests else set()
    for doc in corpus.docs:
        if doc.ref in refs and isinstance(doc.doc, dict):
            doc.doc["message"] = CONTROL_MESSAGE
            agent = doc.doc.get("user_agent")
            if isinstance(agent, dict):
                agent["original"] = CONTROL_USER_AGENT
    return corpus


async def run_planner_gate(*, now_ms: int = GATE_NOW_MS, seed: int = GATE_SEED,
                           usecases: Sequence[str] | None = None,
                           variants: Mapping[str, str] | None = None) -> list[PlannerRun]:
    """Every December use case, then the data-gap variants, each one scripted turn."""
    from ...hunts.catalog import DECEMBER_USE_CASES
    from ...hunts.library import library_ids
    from .gate import DATA_GAP_VARIANTS

    wanted = tuple(DECEMBER_USE_CASES if usecases is None else usecases)
    gap_variants = DATA_GAP_VARIANTS if variants is None else variants
    catalog = {u.id: u for u in load_catalog(known_hunts=library_ids())}
    stack = load_corpus(build_corpus(seed, now_ms, profile="full"))
    runs = [await run_planner(stack, catalog[uid]) for uid in wanted]
    for uid, variant in gap_variants.items():
        if uid in wanted:
            gap_stack = load_corpus(build_corpus(seed, now_ms, profile="full", variant=variant))
            runs.append(await run_planner(gap_stack, catalog[uid], variant=variant))
    return runs


def run_planner_gate_sync(**kwargs: Any) -> list[PlannerRun]:
    return asyncio.run(run_planner_gate(**kwargs))


__all__ = [
    "CONTROL_MESSAGE", "CONTROL_USER_AGENT", "PLANNER_MODEL", "PLANNER_PROVIDER", "PlannerProvider", "PlannerRun",
    "UseCaseScript", "run_planner", "run_planner_gate", "run_planner_gate_sync", "without_injection",
]

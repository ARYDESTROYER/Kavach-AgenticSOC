"""The worst-case planner behind the v2 token default (Round 20, LOGS-D17, SPEC 5.11 and 9.1 E5).

Not a test module (no ``test_`` prefix): ``scripts/measure_investigator_tokens.py`` prints its
figures and ``tests/test_investigator_logs_tokens.py`` asserts the shipped default against it.

Each variant runs one v2 investigation through the real pipeline, prompts, adapter and digest rule
on an offline stack: a cluster of twelve large member events, one to seven Elasticsearch sources
holding large rows (``fixtures/investigator_logs/token_worst_case/rows.json``), the opening read,
then every remaining tool call of ``max_tool_calls`` on the heaviest tools (each observation at its
6,000 character bound), then a long final answer. The model is scripted; its token counts are the
offline suite's chars/4 (``MockProvider``), summed over the investigator's calls exactly as
``budget.add_tokens`` counts them. ``max_tokens`` is lifted for the measurement, so no run is cut
short and the digest rule's "60% of the tokens left" clause never fires early: the figures are an
upper bound of the worst case.
"""

from __future__ import annotations

import json
import math
import random
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Any

from app.config import Secrets
from app.constants import EntityType, SourceSurface
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider, _estimate_tokens
from app.models import Cluster, Entity, RawEvent
from app.state import AppState
from app.utils import now_utc, to_millis

FIXTURE = Path(__file__).parent / "fixtures" / "investigator_logs" / "token_worst_case" / "rows.json"
IP = "203.0.113.200"
#: The planner's reasoning text per step and in the final answer: long, as a careful model writes.
STEP_REASONING = ("Checking the address against every source in the case window to see which hosts and "
                  "accounts it reached, whether the failures continue past the cluster, and what ran. ") * 3
FINAL_REASONING = ("Summary: repeated authentication failures from one address across several hosts.\\n"
                   + "".join(f"{n}. Indicator {n}: the reads show the address in role {n} on host web0{n}, "
                             f"with the same user agent and command line pattern.\\n" for n in range(1, 9))
                   + "Recommendation: block the address and review the service accounts.") * 2


def rows() -> list[dict[str, Any]]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


@dataclass(frozen=True)
class Variant:
    seed: int
    sources: int


def variants(count: int = 20) -> list[Variant]:
    """Seeded variants: one to seven sources, each tool sequence shuffled by its seed."""
    return [Variant(seed=n, sources=(1, 2, 4, 7)[n % 4]) for n in range(count)]


def _stamped(doc: dict[str, Any], minutes_ago: float) -> dict[str, Any]:
    out = json.loads(json.dumps(doc))
    out["@timestamp"] = (now_utc() - timedelta(minutes=minutes_ago)).isoformat()
    out["source"] = {"ip": IP}
    out["related"] = {"ip": [IP]}
    return out


def _cluster(docs: list[dict[str, Any]], source_id: str, signature: str) -> Cluster:
    members = []
    for n in range(12):
        source = _stamped(docs[n], 3 + n)
        members.append(RawEvent(
            id=f"{source_id}-m{n}", index=f"{source_id}-logs", source=source,
            timestamp_millis=to_millis(now_utc()) - (3 + n) * 60_000, ip=IP, user=source["user"]["name"],
            host=source["host"]["name"], rule=source["rule"]["name"], rule_name=source["rule"]["name"],
            severity=float(source["event"]["severity"]), source_id=source_id,
        ))
    stamps = [m.timestamp_millis for m in members]
    return Cluster(signature=signature, entity=Entity(type=EntityType.IP, value=IP), group_by=EntityType.IP,
                   rule_values=sorted({m.rule for m in members if m.rule}), member_event_ids=[m.id for m in members],
                   member_events=members, first_seen_millis=min(stamps), last_seen_millis=max(stamps),
                   count=len(members), source_id=source_id, source_ids=[source_id])


def _tool_plan(variant: Variant, source_ids: list[str], steps: int) -> list[dict[str, Any]]:
    """``steps`` heavy tool calls (the opening read already took one call)."""
    heavy = []
    for sid in source_ids:
        heavy.append({"tool": "search_logs", "input": {"entity": IP, "size": 50, "source_id": sid}})
        heavy.append({"tool": "search_logs", "input": {"entity": IP, "size": 50, "source_id": sid, "widen": "7d",
                                                       "widen_reason": "need_baseline", "widen_note": "baseline"}})
        heavy.append({"tool": "search_logs", "input": {"contains": "authentication", "size": 50, "source_id": sid}})
        heavy.append({"tool": "investigate_entity", "input": {"value": IP, "kind": "ip", "source_id": sid,
                                                              "top_n": 10}})
    heavy.append({"tool": "surrounding_events", "input": {"ref": "R1.1", "minutes": 30}})
    random.Random(variant.seed).shuffle(heavy)
    plan = []
    while len(plan) < steps:
        plan.extend(heavy)
    return plan[:steps]


class WorstCasePlanner(MockProvider):
    """Plays the model: the router forwards, the investigator calls the planned tools and then
    answers at length, the formatter echoes the draft. Records the investigator's token counts."""

    def __init__(self) -> None:
        super().__init__()
        self.plan: list[dict[str, Any]] = []
        self.tokens = 0
        self.calls_made = 0

    def start(self, plan: list[dict[str, Any]]) -> None:
        self.plan, self.tokens, self.calls_made = list(plan), 0, 0

    async def complete(self, role, messages, model, temperature, max_tokens):  # type: ignore[override]
        if role == "router":
            text = json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "worst case"})
        elif role == "investigator":
            if self.calls_made < len(self.plan):
                text = json.dumps({"action": "tool", "reasoning": STEP_REASONING, **self.plan[self.calls_made]})
            else:
                text = json.dumps({"action": "final", "reasoning": FINAL_REASONING, "verdict": {
                    "verdict": "NEEDS_HUMAN", "confidence": 0.5,
                    "evidence": [{"summary": f"Finding {n}: the address reached host web0{n}.",
                                  "event_ids": [f"R{n + 1}", f"R{n + 1}.1"]} for n in range(1, 8)],
                    "mitre": [{"technique_id": "T1110", "name": "Brute Force", "tactic": "Credential Access"}],
                    "recommended_action": "Block the address and review the service accounts."}})
            self.calls_made += 1
            self.tokens += _estimate_tokens(json.dumps(messages)) + _estimate_tokens(text)
        elif role == "formatter":
            text = json.dumps({"verdict": "NEEDS_HUMAN", "confidence": 0.5, "evidence": [], "mitre": [],
                               "recommended_action": "review", "reproduce_query": ""})
        else:
            text = self._default(role, messages)
        self.calls.append({"role": role, "model": model})
        return await _result(text, messages, model)


async def _result(text: str, messages: Any, model: str):
    from app.llm.providers import CompletionResult

    return CompletionResult(text=text, prompt_tokens=_estimate_tokens(json.dumps(messages)),
                            completion_tokens=_estimate_tokens(text), model=model, finish_reason="stop")


async def measure(count: int = 20) -> dict[str, Any]:
    """Run ``count`` variants; return the per-run cumulative tokens and their median and p95."""
    from app.agents.investigator_logs import tenant_log_tool_context_factory

    from tests.investigator_logs_support import FakeState, source

    docs = rows()
    planner = WorstCasePlanner()
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": planner, "openai": planner, "mock": planner})
    await state.startup(start_poller=False)
    results: list[dict[str, Any]] = []
    try:
        # The source limiter's rate lifted (it reads the live settings): twenty runs on the same
        # source ids would otherwise wait for tokens (time, never the token figures).
        base = state.prefs.model_copy(update={"setup_complete": True, "caps": state.prefs.caps.model_copy(
            update={"max_log_reads_per_minute_per_source": 6_000})})
        await state.update_prefs(base)
        _ = state.source_read_limiter
        logs_cfg = base.investigator_logs
        max_tool_calls = logs_cfg.max_tool_calls
        for variant in variants(count):
            clients: dict[str, InMemoryESClient] = {}
            instances = []
            for n in range(1, variant.sources + 1):
                sid = f"s{n}"
                es = InMemoryESClient()
                for k, doc in enumerate(docs):
                    es.add_log(f"{sid}-logs", _stamped(doc, 2 + k), doc_id=f"{sid}-e{k}")
                clients[sid] = es
                instances.append(source(sid, f"Source {n}"))
            state.pipeline.log_tool_context = tenant_log_tool_context_factory(FakeState(clients, cases=state.cases))
            prefs = base.model_copy(update={
                "sources": instances,
                "investigator_logs": logs_cfg.model_copy(update={"mode": "v2", "max_tokens": 1_000_000_000}),
                "caps": base.caps.model_copy(update={"max_log_reads_per_investigation": 100}),
            })
            planner.start(_tool_plan(variant, list(clients), max_tool_calls - 1))
            the = _cluster(docs, "s1", f"tokens:{variant.seed}")
            await state.pipeline.investigate_cluster(the, SourceSurface.INVESTIGATE, prefs, force=True)
            results.append({"seed": variant.seed, "sources": variant.sources, "tokens": planner.tokens,
                            "model_calls": planner.calls_made})
    finally:
        await state.shutdown()
    tokens = sorted(r["tokens"] for r in results)
    return {"runs": results, "median": _percentile(tokens, 50), "p95": _percentile(tokens, 95),
            "max_tool_calls": max_tool_calls}


def _percentile(values: list[int], pct: float) -> float:
    """Nearest-rank percentile of sorted ``values``."""
    if not values:
        return 0.0
    rank = max(1, math.ceil(pct / 100 * len(values)))
    return float(values[rank - 1])


def default_for(p95: float) -> int:
    """LOGS-D17: the smallest multiple of 10,000 at least 1.25 times the 95th percentile."""
    return int(math.ceil(1.25 * p95 / 10_000) * 10_000)

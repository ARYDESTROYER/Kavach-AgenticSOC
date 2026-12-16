"""The v1 investigator snapshot behind the Round 20 golden test (LOGS SPEC 9.1 C1, LOGS-D4).

Not a test module (no ``test_`` prefix). ``snapshot()`` runs one scripted v1 investigation on an
offline stack and returns what the model is given and what the audit log records: the tool
definitions, the caps, every message each model role received and a projection of every audit row.
It uses only interfaces that exist both at ``92ace0fe`` and now, so the golden file
``fixtures/investigator_logs/v1_golden.json`` was produced by running this module on an export of
that commit::

    python -m tests.investigator_v1_snapshot <out.json>

and the golden test compares today's snapshot, with exactly LOGS-D4's additions taken out, to it.
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import CapsConfig, Secrets
from app.constants import EntityType, SourceSurface
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import Cluster, Entity, RawEvent
from app.state import AppState

IP = "203.0.113.77"
INDEX = "all-logs-2026.06.16"
#: Fixed member times, so the cluster block is the same on every run.
MEMBER_MILLIS = (1781604000000, 1781604060000)

#: Volatile values a run produces (times, ids, durations): replaced by a placeholder so the
#: golden holds only what the code decides.
_VOLATILE = (
    (re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?"), "<time>"),
    (re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b"), "<uuid>"),
    (re.compile(r"\b\d{13}\b"), "<millis>"),
    (re.compile(r"\bcase-[0-9a-f]{6,}\b"), "<case>"),
    (re.compile(r"\b\d+(?:\.\d+)? ?ms\b"), "<ms>"),
)


def normalise(text: str) -> str:
    for pattern, placeholder in _VOLATILE:
        text = pattern.sub(placeholder, text)
    return text


def _doc(n: int, stamp: str = "2026-06-16T10:00:00Z") -> dict[str, Any]:
    return {"@timestamp": stamp, "source": {"ip": IP}, "host": {"name": f"web0{n}"},
            "user": {"name": "root"}, "event": {"module": "linux_auth", "action": "login", "outcome": "failure"},
            "rule": {"name": "linux_auth"}, "message": "sign-in failed"}


def _cluster() -> Cluster:
    members = [
        RawEvent(id=f"m{n}", index=INDEX, source=_doc(n), timestamp_millis=MEMBER_MILLIS[n], ip=IP, user="root",
                 host=f"web0{n}", rule="linux_auth", rule_name="linux_auth", severity=5.0)
        for n in range(2)
    ]
    return Cluster(signature=f"golden:{IP}", entity=Entity(type=EntityType.IP, value=IP), group_by=EntityType.IP,
                   rule_values=["linux_auth"], member_event_ids=[m.id for m in members], member_events=members,
                   first_seen_millis=MEMBER_MILLIS[0], last_seen_millis=MEMBER_MILLIS[1], count=2)


def _script(mock: MockProvider) -> None:
    mock.push("router", json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "look"}))
    mock.push("investigator", json.dumps({"action": "tool", "tool": "es_query", "input": {"ip": IP}}))
    mock.push("investigator", json.dumps({"action": "tool", "tool": "es_query",
                                          "input": {"ip": IP, "time_from": "now-2h"}}))
    final = {"verdict": "NEEDS_HUMAN", "confidence": 0.4, "evidence": [{"summary": "seen", "event_ids": ["m0"]}],
             "mitre": [], "recommended_action": "review"}
    mock.push("investigator", json.dumps({"action": "final", "reasoning": "scripted", "verdict": final}))
    mock.push("formatter", json.dumps({**final, "reproduce_query": ""}))


def _row(row: dict[str, Any]) -> dict[str, Any]:
    tool_input = row.get("tool_input")
    action = row.get("action_type")
    return {
        "actor": row.get("actor"),
        "action_type": str(getattr(action, "value", action)),
        "tool_name": row.get("tool_name"),
        "tool_input_keys": sorted(tool_input) if isinstance(tool_input, dict) else None,
        "outcome": row.get("outcome"),
        "source_id": row.get("source_id"),
        "query_text": normalise(row["query_text"]) if isinstance(row.get("query_text"), str) else None,
    }


async def snapshot() -> dict[str, Any]:
    mock = MockProvider()
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    es = InMemoryESClient()
    recent = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    for n in range(2):
        es.add_log(INDEX, _doc(n, recent), doc_id=f"m{n}")
    state = AppState.create(secrets=secrets, es=es,
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    try:
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        investigator, _enrich = state.pipeline._build_investigator(state.prefs)
        tools = investigator._tools.definitions()
        _script(mock)
        case = await state.pipeline.investigate_cluster(_cluster(), SourceSurface.INVESTIGATE, state.prefs,
                                                        force=True)
        rows = await state.audit.records_for_case(case.case_id)
    finally:
        await state.shutdown()
    caps = CapsConfig().model_dump(mode="json")
    calls = [{"role": c["role"], "messages": [{"role": m.get("role"), "content": normalise(str(m.get("content")))}
                                               for m in c["messages"]]} for c in mock.calls]
    return {"tools": tools, "caps": caps, "calls": calls, "audit": [_row(r) for r in rows],
            "verdict": [case.verdict.value, case.confidence]}


def main(path: str) -> None:
    out = asyncio.run(snapshot())
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1, sort_keys=True)
        fh.write("\n")


if __name__ == "__main__":
    main(sys.argv[1])

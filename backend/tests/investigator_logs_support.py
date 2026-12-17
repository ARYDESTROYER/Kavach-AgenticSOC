"""Shared builders for the Round 20 (LOGS part 1) investigator log access tests.

Not a test module (no ``test_`` prefix): the adapter, grounding, factories, trials, tokens and
non-negotiable tests build their sources, clusters, runs and audit recorders here, so each test
reads as the behaviour it checks.
"""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any, Iterable

from app.agents.investigator_logs import (
    LogAccessOptions,
    build_log_access_run,
    tenant_log_tool_context_factory,
)
from app.config import CapsConfig, Preferences, SourceInstance
from app.connectors.elastic import ElasticConnector
from app.constants import ActionType, EntityType, IngestMode, SourceType
from app.engine.cost_gate import CaseBudget
from app.es.fake import InMemoryESClient
from app.models import Cluster, Entity, RawEvent
from app.utils import now_utc, to_millis

IP = "203.0.113.50"


def iso_ago(minutes: float) -> str:
    return (now_utc() - timedelta(minutes=minutes)).isoformat()


def doc(minutes_ago: float, *, ip: str = IP, host: str = "web01", user: str = "root",
        rule: str = "linux_auth", message: str = "sign-in failed", **extra: Any) -> dict[str, Any]:
    out: dict[str, Any] = {
        "@timestamp": iso_ago(minutes_ago), "source": {"ip": ip}, "host": {"name": host},
        "user": {"name": user}, "event": {"module": rule, "action": "login", "outcome": "failure",
                                          "severity": 5}, "rule": {"name": rule}, "message": message,
        "related": {"ip": [ip]},
    }
    out.update(extra)
    return out


class Audit:
    """An audit recorder: every row in order; ``record_strict`` can be made to fail."""

    def __init__(self, *, fail_strict: bool = False) -> None:
        self.rows: list[dict[str, Any]] = []
        self.fail_strict = fail_strict
        self.on_strict: Any = None

    async def record(self, **fields: Any) -> None:
        self.rows.append(fields)

    async def record_strict(self, **fields: Any) -> None:
        if self.fail_strict:
            raise RuntimeError("audit store unavailable")
        if self.on_strict is not None:
            self.on_strict(fields)
        self.rows.append(fields)

    def pre_send(self) -> list[dict[str, Any]]:
        return [r for r in self.rows if _action(r) == ActionType.ES_QUERY.value
                and (r.get("tool_input") or {}).get("status") == "sent"]

    def tool_calls(self) -> list[dict[str, Any]]:
        return [r for r in self.rows if _action(r) == ActionType.TOOL_CALL.value]


def _action(row: dict[str, Any]) -> str:
    value = row.get("action_type")
    return str(getattr(value, "value", value))


class Sent:
    """Counts the requests a fake client receives, with a hook run at each (B1)."""

    def __init__(self, es: InMemoryESClient, hook: Any = None) -> None:
        self.bodies: list[dict[str, Any]] = []
        original = es.search_logs

        async def search_logs(index: str, body: dict[str, Any]) -> dict[str, Any]:
            if hook is not None:
                hook(index, body)
            self.bodies.append(body)
            return await original(index, body)

        es.search_logs = search_logs  # type: ignore[method-assign]


def source(sid: str, name: str, *, config: dict[str, Any] | None = None,
           source_type: SourceType = SourceType.ELASTICSEARCH) -> SourceInstance:
    return SourceInstance(id=sid, display_name=name, source_type=source_type, enabled=True,
                          ingest_mode=IngestMode.PULL, config=config or {"data_view_pattern": f"{sid}-*"})


class FakeState:
    """What the tenant factory reads from ``AppState``: per-source read-only clients, the real
    case store, the real ingest service and the legacy primary."""

    def __init__(self, clients: dict[str, InMemoryESClient], *, cases: Any = None, log_source: Any = None,
                 ingest: Any = None) -> None:
        self.clients = clients
        self._real_cases = cases
        self._real_ingest_service = ingest
        self.log_source = log_source

    def es_client_for_source(self, src: Any) -> tuple[Any, bool]:
        return self.clients[src.id], False


def prefs_for(sources: Iterable[SourceInstance] = (), *, mode: str = "v2", cap: int = 12,
              **logs: Any) -> Preferences:
    prefs = Preferences(sources=list(sources))
    return prefs.model_copy(update={
        "investigator_logs": prefs.investigator_logs.model_copy(update={"mode": mode, **logs}),
        "caps": prefs.caps.model_copy(update={"max_log_reads_per_investigation": cap}),
    })


def member(eid: str, *, minutes_ago: float = 5, ip: str = IP, host: str = "web01", user: str = "root",
           source_id: str | None = "s1", index: str = "s1-logs", rule: str = "linux_auth") -> RawEvent:
    ts = to_millis(now_utc()) - int(minutes_ago * 60_000)
    return RawEvent(id=eid, index=index, source=doc(minutes_ago, ip=ip, host=host, user=user, rule=rule),
                    timestamp_millis=ts, ip=ip, user=user, host=host, rule=rule, rule_name=rule, severity=5.0,
                    source_id=source_id)


def cluster(members: list[RawEvent], *, entity: tuple[EntityType, str] = (EntityType.IP, IP),
            source_id: str | None = "s1", group_by: EntityType | None = None) -> Cluster:
    stamps = [m.timestamp_millis for m in members] or [to_millis(now_utc())]
    return Cluster(
        signature=f"sig-{source_id}-{entity[1]}", entity=Entity(type=entity[0], value=entity[1]),
        group_by=group_by or entity[0], rule_values=sorted({m.rule for m in members if m.rule}) or ["linux_auth"],
        member_event_ids=[m.id for m in members], member_events=members,
        first_seen_millis=min(stamps), last_seen_millis=max(stamps), count=len(members), source_id=source_id,
        source_ids=[source_id] if source_id else [],
    )


def budget(caps: CapsConfig | None = None, *, seconds: float | None = 300.0) -> CaseBudget:
    b = CaseBudget(caps or CapsConfig())
    if seconds is not None:
        b.start(timeout_seconds=seconds, request_timeout_seconds=60)
    return b


async def tenant_run(state: FakeState, the_cluster: Cluster, prefs: Preferences, *, audit: Audit | None = None,
                     case_id: str = "case-1", opening: str = "case", read_class: str = "investigation",
                     the_budget: CaseBudget | None = None, **options: Any):
    audit = audit or Audit()
    opts = LogAccessOptions(cap=prefs.caps.max_log_reads_per_investigation,
                            max_window=prefs.investigator_logs.max_window, opening=opening,  # type: ignore[arg-type]
                            sources=prefs.investigator_logs.sources, surface="investigate",
                            read_class=read_class, **options)  # type: ignore[arg-type]
    run = await build_log_access_run(tenant_log_tool_context_factory(state), the_cluster, prefs, case_id=case_id,
                                     audit=audit, options=opts, budget=the_budget or budget())
    return run, audit


def two_source_state() -> tuple[FakeState, list[SourceInstance], dict[str, InMemoryESClient]]:
    """Two Elasticsearch sources holding the case's address: ``s1`` (the origin, ``Corporate``) and
    ``s2`` (``Firewall``)."""
    es1, es2 = InMemoryESClient(), InMemoryESClient()
    for i in range(6):
        es1.add_log("s1-logs", doc(2 + i), doc_id=f"a{i}")
    for i in range(3):
        es2.add_log("s2-logs", doc(3 + i, host="fw01", user="svc"), doc_id=f"b{i}")
    sources = [source("s1", "Corporate"), source("s2", "Firewall")]
    return FakeState({"s1": es1, "s2": es2}), sources, {"s1": es1, "s2": es2}


def final(verdict: str, confidence: float, cites: list[str], summary: str = "seen") -> str:
    return json.dumps({"action": "final", "reasoning": "scripted", "verdict": {
        "verdict": verdict, "confidence": confidence, "evidence": [{"summary": summary, "event_ids": cites}],
        "mitre": [], "recommended_action": "review"}})


def formatter_echo(verdict: str, confidence: float, cites: list[str], summary: str = "seen") -> str:
    return json.dumps({"verdict": verdict, "confidence": confidence,
                       "evidence": [{"summary": summary, "event_ids": cites}], "mitre": [],
                       "recommended_action": "review", "reproduce_query": ""})


def tool(name: str, **inp: Any) -> str:
    return json.dumps({"action": "tool", "tool": name, "input": inp})

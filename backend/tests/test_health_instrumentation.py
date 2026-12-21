"""Round 20 HEALTH: the counters added to existing modules (health SPEC 4.10; A11, A14
to A16, A28, A29) and the fresh-interpreter import of every instrumented module."""

from __future__ import annotations

import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.responses import PlainTextResponse, StreamingResponse
from fastapi.testclient import TestClient

from app.config import ModelConfig, NotificationChannelConfig, NotificationConfig, Preferences, Secrets
from app.constants import JOBS_KEY, JOBS_NS, USAGE_READ_PATTERN, ActionType, JobKind, JobStatus, Role
from app.engine import runtime_health as rh
from app.es.fake import InMemoryESClient
from app.llm.gateway import GatewayError, LLMGateway
from app.llm.providers import BaseProvider, CompletionResult, MockProvider
from app.middleware.request_id import RequestIdMiddleware
from app.models import Job
from app.stores.usage import UsageStore

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    yield
    rh.reset()


class _Secrets:
    anthropic_api_key = None
    openai_api_key = None
    embedding_api_key = None

    def embedding_key(self):
        return None


class _Raising(BaseProvider):
    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        raise RuntimeError("provider down")


async def _usage_rows(es: InMemoryESClient) -> int:
    resp = await es.search(USAGE_READ_PATTERN, {"size": 100, "query": {"match_all": {}}})
    return len(resp["hits"]["hits"])


def _calls(demo: bool = False) -> dict[str, Any]:
    return rh.LLM_COUNTERS[demo].stats(60)


# --------------------------------------------------------------------------- #
# A11: the gateway
# --------------------------------------------------------------------------- #
async def test_every_gateway_path_notes_one_call_and_writes_one_row() -> None:
    es = InMemoryESClient()
    gw = LLMGateway(secrets=_Secrets(), usage_store=UsageStore(es), provider_overrides={"mock": MockProvider()})
    cfg = ModelConfig(provider="mock", model="mock")
    await gw.complete(Role.ROUTER, [{"role": "user", "content": "hi"}], cfg, surface="router")
    assert (_calls()["calls"], await _usage_rows(es)) == (1, 1)
    deltas: list[str] = []

    async def sink(text: str) -> None:
        deltas.append(text)

    await gw.complete(Role.CHAT, [{"role": "user", "content": "hi"}], cfg, surface="chat", on_text=sink)
    assert (_calls()["calls"], await _usage_rows(es)) == (2, 2) and deltas
    await gw.embed(["one", "two"], ModelConfig(provider="mock", model="mock-embed"))
    assert (_calls()["calls"], await _usage_rows(es)) == (3, 3)
    failing = LLMGateway(secrets=_Secrets(), usage_store=UsageStore(es), provider_overrides={"mock": _Raising()})
    with pytest.raises(GatewayError):
        await failing.complete(Role.INVESTIGATOR, [{"role": "user", "content": "x"}], cfg, surface="investigate")
    stats = _calls()
    assert (stats["calls"], stats["errors"], await _usage_rows(es)) == (4, 1, 4)
    roles = {r["role"]: r for r in stats["by_role"]}
    assert roles["investigator"]["errors"] == 1 and roles["router"]["calls"] == 1
    assert _calls(demo=True)["calls"] == 0


async def test_a_strict_ledger_failure_is_not_counted_and_an_ordinary_one_is() -> None:
    class Failing(UsageStore):
        async def write(self, doc: Any) -> None:  # the ordinary path swallows and logs
            return None

        async def write_strict(self, doc: Any) -> None:
            raise RuntimeError("ledger down")

    gw = LLMGateway(secrets=_Secrets(), usage_store=Failing(InMemoryESClient()),
                    provider_overrides={"mock": MockProvider()})
    from app.constants import UsageOutcome

    with pytest.raises(RuntimeError):
        await gw._record("router", "router", None, "mock", 1, 1, 10, UsageOutcome.OK,  # noqa: SLF001
                         require_persistence=True)
    assert _calls()["calls"] == 0
    await gw._record("router", "router", None, "mock", 1, 1, 10, UsageOutcome.OK)  # noqa: SLF001
    assert _calls()["calls"] == 1


async def test_an_observer_that_raises_never_reaches_the_call(monkeypatch: pytest.MonkeyPatch) -> None:
    es = InMemoryESClient()
    gw = LLMGateway(secrets=_Secrets(), usage_store=UsageStore(es), provider_overrides={"mock": MockProvider()})

    def boom(**_k: Any) -> None:
        raise RuntimeError("observer broke")

    monkeypatch.setattr(rh, "note_llm_call", boom)
    result = await gw.complete(Role.ROUTER, [{"role": "user", "content": "hi"}],
                               ModelConfig(provider="mock", model="mock"), surface="router")
    assert result.text and await _usage_rows(es) == 1


async def test_demo_calls_are_counted_apart() -> None:
    es = InMemoryESClient()
    gw = LLMGateway(secrets=_Secrets(), usage_store=UsageStore(es), provider_overrides={"mock": MockProvider()})
    gw._demo = True  # noqa: SLF001 - the Demo stack's gateway
    await gw.complete(Role.ROUTER, [{"role": "user", "content": "hi"}], ModelConfig(provider="mock", model="mock"),
                      surface="router")
    assert (_calls(demo=True)["calls"], _calls()["calls"]) == (1, 0)


# --------------------------------------------------------------------------- #
# A14: only the real audit writer counts
# --------------------------------------------------------------------------- #
async def test_only_the_real_audit_writer_counts() -> None:
    from app.audit.audit_log import AuditLogger
    from app.engine.runbook_trial_shadow import ShadowAuditLogger
    from app.models import RunbookTrialMeta
    from app.state import AppState

    mock = MockProvider()
    state = AppState.create(secrets=Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                                            anthropic_api_key=None, openai_api_key=None),
                            es=InMemoryESClient(), provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    try:
        assert state._real_audit.health_counter is rh.AUDIT_COUNTER  # noqa: SLF001
        base = rh.AUDIT_COUNTER.window(15)[0]
        await state.control_audit.record(action_type=ActionType.STATUS, surface="health-test", actor="t")
        assert rh.AUDIT_COUNTER.window(15)[0] == base + 1
        # The replay stack's and the Demo's writers are plain writers without the counter.
        replay = AuditLogger(InMemoryESClient())
        await replay.record(action_type=ActionType.STATUS, surface="replay", actor="t")
        assert rh.AUDIT_COUNTER.window(15)[0] == base + 1
        # The trial shadow's isolated writer: its own row is not counted; its durable step
        # row goes through the real writer and is counted there once.
        shadow = ShadowAuditLogger(InMemoryESClient(), durable=state._real_audit,  # noqa: SLF001
                                   trial=RunbookTrialMeta(trial_id="trial-1", runbook_id="rb-1", version=1),
                                   record_id="rec-1")
        await shadow.record(action_type=ActionType.TOOL_CALL, surface="investigate", actor="investigator",
                            tool_name="es_query", tool_input={"q": "x"}, outcome="success")
        assert rh.AUDIT_COUNTER.window(15)[0] == base + 2
        await state.enable_demo(mode="seeded", seed=1337, history_days=1)
        demo_writer = state.audit
        assert demo_writer is not state._real_audit and demo_writer.health_counter is None  # noqa: SLF001
        before = rh.AUDIT_COUNTER.window(15)
        await demo_writer.record(action_type=ActionType.STATUS, surface="demo", actor="t")
        assert rh.AUDIT_COUNTER.window(15) == before
    finally:
        await state.shutdown()


async def test_a_failing_real_write_is_counted_and_write_still_never_raises() -> None:
    from app.audit.audit_log import AuditLogger

    class Down(InMemoryESClient):
        async def index_doc(self, *a: Any, **k: Any) -> Any:
            raise RuntimeError("store down")

    writer = AuditLogger(Down())
    writer.health_counter = rh.AUDIT_COUNTER
    for _ in range(3):
        await writer.record(action_type=ActionType.STATUS, surface="x", actor="t")  # never raises
    written, failed = rh.AUDIT_COUNTER.window(15)
    assert (written, failed) == (0, 3) and rh.AUDIT_COUNTER.failing_since is not None
    assert rh.AUDIT_COUNTER.failed_since_start == 3
    with pytest.raises(RuntimeError):
        from app.models import AuditDoc

        await writer.write_strict(AuditDoc(action_type=ActionType.STATUS, surface="x", actor="t"))
    writer._es = InMemoryESClient()  # noqa: SLF001 - the store answers again
    await writer.record(action_type=ActionType.STATUS, surface="x", actor="t")
    assert rh.AUDIT_COUNTER.failing_since is None and rh.AUDIT_COUNTER.last_write_at is not None


async def test_the_sql_audit_writer_counts_too(tmp_path: Any) -> None:
    from app.stores.sql.engine import build_async_engine
    from app.stores.sql.repositories import SqlAuditRepository

    from app.stores.sql.engine import create_all

    engine = build_async_engine(f"sqlite+aiosqlite:///{tmp_path}/a.db")
    try:
        await create_all(engine)
        repo = SqlAuditRepository(engine)
        await repo.record(action_type=ActionType.STATUS, surface="x", actor="t")
        assert rh.AUDIT_COUNTER.window(15) == (0, 0)  # no counter attached
        repo.health_counter = rh.AUDIT_COUNTER
        await repo.record(action_type=ActionType.STATUS, surface="x", actor="t")
        assert rh.AUDIT_COUNTER.window(15) == (1, 0)
    finally:
        await engine.dispose()


# --------------------------------------------------------------------------- #
# A15: the jobs registry counts
# --------------------------------------------------------------------------- #
def _job(job_id: str, kind: JobKind, status: JobStatus, *, created: datetime, finished: datetime | None) -> dict:
    return Job(job_id=job_id, kind=kind, status=status, created_at=created.isoformat(),
               finished_at=finished.isoformat() if finished else None, request_fingerprint="a" * 64,
               idempotency_key_hash="b" * 64, actor="alice", params={"secret": "never-shown"}).model_dump(mode="json")


async def test_status_counts_fold_and_write_nothing() -> None:
    from app.stores.jobs import JobStore
    from app.stores.memory import EsKVStore

    kv = EsKVStore(InMemoryESClient())
    now = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
    jobs = {
        "job-a": _job("job-a", JobKind.AUDIT_EXPORT, JobStatus.QUEUED, created=now - timedelta(minutes=12),
                      finished=None),
        "job-b": _job("job-b", JobKind.AUDIT_EXPORT, JobStatus.RUNNING, created=now - timedelta(minutes=2),
                      finished=None),
        "job-c": _job("job-c", JobKind.RAG_REBUILD, JobStatus.FAILED, created=now - timedelta(hours=3),
                      finished=now - timedelta(hours=2)),
        "job-d": _job("job-d", JobKind.RAG_REBUILD, JobStatus.SUCCEEDED, created=now - timedelta(hours=3),
                      finished=now - timedelta(hours=1)),
        "job-e": _job("job-e", JobKind.CASE_TAG, JobStatus.FAILED, created=now - timedelta(days=3),
                      finished=now - timedelta(days=2)),
        "job-f": _job("job-f", JobKind.CASE_TAG, JobStatus.CANCELLED, created=now - timedelta(hours=5),
                      finished=now - timedelta(hours=4)),
    }
    await kv.put(JOBS_NS, JOBS_KEY, {"jobs": jobs, "idempotency": {}, "factory_fence": ""})
    store = JobStore(kv)
    writes: list[Any] = []
    original_put = kv.put

    async def spy(*a: Any, **k: Any) -> Any:
        writes.append(a)
        return await original_put(*a, **k)

    kv.put = spy  # type: ignore[method-assign]
    counts = await store.status_counts(now_millis=int(now.timestamp() * 1000))
    assert writes == []
    assert counts["queued"] == 1 and counts["running"] == 1
    assert (counts["succeeded_24h"], counts["failed_24h"], counts["cancelled_24h"], counts["partial_24h"]) == (1, 1, 1, 0)
    assert counts["oldest_queued_seconds"] == 720
    by_kind = {k["kind"]: k for k in counts["by_kind"]}
    assert by_kind["audit_export"] == {"kind": "audit_export", "active": 2, "failed_24h": 0}
    assert by_kind["rag_rebuild"]["failed_24h"] == 1
    assert counts["by_kind"][0]["kind"] == "audit_export"  # active first
    text = repr(counts)
    assert "alice" not in text and "never-shown" not in text and "job-" not in text


async def test_a_corrupt_registry_raises_for_the_page() -> None:
    from app.stores.jobs import JobStore
    from app.stores.memory import EsKVStore

    kv = EsKVStore(InMemoryESClient())
    await kv.put(JOBS_NS, JOBS_KEY, {"jobs": {"x": {"kind": "case_tag", "status": "bogus"}}})
    with pytest.raises(ValueError):
        await JobStore(kv).status_counts(now_millis=0)


# --------------------------------------------------------------------------- #
# A16: chat refusals
# --------------------------------------------------------------------------- #
def test_chat_refusals_are_counted_by_reason_and_admission_is_unchanged() -> None:
    from app.api.routes_chat import ChatTurnBusy, ChatTurnRegistry

    registry = ChatTurnRegistry()
    a = registry.acquire("ann", per_user=1, global_limit=2)
    with pytest.raises(ChatTurnBusy) as person:
        registry.acquire("ann", per_user=1, global_limit=2)
    assert person.value.scope == "user"
    b = registry.acquire("bob", per_user=1, global_limit=2)
    with pytest.raises(ChatTurnBusy) as everyone:
        registry.acquire("cid", per_user=1, global_limit=2)
    assert everyone.value.scope == "global"
    assert registry.refusals.totals(15) == {"global": 1, "user": 1}
    assert registry.active == 2 and registry.people == 2
    a.release()
    b.release()
    assert registry.active == 0 and registry.people == 0


# --------------------------------------------------------------------------- #
# A28: the request id middleware
# --------------------------------------------------------------------------- #
def _middleware_app() -> FastAPI:
    app = FastAPI()

    @app.get("/api/ok")
    async def ok() -> dict:
        return {"ok": True}

    @app.get("/api/missing")
    async def missing() -> PlainTextResponse:
        return PlainTextResponse("no", status_code=404)

    @app.get("/api/boom")
    async def boom() -> dict:
        raise RuntimeError("unhandled at /api/boom?user=alice")

    @app.get("/api/events")
    async def events() -> StreamingResponse:
        return StreamingResponse(iter([b": connected\n\n"]), media_type="text/event-stream")

    @app.get("/api/health/runtime")
    async def health() -> dict:
        return {}

    @app.get("/api/health")
    async def health_public() -> dict:
        return {}

    @app.post("/api/chat/stream")
    async def chat_stream() -> StreamingResponse:
        return StreamingResponse(iter([b"{}\n"]), media_type="application/x-ndjson")

    @app.get("/api/other-stream")
    async def other_stream() -> StreamingResponse:
        return StreamingResponse(iter([b"data\n\n"]), media_type="text/event-stream")

    app.add_middleware(RequestIdMiddleware)
    return app


def _histogram_total() -> int:
    slots = rh.REQUEST_COUNTERS._ring.window(15)  # noqa: SLF001
    return sum(sum(s[3:]) for s in slots)


def test_requests_are_counted_by_status_class_with_their_exclusions() -> None:
    with TestClient(_middleware_app(), raise_server_exceptions=False) as c:
        assert c.get("/api/ok").status_code == 200
        assert c.get("/api/missing").status_code == 404
        assert c.get("/api/boom").status_code == 500
        c.get("/api/events")
        c.get("/api/health/runtime")
        c.get("/api/health")
        stats = rh.REQUEST_COUNTERS.stats(15)
        assert (stats["requests"], stats["client_errors"], stats["server_errors"]) == (3, 1, 1)
        assert _histogram_total() == 3
        c.post("/api/chat/stream")
        c.get("/api/other-stream")
        stats = rh.REQUEST_COUNTERS.stats(15)
        assert stats["requests"] == 5 and _histogram_total() == 3  # counted, not timed
    slots = rh.REQUEST_COUNTERS._ring.window(15)  # noqa: SLF001
    assert all(isinstance(v, int) for s in slots for v in s)  # only counts: no path, method or user


def test_the_middleware_note_never_reaches_the_request(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(**_k: Any) -> None:
        raise RuntimeError("observer broke")

    monkeypatch.setattr(rh.REQUEST_COUNTERS, "note", lambda *a, **k: boom())
    with TestClient(_middleware_app()) as c:
        r = c.get("/api/ok")
        assert r.status_code == 200 and r.headers.get("x-request-id")


def test_api_errors_high_follows_its_threshold() -> None:
    from app.engine import health_assess as ha
    from tests.test_health_assess import run

    for _ in range(19):
        rh.note_request(status=200, seconds=0.01)
    rh.note_request(status=503, seconds=0.01)
    stats = rh.REQUEST_COUNTERS.stats(15)

    def api(snap: Any, _i: int) -> None:
        snap.application.api.requests = stats["requests"]
        snap.application.api.server_errors = stats["server_errors"]

    assert "api_errors_high" in {c.id for c in run(api)[0]}
    assert ha.API_ERRORS_MIN_REQUESTS == 20


# --------------------------------------------------------------------------- #
# A29: notification sends
# --------------------------------------------------------------------------- #
def _case():
    from app.constants import EntityType, SourceSurface, Verdict
    from app.models import Case, Entity

    return Case(case_id="c1", cluster_signature="sig-1", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value="1.2.3.4"), verdict=Verdict.TRUE_POSITIVE,
                confidence=0.9, risk_score=80.0, title="t", rule_ids=["r"], summary="s")


async def test_each_attempted_channel_send_is_counted_by_type(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.notifications.dispatch import NotificationService

    prefs = Preferences()
    prefs.notifications = NotificationConfig(enabled=True, rate_limit_per_hour=0, channels=[
        NotificationChannelConfig(id="s1", type="slack", config={"url": "https://hooks.example/1"}),
        NotificationChannelConfig(id="w1", type="webhook", config={"url": "https://hooks.example/2"}),
    ])

    class S:
        def notification_channel_secrets(self, _cid: str) -> dict:
            return {}

    service = NotificationService(get_prefs=lambda: prefs, secrets=S(), cache=None, audit=None)

    async def send(ch: Any, _event: Any) -> dict:
        return {"channel_id": ch.id, "type": ch.type, "ok": ch.type == "slack", "detail": ""}

    monkeypatch.setattr(service, "_send_one", send)
    await service.dispatch(_case(), "true_positive", check_triggers=False)
    stats = rh.NOTIFY_COUNTERS.stats(60)
    assert (stats["sent"], stats["failed"]) == (2, 1)
    assert {t["type"]: (t["sent"], t["failed"]) for t in stats["by_type"]} == {"slack": (1, 0), "webhook": (1, 1)}
    # A test send is not counted.
    await service.test_channel("s1")
    assert rh.NOTIFY_COUNTERS.stats(60)["sent"] == 2


async def test_rate_limited_skips_are_not_sends(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.notifications.dispatch import NotificationService

    prefs = Preferences()
    prefs.notifications = NotificationConfig(enabled=True, channels=[
        NotificationChannelConfig(id="s1", type="slack", config={"url": "https://hooks.example/1"})])

    class S:
        def notification_channel_secrets(self, _cid: str) -> dict:
            return {}

    service = NotificationService(get_prefs=lambda: prefs, secrets=S(), cache=None, audit=None)

    async def limited(*_a: Any, **_k: Any) -> bool:
        return True

    monkeypatch.setattr(service, "_rate_limited", limited)
    sent = await service.dispatch(_case(), "true_positive", check_triggers=True)
    assert any(r.get("detail") == "rate limit exceeded" for r in sent)
    assert rh.NOTIFY_COUNTERS.stats(60)["sent"] == 0


def test_unknown_notification_types_count_as_other() -> None:
    rh.note_notification(type="carrier-pigeon", ok=False)
    stats = rh.NOTIFY_COUNTERS.stats(60)
    assert stats["by_type"] == [{"type": "other", "sent": 1, "failed": 1}]


# --------------------------------------------------------------------------- #
# Every instrumented module imports in a fresh interpreter (no import cycle)
# --------------------------------------------------------------------------- #
INSTRUMENTED = (
    "app.engine.runtime_health", "app.llm.gateway", "app.realtime", "app.cache", "app.audit.audit_log",
    "app.stores.sql.repositories", "app.stores.jobs", "app.api.routes_chat", "app.state",
    "app.middleware.request_id", "app.notifications.dispatch", "app.audit.views", "app.engine.health_assess",
    "app.models_health", "app.api.routes_health",
)


@pytest.mark.parametrize("module", INSTRUMENTED)
def test_each_instrumented_module_imports_alone(module: str) -> None:
    result = subprocess.run([sys.executable, "-c", f"import {module}"], cwd=BACKEND, capture_output=True,
                            text=True, timeout=120, check=False)
    assert result.returncode == 0, result.stderr[-2000:]


def test_runtime_health_imports_only_the_standard_library_at_module_level() -> None:
    code = ("import sys; before=set(sys.modules); import app.engine.runtime_health; "
            "new=[m for m in set(sys.modules)-before if m.startswith('app.') and m not in "
            "('app.engine', 'app.engine.runtime_health')]; print(sorted(new))")
    result = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, capture_output=True, text=True,
                            timeout=120, check=False)
    assert result.returncode == 0, result.stderr[-2000:]
    assert result.stdout.strip() == "[]", result.stdout
